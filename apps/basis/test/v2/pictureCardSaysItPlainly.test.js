/**
 * A picture in a circle says what it is in plain words: its card is never titled by its media id, and a picture
 * too big for the circle is said so, not as the fan bucket's internal error (the two-phone walk of the circle file).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { cardSummary } from '../../src/v2/cardSummary.js';
import { createFanMediaBucket, ASKED_FILE_MAX_BYTES } from '../../src/v2/circleMediaFan.js';
import { initLocalisation, t } from '../../src/localisation.js';

beforeAll(async () => { await initLocalisation({ lng: 'en' }); });

describe('a picture card in a circle', () => {
  it('is not titled by its media id', () => {
    const s = cardSummary({ kind: 'media-card', snapshot: { id: 'media-mxzqcde0-n21fv1', type: 'media', mime: 'image/jpeg', width: 1280, height: 960 } });
    expect(s.title).not.toContain('media-mxzqcde0');
    expect(s.detail).toBe('image/jpeg · 1280×960');
  });
  it('keeps its caption as the title', () => {
    expect(cardSummary({ kind: 'media-card', snapshot: { id: 'm1', caption: 'zonsondergang' } }).title).toBe('zonsondergang');
  });
});

describe('a picture too big for the circle', () => {
  it('the bucket refuses it with a code, and the refusal reads as plain words', async () => {
    const blobs = { m: new Map(), async put(k, v) { this.m.set(k, v); }, async get(k) { return this.m.get(k); } };
    const bucket = createFanMediaBucket({ blobs, circleId: 'c1', fan: async () => ({ sent: 0 }) });
    // over the limit of a file in a circle (a file over only the fan's cap is kept on the poster's device, not refused)
    const err = await bucket.put('k1', 'x'.repeat(ASKED_FILE_MAX_BYTES * 3)).catch((e) => e);
    expect(err?.code).toBe('FILE_OVER_CAP');
    const { mediaErrorText } = await import('../../src/core/handlers/mediaEmbed.js');
    expect(mediaErrorText(err, t)).toBe(t('media.too_big'));
    expect(t('media.too_big')).not.toMatch(/bucket|bytes/);
  });
});
