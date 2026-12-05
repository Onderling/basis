import { describe, it, expect, vi } from 'vitest';
import { createControlAgent } from '../src/sealing/controlAgent.js';
import { generateKeypair } from '../src/sealing/index.js';

// Only the pod's owner writes the circle's group key. A member writes the circle's content but only READS the key
// container: with write there, another app version on a member's device could wrap the key to any key or rotate a
// holder out, and the pod would let it. An allow on the key container cannot narrow the container's grant (allows add
// up on a pod), so the sharing makes the key container owner-write-only once, before anyone is granted anything.
const ROOT = 'https://pod/circle/';
const KEYS = 'https://pod/circle/.keys/';
function setup({ ownerOnly = true, failOnce = false } = {}) {
  const calls = [];
  let fail = failOnce;
  const sharing = {
    grant: vi.fn(async (o) => { calls.push(['grant', o.containerUri, o.agent, [...o.modes]]); }),
    revoke: vi.fn(async (o) => { calls.push(['revoke', o.containerUri, o.agent, [...o.modes]]); }),
    ...(ownerOnly ? { ownerOnly: vi.fn(async (o) => { if (fail) { fail = false; throw new Error('pod said no'); } calls.push(['ownerOnly', o.containerUri]); }) } : {}),
  };
  let stored = null;
  const keyStore = { read: async () => stored, write: async (r) => { stored = r; } };
  const ca = createControlAgent({ sharing, containerUri: ROOT, keyContainerUri: KEYS, keyStore, controllerKey: generateKeypair() });
  return { ca, calls, sharing };
}

describe('controlAgent: the key container is the owner\'s alone to write', () => {
  it('before the first grant the key container is made owner-only, once; a member is granted the container only', async () => {
    const { ca, calls } = setup();
    await ca.addMember({ webId: 'a', publicKey: generateKeypair().publicKey, role: 'admin' });
    await ca.addMember({ webId: 'b', publicKey: generateKeypair().publicKey });
    expect(calls).toEqual([
      ['ownerOnly', KEYS],
      ['grant', ROOT, 'a', ['read', 'write']],
      ['grant', ROOT, 'b', ['read', 'write']],
    ]);
  });

  it('a removal takes the container grant away; the key container stays owner-only', async () => {
    const { ca, calls } = setup();
    await ca.addMember({ webId: 'a', publicKey: generateKeypair().publicKey, role: 'admin' });
    await ca.addMember({ webId: 'b', publicKey: generateKeypair().publicKey });
    calls.length = 0;
    await ca.removeMember({ webId: 'b' });
    expect(calls).toEqual([['revoke', ROOT, 'b', ['read', 'write']]]);
  });

  it('when the pod refuses to make it owner-only, nobody is granted; the next join tries again', async () => {
    const { ca, calls } = setup({ failOnce: true });
    await expect(ca.addMember({ webId: 'a', publicKey: generateKeypair().publicKey, role: 'admin' })).rejects.toThrow(/pod said no/);
    expect(calls.filter(([k]) => k === 'grant')).toEqual([]);
    await ca.addMember({ webId: 'a', publicKey: generateKeypair().publicKey, role: 'admin' });
    expect(calls).toEqual([['ownerOnly', KEYS], ['grant', ROOT, 'a', ['read', 'write']]]);
  });
});
