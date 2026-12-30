import { describe, it, expect } from 'vitest';
import { makeParkedRejudge } from '../../src/v2/parkedRejudge.js';

const settle = () => new Promise((r) => { setTimeout(r, 0); });

describe('a parked envelope is judged again when the roster GAINED a key, not after the read the park started', () => {
  it('the park\'s own read finds nothing new: its one re-judge is not spent (the introduction is still being recorded)', async () => {
    const rejudged = [];
    const p = makeParkedRejudge({ refresh: async () => {}, rejudge: (c) => rejudged.push(c) });
    p.onParked('c1', { reason: 'stale-roster' });
    await settle(); await settle();
    expect(rejudged).toEqual([]);
  });

  it('the record that lands the key judges the parked envelopes', () => {
    const rejudged = [];
    const p = makeParkedRejudge({ refresh: async () => {}, rejudge: (c) => rejudged.push(c) });
    expect(p.afterRecord('c1', ['a', 'b'], ['a', 'b', 'n'])).toBe(true);
    expect(rejudged).toEqual(['c1']);
  });

  it('a key replaced by another (the count unchanged) is a gain too', () => {
    const rejudged = [];
    const p = makeParkedRejudge({ refresh: async () => {}, rejudge: (c) => rejudged.push(c) });
    expect(p.afterRecord('c1', ['a', 'old'], ['a', 'new'])).toBe(true);
    expect(rejudged).toEqual(['c1']);
  });

  it('nothing new: nothing judged', () => {
    const rejudged = [];
    const p = makeParkedRejudge({ refresh: async () => {}, rejudge: (c) => rejudged.push(c) });
    expect(p.afterRecord('c1', ['a', 'b'], ['b', 'a'])).toBe(false);
    expect(p.afterRecord('c1', ['a', 'b'], ['a'])).toBe(false);
    expect(rejudged).toEqual([]);
  });
  it('an UNBOUND sender (its key already on the roster, its address not bound yet) is judged right after the rebind: no key is gained there', async () => {
    const rejudged = [];
    const p = makeParkedRejudge({ refresh: async () => {}, rejudge: (c) => rejudged.push(c) });
    p.onParked('c1', { reason: 'unbound-sender' });
    await settle(); await settle();
    expect(rejudged).toEqual(['c1']);
  });
});
