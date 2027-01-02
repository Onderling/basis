/**
 * THE RETIRE IN TWO ACTS (core/agent/retireFindEpoch.js, core/agent/retireHandOver.js). The first act signs nothing
 * where the epoch is not known and says so; the second keeps its order: what the retired devices opened is kept, the
 * group key rotated past them, their records tombstoned, a second persona's other devices tombstoned before its person
 * key rotates, every person key rotated, and only then their addresses revoked. The whole ceremony is walked by replaceDevice.test.js and the
 * relay tests; this pins the seam between the two acts.
 */
import { describe, it, expect } from 'vitest';
import { createRetireFindEpoch } from '../src/core/agent/retireFindEpoch.js';
import { createRetireHandOver } from '../src/core/agent/retireHandOver.js';

const seedOf = (label) => { const s = new Uint8Array(32); for (let i = 0; i < label.length; i += 1) s[i % 32] ^= label.charCodeAt(i); return s; };
const root = { deriveAgentSeed: seedOf };
const proven = () => ({ ok: true, root });

const find = (over = {}) => createRetireFindEpoch({
  verifyOwnerPhrase: proven, personas: new Map([['default', {}]]), registryOf: async () => undefined, myDeviceId: () => 'this-phone',
  selfCircleMemberships: async () => ({ c1: {} }), tombstoneDevices: async ({ deviceIds }) => Object.fromEntries(deviceIds.map((d) => [d, 'minted'])),
  restoreAnswers: { historyRefusal: async () => null, heldAnswer: async (circles, o) => ({ ok: false, held: circles, tombstoned: o.tombstoned }) },
  membersEpoch: { seekMembersEpoch: async () => {}, standWhereRowsProve: async () => [] },
  ...over,
});

describe('the retire, first act: find the epoch', () => {
  it('a phrase that does not prove is the answer, and nothing else runs', async () => {
    let read = 0;
    const r = await find({ verifyOwnerPhrase: () => ({ ok: false, outcome: 'wrong-phrase' }), selfCircleMemberships: async () => { read += 1; return {}; } })({ mnemonic: 'x' });
    expect(r).toEqual({ answer: { ok: false, outcome: 'wrong-phrase', error: 'wrong-phrase' } });
    expect(read).toBe(0);
  });

  it('a circle where no epoch is proven: it signs nothing, and the records are tombstoned', async () => {
    const r = await find({ membersEpoch: { seekMembersEpoch: async () => {}, standWhereRowsProve: async () => ['c1'] } })({});
    expect(r.answer.held).toEqual(['c1']);
    expect(Object.keys(r.answer.tombstoned)).toHaveLength(1);   // the first device, by derivation
    expect(r.found).toBeUndefined();
  });

  it('found: the first device is retired by derivation, the circles named by the screen are added', async () => {
    const r = await find()({ circleIds: ['c2', 'c1'] });
    expect(r.found.circles).toEqual(['c1', 'c2']);
    expect(r.found.retired.map((x) => x.deviceId)).toEqual([r.found.firstId]);
  });

  it('an error on the way is handed back, not thrown', async () => {
    const r = await find({ restoreAnswers: { historyRefusal: async () => { throw new Error('boom'); } } })({});
    expect(r.failed?.message).toBe('boom');
  });
});

describe('the retire, second act: move and hand over', () => {
  it('keeps its order, and tombstones a second persona\'s others before its person key', async () => {
    const steps = [];
    const handOver = createRetireHandOver({
      personas: new Map([['default', { circleRoot: true }], ['work', {}]]), primaryId: 'default', pidOf: (c) => (c === 'w1' ? 'work' : 'default'),
      pointOf: (pid) => ({ claim: async () => { steps.push(`claim:${pid}`); } }),
      callSkill: async () => ({ circles: ['w1'] }),
      retireAddresses: async ({ circleIds }) => { steps.push('revoke'); return circleIds; },
      tombstoneDevices: async () => { steps.push('tombstone'); return {}; },
      rotatePersonKey: async ({ pid, circleIds }) => { steps.push(`person-key:${pid}:${circleIds.join(',')}`); return 2; },
      rekeyPersona: async ({ pid }) => { steps.push(`rekey:${pid}`); return { ok: true }; },
      restoreAnswers: { markRetirePending: async () => { steps.push('done'); }, retireAgainIfUsed: async () => {} },
      keepOpened: async () => { steps.push('keep'); return 3; },
      rotatePast: async () => { steps.push('rotate'); return [{ circleId: 'c1' }]; },
      tombstoneOthersOf: async (pid) => { steps.push(`others:${pid}`); },
    });
    const r = await handOver({ root, profileSeed: seedOf('p'), retired: [{ deviceId: 'old', seed: seedOf('old') }], firstId: 'first-x', circles: ['c1'], sought: { behind: new Map(), silent: new Map() } });
    // every person key rotates BEFORE any retirement (each names the version its ceremony ended at), and after the tombstones
    expect(steps).toEqual(['keep', 'rotate', 'tombstone', 'claim:default', 'person-key:default:c1', 'others:work', 'claim:work', 'person-key:work:w1', 'revoke', 'rekey:default', 'done']);
    expect(r).toMatchObject({ ok: true, outcome: 'ok', historyKeys: 3, retiredDevices: ['old'], firstDeviceRetired: false, personKeyVersion: 2, personaKeyVersions: { work: 2 }, rekey: { ok: true } });
  });
});
