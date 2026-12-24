#!/usr/bin/env node
/**
 * lint-architecture-date — docs/architecture.md carries a "Last updated: YYYY-MM-DD" line, and every change to the
 * file moves it.
 *
 * Why: the file is the first thing an agent or a reader is told to read, and it went stale for weeks while the code
 * moved (an audit on 2026-11-12 found five wrong statements). A date on the file says how fresh it is; a date nobody
 * has to move says nothing. So:
 *   • the line must exist and be a real date, not in the future;
 *   • when the file differs from the base branch (`origin/development`, or GUARD_BASE_REF), its date must be NOT OLDER
 *     than the base's date AND NOT OLDER than the day the change was made: the last commit (not a merge) that touched
 *     the file, in UTC, or today while the edit is not committed. A change that leaves an older date is red.
 *     Why the day of the change and not the clock: a change written and dated on the 23rd, still in the merge queue
 *     after midnight UTC, was red against a base that also carried the 23rd, although nothing about it was wrong
 *     (2026-12-23, twice: a queued PR and the trunk). Why not merely "equal to the base passes": then a change made
 *     weeks after the base's date could keep that old date.
 * When the base ref is not available (a fresh clone, a shallow CI checkout that did not fetch it), the second check
 * says so and passes: it cannot tell, and a guard that guesses goes red for the wrong reason.
 */
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = 'docs/architecture.md';

/** The "Last updated" date in the file's text, or null. */
export function lastUpdated(text) {
  const m = String(text).match(/\*\*Last updated:\s*(\d{4}-\d{2}-\d{2})\*\*/);
  if (!m) return null;
  const d = new Date(`${m[1]}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== m[1] ? null : m[1];
}

/** The 1-based line of the "Last updated" line, or 1 when there is none (where it belongs: the top). */
export function lastUpdatedLine(text) {
  const i = String(text).split('\n').findIndex((l) => /\*\*Last updated:/.test(l));
  return i < 0 ? 1 : i + 1;
}

/**
 * Problems, as messages: each names the file:line and ends with what to do instead.
 * @param {string} text        the file now
 * @param {string|null} base   the file on the base branch, or null when the base is not available
 * @param {string} today       YYYY-MM-DD
 * @param {{changedOn?: string}} [o]  the day the change was made (`changedOnDay`); today when not given
 */
export function architectureDateProblems(text, base, today, { changedOn = today } = {}) {
  const now = lastUpdated(text);
  const at = `${FILE}:${lastUpdatedLine(text)}`;
  if (!now) return [`${at}: no valid "**Last updated: YYYY-MM-DD**" line near the top.\n    Fix: add the line "> **Last updated: ${today}**" under the title.`];
  const out = [];
  if (now > today) out.push(`${at}: says it was last updated ${now}, which is in the future.\n    Fix: set the date to the day of your change (today is ${today}).`);
  if (base != null && base !== text) {
    const was = lastUpdated(base);
    // older than the base: the change put the date back
    if (was && now < was) out.push(`${at}: says ${now}, older than the base's ${was}.\n    Fix: set it to the day of your change (today is ${today}).`);
    // older than the day the change was made: the date did not move with it (a queued change dated its own day passes)
    else if (now < changedOn) out.push(`${at}: the file changed on ${changedOn} but its "Last updated" date did not move (still ${now}).\n    Fix: set it to the day of your change, ${changedOn}.`);
  }
  return out;
}

/**
 * The day (UTC, YYYY-MM-DD) the change to the file was made: today while the file has an uncommitted edit, else the day
 * of the last commit (not a merge: a merge-queue commit is made by the queue, on its own clock) that touched it.
 * @param {{uncommitted: boolean, lastCommitEpoch: number|null, today: string}} a
 */
export function changedOnDay({ uncommitted, lastCommitEpoch, today }) {
  if (uncommitted || !Number.isFinite(lastCommitEpoch)) return today;
  return new Date(lastCommitEpoch * 1000).toISOString().slice(0, 10);
}

function git(args) {
  try { return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; }
}

function changedOn(today) {
  const uncommitted = git(['status', '--porcelain', '--', FILE]);
  const epoch = Number.parseInt(git(['log', '-1', '--no-merges', '--format=%ct', '--', FILE]) ?? '', 10);
  return changedOnDay({ uncommitted: uncommitted == null || uncommitted.trim() !== '', lastCommitEpoch: Number.isFinite(epoch) ? epoch : null, today });
}

function baseText() {
  const ref = process.env.GUARD_BASE_REF || 'origin/development';
  try {
    return execFileSync('git', ['show', `${ref}:${FILE}`], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const text = readFileSync(path.join(ROOT, FILE), 'utf8');
  const base = baseText();
  const today = new Date().toISOString().slice(0, 10);
  const problems = architectureDateProblems(text, base, today, { changedOn: changedOn(today) });
  if (problems.length) {
    console.error('✖ lint-architecture-date:');
    for (const p of problems) console.error(`  • ${p}`);
    process.exit(1);
  }
  console.log(`lint-architecture-date: last updated ${lastUpdated(text)}${base == null ? ' (no base ref to compare with — the "date moved" check was skipped)' : ''}`);
}
