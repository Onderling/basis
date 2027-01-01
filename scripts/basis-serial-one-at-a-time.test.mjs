// The boot-serial project (apps/basis/vitest.config.js) runs ONE test file at a time in CI, and no other project is
// made serial by that. Found 2027-01-01: the project said `fileParallelism: false`, but vitest 3.2.4 reads
// that option from the ROOT config only, so the "basis serial" jobs ran three relay files at once on GitHub's 4-CPU
// runner (job 164581074965: three at once for 915 of 1,573 s), the load the relay-flake family goes red under.
//
// The check asks vitest itself: each CI job's arguments (scripts/ci-affected.mjs SUITES) go through vitest's own CLI
// parser and config resolution, then through the rule its forks pool applies (createForksPool in
// apps/basis/node_modules/vitest/dist/chunks/coverage.*.js): one file at a time when the ROOT config has
// `fileParallelism: false` or `poolOptions.forks.singleFork`, else up to `maxWorkers` files.
import { describe, it, expect } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SUITES } from './ci-affected.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASIS = path.join(ROOT, 'apps/basis');
// apps/basis's own vitest (the one its jobs run), never a root one: the root has none
const vitestNode = () => import(pathToFileURL(path.join(BASIS, 'node_modules/vitest/dist/node.js')).href);

/** How many files vitest's forks pool runs at once for this resolved root config (the pool's own rule). */
export function filesAtOnce(config) {
  if (config.pool !== 'forks') return `pool ${config.pool}: not the forks pool this check knows`;
  const forks = config.poolOptions?.forks ?? {};
  if (forks.singleFork || !config.fileParallelism) return 1;
  // the pool's default when nothing is set: every CPU but one (4 on GitHub's runner gives 3 files at once)
  return forks.maxForks ?? config.maxWorkers ?? Math.max((os.availableParallelism?.() ?? os.cpus().length) - 1, 1);
}

/** The resolved root config a SUITES entry's job runs with (`npm test --prefix apps/basis -- <args>`). */
async function resolvedFor(suite) {
  const { parseCLI, resolveConfig } = await vitestNode();
  const args = suite.args.replace(/^--\s*/, '');
  const { options } = parseCLI(`vitest run ${args}`);
  const { vitestConfig } = await resolveConfig({ ...options, root: BASIS, watch: false, run: true });
  return vitestConfig;
}

const basisJobs = SUITES.filter((s) => s.dir === 'apps/basis');
const serialJobs = basisJobs.filter((s) => /--project[ =]boot-serial\b/.test(s.args));

describe('the boot-serial project runs one file at a time in CI', () => {
  it('there are serial jobs, and each names the boot-serial project only', () => {
    expect(serialJobs.length).toBeGreaterThan(0);
    for (const s of serialJobs) expect([...s.args.matchAll(/--project[ =](\S+)/g)].map((m) => m[1])).toEqual(['boot-serial']);
  });

  it('the serial shards are 1..N of one N, each label naming its own shard', () => {
    const shards = serialJobs.map((s) => /--shard=(\d+)\/(\d+)/.exec(s.args)?.slice(1).map(Number));
    expect(shards.every(Boolean)).toBe(true);
    const n = shards[0][1];
    expect(shards.map(([i, of]) => `${i}/${of}`)).toEqual(Array.from({ length: n }, (_, k) => `${k + 1}/${n}`));
    for (const s of serialJobs) expect(s.label).toBe(`basis serial ${/--shard=(\S+)/.exec(s.args)[1]}`);
  });

  it.each(serialJobs.map((s) => [s.label, s]))('%s: vitest runs one file at a time', async (_label, s) => {
    expect(filesAtOnce(await resolvedFor(s))).toBe(1);
  });

  it('the parallel basis job stays parallel', async () => {
    const parallel = basisJobs.filter((s) => !serialJobs.includes(s));
    expect(parallel.length).toBeGreaterThan(0);
    for (const s of parallel) expect((await resolvedFor(s)).fileParallelism).toBe(true);
  });

  it('the boot-serial project claims no per-project fileParallelism (vitest 3.2.4 never reads one there)', async () => {
    const { default: config } = await import(pathToFileURL(path.join(BASIS, 'vitest.config.js')).href);
    const serial = config.test.projects.find((p) => p.test.name === 'boot-serial');
    expect(serial.test).not.toHaveProperty('fileParallelism');
  });
});
