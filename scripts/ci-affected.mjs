#!/usr/bin/env node
/**
 * ci-affected — which of CI's test jobs can a pull request's change affect?
 *
 * Why: GitHub's free plan runs 20 jobs at once for the whole organisation, one CI run is about 34 jobs, and every PR
 * ran it twice (its own run, then the merge queue's). So about one run fitted at a time and the queue crawled. Now a
 * PR's own run is an EARLY SIGNAL: it runs the cheap checks every change needs (guards, doc lint, lockfile drift) and
 * only the suites the change can reach. The merge queue's run, and every push, still run everything: the queue stays
 * the full gate (.github/workflows/test.yml, `same bytes?` writes this script's answer as job outputs).
 *
 * WHAT A SUITE CAN BE AFFECTED BY: every file of every workspace package its tests reach. Reach is read from the tree
 * itself, never from a hand list:
 *   • a package.json's dependencies, optionalDependencies, devDependencies and peerDependencies (`workspacePackages`
 *     from box-role-paths.mjs, the same reader the box images use);
 *   • every `@onderling…/<name>` a source OR TEST file imports (several packages import siblings they never declared;
 *     relink-workspace.mjs step 2 exists for the same reason);
 *   • every relative import that leaves its own app or package (`../../pinboard/src/lib/x.js`), tests included,
 *     followed FILE by file (a test that imports another app's manifest reaches that file and what it imports).
 * Transitively. Comments are dropped first, so an import named in prose is not an edge.
 *
 * WHAT IT CAN MISS, said plainly: a file read with `fs` at run time (a fixture, a JSON another package reads by path),
 * and an import built from a template string. Such a PR's own run may skip a suite it does affect; the merge queue's
 * run still runs every suite, so the miss costs a red queue run, never a red trunk.
 *
 * A CHANGED SCRIPT (scripts/<x>) counts by who runs or reads it, read from the tree, never a hand list: every scripts/
 * file that names it (an import, a spawn, a data file read by name; comments dropped), climbing until the guards
 * aggregate (`guards.mjs` runs every lint-*.mjs and every scripts test by pattern; `npm run guards` is the checks job,
 * which runs on every PR). Then whatever outside scripts/ names it or a script that runs it:
 *   • a file in apps/<x> or packages/<x> (a suite's test imports it): the change counts as a change to that file;
 *   • the test workflow, in a job other than `checks`, or an npm script such a job calls: everything;
 *   • anything else (deploy/, another workflow, a root config): everything;
 *   • nothing at all, not even the guards (a hand-run shell script): unclassified, everything.
 * A script only the guards (or a root npm script CI never calls) reach selects nothing beyond `checks`.
 *
 * FAIL OPEN: everything runs when the change touches anything outside apps/<x>/, packages/<x>/ and scripts/ that is
 * not prose (the workflows, root package.json, lockfiles, deploy/, root configs), when the file list is empty or
 * GitHub may have cut it (3000 files), when the event is not a pull request, or when this script throws.
 *
 *   node scripts/ci-affected.mjs <changed-files.txt>     (EVENT=pull_request BASE=development; GITHUB_OUTPUT lines)
 *   node scripts/ci-affected.mjs --all                   (the full set, for any other event)
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { workspacePackages } from './box-role-paths.mjs';
import { INTEGRATION_TESTS, pkgOf } from './integration-index.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** How many jobs the basis boot-serial project is split over (the "basis serial i/N" jobs below). */
export const BASIS_SERIAL_SHARDS = 6;

/**
 * The unit and integration suites, one CI job each (the `suites` matrix of test.yml reads this list). `dir` is the
 * package whose `npm test` runs; `args` are passed after it; `local: true` marks a job the self-hosted runner may take
 * (the `suites` job's runs-on in test.yml binds it to the event and the LOCAL_RUNNER variable).
 */
