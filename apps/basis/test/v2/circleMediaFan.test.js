// FILES IN A CIRCLE REACH THE OTHER MEMBERS (ledger L1715, ruled 2026-12-22). A circle file's sealed bytes used to go
// into an in-memory bucket per session: the post's pointer reached the members, the bytes never did. The fan bucket
// keeps the sealed bytes on this device and sends them once to every member; a member's device keeps what arrives;
// the gate reads the device copy, so `openBlob` and the chip work unchanged.
import { describe, it, expect } from 'vitest';
import { uploadBlob, openBlob, createBlobGatekeeper } from '@onderling/blob-gateway';
import { createFanMediaBucket, keepFannedMedia, circleBoxesOf, FAN_FILE_MAX_BYTES, circleFileId } from '../../src/v2/circleMediaFan.js';

function memoryBlobs() {
  const m = new Map();
  return { m, put: async (id, v) => { m.set(id, v); }, get: async (id) => m.get(id) ?? null };
}
// a stand-in seal: what the bucket may hold is only a sealing envelope (uploadBlob refuses anything else)
// (a test seal: the real one's sentinel, the text in base64 after it)
const sealer = (text) => `fp1:${Buffer.from(text).toString('base64')}`;
const opener = (sealed) => Buffer.from(sealed.slice(4), 'base64').toString();
const allowAll = { verifyToken: async () => ({ webId: 'me' }), acl: { canRead: async () => true } };

describe('the fan bucket', () => {
  it('keeps the sealed bytes on this device and fans them once; the poster opens its own copy', async () => {
    const blobs = memoryBlobs();
    const fanned = [];
    const bucket = createFanMediaBucket({ circleId: 'c1', blobs, fan: async (m) => { fanned.push(m); return { sent: 2 }; } });
    const up = await uploadBlob({ bytes: new Uint8Array([1, 2, 3, 4]), bucket, sealer });
    expect(fanned).toHaveLength(1);
    expect(fanned[0].key).toBe(up.key);
    expect(fanned[0].sealed).toBe(blobs.m.get(circleFileId('c1', up.key)));
    const gate = createBlobGatekeeper({ bucket, ...allowAll });
    const { bytes } = await openBlob({ ref: up.manifestLine, gate, token: 't', opener, fetch: (url) => bucket.fetchPresigned(url) });
    expect([...bytes]).toEqual([1, 2, 3, 4]);
  });

  it('a member keeps what arrives, and opens it the same way', async () => {
    const poster = memoryBlobs();
    let sent = null;
    const bucket = createFanMediaBucket({ circleId: 'c1', blobs: poster, fan: async (m) => { sent = m; return { sent: 1 }; } });
    const up = await uploadBlob({ bytes: new Uint8Array([9, 8, 7]), bucket, sealer });
    const member = memoryBlobs();
    const keep = keepFannedMedia({ blobs: member });
    expect(await keep({ circleId: 'c1', ...sent })).toEqual({ kept: true });
    const theirs = createFanMediaBucket({ circleId: 'c1', blobs: member, fan: async () => ({ sent: 0 }) });
    const gate = createBlobGatekeeper({ bucket: theirs, ...allowAll });
    const { bytes } = await openBlob({ ref: up.manifestLine, gate, token: 't', opener, fetch: (url) => theirs.fetchPresigned(url) });
    expect([...bytes]).toEqual([9, 8, 7]);
  });

  it('a member keeps only a sealing envelope under a plain key', async () => {
    const member = memoryBlobs();
    const keep = keepFannedMedia({ blobs: member });
    expect(await keep({ circleId: 'c1', key: 'k1abcdefgh', sealed: 'plain text' })).toEqual({ kept: false, reason: 'not-sealed' });
    expect(await keep({ key: '../x', sealed: sealer('a') })).toEqual({ kept: false, reason: 'bad-key' });
    expect(member.m.size).toBe(0);
  });

  it('nothing to read before the bytes came: presign says so (the chip waits; it does not fail)', async () => {
    const bucket = createFanMediaBucket({ circleId: 'c1', blobs: memoryBlobs(), fan: async () => ({ sent: 0 }) });
    expect(await bucket.presign('never-came')).toBeNull();
  });
});

