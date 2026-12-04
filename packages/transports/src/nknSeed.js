/**
 * WHICH SEED AN NKN CLIENT OPENS WITH, for both adapters (this package's and @onderling/react-native's).
 *
 * An NKN client IS an address: the address follows from the seed. A seed handed in (`opts.seed`: 32 bytes, or 64 hex)
 * is the address someone else was given (a persona's NKN address on its card), so it is FIXED: a connect that times out
 * with it is not retried without it, because a seedless client answers at an address nobody was given. Without one,
 * the old rule still holds for now (the identity's public key bytes); the per-persona seed replaces it.
 *
 * @param {{ seed?: string|Uint8Array|null, identity?: { pubKeyBytes?: Uint8Array }|null }} a
 * @returns {{ seed: string|null, fixed: boolean }}  64 lowercase hex, and whether it may not be dropped on a retry
 */
export function nknClientSeed({ seed = null, identity = null } = {}) {
  if (seed != null) {
    const hex = seed instanceof Uint8Array ? toHex(seed) : (typeof seed === 'string' ? seed.toLowerCase() : null);
    if (!hex || !/^[0-9a-f]{64}$/.test(hex)) throw new Error('nknClientSeed: a seed is 32 bytes (64 hex)');
    return { seed: hex, fixed: true };
  }
  const bytes = identity?.pubKeyBytes;
  return { seed: bytes ? toHex(bytes) : null, fixed: false };
}

function toHex(bytes) { return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join(''); }
