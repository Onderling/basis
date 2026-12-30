/** A circle's id is made from the facts of its creation: change one fact and it is another circle. */
import { describe, it, expect } from 'vitest';
import {
  newFoundingNonce, circleIdOfFounding, foundingGivesId, ceremonyCommitment, authorityPubKeyB64Of,
  signCeremonyReveal, verifyCeremonyReveal, AgentIdentity, signJoinPair, verifyJoinPair,
} from '../src/index.js';

const secret = (n) => new Uint8Array(32).fill(n);
const phrase = authorityPubKeyB64Of(secret(1));
const nonce = newFoundingNonce();
const facts = { founder: 'anna', commitment: ceremonyCommitment(phrase, { nonce }), personKey: { version: 1, pubKey: 'KEY-1' }, nonce };

describe('the id of a creation', () => {
  it('is the same on every device that holds the facts', () => {
    const id = circleIdOfFounding(facts);
    expect(id).toMatch(/^[0-9a-f]{24}$/);
    expect(circleIdOfFounding(JSON.parse(JSON.stringify(facts)))).toBe(id);
    expect(foundingGivesId(id, facts)).toBe(true);
  });
  it('is another id when any one fact differs', () => {
    const id = circleIdOfFounding(facts);
    const others = {
      founder: { founder: 'bea' },
      phrase: { commitment: ceremonyCommitment(authorityPubKeyB64Of(secret(2)), { nonce }) },
      key: { personKey: { version: 1, pubKey: 'KEY-2' } },
      version: { personKey: { version: 2, pubKey: 'KEY-1' } },
      nonce: { nonce: newFoundingNonce() },
    };
    for (const [what, other] of Object.entries(others)) expect(foundingGivesId(id, { ...facts, ...other }), what).toBe(false);
  });
  it('holds its prefix: taking it off, or putting one on, is another id', () => {
    const plain = circleIdOfFounding(facts);
    const pair = circleIdOfFounding(facts, { prefix: 'pair-' });
    expect(foundingGivesId(pair, facts)).toBe(true);
    expect(pair).not.toBe(`pair-${plain}`);
    expect(foundingGivesId(`pair-${plain}`, facts)).toBe(false);
    expect(foundingGivesId(pair.slice('pair-'.length), facts)).toBe(false);
  });
  it('is refused, never made from less', () => {
    for (const k of Object.keys(facts)) expect(() => circleIdOfFounding({ ...facts, [k]: undefined }), k).toThrow();
    expect(() => circleIdOfFounding(facts, { prefix: 'no dash' })).toThrow();
    const id = circleIdOfFounding(facts);
    for (const junk of [null, undefined, {}, 'x', { ...facts, personKey: null }]) expect(foundingGivesId(id, junk)).toBe(false);
    for (const badId of [null, '', 'buurt', id.toUpperCase(), `${id}0`]) expect(foundingGivesId(badId, facts)).toBe(false);
  });
  it('two creations by one founder are two circles', () => {
    expect(newFoundingNonce()).not.toBe(newFoundingNonce());
  });
});

describe('whose phrase speaks for a founder', () => {
  const id = circleIdOfFounding(facts);
  const about = { circleId: id, kind: 'address-revoke', subject: 'addr', authorRef: 'anna' };
  const reveal = signCeremonyReveal(secret(1), about);

  it('the phrase they founded with, with the nonce of the creation', () => {
    expect(verifyCeremonyReveal(reveal, { ...about, commitment: facts.commitment, nonce })).toBe(true);
    expect(verifyCeremonyReveal(reveal, { ...about, commitment: facts.commitment, nonce: newFoundingNonce() }), 'another nonce').toBe(false);
    expect(verifyCeremonyReveal(signCeremonyReveal(secret(2), about), { ...about, commitment: facts.commitment, nonce }), 'another phrase').toBe(false);
    expect(verifyCeremonyReveal(reveal, { ...about, circleId: 'circle-2', commitment: facts.commitment, nonce }), 'another circle').toBe(false);
  });
  it('a commitment made from a circle id is refused as a founder\'s, and a founder\'s as a joiner\'s', () => {
    const joiners = ceremonyCommitment(phrase, id);
    expect(verifyCeremonyReveal(reveal, { ...about, commitment: joiners }), 'as a joiner\'s').toBe(true);
    expect(verifyCeremonyReveal(reveal, { ...about, commitment: joiners, nonce }), 'as a founder\'s').toBe(false);
    expect(verifyCeremonyReveal(reveal, { ...about, commitment: joiners, nonce: id }), 'the id passed off as the nonce').toBe(false);
    expect(verifyCeremonyReveal(reveal, { ...about, commitment: joiners, nonce: '' }), 'an empty nonce').toBe(false);
    expect(verifyCeremonyReveal(reveal, { ...about, commitment: facts.commitment }), 'a founder\'s, as a joiner\'s').toBe(false);
  });
  it('needs a circle id or a nonce to be made from', () => {
    for (const from of [undefined, null, '', {}, { nonce: '' }]) expect(() => ceremonyCommitment(phrase, from)).toThrow();
  });
});

describe('the founder\'s signed pair carries the nonce', () => {
  it('signed with it: neither changed, left out nor added afterwards', async () => {
    const m = new Map();
    const anna = await AgentIdentity.generate({ get: async (k) => m.get(k) ?? null, set: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); }, has: async (k) => m.has(k), list: async () => [...m.keys()] });
    const mine = { circleId: 'c', commitment: facts.commitment, personKey: facts.personKey };
    const check = (p) => verifyJoinPair(p, { circleId: 'c', memberWebid: anna.pubKey });
    const pair = signJoinPair(anna, { ...mine, nonce });
    expect(check(pair)).toEqual({ commitment: facts.commitment, personKey: facts.personKey, nonce });
    expect(check({ ...pair, nonce: newFoundingNonce() })).toBe(null);
    expect(check({ ...pair, nonce: undefined })).toBe(null);
    expect(check({ ...pair, nonce: '' })).toBe(null);
    expect(check({ ...signJoinPair(anna, mine), nonce })).toBe(null);
    expect(signJoinPair(anna, { ...mine, nonce: '' })).toBe(null);
  });
});
