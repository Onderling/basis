import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createCatchUpAfterRefusal } from '../../src/v2/catchUpAfterRefusal.js';
import { buildCircleLanes, pullCircleLanesFromMembers, JOIN_PULL_LANES } from '../../src/v2/circleLanes.js';

describe('the shared lane table hands the agent its one-circle pull', () => {
  it('buildCircleLanes registers a pull that covers every lane a joiner pulls, and a device with no lanes survives it', async () => {
    let pull = null;
    buildCircleLanes({ agent: { setCatchUpAfterRefusal: (fn) => { pull = fn; }, callSkill: async () => ({}), sendPeerMessage: async () => {} } });
    expect(typeof pull, 'the agent was handed the pull').toBe('function');
    const settled = await pull('kring');
    expect(settled.length).toBe(JOIN_PULL_LANES.length);
    expect(settled.every((s) => s.status === 'fulfilled')).toBe(true);
    // …and the pull from named members only: with no lanes and no rows, nobody is asked
    expect(await pull('kring', { members: ['anna'] })).toEqual({ asked: 0 });
  });

  it('the pull from named members asks only their live addresses, on every lane a joiner pulls, and never this device', async () => {
    const asked = [];
    const catchUps = Object.fromEntries(JOIN_PULL_LANES.map((lane) => [lane, { requestFrom: async (address, circleId) => { asked.push([lane, address, circleId]); } }]));
    const rows = [
      { webid: 'me', circleAddress: 'mine' },
      { webid: 'anna', circleAddress: 'anna-next', circleAddresses: ['anna-next', 'anna-tablet'], retiredAddresses: [{ address: 'anna-left', held: true }] },
      { webid: 'bram', circleAddress: 'bram-here' }, { webid: 'cas', circleAddress: 'cas-here' },
    ];
    const callSkill = async (_app, op) => (op === 'listGroupMembers' ? { members: rows } : {});
    expect(await pullCircleLanesFromMembers(catchUps, 'kring', ['anna'], { callSkill, ownAddress: 'mine' })).toEqual({ asked: 2 * JOIN_PULL_LANES.length });
    expect([...new Set(asked.map((a) => a[1]))].sort(), 'not bram, not cas, not the retired address').toEqual(['anna-next', 'anna-tablet']);
    expect([...new Set(asked.map((a) => a[0]))]).toEqual(JOIN_PULL_LANES);
    // a member who shows no live address here, or is not on the roster: nobody is asked
    rows[1] = { webid: 'anna', retiredAddresses: [{ address: 'anna-left', held: true }] };
    expect(await pullCircleLanesFromMembers(catchUps, 'kring', ['anna', 'gone'], { callSkill, ownAddress: 'mine' })).toEqual({ asked: 0 });
    // our own row is never asked, whoever names it
    expect(await pullCircleLanesFromMembers(catchUps, 'kring', ['me'], { callSkill, ownAddress: 'mine' })).toEqual({ asked: 0 });
  });
});

