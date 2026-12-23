/**
 * A CIRCLE FILE'S BYTES REACH THE OTHER MEMBER (files in a circle, ruled 2026-12-22). Two real agents over a real
 * relay: Anna posts a file through the fan bucket the circle's media composition hands mediaEmbed, which calls the
 * pinboard op `broadcastCircleMedia`; Bram's device keeps it through the `circle-media-bytes` door as the shells wire
 * it, and opens it with the same `openBlob` the chip uses. Before this, the bytes stayed in Anna's session.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { uploadBlob, openBlob, createBlobGatekeeper } from '@onderling/blob-gateway';
import { startJourneyRelay } from './support/testRelay.js';
import {
  bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, until, teardown,
} from './support/pairRealAgents.js';
import { bindCircleAddressKeysFor } from '../src/v2/householdRosterPairing.js';
import { createFanMediaBucket, makeCircleMediaPeerHandler, FAN_SEALED_MAX_CHARS } from '../src/v2/circleMediaFan.js';
import { MAX_ENVELOPE_BYTES } from '@onderling/core';

const soon = (fn, timeout = 20_000) => until(async () => ((await fn()) ? true : null), { timeout, step: 200 }).catch(() => null);
// a test seal (the real one's sentinel, the text in base64): this test is about the carry, the seal has its own
const sealer = (text) => `fp1:${Buffer.from(text).toString('base64')}`;
const opener = (sealed) => Buffer.from(sealed.slice(4), 'base64').toString();
const allowAll = { verifyToken: async () => ({ webId: 'me' }), acl: { canRead: async () => true } };

function memoryBlobs() {
  const m = new Map();
  return { m, put: async (id, v) => { m.set(id, v); }, get: async (id) => m.get(id) ?? null };
}

/** The door as the shells register it (inboundWiring): what a member fans is kept in this device's blob store. */
function wireFiles(node) {
  node.blobs = memoryBlobs();
  node.refused = [];
  const door = makeCircleMediaPeerHandler({ blobs: node.blobs, isMember: (c, addr) => node.agent.isMemberOf(c, addr), onRefused: (why) => node.refused.push(why) });
  const inner = node._routerRef.fn;
  node._routerRef.fn = (env) => (env?.payload?.subtype === 'circle-media-bytes' ? door(env.from, env.payload) : inner?.(env));
}

describe('over a relay', () => {
  let C; let relay; let anna; let bram;
  beforeAll(async () => {
    relay = await startJourneyRelay();
    [anna, bram] = await Promise.all(['anna', 'bram'].map((n) => bootRealAgentNode(n, { itemsLane: true })));
    for (const n of [anna, bram]) wireFiles(n);
    await connectNodesOverRelay([anna, bram], { relayUrl: relay.url });
    await createCircle(anna, { setId: (id) => { C = id; }, name: 'Files' });
    const r = await joinExistingCircle(anna, bram, { groupId: C, handle: 'bram' });
    expect(r.joined?.ok, JSON.stringify(r.joined)).toBe(true);
    await bindCircleAddresses([anna, bram], C);
    await Promise.all([anna, bram].map((n) => bindCircleAddressKeysFor({ agent: n.agent, circleId: C })));
    expect(await soon(() => bram.agent.isMemberOf(C, anna.agent.circleAddressFor(C))), 'Bram does not know Anna yet').toBe(true);
  }, 120_000);
  afterAll(async () => { await teardown(anna, bram); await relay?.close?.(); });

  it("Anna's file is on Bram's device, and opens there", async () => {
    const bucket = createFanMediaBucket({
      blobs: anna.blobs,
      fan: ({ key, sealed }) => anna.agent.callSkill('pinboard', 'broadcastCircleMedia', { groupId: C, key, sealed }),
    });
    const file = new Uint8Array(40 * 1024).map((_, i) => i % 251);
    const up = await uploadBlob({ bytes: file, bucket, sealer });
    expect(await soon(() => bram.blobs.m.has(up.key)), `not kept on Bram's device; refused: ${bram.refused.join(',')}`).toBe(true);
    const his = createFanMediaBucket({ blobs: bram.blobs, fan: async () => ({ sent: 0 }) });
    const gate = createBlobGatekeeper({ bucket: his, ...allowAll });
    const { bytes } = await openBlob({ ref: up.manifestLine, gate, token: 't', opener, fetch: (url) => his.fetchPresigned(url) });
    expect(bytes.length).toBe(file.length);
    expect(bytes[1234]).toBe(file[1234]);
  }, 60_000);

  // THE CAP AGAINST THE WIRE: the largest sealed text the bucket sends (a file at the cap, as a post seals it) goes out
  // as circle-media-bytes, and the fan seals it again for each member. No frame Anna hands the relay may be over the
  // envelope limit (the relay refuses those), and the file still reaches Bram.
  it('a file at the cap fits the wire: every frame within the envelope limit, and it arrives', async () => {
    const frames = [];
    const stop = relay.tapBoth((raw, _no, dir) => { if (dir === 'in') frames.push(Buffer.byteLength(typeof raw === 'string' ? raw : Buffer.from(raw))); });
    const key = `atcap${Date.now().toString(36)}`;
    // the test seal is `fp1:` + base64, so this many plain characters make exactly the bucket's ceiling
    const sealed = sealer('x'.repeat(Math.floor((FAN_SEALED_MAX_CHARS - 4) / 4) * 3));
    expect(sealed.length).toBeLessThanOrEqual(FAN_SEALED_MAX_CHARS);
    expect(sealed.length).toBeGreaterThan(FAN_SEALED_MAX_CHARS - 8);
    const before = frames.length;
    await anna.agent.callSkill('pinboard', 'broadcastCircleMedia', { groupId: C, key, sealed });
    const arrived = await soon(() => bram.blobs.m.has(key), 40_000);
    stop();
    const sent = frames.slice(before);
    expect(sent.length, 'nothing reached the relay').toBeGreaterThan(0);
    expect(Math.max(...sent), `largest frame of ${sent.length}`).toBeLessThanOrEqual(MAX_ENVELOPE_BYTES);
    expect(arrived, `not kept on Bram's device; refused: ${bram.refused.join(',')}`).toBe(true);
  }, 60_000);

  it("a member's second copy under a key Bram holds does not replace his: the file still opens", async () => {
    const bucket = createFanMediaBucket({
      blobs: anna.blobs,
      fan: ({ key, sealed }) => anna.agent.callSkill('pinboard', 'broadcastCircleMedia', { groupId: C, key, sealed }),
    });
    const up = await uploadBlob({ bytes: new Uint8Array([3, 1, 4, 1, 5]), bucket, sealer });
    expect(await soon(() => bram.blobs.m.has(up.key))).toBe(true);
    const refusedBefore = bram.refused.length;
    // the same key, other sealed text, sent by a member as any hostile client would (the op, around the bucket)
    await anna.agent.callSkill('pinboard', 'broadcastCircleMedia', { groupId: C, key: up.key, sealed: sealer('spoilt') });
    expect(await soon(() => bram.refused.length > refusedBefore)).toBe(true);
    expect(bram.refused.at(-1)).toBe('already-held');
    const his = createFanMediaBucket({ blobs: bram.blobs, fan: async () => ({ sent: 0 }) });
    const gate = createBlobGatekeeper({ bucket: his, ...allowAll });
    const { bytes } = await openBlob({ ref: up.manifestLine, gate, token: 't', opener, fetch: (url) => his.fetchPresigned(url) });
    expect([...bytes]).toEqual([3, 1, 4, 1, 5]);
  }, 60_000);
});
