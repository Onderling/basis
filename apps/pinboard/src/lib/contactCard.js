/**
 * contactCard — the wire form of a contact card (the body of `onderling-contact://…` and of a `#contact=` link).
 *
 * The card is what a person hands out to be added: their id, keys, name, and where they can be written to. It
 * travels in a QR, so its LENGTH is what a phone camera has to read. It used to be base64url JSON, and most of it
 * was keys that are themselves base64url strings — every key encoded twice — plus empty fields written out and the
 * address repeating the id. A friend's camera could not read the result (Frits, 2026-09-26).
 *
 * The body is now base64url over binary FIELDS:
 *
 *   byte 0          format version (1)
 *   then fields     [tag: 1 byte][length: LEB128][value bytes]
 *
 * A tag's low 7 bits name the field; the high bit says the value is the RAW bytes of a base64url string (a key, an
 * id), which the reader encodes back. Any string that survives the round trip exactly is packed that way, so a key
 * costs its 32 bytes, not 58 characters. Absent and null fields are not written. `trustOffer` is written only when
 * it is not the default. What the named fields cannot hold (an unknown field, an unusual person-key shape) rides a
 * JSON field, so the reader always gives back exactly the card that went in.
 *
 * One codec for the writer (pinboard's `getContactShareQr`) and every reader (pinboard's `addContactFromQr`, basis's
 * card checks). Pure, and free of platform APIs, so a browser, Node and the phone's JS engine agree.
 */
import {
  parseUntrustedJson, cardNknAddressHolds, b64urlFromBytes as b64urlEncode, bytesFromB64url as b64urlDecode, rawOfB64url as rawOf,
  leb, unleb, utf8Bytes as utf8Encode, utf8String as utf8Decode,
} from '@onderling/core';

const VERSION = 1;
const RAW = 0x80;
const DEFAULT_TRUST = 'bekend';

// field ids — part of the wire format: never renumber, only add
const F = Object.freeze({
  webid: 1, pubKey: 2, stableId: 3, handle: 4, displayName: 5, avatarUrl: 6, trustOffer: 7,
  peerAddr: 8, peerAddrIsWebid: 9, relay: 10, pkVersion: 11, pkPubKey: 12, pkLinkKeyPub: 13,
  personKeyLinks: 14, rest: 15,
  // a card may say it is a BOT (a household bot's inbox) — for display and the add-flow's words only, never for trust
  bot: 16,
  // the persona's own NKN address, the card key's proof of it and the NKN key's proof of the card key (@onderling/core
  // personaNkn.js)
  nknAddr: 17, nknProof: 18, nknKeyProof: 19,
});
const PLAIN = ['webid', 'pubKey', 'stableId', 'handle', 'displayName', 'avatarUrl'];
const PK_KEYS = ['version', 'pubKey', 'linkKeyPub'];

/**
 * @param {object} card  the card (`webid` required by readers)
 * @returns {string} the base64url body
 */
