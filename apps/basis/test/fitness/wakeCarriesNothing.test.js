/**
 * Fitness — a wake notification carries NOTHING but the fact of a wake.
 *
 * Decision 2026-07-31 (docs/decisions.md, "A wake notification carries NOTHING but the fact of a wake"): the push
 * that wakes a device is a doorbell, not an envelope. Its data is `{ wake: true }` and nothing else — not even a
 * content-free `hint`, because a field saying a *message* is waiting tells the push provider (Google, Apple) about
 * a person's communication pattern on every delivery.
 *
 * Three pins, so a later change cannot add a field back:
 *   1. the ONE wake payload (`CONTENTLESS_WAKE`) is exactly `{ wake: true }`;
 *   2. the payload check (`assertContentlessWake`) refuses any other key or value, so a sender that runs its data
 *      through it cannot widen it;
 *   3. no source file outside `wakePayload.js` writes a wake payload of its own (`wake: true` literal) or the old
 *      hint word: every sender spreads the one constant.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONTENTLESS_WAKE, assertContentlessWake } from '@onderling/relay';

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const HOME = join('packages', 'relay', 'src', 'push', 'wakePayload.js');
const SKIP_DIRS = new Set(['node_modules', '.git', 'test', 'tests', '__tests__', 'e2e', 'dist', 'build', 'android', 'ios', '.expo', 'coverage']);
const SOURCE = /\.(js|mjs|cjs|ts|tsx|jsx)$/;

function* sourceFiles(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name) || name.startsWith('.')) continue;
    const p = join(dir, name);
    let st; try { st = statSync(p); } catch { continue; }
    if (st.isDirectory()) yield* sourceFiles(p);
    else if (SOURCE.test(name) && !/\.test\./.test(name)) yield p;
  }
}

describe('a wake carries nothing but the fact of a wake', () => {
  it('the one wake payload is exactly { wake: true }', () => {
    expect(CONTENTLESS_WAKE).toEqual({ wake: true });
    expect(Object.isFrozen(CONTENTLESS_WAKE)).toBe(true);
  });

  it('the payload check refuses any other key, even a content-free one', () => {
    expect(() => assertContentlessWake({ wake: true, hint: 'message-pending' })).toThrow(/hint/);
    expect(() => assertContentlessWake({ wake: true, sender: 'ann' })).toThrow();
    expect(() => assertContentlessWake({ wake: 'yes' })).toThrow();
    expect(() => assertContentlessWake({})).toThrow();
    expect(assertContentlessWake({ ...CONTENTLESS_WAKE })).toEqual({ wake: true });
  });

  it('no sender writes a wake payload of its own, and the hint word is gone', () => {
    const offenders = [];
    for (const top of ['apps', 'packages', 'deploy']) {
      for (const file of sourceFiles(join(ROOT, top))) {
        const rel = relative(ROOT, file);
        if (rel === HOME) continue;
        const src = readFileSync(file, 'utf8');
        if (/\bwake\s*:\s*true\b/.test(src)) offenders.push(`${rel.split(sep).join('/')}: a wake literal (spread CONTENTLESS_WAKE)`);
        if (src.includes('message-pending')) offenders.push(`${rel.split(sep).join('/')}: the 'message-pending' hint`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
