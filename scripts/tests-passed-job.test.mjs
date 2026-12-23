/**
 * The summary check a branch requires (`tests passed`) must stand for EVERY gate job. A matrix job that `same bytes?`
 * skips never reports its per-suite names, so a branch that requires them by name waits forever on a merge-back
 * (seen on the v0.1.45 merge-back). The summary always runs, and it is only as good as its `needs`: a gate job that
 * can be skipped by `same bytes?` and is not in it would pass unseen. Pin the agreement, not either list.
 *
 * ONE RUN PER PR (2026-12-05): the browser shards run on a pull request into development and `tests passed` requires
 * them there; the merge queue runs the gate without them; the push a queue landing makes skips the gate jobs the queue
 * already ran on that commit (`gated`) and runs the shards. The verdict itself is run below on each of those cases.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const wf = yaml.load(readFileSync(path.join(root, '.github/workflows/test.yml'), 'utf8'));
const jobs = wf.jobs ?? {};
const needsOf = (j) => [].concat(jobs[j]?.needs ?? []);
// the gate: every job behind `same bytes?` that runs on a pull request (the browser shards included since 2026-12-05)
const gate = Object.keys(jobs).filter((j) => needsOf(j).includes('same-bytes') && j !== 'tests-passed'
  && !String(jobs[j].if ?? '').includes("github.event_name != 'pull_request'"));
// the four jobs the merge queue's run already passed on a landing commit
const QUEUE_GATED = ['checks', 'suites', 'pod', 'journeys'];

describe('the summary check stands for every gate job', () => {
  it('exists, always runs, and needs `same bytes?` and every gate job, the browser shards included', () => {
    const t = jobs['tests-passed'];
    expect(t?.name).toBe('tests passed');
    expect(String(t?.if)).toMatch(/always\(\)/);
    expect(needsOf('tests-passed')).toContain('same-bytes');
    expect(gate.length).toBeGreaterThan(2);
    expect(gate).toContain('browser');
    expect(gate.filter((j) => !needsOf('tests-passed').includes(j)), 'gate jobs the summary does not stand for').toEqual([]);
  });
  it('reads each of them, so none can be skipped into a pass', () => {
    const script = JSON.stringify(jobs['tests-passed']?.steps ?? []);
    for (const j of gate) expect(script, `the verdict reads ${j}`).toContain(`needs.${j}.result`);
  });
});

// `development` merges through the merge queue: without the `merge_group` trigger no check ever reports on a queued
// commit and nothing lands; with the browser shards in the queue every merge waits for shards the PR already ran.
describe('the merge queue runs the gate, the PR runs the shards too', () => {
  const on = wf.on ?? wf[true] ?? {};   // YAML 1.1 reads a bare `on:` key as the boolean true
  const browserIf = String(jobs.browser?.if ?? '');
  it('the workflow starts for a queued commit', () => {
    expect(Object.keys(on)).toContain('merge_group');
  });
  it('no gate job leaves the queue out by name; the browser shards run only on a PR into development, a push or by hand', () => {
    for (const j of [...gate, 'same-bytes', 'tests-passed']) expect(String(jobs[j]?.if ?? ''), j).not.toMatch(/merge_group/);
    expect(browserIf).toContain("github.event_name == 'pull_request' && github.base_ref == 'development'");
    expect(browserIf).toContain("github.event_name == 'push'");
    expect(browserIf).toContain("github.event_name == 'workflow_dispatch'");
    expect(browserIf).not.toMatch(/github\.event_name != /);   // a list of where it runs, so a new event runs nothing
  });
  it('a landing push the queue already gated skips the four gate jobs, never the shards', () => {
    expect(JSON.stringify(jobs['same-bytes']?.steps ?? [])).toContain('--event merge_group');
    expect(String(jobs['same-bytes']?.outputs?.gated ?? '')).toContain('steps.gated.outputs.gated');
    for (const j of QUEUE_GATED) expect(String(jobs[j]?.if ?? ''), j).toContain("needs.same-bytes.outputs.gated != 'true'");
    expect(browserIf).not.toContain('gated');
  });
});

// CI RUNS LESS (2026-12-23): a draft runs nothing, its run starts when it is marked ready; a PR whose every changed file
// is on the skip list (scripts/browser-skip.mjs) skips the shards, and only then may `tests passed` read a skip as a pass.
describe('a draft runs nothing; the skip list decides the shards on a PR', () => {
  const on = wf.on ?? wf[true] ?? {};
  it('marking a draft ready starts the run, and every job skips while it is a draft', () => {
    expect(on.pull_request?.types).toEqual(expect.arrayContaining(['opened', 'synchronize', 'reopened', 'ready_for_review']));
    for (const j of Object.keys(jobs)) expect(String(jobs[j].if ?? ''), j).toContain('!github.event.pull_request.draft');
  });
  it('the shards skip only on the skip list\'s verdict, read from a complete file list', () => {
    expect(String(jobs.browser?.if ?? '')).toContain("needs.same-bytes.outputs.browser_skip != 'true'");
    const step = (jobs['same-bytes']?.steps ?? []).find((s) => s.id === 'browser-skip');
    expect(step?.if).toBe("github.event_name == 'pull_request'");
    expect(step?.run).toContain('node scripts/browser-skip.mjs <');   // from a file, never a pipe a failed lookup cut short
  });
});

describe('the verdict, run on each case', () => {
  const script = jobs['tests-passed']?.steps?.[0]?.run ?? '';
  const verdict = ({ gate = 'success', browser, gated = '', skipList = '', event, base = '' }) => spawnSync('bash', ['-c', script], {
    env: {
      PATH: process.env.PATH, SAME_RESULT: 'success', SAME: 'false',
      CHECKS: gate, SUITES: gate, POD: gate, JOURNEYS: gate, DRIFT: 'skipped',
      BROWSER: browser, GATED: gated, BROWSER_SKIP: skipList, EVENT: event, BASE: base,
    },
  }).status;
  const cases = [
    ['a PR into development, all green', { browser: 'success', event: 'pull_request', base: 'development' }, 0],
    ['a PR into development with the shards skipped', { browser: 'skipped', event: 'pull_request', base: 'development' }, 1],
    ['a PR into development, every changed file on the skip list, shards skipped', { browser: 'skipped', skipList: 'true', event: 'pull_request', base: 'development' }, 0],
    ['a PR into development on the skip list whose shards ran red anyway', { browser: 'failure', skipList: 'true', event: 'pull_request', base: 'development' }, 1],
    ['a PR into development with a red shard', { browser: 'failure', event: 'pull_request', base: 'development' }, 1],
    ['the merge queue, gate green, no shards', { browser: 'skipped', event: 'merge_group' }, 0],
    ['a queue-gated landing push, shards green', { gate: 'skipped', browser: 'success', gated: 'true', event: 'push' }, 0],
    ['a queue-gated landing push, a red shard', { gate: 'skipped', browser: 'failure', gated: 'true', event: 'push' }, 1],
    ['a push the queue did not gate, a red gate job', { gate: 'failure', browser: 'success', event: 'push' }, 1],
    ['a push the queue did not gate, the gate skipped', { gate: 'skipped', browser: 'success', event: 'push' }, 1],
    ['a release PR into live', { browser: 'skipped', event: 'pull_request', base: 'live' }, 0],
  ];
  for (const [name, c, want] of cases) {
    it(`${name}: ${want === 0 ? 'passes' : 'refuses'}`, () => { expect(verdict(c)).toBe(want); });
  }
});
