import { describe, it, expect, vi } from 'vitest';
import { createControlAgent } from '../src/sealing/controlAgent.js';
import { generateKeypair } from '../src/sealing/index.js';

// Only the pod's owner writes the circle's group key. A member writes the circle's content but only READS the key
// container: with write there, another app version on a member's device could wrap the key to any key or rotate a
// holder out, and the pod would let it. The binding gate is the pod's access list, so the grant itself is narrowed.
const ROOT = 'https://pod/circle/';
const KEYS = 'https://pod/circle/.keys/';
function setup() {
  const calls = [];
  const sharing = {
    grant: vi.fn(async (o) => { calls.push(['grant', o.containerUri, o.agent, [...o.modes]]); }),
    revoke: vi.fn(async (o) => { calls.push(['revoke', o.containerUri, o.agent, [...o.modes]]); }),
  };
  let stored = null;
  const keyStore = { read: async () => stored, write: async (r) => { stored = r; } };
  const ca = createControlAgent({ sharing, containerUri: ROOT, keyContainerUri: KEYS, keyStore, controllerKey: generateKeypair() });
  return { ca, calls };
}

describe('controlAgent: the key container is read only for a member', () => {
  it('an admission grants the content read+write and then the key container read only', async () => {
    const { ca, calls } = setup();
    await ca.addMember({ webId: 'a', publicKey: generateKeypair().publicKey, role: 'admin' });
    expect(calls).toEqual([
      ['grant', ROOT, 'a', ['read', 'write']],
      ['grant', KEYS, 'a', ['read']],          // after the container grant: it narrows what that grant passes down
    ]);
    expect(calls.some(([, uri, , modes]) => uri === KEYS && modes.includes('write'))).toBe(false);
  });

  it('a removal takes both away', async () => {
    const { ca, calls } = setup();
    await ca.addMember({ webId: 'a', publicKey: generateKeypair().publicKey, role: 'admin' });
    await ca.addMember({ webId: 'b', publicKey: generateKeypair().publicKey });
    calls.length = 0;
    await ca.removeMember({ webId: 'b' });
    expect(calls).toEqual([['revoke', ROOT, 'b', ['read', 'write']], ['revoke', KEYS, 'b', ['read']]]);
  });

  it('a new pod WebID for a known member moves both grants', async () => {
    const { ca, calls } = setup();
    const k = generateKeypair().publicKey;
    await ca.addMember({ webId: 'a', publicKey: k, role: 'admin', podAgent: 'https://pods.example/a1#me' });
    calls.length = 0;
    await ca.addMember({ webId: 'a', publicKey: k, role: 'admin', podAgent: 'https://pods.example/a2#me' });
    expect(calls).toEqual([
      ['grant', ROOT, 'https://pods.example/a2#me', ['read', 'write']],
      ['grant', KEYS, 'https://pods.example/a2#me', ['read']],
      ['revoke', ROOT, 'https://pods.example/a1#me', ['read', 'write']],
      ['revoke', KEYS, 'https://pods.example/a1#me', ['read']],
    ]);
  });
});
