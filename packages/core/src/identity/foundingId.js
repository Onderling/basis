// foundingId.js: a circle's id, made from the facts of its creation, so that the id itself says who founded it.
//
//     id = hash( founder's member key · founding commitment · first person key · nonce )
//
// Every device can make the id again from the creation statement and compare. The facts cannot be changed afterwards
// without the id changing too, and the id is what every member, store and lane already knows the circle by.
//
// The hash is of the FACTS and not of the statement, because the statement names the circle id. The commitment is made
// from the nonce for the same reason (ceremonyCommitment.js, `{ nonce }`).
import nacl from 'tweetnacl';
import { sha256 } from '@noble/hashes/sha2.js';
import { encode as b64encode } from '../crypto/b64.js';
import { personKeyAnnouncement } from './personKey.js';

const FOUNDING_DOMAIN = 'onderling-circle-founding-v1';
const ID_HEX = 24;                                  // 96 bits, and short enough to be a slug behind a prefix
const ID_FORM = /^([a-z]{1,5}-)?[0-9a-f]{24}$/;     // the prefix says what the circle is for (`pair-`)

/** A fresh nonce for one creation: 16 random bytes, as base64url. */
export function newFoundingNonce() { return b64encode(nacl.randomBytes(16)); }

/**
 * The id of the circle these facts found.
 * @param {{founder: string, commitment: string, personKey: {version: number, pubKey: string}, nonce: string}} facts
 * @param {{prefix?: string}} [o]  up to five letters and a dash; part of what is hashed
 * @returns {string} throws when a fact is missing: an id is never made from less
 */
export function circleIdOfFounding({ founder, commitment, personKey, nonce } = {}, { prefix = '' } = {}) {
  const key = personKeyAnnouncement(personKey);
  if (!key || ![founder, commitment, nonce].every((v) => typeof v === 'string' && v)) throw new Error('circleIdOfFounding: founder, commitment, personKey and nonce are required');
  const said = JSON.stringify([FOUNDING_DOMAIN, prefix, founder, commitment, key.version, key.pubKey, nonce]);
  const hex = Array.from(sha256(new TextEncoder().encode(said)), (b) => b.toString(16).padStart(2, '0')).join('');
  const id = `${prefix}${hex.slice(0, ID_HEX)}`;
  if (!ID_FORM.test(id)) throw new Error('circleIdOfFounding: a prefix is one to five letters and a dash');
  return id;
}

/** Do these facts give this id? False for anything malformed; the prefix is read from the id. */
export function foundingGivesId(circleId, facts) {
  const form = typeof circleId === 'string' ? ID_FORM.exec(circleId) : null;
  if (!form || !facts) return false;
  try { return circleIdOfFounding(facts, { prefix: form[1] ?? '' }) === circleId; } catch { return false; }
}
