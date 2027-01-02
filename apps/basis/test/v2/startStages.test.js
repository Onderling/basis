/**
 * The staged start (shared src/v2/startLine.js): the logo's time is loading time. Stage 1 (the first screen) decides
 * the landing; stage 2 (the agent) starts at that decision, after the move has started, never on a frame callback;
 * the move's tracks are attached before the bar is known, so the landing needs no render.
 */
import { describe, it, expect, vi } from 'vitest';
import { START_LINE_AGENT_WAIT_MS, createStartLanding, createStartMove, startLineFrames, startLineTracks, startLogo, whenAgentMayBoot, yieldToUi } from '../../src/v2/startLine.js';

const flush = async () => { for (let i = 0; i < 5; i += 1) await Promise.resolve(); };

describe('stage 2 starts at the landing decision, after the move has started', () => {
  it('the agent waits for the first screen: not before the bare read and the bar, at once after them', async () => {
    vi.useFakeTimers();
    try {
      const order = [];
      const gate = createStartLanding(() => order.push('move'));
      whenAgentMayBoot(gate).then((why) => order.push(`agent:${why}`));
      gate.bar(700);
      await flush(); vi.advanceTimersByTime(0); await flush();
      expect(order).toEqual([]);   // the bar alone: no landing yet, no agent
      gate.bare();
      expect(order).toEqual(['move']);   // the move starts in the same turn as the decision
      await flush();
      expect(order).toEqual(['move']);   // the agent only after one turn of the event loop (the move reaches the UI thread)
      vi.advanceTimersByTime(0); await flush();
      expect(order).toEqual(['move', 'agent:bare']);
    } finally { vi.useRealTimers(); }
  });

  it('a start that ends without a landing lets the agent go too', async () => {
    vi.useFakeTimers();
    try {
      const gate = createStartLanding(() => {});
      const seen = [];
      whenAgentMayBoot(gate).then((why) => seen.push(why));
      gate.gone();
      await flush(); vi.advanceTimersByTime(0); await flush();
      expect(seen).toEqual(['gone']);
    } finally { vi.useRealTimers(); }
  });

  it('a start that says nothing delays the agent by the cap, no longer', async () => {
    vi.useFakeTimers();
    try {
      const gate = createStartLanding(() => {});
      const seen = [];
      whenAgentMayBoot(gate).then((why) => seen.push(why));
      vi.advanceTimersByTime(START_LINE_AGENT_WAIT_MS - 1); await flush();
      expect(seen).toEqual([]);
      vi.advanceTimersByTime(1); await flush(); vi.advanceTimersByTime(0); await flush();
      expect(seen).toEqual(['cap']);
    } finally { vi.useRealTimers(); }
  });

  it('the cap is cleared when the decision comes first, and a decision after the cap changes nothing', async () => {
    const timers = [];
    const cleared = [];
    const st = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
    const ct = (id) => cleared.push(id);
    // the decision first: the cap's timer (id 1) is cleared
    const a = createStartLanding(() => {});
    const seenA = [];
    whenAgentMayBoot(a, { capMs: 1000, setTimeout: st, clearTimeout: ct }).then((w) => seenA.push(w));
    a.bar(700); a.bare();
    await flush();
    expect(cleared).toEqual([1]);
    timers.find((x) => x.ms === 0).fn(); await flush();
    expect(seenA).toEqual(['bare']);
    // the cap first: the decision afterwards resolves nothing twice
    timers.length = 0;
    const b = createStartLanding(() => {});
    const seenB = [];
    whenAgentMayBoot(b, { capMs: 1000, setTimeout: st, clearTimeout: ct }).then((w) => seenB.push(w));
    timers.find((x) => x.ms === 1000).fn(); await flush();
    timers.filter((x) => x.ms === 0).forEach((x) => x.fn()); await flush();
    expect(seenB).toEqual(['cap']);
    b.bar(700); b.bare(); await flush();
    timers.filter((x) => x.ms === 0).forEach((x) => x.fn()); await flush();
    expect(seenB).toEqual(['cap']);
  });

  it('no frame callback anywhere in the stage-2 start', () => {
    expect(String(whenAgentMayBoot)).not.toMatch(/requestAnimationFrame/);
    expect(String(yieldToUi)).not.toMatch(/requestAnimationFrame/);
  });
});

