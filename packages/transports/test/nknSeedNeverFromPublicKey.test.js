// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * NO NKN SEED OR ADDRESS FOLLOWS FROM A PUBLIC KEY. An NKN client IS an address; a seed made from someone's public
 * key lets anyone who holds that key open a client at their address and see who writes to them, and when. A client
 * opens with the seed it is handed (a persona's, derived from its secret) or with none (nkn-sdk's own random one);
 * nothing turns a chat key into an NKN address.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { nknClientSeed } from '../src/index.js';

const PACKAGES = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const NKN_SOURCES = ['transports/src', 'react-native/src/transport', 'secure-agent/src'];

function sourcesUnder(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...sourcesUnder(p));
    else if (/\.(m?js)$/.test(name)) out.push(p);
  }
  return out;
}

describe('no NKN seed or address follows from a public key', () => {
  it('a client handed no seed gets none from the identity', () => {
    const identity = { pubKey: 'x', pubKeyBytes: new Uint8Array(32).fill(7) };
    expect(nknClientSeed({ identity })).toEqual({ seed: null, fixed: false });
  });

  it('no NKN source turns a public key into a seed or an address', () => {
    const offenders = [];
    for (const dir of NKN_SOURCES) {
      for (const file of sourcesUnder(join(PACKAGES, dir))) {
        const src = readFileSync(file, 'utf8');
        if (!/nkn/i.test(src)) continue;
        if (/nknAddressFromChatPubKey/.test(src)) offenders.push(`${file}: nknAddressFromChatPubKey`);
        if (/pubKeyBytes/.test(src) && /seed/i.test(src) && /nkn/i.test(file)) offenders.push(`${file}: pubKeyBytes beside an NKN seed`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