export function encodeContactCard(card) {
  const c = card && typeof card === 'object' ? card : {};
  const out = [VERSION];
  const field = (id, str) => {
    if (typeof str !== 'string') return;
    const raw = rawOf(str);
    const bytes = raw ?? utf8Encode(str);
    out.push(raw ? (id | RAW) : id, ...leb(bytes.length), ...bytes);
  };
  for (const k of PLAIN) if (c[k] != null) field(F[k], String(c[k]));
  if (c.trustOffer != null && c.trustOffer !== DEFAULT_TRUST) field(F.trustOffer, String(c.trustOffer));
  if (c.bot === true) out.push(F.bot, 0);
  if (c.peerAddr != null) {
    if (c.peerAddr === c.webid) out.push(F.peerAddrIsWebid, 0);
    else field(F.peerAddr, String(c.peerAddr));
  }
  const relays = Array.isArray(c.relays) ? c.relays : null;
  if (relays) for (const r of relays) field(F.relay, String(r));
  if (typeof c.nknAddr === 'string') field(F.nknAddr, c.nknAddr);
  if (typeof c.nknProof === 'string') field(F.nknProof, c.nknProof);
  if (typeof c.nknKeyProof === 'string') field(F.nknKeyProof, c.nknKeyProof);

  const rest = {};
  const pk = c.personKey;
  const pkPacks = pk && typeof pk === 'object' && !Array.isArray(pk)
    && Object.keys(pk).every((k) => PK_KEYS.includes(k))
    && Number.isSafeInteger(pk.version) && typeof pk.pubKey === 'string' && typeof pk.linkKeyPub === 'string';
  if (pkPacks) {
    field(F.pkVersion, String(pk.version));
    field(F.pkPubKey, pk.pubKey);
    field(F.pkLinkKeyPub, pk.linkKeyPub);
  } else if (pk != null) rest.personKey = pk;
  if (c.personKeyLinks != null) field(F.personKeyLinks, JSON.stringify(c.personKeyLinks));
  if (relays === null && c.relays != null) rest.relays = c.relays;
  const known = new Set([...PLAIN, 'trustOffer', 'peerAddr', 'relays', 'personKey', 'personKeyLinks', 'bot', 'nknAddr', 'nknProof', 'nknKeyProof']);
  for (const [k, v] of Object.entries(c)) if (!known.has(k) && v != null) rest[k] = v;
  if (Object.keys(rest).length) field(F.rest, JSON.stringify(rest));
  return b64urlEncode(out);
}

/**
 * @param {string} body  the base64url body
 * @returns {object|null} the card, or null when the body is not a card (or names no `webid`)
 */
export function decodeContactCard(body) {
  if (typeof body !== 'string' || !body || !/^[A-Za-z0-9_-]+$/.test(body)) return null;
  const bytes = b64urlDecode(body);
  if (!bytes || bytes[0] !== VERSION) return null;
  const card = {};
  const pk = {};
  let i = 1;
  try {
    while (i < bytes.length) {
      const tag = bytes[i++];
      const [len, next] = unleb(bytes, i);
      i = next;
      if (i + len > bytes.length) return null;
      const val = bytes.slice(i, i + len);
      i += len;
      const id = tag & ~RAW;
      const str = (tag & RAW) ? b64urlEncode(val) : utf8Decode(val);
      const name = PLAIN.find((k) => F[k] === id);
      if (name) card[name] = str;
      else if (id === F.trustOffer) card.trustOffer = str;
      else if (id === F.peerAddr) card.peerAddr = str;
      else if (id === F.peerAddrIsWebid) card.peerAddr = true;   // resolved once the webid is known
      else if (id === F.bot) card.bot = true;
      else if (id === F.relay) (card.relays ??= []).push(str);
      else if (id === F.nknAddr) card.nknAddr = str;
      else if (id === F.nknProof) card.nknProof = str;
      else if (id === F.nknKeyProof) card.nknKeyProof = str;
      else if (id === F.pkVersion) pk.version = Number(str);
      else if (id === F.pkPubKey) pk.pubKey = str;
      else if (id === F.pkLinkKeyPub) pk.linkKeyPub = str;
      else if (id === F.personKeyLinks) card.personKeyLinks = parseUntrustedJson(str);
      // the extra fields, own keys only: a card is someone else's bytes. A prototype key (`__proto__` would set the
      // decoded card's prototype: fields that read as present without being on it) refuses the whole card.
      else if (id === F.rest) for (const [k, v] of Object.entries(parseUntrustedJson(str) ?? {})) card[k] = v;
      // an unknown field id is skipped: a newer writer's addition, not a broken card
    }
  } catch { return null; }
  if (typeof card.webid !== 'string' || !card.webid) return null;
  if (card.peerAddr === true) card.peerAddr = card.webid;
  if (Object.keys(pk).length) card.personKey = pk;
  // an NKN address is read only with both proofs (the card key's of the address, the address key's of the card key):
  // anyone can write an address on a card, and a card key can sign any address
  if ((card.nknAddr != null || card.nknProof != null || card.nknKeyProof != null) && !cardNknAddressHolds(card)) {
    delete card.nknAddr; delete card.nknProof; delete card.nknKeyProof;
  }
  card.trustOffer ??= DEFAULT_TRUST;
  return card;
}
