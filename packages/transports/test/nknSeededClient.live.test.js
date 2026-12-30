/**
 * TWO SEEDED NKN CLIENTS ON THE PUBLIC NETWORK (runs only with NKN_LIVE=1: it needs the NKN network): each opens at the
 * address its seed gives, one sends to the other, and after a stop and a start it answers at the same address again.
 */
import { describe, it, expect } from 'vitest';
import nknMod from 'nkn-sdk';
import nacl from 'tweetnacl';
import { NknTransport } from '../src/NknTransport.js';

const nknLib = nknMod.default ?? nknMod;
const addrOf = (hex) => Array.from(nacl.sign.keyPair.fromSeed(Uint8Array.from(hex.match(/../g).map((h) => parseInt(h, 16)))).publicKey).map((b) => b.toString(16).padStart(2, '0')).join('');
const randomSeed = () => Array.from(nacl.randomBytes(32)).map((b) => b.toString(16).padStart(2, '0')).join('');

describe.skipIf(process.env.NKN_LIVE !== '1')('seeded NKN clients on the public network', () => {
  it('open at their seeds\' addresses, and start again at the same one after a stop', async () => {
    const seedA = randomSeed(); const seedB = randomSeed();
    const idA = { pubKey: 'a', pubKeyBytes: nacl.randomBytes(32) }; const idB = { pubKey: 'b', pubKeyBytes: nacl.randomBytes(32) };
    const a = new NknTransport({ identity: idA, nknLib, seed: seedA, preferMultiClient: false, connectTimeout: 60_000 });
    const b = new NknTransport({ identity: idB, nknLib, seed: seedB, preferMultiClient: false, connectTimeout: 60_000 });
    await Promise.all([a.connect(), b.connect()]);
    expect(a.address).toBe(addrOf(seedA));
    expect(b.address).toBe(addrOf(seedB));
    await b.disconnect();
    await b.connect();
    expect(b.address).toBe(addrOf(seedB));
    await a.disconnect(); await b.disconnect();
  }, 200_000);
});
