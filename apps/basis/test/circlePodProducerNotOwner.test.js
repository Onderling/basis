/**
 * On a central-pod circle a member's device reaches the circle's root on the founder's pod. It must not write the
 * circle's key resource there on its own: not restore its vault's copy over the pod's (a stale copy would undo a
 * rotation), and not mint a first key (a rival to the founder's). It reads what the founder wrote.
 */
import { describe, it, expect } from 'vitest';
import { produceWithPair } from './support/deviceSealingKeyPair.js';
import { createCircleControlAgentRouter } from '../src/v2/circlePodProducer.js';
import { generateKeypair, PodClient } from '@onderling/pod-client';
import { createPseudoPod, createMemoryBackend } from '@onderling/pseudo-pod';

class MemVault { #m = new Map(); async get(k) { return this.#m.get(k); } async set(k, v) { this.#m.set(k, String(v)); } async delete(k) { this.#m.delete(k); } }
function spyPod() {
  const m = new Map(); const writes = [];
  return {
    writes, m,
    client: {
      read: async (uri) => { if (!m.has(uri)) { const e = new Error('nf'); e.code = 'NOT_FOUND'; throw e; } return { content: m.get(uri) }; },
      write: async (uri, body) => { writes.push(uri); m.set(uri, typeof body === 'string' ? body : JSON.stringify(body)); },
      list: async () => [],
    },
  };
}
const ROOT = 'https://ann.pod/circles/c1';

describe('a producer that does not own the circle root', () => {
  it('writes no key resource at boot — neither a restored copy nor a fresh key', async () => {
    const vault = new MemVault();
    await vault.set('basis.circle-groupkey:c1', JSON.stringify({ version: 1, stale: true }));
    const pod = spyPod();
    await produceWithPair({ circleId: 'c1', storagePosture: 'p2', vault, generateKeypair, makePodClient: () => pod.client, circleRootUri: ROOT, ownsRoot: false });
    expect(pod.writes.filter((u) => u.includes('/.keys/'))).toEqual([]);
  });

  it('the owner still restores and bootstraps as before', async () => {
    const pod = spyPod();
    await produceWithPair({ circleId: 'c1', storagePosture: 'p2', vault: new MemVault(), generateKeypair, makePodClient: () => pod.client, circleRootUri: ROOT });
    expect(pod.writes.some((u) => u === `${ROOT}/.keys/group.json`)).toBe(true);
  });

  // ONLY THE DEVICE THAT OWNS THE ROOT CHANGES THE KEY ON A MEMBERSHIP EVENT. Every device hears a join; a member's
  // device that holds the key could wrap it for the newcomer and write the file (members may write the container), and
  // then fail on the access grant only the owner can make: a key file written by a member, or a race the owner loses.
  it('a member\'s device, and an admin\'s that is not the owner, do not write the key file on a join or a leave', async () => {
    // one pod (it answers with ETags, as a real one does: a key write is conditional), reached by two devices
    const pseudoPod = createPseudoPod({ backend: createMemoryBackend(), mode: 'standalone', deviceId: 'circle-c1' });
    const clientFor = (writes) => {
      const client = new PodClient({ podRoot: 'pseudo-pod://circle-c1/', auth: { getAuthHeaders: async () => ({}) }, pseudoPod });
      const write = client.write.bind(client);
      client.write = async (uri, ...rest) => { writes.push(uri); return write(uri, ...rest); };
      return client;
    };
    const ownerWrites = []; const memberWrites = [];
    const owner = await produceWithPair({ circleId: 'c1', storagePosture: 'p2', vault: new MemVault(), generateKeypair, makePodClient: () => clientFor(ownerWrites) });
    const member = await produceWithPair({ circleId: 'c1', storagePosture: 'p2', vault: new MemVault(), generateKeypair, makePodClient: () => clientFor(memberWrites), ownsRoot: false }, 'bea');
    const keyFile = async () => { const r = await owner.podClient.read(`${owner.circleRootUri}/.keys/group.json`, { decode: 'text' }); return typeof r === 'string' ? r : r?.content; };
    const recipients = async () => JSON.parse(await keyFile()).recipients;
    // the owner admits the member's device: it now HOLDS the key, so it could wrap it for someone else
    const ownerRouter = createCircleControlAgentRouter(() => owner);
    await ownerRouter.addMember({ webId: 'ref:bea', publicKey: (await member.sealingIdentity.publicKey()), role: 'admin', groupId: 'c1' });
    expect(await recipients()).toContain((await member.sealingIdentity.publicKey()));
    const before = await keyFile();

    const memberRouter = createCircleControlAgentRouter(() => member);
    const cato = generateKeypair();
    expect(await memberRouter.addMember({ webId: 'ref:cato', publicKey: cato.publicKey, groupId: 'c1' }), 'not routed: nothing to say').toBeUndefined();
    await memberRouter.removeMember({ webId: 'ref:bea', groupId: 'c1' });
    expect(memberWrites.filter((u) => u.includes('/.keys/')), 'the member\'s device wrote no key file').toEqual([]);
    expect(await keyFile(), 'the key file is as the owner left it').toBe(before);

    // the owner's device, hearing the same join, makes the change
    await ownerRouter.addMember({ webId: 'ref:cato', publicKey: cato.publicKey, groupId: 'c1' });
    expect(await recipients()).toContain(cato.publicKey);
  });

  // A DEVICE GRANT OR REVOKE IS THE OWNER'S TOO. A member's device that holds the key could wrap it to any key, or
  // rotate any holder out, through the device-grained calls: the same write a join is refused. Only the owner's device
  // changes the key file; a member's new address reaches it through the address announce the owner hears.
  it('a member\'s device does not grant or revoke a device key in the key file', async () => {
    const pseudoPod = createPseudoPod({ backend: createMemoryBackend(), mode: 'standalone', deviceId: 'circle-c1' });
    const clientFor = (writes) => {
      const client = new PodClient({ podRoot: 'pseudo-pod://circle-c1/', auth: { getAuthHeaders: async () => ({}) }, pseudoPod });
      const write = client.write.bind(client);
      client.write = async (uri, ...rest) => { writes.push(uri); return write(uri, ...rest); };
      return client;
    };
    const ownerWrites = []; const memberWrites = [];
    const owner = await produceWithPair({ circleId: 'c1', storagePosture: 'p2', vault: new MemVault(), generateKeypair, makePodClient: () => clientFor(ownerWrites) });
    const member = await produceWithPair({ circleId: 'c1', storagePosture: 'p2', vault: new MemVault(), generateKeypair, makePodClient: () => clientFor(memberWrites), ownsRoot: false }, 'bea');
    const keyFile = async () => { const r = await owner.podClient.read(`${owner.circleRootUri}/.keys/group.json`, { decode: 'text' }); return typeof r === 'string' ? r : r?.content; };
    const recipients = async () => JSON.parse(await keyFile()).recipients;
    const ownerRouter = createCircleControlAgentRouter(() => owner);
    await ownerRouter.addMember({ webId: 'ref:bea', publicKey: (await member.sealingIdentity.publicKey()), role: 'member', groupId: 'c1' });
    const before = await keyFile();

    const memberRouter = createCircleControlAgentRouter(() => member);
    const stranger = generateKeypair();
    expect(await memberRouter.grantRecipient({ publicKey: stranger.publicKey, groupId: 'c1', ownerWebId: 'ref:bea' }), 'a grant: not routed').toBeNull();
    expect(await memberRouter.grantRecipient({ publicKey: stranger.publicKey, groupId: 'c1', ownDevice: true }), 'an own-device grant: not routed').toBeNull();
    expect(await memberRouter.revokeRecipient({ publicKey: (await owner.sealingIdentity.publicKey()), groupId: 'c1', policy: 'ban' }), 'a revoke: not routed').toBeNull();
    expect(memberWrites.filter((u) => u.includes('/.keys/')), 'the member\'s device wrote no key file').toEqual([]);
    expect(await keyFile(), 'the key file is as the owner left it').toBe(before);

    // the owner's device makes the same grant
    const out = await ownerRouter.grantRecipient({ publicKey: stranger.publicKey, groupId: 'c1', ownDevice: true });
    expect(out?.granted).toBe(true);
    expect(await recipients()).toContain(stranger.publicKey);
  });
});
