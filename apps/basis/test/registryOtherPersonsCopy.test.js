/**
 * ANOTHER PERSON'S GENUINE REGISTRY COPY IN THIS PERSON'S POD (L1299 scenario 4c, Fable's ruling 2026-12-01). A pod host
 * cannot forge a copy, but it can place a real one, sealed to someone else's phrase, where this person's copy lives. It
 * must be refused by the seal itself: it will not open under this person's key. Expected GREEN today: the device stays on
 * its own registry, says the mismatch once (`onKeyMismatch`), and takes nothing of the other person's circles.
 * (The history mirror's half, a batch sealed to another person: not opened, nothing lands, the hydrate answers 'failed'
 * and the restore's hold stays: the same seal, covered by the corrupted-batch case in tamperedPodCopies.test.js.)
 */
import { describe, it, expect } from 'vitest';
import { AgentIdentity } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { createAgentRegistry, setCircleMembership, circleMembershipsOf } from '@onderling/agent-registry';
import { settingsSealStrategyForIdentity } from '../src/v2/sharedCopyOpener.js';
import { createRegistryCarrier, createRegistryPodMedium, registryPodName } from '../src/v2/registryCarrier.js';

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
const identityFor = async (seedByte) => AgentIdentity.fromSeed(new Uint8Array(32).fill(seedByte), new VaultMemory());
async function deviceFor(identity, podSource, { onKeyMismatch } = {}) {
  const carrier = createRegistryCarrier({
    backend: createMemoryBackend(), deviceId: identity.pubKey,
    medium: await createRegistryPodMedium({ podSource, strategy: settingsSealStrategyForIdentity(identity) }),
    name: registryPodName(identity), onKeyMismatch,
  });
  const attached = await carrier.attach();
  const registry = createAgentRegistry({ pseudoPod: carrier.pseudoPod, deviceId: identity.pubKey });
  return { carrier, registry, attached };
}
const join = (registry, circleId) => registry.register({
  agentId: 'default', pubKey: 'p', agentUri: 'agent://p', role: 'profile',
  properties: setCircleMembership({}, circleId, { handle: 'me', address: `addr-${circleId}` }),
});

describe('another person\'s genuine registry copy placed in this person\'s pod (L1299 4c)', () => {
  it('will not open under this person\'s key: the mismatch is said once, the device keeps its own registry, nothing of the other person\'s circles lands', async () => {
    const anna = await identityFor(1); const bea = await identityFor(2);
    const beaPod = memoryPodSource();
    const beaDevice = await deviceFor(bea, beaPod);
    await join(beaDevice.registry, 'bea-circle');
    await beaDevice.carrier.flush?.();
    const beaKey = [...beaPod.store.keys()].find((k) => k.includes(registryPodName(bea)));
    expect(beaKey, `Bea's copy never reached her pod: ${[...beaPod.store.keys()].join(' ')}`).toBeTruthy();
    // the host places Bea's real bytes where Anna's copy lives
    const annaPod = memoryPodSource();
    annaPod.store.set(beaKey.replace(registryPodName(bea), registryPodName(anna)), beaPod.store.get(beaKey));
    let mismatches = 0;
    const annaDevice = await deviceFor(anna, annaPod, { onKeyMismatch: () => { mismatches += 1; } });
    await join(annaDevice.registry, 'anna-circle');
    const mine = circleMembershipsOf(await annaDevice.registry.lookup('default'));
    expect(Object.keys(mine), 'Anna keeps her own circles').toContain('anna-circle');
    expect(Object.keys(mine), 'nothing of Bea\'s copy lands').not.toContain('bea-circle');
    expect(mismatches, 'the mismatch is said once').toBe(1);
  });
});
