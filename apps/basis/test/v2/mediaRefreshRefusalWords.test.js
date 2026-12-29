// @reads-source: this test reads the locale files as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * WHEN A KEY REFRESH DOES NOT END IN TIME, A PHOTO IS REFUSED IN WORDS, AND NOTHING IS OPENED FIRST.
 *
 * (a) A photo the circle's media gateway refuses because its key refresh did not end in time
 *     (`settleSeal` → SEALED_KEY_NOT_READY) is told with the same sentence as a refused post
 *     (`circle.noticeboard.key_not_ready`), not as an upload failure with the bare code. Both shells paint the step's
 *     `error` as it comes (web `circleApp.js` botBubble, phone `CircleLauncherScreen.js` appendCircleMessage).
 * (b) The profile-picture re-seal waits for that refresh BEFORE it opens the source: a refused wait opens nothing.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { mediaErrorText, circleFileMessage } from '../../src/core/handlers/mediaEmbed.js';
import { resealMediaRefForCircle } from '../../src/v2/profileMediaReseal.js';
import { SEALED_KEY_NOT_READY } from '../../src/v2/keyEventStore.js';

const t = (k, p) => (p ? `${k}:${JSON.stringify(p)}` : k);
const locale = (lang) => JSON.parse(readFileSync(new URL(`../../src/locales/circle.${lang}.json`, import.meta.url), 'utf8'));

describe('a photo refused on a key-refresh timeout', () => {
  it('is said with the key-not-ready sentence, not the upload failure', () => {
    expect(mediaErrorText(new Error(SEALED_KEY_NOT_READY), t)).toBe('circle.noticeboard.key_not_ready');
  });

  it('the circle file step answers that sentence when the gateway refuses the wait', async () => {
    const mediaGateway = {
      settleSeal: async () => { throw new Error(SEALED_KEY_NOT_READY); },
      bucket: { put: vi.fn() }, sealer: (b) => b, keyRef: 'k',
    };
    const file = { name: 'a.jpg', type: 'image/jpeg', dataB64: 'AAEC' };
    const encodeImage = async () => ({ bytes: new Uint8Array([1, 2, 3]), media: { mime: 'image/jpeg' } });
    const r = await circleFileMessage({ file, mediaGateway, encodeImage, localActor: 'me', t });
    expect(r.ok).toBe(false);
    expect(r.error).toBe('circle.noticeboard.key_not_ready');
    expect(mediaGateway.bucket.put).not.toHaveBeenCalled();
  });

  it('the sentence exists in en and nl', () => {
    for (const lang of ['en', 'nl']) expect(locale(lang).noticeboard.key_not_ready.text).toBeTruthy();
  });
});

describe('the profile-picture re-seal', () => {
  it('waits for the refresh before it opens the source: a refused wait opens nothing', async () => {
    const opener = vi.fn(() => new Uint8Array([1, 2, 3]));
    const gate = vi.fn(async () => ({ url: 'dev://ok' }));
    const selfComposition = { mediaGateway: { opener, gate, token: 'tok' } };
    const circleComposition = { mediaGateway: {
      bucket: { put: vi.fn() }, sealer: (b) => b, keyRef: 'c1',
      settleSeal: async () => { throw new Error(SEALED_KEY_NOT_READY); },
    } };
    const ref = { type: 'blob', ref: 'blob://self/pic1', enc: { sealed: true, keyRef: 'self', mime: 'image/jpeg' } };
    expect(await resealMediaRefForCircle({ ref, selfComposition, circleComposition })).toBeNull();
    expect(gate).not.toHaveBeenCalled();
    expect(opener).not.toHaveBeenCalled();
    expect(circleComposition.mediaGateway.bucket.put).not.toHaveBeenCalled();
  });
});
