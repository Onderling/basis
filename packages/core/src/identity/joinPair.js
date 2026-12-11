// joinPair.js: what a person brings when they join a circle, signed by their own member key.
//
// Two facts decide who a member is from then on: the COMMITMENT (whose recovery phrase may speak for them,
// ceremonyCommitment.js) and their FIRST PERSON KEY. Both are fixed when they join, or when they make the circle; after
// that only the phrase changes them. The member key is the static key, which NAMES the person at first contact; it is
// never asked again later, because a lost device holds it too.
//
// The signature keeps OTHER people's devices from speaking for a joiner: the admin who signs the join can pass the pair
// on or leave it out, and cannot make one. What keeps the member's OWN lost device from it is the fold (`foldRoster`,
// security/rosterFold.js): it takes the first one only, and none from a join the member signed themselves.
import { processSignatureMemo } from '../security/signatureMemo.js';
import { encode as b64encode } from '../crypto/b64.js';
import { personKeyAnnouncement } from './personKey.js';

const JOIN_PAIR_DOMAIN = 'onderling-join-pair-v1';

/** The string the member key signs. `nonce` only when the member founds the circle (foundingId.js). */
export function joinPairMessage({ circleId, memberWebid, commitment, personKey, nonce = null }) {
  const said = [JOIN_PAIR_DOMAIN, circleId, memberWebid, commitment, personKey.version, personKey.pubKey];
  return JSON.stringify(nonce === null ? said : said.concat(nonce));
}

/**
 * What a person brings when they join or make a circle, signed by their member key (the static key).
 * @param {{pubKey: string, sign: (msg: string) => Uint8Array}} identity  the member's own key (the persona's chat key)
 * @param {{circleId: string, commitment: string, personKey: {version: number, pubKey: string}, nonce?: string}} a
 * @returns {{commitment: string, personKey: {version: number, pubKey: string}, nonce?: string, sig: string}|null}  null when a part is missing
 */
export function signJoinPair(identity, { circleId, commitment, personKey, nonce = null } = {}) {
  const key = personKeyAnnouncement(personKey);
  if (!key || typeof identity?.sign !== 'function') return null;
  if (![circleId, commitment].every((v) => typeof v === 'string' && v)) return null;
  if (nonce !== null && !(typeof nonce === 'string' && nonce)) return null;
  const sig = b64encode(identity.sign(joinPairMessage({ circleId, memberWebid: identity.pubKey, commitment, personKey: key, nonce })));
  return { commitment, personKey: key, ...(nonce === null ? {} : { nonce }), sig };
}

/**
 * The pair, when `memberWebid` signed it for this circle; else null.
 * @returns {{commitment: string, personKey: {version: number, pubKey: string}, nonce?: string}|null}
 */
export function verifyJoinPair(pair, { circleId, memberWebid } = {}) {
  const key = personKeyAnnouncement(pair?.personKey);
  if (!key) return null;
  if (![circleId, memberWebid, pair.commitment, pair.sig].every((v) => typeof v === 'string' && v)) return null;
  const nonce = pair.nonce ?? null;
  if (nonce !== null && !(typeof nonce === 'string' && nonce)) return null;
  try {
    const msg = joinPairMessage({ circleId, memberWebid, commitment: pair.commitment, personKey: key, nonce });
    // checked once per process: every roster read folds every join again
    return processSignatureMemo().verifierFor('join-pair')(msg, pair.sig, memberWebid) === true ? { commitment: pair.commitment, personKey: key, ...(nonce === null ? {} : { nonce }) } : null;
  } catch { return null; }
}
