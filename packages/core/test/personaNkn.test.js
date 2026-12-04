/**
 * A persona's NKN address follows from its secret root under its own label; the card's key and the NKN key prove it, each the other.
 */
import { describe, it, expect } from 'vitest';
import { AgentIdentity, derivePersonaNknSeed, nknAddressOfSeed, signNknCardProof, signNknKeyProof, cardNknAddressHolds, deriveCircleSeed } from '../src/index.js';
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

  it('a card\'s address holds only under both proofs: the card key\'s of the address, the address key\'s of the card key', async () => {
    const card = await AgentIdentity.generate(new VaultMemory());
    const other = await AgentIdentity.generate(new VaultMemory());
    const nknSeed = derivePersonaNknSeed(root);
    const nknAddr = nknAddressOfSeed(nknSeed);
    const nknProof = signNknCardProof(card, nknAddr);
    const nknKeyProof = signNknKeyProof(nknSeed, card.pubKey);
    expect(cardNknAddressHolds({ pubKey: card.pubKey, nknAddr, nknProof, nknKeyProof })).toBe(true);
    expect(cardNknAddressHolds({ pubKey: other.pubKey, nknAddr, nknProof, nknKeyProof })).toBe(false);
    expect(cardNknAddressHolds({ pubKey: card.pubKey, nknAddr: 'f'.repeat(64), nknProof, nknKeyProof })).toBe(false);
    expect(cardNknAddressHolds({ pubKey: card.pubKey, nknAddr, nknKeyProof })).toBe(false);
    // the card key alone: another card names this address under its OWN key's proof, and has no NKN key's proof for it
    expect(cardNknAddressHolds({ pubKey: card.pubKey, nknAddr, nknProof })).toBe(false);
    expect(cardNknAddressHolds({ pubKey: other.pubKey, nknAddr, nknProof: signNknCardProof(other, nknAddr), nknKeyProof })).toBe(false);
    // the NKN key's proof vouches for one card key only
    const otherSeed = derivePersonaNknSeed(new Uint8Array(32).fill(9));
    expect(cardNknAddressHolds({ pubKey: card.pubKey, nknAddr, nknProof, nknKeyProof: signNknKeyProof(otherSeed, card.pubKey) })).toBe(false);
  });
});
