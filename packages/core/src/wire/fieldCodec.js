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
