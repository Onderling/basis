import { describe, it, expect } from 'vitest';
import { redeemMembershipCode, verifyMembershipCodeForPeer } from '../src/circleMembershipWriters.js';
import { joiner } from './support/joiner.js';

const cee = await joiner(); const dee = await joiner();

// The handle a joiner chose is recorded on the redemption row — which only the admitting device holds. The
// signed join is what every member folds, so the handle has to ride it too (both paths: the joiner's own
// device redeeming, and the admin's device confirming a remote joiner). Walked 2026-09-14: without this, only
// the admin ever saw a member's handle.

const GROUP = 'g1';
const fakeStore = () => {
  const items = [];
  return {
    items,
    listOpen: async ({ type } = {}) => (type === 'membership-code'
      ? [{ id: 'code-1', source: { groupId: GROUP, code: 'ABC', expiresAt: Date.now() + 60_000, issuedBy: 'webid:anne' } }]
      : []),
    addItems: async (arr, opts) => arr.map((it) => { const rec = { id: `id-${items.length}`, ...it, _actor: opts?.actor }; items.push(rec); return rec; }),
  };
};
const deps = (spine) => ({
  store: fakeStore(),
  members: { addMember: async () => {} },
  simulateSync: () => ({ synced: true }),
  grantKey: async () => {},
  emitSpine: async (s) => { spine.push(s); return s; },
  codeRedeemableNow: () => true,
  inviteRedemptionVerdict: async () => ({ allow: true, already: null }),
  INVITE_LIMIT_REACHED: 'invite-limit-reached',
  verifyCircleLink: () => false,
  withHandleClaim: async (_store, _group, _handle, fn) => fn(),
});

describe('the signed join carries the handle the joiner chose', () => {
  it('the joiner\'s own redeem emits join with peerDisplay', async () => {
    const spine = [];
    const r = await redeemMembershipCode(deps(spine), { a: { groupId: GROUP, code: 'ABC', peerDisplay: 'bee' }, from: 'webid:bob' });
    expect(r.error).toBeUndefined();
    const join = spine.find((s) => s.kind === 'join');
    expect(join?.subject).toBe('webid:bob');
    expect(join?.payload?.peerDisplay).toBe('bee');
  });

  it('the admin confirming a remote joiner emits join with the joiner\'s peerDisplay', async () => {
    const spine = [];
    const r = await verifyMembershipCodeForPeer(deps(spine), { a: { groupId: GROUP, code: 'ABC', ...cee.brings(GROUP), peerDisplay: 'cee' }, from: 'webid:anne' });
    expect(r.error).toBeUndefined();
    const join = spine.find((s) => s.kind === 'join');
    expect(join?.subject).toBe(cee.webid);
    expect(join?.payload?.peerDisplay).toBe('cee');
    expect(join?.payload?.joinPair).toEqual(cee.brings(GROUP).joinPair);
  });

  // what the joiner brings decides who may speak for them later: a join without it, or with somebody else's, or one
  // signed for another circle, is refused before anything is written
  it('a joiner who brings nothing of their own is refused, and nothing is written', async () => {
    for (const joinPair of [undefined, dee.brings(GROUP).joinPair, cee.brings('g2').joinPair]) {
      const spine = [];
      const keys = [];
      const d = { ...deps(spine), grantKey: async (g) => { keys.push(g); } };
      const r = await verifyMembershipCodeForPeer(d, { a: { groupId: GROUP, code: 'ABC', requesterWebid: cee.webid, joinPair, peerDisplay: 'cee' }, from: 'webid:anne' });
      expect(r).toEqual({ error: 'join-pair-missing' });
      expect([spine, keys, d.store.items]).toEqual([[], [], []]);
    }
  });

  it('no handle claimed → no peerDisplay on the join (absent, not empty)', async () => {
    const spine = [];
    await redeemMembershipCode(deps(spine), { a: { groupId: GROUP, code: 'ABC' }, from: 'webid:bob' });
    expect('peerDisplay' in (spine.find((s) => s.kind === 'join')?.payload ?? {})).toBe(false);
  });

  // the admission names the address it admits, proven: for a person whose key forked, the fold hears again only what
  // that address signs (rosterFold.js, the way back after a fork)
  it('the admin\'s join names the joiner\'s proven circle address, and never an unproven one', async () => {
    const spine = [];
    const proven = { ...deps(spine), verifyCircleLink: () => true };
    await verifyMembershipCodeForPeer(proven, { a: { groupId: GROUP, code: 'ABC', ...cee.brings(GROUP), circleAddress: 'addr-cee', circleAddressProof: 'p' }, from: 'webid:anne' });
    expect(spine.find((s) => s.kind === 'join')?.payload?.circleAddress).toBe('addr-cee');
    const unproven = [];
    await verifyMembershipCodeForPeer(deps(unproven), { a: { groupId: GROUP, code: 'ABC', ...dee.brings(GROUP), circleAddress: 'addr-dee', circleAddressProof: 'p' }, from: 'webid:anne' });
    expect('circleAddress' in (unproven.find((s) => s.kind === 'join')?.payload ?? {})).toBe(false);
  });
});
