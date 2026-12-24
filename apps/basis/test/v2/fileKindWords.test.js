// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * A circle file says what it is, the same on both shells: a PDF wears 📄 and reads "PDF document", a song or voice
 * note 🎵, a text file 📝, a picture 📷; anything else 📎 "File". One decision (fileKindOf); the phone's card
 * (cardSummary) and web's card (renderMediaCard) paint it through t().
 * @vitest-environment happy-dom
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fileKindOf } from '../../src/v2/fileKind.js';
import { cardSummary } from '../../src/v2/cardSummary.js';
import { renderToDom } from '../../src/web/domAdapter.js';
import { initLocalisation, t } from '../../src/localisation.js';

beforeAll(async () => { await initLocalisation({ lng: 'en' }); });

describe('fileKindOf', () => {
  it.each([
    ['application/pdf', '📄', 'media.kind.pdf'], ['audio/mpeg', '🎵', 'media.kind.audio'], ['audio/x-m4a', '🎵', 'media.kind.audio'],
    ['text/plain', '📝', 'media.kind.text'], ['image/jpeg', '📷', 'media.kind.picture'], ['application/zip', '📎', 'media.kind.file'], [undefined, '📎', 'media.kind.file'],
  ])('%s → %s %s', (mime, icon, key) => {
    expect(fileKindOf(mime)).toMatchObject({ icon, key });
    expect(t(key)).not.toBe(key);
  });
});

describe('the phone card (cardSummary)', () => {
  it('a PDF wears its icon and carries the word for a card with no caption', () => {
    const s = cardSummary({ kind: 'media-card', snapshot: { id: 'media-1', mime: 'application/pdf' } });
    expect(s.icon).toBe('📄');
    expect(s.kindKey).toBe('media.kind.pdf');
  });
  it('the phone paints the word when the card has no caption', () => {
    const src = readFileSync(fileURLToPath(import.meta.url).replace(/apps\/basis\/test\/v2\/fileKindWords\.test\.js$/, 'apps/basis-mobile/src/screens/v2/CircleLauncherScreen.js'), 'utf8');
    expect(src).toMatch(/summary\.title \|\| \(summary\.kindKey \? t\(summary\.kindKey\)/);
  });
});

describe('the web card (renderMediaCard)', () => {
  it('a PDF with no thumbnail shows its icon and its word, not the bare mime', () => {
    const embed = { kind: 'media-card', snapshot: { id: 'media-1', type: 'media', mime: 'application/pdf' } };
    const el = renderToDom({ kind: 'embed-card', embed, messageId: 'm1', lifecycleState: 'live' }, { doc: document, t });
    const text = el.querySelector('.cc-media-placeholder').textContent;
    expect(text).toContain('📄');
    expect(text).toContain(t('media.kind.pdf'));
  });
});

describe('opening a circle file on web (the card\'s View)', () => {
  const view = async (mime) => {
    document.body.innerHTML = '';
    const embed = { kind: 'media-card', snapshot: { id: 'media-1', type: 'media', mime, source: { ref: 'r1', enc: { mime } } } };
    const openFull = async () => ({ bytes: new Uint8Array([37, 80, 68, 70, 10]), media: { mime } });
    const el = renderToDom({ kind: 'embed-card', embed, messageId: 'm1', lifecycleState: 'live' }, { doc: document, t, media: { openFull } });
    document.body.appendChild(el);
    el.querySelector('.cc-media-view').click();
    await new Promise((r) => setTimeout(r, 20));
    return document.querySelector('.cc-media-lightbox');
  };
  it('a PDF opens as itself (a link the browser opens), never as a broken picture', async () => {
    const box = await view('application/pdf');
    expect(box.querySelector('img')).toBeNull();
    const open = box.querySelector('a.cc-media-lightbox__open');
    expect(open?.getAttribute('href')).toMatch(/^(blob:|data:application\/pdf)/);
    expect(open?.getAttribute('target')).toBe('_blank');
    expect(open?.textContent).toBe(t('chat.file.open'));
  });
  it('a song or voice note plays where it is, and can be opened too', async () => {
    const box = await view('audio/mpeg');
    expect(box.querySelector('audio')?.getAttribute('controls')).not.toBeNull();
    expect(box.querySelector('a.cc-media-lightbox__open')).not.toBeNull();
  });
});

describe('the web circle wires the opener', () => {
  it("the circle view gets this circle's openFull, so the card's View is there", () => {
    const src = readFileSync(fileURLToPath(import.meta.url).replace(/test\/v2\/fileKindWords\.test\.js$/, 'web/v2/circleApp.js'), 'utf8');
    // it opens a held copy, else asks the message's author (openCircleCardLine), and says why when nothing came
    expect(src).toMatch(/openFull: async \(line, \{ posterRef = null \} = \{\}\) => \{\s*const r = await openCircleCardLine\(\{ media: circleMedia, line, circleId: id, posterRef, callSkill: pinboardCall \}\);\s*if \(r\.error\) throw new Error\(r\.error\);/);
  });
});

describe('the receiver decides how a file opens, never the poster (a poster can skip the sender\'s list)', () => {
  it.each([['text/html'], ['image/svg+xml'], ['application/xhtml+xml']])('a file declared %s opens as a download, never rendered in Basis\'s origin', async (mime) => {
    const types = [];
    const real = URL.createObjectURL;
    URL.createObjectURL = (blob) => { types.push(blob?.type); return 'blob:clamped'; };
    try {
      document.body.innerHTML = '';
      const embed = { kind: 'media-card', snapshot: { id: 'media-x', type: 'media', mime, source: { ref: 'r1', enc: { mime } } } };
      const openFull = async () => ({ bytes: new TextEncoder().encode('<script>alert(1)</script>'), media: { mime } });
      const el = renderToDom({ kind: 'embed-card', embed, messageId: 'm1', lifecycleState: 'live' }, { doc: document, t, media: { openFull } });
      document.body.appendChild(el);
      el.querySelector('.cc-media-view').click();
      await new Promise((r) => setTimeout(r, 30));
      const box = document.querySelector('.cc-media-lightbox');
      expect(box.querySelector('img, iframe, object, embed, audio')).toBeNull();
      expect(types.length).toBeGreaterThan(0);
      expect(types.every((ty) => ty === 'application/octet-stream'), JSON.stringify(types)).toBe(true);
    } finally { URL.createObjectURL = real; }
  });
});
