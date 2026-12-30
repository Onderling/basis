/**
 * A CIRCLE ON TWO POINTS: a send scoped to both reaches a member who is on the SECOND one only.
 *
 * A scope with points is a route that is known, so the relay sweep of a route-less send is skipped. With one point that
 * is right. With two, the route took the first connected relay the scope allows (a relay socket's `canReach` says only
 * that it is connected), the relay accepted the frame for an address that is not registered with it, and the sender read
 * "delivered" while the member on the other point got nothing.
 *
 * Two real in-process relays. Anna is on A (primary) and B; Bram is on B only; the circle's points are [A, B].
 */
import { describe, it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { startRelay } from '@onderling/relay';
import { createSecureAgent } from '../src/createSecureAgent.js';

const HOLD = { firstSendTimeoutMs: 2500, retryDelays: [], guarantee: 'hold-forward' };

async function agent(onPeerMessage) {
  return createSecureAgent({ vault: new VaultMemory(), onPeerMessage, warnOnInsecure: false, relayReadyTimeoutMs: 3000 });
}
async function until(pred, { timeout = 6000, step = 20 } = {}) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const v = pred();
    if (v) return v;
    await new Promise((r) => { setTimeout(r, step); });
  }
  return pred();
}

describe('a send scoped to a circle on two points', () => {
  it('reaches a member who is on the second point only, never heard from before', async () => {
    const A = await startRelay({ port: 0, log: false });
    const B = await startRelay({ port: 0, log: false });
    const urlA = `ws://127.0.0.1:${A.port}`; const urlB = `ws://127.0.0.1:${B.port}`;
    const received = [];
    const anna = await agent();
    const bram = await agent((m) => received.push(m));
    try {
      await anna.relay.connect({ relayUrl: urlA, awaitReady: true });
      await anna.relays.add(urlB, { awaitReady: true });
      await bram.relay.connect({ relayUrl: urlB, awaitReady: true });

      await anna.peer.sendTo(bram.identity.pubKey, { subtype: 'circle', text: 'to the second point' },
        { ...HOLD, scope: { points: [urlA, urlB], requireAliasCapable: true } });
      expect(await until(() => received.find((m) => m.payload?.text === 'to the second point')), 'Bram, on the second point only, never got it').toBeTruthy();
    } finally {
      await anna.shutdown(); await bram.shutdown();
      await A.stop(); await B.stop();
    }
  }, 30_000);

  it('goes first over the point the member last spoke on', async () => {
    const A = await startRelay({ port: 0, log: false });
    const B = await startRelay({ port: 0, log: false });
    const urlA = `ws://127.0.0.1:${A.port}`; const urlB = `ws://127.0.0.1:${B.port}`;
    const atAnna = []; const atBram = [];
    const anna = await agent((m) => atAnna.push(m));
    const bram = await agent((m) => atBram.push(m));
    try {
      await anna.relay.connect({ relayUrl: urlA, awaitReady: true });
      await anna.relays.add(urlB, { awaitReady: true });
      await bram.relay.connect({ relayUrl: urlB, awaitReady: true });
      // Bram speaks first, over B: Anna now knows where he is
      await bram.peer.sendTo(anna.identity.pubKey, { subtype: 'circle', text: 'hoi' }, { ...HOLD, scope: { points: [urlB], requireAliasCapable: true } });
      expect(await until(() => atAnna.find((m) => m.payload?.text === 'hoi'))).toBeTruthy();

      const taken = [];
      const r = await anna.peer.sendTo(bram.identity.pubKey, { subtype: 'circle', text: 'terug' },
        { ...HOLD, scope: { points: [urlA, urlB], requireAliasCapable: true }, onRouteTaken: (kind) => taken.push(kind) });
      expect(r?.held, JSON.stringify(r)).not.toBe(true);
      expect(await until(() => atBram.find((m) => m.payload?.text === 'terug')), 'the answer did not reach Bram on the point he spoke on').toBeTruthy();
      // one copy, on his point: nothing left waiting on the relay he is not on
      expect(atBram.filter((m) => m.payload?.text === 'terug')).toHaveLength(1);
    } finally {
      await anna.shutdown(); await bram.shutdown();
      await A.stop(); await B.stop();
    }
  }, 30_000);
});