// THE CAP IS A COST, NOT AN ENVELOPE (the secure agent chunks a large payload, peerChunking.js). Every member gets a
// copy, and the relay holds 5 MB for one away address: a file at the cap travels as ~225 KB (base64 three times and the seal), so a
// member away for a while can still be sent twenty-odd files before the relay refuses the next.
describe('the fan cap', () => {
  it('is about 94 KB, and twenty capped files, as a post seals them, fit what the relay holds for one away member', () => {
    expect(FAN_FILE_MAX_BYTES).toBeLessThanOrEqual(94 * 1024);
    // the growth a post's seal gives a file (64/27, measured through the real composition: fanFileFitsItsSeal.test.js)
    const sealedEach = Math.ceil(FAN_FILE_MAX_BYTES * 64 / 27) + 2048;
    expect(sealedEach * 20).toBeLessThanOrEqual(5 * 1024 * 1024);
  });
  it('a file over the cap is kept on the poster\'s device and not fanned (members ask the poster for it)', async () => {
    const fanned = [];
    const bucket = createFanMediaBucket({ circleId: 'c1', blobs: memoryBlobs(), fan: async (m) => { fanned.push(m); return { sent: 1 }; } });
    const up = await uploadBlob({ bytes: new Uint8Array(FAN_FILE_MAX_BYTES * 2), bucket, sealer });
    expect(await bucket.holds(up.key)).toBe(true);
    expect(fanned).toEqual([]);
  });
  it("a file over the cap goes to the circle's box members alone; one under it to everyone, as before", async () => {
    const fanned = [];
    const bucket = createFanMediaBucket({ circleId: 'c1', blobs: memoryBlobs(), boxes: async () => ['box-ref', ''],
      fan: async (m) => { fanned.push(m.to ?? 'all'); return { sent: 1 }; } });
    const big = await uploadBlob({ bytes: new Uint8Array(FAN_FILE_MAX_BYTES * 2), bucket, sealer });
    await uploadBlob({ bytes: new Uint8Array(1024), bucket, sealer });
    expect(await bucket.holds(big.key)).toBe(true);
    expect(fanned).toEqual([['box-ref'], 'all']);
  });
  it('a circle with no box (or a roster that cannot be read) keeps a big file here only', async () => {
    const fanned = [];
    for (const boxes of [async () => [], async () => { throw new Error('no roster'); }]) {
      const bucket = createFanMediaBucket({ circleId: 'c1', blobs: memoryBlobs(), boxes, fan: async (m) => { fanned.push(m); } });
      const up = await uploadBlob({ bytes: new Uint8Array(FAN_FILE_MAX_BYTES * 2), bucket, sealer });
      expect(await bucket.holds(up.key)).toBe(true);
    }
    expect(fanned).toEqual([]);
  });
  it("circleBoxesOf reads the circle's roster at the waist and names only the proven box rows", async () => {
    const calls = [];
    const callSkill = async (app, op, args) => { calls.push([app, op, args]); return { members: [
      { webid: 'ann' }, { webid: 'box', provenKind: 'function' }, { webid: 'liar', kind: 'function' }, { webid: 'me', provenKind: 'function' }] }; };
    expect(await circleBoxesOf({ callSkill, circleId: 'c1', except: ['me'] })).toEqual(['box']);
    expect(calls).toEqual([['pinboard', 'listGroupMembers', { groupId: 'c1' }]]);
    expect(await circleBoxesOf({ callSkill: async () => { throw new Error('x'); }, circleId: 'c1' })).toEqual([]);
  });
});

// THE BOX KEEPS A FILE OVER THE FAN'S CAP UNASKED (keepsOverCap), up to the asked limit; any other device keeps one only
// as the answer to its own ask.
describe('a file over the cap at the door', () => {
  const big = sealer('x'.repeat(Math.ceil(FAN_FILE_MAX_BYTES * 64 / 27) + 4096));
  it('the box keeps it; a member device refuses it unasked', async () => {
    const box = memoryBlobs(); const phone = memoryBlobs();
    expect(await keepFannedMedia({ blobs: box, keepsOverCap: true })({ circleId: 'c1', key: 'k1abcdefgh', sealed: big })).toEqual({ kept: true });
    expect(await keepFannedMedia({ blobs: phone })({ circleId: 'c1', key: 'k1abcdefgh', sealed: big })).toEqual({ kept: false, reason: 'too-big' });
    expect(phone.m.size).toBe(0);
  });
  it('the box refuses one over the asked limit too', async () => {
    const box = memoryBlobs();
    const r = await keepFannedMedia({ blobs: box, keepsOverCap: true, askedMaxBytes: FAN_FILE_MAX_BYTES + 10 })({ circleId: 'c1', key: 'k1abcdefgh', sealed: big + 'x'.repeat(8192) });
    expect(r).toEqual({ kept: false, reason: 'too-big' });
  });
  it('the inbound wiring hands keepsOverCap to the door only when the shell says it', async () => {
    const box = memoryBlobs(); const phone = memoryBlobs();
    const agent = { isMemberOf: async () => true, memberRowOf: async () => ({ webid: 'ann' }) };
    const frame = { circleId: 'c1', key: 'k1abcdefgh', sealed: big };
    await buildInboundWiring({ agent, callSkill: async () => ({}), circleMedia: { blobs: box, keepsOverCap: true } }).handlers['circle-media-bytes']('ann', frame);
    await buildInboundWiring({ agent, callSkill: async () => ({}), circleMedia: { blobs: phone } }).handlers['circle-media-bytes']('ann', frame);
    expect(box.m.size).toBe(1);
    expect(phone.m.size).toBe(0);
  });
});

