// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * The start's line lands at one shared moment on every shell: the tab bar is laid out AND the first screen has its
 * content (the first circle read through the agent, kept or failed). One gate decides it (`createStartLanding`, shared
 * src/v2/startLine.js); the web cover (web/v2/startScreen.js) and the phone cover (basis-mobile src/rn/StartLineCover.js)
 * both land through it, and both apps tell it when the first read is done (`startScreenReady`, seam in
 * scripts/shell-seams.mjs).
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { START_LINE_READY_WAIT_MS, createStartLanding } from '../../src/v2/startLine.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..', '..', '..', '..');
const read = (rel) => readFileSync(path.join(repo, rel), 'utf-8');

describe('createStartLanding: the one moment the line lands', () => {
  it('waits for both the bar and the first read, in either order, and lands once', () => {
    const landed = [];
    const a = createStartLanding((bar) => landed.push(bar));
    a.bar(120);
    expect(landed).toEqual([]);
    a.ready();
    expect(landed).toEqual([120]);
    a.bar(130); a.ready();
    expect(landed).toEqual([120]);

    const b = createStartLanding((bar) => landed.push(bar));
    b.ready();
    expect(landed).toEqual([120]);
    b.bar(140);
    expect(landed).toEqual([120, 140]);
  });

  it('lands on the last bar it was told, and ignores an empty one', () => {
    const landed = [];
    const g = createStartLanding((bar) => landed.push(bar));
    g.bar(null); g.bar(100); g.bar(110);
    g.ready();
    expect(landed).toEqual([110]);
  });
});

describe('createStartLanding: the first screen gets a short wait for its content, not the whole boot', () => {
  it('with the bar there and no content yet, it lands START_LINE_READY_WAIT_MS after the bar, once, on the last bar', () => {
    vi.useFakeTimers();
    try {
      const landed = [];
      const g = createStartLanding((bar) => landed.push(bar));
      g.bar(120);
      vi.advanceTimersByTime(START_LINE_READY_WAIT_MS - 1);
      expect(landed).toEqual([]);
      g.bar(125);   // a later layout of the bar: the landing takes the last one, the wait does not start again
      vi.advanceTimersByTime(1);
      expect(landed).toEqual([125]);
      g.ready();
      vi.advanceTimersByTime(START_LINE_READY_WAIT_MS * 2);
      expect(landed).toEqual([125]);
    } finally { vi.useRealTimers(); }
  });

  it('content before the wait ends lands at once, and the wait then does nothing', () => {
    vi.useFakeTimers();
    try {
      const landed = [];
      const g = createStartLanding((bar) => landed.push(bar));
      g.bar(120);
      vi.advanceTimersByTime(10);
      g.ready();
      expect(landed).toEqual([120]);
      vi.advanceTimersByTime(START_LINE_READY_WAIT_MS * 2);
      expect(landed).toEqual([120]);
    } finally { vi.useRealTimers(); }
  });

  it('no bar, no landing: the wait starts at the bar, not at the gate', () => {
    vi.useFakeTimers();
    try {
      const landed = [];
      createStartLanding((bar) => landed.push(bar));
      vi.advanceTimersByTime(START_LINE_READY_WAIT_MS * 10);
      expect(landed).toEqual([]);
    } finally { vi.useRealTimers(); }
  });

  it('the wait is short: the logo does not stand through the agent\'s boot (the start\'s target is 2 s in all)', () => {
    expect(START_LINE_READY_WAIT_MS).toBeGreaterThan(0);
    expect(START_LINE_READY_WAIT_MS).toBeLessThanOrEqual(500);
  });
});

describe('createStartLanding: a first screen read without the agent lands as it is', () => {
  it('bare() with the bar there lands at once, not START_LINE_READY_WAIT_MS later, and says why', () => {
    vi.useFakeTimers();
    try {
      const landed = [];
      const g = createStartLanding((bar, why) => landed.push([bar, why]));
      g.bar(120);
      g.bare();
      expect(landed).toEqual([[120, 'bare']]);
      g.ready();
      vi.advanceTimersByTime(START_LINE_READY_WAIT_MS * 2);
      expect(landed).toEqual([[120, 'bare']]);
    } finally { vi.useRealTimers(); }
  });

  it('bare() before the bar lands when the bar comes, with no wait; still never without a bar', () => {
    vi.useFakeTimers();
    try {
      const landed = [];
      const g = createStartLanding((bar, why) => landed.push([bar, why]));
      g.bare();
      vi.advanceTimersByTime(START_LINE_READY_WAIT_MS * 10);
      expect(landed).toEqual([]);
      g.bar(130);
      expect(landed).toEqual([[130, 'bare']]);
    } finally { vi.useRealTimers(); }
  });

  it('the other landings say theirs: the read, or the wait', () => {
    vi.useFakeTimers();
    try {
      const landed = [];
      const a = createStartLanding((bar, why) => landed.push([bar, why]));
      a.bar(1); a.ready();
      const b = createStartLanding((bar, why) => landed.push([bar, why]));
      b.bar(2); vi.advanceTimersByTime(START_LINE_READY_WAIT_MS);
      expect(landed).toEqual([[1, 'read'], [2, 'wait']]);
    } finally { vi.useRealTimers(); }
  });
});

describe('both shells land through the gate', () => {
  for (const [shell, file] of [['web', 'apps/basis/web/v2/startScreen.js'], ['phone', 'apps/basis-mobile/src/rn/StartLineCover.js']]) {
    it(`${shell}: the cover lands through createStartLanding and exports startScreenReady`, () => {
      const src = read(file);
      expect(src).toMatch(/createStartLanding\(/);
      expect(src).toMatch(/export function startScreenReady\(\)/);
    });
  }

  it('web: the boot says the first circle read is done, kept or failed', () => {
    const app = read('apps/basis/web/v2/circleApp.js');
    expect(app).toMatch(/import \{ armStartLine, landStartLine, leaveStartLine, startScreenReady \} from '\.\/startScreen\.js';/);
    const boot = app.match(/circlesCache = await loadLauncherCircles\(\);\n\s+_circlesKnown = true;[\s\S]*?\n {2}\}\n(.*)\n/)?.[1] ?? '';
    expect(boot).toMatch(/startScreenReady\(\);/);
  });
});
