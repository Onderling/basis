/**
 * Self-test for the journeys-reach-users guard (a guard whose test is red is not a guard —
 * guards.mjs runs `vitest run scripts/`).
 *
 * The three conditions are driven against the PURE comparison with made-up inputs, not against the
 * tree. The first version of this file spawned the guard and asserted it failed — which only worked
 * while the tree still contained an unreached op, so the moment the last one was closed the test
 * proving "unreached ops fail" could no longer fail, and went red. A rule you can only test while it
 * is being broken is not much of a rule.
 */
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findUnreached, opsIn, reachedIn, attachedOpsIn } from './journeys-reach-users.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GUARD = path.join(HERE, 'lint-journeys-reach-users.mjs');
const BASELINE = path.join(HERE, 'journeys-reach-users-baseline.json');
const run = (baseline = null) => spawnSync(process.execPath, [GUARD], {
  encoding: 'utf8',
  env: baseline ? { ...process.env, JOURNEYS_BASELINE: baseline } : process.env,
});

/** Run the guard against a COPY of the real baseline, mutated by `edit`. The repo's file is never touched:
 *  this test used to write it and restore it in a `finally`, and one interrupted run left it corrupted. */
function withBaselineCopy(edit, fn) {
  const dir = mkdtempSync(path.join(tmpdir(), 'journeys-baseline-'));
  const file = path.join(dir, 'baseline.json');
  try {
    writeFileSync(file, JSON.stringify(edit(JSON.parse(readFileSync(BASELINE, 'utf8')))));
    return fn(file);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const verbs = { setMemberRole: 'update', listRequests: 'list', addItem: 'add', enrollDevice: 'update' };

describe('the comparison — the three conditions, each on its own', () => {
  it('reports a WRITE op a journey drives and nothing reaches — the thing it exists for', () => {
    expect(findUnreached({ journeyOps: ['pinboard:setMemberRole'], reached: [], verbs }))
      .toEqual(['pinboard:setMemberRole']);
  });

  it('says nothing about a READ op — a journey listing things is its eyes, not a feature claim', () => {
    expect(findUnreached({ journeyOps: ['pinboard:listRequests'], reached: [], verbs })).toEqual([]);
  });

  it('says nothing when the op is reached under a DIFFERENT origin', () => {
    // basis re-exposes other apps' ops as its own, so matching the origin too would invent gaps.
    expect(findUnreached({ journeyOps: ['household:addItem'], reached: ['addItem'], verbs })).toEqual([]);
  });

  it('says nothing when production only REGISTERS a handler for it', () => {
    // The receiving half of a two-device handshake is reached by the person on the other device.
    const reached = reachedIn("hostAgent.register('enrollDevice', async () => {});");
    expect([...reached]).toContain('enrollDevice');
    expect(findUnreached({ journeyOps: ['household:enrollDevice'], reached, verbs })).toEqual([]);
  });

  it('says nothing about an op no manifest declares — it cannot judge what it cannot read', () => {
    expect(findUnreached({ journeyOps: ['pinboard:whoKnows'], reached: [], verbs })).toEqual([]);
  });
});

describe('what counts as driving and reaching', () => {
  it('reads the waist through any alias, and the journeys own call() helper', () => {
    const ops = opsIn(
      "await rawCallSkill('pinboard','acknowledgeCaretaker',{});\nawait call(bram,'setMemberRole',{});",
      'pinboard',
    );
    expect([...ops].sort()).toEqual(['pinboard:acknowledgeCaretaker', 'pinboard:setMemberRole']);
  });

  it('ignores comments — prose about a retired op is not a call site', () => {
    expect([...opsIn("// callSkill('pinboard','ghostOp')\n/* skill('pinboard','other') */")]).toEqual([]);
  });
});

describe('the guard on the current tree', () => {
  it('is green, and every carried gap has a real reason', () => {
    const r = run();
    expect(r.stdout + r.stderr).toMatch(/op\(s\) walked by journeys/);
    expect(r.status).toBe(0);

    for (const [op, reason] of Object.entries(JSON.parse(readFileSync(BASELINE, 'utf8')))) {
      // A placeholder is how a baseline turns from a record into a shrug.
      expect(reason, `${op} carries a placeholder reason`).not.toMatch(/REASON NEEDED/);
      expect(reason.length, `${op}'s reason says too little`).toBeGreaterThan(60);
    }
  });

  it('FAILS on a baselined gap that has since been closed — debt must not outlive itself', () => {
    const r = withBaselineCopy(
      (current) => ({ ...current, 'pinboard:leaveGroup': 'reached long ago' }),
      (file) => run(file),
    );
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/now REACHED/);
    expect(r.stderr).toMatch(/pinboard:leaveGroup/);
  });

  it('…and the repo’s own baseline is untouched by that — the test drives a copy', () => {
    const before = readFileSync(BASELINE, 'utf8');
    withBaselineCopy((c) => ({ ...c, 'pinboard:leaveGroup': 'reached long ago' }), (file) => run(file));
    expect(readFileSync(BASELINE, 'utf8')).toBe(before);
    expect(run().status).toBe(0);
  });
});

describe('an op the manifest puts in the "+" menu', () => {
  it('is reached by declaration (an attach surface), with no literal call anywhere; an op without one is not', () => {
    const manifest = { operations: [
      { id: 'addTask', verb: 'create', surfaces: { attach: { label: 'x' } } },
      { id: 'pauseCircle', verb: 'update', surfaces: { slash: {} } },
    ] };
    const reached = new Set(attachedOpsIn(manifest));
    expect(reached.has('addTask')).toBe(true);
    expect(findUnreached({ journeyOps: ['tasks:addTask', 'tasks:pauseCircle'], reached, verbs: { addTask: 'create', pauseCircle: 'update' } })).toEqual(['tasks:pauseCircle']);
  });
});

