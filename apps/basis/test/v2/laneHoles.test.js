/**
 * WHAT A DEVICE LACKS IN THE MIDDLE OF A LANE (laneHoles.js): which missing predecessor is a hole, and which is only gone.
 */
import { describe, it, expect } from 'vitest';
import { holesIn, lacksOf } from '../../src/v2/laneHoles.js';

const b = (author, n, parent, deps) => ({ author, hash: `${author}${n}`, parentHash: parent ? `${author}${parent}` : null, ...(deps ? { deps } : {}) });

describe('the holes in what a device holds', () => {
  it('a whole lane has none', () => {
    expect(holesIn([b('a', 1), b('a', 2, 1), b('b', 1, null, ['a2'])])).toEqual([]);
  });
  it('a statement missed in the middle is one, also when others have written since', () => {
    expect(holesIn([b('a', 1), b('a', 3, 2)])).toEqual(['a2']);
    expect(holesIn([b('a', 1), b('a', 3, 2), b('b', 1, null, ['a3'])])).toEqual(['a2']);
  });
  it('a line only another member points to: named through what that member saw', () => {
    expect(holesIn([b('b', 1), b('a', 1, null, ['b1']), b('b', 2, 1, ['a2'])])).toEqual(['a2']);
  });
  it('what aged out or was cleared is not one: nothing older of that writer is held', () => {
    expect(holesIn([b('a', 8, 7), b('a', 9, 8), b('b', 5, 4, ['a7'])])).toEqual([]);
  });
  it('two holes behind a cleared start: the start is not named, the hole is', () => {
    expect(holesIn([b('a', 8, 7), b('a', 10, 9)])).toEqual(['a9']);
  });
  it('a hole filled late does not make its own predecessor one', () => {
    // a8 came after a9 and a10; a7 was cleared
    expect(holesIn([b('a', 9, 8), b('a', 10, 9), b('a', 8, 7)])).toEqual([]);
  });
  it('never more than the cap, the newest first', () => {
    const lane = [b('a', 0)];
    for (let n = 2; n <= 20; n += 2) lane.push(b('a', n, n - 1));
    expect(holesIn(lane, 3)).toEqual(['a19', 'a17', 'a15']);
  });
  it('an answerer reads strings only, and no more than the cap', () => {
    expect([...lacksOf({ lacks: ['x', 3, null, ''] })]).toEqual(['x']);
    expect(lacksOf({ lacks: Array.from({ length: 5000 }, (_, i) => `h${i}`) }).size).toBe(20);
    expect(lacksOf({}).size).toBe(0);
    expect(lacksOf({ lacks: 'x' }).size).toBe(0);
  });
});
