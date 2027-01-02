/**
 * The CEREMONY kinds — membership statements only the owner root may make, and the root exists only inside a
 * ceremony (the typed phrase), never on a device. They bind by a ROOT REVEAL against the row's ceremony
 * commitment (identity/ceremonyCommitment.js), not by the author's per-circle key: a stolen device, enrolled
 * or not, holds nothing that can make one.
 *
 * Every verifier that asks "is this a ceremony kind, and what must its reveal cover?" asks HERE, so a kind
 * added to the set is a ceremony kind at every door at once — the rail's verifier and the roster's author
 * resolver both read this module.
 */
import { personKeyFacts, PERSON_KEY_KIND } from './personKeyFold.js';

/** The ceremony kind that revokes one of a person's addresses — bound by the owner root's reveal, like a person-key statement. */
export const ADDRESS_REVOKE_KIND = 'address-revoke';

/** The kinds whose statements bind by root reveal. */
export const CEREMONY_KINDS = Object.freeze(new Set([ADDRESS_REVOKE_KIND, PERSON_KEY_KIND]));

/** Is this statement kind a ceremony kind (bound by a root reveal rather than the author's per-circle key)? */
export const isCeremonyKind = (kind) => CEREMONY_KINDS.has(kind);

/**
 * The extra binding material a kind's reveal must cover, beyond (circle, kind, subject, author). `null` where
 * the subject IS the whole fact. A verifier hands this to `verifyCeremonyReveal` as `facts`; the ceremony
 * that mints the statement hands the same to `signCeremonyReveal`.
 * @param {{ kind?: string, payload?: object }} body
 * @returns {string|null}
 */
export function ceremonyRevealFacts(body) {
  if (body?.kind === PERSON_KEY_KIND) return personKeyFacts(body.payload);
  if (body?.kind !== ADDRESS_REVOKE_KIND) return null;
  const facts = [];
  // the PERSON-KEY VERSION its ceremony ended at: from its fold no word below it counts on the member's row, so the reveal
  // covers it (nobody lowers it to let an old word back, nor raises it to empty a row). FIRST, and digits only, so the
  // cut after it may hold any character and the string still reads one way only
  if (Number.isInteger(body.payload?.keyVersion) && body.payload.keyVersion > 0) facts.push(`keyVersion:${body.payload.keyVersion}`);
  // …and where the retired address STOPPED (the hash of its last statement in its own author chain): the reveal covers
  // that cut, so nobody can move it — the address binds exactly its chain up to it. Always LAST
  if (typeof body.payload?.upTo === 'string' && body.payload.upTo) facts.push(`upTo:${body.payload.upTo}`);
  return facts.length ? facts.join('|') : null;
}
