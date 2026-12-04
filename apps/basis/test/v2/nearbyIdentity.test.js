/**
 * What the Nearby room is told about you — the FACE (a label: your name, your handle, or nobody) and, on "share how to
 * reach me", your CONTACT CARD (the room self's own, signed over the room key it is shared from) — decided once,
 * shared by both shells. The face follows the room self's LEVEL (its `nearby` disclosure), not a device setting.
 */
import { describe, it, expect } from 'vitest';
import { createNearbyIdentity } from '../../src/v2/nearbyIdentity.js';
import { nearbyLevelWrites, NEARBY_CONTEXT } from '../../src/v2/nearbyLevel.js';
import { encodeContactCard } from '@onderling-app/pinboard/lib/contactCard';

const profile = { entry: { displayName: 'Frits', handle: 'frits' } };
/** A stub registry: each self's `nearby` disclosure as the one writer would leave it at `level`. */
const disclosureAt = (level) => {
  const ctx = {};
  for (const w of nearbyLevelWrites(level)) ctx[w.key] = { enabled: w.enabled, ...(w.rung ? { rung: w.rung } : {}) };
  return { perContext: { [NEARBY_CONTEXT]: ctx } };
};
const stub = (levels = {}) => async (app, op, args) => {
  if (app === 'pinboard' && op === 'getMyProfile') return profile;
  if (app === 'agents' && op === 'getProfileDisclosure') return { disclosure: levels[args.id] ? disclosureAt(levels[args.id]) : { perContext: {} } };
  return null;
};
const callSkill = stub();

