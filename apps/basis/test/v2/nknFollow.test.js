/**
 * A persona's NKN client FOLLOWS the one reader: started when it says on, stopped when it says off, and looked at
 * again when the period that keeps it on ends, so an hour's NKN stops after the hour without anyone touching it.
 */
import { describe, it, expect } from 'vitest';
import { nknChoiceFrom } from '../../src/v2/nknSwitch.js';
import { followNkn, nknClientFor, followNknPersonas } from '../../src/v2/nknFollow.js';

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

  it('a start that fails is tried again by itself, after a growing wait, until it opens; no one has to look', async () => {
    const r = { timers: [] };
    let fails = 3;
    const calls = [];
    const f = followNkn({
      personaId: 'p1',
      read: async () => ({ p1: { persona: nknChoiceFrom('always', T0) } }),
      start: async () => { calls.push('start'); if (fails-- > 0) throw new Error('nkn down at boot'); },
      stop: async () => { calls.push('stop'); },
      now: () => T0,
      setTimer: (fn, ms) => { const t = { fn, ms, cleared: false }; r.timers.push(t); return t; },
      clearTimer: (t) => { if (t) t.cleared = true; },
      retryMs: 1000, retryMaxMs: 3000,
    });
    await f.refresh();
    expect(f.running()).toBe(false);
    const waits = [];
    for (let i = 0; i < 3; i++) {
      const t = r.timers.filter((x) => !x.cleared).at(-1);
      waits.push(t.ms);
      t.cleared = true;
      await t.fn();
    }
    expect(calls).toEqual(['start', 'start', 'start', 'start']);
    expect(waits).toEqual([1000, 2000, 3000]);
    expect(f.running()).toBe(true);
    expect(r.timers.filter((x) => !x.cleared)).toEqual([]);   // "always" has no end: no timer once open
  });

  it('a retry waiting when the person switches it off does not start it', async () => {
    let stored = { p1: { persona: nknChoiceFrom('always', T0) } };
    const timers = [];
    const calls = [];
    const f = followNkn({
      personaId: 'p1',
      read: async () => stored,
      start: async () => { calls.push('start'); throw new Error('down'); },
      stop: async () => { calls.push('stop'); },
      now: () => T0,
      setTimer: (fn, ms) => { const t = { fn, ms, cleared: false }; timers.push(t); return t; },
      clearTimer: (t) => { if (t) t.cleared = true; },
      retryMs: 1000,
    });
    await f.refresh();
    stored = {};
    await f.refresh();
    expect(timers.filter((x) => !x.cleared)).toEqual([]);
    expect(calls).toEqual(['start']);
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

// THE TWO SHAPES, ONE CHOOSER: the primary persona IS the agent's main identity, so its NKN is the router's slot (its
// sends take the router); every other persona opens a client of its own. Both at the persona's own seed.
function fakeSa() {
  const log = [];
  return {
    log,
    peer: {
      connect: async (o) => { log.push(['connect', o.nknSeed]); },
      disconnect: async () => { log.push(['disconnect']); },
      personas: {
        add: async (id, o) => { log.push(['add', id.pubKey, o.seed]); },
        remove: async (pub) => { log.push(['remove', pub]); },
      },
    },
  };
}
const rt = (pub, seed) => ({ chatId: { pubKey: pub }, seed });
const seedOf = (r) => r.seed ?? null;

describe('the client a persona\'s NKN is', () => {
  it('the primary persona starts and stops the router slot at its seed', async () => {
    const sa = fakeSa();
    const c = nknClientFor({ sa, pid: 'default', primaryId: 'default', rt: rt('A', 's-a'), seedOf, nknLib: {} });
    await c.start(); await c.stop();
    expect(sa.log).toEqual([['connect', 's-a'], ['disconnect']]);
  });

  it('any other persona starts and stops a client of its own at its seed', async () => {
    const sa = fakeSa();
    const c = nknClientFor({ sa, pid: 'p2', primaryId: 'default', rt: rt('B', 's-b'), seedOf, nknLib: {} });
    await c.start(); await c.stop();
    expect(sa.log).toEqual([['add', 'B', 's-b'], ['remove', 'B']]);
  });

  it('a persona with no seed yet does not start (no client at a seed someone could compute)', async () => {
    const sa = fakeSa();
    const c = nknClientFor({ sa, pid: 'p2', primaryId: 'default', rt: rt('B', null), seedOf, nknLib: {} });
    await expect(c.start()).rejects.toThrow();
    expect(sa.log).toEqual([]);
  });
});

describe('every persona follows the reader', () => {
  it('starts what the reader says on, per persona, and stops all at the end', async () => {
    const sa = fakeSa();
    const all = new Map([['default', rt('A', 's-a')], ['p2', rt('B', 's-b')], ['p3', rt('C', 's-c')]]);
    let stored = { default: { persona: nknChoiceFrom('always', T0) }, p3: { ownDevices: nknChoiceFrom('day', T0) } };
    const f = followNknPersonas({
      personas: () => [...all.entries()],
      read: async () => stored,
      clientFor: (pid, r) => nknClientFor({ sa, pid, primaryId: 'default', rt: r, seedOf, nknLib: {} }),
      now: () => T0,
    });
    await f.refresh();
    expect(sa.log).toEqual([['connect', 's-a'], ['add', 'C', 's-c']]);
    stored = { p3: { ownDevices: nknChoiceFrom('day', T0) } };
    await f.refresh();
    expect(sa.log.at(-1)).toEqual(['disconnect']);
    all.set('p4', rt('D', 's-d'));
    stored = { ...stored, p4: { persona: nknChoiceFrom('always', T0) } };
    await f.refresh();
    expect(sa.log.at(-1)).toEqual(['add', 'D', 's-d']);
    await f.stop();
    expect(sa.log.slice(-2).map((x) => x.join(':')).sort()).toEqual(['remove:C', 'remove:D']);
  });

  it('after stop() nothing opens: a late look (a content key, a moved root) starts no client', async () => {
    const sa = fakeSa();
    const f = followNknPersonas({
      personas: () => [['p2', rt('B', 's-b')]],
      read: async () => ({ p2: { persona: nknChoiceFrom('always', T0) } }),
      clientFor: (pid, r) => nknClientFor({ sa, pid, primaryId: 'default', rt: r, seedOf, nknLib: {} }),
      now: () => T0,
    });
    await f.stop();
    await f.refresh();
    expect(sa.log).toEqual([]);
    expect(f.running()).toEqual([]);
  });

  it('a persona gone from the device has its client stopped', async () => {
    const sa = fakeSa();
    const all = new Map([['p2', rt('B', 's-b')]]);
    const f = followNknPersonas({
      personas: () => [...all.entries()],
      read: async () => ({ p2: { persona: nknChoiceFrom('always', T0) } }),
      clientFor: (pid, r) => nknClientFor({ sa, pid, primaryId: 'default', rt: r, seedOf, nknLib: {} }),
      now: () => T0,
    });
    await f.refresh();
    all.delete('p2');
    await f.refresh();
    expect(sa.log).toEqual([['add', 'B', 's-b'], ['remove', 'B']]);
  });
});

describe('a persona whose root moved reopens at the new address', () => {
  it('a new root epoch closes the old client and opens one at the new seed; the same epoch changes nothing', async () => {
    const sa = fakeSa();
    const r = { chatId: { pubKey: 'B' }, seed: 's-1', epoch: 0 };
    const f = followNknPersonas({
      personas: () => [['p2', r]],
      read: async () => ({ p2: { persona: nknChoiceFrom('always', T0) } }),
      clientFor: (pid, x) => nknClientFor({ sa, pid, primaryId: 'default', rt: x, seedOf, nknLib: {} }),
      versionOf: (x) => x.epoch,
      now: () => T0,
    });
    await f.refresh();
    await f.refresh();
    expect(sa.log).toEqual([['add', 'B', 's-1']]);
    r.seed = 's-2'; r.epoch = 1;
    await f.refresh();
    expect(sa.log).toEqual([['add', 'B', 's-1'], ['remove', 'B'], ['add', 'B', 's-2']]);
  });
});
