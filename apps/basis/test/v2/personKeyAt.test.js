/**
 * WHICH PERSON KEY SIGNS THE WORD IN A CREATION SAID AGAIN: the one the circle's id was made with, though the founder
 * holds a later one by now. A device without the root cannot make it, and then says no word.
 */
import { describe, it, expect } from 'vitest';
import { derivePersonKeySeed, personKeyPubKeyB64, signMemberProof, verifyMemberProof } from '@onderling/core';
import { personKeyAt } from '../../src/v2/creationProof.js';

const profileSeed = new Uint8Array(32).fill(3);
const root = { deriveAgentSeed: (id) => { expect(id).toBe('default'); return profileSeed; } };
const held = { version: 3, seed: derivePersonKeySeed(profileSeed, 3) };
const persona = { profileId: 'default', personKey: held };

describe('personKeyAt', () => {
  it('the first key again, from the root: its word verifies under the key the creation names', () => {
    const word = signMemberProof(personKeyAt(persona, 1, root), 'c1', 'addr', 'me');
    const first = { version: 1, pubKey: personKeyPubKeyB64(derivePersonKeySeed(profileSeed, 1)) };
    expect(verifyMemberProof({ circleId: 'c1', memberWebid: 'me', circleAddress: 'addr', memberProof: word }, first)).toBe(true);
  });

  it('asked for no version, or the one held: the held key; without the root, or for a later one: none', () => {
    expect(personKeyAt(persona)).toBe(held);
    expect(personKeyAt(persona, 3)).toBe(held);
    expect(personKeyAt(persona, 1, null)).toBeNull();
    expect(personKeyAt(persona, 4, root)).toBeNull();
    expect(personKeyAt(null, 1, root)).toBeNull();
  });
});
