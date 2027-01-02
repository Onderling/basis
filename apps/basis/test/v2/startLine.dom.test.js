// @vitest-environment happy-dom
// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * THE START (src/v2/startLine.js): the logo, then its line becomes the tab bar's edge, half a second, once per start;
 * nothing moves when the device asks for less motion. Web paints it (web/v2/startScreen.js) from a cover that
 * index.html puts on the page, so the logo's place is said twice: in the shared file and in circle.css, which has to
 * draw it before any script runs. The agreement is pinned here.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { START_LINE_MS, START_LINE_TAPS_FROM, startLinePlays, startLogo, startLineFrames } from '../../src/v2/startLine.js';

const root = resolve(import.meta.dirname, '..', '..');
const css = readFileSync(resolve(root, 'web/v2/circle.css'), 'utf8');
const html = readFileSync(resolve(root, 'web/index.html'), 'utf8');

describe('the start, as the shared file says it', () => {
  it('moves for half a second, and not at all when the device asks for less motion', () => {
    expect(START_LINE_MS).toBe(500);
    expect(startLinePlays({ reducedMotion: false })).toBe(true);
    expect(startLinePlays({ reducedMotion: true })).toBe(false);
  });

  it('begins as the logo and ends as the bar\'s hairline, across the whole screen', () => {
    const screen = { width: 390, height: 780, barTop: 700 };
    const { line } = startLogo(screen);
    const frames = startLineFrames(screen);
    expect(frames[0]).toMatchObject({ at: 0, line, disc: 1, cover: 1, tone: 'ink' });
    const last = frames[frames.length - 1];
    expect(last).toMatchObject({ at: 1, line: { left: 0, top: 700, width: 390, height: 1 }, disc: 0, cover: 0, tone: 'line' });
    // the line runs out to both edges before it sinks
    const out = frames.find((f) => f.line.width === 390);
    expect(out.line.top).toBe(line.top);
    expect(frames.indexOf(out)).toBeLessThan(frames.findIndex((f) => f.line.top === 700));
    for (let i = 1; i < frames.length; i += 1) expect(frames[i].at).toBeGreaterThan(frames[i - 1].at);
  });

  it('takes taps while the paper hides the screen, and lets them through once it fades', () => {
    // a tap on a screen the person cannot see could land on a Remove or a Leave
    const frames = startLineFrames({ width: 390, height: 780, barTop: 700 });
    for (const f of frames.filter((x) => x.at < START_LINE_TAPS_FROM)) expect(f.cover, `at ${f.at}`).toBe(1);
    expect(frames.find((f) => f.at === START_LINE_TAPS_FROM)?.cover).toBeLessThan(1);
  });

  it('the disc is 28% of the shorter side, between 72 and 120 points, the line low in it', () => {
    expect(startLogo({ width: 390, height: 780 }).disc.size).toBe(109);
    expect(startLogo({ width: 200, height: 300 }).disc.size).toBe(72);
    expect(startLogo({ width: 1400, height: 900 }).disc.size).toBe(120);
    const { disc, line } = startLogo({ width: 390, height: 780 });
    expect(line.top).toBeCloseTo(disc.top + disc.size * 48 / 72);
    expect(line.width).toBeCloseTo(disc.size * 0.82);   // inside the ring: test/v2/startLineMasked.test.js
  });

  it('circle.css draws the logo where the shared file places it (the page draws it before any script)', () => {
    expect(css).toMatch(/\.start-line__logo \{[^}]*width: clamp\(72px, 28vmin, 120px\); height: clamp\(72px, 28vmin, 120px\)/);
    expect(css).toMatch(/\.start-line__line \{[^}]*left: 9%; width: 82%; top: calc\(100% \* 48 \/ 72\); height: max\(2px, calc\(100% \* 6 \/ 72\)\)/);
    // the logo's line as it shows: the band across the ring's inside (1px in), cut by the circle
    expect(css).toMatch(/\.start-line__mask \{[^}]*inset: 1px; border-radius: 50%; overflow: hidden/);
    expect(css).toMatch(/\.start-line__mask::before \{[^}]*left: 0; right: 0; background: var\(--ink\); top: calc\(\(100% \+ 2px\) \* 48 \/ 72 - 1px\); height: max\(2px, calc\(\(100% \+ 2px\) \* 6 \/ 72\)\)/);
    expect(html).toMatch(/<div class="start-line__disc"><\/div><div class="start-line__mask"><\/div><div class="start-line__line">/);
    // the cover takes taps from the first paint: nothing under it can be pressed unseen
    expect(css).toMatch(/\.start-line \{[^}]*pointer-events: auto/);
    expect(html).toMatch(/<div id="start-line" class="start-line" aria-hidden="true">/);
  });

  it('the web app reaches it: the bar\'s paint lands the line, a screen without the bar takes the logo away', () => {
    const app = readFileSync(resolve(root, 'web/v2/circleApp.js'), 'utf8');
    const body = (name) => app.match(new RegExp(`function ${name}\\([^)]*\\) \\{([\\s\\S]*?)\\n\\}`))?.[1] ?? '';
    expect(body('paintTabBar')).toMatch(/landStartLine\(tabBarEl\)/);
    expect(body('hideTabBar')).toMatch(/leaveStartLine\(\)/);
    expect(app).toMatch(/async function boot\(\) \{\n {2}armStartLine\(\);/);
  });
});

describe('the web paints the start (web/v2/startScreen.js)', () => {
  const COVER = '<div id="start-line" class="start-line"><div class="start-line__paper"></div><div class="start-line__logo"><div class="start-line__disc"></div><div class="start-line__mask"></div><div class="start-line__line"></div></div></div>';
  let mod;
  beforeEach(async () => {
    vi.resetModules();
    document.body.innerHTML = `${COVER}<nav id="circle-tabbar"></nav>`;
    mod = await import('../../web/v2/startScreen.js');
  });
  const motion = (reduce) => { window.matchMedia = (q) => ({ matches: reduce && /reduce/.test(q) }); };
  const bar = (top) => { const b = document.getElementById('circle-tabbar'); b.getBoundingClientRect = () => ({ top }); return b; };

  it('a screen without the bar takes the logo away at once', () => {
    mod.leaveStartLine();
    expect(document.getElementById('start-line')).toBeNull();
  });

  it('with less motion asked, the bar\'s first paint takes the logo away without a move', () => {
    motion(true);
    const animate = vi.fn();
    document.querySelector('.start-line__line').animate = animate;
    mod.startScreenReady();
    mod.landStartLine(bar(700));
    expect(animate).not.toHaveBeenCalled();
    expect(document.getElementById('start-line')).toBeNull();
  });

  it('the cover takes taps until the paper fades, then lets them through', () => {
    vi.useFakeTimers();
    try {
      motion(false);
      for (const sel of ['.start-line__line', '.start-line__disc', '.start-line__mask', '.start-line__paper']) {
        document.querySelector(sel).animate = () => ({ finished: new Promise(() => {}) });
      }
      const el = document.getElementById('start-line');
      mod.startScreenReady();
      mod.landStartLine(bar(700));
      expect(el.style.pointerEvents).not.toBe('none');
      vi.advanceTimersByTime(START_LINE_MS * START_LINE_TAPS_FROM - 1);
      expect(el.style.pointerEvents).not.toBe('none');
      vi.advanceTimersByTime(1);
      expect(el.style.pointerEvents).toBe('none');
    } finally { vi.useRealTimers(); }
  });

  it('otherwise the line moves to the bar\'s top, once, and the cover goes when the move is over', async () => {
    motion(false);
    let finish;
    const finished = new Promise((r) => { finish = r; });
    const calls = [];
    for (const sel of ['.start-line__line', '.start-line__disc', '.start-line__mask', '.start-line__paper']) {
      document.querySelector(sel).animate = (frames, timing) => { calls.push({ sel, frames, timing }); return { finished }; };
    }
    mod.landStartLine(bar(700));
    expect(calls).toEqual([]);   // the bar alone moves nothing: the first screen has no content yet
    mod.startScreenReady();
    mod.landStartLine(bar(700));   // a later paint of the bar moves nothing
    expect(calls.map((c) => c.sel)).toEqual(['.start-line__line', '.start-line__disc', '.start-line__mask', '.start-line__paper']);
    const line = calls[0];
    expect(line.timing.duration).toBe(START_LINE_MS);
    const { disc: box } = startLogo({ width: window.innerWidth, height: window.innerHeight });
    expect(line.frames[line.frames.length - 1]).toMatchObject({ offset: 1, left: `${-box.left}px`, top: `${700 - box.top}px`, height: '1px', backgroundColor: 'var(--line)' });
    expect(document.getElementById('start-line')).not.toBeNull();
    finish();
    await finished; await Promise.resolve();
    expect(document.getElementById('start-line')).toBeNull();
  });
});