describe('a circle that refused an envelope is pulled once when its roster gains a key', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  const make = () => {
    const pulls = [];
    const c = createCatchUpAfterRefusal({ debounceMs: 1000 });
    c.setPull((cid) => { pulls.push(cid); });
    return { c, pulls };
  };

  it('a roster that gains a key with nothing refused pulls nothing', async () => {
    const { c, pulls } = make();
    c.rosterGained('kring');
    await vi.advanceTimersByTimeAsync(5000);
    expect(pulls).toEqual([]);
  });

  it('a refusal alone pulls nothing: the sender is still unknown', async () => {
    const { c, pulls } = make();
    c.refused('kring');
    await vi.advanceTimersByTimeAsync(5000);
    expect(pulls).toEqual([]);
    expect(c.waiting()).toEqual(['kring']);
  });

  it('a refusal, then keys gained in a burst: one pull, after the last one, for that circle only', async () => {
    const { c, pulls } = make();
    c.refused('kring'); c.refused('kring');
    c.rosterGained('kring');
    await vi.advanceTimersByTimeAsync(600);
    c.rosterGained('kring');
    c.rosterGained('other');
    await vi.advanceTimersByTimeAsync(600);
    expect(pulls, 'the timer restarted on the second key').toEqual([]);
    await vi.advanceTimersByTimeAsync(500);
    expect(pulls).toEqual(['kring']);
    // …and the note is spent: a later key pulls nothing until something is refused again
    c.rosterGained('kring');
    await vi.advanceTimersByTimeAsync(5000);
    expect(pulls).toEqual(['kring']);
    c.refused('kring'); c.rosterGained('kring');
    await vi.advanceTimersByTimeAsync(1000);
    expect(pulls).toEqual(['kring', 'kring']);
  });

  it('without a pull yet the note stays, and the next key gained uses the pull that has arrived', async () => {
    const pulls = [];
    const c = createCatchUpAfterRefusal({ debounceMs: 1000 });
    c.refused('kring'); c.rosterGained('kring');
    await vi.advanceTimersByTimeAsync(1000);
    expect(c.waiting()).toEqual(['kring']);
    c.setPull((cid) => { pulls.push(cid); });
    c.rosterGained('kring');
    await vi.advanceTimersByTimeAsync(1000);
    expect(pulls).toEqual(['kring']);
  });

  it('a left circle is forgotten, and a pull that throws breaks nothing', async () => {
    const c = createCatchUpAfterRefusal({ debounceMs: 1000 });
    const pulls = [];
    c.setPull((cid) => { pulls.push(cid); throw new Error('no members reachable'); });
    c.refused('left'); c.rosterGained('left'); c.forget('left');
    c.refused('kring'); c.rosterGained('kring');
    await vi.advanceTimersByTimeAsync(1000);
    expect(pulls).toEqual(['kring']);
    expect(c.waiting()).toEqual([]);
  });
});

