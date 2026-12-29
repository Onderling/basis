/**
 * "Stop sharing" with no pod signed in (L2051). A canonical share made without a pod is a plain `shared-ref` in the
 * other circle (there is no share enforcement to grant through), so there is no key to rotate and no grant to take
 * back: the stop drops the pointer and its words say whoever opened it keeps what they saw. Only the stop buttons ask
 * for that (`wholeShare`); a revoke for one recipient (a member leaving, `/unshareitem <who>`) cannot be done by a
 * pointer, and still refuses. With a pod the canonical revoke is unchanged.
 */
import { describe, it, expect } from 'vitest';
import { makeCircleLists } from '@onderling/kring-host/circleLists';
import { shareItemAcrossCircles, revokeItemShare, revokeAllForMember, stopShareWords, adminOutboundShares, outboundRowWords } from '../../src/v2/circleShare.js';

const canonical = async () => ({ sharePosture: 'canonical', storagePosture: 'p0' });
const noPod = async () => null;

async function sharedWithoutPod() {
  const svc = makeCircleLists();
  const resolveService = async () => svc;
  const src = await svc.createList('A', 'boodschappen', 'me');
  const r = await shareItemAcrossCircles({ resolveService, enforcementFor: noPod, policyOf: canonical, itemId: src.id, fromCircleId: 'A', toCircleId: 'B', by: 'me' });
  expect(r.ok, `the share without a pod is made (${r.error})`).toBe(true);
  expect(await svc.stores.getStore('B').listByType('shared-ref')).toHaveLength(1);
  return { svc, resolveService, itemId: src.id };
}

