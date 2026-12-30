/**
 * A FILE IN A CIRCLE WITH NO KEY OF ITS OWN (a plain circle: most alpha circles have no pod, and refused attachments).
 * Ruled 2026-12-22: each file is sealed with a fresh key of its own, and that key rides in the post's manifest line, so
 * the file is exactly as private as the post that carries it; the post travels sealed per member, so the relay never
 * sees the key. The fan carries only the sealed file, never the key. A removed member keeps old posts, and so the old
 * files: the limits page says the same of a removed device.
 *
 * Through the real path a post takes: `createMediaEmbed` over the circle's composition, the fan bucket, the door on a
 * member's device, the member's own composition opening the file and the thumbnail.
 */
import { describe, it, expect } from 'vitest';
import { openThumbnail } from '@onderling/blob-gateway';
import { createCircleMediaComposition } from '../../src/v2/circleMediaGateway.js';
import { createFanMediaBucket, makeCircleMediaPeerHandler, FAN_FILE_MAX_BYTES } from '../../src/v2/circleMediaFan.js';
import { createMediaEmbed } from '../../src/core/handlers/mediaEmbed.js';

function memoryBlobs() {
  const m = new Map();
  return { m, put: async (id, v) => { m.set(id, v); }, get: async (id) => m.get(id) ?? null };
}
const plain = async () => null;   // a plain circle: no strategy that seals the whole circle

async function post({ comp, bytes }) {
  return createMediaEmbed({}, { file: { name: 'a.jpg', type: 'image/jpeg' }, mediaGateway: comp.mediaGateway, localActor: 'anna',
    encodeImage: async () => ({ mime: 'image/jpeg', dataB64: Buffer.from(bytes).toString('base64'), width: 2, height: 2, thumbnail: `data:image/jpeg;base64,${Buffer.from([9, 9]).toString('base64')}` }) });
}

describe('a plain circle', () => {
  it('composes (it used to compose to nothing and refuse the file)', async () => {
    const comp = await createCircleMediaComposition({ circleId: 'p1', getSealStrategy: plain, localActor: 'anna',
      bucket: createFanMediaBucket({ circleId: 'p1', blobs: memoryBlobs(), fan: async () => ({ sent: 0 }) }) });
    expect(comp).not.toBeNull();
  });

  it("each file gets its own key, in the post's line and nowhere in what the fan carries; a member opens file and thumbnail", async () => {
    const fanned = [];
    const anna = await createCircleMediaComposition({ circleId: 'p1', getSealStrategy: plain, localActor: 'anna',
      bucket: createFanMediaBucket({ circleId: 'p1', blobs: memoryBlobs(), fan: async (m) => { fanned.push(m); return { sent: 1 }; } }) });
    const first = await post({ comp: anna, bytes: [1, 2, 3] });
    const second = await post({ comp: anna, bytes: [4, 5] });
    expect(first.kind, JSON.stringify(first)).toBe('media-card');
    const lineOf = (r) => r.snapshot.source;
    const [l1, l2] = [lineOf(first), lineOf(second)];
    expect(typeof l1.enc.fileKey).toBe('string');
    expect(l1.enc.fileKey).not.toBe(l2.enc.fileKey);
    expect(fanned).toHaveLength(2);
    for (const m of fanned) expect(JSON.stringify(m)).not.toContain(l1.enc.fileKey);
    for (const m of fanned) expect(JSON.stringify(m)).not.toContain(l2.enc.fileKey);

    const blobs = memoryBlobs();
    const door = makeCircleMediaPeerHandler({ blobs, isMember: () => true });
    for (const m of fanned) await door('anna-addr', { circleId: 'p1', ...m });
    const bram = await createCircleMediaComposition({ circleId: 'p1', getSealStrategy: plain, localActor: 'bram',
      bucket: createFanMediaBucket({ circleId: 'p1', blobs, fan: async () => ({ sent: 0 }) }) });
    const { bytes } = await bram.openFullImage(l1);
    expect([...bytes]).toEqual([1, 2, 3]);
    expect([...openThumbnail({ line: l1, opener: bram.mediaGateway.opener })]).toEqual([9, 9]);
  });

  it('a circle whose seal could not be read still composes to nothing (unresolved is not plain)', async () => {
    const comp = await createCircleMediaComposition({ circleId: 'p1', getSealStrategy: async () => { throw new Error('pod down'); }, localActor: 'anna',
      bucket: createFanMediaBucket({ circleId: 'p1', blobs: memoryBlobs(), fan: async () => ({ sent: 0 }) }) });
    expect(comp).toBeNull();
  });
});

// THE PICTURE IS ENCODED FOR THE CIRCLE'S CAP (the encoder used to aim at 600 KB, four times what the fan bucket takes):
// the post hands the bucket's cap to the encoder.
describe("a circle file's rendition", () => {
  it("the encoder is asked for the fan bucket's cap", async () => {
    const comp = await createCircleMediaComposition({ circleId: 'p1', getSealStrategy: plain, localActor: 'anna',
      bucket: createFanMediaBucket({ circleId: 'p1', blobs: memoryBlobs(), fan: async () => ({ sent: 0 }) }) });
    const asked = [];
    await createMediaEmbed({}, { file: { name: 'a.jpg', type: 'image/jpeg' }, mediaGateway: comp.mediaGateway, localActor: 'anna',
      encodeImage: async (_f, opts) => { asked.push(opts); return { mime: 'image/jpeg', dataB64: 'AQID', width: 1, height: 1 }; } });
    expect(asked[0]?.maxBytes).toBe(FAN_FILE_MAX_BYTES);
  });
});
