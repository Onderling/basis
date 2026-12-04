/**
 * A persona's NKN address follows from its secret root under its own label, and the card's key proves it.
 */
import { describe, it, expect } from 'vitest';
import { AgentIdentity, derivePersonaNknSeed, nknAddressOfSeed, signNknCardProof, cardNknAddressHolds, deriveCircleSeed } from '../src/index.js';
import { VaultMemory } from '@onderling/vault';

const root = new Uint8Array(32).fill(3);

describe('the persona NKN address', () => {
  it('is the same for the same root, differs per root, and is not the root\'s own key', () => {
    const a = nknAddressOfSeed(derivePersonaNknSeed(root));
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(nknAddressOfSeed(derivePersonaNknSeed(root))).toBe(a);
    expect(nknAddressOfSeed(derivePersonaNknSeed(new Uint8Array(32).fill(4)))).not.toBe(a);
    expect(nknAddressOfSeed(root)).not.toBe(a);
    expect(Buffer.from(derivePersonaNknSeed(root)).equals(Buffer.from(deriveCircleSeed(root, 'x')))).toBe(false);
  });

  it('a card\'s address holds only under the card key\'s own proof', async () => {
    const card = await AgentIdentity.generate(new VaultMemory());
    const other = await AgentIdentity.generate(new VaultMemory());
    const nknAddr = nknAddressOfSeed(derivePersonaNknSeed(root));
    const nknProof = signNknCardProof(card, nknAddr);
    expect(cardNknAddressHolds({ pubKey: card.pubKey, nknAddr, nknProof })).toBe(true);
    expect(cardNknAddressHolds({ pubKey: other.pubKey, nknAddr, nknProof })).toBe(false);
    expect(cardNknAddressHolds({ pubKey: card.pubKey, nknAddr: 'f'.repeat(64), nknProof })).toBe(false);
    expect(cardNknAddressHolds({ pubKey: other.pubKey, nknAddr, nknProof: signNknCardProof(card, nknAddr) })).toBe(false);
    expect(cardNknAddressHolds({ pubKey: card.pubKey, nknAddr })).toBe(false);
  });
});
