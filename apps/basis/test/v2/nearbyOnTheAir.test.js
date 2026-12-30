/**
 * WHAT NEARBY PUTS ON THE AIR, WITHOUT A RADIO. The privacy promises of the room ("off is off", "leaving makes you
 * invisible") were only ever checked on two phones. These tests drive the screen a shell composes (`createNearbyScreen`
 * → the session adapter → the mesh's discoverability control) into the REAL mDNS transport over a loopback discovery,
 * an in-process stand-in for the local network, while a second listener browses it the way another phone would. What
 * that listener sees is what the air would carry; what the transport asked of the discovery is the rest of it.
 *
 *   - the radio switched off: opening the view announces nothing and listens to nothing;
 *   - closing the view withdraws the announcement, and nothing comes back while it stays closed;
 *   - turning the radio off while the view is open withdraws the announcement and stops the listening.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { randomBytes } from 'node:crypto';
import { AgentIdentity, createDiscoverabilityControl } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { MdnsTransport, SERVICE_TYPE } from '@onderling/transports/mdns';
import { createMdnsNodeBackend, createLoopbackDiscovery } from '@onderling/transports/mdns-node';
import { createNearbyScreen } from '../../src/v2/nearbyScreen.js';

const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
async function until(cond, ms = 3000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (cond()) return true; await wait(20); }
  return cond();
}

/** The room as another phone hears it: who is announced now, and every arrival and departure in order. */
function listener(discovery) {
  const now = new Set();
  const heard = [];
  discovery.browse({
    serviceType: SERVICE_TYPE,
    onFound: ({ pubKey }) => { now.add(pubKey); heard.push(['found', pubKey]); },
    onLost: ({ pubKey }) => { now.delete(pubKey); heard.push(['lost', pubKey]); },
  });
  return { now, heard };
}

/** Ann's device: the real transport, its discovery calls counted, and the screen a shell builds over it. */
async function ann(discovery, { radio = 'on' } = {}) {
  const asked = { advertise: 0, browse: 0, browsing: 0 };
  const counted = {
    async advertise(record) { asked.advertise += 1; return discovery.advertise(record); },
    async browse(b) {
      asked.browse += 1; asked.browsing += 1;
      const stop = await discovery.browse(b);
      return () => { asked.browsing -= 1; return stop?.(); };
    },
  };
  const identity = await AgentIdentity.fromSeed(new Uint8Array(randomBytes(32)), new VaultMemory());
  const { native, emitter } = createMdnsNodeBackend({ discovery: counted, host: '127.0.0.1' });
  const mdns = new MdnsTransport({ identity, lanIdentity: identity, native, emitter });
  const control = createDiscoverabilityControl({ transports: () => ({ mdns }) });
  let r = radio;
  const screen = createNearbyScreen({
    control,
    subscribeToPeers: () => () => {},
    mySkills: () => [],
    myPseudonym: 'ann',
    t: (k) => k,
    levelChosen: () => true,
    radio: { get: () => r, set: (v) => { r = v; } },
  });
  return { screen, mdns, asked, key: mdns.lanAddress };
}

describe('what Nearby puts on the air', () => {
  const open = [];
  afterEach(async () => { for (const d of open.splice(0)) { try { d.screen.close(); } catch { /* */ } await d.mdns.disconnect?.().catch?.(() => {}); } });

  it('the radio off: opening the view announces nothing and listens to nothing', async () => {
    const discovery = createLoopbackDiscovery();
    const room = listener(discovery);
    const a = await ann(discovery, { radio: 'off' });
    open.push(a);
    a.screen.open();
    await wait(300);
    expect(a.asked.advertise, 'an announcement was made with the radio off').toBe(0);
    expect(a.asked.browse, 'the room was listened to with the radio off').toBe(0);
    expect(room.heard).toEqual([]);
  });

  it('closing the view withdraws the announcement, and it does not come back while the view stays closed', async () => {
    const discovery = createLoopbackDiscovery();
    const room = listener(discovery);
    const a = await ann(discovery);
    open.push(a);
    a.screen.open();
    expect(await until(() => room.now.size === 1), 'the open view was never announced').toBe(true);
    const announced = [...room.now][0];
    a.screen.close();
    expect(await until(() => room.now.size === 0), 'still announced after the view closed').toBe(true);
    await wait(300);
    expect(room.now.has(announced), 'announced again while the view is closed').toBe(false);
    expect(room.heard.filter(([what]) => what === 'found')).toHaveLength(1);
  });

  it('turning the radio off with the view open withdraws the announcement and stops the listening', async () => {
    const discovery = createLoopbackDiscovery();
    const room = listener(discovery);
    const a = await ann(discovery);
    open.push(a);
    a.screen.open();
    expect(await until(() => room.now.size === 1)).toBe(true);
    expect(await until(() => a.asked.browsing === 1), 'the open view was not listening').toBe(true);
    a.screen.setRadio('off');
    expect(await until(() => room.now.size === 0), 'still announced after the radio went off').toBe(true);
    expect(await until(() => a.asked.browsing === 0), 'still listening after the radio went off').toBe(true);
    await wait(300);
    expect(room.heard.filter(([what]) => what === 'found'), 'announced again with the radio off').toHaveLength(1);
  });
});
