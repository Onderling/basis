/**
 * Self-tests for ci-affected: a change in one leaf package selects its suite and the suites of what depends on it, and
 * nothing else; a change the graph cannot judge (a workflow, root package.json, a script that a CI job other than
 * `checks` runs) selects everything; a script only the guards reach selects nothing beyond `checks`; a script a
 * suite imports selects that suite. The real
 * tree is read once too, so the graph cannot go blind silently.
 */
import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { affected, packageGraph, reach, outputLines, scriptsIndex, scriptReach, workflowJobs, SUITES } from './ci-affected.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

// a small tree: qr is a leaf; core is under item-store; basis reaches item-store by package.json and pinboard by a
// relative import in a TEST file; basis-mobile reaches basis by an undeclared import
const pkgs = new Map([
  ['@onderling/qr', { dir: 'packages/qr', deps: [] }],
  ['@onderling/core', { dir: 'packages/core', deps: [] }],
  ['@onderling/item-store', { dir: 'packages/item-store', deps: ['@onderling/core'] }],
  ['@onderling-app/pinboard', { dir: 'apps/pinboard', deps: [] }],
  ['@onderling-app/basis', { dir: 'apps/basis', deps: ['@onderling/item-store'] }],
  ['@onderling-app/basis-mobile', { dir: 'apps/basis-mobile', deps: [] }],
]);
const files = {
  'apps/basis/test/x.test.js': "import { card } from '../../pinboard/src/lib/contactCard.js';",
  'apps/basis-mobile/src/a.js': "import { y } from '@onderling-app/basis/src/v2/y.js';",
};
const graph = packageGraph({
  pkgs,
  filesOf: (dir) => Object.keys(files).filter((f) => f.startsWith(`${dir}/`)),
  read: (f) => files[f],
});
const run = (changed) => affected(changed, graph, { podDirs: ['packages/core'] });

/** Packages whose own tests no CI suite runs, as found on 2026-12-26. A new package goes in SUITES, not here. */
const NOT_RUN_BY_CI = [
    'apps/archive', 'apps/folio-mobile', 'apps/import-bridge-v0', 'apps/mesh-demo', 'apps/presence-v0',
    'apps/sdk-journeys', 'apps/sdk-smoke',
  ...[
    'agent-provisioning', 'agent-ui', 'app-scaffold', 'blob-gateway', 'calendar-emission', 'chat-agent', 'chat-nav',
    'chat-p2p', 'confidential-llm', 'data-connectors', 'identity-resolver', 'interface-registry', 'kring-host',
    'llm-client', 'local-store', 'logger', 'manifest-host', 'mcp-bridge', 'notifier', 'notify-envelope',
    'offering-match', 'oidc-session', 'oidc-session-rn', 'online-cadence', 'params', 'pod-onboarding',
    'pod-routing', 'pod-search', 'protocol', 'pseudo-pod', 'recipe-loader', 'redaction', 'sdk', 'secure-agent',
    'substrate-stack', 'sync-engine', 'sync-engine-rn', 'transports', 'vault', 'versioning', 'web-adapter',
    'webid-discovery',
  ].map((p) => `packages/${p}`),
];

