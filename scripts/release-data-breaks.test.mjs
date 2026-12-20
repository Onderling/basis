/**
 * A release over a data break: declared beside the thing that breaks, open until `live` has it, and the pull request into
 * `live` must name the HOLD and the tag's first line.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { BREAK_FILE, openBreaks, missingLines } from './release-data-breaks.mjs';

const A = 'apps/basis/src/v2/a.data-break.json';
const HOLD = 'Box: HOLD before the merge';
const TAG = 'Tag: v0.1.88-alpha RESET: the old lists are not read';

describe('a release over a data break', () => {
  it('is open while live does not have the declaration', () => {
    expect(openBreaks([A, 'apps/basis/src/v2/a.js'], ['apps/basis/src/v2/a.js'])).toEqual([A]);
    expect(openBreaks([A], [A])).toEqual([]);
  });

  it('needs both lines, each on its own line', () => {
    expect(missingLines(`v0.1.88-alpha\r\n${HOLD}\r\n${TAG}\r\n`)).toEqual([]);
    expect(missingLines(null)).toEqual(['hold', 'tag']);
    expect(missingLines(HOLD)).toEqual(['tag']);
    expect(missingLines(TAG)).toEqual(['hold']);
    expect(missingLines(`${HOLD}\nTag: v0.1.88-alpha\nRESET: further down`), 'RESET below the first line does not hold a box').toEqual(['tag']);
    expect(missingLines(`no need for "${HOLD}"`)).toContain('hold');
  });

  it('every declaration in the tree says what, since when and the way back', () => {
    const files = execFileSync('git', ['ls-files'], { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n').filter((p) => BREAK_FILE.test(p));
    for (const f of files) {
      const d = JSON.parse(readFileSync(f, 'utf8'));
      for (const k of ['what', 'since', 'wayBack']) expect(d[k], `${f}: ${k}`).toBeTruthy();
    }
  });
});
