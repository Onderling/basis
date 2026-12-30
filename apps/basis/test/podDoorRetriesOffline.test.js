/**
 * A PHONE THAT STARTS OFFLINE AND COMES ONLINE LATER attaches its pod mirrors in the same start.
 *
 * With a refresh token held, the session restores while offline, the pod writer is built and the pod-session door
 * (`podSessionReady`) opens at the start; the registry's probe cannot reach the pod and stays local. Nothing called the
 * door again when the network returned, so the mirrors stayed local until the next start. The door now tries again by
 * itself while the pod could not be reached, until it attaches.
 */
import { describe, it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { createRealHouseholdAgent } from '../src/web/realAgent.js';
import { createRegistryPodMedium } from '../src/v2/registryCarrier.js';

/** A pod that is unreachable while `net.on` is false: every call throws the way a failed fetch does. */
function flakyPodSource(net, store = new Map()) {
  const offline = () => Object.assign(new TypeError('Network request failed'), { code: 'NETWORK' });
  const notFound = () => Object.assign(new Error('not found'), { code: 'NOT_FOUND', status: 404 });
  return {
    store,
    async read(uri) { if (!net.on) throw offline(); if (!store.has(uri)) throw notFound(); return { content: store.get(uri) }; },
    async write(uri, content) { if (!net.on) throw offline(); store.set(uri, String(content)); return {}; },
    async delete(uri) { if (!net.on) throw offline(); store.delete(uri); },
    async list() { if (!net.on) throw offline(); return { entries: [...store.keys()] }; },
  };
}
const CIRCLE = 'circle-zuiderpark';
const boot = ({ vaults, podSource, backend, podSessionRetryMs }) => createRealHouseholdAgent({
  seedHousehold: false, seedDemoData: false,
  ownerRootVault: vaults.owner, chatVault: vaults.chat,
  registryBackend: backend,
  // the session is HELD throughout (a refresh token): only the network comes and goes
  provisionRegistryMedium: async (strategy) => createRegistryPodMedium({ podSource, strategy }),
  podSessionRetryMs,
});
const memberships = async (agent) => (await agent.callSkill('agents', 'getProfileProperties', { id: 'default' }))?.properties?.circleMemberships?.value ?? {};
const until = async (fn, ms = 5_000) => {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return null; await new Promise((r) => setTimeout(r, 50)); }
};

describe('an offline start attaches its pod mirrors once the network returns, in the same start', () => {
  it('the door opened offline tries again by itself, and the pod\'s circles come in', async () => {
    const anna = { owner: new VaultMemory(), chat: new VaultMemory() };
    const net = { on: true };
    const pod = flakyPodSource(net);
    // a circle on the pod, written by the person's earlier phone
    const old = await boot({ vaults: anna, podSource: pod, backend: createMemoryBackend() });
    expect((await old.callSkill('agents', 'setProfileCircleMembership', { id: 'default', circleId: CIRCLE, handle: 'anna', address: 'relay:anna-zuiderpark' }))?.ok).toBe(true);
    await old.shutdown?.();

    // the new start: offline, session held, the door opens at the start as the phone opens it
    net.on = false;
    const phone = await boot({ vaults: { owner: anna.owner, chat: anna.chat }, podSource: pod, backend: createMemoryBackend(), podSessionRetryMs: 100 });
    const first = await phone.callSkill('household', 'podSessionReady', {});
    expect(first, 'offline: the door answers, the registry stays local').toMatchObject({ ok: true, mode: 'local' });
    expect(Object.keys(await memberships(phone)), 'offline: nothing from the pod yet').not.toContain(CIRCLE);

    // the network returns; NOBODY calls the door again
    net.on = true;
    const got = await until(async () => Object.keys(await memberships(phone)).includes(CIRCLE));
    expect(got, 'the network came back and the pod\'s circles never came in this start').toBe(true);
    await phone.shutdown?.();
  });
});
