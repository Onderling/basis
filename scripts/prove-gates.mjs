#!/usr/bin/env node
/**
 * prove-gates.mjs: EVERY SECURITY GATE IS PROVEN BY TAKING IT OUT.
 *
 * A gate is a check that refuses something hostile. A journey that passes with the gate in place says little: it also
 * passes when a second check happens to refuse the same thing, or when the journey never reaches the gate. On
 * 2026-12-06 two holes were found only because each gate was removed by hand and the tests that stayed green were
 * read. By hand it is done once and forgotten. This script does it for every gate on the declared list
 * (`scripts/security-gates.mjs`), every night:
 *
 *   for each gate: put its replacement text in place of the gate, run the gate's journey, put the file back,
 *   and read which tests went red.
 *
 * PROVEN = every test the gate names (`mustFail`) is reported FAILED with the gate out. Anything else is red here:
 * the journey stayed green (nothing pins the gate), other tests failed but not the named ones, or the journey did
 * not load at all (the replacement broke the file: that is a broken entry, not a proof).
 *
 * Not on a pull request: the journeys run over a real relay and each gate is one more run. What a pull request does
 * get is `lint-security-gates.mjs` (in `npm run guards`): each gate's text must still stand exactly once in its file,
 * so a gate that is moved or reworded is red in the PR that moves it, not the night after.
 *
 * A green run first, once per journey file: the named tests must PASS with the gate in. A journey over a real relay can
 * be red by chance, and a test that is red before the gate is touched would read as proven after.
 *
 *   node scripts/prove-gates.mjs               every gate
 *   node scripts/prove-gates.mjs --only <id>   one gate (repeatable)
 *   node scripts/prove-gates.mjs --list        the ids
 *   node scripts/prove-gates.mjs --names       also print each test that went red (to write an entry's `mustFail`)
 */
import { readFileSync, writeFileSync, existsSync, rmSync, appendFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);

const count = (src, needle) => (needle ? src.split(needle).length - 1 : 0);
const isText = (v) => typeof v === 'string' && v.length > 0;

/**
 * What is wrong with one gate entry, read against the tree at `root` (an empty list = sound). Cheap: file reads only.
 * A site's `find` must stand EXACTLY ONCE in its file: zero means the gate moved (the entry now disables nothing),
 * two means the replacement would be a guess.
 */
export function gateProblems(gate, { root = ROOT, read = (f) => readFileSync(f, 'utf8'), exists = existsSync } = {}) {
  const out = [];
  const id = isText(gate?.id) ? gate.id : '(no id)';
  const say = (m) => out.push(`${id}: ${m}`);
  if (!isText(gate?.id)) say('an entry needs an id');
  if (!isText(gate?.promise)) say('say in `promise` what the gate keeps out, in one sentence');
  if (!Array.isArray(gate?.sites) || gate.sites.length === 0) say('no `sites`: nothing would be taken out');
  for (const s of gate?.sites ?? []) {
    if (!isText(s?.file) || !isText(s?.find) || typeof s?.replace !== 'string') { say('a site needs `file`, `find` and `replace`'); continue; }
    if (s.find === s.replace) { say(`${s.file}: \`replace\` equals \`find\`, so the gate would stay in`); continue; }
    const abs = path.join(root, s.file);
    if (!exists(abs)) { say(`${s.file} does not exist`); continue; }
    const n = count(read(abs), s.find);
    if (n !== 1) say(`${s.file}: the gate's text stands ${n} times, it must stand exactly once (moved or reworded? update the entry in scripts/security-gates.mjs and run \`node scripts/prove-gates.mjs --only ${id}\`)`);
  }
  if (!isText(gate?.journey)) say('no `journey`: the test file that must go red');
  else if (!exists(path.join(root, gate.journey))) say(`the journey ${gate.journey} does not exist`);
  if (!Array.isArray(gate?.mustFail) || gate.mustFail.length === 0 || !gate.mustFail.every(isText)) say('`mustFail` names no test: a gate is proven by the tests that go red, by name');
  return out;
}

/** Problems of the whole list: every entry's own, and an id used twice. */
export function listProblems(gates, opts = {}) {
  const out = gates.flatMap((g) => gateProblems(g, opts));
  const seen = new Set();
  for (const g of gates) { if (seen.has(g?.id)) out.push(`${g.id}: the id is used twice`); seen.add(g?.id); }
  return out;
}

