/**
 * basis v2 — WHO MAY SPEAK IN A CIRCLE (Decision 1, step 3: the roster authorize).
 *
 * ── What this answers ───────────────────────────────────────────────────────────────────────────
 * Since Decision 1 the crypto layer verifies an envelope against the key the envelope CARRIES, not
 * against whatever key the claimed `_from` maps to. That makes verification self-consistent and
 * un-steerable — and it deliberately establishes nothing about who the sender is. A valid signature
 * by a key nobody vouched for is a valid signature from a stranger.
 *
 * This file is the vouching. Given the key that demonstrably signed an envelope and the address of
 * OURS it was sent to, it answers one question: **is that key on the roster of the circle that
 * address belongs to?** On it ⇒ that member. Not on it ⇒ a stranger, refused. The kernel calls it
 * through `SecurityLayer.setSenderAuthorizer` and never implements it — invariant 5: concrete
 * membership knowledge does not live in `packages/core`.
 *
 * ── Where it sits, and the open question it does not answer ─────────────────────────────────────
 * L3 (`plans/DESIGN-boundary-authentication.md` §13.3, Frits' call) asks whether this step belongs
 * in the kernel or a substrate. It is here, in the app, because this is the layer that already
 * holds rosters — but the shape is what survives either answer: the kernel holds a PORT, this file
 * is one implementation of it, and moving it into a substrate is a move of this file plus the two
 * lines in `realAgent.js` that install and feed it. No call site and no verdict shape changes.
 *
 * ── Synchronous by necessity ────────────────────────────────────────────────────────────────────
 * The receive path is synchronous, so the authorizer cannot go and read a roster when asked. It
 * answers from a snapshot that is refreshed out of band, at the moment the app already learns a
 * circle's membership (`bindCircleAddressKeysFor` — the one place that holds `{pubKey,
 * circleAddress}` per member). That is a real constraint and it has a real consequence, below.
 *
 * ── A circle whose roster is not read yet is REFUSED (decided 2026-11-10) ────────────────────────
 * Until 2026-11-10 such a circle was ALLOWED and counted ("refuse whenever a roster IS known, never on the strength
 * of not knowing"), so any signed sender got into a circle this device had not read. Now each of our circle
 * addresses is NOTED when its identity is installed (`noteCircleAddress`), before any roster, and the priming reads
 * the rosters BEFORE it installs the identities (circleSecurityPriming.js), so traffic sealed to a circle address
 * meets either no identity (it does not open) or a roster. A circle address with no roster is refused
 * (`ROSTER_UNKNOWN`, counted in `unknownRosterRefusals`); the sender's retry lands once the roster is read. An
 * address of ours that is no circle's (a device address, a person key) is not circle traffic and is not judged here.
 *
 * ── Per-circle signing is ENFORCED, per member, with no flag day (B6) ───────────────────────────
 * A roster row carries the member's canonical `pubKey` AND their per-circle `circleAddress`, and
 * since Decision 4 what signs INSIDE the circle is the per-circle key (`circleSigningKeyOf`).
 * Recording both — the shape until 2026-08-02 — made per-circle signing a *preference*: a member who
 * simply kept signing canonically was accepted, so the cross-circle unlinkability decisions 1 and 4
 * exist to provide was the polite option rather than a property.
 *
 * The rule is now decided per member, from their own row, and it needs no coordination:
 *
 *   • the row carries a PROVEN per-circle address (`hasProvenCircleAddress`) ⇒ **their canonical key
 *     is refused.** They have demonstrated they can sign per-circle, so accepting the canonical one
 *     is a pure leak with no upside. Refused with its own reason, and counted separately from a
 *     stranger's refusal, because the two are different events: one is an outsider, the other is a
 *     member using the wrong identity.
 *   • the row carries no proven address ⇒ the canonical key is still allowed, because refusing it
 *     would make that member undeliverable rather than pseudonymous. This is the TRANSITIONAL SET,
 *     and it is counted (`canonicalOnlyMembers`) and warned about once per circle — a transition
 *     nobody can measure is a permanent state with better branding.
 *
 * It self-heals: the moment a member proves an address (B2's announce path, which is gated on the
 * *same* proof condition), their row moves from the second case to the first and their canonical key
 * stops being accepted. Nothing has to be switched on, and no two devices have to agree on a date.
 *
 * OUR OWN canonical key is the one deliberate exception, and it is not one of these two cases at
 * all: `selfKeys` names the keys of ours that speak here. It used to say our other devices "may still
 * be speaking canonically"; since the revoke walk of 2026-09-14 none of them do — every own-device lane
 * speaks as its address in the circle it shares with its sibling. The canonical key is admitted for one
 * reason only: a device that has JUST enrolled announces itself to its sibling before its address is on
 * any roster, and the sibling's seed parcel comes back the same way. That is also the one door a revoked
 * device — which keeps the canonical key forever — can still walk through, which is why the key that
 * replaces it has to rotate. Until it does, this admission is the stated window, not a convenience.
 *
 * What is NOT allowed either way is a key belonging to a member of some OTHER circle — the snapshot
 * is per circle, so circle A's keys buy nothing in circle B.
 *
 * ── An address its member RETIRED is known, and refused plainly ─────────────────────────────────
 * A roster row names the addresses its member retired (`retiredAddresses`: a re-key, a lost device). Such a key is
 * no stranger whose roster read may be behind: the fold never gives a retired address back, so no later read admits
 * it. It is refused with its own reason and NOT held for a second judgement: held, whoever keeps a lost device's key
 * could fill the circle's hold and push members' waiting envelopes out of it. It is not asked back either, also when
 * an ask to that address is still open from before its retirement. Nothing of the envelope is read or kept; what a
 * member's own device still carried as that address comes back by the lanes (`catchUpAfterRefusal.js`). Who is
 * admitted does not change by this: a key the same read admits is admitted, as before.
 *
 * A RETIREMENT COUNTS HERE ONLY FOR AN ADDRESS ITS AUTHOR'S OWN ROW HELD. A member can name any address in a retirement
 * of their own, and the fold lists it on their row. Taken as it stands, one member could get a newcomer's address
 * refused plainly here, where a stranger is asked back (`restoredCircleAskBack.js`). So it counts when the fold marks the
 * entry `held` (the row's own proven or primary address, or one that handed the place over), or when this door itself
 * read that address as a live one on that same member's row earlier in this run. Any other named address is judged as
 * before: a stranger's. The check also stands where no roster is recorded (a circle whose only other member shows no
 * live address): the retired addresses of a read are kept beside the record.
 *
 * ── …and the CANONICAL key of a row that names such an address is refused too ───────────────────────────────────
 * A member whose row shows no proven address keeps their canonical key (the transitional set, above). A row can get
 * there by a retirement folded before the next address reached this device: the address it named counts as above, and
 * no live one stands beside it. That canonical key is held by every device of the person, a LOST one too, and admitted
 * it would be a member's voice here and be served every lane's history (the catch-ups ask `maySpeakIn`, the same
 * record). So the canonical key of a row that names a counted retired address is refused as a member's canonical key
 * (not held, not asked back), also where nothing is recorded, until the row shows a live address again. The member's
 * present device comes back as its next address (the announcement, the ask-back), never by this key. The doors that
 * take a circle's traffic at an address that is no circle's ask the same (`refusesAsRetiringRow`).
 */

