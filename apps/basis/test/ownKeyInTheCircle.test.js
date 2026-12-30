/**
 * A DEVICE HAS ONE KEY IN THE CIRCLE'S KEY: the one of its own address there. A re-key moves the address first and lets
 * the new key in after it; the app can be closed between any two steps. The owner must still open the key file then:
 * without a pod nobody else can repair it. So the device keeps the pair the file was last seen to list for it.
 */
import { describe, it, expect } from 'vitest';
import { createPseudoPod, createMemoryBackend } from '@onderling/pseudo-pod';
import { PodClient, generateKeypair, makeOpener, rotateKeyEvent } from '@onderling/pod-client';
import { createCirclePodProducer, createCircleControlAgentRouter } from '../src/v2/circlePodProducer.js';
import { storageName } from '../src/v2/storageRegister.js';
import { checkKeyAudience } from '../src/v2/keyAudienceCheck.js';

const vaultOf = () => { const m = new Map(); return { m, get: async (k) => m.get(k) ?? null, set: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); } }; };
const newPod = () => createPseudoPod({ backend: createMemoryBackend(), mode: 'standalone', deviceId: 'd' });
const bea = generateKeypair(); const dan = generateKeypair();
const file = (p) => p.controlAgent.keyStore.read();
const opens = (pair, f) => { try { makeOpener(pair.privateKey)(f.sealed); return true; } catch { return false; } };
const slot = `${storageName('circleControllerKey')}:c1`;

/** One phone: its vault stays over a restart; its pod stays only where the circle has one. */
function phone({ withPod, start = generateKeypair(), vault = vaultOf(), pod = newPod(), lane = [] }) {
  const s = { at: start, vault, lane };
  s.start = (opts = {}) => createCirclePodProducer({
    circleId: 'c1', storagePosture: 'p2', vault, generateKeypair, sealingKeyPair: s.at, sealingKeyPairNow: () => s.at,
    makePodClient: () => new PodClient({ podRoot: 'pseudo-pod://d/', auth: { getAuthHeaders: async () => ({}) }, pseudoPod: withPod ? pod : newPod() }), circleRootUri: 'pseudo-pod://d/circles/c1',
    mayEstablish: () => true, keyEventLog: { append: (e) => { lane.push(e); } }, keyLane: { events: async () => lane, answered: async () => true }, ...opts,
  });
  return s;
}

