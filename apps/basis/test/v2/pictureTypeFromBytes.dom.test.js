/**
 * A picture another person sent is made into a URL with the type its BYTES have, never the type the sender named.
 *
 * A blob URL lives in this page's origin: made with a sender's `text/html` or `image/svg+xml` (with a script), opening
 * the picture in a tab of its own runs it as a page of this app. Both doors that make such a URL are driven here with a
 * hostile type: the media chip's full image (the lightbox, `domAdapter`) and the profile picture (`pictureResolver`).
 *
 * @vitest-environment happy-dom
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { renderToDom } from '../../src/web/domAdapter.js';
import { makeCirclePictureResolver } from '../../src/web/pictureResolver.js';
import { imageMime, pictureBlobType } from '../../src/v2/mediaType.js';

const enc = (s) => new TextEncoder().encode(s);
const HTML = enc('<!doctype html><script>alert(document.cookie)</script>');
const SVG = enc('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const flush = () => new Promise((r) => setTimeout(r, 0));

let made;
let realCreate;
beforeEach(() => {
  made = [];
  realCreate = URL.createObjectURL;
  URL.createObjectURL = (blob) => { made.push(blob); return `blob:test/${made.length}`; };
  document.body.innerHTML = '';
});
afterEach(() => { URL.createObjectURL = realCreate; });

function openLightbox(bytes, mime) {
  const embed = {
    kind: 'media-card', appOrigin: 'circle',
    snapshot: { id: 'i-1', type: 'media', mime, source: { ref: 'blob://k1', enc: { sealed: true, mime } } },
  };
  const el = renderToDom(
    { kind: 'embed-card', embed, messageId: 'm-1', lifecycleState: 'live' },
    { doc: document, t: (k) => k, media: { openFull: () => ({ bytes, media: { mime } }) } },
  );
  document.body.appendChild(el);
  el.querySelector('.cc-media-view').click();
}

describe('a picture URL takes its type from the bytes', () => {
  it('the sniff: jpeg by its magic number; html and svg are no picture', () => {
    expect(imageMime(JPEG)).toBe('image/jpeg');
    expect(imageMime(HTML)).toBeNull();
    expect(pictureBlobType(SVG)).toBe('application/octet-stream');
  });

  for (const [what, bytes, mime] of [['text/html', HTML, 'text/html'], ['an svg with a script', SVG, 'image/svg+xml']]) {
    it(`the media chip's full image: a sender's ${what} is made octet-stream`, async () => {
      openLightbox(bytes, mime);
      await flush();
      expect(made.map((b) => b.type)).toEqual(['application/octet-stream']);
    });

    it(`the profile picture: a sender's ${what} is made octet-stream`, () => {
      const resolve = makeCirclePictureResolver(() => '', { open: () => bytes });
      expect(resolve({ ref: 'blob://p', enc: { mime } })).toMatch(/^blob:/);
      expect(made.map((b) => b.type)).toEqual(['application/octet-stream']);
    });
  }

  it('a real jpeg named text/html is still shown as the jpeg it is', async () => {
    openLightbox(JPEG, 'text/html');
    await flush();
    const resolve = makeCirclePictureResolver(() => '', { open: () => JPEG });
    resolve({ ref: 'blob://p', enc: { mime: 'text/html' } });
    expect(made.map((b) => b.type)).toEqual(['image/jpeg', 'image/jpeg']);
  });
});
