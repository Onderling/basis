/**
 * A REMOVAL GIVES NO KEY BACK. The stored key says who holds it. A removal used to add this agent's own member list,
 * which still names a device that was taken out since the agent was built: the removal of somebody else let it read on.
 */
import { describe, it, expect } from 'vitest';
import { createControlAgent, generateKeypair, unwrapGroupKey } from '../src/sealing/index.js';

async function circle() {
  let stored = null;
  const keys = Object.fromEntries(['owner', 'ownerNew', 'bea', 'dan', 'danNew', 'sharedOut'].map((n) => [n, generateKeypair()]));
  const agent = createControlAgent({
    sharing: { grant: async () => {}, revoke: async () => {} }, containerUri: 'https://pod/c/', controllerKey: generateKeypair(),
    keyStore: { read: async () => stored, write: async (r) => { stored = r; } },
    roster: [{ webId: 'owner', publicKey: keys.owner.publicKey, role: 'admin' }, { webId: 'bea', publicKey: keys.bea.publicKey }, { webId: 'dan', publicKey: keys.dan.publicKey }],
  });
  await agent.bootstrap();
  return { agent, keys, opens: (n) => { try { unwrapGroupKey(stored, keys[n].privateKey); return true; } catch { return false; } } };
}

describe('controlAgent: a removal gives the key back to nobody', () => {
  for (const policy of ['graceful', 'ban']) {
    it(`the lost devices taken out before it stay out, a holder outside the circle stays in (${policy})`, async () => {
      const { agent, keys, opens } = await circle();
      for (const [fresh, lost] of [['ownerNew', 'owner'], ['danNew', 'dan']]) {
        await agent.grantRecipient({ publicKey: keys[fresh].publicKey });
        await agent.revokeRecipient({ publicKey: keys[lost].publicKey });
      }
      // somebody outside the circle who was given the key: on no member list, and not the one who goes
      await agent.grantRecipient({ publicKey: keys.sharedOut.publicKey });
      await agent.removeMember({ webId: 'bea', policy });
      expect(Object.fromEntries(Object.keys(keys).map((n) => [n, opens(n)])))
        .toEqual({ owner: false, ownerNew: true, bea: false, dan: false, danNew: true, sharedOut: true });
    });
  }
});