describe('the move\'s tracks: attached before the bar is known, the same move as the frames', () => {
  const screen = { width: 411, height: 914, disc: 108, centreX: 205.5, centreY: 457 };
  it('for any bar top, the tracks put the line where startLineFrames does', () => {
    const { line } = startLogo(screen);
    const t = startLineTracks(screen);
    for (const barTop of [600, 780, 851.5]) {
      const frames = startLineFrames({ ...screen, barTop });
      expect(t.inputRange).toEqual(frames.map((f) => f.at));
      frames.forEach((f, i) => {
        expect(t.y[i] + t.onBar[i] * barTop).toBeCloseTo((f.line.top + f.line.height / 2) - (line.top + line.height / 2), 6);
        expect(t.x[i]).toBeCloseTo((f.line.left + f.line.width / 2) - (line.left + line.width / 2), 6);
        expect(t.scaleX[i]).toBeCloseTo(f.line.width / line.width, 6);
        expect(t.scaleY[i]).toBeCloseTo(f.line.height / line.height, 6);
        expect(t.disc[i]).toBe(f.disc);
        expect(t.cover[i]).toBe(f.cover);
        expect(t.ink[i]).toBe(f.tone === 'ink' ? 1 : 0);
      });
    }
  });
  it('the logo\'s first frame does not depend on the bar (it is drawn before the bar exists)', () => {
    const t = startLineTracks(screen);
    expect(t.onBar[0]).toBe(0);
    expect(t.y[0]).toBe(0);
    expect(t.onBar[t.onBar.length - 1]).toBe(1);
  });
});

describe('the move plays once, only with the landing, the cover\'s box and the less-motion answer all in', () => {
  const box = { x: 0, y: -27, width: 411, height: 914 };
  it('no move before the box: a landing before the measure is parked and plays from the measure, with its box', () => {
    const played = [];
    const m = createStartMove((x) => played.push(x));
    m.motion(false);
    m.land(780, 'bare');
    expect(played).toEqual([]);
    m.box(box);
    expect(played).toEqual([{ barTop: 780, why: 'bare', box, reducedMotion: false }]);
  });
  it('no move before the less-motion answer: parked, then played as the answer says', () => {
    const played = [];
    const m = createStartMove((x) => played.push(x));
    m.box(box); m.land(780, 'read');
    expect(played).toEqual([]);
    m.motion(true);
    expect(played).toEqual([{ barTop: 780, why: 'read', box, reducedMotion: true }]);
  });
  it('any order, once; later calls change nothing', () => {
    const played = [];
    const m = createStartMove((x) => played.push(x));
    m.land(780, 'bare'); m.box(box); m.motion(false);
    m.land(700, 'wait'); m.box({ ...box, y: 0 }); m.motion(true);
    expect(played).toHaveLength(1);
    expect(played[0].barTop).toBe(780);
    expect(played[0].box).toBe(box);
    expect(m.played()).toBe(true);
  });
  it('an empty box is no box', () => {
    const played = [];
    const m = createStartMove((x) => played.push(x));
    m.motion(false); m.land(780, 'bare'); m.box(null);
    expect(played).toEqual([]);
  });
});

describe('the gate lets the agent go even when the shell\'s landing throws', () => {
  it('decided resolves after a throwing land', async () => {
    const gate = createStartLanding(() => { throw new Error('paint failed'); });
    gate.bar(700);
    expect(() => gate.bare()).toThrow('paint failed');
    await expect(gate.decided).resolves.toBe('bare');
  });
});
