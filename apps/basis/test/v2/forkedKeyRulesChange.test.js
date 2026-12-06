/**
 * A RULES CHANGE SIGNED BY A FORKED KEY AFTER ITS FORK DOES NOT COUNT; one it signed before the fork does, and so does
 * one signed by the person's next address. The rules lane reads the forks of both lanes through its rail (`forkView`)
 * and judges each change by its causal place (forkedKeyActs.js). The person is an admin on the roster throughout.
 */
import { describe, it, expect } from 'vitest';
import { applyRulesUpdates } from '../../src/v2/rulesUpdateLane.js';

const CIRCLE = 'c-fork';
const OLD = 'key-anna-old';
const NEW = 'key-anna-new';
// anna's membership chain on her old key: m0 → m1, then two siblings off m1 (the fork)
const m0 = { hash: 'm0', parentHash: null, deps: [], authorKey: OLD, author: 'anna', kind: 'join' };
const m1 = { hash: 'm1', parentHash: 'm0', deps: ['r-before'], authorKey: OLD, author: 'anna', kind: 'member-props' };
const s1 = { hash: 's1', parentHash: 'm1', deps: [], authorKey: OLD, author: 'anna', kind: 'member-props' };
const s2 = { hash: 's2', parentHash: 'm1', deps: [], authorKey: OLD, author: 'anna', kind: 'address-revoke' };
const rules = (hash, authorKey, version, deps = []) => ({
  hash, parentHash: null, deps, authorKey, author: 'anna', kind: 'rules-update',
  payload: { rules: { name: `v${version}` }, version },
});

function laneOver(updates) {
  const governance = updates;
  const membership = [m0, m1, s1, s2];
  const rail = {
    storedStatements: () => governance.map((b) => ({ body: b })),
    readVerifiedBodies: async () => ({ bodies: governance, forkedKeys: new Map() }),
    forkView: async () => ({ forkedKeys: new Map([[OLD, new Set(['m1'])]]), statements: [...membership, ...governance] }),
  };
  const recorded = [];
  const callSkill = async (app, op, args) => {
    if (op === 'listGroupMembers') return { members: [{ webid: 'anna', role: 'admin' }, { webid: 'bea', role: 'member' }] };
    if (op === 'recordGroupRulesUpdate') { recorded.push(args.version); return { applied: true }; }
    return null;
  };
  return { run: () => applyRulesUpdates({ rail, callSkill, circleId: CIRCLE }), recorded };
}

describe('a forked key\'s rules change', () => {
  it('signed after the fork (not before its parent) does not apply', async () => {
    const { run, recorded } = laneOver([rules('r-after', OLD, 2)]);
    expect((await run()).applied).toBe(false);
    expect(recorded).toEqual([]);
  });

  it('signed before the fork (the fork\'s parent named it) applies', async () => {
    const { run, recorded } = laneOver([rules('r-before', OLD, 2)]);
    expect((await run()).applied).toBe(true);
    expect(recorded).toEqual([2]);
  });

  it('signed by the person\'s next address (the retire admitted it) applies: that is what lifts it', async () => {
    const { run, recorded } = laneOver([rules('r-new', NEW, 3)]);
    expect((await run()).applied).toBe(true);
    expect(recorded).toEqual([3]);
  });
});
