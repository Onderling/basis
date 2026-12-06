#!/usr/bin/env node
// Fitness function for the open-questions ledger in REMAINING-WORK.md.
//
// WHY THIS EXISTS: the ledger drifted FOUR times in July 2026 — twice claiming "empty" on a day that
// raised questions, once describing a rename that had already happened, once holding two items under
// "Open" that the same file answered forty lines lower. The rule ("nothing leaves this list until Frits
// answers it") was written down each time and did not hold, because nothing failed when it broke. This is
// the mechanical form of the sentence already in that section: *check it before calling a session done.*
//
// It guards three of the four observed drifts. The fourth — an item whose text describes something that
// has since been built — is not mechanically checkable, and this script does not pretend to catch it.
//
// HARD FAILS (exit 1):
//   1. An Open item without a stable `[L<n>]` id, or two Open items sharing one.
//   2. An id present in BOTH the Open and the Answered block, or an Open id that appears anywhere in
//      REMAINING-WORK.md marked `✔` — the exact shape of drifts 3 and 4.
//   3. A cross-reference (`ledger L<n>`, `[Frits — ledger L<n>]`) naming an id that does not exist, or
//      naming an ANSWERED id as though it were still open.
//   4. An id reused after retirement (monotonic against the high-water mark in the baseline).
//   5. A question marker in a private doc with no `[ledger L<n>]` / `[ledger n/a]` annotation and no
//      baseline entry — drift 1: a question raised in a design doc that never reached the ledger.
//   6. From L1206 on: a `? Needs Frits` row without `Recommend:` and `Meanwhile:`, or a row without `asked <date>`.
//      Once the baseline carries `rowLengthLimit` (set by the trim): any open row longer than it. Older rows warn.
//
// SKIPS CLEANLY when REMAINING-WORK.md is absent: it and plans/ are gitignored by design, so a fresh
// public clone (and CI) has nothing to check. Absence is not a failure.
//
// PRIVACY: this file is tracked/public. It must never hardcode a `plans/` filename — the baseline of
// known marker sites lives in gitignored `plans/ledger-marker-baseline.json` precisely because the plan
// filenames themselves are private.
//
// Usage: node scripts/lint-ledger.mjs            (or: npm run lint:ledger)
//        node scripts/lint-ledger.mjs --update   rewrite the baseline from what is on disk now
//        node scripts/lint-ledger.mjs --next odd|even   the next free id of that parity (archive included)
//
// CLOSED rows may move to REMAINING-WORK-archive/REMAINING-WORK-<YYYY-MM>.md (gitignored, one file per month): their
// ids stay reserved, cross-references to them resolve, and an archived row that is not closed fails.

import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// LEDGER_LINT_ROOT lets the test suite point the guard at a fixture tree. A guard nobody has seen fail
// is a guard nobody knows works — and this one exists precisely because a written-down rule wasn't enough.
const ROOT = process.env.LEDGER_LINT_ROOT || new URL('..', import.meta.url).pathname;
const LEDGER_FILE = join(ROOT, 'REMAINING-WORK.md');
const PRIVATE_DIR = join(ROOT, 'plans');
const BASELINE = join(PRIVATE_DIR, 'ledger-marker-baseline.json');
const UPDATE = process.argv.includes('--update');

if (!existsSync(LEDGER_FILE)) {
  console.log('lint:ledger — REMAINING-WORK.md not present (private/gitignored); nothing to check.');
  process.exit(0);
}

const errors = [];
const warnings = [];
const src = readFileSync(LEDGER_FILE, 'utf8');

