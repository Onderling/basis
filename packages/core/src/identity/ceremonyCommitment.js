// ceremonyCommitment.js — WHO may retire a member's device address in a circle: the owner root, and only
// at a ceremony.
//
// A member's roster row carries a per-circle COMMITMENT to the owner root, `H(authorityPubKey ‖ circleId)`.
// Every one of the person's devices can produce it at join or announce time — the root's public key is
// public and rides in each device's delegation record — but none of them can USE it: a ceremony
// statement (`address-revoke`) carries a REVEAL, the root's public key plus a signature by the root
// over the statement's binding facts, and the root exists only inside a ceremony, reconstructed from the
// typed phrase and never resident. A stolen device, enrolled or not, therefore holds nothing that can
// revoke a sibling, and there is no window between a join and "the next ceremony".
//
// "The root" in this file is the PERSONA'S AUTHORITY key (`Bootstrap.deriveProfileAuthority`), derived from the owner
// root inside the ceremony: the root's own public key never reaches a roster, so two personas of one person in one
// circle declare two unrelated commitments.
//
// The commitment is per circle and pre-image resistant, so two circles cannot correlate a person by it.
// What a revocation reveals — the root public key — is seen by that circle's members only; someone who
// sits in two of the person's circles and witnesses a revocation in both can link them. Stated cost.
//
// The member's device declares the commitment once, when they join or make the circle, signed with the member key
// (joinPair.js); every device reads it from that join.
import { processSignatureMemo } from '../security/signatureMemo.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { encode as b64encode, decode as b64decode } from '../crypto/b64.js';
import { ed25519KeyPairFromSeed, ed25519Sign } from '../crypto/ed25519Sign.js';   // signing + derivation behind the port a shell may speed up (L619)

const COMMIT_DOMAIN = 'onderling-ceremony-commitment-v1';
const FOUNDING_COMMIT_DOMAIN = 'onderling-founding-commitment-v1';
const REVEAL_DOMAIN = 'onderling-ceremony-reveal-v1';

const hex = (bytes) => { let s = ''; for (const b of bytes) s += b.toString(16).padStart(2, '0'); return s; };

/**
 * The per-circle commitment to an owner root. `authorityPubKeyB64` is the root's Ed25519 pubkey as b64 (the delegation
 * record's `by`). `from` is what it is made from: the circle's id, or for the person who FOUNDS the circle `{ nonce }`,
 * the creation's nonce, because the id is made from this commitment (foundingId.js). The two never coincide.
 * @param {string} authorityPubKeyB64
 * @param {string|{nonce: string}} from
 */
export function ceremonyCommitment(authorityPubKeyB64, from) {
  if (typeof authorityPubKeyB64 !== 'string' || !authorityPubKeyB64) throw new Error('ceremonyCommitment: authorityPubKeyB64 required');
  const founding = !!from && typeof from === 'object';
  const source = founding ? from.nonce : from;
  if (typeof source !== 'string' || !source) throw new Error('ceremonyCommitment: a circleId or a founding nonce required');
  return hex(sha256(new TextEncoder().encode(`${founding ? FOUNDING_COMMIT_DOMAIN : COMMIT_DOMAIN}|${authorityPubKeyB64}|${source}`)));
}

/** The signer's pubkey in the encoding every commitment and reveal uses — a persona's authority (`deriveProfileAuthority`). */
export function authorityPubKeyB64Of(authoritySecret) {
  return b64encode(ed25519KeyPairFromSeed(authoritySecret).publicKey);
}

/**
 * The statement a reveal signs — the binding facts of ONE ceremony statement, so a reveal cannot be replayed
 * onto another subject or circle. `facts` is the kind's OWN extra binding material (a person-key announcement
 * covers the key it announces, else a device holding a valid reveal could attach it to a key of its choosing);
 * absent for kinds whose subject is the whole fact (address-revoke).
 */
export function ceremonyRevealMessage({ circleId, kind, subject, authorRef, facts = null }) {
  const base = `${REVEAL_DOMAIN}|${String(circleId)}|${String(kind)}|${String(subject)}|${String(authorRef)}`;
  return typeof facts === 'string' && facts ? `${base}|${facts}` : base;
}

/**
 * Mint the reveal for a ceremony statement. Called where the root is transiently in hand; signed by the persona's
 * authority derived from it, never by the root itself.
 * @returns {{ authorityPubKey: string, sig: string }}
 */
export function signCeremonyReveal(authoritySecret, { circleId, kind, subject, authorRef, facts = null } = {}) {
  if (!(authoritySecret instanceof Uint8Array) || authoritySecret.length !== 32) throw new Error('signCeremonyReveal: authoritySecret must be a 32-byte Uint8Array');
  if (!circleId || !kind || !subject || !authorRef) throw new Error('signCeremonyReveal: circleId, kind, subject and authorRef are required');
  const kp = ed25519KeyPairFromSeed(authoritySecret);
  const msg = new TextEncoder().encode(ceremonyRevealMessage({ circleId, kind, subject, authorRef, facts }));
  return { authorityPubKey: b64encode(kp.publicKey), sig: b64encode(ed25519Sign(msg, kp.secretKey)) };
}

/**
 * Verify a reveal against a row's commitment. Deny-by-default: no reveal, no commitment, a key that does not
 * hash to the commitment, or a signature that does not cover these exact facts → false. `nonce`: the creation's, when
 * the subject founded the circle; their commitment is then the founding one, and no other kind passes.
 */
export function verifyCeremonyReveal(reveal, { circleId, kind, subject, authorRef, commitment, facts = null, nonce = null } = {}) {
  try {
    if (!reveal || typeof reveal.authorityPubKey !== 'string' || typeof reveal.sig !== 'string') return false;
    if (typeof commitment !== 'string' || !commitment) return false;
    if (ceremonyCommitment(reveal.authorityPubKey, nonce === null ? circleId : { nonce }) !== commitment) return false;
    const msg = ceremonyRevealMessage({ circleId, kind, subject, authorRef, facts });
    const key = b64decode(reveal.authorityPubKey);
    const sig = b64decode(reveal.sig);
    if (key.length !== 32 || sig.length !== 64) return false;
    return processSignatureMemo().verifierFor('ceremony-reveal')(msg, reveal.sig, reveal.authorityPubKey) === true;
  } catch { return false; }
}
