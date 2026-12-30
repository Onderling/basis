#!/usr/bin/env node
/**
 * lint-decisions — docs/decisions.md is in date order, and every decision docs/architecture.md cites is in it.
 *
 * Why (2026-11-12, from outside feedback): architecture.md said "ACP, and only ACP (decided 2026-08-26)" while
 * decisions.md still said WAC (2026-07-31) and had no entry for the ACP decision; a 2026-08-19 decision was the same;
 * and one entry sat out of date order. A decision written only into the architecture file is invisible to anyone who
 * greps decisions.md before changing a behaviour, which is what CLAUDE.md tells them to do. So:
 *   • ORDER: each entry's date (the first YYYY-MM-DD in its `## ` heading) is not earlier than the one before it;
 *   • BACKING: every "decided YYYY-MM-DD" in architecture.md has a decisions.md entry of that date.
 * A heading without a date is red too: an entry nobody can place in time cannot be ordered or cited.
 *
 * And LIMITS (Frits, 2026-12-14): the public page that tells a person the limits of their account (what a found paper,
 * a lost paper or a removed device means) stays true only if every decision says whether it changes those limits. So
 * every entry dated after the page's own start date carries one line, `Limits for a person: unchanged` or
 * `Limits for a person: changed, <a heading on that page>`. The start date is a comment in the page
 * (`<!-- limits-line-after: YYYY-MM-DD -->`), not git history: CI clones are shallow. No page yet: nothing to check.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DECISIONS = 'docs/decisions.md';
const ARCH = 'docs/architecture.md';
const LIMITS = 'docs/limits-for-a-person.md';
const DATE = /\d{4}-\d{2}-\d{2}/;
const LIMITS_AFTER = /<!--\s*limits-line-after:\s*(\d{4}-\d{2}-\d{2})\s*-->/;
const LIMITS_LINE = /^\s*(?:[-*]\s+)?(?:\*\*)?Limits for a person:(?:\*\*)?\s*(.*?)\s*$/;

/** Each `## ` entry heading: its line number, its date (or null), its text. */
export function entries(text) {
  return String(text).split('\n').flatMap((l, i) => (l.startsWith('## ') ? [{ line: i + 1, date: l.match(DATE)?.[0] ?? null, heading: l }] : []));
}

/** The dates architecture.md cites as decided. */
export function citedDecisions(text) {
  return [...new Set([...String(text).matchAll(/decided (?:on )?(\d{4}-\d{2}-\d{2})/gi)].map((m) => m[1]))].sort();
}

/** Problems, as messages. */
export function decisionsProblems(decisionsText, archText) {
  const out = [];
  const es = entries(decisionsText);
  let prev = null;
  for (const e of es) {
    if (!e.date) { out.push(`${DECISIONS}:${e.line} has no date in its heading: ${e.heading.slice(0, 80)}\n    Fix: put the day it was decided in the heading (YYYY-MM-DD), as the other entries do.`); continue; }
    if (prev && e.date < prev.date) out.push(`${DECISIONS}:${e.line} (${e.date}) comes after ${prev.date} (line ${prev.line}) — entries are in date order.\n    Fix: move the entry to its place by date, or correct the date if it is wrong.`);
    prev = e;
  }
  const have = new Set(es.map((e) => e.date).filter(Boolean));
  const archLines = String(archText).split('\n');
  for (const d of citedDecisions(archText)) {
    if (have.has(d)) continue;
    const i = archLines.findIndex((l) => new RegExp(`decided (?:on )?${d}`, 'i').test(l));
    out.push(`${ARCH}:${i + 1} cites a decision of ${d}, and ${DECISIONS} has no entry of that date.\n    Fix: record the decision in ${DECISIONS} under that date, or correct the date the architecture cites.`);
  }
  return out;
}

/** The limits page's headings, as a person reads them (without the `#`s). */
export function pageHeadings(text) {
  return String(text).split('\n').flatMap((l) => { const m = l.match(/^#{1,6}\s+(.*?)\s*$/); return m ? [m[1]] : []; });
}

/**
 * Problems with the limits line, as messages. `pageText` null: the page does not exist yet, nothing is checked.
 * @returns {{after: string|null, checked: number, problems: string[]}}
 */
export function limitsProblems(decisionsText, pageText) {
  if (pageText == null) return { after: null, checked: 0, problems: [] };
  const after = String(pageText).match(LIMITS_AFTER)?.[1] ?? null;
  if (!after) {
    return { after: null, checked: 0, problems: [`${LIMITS}:1 has no start date for the limits line.\n    Fix: put \`<!-- limits-line-after: YYYY-MM-DD -->\` in the page: decisions dated after that day must say whether they change the limits.`] };
  }
  const headings = new Set(pageHeadings(pageText));
  const lines = String(decisionsText).split('\n');
  const es = entries(decisionsText);
  const out = [];
  let checked = 0;
  es.forEach((e, k) => {
    if (!e.date || e.date <= after) return;
    checked += 1;
    const body = lines.slice(e.line, k + 1 < es.length ? es[k + 1].line - 1 : lines.length);
    const said = body.map((l) => l.match(LIMITS_LINE)).find(Boolean);
    if (!said) {
      out.push(`${DECISIONS}:${e.line} (${e.date}) does not say whether it changes the limits for a person.\n    Fix: add one line to the entry: "Limits for a person: unchanged", or "Limits for a person: changed, <the heading on ${LIMITS} that now says it>".`);
      return;
    }
    if (said[1] === 'unchanged') return;
    const changed = said[1].match(/^changed,\s*(.+)$/);
    if (!changed) {
      out.push(`${DECISIONS}:${e.line} (${e.date}) says "Limits for a person: ${said[1]}", which is neither form.\n    Fix: write "unchanged", or "changed, <a heading on ${LIMITS}>".`);
    } else if (!headings.has(changed[1])) {
      out.push(`${DECISIONS}:${e.line} (${e.date}) names "${changed[1]}", and ${LIMITS} has no heading of that name.\n    Fix: name a heading the page has (${[...headings].join(' · ')}), or write the change on the page under that heading.`);
    }
  });
  return { after, checked, problems: out };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const decisions = readFileSync(path.join(ROOT, DECISIONS), 'utf8');
  const page = existsSync(path.join(ROOT, LIMITS)) ? readFileSync(path.join(ROOT, LIMITS), 'utf8') : null;
  const limits = limitsProblems(decisions, page);
  const problems = [...decisionsProblems(decisions, readFileSync(path.join(ROOT, ARCH), 'utf8')), ...limits.problems];
  if (problems.length) {
    console.error('✖ lint-decisions:');
    for (const p of problems) console.error(`  • ${p}`);
    process.exit(1);
  }
  const limitsSaid = page == null
    ? `${LIMITS} does not exist yet, so no entry needs a limits line`
    : `${limits.checked} entr${limits.checked === 1 ? 'y' : 'ies'} after ${limits.after} say what they do to the limits for a person`;
  console.log(`lint-decisions: ${entries(decisions).length} entries in date order, every decision architecture.md cites is recorded; ${limitsSaid}`);
}
