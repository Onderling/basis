#!/usr/bin/env node
/**
 * run-suites — the CI `suites` job's one step: run the suites a matrix entry names, one after another.
 *
 * Why: scripts/ci-affected.mjs folds every suite but the basis ones into ONE job (suiteMatrix), so a full run holds
 * 4 runners instead of 20 for the suites. Each suite still runs exactly as it did in a job of its own:
 * `npm test --prefix <dir> <args>`, its dir and args read from the one suite list (SUITES). A red suite does not stop
 * the ones after it; the job names every red suite and fails. A label the list does not hold, or none at all, fails
 * before anything runs: an empty step must never pass.
 *
 *   node scripts/run-suites.mjs "core,pinboard,qr"
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SUITES } from './ci-affected.mjs';

/**
 * @param {string} labelsArg  comma-joined suite labels (a label may hold spaces, never a comma)
 * @param {{ spawn?: typeof spawnSync, log?: (s: string) => void }} [o]
 * @returns {{ code: number, red: string[] }}  0 all passed, 1 a suite red, 2 nothing run (an unknown or empty list)
 */
export function runSuites(labelsArg, { spawn = spawnSync, log = (s) => process.stdout.write(`${s}\n`) } = {}) {
  const labels = String(labelsArg ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const unknown = labels.filter((l) => !SUITES.some((s) => s.label === l));
  if (!labels.length || unknown.length) {
    log(`run-suites: ${labels.length ? `not in the suite list (scripts/ci-affected.mjs): ${unknown.join(', ')}` : 'no suite named'}; nothing run`);
    return { code: 2, red: [] };
  }
  const red = [];
  for (const label of labels) {
    const s = SUITES.find((x) => x.label === label);
    const args = ['test', '--prefix', s.dir, ...s.args.split(/\s+/).filter(Boolean)];
    log(`::group::${label}  (npm ${args.join(' ')})`);
    const r = spawn('npm', args, { stdio: 'inherit' });
    log('::endgroup::');
    const ok = r.status === 0;
    if (!ok) red.push(label);
    log(`${ok ? 'passed' : 'RED   '}  ${label}${r.error ? ` (could not start: ${r.error.message})` : ''}`);
  }
  log(red.length ? `run-suites: ${red.length} of ${labels.length} red: ${red.join(', ')}` : `run-suites: all ${labels.length} passed`);
  return { code: red.length ? 1 : 0, red };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(runSuites(process.argv[2]).code);
}
