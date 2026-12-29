/**
 * A CIRCLE FILE OPENS AS WHAT THE RECEIVER ALLOWS, on every shell: the bytes are read with this circle's media, the
 * type is the receiver's (a poster's text/html or svg becomes a plain download), and the name carries the extension
 * of that type, so the phone's own viewer knows what it holds. The board's view clamps the same way.
 */
import { describe, it, expect } from 'vitest';
import { openableFile } from '../../src/v2/fileKind.js';
import { readCircleCardFile, viewCircleFile } from '../../src/v2/circleFileView.js';

const card = (mime, caption) => ({ kind: 'media-card', snapshot: { id: 'media-1', type: 'media', caption, source: { ref: 'blob://r1', enc: { mime, digest: `sha256:${'c'.repeat(64)}` } } } });

describe('openableFile: the type and the name a file opens with', () => {
  it.each([
    ['application/pdf', 'Rooster', 'application/pdf', 'Rooster.pdf'],
    ['audio/mpeg', 'Ons lied', 'audio/mpeg', 'Ons_lied.mp3'],
    ['audio/x-m4a', '', 'audio/x-m4a', 'file.m4a'],
    ['text/plain', 'notes.txt', 'text/plain', 'notes.txt'],
    ['image/jpeg', undefined, 'image/jpeg', 'file.jpg'],
    ['text/html', 'page', 'application/octet-stream', 'page'],
    ['image/svg+xml', 'x.svg', 'application/octet-stream', 'x_svg'],
    ['application/pdf', '📷 rung2-notes.pdf', 'application/pdf', 'rung2-notes.pdf'],
  ])('%s "%s" → %s %s', (mime, caption, outMime, name) => {
    expect(openableFile({ mime, caption })).toEqual({ mime: outMime, name });
  });
});

describe('readCircleCardFile: the bytes of a card, through this circle\'s media', () => {
  it('reads with the card\'s own line and hands base64, the clamped type and the name', async () => {
    const seen = [];
    const media = { openFullImage: async (line) => { seen.push(line); return { bytes: new Uint8Array([104, 105]), media: { mime: 'application/pdf' } }; } };
    const r = await readCircleCardFile({ card: card('application/pdf', 'Rooster'), media });
    expect(seen[0]).toMatchObject({ ref: 'blob://r1' });
    expect(r).toEqual({ ok: true, dataB64: 'aGk=', mime: 'application/pdf', name: 'Rooster.pdf' });
  });
  it('a card with no caption is named by its message\'s own text (the file\'s name, as the circle shows it)', async () => {
    const media = { openFullImage: async () => ({ bytes: new Uint8Array([1]), media: { mime: 'application/pdf' } }) };
    expect((await readCircleCardFile({ card: card('application/pdf'), media, text: 'rung2-notes.pdf' })).name).toBe('rung2-notes.pdf');
    expect((await readCircleCardFile({ card: card('application/pdf', 'Rooster'), media, text: 'rung2-notes.pdf' })).name).toBe('Rooster.pdf');
  });
  it('a poster\'s text/html opens as a plain download, whichever side declared it', async () => {
    const media = { openFullImage: async () => ({ bytes: new Uint8Array([60]), media: { mime: 'text/html' } }) };
    expect((await readCircleCardFile({ card: card('application/pdf', 'x'), media })).mime).toBe('application/octet-stream');
  });
  it('says why it cannot: no media here, no line, or the read failed', async () => {
    expect(await readCircleCardFile({ card: card('application/pdf'), media: null })).toEqual({ ok: false, error: 'no-media' });
    expect(await readCircleCardFile({ card: { kind: 'media-card', snapshot: {} }, media: { openFullImage: async () => ({}) } })).toEqual({ ok: false, error: 'no-line' });
    expect(await readCircleCardFile({ card: card('application/pdf'), media: { openFullImage: async () => { throw new Error('denied'); } } })).toEqual({ ok: false, error: 'not-here' });
  });
});

describe('a card\'s file this device does not hold is asked of its poster', () => {
  const KEY = 'pdfKey0123456789';
  const DIGEST = `sha256:${'b'.repeat(64)}`;
  const bigCard = { kind: 'media-card', snapshot: { id: 'media-2', type: 'media', caption: 'Rooster', source: { ref: `blob://${KEY}`, enc: { mime: 'application/pdf', digest: DIGEST } } } };
  const noSleep = async () => {};
  /** media that holds nothing until the poster's answer lands, which the ask brings */
  const asking = () => {
    const seen = { expected: [], asked: [] }; let held = false;
    const media = {
      openFullImage: async () => { if (!held) throw new Error('not held'); return { bytes: new Uint8Array([37, 80]), media: { mime: 'application/pdf' } }; },
      mediaGateway: { bucket: { expect: (key, from, digest) => seen.expected.push([key, from, digest]) } },
    };
    const callSkill = async (app, op, args, opts) => { seen.asked.push({ app, op, args, opts }); held = true; return { ok: true }; };
    return { media, callSkill, seen };
  };

  it('a member opens a PDF over the fan\'s cap: the poster is asked, the ask noted first, and it opens when it lands', async () => {
    const { media, callSkill, seen } = asking();
    const r = await readCircleCardFile({ card: bigCard, media, circleId: 'c1', posterRef: 'ann', callSkill, sleep: noSleep });
    expect(seen.asked, 'nobody was asked').toEqual([{ app: 'pinboard', op: 'askCircleMedia', args: { groupId: 'c1', key: KEY, digest: DIGEST, to: ['ann'] }, opts: { door: 'tap' } }]);
    expect(seen.expected).toEqual([[KEY, ['ann'], DIGEST]]);
    expect(r).toEqual({ ok: true, dataB64: 'JVA=', mime: 'application/pdf', name: 'Rooster.pdf' });
  });
  it('an ask that brings nothing in time says it asked, not that the file is nowhere', async () => {
    const media = { openFullImage: async () => { throw new Error('not held'); } };
    const r = await readCircleCardFile({ card: bigCard, media, circleId: 'c1', posterRef: 'ann', callSkill: async () => ({ ok: true }), sleep: noSleep, waitMs: 3, stepMs: 1 });
    expect(r).toEqual({ ok: false, error: 'asked' });
  });
  it('with nobody to ask (no poster, no circle) it stays not-here, and asks no one', async () => {
    const { media, callSkill, seen } = asking();
    expect(await readCircleCardFile({ card: bigCard, media, circleId: 'c1', callSkill, sleep: noSleep })).toEqual({ ok: false, error: 'not-here' });
    expect(seen.asked).toEqual([]);
  });
});

describe('the board\'s view of a file clamps the poster\'s type too', () => {
  it('a declared image/svg+xml is never drawn as svg', async () => {
    const shown = [];
    const media = { openFullImage: async () => ({ bytes: new Uint8Array([60]), media: { mime: 'image/svg+xml' } }) };
    const r = await viewCircleFile({ media, att: { source: { ref: 'blob://r1', enc: { mime: 'image/svg+xml', digest: `sha256:${'c'.repeat(64)}` } }, mime: 'image/svg+xml' }, post: {}, circleId: 'c1', callSkill: async () => ({}), show: (uri) => shown.push(uri) });
    expect(r).toBe('opened');
    expect(shown[0].startsWith('data:application/octet-stream;base64,'), shown[0].slice(0, 40)).toBe(true);
  });
});
