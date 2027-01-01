/**
 * THE INTRODUCTION SAID AGAIN FROM A LEFT ADDRESS (addressIntroductions.js `introduceLeftAgain`) is said FROM that address,
 * or it is not counted. After a restart, the key of the address this device left is put in place by the shell's
 * `installCircleIdentities`, which a shell runs after it connects, behind its roster reads; what a cut-off re-key still owes
 * runs at the connect and at the first lane answer, so it can come first. The announcement then went out from the current
 * address, which no member admits: a member refuses it at its door, while the send itself counts as written. So the
 * left address would be retired as if the members knew the next one, and from then on they refuse both (seen in the
 * cut-off re-key walk's debug runs: the first introduction after the restart went out from the present address).
 */
import { describe, it, expect } from 'vitest';
import { createAddressIntroductions, createLeftAddressKeys } from '../src/core/agent/addressIntroductions.js';
import { createSpeakAsHeard } from '../src/v2/speakAsHeard.js';

const C = 'circle-1'; const OLD = 'old-address'; const NOW = 'now-address'; const BEA = 'bea-address';

/** The introductions with a waist that sends as the speak-as-heard rule picks, from the keys this device holds. */
function setup({ canDerive }) {
  const held = new Set([NOW]);   // the current address's key: in place after the move; the left one's not yet
  const sent = [];
  const speakAsHeard = createSpeakAsHeard();
  const rows = [{ webid: 'me', circleAddress: NOW, retiredAddresses: [] }, { webid: 'bea', circleAddress: BEA }];
  const callSkill = async (_app, op, args) => {
    if (op === 'listGroupMembers') return { members: rows };
    if (op === 'broadcastCircleAddresses') {
      const outcomes = rows.filter((r) => r.webid !== 'me').map((r) => {
        sent.push({ to: r.circleAddress, as: speakAsHeard.speakAs(args.groupId, r.circleAddress, NOW, (a) => held.has(a)) });
        return { webid: r.webid, addr: r.circleAddress, outcome: 'written' };
      });
      return { sent: outcomes.length, attempted: outcomes.length, errors: [], outcomes };
    }
    if (op === 'recordCircleAddressAnnouncement') return { ok: true };
    throw new Error(`unexpected ${op}`);
  };
  const intros = createAddressIntroductions({
    personas: new Map(), pidOf: () => 'default', circleSelfRef: () => 'me', circleAddressFor: () => NOW, callSkill,
    rootMove: { installIn: async () => {}, tell: async () => {} }, speakAsHeard,
    currentAddressAnnouncement: () => ({ memberWebid: 'me', circleAddress: NOW, circleAddressProof: 'proof' }),
    memberProofFor: () => null, personKeyStatementFor: () => null, signsHere: () => true, spineOpen: () => true,
    membershipEmit: () => undefined, otherEpochs: () => ({ listenAt: async () => {}, room: () => 1 }),
    // the left address's key, put in place here when this device can derive it (the previous root's)
    holdLeft: async (_c, address) => { if (canDerive && address === OLD) held.add(OLD); return held.has(address); },
  });
  return { intros, sent };
}

describe('the introduction said again from a left address', () => {
  it('goes out from the left address, also when the shell has not put its key in place yet', async () => {
    const { intros, sent } = setup({ canDerive: true });
    expect(await intros.introduceLeftAgain(C, [OLD])).toBe(true);
    expect(sent, 'said from the address the members admit').toEqual([{ to: BEA, as: OLD }]);
  });

  it('throws when this device cannot speak from the left address: nothing is rotated or retired on it, and it is tried again', async () => {
    const { intros, sent } = setup({ canDerive: false });
    await expect(intros.introduceLeftAgain(C, [OLD])).rejects.toThrow('the key of the address left is not here yet');
    expect(sent.filter((s) => s.as !== OLD), 'said from an address no member admits').toEqual([]);
  });
});

describe('the key of the left address, put in place before it is spoken from (the agent\'s holdLeft)', () => {
  const keys = ({ former = OLD, identity = { pubKey: OLD } } = {}) => {
    const held = new Set([NOW]); const registered = []; const speakAsHeard = createSpeakAsHeard();
    const k = createLeftAddressKeys({
      formerCircleAddressFor: () => former, previousIdentityFor: async () => identity, speakAsHeard,
      registerCircleSelf: (address, id, meta) => { registered.push({ address, id, meta }); held.add(address); return true; },
      holdsOwnAddress: (a) => held.has(a),
    });
    return { ...k, registered, speakAsHeard };
  };

  it('registers the previous root\'s address with its identity, marks it moved off, and then holds it', async () => {
    const k = keys();
    expect(await k.holdLeft(C, OLD)).toBe(true);
    expect(k.registered).toEqual([{ address: OLD, id: { pubKey: OLD }, meta: { circleId: C } }]);
    expect(k.speakAsHeard.movedOff(C), 'listened at, and spoken from to a member that admits it').toEqual([OLD]);
  });

  it('an address already held registers nothing again', async () => {
    const k = keys();
    expect(await k.holdLeft(C, NOW)).toBe(true);
    expect(k.registered).toEqual([]);
  });

  it('a left address that is not the previous root\'s, or one whose identity is gone, is not held', async () => {
    expect(await keys({ former: 'another-address' }).holdLeft(C, OLD)).toBe(false);
    const gone = keys({ identity: null });
    expect(await gone.holdLeft(C, OLD)).toBe(false);
    expect(gone.registered).toEqual([]);
  });
});
