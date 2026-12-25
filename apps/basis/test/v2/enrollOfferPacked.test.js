/**
 * ADD A DEVICE WITH MANY CIRCLES DRAWS A CODE. The offer carries one record per circle (its id, the handle, the
 * existing device's address); at 23 circles it was too big for any QR and the screen drew nothing (measured
 * 2026-12-23). It is now packed losslessly (core `packValue`: keys and ids as their bytes) in base32, which a QR packs
 * in alphanumeric mode, with a checksum. Still dense past a few circles: the screen says so (qrFit), and a short
 * pointer code is a design question of its own.
 */
import { describe, it, expect } from 'vitest';
import QRCode from 'qrcode';
import { randomBytes } from 'node:crypto';
import { encodeEnrollOffer, parseEnrollOffer, ENROLL_SCHEME } from '../../src/v2/enrollOffer.js';

const hex = (n) => randomBytes(n).toString('hex');
const b64 = (n) => randomBytes(n).toString('base64url');
const circles = (n) => Array.from({ length: n }, (_, i) => ({
  id: hex(16), handle: `frits${i % 3}`, address: b64(32),
  ...(i % 4 ? {} : { chosenName: { handle: 'Frits', at: 1798042865113 } }),
  ...(i === 1 ? { member: true, others: [b64(32), b64(32)] } : {}),
}));

describe('the add-a-device offer on the wire', () => {
  it('23 circles: a code that can be drawn', () => {
    const uri = encodeEnrollOffer({ relays: ['wss://relay.test'], circles: circles(23) });
    expect(() => QRCode.create(uri, { errorCorrectionLevel: 'M' })).not.toThrow();
    expect(uri.slice(ENROLL_SCHEME.length)).toMatch(/^[0-9A-Z]+$/);
  });

  it('comes back as it went in, its sealed part and all', () => {
    const cs = circles(5);
    const sealed = b64(90);
    const uri = encodeEnrollOffer({ relays: ['wss://relay.test'], circles: cs, sealed });
    const r = parseEnrollOffer(uri);
    expect(r.ok).toBe(true);
    expect(r.circles.map((c) => [c.id, c.handle, c.address, c.member, c.others])).toEqual(cs.map((c) => [c.id, c.handle, c.address, c.member === true, c.others ?? []]));
    expect(r.circles[0].chosenName).toEqual({ handle: 'Frits', at: 1798042865113 });
    expect(r.relays).toEqual(['wss://relay.test']);
    expect(r.sealed).toBe(sealed);
  });

  it('a cut or altered offer is unreadable, never half read', () => {
    const uri = encodeEnrollOffer({ circles: circles(3) });
    expect(parseEnrollOffer(uri.slice(0, -6))).toEqual({ ok: false, reason: 'unreadable' });
    const flipped = uri.slice(0, -10) + (uri.at(-10) === 'A' ? 'B' : 'A') + uri.slice(-9);
    expect(parseEnrollOffer(flipped)).toEqual({ ok: false, reason: 'unreadable' });
  });
});