/**
 * Run `fn` with the gate taken out, and put every file back whatever happens (a throw, a red run). The originals are
 * held in memory and written back in `finally`; `restoreAll` is also what the signal handlers call.
 */
const held = new Map();   // absolute path → original text, while a gate is out
export function restoreAll(write = writeFileSync) {
  for (const [abs, original] of held) write(abs, original);
  held.clear();
}
export async function withGateOut(gate, fn, { root = ROOT, read = (f) => readFileSync(f, 'utf8'), write = writeFileSync } = {}) {
  try {
    for (const s of gate.sites) {
      const abs = path.join(root, s.file);
      const now = read(abs);
      if (!held.has(abs)) held.set(abs, now);
      if (count(now, s.find) !== 1) throw new Error(`${gate.id}: ${s.file}: the gate's text does not stand exactly once`);
      write(abs, now.replace(s.find, () => s.replace));
    }
    return await fn();
  } finally {
    restoreAll(write);
  }
}

/**
 * The verdict for one gate from the journey's result with the gate out. `failed`: the full names of the tests that
 * failed; `ran`: how many tests reported at all.
 */
export function verdictOf(gate, { failed = [], ran = 0 } = {}) {
  if (ran === 0) return { proven: false, why: 'the journey did not load with the gate out (a broken replacement, or a broken journey): no test reported' };
  if (failed.length === 0) return { proven: false, why: 'EVERY TEST STAYED GREEN with the gate out: nothing pins this gate' };
  // A replacement that loads but throws turns EVERY test red, the named ones with it: that is a broken journey, not a
  // gate seen missing. A gate's journey always holds a test the gate does not decide (a control, an allowed half).
  if (failed.length >= ran) return { proven: false, why: `ALL ${ran} test(s) went red with the gate out: the replacement breaks the journey itself, which proves nothing about the gate` };
  const missing = gate.mustFail.filter((name) => !failed.some((f) => f.includes(name)));
  if (missing.length) return { proven: false, why: `${failed.length} test(s) went red, but not the named: ${missing.map((m) => `"${m}"`).join(', ')}` };
  return { proven: true, why: `${failed.length} of ${ran} test(s) red, the named among them` };
}

/**
 * The named tests that did NOT pass with the gate IN (`passed`: full names of the tests that passed). A journey over a
 * real relay can be red by chance; a named test that is red before the gate is touched would read as proven after.
 */
export function notGreenBefore(gate, { passed = [] } = {}) {
  return gate.mustFail.filter((name) => !passed.some((p) => p.includes(name)));
}

/**
 * Prove one gate: run its journey with the gate IN (once per journey file: `greenRuns` holds the results), then take
 * the gate out, run the journey again (`runJourney(gate) → {failed, passed, ran}`), put it back, give the verdict.
 */
export async function proveGate(gate, { runJourney, greenRuns = new Map(), ...io } = {}) {
  const problems = gateProblems(gate, io);
  if (problems.length) return { id: gate.id, proven: false, why: problems.join('; ') };
  if (!greenRuns.has(gate.journey)) greenRuns.set(gate.journey, await runJourney(gate));
  const notGreen = notGreenBefore(gate, greenRuns.get(gate.journey));
  if (notGreen.length) return { id: gate.id, proven: false, why: `with the gate IN the named test(s) did not pass, so a red after proves nothing: ${notGreen.map((m) => `"${m}"`).join(', ')}` };
  const result = await withGateOut(gate, () => runJourney(gate), io);
  return { id: gate.id, ...verdictOf(gate, result), failed: result?.failed ?? [] };
}

// ── the real journey run: the package's own vitest, its JSON report ────────────────────────────────────────────────
function packageDirOf(file) {
  let dir = path.dirname(path.join(ROOT, file));
  while (dir.startsWith(ROOT) && !existsSync(path.join(dir, 'package.json'))) dir = path.dirname(dir);
  return dir;
}
/**
 * A journey's result from vitest's JSON report: the full names of the tests that failed and that passed, and how many
 * RAN (passed or failed). A skipped or todo test did not run: counted, it would let a journey whose every run test went
 * red pass the "all red" check (`verdictOf`).
 */
