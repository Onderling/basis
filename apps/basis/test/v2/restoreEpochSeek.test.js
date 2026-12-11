import { describe, it, expect } from 'vitest';
import { createRestoreEpochSeek } from '../../src/v2/restoreEpochSeek.js';

const quiet = { info: () => {} };
const harness = (answersAt, steps = 6) => {
  const moves = [];
  const seek = createRestoreEpochSeek({
    moveTo: async (e) => { moves.push(e); },
    answeredAt: async (e) => answersAt.includes(e),
    steps, logger: quiet,
  });
  return { seek, moves };
};

describe('a restored device finds the epoch its members hold', () => {
  it('stops at the first epoch a member answers at, and stays there', async () => {
    const { seek, moves } = harness([2, 3]);
    expect(await seek.seek(0)).toEqual({ found: 2, tried: [1, 2] });
    expect(moves).toEqual([1, 2]);
  });

  it('goes back to the start epoch when no epoch up to the bound answers', async () => {
    const { seek, moves } = harness([9], 3);
    expect(await seek.seek(1)).toEqual({ found: null, tried: [2, 3, 4] });
    expect(moves).toEqual([2, 3, 4, 1]);
  });

  it('the epoch the own row names comes first, also below the start, and is not tried twice', async () => {
    const below = harness([1]);
    expect(await below.seek.seek(4, { first: [1] })).toEqual({ found: 1, tried: [1] });
    const above = harness([9], 3);
    expect(await above.seek.seek(1, { first: [3, 1] })).toEqual({ found: null, tried: [3, 2, 4] });
    expect(above.moves).toEqual([3, 2, 4, 1]);
  });

  it('a bound of 0 tries nothing and moves nowhere', async () => {
    const { seek, moves } = harness([1], 0);
    expect(await seek.seek(0)).toEqual({ found: null, tried: [] });
    expect(moves).toEqual([]);
  });

  it('runs one seek at a time', async () => {
    let release;
    const gate = new Promise((r) => { release = r; });
    const moves = [];
    const seek = createRestoreEpochSeek({ moveTo: async (e) => { moves.push(e); }, answeredAt: async () => { await gate; return true; }, logger: quiet });
    const a = seek.seek(0); const b = seek.seek(0);
    expect(seek.running()).toBe(true);
    release();
    expect(await a).toEqual(await b);
    expect(moves).toEqual([1]);
    expect(seek.running()).toBe(false);
  });
});
