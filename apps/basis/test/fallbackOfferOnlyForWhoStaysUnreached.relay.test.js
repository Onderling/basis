/**
 * THE OFFER TO GIVE UP PRIVACY SPEAKS ONLY OF MEMBERS WHO STAY WITHOUT AN ADDRESS. Somebody who joins sends before the
 * members' addresses have come in; those sends are held for a moment, and nothing is wrong. Two members whose address
 * never comes are what the offer is for, and once they are reached it goes away again.
 *
 * @vitest-environment node
 */
import { describe, it, expect, afterEach } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { setAddressFallbackReportHook } from '@onderling-app/pinboard';
import { circleChatMessageEvent } from '@onderling/kring-host/circleBroadcast';
import { EventLog } from '../src/eventLog.js';
import { buildInboundWiring } from '../src/v2/inboundWiring.js';
import { CIRCLE_ADDRESS_ANNOUNCE_KIND } from '../src/v2/circleAddressAnnounce.js';
import { createFallbackOffer, takeBackFallbackOffer, FALLBACK_OFFER_ACTION } from '../src/v2/addressFallback.js';
import { membersStillWithoutAddress } from '../src/v2/missingAddresses.js';
import { startJourneyRelay } from './support/testRelay.js';
import {
  bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, readRoster, sendCircleChat, teardown, until,
} from './support/pairRealAgents.js';

const SETTLE_MS = 4_000;
let relay = null; let nodes = [];
afterEach(async () => { setAddressFallbackReportHook(null); await teardown(...nodes); nodes = []; await relay?.close?.(); relay = null; });

const person = (name) => bootRealAgentNode(name, {
  itemsLane: true, agentOpts: { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend() },
});

/** A circle of five; Eva, the last to join, hears no address of `others` until `hear()`. */
async function evaJoins() {
  relay = await startJourneyRelay();
  nodes = [];
  for (const n of ['ann', 'bo', 'cas', 'dee', 'eva']) nodes.push(await person(n));
  const [ann, bo, cas, dee, eva] = nodes;
  // A member is reported once per PROCESS, and here five people share one: what another's send already used up would never
  // be told about Eva's. So it is heard from the start, and the offer gets it all at Eva's own first send.
  const reports = []; let hers = null;
  setAddressFallbackReportHook((info) => { reports.push(info); hers?.report(info); });
  await connectNodesOverRelay(nodes, { relayUrl: relay.url });
  const { groupId: c } = await createCircle(ann, { name: 'Five', handle: 'ann' });
  for (const [n, handle] of [[bo, 'bo'], [cas, 'cas'], [dee, 'dee']]) await joinExistingCircle(ann, n, { groupId: c, handle });

  const prior = eva._routerRef.fn; const kept = []; let on = true;
  eva._routerRef.fn = (env) => {
    if (on && env?.payload?.subtype === CIRCLE_ADDRESS_ANNOUNCE_KIND) { kept.push(env); return undefined; }
    return prior?.(env);
  };

  // the offer as a shell composes it: its line stands in the conversation of this device
  const log = new EventLog({ initial: [], muted: [] });
  const bubbles = () => log.query({}).filter((e) => e.payload?.buttons?.some((b) => b.id === FALLBACK_OFFER_ACTION)).length;
  const offers = [];
  const offer = createFallbackOffer({
    settleMs: SETTLE_MS, stillWithout: membersStillWithoutAddress((...a) => eva.agent.callSkill(...a)),
    onReached: () => takeBackFallbackOffer(log),
    onOffer: (o) => {
      offers.push(o);
      log.append(circleChatMessageEvent({ msgId: `offer-${offers.length}`, ts: Date.now(), circleId: c, actor: 'bot', text: 'offer', buttons: [{ id: FALLBACK_OFFER_ACTION, label: 'Allow' }], scope: 'self' }));
      offer.decline();
    },
  });
  // the addresses come in as they do in a shell: by the inbound table, which tells the offer
  const { handlers } = buildInboundWiring({ agent: eva.agent, callSkill: (...a) => eva.agent.callSkill(...a), addressesLearned: () => offer.recheck() });
  const hear = async () => { on = false; for (const env of kept) await handlers[CIRCLE_ADDRESS_ANNOUNCE_KIND](env.from, env.payload); };
  expect((await joinExistingCircle(ann, eva, { groupId: c, handle: 'eva' })).joined?.ok).toBe(true);
  // Eva knows the others by name, and says something before their addresses are here
  expect(await until(async () => ((await readRoster(eva, c)).length === 5 ? true : null), { timeout: 20_000, step: 100 })).toBe(true);
  const others = [bo, cas, dee].map((n) => n.pubKey).sort();
  const without = (await readRoster(eva, c)).filter((m) => others.includes(m.webid) && !m.circleAddress).map((m) => m.webid).sort();
  expect(without, 'Eva has no address of three members').toEqual(others);
  for (const info of reports) if (info.circleId === c && others.includes(info.webid)) offer.report(info);
  hers = offer;
  await sendCircleChat(eva, { groupId: c, msgId: 'm-hello', text: 'hello' });
  expect(await until(() => (others.every((w) => reports.some((r) => r.blocked && r.webid === w)) ? true : null), { timeout: 10_000, step: 50 }), 'each of the three was reported').toBe(true);
  return { c, eva, hear, offer, offers, bubbles };
}
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

describe('the fallback offer at a join', () => {
  it('a join of a circle of five makes no offer: the addresses come in right after the first send', async () => {
    const { hear, offers, offer } = await evaJoins();
    await hear();
    await wait(SETTLE_MS + 1_500);
    expect(offers).toEqual([]);
    expect(offer.blockedPeers(), 'no evidence is left standing').toBe(0);
  }, 120_000);

  it('members who stay without an address are offered about, once, and the line goes when they are reached', async () => {
    const { hear, offers, bubbles } = await evaJoins();
    expect(offers, 'nothing yet').toEqual([]);
    expect(await until(() => (offers.length ? true : null), { timeout: 20_000, step: 100 }), 'the offer is made').toBe(true);
    expect(offers[0].peers).toBeGreaterThan(1);
    expect(bubbles()).toBe(1);
    await hear();
    expect(await until(() => (bubbles() === 0 ? true : null), { timeout: 20_000, step: 200 }), 'the line is gone').toBe(true);
    expect(offers.length).toBe(1);
  }, 120_000);
});
