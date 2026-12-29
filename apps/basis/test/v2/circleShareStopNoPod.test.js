/**
 * "Stop sharing" with no pod signed in (L2051). A canonical share made without a pod is a plain `shared-ref` in the
 * other circle (there is no share enforcement to grant through), so there is no key to rotate and no grant to take
 * back: the stop drops the pointer and its words say whoever opened it keeps what they saw. Only the stop buttons ask
 * for that (`wholeShare`); a revoke for one recipient (a member leaving, `/unshareitem <who>`) cannot be done by a
 * pointer, and still refuses. With a pod the canonical revoke is unchanged.
 */
import { describe, it, expect } from 'vitest';
import { makeCircleLists } from '@onderling/kring-host/circleLists';
import { shareItemAcrossCircles, revokeItemShare, revokeAllForMember, stopShareWords } from '../../src/v2/circleShare.js';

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

  it('a stop with no target circle named refuses (nothing to take it out of)', async () => {
    const { resolveService, itemId } = await sharedWithoutPod();
    const r = await revokeItemShare({ resolveService, enforcementFor: noPod, policyOf: canonical, itemId, fromCircleId: 'A', wholeShare: true });
    expect(r).toMatchObject({ ok: false, error: 'no-target' });
  });
});
