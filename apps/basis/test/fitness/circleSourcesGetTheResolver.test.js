/**
 * Every reader of the circle list hands `circleSourcesFromAgent` the RESOLVING waist, never the targeted one.
 *
 * `circleSourcesFromAgent` calls `callSkill(opId, args)`: two arguments, the op's app found by the resolver
 * (`makeResolvingCallSkill`, the launcher's `resolveSkill`). A shell also holds the targeted waist,
 * `callSkill(app, op, args)`, under the name `callSkill`. Handing that one over gives no error: it is called as
 * `callSkill('getMyCircles', {})`, the op name taken for an app, nothing answers, and the list is quietly empty.
 * The phone's My data said "No circles yet." beside a circle the launcher showed, for exactly that reason; the
 * launcher's own comment counted the trap three times before it.
 *
 * Nothing in behaviour catches it (the screens have no runtime coverage and an empty list is a valid answer), so
 * this reads the sources: each call passes a `callSkill` whose name says it resolves.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOTS = ['../../../basis-mobile/src', '../../web', '../../src', '../../bin'].map((r) => path.join(HERE, r));
const DEFINITION = path.join(HERE, '../../src/v2/circleSources.js');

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

function calls() {
  const found = [];
  for (const file of ROOTS.flatMap(filesUnder)) {
    if (file === DEFINITION) continue;
    const src = readFileSync(file, 'utf8');
    const re = /circleSourcesFromAgent\(\s*\{([^}]*)\}/g;
    let m;
    while ((m = re.exec(src))) {
      const key = /\bcallSkill\b\s*(?::\s*([\w$.?]+))?/.exec(m[1]);
      const line = src.slice(0, m.index).split('\n').length;
      // shorthand `{ callSkill }` passes the variable called callSkill itself
      found.push({ at: `${path.relative(path.join(HERE, '../../..'), file)}:${line}`, value: key ? (key[1] ?? 'callSkill') : null });
    }
  }
  return found;
}

describe('the circle list is read through the resolving waist', () => {
  it('finds the readers (the launcher on both shells at least)', () => {
    expect(calls().length).toBeGreaterThanOrEqual(2);
  });

  it('every circleSourcesFromAgent call hands over a resolver, never the targeted callSkill', () => {
    const wrong = calls().filter((c) => !c.value || !/resolv/i.test(c.value));
    expect(wrong, 'pass the 2-argument resolving waist (resolveSkill / makeResolvingCallSkill)').toEqual([]);
  });
});
