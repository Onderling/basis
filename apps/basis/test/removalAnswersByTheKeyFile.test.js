/**
 * What a removal answers about the circle's key is read from the key file, and a circle that seals never answers "nothing
 * to change here" because its producer was not built. A key that only the member's own row names goes out with them,
 * unless it is somebody else's: a member writes their own row and can put any address on it.
 */
import { describe, it, expect } from 'vitest';
import { PodClient, generateKeypair, sealingPublicKeyFromNetworkKey } from '@onderling/pod-client';
import { deriveCircleAddress } from '@onderling/core';
import { createPseudoPod, createMemoryBackend } from '@onderling/pseudo-pod';
import { createCirclePodProducer, createCircleControlAgentRouter } from '../src/v2/circlePodProducer.js';

const C = 'c1';
const refusals = { note() {} };
const vault = () => { const m = new Map(); return { get: async (k) => m.get(k) ?? null, set: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); } }; };
const someone = (n) => { const address = deriveCircleAddress(new Uint8Array(32).fill(n), C); return { address, key: sealingPublicKeyFromNetworkKey(address) }; };
async function sealed() {
  const pod = createPseudoPod({ backend: createMemoryBackend(), mode: 'standalone', deviceId: 'd' }); const own = generateKeypair();
  const p = await createCirclePodProducer({
    circleId: C, storagePosture: 'p2', vault: vault(), generateKeypair, sealingKeyPair: own, sealingKeyPairNow: () => own, mayEstablish: () => true,
    makePodClient: () => new PodClient({ podRoot: 'pseudo-pod://d/', auth: { getAuthHeaders: async () => ({}) }, pseudoPod: pod }), circleRootUri: `pseudo-pod://d/circles/${C}`,
  });
  const listed = async (k) => (await p.controlAgent.keyStore.read()).recipients.includes(k);
  return { p, listed, router: createCircleControlAgentRouter(() => p, { refusals }) };
}

describe('no producer yet', () => {
  const removal = async ({ policy, builds = null, reads = async () => policy }) => {
    let prod = null; let built = 0;
    const router = createCircleControlAgentRouter(() => prod, { refusals, policyOf: reads, ensureCirclePod: async () => { built += 1; prod = builds; return prod; } });
    return { ...(await router.removeMember({ webId: 'bea', groupId: C })), built };
  };
  it('a sealed circle whose producer cannot be built: tried, and not changed', async () => {
    expect(await removal({ policy: { storagePosture: 'p2', pod: 'own' } })).toEqual({ keyChange: 'not-changed', built: 1 });
  });
  it('…and one that can: the removal reaches the key', async () => {
    const { p, listed } = await sealed(); const bea = someone(1);
    await p.controlAgent.addMember({ webId: 'bea', publicKey: bea.key });
    expect(await removal({ policy: { storagePosture: 'p2', pod: 'own' }, builds: p })).toMatchObject({ keyChange: 'changed', built: 1 });
    expect(await listed(bea.key)).toBe(false);
  });
  it('a policy that cannot be read is not a no; a circle without a key has nothing to change', async () => {
    expect((await removal({ reads: async () => { throw new Error('away'); } })).keyChange).toBe('not-changed');
    expect((await removal({ policy: { policyPending: true } })).keyChange).toBe('not-changed');
    expect((await removal({ policy: { storagePosture: 'p0', pod: 'none' } })).keyChange).toBe('not-here');
  });
});

describe('by the key file', () => {
  it('a key in the file that nobody noted: never "changed" while it is there', async () => {
    const { p, listed, router } = await sealed(); const bea = someone(1);
    await p.controlAgent.grantRecipient({ publicKey: bea.key });
    expect((await router.removeMember({ webId: 'bea', groupId: C })).keyChange, 'nothing names the key').toBe('not-changed');
    expect(await listed(bea.key)).toBe(true);
    expect((await router.removeMember({ webId: 'bea', groupId: C, addresses: [bea.address] })).keyChange, 'her row names it').toBe('changed');
    expect(await listed(bea.key)).toBe(false);
  });
  it('an address of somebody else on her row does not take their key out', async () => {
    const { p, listed, router } = await sealed(); const bea = someone(1); const cor = someone(2); const dan = someone(3);
    for (const x of [bea, cor, dan]) await p.controlAgent.grantRecipient({ publicKey: x.key });
    await p.keyHolders.note(dan.key, 'dan');   // Dan stands under another address now; his note still says whose this is
    await router.removeMember({ webId: 'bea', groupId: C, addresses: [bea.address, cor.address, dan.address], othersAddresses: [cor.address] });
    expect([await listed(bea.key), await listed(cor.key), await listed(dan.key)]).toEqual([false, true, true]);
  });
});
