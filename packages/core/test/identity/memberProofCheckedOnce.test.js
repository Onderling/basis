/**
 * A member's word for an address (`memberProof`) is asked again on every roster read, for every member. The signature
 * check behind it is done ONCE per process (decision 2026-11-12); what binds (the version the row shows) is decided on
 * every ask. Measured 2026-12-15 at 14 members: the repeated checks were 3.1 s of the 3.9 s between an admin's answer to
 * a join and the joiner reading it.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import nacl from 'tweetnacl';
import { signMemberProof, verifyMemberProof } from '../../src/identity/circleAddressAnnouncement.js';
import { encode as b64encode } from '../../src/crypto/b64.js';

const key = (version) => {
  const seed = nacl.randomBytes(32);
  return { version, seed, pubKey: b64encode(nacl.sign.keyPair.fromSeed(seed).publicKey) };
};
const word = (k, over = {}) => {
  const a = { circleId: 'c1', memberWebid: 'bea', circleAddress: 'addr-1', ...over };
  return { ...a, memberProof: signMemberProof(k, a.circleId, a.circleAddress, a.memberWebid) };
};

describe('a member\'s word for an address is checked once', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('the same word asked again does no second signature check', () => {
    const k = key(1); const w = word(k);
    const spy = vi.spyOn(nacl.sign.detached, 'verify');
    for (let i = 0; i < 5; i += 1) expect(verifyMemberProof(w, k)).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('a remembered word still does not bind at another version, or under another key', () => {
    const k = key(1); const w = word(k);
    expect(verifyMemberProof(w, k)).toBe(true);
    expect(verifyMemberProof(w, { ...k, version: 2 }), 'the row moved to version 2: the old word is refused').toBe(false);
    expect(verifyMemberProof(w, key(1)), 'another key at the same version').toBe(false);
  });

  it('a remembered word says nothing for another address, member or circle', () => {
    const k = key(1); const w = word(k);
    expect(verifyMemberProof(w, k)).toBe(true);
    for (const over of [{ circleAddress: 'addr-2' }, { memberWebid: 'cas' }, { circleId: 'c2' }]) {
      expect(verifyMemberProof({ ...w, ...over }, k), JSON.stringify(over)).toBe(false);
    }
  });

  it('a refusal is never remembered: it is checked again', () => {
    const k = key(1); const bad = { ...word(k), circleAddress: 'addr-9' };
    const spy = vi.spyOn(nacl.sign.detached, 'verify');
    expect(verifyMemberProof(bad, k)).toBe(false);
    expect(verifyMemberProof(bad, k)).toBe(false);
    expect(spy).toHaveBeenCalledTimes(2);
  });
});