// ── the ledger section ───────────────────────────────────────────────────────
const LEDGER_HEADING = /^#\s*\?\s*Needs Frits.*\(the ledger\)\s*$/m;
const headingAt = src.search(LEDGER_HEADING);
if (headingAt === -1) {
  console.error('✖ lint:ledger — no ledger heading in REMAINING-WORK.md.');
  console.error('  Expected a line matching: # ? Needs Frits — open DESIGN questions (the ledger)');
  console.error('  The ledger is the one list that must not silently disappear; if it moved, point this');
  console.error('  guard at its new home rather than deleting the guard.');
  process.exit(1);
}
const after = src.slice(headingAt);
const endRel = after.slice(1).search(/^#\s[^#]/m); // next top-level heading
const section = endRel === -1 ? after : after.slice(0, endRel + 1);

const openAt = section.search(/^##\s+Open\s*$/m);
const answeredAt = section.search(/^##\s+Answered/m);
if (openAt === -1 || answeredAt === -1 || answeredAt < openAt) {
  errors.push('The ledger must contain "## Open" followed by "## Answered" — one of them is missing or out of order.');
}
const openBlock = openAt === -1 ? '' : section.slice(openAt, answeredAt === -1 ? undefined : answeredAt);
const answeredBlock = answeredAt === -1 ? '' : section.slice(answeredAt);

// ── 1. ids on open items ─────────────────────────────────────────────────────
const ID = /\[L(\d+)\]/g;
const idsIn = (text) => [...text.matchAll(ID)].map((m) => Number(m[1]));

// An open item is a top-level list entry: "1. ..." / "- ..." / "* ..."
const openItems = openBlock
  .split('\n')
  .filter((l) => /^\s*(?:\d+\.|[-*])\s+\S/.test(l))
  // italic scene-setting lines ("*The boundary model — the six of §13…*") are not items
  .filter((l) => !/^\s*[-*]\s*\*[^*]+\*\s*$/.test(l));

const openIds = [];
for (const line of openItems) {
  const found = idsIn(line);
  if (found.length === 0) {
    errors.push(`Open ledger item has no [L<n>] id — ids are what stop cross-references going stale when the list renumbers:\n    ${line.trim().slice(0, 120)}`);
    continue;
  }
  if (found.length > 1) {
    errors.push(`Open ledger item carries more than one id (${found.map((n) => `L${n}`).join(', ')}):\n    ${line.trim().slice(0, 120)}`);
  }
  openIds.push(found[0]);
}
const dupes = openIds.filter((n, i) => openIds.indexOf(n) !== i);
for (const d of new Set(dupes)) errors.push(`Two Open ledger items share the id L${d}.`);

// ── 2. an id must not be Open and Answered at once ───────────────────────────
const answeredIds = new Set(idsIn(answeredBlock));
for (const n of openIds) {
  if (answeredIds.has(n)) {
    errors.push(`L${n} is listed under BOTH "Open" and "Answered". This is the drift the guard exists for: a question that got answered and never left the open list.`);
  }
}
// the same thing said with a tick anywhere in the file
for (const n of openIds) {
  const tick = new RegExp(`✔[^\\n]{0,40}\\[L${n}\\]|\\[L${n}\\][^\\n]{0,40}✔`);
  if (tick.test(src)) {
    errors.push(`L${n} is Open, but appears marked ✔ elsewhere in REMAINING-WORK.md. Retire it from Open or drop the tick.`);
  }
}

// ── the archive: CLOSED rows moved out of the ledger, one file per month ──────
// `REMAINING-WORK-archive/REMAINING-WORK-<YYYY-MM>.md`, beside the ledger and gitignored like it. The open list stays
// short to read; the ids stay unique across both, a cross-reference to an archived row still resolves, and only a closed
// row may leave (an open question moved into the archive would vanish from the one list Frits reads).
const ARCHIVE_DIR = join(ROOT, 'REMAINING-WORK-archive');
const archiveFiles = existsSync(ARCHIVE_DIR)
  ? readdirSync(ARCHIVE_DIR).filter((f) => /^REMAINING-WORK-\d{4}-\d{2}\.md$/.test(f)).sort()
  : [];
const archivedIds = new Set();
for (const f of archiveFiles) {
  for (const line of readFileSync(join(ARCHIVE_DIR, f), 'utf8').split('\n')) {
    if (!/^\s*(?:\d+\.|[-*])\s+\S/.test(line)) continue;
    const [n] = idsIn(line);
    if (n === undefined) continue;
    if (archivedIds.has(n)) errors.push(`L${n} is archived twice (found again in ${f}).`);
    archivedIds.add(n);
    // closed is said at the row's HEAD, right after its id ("N. **[Ln] ✅ CLOSED …"): an open row may carry a ✅ further
    // in (a matrix of done cells), and that must not let it leave
    if (!/^\s*(?:\d+\.|[-*])\s+\**\s*\[L\d+\]\s*\**\s*(?:✅|✔|CLOSED\b)/.test(line)) {
      errors.push(`Archived row L${n} (${f}) is not closed: only a row that says ✅ CLOSED right after its id leaves the ledger.`);
    }
    // a question to Frits still on the row: the open-questions table reads the ledger only, so it would vanish from it
    if (/\?\s*Needs Frits/.test(line)) errors.push(`Archived row L${n} (${f}) still asks Frits ("? Needs Frits"): an open question stays on the ledger.`);
  }
}
for (const n of openIds) {
  if (archivedIds.has(n)) errors.push(`L${n} is both Open and archived: an id names one row.`);
}

// ── 3. cross-references resolve, and to the right state ──────────────────────
const allIds = new Set([...openIds, ...answeredIds, ...archivedIds]);
const REF = /ledger\s+L(\d+)/gi;
for (const m of src.matchAll(REF)) {
  const n = Number(m[1]);
  if (!allIds.has(n)) {
    errors.push(`A cross-reference names "ledger L${n}", which is on neither the Open nor the Answered list.`);
  } else if (/Frits\s*[—–-]\s*ledger\s+L\d+/i.test(m.input.slice(Math.max(0, m.index - 30), m.index + 20)) && answeredIds.has(n)) {
    errors.push(`"[Frits — ledger L${n}]" still asks for a decision, but L${n} is Answered. Fold the answer into the item.`);
  }
}

// ── 4/5. the baseline: marker sites + the id high-water mark ─────────────────
// The marker vocabulary is deliberately WIDE. It over-fires on prose ("Anna opens a decision"), and that
// is the correct trade: a false positive costs one `[ledger n/a]` annotation, a false negative costs a
// decision Frits never saw. The last four entries were added 2026-07-31 after a triage found three whole
// conventions the first version missed — including a "## Decisions for Frits" section holding six
// numbered decisions, none of them on the ledger. If you find another convention, widen this, don't
// narrow it.
const MARKER = new RegExp([
  /Frits'\s*call/, /Needs\s+Frits/, /OPEN[^\n]{0,20}(?:DECISION|for Frits)/, /Open question/,
  /Decisions?\s+for\s+Frits/,        // "## Decisions for Frits — FOR A TOGETHER DECISION"
  /Decisions?\s+I\s+need\s+from\s+you/, // "## Decisions I need from you" — found by the round-2 triage
  /\[Frits\b/,                       // "[Frits]" / "[Frits — wants to think again]" tags
  /◇\s*OPEN/,                        // DECISIONS-FOR-REVIEW's own open-decision heading
  /Still yours to decide/i,          // ditto, its section heading
].map((r) => r.source).join('|'), 'i');
// Any reference to a ledger id counts as annotation, wherever it sits in the line — `[ledger L4]`,
// `[Frits — ledger L7]`, `[ledger n/a — answered 07-30]`. An earlier version demanded a literal `[`
// immediately before "ledger" and so flagged the file's own `[Frits — ledger L7]` tags as un-annotated.
const ANNOTATED = /\bledger\s+(?:L\d+|n\/a)/i;

// The top of plans/ and the three folders its living docs were sorted into (2026-09-25: live/ · notes/ · briefs/).
// Exactly the docs that sat at the top before the sort — so moving a doc into its folder never hides its markers.
// archive/ is frozen and not scanned, as before; the older subfolders were never in scope.
const PLAN_FOLDERS = ['', 'live', 'notes', 'briefs'];
const privateDocs = PLAN_FOLDERS.flatMap((sub) => {
  const dir = join(PRIVATE_DIR, sub);
  return existsSync(dir)
    ? readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => join('plans', sub, f))
    : [];
});
// QUESTIONS.md is part of the register itself (the capped queue of open Frits-decisions, agreed
// 2026-08-20) — scanning it would demand the queue annotate itself, exactly the ledger's own
// exemption one file over. Its generated INDEX/DOC-STATUS rows quote its H1, so they inherit the
// exemption too (a row ABOUT the register is not a stray question).
const REGISTER_FILES = new Set(['plans/QUESTIONS.md']);
const registerH1s = [...REGISTER_FILES]
  .filter((f) => existsSync(join(ROOT, f)))
  .map((f) => readFileSync(join(ROOT, f), 'utf8').split('\n')[0].replace(/^#\s*/, '').trim())
  .filter(Boolean);
const registerNames = [...REGISTER_FILES].map((f) => f.split('/').pop());
const quotesRegister = (line) => registerNames.some((n) => line.includes(n))
  || registerH1s.some((h1) => h1 && line.includes(h1.slice(0, 40)));
const scanned = ['REMAINING-WORK.md', ...privateDocs].filter((f) => !REGISTER_FILES.has(f));

// The ledger section is itself full of marker phrases (its own heading, its drift warning, its items).
// Those ARE the ledger, so scanning them would demand that the list annotate itself.
const ledgerFirstLine = src.slice(0, headingAt).split('\n').length;
const ledgerLastLine = ledgerFirstLine + section.split('\n').length - 1;

const sites = [];
for (const rel of scanned) {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) continue;
  const isLedgerFile = rel === 'REMAINING-WORK.md';
  const lines = readFileSync(abs, 'utf8').split('\n');
  // A GENERATED block is a view of the markers, not a place one can hide: counting it would flag a
  // projection of the very thing this guard protects, and no hand could annotate it — the next regeneration
  // would take the annotation straight back out. Marked by begin/end comments, so any future derived block
  // gets the same treatment without naming a private file here.
  let derived = false;
  lines.forEach((line, i) => {
    const lineNo = i + 1;
    if (/<!--\s*[a-z-]+:begin\s*-->/.test(line)) { derived = true; return; }
    if (/<!--\s*[a-z-]+:end\s*-->/.test(line)) { derived = false; return; }
    if (derived) return;
    if (isLedgerFile && lineNo >= ledgerFirstLine && lineNo <= ledgerLastLine) return;
    if (!MARKER.test(line)) return;
    if (ANNOTATED.test(line)) return;
    if (quotesRegister(line)) return;   // an index/status row quoting the register's own title
    sites.push(`${rel}:${lineNo}`);
  });
}

const prior = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, 'utf8')) : { markerSites: [], highWaterMark: 0 };
const highWater = Math.max(prior.highWaterMark || 0, ...allIds, 0);

// ── 6. the row rules (agreed after the retro of 2026-11-25) ──────────────────
// A question to Frits names the asker's recommendation and what happens meanwhile, so it never stops a build; a new
// row says when it was asked, so its age can be read; and once the long rows were trimmed (their history moved to an
// archive file), an open row stays short enough to read. Rows from ROW_RULES_FROM on are held; older rows only warn,
// naming each id, so the history is fixed as it is touched rather than rewritten by a lint.
const ROW_RULES_FROM = 1206; // the first id minted after the rules were agreed (2026-11-26)
const isClosed = (line) => /✅\s*CLOSED/.test(line);
const oldQuestions = [];
for (const line of openItems) {
  const [n] = idsIn(line);
  if (n == null || isClosed(line)) continue;
  const isNew = n >= ROW_RULES_FROM;
  if (/\?\s*Needs Frits/.test(line) && !(/Recommend:/.test(line) && /Meanwhile:/.test(line))) {
    if (isNew) errors.push(`L${n} asks Frits but lacks "Recommend:" and/or "Meanwhile:". Where: the row in REMAINING-WORK.md. Instead: add "Recommend: <your answer and why>" and "Meanwhile: <the reversible default the build takes>".`);
    else oldQuestions.push(`L${n}`);
  }
  if (isNew && !/\basked \d{4}-\d{2}-\d{2}\b/.test(line)) {
    errors.push(`L${n} is a new row without "asked <date>". Where: the row in REMAINING-WORK.md. Instead: put "asked YYYY-MM-DD" (from \`date\`) right after its id.`);
  }
  if (prior.rowLengthLimit && line.length > prior.rowLengthLimit) {
    errors.push(`L${n} is ${line.length} characters, over the ${prior.rowLengthLimit} limit for an open row. Where: the row in REMAINING-WORK.md. Instead: keep the head and the newest STATUS; move the rest to REMAINING-WORK-archive/history/L${n}.md with a pointer (plans/tools/archive-ledger-rows.mjs --trim).`);
  }
}
// A TIME FROM `date`, NEVER FROM MEMORY: every stamp on a row is read from the clock first, and still both agents wrote
// guessed hours (twice on one day, 2026-12-06, an hour off). A stamp dated TODAY that lies in the future is a guess, so
// it fails, on any row, closed ones too (a close is stamped as well). Only dated stamps are judged: a bare "16:52" on a
// row touched today may be an earlier day's, so it cannot be told from a guess. One minute of slack for the edit itself.
// LEDGER_LINT_NOW (an ISO time) stands in for the clock in this guard's own tests.
{
  const now = process.env.LEDGER_LINT_NOW ? new Date(process.env.LEDGER_LINT_NOW) : new Date();
  const pad = (x) => String(x).padStart(2, '0');
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const nowMinute = now.getHours() * 60 + now.getMinutes();
  const STAMP = new RegExp(`\\b${today}[ T](\\d{2}):(\\d{2})\\b`, 'g');
  for (const line of openItems) {
    const [n] = idsIn(line);
    for (const m of line.matchAll(STAMP)) {
      const at = Number(m[1]) * 60 + Number(m[2]);
      if (at > nowMinute + 1) {
        errors.push(`L${n ?? '?'} carries "${m[0]}", later than the clock (${pad(now.getHours())}:${pad(now.getMinutes())}): a guessed time. Where: the row in REMAINING-WORK.md. Instead: run \`date\` and write the time it prints.`);
      }
    }
  }
}
if (oldQuestions.length) warnings.push(`${oldQuestions.length} older "? Needs Frits" row(s) lack "Recommend:"/"Meanwhile:" (fill them when you touch them): ${oldQuestions.join(' ')}`);
if (!prior.rowLengthLimit) {
  const long = openItems.filter((l) => !isClosed(l) && l.length > 1500).length;
  if (long) warnings.push(`${long} open row(s) are over 1500 characters; the length rule goes red once the trim has run and set rowLengthLimit in the baseline.`);
}

// `--next odd|even`: the next free id of that parity (Fable mints odd, Opus even), above every id the ledger, its
// answered list, its archive and the baseline have ever held. This replaces grepping the ledger by hand, which cannot
// see the archive.
const NEXT = process.argv.indexOf('--next');
if (NEXT !== -1) {
  const parity = process.argv[NEXT + 1];
  if (parity !== 'odd' && parity !== 'even') { console.error('usage: lint-ledger.mjs --next odd|even'); process.exit(2); }
  let n = highWater + 1;
  if ((n % 2 === 1) !== (parity === 'odd')) n += 1;
  console.log(`L${n}`);
  process.exit(0);
}

if (UPDATE) {
  writeFileSync(BASELINE, `${JSON.stringify({
    markerSites: sites.sort(),
    highWaterMark: highWater,
    // ids that existed when the baseline was taken — so the reuse check can tell an OLD low id
    // (fine) from a NEW one that has claimed a retired number (not fine).
    knownIds: [...allIds].sort((a, b) => a - b),
    // set once by the trim (archive-ledger-rows.mjs --trim); from then on an open row over it is red
    ...(prior.rowLengthLimit ? { rowLengthLimit: prior.rowLengthLimit } : {}),
  }, null, 2)}\n`);
  console.log(`lint:ledger — baseline rewritten: ${sites.length} un-annotated marker site(s), high-water mark L${highWater}.`);
  console.log('  Triage these DOWN over time. Every one you annotate [ledger L<n>] or [ledger n/a] is one');
  console.log('  fewer place a question can hide. Do not grow this number.');
  process.exit(0);
}

const known = new Set(prior.markerSites || []);
const fresh = sites.filter((s) => !known.has(s));
for (const s of fresh) {
  errors.push(`New un-annotated question marker at ${s}\n    A question raised in a doc does not count as being on the ledger. Add "[ledger L<n>]" if it is a\n    real open decision (and put it on the ledger), or "[ledger n/a]" if it is rhetorical or already answered.`);
}
// line numbers shift as docs are edited; a shrinking baseline is good news, not an error.
const retired = [...known].filter((s) => !sites.includes(s));
if (retired.length) warnings.push(`${retired.length} baseline marker site(s) no longer match (annotated, moved or removed). Run --update to re-baseline.`);

if (prior.highWaterMark && openIds.some((n) => n < prior.highWaterMark && !(prior.knownIds || []).includes(n))) {
  // soft check: a brand-new item taking a below-water id is probably a reused number
  warnings.push('An Open item uses an id below the recorded high-water mark. If that item is genuinely old, fine; if it is new, it is REUSING a retired id and every old cross-reference to it now points at the wrong question.');
}

// ── report ───────────────────────────────────────────────────────────────────
for (const w of warnings) console.warn(`⚠ ${w}`);
if (errors.length) {
  console.error(`\n✖ lint:ledger — ${errors.length} problem(s):\n`);
  for (const e of errors) console.error(`  • ${e}\n`);
  console.error('The ledger is the list of decisions that are Frits\' to make. Drift here means a question');
  console.error('he never saw got quietly treated as settled.\n');
  process.exit(1);
}
console.log(`✔ lint:ledger — ${openIds.length} open, ${answeredIds.size} answered-with-id, ${sites.length} un-annotated marker site(s) (baselined).`);
