/**
 * A CHOSEN RUNG IS KEPT OR NOTHING GOES. A person who shows something coarsely is told the rest stays with them, so a
 * release that cannot make the coarse form withholds the value; it never falls back to the whole one.
 */
import { describe, it, expect } from 'vitest';
import {
  createVocabulary, descriptor, createDisclosurePolicy, setDisclosure, releasedValues, releasedForMatching,
  createDriver,
} from '../index.js';

const own = (value) => ({ mode: 'own', value });
const OFFER = createDriver({ kind: 'offering', text: 'Fietsen repareren', tags: ['fietsband'], categoryId: 'klusjes' });
const PROPS = {
  'fietsen repareren': own(OFFER),
  'fietsen lenen': own(createDriver({ kind: 'offering', text: 'Fietsen lenen', categoryId: 'klusjes' })),
  'zzz qqq': own(createDriver({ kind: 'offering', text: 'zzz qqq' })),
  'goal:rust': own(createDriver({ kind: 'goal', text: 'Meer rust' })),
  place: own('Groningen'),
  availability: own({ state: 'away', when: 'tot 3 januari' }),
};
const getProfile = () => ({ properties: PROPS });
const ctx = { getProfile, profileId: 'default', defaultProfileId: 'default' };
const policyOf = (key, patch) => setDisclosure(createDisclosurePolicy(), 'c', key, { enabled: true, matchable: true, ...patch });
const release = (key, patch, vocab) => {
  const policy = policyOf(key, patch);
  return releasedValues(ctx, { items: [{ key }] }, policy, 'c', vocab);
};

describe('a chosen rung is kept, or nothing goes', () => {
  it('an offering at the category rung is its category, under a key that does not carry its words', () => {
    expect(release('fietsen repareren', { rung: 'category' })).toEqual({ 'offering-category:klusjes': { categoryId: 'klusjes' } });
  });
  it('two in one category are one entry: how many there are is not said', () => {
    let policy = policyOf('fietsen repareren', { rung: 'category' });
    policy = setDisclosure(policy, 'c', 'fietsen lenen', { enabled: true, rung: 'category' });
    const items = [{ key: 'fietsen repareren' }, { key: 'fietsen lenen' }];
    expect(releasedValues(ctx, { items }, policy, 'c')).toEqual({ 'offering-category:klusjes': { categoryId: 'klusjes' } });
  });
  it('no category fits: nothing goes', () => {
    expect(release('zzz qqq', { rung: 'category' })).toEqual({});
  });
  it('no rung chosen, or the full one: the whole value, as before', () => {
    expect(release('fietsen repareren', {})).toEqual({ 'fietsen repareren': OFFER });
    expect(release('fietsen repareren', { rung: 'full' })).toEqual({ 'fietsen repareren': OFFER });
    expect(release('place', {})).toEqual({ place: 'Groningen' });
    expect(release('availability', {})).toEqual({ availability: { state: 'away', when: 'tot 3 januari' } });
  });
  it('availability at its state rung is the state only', () => {
    expect(release('availability', { rung: 'state' })).toEqual({ availability: 'away' });
  });
  it('a rung on something nobody can coarsen, or without a vocabulary: nothing goes', () => {
    expect(release('goal:rust', { rung: 'category' })).toEqual({});
    expect(release('place', { rung: 'municipality' })).toEqual({});
    expect(release('fietsen repareren', { rung: 'category' }, null)).toEqual({});
    expect(releasedForMatching(ctx, null, policyOf('fietsen repareren', { rung: 'category' }), 'c', null)).toEqual({});
    expect(releasedForMatching(ctx, null, policyOf('fietsen repareren', { rung: 'category' }), 'c')).toEqual({ 'offering-category:klusjes': { categoryId: 'klusjes' } });
  });
  it('a coarsen that throws withholds', () => {
    const vocab = createVocabulary([descriptor({ key: 'place', ladder: ['x'], coarsen: () => { throw new Error('no'); } })]);
    expect(release('place', { rung: 'x' }, vocab)).toEqual({});
  });
});