describe('ci-affected', () => {
  it('the graph reads package.json deps, an undeclared workspace import and a relative import from a test', () => {
    expect([...reach(graph, 'apps/basis')].sort()).toEqual(['apps/basis', 'apps/pinboard/src/lib/contactCard.js', 'packages/core', 'packages/item-store']);
    expect(reach(graph, 'apps/basis-mobile').has('apps/basis')).toBe(true);
  });

  it('a change in a leaf package selects only its own suite', () => {
    const v = run(['packages/qr/src/classify.js']);
    expect(v.all).toBe(false);
    expect(v.suites).toEqual(['qr']);
    expect(v).toMatchObject({ pod: false, journeys: false, browser: false });
  });

  it('a change in a package others depend on selects it and every dependent, transitively', () => {
    const v = run(['packages/core/src/Agent.js']);
    expect(v.suites).toEqual(expect.arrayContaining(['core', 'item-store', 'basis', 'basis serial 1/2', 'basis serial 2/2', 'basis-mobile']));
    expect(v.suites).not.toContain('qr');
    expect(v.suites).not.toContain('pinboard');
    expect(v.pod).toBe(true);
    expect(v.browser).toBe(true);
  });

  it('a file only a test reaches relatively selects the suite of that test; another file of that app does not', () => {
    expect(run(['apps/pinboard/src/lib/contactCard.js']).suites).toEqual(expect.arrayContaining(['pinboard', 'basis']));
    expect(run(['apps/pinboard/src/other.js']).suites).toEqual(['pinboard']);
  });

  it('an import named in a comment is not an edge', () => {
    const g = packageGraph({
      pkgs: new Map([['@onderling/a', { dir: 'packages/a', deps: [] }], ['@onderling/b', { dir: 'packages/b', deps: [] }]]),
      filesOf: (dir) => (dir === 'packages/a' ? ['packages/a/x.js'] : []),
      read: () => "// we used to import x from '@onderling/b'\n/* import y from '../b/y.js' */\nconst u = 'https://example.test/a';",
    });
    expect([...reach(g, 'packages/a')]).toEqual(['packages/a']);
  });

  it('a workflow, root package.json, a lockfile or scripts/ (without a scripts index) selects everything', () => {
    for (const f of ['.github/workflows/test.yml', 'package.json', 'pnpm-lock.yaml', 'scripts/relink-workspace.mjs', 'deploy/box/updater.sh', 'vitest.workspace.js']) {
      const v = run(['packages/qr/src/a.js', f]);
      expect(v.all, f).toBe(true);
      expect(v.suites, f).toEqual(SUITES.map((s) => s.label));
    }
  });

  it('cannot tell from an empty or a cut file list: everything', () => {
    expect(run([]).all).toBe(true);
    expect(run(Array.from({ length: 3000 }, (_, i) => `packages/qr/f${i}.js`)).all).toBe(true);
  });

  it('prose only runs no suite and no other test job', () => {
    const v = run(['docs/conventions/verification-ladder.md', 'apps/basis/README.md']);
    expect(v).toMatchObject({ all: false, suites: [], pod: false, journeys: false, browser: false });
  });

  const matrixOf = (v) => JSON.parse(outputLines(v)[0].slice('suites='.length));

  it('the output lines carry the matrix list as JSON and say whether the run is light', () => {
    const lines = outputLines(run(['packages/qr/src/a.js']));
    expect(JSON.parse(lines[0].slice('suites='.length))).toEqual([{ label: 'qr', labels: 'qr' }]);
    expect(lines).toContain('light=true');
    expect(outputLines(run(['package.json']))).toContain('light=false');
  });

  it('a full run: the basis suites keep a job each, every other suite runs in ONE job, each suite exactly once', () => {
    const m = matrixOf(run(['package.json']));
    const own = SUITES.filter((s) => s.own).map((s) => s.label);
    const folded = SUITES.filter((s) => !s.own).map((s) => s.label);
    expect(own).toEqual(['basis', 'basis serial 1/2', 'basis serial 2/2']);
    expect(m).toEqual([...own.map((l) => ({ label: l, labels: l, local: true })), { label: `packages (${folded.length})`, labels: folded.join(',') }]);
    const all = m.flatMap((e) => e.labels.split(','));
    expect([...all].sort()).toEqual(SUITES.map((s) => s.label).sort());
  });

  it('a light run folds only the small suites it reaches; one alone keeps its own name; none folds to nothing', () => {
    const two = { all: false, suites: ['core', 'qr'], pod: false, journeys: false, browser: false };
    expect(matrixOf(two)).toEqual([{ label: 'packages (2)', labels: 'core,qr' }]);
    expect(matrixOf({ ...two, suites: ['basis', 'qr'] })).toEqual([{ label: 'basis', labels: 'basis', local: true }, { label: 'qr', labels: 'qr' }]);
    expect(matrixOf({ ...two, suites: [] })).toEqual([]);
  });

  it('no label holds the comma the folded list is joined with', () => {
    for (const s of SUITES) expect(s.label.includes(','), s.label).toBe(false);
  });

  it('the three basis jobs, and only they, are marked for the local runner (test.yml reads matrix.suite.local)', () => {
    const local = SUITES.filter((s) => s.local === true).map((s) => s.label);
    expect(local).toEqual(['basis', 'basis serial 1/2', 'basis serial 2/2']);
    for (const s of SUITES) if (!local.includes(s.label)) expect(s.local, s.label).toBeUndefined();
    const lines = outputLines(run(['package.json']));
    expect(JSON.parse(lines[0].slice('suites='.length)).filter((s) => s.local).map((s) => s.label)).toEqual(local);
    for (const s of SUITES) if (s.local) expect(s.own, `${s.label}: a local suite must be own, the folded job is never local`).toBe(true);
  });

  it('the op weights and the trust ceiling are in a suite: a change to one of their tests runs it', () => {
    const real = packageGraph();
    for (const [file, label] of [['packages/app-manifest/test/opWeight.test.js', 'app-manifest'], ['packages/agent-registry/test/plusCeiling.test.js', 'agent-registry']]) {
      expect(readFileSync(path.join(ROOT, file), 'utf8'), file).toContain('expect(');
      expect(affected([file], real, { podDirs: [] }).suites, file).toContain(label);
    }
  });

  it('a package with tests is in a suite, or named here as one CI does not run; the list only shrinks', () => {
    const inASuite = new Set(SUITES.map((s) => s.dir));
    const tested = ['apps', 'packages'].flatMap((top) => readdirSync(path.join(ROOT, top)).map((d) => `${top}/${d}`)).filter((dir) => {
      try { return !!JSON.parse(readFileSync(path.join(ROOT, dir, 'package.json'), 'utf8')).scripts?.test; } catch { return false; }
    });
    expect(tested.filter((dir) => !inASuite.has(dir)).sort()).toEqual([...NOT_RUN_BY_CI].sort());
  });

  it('on the real tree: core reaches nothing above it, and basis reaches core', () => {
    const real = packageGraph();
    expect(reach(real, 'apps/basis').has('packages/core')).toBe(true);
    expect(reach(real, 'packages/core').has('apps/basis')).toBe(false);
    for (const s of SUITES) expect(real.deps.has(s.dir), s.dir).toBe(true);
  });
});

