/**
 * A LIST WRITE THROUGH THE WAIST OPENS ITS CIRCLE FIRST. A write into a circle whose sync never ran on this device (a
 * write during boot, before the reopen reached that circle, or into a circle whose reopen failed) went into a store with
 * no sync running and stayed on this device. The agent's inner waist opens a circle a local-app call NAMES
 * (`args.circleId`); a call that names none means the circle the person is looking at (the shell's `activeCircle`), and
 * that one was not opened. The lists ops now open the circle an op writes into (`circleWriteTarget` reads it from the
 * manifest) through `openForWrite`, the agent's `ensureCircleSync`, which every composition hands in.
 *
 * Two real agents on one relay, each story its own: Bea's device has the circle open, Anna's has not; Bea has Anna's list.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { listsManifest } from '../../lists/manifest.js';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, pairCircle, bindCircleAddresses, until, teardown } from './support/pairRealAgents.js';
import { bindCircleAddressKeysFor } from '../src/v2/householdRosterPairing.js';
import { makeListsOps } from '../src/v2/listsOps.js';
import { rowAuthorFor } from '../src/v2/rowAuthor.js';

const booted = [];
const CATCH_UP_SETTLED_MS = 5_000;   // a test pause, not a tunable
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
  // ...and Bea's opening catch-up has been answered: a write made after it reaches her only through Anna's own sync
  await new Promise((r) => { setTimeout(r, CATCH_UP_SETTLED_MS); });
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

  it('reaches the other member when the call names the circle (the agent\'s own lists table)', async () => {
    const { A, B, G } = await annaAndBeaInOneCircle('named');
    await reaches(A, B, G, await A.agent.callSkill('lists', 'createList', { circleId: G, text: 'boodschappen' }));
  }, 180_000);
});
