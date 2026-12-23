/**
 * THE INVITE ON THE WIRE — `onderling-invite://<base32>`, the one writer and reader of the code a QR carries.
 *
 * A QR camera reads modules, and every byte is modules (Frits 2026-12-23: the codes were too dense for some screens
 * and cameras; a real invite was 735 characters, QR version 22). The body is the shared field codec
 * (`@onderling/core` fieldCodec): each field a tag and its bytes; a key or an id as its raw bytes; a rule's word as one
 * byte; a whole number as LEB128. Then base32, which a QR packs in alphanumeric mode and which is safe inside a URL
 * query (the web's `?join=` link). The scheme stays lower case: Android matches a link's scheme case-sensitively.
 *
 * LOSSLESS. Every value is typed on the wire and comes back as it went in; a field or a rule the tables below do not
 * name rides a JSON field, so a payload this file has never seen survives a round trip (the field whitelist in
 * `encodeMembershipCodeUrl` once dropped `podBacked` silently: this layer must never be a second place that happens).
 * No old form is read: no backwards compatibility (CLAUDE.md), writer and readers ship together.
 */
import { parseUntrustedJson } from '../security/untrustedJson.js';
import {
  writeField, readFields, leb, unleb, utf8Bytes, utf8String, rawOfB64url, rawOfHex,
  b64urlFromBytes, hexFromBytes, base32FromBytes, bytesFromBase32,
} from './fieldCodec.js';

/** The scheme of a circle invite code; lower case, because Android matches a link's scheme case-sensitively. */
export const INVITE_SCHEME = 'onderling-invite://';
const FORMAT = 1;

// field tags: part of the wire format, never renumber, only add
const FIELDS = Object.freeze({
  kind: 1, groupId: 2, code: 3, expiresAt: 4, adminPeerAddr: 5, adminNknAddr: 6, name: 7, relayUrl: 8, rules: 9,
});
const RULES = Object.freeze({
  accessPolicy: 1, leavePolicy: 2, conflictPolicy: 3, purpose: 4, keyRotationMode: 5, rotationDays: 6,
  inviteExpiresInHours: 7, inviteMaxRedemptions: 8, storage: 9, version: 10, name: 11,
});
const REST = 127;   // the fields no table names, as one JSON object

// the words a value often is: one byte each. Only ever add at the end.
const WORDS = Object.freeze([
  'membershipCode', 'invite-only', 'open', 'request', 'anyone', 'admin-approval', 'admin-decides', 'vote', 'majority',
  'admin-only', 'members', 'none', 'pod', 'local',
]);

// value types
const T = Object.freeze({ UTF8: 0, B64RAW: 1, HEXRAW: 2, UINT: 3, JSON: 4, WORD: 5, TRUE: 6, FALSE: 7 });

function valueOut(v) {
  if (v === true) return [T.TRUE];
  if (v === false) return [T.FALSE];
  if (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0) return [T.UINT, ...leb(v)];
  if (typeof v === 'string') {
    const w = WORDS.indexOf(v);
    if (w >= 0) return [T.WORD, w];
    const hex = rawOfHex(v);
    if (hex) return [T.HEXRAW, ...hex];
    const raw = rawOfB64url(v);
    if (raw) return [T.B64RAW, ...raw];
    return [T.UTF8, ...utf8Bytes(v)];
  }
  return [T.JSON, ...utf8Bytes(JSON.stringify(v))];
}

function valueIn(bytes) {
  const [type, ...rest] = bytes;
  switch (type) {
    case T.TRUE: return true;
    case T.FALSE: return false;
    case T.UINT: return unleb(rest, 0)[0];
    case T.WORD: { if (rest[0] >= WORDS.length) throw new Error('unknown word'); return WORDS[rest[0]]; }
    case T.HEXRAW: return hexFromBytes(rest);
    case T.B64RAW: return b64urlFromBytes(rest);
    case T.UTF8: return utf8String(rest);
    case T.JSON: return parseUntrustedJson(utf8String(rest));
    default: throw new Error('unknown value type');
  }
}

// Fletcher-16 over the body: a code cut between two fields would otherwise still read, without its last fields
function check(bytes) {
  let a = 0; let b = 0;
  for (const x of bytes) { a = (a + x) % 255; b = (b + a) % 255; }
  return [b, a];
}

function objectOut(obj, table, nested = {}) {
  const out = [];
  const rest = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    if (nested[k] && v && typeof v === 'object' && !Array.isArray(v)) writeField(out, table[k], objectOut(v, nested[k]));
    else if (table[k]) writeField(out, table[k], valueOut(v));
    else rest[k] = v;
  }
  if (Object.keys(rest).length) writeField(out, REST, utf8Bytes(JSON.stringify(rest)));
  return out;
}

function objectIn(bytes, table, nested = {}) {
  const names = Object.fromEntries(Object.entries(table).map(([k, n]) => [n, k]));
  const obj = {};
  for (const { tag, value } of readFields(bytes)) {
    if (tag === REST) {
      // someone else's bytes: own keys only, and a prototype key refuses the whole code
      for (const [k, v] of Object.entries(parseUntrustedJson(utf8String(value)) ?? {})) obj[k] = v;
      continue;
    }
    const name = names[tag];
    if (!name) continue;   // a newer writer's field: skipped, not a broken code
    obj[name] = nested[name] ? objectIn(value, nested[name]) : valueIn(value);
  }
  return obj;
}

/**
 * The body is `[format][fields…][checksum: 2 bytes]`.
 * @param {object} payload  the invite object (`encodeMembershipCodeUrl` builds it)
 * @returns {string} `onderling-invite://<base32>`
 */
export function encodeInviteUri(payload) {
  const body = [FORMAT, ...objectOut(payload ?? {}, FIELDS, { rules: RULES })];
  return INVITE_SCHEME + base32FromBytes([...body, ...check(body)]);
}

/**
 * Read an invite code back into the invite object, or refuse it whole.
 * @param {string} uri  `onderling-invite://<base32>` (the scheme in any case, `:`, `:/` or `/` after it, as a slash
 *   parser may leave it), or the bare body
 * @returns {object|null} the invite, or null when it is not one (cut, altered, another format)
 */
export function decodeInviteUri(uri) {
  if (typeof uri !== 'string') return null;
  const text = uri.trim().replace(/^onderling-invite(:\/\/|:\/?|\/+)/i, '');
  if (!text || !/^[0-9A-Za-z]+$/.test(text)) return null;
  const bytes = bytesFromBase32(text);
  if (!bytes || bytes.length < 3 || bytes[0] !== FORMAT) return null;
  const body = bytes.slice(0, -2);
  const [b, a] = check(body);
  if (bytes[bytes.length - 2] !== b || bytes[bytes.length - 1] !== a) return null;
  try { return objectIn(body.slice(1), FIELDS, { rules: RULES }); } catch { return null; }
}
