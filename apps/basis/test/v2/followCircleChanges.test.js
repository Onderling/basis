/**
 * An open Lists view re-reads when its circle changes, also when the change is a member's that LANDED (the two-phone
 * walk: "Nothing yet" stayed on an open Lists tab while a list arrived from the other phone). One follower both
 * shells hand the agent's `onCircleChanged`: this circle's changes only, unsubscribed when the view goes.
 */
import { describe, it, expect, vi } from 'vitest';
import { followCircleChanges } from '../../src/v2/followCircleChanges.js';

function feed() {
  const fns = new Set();
  return {
    onCircleChanged: (fn) => { fns.add(fn); return () => fns.delete(fn); },
    fire: (cid, origin) => { for (const fn of fns) fn(cid, { origin }); },
    size: () => fns.size,
  };
}

describe('followCircleChanges', () => {
  it('a landed change of THIS circle re-reads; another circle does not', () => {
    const f = feed();
    const onChange = vi.fn();
    followCircleChanges({ onCircleChanged: f.onCircleChanged, circleId: 'c1', onChange });
    f.fire('c1', 'landed');
    f.fire('c2', 'landed');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({ origin: 'landed' });
  });
  it('the returned stop unsubscribes', () => {
    const f = feed();
    const stop = followCircleChanges({ onCircleChanged: f.onCircleChanged, circleId: 'c1', onChange: () => {} });
    expect(f.size()).toBe(1);
    stop();
    expect(f.size()).toBe(0);
  });
  it('ONE follower per owner: a view rendered twice into the same element draws once per change', () => {
    const f = feed();
    const owner = {};
    const first = vi.fn();
    const second = vi.fn();
    followCircleChanges({ onCircleChanged: f.onCircleChanged, circleId: 'c1', onChange: first, owner });
    followCircleChanges({ onCircleChanged: f.onCircleChanged, circleId: 'c1', onChange: second, owner });
    f.fire('c1', 'landed');
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    expect(f.size()).toBe(1);
  });
  it('A BURST (a catch-up, a long history landing) re-reads at once and then ONCE more at the window\'s end, not per change', () => {
    vi.useFakeTimers();
    try {
      const f = feed();
      const onChange = vi.fn();
      followCircleChanges({ onCircleChanged: f.onCircleChanged, circleId: 'c1', onChange, coalesceMs: 300 });
      f.fire('c1', 'landed');
      expect(onChange, 'the first change waits for nothing').toHaveBeenCalledTimes(1);
      for (let i = 0; i < 50; i += 1) f.fire('c1', 'landed');
      expect(onChange, 'fifty more inside the window re-read nothing yet').toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(300);
      expect(onChange, 'the window ends in one re-read for all fifty').toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(1000);
      expect(onChange).toHaveBeenCalledTimes(2);
      f.fire('c1', 'landed');
      expect(onChange, 'after a quiet window a change is at once again').toHaveBeenCalledTimes(3);
    } finally { vi.useRealTimers(); }
  });

  it('a stopped follower drops a pending trailing re-read', () => {
    vi.useFakeTimers();
    try {
      const f = feed();
      const onChange = vi.fn();
      const stop = followCircleChanges({ onCircleChanged: f.onCircleChanged, circleId: 'c1', onChange, coalesceMs: 300 });
      f.fire('c1', 'landed'); f.fire('c1', 'landed');
      stop();
      vi.advanceTimersByTime(1000);
      expect(onChange).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });

  it('a host without the feed follows nothing, and says so by a no-op stop', () => {
    expect(typeof followCircleChanges({ onCircleChanged: null, circleId: 'c1', onChange: () => {} })).toBe('function');
  });
});
