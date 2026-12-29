/**
 * A LISTS TAB OPENED BEFORE ITS CIRCLE'S STORE EXISTS SHOWS THE ROWS ONCE THE CIRCLE OPENS, on each shell. The lists
 * reads look at the circle's store (`lookContainers` over `circleStorePeek`) and never build one, so before the circle
 * opens (a reopen that failed, a circle joined this session, another persona's circle) the tab shows nothing; it re-reads
 * when its circle changes (`followCircleChanges`).
 *
 * Two ways the rows are there at the open:
 *  - they arrived while the store was not built (parked on the log): the open applies them, and each applied row is a
 *    change ('landed'), so the tab hears it;
 *  - they are in the circle's medium already (written there before: a restart, a pod's cache): the open builds the
 *    store over them and applies nothing, so nothing said the circle changed and the tab stayed empty until some
 *    later change. The agent now says it when it opens a circle (origin 'opened').
 *
 * Two real agents on one relay; Bea's lists tab composed as each shell composes it (the phone's screen over the look,
 * web's panel over the shared service `circleListsOverAgent`).
 */
import { describe, it, expect, afterEach } from 'vitest';
import { makeCircleLists } from '@onderling/kring-host/circleLists';
import { createCircleStores, memoryDataSource } from '@onderling/item-store';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, pairCircle, bindCircleAddresses, until, teardown } from './support/pairRealAgents.js';
import { bindCircleAddressKeysFor } from '../src/v2/householdRosterPairing.js';
import { followCircleChanges } from '../src/v2/followCircleChanges.js';
import { circleListsOverAgent } from '../src/v2/circleListsService.js';
import { householdRegistry } from '../src/v2/householdApp.js';

let relay; let A; let B;
afterEach(async () => { await teardown(A, B); await relay?.close?.(); A = null; B = null; relay = null; });

async function pairedWithBeaUnopened({ beaOpts = {} } = {}) {
  relay = await startJourneyRelay();
  A = await bootRealAgentNode('anna-tab', { itemsLane: true });
  B = await bootRealAgentNode('bea-tab', { itemsLane: true, agentOpts: beaOpts });
  await connectNodesOverRelay([A, B], { relayUrl: relay.url });
  let G;
  await pairCircle(A, B, { setId: (id) => { G = id; }, name: 'Samen', handle: 'bea' });
  await bindCircleAddresses([A, B], G);
  await Promise.all([A, B].map((n) => bindCircleAddressKeysFor({ agent: n.agent, circleId: G })));
  expect(B.agent.circleStorePeek(G), 'Bea\'s store for the circle is built already: this story needs one that is not').toBe(null);
  return G;
}

/** Bea's lists tab on each shell, following its circle: `shown` is what each paints. */
function beaTabs(G) {
  const shells = {
    phone: makeCircleLists({ storeFor: (circleId) => B.agent.circleStorePeek(circleId) }),
    web: circleListsOverAgent(() => B.agent),
  };
  const shown = { phone: [], web: [] };
  const read = async (k) => { try { shown[k] = (await (await shells[k]).lookContainers(G)).map((c) => c.text); } catch { shown[k] = []; } };
  const stops = Object.keys(shells).map((k) => followCircleChanges({ onCircleChanged: B.agent.onCircleChanged, circleId: G, onChange: () => { read(k); }, coalesceMs: 0 }));
  return {
    shown,
    readNow: () => Promise.all(Object.keys(shells).map(read)),
    stop: () => { for (const s of stops) s(); },
    both: (text) => until(async () => (shown.phone.includes(text) && shown.web.includes(text) ? true : null), { timeout: 15_000, step: 250 }).catch(() => false),
  };
}

describe('a lists tab over a circle whose store is not built yet', () => {
  it('rows that arrived before the open: shown once the circle opens', async () => {
    const G = await pairedWithBeaUnopened();
    const tabs = beaTabs(G);
    await tabs.readNow();
    expect(B.agent.circleStorePeek(G), 'a read built the store: the reads must only look').toBe(null);
    const made = await A.agent.callSkill('lists', 'createList', { circleId: G, text: 'boodschappen' });
    expect(made?.ok, JSON.stringify(made)).toBe(true);
    await new Promise((go) => { setTimeout(go, 2_000); });
    expect(tabs.shown, 'a tab shows a list before its circle opened').toEqual({ phone: [], web: [] });
    await B.agent.ensureCircleSync(G);
    const ok = await tabs.both('boodschappen');
    tabs.stop();
    expect(ok, `the tabs show ${JSON.stringify(tabs.shown)} after the circle opened`).toBe(true);
  }, 180_000);

  it('rows already in the circle\'s medium: shown once the circle opens, without a further change', async () => {
    // the medium Bea's store for the circle is built over, holding a list from before (a restart, a pod's cache)
    const medium = memoryDataSource();
    let circleId = null;
    const G = await pairedWithBeaUnopened({ beaOpts: { provisionCircleMedium: async (id) => (id === circleId ? medium : null) } });
    circleId = G;
    await createCircleStores({ dataSource: medium, registry: householdRegistry() }).getStore(G).put({ type: 'list', text: 'klusjes' }, { by: 'bea' });
    const tabs = beaTabs(G);
    await tabs.readNow();
    expect(tabs.shown, 'a tab shows a list before its circle opened').toEqual({ phone: [], web: [] });
    await B.agent.ensureCircleSync(G);
    const ok = await tabs.both('klusjes');
    const held = ((await B.agent.circleStorePeek(G)?.list?.()) ?? []).map((r) => r.text);
    tabs.stop();
    expect(held, 'the opened store does not hold the medium\'s row: the story is not set up').toContain('klusjes');
    expect(ok, `the tabs show ${JSON.stringify(tabs.shown)} after the circle opened, while its store holds ${JSON.stringify(held)}`).toBe(true);
  }, 180_000);
});
