// circleAddressAnnouncement.js — telling a circle which address you answer on, provably.
//
// ── The gap this closes ─────────────────────────────────────────────────────────────────────────
// Every member has a DIFFERENT address in every circle (`deriveCircleAddress(derivationSeed, circleId)`).
// A join teaches exactly two devices about each other: the joiner presents + proves its per-circle
// address to the admin (`verifyMembershipCodeForPeer`), and the admin's proven address rides back on
// the redeem response (`recordRemoteRedemption`). Nothing ever taught two JOINERS each other's
// address — so in a circle of three, admin↔joiner delivery worked and joiner↔joiner silently did not
// (with the per-user global-address fallback off, which is the default, the send is refused outright
// rather than downgraded). It reads as "messages sometimes don't arrive".
//
// An ANNOUNCEMENT is the missing fact, in the smallest shape that can be believed by someone who was
// not present at the join:
//
//     { circleId, memberWebid, circleAddress, circleAddressProof }
//
// ── Why it needs no new proof primitive ─────────────────────────────────────────────────────────
// `circleAddressProof` is exactly what a join already carries: a signature by the key BEHIND the
// address over `circleLinkMessage(circleId, address)` — `signCircleLink` / `signCircleLinkFromSeed`,
// verified with the deny-by-default `verifyCircleLink`. Re-proving in place is deliberately no new
// power (the "re-prove in place" answer, 2026-07-31): re-joining the circle would achieve the same thing at the cost of history
// and standing, for identical security. One operation therefore covers re-announcing, and is the
// precondition for signed key handover later.
//
// ── Why the proof makes it RELAYABLE, which is the whole point ──────────────────────────────────
// The proof is verifiable by anyone who holds the announcement — it is bound to the address and the
// circle, not to the connection it arrived on. So a member who cannot yet reach a peer directly (the
// exact situation this fixes) can have the circle's admin CARRY their announcement, without the
// admin becoming someone who has to be trusted about the address: a carrier who alters the address
// invalidates the proof, and a carrier who invents one cannot sign it.
//
// ── What the proof binds ────────────────────────────────────────────────────────────────────────
// It binds {circle, address, MEMBER}: the member's identity in this circle (the persona's key), signed by the key behind
// the address. Until 2026-11-14 it bound {circle, address} only, by a deliberate choice (2026-08-02): naming the
// member's key in a signature would be proof, to anyone, that address and person are one. Two facts reversed it (Frits,
// 2026-11-14, ledger L919): every membership statement already signs the member's ref with the per-circle key (that
// linkage existed inside the circle since the lane went circle-scoped), and an unbound proof was REPLAYABLE: a member
// could put a copy of another member's address and proof on their own roster row, so the roster showed it as theirs
// and a device bound it to them as a person. The persona is the unit of linkability: one persona is recognisable
// across its circles; who wants it otherwise uses a persona per circle. A verifier takes the member from the ROW it
// writes or reads (never from a field that travels with the proof), so a carrier who re-attributes a proven address
// to another member breaks the proof.
import { verifyCeremonyCommitmentDeclaration } from './ceremonyCommitment.js';
import { circleLinkMessage, signCircleLink, signCircleLinkFromSeed, verifyCircleLink } from './circleLink.js';
import { AgentIdentity } from './AgentIdentity.js';
import { encode as b64encode } from '../crypto/b64.js';
import { deriveCircleAddress } from './circleAddress.js';

/**
 * The ONE name for this signal — the peer wire subtype AND the fan-out `kind`. One string, imported
 * by the substrate that fans it and the app that receives it, so the two cannot drift.
 */
export const CIRCLE_ADDRESS_ANNOUNCE_KIND = 'circle-address-announce';

/**
 * Shape one announcement — a WHITELIST: anything a caller passes that
 * is not one of these fields is dropped here, at the boundary, rather than travelling.
 *
 * `personaProperties` (optional) is the member's per-circle RELEASE — what they chose to disclose to
 * THIS circle. It rides the announcement so a released name reaches co-members, completing the roster
 * projection that already shares the address. It is NOT proof-bound (unlike the address): it is a
 * roster-level claim, carried under exactly the same residual trust the `memberWebid` attribution
 * already carries (see the header). The SOURCE gate is structural: a carrier fans it from a member's
 * own roster row, which holds only what that member released — a member who released nothing has an
 * empty release, so nothing travels. A future hardening could sign the release; recorded as such.
 *
 * @param {object} a
 * @param {string} a.circleId
 * @param {string} a.memberWebid          whose address this is (the member's canonical signing key)
 * @param {string} a.circleAddress        the address they answer on IN THIS CIRCLE
 * @param {string} a.circleAddressProof   `signCircleLink(circleIdentity, circleId, circleAddress)`
 * @param {object} [a.personaProperties]  the member's per-circle release (optional; a plain object)
 * @returns {{circleId, memberWebid, circleAddress, circleAddressProof, personaProperties?}}
 */
