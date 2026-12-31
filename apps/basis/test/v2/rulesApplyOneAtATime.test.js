/**
 * ONE RULES APPLY AT A TIME PER CIRCLE. Every landed governance statement asks for an apply and nobody waits, so two could
 * overlap: the one that read the lane before an address was retired (a forged change still counted) could write its doc
 * after the newer one had put the circle's own rules back, and the forged doc stood again until the next statement
 * (test/forgedRulesGoBack.test.js went red under load this way). The settings lane already runs one at a time
 * (`makeCirclePolicyLane`); this holds the rules lane to the same.
 */
import { describe, it, expect } from 'vitest';
import { applyRulesUpdates } from '../../src/v2/rulesUpdateLane.js';

const CIRCLE = 'c1';
const annas = { kind: 'rules-update', author: 'anna', hash: 'h-anna', payload: { rules: { purpose: 'what Anna set' }, version: 2 } };
const forged = { kind: 'rules-update', author: 'anna', hash: 'h-forged', payload: { rules: { purpose: 'forged' }, version: 3 } };

/** A device's rules head as pinboard's `recordGroupRulesUpdate` keeps it: only higher, or in place of a withdrawn head. */
function device() {
  let head = { version: 2, hash: 'h-anna', purpose: 'what Anna set' };
  const callSkill = async (_app, op, a) => {
    if (op === 'listGroupMembers') return { members: [{ webid: 'anna', role: 'admin' }] };
    if (op !== 'recordGroupRulesUpdate') return {};
    const replacesWithdrawn = a.statement?.body?.hash !== head.hash && (a.insteadOf ?? []).includes(head.hash);
    if (a.version <= head.version && !replacesWithdrawn) return { applied: false };
    head = { version: a.version, hash: a.statement?.body?.hash ?? null, purpose: a.rules.purpose };
    return { applied: true };
  };
  return { callSkill, purpose: () => head.purpose };
}

describe('two rules applies asked one after the other', () => {
  it('the later one, which knows the forged change does not count, has the last word', async () => {
    let retired = false;   // the retirement of the lost device's address, landed between the two asks
    let release;
    const slow = new Promise((r) => { release = r; });
    let reads = 0;
    const rail = {
      storedStatements: () => [annas, forged].map((body) => ({ body, sig: 's' })),
      readVerifiedBodies: async () => {
        const knows = retired;   // what this read sees is what the lane held when it began
        reads += 1;
        if (reads === 1) await slow;   // the first read is slow (a loaded machine)
        return { bodies: knows ? [annas] : [annas, forged] };
      },
      actWithdrawn: async (_c, hash) => retired && hash === forged.hash,
    };
    const d = device();
    const first = applyRulesUpdates({ rail, callSkill: d.callSkill, circleId: CIRCLE });
    await new Promise((r) => setTimeout(r, 0));
    retired = true;
    const second = applyRulesUpdates({ rail, callSkill: d.callSkill, circleId: CIRCLE });
    await new Promise((r) => setTimeout(r, 20));
    release();
    await Promise.all([first, second]);
    expect(d.purpose(), 'the stale apply wrote the forged doc over the newer one').toBe('what Anna set');
  });
});
