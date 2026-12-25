/**
 * FIELD CODEC — the byte helpers for a payload that travels in a QR code, where every byte is a module a phone camera
 * has to read. One set for every such payload (the contact card, the circle invite), so two codes are not packed two
 * ways. Pure and free of platform APIs: a browser, Node and the phone's JS engine agree.
 *
 *   tagged fields   [tag: 1 byte][length: LEB128][value bytes], read back by `readFields`
 *   raw strings     a base64url or lower-case hex string (a key, an id) costs its bytes, not its characters
 *   base32          upper case, no padding: a QR packs it in ALPHANUMERIC mode (5.5 bits a character against 8 for
 *                   base64url in byte mode), and every character is safe inside a URL query
 */

import { parseUntrustedJson } from '../security/untrustedJson.js';

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const B64_INDEX = Object.fromEntries([...B64].map((ch, n) => [ch, n]));

/** @param {ArrayLike<number>} bytes @returns {string} base64url, no padding */
export function b64urlFromBytes(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
    if (i + 1 < bytes.length) s += B64[(n >> 6) & 63];
    if (i + 2 < bytes.length) s += B64[n & 63];
  }
  return s;
}

/** @param {string} s base64url, no padding @returns {number[]|null} */
export function bytesFromB64url(s) {
  if (typeof s !== 'string' || s.length % 4 === 1) return null;
  const out = [];
  for (let i = 0; i < s.length; i += 4) {
    const c = [0, 1, 2, 3].map((k) => (i + k < s.length ? B64_INDEX[s[i + k]] : undefined));
    if (c[0] === undefined || c[1] === undefined) return null;
    const n = (c[0] << 18) | (c[1] << 12) | ((c[2] ?? 0) << 6) | (c[3] ?? 0);
    out.push((n >> 16) & 255);
    if (c[2] !== undefined) out.push((n >> 8) & 255);
    if (c[3] !== undefined) out.push(n & 255);
  }
  return out;
}

/** The raw bytes of a base64url string, when the string is exactly their encoding; else null. */
export function rawOfB64url(str) {
  if (typeof str !== 'string' || str.length < 8 || !/^[A-Za-z0-9_-]+$/.test(str)) return null;
  const bytes = bytesFromB64url(str);
  return bytes && b64urlFromBytes(bytes) === str ? bytes : null;
}

/** The raw bytes of a lower-case hex string of even length (an id, an NKN address); else null. */
export function rawOfHex(str) {
  if (typeof str !== 'string' || str.length < 8 || str.length % 2 || !/^[0-9a-f]+$/.test(str)) return null;
  const out = [];
  for (let i = 0; i < str.length; i += 2) out.push(parseInt(str.slice(i, i + 2), 16));
  return out;
}

/** @param {ArrayLike<number>} bytes @returns {string} lower-case hex */
export function hexFromBytes(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += bytes[i].toString(16).padStart(2, '0');
  return s;
}

/** @param {number} n a non-negative integer @returns {number[]} LEB128 */
export function leb(n) {
  const out = [];
  let v = Math.floor(n);
  do { let b = v % 128; v = Math.floor(v / 128); if (v) b |= 128; out.push(b); } while (v);
  return out;
}

/** @returns {[number, number]} the value and the index after it; throws on a truncated or over-long one */
export function unleb(bytes, i) {
  let n = 0; let mul = 1;
  for (let k = 0; k < 8; k++) {
    if (i >= bytes.length) throw new Error('bad length');
    const b = bytes[i++];
    n += (b & 127) * mul;
    if (!(b & 128)) return [n, i];
    mul *= 128;
  }
  throw new Error('bad length');
}

/** @param {string} str @returns {number[]} */
export function utf8Bytes(str) {
  const out = [];
  for (const ch of String(str)) {
    const cp = ch.codePointAt(0);
    if (cp < 0x80) out.push(cp);
    else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 63));
    else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    else out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
  }
  return out;
}

/** @param {ArrayLike<number>} bytes @returns {string} */
export function utf8String(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length;) {
    const b = bytes[i++];
    let cp;
    if (b < 0x80) cp = b;
    else if (b >= 0xf0) cp = ((b & 7) << 18) | ((bytes[i++] & 63) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63);
    else if (b >= 0xe0) cp = ((b & 15) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63);
    else cp = ((b & 31) << 6) | (bytes[i++] & 63);
    s += String.fromCodePoint(cp);
  }
  return s;
}

/** Append one field to `out`. */
export function writeField(out, tag, bytes) {
  out.push(tag, ...leb(bytes.length), ...bytes);
}

/**
 * Every field after `start`, in order. Throws on a field that runs past the end (a cut payload is refused whole).
 * @returns {Array<{tag: number, value: number[]}>}
 */
export function readFields(bytes, start = 0) {
  const fields = [];
  let i = start;
  while (i < bytes.length) {
    const tag = bytes[i++];
    const [len, next] = unleb(bytes, i);
    i = next;
    if (i + len > bytes.length) throw new Error('field runs past the end');
    fields.push({ tag, value: Array.from(bytes.slice(i, i + len)) });
    i += len;
  }
  return fields;
}

// Crockford's alphabet: no I, L, O, U, so nothing a camera or a person can misread
const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const B32_INDEX = Object.fromEntries([...B32].map((ch, n) => [ch, n]));

