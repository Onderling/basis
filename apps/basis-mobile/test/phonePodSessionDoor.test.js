/**
 * The pod session's door (`podSessionReady`) opens when BOTH the bundle is up AND the pod writer is ready, whichever
 * comes second. Found on a phone: the session restore finished before the bundle booted, the one call site asked a
 * bundle that was not there yet, and no pod mirror attached for the whole start. App.js calls the door at both
 * moments; the op is idempotent, so the second call is harmless.
 */
import { describe, it, expect } from 'vitest';
import { openPodSessionDoor } from '../src/core/phonePodSession.js';

function fakeBundle() {
  const calls = [];
  return { calls, callSkill: async (app, op, args) => { calls.push([app, op, args]); return [{ data: { ok: true } }]; } };
}

describe('openPodSessionDoor', () => {
  it('writer ready before the bundle: nothing yet, then the bundle comes up and the door opens', async () => {
    const writer = { podRoot: 'https://pod.test/' };
    expect(await openPodSessionDoor({ bundle: null, writer })).toBe(false);
    const b = fakeBundle();
    expect(await openPodSessionDoor({ bundle: b, writer })).toBe(true);
    expect(b.calls).toEqual([['household', 'podSessionReady', {}]]);
  });

  it('bundle up, no writer (signed out or the sign-in expired): the door stays shut', async () => {
    const b = fakeBundle();
    expect(await openPodSessionDoor({ bundle: b, writer: null })).toBe(false);
    expect(b.calls).toEqual([]);
  });

  it('a door that throws does not throw out of the caller', async () => {
    const b = { callSkill: async () => { throw new Error('boom'); } };
    expect(await openPodSessionDoor({ bundle: b, writer: {} })).toBe(false);
  });
});
