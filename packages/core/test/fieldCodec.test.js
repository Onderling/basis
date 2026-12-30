/**
 * The byte helpers a QR payload is packed with (the contact card, the circle invite). Each one round-trips, and each
 * refuses what is not its encoding rather than reading part of it.
 */
import { describe, it, expect } from 'vitest';
import {
  b64urlFromBytes, bytesFromB64url, rawOfB64url, rawOfHex, hexFromBytes, leb, unleb, utf8Bytes, utf8String,
  writeField, readFields, base32FromBytes, bytesFromBase32,
} from '../src/wire/fieldCodec.js';

const bytes = (n, seed = 7) => Array.from({ length: n }, (_, i) => (i * 37 + seed) & 255);

describe('field codec', () => {
  it('base32 round-trips every length, upper case, alphanumeric only', () => {
    for (let n = 0; n < 40; n++) {
      const s = base32FromBytes(bytes(n));
      expect(s).toMatch(/^[0-9A-Z]*$/);
      expect(bytesFromBase32(s)).toEqual(bytes(n));
      expect(bytesFromBase32(s.toLowerCase())).toEqual(bytes(n));
    }
    expect(bytesFromBase32('AB*C')).toBeNull();
    expect(bytesFromBase32('ABIC')).toBeNull();   // no I, L, O, U in this alphabet
  });

  it('base64url round-trips; a raw string is one that is exactly its bytes', () => {
    for (let n = 1; n < 40; n++) expect(bytesFromB64url(b64urlFromBytes(bytes(n)))).toEqual(bytes(n));
    const key = b64urlFromBytes(bytes(32));
    expect(rawOfB64url(key)).toEqual(bytes(32));
    expect(rawOfB64url('Club Zuid')).toBeNull();
    expect(rawOfB64url('short')).toBeNull();
  });

  it('hex: lower case, even length only', () => {
    expect(rawOfHex('0123456789abcdef')).toEqual([1, 0x23, 0x45, 0x67, 0x89, 0xab, 0xcd, 0xef]);
    expect(hexFromBytes(rawOfHex('00ff10a0b0c0d0e0'))).toBe('00ff10a0b0c0d0e0');
    expect(rawOfHex('0123456789ABCDEF')).toBeNull();
    expect(rawOfHex('0123456789abcde')).toBeNull();
  });

  it('LEB128 holds a millisecond time (past 2^32), and refuses a cut one', () => {
    for (const n of [0, 1, 127, 128, 300, 2 ** 32 + 5, 1798042865113]) expect(unleb(leb(n), 0)).toEqual([n, leb(n).length]);
    expect(() => unleb([0x80, 0x80], 0)).toThrow();
  });

  it('utf8 round-trips accents and emoji', () => {
    for (const s of ['Club Zuid', 'Kringen één', '🌿 tuin']) expect(utf8String(utf8Bytes(s))).toBe(s);
  });

  it('fields read back in order; one running past the end refuses the whole payload', () => {
    const out = [];
    writeField(out, 1, [9, 9]); writeField(out, 2, utf8Bytes('x'.repeat(200)));
    expect(readFields(out).map((f) => [f.tag, f.value.length])).toEqual([[1, 2], [2, 200]]);
    expect(() => readFields(out.slice(0, -1))).toThrow();
  });
});

describe('packValue: what only LOOKS like a key comes back as it was', () => {
  it('hex-like and base64url-like text, negative and fractional numbers, nesting', async () => {
    const { packValue, unpackValue } = await import('../src/wire/fieldCodec.js');
    const v = { n: 'deadbeef', h: 'Vrienden', u: 'DEADBEEF', a: [-1, 0.25, 2 ** 40, null, true, false, ''], o: { x: { y: 'z' } } };
    expect(unpackValue(packValue(v))).toEqual(v);
  });
  it('a prototype key refuses the whole value', async () => {
    const { packValue, unpackValue } = await import('../src/wire/fieldCodec.js');
    const bytes = packValue(JSON.parse('{"__proto__":{"isAdmin":true}}'));
    expect(() => unpackValue(bytes)).toThrow(/prototype/);
  });
});
