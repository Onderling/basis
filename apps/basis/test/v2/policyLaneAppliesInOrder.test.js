/**
 * THE SETTINGS LANE APPLIES ONE AT A TIME PER CIRCLE: every landed governance statement asks the lane to apply, and the
 * shells do not wait for one apply before the next. Two applies that overlap used to finish in any order, and the one
 * that started first (reading the lane before the switch-off landed) could note its older kept changes LAST: the
 * device then judged by version 1 for good, the switch-off held on its log and never kept (seen under load in
 * itemsLaneSwitchesThreeDevice: "B keeps version 2"). A later apply now waits for the one before it.
 */
import { describe, it, expect } from 'vitest';
import { makeCirclePolicyLane, makePolicyHeadStore, POLICY_UPDATE_KIND } from '../../src/v2/policyUpdateLane.js';
import { keptPolicyChangesOf } from '../../src/v2/keptPolicyChanges.js';

const body = (version, policy, hash) => ({ kind: POLICY_UPDATE_KIND, author: 'anna', hash, payload: { policy, version } });
function memIo() { const m = new Map(); return { getItem: async (k) => m.get(k) ?? null, setItem: async (k, v) => { m.set(k, v); } }; }

describe('the settings lane applies in order', () => {
  it('an apply that started before the switch-off landed never notes its older kept changes over the newer ones', async () => {
    const deviceLog = {};
    const stored = [{ body: body(1, { capabilities: {} }, 'h1'), sig: 's' }];
    let release = null;
    const gate = new Promise((r) => { release = r; });
    let calls = 0;
    const rail = {
      deviceLog,
      storedStatements: () => stored,
      // the first read sees the lane as it was, and is slow (a loaded machine); later reads are quick
      readVerifiedBodies: async () => {
        const bodies = stored.map((s) => s.body);
        calls += 1;
        if (calls === 1) await gate;
        return { bodies };
      },
    };
    const lane = makeCirclePolicyLane({
      emitter: () => null, headStore: makePolicyHeadStore(memIo()), readPolicy: async () => ({}), writePolicy: async () => {},
      adminsOf: async () => new Set(['anna']),
    });
    const first = lane.apply('c', rail);
    await new Promise((r) => { setTimeout(r, 0); });
    stored.push({ body: body(2, { capabilities: { 'tasks add task': { enabled: false } } }, 'h2'), sig: 's' });
    const second = lane.apply('c', rail);
    await new Promise((r) => { setTimeout(r, 0); });
    release();
    await Promise.all([first, second]);
    expect((keptPolicyChangesOf(deviceLog, 'c') ?? []).map((b) => b.payload.version)).toEqual([1, 2]);
  });
});
