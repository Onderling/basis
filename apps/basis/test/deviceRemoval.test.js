/**
 * THE REMOVAL OF ONE DEVICE, in its own module (core/agent/deviceRemoval.js). The whole ceremony is walked by
 * replaceDevice.test.js, deviceTombstones.test.js and the relay tests; this pins the seam: what it refuses before
 * anything is signed, and that the person key rotates BEFORE the lost device's addresses are retired (a survivor
 * admits the hand-over only from a sibling address it still holds: found 2026-09-16).
 */
import { describe, it, expect } from 'vitest';
import { createDeviceRemoval } from '../src/core/agent/deviceRemoval.js';

const seedOf = (label) => { const s = new Uint8Array(32); for (let i = 0; i < label.length; i += 1) s[i % 32] ^= label.charCodeAt(i); return s; };
const root = { deriveAgentSeed: seedOf };

const removal = (steps, over = {}) => createDeviceRemoval({
  verifyOwnerPhrase: () => { steps.push('phrase'); return { ok: true, root }; },
  personas: new Map([['default', {}]]), primaryId: 'default', registry: () => null,
  selfCircleMemberships: async () => ({ c1: {} }), getOwnStore: async () => ({ list: async () => [] }),
  restoreAnswers: { historyRefusal: async () => null },
  retireAddresses: async ({ circleIds }) => { steps.push('retire'); return circleIds; },
  rotatePersonKey: async () => { steps.push('person-key'); return 2; },
  rekeyPersona: async () => { steps.push('rekey'); return { ok: true }; },
  takePointFrom: async () => { steps.push('point'); },
  personKeysOwed: async () => new Set(), setPersonKeyOwed: async () => {},
  selfEnrol: { run: async () => ({ migrated: false, introduced: [], retired: [] }) },
  tellOwnedNodesRevoked: async () => 0, tellLinkedBotsRevoked: async () => 0,
  ...over,
});

describe('the removal of one device', () => {
  it('no device named: refused before the phrase is read', async () => {
    const steps = [];
    expect(await removal(steps)({ mnemonic: 'x' })).toEqual({ ok: false, outcome: 'error', error: 'deviceId-required' });
    expect(steps).toEqual([]);
  });

  it('a history still held: the refusal is the answer, nothing is signed', async () => {
    const steps = [];
    const held = { ok: false, outcome: 'history-loading', held: 1 };
    expect(await removal(steps, { restoreAnswers: { historyRefusal: async () => held } })({ deviceId: 'lost', mnemonic: 'x' })).toBe(held);
    expect(steps).toEqual(['phrase']);
  });

  it('the point moves and the person key rotates before the lost device\'s addresses are retired', async () => {
    const steps = [];
    const r = await removal(steps)({ deviceId: 'lost', mnemonic: 'x' });
    expect(steps).toEqual(['phrase', 'point', 'person-key', 'retire', 'rekey']);
    expect(r).toMatchObject({ ok: true, deviceId: 'lost', known: false, revokedIn: ['c1'], revokedUnder: { default: 'lost' }, personKeyVersion: 2, rekey: { ok: true } });
  });
});
