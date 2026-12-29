/**
 * A CIRCLE FILE IS NAMED BY ITS DIGEST, not by its key alone. Every member holds the key a post names, and since
 * a tap asks the circle's box too, the box can answer as well; an answer was checked only for its sealing envelope and the
 * sender's membership, and "the first copy stays" kept whatever came first. The post's manifest line now carries the
 * digest of the sealed text (`enc.digest`, uploadBlob), and the device keeps an asked copy only when it matches: a wrong
 * copy is refused and the ask stays open for the right one. A line without a digest is refused (a reset release keeps
 * no old lines, docs/conventions/naming-and-compatibility.md).
 */
import { describe, it, expect } from 'vitest';
import { uploadBlob, openBlob, createBlobGatekeeper } from '@onderling/blob-gateway';
import { hashHex } from '@onderling/core';
import { makeCircleMediaRequestHandler, createFanMediaBucket, keepFannedMedia, makeCircleMediaPeerHandler, circleFileId, circleMediaAskArgs, circleBoxRefs, FAN_SEALED_MAX_CHARS } from '../../src/v2/circleMediaFan.js';
import { openCircleCardLine, viewCircleFile, readCircleCardFile, fileOpenWords, FILE_NOT_HELD_ERRORS } from '../../src/v2/circleFileView.js';

const sealedDigest = (sealed) => `sha256:${hashHex(sealed)}`;   // as uploadBlob names a file in its line
const sealer = (text) => `fp1:${Buffer.from(text).toString('base64')}`;
const opener = (sealed) => Buffer.from(sealed.slice(4), 'base64').toString();
const blobsWith = (entries = []) => { const m = new Map(entries); return { m, get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); } }; };
const allowAll = { verifyToken: async () => ({ webId: 'me' }), acl: { canRead: async () => true } };
const C = 'c1';

/** Anna posts a file: the line her post carries, and the sealed text her device holds. */
async function annaPosts(bytes) {
  const hers = createFanMediaBucket({ blobs: blobsWith(), circleId: C, fan: async () => ({ sent: 0 }) });
  return uploadBlob({ bytes, bucket: hers, sealer });
}

/** Bram's device: its store, its bucket, its door, and the gated read the chip opens through. */
function bram() {
  const blobs = blobsWith(); const refused = [];
  const bucket = createFanMediaBucket({ blobs, circleId: C, fan: async () => ({ sent: 0 }) });
  const door = makeCircleMediaPeerHandler({ blobs, isMember: async () => true, memberRefOf: async (_c, addr) => addr, onRefused: (w) => refused.push(w) });
  const gate = createBlobGatekeeper({ bucket, ...allowAll });
  const open = (line) => openBlob({ ref: line, gate, token: 't', opener, fetch: (url) => bucket.fetchPresigned(url), requireDigest: true });
  return { blobs, bucket, door, refused, open, held: (key) => blobs.m.get(circleFileId(C, key)) ?? null };
}

describe('the line names the file by its digest', () => {
  it('uploadBlob puts the digest of the sealed text in the line', async () => {
    const up = await annaPosts(new Uint8Array([1, 2, 3]));
    expect(up.manifestLine.enc.digest).toBe(sealedDigest(up.ciphertext));
    expect(up.manifestLine.enc.digest).toMatch(/^sha256:[0-9a-f]{64}$/);
  });
});