// a small scripts/ tree: a guard with its data file and self-test; a helper a guard and the qr suite import; a script a
// CI job other than `checks` runs; one only a root npm script that CI never calls names; one nothing names at all
const workflow = [
  'name: tests', 'on: [pull_request]', 'jobs:',
  '  checks:', '    steps:', '      - run: npm run guards', '      - run: npm run lint:docs',
  '  same-bytes:', '    steps:', '      - run: node scripts/ci-affected.mjs "$F"', '      - run: npm run ci:pick',
].join('\n');
const tree = {
  '.github/workflows/test.yml': workflow,
  'package.json': JSON.stringify({ scripts: { guards: 'node scripts/guards.mjs', 'lint:docs': 'node scripts/lint-doc-refs.mjs', 'ci:pick': 'node scripts/pick.mjs', health: 'node scripts/health.mjs' } }),
  'scripts/guards.mjs': "import { readdirSync } from 'node:fs';\nconst all = readdirSync('scripts');",
  'scripts/guard-index.mjs': "const AGG = 'scripts/guards.mjs';",
  'scripts/lint-x.mjs': "import { readFileSync } from 'node:fs';\nconst base = JSON.parse(readFileSync('scripts/x-baseline.json'));",
  'scripts/lint-x.test.mjs': "import './lint-x.mjs';",
  'scripts/x-baseline.json': '[]',
  'scripts/lint-doc-refs.mjs': '',
  'scripts/seams.mjs': 'export const code = [];',
  'scripts/lint-seams.mjs': "import { code } from './seams.mjs';",
  'scripts/ci-affected.mjs': "const AGG = 'scripts/guards.mjs';",
  'scripts/pick.mjs': '',
  'scripts/health.mjs': '',
  'scripts/orphan.sh': '',
  'packages/qr/test/seams.test.js': "// also see scripts/health.mjs\nimport { code } from '../../../scripts/seams.mjs';",
};
const scripts = scriptsIndex({ tracked: Object.keys(tree), read: (f) => tree[f] });
const withScripts = (changed) => affected(changed, graph, { podDirs: ['packages/core'], scripts });

describe('ci-affected: a changed script', () => {
  it('reads the jobs of a workflow by name', () => {
    expect(Object.keys(workflowJobs(workflow))).toEqual(['checks', 'same-bytes']);
  });

  it('a guard, its data file, its self-test or the guards aggregate selects nothing beyond checks', () => {
    for (const f of ['scripts/lint-x.mjs', 'scripts/x-baseline.json', 'scripts/lint-x.test.mjs', 'scripts/guards.mjs']) {
      expect(withScripts([f]), f).toMatchObject({ all: false, suites: [], pod: false, journeys: false, browser: false });
    }
  });

  it('a script a suite imports selects that suite, beside the guard that reads it', () => {
    expect(scriptReach(scripts, 'scripts/seams.mjs')).toEqual({ files: ['packages/qr/test/seams.test.js'] });
    expect(withScripts(['scripts/seams.mjs'])).toMatchObject({ all: false, suites: ['qr'] });
  });

  it('a name in a comment is not a consumer; a root npm script CI never calls is not one either', () => {
    expect(scriptReach(scripts, 'scripts/health.mjs')).toEqual({ files: [] });
  });

  it('a script another job runs, by path or through an npm script, selects everything', () => {
    for (const f of ['scripts/ci-affected.mjs', 'scripts/pick.mjs']) expect(withScripts([f]).all, f).toBe(true);
  });

  it('a script nothing runs is unclassified: everything (fail open)', () => {
    expect(withScripts(['scripts/orphan.sh']).all).toBe(true);
  });

  it('the workflow, root package.json and a lockfile still select everything beside a guard-only script', () => {
    for (const f of ['.github/workflows/test.yml', 'package.json', 'pnpm-lock.yaml']) expect(withScripts(['scripts/lint-x.mjs', f]).all, f).toBe(true);
  });

  it('on the real tree: a guard selects nothing beyond checks; the classifier and the release check run everything', () => {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\0').filter(Boolean);
    const real = scriptsIndex({ tracked, read: (f) => readFileSync(path.join(root, f), 'utf8') });
    expect(scriptReach(real, 'scripts/lint-codenames.mjs')).toEqual({ files: [] });
    expect(scriptReach(real, 'scripts/ci-affected.mjs').everything).toBeTruthy();
    expect(scriptReach(real, 'scripts/release-check.mjs').everything).toBeTruthy();
  }, 30_000);
});