export function circleAddressAnnouncement({
  circleId, memberWebid, circleAddress, circleAddressProof, personaProperties,
  ceremonyCommitment, ceremonyCommitmentProof, primary, memberProof,
} = {}) {
  const s = (v) => (typeof v === 'string' ? v : '');
  const out = {
    circleId:           s(circleId),
    memberWebid:        s(memberWebid),
    circleAddress:      s(circleAddress),
    circleAddressProof: s(circleAddressProof),
  };
  // THE MEMBER'S CHOICE OF PRIMARY (sync-policy §12, 2026-09-17): `primary: true` says "deliver to me HERE first".
  // Not covered by the address proof (the same roster-level trust as the release below): the worst a relaying
  // carrier can do with it is put one of the member's own proven addresses first. Absent unless true.
  if (primary === true) out.primary = true;
  // the MEMBER's own key over the same link message (`memberProof`): the address proof is signed by the address's key,
  // which anyone can mint for any member; only this one says the member gave the address. Passed on unchanged.
  if (typeof memberProof === 'string' && memberProof) out.memberProof = memberProof;
  // The member's CEREMONY COMMITMENT for this circle (who may retire this address: the owner root — see
  // ceremonyCommitment.js), declared by the device and signed with the circle key the address proves, so a
  // relaying carrier cannot substitute it. Optional on the wire; verified when present.
  if (typeof ceremonyCommitment === 'string' && ceremonyCommitment && typeof ceremonyCommitmentProof === 'string' && ceremonyCommitmentProof) {
    out.ceremonyCommitment = ceremonyCommitment;
    out.ceremonyCommitmentProof = ceremonyCommitmentProof;
  }
  // Only a non-empty plain object rides — never an array, never junk, and absent when empty so the
  // wire shape is byte-identical to a release-less announcement (conservation).
  if (personaProperties && typeof personaProperties === 'object' && !Array.isArray(personaProperties)
    && Object.keys(personaProperties).length > 0) {
    out.personaProperties = personaProperties;
  }
  return out;
}

/**
 * Mint this device's own announcement for one circle, from the seams every host already exposes.
 *
 * Deny-by-default in the OUTBOUND direction too: an address this device cannot sign for is not
 * announced at all, rather than announced unproven for a receiver to drop.
 *
 * @param {object} a
 * @param {string} a.circleId
 * @param {string} a.memberWebid
 * @param {(circleId: string) => (string|null)} a.circleAddressFor
 * @param {(circleId: string, address: string) => (string|null)} a.signCircleAddress
 * @returns {{circleId, memberWebid, circleAddress, circleAddressProof}|null}
 */
export function ownCircleAddressAnnouncement({
  circleId, memberWebid, circleAddressFor, signCircleAddress, ceremonyCommitmentFor = null, signCeremonyCommitment = null, primary = false,
  memberProofFor = null,
} = {}) {
  if (typeof circleAddressFor !== 'function' || typeof signCircleAddress !== 'function') return null;
  if (typeof circleId !== 'string' || !circleId) return null;
  if (typeof memberWebid !== 'string' || !memberWebid) return null;
  try {
    const circleAddress = circleAddressFor(circleId);
    if (typeof circleAddress !== 'string' || !circleAddress) return null;
    const circleAddressProof = signCircleAddress(circleId, circleAddress, memberWebid);
    if (typeof circleAddressProof !== 'string' || !circleAddressProof) return null;
    // The ceremony commitment rides when the host can declare one (it knows its owner root's public key)
    // and sign the declaration with this circle's key. A host that cannot announces the address alone.
    let commitment = null; let commitmentProof = null;
    if (typeof ceremonyCommitmentFor === 'function' && typeof signCeremonyCommitment === 'function') {
      try {
        commitment = ceremonyCommitmentFor(circleId) ?? null;
        commitmentProof = commitment ? signCeremonyCommitment(circleId, circleAddress, commitment) : null;
      } catch { commitment = null; commitmentProof = null; }
    }
    // …and the member's own key signs the same message (every device of the member holds it: an enrolled one too)
    let memberProof = null;
    if (typeof memberProofFor === 'function') {
      try { memberProof = memberProofFor(circleId, circleAddress, memberWebid) ?? null; } catch { memberProof = null; }
    }
    return circleAddressAnnouncement({
      circleId, memberWebid, circleAddress, circleAddressProof, primary,
      ...(typeof memberProof === 'string' && memberProof ? { memberProof } : {}),
      ...(commitment && commitmentProof ? { ceremonyCommitment: commitment, ceremonyCommitmentProof: commitmentProof } : {}),
    });
  } catch {
    return null;   // no signable address → announce nothing, exactly as `ownProvenCircleAddress` does
  }
}

/**
 * Vault-free variant for a caller that holds the derivation seed itself (a host without the agent
 * seams, a test). Same output, same deny-by-default.
 *
 * @param {object} a
 * @param {Uint8Array} a.derivationSeed  this device's derivation root (see circleAddress.js)
 * @param {string} a.circleId
 * @param {string} a.memberWebid
 * @param {string} [a.circleAddress]  defaults to the address the seed derives for this circle
 * @returns {{circleId, memberWebid, circleAddress, circleAddressProof}|null}
 */
