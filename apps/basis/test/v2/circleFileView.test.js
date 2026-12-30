/**
 * A TAP ON A CIRCLE FILE (files in a circle, ruled 2026-12-22): the file opens when this device holds its bytes;
 * otherwise the sealed thumbnail shows at once, marked as waiting, the poster is asked, and the picture replaces the
 * thumbnail when the bytes arrive. One decision for web and phone; the shells only paint what it shows.
 */
import { describe, it, expect } from 'vitest';
import { viewCircleFile, bytesToStdB64 } from '../../src/v2/circleFileView.js';

const KEY = 'k1abcdefgh';
// a line names its file's digest (the sealed text's): a tap asks for no line without one
const DIGEST = `sha256:${'a'.repeat(64)}`;
const line = { type: 'blob', ref: `blob://${KEY}`, enc: { sealed: true, digest: DIGEST } };
const att = { source: line, thumbnail: 'data:image/jpeg;base64,THUMB', mime: 'image/png' };
const post = { id: 'p1', createdBy: 'anna' };
const PNG = new Uint8Array([137, 80, 78, 71]);

function setup({ heldAfter = Infinity } = {}) {
  const shown = []; const asked = []; let tries = 0;
  const media = { openFullImage: async () => { tries += 1; if (tries > heldAfter) return { bytes: PNG, media: { mime: 'image/png' } }; throw new Error('not held'); } };
  const callSkill = async (app, op, args, opts) => { asked.push({ app, op, args, opts }); return { sent: 1 }; };
  const run = (o = {}) => viewCircleFile({ media, att, post, circleId: 'c1', callSkill, show: (uri, s) => shown.push({ uri, ...s }),
    waitMs: 50, stepMs: 5, sleep: () => Promise.resolve(), ...o });
  return { run, shown, asked, tries: () => tries };
}

