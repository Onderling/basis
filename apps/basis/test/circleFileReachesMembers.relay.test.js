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
  bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, until, teardown, sendCircleChat,
} from './support/pairRealAgents.js';
import { bindCircleAddressKeysFor } from '../src/v2/householdRosterPairing.js';
import { createFanMediaBucket, circleFileId, FAN_SEALED_MAX_CHARS } from '../src/v2/circleMediaFan.js';
import { MAX_ENVELOPE_BYTES } from '@onderling/core';
import { readCircleCardFile } from '../src/v2/circleFileView.js';

const soon = (fn, timeout = 20_000) => until(async () => ((await fn()) ? true : null), { timeout, step: 200 }).catch(() => null);
// a test seal (the real one's sentinel, the text in base64): this test is about the carry, the seal has its own
const sealer = (text) => `fp1:${Buffer.from(text).toString('base64')}`;
const opener = (sealed) => Buffer.from(sealed.slice(4), 'base64').toString();
const allowAll = { verifyToken: async () => ({ webId: 'me' }), acl: { canRead: async () => true } };

/** The doors as the shells register them (inboundWiring → circleMediaDoors): the harness composes them, as a shell does. */
function wireFiles(node) {
  node.blobs = node.circleMediaBlobs;
  node.refused = node.circleMediaRefused;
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
      circleId: C,
      blobs: anna.blobs,
      fan: ({ key, sealed }) => anna.agent.callSkill('pinboard', 'broadcastCircleMedia', { groupId: C, key, sealed }),
    });
    const file = new Uint8Array(40 * 1024).map((_, i) => i % 251);
    const up = await uploadBlob({ bytes: file, bucket, sealer });
    expect(await soon(() => bram.blobs.m.has(circleFileId(C, up.key))), `not kept on Bram's device; refused: ${bram.refused.join(',')}`).toBe(true);
    const his = createFanMediaBucket({ circleId: C, blobs: bram.blobs, fan: async () => ({ sent: 0 }) });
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
    const arrived = await soon(() => bram.blobs.m.has(circleFileId(C, key)), 40_000);
    stop();
    const sent = frames.slice(before);
    expect(sent.length, 'nothing reached the relay').toBeGreaterThan(0);
    expect(Math.max(...sent), `largest frame of ${sent.length}`).toBeLessThanOrEqual(MAX_ENVELOPE_BYTES);
    expect(arrived, `not kept on Bram's device; refused: ${bram.refused.join(',')}`).toBe(true);
  }, 60_000);

  // a copy is never put over: other sealed text under the key is kept BESIDE his (circleMediaFan.js, copies by digest)
  // and opens only for a line naming its own digest
  it("a member's second copy under a key Bram holds does not replace his: the file still opens", async () => {
    const bucket = createFanMediaBucket({
      circleId: C,
      blobs: anna.blobs,
      fan: ({ key, sealed }) => anna.agent.callSkill('pinboard', 'broadcastCircleMedia', { groupId: C, key, sealed }),
    });
    const up = await uploadBlob({ bytes: new Uint8Array([3, 1, 4, 1, 5]), bucket, sealer });
    expect(await soon(() => bram.blobs.m.has(circleFileId(C, up.key)))).toBe(true);
    const heldBefore = bram.blobs.m.size;
    const firstCopy = bram.blobs.m.get(circleFileId(C, up.key));
    // the same key, other sealed text, sent by a member as any hostile client would (the op, around the bucket)
    await anna.agent.callSkill('pinboard', 'broadcastCircleMedia', { groupId: C, key: up.key, sealed: sealer('spoilt') });
    expect(await soon(() => bram.blobs.m.size > heldBefore), 'the second copy was not kept beside the first').toBe(true);
    expect(bram.blobs.m.get(circleFileId(C, up.key)), 'the first copy was put over').toBe(firstCopy);
    const his = createFanMediaBucket({ circleId: C, blobs: bram.blobs, fan: async () => ({ sent: 0 }) });
    const gate = createBlobGatekeeper({ bucket: his, ...allowAll });
    const { bytes } = await openBlob({ ref: up.manifestLine, gate, token: 't', opener, fetch: (url) => his.fetchPresigned(url) });
    expect([...bytes]).toEqual([3, 1, 4, 1, 5]);
  }, 60_000);

  it("a file Bram's device missed: he asks Anna, her device answers him alone, and it opens", async () => {
    // Anna's device holds the file; its fan reached nobody (Bram was away)
    const bucket = createFanMediaBucket({ circleId: C, blobs: anna.blobs, fan: async () => ({ sent: 0 }) });
    const file = new Uint8Array(30 * 1024).map((_, i) => (i * 7) % 253);
    const up = await uploadBlob({ bytes: file, bucket, sealer });
    expect(bram.blobs.m.has(circleFileId(C, up.key))).toBe(false);
    const asked = await bram.agent.callSkill('pinboard', 'askCircleMedia', { groupId: C, key: up.key, digest: up.manifestLine.enc.digest, to: [anna.pubKey] });
    expect(asked?.error, JSON.stringify(asked)).toBeUndefined();
    expect(await soon(() => bram.blobs.m.has(circleFileId(C, up.key))), `not answered; Anna refused: ${anna.refused.join(',')}; Bram refused: ${bram.refused.join(',')}`).toBe(true);
    const his = createFanMediaBucket({ circleId: C, blobs: bram.blobs, fan: async () => ({ sent: 0 }) });
    const gate = createBlobGatekeeper({ bucket: his, ...allowAll });
    const { bytes } = await openBlob({ ref: up.manifestLine, gate, token: 't', opener, fetch: (url) => his.fetchPresigned(url) });
    expect(bytes[4321]).toBe(file[4321]);
  }, 60_000);

  it("a file over the fan's cap stays on Anna's device; Bram asks for it, it comes in chunks over the relay, and opens", async () => {
    const fanned = [];
    const bucket = createFanMediaBucket({ circleId: C, blobs: anna.blobs, fan: async (m) => { fanned.push(m); return { sent: 1 }; } });
    const file = new Uint8Array(1024 * 1024).map((_, i) => (i * 13) % 251);   // 1 MB: ~1.4 MB sealed, five relay envelopes
    const up = await uploadBlob({ bytes: file, bucket, sealer });
    expect(fanned).toEqual([]);
    const his = createFanMediaBucket({ circleId: C, blobs: bram.blobs, fan: async () => ({ sent: 0 }) });
    his.expect(up.key, anna.pubKey, up.manifestLine.enc.digest);
    const asked = await bram.agent.callSkill('pinboard', 'askCircleMedia', { groupId: C, key: up.key, digest: up.manifestLine.enc.digest, to: [anna.pubKey] });
    expect(asked?.error, JSON.stringify(asked)).toBeUndefined();
    expect(await soon(() => bram.blobs.m.has(circleFileId(C, up.key)), 45_000), `not answered; Anna refused: ${anna.refused.join(',')}; Bram refused: ${bram.refused.join(',')}`).toBe(true);
    const gate = createBlobGatekeeper({ bucket: his, ...allowAll });
    const { bytes } = await openBlob({ ref: up.manifestLine, gate, token: 't', opener, fetch: (url) => his.fetchPresigned(url) });
    expect(bytes[777777]).toBe(file[777777]);
  }, 90_000);

  it("a PDF card over the fan's cap: Bram's tap on the card asks Anna, and the file opens as a PDF with its name", async () => {
    const bucket = createFanMediaBucket({ circleId: C, blobs: anna.blobs, fan: async () => ({ sent: 1 }) });
    const file = new Uint8Array(400 * 1024).map((_, i) => (i * 11) % 251);
    const up = await uploadBlob({ bytes: file, bucket, sealer });
    const his = createFanMediaBucket({ circleId: C, blobs: bram.blobs, fan: async () => ({ sent: 0 }) });
    const gate = createBlobGatekeeper({ bucket: his, ...allowAll });
    // Bram's circle media as the shells compose it: the gated read, and the bucket an ask is noted in
    const media = {
      openFullImage: (line) => openBlob({ ref: line, gate, token: 't', opener, fetch: (url) => his.fetchPresigned(url) }),
      mediaGateway: { bucket: his },
    };
    const card = { kind: 'media-card', snapshot: { id: 'media-pdf', type: 'media', caption: 'Rooster', source: { ...up.manifestLine, enc: { ...(up.manifestLine.enc ?? {}), mime: 'application/pdf' } } } };
    const r = await readCircleCardFile({ card, media, circleId: C, posterRef: anna.pubKey, callSkill: (a, o, x, opts) => bram.agent.callSkill(a, o, x, opts), waitMs: 45_000, stepMs: 300 });
    expect(r.ok, `${JSON.stringify(r).slice(0, 120)}; Anna refused: ${anna.refused.join(',')}; Bram refused: ${bram.refused.join(',')}`).toBe(true);
    expect(r.mime).toBe('application/pdf');
    expect(r.name).toBe('Rooster.pdf');
    expect(Buffer.from(r.dataB64, 'base64')[123456]).toBe(file[123456]);
  }, 90_000);

  // THE ASKED SET, END TO END: a file over the fan's cap is kept only from a member the tap asked, and the tap names the
  // poster as the received message names its author (`actor`, the row the phone's card hands its open). That ref must be
  // the one the keep door reads off the roster for the sender's address (`memberRowOf(…).webid`), or the answer is
  // refused as not asked of; and the answer is kept only as the copy the line's digest names.
  it("a card over the fan's cap in Anna's message: Bram's tap asks the author the message names, and her answer is kept", async () => {
    const bucket = createFanMediaBucket({ circleId: C, blobs: anna.blobs, fan: async () => ({ sent: 0 }) });
    const file = new Uint8Array(300 * 1024).map((_, i) => (i * 17) % 251);
    const up = await uploadBlob({ bytes: file, bucket, sealer });
    expect(up.ciphertext.length).toBeGreaterThan(FAN_SEALED_MAX_CHARS);
    const card = { kind: 'media-card', snapshot: { id: 'media-big', type: 'media', caption: 'Plattegrond', mime: 'application/pdf', source: up.manifestLine } };
    const sent = await sendCircleChat(anna, { groupId: C, msgId: 'big-card', text: 'Plattegrond', card });
    expect(sent?.error, JSON.stringify(sent)).toBeUndefined();
    let row = null;
    expect(await soon(() => (row = bram.chatEventLog.query({}).find((e) => e?.id === 'big-card') ?? null), 30_000), 'the message never reached Bram').toBe(true);
    const line = row.payload?.card?.snapshot?.source;
    expect(line?.enc?.digest, 'the line lost its digest on the way').toBe(up.manifestLine.enc.digest);
    const his = createFanMediaBucket({ circleId: C, blobs: bram.blobs, fan: async () => ({ sent: 0 }) });
    const gate = createBlobGatekeeper({ bucket: his, ...allowAll });
    const media = {
      openFullImage: (l) => openBlob({ ref: l, gate, token: 't', opener, fetch: (url) => his.fetchPresigned(url), requireDigest: true }),
      mediaGateway: { bucket: his },
    };
    const refusedBefore = bram.refused.length;
    const r = await readCircleCardFile({ card: row.payload.card, media, circleId: C, posterRef: row.actor, callSkill: (a, o, x, opts) => bram.agent.callSkill(a, o, x, opts), waitMs: 45_000, stepMs: 300, boxAfterMs: 1e9 });
    expect(r.ok, `${JSON.stringify(r).slice(0, 120)}; asked ${row.actor}; Bram refused: ${bram.refused.slice(refusedBefore).join(',')}`).toBe(true);
    expect(Buffer.from(r.dataB64, 'base64')[234567]).toBe(file[234567]);
  }, 90_000);

  it("a file Anna holds for another circle is never handed to a member of this one, who asks for it here", async () => {
    let D;
    await createCircle(anna, { setId: (id) => { D = id; }, name: 'Alleen Anna' });
    const elsewhere = createFanMediaBucket({ blobs: anna.blobs, circleId: D, fan: async () => ({ sent: 0 }) });
    const up = await uploadBlob({ bytes: new Uint8Array(4096).map((_, i) => i % 7), bucket: elsewhere, sealer });
    const refusedBefore = anna.refused.length;
    // Bram is a member of C, not D: he names C, with the key of D's file
    const asked = await bram.agent.callSkill('pinboard', 'askCircleMedia', { groupId: C, key: up.key, digest: up.manifestLine.enc.digest, to: [anna.pubKey] });
    expect(asked?.error, JSON.stringify(asked)).toBeUndefined();
    expect(await soon(() => anna.refused.slice(refusedBefore).includes('not-held'), 15_000), `Anna's door did not refuse: ${anna.refused.join(',')}`).toBe(true);
    expect(bram.blobs.m.has(circleFileId(C, up.key))).toBe(false);
    expect(bram.blobs.m.has(circleFileId(D, up.key))).toBe(false);
  }, 60_000);
});
