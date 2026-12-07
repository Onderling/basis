#!/usr/bin/env node
/**
 * lint-kind-appenders — every declared entry kind must have a production APPENDER.
 *
 * ── Why this guard exists ────────────────────────────────────────────────────────────────────────────
 * The entry-kind table (`ENTRY_KINDS` in `@onderling/item-store`) is the log's one behaviour table: lane,
 * wake rule, retention, auditability all key off the KIND. A kind declared there with NO production write
 * path is the taxonomy LOOKING complete while the runtime routes around the log — exactly how the
 * `'key-event'` row sat reserved for a month while the sealed-key flow lived in a session-scoped in-memory
 * side store with no signature, no authority and no catch-up (found 2026-08-22, Frits' challenge). The
 * architecture doc's mismatch section asked for "each row a guard (fail-until-built)"; this is that guard
 * for the kind table.
 *
 * ── What it checks ───────────────────────────────────────────────────────────────────────────────────
 * The kind list is parsed from `entryKinds.js` (static, off disk — same stance as lint-stale-params). Each
 * kind must have a row in the APPENDERS map below naming its production write path: an evidence file that
 * must exist and contain the evidence needle. Three outcomes:
 *   • evidence present            → green;
 *   • row marked `pending`        → carried loudly as FAIL-UNTIL-BUILT debt (the build that lands the
 *                                   writer DELETES the pending row — never add one without a plan pointer);
 *   • kind with NO row, a row for a kind no longer in the table, or evidence that no longer holds → RED.
 * So a NEW kind cannot land without naming what writes it, and evidence rots loudly instead of silently.
 */
import { execSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { lineOf, whereInSelf } from './guard-where.mjs';

const ROOT = execSync('git rev-parse --show-toplevel', { encoding: 'utf8' }).trim();
const KINDS_FILE = 'packages/item-store/src/entryKinds.js';

/**
 * kind → its production appender: `{file, needle}` (file exists AND contains needle), or
 * `{pending: '<reason + plan pointer>'}` for a declared-but-unwritten kind carried as explicit debt.
 */
export const APPENDERS = {
  'chat-message':    { file: 'apps/basis/src/v2/chatRail.js', needle: 'CHAT_LANE' },
  // The human-facing task LINE — what a conversation shows when the circle's rules say tasks belong there. It is
  // derived from a task head, never appended as such, and nothing derives it yet: the lane's own statements are
  // `items` (below) and are plumbing. Carried as debt until the derived line exists.
  task:              { pending: 'the derived "task added" line in a conversation, gated by the circle\'s conversation kinds; the lane\'s statements are items-lane statements and never paint' },
  'items':  { file: 'apps/basis/src/v2/itemsRail.js', needle: 'ITEMS_LANE' },
  ask:               { file: 'apps/basis/src/core/agent/realAgent.js', needle: "'ask'" },
  offer:             { file: 'apps/basis/src/core/agent/realAgent.js', needle: "'offer'" },
  lend:              { file: 'apps/basis/web/v2/circleNoticeboard.js', needle: "'lend'" },
  'assistant-turn':  { file: 'apps/basis/src/v2/botThreads.js', needle: 'ASSISTANT_TURN_KIND' },
  governance:        { file: 'apps/basis/src/v2/governanceAppWiring.js', needle: 'GOVERNANCE_LANE' },
  report:            { pending: 'the "Report a problem" panel rode the feedback surface, cut from basis 2026-09-05 (feedback is an external bot); the bug-report door returns as a basis affordance — plans/PLAN-bots-and-channels.md §3 step 8, REMAINING-WORK ledger L87' },
  'delivery-state':  { file: 'apps/basis/src/v2/chatRail.js', needle: "'delivery-state'" },
  'item-changed':    { file: 'apps/basis/src/bulkOps.js', needle: "'item-changed'" },
  notification:      { file: 'apps/basis/src/core/handlers/circlePost.js', needle: "type: 'notification'" },
  // the landing of a row someone else wrote: written at the items rail's applied hook in the shared agent
  'item-landed':     { file: 'apps/basis/src/core/agent/realAgent.js', needle: 'landingEntryFor' },
  // what a device proved about an items statement, written by the content judge's memory on the device's own log
  'content-judged':  { file: 'apps/basis/src/v2/contentJudgments.js', needle: 'kind: CONTENT_JUDGED' },
  'nearby-line':     { file: 'apps/basis/src/v2/nearbyKept.js', needle: 'type: LINE_KIND' },
  'nearby-card':     { file: 'apps/basis/src/v2/nearbyKept.js', needle: 'type: CARD_KIND' },
  'intention-done':  { file: 'apps/basis/src/v2/intentionRunner.js', needle: 'INTENTION_DONE_KIND' },
  'key-event':       { file: 'apps/basis/src/v2/keyRail.js', needle: 'KEY_LANE' },
  membership:        { file: 'apps/basis/src/v2/membershipRail.js', needle: 'MEMBERSHIP_LANE' },
  grants:            { file: 'apps/basis/src/v2/grantsRail.js', needle: 'GRANTS_LANE' },
  'agent-action':    { file: 'apps/basis/src/core/agent/realAgent.js', needle: 'agent-action' },
  'own-action':      { file: 'apps/basis/src/ownActions.js', needle: 'type: OWN_ACTION_KIND' },
  // a toolbox call's record on the box (L1035): built here, appended by the box's egress gate (device-runner)
  'tool-call':       { file: 'apps/basis/src/v2/toolboxes.js', needle: 'type: TOOL_CALL_KIND' },
  'plus-told':       { file: 'apps/basis/src/v2/plusIntro.js', needle: 'type: PLUS_TOLD_KIND' },
  'governance-close-kept': { file: 'apps/basis/src/v2/keptCloses.js', needle: 'type: GOVERNANCE_CLOSE_KEPT_KIND' },
  'settings-change': { file: 'apps/basis/src/core/agent/realAgent.js', needle: 'settings-change' },
  'audit-summary':   { file: 'apps/basis/src/eventLog.js', needle: 'audit-summary' },
};

/** Parse the declared kind keys out of the ENTRY_KINDS table source. Exported for the self-test. */
export function parseKinds(src) {
  const table = src.match(/export const ENTRY_KINDS = Object\.freeze\(\{([\s\S]*?)\n\}\);/)?.[1];
  if (!table) throw new Error('lint-kind-appenders: ENTRY_KINDS table not found — the parse needle moved');
  const kinds = [];
  for (const m of table.matchAll(/^\s*(?:'([^']+)'|([A-Za-z_$][\w$-]*))\s*:\s*K\(/gm)) {
    kinds.push(m[1] ?? m[2]);
  }
  return kinds;
}

/**
 * The check, pure for the self-test: returns `{missing, stale, broken, pending}`.
 * @param {object} a
 * @param {string[]} a.kinds        declared kind keys
 * @param {object}   a.appenders    the APPENDERS-shaped map
 * @param {(file:string)=>boolean}  a.exists
 * @param {(file:string)=>string}   a.read
 */
export function auditKinds({ kinds, appenders, exists, read }) {
  const missing = kinds.filter((k) => !(k in appenders));
  const stale = Object.keys(appenders).filter((k) => !kinds.includes(k));
  const broken = [];
  const pending = [];
  for (const k of kinds) {
    const row = appenders[k];
    if (!row) continue;
    if (row.pending) { pending.push([k, row.pending]); continue; }
    if (!exists(row.file)) { broken.push([k, `evidence file missing: ${row.file}`]); continue; }
    if (!read(row.file).includes(row.needle)) broken.push([k, `needle "${row.needle}" no longer in ${row.file}`]);
  }
  return { missing, stale, broken, pending };
}

// ── run (skipped when imported by the self-test) ─────────────────────────────────────────────────────
if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  const kinds = parseKinds(readFileSync(path.join(ROOT, KINDS_FILE), 'utf8'));
  const { missing, stale, broken, pending } = auditKinds({
    kinds,
    appenders: APPENDERS,
    exists: (f) => existsSync(path.join(ROOT, f)),
    read: (f) => readFileSync(path.join(ROOT, f), 'utf8'),
  });

  const kindsText = readFileSync(path.join(ROOT, KINDS_FILE), 'utf8');
  const kindAt = (k) => `${KINDS_FILE}:${Math.max(lineOf(kindsText, `'${k}':`), lineOf(kindsText, `  ${k}:`))}`;
  const rowAt = (k) => whereInSelf(import.meta.url, `'${k}':`);
  let failed = false;
  if (missing.length) {
    failed = true;
    console.error(`\n✗ lint:kind-appenders — ${missing.length} declared kind(s) with NO appender row:\n`);
    for (const k of missing) console.error(`   - ${kindAt(k)}: '${k}'`);
    console.error('\n   Declared-but-unwritten is how the key-event drift hid for a month.');
    console.error('   Fix: add an APPENDERS row (this guard) naming the production write path { file, needle },');
    console.error('   or carry it as an explicit `pending` row saying where its writer will come from.\n');
  }
  if (stale.length) {
    failed = true;
    console.error(`\n✗ lint:kind-appenders — ${stale.length} APPENDERS row(s) for kind(s) no longer declared:\n${stale.map((k) => `   - ${rowAt(k)}: '${k}'`).join('\n')}`);
    console.error('   Fix: remove each row from APPENDERS.\n');
  }
  if (broken.length) {
    failed = true;
    console.error(`\n✗ lint:kind-appenders — ${broken.length} appender evidence row(s) no longer hold:\n`);
    for (const [k, why] of broken) console.error(`   - ${rowAt(k)}: '${k}': ${why}`);
    console.error('\n   The write path moved.');
    console.error('   Fix: repoint the row\'s file and needle at where the kind is appended now.\n');
  }
  if (failed) process.exit(1);

  for (const [k, why] of pending) {
    console.warn(`⚠ lint:kind-appenders — FAIL-UNTIL-BUILT: '${k}' — ${why}`);
  }
  console.log(`✓ lint:kind-appenders: ${kinds.length} declared kind(s), ${pending.length} carried as pending, rest have verified appenders.`);
}
