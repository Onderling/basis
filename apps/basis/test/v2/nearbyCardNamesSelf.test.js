/**
 * NEARBY'S CARD NAME IS THE PERSONA'S NAME WHEN IT HAS NONE (Frits 2026-11-30: one persona name, asked once). Walked on
 * two phones: a persona with no name typed "Sam" in the first-time wizard's "Your card"; the persona still said "No name
 * yet" and the other phone showed the lines as `peer-…`. The card's name reached neither the persona nor the room. Now:
 * the name typed there names the general persona when it has none (`nameRoomSelf`), and the room is told the new face at
 * once (`announceFace`). A persona that has a name keeps it; the card still carries what was typed.
 */
import { describe, it, expect, vi } from 'vitest';
import { createNearbyIdentity } from '../../src/v2/nearbyIdentity.js';
import { nearbyWizardPress } from '../../src/v2/nearbyWizard.js';

const identityWith = (entry, roomSelf = { id: 'default' }) => {
  const calls = [];
  const callSkill = async (app, op, args) => {
    calls.push({ op, args });
    if (op === 'getMyProfile') return { entry };
    if (op === 'setMyHandle') return { handle: args.handle };
    return null;
  };
  return { id: createNearbyIdentity({ callSkill, roomSelf: () => roomSelf }), calls };
};

describe('nameRoomSelf', () => {
  it('the general persona with no name takes the card\'s name', async () => {
    const { id, calls } = identityWith({ handle: null, displayName: null });
    expect(await id.nameRoomSelf(' Sam ')).toEqual({ ok: true, name: 'Sam' });
    expect(calls.find((c) => c.op === 'setMyHandle')?.args).toEqual({ handle: 'Sam' });
  });
  it('a general persona that has a name keeps it', async () => {
    const { id, calls } = identityWith({ handle: 'Bea', displayName: null });
    expect(await id.nameRoomSelf('Sam')).toEqual({ ok: false, reason: 'named' });
    expect(calls.some((c) => c.op === 'setMyHandle')).toBe(false);
  });
  it('a persona (it has its own name) and no self here: nothing written', async () => {
    expect(await identityWith({}, { id: 'p-1', name: 'Werk' }).id.nameRoomSelf('Sam')).toEqual({ ok: false, reason: 'persona' });
    expect(await identityWith({}, null).id.nameRoomSelf('Sam')).toEqual({ ok: false, reason: 'not-a-self-here' });
    expect(await identityWith({ handle: null }).id.nameRoomSelf('  ')).toEqual({ ok: false, reason: 'no-name' });
  });
});

describe('the wizard\'s card step names the persona, then tells the room', () => {
  it('a name typed: nameSelf with it, and the face announced after it named', async () => {
    const order = [];
    const acts = {
      nameSelf: vi.fn(async () => { order.push('name'); return { ok: true }; }),
      announceFace: vi.fn(async () => { order.push('announce'); }),
      showCard: vi.fn(() => ({ ok: true })), setAllow: () => {},
    };
    expect(await nearbyWizardPress({ step: 2 }, 'next', { label: ' Sam ' }, acts)).toEqual({ step: 3 });
    expect(acts.nameSelf).toHaveBeenCalledWith('Sam');
    expect(order).toEqual(['name', 'announce']);
  });
  it('the persona already named: no new face announced', async () => {
    const acts = { nameSelf: vi.fn(async () => ({ ok: false, reason: 'named' })), announceFace: vi.fn(), showCard: () => ({ ok: true }), setAllow: () => {} };
    await nearbyWizardPress({ step: 2 }, 'next', { label: 'Sam' }, acts);
    expect(acts.announceFace).not.toHaveBeenCalled();
  });
  it('no name typed: nothing named', async () => {
    const acts = { nameSelf: vi.fn(), announceFace: vi.fn(), showCard: vi.fn(), setAllow: () => {} };
    await nearbyWizardPress({ step: 2 }, 'next', { label: ' ' }, acts);
    expect(acts.nameSelf).not.toHaveBeenCalled();
  });
});

describe('the card step says when its name becomes the person\'s name', () => {
  it('only for the general persona with no name yet', async () => {
    const { nearbyWizardStep } = await import('../../src/v2/nearbyWizard.js');
    const unnamed = { self: { id: 'default', nameKey: 'circle.nearbyScreen.no_name_yet' } };
    expect(nearbyWizardStep(2, { selfView: unnamed }).nameHintKey).toBe('circle.nearbyScreen.wizard2_name_becomes_yours');
    expect(nearbyWizardStep(2, { selfView: { self: { id: 'default', name: 'Bea' } } }).nameHintKey).toBeUndefined();
    expect(nearbyWizardStep(2, { selfView: { self: { id: 'p-1', name: 'Werk' } } }).nameHintKey).toBeUndefined();
  });
});
