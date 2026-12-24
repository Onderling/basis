/**
 * A CIRCLE FILE OPENS AS WHAT THE RECEIVER ALLOWS, on every shell: the bytes are read with this circle's media, the
 * type is the receiver's (a poster's text/html or svg becomes a plain download), and the name carries the extension
 * of that type, so the phone's own viewer knows what it holds. The board's view clamps the same way.
 */
import { describe, it, expect } from 'vitest';
import { openableFile } from '../../src/v2/fileKind.js';
import { readCircleCardFile, viewCircleFile } from '../../src/v2/circleFileView.js';

const card = (mime, caption) => ({ kind: 'media-card', snapshot: { id: 'media-1', type: 'media', caption, source: { ref: 'blob://r1', enc: { mime } } } });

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

describe('the board\'s view of a file clamps the poster\'s type too', () => {
  it('a declared image/svg+xml is never drawn as svg', async () => {
    const shown = [];
    const media = { openFullImage: async () => ({ bytes: new Uint8Array([60]), media: { mime: 'image/svg+xml' } }) };
    const r = await viewCircleFile({ media, att: { source: { ref: 'blob://r1', enc: { mime: 'image/svg+xml' } }, mime: 'image/svg+xml' }, post: {}, circleId: 'c1', callSkill: async () => ({}), show: (uri) => shown.push(uri) });
    expect(r).toBe('opened');
    expect(shown[0].startsWith('data:application/octet-stream;base64,'), shown[0].slice(0, 40)).toBe(true);
  });
});