describe('a member answers an ask with other bytes under the right key', () => {
  it('a file over the fan\'s cap: the wrong copy is refused, nothing is kept, and the ask stays open for the right one', async () => {
    const big = new Uint8Array(200 * 1024).map((_, i) => (i * 7) % 251);
    const up = await annaPosts(big);
    expect(up.ciphertext.length).toBeGreaterThan(FAN_SEALED_MAX_CHARS);
    const b = bram();
    b.bucket.expect(up.key, ['anna', 'cor'], up.manifestLine.enc.digest);
    // Cor holds the key (every member reads it in the post) and answers first, with other sealed text of the same size
    const spoilt = sealer('x'.repeat(big.length));
    expect((await b.door('cor', { circleId: C, key: up.key, sealed: spoilt }))?.refused).toBe(true);
    expect(b.refused).toEqual(['wrong-digest']);
    expect(b.held(up.key)).toBe(null);
    // Anna's answer still finds the ask open, and is kept
    expect(await b.door('anna', { circleId: C, key: up.key, sealed: up.ciphertext })).toBe(undefined);
    expect(b.held(up.key)).toBe(up.ciphertext);
    expect((await b.open(up.manifestLine)).bytes[4321]).toBe(big[4321]);
  });

  it('a file under the cap, asked: the wrong copy is refused the same way', async () => {
    const up = await annaPosts(new Uint8Array(2048).map((_, i) => i % 13));
    const b = bram();
    b.bucket.expect(up.key, ['anna'], up.manifestLine.enc.digest);
    expect((await b.door('cor', { circleId: C, key: up.key, sealed: sealer('spoilt') }))?.refused).toBe(true);
    expect(b.refused).toEqual(['wrong-digest']);
    expect(await b.door('anna', { circleId: C, key: up.key, sealed: up.ciphertext })).toBe(undefined);
    expect(b.held(up.key)).toBe(up.ciphertext);
  });

  it('a wrong copy fanned before anyone asked does not open, and the asked right copy takes its place', async () => {
    const up = await annaPosts(new Uint8Array(2048).map((_, i) => i % 17));
    const b = bram();
    // Cor fans first, unasked, under Anna's key: the door cannot know the post's digest yet, so it keeps it
    await b.door('cor', { circleId: C, key: up.key, sealed: sealer('spoilt') });
    expect(b.held(up.key)).toBe(sealer('spoilt'));
    // the read checks the line's digest: the spoilt copy does not open as Anna's file
    await expect(b.open(up.manifestLine)).rejects.toMatchObject({ code: 'BLOB_DIGEST_MISMATCH' });
    // the tap asks, with the digest; Anna's answer replaces the spoilt copy
    b.bucket.expect(up.key, ['anna'], up.manifestLine.enc.digest);
    expect(await b.door('anna', { circleId: C, key: up.key, sealed: up.ciphertext })).toBe(undefined);
    expect(b.held(up.key)).toBe(up.ciphertext);
    expect([...(await b.open(up.manifestLine)).bytes]).toEqual([...new Uint8Array(2048).map((_, i) => i % 17)]);
  });

  it('a held right copy is not replaced by another answer: it is already here', async () => {
    const up = await annaPosts(new Uint8Array([9, 9, 9]));
    const b = bram();
    b.bucket.expect(up.key, ['anna', 'cor'], up.manifestLine.enc.digest);
    await b.door('anna', { circleId: C, key: up.key, sealed: up.ciphertext });
    await b.door('cor', { circleId: C, key: up.key, sealed: sealer('late') });
    expect(b.held(up.key)).toBe(up.ciphertext);
  });

  it('keepFannedMedia alone: an asked digest that does not match is refused as wrong-digest', async () => {
    const blobs = blobsWith();
    const bucket = createFanMediaBucket({ blobs, circleId: C, fan: async () => ({ sent: 0 }) });
    bucket.expect('k1abcdefgh', ['anna'], sealedDigest(sealer('right')));
    const keep = keepFannedMedia({ blobs });
    expect(await keep({ circleId: C, key: 'k1abcdefgh', sealed: sealer('wrong') }, { senderRef: async () => 'anna' })).toEqual({ kept: false, reason: 'wrong-digest' });
  });
});

describe('a line without a digest is refused (a declared data break)', () => {
  it('the tap asks nobody for it', () => {
    expect(circleMediaAskArgs({ circleId: C, line: { ref: 'blob://k1abcdefgh', enc: { sealed: true } }, posterRef: 'anna' })).toBe(null);
    expect(circleMediaAskArgs({ circleId: C, line: { ref: 'blob://k1abcdefgh', enc: { sealed: true, digest: 'md5:00' } }, posterRef: 'anna' })).toBe(null);
  });

  it('the circle read does not open it, though the bytes are here', async () => {
    const up = await annaPosts(new Uint8Array([4, 2]));
    const b = bram();
    await b.door('anna', { circleId: C, key: up.key, sealed: up.ciphertext });
    const { digest: _d, ...enc } = up.manifestLine.enc;
    await expect(b.open({ ...up.manifestLine, enc })).rejects.toMatchObject({ code: 'BLOB_NO_DIGEST' });
  });
});

