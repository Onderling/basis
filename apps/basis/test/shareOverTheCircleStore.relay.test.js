/**
 * A SHARE OVER THE LISTS SERVICE THE SHELLS BUILD. Web builds a circle's lists service over the circle's own store
 * (`makeCircleLists({ storeFor: id => agent.circleStoreFor(id) })`, circleApp.js `getDefaultCircleLists`), and so does
 * the phone now. Such a service has no private registry (`stores` is null), and every share op read only `stores`:
 * a share answered 'no-stores' and the share lists were empty, on web since lists moved onto the circle store. The ops
 * now read the store through `circleStoreOf`. Two real agents on one relay: Anna shares an item from a circle of her
 * own into the one Bea is in, through the service both shells compose (`circleListsOverAgent`); Bea has the share.
 *
 * Anna's device has NOT opened the target circle's sync: a share made during boot, before the reopen reached that circle,
 * or into a circle whose reopen failed. The share opens the circle before it writes (`agent.ensureCircleSync`, as
 * `hostCircles.storeFor({ write: true })` does for a post); without that the pointer stays on Anna's device.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { makeCircleLists } from '@onderling/kring-host/circleLists';
import { circleListsOverAgent } from '../src/v2/circleListsService.js';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, pairCircle, bindCircleAddresses, createCircle, until, teardown } from './support/pairRealAgents.js';
import { shareItemAcrossCircles, listSharedResolved, listOutboundShares } from '../src/v2/circleShare.js';
import { bindCircleAddressKeysFor } from '../src/v2/householdRosterPairing.js';

describe('a share through the lists service the shells build over the circle store', () => {
  let relay; let A; let B;
  afterAll(async () => { await teardown(A, B); await relay?.close?.(); });   // only the first story boots anything

  it('lands in the target circle\'s store and Bea has it; the share lists see it', async () => {
    relay = await startJourneyRelay();
    A = await bootRealAgentNode('anna-sh', { itemsLane: true });
    B = await bootRealAgentNode('bea-sh', { itemsLane: true });
    await connectNodesOverRelay([A, B], { relayUrl: relay.url });
    let G; let S;
    await pairCircle(A, B, { setId: (id) => { G = id; }, name: 'Samen', handle: 'bea' });
    await bindCircleAddresses([A, B], G);   // the circle addresses the items lane fans to (as a shell binds them)
    await Promise.all([A, B].map((n) => bindCircleAddressKeysFor({ agent: n.agent, circleId: G })));
    await createCircle(A, { setId: (id) => { S = id; }, name: 'Eigen' });
    // Bea's device has the circle open (its sync wired, as a shell does on circle-open); Anna's has only her own circle
    // open: the target circle's sync never ran on her device
    await B.agent.ensureCircleSync(G);
    await A.agent.ensureCircleSync(S);

    // the service as both shells compose it
    const svc = circleListsOverAgent(() => A.agent);
    const resolveService = async () => svc;
    const policyOf = async () => ({ sharePosture: 'canonical', storagePosture: 'p0' });   // a circle that shares, unsealed
    const own = await svc.createList(S, 'te delen', A.pubKey);

    const done = await shareItemAcrossCircles({ resolveService, policyOf, itemId: own.id, fromCircleId: S, toCircleId: G, by: A.pubKey });
    expect(done?.ok, `the share: ${JSON.stringify(done)}`).toBe(true);
    expect((await listOutboundShares({ resolveService, fromCircleId: S, circleIds: [G] })).map((o) => o.itemId), 'the outbound share list is empty').toContain(own.id);
    const resolved = await listSharedResolved({ resolveService, circleId: G });
    expect(resolved.map((r) => r.ref?.sourceId), 'the shared-items list is empty').toContain(own.id);

    const refsIn = async (node) => ((await node.agent.circleStoreFor(G)?.list?.()) ?? [])
      .filter((it) => it?.type === 'shared-ref').map((it) => it.sourceId);
    expect(await until(async () => ((await refsIn(B)).includes(own.id) ? true : null), { timeout: 30_000, step: 500 }), `Bea has the share: ${JSON.stringify(await refsIn(B))}`).toBe(true);
  }, 180_000);

  it('a service over the circle store with no store yet answers "no store", it does not throw', async () => {
    const svc = makeCircleLists({ storeFor: () => null });   // the agent is not up
    const r = await shareItemAcrossCircles({ resolveService: async () => svc, policyOf: async () => ({ sharePosture: 'canonical' }), itemId: 'i', fromCircleId: 'c1', toCircleId: 'c2', by: 'me' });
    expect(r).toMatchObject({ ok: false, error: 'no-stores' });
    expect(await listSharedResolved({ resolveService: async () => svc, circleId: 'c2' })).toEqual([]);
  });
});
