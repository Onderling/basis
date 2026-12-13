/**
 * A RENAME REACHES THE POD COPY, so it survives a restore from the pod. A one-member circle's name lives only in its rules rows, and the pod carries
 * them in the registry copy's snapshot. That snapshot went up only with a registry write, so a rename after the last
 * one was lost to a restore. Over the real agent: the rules change rides the governance lane, the device log hears it,
 * the carrier uploads again, and the pod copy's snapshot carries the new name.
 */
import { describe, it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { createRealHouseholdAgent } from '../src/web/realAgent.js';
import { createRegistryPodMedium } from '../src/v2/registryCarrier.js';
import { EventLog } from '../src/eventLog.js';

function memoryPodSource(store = new Map()) {
  const notFound = () => Object.assign(new Error('not found'), { code: 'NOT_FOUND', status: 404 });
  let writes = 0;
  return {
    store, writes: () => writes,
    async read(uri) { if (!store.has(uri)) throw notFound(); return { content: store.get(uri) }; },
    async write(uri, content) { writes += 1; store.set(uri, String(content)); return {}; },
    async delete(uri) { store.delete(uri); },
    async list() { return { entries: [...store.keys()] }; },
  };
}
// the pod medium as the shells make it, wrapped to keep the last body the carrier wrote (before the medium seals it)
const boot = ({ vaults, podSource, lastBody = { current: null }, deviceLog = new EventLog({ initial: [], muted: [] }) }) => createRealHouseholdAgent({
  seedHousehold: false, seedDemoData: false, restoreAnswerWaitMs: 60_000,
  ownerRootVault: vaults.owner, chatVault: vaults.chat,
  registryBackend: createMemoryBackend(),
  deviceLog,
  provisionRegistryMedium: async (strategy) => {
    const medium = await createRegistryPodMedium({ podSource, strategy });
    return { ...medium, write: async (n, text) => { lastBody.current = JSON.parse(text); return medium.write(n, text); } };
  },
});
const podRulesNames = (lastBody, id) => (lastBody.current?.rosters?.[id]?.rules ?? []).map((r) => r?.source?.rules?.name ?? r?.text);
const nameOf = async (a, id) => (await a.callSkill('pinboard', 'listMyCircles', {}))?.names?.[id] ?? null;
const until = async (fn, ms = 10_000) => { const end = Date.now() + ms; for (;;) { if (await fn()) return true; if (Date.now() > end) return false; await new Promise((r) => setTimeout(r, 100)); } };

describe('a rename reaches the pod copy without a registry write', () => {
  it('renamed after the last registry write: the pod copy carries the new name', async () => {
    const anna = { owner: new VaultMemory(), chat: new VaultMemory() };
    const pod = memoryPodSource();
    const lastBody = { current: null };
    const phone = await boot({ vaults: anna, podSource: pod, lastBody });
    expect(phone.registryCarrierStatus()).toMatchObject({ mode: 'cache' });
    const mintedK1 = (await phone.callSkill('pinboard', 'createGroupV2', { name: 'Oud', rules: { text: 'Oud' } }))?.groupId;   // the create mints the id (core foundingId.js)
    // the making's own statements may ask for an upload too: let them settle, then put a registry write in (the snapshot says "Oud")
    await new Promise((r) => setTimeout(r, 2_500));
    await phone.callSkill('agents', 'setProfileCircleMembership', { id: 'default', circleId: mintedK1, handle: 'anna', address: 'relay:anna-k1' });
    expect(await until(async () => podRulesNames(lastBody, mintedK1).includes('Oud')), 'the registry write never carried the circle').toBe(true);
    const before = pod.writes();

    // the rename: a rules write (it rides the governance lane), not a registry write
    const got = await phone.callSkill('pinboard', 'getGroupRules', { groupId: mintedK1 });
    const head = got?.rules?.source?.rules ?? got?.doc ?? null;
    expect((await phone.callSkill('pinboard', 'editGroupRules', { groupId: mintedK1, rules: { ...head, name: 'Nieuw' } }))?.version).toBe(2);
    expect(await nameOf(phone, mintedK1)).toBe('Nieuw');
    expect(await until(async () => podRulesNames(lastBody, mintedK1).includes('Nieuw')), `the pod copy still says ${JSON.stringify(podRulesNames(lastBody, mintedK1))}`).toBe(true);
    expect(pod.writes() - before, 'one upload for the rename').toBe(1);
    await phone.shutdown?.();
  }, 60_000);

  // A RESTORE'S CATCH-UP lands every statement of every circle: no upload for those while the restore's hold is on (the
  // device is still learning what its circles hold); the next registry write, or a statement after the lift, carries it
  it('a restored device still held uploads nothing for a statement that lands; an unheld one does', async () => {
    const anna = { owner: new VaultMemory(), chat: new VaultMemory() };
    const pod = memoryPodSource();
    const old = await boot({ vaults: anna, podSource: pod });
    await old.callSkill('agents', 'setProfileCircleMembership', { id: 'default', circleId: 'k1', handle: 'anna', address: 'relay:anna-k1' });
    expect(await until(async () => pod.writes() > 0)).toBe(true);
    const { mnemonic } = await old.callSkill('household', 'revealOwnerPhrase', {});
    await old.shutdown?.();

    // the unheld device first: a statement landing on its log asks for an upload
    const log1 = new EventLog({ initial: [], muted: [] });
    const unheld = await boot({ vaults: anna, podSource: pod, deviceLog: log1 });
    await new Promise((r) => setTimeout(r, 2_500));
    let before = pod.writes();
    log1.append({ id: 'g-1', type: 'governance', circleId: 'k1', ts: Date.now() });
    expect(await until(async () => pod.writes() > before, 5_000), 'an unheld device did not upload for a landed statement').toBe(true);
    await unheld.shutdown?.();

    // a new phone restored with the phrase: held until its history is back
    const vaults = { owner: new VaultMemory(), chat: new VaultMemory() };
    const pre = await boot({ vaults, podSource: pod });
    expect((await pre.callSkill('household', 'restoreOwnerPhrase', { mnemonic })).ok).toBe(true);
    await pre.shutdown?.();
    const log2 = new EventLog({ initial: [], muted: [] });
    const held = await boot({ vaults, podSource: pod, deviceLog: log2 });
    expect(held.restorePending(), 'the restore left its note').toBe(true);
    await new Promise((r) => setTimeout(r, 2_500));
    before = pod.writes();
    log2.append({ id: 'g-2', type: 'governance', circleId: 'k1', ts: Date.now() });
    expect(await until(async () => pod.writes() > before, 3_500), 'a held device uploaded for a statement its catch-up landed').toBe(false);
    await held.shutdown?.();
  }, 60_000);
});