import { circleSigningKeyOf, hasProvenCircleAddress } from './circleAddressKeys.js';
import { allowSender, refuseSender, staleSender } from '@onderling/core';

/** Verdict reasons. Diagnostics only — nothing branches on these but a human reading a log. */
/**
 * The line a refusal says, naming the address it came FROM and the one it was sent TO: a refusal that named only the
 * key sent a diagnosis the wrong way twice (2026-09-19).
 */
export function refusalLine({ circleId, senderKey, from, ownAddress, pattern, answering, reason } = {}) {
  return (reason === SENDER_REASON.CANONICAL_REFUSED
    ? `[realAgent] refused a validly-signed envelope in ${circleId ?? 'a circle'}: the key `
      + `${String(senderKey).slice(0, 12)}… is a MEMBER's canonical identity, and that member has `
      + 'proved a per-circle address — inside a circle only the per-circle key may speak.'
    : reason === SENDER_REASON.RETIRED
    ? `[realAgent] refused a validly-signed envelope in ${circleId ?? 'a circle'}: the key `
      + `${String(senderKey).slice(0, 12)}… is not on its roster: its member retired that address.`
    : `[realAgent] refused a validly-signed envelope in ${circleId ?? 'a circle'}: the key `
      + `${String(senderKey).slice(0, 12)}… is not on its roster.`)
    + ` (${pattern ?? 'a message'}${answering ? ' answering ours' : ''} from ${String(from ?? '?').slice(0, 12)}… to ${String(ownAddress ?? '?').slice(0, 12)}…)`;
}