export const SUITES = Object.freeze([
  // `core` keeps vitest's --retry=2 for one known timing-flaky scenario (mesh-scenario.test.js, the WebRTC auto-upgrade
  // phase). Two retries failing in a row is a real regression.
  { label: 'core', dir: 'packages/core', args: '-- --retry=2' },
  { label: 'pinboard', dir: 'apps/pinboard', args: '' },
  { label: 'tasks-v0', dir: 'apps/tasks-v0', args: '' },
  { label: 'item-store', dir: 'packages/item-store', args: '' },
  // the type dictionary: absent from the matrix until 2026-09-03, which is how three container types shipped without
  // the `dec:` IRI every other canonical type carries
  { label: 'item-types', dir: 'packages/item-types', args: '' },
  // how heavy an op is, what a peer may be handed, and the ceiling on trust passed on: a broken one passed CI until 2026-12-26
  { label: 'app-manifest', dir: 'packages/app-manifest', args: '' },
  { label: 'agent-registry', dir: 'packages/agent-registry', args: '' },
  { label: 'circles', dir: 'packages/circles', args: '' },
  { label: 'pod-client', dir: 'packages/pod-client', args: '' },
  { label: 'relay', dir: 'packages/relay', args: '' },
  { label: 'integration-tests', dir: 'packages/integration-tests', args: '' },
  // folio: --retry=2 for ONE load-sensitive test (SyncEngine "caps total wait at maxStableWaitMs for an ever-changing
  // file": it writes every 10 ms to beat a 25 ms stability window, which a contended runner cannot guarantee)
  { label: 'folio', dir: 'apps/folio', args: '-- --retry=2' },
  { label: 'react-native', dir: 'packages/react-native', args: '' },
  // the one first-match loop a scanned text is classified by (web router and phone scanner share it)
  { label: 'qr', dir: 'packages/qr', args: '' },
  // basis in three jobs (2026-12-17): its serial project (a real agent booted per test) alone took most of a 42-minute
  // job; the parallel project is one job, the serial one BASIS_SERIAL_SHARDS shards. `own`: a job of its own (outputLines); every
  // other suite runs in the one folded job, since each holds a runner and a full setup for 0-2 minutes of tests.
  // `local: true` (2026-12-25): the parallel basis job may run on the self-hosted `onderling-local` runner; test.yml
  // decides when (merge queue and push only, LOCAL_RUNNER on). Only an `own` suite may be `local` (the folded job is not)
  { label: 'basis', dir: 'apps/basis', args: '-- --project parallel', own: true, local: true },
  // The serial project runs ONE file at a time only by `--no-file-parallelism` on its own run: vitest 3.2.4 reads that
  // option from the root config, never from a project (a project's `fileParallelism: false` did nothing, and these
  // jobs ran three relay files at once until 2027-01-01; scripts/basis-serial-one-at-a-time.test.mjs asks vitest).
  // Six shards: the project's files took 7,884 s in all (runs of 2027-01-01, measured three at a time); vitest
  // splits by a hash of the path, not by time, and that split of those times gives 11-31 minutes a shard (5 gave 41).
  // Not `local`: the self-hosted runner has one slot, so six serial shards there would run one after another (about
  // 131 minutes of serial work behind the parallel job); on GitHub's runners they run side by side.
  ...Array.from({ length: BASIS_SERIAL_SHARDS }, (_, k) => ({
    label: `basis serial ${k + 1}/${BASIS_SERIAL_SHARDS}`, dir: 'apps/basis',
    args: `-- --project boot-serial --no-file-parallelism --shard=${k + 1}/${BASIS_SERIAL_SHARDS}`, own: true,
  })),
  { label: 'basis-mobile', dir: 'apps/basis-mobile', args: '' },
  // household, calendar and agents are composed into basis (their manifests are what the shells paint)
  { label: 'household', dir: 'apps/household', args: '' },
  { label: 'calendar', dir: 'apps/calendar', args: '' },
  { label: 'agents', dir: 'apps/agents', args: '' },
  // the companion node: its gate and its stranger test (every skill refuses an unknown key)
  { label: 'companion-node', dir: 'apps/companion-node', args: '' },
  // every other package with tests (2026-12-26): seconds each, and until then nothing said when one broke
  ...[
    'apps/folio-mobile', 'apps/import-bridge-v0', 'apps/mesh-demo', 'apps/presence-v0',
    'apps/sdk-journeys', 'apps/sdk-smoke', 'packages/agent-provisioning', 'packages/agent-ui',
    'packages/app-scaffold', 'packages/blob-gateway', 'packages/calendar-emission', 'packages/chat-agent',
    'packages/chat-nav', 'packages/chat-p2p', 'packages/confidential-llm', 'packages/data-connectors',
    'packages/identity-resolver', 'packages/interface-registry', 'packages/kring-host', 'packages/llm-client',
    'packages/local-store', 'packages/logger', 'packages/manifest-host', 'packages/mcp-bridge', 'packages/notifier',
    'packages/notify-envelope', 'packages/offering-match', 'packages/oidc-session', 'packages/oidc-session-rn',
    'packages/online-cadence', 'packages/params', 'packages/pod-onboarding', 'packages/pod-routing',
    'packages/pod-search', 'packages/protocol', 'packages/pseudo-pod', 'packages/recipe-loader',
    'packages/redaction', 'packages/sdk', 'packages/secure-agent', 'packages/substrate-stack',
    'packages/sync-engine', 'packages/sync-engine-rn', 'packages/transports', 'packages/vault',
    'packages/versioning', 'packages/web-adapter', 'packages/webid-discovery',
  ].map((dir) => ({ label: dir.split('/')[1], dir, args: '' })),
]);

