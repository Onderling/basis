/**
 * A DEVICE HOLDS A CIRCLE FILE'S COPY BY (KEY, DIGEST), so no post can swap a copy another post opens. Every reader of a
 * post holds its key, so a member can post a second line naming the same key with the digest of other sealed text. The
 * device kept one copy per key, and an asked copy that matched the ask replaced a held copy that did not: a tap on the
 * second post swapped out the first post's file, and a tap on the first swapped it back, on every tap. Now each copy is
 * kept under its own digest beside the others, and a read names the digest its line carries (the gate hands it to the
 * bucket). The box, which may get a wrong copy fanned first, keeps the right one beside it and answers with that.
 */
import { describe, it, expect } from 'vitest';
import { uploadBlob, openBlob, createBlobGatekeeper } from '@onderling/blob-gateway';
import { hashHex } from '@onderling/core';
import { createFanMediaBucket, makeCircleMediaPeerHandler, makeCircleMediaRequestHandler, FAN_SEALED_MAX_CHARS } from '../../src/v2/circleMediaFan.js';
import { forgetPostFiles } from '../../src/v2/circleFileView.js';

const sealedDigest = (sealed) => `sha256:${hashHex(sealed)}`;
const sealer = (text) => `fp1:${Buffer.from(text).toString('base64')}`;
const opener = (sealed) => Buffer.from(sealed.slice(4), 'base64').toString();
/** Other sealed text, as a member would seal their own file: it opens, as theirs. */
const sealOf = (text) => sealer(Buffer.from(text).toString('base64url'));
const blobsWith = () => { const m = new Map(); return { m, get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); } }; };
const allowAll = { verifyToken: async () => ({ webId: 'me' }), acl: { canRead: async () => true } };
const C = 'c1';

/** Anna posts a file: her post's line and the sealed text. */
async function annaPosts(text) {
  const hers = createFanMediaBucket({ blobs: blobsWith(), circleId: C, fan: async () => ({ sent: 0 }) });
  return uploadBlob({ bytes: new TextEncoder().encode(text), bucket: hers, sealer });
}
/** Mallory's post: a line naming Anna's key, with the digest of Mallory's own sealed text. */
const malloryLine = (up, sealed) => ({ ...up.manifestLine, enc: { ...up.manifestLine.enc, digest: sealedDigest(sealed) } });

/** A device: its store, its bucket, its keep door and its gated read (as a circle composition reads: the line's digest goes along). */
function device(blobs = blobsWith()) {
  const refused = [];
  const bucket = createFanMediaBucket({ blobs, circleId: C, fan: async () => ({ sent: 0 }) });
  const door = makeCircleMediaPeerHandler({ blobs, isMember: async () => true, memberRefOf: async (_c, addr) => addr, onRefused: (w) => refused.push(w) });
  const gate = createBlobGatekeeper({ bucket, ...allowAll });
  const read = (line) => openBlob({ ref: line, gate, token: 't', opener, fetch: (url) => bucket.fetchPresigned(url), requireDigest: true }).then((r) => r.ciphertext);
  return { blobs, bucket, door, refused, read };
}

describe('two posts naming one key with different digests', () => {
  it('a tap on the second post does not swap out the first post\'s copy', async () => {
    const up = await annaPosts('the real file');
    const theirs = sealOf('mallory\'s text');
    const b = device();
    // Bram tapped Anna's post: her answer is kept and opens
    b.bucket.expect(up.key, ['anna'], up.manifestLine.enc.digest);
    expect(await b.door('anna', { circleId: C, key: up.key, sealed: up.ciphertext })).toBe(undefined);
    expect(await b.read(up.manifestLine)).toBe(up.ciphertext);
    // Mallory's post names the same key with her own digest; Bram taps it and she answers with matching bytes
    b.bucket.expect(up.key, ['mallory'], sealedDigest(theirs));
    await b.door('mallory', { circleId: C, key: up.key, sealed: theirs });
    // Anna's post still opens Anna's file, with no new ask; Mallory's opens Mallory's text, nobody else's
    expect(await b.read(up.manifestLine)).toBe(up.ciphertext);
    expect(await b.read(malloryLine(up, theirs))).toBe(theirs);
  });

  it('an unasked right copy is not swapped by an ask that names other bytes', async () => {
    const up = await annaPosts('fanned to everyone');
    const theirs = sealOf('swap');
    const b = device();
    await b.door('anna', { circleId: C, key: up.key, sealed: up.ciphertext });   // Anna's fan, unasked
    b.bucket.expect(up.key, ['mallory'], sealedDigest(theirs));                  // a tap on Mallory's post
    await b.door('mallory', { circleId: C, key: up.key, sealed: theirs });
    expect(await b.read(up.manifestLine)).toBe(up.ciphertext);
  });

  it('the copies outlive the device\'s asks: a bucket made again over the same store reads both', async () => {
    const up = await annaPosts('kept');
    const theirs = sealOf('other');
    const b = device();
    await b.door('anna', { circleId: C, key: up.key, sealed: up.ciphertext });
    b.bucket.expect(up.key, ['mallory'], sealedDigest(theirs));
    await b.door('mallory', { circleId: C, key: up.key, sealed: theirs });
    const again = device(b.blobs);
    expect(await again.read(up.manifestLine)).toBe(up.ciphertext);
    expect(await again.read(malloryLine(up, theirs))).toBe(theirs);
  });

  it('a copy is never put over: the same text again is already here', async () => {
    const up = await annaPosts('once');
    const b = device();
    await b.door('anna', { circleId: C, key: up.key, sealed: up.ciphertext });
    const before = new Map(b.blobs.m);
    await b.door('cor', { circleId: C, key: up.key, sealed: up.ciphertext });
    expect(b.refused).toEqual(['already-held']);
    expect(b.blobs.m).toEqual(before);
  });
});

