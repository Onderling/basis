import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createCatchUpAfterRefusal } from '../../src/v2/catchUpAfterRefusal.js';
import { buildCircleLanes, JOIN_PULL_LANES } from '../../src/v2/circleLanes.js';

describe('the shared lane table hands the agent its one-circle pull', () => {
  it('buildCircleLanes registers a pull that covers every lane a joiner pulls, and a device with no lanes survives it', async () => {
    let pull = null;
    buildCircleLanes({ agent: { setCatchUpAfterRefusal: (fn) => { pull = fn; }, callSkill: async () => ({}), sendPeerMessage: async () => {} } });
    expect(typeof pull, 'the agent was handed the pull').toBe('function');
    const settled = await pull('kring');
    expect(settled.length).toBe(JOIN_PULL_LANES.length);
    expect(settled.every((s) => s.status === 'fulfilled')).toBe(true);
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