/** Changed paths that are read by people only: never a reason to run a suite. */
const PROSE = [/\.md$/, /^docs\//, /^\.changeset\//];
/** GitHub's PR files list stops at 3000: a list that long may be cut, so it proves nothing. */
const FILES_CAP = 3000;
/** The dirs whose tests the other jobs run: the browser shards (the web shell and its specs) and the journeys. */
const BROWSER_DIR = 'apps/basis';
const JOURNEYS_DIR = 'apps/e2e-journeys';

const topDir = (f) => { const m = /^((?:apps|packages)\/[^/]+)\//.exec(f); return m ? m[1] : null; };

/** Every file under a dir that can import something (no node_modules, no build output). */
function codeFiles(dir) {
  const out = [];
  const walk = (rel) => {
    let entries = [];
    try { entries = readdirSync(path.join(ROOT, rel), { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const r = path.posix.join(rel, e.name);
      if (e.isDirectory()) { if (!/^(node_modules|dist|build|coverage|\.expo|android|ios)$/.test(e.name)) walk(r); }
      else if (/\.(m?js|cjs|jsx|ts|tsx)$/.test(e.name)) out.push(r);
    }
  };
  walk(dir);
  return out;
}

const SPECIFIER = /(?:from\s+|import\s*\(\s*|import\s+|require\s*\(\s*)['"]([^'"]+)['"]/g;
/** Comments out, so an import written in prose is not an edge (a URL's `//` inside a string is kept). */
const stripComments = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
const RESOLVE = ['', '.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '/index.js'];

/**
 * The import index the reach walks: each package's declared workspace deps (as dirs), and per file what it imports.
 * @param {{ pkgs?: Map<string, {dir: string, deps: string[]}>, filesOf?: (dir: string) => string[], read?: (f: string) => string|undefined }} [io]
 */
export function packageGraph({ pkgs = workspacePackages({ dev: true }), filesOf = codeFiles, read = (f) => readFileSync(path.join(ROOT, f), 'utf8') } = {}) {
  const dirOf = new Map([...pkgs].map(([name, p]) => [name, p.dir]));
  const deps = new Map([...pkgs.values()].map((p) => [p.dir, new Set(p.deps.map((d) => dirOf.get(d)).filter(Boolean))]));
  const cache = new Map();
  const readable = (f) => { try { return read(f) != null; } catch { return false; } };
  /** What one file imports: other files by relative path (resolved), and workspace packages by name (as dirs). */
  const importsOf = (f) => {
    if (cache.has(f)) return cache.get(f);
    const out = { files: new Set(), dirs: new Set() };
    cache.set(f, out);
    let text = '';
    try { text = stripComments(read(f) ?? ''); } catch { return out; }
    for (const m of text.matchAll(SPECIFIER)) {
      const spec = m[1];
      if (spec.startsWith('.')) {
        const base = path.posix.normalize(path.posix.join(path.posix.dirname(f), spec));
        out.files.add(RESOLVE.map((x) => base + x).find(readable) ?? base);
      } else if (spec.startsWith('@onderling')) {
        const dir = dirOf.get(spec.split('/').slice(0, 2).join('/'));
        if (dir) out.dirs.add(dir);
      }
    }
    return out;
  };
  return { deps, filesOf, importsOf };
}

/**
 * Everything a suite's tests can reach from a dir: whole packages (the dir itself, its declared workspace deps, every
 * workspace package any of their files imports by name, transitively) and single FILES of other packages reached by a
 * relative import (followed file by file: a test that imports another app's manifest reaches that manifest and what it
 * imports, not the whole app). Entries are dirs (`apps/x`) and files (`apps/x/src/y.js`).
 */
export function reach(graph, start) {
  const dirs = new Set();
  const files = new Set();
  const dirQ = [start];
  const fileQ = [];
  const takeImports = (f) => {
    const im = graph.importsOf(f);
    for (const d of im.dirs) dirQ.push(d);
    for (const g of im.files) fileQ.push(g);
  };
  while (dirQ.length || fileQ.length) {
    if (dirQ.length) {
      const d = dirQ.pop();
      if (dirs.has(d)) continue;
      dirs.add(d);
      for (const n of graph.deps.get(d) ?? []) dirQ.push(n);
      for (const f of graph.filesOf(d)) takeImports(f);
      continue;
    }
    const f = fileQ.pop();
    if (files.has(f)) continue;
    files.add(f);
    takeImports(f);
  }
  for (const f of files) if (dirs.has(topDir(f))) files.delete(f);
  return new Set([...dirs, ...files]);
}

/** Does a reach set hold a changed file: its whole package, or the file itself? */
const holds = (r, f) => r.has(topDir(f)) || r.has(f) || r.has(f.replace(/\.[cm]?[jt]sx?$/, ''));

const everything = (why) => ({ all: true, why, suites: SUITES.map((s) => s.label), pod: true, journeys: true, browser: true });

// ── scripts/: who runs a changed script? ────────────────────────────────────────────────────────────────────────────
/** The workflow whose jobs decide; a script mentioned in any other job than `checks` there runs everything. */
const WORKFLOW = '.github/workflows/test.yml';
/** The guards aggregate runs every lint-*.mjs and every scripts test by pattern, not by name. */
const PATTERN_RUN = { 'scripts/guards.mjs': (f) => /^scripts\/(lint-[^/]*\.mjs|.*\.test\.mjs)$/.test(f) };
const AGGREGATE = new Set(Object.keys(PATTERN_RUN));
const MENTION = (rel) => new RegExp(`(^|[^\\w.-])${rel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`);

/** The jobs of a workflow's text, by name: `{ checks: '<text>', ... }` (two-space job keys under `jobs:`). */
export function workflowJobs(text) {
  const out = {};
  const body = String(text ?? '').split(/^jobs:\s*$/m)[1] ?? '';
  let name = null;
  for (const line of body.split('\n')) {
    const m = /^ {2}([\w-]+):\s*$/.exec(line);
    if (m) { name = m[1]; out[name] = ''; continue; }
    if (name) out[name] += `${line}\n`;
  }
  return out;
}

/**
 * The index the classifier reads: every tracked scripts/ file, which scripts/ files name each other (an import, a spawn
 * by name, a data file read by name, or the guards aggregate's pattern), and which files OUTSIDE scripts/ name each one.
 * @param {{ tracked: string[], read: (f: string) => string|undefined }} io
 */
export function scriptsIndex({ tracked, read }) {
  const scripts = tracked.filter((f) => f.startsWith('scripts/'));
  const text = new Map();
  // code is read without its comments: a script named in a comment does not run it
  const get = (f) => {
    if (!text.has(f)) {
      let t = '';
      try { t = read(f) ?? ''; } catch { t = ''; }
      text.set(f, /\.(m?js|cjs|jsx|ts|tsx)$/.test(f) ? stripComments(t) : t);
    }
    return text.get(f);
  };
  const users = new Map(scripts.map((f) => [f, new Set()]));   // script → scripts/ files that run or read it
  for (const g of scripts) {
    const t = get(g);
    for (const f of scripts) {
      if (f === g) continue;
      if (PATTERN_RUN[g]?.(f) || MENTION(f.slice('scripts/'.length)).test(t)) users.get(f).add(g);
    }
  }
  const outside = tracked.filter((f) => !f.startsWith('scripts/') && !PROSE.some((re) => re.test(f))
    && /(\.(m?js|cjs|jsx|ts|tsx|json|ya?ml|sh|toml)|Dockerfile[^/]*|^\.githooks\/.*)$/.test(f));
  const external = new Map(scripts.map((f) => [f, new Set()]));   // script → files outside scripts/ naming it
  for (const x of outside) {
    const t = get(x);
    if (!t.includes('scripts')) continue;
    for (const f of scripts) {
      const rel = f.slice('scripts/'.length);
      if (MENTION(`scripts/${rel}`).test(t) || t.includes(`'scripts', '${rel}'`)) external.get(f).add(x);
    }
  }
  const jobs = workflowJobs(get(WORKFLOW));
  let pkgScripts = {};
  try { pkgScripts = JSON.parse(get('package.json') || '{}').scripts ?? {}; } catch { pkgScripts = {}; }
  return { users, external, jobs, pkgScripts };
}

/**
 * What a change to one scripts/ file reaches.
 *   `{ everything: why }` — a job other than `checks` runs it, something outside the apps and packages names it, or
 *                           nothing that runs it was found at all (unclassified: fail open);
 *   `{ files: [...] }`    — the files in apps/ and packages/ that name it or a script that runs it (their suites run as
 *                           if those files changed); empty when only the guards reach it (`checks` runs on every PR).
 */
export function scriptReach(index, file) {
  const runners = new Set([file]);
  const stack = [file];
  // the guards aggregate is where the climb stops: `npm run guards` (the checks job) runs it, and a file that only
  // names it (the guard index, this classifier) does not run what it runs
  while (stack.length) {
    const g = stack.pop();
    if (AGGREGATE.has(g)) continue;
    for (const u of index.users.get(g) ?? []) if (!runners.has(u)) { runners.add(u); stack.push(u); }
  }
  const checksText = index.jobs.checks ?? '';
  const npmInChecks = new Set([...checksText.matchAll(/npm run ([\w:.-]+)/g)].map((m) => m[1]));
  const npmElsewhere = new Set(Object.entries(index.jobs).filter(([j]) => j !== 'checks')
    .flatMap(([, t]) => [...t.matchAll(/npm run ([\w:.-]+)/g)].map((m) => m[1])));
  let known = runners.has('scripts/guards.mjs');
  const files = new Set();
  for (const g of runners) {
    const rel = g.slice('scripts/'.length);
    for (const x of index.external.get(g) ?? []) {
      if (x === WORKFLOW) {
        const inJobs = Object.entries(index.jobs).filter(([, t]) => MENTION(`scripts/${rel}`).test(t)).map(([j]) => j);
        if (inJobs.some((j) => j !== 'checks')) return { everything: `${g} runs in the workflow's ${inJobs.filter((j) => j !== 'checks').join(', ')} job` };
        known = true;
      } else if (x === 'package.json') {
        for (const [name, cmd] of Object.entries(index.pkgScripts)) {
          if (!MENTION(`scripts/${rel}`).test(String(cmd))) continue;
          if (npmElsewhere.has(name)) return { everything: `${g} runs as \`npm run ${name}\` outside the checks job` };
          known = true;   // run by the checks job, or a person's own command CI never calls
        }
      } else if (topDir(x)) { files.add(x); known = true; }
      else return { everything: `${g} is named by ${x}` };
    }
  }
  if (!known) return { everything: `nothing that runs ${file} was found` };
  return { files: [...files].sort() };
}

/**
 * What a pull request's changed files can affect.
 * @param {string[]} changed  repo-relative paths
 * @param {ReturnType<typeof packageGraph>} graph
 * @param {{ podDirs?: string[], scripts?: ReturnType<typeof scriptsIndex> }} [o]  dirs holding live-pod suites (default:
 *   the integration index); the scripts index (without it any scripts/ change runs everything)
 * @returns {{ all: boolean, why: string, suites: string[], pod: boolean, journeys: boolean, browser: boolean }}
 */
export function affected(changed, graph, { podDirs = [...new Set(INTEGRATION_TESTS.map((t) => pkgOf(t.file)))], scripts = null } = {}) {
  if (!changed.length || changed.length >= FILES_CAP) return everything('cannot tell from the file list');
  const code = changed.filter((f) => !PROSE.some((re) => re.test(f)));
  const outside = code.filter((f) => !topDir(f) && !(scripts && f.startsWith('scripts/')));
  if (outside.length) return everything(`a change outside apps/, packages/ and scripts/ (${outside.slice(0, 3).join(', ')})`);
  // a changed script counts as a change to every file in apps/ and packages/ that runs or reads it; one only the
  // guards reach adds nothing (the checks job runs on every PR)
  for (const f of code.filter((x) => x.startsWith('scripts/'))) {
    const r = scriptReach(scripts, f);
    if (r.everything) return everything(r.everything);
    code.push(...r.files);
  }
  const scriptsOnly = code.length > 0 && code.every((f) => f.startsWith('scripts/'));
  code.splice(0, code.length, ...code.filter((f) => !f.startsWith('scripts/')));
  const touched = new Set(code.map(topDir));
  const reaches = new Map();
  const hits = (dir) => {
    if (!reaches.has(dir)) reaches.set(dir, reach(graph, dir));
    return code.some((f) => holds(reaches.get(dir), f));
  };
  return {
    all: false,
    why: touched.size ? `touched: ${[...touched].sort().join(', ')}` : (scriptsOnly ? 'scripts only the guards reach' : 'prose only'),
    suites: SUITES.filter((s) => hits(s.dir)).map((s) => s.label),
    pod: podDirs.some(hits),
    journeys: hits(JOURNEYS_DIR),
    browser: hits(BROWSER_DIR),
  };
}

/**
 * The `suites` matrix for a list of suite labels: an `own` suite is an entry of its own; the others are ONE entry
 * (`packages (n)`, or the suite's own name when it is alone), run one after another by scripts/run-suites.mjs.
 * Why: the organisation runs 20 jobs at once, and a full run held about 26 of them, seventeen of which spent a runner
 * and a full setup on 0-2 minutes of tests; folded, those run in about 12-15 minutes, under the basis serial shards.
 * `labels` is what run-suites reads (comma-joined; no label holds a comma). An `own` entry keeps `local: true`
 * (test.yml's runs-on reads matrix.suite.local); the folded entry never carries it, so it always runs on GitHub's runners.
 */
export function suiteMatrix(labels) {
  const list = SUITES.filter((s) => labels.includes(s.label));
  const folded = list.filter((s) => !s.own).map((s) => s.label);
  return [
    ...list.filter((s) => s.own).map((s) => ({ label: s.label, labels: s.label, ...(s.local ? { local: true } : {}) })),
    ...(folded.length ? [{ label: folded.length === 1 ? folded[0] : `packages (${folded.length})`, labels: folded.join(',') }] : []),
  ];
}

/** The GITHUB_OUTPUT lines for a verdict: the matrix list, the three job switches, and whether this is a light run. */
export function outputLines(v) {
  return [
    `suites=${JSON.stringify(suiteMatrix(v.suites))}`,
    `run_pod=${v.pod}`,
    `run_journeys=${v.journeys}`,
    `run_browser=${v.browser}`,
    `light=${!v.all}`,
  ];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let v;
  try {
    const file = process.argv[2];
    if (process.env.EVENT !== 'pull_request' || process.env.BASE !== 'development' || !file || file === '--all') {
      v = everything('not a pull request into development: the full gate');
    } else {
      try { statSync(file); } catch { throw new Error(`no file list at ${file}`); }
      const changed = readFileSync(file, 'utf8').split('\n').map((s) => s.trim()).filter(Boolean);
      const tracked = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\n').filter(Boolean);
      const scripts = scriptsIndex({ tracked, read: (f) => readFileSync(path.join(ROOT, f), 'utf8') });
      v = affected(changed, packageGraph(), { scripts });
    }
  } catch (err) {
    v = everything(`could not work it out (${err?.message ?? err})`);
  }
  process.stdout.write(`${outputLines(v).join('\n')}\n`);
  process.stderr.write(`ci-affected: ${v.all ? 'EVERYTHING runs' : 'a light run'}: ${v.why}\n`
    + `  suites (${v.suites.length}/${SUITES.length}): ${v.suites.join(', ') || 'none'}\n`
    + `  live-pod ${v.pod ? 'runs' : 'skipped'} · journeys ${v.journeys ? 'run' : 'skipped'} · browser ${v.browser ? 'may run' : 'skipped'}\n`);
}
