/**
 * S5 — image attachment encoder. @vitest-environment happy-dom
 *
 * Pure geometry (fit / data-url parsing / mime choice) is tested directly; the
 * Canvas round-trip is verified with INJECTED fakes so we assert the RESULT —
 * the {mime, dataB64, width, height, thumbnail} record matches the shape
 * pinboard.validateInboundAttachment accepts — without a real browser canvas.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  fitDimensions, dataUrlToB64, outputMimeFor, encodeImageFile,
} from '../src/v2/attachmentEncoder.js';

describe('fitDimensions', () => {
  it('passes through when within the box', () => {
    expect(fitDimensions(800, 600, 1280)).toEqual({ width: 800, height: 600 });
  });
  it('scales down the longest edge, preserving aspect ratio', () => {
    expect(fitDimensions(2560, 1440, 1280)).toEqual({ width: 1280, height: 720 });
  });
  it('handles portrait + degenerate input', () => {
    expect(fitDimensions(1000, 4000, 1280)).toEqual({ width: 320, height: 1280 });
    expect(fitDimensions(0, 100, 1280)).toEqual({ width: 0, height: 0 });
  });
});

describe('dataUrlToB64 / outputMimeFor', () => {
  it('strips the data-url prefix', () => {
    expect(dataUrlToB64('data:image/jpeg;base64,QUJD')).toBe('QUJD');
    expect(dataUrlToB64('QUJD')).toBe('QUJD');
  });
  it('keeps png/webp, folds everything else to jpeg', () => {
    expect(outputMimeFor('image/png')).toBe('image/png');
    expect(outputMimeFor('image/webp')).toBe('image/webp');
    expect(outputMimeFor('image/jpeg')).toBe('image/jpeg');
    expect(outputMimeFor('image/gif')).toBe('image/jpeg');
  });
});

describe('encodeImageFile (injected canvas)', () => {
  const fakeCanvas = (label) => ({
    width: 0, height: 0,
    getContext: () => ({ drawImage: vi.fn() }),
    toDataURL: (mime) => `data:${mime};base64,${label}`,
  });

  it('produces the inbound-attachment shape from a picked File', async () => {
    const loadImage = vi.fn(async () => ({ drawable: {}, width: 2000, height: 1000 }));
    let n = 0;
    const makeCanvas = vi.fn(() => fakeCanvas(n++ === 0 ? 'FULLDATA' : 'THUMBDATA'));

    const out = await encodeImageFile({ type: 'image/jpeg', name: 'p.jpg' }, { loadImage, makeCanvas });

    expect(out.mime).toBe('image/jpeg');
    expect(out.width).toBe(1280);   // 2000→1280 longest edge
    expect(out.height).toBe(640);
    expect(out.dataB64).toBe('FULLDATA');
    expect(out.thumbnail).toBe('data:image/jpeg;base64,THUMBDATA');
    // thumbnail canvas sized to ~120px longest edge
    const thumbCall = makeCanvas.mock.calls[1];
    expect(Math.max(thumbCall[0], thumbCall[1])).toBe(120);
  });

  it('rejects a disallowed mime', async () => {
    await expect(encodeImageFile({ type: 'image/tiff' }, { loadImage: async () => ({ drawable: {}, width: 10, height: 10 }) }))
      .rejects.toThrow(/mime-not-allowed/);
  });

  // a GIF goes as a still, and an iPhone photo the browser hands over as HEIC is converted here, at the sender: both
  // leave as JPEG (Frits 2026-12-23). A browser that cannot decode HEIC refuses it, naming what is allowed (attachRefusal).
  it.each(['image/gif', 'image/heic', 'image/heif'])('takes %s in and sends a JPEG still', async (type) => {
    let n = 0;
    const out = await encodeImageFile({ type }, { loadImage: async () => ({ drawable: {}, width: 800, height: 600 }), makeCanvas: () => fakeCanvas(n++ ? 'T' : 'F') });
    expect(out.mime).toBe('image/jpeg');
    expect(out.dataB64).toBe('F');
  });

  it('returns null for a non-File input', async () => {
    expect(await encodeImageFile(null)).toBeNull();
  });
});

// A BYTE TARGET THE QUALITY ALONE CANNOT MEET (a circle file has a cap of its own, every member gets a copy): the
// picture is drawn smaller, a step at a time, until it fits. A PNG, which has no quality to lower, shrinks the same way.
describe('encodeImageFile — a byte target', () => {
  // a stand-in canvas whose encoding grows with the area and the quality, as a JPEG's does
  const sizedCanvas = (w, h) => ({
    getContext: () => ({ drawImage: () => {} }),
    toDataURL: (mime, q) => `data:${mime};base64,${'A'.repeat(Math.ceil((w * h * (q ?? 1) * 0.25) / 3) * 4)}`,
  });
  const loadImage = async () => ({ drawable: {}, width: 4000, height: 3000 });

  it('draws smaller until the picture fits', async () => {
    const out = await encodeImageFile({ type: 'image/jpeg' }, { loadImage, makeCanvas: sizedCanvas, maxBytes: 60 * 1024 });
    expect(Math.floor(out.dataB64.length * 0.75)).toBeLessThanOrEqual(60 * 1024);
    expect(out.width).toBeLessThan(1280);
  });

  it('a PNG shrinks too', async () => {
    const out = await encodeImageFile({ type: 'image/png' }, { loadImage, makeCanvas: sizedCanvas, maxBytes: 150 * 1024 });
    expect(Math.floor(out.dataB64.length * 0.75)).toBeLessThanOrEqual(150 * 1024);
  });
});
