#!/usr/bin/env node
/**
 * local-runner-ok — may this CI run send the marked suite jobs to the self-hosted `onderling-local` runner?
 *
 * Why: the free organisation runs 20 GitHub jobs at once and one CI run is ~30 jobs; on 2026-12-25 the merge queue
 * waited two hours for runners. The longest suite jobs (`local: true` in ci-affected.mjs's SUITES) can run on a
 * machine of the project instead. But a job sent to a runner that is not there waits, and a stalled merge queue is
 * the very thing this is meant to end. So the answer is yes only while the machine says it is there.
 *
 * Yes only when ALL hold, otherwise no (and no is today's behaviour: every job on GitHub's runners):
 *   • the event is merge_group or push. The repository is PUBLIC: a pull request (a fork's included) never reaches it;
 *   • the repository variable LOCAL_RUNNER is exactly 'on' (the off switch: `gh variable set LOCAL_RUNNER --body off`);
 *   • the repository variable LOCAL_RUNNER_SEEN, the heartbeat, is epoch seconds (digits only) less than MAX_AGE_S
 *     from now. The runner loop writes it every 5 minutes while one of its runners is online and the machine has
 *     memory to spare, and writes 0 when stopped. Machine off, loop dead: the heartbeat goes stale, the jobs go back.
 *
 *   EVENT=… LOCAL_RUNNER=… LOCAL_RUNNER_SEEN=… node scripts/local-runner-ok.mjs   prints `local_ok=true|false`
 *   (a GITHUB_OUTPUT line) and the reason on stderr. The vars come in through env, never interpolated into a script.
 */
import { fileURLToPath } from 'node:url';

/** Three missed 5-minute heartbeats. */
export const MAX_AGE_S = 900;
const EVENTS = new Set(['merge_group', 'push']);

/** @returns {{ ok: boolean, why: string }} */
export function localRunnerOk({ event, flag, seen, now }) {
  if (!EVENTS.has(event)) return { ok: false, why: `event ${event || '(none)'}: only merge_group and push may use it` };
  if (flag !== 'on') return { ok: false, why: `LOCAL_RUNNER is ${JSON.stringify(flag ?? '')}, not 'on'` };
  if (!/^\d+$/.test(String(seen ?? ''))) return { ok: false, why: `LOCAL_RUNNER_SEEN ${JSON.stringify(seen ?? '')} is not epoch seconds` };
  const age = now - Number(seen);
  if (Math.abs(age) >= MAX_AGE_S) return { ok: false, why: `heartbeat ${age} s old (stopped, off or stale; the limit is ${MAX_AGE_S})` };
  return { ok: true, why: `heartbeat ${age} s old` };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const v = localRunnerOk({
    event: process.env.EVENT, flag: process.env.LOCAL_RUNNER, seen: process.env.LOCAL_RUNNER_SEEN,
    now: Math.floor(Date.now() / 1000),
  });
  process.stdout.write(`local_ok=${v.ok}\n`);
  process.stderr.write(`local runner: ${v.ok ? 'yes' : 'no'}: ${v.why}\n`);
}
