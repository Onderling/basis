/**
 * A circle's apps (`policy.apps`) are read in one place: `circleAppsNarrowing` / `circleAppsOn` (circleCatalogueScope.js).
 *
 * The reading was copied into a dozen places across both shells, and the copies disagreed: the web read an empty list as
 * every app, the phone's Circle settings as none. Now unset is every circle app and an explicit empty list is none,
 * in one place (coordinator ruling, DECISIONS-FOR-REVIEW 2026-12-31 13:35). A new copy gives no error, so this reads the
 * sources: nothing outside the definition tests the list's length, reads `Array.isArray(x.apps) ? …` or falls back from
 * `.apps` to the circle origins by hand.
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

// The hand readings, each seen in the sources: a ternary or a guard on the list's length (`x.apps.length ? x.apps : null`,
// `Array.isArray(apps) && apps.length`, which read an empty list as every app), `Array.isArray(x.apps) ? x.apps : …` (the
// reading itself, copied), and a fall back from `.apps` to the circle origins.
const HAND = [
  /\.apps\??\.length\s*\?/,
  /Array\.isArray\([\w?.]*[aA]pps\)\s*&&\s*[\w?.]*\.length/,
  /Array\.isArray\([\w?.]*\.apps\)\s*\?/,
  /\.apps\) \? [\w?.]+\.apps : DEFAULT_CIRCLE_ORIGINS/,
];
// Lines that match and are not a reading of a circle's apps, each with why. Keep this short: a new entry needs a reason
// a reviewer can check.
const NOT_A_READING = [
  // the stored-policy normaliser: keeps unset (null) and an empty list apart, which is what the reading needs
  { file: 'basis/src/v2/circlePolicy.js', line: "apps:               Array.isArray(p.apps) ? p.apps.filter((x) => typeof x === 'string') : null," },
  // the build's list (a comma-separated variable), where an empty list means the variable is not set
  { file: 'basis/src/v2/circleLlmEnv.js', line: 'const apps = own ?? (env.apps?.length ? env.apps : null);' },
];

function isHand(line) { return HAND.some((re) => re.test(line)); }

describe('a circle\'s apps are read once', () => {
  it('no shell reads policy.apps by hand', () => {
    const found = [];
    for (const root of ROOTS) {
      for (const file of filesUnder(root)) {
        if (file === DEFINITION) continue;
        const rel = path.relative(path.join(HERE, '../../..'), file);
        readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
          if (!isHand(line)) return;
          if (NOT_A_READING.some((n) => n.file === rel && n.line === line.trim())) return;
          found.push(`${rel}:${i + 1}: ${line.trim()}`);
        });
      }
    }
    expect(found, 'read it through circleAppsNarrowing / circleAppsOn / circleCatalogueApps').toEqual([]);
  });

  it('the patterns catch the hand readings they were written for', () => {
    for (const line of [
      'enabledApps: Array.isArray(policy?.apps) && policy.apps.length ? policy.apps : null,',
      'if (Array.isArray(circleActiveApps) && circleActiveApps.length) {',
      '...(Array.isArray(result.apps) && result.apps.length ? { apps: result.apps } : {}),',
      '...(Array.isArray(apps) && apps.length ? { apps } : {}),',
      'circleActiveApps = Array.isArray(policy?.apps) ? policy.apps : null;',
      "const own = Array.isArray(stored?.apps) ? stored.apps.filter((a) => typeof a === 'string' && a) : [];",
      'const apps = raw.apps.length ? raw.apps : null;',
    ]) expect(isHand(line), line).toBe(true);
    expect(isHand('enabledApps: circleAppsNarrowing(policy),')).toBe(false);
  });
});
