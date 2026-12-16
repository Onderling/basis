import { describe, it, expect } from 'vitest';
import { verifyMembershipCodeForPeer, signHeldJoins } from '../src/circleMembershipWriters.js';
import { joiner } from './support/joiner.js';

const dana = await joiner();

// A restored device whose history in a circle has not answered signs nothing there, so a newcomer it admits meanwhile
// gets a redemption row but no signed join. The row keeps the join's payload; when the lane is freed, the join is
// signed from it, once, with the same payload it would have had.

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
const deps = (emitSpine) => ({
  store: fakeStore(),
  members: { addMember: async () => {} },
  simulateSync: () => ({ synced: true }),
  grantKey: async () => {},
  emitSpine,
  codeRedeemableNow: () => true,
  inviteRedemptionVerdict: async () => ({ allow: true, already: null }),
  INVITE_LIMIT_REACHED: 'invite-limit-reached',
  verifyCircleLink: () => false,
  withHandleClaim: async (_store, _group, _handle, fn) => fn(),
});

async function heldRedeem() {
  const d = deps(async () => null);   // the hold: the rail signs nothing
  const r = await verifyMembershipCodeForPeer(d, { a: { groupId: GROUP, code: 'ABC', ...dana.brings(GROUP), peerDisplay: 'dana', rulesAccepted: 'v1' }, from: 'webid:anne' });
  expect(r.error).toBeUndefined();
  expect(r.joinStatement).toBeUndefined();
  return d.store.items;
}

describe('a join the restore\'s hold kept back is signed when the lane is freed', () => {
  it('signs it from the redemption row, with the payload it would have had', async () => {
    const rows = await heldRedeem();
    const spine = [];
    const { signed } = await signHeldJoins({ rows: async () => rows, laneBodies: () => [], emitSpine: async (s) => { spine.push(s); return s; } }, { circleId: GROUP, selfRef: 'webid:anne' });
    expect(signed).toHaveLength(1);
    expect(spine[0]).toMatchObject({ kind: 'join', circleId: GROUP, subject: dana.webid, actor: 'webid:anne' });
    expect(spine[0].payload).toMatchObject({ redemptionRef: rows[0].id, peerDisplay: 'dana', rulesAccepted: 'v1', joinPair: dana.brings(GROUP).joinPair });
    expect(Number.isFinite(spine[0].payload.at)).toBe(true);
  });

  it('signs nothing when a join for that person is on the lane already, or the row is another admin\'s', async () => {
    const rows = await heldRedeem();
    const spine = [];
    const emitSpine = async (s) => { spine.push(s); return s; };
    expect((await signHeldJoins({ rows: async () => rows, laneBodies: () => [{ kind: 'join', subject: dana.webid }], emitSpine }, { circleId: GROUP, selfRef: 'webid:anne' })).signed).toHaveLength(0);
    expect((await signHeldJoins({ rows: async () => rows, laneBodies: () => [], emitSpine }, { circleId: GROUP, selfRef: 'webid:cas' })).signed).toHaveLength(0);
    expect((await signHeldJoins({ rows: async () => rows, laneBodies: () => [], emitSpine }, { circleId: 'other', selfRef: 'webid:anne' })).signed).toHaveLength(0);
    expect(spine).toHaveLength(0);
  });

  it('signs nothing when the person LEFT while the join was held: a late join would admit them again', async () => {
    const rows = await heldRedeem();
    const spine = [];
    const r = await signHeldJoins({ rows: async () => rows, laneBodies: () => [{ kind: 'leave', subject: dana.webid, author: 'dana-address' }], emitSpine: async (s) => { spine.push(s); return s; } }, { circleId: GROUP, selfRef: 'webid:anne' });
    expect(r.signed).toHaveLength(0);
    expect(spine).toHaveLength(0);
  });

  it('signs nothing when another admin EVICTED the person while the join was held', async () => {
    const rows = await heldRedeem();
    const spine = [];
    const r = await signHeldJoins({ rows: async () => rows, laneBodies: () => [{ kind: 'evict', subject: dana.webid, author: 'cas-address' }], emitSpine: async (s) => { spine.push(s); return s; } }, { circleId: GROUP, selfRef: 'webid:anne' });
    expect(r.signed).toHaveLength(0);
    expect(spine).toHaveLength(0);
  });

  it('what decides nothing about her membership does not stop it: her member-props, another person\'s leave', async () => {
    const rows = await heldRedeem();
    const r = await signHeldJoins({ rows: async () => rows, laneBodies: () => [{ kind: 'member-props', subject: dana.webid }, { kind: 'leave', subject: 'webid:eve' }], emitSpine: async (s) => s }, { circleId: GROUP, selfRef: 'webid:anne' });
    expect(r.signed).toHaveLength(1);
  });

  it('a join still held is not counted as signed, and is tried again on the next answer', async () => {
    const rows = await heldRedeem();
    expect((await signHeldJoins({ rows: async () => rows, laneBodies: () => [], emitSpine: async () => null }, { circleId: GROUP, selfRef: 'webid:anne' })).signed).toHaveLength(0);
    expect((await signHeldJoins({ rows: async () => rows, laneBodies: () => [], emitSpine: async (s) => s }, { circleId: GROUP, selfRef: 'webid:anne' })).signed).toHaveLength(1);
  });
});
