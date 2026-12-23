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
