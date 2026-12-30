/**
 * WHICH SEED AN NKN CLIENT OPENS WITH, for both adapters (this package's and @onderling/react-native's).
 *
 * An NKN client IS an address: the address follows from the seed. A seed handed in (`opts.seed`: 32 bytes, or 64 hex)
 * is the address someone else was given (a persona's NKN address on its card), so it is FIXED: a connect that times out
 * with it is not retried without it, because a seedless client answers at an address nobody was given. Without one,
 * the client opens with nkn-sdk's own random seed: never one made from a public key, which would let anyone holding
 * that key open a client at the same address (@onderling/core personaNkn.js derives a persona's from its secret).
 *
 * @param {{ seed?: string|Uint8Array|null }} a
 * @returns {{ seed: string|null, fixed: boolean }}  64 lowercase hex, and whether it may not be dropped on a retry
 */
export function nknClientSeed({ seed = null } = {}) {
  if (seed != null) {
    const hex = seed instanceof Uint8Array ? toHex(seed) : (typeof seed === 'string' ? seed.toLowerCase() : null);
    if (!hex || !/^[0-9a-f]{64}$/.test(hex)) throw new Error('nknClientSeed: a seed is 32 bytes (64 hex)');
    return { seed: hex, fixed: true };
  }
  return { seed: null, fixed: false };
}

function toHex(bytes) { return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join(''); }
