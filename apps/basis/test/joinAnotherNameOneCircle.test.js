/**
 * ANOTHER NAME IN ONE CIRCLE (the join fold's optional mask; decision 2026-11-06; Frits 2026-11-30: one persona name
 * everywhere, another only by choice). Measured in the browser before this: the typed name renamed the person in every
 * circle, because the join wrote it onto the persona (`setMyHandle`) and the persona's name is said on every roster.
 * Now: a person whose persona HAS a name and who types another one joins with it in that circle only (the redeem
 * carries it, the circle's record keeps it as chosen); the persona is not renamed. A persona with NO name takes the
 * typed name as its name, as before.
 */
import { describe, it, expect, vi } from 'vitest';
import { finalSubmit } from '../src/core/wizards/joinGroupState.js';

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

const stateWith = ({ profileName, typed }) => ({
  invite: { kind: 'membershipCode', code: 'C1', groupId: CIRCLE },
  profileName, handle: typed,
});

describe('the join fold\'s other name stays in that one circle', () => {
  it('persona named "Bea", "Masker" typed: the redeem carries Masker, the persona is NOT renamed, the record keeps it as chosen', async () => {
    const { callSkill, of } = makeCallSkill();
    const { state } = await finalSubmit({ state: stateWith({ profileName: 'Bea', typed: 'Masker' }), callSkill, circleAddressFor: () => 'addr-twee' });
    expect(state.submitError ?? null).toBeNull();
    expect(of('redeemMembershipCode')[0].peerDisplay).toBe('Masker');
    expect(of('setMyHandle')).toEqual([]);
    expect(of('setProfileCircleMembership')[0]).toMatchObject({ circleId: CIRCLE, handle: 'Masker', chosenHandle: 'Masker', address: 'addr-twee' });
  });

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
});
