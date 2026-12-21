/**
 * A join of a circle brings every member's statement at once. Each shell reads its circle list again when a membership
 * change lands; with twenty statements it read it twenty times, seconds of a phone's thread. The first change reads at
 * once, the rest of the burst shares one read per window, and what decides who may speak never waits for it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createBurstWindow, createShellReads } from '../../src/v2/burstWindow.js';
import { membershipLanded } from '../../src/v2/circleLanes.js';
import { makeCircleReachable } from '../../src/v2/householdRosterPairing.js';
import { createPresenceRounds } from '../../src/v2/presenceRounds.js';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('the shell\'s reads over a burst of membership changes', () => {
  it('the first at once, the rest together at the end, each circle named once', () => {
    const read = vi.fn(); const reads = createShellReads(read);
    reads('a');
    expect(read.mock.calls).toEqual([[['a']]]);
    for (let i = 0; i < 10; i += 1) { reads('a'); reads('b'); }
    expect(read).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    expect(read.mock.calls.slice(1)).toEqual([[['a', 'b']]]);
    vi.advanceTimersByTime(5000);
    expect(read).toHaveBeenCalledTimes(2);
    reads('a');
    expect(read, 'a quiet moment later: at once again').toHaveBeenCalledTimes(3);
  });

  it('a steady stream, one every half second, never keeps the screen waiting longer than a second', () => {
    const at = []; const reads = createShellReads(() => at.push(Date.now())); const t0 = Date.now();
    for (let i = 0; i < 22; i += 1) { reads('a'); vi.advanceTimersByTime(500); }
    vi.advanceTimersByTime(2000);
    expect(at.length).toBeLessThanOrEqual(12);
    expect(Math.max(...at.slice(1).map((t, i) => t - at[i]))).toBeLessThanOrEqual(1000);
    expect(at.at(-1) - t0, 'the last change is read too').toBeGreaterThanOrEqual(21 * 500);
  });

  it('a read slower than the window is never overtaken: the next starts after it, so an older answer cannot paint last', async () => {
    const painted = []; const started = [];
    let finishFirst = null;
    const reads = createBurstWindow({
      windowMs: 1000,
      run: async (values) => {
        const n = started.length + 1; started.push(n);
        const answer = `answer-${n}`;
        if (n === 1) await new Promise((r) => { finishFirst = r; });   // the first read takes longer than the window
        painted.push(answer);
      },
    });
    reads('a');
    reads('b');                         // a change while the first read is still going
    await vi.advanceTimersByTimeAsync(3000);
    expect(started, 'the second read waits for the first').toEqual([1]);
    finishFirst();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(painted, 'the newer answer is painted last').toEqual(['answer-1', 'answer-2']);
  });

  it('a read now, asked while a slow read is in flight, does not leave the window stuck', async () => {
    const runs = [];
    const reads = createBurstWindow({
      windowMs: 50,
      run: async (values) => { runs.push([...values]); await new Promise((r) => { setTimeout(r, 120); }); },
    });
    reads('a');
    await vi.advanceTimersByTimeAsync(20);
    reads.now('b');                     // my own act, while the first read is still going
    await vi.advanceTimersByTimeAsync(380);
    reads('c');                         // a later change
    await vi.advanceTimersByTimeAsync(1000);
    expect(runs, 'every value is read, none waits for good').toEqual([['a'], ['b'], ['c']]);
  });

  it('my own leave or removal does not wait: read now, with what was waiting', () => {
    const read = vi.fn(); const reads = createShellReads(read);
    reads('a'); reads('b');
    reads.now('c');
    expect(read.mock.calls).toEqual([[['a']], [['b', 'c']]]);
    vi.advanceTimersByTime(5000);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('a read that fails does not end the window', () => {
    let n = 0; const reads = createShellReads(() => { n += 1; throw new Error('no'); });
    expect(() => { reads('a'); reads('a'); vi.advanceTimersByTime(1000); }).not.toThrow();
    expect(n).toBe(2);
  });

  it('a stopped window drops what was waiting', () => {
    const run = vi.fn(); const w = createBurstWindow({ run, windowMs: 100 });
    w(1); w(2); w.stop(); vi.advanceTimersByTime(1000);
    expect(run.mock.calls).toEqual([[[1]]]);
  });
});

describe('what does not wait for it', () => {
  it('the roster read again and who may speak run for every statement, at once', () => {
    const agent = { rosterReads: { invalidate: vi.fn() }, rereadCircleSenders: vi.fn(async () => {}), callSkill: async () => ({ members: [] }) };
    const read = vi.fn(); const landed = membershipLanded(agent, createShellReads(read));
    for (let i = 0; i < 22; i += 1) landed('a');
    expect(agent.rosterReads.invalidate).toHaveBeenCalledTimes(22);
    expect(agent.rereadCircleSenders).toHaveBeenCalledTimes(22);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('a circle just joined is registered and bound by its own join, while the shared read still waits', async () => {
    const registered = [];
    const register = createPresenceRounds({ register: async (ids) => { registered.push([...ids]); return ids; }, announce: async () => {} });
    const read = vi.fn(() => register([])); const reads = createShellReads(read);
    reads('old'); reads('new');                     // the window is open, and the new circle waits in it
    await vi.advanceTimersByTimeAsync(1);
    const agent = { callSkill: async () => ({ members: [{ webid: 'm' }] }), registerPeerAddress: vi.fn(), recordCircleSenders: vi.fn(async () => {}) };
    const r = await makeCircleReachable({ agent, circleId: 'new', registerCirclePresence: register });
    expect(r.registered).toBe(true);
    expect(registered.at(-1)).toEqual(['new']);
    expect(agent.recordCircleSenders, 'who may speak there is recorded by the join').toHaveBeenCalledWith(expect.objectContaining({ circleId: 'new' }));
    expect(read, 'no further shared read was needed for it').toHaveBeenCalledTimes(1);
  });
});
