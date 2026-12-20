/**
 * The tiles' badge counts the open decisions of every circle. On a phone that joined a circle of 20 each new circle list
 * started a round over all circles while the last one still ran: four at once, up to five seconds for one circle's read.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createProposalCounts } from '../../src/v2/proposalCounts.js';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

/** Twelve circles, 300 ms a read: a round takes 3.6 s, longer than the window. */
function setup({ ids = Array.from({ length: 12 }, (_, i) => `c${i}`), open = {} } = {}) {
  const s = { ids, open, reads: [], running: 0, most: 0, told: [] };
  s.ask = createProposalCounts({
    circleIds: () => s.ids,
    countFor: async (id) => {
      s.reads.push(id); s.running += 1; s.most = Math.max(s.most, s.running);
      await new Promise((r) => { setTimeout(r, 300); });
      s.running -= 1;
      if (s.open[id] === 'broken') throw new Error('no');
      return s.open[id] ?? 0;
    },
    onCounts: (n) => s.told.push(n),
  });
  return s;
}

describe('the open decisions are counted one round at a time', () => {
  it('ten new circle lists during a join: never two rounds at once, and one more after the last', async () => {
    const s = setup();
    for (let i = 0; i < 10; i += 1) { s.ask(); await vi.advanceTimersByTimeAsync(400); }
    await vi.advanceTimersByTimeAsync(20_000);
    expect(s.most, 'reads at the same time').toBe(1);
    expect(s.reads.length / 12, 'rounds').toBeLessThanOrEqual(3);
    expect(s.reads.length % 12).toBe(0);
  });

  it('what came in while a round was going is in the next one, also a new circle', async () => {
    const s = setup({ ids: ['a', 'b'] });
    s.ask();
    await vi.advanceTimersByTimeAsync(350);          // a is read, b is being read
    s.open.a = 2; s.ids = ['a', 'b', 'new']; s.open.new = 1;
    s.ask();
    await vi.advanceTimersByTimeAsync(5000);
    expect(s.told).toEqual([{ a: 2, new: 1 }]);
  });

  it('the first ask of a quiet moment runs at once; an unchanged count tells nothing; a vote that closed takes the badge away', async () => {
    const s = setup({ ids: ['a'], open: { a: 1 } });
    s.ask(); await vi.advanceTimersByTimeAsync(0);
    expect(s.reads).toEqual(['a']);
    await vi.advanceTimersByTimeAsync(5000);
    s.ask(); await vi.advanceTimersByTimeAsync(5000);
    expect(s.told).toEqual([{ a: 1 }]);
    s.open.a = 0;
    s.ask(); await vi.advanceTimersByTimeAsync(5000);
    expect(s.told).toEqual([{ a: 1 }, {}]);
  });

  it('a circle that cannot be read shows no badge and stops nothing', async () => {
    const s = setup({ ids: ['a', 'b'], open: { a: 'broken', b: 3 } });
    s.ask(); await vi.advanceTimersByTimeAsync(5000);
    expect(s.told).toEqual([{ b: 3 }]);
  });

  /** The device's log, as far as the badge hears it. */
  const log = () => { const fns = new Set(); return { subscribe: (fn) => { fns.add(fn); return () => fns.delete(fn); }, land: (e) => fns.forEach((fn) => fn(e)) }; };

  it('a proposal, then a vote that closes it, landing while a round runs: on the badge after the one more, no new circle list needed', async () => {
    const s = setup(); const l = log(); s.ask.follow(l);
    s.ask();
    await vi.advanceTimersByTimeAsync(1000);         // c0 is read already, with nothing open
    s.open.c0 = 1; l.land({ type: 'governance', circleId: 'c0' });
    await vi.advanceTimersByTimeAsync(8000);
    expect(s.told).toEqual([{ c0: 1 }]);
    expect(s.reads.length, 'the one more reads its own circle only').toBe(13);
    s.ask(); await vi.advanceTimersByTimeAsync(1000);
    s.open.c0 = 0; l.land({ type: 'governance', circleId: 'c0' });
    await vi.advanceTimersByTimeAsync(8000);
    expect(s.told.at(-1)).toEqual({});
  });

  it('a count of one circle leaves the other badges; what is no decision or membership asks nothing; a stopped follower hears nothing', async () => {
    const s = setup({ ids: ['a', 'b'], open: { a: 1, b: 2 } }); const l = log(); const stop = s.ask.follow(l);
    s.ask(); await vi.advanceTimersByTimeAsync(5000);
    s.open.a = 3; s.open.b = 9;
    l.land({ type: 'chat-message', circleId: 'a' }); l.land({ type: 'governance', circleId: 'not-on-the-list' });
    await vi.advanceTimersByTimeAsync(5000);
    expect(s.reads.length).toBe(2);
    l.land({ type: 'governance', circleId: 'a' }); await vi.advanceTimersByTimeAsync(5000);
    expect(s.told.at(-1)).toEqual({ a: 3, b: 2 });
    stop(); l.land({ type: 'governance', circleId: 'b' }); await vi.advanceTimersByTimeAsync(5000);
    expect(s.told.at(-1)).toEqual({ a: 3, b: 2 });
  });
});
