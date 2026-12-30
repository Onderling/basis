/**
 * NKN'S TLS IS SET IN ONE PLACE: `NKN_DIALS_TLS` in this adapter, the one the phone runs (through
 * @onderling/secure-agent). The client opens with `tls: true` exactly when the constant says so; otherwise `tls` is
 * left out, so nkn-sdk decides by the page (an https page dials wss and may use WebRTC; `tls: false` outright would turn
 * both off). scripts/lint-android-release-surface.mjs reads the same constant: the phone's network security config may
 * allow plain text only while it is false. A fake nkn library records the options.
 */
import { describe, it, expect } from 'vitest';
import { NknTransport, NKN_DIALS_TLS } from '../src/NknTransport.js';

const identity = { pubKey: 'x', pubKeyBytes: new Uint8Array(32).fill(7), sign: () => new Uint8Array(64) };

function fakeNkn() {
  const opened = [];
  class Client {
    constructor(opts) { this.opts = opts; this.handlers = {}; opened.push(opts); this.addr = 'f'.repeat(64); setTimeout(() => this.handlers.connect?.(), 1); }
    on(ev, fn) { this.handlers[ev] = fn; }
    onConnect(fn) { this.handlers.connect = fn; }
    onMessage(fn) { this.handlers.message = fn; }
    close() {}
  }
  return { lib: { Client, MultiClient: Client }, opened };
}

describe('the NKN client opens with tls exactly when NKN_DIALS_TLS says so', () => {
  it('is a boolean', () => {
    expect(typeof NKN_DIALS_TLS).toBe('boolean');
  });

  it('as a MultiClient and as a single Client', async () => {
    for (const multiClient of [true, false]) {
      const { lib, opened } = fakeNkn();
      const tx = new NknTransport({ identity, nknLib: lib, preferMultiClient: multiClient, multiClient });
      await tx.connect();
      if (NKN_DIALS_TLS) expect(opened[0].tls, `multiClient ${multiClient}`).toBe(true);
      else expect('tls' in opened[0], `multiClient ${multiClient}: tls is left to nkn-sdk`).toBe(false);
      await tx.disconnect();
    }
  });
});
