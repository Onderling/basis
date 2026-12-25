/**
 * HIDING ON NEARBY, OVER REAL SOCKETS. Dialling nobody is not enough (second opinion, 2026-12-23): a link opened before
 * the device hid keeps carrying its key and its name, and a hello that reaches it is answered with a challenge this
 * device signs, which shows its key. So going into hiding closes every link but a sibling's (another device of the same
 * person, proven by the whisper), and while hiding a hello gets no answer: the link closes unproven.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { randomBytes } from 'node:crypto';
import { AgentIdentity, DISCOVERABILITY, createNearbyPeerSource } from '@onderling/core';
import { MdnsTransport } from '../src/MdnsTransport.js';
import { createMdnsNodeBackend, createLoopbackDiscovery } from '../src/mdnsNodeBackend.js';
import { b64Encode } from '../src/utils/base64.js';

const throwawayVault = () => { const m = new Map(); return { get: async (k) => m.get(k) ?? null, set: async (k, v) => { m.set(k, v); } }; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const settle = async (fn, tries = 160) => { for (let i = 0; i < tries; i++) { if (fn()) return true; await wait(25); } return false; };
const ident = async () => AgentIdentity.fromSeed(new Uint8Array(randomBytes(32)), throwawayVault());
const sigB64 = (bytes) => b64Encode(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
const sibling = (secret, me, other) => ({
  secret, address: me.pubKey, sibling: true,
  sign: (message) => sigB64(me.sign(message)), accept: async (address) => address === other.pubKey,
});

describe('hiding on Nearby: no open link to a stranger, no answer to a hello', () => {
  const open = [];
  afterEach(async () => { for (const t of open.splice(0)) await t.disconnect?.().catch?.(() => {}); });
  const device = async (discovery, secrets = []) => {
    const { native, emitter } = createMdnsNodeBackend({ discovery, host: '127.0.0.1' });
    const t = new MdnsTransport({ identity: await ident(), native, emitter });
    t.useWhisper(async () => secrets);
    open.push(t);
    return t;
  };

  it('going into hiding closes the link to a stranger at once; the sibling\'s link stays', async () => {
    const discovery = createLoopbackDiscovery();
    const shared = new Uint8Array(randomBytes(32));
    const a = await ident(); const s = await ident();
    const A = await device(discovery, [sibling(shared, a, s)]);
    const S = await device(discovery, [sibling(shared, s, a)]);
    const C = await device(discovery, []);
    await S.setDiscoverability(DISCOVERABILITY.PUBLISH);
    await C.setDiscoverability(DISCOVERABILITY.PUBLISH);
    await A.setDiscoverability(DISCOVERABILITY.BROWSE);
    expect(await settle(() => A.canReach(s.pubKey) && C.connectedPeers().includes(A.lanAddress)), 'A holds both links').toBe(true);

    A.setHiding?.(true);
    expect(await settle(() => !C.connectedPeers().includes(A.lanAddress), 40), 'the stranger\'s link to A is gone').toBe(true);
    expect(A.connectedPeers(), 'A keeps only the sibling').toEqual([S.lanAddress]);
    await wait(300);
    expect(C.connectedPeers(), 'and A dials the stranger nobody back').not.toContain(A.lanAddress);
    expect(A.canReach(s.pubKey), 'the sibling is still reached').toBe(true);
  });

  it('while hiding, a hello gets no challenge back: the caller never proves a link to this device', async () => {
    const discovery = createLoopbackDiscovery();
    const A = await device(discovery, []);
    await A.setDiscoverability(DISCOVERABILITY.PUBLISH);   // its record is out there (a moment before it hid)
    A.setHiding?.(true);
    const D = await device(discovery, []);
    await D.setDiscoverability(DISCOVERABILITY.BROWSE);   // D dials the record it found
    await wait(800);
    expect(D.connectedPeers(), 'D never had a proven link to A').toEqual([]);
    expect(A.connectedPeers(), 'A holds no link to D').toEqual([]);
  });

  it('a device that hides while its record stays out (appearing as nobody) leaves the other\'s room list', async () => {
    // Two phones, 2026-12-24: the Samsung picked "Nobody" with the room open; the Fairphone listed it by name 70 s
    // and more. Under Nobody the record stays out (a level is chosen), so only the closed link can take the row away.
    const discovery = createLoopbackDiscovery();
    const A = await device(discovery, []);
    const C = await device(discovery, []);
    await A.setDiscoverability(DISCOVERABILITY.PUBLISH);
    await C.setDiscoverability(DISCOVERABILITY.PUBLISH);
    const room = createNearbyPeerSource({ transports: () => ({ lan: C }) });
    let rows = [];
    const stop = room.subscribe((r) => { rows = r; });
    try {
      expect(await settle(() => rows.some((r) => r.pubKey === A.lanAddress)), 'C\'s room lists A').toBe(true);
      A.setHiding?.(true);
      expect(await settle(() => !rows.some((r) => r.pubKey === A.lanAddress), 80), 'A\'s row leaves C\'s room').toBe(true);
      await wait(800);
      expect(rows.map((r) => r.pubKey), 'and does not come back while A hides').not.toContain(A.lanAddress);
    } finally { stop(); }
  });

  it('a device seen while hiding is dialled when hiding ends (the record is reported once)', async () => {
    // Two phones, 2026-12-24: opening the view hides for a moment (the level is not read yet, fail closed); the other
    // phone's record arrived in that moment, was skipped, and nothing dialled it after: both Visible, both alone.
    const discovery = createLoopbackDiscovery();
    const C = await device(discovery, []);
    await C.setDiscoverability(DISCOVERABILITY.PUBLISH);
    const A = await device(discovery, []);
    A.setHiding?.(true);
    await A.setDiscoverability(DISCOVERABILITY.BROWSE);
    await wait(400);
    expect(A.connectedPeers(), 'no link while A hides').toEqual([]);
    A.setHiding?.(false);
    expect(await settle(() => A.connectedPeers().includes(C.lanAddress)), 'A dials C once it stops hiding').toBe(true);
  });

  it('out of hiding, the responder side of a pair dials too: its caller tried once, while it hid, and will not again', async () => {
    // Two phones, 2026-12-24: Nobody, then Handle only; the other phone never listed it again. Of two announced devices
    // only the lower key dials (the tiebreaker); its hello to the hiding one went unanswered, and the record it dials
    // from is reported once. So the higher key, coming out of hiding, dials the record it held back itself.
    const discovery = createLoopbackDiscovery();
    const X = await device(discovery, []);
    const Y = await device(discovery, []);
    const [A, C] = X.lanAddress > Y.lanAddress ? [X, Y] : [Y, X];   // A: the responder side
    A.setHiding?.(true);
    await A.setDiscoverability(DISCOVERABILITY.PUBLISH);
    await C.setDiscoverability(DISCOVERABILITY.PUBLISH);
    await wait(600);
    expect(C.connectedPeers(), 'no link while A hides').toEqual([]);
    A.setHiding?.(false);
    expect(await settle(() => C.connectedPeers().includes(A.lanAddress) && A.connectedPeers().includes(C.lanAddress)),
      'a link once A stops hiding').toBe(true);
  });

  it('a link closed by going into hiding comes back when hiding ends (both announced all along)', async () => {
    // Two phones, 2026-12-24: Handle, then Nobody (the link closed, as it must), then Handle again: the other phone
    // never listed it. Neither record was new, so nothing was reported again and nobody dialled.
    const discovery = createLoopbackDiscovery();
    const A = await device(discovery, []);
    const C = await device(discovery, []);
    await A.setDiscoverability(DISCOVERABILITY.PUBLISH);
    await C.setDiscoverability(DISCOVERABILITY.PUBLISH);
    expect(await settle(() => C.connectedPeers().includes(A.lanAddress)), 'linked first').toBe(true);
    A.setHiding?.(true);
    expect(await settle(() => !C.connectedPeers().includes(A.lanAddress), 80), 'the link closes').toBe(true);
    A.setHiding?.(false);
    expect(await settle(() => C.connectedPeers().includes(A.lanAddress) && A.connectedPeers().includes(C.lanAddress)),
      'linked again once A stops hiding').toBe(true);
  });

  it('out of hiding it answers again (the same caller, the same record)', async () => {
    const discovery = createLoopbackDiscovery();
    const A = await device(discovery, []);
    await A.setDiscoverability(DISCOVERABILITY.PUBLISH);
    A.setHiding?.(true);
    A.setHiding?.(false);
    const D = await device(discovery, []);
    await D.setDiscoverability(DISCOVERABILITY.BROWSE);
    expect(await settle(() => D.connectedPeers().includes(A.lanAddress)), 'D proves a link to A').toBe(true);
  });
});
