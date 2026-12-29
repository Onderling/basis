#!/usr/bin/env node
/**
 * lint-shell-seams — web ≡ mobile ≡ box: every shell composes every seam (`shell-seams.mjs` declares them).
 * Red on a NEW gap; a baselined gap is reported and tolerated; a baselined gap that is closed is red too,
 * so the baseline never outlives the gap it describes. Red too on a SEAMS list out of id order (L2093: every PR
 * that appended a seam at the end conflicted with the next); `--fix` sorts it, a pure reorder.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findGaps, seamOrderProblems, sortSeamsSource, SEAMS, SHELLS } from './shell-seams.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SEAMS_FILE = path.join(ROOT, 'scripts/shell-seams.mjs');
if (process.argv.includes('--fix')) {
  const src = readFileSync(SEAMS_FILE, 'utf8'); const out = sortSeamsSource(src);
  if (out !== src) writeFileSync(SEAMS_FILE, out);
  console.log(`lint-shell-seams --fix: SEAMS ${out === src ? 'already in order' : 'sorted'} (run again without --fix to check)`);
  process.exit(0);
}
const { gaps, known, stale } = findGaps((rel) => readFileSync(path.join(ROOT, rel), 'utf8'));
const order = seamOrderProblems(readFileSync(SEAMS_FILE, 'utf8'));

for (const k of known) console.log(`  · known gap: ${k.shell} lacks ${k.seam} — closed by ${k.closes}`);
let red = 0;
if (gaps.length) {
  red += gaps.length;
  console.error(`\n✖ lint-shell-seams: ${gaps.length} seam(s) missing from a shell — the substrate exposes it, the shell does not compose it, and nothing else will fail:`);
  for (const g of gaps) console.error(`  ${g.shell}: ${g.seam} — ${g.why}\n    (looked in ${g.files.join(', ')})`);
  console.error(`\nFix: compose the seam the way the other shells do (grep the seam id's pattern in ${SHELLS.map((s) => s.name).join('/')}), or — only for a gap with a brief that closes it — add it to BASELINE in scripts/shell-seams.mjs.\n`);
}
if (stale.length) {
  red += stale.length;
  console.error(`\n✖ lint-shell-seams: ${stale.length} baseline entr${stale.length === 1 ? 'y is' : 'ies are'} stale — the seam is composed now; remove the entry:`);
  for (const s of stale) console.error(`  ${s.shell}: ${s.seam}`);
}
if (order.length) {
  red += order.length;
  console.error(`\n✖ lint-shell-seams: SEAMS is out of id order (${order.length}) — a new seam goes where its id falls, never at the end (see the header of scripts/shell-seams.mjs):`);
  for (const o of order.slice(0, 10)) console.error(`  ${o}`);
  if (order.length > 10) console.error(`  … and ${order.length - 10} more`);
  console.error(`\nFix: node scripts/lint-shell-seams.mjs --fix   (moves each comment block with its entries; changes no line)\n`);
}
if (!red) console.log(`✓ lint-shell-seams: ${SEAMS.length} seams composed by ${SHELLS.map((s) => s.name).join(', ')}${known.length ? ` (${known.length} known gap(s) baselined)` : ''}`);
process.exit(red ? 1 : 0);
