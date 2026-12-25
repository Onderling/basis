/**
 * A REMOVAL GOVERNANCE ENACTED CARRIES ITS DECISION ON THE EVICT STATEMENT: the proposal that decided it and the
 * settings version the enacting device held, so every member's roster fold can judge it by the circle's rule (the
 * receiver gate). An admin's removal without a decision carries neither (the gate judges it by the rule now).
 */
import { describe, it, expect } from 'vitest';
import { removeMember } from '../src/circleMembershipWriters.js';

function deps(spoken) {
  return {
    store: null, members: null, revokeKey: async () => ({ ok: true }), isCircleAdmin: (r) => r === 'admin',
    emitSpine: async (act) => { spoken.push(act); return { ok: true }; },
    circleRoleOf: async () => 'admin',
  };
}

describe('the evict statement carries the decision', () => {
  it('with a proposal and a settings version: both ride the payload', async () => {
    const spoken = [];
    await removeMember(deps(spoken), { a: { groupId: 'c1', memberWebid: 'm0', proposalId: 'p9', policyVersion: 3 }, from: 'a0' });
    const evict = spoken.find((s) => s.kind === 'evict');
    expect(evict.payload).toEqual({ proposalId: 'p9', policyVersion: 3 });
  });
  it('the answer says whether the circle\'s key changed, where the key side knows', async () => {
    const act = (revokeKey) => removeMember({ ...deps([]), revokeKey }, { a: { groupId: 'c1', memberWebid: 'm0' }, from: 'a0' });
    expect(await act(async () => ({ keyChange: 'not-changed' }))).toMatchObject({ revoked: true, told: true, keyChange: 'not-changed' });
    expect(await act(async () => null)).not.toHaveProperty('keyChange');
  });
  it('nothing was signed (a restored device whose history has not answered): refused, and the key does not change', async () => {
    for (const emitSpine of [async () => null, async () => { throw new Error('no signer'); }]) {
      let rotated = 0;
      const r = await removeMember({ ...deps([]), emitSpine, revokeKey: async () => { rotated += 1; return { keyChange: 'changed' }; } }, { a: { groupId: 'c1', memberWebid: 'm0' }, from: 'a0' });
      expect(r).toEqual({ error: 'not-signed' });
      expect(rotated, 'the key changed for a removal nobody will hear of').toBe(0);
    }
  });
  it('without a decision: no payload (judged by the rule now)', async () => {
    const spoken = [];
    await removeMember(deps(spoken), { a: { groupId: 'c1', memberWebid: 'm0' }, from: 'a0' });
    expect(spoken.find((s) => s.kind === 'evict').payload).toBeUndefined();
  });
});
