/**
 * A relay lets one connection hold so many addresses, and has no frame that gives one back: an address taken off on this
 * side keeps its place there until the connection ends. `renewSocket` goes over to a new connection with what is still
 * ours, the old one closed only when the new one holds every address.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { WebSocket as NodeSocket } from 'ws';
import { AgentIdentity } from '@onderling/core';
import { RelayTransport } from '@onderling/transports';
import { startRelay } from '../src/server.js';

const vault = () => { const m = new Map(); return { get: async (k) => m.get(k) ?? null, set: async (k, v) => { m.set(k, v); } }; };
const identity = () => AgentIdentity.generate(vault());
const until = async (pred, ms = 4_000) => { const t0 = Date.now(); while (!pred()) { if (Date.now() - t0 > ms) return false; await new Promise((r) => { setTimeout(r, 10); }); } return true; };

describe('renewing a relay connection', () => {
  const ends = [];
  afterEach(async () => { vi.unstubAllGlobals(); for (const end of ends.splice(0).reverse()) { try { await end(); } catch { /* */ } } });
  const relayOn = async (opts = {}) => { const r = await startRelay({ port: 0, log: false, ...opts }); ends.push(() => r.stop()); return r; };
  const client = async (port) => {
    const tx = new RelayTransport({ relayUrl: `ws://127.0.0.1:${port}`, identity: await identity() });
    tx.on('error', () => {});
    await tx.connect();
    ends.push(() => tx.disconnect());
    expect(await until(() => tx.connected && tx.registrations.acked.length === 1)).toBe(true);
    return tx;
  };
  const add = (tx, id) => tx.addAddress(id.pubKey, { sign: (m) => id.sign(m) });

  it('gives the places of removed addresses back, and keeps the others registered', async () => {
    const relay = await relayOn({ maxAddressesPerConnection: 3 });
    const tx = await client(relay.port);
    const [kept, tried, next] = await Promise.all([identity(), identity(), identity()]);
    expect((await add(tx, kept)).ok).toBe(true);
    expect((await add(tx, tried)).ok).toBe(true);
    tx.removeAddress(tried.pubKey);
    expect(tx.registrations.taken, 'a place still held there is not told').toContain(tried.pubKey);
    expect(await add(tx, next), 'the relay gave the place back by itself: renewing is no longer needed').toMatchObject({ ok: false });
    tx.removeAddress(next.pubKey);

    let connects = 0;
    tx.on('connect', () => { connects += 1; });
    expect(await tx.renewSocket()).toBe(true);
    expect([...tx.registrations.taken].sort()).toEqual([tx.address, kept.pubKey].sort());
    expect((await add(tx, next)).ok).toBe(true);
    await new Promise((r) => { setTimeout(r, 2500); });   // past the reconnect a closed socket asks for
    expect(connects, 'the closed socket opened a connection of its own').toBe(1);
    expect(relay.wss.clients.size).toBe(1);
  });

  it('no line sent during a renewal is lost, on a socket that drops what arrives while it closes (a browser\'s)', async () => {
    vi.stubGlobal('WebSocket', class extends NodeSocket {
      set onmessage(fn) { super.onmessage = (e) => { if (this.readyState === 1) fn(e); }; }
      get onmessage() { return super.onmessage; }
    });
    const relay = await relayOn({ messageRateLimit: 0 });
    const [from, to] = [await client(relay.port), await client(relay.port)];
    const mine = await identity();
    expect((await add(to, mine)).ok).toBe(true);
    const got = [];
    to.setReceiveHandler((env) => { if (typeof env?.payload?.n === 'number') got.push(env.payload.n); });
    const COUNT = 200;
    let sent = false;
    const sending = (async () => { for (let n = 0; n < COUNT; n += 1) await from.sendOneWay(n % 2 ? mine.pubKey : to.address, { n }); sent = true; })();
    let renewals = 0;
    while (!sent) { if (await to.renewSocket()) renewals += 1; }   // one after the other, for as long as lines come
    await sending;
    expect(renewals).toBeGreaterThan(10);
    await until(() => new Set(got).size === COUNT, 20_000);
    expect([...new Set(got)].length, 'lines were lost').toBe(COUNT);
    expect(got.length, 'a line came twice').toBe(COUNT);
  }, 60_000);

  it('with the relay gone halfway it goes on trying, and comes back with only what is ours', async () => {
    const relay = await relayOn();
    const tx = await client(relay.port);
    const [kept, tried] = await Promise.all([identity(), identity()]);
    await add(tx, kept); await add(tx, tried);
    tx.removeAddress(tried.pubKey);
    const renewing = tx.renewSocket();
    await relay.stop();
    await renewing;
    const back = await relayOn({ port: relay.port });
    expect(await until(() => tx.connected && tx.registrations.acked.length === 2, 15_000)).toBe(true);
    expect([...tx.registrations.taken].sort()).toEqual([tx.address, kept.pubKey].sort());
    await until(() => back.wss.clients.size === 1);
    expect(back.wss.clients.size, 'two connections of one transport').toBe(1);
  }, 30_000);

  it('does nothing on a connection that was closed on purpose', async () => {
    const tx = await client((await relayOn()).port);
    await tx.disconnect();
    expect(await tx.renewSocket()).toBe(false);
    expect(tx.connected).toBe(false);
  });

  it('a push token the relay took is said again on the new connection, and one taken back is not', async () => {
    const seen = [];
    const relay = await relayOn({ pushSender: { send: async () => {} } });
    relay.wss.on('connection', (s) => s.on('message', (raw) => { const m = JSON.parse(String(raw)); if (m.type === 'register-push-token') seen.push(m.token); }));
    const tx = await client(relay.port);
    await tx.registerPushToken({ token: 'tok-1', platform: 'android' });
    await tx.renewSocket();
    expect(await until(() => seen.length === 2)).toBe(true);
    await tx.unregisterPushToken();
    await tx.renewSocket();
    await new Promise((r) => { setTimeout(r, 200); });
    expect(seen).toEqual(['tok-1', 'tok-1']);
  });
});
