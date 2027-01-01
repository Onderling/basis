/**
 * LEAVING A CIRCLE LANDS ON THE CIRCLE LIST (walk 2026-12-31): left from inside the circle, the phone went back to
 * that circle's page and the web stayed on its admin panel, both showing a circle the person had just left. Where a
 * leave lands is decided once (`whereLeaveLands`); both shells call it (seam `leave-lands-on-circles`).
 */
import { describe, it, expect } from 'vitest';
import { whereLeaveLands } from '../../src/v2/leaveLanding.js';

describe('where a leave lands', () => {
  it('leaving the circle that is open closes it and lands on the circle list', () => {
    expect(whereLeaveLands({ leftCircleId: 'c1', openCircleId: 'c1' })).toBe('circles');
  });

  it('leaving from the list (no circle open) lands on the circle list', () => {
    expect(whereLeaveLands({ leftCircleId: 'c1', openCircleId: null })).toBe('circles');
    expect(whereLeaveLands({ leftCircleId: 'c1' })).toBe('circles');
  });

  it('leaving another circle than the open one leaves the open one alone', () => {
    expect(whereLeaveLands({ leftCircleId: 'c1', openCircleId: 'c2' })).toBe('stay');
  });
});