describe("the circle's box, as the tap asks it", () => {
  it('a box is the row the fold PROVED a function (provenKind); a row that only says kind: function is not asked', () => {
    const roster = [
      { webid: 'anna' },
      { webid: 'box-1', kind: 'function', provenKind: 'function' },
      { webid: 'claims-box', kind: 'function' },
    ];
    expect(circleBoxRefs(roster)).toEqual(['box-1']);
  });

  it('the tap never asks the viewer itself, though its own row is on the roster', async () => {
    const asked = [];
    const callSkill = async (app, op, args) => {
      if (op === 'listGroupMembers') return { members: [{ webid: 'anna' }, { webid: 'me-box', provenKind: 'function' }, { webid: 'box-1', provenKind: 'function' }] };
      asked.push(args.to);
      return { sent: 1 };
    };
    const media = { localActor: 'me-box', openFullImage: async () => { throw new Error('not held'); }, mediaGateway: { bucket: { expect() {} } } };
    const line = { ref: 'blob://k1abcdefgh', enc: { sealed: true, digest: sealedDigest(sealer('f')) } };
    const r = await openCircleCardLine({ media, line, circleId: C, posterRef: 'anna', callSkill, waitMs: 20, stepMs: 5, boxAfterMs: 0, sleep: () => Promise.resolve() });
    expect(r).toEqual({ error: 'asked' });
    expect(asked).toEqual([['anna'], ['box-1']]);
  });

  it('the ask notes the line\'s digest on the bucket, with the members asked', async () => {
    const noted = [];
    const media = { openFullImage: async () => { throw new Error('not held'); }, mediaGateway: { bucket: { expect: (...a) => noted.push(a) } } };
    const digest = sealedDigest(sealer('f'));
    const line = { ref: 'blob://k1abcdefgh', enc: { sealed: true, digest } };
    await openCircleCardLine({ media, line, circleId: C, posterRef: 'anna', callSkill: async () => ({ members: [] }), waitMs: 10, stepMs: 5, boxAfterMs: 1e9, sleep: () => Promise.resolve() });
    expect(noted).toEqual([['k1abcdefgh', ['anna'], digest]]);
  });
});