for (const withPod of [true, false]) describe(`the owner's own key in the circle, ${withPod ? 'with' : 'without'} a pod`, () => {
  it('nothing else of this device is in the key', async () => {
    const s = phone({ withPod }); const p = await s.start({ roster: [{ webId: 'bea', publicKey: bea.publicKey }] });
    expect([...(await file(p)).recipients].sort()).toEqual([s.at.publicKey, bea.publicKey].sort());
    expect(s.vault.m.has(slot)).toBe(false);
  });

  const steps = ['nothing done yet', 'the address moved', 'the address moved twice', 'the new key let in', 'the old key banned'];
  for (const [n, name] of steps.entries()) it(`the app closed in a re-key, ${name}: the owner reads, grants and removes after the start`, async () => {
    const s = phone({ withPod }); const old = s.at;
    let p = await s.start({ roster: [{ webId: 'bea', publicKey: bea.publicKey, role: 'member' }] });
    // a version with history behind it
    await p.controlAgent.addMember({ webId: 'dan', publicKey: dan.publicKey }); await p.controlAgent.removeMember({ webId: 'dan' }); await p.persist();
    const { sealed } = await file(p); const key = makeOpener(old.privateKey)(sealed); const first = makeOpener(old.privateKey)((await file(p)).history[0].sealed);
    if (n >= 1) s.at = generateKeypair();
    if (n === 2) s.at = generateKeypair();
    if (n >= 3) await p.controlAgent.grantRecipient({ publicKey: s.at.publicKey });
    if (n >= 4) await p.controlAgent.revokeRecipient({ publicKey: old.publicKey });
    if (n >= 3) await p.persist();

    p = await s.start();   // the app starts again
    const f = await file(p);
    expect([f, ...f.history].map((v) => makeOpener(s.at.privateKey)(v.sealed)), 'reads every version').toEqual(expect.arrayContaining([key, first]));
    const fresh = generateKeypair();
    expect(await p.controlAgent.grantRecipient({ publicKey: fresh.publicKey })).toMatchObject({ granted: true });
    expect(opens(fresh, await file(p))).toBe(true);
    await p.controlAgent.revokeRecipient({ publicKey: bea.publicKey });
    if (n >= 1) await p.controlAgent.revokeRecipient({ publicKey: old.publicKey });
    const after = await file(p);
    expect([s.at, fresh, bea].map((k) => opens(k, after))).toEqual([true, true, false]);
    if (n >= 1) expect(opens(old, after), 'the old address').toBe(false);
  });

  it('the old pair is let go once the file lists the new one', async () => {
    const s = phone({ withPod }); const old = s.at; const p = await s.start();
    expect(JSON.stringify([...s.vault.m.values()])).toContain(old.privateKey);
    s.at = generateKeypair();
    await p.controlAgent.grantRecipient({ publicKey: s.at.publicKey });
    expect(JSON.stringify([...s.vault.m.values()])).not.toContain(old.privateKey);
  });

  // The rotation past the address left is tried again at the app's start, before the circle is opened: it goes out on the
  // key lane, with no producer to note the ban. Her row still vouches for that address (its retirement was cut off too),
  // and a lost phone holds it.
  it('the app closed in a re-key, the key rotated on the lane at the start: the round does not grant the address left again', async () => {
    const s = phone({ withPod }); const old = s.at; const tablet = generateKeypair();
    const p = await s.start({ roster: [{ webId: 'bea', publicKey: bea.publicKey }] });
    await p.persist();
    s.at = generateKeypair();
    s.lane.push(rotateKeyEvent({ groupId: 'c1', priorEvents: s.lane, recipients: [bea.publicKey, s.at.publicKey] }).event);
    const rows = [{ webid: 'anna', circleAddress: s.at.publicKey, vouchedAddresses: [old.publicKey, s.at.publicKey, tablet.publicKey] }, { webid: 'bea', circleAddress: bea.publicKey }];
    for (const start of ['the first start', 'the start after it']) {
      const q = await s.start();
      expect(await checkKeyAudience({ circleId: 'c1', producer: q, storagePosture: 'p2', memberStatusOf: async () => 'in', rowsOf: async () => rows, keyOfAddress: (a) => a })).toMatchObject({ checked: true });
      const f = await file(q);
      expect([f.version, ...[s.at, tablet, bea, old].map((k) => opens(k, f))], `${start}: her phone, her tablet and Bea read, the address left does not`).toEqual([2, true, true, true, false]);
      expect(s.lane.filter((e) => e.version === 2).flatMap((e) => e.recipients), 'nor by the lane').not.toContain(old.publicKey);
    }
  });

  it('…nor to one left on a device that had not opened this circle before the move: the agent says which it left', async () => {
    const old = generateKeypair(); const first = phone({ withPod }); first.at = old;
    await first.start({ roster: [{ webId: 'bea', publicKey: bea.publicKey }] });
    const s = phone({ withPod, lane: first.lane });   // a new phone: nothing kept, the circle's key only on its lane
    s.lane.push(rotateKeyEvent({ groupId: 'c1', priorEvents: s.lane, recipients: [bea.publicKey, s.at.publicKey] }).event);
    const p = await s.start({ leftKeys: () => [old.publicKey] });
    const rows = [{ webid: 'anna', circleAddress: s.at.publicKey, vouchedAddresses: [old.publicKey, s.at.publicKey] }];
    await checkKeyAudience({ circleId: 'c1', producer: p, storagePosture: 'p2', memberStatusOf: async () => 'in', rowsOf: async () => rows, keyOfAddress: (a) => a });
    const f = await file(p);
    expect([f.version, opens(s.at, f), opens(old, f)]).toEqual([2, true, false]);
  });

  it('…nor at the door, when the lost phone announces that address again; a good second device is let in there', async () => {
    const s = phone({ withPod }); const old = s.at; const p = await s.start({ roster: [{ webId: 'bea', publicKey: bea.publicKey }] });
    s.at = generateKeypair();
    await p.controlAgent.grantRecipient({ publicKey: s.at.publicKey }); await p.controlAgent.revokeRecipient({ publicKey: old.publicKey });
    const router = createCircleControlAgentRouter(() => p, { memberStatusOf: async () => 'in' }); const tablet = generateKeypair();
    for (const k of [old, tablet]) await router.grantRecipient({ groupId: 'c1', publicKey: k.publicKey, ownerWebId: 'anna' });
    const f = await file(p);
    expect([opens(old, f), opens(tablet, f), opens(s.at, f)]).toEqual([false, true, true]);
  });

  it('the controller key of an older build is taken out of the key once, with one rotation, and leaves the vault', async () => {
    const s = phone({ withPod }); const older = generateKeypair(); const p = await s.start();
    await p.controlAgent.grantRecipient({ publicKey: older.publicKey }); await p.persist();
    s.vault.m.set(slot, JSON.stringify(older));
    const before = (await file(p)).version;
    const q = await s.start(); const f = await file(q);
    expect([f.version, opens(older, f), opens(s.at, f)]).toEqual([before + 1, false, true]);
    expect(f.history.flatMap((h) => h.recipients)).not.toContain(older.publicKey);
    expect(s.vault.m.has(slot)).toBe(false);
    expect((await file(await s.start())).version, 'once').toBe(before + 1);
  });
});

