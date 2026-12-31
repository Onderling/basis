// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * The start's line lands at one shared moment on every shell: the tab bar is laid out AND the first screen has its
 * content (the first circle read through the agent, kept or failed). One gate decides it (`createStartLanding`, shared
 * src/v2/startLine.js); the web cover (web/v2/startScreen.js) and the phone cover (basis-mobile src/rn/StartLineCover.js)
 * both land through it, and both apps tell it when the first read is done (`startScreenReady`, seam in
 * scripts/shell-seams.mjs).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStartLanding } from '../../src/v2/startLine.js';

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