// THE MEMBER'S DOOR: a file's bytes are kept only from a member of THAT circle (the person address carries a circle's
// broadcast, and the wire authorizes it against no roster), and every shell gets the door from the one inbound wiring.
import { makeCircleMediaPeerHandler } from '../../src/v2/circleMediaFan.js';
import { buildInboundWiring } from '../../src/v2/inboundWiring.js';
describe('the circle-media-bytes door', () => {
  const sealed = sealer('abc');
  it('keeps from a member of that circle, refuses anyone else, and says why', async () => {
    const blobs = memoryBlobs(); const refused = [];
    const door = makeCircleMediaPeerHandler({ blobs, isMember: (cid, addr) => cid === 'c1' && addr === 'ann', onRefused: (why) => refused.push(why) });
    await door('ann', { circleId: 'c1', key: 'k1abcdefgh', sealed });
    await door('mal', { circleId: 'c1', key: 'k2abcdefgh', sealed });
    await door('ann', { circleId: 'c2', key: 'k3abcdefgh', sealed });
    expect([...blobs.m.keys()]).toEqual([circleFileId('c1', 'k1abcdefgh')]);
    expect(refused).toEqual(['not-a-member', 'not-a-member']);
  });
  it('the inbound wiring every shell builds carries the door when it is handed the device store', () => {
    const blobs = memoryBlobs();
    const { handlers } = buildInboundWiring({ agent: { isMemberOf: () => true }, callSkill: async () => ({}), circleMedia: { blobs } });
    expect(typeof handlers['circle-media-bytes']).toBe('function');
    expect(buildInboundWiring({ agent: {}, callSkill: async () => ({}) }).handlers['circle-media-bytes']).toBeUndefined();
  });
});

// THE MEMBER OPENS IT THROUGH THE CIRCLE'S OWN COMPOSITION (what the chip calls: `openFullImage`), with the real group
// seal. The composition's gate used to let the local actor read only what it had uploaded itself this session, so a
// fanned file sat on the member's device and the gate refused it.
import { generateGroupKey, makeGroupSealer, makeGroupOpener } from '@onderling/pod-client/sealing';
import { createCircleMediaComposition } from '../../src/v2/circleMediaGateway.js';
describe("the circle's composition over the fan bucket", () => {
  it("a member's device opens a file that arrived through the door", async () => {
    const groupKey = generateGroupKey();
    const strategy = { seal: makeGroupSealer(groupKey), open: makeGroupOpener(groupKey) };
    let sent = null;
    const poster = await createCircleMediaComposition({
      circleId: 'g1', getSealStrategy: async () => strategy, localActor: 'anna',
      bucket: createFanMediaBucket({ circleId: 'g1', blobs: memoryBlobs(), fan: async (m) => { sent = m; return { sent: 1 }; } }),
    });
    const up = await uploadBlob({ bytes: new Uint8Array([5, 6, 7]), bucket: poster.mediaGateway.bucket, sealer: strategy.seal });
    const blobs = memoryBlobs();
    await makeCircleMediaPeerHandler({ blobs, isMember: () => true })('anna-addr', { circleId: 'g1', ...sent });
    const member = await createCircleMediaComposition({
      circleId: 'g1', getSealStrategy: async () => strategy, localActor: 'bram',
      bucket: createFanMediaBucket({ circleId: 'g1', blobs, fan: async () => ({ sent: 0 }) }),
    });
    const { bytes } = await member.openFullImage(up.manifestLine);
    expect([...bytes]).toEqual([5, 6, 7]);
  });
});

