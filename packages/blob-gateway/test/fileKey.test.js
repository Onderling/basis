// A FILE SEALED WITH ITS OWN KEY (a circle with no key of its own: its files are as private as the post that carries
// them). The key travels in the manifest line (`enc.fileKey`), which travels inside the post; the bucket holds only the
// sealed file. The opener is handed the line, so a per-file opener reads the key from it; an opener that does not need
// it (a circle's group opener) ignores the second argument.
import { describe, it, expect } from 'vitest';
import { generateGroupKey, makeGroupSealer, makeGroupOpener } from '@onderling/pod-client/sealing';
import { uploadBlob, openBlob, openThumbnail, createBlobGatekeeper } from '../src/index.js';

function memoryBucket() {
  const m = new Map();
  return {
    m,
    put: async (k, v) => { m.set(k, v); },
    presign: async (k) => (m.has(k) ? `mem://${k}` : null),
    fetchPresigned: async (url) => m.get(url.slice('mem://'.length)) ?? null,
  };
}
const perFileOpener = (sealed, line) => makeGroupOpener(line?.enc?.fileKey)(sealed);
const allowAll = { verifyToken: async () => ({ webId: 'me' }), acl: { canRead: async () => true } };

describe('a file sealed with its own key', () => {
  it('the line carries the key, the bucket only the sealed file; the opener gets the line and opens it', async () => {
    const bucket = memoryBucket();
    const fileKey = generateGroupKey();
    const thumb = new Uint8Array([7, 7, 7]);
    const up = await uploadBlob({ bytes: new Uint8Array([1, 2, 3]), bucket, sealer: makeGroupSealer(fileKey), fileKey, media: { mime: 'image/jpeg', thumbnail: thumb } });
    expect(up.manifestLine.enc.fileKey).toBe(fileKey);
    expect(JSON.stringify([...bucket.m.values()])).not.toContain(fileKey);
    const gate = createBlobGatekeeper({ bucket, ...allowAll });
    const { bytes } = await openBlob({ ref: up.manifestLine, gate, token: 't', opener: perFileOpener, fetch: (u) => bucket.fetchPresigned(u) });
    expect([...bytes]).toEqual([1, 2, 3]);
    expect([...openThumbnail({ line: up.manifestLine, opener: perFileOpener })]).toEqual([7, 7, 7]);
  });

  it('a line without its key opens nothing', async () => {
    const bucket = memoryBucket();
    const fileKey = generateGroupKey();
    const up = await uploadBlob({ bytes: new Uint8Array([1]), bucket, sealer: makeGroupSealer(fileKey), fileKey });
    const { fileKey: _gone, ...enc } = up.manifestLine.enc;
    const gate = createBlobGatekeeper({ bucket, ...allowAll });
    await expect(openBlob({ ref: { ...up.manifestLine, enc }, gate, token: 't', opener: perFileOpener, fetch: (u) => bucket.fetchPresigned(u) })).rejects.toThrow();
  });
});
