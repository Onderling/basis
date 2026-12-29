/**
 * THE AGENT SAYS WHEN ITS RELAY FACT CHANGES (`relays.onChange`), over a real socket: the boot does not wait for the relay
 * socket, so a host that shows "connected" read it before the socket opened and kept saying "not connected". It hears
 * the socket open, the socket drop (the relay went away) and a relay dropped by hand.
 */
import { describe, it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { startRelay } from '@onderling/relay';
import { createSecureAgent } from '../src/createSecureAgent.js';

const connected = (a) => a.relays.list().some((r) => r.connected === true);
const until = async (p, ms = 3000) => { const t0 = Date.now(); while (!p()) { if (Date.now() - t0 > ms) return false; await new Promise((r) => setTimeout(r, 20)); } return true; };

describe('the agent says when its relay fact changes', () => {
  it('a boot that does not wait for the socket is told when it opens, and when it drops', async () => {
    const R = await startRelay({ port: 0, log: false });
    const a = await createSecureAgent({ vault: new VaultMemory(), warnOnInsecure: false });
    const seen = [];
    const off = a.relays.onChange(() => seen.push(connected(a)));
    try {
      await a.relay.connect({ relayUrl: `ws://127.0.0.1:${R.port}` });   // the boot's connect: does not wait
      expect(await until(() => seen.includes(true)), 'told the socket opened').toBe(true);
      await R.stop();
      expect(await until(() => seen.at(-1) === false), 'told the socket dropped').toBe(true);
    } finally { off(); await a.shutdown(); await R.stop?.().catch?.(() => {}); }
  }, 15_000);

  it('dropping the relay by hand is told, and an unsubscribed listener hears nothing', async () => {
    const R = await startRelay({ port: 0, log: false });
    const a = await createSecureAgent({ vault: new VaultMemory(), warnOnInsecure: false, relayReadyTimeoutMs: 3000 });
    let told = 0;
    let after = 0;
    const off = a.relays.onChange(() => { told += 1; });
    try {
      await a.relay.connect({ relayUrl: `ws://127.0.0.1:${R.port}`, awaitReady: true });
      const atOpen = told;
      await a.relay.disconnect();
      expect(told).toBeGreaterThan(atOpen);
      off();
      a.relays.onChange(() => { after += 1; })();
      await a.relay.connect({ relayUrl: `ws://127.0.0.1:${R.port}`, awaitReady: true });
      const t = told;
      await a.relay.disconnect();
      expect(told).toBe(t);
      expect(after).toBe(0);
    } finally { await a.shutdown(); await R.stop?.(); }
  }, 15_000);
});