// THE FIRST COPY UNDER A KEY STAYS (Fable, 2026-12-22): every member reads the key in the post, so a member who could
// overwrite it could spoil anyone's file with other sealed text (the opener then fails, for everyone). Neither the door
// nor the poster's own put replaces what a key already holds.
describe('a key already held', () => {
  // a copy is never put over (circleFiles: copies by digest): a member's other text under the key is kept beside
  // the first and opens only for a line that names it; the same text again is already here
  it("the door keeps the first copy; a member's second one under the same key never takes its place", async () => {
    const blobs = memoryBlobs(); const refused = [];
    const door = makeCircleMediaPeerHandler({ blobs, isMember: () => true, onRefused: (why) => refused.push(why) });
    await door('ann', { circleId: 'c1', key: 'k1abcdefgh', sealed: sealer('the real file') });
    await door('mal', { circleId: 'c1', key: 'k1abcdefgh', sealed: sealer('spoilt') });
    expect(opener(blobs.m.get(circleFileId('c1', 'k1abcdefgh')))).toBe('the real file');
    await door('cor', { circleId: 'c1', key: 'k1abcdefgh', sealed: sealer('the real file') });
    expect(refused).toEqual(['already-held']);
  });
  it("the poster's own put does not replace a held key either, and fans nothing", async () => {
    const blobs = memoryBlobs(); const fanned = [];
    const bucket = createFanMediaBucket({ circleId: 'c1', blobs, fan: async (m) => { fanned.push(m); return { sent: 1 }; } });
    await blobs.put(circleFileId('c1', 'k2abcdefgh'), sealer('first'));
    await expect(bucket.put('k2abcdefgh', sealer('second'))).rejects.toThrow(/already holds/);
    expect(opener(blobs.m.get(circleFileId('c1', 'k2abcdefgh')))).toBe('first');
    expect(fanned).toEqual([]);
  });
});

// THE MEMBER CHECK IS AWAITED (2026-12-23): the shells compose `isMember` as the agent's async `isMemberOf`; a door that
// read the promise as an answer let every sender through (a promise is truthy).
describe('the door asks the roster, as the shells compose it (async)', () => {
  it("an async 'no' refuses the frame and keeps nothing; an async 'yes' keeps it", async () => {
    const blobs = memoryBlobs(); const refused = [];
    const no = makeCircleMediaPeerHandler({ blobs, isMember: async () => false, onRefused: (why) => refused.push(why) });
    expect((await no('stranger', { circleId: 'c1', key: 'k3abcdefgh', sealed: sealer('x') }))?.refused).toBe(true);
    expect(blobs.m.has(circleFileId('c1', 'k3abcdefgh'))).toBe(false);
    expect(refused).toEqual(['not-a-member']);
    const yes = makeCircleMediaPeerHandler({ blobs, isMember: async () => true });
    await yes('ann', { circleId: 'c1', key: 'k3abcdefgh', sealed: sealer('x') });
    expect(blobs.m.has(circleFileId('c1', 'k3abcdefgh'))).toBe(true);
  });
});

// A FILE IS KEPT WITH ITS CIRCLE (2026-12-23): the same key in two circles is two copies; one held for a circle is never
// found, kept over or served for another.
describe('a file is kept with its circle', () => {
  it("a copy held for one circle does not count as held in another, and each opens in its own circle's bucket", async () => {
    const { createFanMediaBucket: bucketOf, keepFannedMedia: keepOf } = await import('../../src/v2/circleMediaFan.js');
    const blobs = memoryBlobs();
    const keep = keepOf({ blobs });
    expect(await keep({ circleId: 'c1', key: 'k5abcdefgh', sealed: sealer('one') })).toEqual({ kept: true });
    expect(await keep({ circleId: 'c2', key: 'k5abcdefgh', sealed: sealer('two') })).toEqual({ kept: true });
    const c1 = bucketOf({ blobs, circleId: 'c1', fan: async () => ({}) });
    const c3 = bucketOf({ blobs, circleId: 'c3', fan: async () => ({}) });
    expect(await c1.fetchPresigned(await c1.presign('k5abcdefgh'))).toBe(sealer('one'));
    expect(await c3.presign('k5abcdefgh')).toBe(null);
  });
  it('a frame that names no circle is kept nowhere', async () => {
    const { keepFannedMedia: keepOf } = await import('../../src/v2/circleMediaFan.js');
    expect(await keepOf({ blobs: memoryBlobs() })({ key: 'k6abcdefgh', sealed: sealer('x') })).toEqual({ kept: false, reason: 'no-circle' });
  });
});
