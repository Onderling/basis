/**
 * A RESTORED PHONE GETS ITS NAME BACK FROM THE POD. The persona's name (its handle, and the name beside it) is an
 * attribute on the persona's record in the agent registry, and the registry rides the pod. A restored phone already has
 * its own default record from its first start, with no name, and the merge of the pod copy took only circles, leaves
 * and revocation from it: the founder came back as "?" (a phone walk on 2026-11-30).
 *
 * The rule (no clock, in the merge's own spirit): for a record both sides hold, a name the DEVICE LACKS is taken from
 * the pod's copy; a name the device holds is never replaced by the pod's. Nothing else comes in by this rule.
 *
 * In the phone's order: the person had a name on the pod; a fresh device starts without a pod session, the phrase is
 * typed (the same owner-root vault), and the pod sign-in comes AFTER the boot (`podSessionReady`).
 */
import { describe, it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { createRealHouseholdAgent } from '../src/web/realAgent.js';
import { createRegistryPodMedium } from '../src/v2/registryCarrier.js';

function memoryPodSource(store = new Map()) {
  const notFound = () => Object.assign(new Error('not found'), { code: 'NOT_FOUND', status: 404 });
  return {
    store,
    async read(uri) { if (!store.has(uri)) throw notFound(); return { content: store.get(uri) }; },
    async write(uri, content) { store.set(uri, String(content)); return {}; },
    async delete(uri) { store.delete(uri); },
    async list() { return { entries: [...store.keys()] }; },
  };
}

const boot = ({ vaults, podSource, session }) => createRealHouseholdAgent({
  seedHousehold: false, seedDemoData: false,
  ownerRootVault: vaults.owner, chatVault: vaults.chat,
  registryBackend: createMemoryBackend(),
  provisionRegistryMedium: async (strategy) => (session.on ? createRegistryPodMedium({ podSource, strategy }) : null),
});
const profileOf = async (agent) => (await agent.callSkill('pinboard', 'getMyProfile', {}))?.entry ?? null;

describe('a restored phone gets its name back from the pod', () => {
  it('the name on the pod comes back to a fresh device that has none (the pod sign-in after the boot)', async () => {
    const person = { owner: new VaultMemory(), chat: new VaultMemory() };
    const pod = memoryPodSource();
    const first = await boot({ vaults: person, podSource: pod, session: { on: true } });
    const set = await first.callSkill('pinboard', 'setMyHandle', { handle: 'Sanne' });
    expect(set?.handle, `the first device's name: ${JSON.stringify(set)}`).toBe('Sanne');
    await first.shutdown?.();

    const session = { on: false };
    const fresh = await boot({ vaults: person, podSource: pod, session });
    expect((await profileOf(fresh))?.handle ?? null, 'the walk needs a fresh device without a name').toBeFalsy();
    session.on = true;
    await fresh.callSkill('household', 'podSessionReady', {});
    expect((await profileOf(fresh))?.handle, 'the restored device is nameless: the pod copy\'s name was not taken in').toBe('Sanne');
    await fresh.shutdown?.();
  }, 60_000);

  it('a name the device holds is kept against a different one on the pod', async () => {
    const person = { owner: new VaultMemory(), chat: new VaultMemory() };
    const pod = memoryPodSource();
    const first = await boot({ vaults: person, podSource: pod, session: { on: true } });
    await first.callSkill('pinboard', 'setMyHandle', { handle: 'Sanne' });
    await first.shutdown?.();

    const session = { on: false };
    const other = await boot({ vaults: person, podSource: pod, session });
    await other.callSkill('pinboard', 'setMyHandle', { handle: 'Fair' });
    session.on = true;
    await other.callSkill('household', 'podSessionReady', {});
    expect((await profileOf(other))?.handle, 'the pod\'s name replaced the one this device holds').toBe('Fair');
    await other.shutdown?.();
  }, 60_000);
});
