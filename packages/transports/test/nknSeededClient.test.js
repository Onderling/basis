/**
 * AN NKN CLIENT OPENS WITH A SEED IT IS HANDED, AND STOPS AND STARTS AGAIN AT THE SAME ADDRESS (this adapter; the React Native one has the same test in its package).
 * A handed seed is the address someone was given (a persona's NKN address on its card): a slow connect is never
 * retried without it, since a seedless client answers at an address nobody was given. A fake nkn library stands in
 * for the network: it records the seed each client opens with, and connects, or never does.
 */
import { describe, it, expect } from 'vitest';
import nacl from 'tweetnacl';
import { NknTransport } from '../src/NknTransport.js';
import { nknClientSeed } from '../src/index.js';

const SEED = 'ab'.repeat(32);
const addrOf = (hex) => Array.from(nacl.sign.keyPair.fromSeed(Uint8Array.from(hex.match(/../g).map((h) => parseInt(h, 16)))).publicKey).map((b) => b.toString(16).padStart(2, '0')).join('');
const identity = { pubKey: 'x', pubKeyBytes: new Uint8Array(32).fill(7), sign: () => new Uint8Array(64) };

function fakeNkn({ connects = true } = {}) {
  const opened = [];
  class Client {
    constructor(opts) {
      this.opts = opts; this.handlers = {}; opened.push(opts.seed ?? null);
      this.addr = opts.seed ? addrOf(opts.seed) : 'f'.repeat(64);
      if (connects) setTimeout(() => this.handlers.connect?.(), 1);
    }
    on(ev, fn) { this.handlers[ev] = fn; }
    onConnect(fn) { this.handlers.connect = fn; }
    onMessage(fn) { this.handlers.message = fn; }
    close() {}
  }
  return { lib: { Client, MultiClient: Client }, opened };
}

for (const [name, Ctor] of [['web/node', NknTransport]]) {
  describe(`${name}: an NKN client with a handed seed`, () => {
    it('opens at the seed\'s address, stops, and starts again at the same address', async () => {
      const { lib, opened } = fakeNkn();
      const tx = new Ctor({ identity, nknLib: lib, seed: SEED, preferMultiClient: false, multiClient: false });
      await tx.connect();
      expect(tx.address).toBe(addrOf(SEED));
      await tx.disconnect();
      expect(tx.address).toBeNull();
      await tx.connect();
      expect(tx.address).toBe(addrOf(SEED));
      expect(opened).toEqual([SEED, SEED]);
    });

    it('a slow connect with a handed seed is never retried without it: it fails', async () => {
      const { lib, opened } = fakeNkn({ connects: false });
      const tx = new Ctor({ identity, nknLib: lib, seed: SEED, preferMultiClient: false, multiClient: false, connectTimeout: 20, warnAfter: 10 });
      await expect(tx.connect()).rejects.toThrow(/timed out/);
      expect(opened.every((s) => s === SEED)).toBe(true);
    });
  });
}

describe('the seed rule', () => {
  it('a handed seed is fixed; bytes and hex give the same seed; a malformed one is refused', () => {
    expect(nknClientSeed({ seed: SEED, identity })).toEqual({ seed: SEED, fixed: true });
    expect(nknClientSeed({ seed: new Uint8Array(32).fill(0xab) })).toEqual({ seed: SEED, fixed: true });
    expect(() => nknClientSeed({ seed: 'abc' })).toThrow();
    expect(nknClientSeed({ identity }).fixed).toBe(false);
  });
});