describe('a refused envelope of an address its member retired pulls from that member by itself, once per window', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  const make = ({ progress = null } = {}) => {
    const pulls = [];
    const c = createCatchUpAfterRefusal({ debounceMs: 1000, retiredWindowMs: 30_000, retiredBackoff: 2, retiredWindowMaxMs: 120_000 });
    c.setPull((cid, o) => { pulls.push([cid, o?.members ?? null, Date.now()]); return { asked: 5 }; }, progress ? { progressOf: progress } : null);
    return { c, pulls };
  };
  const circles = (pulls) => pulls.map((p) => p[0]);

  it('the first refusal pulls at once, with no key gained: the roster never gains a retired address back', async () => {
    const { c, pulls } = make();
    c.refusedRetired('kring', 'anna');
    await vi.advanceTimersByTimeAsync(0);
    expect(pulls.map((p) => p.slice(0, 2)), 'from the member whose row retired the address, nobody else').toEqual([['kring', ['anna']]]);
    expect(c.waiting(), 'no note left for a key that will not come').toEqual([]);
  });

  it('a burst is one pull, and a refusal after it gets one more when the window ends: never two in one window', async () => {
    const { c, pulls } = make();
    for (let i = 0; i < 20; i += 1) c.refusedRetired('kring', 'anna');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(circles(pulls)).toEqual(['kring']);
    for (let i = 0; i < 20; i += 1) c.refusedRetired('kring', i % 2 ? 'anna' : 'bram');   // after the pull: what they carried may have come after it
    await vi.advanceTimersByTimeAsync(19_999);
    expect(circles(pulls)).toEqual(['kring']);
    await vi.advanceTimersByTimeAsync(1);
    expect(pulls.map((p) => p.slice(0, 2)), 'the one pull asks every member whose retired address was refused since').toEqual([['kring', ['anna']], ['kring', ['anna', 'bram']]]);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(circles(pulls), 'nothing refused since: nothing more').toEqual(['kring', 'kring']);
  });

  it('a refusal after a quiet window pulls at once again, and each circle has its own window', async () => {
    const { c, pulls } = make();
    c.refusedRetired('kring', 'anna');
    await vi.advanceTimersByTimeAsync(30_000);
    c.refusedRetired('kring', 'anna'); c.refusedRetired('koor', 'anna');
    await vi.advanceTimersByTimeAsync(0);
    expect(circles(pulls)).toEqual(['kring', 'kring', 'koor']);
  });

  it('while the pulls bring nothing the window doubles, up to its ceiling: a key of a lost device ends at one pull per ceiling', async () => {
    const held = { kring: 7 };
    const { c, pulls } = make({ progress: (cid) => held[cid] });
    // one refused envelope every 5 s for 15 minutes, and the lanes never hold more than they did
    for (let t = 0; t < 900_000; t += 5000) {
      c.refusedRetired('kring', 'anna');
      await vi.advanceTimersByTimeAsync(5000);
    }
    const at = pulls.map((p) => p[2]);
    const gaps = at.slice(1).map((t, i) => t - at[i]);
    expect(gaps.slice(0, 4), 'the first window, then twice that, then the ceiling').toEqual([30_000, 60_000, 120_000, 120_000]);
    expect(Math.max(...gaps)).toBe(120_000);
    expect(pulls.length, 'against 30 at one pull per first window').toBeLessThanOrEqual(9);
  });

  it('a pull that brought something puts the first window back', async () => {
    const held = { kring: 7 };
    const { c, pulls } = make({ progress: (cid) => held[cid] });
    const refuseFor = async (ms) => { for (let t = 0; t < ms; t += 5000) { c.refusedRetired('kring', 'anna'); await vi.advanceTimersByTimeAsync(5000); } };
    await refuseFor(215_000);   // pulls at 0, 30 s, 90 s and 210 s: the window stands at its ceiling
    expect(pulls).toHaveLength(4);
    held.kring = 9;             // the fourth pull brought the member's rotation
    await refuseFor(230_000);   // the fifth comes at the ceiling still (it is the one that sees the gain), the sixth a first window later
    const at = pulls.map((p) => p[2]);
    expect(at.slice(1).map((t, i) => t - at[i]), 'back at the first window, and growing again while nothing more comes').toEqual([30_000, 60_000, 120_000, 120_000, 30_000, 60_000]);
  });

  it('a pull that asked nobody (that member shows no live address) does not count as one that brought nothing', async () => {
    const pulls = [];
    const c = createCatchUpAfterRefusal({ retiredWindowMs: 30_000, retiredBackoff: 2, retiredWindowMaxMs: 120_000 });
    c.setPull((cid) => { pulls.push(cid); return { asked: 0 }; }, { progressOf: () => 7 });
    for (let t = 0; t < 115_000; t += 5000) { c.refusedRetired('kring', 'anna'); await vi.advanceTimersByTimeAsync(5000); }
    expect(pulls, 'one try per first window (at 0, 30, 60 and 90 s), and nothing left the device').toHaveLength(4);
  });

  it('a clock set back does not stretch the wait: one window at most', async () => {
    const { c, pulls } = make();
    c.refusedRetired('kring', 'anna');
    await vi.advanceTimersByTimeAsync(1000);
    vi.setSystemTime(Date.now() - 3_600_000);   // an hour back
    c.refusedRetired('kring', 'anna');
    await vi.advanceTimersByTimeAsync(29_999);
    expect(circles(pulls)).toEqual(['kring']);
    await vi.advanceTimersByTimeAsync(1);
    expect(circles(pulls), 'after one window, not after an hour and a window').toEqual(['kring', 'kring']);
  });

  it('without a pull yet nothing is marked, so the next refusal pulls; a left circle\'s waiting pull is dropped', async () => {
    const pulls = [];
    const c = createCatchUpAfterRefusal({ retiredWindowMs: 30_000 });
    c.refusedRetired('kring', 'anna');
    await vi.advanceTimersByTimeAsync(0);
    c.setPull((cid) => { pulls.push(cid); throw new Error('no members reachable'); });
    c.refusedRetired('kring', 'anna');
    await vi.advanceTimersByTimeAsync(0);
    expect(pulls).toEqual(['kring']);
    c.refusedRetired('kring', 'anna'); c.forget('kring');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(pulls).toEqual(['kring']);
  });
});