/** @param {ArrayLike<number>} bytes @returns {string} base32, upper case, no padding */
export function base32FromBytes(bytes) {
  let s = ''; let bits = 0; let val = 0;
  for (let i = 0; i < bytes.length; i++) {
    val = ((val << 8) | bytes[i]) & 0xffff; bits += 8;
    while (bits >= 5) { s += B32[(val >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits) s += B32[(val << (5 - bits)) & 31];
  return s;
}

/** @param {string} s base32 (case ignored) @returns {number[]|null} */
export function bytesFromBase32(s) {
  if (typeof s !== 'string') return null;
  const out = []; let bits = 0; let val = 0;
  for (const ch of s.toUpperCase()) {
    const n = B32_INDEX[ch];
    if (n === undefined) return null;
    val = ((val << 5) | n) & 0xffff; bits += 5;
    if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; }
  }
  return out;
}

/**
 * Fletcher-16 over a body, as two bytes to append: a code cut or altered in transit is refused whole, not read in part
 * (a cut between two fields would otherwise still parse).
 */
export function checksum(bytes) {
  let a = 0; let b = 0;
  for (let i = 0; i < bytes.length; i++) { a = (a + bytes[i]) % 255; b = (b + a) % 255; }
  return [b, a];
}

/** The body without its two checksum bytes, or null when they do not match. */
export function checkedBody(bytes) {
  if (!bytes || bytes.length < 3) return null;
  const body = Array.from(bytes.slice(0, -2));
  const [b, a] = checksum(body);
  return bytes[bytes.length - 2] === b && bytes[bytes.length - 1] === a ? body : null;
}

// ── a whole value, packed: for a payload with lists (add a device carries one record per circle) ─────────────────

const V = Object.freeze({ NULL: 0, TRUE: 1, FALSE: 2, UINT: 3, HEX: 4, B64: 5, TEXT: 6, LIST: 7, OBJECT: 8, JSON: 9 });
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_DEPTH = 16;

/**
 * Pack any JSON value losslessly: a key or an id costs its bytes (raw hex / base64url), a whole number LEB128, the
 * rest UTF-8. Whatever is not one of those (a negative or a fractional number) rides as JSON.
 * @returns {number[]}
 */
export function packValue(v, out = [], depth = 0) {
  if (depth > MAX_DEPTH) throw new Error('nested too deep');
  if (v === null || v === undefined) out.push(V.NULL);
  else if (v === true) out.push(V.TRUE);
  else if (v === false) out.push(V.FALSE);
  else if (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0) out.push(V.UINT, ...leb(v));
  else if (typeof v === 'string') {
    const hex = rawOfHex(v);
    const raw = hex ? null : rawOfB64url(v);
    const bytes = hex ?? raw ?? utf8Bytes(v);
    out.push(hex ? V.HEX : raw ? V.B64 : V.TEXT, ...leb(bytes.length), ...bytes);
  } else if (Array.isArray(v)) {
    out.push(V.LIST, ...leb(v.length));
    for (const x of v) packValue(x, out, depth + 1);
  } else if (typeof v === 'object') {
    const entries = Object.entries(v).filter(([, x]) => x !== undefined);
    out.push(V.OBJECT, ...leb(entries.length));
    for (const [k, x] of entries) { const kb = utf8Bytes(k); out.push(...leb(kb.length), ...kb); packValue(x, out, depth + 1); }
  } else {
    const bytes = utf8Bytes(JSON.stringify(v));
    out.push(V.JSON, ...leb(bytes.length), ...bytes);
  }
  return out;
}

/**
 * Read back what `packValue` wrote. Throws on anything else: a cut, an unknown type, a prototype key (someone else's
 * bytes never set a decoded object's prototype), trailing bytes.
 */
export function unpackValue(bytes) {
  let i = 0;
  const take = (n) => { if (i + n > bytes.length) throw new Error('cut'); const s = bytes.slice(i, i + n); i += n; return s; };
  const len = () => { const [n, next] = unleb(bytes, i); i = next; return n; };
  const read = (depth) => {
    if (depth > MAX_DEPTH) throw new Error('nested too deep');
    if (i >= bytes.length) throw new Error('cut');
    const type = bytes[i++];
    switch (type) {
      case V.NULL: return null;
      case V.TRUE: return true;
      case V.FALSE: return false;
      case V.UINT: return len();
      case V.HEX: return hexFromBytes(take(len()));
      case V.B64: return b64urlFromBytes(take(len()));
      case V.TEXT: return utf8String(take(len()));
      case V.JSON: return parseUntrustedJson(utf8String(take(len())));
      case V.LIST: { const n = len(); const a = []; for (let k = 0; k < n; k++) a.push(read(depth + 1)); return a; }
      case V.OBJECT: {
        const n = len(); const o = {};
        for (let k = 0; k < n; k++) {
          const key = utf8String(take(len()));
          if (UNSAFE_KEYS.has(key)) throw new Error('prototype key');
          o[key] = read(depth + 1);
        }
        return o;
      }
      default: throw new Error('unknown value type');
    }
  };
  const v = read(0);
  if (i !== bytes.length) throw new Error('trailing bytes');
  return v;
}
