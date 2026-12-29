/**
 * A FILE OVER THE FAN'S CAP (ruled 2026-12-23): the fan carries a file up to about 150 KB to every member. A bigger one,
 * up to 5 MB (`circleMedia.askedFileMaxBytes`), stays on the poster's device: the post carries its thumbnail, and a
 * member who taps it asks the poster (or the box) for it. A device keeps a file that big only as the answer to its own
 * ask, so no member can make every phone keep 5 MB it never asked for.
 */
import { describe, it, expect } from 'vitest';
import { hashHex } from '@onderling/core';
// the digest a post's line names for its file (the sealed text's), as uploadBlob makes it
const sealedDigest = (sealed) => `sha256:${hashHex(sealed)}`;
import {
  createFanMediaBucket, makeCircleMediaPeerHandler, circleFileId, FAN_FILE_MAX_BYTES, ASKED_FILE_MAX_BYTES,
} from '../../src/v2/circleMediaFan.js';

const memoryBlobs = () => { const m = new Map(); return { m, get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); } }; };
// sealed as a post seals it (64/27: base64 three times over, circleMediaFan.js SEAL_GROWTH)
const sealedOf = (bytes) => `fp1:${'A'.repeat(Math.ceil((bytes * 64) / 27))}`;
const KEY = 'k7abcdefgh';
// an ask names the file by the post's digest (of its sealed text): the copy the poster made
const BIG = sealedOf(FAN_FILE_MAX_BYTES * 3);
const BIG_DIGEST = sealedDigest(BIG);
// clearly over (the limit on the SEALED text leaves the seal's framing room)
const OVER_ASKED = Math.ceil(ASKED_FILE_MAX_BYTES * 1.2);

describe("the poster's device and a file over the fan's cap", () => {
  it('a file over the cap and under the asked limit is kept here and not fanned', async () => {
    const blobs = memoryBlobs(); const fanned = [];
    const bucket = createFanMediaBucket({ blobs, circleId: 'c1', fan: async (m) => { fanned.push(m); return { sent: 1 }; } });
    await bucket.put(KEY, sealedOf(FAN_FILE_MAX_BYTES * 3));
    expect(blobs.m.has(circleFileId('c1', KEY))).toBe(true);
    expect(fanned).toEqual([]);
  });

  it('a file under the cap is still fanned, once', async () => {
    const blobs = memoryBlobs(); const fanned = [];
    const bucket = createFanMediaBucket({ blobs, circleId: 'c1', fan: async (m) => { fanned.push(m); return { sent: 1 }; } });
    await bucket.put(KEY, sealedOf(10 * 1024));
    expect(fanned.length).toBe(1);
  });

  it('a file over the asked limit is refused, and kept nowhere', async () => {
    const blobs = memoryBlobs();
    const bucket = createFanMediaBucket({ blobs, circleId: 'c1', fan: async () => ({ sent: 1 }) });
    await expect(bucket.put(KEY, sealedOf(OVER_ASKED))).rejects.toThrow(/limit/);
    expect(blobs.m.size).toBe(0);
  });
});

describe("a member's device and a file over the fan's cap", () => {
  const door = (blobs, refused) => makeCircleMediaPeerHandler({ blobs, isMember: async () => true, memberRefOf: async (cid, addr) => addr, onRefused: (w) => refused.push(w) });

  it('a big file nobody here asked for is not kept', async () => {
    const blobs = memoryBlobs(); const refused = [];
    const r = await door(blobs, refused)('ann', { circleId: 'c1', key: KEY, sealed: sealedOf(FAN_FILE_MAX_BYTES * 3) });
    expect(r?.refused).toBe(true);
    expect(blobs.m.size).toBe(0);
    expect(refused).toEqual(['too-big']);
  });

  it('a big file this device asked for, for that circle, is kept; once kept the ask is spent', async () => {
    const blobs = memoryBlobs(); const refused = [];
    const mine = createFanMediaBucket({ blobs, circleId: 'c1', fan: async () => ({ sent: 0 }) });
    mine.expect(KEY, 'ann', BIG_DIGEST);
    await door(blobs, refused)('ann', { circleId: 'c1', key: KEY, sealed: sealedOf(FAN_FILE_MAX_BYTES * 3) });
    expect(blobs.m.has(circleFileId('c1', KEY))).toBe(true);
    // asked in c1, not in c2: the same key in another circle stays a stranger's big file
    await door(blobs, refused)('ann', { circleId: 'c2', key: KEY, sealed: sealedOf(FAN_FILE_MAX_BYTES * 3) });
    expect(blobs.m.has(circleFileId('c2', KEY))).toBe(false);
    expect(refused).toEqual(['too-big']);
  });

  it('the ask is bound to the member asked: the same key from another member is not kept, and the ask still waits for the one asked', async () => {
    const blobs = memoryBlobs(); const refused = [];
    createFanMediaBucket({ blobs, circleId: 'c1', fan: async () => ({ sent: 0 }) }).expect(KEY, 'ann', BIG_DIGEST);
    // mallory is a member too: a race with garbage under the post's key is refused, not kept as the first copy
    await door(blobs, refused)('mallory', { circleId: 'c1', key: KEY, sealed: sealedOf(FAN_FILE_MAX_BYTES * 3) });
    expect(blobs.m.size).toBe(0);
    expect(refused).toEqual(['not-asked-of']);
    await door(blobs, refused)('ann', { circleId: 'c1', key: KEY, sealed: sealedOf(FAN_FILE_MAX_BYTES * 3) });
    expect(blobs.m.has(circleFileId('c1', KEY))).toBe(true);
  });

  it('an ask that names nobody keeps nothing over the cap', async () => {
    const blobs = memoryBlobs(); const refused = [];
    createFanMediaBucket({ blobs, circleId: 'c1', fan: async () => ({ sent: 0 }) }).expect(KEY);
    await door(blobs, refused)('ann', { circleId: 'c1', key: KEY, sealed: sealedOf(FAN_FILE_MAX_BYTES * 3) });
    expect(blobs.m.size).toBe(0);
  });

  it('even an asked file over the asked limit is not kept', async () => {
    const blobs = memoryBlobs(); const refused = [];
    createFanMediaBucket({ blobs, circleId: 'c1', fan: async () => ({ sent: 0 }) }).expect(KEY, 'ann', BIG_DIGEST);
    await door(blobs, refused)('ann', { circleId: 'c1', key: KEY, sealed: sealedOf(OVER_ASKED) });
    expect(blobs.m.size).toBe(0);
  });
});
