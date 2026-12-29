/**
 * A LIST WRITE THROUGH THE WAIST OPENS ITS CIRCLE FIRST. A write into a circle whose sync never ran on this device (a
 * write during boot, before the reopen reached that circle, or into a circle whose reopen failed) went into a store with
 * no sync running and stayed on this device. The agent's inner waist opens a circle a local-app call NAMES
 * (`args.circleId`); a call that names none means the circle the person is looking at (the shell's `activeCircle`), and
 * that one was not opened. The lists ops now open the circle an op writes into (`circleWriteTarget` reads it from the
 * manifest) through `openForWrite`, the agent's `ensureCircleSync`, which every composition hands in.
 *
 * Two real agents on one relay, each story its own: Bea's device has the circle open, Anna's has not; Bea has Anna's list.
 * Each story starts once Bea's own catch-up from Anna has been answered (the lane's answered event), so a list that
 * reaches her after that came through Anna's sync, not through that answer.
 *
 * And a row that did land before the sync ran (an open that failed): it is carried when a member next catches up from
 * this device, since the catch-up serves a signed snapshot of every row the store holds (`itemsRail.catchUpStatements`).
 */
import { describe, it, expect, afterEach } from 'vitest';
import { listsManifest } from '../../lists/manifest.js';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, pairCircle, bindCircleAddresses, until, teardown, readRoster } from './support/pairRealAgents.js';
import { makeCircleLists } from '@onderling/kring-host/circleLists';
import { bindCircleAddressKeysFor } from '../src/v2/householdRosterPairing.js';
import { makeListsOps } from '../src/v2/listsOps.js';
import { rowAuthorFor } from '../src/v2/rowAuthor.js';

const booted = [];
/**
 * Bea asks Anna for the circle's items she lacks (the lane's catch-up, as a member's open or reconnect asks), and this
 * waits for the answer itself: the lane says it was answered (`restoreCatchUpAnswered`, which every lane's answer calls).
 */
async function catchUpFrom(B, A, G) {
  const lane = B.agent.itemsRail?.entryKind;
  const was = B.agent.restoreCatchUpAnswered;
  let done; const answered = new Promise((go) => { done = go; });
  B.agent.restoreCatchUpAnswered = (circleId, kind, ...rest) => {
    if (circleId === G && kind === lane) done(true);
    return was?.(circleId, kind, ...rest);
  };
  try {
    const annaRef = A.agent.circleSelf(G)?.webid;
    const row = (await readRoster(B, G)).find((m) => m?.webid === annaRef);
    await B.itemsCatchUp.requestFrom(row?.circleAddress ?? A.pubKey, G);
    const got = await Promise.race([answered, new Promise((go) => { setTimeout(() => go(false), 30_000); })]);
    expect(got, 'Anna did not answer Bea\'s catch-up').toBe(true);
  } finally { B.agent.restoreCatchUpAnswered = was; }
}
async function annaAndBeaInOneCircle(tag) {
  const relay = await startJourneyRelay();
  const A = await bootRealAgentNode(`anna-${tag}`, { itemsLane: true });
  const B = await bootRealAgentNode(`bea-${tag}`, { itemsLane: true });
  booted.push({ relay, A, B });
  await connectNodesOverRelay([A, B], { relayUrl: relay.url });
  let G;
  await pairCircle(A, B, { setId: (id) => { G = id; }, name: 'Samen', handle: 'bea' });
  await bindCircleAddresses([A, B], G);
  await Promise.all([A, B].map((n) => bindCircleAddressKeysFor({ agent: n.agent, circleId: G })));
  // Bea's device has the circle open (as a shell does on circle-open); Anna's never opened it
  await B.agent.ensureCircleSync(G);
  // ...and Bea's catch-up from Anna has been answered: a write made after it reaches her only through Anna's own sync
  await catchUpFrom(B, A, G);
  return { A, B, G };
}
const idsIn = async (node, G) => ((await node.agent.circleStoreFor(G)?.list?.()) ?? []).map((it) => it?.id);
const reaches = async (A, B, G, made) => {
  expect(made?.ok, `the list: ${JSON.stringify(made)}`).toBe(true);
  expect(await idsIn(A, G), 'the list is not in Anna\'s circle store').toContain(made.itemId);
  expect(await until(async () => ((await idsIn(B, G)).includes(made.itemId) ? true : null), { timeout: 30_000, step: 500 }), `Bea has the list: ${JSON.stringify(await idsIn(B, G))}`).toBe(true);
};

describe('a list write through the waist into a circle whose sync never ran on this device', () => {
  afterEach(async () => {
    for (const { relay, A, B } of booted.splice(0)) { await teardown(A, B); await relay?.close?.(); }
  });

  it('reaches the other member when the call names no circle and means the one the person is looking at', async () => {
    const { A, B, G } = await annaAndBeaInOneCircle('active');
    // the lists table as both shells mount it (circleApp `listsOpsForShell`, phoneAppOps): the circle store, opened before a write
    A.agent.mountAppOps('lists', makeListsOps({
      storeFor: (circleId) => A.agent.circleStoreFor(circleId),
      openForWrite: (circleId) => A.agent.ensureCircleSync(circleId),
      t: (k) => k,
      activeCircle: () => G,
      localActor: rowAuthorFor({ circleSelf: (circleId) => A.agent.circleSelf?.(circleId) ?? null }),
    }), listsManifest);
    await reaches(A, B, G, await A.agent.callSkill('lists', 'createList', { text: 'boodschappen' }));
  }, 180_000);

  it('a row that landed before the sync ran reaches the other member at her next catch-up from this device', async () => {
    const { A, B, G } = await annaAndBeaInOneCircle('before');
    // written straight into Anna's circle store, no open: what an open that failed leaves behind
    const lists = makeCircleLists({ storeFor: (circleId) => A.agent.circleStoreFor(circleId) });
    const row = await lists.createList(G, 'oud', A.agent.circleSelf(G)?.webid ?? A.pubKey);
    expect(await idsIn(B, G), 'the row was fanned: this story is about one that was not').not.toContain(row.id);
    await catchUpFrom(B, A, G);
    expect(await until(async () => ((await idsIn(B, G)).includes(row.id) ? true : null), { timeout: 15_000, step: 500 }), `Bea has the row: ${JSON.stringify(await idsIn(B, G))}`).toBe(true);
  }, 180_000);

  it('reaches the other member when the call names the circle (the agent\'s own lists table)', async () => {
    const { A, B, G } = await annaAndBeaInOneCircle('named');
    await reaches(A, B, G, await A.agent.callSkill('lists', 'createList', { circleId: G, text: 'boodschappen' }));
  }, 180_000);
});