export function ownCircleAddressAnnouncementFromSeed({
  derivationSeed, circleId, memberWebid, circleAddress = null,
} = {}) {
  if (!derivationSeed || typeof circleId !== 'string' || !circleId) return null;
  try {
    const address = circleAddress ?? deriveCircleAddress(derivationSeed, circleId);
    if (typeof address !== 'string' || !address) return null;
    const proof = signCircleLinkFromSeed(derivationSeed, circleId, circleId, address, memberWebid);
    return circleAddressAnnouncement({
      circleId, memberWebid, circleAddress: address, circleAddressProof: proof,
    });
  } catch {
    return null;
  }
}

/**
 * Verify ONE announcement. Deny-by-default: anything missing, malformed, or whose proof does not
 * check out against the address itself returns `null` — never a partial record a caller might store.
 *
 * The `circleId` a caller is EXPECTING is passed separately on purpose. An announcement's proof is
 * bound to the circle it names, so an announcement for circle Y that arrives on circle X's fan is
 * cryptographically valid and still wrong; requiring the caller to say which circle it asked about
 * is what makes that a refusal rather than a cross-circle write.
 *
 * @param {object} announcement
 * @param {string} [expectedCircleId]  when given, the announcement must name exactly this circle
 * @returns {{circleId, memberWebid, circleAddress, circleAddressProof}|null}
 */
export function verifyCircleAddressAnnouncement(announcement, expectedCircleId = null) {
  const a = circleAddressAnnouncement(announcement ?? {});
  if (!a.circleId || !a.memberWebid || !a.circleAddress || !a.circleAddressProof) return null;
  if (expectedCircleId != null && a.circleId !== expectedCircleId) return null;
  const proven = verifyCircleLink({
    groupId:   a.circleId,
    address:   a.circleAddress,
    memberRef: a.memberWebid,
    proof:     a.circleAddressProof,
  });
  if (!proven) return null;
  // A declared commitment must be signed by the very key the address proves; a bad one voids the whole
  // announcement rather than being silently dropped (a forged commitment is an attack, not noise).
  if (a.ceremonyCommitment && !verifyCeremonyCommitmentDeclaration({
    circleId: a.circleId, circleAddress: a.circleAddress, commitment: a.ceremonyCommitment, proof: a.ceremonyCommitmentProof,
  })) return null;
  return a;
}

/**
 * Verify a LIST, keeping only what checks out. A malformed neighbour never costs a valid
 * announcement its delivery — the same best-effort-per-row discipline `bindCircleAddressKeys` uses,
 * for the same reason: a half-applied batch produces "some people can be messaged and some cannot"
 * with no visible cause.
 *
 * @param {Array<object>} announcements
 * @param {string} [expectedCircleId]
 * @returns {Array<{circleId, memberWebid, circleAddress, circleAddressProof}>}
 */
export function verifyCircleAddressAnnouncements(announcements, expectedCircleId = null) {
  const out = [];
  for (const one of Array.isArray(announcements) ? announcements : []) {
    const ok = verifyCircleAddressAnnouncement(one, expectedCircleId);
    if (ok) out.push(ok);
  }
  return out;
}

// Re-exported so a caller that mints announcements does not also have to reach into `circleLink.js`
// for the signer — the two are one operation from the outside.
/**
 * The member's own signature over an address of theirs (`memberProof`), as the wire carries it (base64url).
 * @param {{sign: (msg: string) => Uint8Array}} identity  the member's own key (the persona's chat key)
 * @returns {string}
 */
export function signMemberProof(identity, circleId, circleAddress, memberWebid) {
  return b64encode(identity.sign(circleLinkMessage(circleId, circleAddress, memberWebid)));
}

/**
 * Whether the MEMBER gave this address: `memberProof` is the member's own key (the row's member key, `memberWebid`)
 * over the circle link message. Required before a NEW address is put on an existing member's row; an address proof
 * alone is signed by the address's own key, which anyone can mint naming any member.
 *
 * @param {{circleId: string, memberWebid: string, circleAddress: string, memberProof?: string}} a
 * @param {(msg: string, sig: string, pubKey: string) => boolean} [verify]  the signature check (default AgentIdentity's)
 * @returns {boolean}
 */
export function verifyMemberProof(a, verify = null) {
  const { circleId, memberWebid, circleAddress, memberProof } = a ?? {};
  if (![circleId, memberWebid, circleAddress, memberProof].every((v) => typeof v === 'string' && v)) return false;
  const check = typeof verify === 'function' ? verify : (msg, sig, key) => AgentIdentity.verify(msg, sig, key);
  try { return check(circleLinkMessage(circleId, circleAddress, memberWebid), memberProof, memberWebid) === true; } catch { return false; }
}

export { signCircleLink, verifyCircleLink };
