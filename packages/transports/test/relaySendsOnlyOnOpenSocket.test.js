/**
 * THE RELAY TRANSPORT WRITES A SEND ONLY ON AN OPEN SOCKET. A socket that is closing (or closed) while its close event
 * has not come yet still had a resolved connect promise, and `ws.send` on it drops the frame without a word (the browser,
 * React Native and the `ws` package all do): the send resolved, its caller counted it as gone, and an item added in that
 * moment showed no line at all. It is refused instead, with the words a send while offline gets, so the caller holds it.
 *
 * The socket here is the real `ws` client with one change: the test can put it in CLOSING without its close event, the
 * moment a phone that lost its network sits in.
 */
import { describe, it, expect, afterEach } from 'vitest';
import WsModule, { WebSocketServer } from 'ws';
import { randomBytes } from 'node:crypto';
import { AgentIdentity, newAddressChallenge, verifyAddressPossession } from '@onderling/core';
import { RelayTransport } from '../src/RelayTransport.js';

const throwawayVault = () => { const m = new Map(); return { get: async (k) => m.get(k) ?? null, set: async (k, v) => { m.set(k, v); } }; };
async function waitFor(pred, ms = 10_000) {
  const t0 = Date.now();
  while (!pred()) { if (Date.now() - t0 > ms) throw new Error(`timeout (${ms}ms)`); await new Promise((r) => setTimeout(r, 20)); }
}

const BaseWs = WsModule.WebSocket ?? WsModule;
class StallableWs extends BaseWs {
  static last = null;
  stalled = false;
  dropped = 0;
  constructor(...a) { super(...a); StallableWs.last = this; }
  get readyState() { return this.stalled ? 2 : super.readyState; }
  send(data, ...rest) { if (this.stalled) { this.dropped += 1; return; } return super.send(data, ...rest); }
}

function relayStandIn() {
  const wss = new WebSocketServer({ port: 0 });
  const state = { sends: 0 };
  wss.on('connection', (ws, req) => {
    const open = new Map();
    ws.on('message', (raw) => {
      let msg; try { msg = JSON.parse(raw); } catch { return; }
      if (msg.type === 'register') { const nonce = newAddressChallenge(); open.set(nonce, msg.address); ws.send(JSON.stringify({ type: 'challenge', address: msg.address, nonce })); return; }
      if (msg.type === 'register-proof') {
        const address = open.get(msg.nonce); open.delete(msg.nonce);
        if (address !== msg.address || !verifyAddressPossession({ ...msg, isOwnRelayName: (n) => n === req?.headers?.host })) return;
        ws.send(JSON.stringify({ type: 'registered', address })); return;
      }
      if (msg.type === 'send') state.sends += 1;
    });
  });
  state.url = `ws://127.0.0.1:${wss.address().port}`;
  state.stop = () => new Promise((r) => wss.close(r));
  return state;
}

let relay; let tx; const hadWs = globalThis.WebSocket;
afterEach(async () => {
  if (StallableWs.last) StallableWs.last.stalled = false;
  try { await tx?.disconnect(); } catch { /* */ }
  await relay?.stop(); relay = null; tx = null;
  globalThis.WebSocket = hadWs;
});

describe('the relay transport writes a send only on an open socket', () => {
  it('a send on a socket that is closing, its close event not yet come, is refused as offline, not dropped', async () => {
    globalThis.WebSocket = StallableWs;
    relay = relayStandIn();
    const identity = await AgentIdentity.fromSeed(new Uint8Array(randomBytes(32)), throwawayVault());
    tx = new RelayTransport({ relayUrl: relay.url, identity });
    await tx.connect();
    await tx.sendOneWay('x'.repeat(43), { n: 1 });
    await waitFor(() => relay.sends === 1);
    StallableWs.last.stalled = true;
    const outcome = await tx.sendOneWay('x'.repeat(43), { n: 2 }).then(() => 'resolved', (err) => `refused: ${err?.message ?? err}`);
    expect(StallableWs.last.dropped, 'frames written to the closing socket (and lost)').toBe(0);
    expect(outcome).toMatch(/refused: .*not connected/i);
  }, 20_000);
});
