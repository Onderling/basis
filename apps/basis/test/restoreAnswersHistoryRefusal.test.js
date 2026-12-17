/**
 * THE ONE HISTORY REFUSAL both ceremonies run (core/agent/restoreAnswers.js `historyRefusal`): a device restored from the
 * phrase signs no revoke or rotation in a circle whose history has not answered. The removal and the retire wait the
 * same way and refuse in the same words; the retire also names the circles, offers the ones the person may say they
 * were alone in, runs its `before` (the registry tombstones) once when anything is held, and stays pending on Today.
 */
import { describe, it, expect } from 'vitest';
import { createRestoreAnswers } from '../src/core/agent/restoreAnswers.js';
import { HISTORY_LOADING } from '../src/v2/restoreHold.js';

const vault = () => { const m = new Map(); return { get: async (k) => m.get(k) ?? null, set: async (k, v) => { m.set(k, v); } }; };
const answers = (restored) => createRestoreAnswers({
  vault: vault(), restoredAt: async () => (restored ? '2026-12-17T10:00:00Z' : null), addedBeside: false,
  memberships: async () => ({ c1: {} }), siblingRowsOf: async () => [{ address: 'lost-phone' }], membersOf: async () => [],
  ownRefOf: () => 'me', selfRefOf: () => 'me', askerId: 'ask-1', ownAddressUsedElsewhere: async () => false,
  hydrateAgain: () => {}, seek: async () => false, waitMs: 30,
  signedLanes: () => ['circle-membership', 'circle-key'],
  hasConnectionPoint: () => false,
  circleNames: async () => ({ c1: 'Thuis' }),
  aloneOffer: async () => ['c1'],
});

describe('the one history refusal', () => {
  it('a device not restored may sign: nothing is held, `before` never runs', async () => {
    const a = await answers(false);
    let ran = 0;
    expect(await a.historyRefusal(['c1'], { root: null, before: async () => { ran += 1; } })).toBe(null);
    expect(ran).toBe(0);
  });

  it('the removal: held and unanswered, it signs nothing and says how many circles', async () => {
    const a = await answers(true);
    expect(await a.historyRefusal(['c1'], { root: null })).toEqual({ ok: false, outcome: HISTORY_LOADING, error: HISTORY_LOADING, held: 1, noConnectionPoint: true });
    expect(a.retirePending()).toBe(true);   // due from the restore on, not set by the removal
  });

  it('the retire: runs `before` once, names the circles, offers the alone ones, stays pending', async () => {
    const a = await answers(true);
    let ran = 0;
    const r = await a.historyRefusal(['c1'], { root: null, retire: true, before: async () => { ran += 1; return { 'dev-2': 'live' }; } });
    expect(ran).toBe(1);
    expect(r).toMatchObject({ ok: false, outcome: HISTORY_LOADING, noConnectionPoint: true });
    expect(JSON.stringify(r)).toContain('Thuis');
    expect(JSON.stringify(r)).toContain('dev-2');
    expect(a.retirePending()).toBe(true);
  });
});
