/**
 * WHAT A PERSON MAY ATTACH (Frits 2026-12-23): one allowed list, pinboard's. The encoder, the web picker and the
 * refusal all read it; a refusal names what is allowed, through t().
 */
// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { ALLOWED_MIMES as PINBOARD_ALLOWED, PICKABLE_IMAGE_MIMES } from '@onderling-app/pinboard/lib/attachments';
import { ALLOWED_MIMES, attachRefusal, encodeImageFile } from '../../src/v2/attachmentEncoder.js';
import { buildAttachControl } from '../../web/v2/attachControl.js';

describe('one allowed list', () => {
  it("the encoder's list is pinboard's, not a copy", () => {
    expect(ALLOWED_MIMES).toBe(PINBOARD_ALLOWED);
  });

  it('every stored type is pickable, and the pickable images add only what is converted to JPEG', () => {
    for (const m of PINBOARD_ALLOWED) if (m.startsWith('image/')) expect(PICKABLE_IMAGE_MIMES.has(m)).toBe(true);
    expect([...PICKABLE_IMAGE_MIMES].filter((m) => !PINBOARD_ALLOWED.has(m)).sort()).toEqual(['image/gif', 'image/heic', 'image/heif']);
  });
});

describe('a refused attachment says what is allowed', () => {
  it('a type outside the list names the allowed ones', async () => {
    const err = await encodeImageFile({ type: 'image/tiff' }, { loadImage: async () => ({ drawable: {}, width: 1, height: 1 }) }).catch((e) => e);
    expect(attachRefusal(err)).toEqual({ key: 'circle.noticeboard.attach_type_refused', vars: { types: 'JPEG, PNG, WebP, GIF, HEIC' } });
  });

  it('anything else is the plain attach failure', () => {
    expect(attachRefusal(new Error('image-decode-failed'))).toEqual({ key: 'circle.noticeboard.attach_failed', vars: {} });
    expect(attachRefusal(null)).toEqual({ key: 'circle.noticeboard.attach_failed', vars: {} });
  });
});

describe("the web picker's accept", () => {
  it('is the pickable list', () => {
    const el = buildAttachControl({ onAttach: () => {}, cls: (s) => s, attachMenu: [{ opId: 'embed-file', label: 'x' }] });
    const input = el?.querySelector?.('input[type="file"]');
    expect(input?.accept.split(',').sort()).toEqual([...PICKABLE_IMAGE_MIMES].sort());
  });
});