export const SENDER_REASON = Object.freeze({
  NOT_CIRCLE_SCOPED: 'not-circle-scoped',
  ROSTER_UNKNOWN:    'no-roster-recorded-for-this-address',
  MEMBER:            'on-the-roster-of-this-circle',
  STRANGER:          'not-on-the-roster-of-this-circle',
  CANONICAL_REFUSED: 'a-members-canonical-key-where-they-sign-per-circle',
  RETIRED:           'an-address-its-member-retired',
  OWN_KEY:           'our-own-current-person-key',
  ASKED_BACK:        'a-stranger-this-restored-circle-asked-back',
});

/**
 * Build the authorizer plus the seam that feeds it.
 *
 * @param {object} [a]
 * @param {(info: {ownAddress: string}) => void} [a.onUnknownRoster]
 *   called the FIRST time an address is authorized with no roster recorded for it. Once per
 *   address: a warning per envelope would be noise, and noise is how a real one gets missed.
 * @param {(info: {ownAddress: string, circleId: string|null, senderKey: string, from: string, reason: string}) => void} [a.onRefused]
 *   called when a validly-signed envelope is refused — as a stranger's, as a member's canonical
 *   key where that member has proved a per-circle one, or as an address its member retired. `reason` says which;
 *   for a retired address `retiredBy` names the member whose row retired it.
 * @param {(info: {ownAddress: string, circleId: string|null, count: number, of: number}) => void} [a.onCanonicalOnlyMembers]
 * @param {(info: {ownAddress: string, circleId: string, senderKey: string}) => void} [a.onAdmitted]  a member's envelope was
 *   admitted at one of our circle addresses: which of our addresses that member holds (speakAsHeard.js)
 *   called when a recorded roster still contains members with no proven per-circle address — the
 *   transitional set, who are therefore still allowed to speak canonically. Fires once per circle
 *   per SIZE: silence means "unchanged", so a set that shrinks says so and a steady one is quiet.
 * @returns {{
 *   authorizeSender: (context: object) => {allow: boolean, reason: string},
 *   recordCircleRoster: (a: object) => number,
 *   forgetCircleSenders: (circleId: string) => boolean,
 *   circleAddressCount: number,
 *   unknownRosterRefusals: number,
 *   refusedStrangers: number,
 *   refusedCanonicalSigners: number,
 *   refusedRetired: number,
 *   canonicalOnlyMembers: number,
 *   snapshotFor: (ownAddress: string) => ({circleId: string|null, keys: string[], canonicalOnly: number, refusedCanonical: string[], retired: string[]}|null),
 * }}
 */