export function resultOf(json) {
  const tests = (json?.testResults ?? []).flatMap((f) => f.assertionResults ?? []);
  const named = (status) => tests.filter((t) => t.status === status).map((t) => t.fullName);
  const failed = named('failed'); const passed = named('passed');
  return { failed, passed, ran: failed.length + passed.length };
}

export function runVitestJourney(gate) {
  const pkg = packageDirOf(gate.journey);
  // the installed vitest of the journey's package (guards.mjs: never `npx vitest`, which fetches whatever is served)
  const bin = [path.join(pkg, 'node_modules/.bin/vitest'), path.join(ROOT, 'apps/basis/node_modules/.bin/vitest')].find((b) => existsSync(b));
  if (!bin) throw new Error(`no vitest for ${gate.journey}: install the workspace first`);
  const report = path.join(pkg, 'node_modules', `.gate-proof-${gate.id}.json`);
  rmSync(report, { force: true });
  spawnSync(bin, ['run', path.relative(pkg, path.join(ROOT, gate.journey)), '--reporter=json', `--outputFile=${report}`], { cwd: pkg, encoding: 'utf8', stdio: ['ignore', 'ignore', 'ignore'] });
  if (!existsSync(report)) return { failed: [], ran: 0 };
  const json = JSON.parse(readFileSync(report, 'utf8'));
  rmSync(report, { force: true });
  return resultOf(json);
}

// ── main ───────────────────────────────────────────────────────────────────────────────────────────────────────────
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { SECURITY_GATES } = await import('./security-gates.mjs');
  const args = process.argv.slice(2);
  if (args.includes('--list')) { for (const g of SECURITY_GATES) console.log(`${g.id}  ${g.journey}`); process.exit(0); }
  const only = args.flatMap((a, i) => (a === '--only' ? [args[i + 1]] : []));
  const unknown = only.filter((id) => !SECURITY_GATES.some((g) => g.id === id));
  if (unknown.length) { console.error(`no such gate: ${unknown.join(', ')} (--list names them)`); process.exit(2); }
  const gates = only.length ? SECURITY_GATES.filter((g) => only.includes(g.id)) : SECURITY_GATES;

  // Never on top of someone's edits: the files are rewritten and put back from memory.
  const files = [...new Set(gates.flatMap((g) => g.sites.map((s) => s.file)))];
  const dirty = spawnSync('git', ['status', '--porcelain', '--', ...files], { cwd: ROOT, encoding: 'utf8' }).stdout.trim();
  if (dirty) { console.error(`these files have uncommitted changes; commit them first, a gate run rewrites them:\n${dirty}`); process.exit(2); }
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { restoreAll(); process.exit(130); });

  const rows = [];
  const greenRuns = new Map();   // journey file → its result with every gate in (run once)
  for (const gate of gates) {
    const started = Date.now();
    let row;
    try { row = await proveGate(gate, { runJourney: runVitestJourney, greenRuns }); }
    catch (e) { row = { id: gate.id, proven: false, why: `the run threw: ${e.message}` }; }
    row.seconds = Math.round((Date.now() - started) / 1000);
    rows.push(row);
    console.log(`${row.proven ? 'PROVEN  ' : 'UNPROVEN'}  ${row.id}  (${row.seconds} s)  ${row.why}`);
    if (args.includes('--names')) for (const name of row.failed ?? []) console.log(`    red: ${name}`);
  }
  const left = spawnSync('git', ['status', '--porcelain', '--', ...files], { cwd: ROOT, encoding: 'utf8' }).stdout.trim();
  if (left) { console.error(`A FILE WAS NOT PUT BACK:\n${left}`); process.exit(3); }

  const bad = rows.filter((r) => !r.proven);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, ['| gate | proven by taking it out | what the run saw |', '|---|---|---|',
      ...rows.map((r) => `| ${r.id} | ${r.proven ? 'yes' : '**NO**'} | ${r.why.replace(/\|/g, '/')} |`), ''].join('\n'));
  }
  console.log(bad.length ? `\n${bad.length} of ${rows.length} gate(s) NOT proven: ${bad.map((r) => r.id).join(', ')}` : `\nall ${rows.length} gate(s) proven by taking them out`);
  process.exit(bad.length ? 1 : 0);
}
