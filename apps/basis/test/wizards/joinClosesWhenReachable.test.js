/**
 * THE JOIN SHEET CLOSES WHEN THE CIRCLE IS REACHABLE, not when this device's restore list has been written.
 *
 * On a phone the circle was reachable 7 s after the press and the sheet stayed on "connecting" for about 7 s more,
 * waiting for one record in the list a restore reads. Creating a circle does not wait for that record either: the next
 * boot writes one that is missing (restoreListHeal.js). One join does wait: with a name chosen for this circle alone,
 * which the person is told about when it cannot be kept. That write starts beside the reachability work, not after it.
 */
import { describe, it, expect, vi } from 'vitest';
import { finalSubmit, typeJoinName } from '../../src/core/wizards/joinGroupState.js';

const CIRCLE = 'kring-1';
const defer = () => { let resolve; let reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const turns = () => new Promise((r) => { setTimeout(r, 20); });

function join({ typed = null } = {}) {
  const order = []; const write = defer(); const reach = defer(); const records = [];
  const state = { invite: { kind: 'membershipCode', code: 'C1', groupId: CIRCLE }, profileName: 'Bea', handle: 'Bea' };
  if (typed) typeJoinName(state, typed);
  const callSkill = async (_app, op, args) => {
    if (op === 'redeemMembershipCode') { order.push('redeemed'); return { ok: true, groupId: args.groupId }; }
    if (op === 'setProfileCircleMembership') { order.push('write'); records.push(args); return write.promise; }
    if (op === 'getPersonaRelease') return { released: {} };
    return { ok: true };
  };
  let out = null;
  const done = finalSubmit({ state, callSkill, circleAddressFor: () => 'addr-1', onJoined: () => { order.push('reach'); return reach.promise; } }).then((r) => { out = r; return r; });
  return { order, write, reach, records, done, out: () => out };
}

describe('the join sheet closes when the circle is reachable', () => {
  it('a join under the persona\'s own name does not wait for the restore list, and its record is written', async () => {
    const j = join();
    await turns(); expect(j.out(), 'not before the circle is reachable').toBeNull();
    j.reach.resolve(); await turns();
    expect(j.out()?.result).toMatchObject({ groupId: CIRCLE });
    expect(j.out().state).toMatchObject({ submitting: false, submitStage: null });
    expect(j.records).toEqual([{ id: 'default', circleId: CIRCLE, handle: 'Bea', address: 'addr-1' }]);
  });

  it('a record that fails is said in the log and never fails the join', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const j = join();
    j.reach.resolve(); await j.done; j.write.reject(new Error('store down')); await turns();
    expect(j.out().state.submitError ?? null).toBeNull();
    expect(warn.mock.calls.flat().join(' ')).toMatch(/\[restore-data\].*store down/);
    warn.mockRestore();
  });

  it('a name chosen for this circle: the join still waits for its record, which starts beside the reachability work', async () => {
    const j = join({ typed: 'Masker' });
    await turns();
    expect(j.order, 'both are under way').toEqual(expect.arrayContaining(['redeemed', 'write', 'reach']));
    j.reach.resolve(); await turns();
    expect(j.out(), 'reachable, but the name is not kept yet').toBeNull();
    j.write.resolve({ ok: true }); await j.done;
    expect(j.out().result).toMatchObject({ groupId: CIRCLE });
    expect(j.records[0].chosenName.handle).toBe('Masker');
  });
});
