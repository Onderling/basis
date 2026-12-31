/**
 * A circle's apps (`policy.apps`) are read in one place: `circleAppsNarrowing` / `circleAppsOn` (circleCatalogueScope.js).
 *
 * The reading was copied into a dozen places across both shells, and the copies disagreed: the web read an empty list as
 * every app, the phone's Circle settings as none. Now unset is every circle app and an explicit empty list is none,
 * in one place. A new copy gives no error, so this reads the sources: nothing outside the definition tests `.apps.length`
 * or falls back from `.apps` to the circle origins by hand.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOTS = ['../../../basis-mobile/src', '../../web', '../../src', '../../bin'].map((r) => path.join(HERE, r));
const DEFINITION = path.join(HERE, '../../src/v2/circleCatalogueScope.js');

function filesUnder(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules') continue;
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) out.push(...filesUnder(p));
    else if (/\.(m?js|jsx)$/.test(name)) out.push(p);
  }
  return out;
}

// `x.apps.length ? x.apps : null` and `Array.isArray(x.apps) ? x.apps : DEFAULT_CIRCLE_ORIGINS`: the two hand readings
const HAND = /\.apps\.length \? [\w?.]+\.apps : null|\.apps\) \? [\w?.]+\.apps : DEFAULT_CIRCLE_ORIGINS/;

describe('a circle\'s apps are read once', () => {
  it('no shell reads policy.apps by hand', () => {
    const found = [];
    for (const root of ROOTS) {
      for (const file of filesUnder(root)) {
        if (file === DEFINITION) continue;
        readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
          if (HAND.test(line)) found.push(`${path.relative(path.join(HERE, '../../..'), file)}:${i + 1}: ${line.trim()}`);
        });
      }
    }
    expect(found, 'read it through circleAppsNarrowing / circleAppsOn').toEqual([]);
  });
});