export function createCircleSenderAuthorization({
  onUnknownRoster = null, onRefused = null, onCanonicalOnlyMembers = null, onAdmitted = null,
  // The keys that are OURS right now, read live: the person's current (rotating) person key — held by every
  // device of the person that took part in, or was handed the result of, the last ceremony, and by no revoked
  // one. A message signed with it is ours in every circle, before any roster is consulted; the static profile key
  // is NOT on this list any more (2026-09-16, binding-levels §10.5 step 4).
  ownKeysLive = null,
  // A circle restored from a file asked this stranger's address back for its membership lane (restoredCircleAskBack.js):
  // their envelope is let in to be judged, and the agent's receive takes from it only that lane's answer to that ask.
  askedBack = null,
  // a sender at a circle address of ours with no roster recorded (a restored circle of one): the ask-back's other door
  onUnrecordedSender = null,
} = {}) {
  /** our per-circle address → { circleId, keys: Set<string> } */
  const byOwnAddress = new Map();
  /** circleId → our per-circle address, so a left circle can be dropped by id */
  const addressOfCircle = new Map();
  /**
   * our per-circle address → circleId, noted when the circle's identity is installed (before any roster is read): what
   * makes "one of our CIRCLE addresses, roster not read yet" a known state, refused, rather than mistaken for an address
   * of ours that is no circle's (a device address, a person key), which is not circle traffic at all.
   */
  const circleOfAddress = new Map();
  /**
   * circleId → our OLDER addresses there that the roster is also recorded under: ones this device moved off by a re-key
   * and still holds the key of. A member that has not taken the move yet writes to the old one (a catch-up request
   * after its door refused us); unread there, it was parked as "roster unknown" and dropped, and the member never
   * learned the newest address. The same members are admitted there as at the current one, nobody else.
   */
  const alsoAtOfCircle = new Map();
  const warnedUnknown = new Set();
  /** circleId → Map(address → the member whose row showed it live), as this door read it in this run */
  const heldOfCircle = new Map();
  /** circleId → Map(address → the member who retired it): the last read's, kept also where nothing is recorded */
  const retiredOfCircle = new Map();
  /** circleId → Map(canonical key → its member) of the rows that name a counted retired address: the last read's, kept the same way */
  const lostCanonicalOfCircle = new Map();
  /** our per-circle address → the transitional-set size we last warned about, so silence means "same" */
  const warnedCanonicalOnly = new Map();
  let unknownRosterRefusals = 0;
  // an envelope judged stale is judged once more (its re-judge): it is counted the first time only
  const counted = new Set();
  const firstTime = (id) => {
    if (typeof id !== 'string' || !id) return true;
    if (counted.has(id)) return false;
    counted.add(id);
    if (counted.size > 4096) counted.delete(counted.values().next().value);
    return true;
  };
  let refusedStrangers = 0;
  let refusedCanonicalSigners = 0;
  let refusedRetired = 0;

  /**
   * Record (or refresh) which keys may speak in one circle.
   *
   * Idempotent and REPLACING: a refreshed roster is the whole truth about that circle, so a removed
   * member stops being able to speak as soon as the refresh runs. A failed read records nothing: an
   * empty roster is far more likely to be a failed skill call than a circle with no members, and
   * recording it would lock the circle out on the strength of a failure.
   *
   * WHAT WAS READ tells a failed read, never how many keys came out: rows that hold OUR OWN row are a
   * good read, also when nobody else is left (the only other member was removed, and must not keep
   * speaking). Such a read replaces a record; a circle never recorded stays unread, as before.
   *
   * @param {object} a
   * @param {string} a.circleId
   * @param {string} a.ownAddress          this device's per-circle address in that circle
   * @param {Array<object>} a.members      roster rows (`pinboard listGroupMembers`)
   * @param {string[]} [a.selfKeys]        keys of OURS that speak in this circle
   * @param {string|null} [a.selfWebid]     OUR webid on this roster — how our own row is recognised when
   *   its `pubKey` is a display-cache artefact rather than a key of ours (see the branch below).
   * @param {string|null} [a.selfRef]       the ref of the self we are in THIS circle (another persona's, say), for
   *   telling that our own row was read.
   * @returns {number} how many distinct keys are now allowed
   */
  function recordCircleRoster({ circleId, ownAddress, members, selfKeys = [], selfWebid = null, selfRef = null, alsoAt = [] } = {}) {
    if (typeof ownAddress !== 'string' || !ownAddress) return 0;
    const mine = new Set((Array.isArray(selfKeys) ? selfKeys : []).filter((k) => typeof k === 'string' && k));
    const myWebid = (typeof selfWebid === 'string' && selfWebid) ? selfWebid : null;
    const keys = new Set();
    /** canonical keys deliberately EXCLUDED — members who have proved they can sign per-circle. */
    const refusedCanonical = new Set();
    /** …and the other half of the same walk: members still allowed by their canonical key alone. */
    let canonicalOnly = 0;
    /** canonical keys still to be judged, with their member: refused when that member's row names a counted retired address */
    const canonicalRows = [];
    /** the addresses the members on these rows retired, each with its member: known, and refused plainly (the header
     *  says why, and which ones count) */
    const retired = new Map();
    const heldHere = circleId ? (heldOfCircle.get(circleId) ?? new Map()) : new Map();
    const named = [];   // [address, webid, heldByTheFold] as the rows name them; judged after every row's live addresses are in
    let readOwnRow = false;

    for (const m of Array.isArray(members) ? members : []) {
      const signing   = circleSigningKeyOf(m);
      if ((typeof m?.webid === 'string' && m.webid && (m.webid === myWebid || m.webid === selfRef))
        || signing === ownAddress || (Array.isArray(m?.circleAddresses) && m.circleAddresses.includes(ownAddress))) readOwnRow = true;
      const canonical = (typeof m?.pubKey === 'string' && m.pubKey) ? m.pubKey : null;
      const webid = typeof m?.webid === 'string' && m.webid ? m.webid : null;
      for (const r of Array.isArray(m?.retiredAddresses) ? m.retiredAddresses : []) {
        const address = typeof r === 'string' ? r : r?.address;
        if (typeof address === 'string' && address && webid) named.push([address, webid, r?.held === true]);
      }
      // what this row shows live now: the door's own memory of whose address it was, for a retirement named later
      if (webid) for (const a of [signing, ...(Array.isArray(m?.circleAddresses) ? m.circleAddresses : [])]) { if (typeof a === 'string' && a && !heldHere.has(a)) heldHere.set(a, webid); }
      if (typeof signing === 'string' && signing) keys.add(signing);
      // The member's full PROVEN address SET (`circleAddresses`, primary first — deriveRoster admits
      // an address into it only on a verified `verifyCircleLink` proof). Under the one-derivation
      // rule each per-circle address IS the key that signs at it, so every address in the set may
      // speak here: a member on a second device must not read as a stranger.
      for (const extra of Array.isArray(m?.circleAddresses) ? m.circleAddresses : []) {
        if (typeof extra === 'string' && extra) keys.add(extra);
      }
      // OUR OWN ROW, IDENTIFIED BY WEBID — and its key is NOT admitted.
      //
      // A founder gets no keys of their own from `deriveRoster`, so their whole row comes from the
      // display cache, and the `pubKey` that lands there is this device's PINBOARD agent identity: seeded
      // once per device, identical in every circle, and not one of `selfKeys`. Recognised only by key,
      // that row fell past the branch below and was ALLOWED — admitting a global, cross-circle constant
      // onto a per-circle allow-list, which is exactly the linkability this gate exists to prevent. It
      // also counted itself as one member still speaking canonically, so the diagnostic pointed at a
      // stranger who did not exist: a circle with nobody in it, reporting one.
      //
      // Ours, so neither enforced nor counted — but `continue` WITHOUT adding the key, because
      // `selfKeys` already names every key of ours that speaks here, and this is not one of them.
      if (myWebid && typeof m?.webid === 'string' && m.webid === myWebid) continue;
      if (!canonical) continue;
      // Our own row is neither enforced nor counted: `selfKeys` already decides which keys of ours
      // speak here, and our other devices may still be speaking canonically (see the header).
      if (mine.has(canonical)) { keys.add(canonical); continue; }
      if (hasProvenCircleAddress(m)) { refusedCanonical.add(canonical); continue; }
      canonicalRows.push([canonical, webid]);
    }

    const readSomebody = readOwnRow || keys.size > 0 || canonicalRows.length > 0;
    for (const k of mine) keys.add(k);
    // Our own address is our own signing key under one derivation (L2); adding it costs nothing if
    // that is ever answered otherwise, because then `selfKeys` carries the real one.
    keys.add(ownAddress);
    // Allowing wins over refusing, always. One key can reach both sets — our own row read back from
    // the roster, or (in principle) two members sharing one key — and a snapshot that both allows
    // and refuses the same key is an outage waiting for the order of two `if`s to change.
    for (const [address, webid, heldByTheFold] of named) {
      if (!retired.has(address) && (heldByTheFold || heldHere.get(address) === webid)) retired.set(address, webid);
    }
    for (const k of keys) retired.delete(k);
    // A MEMBER WHOSE ROW NAMES A COUNTED RETIRED ADDRESS no longer speaks by the canonical key (the header says why)
    const retiring = new Set(retired.values());
    /** canonical key → its member: the rows above, kept beside the record like the retired addresses */
    const lostCanonical = new Map();
    for (const [canonical, webid] of canonicalRows) {
      if (webid && retiring.has(webid)) { lostCanonical.set(canonical, webid); continue; }
      keys.add(canonical);
      canonicalOnly += 1;
    }
    for (const k of keys) { refusedCanonical.delete(k); retired.delete(k); lostCanonical.delete(k); }
    for (const k of lostCanonical.keys()) refusedCanonical.add(k);
    // kept beside the record, for a circle that has none: a read with rows replaces it, an empty one (a failed call) not
    if (circleId && Array.isArray(members) && members.length) { heldOfCircle.set(circleId, heldHere); retiredOfCircle.set(circleId, retired); lostCanonicalOfCircle.set(circleId, lostCanonical); }
    // A record is replaced by any read that found somebody, ourselves included: nobody else left means their keys go.
    // Recorded under whatever address we had here: after a re-key in a circle of one the old one, which a retired device
    // of ours holds too, would go on as a member. A circle not recorded yet needs a key besides our own address.
    const recorded = byOwnAddress.has(ownAddress) || addressOfCircle.has(circleId);
    if (recorded ? !readSomebody : keys.size < 2) return 0;
    const entry = { circleId: circleId ?? null, keys, refusedCanonical, canonicalOnly, retired };
    byOwnAddress.set(ownAddress, entry);
    if (circleId) { addressOfCircle.set(circleId, ownAddress); circleOfAddress.set(ownAddress, circleId); }
    warnedUnknown.delete(ownAddress);
    if (circleId) {
      const older = new Set((Array.isArray(alsoAt) ? alsoAt : []).filter((a) => typeof a === 'string' && a && a !== ownAddress));
      for (const a of alsoAtOfCircle.get(circleId) ?? []) if (!older.has(a)) { byOwnAddress.delete(a); circleOfAddress.delete(a); }
      for (const a of older) { byOwnAddress.set(a, entry); circleOfAddress.set(a, circleId); warnedUnknown.delete(a); }
      if (older.size) alsoAtOfCircle.set(circleId, older); else alsoAtOfCircle.delete(circleId);
    }

    // Say how big the transition still is — once per size, so a shrink is audible and a steady state
    // is silent. A count nobody can read is not a transition, it is a permanent state with a nicer name.
    if (canonicalOnly === 0) warnedCanonicalOnly.delete(ownAddress);
    else if (warnedCanonicalOnly.get(ownAddress) !== canonicalOnly) {
      warnedCanonicalOnly.set(ownAddress, canonicalOnly);
      try {
        onCanonicalOnlyMembers?.({
          ownAddress, circleId: circleId ?? null, count: canonicalOnly,
          of: Array.isArray(members) ? members.length : 0,
        });
      } catch { /* diagnostics only */ }
    }
    return keys.size;
  }

  /** Drop a circle's roster — it was left. Idempotent. */
  function forgetCircleSenders(circleId) {
    // a left circle is no circle of ours any more, whether or not its roster was ever read
    for (const [addr, cid] of circleOfAddress) if (cid === circleId) circleOfAddress.delete(addr);
    for (const a of alsoAtOfCircle.get(circleId) ?? []) byOwnAddress.delete(a);
    alsoAtOfCircle.delete(circleId);
    heldOfCircle.delete(circleId); retiredOfCircle.delete(circleId); lostCanonicalOfCircle.delete(circleId);
    const address = addressOfCircle.get(circleId);
    if (!address) return false;
    addressOfCircle.delete(circleId);
    warnedCanonicalOnly.delete(address);
    return byOwnAddress.delete(address);
  }

  /** A member's canonical key where it may not speak: counted apart from a stranger's, said to the host, never held. */
  function refuseCanonical({ ownAddress, circleId, senderKey, from, pattern, answering }) {
    refusedCanonicalSigners += 1;
    try { onRefused?.({ ownAddress, circleId, senderKey, from, pattern, answering, reason: SENDER_REASON.CANONICAL_REFUSED }); }
    catch { /* diagnostics only */ }
    return refuseSender(SENDER_REASON.CANONICAL_REFUSED);
  }

  /** The plain refusal of an address its member retired: counted, said to the host with the member, never held. */
  function refuseRetired({ ownAddress, circleId, senderKey, from, pattern, answering, id, retiredBy }) {
    if (firstTime(id)) refusedRetired += 1;
    try { onRefused?.({ ownAddress, circleId, senderKey, from, pattern, answering, reason: SENDER_REASON.RETIRED, retiredBy }); }
    catch { /* diagnostics and the pull only */ }
    return refuseSender(SENDER_REASON.RETIRED);
  }

  /**
   * The port itself. Synchronous, allocation-light, and asked about EVERY inbound envelope that
   * verified — including out-of-circle ones, which it passes without looking anything up.
   *
   * @param {object} context  `{ senderKey, from, to, ownAddress, pattern }`
   */
  function authorizeSender({ senderKey, from, ownAddress, pattern = null, answering = false, id = null } = {}) {
    // Not addressed to one of our per-circle identities ⇒ not circle traffic. Contact and pairing
    // live here, and trust-on-first-use is the right answer for them — it is the only answer that
    // lets a stranger ever become a contact.
    if (typeof ownAddress !== 'string' || !ownAddress) {
      return allowSender(SENDER_REASON.NOT_CIRCLE_SCOPED);
    }
    if (typeof senderKey === 'string' && typeof ownKeysLive === 'function') {
      let own = [];
      try { own = ownKeysLive() ?? []; } catch { own = []; }
      // the circle rides along (when the address is a circle's): an own key whose address is not bound yet parks there
      if (own.includes(senderKey)) return allowSender(SENDER_REASON.OWN_KEY, circleOfAddress.get(ownAddress));
    }
    const entry = byOwnAddress.get(ownAddress);
    if (!entry) {
      // an address of ours that is no circle's (a device address, a person key, a persona's chat key): not circle
      // traffic; its own rules (the device map, the contact) apply elsewhere
      if (!circleOfAddress.has(ownAddress)) return allowSender(SENDER_REASON.NOT_CIRCLE_SCOPED);
      // …a circle of one is never recorded (a first record needs a key besides our own address), so a member a restored
      // circle does not know yet arrives HERE, not as a stranger: asked back, or let in as the awaited answer
      const unrecorded = circleOfAddress.get(ownAddress);
      // an address its member retired is refused plainly here too, before the ask-back (the header says why)
      const retiredBy = unrecorded && typeof senderKey === 'string' ? retiredOfCircle.get(unrecorded)?.get(senderKey) : undefined;
      if (retiredBy) return refuseRetired({ ownAddress, circleId: unrecorded, senderKey, from, pattern, answering, id, retiredBy });
      // …and the canonical key of a member whose row retired an address, the same way: not asked back
      if (unrecorded && typeof senderKey === 'string' && lostCanonicalOfCircle.get(unrecorded)?.has(senderKey)) {
        return refuseCanonical({ ownAddress, circleId: unrecorded, senderKey, from, pattern, answering });
      }
      if (unrecorded && typeof from === 'string' && from) {
        if (typeof askedBack === 'function') {
          let awaited = false;
          try { awaited = askedBack(unrecorded, from) === true; } catch { awaited = false; }
          if (awaited) return allowSender(SENDER_REASON.ASKED_BACK, unrecorded);
        }
        try { onUnrecordedSender?.({ ownAddress, circleId: unrecorded, senderKey, from }); } catch { /* diagnostics and the ask-back only */ }
      }
      // one of our CIRCLE addresses whose roster this device has not read: refused, never let in unchecked
      if (firstTime(id)) unknownRosterRefusals += 1;
      if (!warnedUnknown.has(ownAddress)) {
        warnedUnknown.add(ownAddress);
        try { onUnknownRoster?.({ ownAddress }); } catch { /* diagnostics only */ }
      }
      // STALE, not a plain refusal: the envelope is held (the secure agent parks it under the circle) and judged once
      // more after the roster is read; still unknown then, it is dropped
      return staleSender(SENDER_REASON.ROSTER_UNKNOWN, circleOfAddress.get(ownAddress));
    }
    if (typeof senderKey === 'string' && entry.keys.has(senderKey)) {
      // the circle rides along: a member whose ADDRESS is not bound to this key yet parks under it, never dropped
      if (entry.circleId) { try { onAdmitted?.({ ownAddress, circleId: entry.circleId, senderKey }); } catch { /* bookkeeping only */ } }
      return allowSender(SENDER_REASON.MEMBER, entry.circleId ?? undefined);
    }
    // A MEMBER, signing as their canonical self in a circle where they have proved a per-circle
    // identity (B6). Refused like a stranger — the point is that the leak is not available — but
    // named and counted apart from one, because the operator response is completely different: this
    // is someone's own device on an old code path, not an outsider probing the circle.
    if (typeof senderKey === 'string' && entry.refusedCanonical.has(senderKey)) {
      return refuseCanonical({ ownAddress, circleId: entry.circleId, senderKey, from, pattern, answering });
    }
    // AN ADDRESS ITS MEMBER RETIRED (the header says why it is neither held nor asked back). Before the ask-back: an ask
    // to this address can still be open from before its retirement, and would let its envelopes in to be held.
    if (typeof senderKey === 'string' && entry.retired.has(senderKey)) {
      return refuseRetired({ ownAddress, circleId: entry.circleId, senderKey, from, pattern, answering, id, retiredBy: entry.retired.get(senderKey) });
    }
    if (entry.circleId && typeof from === 'string' && typeof askedBack === 'function') {
      let awaited = false;
      try { awaited = askedBack(entry.circleId, from) === true; } catch { awaited = false; }
      if (awaited) return allowSender(SENDER_REASON.ASKED_BACK, entry.circleId);
    }
    if (firstTime(id)) refusedStrangers += 1;
    try { onRefused?.({ ownAddress, circleId: entry.circleId, senderKey, from, pattern, answering, reason: SENDER_REASON.STRANGER }); }
    catch { /* diagnostics only */ }
    // STALE: the roster READ may be behind (a member who joined since); held and judged once more after a re-read,
    // then dropped if still not on it (an evicted member, a stranger)
    return staleSender(SENDER_REASON.STRANGER, entry.circleId);
  }

  /** One of our addresses is circle `circleId`'s (its identity was just installed): known before any roster read. */
  function noteCircleAddress(circleId, ownAddress) {
    if (typeof circleId !== 'string' || !circleId || typeof ownAddress !== 'string' || !ownAddress) return false;
    circleOfAddress.set(ownAddress, circleId);
    return true;
  }

  return {
    authorizeSender,
    recordCircleRoster,
    noteCircleAddress,
    forgetCircleSenders,
    /**
     * May this key speak in the circle, by the same record the door reads: one of our own live keys, or a key on the
     * circle's recorded roster (a retired address and a removed member are not). A roster not read yet: no.
     * For what is asked at an address that is no circle's, where the door has no roster to ask (the catch-ups' serve).
     */
    maySpeakIn(circleId, key) {
      if (typeof key !== 'string' || !key) return false;
      let own = [];
      try { own = ownKeysLive?.() ?? []; } catch { own = []; }
      if (own.includes(key)) return true;
      const entry = byOwnAddress.get(addressOfCircle.get(circleId));
      return entry?.keys.has(key) === true;
    },
    /**
     * Does this door refuse this key in that circle as a retirement's: an address its member retired (counted as above),
     * or the canonical key of a member whose row names one, in that circle's last read? The doors that take a circle's
     * traffic at an address that is no circle's (a broadcast to the person key: the recipe and media doors, through the
     * agent's member check) refuse what this door refuses: the roster lookup there maps a retired address back to its
     * person, so it would name the member's row.
     */
    refusesAsRetiringRow(circleId, key) {
      if (typeof key !== 'string' || !key) return false;
      let own = [];
      try { own = ownKeysLive?.() ?? []; } catch { own = []; }
      if (own.includes(key)) return false;
      return lostCanonicalOfCircle.get(circleId)?.has(key) === true || retiredOfCircle.get(circleId)?.has(key) === true;
    },
    get circleAddressCount()      { return byOwnAddress.size; },
    /** envelopes refused because they were sealed to one of our circle addresses whose roster is not read yet. */
    get unknownRosterRefusals()   { return unknownRosterRefusals; },
    get refusedStrangers()        { return refusedStrangers; },
    /** envelopes refused because a member with a proven per-circle address signed canonically. */
    get refusedCanonicalSigners() { return refusedCanonicalSigners; },
    /** envelopes refused because a member of the circle retired the address that signed them. */
    get refusedRetired()          { return refusedRetired; },
    /**
     * THE TRANSITIONAL SET, right now, across every recorded circle: members who are allowed to
     * speak by their canonical key alone, because their roster row proves no per-circle address.
     * A live figure, not a running total — it must be watched going DOWN.
     */
    get canonicalOnlyMembers() {
      let n = 0;
      for (const entry of byOwnAddress.values()) n += entry.canonicalOnly ?? 0;
      return n;
    },
    snapshotFor(ownAddress) {
      const entry = byOwnAddress.get(ownAddress);
      return entry ? {
        circleId:         entry.circleId,
        keys:             [...entry.keys],
        canonicalOnly:    entry.canonicalOnly ?? 0,
        refusedCanonical: [...(entry.refusedCanonical ?? [])],
        retired:          [...(entry.retired?.keys() ?? [])],
      } : null;
    },
  };
}
