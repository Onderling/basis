/**
 * Self-test for the /health report (guards.mjs runs `vitest run scripts/`). Asserts it runs, reports all
 * three tiers, and exits by guard health (0/1, never a crash) — not depending on a green tree, since the
 * pre-existing ledger + dep-boundaries reds are legitimately red.
 */
import { describe, it, expect } from 'vitest';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { surfaceCoverage, shellSizes } from './health.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

// spawnSync's shape ({ status, stdout, stderr }) without blocking the test worker's event loop.
const runNode = (script) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, [script], { stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', (d) => { stdout += d; });
  child.stderr.setEncoding('utf8').on('data', (d) => { stderr += d; });
  child.on('error', reject);
  child.on('close', (status) => resolve({ status, stdout, stderr }));
});

describe('health', () => {
  // health.mjs runs the whole guard suite. Its own bound was 30s and it MEASURES ~30s on this machine,
  // so the test went red the moment anything else ran beside it (a Metro bundle build, 2026-08-29) — a
  // guard whose self-test fails on machine load is a false alarm, not a guard. The bound is now generous
  // enough to mean "hung", not "busy".
  //
  // The child runs ASYNC on purpose. A spawnSync here froze this worker's event loop for the whole aggregate, and
  // vitest's worker reports every test to the main process over an RPC whose reply timer is a fixed 60 s (birpc's
  // DEFAULT_TIMEOUT; vitest passes none and has no option for it). On a loaded machine the aggregate passed 60 s,
  // the frozen loop could not read the reply in time, and the run died with `Timeout calling "onTaskUpdate"` and no
  // failing test. A free event loop answers the RPC while the child runs; the 180 s bound below still means "hung".
  it('runs and reports all three tiers', async () => {
    const r = await runNode(path.join(HERE, 'health.mjs'));
    const out = r.stdout + r.stderr;
    expect(out).toMatch(/GUARDS ·/);
    expect(out).toMatch(/SURFACES ·/);
    expect(out).toMatch(/SHELLS ·/);
    expect([0, 1], 'exit reflects guard health, never a crash').toContain(r.status);
  }, 180_000);   // /health runs every guard — allow for the full aggregate on a loaded machine

  it('shellSizes returns the largest shell files, descending', () => {
    const s = shellSizes(3);
    expect(s.length).toBeGreaterThan(0);
    expect(s[0].lines).toBeGreaterThanOrEqual(s[s.length - 1].lines);
    expect(s[0].file).toMatch(/apps\/basis/);
  });

  it('surfaceCoverage parses the snapshot totals (flags a moved snapshot rather than silently null)', () => {
    const c = surfaceCoverage();
    expect(c).not.toBeNull();
    expect(Number(c.total)).toBeGreaterThan(0);
  });
});
