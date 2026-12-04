/**
 * A persona's NKN client FOLLOWS the one reader: started when it says on, stopped when it says off, and looked at
 * again when the period that keeps it on ends, so an hour's NKN stops after the hour without anyone touching it.
 */
import { describe, it, expect } from 'vitest';
import { nknChoiceFrom } from '../../src/v2/nknSwitch.js';
import { followNkn } from '../../src/v2/nknFollow.js';

const T0 = Date.UTC(2026, 11, 4, 12, 0, 0);
const HOUR = 3600_000;

function rig(choices) {
  const calls = [];
  const timers = [];
  let now = T0;
  let stored = choices;
  const f = followNkn({
    personaId: 'p1',
    read: async () => stored,
    start: async () => { calls.push('start'); },
    stop: async () => { calls.push('stop'); },
    now: () => now,
    setTimer: (fn, ms) => { const t = { fn, at: now + ms, cleared: false }; timers.push(t); return t; },
    clearTimer: (t) => { if (t) t.cleared = true; },
  });
  return {
    f, calls, timers,
    set: (c) => { stored = c; },
    advance: async (ms) => { now += ms; for (const t of timers.filter((x) => !x.cleared && x.at <= now)) { t.cleared = true; await t.fn(); } },
  };
}

describe('the NKN client follows the reader', () => {
  it('off: never started; on: started once, however often it is asked', async () => {
    const r = rig({});
    await r.f.refresh();
    expect(r.calls).toEqual([]);
    r.set({ p1: { contacts: { a: nknChoiceFrom('always', T0) } } });
    await r.f.refresh();
    await r.f.refresh();
    expect(r.calls).toEqual(['start']);
    expect(r.f.running()).toBe(true);
  });

  it('an hour\'s NKN stops when the hour ends, with no one asking', async () => {
    const r = rig({ p1: { contacts: { a: nknChoiceFrom('hour', T0) } } });
    await r.f.refresh();
    expect(r.calls).toEqual(['start']);
    await r.advance(HOUR - 1);
    expect(r.calls).toEqual(['start']);
    await r.advance(1);
    expect(r.calls).toEqual(['start', 'stop']);
    expect(r.f.running()).toBe(false);
  });

  it('switched off: stopped at the next look; a timer from before is cleared', async () => {
    const r = rig({ p1: { contacts: { a: nknChoiceFrom('day', T0) } } });
    await r.f.refresh();
    r.set({});
    await r.f.refresh();
    expect(r.calls).toEqual(['start', 'stop']);
    expect(r.timers.every((t) => t.cleared)).toBe(true);
  });

  it('choices not known yet (read before the key) change nothing: a running client keeps running', async () => {
    const r = rig({ p1: { persona: nknChoiceFrom('always', T0) } });
    await r.f.refresh();
    r.set(null);
    await r.f.refresh();
    expect(r.calls).toEqual(['start']);
  });

  it('a start that fails leaves it not running, and the next look tries again', async () => {
    let fail = true;
    const calls = [];
    const f = followNkn({
      personaId: 'p1',
      read: async () => ({ p1: { persona: nknChoiceFrom('always', T0) } }),
      start: async () => { calls.push('start'); if (fail) throw new Error('no network'); },
      stop: async () => { calls.push('stop'); },
      now: () => T0, setTimer: () => null, clearTimer: () => {},
    });
    await f.refresh();
    expect(f.running()).toBe(false);
    fail = false;
    await f.refresh();
    expect(f.running()).toBe(true);
    expect(calls).toEqual(['start', 'start']);
  });

  it('stop() at the end stops a running client and no timer fires after', async () => {
    const r = rig({ p1: { contacts: { a: nknChoiceFrom('hour', T0) } } });
    await r.f.refresh();
    await r.f.stop();
    expect(r.calls).toEqual(['start', 'stop']);
    await r.advance(2 * HOUR);
    expect(r.calls).toEqual(['start', 'stop']);
  });
});
