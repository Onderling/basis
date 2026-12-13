import { describe, it, expect } from 'vitest';
import { Bootstrap } from '../src/identity/Bootstrap.js';
import {
  ceremonyCommitment, authorityPubKeyB64Of, signCeremonyReveal, verifyCeremonyReveal,
} from '../src/identity/ceremonyCommitment.js';

const root = Bootstrap.create().bootstrap;
const pub = authorityPubKeyB64Of(root.secret);

describe('the ceremony commitment — who may retire a device address', () => {
  it('is per circle, deterministic, and does not correlate circles', () => {
    expect(ceremonyCommitment(pub, 'a')).toBe(ceremonyCommitment(pub, 'a'));
    expect(ceremonyCommitment(pub, 'a')).not.toBe(ceremonyCommitment(pub, 'b'));
    expect(ceremonyCommitment(pub, 'a')).toHaveLength(64);
  });
  it('a reveal binds to exactly one (circle, kind, subject, ref)', () => {
    const facts = { circleId: 'a', kind: 'address-revoke', subject: 'addr-1', authorRef: 'webid:x' };
    const reveal = signCeremonyReveal(root.secret, facts);
    const commitment = ceremonyCommitment(pub, 'a');
    expect(verifyCeremonyReveal(reveal, { ...facts, commitment })).toBe(true);
    expect(verifyCeremonyReveal(reveal, { ...facts, subject: 'addr-2', commitment })).toBe(false);
    expect(verifyCeremonyReveal(reveal, { ...facts, circleId: 'b', commitment: ceremonyCommitment(pub, 'b') })).toBe(false);
    expect(verifyCeremonyReveal(reveal, { ...facts, commitment: ceremonyCommitment(authorityPubKeyB64Of(Bootstrap.create().bootstrap.secret), 'a') })).toBe(false);
    expect(verifyCeremonyReveal(null, { ...facts, commitment })).toBe(false);
    expect(verifyCeremonyReveal(reveal, { ...facts, commitment: null })).toBe(false);
  });
});

describe('a reveal may cover the kind\'s own FACTS (the person-key announcement covers the key it announces)', () => {
  it('a reveal minted over facts verifies only with the same facts — not without them, not with other facts', () => {
    const base = { circleId: 'a', kind: 'person-key', subject: 'webid:x', authorRef: 'webid:x' };
    const commitment = ceremonyCommitment(pub, 'a');
    const reveal = signCeremonyReveal(root.secret, { ...base, facts: 'person-key|2|KEY-2' });
    expect(verifyCeremonyReveal(reveal, { ...base, commitment, facts: 'person-key|2|KEY-2' })).toBe(true);
    expect(verifyCeremonyReveal(reveal, { ...base, commitment }), 'the facts are part of what was signed').toBe(false);
    expect(verifyCeremonyReveal(reveal, { ...base, commitment, facts: 'person-key|2|KEY-OTHER' }), 'a swapped key fails').toBe(false);
    expect(verifyCeremonyReveal(reveal, { ...base, commitment, facts: 'person-key|3|KEY-2' }), 'a bumped version fails').toBe(false);
  });
  it('a reveal minted WITHOUT facts (address-revoke) is unchanged, and does not verify against facts', () => {
    const base = { circleId: 'a', kind: 'address-revoke', subject: 'addr-1', authorRef: 'webid:x' };
    const commitment = ceremonyCommitment(pub, 'a');
    const reveal = signCeremonyReveal(root.secret, base);
    expect(verifyCeremonyReveal(reveal, { ...base, commitment })).toBe(true);
    expect(verifyCeremonyReveal(reveal, { ...base, commitment, facts: null })).toBe(true);
    expect(verifyCeremonyReveal(reveal, { ...base, commitment, facts: '' })).toBe(true);
    expect(verifyCeremonyReveal(reveal, { ...base, commitment, facts: 'anything' })).toBe(false);
  });
});
