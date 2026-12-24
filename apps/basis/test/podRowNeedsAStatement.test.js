/**
 * On a pod-backed circle a row enters a member's store only through a statement the rail accepted.
 *
 * @guard a row written straight to a circle's pod, with no accepted statement behind it, never reaches a member's store
 *
 * Before: the cache medium's catch-up read every row on the pod into the store unjudged. Anyone who can write to the
 * circle's pod and holds its key (a member, a former member, the pod's host) could put a row there under any author, and
 * every member would show it: no signature, no roster check, no removal rule. A no-pod circle never had this gap: every
 * write there is a signed statement the rail judges.
 *
 * Anna founds a shared-pod circle (the pod-signal move), Bram joins it over the relay; both run the circle's store over the
 * cache medium on one pod, as the shells do. Anna's item reaches Bram as her signed statement on the pod; a row the forger
 * writes beside it, in the pod's own format, does not.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startJourneyRelay } from './support/testRelay.js';
import {
  bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, makeCentralPod, until, teardown,
} from './support/pairRealAgents.js';
import { bindCircleAddressKeysFor } from '../src/v2/householdRosterPairing.js';
import { EventLog } from '../src/eventLog.js';

let CIRCLE;
const textsOf = async (node) => {
  const r = await node.agent.callSkill('household', 'listOpenItems', { circleId: CIRCLE });
  return (Array.isArray(r?.items) ? r.items : (Array.isArray(r) ? r : [])).map((i) => i?.text);
};

describe('a row on the pod needs an accepted statement behind it', () => {
  let relay; let pod; let A; let B;
  beforeAll(async () => {
    relay = await startJourneyRelay();
    pod = makeCentralPod({ pod: 'shared' });
    [A, B] = await Promise.all(['anna', 'bram'].map((who) => bootRealAgentNode(who, {
      itemsLane: true, centralPod: pod, podMedium: true, agentOpts: { deviceLog: new EventLog({ initial: [], muted: [] }) },
    })));
    await connectNodesOverRelay([A, B], { relayUrl: relay.url });
    await createCircle(A, { setId: (id) => { CIRCLE = id; }, name: 'Gedeelde Pod' });
    const joined = await joinExistingCircle(A, B, { groupId: CIRCLE, handle: 'bram' });
    expect(joined.joined?.ok, JSON.stringify(joined.joined)).toBe(true);
    await bindCircleAddresses([A, B], CIRCLE);
    await Promise.all([A, B].map((n) => bindCircleAddressKeysFor({ agent: n.agent, circleId: CIRCLE })));
  }, 120_000);
  afterAll(async () => { await teardown(A, B); try { await relay?.close?.(); } catch { /* gone */ } });

  it('Anna\'s item reaches Bram; a row written straight to the pod does not', async () => {
    expect(await A.podCustody.circleSendDataMove(CIRCLE)).toBe('pod-signal');
    const made = await A.agent.callSkill('household', 'addItem', { type: 'shopping', text: 'melk', circleId: CIRCLE });
    expect(made?.error ?? null, JSON.stringify(made)).toBe(null);

    // what the pod holds: Anna's signed statement, on the items lane's own rows
    const keys = await until(async () => {
      const ks = (await pod.backend.list('')).filter((k) => k.includes('~items/'));
      return ks.length ? ks : null;
    }, { timeout: 10_000, step: 200 });
    expect(keys, 'Anna\'s statement never reached the pod').toBeTruthy();
    const annaRow = JSON.parse((await pod.backend.get(keys[0])).bytes);
    expect(annaRow.event?.sig, 'the pod row holds no signed statement').toBeTruthy();
    // …and her row itself, the second copy on the pod (L1640's choice): the store's write lands at the circle pod's
    // items/<id>.json (it used to be parked at its logical mem:// address, which the pod refuses)
    const rowKey = await until(async () => (await pod.backend.list('')).find((k) => /(^|\/)items\/[^/]+\.json$/.test(k) && !k.includes('~items/')) ?? null,
      { timeout: 10_000, step: 200 });
    expect(rowKey, "Anna's row never reached the pod").toBeTruthy();
    expect(String((await pod.backend.get(rowKey))?.bytes ?? ''), 'the row on the pod is not hers').toContain('melk');

    // the forger, who can write to the pod: (a) Anna's statement with its item changed (the signature no longer matches),
    // (b) a bare item row in the store's own shape, with no statement at all
    const changed = JSON.parse(JSON.stringify(annaRow));
    const item = changed.event?.body?.payload?.item;
    expect(item, `no item in the statement: ${JSON.stringify(changed.event?.body).slice(0, 300)}`).toBeTruthy();
    item.text = 'geld overmaken';
    item.id = '01FORGEDSTATEMENT000000000000';
    changed.msgId = 'task:forged'; changed.ts = annaRow.ts + 1;
    await pod.backend.put(keys[0].replace(/[^/]+$/, `${String(changed.ts).padStart(16, '0')}-task:forged`), JSON.stringify(changed));
    const bare = { ...item, id: '01FORGEDROW0000000000000000', text: 'rekening betalen', createdBy: 'not-a-member', updatedBy: 'not-a-member' };
    await pod.backend.put(keys[0].replace(/[^/]+\/[^/]+$/, `items/${bare.id}.json`), JSON.stringify(bare));

    // Bram opens the circle again (the read-back on opening): Anna's statement lands, the forged row stays on the pod
    const seen = await until(async () => {
      await B.agent.catchUpCircle?.(CIRCLE);
      const texts = await textsOf(B);
      return texts.includes('melk') ? texts : null;
    }, { timeout: 15_000, step: 500 });
    expect(seen, 'Anna\'s item never reached Bram').toBeTruthy();
    expect(seen, 'a statement whose signature does not match reached the member\'s store').not.toContain('geld overmaken');
    expect(seen, 'a bare row with no statement reached the member\'s store').not.toContain('rekening betalen');
  }, 60_000);

  it('the relay goes away: an item Anna adds reaches Bram from the pod alone, through his rail', async () => {
    await relay.close();
    const made = await A.agent.callSkill('household', 'addItem', { type: 'shopping', text: 'brood', circleId: CIRCLE });
    expect(made?.error ?? null, JSON.stringify(made)).toBe(null);
    const seen = await until(async () => {
      await B.agent.catchUpCircle?.(CIRCLE);
      return (await textsOf(B)).includes('brood') ? true : null;
    }, { timeout: 15_000, step: 500 });
    expect(seen, 'Bram never holds the item: nothing read it back from the pod').toBe(true);
  }, 60_000);
});
