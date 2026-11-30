/**
 * A NAME CHOSEN FOR ONE CIRCLE (the join's "another name in this circle", an optional mask; decision 2026-11-06, and
 * Frits 2026-11-30: one persona name everywhere, another only by choice). It sits on that circle's registry record, so a
 * restored device keeps the mask; an empty patch clears it and the persona's name is said there again.
 */
import { describe, it, expect } from 'vitest';
import {
  setCircleMembership, normaliseCircleMembership, isCircleMembershipRecord, chosenHandleOf,
} from '../src/circleMembership.js';

const base = (m) => ({ circleMemberships: { mode: 'own', value: m } });
const entry = (properties) => ({ properties });

describe('the chosen-name facet on a circle membership record', () => {
  it('is recorded and survives the normaliser (an unknown facet would be dropped in silence)', () => {
    const p = setCircleMembership(base({ c1: { address: 'a1', handle: 'Masker' } }), 'c1', { chosenHandle: 'Masker' });
    expect(p.circleMemberships.value.c1).toMatchObject({ address: 'a1', handle: 'Masker', chosenHandle: 'Masker' });
    expect(chosenHandleOf(entry(p), 'c1')).toBe('Masker');
  });
  it('a later patch that does not mention it keeps it (a key or sight write does not drop the mask)', () => {
    let p = setCircleMembership(base({ c1: { address: 'a1' } }), 'c1', { chosenHandle: 'Masker' });
    p = setCircleMembership(p, 'c1', { sight: { putAway: true, at: 5 } });
    expect(chosenHandleOf(entry(p), 'c1')).toBe('Masker');
  });
  it('an EMPTY chosen name clears it: the circle hears the persona\'s name again', () => {
    let p = setCircleMembership(base({ c1: { address: 'a1' } }), 'c1', { chosenHandle: 'Masker' });
    p = setCircleMembership(p, 'c1', { chosenHandle: '' });
    expect(p.circleMemberships.value.c1.chosenHandle).toBeUndefined();
    expect(chosenHandleOf(entry(p), 'c1')).toBeNull();
  });
  it('a circle without one, or no record at all, has none', () => {
    const p = base({ c1: { address: 'a1', handle: 'Bea' } });
    expect(chosenHandleOf(entry(p), 'c1')).toBeNull();
    expect(chosenHandleOf(entry(p), 'nope')).toBeNull();
    expect(chosenHandleOf(null, 'c1')).toBeNull();
  });
  it('a malformed chosen name is refused', () => {
    expect(isCircleMembershipRecord({ address: 'a', chosenHandle: 7 })).toBe(false);
    expect(isCircleMembershipRecord({ address: 'a', chosenHandle: '' })).toBe(false);
    expect(normaliseCircleMembership({ address: 'a', chosenHandle: 'M' }).chosenHandle).toBe('M');
  });
});
