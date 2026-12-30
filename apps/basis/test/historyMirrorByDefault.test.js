/**
 * THE HISTORY MIRROR IS ON ONCE A POD IS ATTACHED (Frits, 2026-11-30: "Turning on the history mirror by default after
 * signing in to a pod sounds great, as that is one of the promises of attaching a pod"). With the mirror on, the LOG is
 * the complete record a restore brings back (messages, membership: the founder is admin again), and the registry
 * snapshot is only the quick start.
 *
 *   1. The switch is ON by default; without a pod session nothing mirrors (the mirror needs a pod to write to).
 *   2. A restored device hydrates the history ONCE, whatever its log already holds: a setting changed before the pod
 *      door opened (a relay address) wrote a log entry, and the old "only into an empty log" rule then skipped the
 *      whole restore, silently.
 *   3. The mirror can be flushed at once (the shells call it when the app goes to the background), so the last acts
 *      before the phone is put away are not left in a two-second buffer.
 */
import { describe, it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { memoryDataSource } from '@onderling/item-store';
import { createRealHouseholdAgent } from '../src/web/realAgent.js';
import { createHistoryPodMedium } from '../src/v2/historyMirror.js';
import { EventLog } from '../src/eventLog.js';
import { solidShapedPod as memoryPodSource, POD_ROOT } from './support/solidShapedPod.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 6_000) => {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return null; await wait(50); }
};
const batchesIn = (podMap) => [...podMap.keys()].filter((k) => /\/batch-\d+\.json$/.test(k));

