/**
 * The introduction of a re-key's next address, handed to the device that signs: the answer names the statement, and one
 * that comes too late is signed by nobody, for the retirement's cut would leave it out.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createIntroducedByThePoint } from '../src/core/agent/introducedByThePoint.js';

const act = { kind: 'address', circleId: 'c1', payload: { address: 'next' } };
const make = (o = {}) => {
  const sent = []; const withdrawn = []; const freed = [];
  const it = createIntroducedByThePoint({
    handOver: async (_lane, a) => { sent.push(a); return { actId: 'a1', held: false }; },
    withdraw: async (id) => { withdrawn.push(id); }, circleAddressFor: () => 'old',
    holdActs: ([c]) => () => freed.push(c), waitMs: 1000, ...o,
  });
  return { it, sent, withdrawn, freed };
};

describe('the next address, said by the device that signs', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('the answer names the statement', async () => {
    const { it: x, withdrawn } = make();
    const said = x.say(act); await vi.advanceTimersByTimeAsync(10);
    x.acked('a1', 'h1');
    expect(await said).toBe('h1'); expect(withdrawn).toEqual([]);
  });
  it('an answer that is there before the send returns counts', async () => {
    let x; ({ it: x } = make({ handOver: async () => { x.acked('a1', 'h1'); return { actId: 'a1' }; } }));
    expect(await x.say(act)).toBe('h1');
  });
  it('no answer in time: nothing said, taken back, and the device that signs does not sign it any more', async () => {
    const { it: x, sent, withdrawn } = make();
    const said = x.say(act); await vi.advanceTimersByTimeAsync(1001);
    expect(await said).toBeNull(); expect(withdrawn).toEqual(['a1']);
    expect(x.tooLate(sent[0])).toBe(true);
  });
  it('that device is away: no wait at all', async () => {
    const { it: x, withdrawn } = make({ handOver: async () => ({ actId: 'a1', held: true }) });
    expect(await x.say(act)).toBeNull(); expect(withdrawn).toEqual(['a1']);
  });
  it('signed there: the person\'s own acts wait until that device moved, and not for good', async () => {
    const { it: x, freed } = make();
    const good = { ...act, goodUntil: Date.now() + 1000 };
    expect(x.tooLate(good)).toBe(false);
    x.signed(good); expect(freed).toEqual([]);
    x.moved(['c1']); expect(freed).toEqual(['c1']);
    x.signed(good); await vi.advanceTimersByTimeAsync(2001); expect(freed).toEqual(['c1', 'c1']);
  });
  it('standing at that address already, it signs no introduction to it', () => {
    const { it: x } = make({ circleAddressFor: () => 'next' });
    expect(x.tooLate({ ...act, goodUntil: Date.now() + 1000 })).toBe(true);
  });
});