describe('the box, fanned a wrong copy first', () => {
  it('keeps the right copy beside it and answers an ask with the right one', async () => {
    const up = await annaPosts('the poster is away later');
    const box = device();
    await box.door('mallory', { circleId: C, key: up.key, sealed: sealOf('spoilt') });   // first, unasked
    await box.door('anna', { circleId: C, key: up.key, sealed: up.ciphertext });         // Anna's own fan, unasked
    const answered = [];
    const ask = makeCircleMediaRequestHandler({ blobs: box.blobs, memberRefOf: async () => 'bram', answer: async (a) => { answered.push(a.sealed); } });
    await ask('bram-addr', { circleId: C, key: up.key, digest: up.manifestLine.enc.digest });
    expect(answered).toEqual([up.ciphertext]);
  });

  // THE BOX KEEPS A FILE OVER THE FAN'S CAP UNASKED (keepsOverCap): two posts naming one key, each sent to it, are both
  // kept, beside each other, and each ask gets the copy its digest names
  it('keeps two over-cap copies under one key and answers each ask with the copy it names', async () => {
    const big = (n) => new Uint8Array(200 * 1024).map((_, i) => (i * n) % 251);
    const up = await annaPosts(Buffer.from(big(7)).toString('latin1'));
    const theirs = sealOf(Buffer.from(big(11)).toString('latin1'));
    expect(up.ciphertext.length).toBeGreaterThan(FAN_SEALED_MAX_CHARS);
    expect(theirs.length).toBeGreaterThan(FAN_SEALED_MAX_CHARS);
    const blobs = blobsWith(); const refused = [];
    const door = makeCircleMediaPeerHandler({ blobs, keepsOverCap: true, isMember: async () => true, memberRefOf: async (_c, addr) => addr, onRefused: (w) => refused.push(w) });
    expect(await door('anna', { circleId: C, key: up.key, sealed: up.ciphertext })).toBe(undefined);
    expect(await door('mallory', { circleId: C, key: up.key, sealed: theirs })).toBe(undefined);
    expect(refused).toEqual([]);
    const answered = [];
    const ask = makeCircleMediaRequestHandler({ blobs, memberRefOf: async (_c, addr) => addr, answer: async (a) => { answered.push(a.sealed); } });
    await ask('bram', { circleId: C, key: up.key, digest: up.manifestLine.enc.digest });
    await ask('cor', { circleId: C, key: up.key, digest: sealedDigest(theirs) });
    expect(answered[0] === up.ciphertext, 'Bram, asking for Anna\'s file, got another copy').toBe(true);
    expect(answered[1] === theirs, 'Cor, asking for the second post\'s file, got another copy').toBe(true);
    expect(answered).toHaveLength(2);
  });
});

describe('a post deleted on this device', () => {
  it('forgets the copy its line names, and not another post\'s copy under the key', async () => {
    const up = await annaPosts('mine to forget');
    const theirs = sealOf('theirs stays');
    const b = device();
    await b.door('anna', { circleId: C, key: up.key, sealed: up.ciphertext });
    b.bucket.expect(up.key, ['mallory'], sealedDigest(theirs));
    await b.door('mallory', { circleId: C, key: up.key, sealed: theirs });
    const media = { mediaGateway: { bucket: b.bucket } };
    expect(await forgetPostFiles({ media, post: { attachments: [{ source: up.manifestLine }] }, result: { ok: true } })).toBe(1);
    await expect(b.read(up.manifestLine)).rejects.toThrow();
    expect(await b.read(malloryLine(up, theirs))).toBe(theirs);
  });
});