// A DEVICE THAT WAS PUT OUT WRITES NOTHING IN THE KEY FILE, though it still reaches the pod: not by the random key an
// older build gave it, which may still be listed, and not by a rotation, which opens nothing and would list its own key.
describe('a tablet that was put out, with the pod still open to it', () => {
  for (const withOlder of [true, false]) for (const admin of [true, false]) it(`${withOlder ? 'its older key still listed' : 'no older key'}, ${admin ? 'an admin by its own roster' : 'no admin'}: the file stays as it was`, async () => {
    const pod = newPod(); const older = generateKeypair(); const events = [];
    const main = phone({ withPod: true, pod, lane: events }); const p = await main.start({ roster: [{ webId: 'bea', publicKey: bea.publicKey }] });
    const tablet = phone({ withPod: true, pod, lane: events });
    await p.controlAgent.grantRecipient({ publicKey: tablet.at.publicKey });
    if (withOlder) { await p.controlAgent.grantRecipient({ publicKey: older.publicKey }); tablet.vault.m.set(slot, JSON.stringify(older)); }
    // it had the app open while it was in: its vault holds the pair the key listed
    else await tablet.start({ mayEstablish: () => admin });
    await p.controlAgent.revokeRecipient({ publicKey: tablet.at.publicKey });
    const before = await file(p); const sent = events.length;

    const t = await tablet.start({ mayEstablish: () => admin, roster: [{ webId: 'bea', publicKey: bea.publicKey }] });
    const ca = t.controlAgent;
    for (const act of [() => ca.removeMember({ webId: 'bea' }), () => ca.revokeRecipient({ publicKey: bea.publicKey }), () => ca.rotateAbove({ version: before.version }), () => ca.grantRecipient({ publicKey: tablet.at.publicKey }), () => ca.addMember({ webId: 'dan', publicKey: dan.publicKey })]) {
      await expect(act()).rejects.toMatchObject({ code: 'NOT_A_KEY_HOLDER' });
    }
    expect(await file(p)).toEqual(before);
    expect(events.length, 'and no key event went out').toBe(sent);
    if (withOlder) expect(tablet.vault.m.has(slot), 'its older key is not forgotten while it is listed').toBe(true);
  });
});
