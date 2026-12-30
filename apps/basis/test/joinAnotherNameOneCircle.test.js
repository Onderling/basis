/**
 * ANOTHER NAME IN ONE CIRCLE (the join fold's optional mask; decision 2026-11-06; Frits 2026-11-30: one persona name
 * everywhere, another only by choice). Measured in the browser before this: the typed name renamed the person in every
 * circle, because the join wrote it onto the persona (`setMyHandle`) and the persona's name is said on every roster.
 * Now: a person whose persona HAS a name and who types another one joins with it in that circle only (the redeem
 * carries it, the circle's record keeps it as chosen); the persona is not renamed. A persona with NO name takes the
 * typed name as its name, as before.
 */
import { describe, it, expect, vi } from 'vitest';
import { finalSubmit, typeJoinName } from '../src/core/wizards/joinGroupState.js';

const CIRCLE = 'twee-1';

function makeCallSkill() {
  const calls = [];
  const callSkill = vi.fn(async (app, op, args) => {
    calls.push({ op, args });
    if (op === 'redeemMembershipCode') return { ok: true, groupId: args.groupId };
    if (op === 'getPersonaRelease') return { released: {} };
    return { ok: true };
  });
  return { callSkill, calls, of: (op) => calls.filter((c) => c.op === op).map((c) => c.args) };
}

// the wizard's fold: the name is TYPED through `typeJoinName`, as both shells do for every keystroke
const stateWith = ({ profileName, typed }) => {
  const state = { invite: { kind: 'membershipCode', code: 'C1', groupId: CIRCLE }, profileName, handle: '' };
  if (typed) typeJoinName(state, typed);
  return state;
};

