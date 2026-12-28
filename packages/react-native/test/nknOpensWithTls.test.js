/**
 * THE PHONE'S NKN CLIENT OPENS WITH TLS. nkn-sdk decides ws:// or wss:// by `tls`, and without it by the page's own
 * scheme (`window.location.protocol`), which a phone has none of: so on the phone it dialled its nodes at ws://<ip> and
 * asked their http:// RPC, plain text the network security config of a build a person installs refuses
 * (android/app/src/main/res/xml/network_security_config.xml). With `tls: true` the seed RPC is https://, the nodes
 * are reached at wss:// (getWssAddr) and no http:// node RPC is taken up. A fake nkn library records the options.
 */
import { describe, it, expect } from 'vitest';
import { NknTransport } from '../src/transport/NknTransport.js';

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

describe('the phone opens its NKN client with tls', () => {
  it('as a MultiClient and as a single Client', async () => {
    for (const multiClient of [true, false]) {
      const { lib, opened } = fakeNkn();
      const tx = new NknTransport({ identity, nknLib: lib, multiClient });
      await tx.connect();
      expect(opened[0].tls, `multiClient ${multiClient}`).toBe(true);
      await tx.disconnect();
    }
  });
});
