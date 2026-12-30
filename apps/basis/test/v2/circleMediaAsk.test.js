/**
 * A MEMBER WHOSE DEVICE MISSED A FILE ASKS THE POSTER (ruled 2026-12-22): `{circleId, key}` goes to the poster alone; the
 * poster's device answers with the sealed bytes, to the asker alone, only to a member on its roster, and one asker once
 * per key per few minutes (a member cannot make a phone send in a loop).
 */
import { describe, it, expect } from 'vitest';
import { hashHex } from '@onderling/core';
// the digest a post's line names for its file (the sealed text's), as uploadBlob makes it
const sealedDigest = (sealed) => `sha256:${hashHex(sealed)}`;
import { makeCircleMediaRequestHandler, circleMediaAskArgs, circleFileId, circleBoxRefs, createFanMediaBucket, keepFannedMedia } from '../../src/v2/circleMediaFan.js';

const sealer = (text) => `fp1:${Buffer.from(text).toString('base64')}`;
const blobsWith = (entries) => { const m = new Map(entries); return { m, get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); } }; };
const KEY = 'k1abcdefgh';
// the ask names the file by the post's digest; the poster's door answers only with that copy
const ASKS = sealedDigest(sealer('the file'));

function poster({ refs = { 'bram-addr': 'bram' }, everyMs = 180_000, heldFor = 'c1' } = {}) {
  const answered = []; const refused = []; let clock = 1_000;
  const door = makeCircleMediaRequestHandler({
    blobs: blobsWith([[circleFileId(heldFor, KEY), sealer('the file')]]),
    memberRefOf: async (_cid, addr) => refs[addr] ?? null,
    answer: async (a) => { answered.push(a); return { sent: 1 }; },
    onRefused: (why) => refused.push(why),
    everyMs, now: () => clock,
  });
  return { door, answered, refused, later: (ms) => { clock += ms; } };
}

describe("the poster's door answers a member's ask", () => {
  it('a member asks: the sealed bytes go to that member alone', async () => {
    const p = poster();
    expect(await p.door('bram-addr', { subtype: 'circle-media-request', circleId: 'c1', key: KEY, digest: ASKS })).toBe(undefined);
    expect(p.answered).toEqual([{ circleId: 'c1', key: KEY, sealed: sealer('the file'), to: ['bram'] }]);
  });

  it('a sender not on the roster is not answered (and not taken)', async () => {
    const p = poster();
    expect((await p.door('stranger-addr', { circleId: 'c1', key: KEY, digest: ASKS }))?.refused).toBe(true);
    expect(p.answered).toEqual([]);
    expect(p.refused).toEqual(['not-a-member']);
  });

  it('a key this device does not hold, or not of the key shape, is not answered', async () => {
    const p = poster();
    await p.door('bram-addr', { circleId: 'c1', key: 'k9zzzzzzzz', digest: ASKS });
    await p.door('bram-addr', { circleId: 'c1', key: '../x' });
    expect(p.answered).toEqual([]);
    expect(p.refused).toEqual(['not-held', 'bad-key']);
  });

  it('one asker, once per key per few minutes: a second ask soon after is not answered; after the window it is', async () => {
    const p = poster({ refs: { 'bram-addr': 'bram', 'cor-addr': 'cor' } });
    await p.door('bram-addr', { circleId: 'c1', key: KEY, digest: ASKS });
    await p.door('bram-addr', { circleId: 'c1', key: KEY, digest: ASKS });
    await p.door('cor-addr', { circleId: 'c1', key: KEY, digest: ASKS });   // another member is their own asker
    expect(p.answered.map((a) => a.to[0])).toEqual(['bram', 'cor']);
    expect(p.refused).toEqual(['asked-too-soon']);
    p.later(180_001);
    await p.door('bram-addr', { circleId: 'c1', key: KEY, digest: ASKS });
    expect(p.answered.map((a) => a.to[0])).toEqual(['bram', 'cor', 'bram']);
  });
});

describe('a file is answered only for the circle it is held for', () => {
  it("a member of circle c1 asking for a key this device holds for circle c2 gets nothing", async () => {
    const p = poster({ heldFor: 'c2' });
    await p.door('bram-addr', { circleId: 'c1', key: KEY, digest: ASKS });
    expect(p.answered).toEqual([]);
    expect(p.refused).toEqual(['not-held']);
  });
});

describe('what a tap on a missing file asks', () => {
  const line = { type: 'blob', ref: `blob://${KEY}`, enc: { sealed: true, digest: sealedDigest(sealer('the file')) } };
  it('the circle, the key from the line, and the poster as the only one asked', () => {
    expect(circleMediaAskArgs({ circleId: 'c1', line, posterRef: 'anna' })).toEqual({ groupId: 'c1', key: KEY, digest: ASKS, to: ['anna'] });
  });
  it('nothing to ask without a poster, a circle, or a blob line', () => {
    expect(circleMediaAskArgs({ circleId: 'c1', line, posterRef: null })).toBe(null);
    expect(circleMediaAskArgs({ circleId: null, line, posterRef: 'anna' })).toBe(null);
    expect(circleMediaAskArgs({ circleId: 'c1', line: { ref: 'https://x' }, posterRef: 'anna' })).toBe(null);
  });
});

describe("the circle's box is asked too, and its answer is kept", () => {
  it('the box members are the rows the roster fold proved a function, minus the ones already asked', () => {
    const roster = [{ webid: 'anna' }, { webid: 'box-1', provenKind: 'function' }, { id: 'box-2', provenKind: 'function' }, { webid: 'box-1', provenKind: 'function' }, { webid: 'p', kind: 'person' }];
    expect(circleBoxRefs(roster)).toEqual(['box-1', 'box-2']);
    expect(circleBoxRefs(roster, { except: ['box-2'] })).toEqual(['box-1']);
    expect(circleBoxRefs(null)).toEqual([]);
  });

  it('a file over the fan\'s cap is kept from the box this device asked, as from the poster; from nobody else', async () => {
    const blobs = blobsWith([]);
    const bucket = createFanMediaBucket({ blobs, circleId: 'c1', fan: async () => ({}), maxBytes: 10 });
    const keep = keepFannedMedia({ blobs, maxBytes: 10 });
    const big = sealer('x'.repeat(40_000));
    bucket.expect(KEY, ['anna'], sealedDigest(big));
    bucket.expect(KEY, ['box-1'], sealedDigest(big));   // the poster did not answer: the box is asked too
    expect(await keep({ circleId: 'c1', key: KEY, sealed: big }, { senderRef: async () => 'bram' })).toEqual({ kept: false, reason: 'not-asked-of' });
    expect(await keep({ circleId: 'c1', key: KEY, sealed: big }, { senderRef: async () => 'box-1' })).toEqual({ kept: true });
    expect(blobs.m.get(circleFileId('c1', KEY))).toBe(big);
  });
});
