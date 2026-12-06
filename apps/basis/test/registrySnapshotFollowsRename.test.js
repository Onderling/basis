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
const boot = ({ vaults, podSource, lastBody }) => createRealHouseholdAgent({
  seedHousehold: false, seedDemoData: false,
  ownerRootVault: vaults.owner, chatVault: vaults.chat,
  registryBackend: createMemoryBackend(),
  deviceLog: new EventLog({ initial: [], muted: [] }),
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
    await phone.callSkill('pinboard', 'createGroupV2', { groupId: 'k1', name: 'Oud', rules: { text: 'Oud' } });
    // the making's own statements may ask for an upload too: let them settle, then put a registry write in (the snapshot says "Oud")
    await new Promise((r) => setTimeout(r, 2_500));
    await phone.callSkill('agents', 'setProfileCircleMembership', { id: 'default', circleId: 'k1', handle: 'anna', address: 'relay:anna-k1' });
    expect(await until(async () => podRulesNames(lastBody, 'k1').includes('Oud')), 'the registry write never carried the circle').toBe(true);
    const before = pod.writes();

    // the rename: a rules write (it rides the governance lane), not a registry write
    const got = await phone.callSkill('pinboard', 'getGroupRules', { groupId: 'k1' });
    const head = got?.rules?.source?.rules ?? got?.doc ?? null;
    expect((await phone.callSkill('pinboard', 'editGroupRules', { groupId: 'k1', rules: { ...head, name: 'Nieuw' } }))?.version).toBe(2);
    expect(await nameOf(phone, 'k1')).toBe('Nieuw');
    expect(await until(async () => podRulesNames(lastBody, 'k1').includes('Nieuw')), `the pod copy still says ${JSON.stringify(podRulesNames(lastBody, 'k1'))}`).toBe(true);
    expect(pod.writes() - before, 'one upload for the rename').toBe(1);
    await phone.shutdown?.();
  }, 60_000);
});
