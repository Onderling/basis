/**
 * The device's own re-ask of a join its admin did not answer (joinReask.js): the waits grow, it ends when a try is done
 * or the invite ends, and the person's own join ends it.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { createJoinReask, joinReaskKey, REASK } from '../../src/v2/joinReask.js';

afterEach(() => { vi.useRealTimers(); });

describe('a join asked again by the joiner\'s device', () => {
  it('waits longer each time, up to the most, and stops when a try is done', async () => {
    vi.useFakeTimers();
    const r = createJoinReask({ firstMs: 100, maxMs: 300, now: () => Date.now(), logger: {} });
    const at = [];
    let n = 0;
    r.keep('c|k|default', async () => { at.push(Date.now()); n += 1; return n >= 4 ? REASK.DONE : REASK.AGAIN; }, { until: Date.now() + 10_000 });
    const t0 = Date.now();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(at.map((t) => t - t0)).toEqual([100, 300, 600, 900]);   // 100, then 200, then 300 (the most), 300
    expect(r.size()).toBe(0);
  });

  it('stops when the invite ends, and asks nothing for an invite that ended', async () => {
    vi.useFakeTimers();
    const r = createJoinReask({ firstMs: 100, maxMs: 100, now: () => Date.now(), logger: {} });
    let n = 0;
    r.keep('a', async () => { n += 1; return REASK.AGAIN; }, { until: Date.now() + 350 });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(n).toBe(4);   // at 100, 200, 300 and at the end itself (350)
    expect(r.size()).toBe(0);
    expect(r.keep('b', async () => REASK.AGAIN, { until: Date.now() - 1 })).toBe(false);
  });

  it('is ended by the person\'s own join, and a second keep of the same join keeps its wait', async () => {
    vi.useFakeTimers();
    const r = createJoinReask({ firstMs: 100, maxMs: 1_000, now: () => Date.now(), logger: {} });
    const first = vi.fn(async () => REASK.AGAIN); const second = vi.fn(async () => REASK.AGAIN);
    r.keep('j', first);
    r.keep('j', second);   // the newer try is the one run
    await vi.advanceTimersByTimeAsync(100);
    expect(first).not.toHaveBeenCalled(); expect(second).toHaveBeenCalledTimes(1);
    r.cancel('j');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(second).toHaveBeenCalledTimes(1);
    expect(r.has('j')).toBe(false);
  });

  it('keys one join by its circle, code and persona', () => {
    expect(joinReaskKey({ groupId: 'g', code: 'c' })).toBe('g|c|default');
    expect(joinReaskKey({ groupId: 'g', code: 'c' }, 'p1')).toBe('g|c|p1');
    expect(joinReaskKey({ groupId: 'g' })).toBeNull();
  });
});