// THE ANSWERING SIDE HEALS: the ask names the digest, and a device (the poster's, the box) answers only with the copy it
// names. A wrong copy it holds (fanned to it first by a member) is dropped, so the right copy is kept when it next comes;
// otherwise the box, asked exactly when the poster is away, would hand out the wrong copy for good.
describe('the answering device answers only with the copy the ask names', () => {
  const answering = (held) => {
    const blobs = { ...blobsWith(held ? [[circleFileId(C, 'k1abcdefgh'), held]] : []), delete: async (k) => { blobs.m.delete(k); } };
    const answered = []; const refused = [];
    const door = makeCircleMediaRequestHandler({ blobs, memberRefOf: async () => 'bram', answer: async (a) => { answered.push(a); }, onRefused: (w) => refused.push(w) });
    return { blobs, door, answered, refused };
  };

  it('a matching copy is answered', async () => {
    const a = answering(sealer('right'));
    await a.door('bram-addr', { circleId: C, key: 'k1abcdefgh', digest: sealedDigest(sealer('right')) });
    expect(a.answered.map((x) => x.sealed)).toEqual([sealer('right')]);
  });

  it('a held copy that is not the one asked for is not sent; the right one replaces it when it comes, and is answered', async () => {
    const a = answering(sealer('spoilt'));
    const right = sealedDigest(sealer('right'));
    await a.door('bram-addr', { circleId: C, key: 'k1abcdefgh', digest: right });
    expect(a.answered).toEqual([]);
    expect(a.refused).toEqual(['wrong-held']);
    // marked, not dropped: an asker naming a wrong digest does not make the device lose its copy
    expect(a.blobs.m.get(circleFileId(C, 'k1abcdefgh'))).toBe(sealer('spoilt'));
    // another wrong copy is still refused; the right copy, fanned again, replaces the spoilt one
    const keep = keepFannedMedia({ blobs: a.blobs });
    expect(await keep({ circleId: C, key: 'k1abcdefgh', sealed: sealer('other') })).toEqual({ kept: false, reason: 'wrong-digest' });
    expect(await keep({ circleId: C, key: 'k1abcdefgh', sealed: sealer('right') })).toEqual({ kept: true });
    await a.door('cor-addr', { circleId: C, key: 'k1abcdefgh', digest: right });
    expect(a.answered.map((x) => x.sealed)).toEqual([sealer('right')]);
  });

  it('this device\'s own ask for the file is not replaced by another asker\'s digest', async () => {
    const a = answering(sealer('spoilt'));
    const bucket = createFanMediaBucket({ blobs: a.blobs, circleId: C, fan: async () => ({}) });
    bucket.expect('k1abcdefgh', ['anna'], sealedDigest(sealer('mine')));
    await a.door('bram-addr', { circleId: C, key: 'k1abcdefgh', digest: sealedDigest(sealer('theirs')) });
    const keep = keepFannedMedia({ blobs: a.blobs });
    expect(await keep({ circleId: C, key: 'k1abcdefgh', sealed: sealer('theirs') })).toEqual({ kept: false, reason: 'wrong-digest' });
    expect(await keep({ circleId: C, key: 'k1abcdefgh', sealed: sealer('mine') })).toEqual({ kept: true });
  });

  it('an ask that names no digest is not answered', async () => {
    const a = answering(sealer('right'));
    await a.door('bram-addr', { circleId: C, key: 'k1abcdefgh' });
    expect(a.answered).toEqual([]);
    expect(a.refused).toEqual(['no-digest']);
  });

  it('the tap\'s ask carries the line\'s digest to the member asked', () => {
    const digest = sealedDigest(sealer('f'));
    expect(circleMediaAskArgs({ circleId: C, line: { ref: 'blob://k1abcdefgh', enc: { sealed: true, digest } }, posterRef: 'anna' })).toEqual({ groupId: C, key: 'k1abcdefgh', digest, to: ['anna'] });
  });
});

// A FILE FROM BEFORE THIS VERSION (its line names no digest) cannot be asked for or opened: its thumbnail shows, NOT as
// waiting, with the words that say why, and a card says the same.
describe('a file posted before this version', () => {
  const old = { ref: 'blob://k1abcdefgh', enc: { sealed: true } };
  it('the board shows its thumbnail, not waiting, with the words for an old file; nobody is asked', async () => {
    const shown = []; const asked = [];
    const r = await viewCircleFile({ media: { openFullImage: async () => { throw new Error('no digest'); } }, att: { source: old, thumbnail: 'data:image/jpeg;base64,T' }, post: { createdBy: 'anna' }, circleId: C,
      callSkill: async (...a) => { asked.push(a); return {}; }, show: (uri, st) => shown.push({ uri, ...st }) });
    expect(r).toBe('old-line');
    expect(shown).toEqual([{ uri: 'data:image/jpeg;base64,T', pending: false, note: 'media.open.old_line' }]);
    expect(asked).toEqual([]);
  });

  it('a card says it is from before this version, by name', async () => {
    const r = await readCircleCardFile({ card: { snapshot: { source: old } }, media: { openFullImage: async () => { throw new Error('no digest'); } }, circleId: C, posterRef: 'anna', callSkill: async () => ({}) });
    expect(r).toEqual({ ok: false, error: 'old-line' });
    expect(fileOpenWords(r)).toEqual({ key: 'media.open.old_line', params: { error: 'old-line' } });
    expect(FILE_NOT_HELD_ERRORS).toContain('old-line');
  });
});