describe('the history mirror is on once a pod is attached', () => {
  it('1 · on by default; without a pod session nothing is mirrored', async () => {
    const podMap = new Map();
    const session = { on: false };
    const agent = await createRealHouseholdAgent({
      seedHousehold: false, seedDemoData: false, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(),
      registryBackend: createMemoryBackend(), deviceLog: new EventLog({ initial: [], muted: [] }), settingsDataSource: memoryDataSource(),
      provisionHistoryMirror: async (strategy) => (session.on ? createHistoryPodMedium({ podSource: memoryPodSource(podMap), podRoot: POD_ROOT, strategy }) : null),
    });
    const got = await agent.callSkill('params', 'get-param', { key: 'history.mirror' });
    expect(got?.value, 'the mirror switch is not on by default').toBe(true);
    const mintedKringZonderPod = (await agent.callSkill('pinboard', 'createGroupV2', { name: 'Zonder pod', rules: { text: 'Zonder pod' } }))?.groupId;   // the create mints the id (core foundingId.js)
    await wait(2_500);
    expect(batchesIn(podMap), 'something was mirrored without a pod session').toEqual([]);
    await agent.shutdown?.();
  }, 30_000);

  it('2 · a restored device hydrates its history once, even when a setting was changed before the pod door opened', async () => {
    const podMap = new Map();
    const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
    const settings = memoryDataSource();
    const boot = (deviceLog, session) => createRealHouseholdAgent({
      seedHousehold: false, seedDemoData: false, ...vaults, registryBackend: createMemoryBackend(), deviceLog, settingsDataSource: settings,
      provisionHistoryMirror: async (strategy) => (session.on ? createHistoryPodMedium({ podSource: memoryPodSource(podMap), podRoot: POD_ROOT, strategy }) : null),
    });
    const logA = new EventLog({ initial: [], muted: [] });
    const A = await boot(logA, { on: true });
    const mintedKringHersteld = (await A.callSkill('pinboard', 'createGroupV2', { name: 'Hersteld', rules: { text: 'Hersteld' }, handle: 'anna' }))?.groupId;   // the create mints the id (core foundingId.js)
    await until(async () => batchesIn(podMap).length > 0);
    await wait(2_500);
    const idsA = logA.query().map((e) => e.id);
    await A.shutdown?.();

    // the new device: not signed in to the pod yet; the person sets the relay address first (a waist set-param, which
    // writes a settings-change entry into the device log), THEN the pod door opens
    const logB = new EventLog({ initial: [], muted: [] });
    const session = { on: false };
    const B = await boot(logB, session);
    await B.callSkill('params', 'set-param', { key: 'relay.url', value: 'ws://relay.test:8787' });
    expect(logB.query().length, 'the walk needs an entry in the log before the door: the set-param wrote none').toBeGreaterThan(0);
    session.on = true;
    await B.callSkill('household', 'podSessionReady', {});
    const back = await until(async () => { const held = new Set(logB.query().map((e) => e.id)); return idsA.every((id) => held.has(id)) ? true : null; });
    expect(back, 'the restore was skipped: the history did not come back because the log was not empty').toBe(true);
    const members = (await B.callSkill('pinboard', 'listGroupMembers', { groupId: mintedKringHersteld }))?.members ?? [];
    expect(members.map((m) => m.role), 'the founder is not admin again after the restore').toContain('admin');
    await B.shutdown?.();
  }, 60_000);

  it('2b · a restore that found nothing is tried again at the next start (the mark is set only after one that brought something back)', async () => {
    const podMap = new Map();
    const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
    const hostVaultB = new VaultMemory();
    const boot = (deviceLog, extra = {}) => createRealHouseholdAgent({
      seedHousehold: false, seedDemoData: false, ...vaults, ...extra, registryBackend: createMemoryBackend(), deviceLog, settingsDataSource: memoryDataSource(),
      provisionHistoryMirror: async (strategy) => createHistoryPodMedium({ podSource: memoryPodSource(podMap), podRoot: POD_ROOT, strategy }),
    });
    // B starts first, on a pod that holds no history yet: its restore reads 0
    const B1 = await boot(new EventLog({ initial: [], muted: [] }), { hostVault: hostVaultB });
    await wait(1_500);
    await B1.shutdown?.();
    for (const k of [...podMap.keys()]) podMap.delete(k);   // B's own lane out, so only A's history is there to find
    // A writes its history
    const logA = new EventLog({ initial: [], muted: [] });
    const A = await boot(logA);
    const mintedKringLater = (await A.callSkill('pinboard', 'createGroupV2', { name: 'Later', rules: { text: 'Later' }, handle: 'anna' }))?.groupId;   // the create mints the id (core foundingId.js)
    await A.callSkill('household', 'flushHistoryMirror', {});
    const idsA = logA.query().map((e) => e.id);
    await A.shutdown?.();
    // B starts again on the same device (same host vault, its mark)
    const logB = new EventLog({ initial: [], muted: [] });
    const B2 = await boot(logB, { hostVault: hostVaultB });
    const back = await until(async () => { const held = new Set(logB.query().map((e) => e.id)); return idsA.every((id) => held.has(id)) ? true : null; });
    expect(back, 'the empty first read set the mark, so the restore never ran again').toBe(true);
    await B2.shutdown?.();
  }, 60_000);

  it('3 · the mirror can be flushed at once (the shells do it when the app goes to the background)', async () => {
    const podMap = new Map();
    const agent = await createRealHouseholdAgent({
      seedHousehold: false, seedDemoData: false, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(),
      registryBackend: createMemoryBackend(), deviceLog: new EventLog({ initial: [], muted: [] }), settingsDataSource: memoryDataSource(),
      provisionHistoryMirror: async (strategy) => createHistoryPodMedium({ podSource: memoryPodSource(podMap), podRoot: POD_ROOT, strategy }),
    });
    await until(async () => batchesIn(podMap).length > 0 || null, 4_000);
    const before = batchesIn(podMap).length;
    const mintedKringNetVoorWeg = (await agent.callSkill('pinboard', 'createGroupV2', { name: 'Net voor weg', rules: { text: 'Net voor weg' } }))?.groupId;   // the create mints the id (core foundingId.js)
    const flushed = await agent.callSkill('household', 'flushHistoryMirror', {});
    expect(flushed?.ok, `the flush door: ${JSON.stringify(flushed)}`).toBe(true);
    expect(batchesIn(podMap).length, 'the act right before the flush is still only in the buffer').toBeGreaterThan(before);
    await agent.shutdown?.();
  }, 30_000);
});
