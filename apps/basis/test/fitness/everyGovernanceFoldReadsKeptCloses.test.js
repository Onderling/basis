/**
 * EVERY GOVERNANCE FOLD READS THE KEPT CLOSES. A proposal's close counts from an admin, read off today's roster, or
 * from one this device already folded while its author was an admin (`keptCloses.js`). A fold that leaves the kept
 * closes out reopens every proposal closed by an admin who was demoted or removed since, on that screen or in that
 * judgement alone: the admin's sweep would enact it again. So each `foldGovernance(` outside the tests names `kept`.
 * Scanned: the shared code and both shells (a shell folds nothing of its own: it asks `openPolicyProposals`).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const ROOTS = ['../../src', '../../web', '../../../basis-mobile/src'].map((rel) => fileURLToPath(new URL(rel, import.meta.url)));

function filesUnder(dir) {
  let out = [];
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out = out.concat(filesUnder(p));
    else if (/\.(m?js|jsx)$/.test(name)) out.push(p);
  }
  return out;
}

/** The argument text of each `foldGovernance(` call in `src` (its definition and comments left out). */
export function foldCalls(src) {
  const calls = [];
  const re = /foldGovernance\(/g;
  let m;
  while ((m = re.exec(src))) {
    const lineStart = src.lastIndexOf('\n', m.index) + 1;
    const before = src.slice(lineStart, m.index);
    if (/function\s+$/.test(before) || /^\s*(\*|\/\/)/.test(before) || before.includes('`')) continue;
    let depth = 0; let i = m.index + 'foldGovernance'.length;
    for (; i < src.length; i += 1) {
      if (src[i] === '(') depth += 1;
      else if (src[i] === ')') { depth -= 1; if (depth === 0) break; }
    }
    calls.push(src.slice(m.index, i + 1));
  }
  return calls;
}

describe('every governance fold reads the kept closes', () => {
  it('each foldGovernance call outside the tests passes kept', () => {
    const missing = [];
    let seen = 0;
    for (const root of ROOTS) {
      for (const file of filesUnder(root)) {
        for (const call of foldCalls(readFileSync(file, 'utf8'))) {
          seen += 1;
          if (!/\bkept\s*:/.test(call)) missing.push(`${file.slice(file.indexOf('apps/'))}: ${call.slice(0, 120)}`);
        }
      }
    }
    expect(seen, 'no fold found: the scan is looking in the wrong place').toBeGreaterThan(3);
    expect(missing).toEqual([]);
  });

  it('the scan sees a call without kept', () => {
    expect(foldCalls('const f = foldGovernance(events, { policy, members });').length).toBe(1);
    expect(foldCalls('const f = foldGovernance(events, {\n  policy, members, kept: ctx.kept,\n});')[0]).toMatch(/kept:/);
    expect(foldCalls('export function foldGovernance(events, {}) {}\n// foldGovernance(x)')).toEqual([]);
  });
});
