// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * WHAT A PERSON MAY ATTACH (Frits 2026-12-23): one allowed list, pinboard's. The encoder, the web picker and the
 * refusal all read it; a refusal names what is allowed, through t().
 */
// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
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

describe('the names a refusal shows follow the pickable list', () => {
  // the one name each pickable type is shown as (HEIF is the HEIC family): a type added to the list without a name,
  // or a name left after its type went, is red here
  const NAME_OF = { 'image/jpeg': 'JPEG', 'image/png': 'PNG', 'image/webp': 'WebP', 'image/gif': 'GIF', 'image/heic': 'HEIC', 'image/heif': 'HEIC' };
  it('every pickable type has its name, and every name a pickable type', async () => {
    const { ATTACH_TYPE_NAMES } = await import('@onderling-app/pinboard/lib/attachments');
    for (const m of PICKABLE_IMAGE_MIMES) expect(NAME_OF[m], m).toBeTruthy();
    expect([...new Set([...PICKABLE_IMAGE_MIMES].map((m) => NAME_OF[m]))].sort()).toEqual([...ATTACH_TYPE_NAMES].sort());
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

// A failed POST says post_failed on both shells; attachRefusal words only a failed ATTACH (the pick + encode step), so a
// text-only post that fails is never told its picture failed.
describe('only the attach step speaks a refusal of a picture', () => {
  const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
  const bodyOf = (src, start) => { const i = src.indexOf(start); expect(i, start).toBeGreaterThan(-1); return src.slice(i, src.indexOf('\n  }', i)); };
  it('web: attachRefusal is called once, inside noticeboardAttach', () => {
    const src = read('../../web/v2/circleApp.js');
    expect(src.match(/attachRefusal\(/g)).toHaveLength(1);
    expect(bodyOf(src, 'async function noticeboardAttach(')).toContain('attachRefusal(');
  });
  it('phone: attachRefusal is called once, inside attachImage, and the post reads its failure from the send', () => {
    const src = read('../../../basis-mobile/src/screens/v2/CircleNoticeboard.js');
    expect(src.match(/attachRefusal\(/g)).toHaveLength(1);
    expect(bodyOf(src, 'const attachImage = useCallback(')).toContain('attachRefusal(');
    expect(bodyOf(src, 'const submitPost = useCallback(')).not.toContain('attachRefusal(');
  });
});
