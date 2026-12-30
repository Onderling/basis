/**
 * A PERSONA'S OWN NKN ADDRESS, FROM ITS SECRET, AND THE CARD'S PROOF OF IT.
 *
 * An NKN client IS an address: the address is the public half of the seed the client opens with. A persona's NKN seed
 * is derived from the persona's SECRET material (its circle root, which every device of the persona holds) under its
 * own label, so it follows from nothing anyone else holds: until now a seed was made from the identity's PUBLIC key,
 * so anyone with a chat key could open a client at that person's NKN address and see who wrote to them, and when.
 *
 * The contact card carries the persona's NKN address with TWO proofs, one each way: the card's key (the persona's chat
 * key, `pubKey` on the card) signs (that key, NKN address), and the NKN key (the address IS its public key) signs the
 * same pair under its own label. A reader takes the address only when both verify. The card key's proof alone says
 * only that the card's holder claims the address: anyone's card could name someone else's, and what then arrives from
 * that address would be taken as theirs. The NKN key's proof says the address's holder vouches for the card key.
 */
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { ed25519KeyPairFromSeed, ed25519Sign } from '../crypto/ed25519Sign.js';
import { AgentIdentity } from './AgentIdentity.js';
import { encode as b64encode } from '../crypto/b64.js';

const _NKN_SALT = new TextEncoder().encode('onderling-persona-nkn-v1');
const _NKN_INFO = new TextEncoder().encode('onderling-identity-v1:nkn');

/**
 * The persona's NKN seed: 32 bytes from its secret root under the NKN label.
 * @param {Uint8Array} rootSeed  the persona's secret root (`circleRoot.seed`), never a public key
 * @returns {Uint8Array}
 */
export function derivePersonaNknSeed(rootSeed) {
  if (!(rootSeed instanceof Uint8Array) || rootSeed.length !== 32) throw new Error('derivePersonaNknSeed: rootSeed must be a 32-byte Uint8Array');
  return hkdf(sha256, rootSeed, _NKN_SALT, _NKN_INFO, 32);
}

/** The NKN address a seed opens at (64 lowercase hex: the Ed25519 public key of the seed, as nkn-sdk makes it). */
export function nknAddressOfSeed(seed) {
  if (!(seed instanceof Uint8Array) || seed.length !== 32) throw new Error('nknAddressOfSeed: seed must be 32 bytes');
  return Array.from(ed25519KeyPairFromSeed(seed).publicKey).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** What the card's key signs for its NKN address. */
export function nknCardMessage(cardKey, nknAddr) {
  return `onderling-nkn-card-v1|${String(cardKey)}|${String(nknAddr)}`;
}

/** The card key's proof of the persona's NKN address (base64url). */
export function signNknCardProof(identity, nknAddr) {
  return b64encode(identity.sign(nknCardMessage(identity.pubKey, nknAddr)));
}

/** What the NKN key signs for the card key: the same pair under its own label (a signature is never reused across roles). */
export function nknKeyMessage(cardKey, nknAddr) {
  return `onderling-nkn-key-v1|${String(cardKey)}|${String(nknAddr)}`;
}

/**
 * The NKN key's proof that it vouches for the card key (base64url): signed with the persona's NKN seed.
 * @param {Uint8Array} nknSeed  the persona's NKN seed (`derivePersonaNknSeed`)
 * @param {string} cardKey      the card's key (`pubKey` on the card)
 */
export function signNknKeyProof(nknSeed, cardKey) {
  const kp = ed25519KeyPairFromSeed(nknSeed);
  const nknAddr = nknAddressOfSeed(nknSeed);
  return b64encode(ed25519Sign(new TextEncoder().encode(nknKeyMessage(cardKey, nknAddr)), kp.secretKey));
}

const hexToBytes = (h) => Uint8Array.from(h.match(/../g).map((x) => parseInt(x, 16)));

/**
 * Whether a card's NKN address is the card's own: the card key's proof verifies against the card's key, AND the NKN
 * key's proof verifies against the address (its public key).
 * @param {{pubKey?: string, nknAddr?: string, nknProof?: string, nknKeyProof?: string}} card
 */
export function cardNknAddressHolds(card) {
  const { pubKey, nknAddr, nknProof, nknKeyProof } = card ?? {};
  if (typeof nknAddr !== 'string' || !/^[0-9a-f]{64}$/.test(nknAddr)) return false;
  if (typeof pubKey !== 'string' || typeof nknProof !== 'string' || typeof nknKeyProof !== 'string') return false;
  try {
    if (AgentIdentity.verify(nknCardMessage(pubKey, nknAddr), nknProof, pubKey) !== true) return false;
    return AgentIdentity.verify(nknKeyMessage(pubKey, nknAddr), nknKeyProof, b64encode(hexToBytes(nknAddr))) === true;
  } catch { return false; }
}
