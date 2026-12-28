/**
 * THE PHONE'S CIRCLE LISTS ARE THE CIRCLE'S OWN STORE (web parity). The lists service the phone's share ops and share
 * screen use (`getCircleLists` in circlePods.js) was a private AsyncStorage store of its own: what a share wrote there
 * reached no other member, and was not even in the circle's own store on the same phone. Web's is the circle's store
 * (`makeCircleLists({ storeFor: id => agent.circleStoreFor(id) })`). Two phones on one relay, no pod: what Anna's phone
 * writes through that service lands in her circle store, and Bram's phone has it.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { startJourneyRelay } from '../../basis/test/support/testRelay.js';
import { createCircle, joinExistingCircle, until } from '../../basis/test/support/pairRealAgents.js';
import { policyPatchFromState } from '../../basis/src/core/wizards/createGroupState.js';
import { bootMobileNode } from './support/mobileNode.js';

describe('the phone\'s circle lists service is the circle\'s own store', () => {
  let relay; let anna; let bram; let G;
  afterAll(async () => {
    for (const n of [anna, bram]) { try { await n?.dispose?.(); } catch { /* */ } }
    try { await relay?.close?.(); } catch { /* */ }
  });

  it('a list Anna\'s phone writes through it is in her circle store, and Bram\'s phone has it', async () => {
    relay = await startJourneyRelay();
    anna = await bootMobileNode({ name: 'anna', relayUrl: relay.url });
    const { state: made } = await createCircle(anna, { setId: (id) => { G = id; }, name: 'Straat', handle: 'anna' });
    await anna.persistPolicy(G, policyPatchFromState(made));
    await anna.openCircle(G);
    await anna.bundle.registerCirclePresence?.([G]);
    bram = await bootMobileNode({ name: 'bram', relayUrl: relay.url });
    bram.sendPeerRedeem = bram.bundle.sendPeerRedeem; bram.onJoined = bram.bundle.onCircleJoined;
    const j = await joinExistingCircle(anna, bram, { groupId: G, handle: 'bram' });
    expect(j.joined?.ok, JSON.stringify(j.joined)).toBe(true);
    expect(await until(async () => (await bram.policyOf(G))?.storagePosture != null, { timeout: 30_000, step: 500 }), 'Bram holds the circle\'s policy').toBe(true);
    await bram.openCircle(G);

    const svc = await anna.circleLists(G);
    const list = await svc.createList(G, 'boodschappen', 'anna');
    expect(list?.id, 'the list was made').toBeTruthy();
    const idsIn = async (node) => ((await node.agent.circleStoreFor(G)?.list?.()) ?? []).map((it) => it?.id);
    expect(await idsIn(anna), 'the list is not in Anna\'s circle store: the lists service is a store of its own').toContain(list.id);
    expect(await until(async () => ((await idsIn(bram)).includes(list.id) ? true : null), { timeout: 30_000, step: 500 }), `Bram's phone has the list: ${JSON.stringify(await idsIn(bram))}`).toBe(true);
  }, 240_000);

  // THE SHARE DOORS A PERSON USES ON THE PHONE: the share screen's list of what can be shared (`loadShareableItems`)
  // and the share itself (`shareItemIntoCircle`), both over the real `getCircleLists`. The share is made on Anna's phone,
  // from a circle of her own into the one Bram is in; Bram's phone has the pointer it wrote. A stand-in policy says the
  // source circle shares (canonical, not sealed): the sealed posture needs a pod to share at all, a separate question.
  it('a share made on Anna\'s phone is offered by the share screen and reaches Bram\'s phone', async () => {
    expect(anna && bram, 'the first story set the circle up').toBeTruthy();
    let S;
    await createCircle(anna, { setId: (id) => { S = id; }, name: 'Eigen', handle: 'anna' });
    const shares = { sharePosture: 'canonical', storagePosture: 'p0' };
    const policyOf = async () => shares;
    const own = await (await anna.circleLists(S)).createList(S, 'te delen', 'anna');

    const offered = await anna.share.loadShareableItems({ circleId: S, policy: shares });
    expect(offered.map((it) => it.id), 'the share screen offers nothing: it reads no store').toContain(own.id);

    const done = await anna.share.shareItemIntoCircle({ itemId: own.id, fromCircleId: S, toCircleId: G, policyOf });
    expect(done?.ok, `the share: ${JSON.stringify(done)}`).toBe(true);
    const refsIn = async (node) => ((await node.agent.circleStoreFor(G)?.list?.()) ?? [])
      .filter((it) => it?.type === 'shared-ref').map((it) => it.sourceId);
    expect(await refsIn(anna), 'the share\'s pointer is not in the target circle\'s store').toContain(own.id);
    expect(await until(async () => ((await refsIn(bram)).includes(own.id) ? true : null), { timeout: 30_000, step: 500 }), `Bram's phone has the share: ${JSON.stringify(await refsIn(bram))}`).toBe(true);
  }, 240_000);
});
