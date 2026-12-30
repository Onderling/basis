/**
 * THE POD'S CIRCLE SNAPSHOT FOLLOWS A RULES CHANGE, NOT ONLY A REGISTRY WRITE. The registry's pod copy carries each
 * circle's rules rows (a circle's name is their text) in its snapshot, built when the copy is uploaded, and it was
 * uploaded only when the registry itself was written. A rename in a circle after the last registry write never reached
 * the pod, and a restore in between brought the old name back. The carrier's `touch()` uploads the copy again, with a
 * snapshot built now, without a registry write; several touches close together make one upload.
 */
import { describe, it, expect } from 'vitest';
import { AgentIdentity } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { createAgentRegistry, setCircleMembership } from '@onderling/agent-registry';
import { settingsSealStrategyForIdentity } from '../src/v2/sharedCopyOpener.js';
import { createRegistryCarrier, createRegistryPodMedium, registryPodName } from '../src/v2/registryCarrier.js';

function memoryPodSource(store = new Map()) {
  const notFound = () => Object.assign(new Error('not found'), { code: 'NOT_FOUND', status: 404 });
  let writes = 0;
  return {
    store,
    writes: () => writes,
    async read(uri) { if (!store.has(uri)) throw notFound(); return { content: store.get(uri) }; },
    async write(uri, content) { writes += 1; store.set(uri, String(content)); return {}; },
    async delete(uri) { store.delete(uri); },
    async list() { return { entries: [...store.keys()] }; },
  };
}
const rulesRow = (name) => ({ id: `rules-${name}`, type: 'group-rules', text: name, source: { groupId: 'solo', rules: { name }, version: 1 } });

describe('the pod\'s circle snapshot follows a rules change', () => {
  it('a rename after the last registry write reaches the pod copy through touch(), with no registry write', async () => {
    const identity = await AgentIdentity.fromSeed(new Uint8Array(32).fill(9), new VaultMemory());
    const pod = memoryPodSource();
    const medium = await createRegistryPodMedium({ podSource: pod, strategy: settingsSealStrategyForIdentity(identity) });
    const name = registryPodName(identity);
    let circleName = 'Solokring';
    const carrier = createRegistryCarrier({ backend: createMemoryBackend(), deviceId: identity.pubKey, medium, name,
      decorateUpload: async (body) => ({ ...body, rosters: { solo: { rows: [], members: [], rules: [rulesRow(circleName)] } } }) });
    await carrier.attach();
    await createAgentRegistry({ pseudoPod: carrier.pseudoPod, deviceId: identity.pubKey }).register({
      agentId: 'default', pubKey: 'p', agentUri: 'agent://p', role: 'profile',
      properties: setCircleMembership({}, 'solo', { handle: 'me', address: 'addr-solo' }),
    });
    // a rename is a NEW rules row (the newest is read); the pod's snapshot keeps rows by id, so ask for the row
    const podNames = async () => (JSON.parse(await medium.read(name)).rosters?.solo?.rules ?? []).map((r) => r.text);
    expect(await podNames()).toEqual(['Solokring']);

    circleName = 'Thuis';   // the circle is renamed: a rules write, not a registry write
    expect(await podNames(), 'nothing uploads on its own').not.toContain('Thuis');
    const before = pod.writes();
    const done = [carrier.touch({ delayMs: 5 }), carrier.touch({ delayMs: 5 }), carrier.touch({ delayMs: 5 })];
    expect(await Promise.all(done), 'each touch reports the upload it joined').toEqual([true, true, true]);
    expect(await podNames(), 'the pod copy carries the new name').toContain('Thuis');
    expect(pod.writes() - before, 'three touches close together make one upload').toBe(1);
  });

  it('a carrier with no pod (local only) uploads nothing and says so', async () => {
    const identity = await AgentIdentity.fromSeed(new Uint8Array(32).fill(10), new VaultMemory());
    const carrier = createRegistryCarrier({ backend: createMemoryBackend(), deviceId: identity.pubKey, medium: null, name: null });
    await carrier.attach();
    expect(await carrier.touch({ delayMs: 5 })).toBe(false);
  });
});