describe('a tap on a circle file', () => {
  it('held here: the picture opens, nobody is asked', async () => {
    const s = setup({ heldAfter: 0 });
    expect(await s.run()).toBe('opened');
    expect(s.shown).toEqual([{ uri: `data:image/png;base64,${bytesToStdB64(PNG)}`, pending: false }]);
    expect(s.asked).toEqual([]);
  });

  it('missed here: the thumbnail shows waiting, the poster alone is asked, and the picture replaces it when it arrives', async () => {
    const s = setup({ heldAfter: 3 });
    expect(await s.run()).toBe('arrived');
    expect(s.shown[0]).toEqual({ uri: att.thumbnail, pending: true });
    expect(s.asked).toEqual([{ app: 'pinboard', op: 'askCircleMedia', args: { groupId: 'c1', key: KEY, digest: DIGEST, to: ['anna'] }, opts: { door: 'tap' } }]);
    expect(s.shown.at(-1)).toEqual({ uri: `data:image/png;base64,${bytesToStdB64(PNG)}`, pending: false });
  });

  it('the ask is noted on this circle\'s bucket BEFORE it goes, so a file over the fan\'s cap is kept when it comes', async () => {
    const order = [];
    const s = setup();
    const bucket = { expect: (key, askedRef, digest) => order.push(['expect', key, askedRef, digest]) };
    const callSkill = async (app, op) => { order.push(['ask', op]); return { sent: 1 }; };
    await s.run({ media: { openFullImage: async () => { throw new Error('not held'); }, mediaGateway: { bucket } }, callSkill });
    expect(order).toEqual([['expect', KEY, ['anna'], DIGEST], ['ask', 'askCircleMedia']]);   // asked of the poster alone
  });

  it('nothing arrives in time: the thumbnail stays, marked waiting, and the tap says it asked', async () => {
    const s = setup();
    expect(await s.run()).toBe('asked');
    expect(s.shown).toEqual([{ uri: att.thumbnail, pending: true }]);
  });

  // THE BOX KEEPS A CIRCLE'S FILES AND ANSWERS AN ASK (decision 2026-12-23): when the poster does not answer in time, the
  // circle's box members (the rows the roster fold proved a function, `provenKind`) are asked too, once, and noted on the bucket first
  it('the poster does not answer: after a while the circle\'s box is asked too, noted first, and the picture comes from it', async () => {
    const order = []; let held = false;
    const roster = [{ webid: 'anna' }, { webid: 'bram' }, { webid: 'box-1', kind: 'function', provenKind: 'function' }];
    const bucket = { expect: (key, refs) => order.push(['expect', refs]) };
    const media = { openFullImage: async () => { if (held) return { bytes: PNG, media: { mime: 'image/png' } }; throw new Error('not held'); }, mediaGateway: { bucket } };
    const callSkill = async (app, op, args) => {
      if (op === 'listGroupMembers') return { members: roster };
      order.push(['ask', args.to]);
      if (args.to.includes('box-1')) held = true;   // the box answers; the poster never does
      return { sent: 1 };
    };
    const s = setup();
    expect(await s.run({ media, callSkill, waitMs: 100, stepMs: 5, boxAfterMs: 20 })).toBe('arrived');
    expect(order).toEqual([['expect', ['anna']], ['ask', ['anna']], ['expect', ['box-1']], ['ask', ['box-1']]]);
  });

  it('the poster answers before the wait for the box is over: the box is not asked', async () => {
    const asked = [];
    const callSkill = async (app, op, args) => { asked.push(op === 'askCircleMedia' ? args.to : op); return { members: [{ webid: 'box-1', provenKind: 'function' }] }; };
    const s = setup({ heldAfter: 2 });
    expect(await s.run({ callSkill, waitMs: 100, stepMs: 5, boxAfterMs: 50 })).toBe('arrived');
    expect(asked).toEqual([['anna']]);
  });

  it('a circle with no box: only the poster is asked, as before', async () => {
    const asked = [];
    const callSkill = async (app, op, args) => { asked.push(op === 'askCircleMedia' ? args.to : op); return { members: [{ webid: 'anna' }, { webid: 'bram' }] }; };
    const s = setup();
    expect(await s.run({ callSkill, waitMs: 100, stepMs: 5, boxAfterMs: 20 })).toBe('asked');
    expect(asked).toEqual([['anna'], 'listGroupMembers']);
  });

  it('the author named on the carried post (source.from) is the one asked', async () => {
    const s = setup();
    await s.run({ post: { id: 'p1', source: { from: 'anna-carried' }, createdBy: 'bram' } });
    expect(s.asked[0].args.to).toEqual(['anna-carried']);
  });

  it('no circle media here, or no poster: the thumbnail, and no ask', async () => {
    const a = setup();
    expect(await a.run({ media: null })).toBe('thumbnail');
    const b = setup();
    expect(await b.run({ post: { id: 'p1' } })).toBe('thumbnail');
    expect([...a.asked, ...b.asked]).toEqual([]);
  });
});

// A POST DELETED HERE TAKES ITS FILES FROM THIS DEVICE ONLY (Frits 2026-12-23, decisions.md)
describe('a post deleted on this device', () => {
  it("forgets the post's files in this circle's bucket once the delete is done; a refused delete forgets nothing", async () => {
    const { forgetPostFiles } = await import('../../src/v2/circleFileView.js');
    const { createFanMediaBucket, circleFileId } = await import('../../src/v2/circleMediaFan.js');
    const m = new Map();
    const blobs = { m, get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); } };
    m.set(circleFileId('c1', KEY), 'fp1:x'); m.set(circleFileId('c2', KEY), 'fp1:y');
    const media = { mediaGateway: { bucket: createFanMediaBucket({ blobs, circleId: 'c1', fan: async () => ({}) }) } };
    // the post's line names the copy held (its digest): a delete forgets that copy, never another post's under the key
    const { sealedDigest } = await import('@onderling/blob-gateway');
    const held = { ...line, enc: { ...line.enc, digest: sealedDigest('fp1:x') } };
    const post = { id: 'p1', attachments: [{ source: held }, { source: { ref: 'https://elsewhere' } }] };
    expect(await forgetPostFiles({ media, post, result: { refusal: { layer: 'availability' } } })).toBe(0);
    expect(m.has(circleFileId('c1', KEY))).toBe(true);
    expect(await forgetPostFiles({ media, post, result: { ok: true } })).toBe(1);
    expect(m.has(circleFileId('c1', KEY))).toBe(false);
    expect(m.has(circleFileId('c2', KEY)), 'the same key in another circle is not this post').toBe(true);
  });
});
