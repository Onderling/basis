/**
 * A NEW LAN KEY LEAVES NO GHOST. Opening Nearby re-keys the LAN (`useLanIdentity`: a rest key becomes the room key),
 * and a key change drops every connection proven under the old key. The peers those connections held must be said
 * gone. When they were not, the room list kept them as a row nobody could name: two phones started together, one
 * connected to the other's rest key before either opened Nearby, and the room showed "1 more here who isn't showing
 * a name" beside the same person's named row, for good.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { randomBytes } from 'node:crypto';
import { AgentIdentity, DISCOVERABILITY, createNearbyPeerSource } from '@onderling/core';
import { MdnsTransport } from '../src/MdnsTransport.js';
import { createMdnsNodeBackend, createLoopbackDiscovery } from '../src/mdnsNodeBackend.js';

const throwawayVault = () => { const m = new Map(); return { get: async (k) => m.get(k) ?? null, set: async (k, v) => { m.set(k, v); } }; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const settle = async (fn, tries = 160) => { for (let i = 0; i < tries; i++) { if (fn()) return true; await wait(25); } return false; };
const ident = async () => AgentIdentity.fromSeed(new Uint8Array(randomBytes(32)), throwawayVault());

async function device(discovery) {
  const { native, emitter } = createMdnsNodeBackend({ discovery, host: '127.0.0.1' });
  const t = new MdnsTransport({ identity: await ident(), native, emitter });
  await t.setDiscoverability(DISCOVERABILITY.PUBLISH);
  return t;
}

describe('a LAN re-key', () => {
  const open = [];
  afterEach(async () => { for (const t of open.splice(0)) await t.disconnect().catch(() => {}); });

  it('says every peer held under the old key is gone, so the room list keeps no ghost', async () => {
    const discovery = createLoopbackDiscovery();
    const a = await device(discovery); open.push(a);
    const b = await device(discovery); open.push(b);
    const bRest = b.lanAddress;
    expect(await settle(() => a.connectedPeers().includes(bRest)), 'A holds B under its rest key').toBe(true);

    // A's Nearby list, open before the re-key (the screen subscribes, then the room opens)
    const room = createNearbyPeerSource({ transports: () => ({ mdns: a }) });
    let rows = [];
    const off = room.subscribe((r) => { rows = r; });
    expect(rows.map((r) => r.pubKey)).toContain(bRest);

    const gone = [];
    a.on('peer-disconnected', (addr) => gone.push(addr));
    await a.useLanIdentity(await ident());   // A opens its room

    expect(gone, 'the re-key says B\'s old connection is gone').toContain(bRest);
    expect(rows.map((r) => r.pubKey), 'no row is left for a connection the re-key dropped').not.toContain(bRest);
    off();
  });
});
