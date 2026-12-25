/**
 * WILL A CAMERA READ THIS CODE? (Frits 2026-12-23: the codes were too dense.) Above version 15 the person showing a
 * code is told a camera may miss it, with the ways out; a code too big to draw says so instead of an empty square
 * (add a device with 23 circles drew nothing). The web painter is checked here; the phone's component asks the same
 * `qrFit`. @vitest-environment happy-dom
 */
import { describe, it, expect } from 'vitest';
import QRCode from 'qrcode';
import { qrFit, QR_DENSE_VERSION } from '../../src/v2/qrFit.js';
import { paintQr } from '../../src/web/paintQr.js';
import en from '../../src/locales/circle.en.json';
import nl from '../../src/locales/circle.nl.json';

const ofLength = (n) => 'onderling-invite://' + 'x'.repeat(n);
const t = (key) => `«${key}»`;

describe('qrFit', () => {
  it('a short code: no note', () => {
    expect(qrFit(QRCode, ofLength(50))).toMatchObject({ drawable: true, dense: false, noteKey: null });
  });
  it(`above version ${QR_DENSE_VERSION}: drawn, with the note`, () => {
    const f = qrFit(QRCode, ofLength(600));
    expect(f.version).toBeGreaterThan(QR_DENSE_VERSION);
    expect(f).toMatchObject({ drawable: true, dense: true, noteKey: 'circle.qrCode.dense' });
  });
  it('too big to draw: not drawable, the other note', () => {
    expect(qrFit(QRCode, ofLength(3000))).toMatchObject({ drawable: false, version: null, noteKey: 'circle.qrCode.too_big' });
  });
  it('both notes say the ways out, in both languages', () => {
    for (const d of [en, nl]) {
      expect(d.qrCode.dense.text).toMatch(/link/);
      expect(d.qrCode.too_big.text).toMatch(/link/);
    }
  });
});

describe('the web painter', () => {
  const mount = () => { const box = document.createElement('div'); const c = document.createElement('canvas'); box.append(c); document.body.append(box); return { box, c }; };
  it('a dense code: the canvas stays, the note under it', async () => {
    const { box } = mount();
    await paintQr(box.querySelector('canvas'), ofLength(600), { t });
    expect(box.querySelector('canvas')).not.toBeNull();
    expect(box.querySelector('.cc-qr-note')?.textContent).toBe('«circle.qrCode.dense»');
  });
  it('too big: the note in place of the canvas, never an empty square', async () => {
    const { box } = mount();
    await paintQr(box.querySelector('canvas'), ofLength(3000), { t });
    expect(box.querySelector('canvas')).toBeNull();
    expect(box.querySelector('.cc-qr-note')?.textContent).toBe('«circle.qrCode.too_big»');
  });
  it('a short code: no note', async () => {
    const { box } = mount();
    await paintQr(box.querySelector('canvas'), ofLength(50), { t });
    expect(box.querySelector('.cc-qr-note')).toBeNull();
  });
});
