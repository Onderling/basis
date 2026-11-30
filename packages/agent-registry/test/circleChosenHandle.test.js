/**
 * A NAME CHOSEN FOR ONE CIRCLE (the join's "another name in this circle", an optional mask; decision 2026-11-06, and
 * Frits 2026-11-30: one persona name everywhere, another only by choice). A dated mark on that circle's registry
 * record, `{ handle, at }`: a restored device keeps it, a sibling takes the newer one, and a CLEAR is a mark too
 * (`handle: null`), so a device told of it takes it (an absent field is no news; a null one is).
 */
import { describe, it, expect } from 'vitest';
import {
  setCircleMembership, normaliseCircleMembership, isCircleMembershipRecord, chosenHandleOf,
} from '../src/circleMembership.js';

const base = (m) => ({ circleMemberships: { mode: 'own', value: m } });
const entry = (properties) => ({ properties });
const mark = (handle, at) => ({ chosenName: { handle, at } });

describe('the chosen-name mark on a circle membership record', () => {
  it('is recorded and survives the normaliser (an unknown facet would be dropped in silence)', () => {
    const p = setCircleMembership(base({ c1: { address: 'a1', handle: 'Masker' } }), 'c1', mark('Masker', 5));
    expect(p.circleMemberships.value.c1).toMatchObject({ address: 'a1', handle: 'Masker', chosenName: { handle: 'Masker', at: 5 } });
    expect(chosenHandleOf(entry(p), 'c1')).toBe('Masker');
  });
  it('a later patch that does not mention it keeps it (a key or sight write does not drop the mask)', () => {
    let p = setCircleMembership(base({ c1: { address: 'a1' } }), 'c1', mark('Masker', 5));
    p = setCircleMembership(p, 'c1', { sight: { putAway: true, at: 6 } });
    expect(chosenHandleOf(entry(p), 'c1')).toBe('Masker');
  });
  it('a CLEAR is a newer mark with no name: the circle hears the persona\'s name again', () => {
    let p = setCircleMembership(base({ c1: { address: 'a1' } }), 'c1', mark('Masker', 5));
    p = setCircleMembership(p, 'c1', mark(null, 9));
    expect(p.circleMemberships.value.c1.chosenName).toEqual({ handle: null, at: 9 });
    expect(chosenHandleOf(entry(p), 'c1')).toBeNull();
  });
  it('the newer mark wins: older news from a sibling changes nothing, in either direction', () => {
    let p = setCircleMembership(base({ c1: { address: 'a1' } }), 'c1', mark(null, 9));
    p = setCircleMembership(p, 'c1', mark('Masker', 5));
    expect(chosenHandleOf(entry(p), 'c1')).toBeNull();
    p = setCircleMembership(p, 'c1', mark('Anders', 12));
    expect(chosenHandleOf(entry(p), 'c1')).toBe('Anders');
  });
  it('a circle without one, or no record at all, has none', () => {
    const p = base({ c1: { address: 'a1', handle: 'Bea' } });
    expect(chosenHandleOf(entry(p), 'c1')).toBeNull();
    expect(chosenHandleOf(entry(p), 'nope')).toBeNull();
    expect(chosenHandleOf(null, 'c1')).toBeNull();
  });
  it('a malformed mark is refused', () => {
    expect(isCircleMembershipRecord({ address: 'a', chosenName: 'Masker' })).toBe(false);
    expect(isCircleMembershipRecord({ address: 'a', chosenName: { handle: '', at: 1 } })).toBe(false);
    expect(isCircleMembershipRecord({ address: 'a', chosenName: { handle: 'M' } })).toBe(false);
    expect(normaliseCircleMembership({ address: 'a', chosenName: { handle: 'M', at: 2 } }).chosenName).toEqual({ handle: 'M', at: 2 });
  });
});
