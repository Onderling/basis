/**
 * The Node mDNS backend — framing first, then the whole transport over real sockets.
 *
 * The framing tests are not ceremony: a length-prefixed stream that is wrong does not throw, it
 * desynchronises, and the symptom appears much later as "the phone and the laptop never see each other".
 * So the adversarial chunkings are asserted directly rather than inferred from a happy-path round trip.
 */
import net from 'node:net';
import { describe, it, expect, afterEach } from 'vitest';
import { randomBytes } from 'node:crypto';
import { AgentIdentity, createNearbyPeerSource } from '@onderling/core';
import { MdnsTransport } from '../src/MdnsTransport.js';
import {
  createMdnsNodeBackend, createLoopbackDiscovery, createFrameReader, frameEncode,
} from '../src/mdnsNodeBackend.js';

// Local throwaway vault — the convention in this package's tests (@onderling/vault is not linked here).
const throwawayVault = () => {
  const store = new Map();
  return { get: async (k) => store.get(k) ?? null, set: async (k, v) => { store.set(k, v); } };
};

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const settle = async (fn, tries = 60) => {
  for (let i = 0; i < tries; i++) { if (fn()) return true; await wait(25); }
  return false;
};

describe('framing — 4-byte big-endian length prefix', () => {
  const collect = () => { const out = []; return { out, push: createFrameReader((b) => out.push(b.toString())) }; };

  it('reads one whole frame', () => {
    const { out, push } = collect();
    push(frameEncode(Buffer.from('hello')));
    expect(out).toEqual(['hello']);
  });

  it('reads SEVERAL frames delivered in one chunk', () => {
    const { out, push } = collect();
    push(Buffer.concat([frameEncode(Buffer.from('a')), frameEncode(Buffer.from('bb')), frameEncode(Buffer.from('ccc'))]));
    expect(out).toEqual(['a', 'bb', 'ccc']);
  });

  it('reassembles a frame split across chunks — including mid-header', () => {
    const { out, push } = collect();
    const framed = frameEncode(Buffer.from('split me'));
    push(framed.subarray(0, 2));      // half the length prefix
    expect(out).toEqual([]);
    push(framed.subarray(2, 6));      // rest of prefix + a little body
    expect(out).toEqual([]);
    push(framed.subarray(6));
    expect(out).toEqual(['split me']);
  });

  it('survives a frame arriving one byte at a time', () => {
    const { out, push } = collect();
    const framed = frameEncode(Buffer.from('drip'));
    for (const b of framed) push(Buffer.from([b]));
    expect(out).toEqual(['drip']);
  });

  it('handles an empty frame without stalling the stream', () => {
    const { out, push } = collect();
    push(Buffer.concat([frameEncode(Buffer.alloc(0)), frameEncode(Buffer.from('after'))]));
    expect(out).toEqual(['', 'after']);
  });
});

describe('the data port', () => {
  // A box behind a firewall needs to know the port to open: an ephemeral one (listen(0)) is refused from the LAN,
  // so a peer that found the node could still never say hello (the household tablet, 2026-10-25).
  it('listens on the port it is given, and announces that one', async () => {
    const discovery = createLoopbackDiscovery();
    const { native } = createMdnsNodeBackend({ discovery, host: '127.0.0.1', port: 45987 });
    const port = await native.startAdvertising('_onderling', 'dw-fixed', 'KEY-FIXED');
    expect(port).toBe(45987);
    await native.stop?.();
  });

  // A hostile device on the LAN must not be able to exhaust the radio by opening sockets it never says hello on.
  it('refuses inbound connections beyond its small cap', async () => {
    const discovery = createLoopbackDiscovery();
    const { native } = createMdnsNodeBackend({ discovery, host: '127.0.0.1', port: 45988, maxInbound: 2 });
    await native.startAdvertising('_onderling', 'dw-cap', 'KEY-CAP');
    const open = [];
    const dial = () => new Promise((resolve) => {
      const s = net.connect({ host: '127.0.0.1', port: 45988 });
      open.push(s);
      s.once('close', () => resolve('closed'));
      setTimeout(() => resolve('open'), 150);
    });
    const results = [await dial(), await dial(), await dial()];
    expect(results).toEqual(['open', 'open', 'closed']);
    for (const s of open) s.destroy();
    await native.stop?.();
  });

  it('stops accepting when it stops announcing, and keeps the connections it has', async () => {
    const discovery = createLoopbackDiscovery();
    const { native } = createMdnsNodeBackend({ discovery, host: '127.0.0.1', port: 45989 });
    await native.startAdvertising('_onderling', 'dw-door', 'KEY-DOOR');
    const kept = net.connect({ host: '127.0.0.1', port: 45989 });
    await new Promise((r) => kept.once('connect', r));
    await native.stopAdvertising();
    const refused = await new Promise((resolve) => {
      const s = net.connect({ host: '127.0.0.1', port: 45989 }, () => { s.destroy(); resolve(false); });
      s.once('error', () => resolve(true));
    });
    expect(refused, 'a new connection is refused once unlisted').toBe(true);
    expect(kept.destroyed, 'an open connection stays').toBe(false);
    kept.destroy();
    await native.stop?.();
  });
});

