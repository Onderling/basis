/**
 * Self-tests for ci-affected: a change in one leaf package selects its suite and the suites of what depends on it, and
 * nothing else; a change the graph cannot judge (a workflow, root package.json, scripts/) selects everything. The real
 * tree is read once too, so the graph cannot go blind silently.
 */
import { describe, it, expect } from 'vitest';
import { affected, packageGraph, reach, outputLines, SUITES } from './ci-affected.mjs';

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

  it('a workflow, root package.json, a lockfile or scripts/ selects everything', () => {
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

  it('the output lines carry the matrix list as JSON and say whether the run is light', () => {
    const lines = outputLines(run(['packages/qr/src/a.js']));
    expect(JSON.parse(lines[0].slice('suites='.length))).toEqual([SUITES.find((s) => s.label === 'qr')]);
    expect(lines).toContain('light=true');
    expect(outputLines(run(['package.json']))).toContain('light=false');
  });

  it('on the real tree: core reaches nothing above it, and basis reaches core', () => {
    const real = packageGraph();
    expect(reach(real, 'apps/basis').has('packages/core')).toBe(true);
    expect(reach(real, 'packages/core').has('apps/basis')).toBe(false);
    for (const s of SUITES) expect(real.deps.has(s.dir), s.dir).toBe(true);
  });
});