describe('the Nearby identity', () => {
  it('the face follows the level: the general persona at handle = its handle, at profile = its name; none = nobody', async () => {
    const face = (level) => createNearbyIdentity({ callSkill: stub({ default: level }), roomSelf: () => ({ id: 'default' }) }).myFace();
    expect(await face('handle')).toEqual({ label: 'frits' });
    expect(await face('profile')).toEqual({ label: 'Frits' });
    expect(await face('none')).toBe(null);
    expect(await createNearbyIdentity({ callSkill, roomSelf: () => ({ id: 'default' }) }).myFace(), 'nothing set: nobody (default-strict)').toBeNull();
    // no self entering (none held here): nothing shown, nothing set, nothing prefilled — never the general persona by default
    const nobody = createNearbyIdentity({ callSkill, roomSelf: () => null });
    expect(await nobody.myFace(), 'no self: no face').toBe(null);
    expect(await nobody.level()).toBe('none');
    expect(await nobody.setLevel('profile')).toEqual({ ok: false, reason: 'not-a-self-here' });
    expect(await nobody.cardPrefill()).toEqual({});
  });
  it('a persona is its own name at every level above none', async () => {
    for (const level of ['handle', 'profile']) {
      expect(await createNearbyIdentity({ callSkill: stub({ 'p-aaaaaaaaaaaa': level }), roomSelf: () => ({ id: 'p-aaaaaaaaaaaa', name: 'Werk' }) }).myFace(), level).toEqual({ label: 'Werk' });
    }
  });

  it('the card: the room self\'s own, signed as that self over the room key; nothing without a self, an address or a signature', async () => {
    const asked = []; const signed = [];
    const cardOf = (key, extra = { peerAddr: key }) => `onderling-contact://${encodeContactCard({ webid: key, pubKey: key, ...extra })}`;
    const cards = async (app, op, args) => {
      asked.push([app, op, args]);
      if (op !== 'getContactShareQr') return null;
      return { payload: cardOf(args.persona ? 'persona-key-000000000000000000000000000000' : 'general-key-000000000000000000000000000000') };
    };
    const signAs = (selfId, roomKey, card) => { signed.push([selfId, roomKey, card]); return `sig-by-${selfId}`; };
    // the general persona: its card, asked with no persona, signed as 'default'
    const general = await createNearbyIdentity({ callSkill: cards, roomSelf: () => ({ id: 'default' }), signAs }).myReachCard('room-1');
    expect(general).toEqual({ card: cardOf('general-key-000000000000000000000000000000'), sig: 'sig-by-default' });
    expect(asked.at(-1)).toEqual(['pinboard', 'getContactShareQr', {}]);
    expect(signed.at(-1), 'the self, the room key and the card: the agent builds what is signed').toEqual(['default', 'room-1', general.card]);
    // in the room as a persona: THAT persona's card, signed as it — never the general persona's
    const persona = await createNearbyIdentity({ callSkill: cards, roomSelf: () => ({ id: 'p-aaaaaaaaaaaa', name: 'Werk' }), signAs }).myReachCard('room-2');
    expect(persona).toEqual({ card: cardOf('persona-key-000000000000000000000000000000'), sig: 'sig-by-p-aaaaaaaaaaaa' });
    expect(asked.at(-1)).toEqual(['pinboard', 'getContactShareQr', { persona: 'p-aaaaaaaaaaaa' }]);
    expect(signed.at(-1)).toEqual(['p-aaaaaaaaaaaa', 'room-2', persona.card]);
    // nothing to share: no self entered, the room still asks, no room key, a card with no address (the lock is closed),
    // a self this device cannot sign as, no card at all
    const n = asked.length;
    expect(await createNearbyIdentity({ callSkill: cards, roomSelf: () => null, signAs }).myReachCard('room-1')).toEqual({ reason: 'no-self' });
    expect(await createNearbyIdentity({ callSkill: cards, roomSelf: () => ({ asking: true }), signAs }).myReachCard('room-1')).toEqual({ reason: 'no-self' });
    expect(await createNearbyIdentity({ callSkill: cards, roomSelf: () => ({ id: 'default' }), signAs }).myReachCard(null)).toEqual({ reason: 'cannot-sign' });
    expect(asked.length, 'no card is even asked for').toBe(n);
    const locked = async () => ({ payload: cardOf('general-key-000000000000000000000000000000', {}) });
    expect(await createNearbyIdentity({ callSkill: locked, roomSelf: () => ({ id: 'default' }), signAs }).myReachCard('room-1'), 'no address on the card').toEqual({ reason: 'no-address' });
    expect(await createNearbyIdentity({ callSkill: cards, roomSelf: () => ({ id: 'default' }), signAs: () => null }).myReachCard('room-1')).toEqual({ reason: 'cannot-sign' });
    expect(await createNearbyIdentity({ callSkill: async () => ({ error: 'no-such-persona' }), roomSelf: () => ({ id: 'p-x' }), signAs }).myReachCard('room-1')).toEqual({ reason: 'no-card' });
  });

  it('a card the door knows goes into the book through the one add, recorded under the self that was in the room', async () => {
    const KNOWN = async () => 'known';
    const calls = [];
    const book = (answer) => async (app, op, args) => { calls.push([app, op, args]); return answer; };
    expect(await createNearbyIdentity({ callSkill: book({ contact: { webid: 'w' } }), roomSelf: () => ({ id: 'p-aaaaaaaaaaaa' }), door: KNOWN }).takeReachCard('onderling-contact://x')).toEqual({ ok: true });
    expect(calls.at(-1)).toEqual(['pinboard', 'addContactFromQr', { payload: 'onderling-contact://x', persona: 'p-aaaaaaaaaaaa' }]);
    expect(await createNearbyIdentity({ callSkill: book({ contact: {} }), roomSelf: () => ({ id: 'default' }), door: KNOWN }).takeReachCard('onderling-contact://x')).toEqual({ ok: true });
    expect(calls.at(-1)[2]).toEqual({ payload: 'onderling-contact://x', persona: 'default' });
    // no self here: left unrecorded, never defaulted
    await createNearbyIdentity({ callSkill: book({ contact: {} }), roomSelf: () => null, door: KNOWN }).takeReachCard('onderling-contact://x');
    expect(calls.at(-1)[2]).toEqual({ payload: 'onderling-contact://x' });
    // the book's refusal is passed on by name
    expect(await createNearbyIdentity({ callSkill: book({ error: 'malformed-card' }), roomSelf: () => ({ id: 'default' }), door: KNOWN }).takeReachCard('nope')).toEqual({ ok: false, reason: 'malformed-card' });
    expect(await createNearbyIdentity({ callSkill: async () => { throw new Error('down'); }, roomSelf: () => ({ id: 'default' }), door: KNOWN }).takeReachCard('x')).toEqual({ ok: false, reason: 'down' });
  });

  it('a card is decided at the contact door first: not known is held as a request, not added; no door, nothing taken', async () => {
    const calls = []; const asked = [];
    const mine = 'onderling-contact://' + 'mine';
    const skills = async (app, op, args) => { calls.push(op); return op === 'getContactShareQr' ? { payload: mine } : { contact: { webid: 'w' } }; };
    const door = (verdict) => async (m) => { asked.push(m); return verdict; };
    const mk = (d) => createNearbyIdentity({ callSkill: skills, roomSelf: () => ({ id: 'default' }), door: d });
    expect(await mk(door('held')).takeReachCard('onderling-contact://x', { contactId: 'K', address: 'A' })).toEqual({ ok: false, reason: 'held' });
    expect(calls.includes('addContactFromQr'), 'a held card is not in the book').toBe(false);
    expect(asked[0]).toMatchObject({ card: 'onderling-contact://x', contactId: 'K', fromAddr: 'A', chosen: false });
    expect(await mk(door('member')).takeReachCard('onderling-contact://x', { contactId: 'K', address: 'A' })).toEqual({ ok: false, reason: 'member' });
    expect(await mk(door('blocked')).takeReachCard('onderling-contact://x', { contactId: 'K', address: 'A' })).toEqual({ ok: false, reason: 'blocked' });
    expect(calls.includes('addContactFromQr')).toBe(false);
    // the room says I shared my card with them first: the door hears it, and its 'known' lets the card in
    expect(await mk(door('known')).takeReachCard('onderling-contact://x', { contactId: 'K', address: 'A', chosen: true })).toEqual({ ok: true });
    expect(asked.at(-1).chosen).toBe(true);
    expect(calls.at(-1)).toBe('addContactFromQr');
    // no door: nothing writes by itself (fail closed)
    calls.length = 0;
    expect(await mk(null).takeReachCard('onderling-contact://x', { contactId: 'K', address: 'A' })).toEqual({ ok: false, reason: 'no-door' });
    expect(calls).toEqual([]);
  });
});