describe('stop sharing with no pod signed in', () => {
  it('the stop button takes the share out of the other circle, and says it is not a take-back', async () => {
    const { svc, resolveService, itemId } = await sharedWithoutPod();
    const r = await revokeItemShare({ resolveService, enforcementFor: noPod, policyOf: canonical, itemId, fromCircleId: 'A', toCircleId: 'B', wholeShare: true });
    expect(r).toMatchObject({ ok: true, pointerOnly: true });
    expect(await svc.stores.getStore('B').listByType('shared-ref'), 'the pointer is gone').toHaveLength(0);
    expect(stopShareWords(r, { itemId, toCircleId: 'B' }).key).toBe('circle.share.taken_out');
  });

  it('the source item itself stays in its own circle', async () => {
    const { svc, resolveService, itemId } = await sharedWithoutPod();
    await revokeItemShare({ resolveService, enforcementFor: noPod, policyOf: canonical, itemId, fromCircleId: 'A', toCircleId: 'B', wholeShare: true });
    expect((await svc.stores.getStore('A').list()).map((i) => i.id)).toContain(itemId);
  });

  it('a revoke for one recipient (a member leaving) still refuses: a pointer cannot leave one person out', async () => {
    const { svc, resolveService } = await sharedWithoutPod();
    const res = await revokeAllForMember({ resolveService, enforcementFor: noPod, policyOf: canonical, fromCircleId: 'A', circleIds: ['A', 'B'], recipient: 'did:leaver' });
    expect(res.revoked).toBe(0);
    expect(res.failed.map((f) => f.error)).toEqual(['no-canonical-enforcement']);
    expect(await svc.stores.getStore('B').listByType('shared-ref'), 'the others keep the share').toHaveLength(1);
  });

  it('a SEALED circle whose enforcement is not there right now (pod session expired) refuses, and keeps the pointer', async () => {
    // a sealed circle's share was made with a pod grant; dropping only the pointer would leave the grant and hide the
    // share from the admin screen, so the real revoke could never be done
    const svc = makeCircleLists();
    const resolveService = async () => svc;
    const src = await svc.createList('A', 'geheim', 'me');
    await svc.stores.getStore('B').put({ type: 'shared-ref', sourceCircle: 'A', sourceId: src.id, sourceType: 'list' }, { by: 'me' });
    const sealed = async () => ({ sharePosture: 'canonical', storagePosture: 'p2' });
    const r = await revokeItemShare({ resolveService, enforcementFor: noPod, policyOf: sealed, itemId: src.id, fromCircleId: 'A', toCircleId: 'B', wholeShare: true });
    expect(r).toMatchObject({ ok: false, error: 'needs-pod' });
    expect(await svc.stores.getStore('B').listByType('shared-ref'), 'the pointer stays').toHaveLength(1);
    expect(stopShareWords(r, { itemId: src.id, toCircleId: 'B' }).key).toBe('circle.share.stop_needs_pod');
  });

  it('a COPY share of an unsealed circle can be stopped too: the admin offers it, and the stop drops the pointer', async () => {
    const svc = makeCircleLists();
    const resolveService = async () => svc;
    const copyPolicy = async () => ({ sharePosture: 'copy', storagePosture: 'p0' });
    const src = await svc.createList('A', 'recept', 'me');
    const made = await shareItemAcrossCircles({ resolveService, enforcementFor: noPod, policyOf: copyPolicy, itemId: src.id, fromCircleId: 'A', toCircleId: 'B', by: 'me' });
    expect(made.ok, `the copy share is made (${made.error})`).toBe(true);
    const out = await adminOutboundShares({ resolveService, fromCircleId: 'A', circleIds: ['A', 'B'], policy: await copyPolicy() });
    expect(out.revocable, 'the admin offers Stop sharing').toBe(true);
    expect(out.shares).toHaveLength(1);
    const r = await revokeItemShare({ resolveService, enforcementFor: noPod, policyOf: copyPolicy, itemId: out.shares[0].itemId, fromCircleId: 'A', toCircleId: 'B', wholeShare: true });
    expect(r).toMatchObject({ ok: true, pointerOnly: true });
    expect(await svc.stores.getStore('B').listByType('shared-ref')).toHaveLength(0);
  });

  it('a SEALED copy share is still not offered (a separate sealed object, as before)', async () => {
    const out = await adminOutboundShares({ resolveService: async () => null, fromCircleId: 'A', circleIds: [], policy: { sharePosture: 'copy', storagePosture: 'p2' } });
    expect(out.revocable).toBe(false);
  });

  it('the admin row and the stop say the item\'s text and the circle\'s name, not their ids', async () => {
    const { resolveService, itemId } = await sharedWithoutPod();
    const out = await adminOutboundShares({ resolveService, fromCircleId: 'A', circleIds: ['A', 'B'], policy: await canonical(), circleNames: { B: 'Samen' } });
    expect(outboundRowWords(out.shares[0]).params).toEqual({ item: 'boodschappen', circle: 'Samen' });
    const r = await revokeItemShare({ resolveService, enforcementFor: noPod, policyOf: canonical, itemId, fromCircleId: 'A', toCircleId: 'B', wholeShare: true });
    expect(stopShareWords(r, out.shares[0]).params).toEqual({ item: 'boodschappen', circle: 'Samen' });
    expect(stopShareWords({ ok: true }, out.shares[0]).params).toEqual({ item: 'boodschappen', recipient: 'Samen' });
  });

  it('a policy the shell could not read comes as {} (both shells): it is not taken as unsealed, the pointer stays', async () => {
    const { svc, resolveService, itemId } = await sharedWithoutPod();
    const unreadAsEmpty = async () => ({});   // web _circlePolicy and the phone's _defaultPolicyOf on a miss or a throw
    const r = await revokeItemShare({ resolveService, enforcementFor: noPod, policyOf: unreadAsEmpty, itemId, fromCircleId: 'A', toCircleId: 'B', wholeShare: true });
    expect(r.ok).toBe(false);
    expect(await svc.stores.getStore('B').listByType('shared-ref'), 'the pointer stays').toHaveLength(1);
    const out = await adminOutboundShares({ resolveService, fromCircleId: 'A', circleIds: ['A', 'B'], policy: {} });
    expect(out.revocable, 'the admin offers Stop on a policy it did not read').toBe(false);
  });

  it('a policy that cannot be read is not taken as unsealed: the pointer stays', async () => {
    const { svc, resolveService, itemId } = await sharedWithoutPod();
    const unread = async () => { throw new Error('policy store down'); };
    const r = await revokeItemShare({ resolveService, enforcementFor: noPod, policyOf: unread, itemId, fromCircleId: 'A', toCircleId: 'B', wholeShare: true });
    expect(r.ok).toBe(false);
    expect(await svc.stores.getStore('B').listByType('shared-ref'), 'the pointer stays').toHaveLength(1);
  });

  it('a stop with no target circle named refuses (nothing to take it out of)', async () => {
    const { resolveService, itemId } = await sharedWithoutPod();
    const r = await revokeItemShare({ resolveService, enforcementFor: noPod, policyOf: canonical, itemId, fromCircleId: 'A', wholeShare: true });
    expect(r).toMatchObject({ ok: false, error: 'no-target' });
  });
});