describe('two Node transports over real sockets', () => {
  const open = [];
  afterEach(async () => { for (const t of open.splice(0)) await t.disconnect().catch(() => {}); });

  async function peer(discovery) {
    const identity = await AgentIdentity.fromSeed(new Uint8Array(randomBytes(32)), throwawayVault());
    const { native, emitter } = createMdnsNodeBackend({ discovery, host: '127.0.0.1' });
    const t = new MdnsTransport({ identity, lanIdentity: identity, native, emitter });   // the LAN key pinned to a known key: this exercises the hello, not the key choice
    open.push(t);
    return { identity, transport: t };
  }

  it('discover each other, apply the tiebreaker, and exchange an envelope', async () => {
    const discovery = createLoopbackDiscovery();
    const a = await peer(discovery);
    const b = await peer(discovery);

    const aSaw = []; const bSaw = [];
    a.transport.on('peer-discovered', (k) => aSaw.push(k));
    b.transport.on('peer-discovered', (k) => bSaw.push(k));
    const received = [];
    b.transport.on('envelope', (env) => received.push(env));

    await a.transport.connect();
    await b.transport.connect();

    expect(await settle(() => aSaw.includes(b.identity.pubKey) && bSaw.includes(a.identity.pubKey))).toBe(true);

    // Exactly ONE socket, not two: the tiebreaker is the reason this is worth asserting — both peers see
    // each other at the same instant, and only the lower pubKey may initiate.
    expect(a.transport.connectionCount).toBe(1);
    expect(b.transport.connectionCount).toBe(1);

    await a.transport.sendOneWay(b.identity.pubKey, { hello: 'from a', n: 1 });
    expect(await settle(() => received.length > 0)).toBe(true);
    expect(received[0]).toMatchObject({ payload: { hello: 'from a', n: 1 } });
  });

  // Sized just under the kernel's 256 KiB wire limit (`envelopeExceedsLimit`) — big enough that TCP
  // certainly splits it across reads, which is the thing being tested, without pretending the limit
  // is not there.
  it('a large payload survives the stream (framing under real TCP chunking)', async () => {
    const discovery = createLoopbackDiscovery();
    const a = await peer(discovery);
    const b = await peer(discovery);
    const got = [];
    b.transport.on('envelope', (env) => got.push(env));

    await a.transport.connect();
    await b.transport.connect();
    // Assert the precondition rather than branching on it — a conditional here would let the test pass by
    // sending nothing, which is exactly the shape that hides a broken framing change.
    expect(await settle(() => a.transport.connectionCount === 1 && b.transport.connectionCount === 1)).toBe(true);

    await a.transport.sendOneWay(b.identity.pubKey, { blob: 'x'.repeat(200_000) });
    expect(await settle(() => got.length > 0, 200)).toBe(true);
    expect(got[0].payload.blob.length).toBe(200_000);
  });

  it('browse-only keeps the listening socket — going unlisted is not going offline', async () => {
    const discovery = createLoopbackDiscovery();
    const a = await peer(discovery);
    await a.transport.connect();
    expect(a.transport.isAdvertising).toBe(true);

    const state = await a.transport._applyDiscoverability('browse');
    expect(state).toBe('browse');
    expect(a.transport.isAdvertising).toBe(false);

    // Still reachable: a peer that already knows the port can still connect.
    const b = await peer(discovery);
    await b.transport.connect();
    const seen = [];
    a.transport.on('peer-discovered', (k) => seen.push(k));
    expect(await settle(() => seen.includes(b.identity.pubKey))).toBe(true);
  });

  it('a device on Quiet that dials us is in nobody\'s room; visible, it is; Quiet again, its row goes and the link stays', async () => {
    // Two phones, 2026-12-23: the newcomer showed "1 more here" for a device on Quiet. Browse still dials (a phone at
    // rest finds its own siblings that way), so the room is the peers that ANNOUNCE, read through the surface.
    const discovery = createLoopbackDiscovery();
    const quiet = await peer(discovery);
    await quiet.transport.connect();
    await quiet.transport._applyDiscoverability('browse');
    const shown = await peer(discovery);
    const room = createNearbyPeerSource({ transports: () => ({ mdns: shown.transport }) });
    let rows = [];
    room.subscribe((r) => { rows = r.map((p) => p.pubKey); });
    await shown.transport.connect();

    expect(await settle(() => shown.transport.connectedPeers().includes(quiet.identity.pubKey))).toBe(true);
    await wait(100);
    expect(rows).toEqual([]);

    await quiet.transport._applyDiscoverability('browse+publish');
    expect(await settle(() => rows.includes(quiet.identity.pubKey))).toBe(true);

    await quiet.transport._applyDiscoverability('browse');
    expect(await settle(() => rows.length === 0)).toBe(true);
    expect(shown.transport.connectedPeers()).toContain(quiet.identity.pubKey);
  });
});
