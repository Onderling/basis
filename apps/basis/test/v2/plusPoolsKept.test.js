/**
 * HOW MANY "+" POOLS ARE KEPT is a register param (`assistant.plusPoolsKept`), and the cache keeps exactly that many:
 * the oldest is read again once one more was read. A kept pool reads nothing (it asks the clock not once).
 */
import { describe, it, expect } from 'vitest';
import { plusSuggestionPoolInSlices, PLUS_POOLS_KEPT } from '../../src/v2/vandaagPlus.js';

describe('the "+" pools kept', () => {
  it('is a register param, and the cache holds that many', async () => {
    expect(PLUS_POOLS_KEPT).toBe(4);
    let reads = 0;
    const now = () => { reads += 1; return 0; };
    const read = (n) => plusSuggestionPoolInSlices({ circles: [{ id: `kept-${n}`, name: `Kept ${n}` }] }, { now, yieldTurn: async () => {} });
    for (let n = 0; n <= PLUS_POOLS_KEPT; n++) await read(n);   // one more than kept
    reads = 0; await read(PLUS_POOLS_KEPT);
    expect(reads, 'the newest is kept').toBe(0);
    reads = 0; await read(0);
    expect(reads, 'the oldest was let go').toBeGreaterThan(0);
  });
});
