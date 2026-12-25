import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { localRunnerOk, MAX_AGE_S } from './local-runner-ok.mjs';
import { workflowJobs } from './ci-affected.mjs';

const NOW = 1_800_000_000;
const ok = (o = {}) => localRunnerOk({ event: 'merge_group', flag: 'on', seen: String(NOW - 60), now: NOW, ...o });

describe('local-runner-ok: the self-hosted runner only for queue and push runs, only while its heartbeat is fresh', () => {
  it('a fresh heartbeat in the merge queue and on push: yes', () => {
    expect(ok().ok).toBe(true);
    expect(ok({ event: 'push' }).ok).toBe(true);
  });

  it('a pull request or a manual run never reaches it (the repository is public)', () => {
    for (const event of ['pull_request', 'pull_request_target', 'workflow_dispatch', 'schedule', '']) expect(ok({ event }).ok, event).toBe(false);
  });

  it('LOCAL_RUNNER anything but on: no', () => {
    for (const flag of ['off', '', 'ON', 'true', undefined]) expect(ok({ flag }).ok, String(flag)).toBe(false);
  });

  it('a stale heartbeat (machine off), 0 (stopped), or not digits: no', () => {
    expect(ok({ seen: String(NOW - MAX_AGE_S) }).ok).toBe(false);
    expect(ok({ seen: String(NOW - MAX_AGE_S + 1) }).ok).toBe(true);
    for (const seen of ['0', '', undefined, 'abc', '-5', '1.5e9', ' 1800000000', `${NOW}x`]) expect(ok({ seen }).ok, String(seen)).toBe(false);
  });

  it('a heartbeat from the future (a clock skew) is still fresh only within the window', () => {
    expect(ok({ seen: String(NOW + 60) }).ok).toBe(true);
    expect(ok({ seen: String(NOW + MAX_AGE_S) }).ok).toBe(false);
  });

  it('test.yml: same-bytes runs it with the vars through env, and the suites runs-on reads only its output', () => {
    const jobs = workflowJobs(readFileSync(new URL('../.github/workflows/test.yml', import.meta.url), 'utf8'));
    expect(jobs['same-bytes']).toMatch(/node scripts\/local-runner-ok\.mjs >> "\$GITHUB_OUTPUT"/);
    expect(jobs['same-bytes']).toMatch(/LOCAL_RUNNER: \$\{\{ vars\.LOCAL_RUNNER \}\}/);
    expect(jobs['same-bytes']).toMatch(/LOCAL_RUNNER_SEEN: \$\{\{ vars\.LOCAL_RUNNER_SEEN \}\}/);
    expect(jobs.suites).toContain("runs-on: ${{ (matrix.suite.local && needs.same-bytes.outputs.local_ok == 'true') && 'onderling-local' || 'ubuntu-latest' }}");
    // no other job may name the label: only the three marked suites go there
    for (const [name, text] of Object.entries(jobs)) if (name !== 'suites') expect(text, name).not.toMatch(/runs-on:.*onderling-local/);
  });
});