describe('the join fold\'s other name stays in that one circle', () => {
  it('persona named "Bea", "Masker" typed: the redeem carries Masker, the persona is NOT renamed, the record keeps it as chosen', async () => {
    const { callSkill, of } = makeCallSkill();
    const { state } = await finalSubmit({ state: stateWith({ profileName: 'Bea', typed: 'Masker' }), callSkill, circleAddressFor: () => 'addr-twee' });
    expect(state.submitError ?? null).toBeNull();
    expect(of('redeemMembershipCode')[0].peerDisplay).toBe('Masker');
    expect(of('setMyHandle')).toEqual([]);
    expect(of('setProfileCircleMembership')[0]).toMatchObject({ circleId: CIRCLE, handle: 'Masker', address: 'addr-twee', chosenName: { handle: 'Masker' } });
    expect(Number.isFinite(of('setProfileCircleMembership')[0].chosenName.at)).toBe(true);
  });

  it('the mask\'s record write FAILS: tried again, then said; the join gives no result yet, and the button retries the write only', async () => {
    let failing = true;
    const { callSkill, of } = makeCallSkill();
    const flaky = vi.fn(async (app, op, args) => {
      if (op === 'setProfileCircleMembership' && failing) throw new Error('store down');
      return callSkill(app, op, args);
    });
    const first = await finalSubmit({ state: stateWith({ profileName: 'Bea', typed: 'Masker' }), callSkill: flaky, circleAddressFor: () => 'addr-twee' });
    expect(first.result).toBeNull();
    expect(first.state.nameNotKept).toBe(true);
    expect(first.state.submitErrorKey).toBe('circle.join.wizard.name_not_kept');
    expect(flaky.mock.calls.filter(([, op]) => op === 'setProfileCircleMembership').length).toBe(3);
    expect(of('redeemMembershipCode').length).toBe(1);
    failing = false;
    const again = await finalSubmit({ state: first.state, callSkill: flaky, circleAddressFor: () => 'addr-twee' });
    expect(again.result).toMatchObject({ groupId: CIRCLE });
    expect(again.state.nameNotKept).toBe(false);
    expect(again.state.submitErrorKey).toBeNull();
    expect(of('redeemMembershipCode').length).toBe(1);   // never the redeem again
    expect(of('setProfileCircleMembership').at(-1).chosenName.handle).toBe('Masker');
  }, 10_000);

  it('an answer WITHOUT ok (the waist refusing, an error answer, nothing) is not a kept mask', async () => {
    for (const answer of [{ error: 'refused' }, undefined, {}]) {
      const { callSkill } = makeCallSkill();
      const odd = vi.fn(async (app, op, args) => (op === 'setProfileCircleMembership' ? answer : callSkill(app, op, args)));
      const out = await finalSubmit({ state: stateWith({ profileName: 'Bea', typed: 'Masker' }), callSkill: odd, circleAddressFor: () => 'addr-twee' });
      expect(out.result, JSON.stringify(answer)).toBeNull();
      expect(out.state.nameNotKept).toBe(true);
    }
  }, 20_000);

  it('persona named "Bea", nothing typed: joins as Bea, no chosen name on the record', async () => {
    const { callSkill, of } = makeCallSkill();
    await finalSubmit({ state: stateWith({ profileName: 'Bea', typed: '' }), callSkill, circleAddressFor: () => 'addr-twee' });
    expect(of('redeemMembershipCode')[0].peerDisplay).toBe('Bea');
    expect(of('setProfileCircleMembership')[0].chosenHandle).toBeUndefined();
  });

  it('the persona\'s own name typed again is not a mask', async () => {
    const { callSkill, of } = makeCallSkill();
    await finalSubmit({ state: stateWith({ profileName: 'Bea', typed: ' Bea ' }), callSkill, circleAddressFor: () => 'addr-twee' });
    expect(of('setProfileCircleMembership')[0].chosenHandle).toBeUndefined();
  });

  it('a persona with NO name: the typed name becomes the persona\'s name (as ruled), no chosen name', async () => {
    const { callSkill, of } = makeCallSkill();
    await finalSubmit({ state: stateWith({ profileName: '', typed: 'Sam' }), callSkill, circleAddressFor: () => 'addr-twee' });
    expect(of('setMyHandle')[0]).toMatchObject({ handle: 'Sam', groupId: CIRCLE });
    expect(of('setProfileCircleMembership')[0].chosenHandle).toBeUndefined();
  });

  // A JOIN THAT IS NOT THE WIZARD'S FOLD never takes the mask branch (L1276 on development 2026-11-30: the pair roster's
  // join of a named person read as failed): the pair roster joins with its own handle and profileHandle false, a
  // programmatic join (`joinCircleFromInvite`) with the handle it was given. Neither is a name chosen in the fold.
  it('a PAIR join of a named person, its handle not the persona\'s: joins, no mask, and a failing record write does not undo it', async () => {
    const { callSkill, of } = makeCallSkill();
    const failing = vi.fn(async (app, op, args) => (op === 'setProfileCircleMembership' ? { error: 'store down' } : callSkill(app, op, args)));
    const state = { invite: { kind: 'membershipCode', code: 'C1', groupId: CIRCLE }, profileName: 'Bea', handle: 'pair-ab12', profileHandle: false };
    const out = await finalSubmit({ state, callSkill: failing, circleAddressFor: () => 'addr-pair' });
    expect(out.result, 'the pair join stands').toMatchObject({ groupId: CIRCLE });
    expect(out.state.nameNotKept ?? false).toBe(false);
    expect(of('setMyHandle')).toEqual([]);
    expect(failing.mock.calls.filter(([, op]) => op === 'setProfileCircleMembership').every(([, , a]) => a.chosenName === undefined)).toBe(true);
  });

  it('a PROGRAMMATIC join with a handle given (joinCircleFromInvite): the handle is the person\'s, as before', async () => {
    const { callSkill, of } = makeCallSkill();
    const state = { invite: { kind: 'membershipCode', code: 'C1', groupId: CIRCLE }, profileName: 'Bea', handle: 'Masker' };
    const out = await finalSubmit({ state, callSkill, circleAddressFor: () => 'addr-twee' });
    expect(out.result).toMatchObject({ groupId: CIRCLE });
    expect(of('setMyHandle')[0]).toMatchObject({ handle: 'Masker' });
    expect(of('setProfileCircleMembership')[0].chosenName).toBeUndefined();
  });
});
