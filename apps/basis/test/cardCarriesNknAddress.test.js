/**
 * A CARD CARRIES ITS PERSONA'S OWN NKN ADDRESS, proven by the card's key, and it is the address the persona's NKN client
 * opens at. Not an address anyone could compute from the card's public key; and none under the publication lock.
 */
import { describe, it, expect } from 'vitest';
import nacl from 'tweetnacl';
import { VaultMemory, RootKeyStoreVault } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { b64decode, cardNknAddressHolds } from '@onderling/core';
import { createRealHouseholdAgent } from '../src/web/realAgent.js';
import { decodeContactCard } from '../src/v2/contactCardLink.js';

function deviceStorage() {
  const vaults = new Map();
  const vaultFor = (prefix) => { if (!vaults.has(prefix)) vaults.set(prefix, new VaultMemory()); return vaults.get(prefix); };
  const ownerRootVault = new VaultMemory();
  return { vaultFor, ownerRootVault, rootKeyStore: new RootKeyStoreVault({ vault: ownerRootVault }), chatVault: new VaultMemory(), registryBackend: createMemoryBackend() };
}
const hexAddrOfKey = (b64) => Array.from(nacl.sign.keyPair.fromSeed(b64decode(b64)).publicKey).map((b) => b.toString(16).padStart(2, '0')).join('');
const card = async (agent, args = {}) => decodeContactCard((await agent.callSkill('pinboard', 'getContactShareQr', args))?.payload);

describe('the card carries the persona\'s own NKN address', () => {
  it('proven by the card key, not computable from it, stable across asks', { timeout: 120_000 }, async () => {
    const agent = await createRealHouseholdAgent({ seedHousehold: false, ...deviceStorage() });
    const c = await card(agent);
    expect(c.nknAddr).toMatch(/^[0-9a-f]{64}$/);
    expect(cardNknAddressHolds(c)).toBe(true);
    expect(c.nknAddr).not.toBe(hexAddrOfKey(c.pubKey));
    expect((await card(agent)).nknAddr).toBe(c.nknAddr);
  });

  it('none under the publication lock', { timeout: 120_000 }, async () => {
    const agent = await createRealHouseholdAgent({ seedHousehold: false, shareNknAddress: false, ...deviceStorage() });
    const c = await card(agent);
    expect(c.pubKey).toBeTruthy();
    expect(c.nknAddr).toBeUndefined();
    expect(c.nknProof).toBeUndefined();
  });
});
