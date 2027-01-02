import { foldRoster, verifyCircleLink, foldPersonKeys, isSelfPersonKeyStatement, createTimeSlice, memberProofVersion, verifyMemberProof } from '@onderling/core';

// A roster is derived again on every read; each member's link signature is checked ONCE per process. The memo keeps only
// the pure check, keyed by the exact signed bytes — whether the address is still the member's, still proven for THIS
// circle, still not retired, is decided again on every derivation.
import { hasHumanRules } from '@onderling/circles';

/**
 * deriveRoster — project a circle's membership FROM the durable, signed
 * redemption trail (the source of truth), with nothing joined in from outside it.
 *
 * Connectivity Phase 1, Part A (plans/DESIGN-connectivity-phase1-membership.md).
 * Fixes B1: `listGroupMembers` used to compute `MemberMap.list() ∩ trail`, and
 * the MemberMap is a lossy in-memory cache that reads EMPTY at runtime even
 * though the JOIN succeeded on the durable trail — so the roster (and the
 * fan-out recipients + mandate WIE that read it) went empty. This helper
 * INVERTS that: it starts from the trail and never lets the roster go empty
 * when the trail has members.
 *
 * The `membership-redemption` itemStore items carry, per member:
 *   { groupId, redeemedBy (webid), signingPublicKey, sealingPublicKey,
 *     circleAddress, circleAddressProof, personaProperties, confirmedBy?, channel?, redeemedAt }
 * — durable + signed + synced like any content (no pod required). Everything the
 * roster needs is already there:
 *   - `redeemedBy`  → a member (the joiner who presented the code, or a
 *                     mesh-introduced peer on `channel:'intro'`).
 *   - `confirmedBy` (on `channel:'peer'`) → the ADMIN, as recorded on the JOINER
 *                     side (the joiner's own trail never carries the admin's
 *                     `redeemedBy`, only `confirmedBy` — so this is how a joiner
 *                     sees the founder). Mirrors `listGroupRoster` (index.js).
 *
 * Founders never "redeem" their own circle, so the creator(s) are supplied
 * separately via `founderWebids` — derived from the trail's admission structure
 * and the creation statement. Their role is forced to `admin`, and their per-circle
 * address comes from that same statement (`founderFacts`), proof-checked here.
 *
 * Nothing outside the circle's record is joined in: no display cache, no contact
 * book. A row is the trail, the spine, and what the member said about themselves.
 *
 * EXITS are part of the projection, per circle: a `leave` (self-signed) or an `evict` (an admin's) on THIS
 * circle's membership lane drops the member from THIS circle's roster and nothing else, folded in causal order,
 * so a re-join after it re-admits them rather than removal being permanent and unappealable.
 *
 * @param {object} o
 * @param {Array<object>} [o.redemptions]         `membership-redemption` items for ONE group.
 * @param {Array<string>} [o.founderWebids]       webids to force role `admin` (creator + admins).
 * @param {Object<string, {groupId:string, circleAddress?:string, circleAddressProof?:string, handle?:string}>} [o.founderFacts]
 *   founder → what their own creation statement says: their per-circle address (verified here, like a joiner's) and
 *   the handle they go by.
 * @param {Array<object>} [o.spineStatements]     VERIFIED spine statement bodies (join/leave/evict/role) for
 *   THIS circle. When present, they are folded DENY-WINS on top of the trail-derived head — the spine may only
 *   STRENGTHEN it (drop a member, promote to admin), never re-admit or invent one (the safe cutover — see
 *   below). When absent, the trail projection stands alone (the legacy path).
 * @returns {Array<object>} one record per member, built from the trail + display left-join. An admin
 *   row also carries `adminVia` — the fold's word for HOW they hold it (`'founder'` · `'role'` ·
 *   `` `caretaker:<hash>` ``) — wherever the fold can say; absent otherwise, never guessed.
 */
/** The kind of a member's own address statement on the membership lane (`membership.address`, decision 2026-10-25). */
export const ADDRESS_KIND = 'address';

/**
 * A member's OWN address statements (`membership.address`): self-subject (the author is the row it speaks for), naming
 * one address and the link proof for it. Anything else is not one, and is not folded.
 */
export function addressStatementsOf(spineStatements = []) {
  return (Array.isArray(spineStatements) ? spineStatements : []).filter((st) => st?.kind === ADDRESS_KIND
    && typeof st.author === 'string' && st.author && st.author === st.subject
    && typeof st.payload?.address === 'string' && st.payload.address && typeof st.payload?.proof === 'string' && st.payload.proof);
}

/**
 * The address statements a member said on the lane that a TRAIL-ONLY read (a binding verifier's) may take as theirs.
 * That read has no spine to read them against, so each one is taken only on the member's WORD as it stands now: a
 * `memberProof` at the member's current person key (the same fold of `person-key` statements the roster runs, given the
 * same join pairs) that verifies for this address under that key. No person key known: none is taken. A word that does
 * not parse, an older version, another key's: refused. That is also what keeps out a device a re-key cut off: it
 * still holds the address being left, and the person key only up to the version it was cut off at, so whatever address
 * it says for itself carries an older word. The signing address is NOT judged: the re-key's own introduction is said
 * from the address it leaves (seen in the relay test of a missed announce), with the new key's word. A retired address named by the
 * statement stays out by the fold's deny-wins, as everywhere.
 *
 * @param {object[]} statements  the lane's landed bodies
 * @param {{ personKeyStatements?: object[], joinPairs?: object|null, circleId?: string|null }} [opts]
 * @returns {object[]}  the statements to take (each `addressStatementsOf`-shaped)
 */
export function wordedLaneAddresses(statements, { personKeyStatements = [], joinPairs = null, circleId = null } = {}) {
  const personKeys = foldPersonKeys(Array.isArray(personKeyStatements) ? personKeyStatements : [], joinPairs ?? {});
  return addressStatementsOf(statements).filter((st) => {
    const pk = personKeys.get(st.subject);
    const { address, memberProof } = st.payload;
    if (!pk || typeof memberProof !== 'string' || memberProofVersion(memberProof) !== pk.version) return false;
    return verifyMemberProof({ circleId: st.circleId ?? circleId, memberWebid: st.subject, circleAddress: address, memberProof }, pk);
  });
}

/**
 * EVERY ADDRESS THIS CIRCLE'S FOLD EVER BOUND, read off the fold's own inputs and its rows: a founder's, a joiner's (and
 * the admin's as the joiner recorded it), a member's own address statement, the address a join names, a retired one,
 * and every address on a row. A removed member's stays in it (their redemption is still in the trail), and so does an
 * address retired by a re-key or a revoke. What only an announcement brings is not bound until a join admits it. The
 * ask-back reads it (restoredCircleAskBack.js): an address in it is known, and a refusal of it is no newcomer's.
 * @returns {string[]}
 */
export function boundAddressesOf({ redemptions = [], founderWebids = [], founderFacts = {}, spineStatements = [], ceremonyRetirements = [], rows = [] } = {}) {
  const out = new Set();
  const add = (a) => { if (typeof a === 'string' && a) out.add(a); };
  for (const w of founderWebids ?? []) add(founderFacts?.[w]?.circleAddress);
  for (const it of redemptions ?? []) {
    const src = it?.source ?? {};
    if (src.redeemedBy && src.channel !== 'announce') { add(src.circleAddress); for (const x of src.circleAddresses ?? []) add(x?.address); }
    add(src.confirmedByCircleAddress); for (const x of src.confirmedByCircleAddresses ?? []) add(x?.address);
  }
  for (const st of addressStatementsOf(spineStatements)) add(st.payload.address);
  for (const st of [...(spineStatements ?? []), ...(ceremonyRetirements ?? [])]) {
    if (st?.kind === 'join') add(st.payload?.circleAddress);
    if (st?.kind === 'address-revoke') add(st.subject);
  }
  for (const r of rows ?? []) { add(r?.circleAddress); for (const x of r?.retiredAddresses ?? []) add(x?.address); }
  return [...out];
}

/**
 * EVERY link proof `deriveRoster` checks, read off the same inputs in the same way: a joiner's address (and the extra
 * proven ones on its row), the admin's as the joiner recorded it, a founder's from its creation statement. One list,
 * so the ahead pass below and the fold cannot disagree (a test pins it: after the pass the fold checks nothing again).
 * @returns {Array<{groupId: string, address: string, memberRef: string, proof: string}>}
 */
export function linkProofsOf({ redemptions = [], founderWebids = [], founderFacts = {}, spineStatements = [] } = {}) {
  const out = [];
  // the member each proof names is the row's own subject (link proof v2): the redeemer, the confirming admin, the founder
  const add = (groupId, address, proof, memberRef) => {
    if (typeof address === 'string' && address && typeof proof === 'string' && proof && typeof memberRef === 'string' && memberRef) out.push({ groupId, address, memberRef, proof });
  };
  for (const it of redemptions ?? []) {
    const src = (it && it.source) ?? {};
    if (src.redeemedBy) {
      add(src.groupId, src.circleAddress, src.circleAddressProof, src.redeemedBy);
      for (const p of Array.isArray(src.circleAddresses) ? src.circleAddresses : []) add(src.groupId, p?.address, p?.proof, src.redeemedBy);
    }
    if (src.confirmedBy && src.channel === 'peer') {
      add(src.groupId, src.confirmedByCircleAddress, src.confirmedByCircleAddressProof, src.confirmedBy);
      for (const p of Array.isArray(src.confirmedByCircleAddresses) ? src.confirmedByCircleAddresses : []) add(src.groupId, p?.address, p?.proof, src.confirmedBy);
    }
  }
  for (const w of founderWebids ?? []) {
    const fa = founderFacts?.[w];
    if (fa) add(fa.groupId, fa.circleAddress, fa.circleAddressProof, w);
  }
  // a member's own address statement on the lane (`membership.address`): the proof names the member who said it
  for (const st of addressStatementsOf(spineStatements)) add(st.circleId, st.payload.address, st.payload.proof, st.subject);
  return out;
}

/**
 * Check the roster's link proofs AHEAD of the fold, giving the thread back between checks (a check is ~60 ms on a
 * phone, and the fold is synchronous). The verdicts land in the process's signature memo, so the fold's own checks
 * are then answered from memory. A proof that fails here fails there too; nothing is decided here.
 */
export async function proveLinksAhead(args = {}) {
  const slice = createTimeSlice();
  for (const { groupId, address, memberRef, proof } of linkProofsOf(args)) {
    await slice();
    verifyCircleLink({ groupId, address, memberRef, proof });
  }
}

export function deriveRoster({
  redemptions = [],
  founderWebids = [],
  // founder → 'function', from its own verified creation statement; the fold carries it as the founder's kind
  founderKinds = {},
  // founder → { groupId, circleAddress?, circleAddressProof?, handle? } — what their own verified creation statement
  // says: the founder's instance of the member address statement (a founder never redeems, so no trail row carries
  // it), and the handle they go by there
  founderFacts = {},
  spineStatements = [],
  ceremonyRetirements = [],
  // `(address, cuts) → hash`: where a retired address stopped when several retirements say it differently, by its own chain
  // (the host's; the chain is not here). Without it the smallest hash: one answer in any order, not the earliest
  earliestCut = null,
  // what each member brought when they joined, for a read that folds no statements (the spineless one); else the fold's own
  joinPairs: givenPairs = null,
  // joins left out of `spineStatements` for their author's fork: they admit nobody, what the joiner brought stands
  unheardJoins = null,
  // After the fold, its full result — the host uses `folded.superseded` to compact the lane (L121). Optional.
  onFolded = null,
  // The membership-rider cutover switch: TRUE when the statements come from the RAIL's verified read
  // (bindings resolved against real per-circle keys) — the fold is then AUTHORITATIVE and the wall-clock
  // exit rule retires. FALSE (legacy store path / compositions where author==ref is the global-identity
  // convention) keeps the pre-rider semantics: the strengthen-only spine overlay.
  foldAuthoritative = false,
  // The circle's `group-rules` blob (latest, or null). Read for the rules gate on joins (below).
  rules = null,
  // task #80 — the circle's CURRENT rules version (see the caller). Only read to build the fold's
  // rules gate below; `null` (no rules item / legacy caller) leaves joins ungated.
  rulesVersion = null,
  // THE GOVERNED GATE (the circle's "who decides" at the receiver), built by the host from the circle's governance
  // lane: another person's removal or role change takes effect only where the circle's rule allowed it. Only on the
  // authoritative path; null leaves the fold as it was.
  governedGate = null,
  // MAY AN ANNOUNCED ADDRESS ADMIT ITS MEMBER? An `announce` row says where somebody can be reached, and any member may
  // pass one on. The roster (the caller passes false) lets it admit nobody: its facts wait on the trail until a folded
  // statement makes the person a member.
  announcedRowsAdmit = true,
  // THE TRAIL-ONLY READ (a binding verifier's: no statement is folded): webid → `[{address, proof?, memberProof?}]`, what
  // their landed join admitted, or a founder's landed creation says (with its proof and word: no row may carry it). Given,
  // an address only an announced row brings is listed when one of these names it or a word checked here stands by it,
  // so a key somebody made for a person before they joined signs nothing as them.
  trailAdmitted = null,
  // …and the person keys said since (root-revealed): with one, only its own word speaks for an address, as in the full read
  laterPersonKeys = [],
  circleId = null,   // the circle `trailAdmitted` was read in (its proofs name it)
  // the person whose device this is: their own announcement here holds their own place, on this device only, until the
  // circle's record arrives (a device just added has nothing else, and with no roster it would hold back the very
  // answer that brings it)
  selfRef = null,
} = {}) {
  /** webid → derived record, built FROM the trail. */
  const kindProven = new Set();   // the rows the fold proved a function profile: only they carry `provenKind`
  const roster = new Map();

  /** webid → their most recent `redeemedAt`, so an exit can be compared against their latest join. */
  const joinedAt = new Map();

  /**
   * webid → the SET of per-circle addresses this member has PROVEN (a second device, a restored
   * profile, a re-announce). The single `circleAddress` slot used to be the whole story, so a second
   * proven address was silently lost and the member became unreachable on it. The set is projected
   * onto the row as `circleAddresses` (primary first) below.
   *
   * DENY-BY-DEFAULT ENTRY GATE: an address joins the set ONLY when its proof verifies here
   * (`verifyCircleLink` — the same check the join and the announce path use before writing). The
   * PRIMARY `circleAddress` slot keeps its existing trust (proof-verified before it was ever
   * written to the trail), so a legacy proofless row folds exactly as before — but it cannot grow
   * the set beyond itself.
   */
  const provenAddresses = new Map();
  // webid → Map(address → proof): the proof that verified each proven address. Wherever the fold SETS a row's primary
  // (a said primary, the takeover after a retirement) the row's proof comes from here, or is left out: a proof on a row
  // stands for its check, so it is never one nobody checked, nor another address's (circleAddressKeys.js)
  const provenProofs = new Map();
  // webid → { handle?, displayName?, avatarRef? } — what a member SAID about themselves on the lane (`member-props`)
  let saidByWebid = Object.create(null);
  // what each member brought when they joined: the fold's answer (core rosterFold.js `joinPairs`)
  let joinPairs = givenPairs ?? Object.create(null);
  // webid → Map(address → EVERY word given for it, `memberProof` with the circle it was given in): what the fold reads,
  // once it knows the member's current person key, to keep an address only a word of that key vouches for (docs/
  // decisions.md 2026-12-14, a row shows what the current key vouched). All of them, not the highest: a word the fold
  // cannot verify must neither protect an address nor displace one that verifies.
  const vouches = new Map();
  const addVouch = (webid, circleId, address, memberProof) => {
    if (typeof webid !== 'string' || !webid || typeof address !== 'string' || !address) return;
    if (memberProofVersion(memberProof) == null) return;
    let m = vouches.get(webid);
    if (!m) vouches.set(webid, (m = new Map()));
    let list = m.get(address);
    if (!list) m.set(address, (list = []));
    if (!list.some((w) => w.memberProof === memberProof && w.circleId === circleId)) list.push({ memberProof, circleId });
  };
  const vouchesOn = (webid, circleId, primary, primaryProof, byAddress) => {
    if (typeof primaryProof === 'string') addVouch(webid, circleId, primary, primaryProof);
    if (byAddress && typeof byAddress === 'object' && !Array.isArray(byAddress)) {
      for (const [address, memberProof] of Object.entries(byAddress)) addVouch(webid, circleId, address, memberProof);
    }
  };
  const addProvenAddress = (webid, groupId, address, proof) => {
    if (typeof webid !== 'string' || !webid) return false;
    if (typeof address !== 'string' || !address) return false;
    // the proof must name THIS member (link proof v2): a copy of another member's proof is refused here
    if (!verifyCircleLink({ groupId, address, memberRef: webid, proof })) return false;   // unproven ⇒ refused, never stored
    let set = provenAddresses.get(webid);
    if (!set) provenAddresses.set(webid, (set = new Set()));
    set.add(address);
    let proofs = provenProofs.get(webid);
    if (!proofs) provenProofs.set(webid, (proofs = new Map()));
    if (!proofs.has(address)) proofs.set(address, proof);
    return true;
  };

  const upsert = (webid, role, trailFields = {}) => {
    if (typeof webid !== 'string' || !webid) return;
    const prev = roster.get(webid) ?? { webid };
    // Never downgrade an admin to a member (admin wins on any conflict).
    const nextRole = prev.role === 'admin' ? 'admin' : (role ?? prev.role ?? 'member');
    const merged = { ...prev, webid, role: nextRole };
    // Trail fields only fill an empty slot — the first non-null wins, so a later
    // intro row can't blank an earlier redeem's captured keys. Null/absent values
    // are NOT stored (so unknown keys stay absent, not null).
    for (const [k, v] of Object.entries(trailFields)) {
      if (v != null && merged[k] == null) merged[k] = v;
    }
    roster.set(webid, merged);
  };

  for (const it of redemptions ?? []) {
    const src = (it && it.source) ?? {};
    const {
      redeemedBy, confirmedBy, confirmedByCircleAddress, confirmedByCircleAddressProof,
      channel, role, signingPublicKey, sealingPublicKey, circleAddress, circleAddressProof,
      personaProperties,
    } = src;
    if (redeemedBy) {
      const at = typeof src.redeemedAt === 'number' ? src.redeemedAt : 0;
      if (at > (joinedAt.get(redeemedBy) ?? 0)) joinedAt.set(redeemedBy, at);
      upsert(redeemedBy, role ?? 'member', {
        pubKey:            signingPublicKey,
        sealingPublicKey,
        // The handle the person chose at join rides the redemption row as `peerDisplay` (self-asserted
        // display, the same trust class as their circleAddress — the writer's own comment says so). It
        // was written on every admin's row and never projected, so the admin's roster showed a raw
        // address for someone who had typed a name (W10, measured on a live circle 2026-08-29). The
        // MemberMap's display fields still win where present — `upsert` never overwrites a set field.
        handle:            typeof src.peerDisplay === 'string' && src.peerDisplay ? src.peerDisplay : undefined,
        circleAddress,
        // The proof that came with the address. Carried onto the row so a member can RELAY this
        // member's announcement to someone who was not present when it was proven — the receiver
        // re-verifies it themselves, so relaying grants the relayer no authority
        // (`circleAddressAnnouncement.js`). Absent on a pre-2026-08-02 trail: the row is unchanged.
        circleAddressProof,
        // …and the member's own key over that address (`memberProof`), kept by the writer when it verified, or as a WAITING
        // word: the member's own announcement one key version ahead, kept until that key folds (circleAddressAnnounce.js).
        // Either way the fold checks it at read, against the member's current key (below), and a re-tell carries it
        memberProof: typeof src.memberProof === 'string' && src.memberProof ? src.memberProof : undefined,
        personaProperties: (personaProperties && typeof personaProperties === 'object'
          && Object.keys(personaProperties).length) ? personaProperties : undefined,
      });
      // The member's address SET — every {address, proof} pair this row carries, each admitted only
      // when its proof verifies. A row holds extra pairs under `circleAddresses` when a later proven
      // address was recorded WITHOUT evicting the earlier one (`recordCircleAddress`); a second
      // redemption row with a different address feeds the same set.
      addProvenAddress(redeemedBy, src.groupId, circleAddress, circleAddressProof);
      for (const p of Array.isArray(src.circleAddresses) ? src.circleAddresses : []) {
        addProvenAddress(redeemedBy, src.groupId, p?.address, p?.proof);
      }
      vouchesOn(redeemedBy, src.groupId, circleAddress, src.memberProof, src.memberProofs);
    }
    // The admin's address as recorded on the joiner side (peer-bridge only).
    if (confirmedBy && channel === 'peer') {
      upsert(confirmedBy, 'admin', {
        // …and the admin's display, which rides BACK on the redeem reply exactly as their per-circle
        // address does — so the joiner's roster names the person who let them in, instead of showing
        // their key (the other half of W10).
        handle:             typeof src.confirmedByDisplay === 'string' && src.confirmedByDisplay ? src.confirmedByDisplay : undefined,
        // The admin's PER-CIRCLE address, returned on the redeem response and proof-verified before it
        // was written (`recordRemoteRedemption`). This row is the joiner's ONLY view of the admin, so
        // without it every send to them falls through to the global signing key — refused outright when
        // the per-user address fallback is off. Absent on a pre-2026-07-30 trail: the row is unchanged.
        circleAddress:      confirmedByCircleAddress,
        circleAddressProof: confirmedByCircleAddressProof,
        // …and the admin's SIGNING key, which is `confirmedBy` itself: a basis circle binds
        // webid === the member's chat signing address (the same identity the redeem response was
        // authenticated under, and the same fact the address ladder's webid rung already relies on).
        // Named here because the pair {pubKey, circleAddress} is what `bindCircleAddressKeys` needs to
        // make the per-circle address sealable — a row with only the address is silently skipped.
        pubKey: confirmedBy,
      });
      // The admin's address set, same gate: primary pair + any extra proven pairs on the row.
      addProvenAddress(confirmedBy, src.groupId, confirmedByCircleAddress, confirmedByCircleAddressProof);
      for (const p of Array.isArray(src.confirmedByCircleAddresses) ? src.confirmedByCircleAddresses : []) {
        addProvenAddress(confirmedBy, src.groupId, p?.address, p?.proof);
      }
      vouchesOn(confirmedBy, src.groupId, null, null, src.confirmedByMemberProofs);
    }
  }

  // Founder(s) — the circle creator + any admin-role member; never redeem.
  for (const w of founderWebids ?? []) {
    // the founder's per-circle address, from their creation statement, through the same proof gate a joiner's passes
    const fa = founderFacts?.[w];
    const proven = !!fa?.circleAddress && verifyCircleLink({ groupId: fa.groupId, address: fa.circleAddress, memberRef: w, proof: fa.circleAddressProof });
    upsert(w, 'admin', {
      ...(proven ? { circleAddress: fa.circleAddress, circleAddressProof: fa.circleAddressProof } : {}),
      ...(typeof fa?.handle === 'string' && fa.handle ? { handle: fa.handle } : {}),
    });
    if (proven) addProvenAddress(w, fa.groupId, fa.circleAddress, fa.circleAddressProof);
    if (proven) addVouch(w, fa.groupId, fa.circleAddress, fa.memberProof);
  }
  for (const [w, list] of trailAdmitted ?? []) {
    for (const a of list) if (a.proof && addProvenAddress(w, circleId, a.address, a.proof)) addVouch(w, circleId, a.address, a.memberProof);
  }

  // who is here on an announced address alone: no admission row, no founding. Dropped from the head the fold starts on
  const announcedOnly = new Map();
  // webid → the addresses only an announced row gives them: each has to be shown to be theirs (`unshown`, below), since
  // whoever announced it may have made the address themselves
  const announcedAddresses = new Map();
  // webid → the address their latest join that took effect admitted, checked and signed by the admin who let them in
  const admittedAddress = new Map();
  if (!announcedRowsAdmit || trailAdmitted) {
    const otherwise = new Set([...(founderWebids ?? []), ...(selfRef ? [selfRef] : [])]);
    const elsewhere = new Set();
    const note = (webid, address) => { if (typeof address === 'string' && address) elsewhere.add(`${webid}\n${address}`); };
    for (const w of founderWebids ?? []) note(w, founderFacts?.[w]?.circleAddress);
    const announced = [];
    for (const it of redemptions ?? []) {
      const src = it?.source ?? {};
      const extra = (xs) => (Array.isArray(xs) ? xs.map((x) => x?.address) : []);
      if (src.redeemedBy && (src.channel !== 'announce' || src.redeemedBy === selfRef)) {
        otherwise.add(src.redeemedBy);
        for (const a of [src.circleAddress, ...extra(src.circleAddresses)]) note(src.redeemedBy, a);
      } else if (src.redeemedBy) for (const a of [src.circleAddress, ...extra(src.circleAddresses)]) if (a) announced.push([src.redeemedBy, a]);
      if (src.confirmedBy && src.channel === 'peer') {
        otherwise.add(src.confirmedBy);
        for (const a of [src.confirmedByCircleAddress, ...extra(src.confirmedByCircleAddresses)]) note(src.confirmedBy, a);
      }
    }
    for (const [webid, a] of announced) {
      if (elsewhere.has(`${webid}\n${a}`)) continue;
      if (!announcedAddresses.has(webid)) announcedAddresses.set(webid, new Set());
      announcedAddresses.get(webid).add(a);
    }
    if (!announcedRowsAdmit) for (const [webid, rec] of [...roster]) if (!otherwise.has(webid)) { announcedOnly.set(webid, rec); roster.delete(webid); }
  }

  // With verified spine statements present the causal fold below is AUTHORITATIVE; a leave and a removal are
  // statements it folds (deny-wins), the only record of either.
  const authoritative = foldAuthoritative && Array.isArray(spineStatements) && spineStatements.length > 0;

  // ── The CAUSAL FOLD is AUTHORITATIVE (the membership rider cutover) ──────────────────────────────────
  // No data migration (the record decision for membership): the trail-derived roster above is the
  // materialised HEAD; the signed statements are the chained transitions — `head + fold(deltas)` IS the
  // membership. Same statements → same roster on every device (deps-chain order, no wall-clock, no
  // arrival-order dependence). The statements handed here are VERIFIED with their key↔ref bindings RESOLVED
  // (the rail's read, or the legacy store path's resolver) — the earlier strengthen-only interim existed
  // because the signer wasn't settled; it is (circle-scoped signing + verified bindings), so the fold now
  // ADMITS as well as removes: a causally-later re-join re-admits; a folded-in member the trail doesn't
  // know yet gets a minimal row (their trail row backfills display fields when it arrives).
  if (Array.isArray(spineStatements) && spineStatements.length > 0) {
    const seedMembers = [...roster.keys()];
    const seedAdmins  = [...roster.values()].filter((r) => r.role === 'admin').map((r) => r.webid);
    // RULES-GATED JOINS (the rules-acceptance decision, 2026-08-20) — only on the AUTHORITATIVE path
    // (the rail's verified statements are where the fold ADMITS; the legacy overlay never admits, so it
    // has nothing to gate). A circle with HUMAN rules requires a join statement to carry an accepted
    // version; the valid set is {1..current} because versions are monotonic integers — acceptance of a
    // then-current version stays valid forever (a rules change makes it STALE, visibly, never a
    // removal). The trail (redemption rows) still SEEDS the roster and seed members are not gated —
    // that half is closed at the ADMITTING device instead: the membership writers refuse a redeem
    // without acceptance (`rules-acceptance-required`) before any trail row exists, so nothing
    // acceptance-less reaches the seed. Two layers, reviewed and kept.
    let rulesGate = null;
    let rulesTop = null;
    if (foldAuthoritative && hasHumanRules(rules)) {
      const current = Number.parseInt(rulesVersion ?? rules.version ?? 1, 10);
      const top = Number.isFinite(current) && current >= 1 ? current : 1;
      rulesTop = String(top);
      const versions = [];
      for (let v = 1; v <= top; v++) versions.push(String(v));
      rulesGate = { versions };
    }
    const folded = foldRoster(spineStatements, {
      founders: founderWebids ?? [],
      founderKinds: founderKinds ?? {},
      seed: { members: seedMembers, admins: seedAdmins },
      ...(rulesGate ? { rulesGate } : {}),
      ...(foldAuthoritative && typeof governedGate === 'function' ? { governedGate } : {}),
      ...(unheardJoins?.length ? { unheardJoins } : {}),
    });
    saidByWebid = folded.props ?? Object.create(null);
    joinPairs = folded.joinPairs ?? joinPairs;
    for (const st of spineStatements) {
      if (st?.kind === 'join' && folded.lastJoinBy?.[st.subject] === st.hash && typeof st.payload?.circleAddress === 'string') admittedAddress.set(st.subject, st.payload.circleAddress);
    }
    if (typeof onFolded === 'function') { try { onFolded(folded); } catch { /* the host's reaction never breaks a read */ } }
    const inMembers = new Set(folded.members);
    const inAdmins  = new Set(folded.admins);
    if (authoritative) {
      for (const webid of inMembers) {
        // folded in: with the facts an announced address already brought, or ahead of any trail row
        if (!roster.has(webid) && announcedOnly.has(webid)) roster.set(webid, announcedOnly.get(webid));
        else if (!roster.has(webid)) upsert(webid, 'member', {});
      }
      for (const webid of [...roster.keys()]) {
        if (!inMembers.has(webid)) roster.delete(webid);          // folded out (deny-wins)
        // THE FOLD'S ANSWER WINS, IN BOTH DIRECTIONS. This used to keep the trail-derived role when
        // the fold said "not an admin" — `… : roster.get(webid).role` — which combined with the
        // upsert's never-downgrade rule to make the projection admin-STICKY: a demotion folded
        // correctly on every device and then could not be seen, because the row it had to change was
        // pinned. A promotion is not more true than a demotion; on the authoritative path the fold
        // is the head, and the head is what a row states.
        else roster.get(webid).role = inAdmins.has(webid) ? 'admin' : 'member';
      }
    } else {
      // Legacy strengthen-only overlay: the spine may drop a member or promote to admin, never admit.
      for (const webid of [...roster.keys()]) {
        if (!inMembers.has(webid)) roster.delete(webid);
        else if (inAdmins.has(webid)) roster.get(webid).role = 'admin';
      }
    }
    // The handle a person chose at join rides the signed join as well as the redemption row — and only the
    // admitting device holds the row. Fills an empty slot only: a trail row's handle, or the handle the
    // MemberMap holds now (a rename, merged below), still wins.
    for (const webid of roster.keys()) {
      const h = folded.handles?.[webid];
      if (typeof h === 'string' && h) upsert(webid, undefined, { handle: h });
    }
    // A PROVEN function profile is the fold's answer only: proven by the statement that admitted it (an
    // admin-signed join for a bot invite) or by the founder's own creation — never by what a row says. It is its own
    // field, `provenKind`, beside the member's self-said `kind` (member-props: it paints a bot and quiets a person's
    // assistant, and authorises nothing). Readers that need an authority (the vouchers for door people) read this one.
    for (const webid of roster.keys()) if (folded.kinds?.[webid] === 'function') kindProven.add(webid);
    // ── HOW EACH ADMIN CAME TO BE ONE ─────────────────────────────────────────────────────────────
    // The fold names it (`adminProvenance`): they made the circle, an admin promoted them, or the
    // circle was left without an admin and the fold handed it over. All three used to render as the
    // same word, and the third — the one nobody chose — is the one a member most needs told. Riding
    // the roster row puts it on `listGroupMembers`, which is what the member lists read.
    //
    // Two deliberate silences, both "absent beats guessed":
    //   · Only a row the FOLD itself calls an admin gets one. The strengthen-only legacy overlay can
    //     raise a trail row to admin without the fold having said why, and such a row keeps nothing.
    //   · The fold reports a SEED admin as a founder — its seed IS the cutover roster. Here the seed
    //     is the trail head, where whoever admitted someone is an admin whether they founded the
    //     circle or were promoted into it. So `'founder'` is carried only for a DERIVED founder
    //     (`founderWebids`, from the admission structure + the creation statement); a seeded admin
    //     the trail cannot explain says nothing rather than claiming foundership.
    const derivedFounders = new Set(founderWebids ?? []);
    for (const [webid, via] of Object.entries(folded.adminProvenance ?? {})) {
      const rec = roster.get(webid);
      if (!rec || rec.role !== 'admin' || !inAdmins.has(webid)) continue;
      if (via === 'founder' && !derivedFounders.has(webid)) continue;
      rec.adminVia = via;
      // …and whether a caretaker has SIGNED for the appointment nobody made. "The log says you run
      // this circle" and "you know you run this circle" are different facts, and only the second is
      // any use to the people relying on it. Stamped only when the signature names THIS appointment,
      // so a signature for an older handover cannot vouch for the current one.
      if (via.startsWith('caretaker:')
        && folded.caretakerAcknowledged?.[webid] === via.slice('caretaker:'.length)) {
        rec.adminViaAcknowledged = true;
      }
    }

    // Rules acceptance: the fold projects each member's latest accepted rules version (from the
    // signed join, superseded by rules-accept statements). Riding the roster row puts it on
    // `listGroupMembers`, which is what the member card reads — "accepted v1, current v2" is this field
    // against the circle's CURRENT version, stamped alongside it so the display state is computable
    // from the row alone. Visibility only; the GATE is the fold's `rulesGate` option above.
    for (const [webid, v] of Object.entries(folded.rulesAccepted ?? {})) {
      if (roster.has(webid)) roster.get(webid).rulesAccepted = v;
    }
    if (rulesTop != null) {
      for (const rec of roster.values()) rec.rulesCurrentVersion = rulesTop;
    }
  }

  // ── A MEMBER'S OWN ADDRESS, SAID ON THE LANE (`membership.address`, decision 2026-10-25) ──────────────────────────
  // How an address enters a row through the member's signed statement rather than an announce patching the trail: a
  // re-key says the address it moves to here before it retires the old one, so a member that missed the live announce
  // (away, or its door not ready) still learns it from the lane's catch-up. Self-subject, and the address enters only
  // when its proof verifies (the same gate as every other address); a statement for a row that is not on the roster adds
  // no row. `primary` moves the primary slot: the last such statement in the fold's order wins. The retirements below
  // apply after this, deny-wins: a retired address never comes back through it. A primary statement counts only on its
  // OWN proof verifying (an address already proven another way does not lend it that), and the row's proof is that one.
  const saidPrimary = new Map();   // webid → { address, proof } its latest primary statement names, its own proof verified
  // webid → [{ from, to }]: an address (`authorKey`, the key that signed) handed the member's place over to the next. Only
  // `from` can say it, so whoever holds an old address can never say that a newer one was left (keyAudienceCheck.js)
  const handedOver = new Map();
  const laneSaid = new Map();   // webid → Set of the addresses the member's own lane statements gave the row
  for (const st of addressStatementsOf(spineStatements)) {
    if (!roster.has(st.subject)) continue;
    const ownProofVerifies = addProvenAddress(st.subject, st.circleId, st.payload.address, st.payload.proof);
    if (ownProofVerifies) announcedAddresses.get(st.subject)?.delete(st.payload.address);   // the member said it themselves
    if (ownProofVerifies) laneSaid.set(st.subject, (laneSaid.get(st.subject) ?? new Set()).add(st.payload.address));
    if (ownProofVerifies && st.payload.primary === true) {
      saidPrimary.set(st.subject, { address: st.payload.address, proof: st.payload.proof });
      if (typeof st.authorKey === 'string' && st.authorKey && st.authorKey !== st.payload.address) handedOver.set(st.subject, [...(handedOver.get(st.subject) ?? []), { from: st.authorKey, to: st.payload.address }]);
    }
  }

  // ── ADDRESS REVOCATION (device revocation — the eviction machinery pointed inward) ────────────────
  // `address-revoke` statements arrive in the same verified spine feed (author already resolved to
  // the member ref). SELF-SUBJECT BY CONSTRUCTION: a member's revocations are keyed by the AUTHOR
  // and applied only to the author's own row below — a statement naming another member's address
  // lands in the author's own bucket and touches nothing. DENY-WINS: once revoked, an address never
  // projects again, whatever announces before or after (the statements live on the compaction-exempt
  // membership lane, so every future fold sees them).
  // Each retired address keeps the POSITION of its revocation on this device's log (`atSeq`, stamped by
  // the reading device, never by a writer): the binding verifiers let statements that landed here before
  // that position keep binding to the retired address — revocation cuts the future, not the past. A
  // revocation whose position is unknown (the legacy store path) retires everything (deny-favouring).
  const revokedAddresses = new Map();   // webid → Map<address, atSeq|null> (their OWN revoked device addresses)
  const revokedUpTo = new Map();        // webid → Map<address, Set<hash>> (where a retired address stopped, when said)
  // webid → the highest PERSON-KEY VERSION a retirement of theirs names (`payload.keyVersion`, covered by the root's reveal:
  // the version its ceremony ended at). From its fold no word below it counts on their row (below)
  const keyVersionFloor = new Map();
  {
    for (const s of [...(Array.isArray(spineStatements) ? spineStatements : []), ...(Array.isArray(ceremonyRetirements) ? ceremonyRetirements : [])]) {
      if (s?.kind !== 'address-revoke') continue;
      if (typeof s.author !== 'string' || !s.author) continue;
      if (typeof s.subject !== 'string' || !s.subject) continue;
      let map = revokedAddresses.get(s.author);
      if (!map) revokedAddresses.set(s.author, (map = new Map()));
      const at = Number.isFinite(s.atSeq) ? s.atSeq : null;
      const prev = map.get(s.subject);
      // the EARLIEST revocation position wins (a second revoke of the same address changes nothing)
      map.set(s.subject, prev === undefined ? at : (prev === null || at === null ? null : Math.min(prev, at)));
      // WHERE THE ADDRESS STOPPED, when the retirement names it (a re-key): the hash of its last statement in its own
      // author chain, covered by the root's reveal — the cut the binding verifiers use instead of the local position
      if (Number.isInteger(s.payload?.keyVersion) && s.payload.keyVersion > (keyVersionFloor.get(s.author) ?? 0)) keyVersionFloor.set(s.author, s.payload.keyVersion);
      if (typeof s.payload?.upTo === 'string' && s.payload.upTo) {
        let cuts = revokedUpTo.get(s.author);
        if (!cuts) revokedUpTo.set(s.author, (cuts = new Map()));
        cuts.set(s.subject, (cuts.get(s.subject) ?? new Set()).add(s.payload.upTo));
      }
    }
  }

  // ── THE PERSON KEY (the rotating person-level signing key, per member) ─────────────────────────────
  // `person-key` statements arrive in the same verified spine feed (bound by root reveal at the rail, so
  // what reaches here is the person's own ceremony announcement). The fold is core's — self-subject, the
  // highest version is current, ties resolved identically on every replica — and lands on the row as
  // `personKey: { version, pubKey }`. Absent until the person's first announcement in this circle.
  const keyStatements = [...(Array.isArray(spineStatements) ? spineStatements : []), ...laterPersonKeys];
  const personKeys = foldPersonKeys(keyStatements, joinPairs);
  // …and the word the rotation says for the address its member answers on (`payload.vouches`, signed by the key it
  // announces), so a member who folds the version holds the word in the same fold: ONLY from the statement that IS the
  // member's current key (its version, key and hash), never from another one, whatever it claims
  for (const st of keyStatements) {
    if (!isSelfPersonKeyStatement(st) || !Array.isArray(st.payload?.vouches)) continue;
    const cur = personKeys.get(st.subject);
    if (!cur || st.payload.version !== cur.version || st.payload.pubKey !== cur.pubKey) continue;
    if (cur.hash != null && st.hash !== cur.hash) continue;
    for (const v of st.payload.vouches) addVouch(st.subject, st.circleId ?? null, v?.address, v?.memberProof);
  }
  // …and the word a member says WITH an address on the lane (a re-key's introduction): the group key may go to that address
  // before the person's own device rotates. Only a word that verifies under the current key: whoever holds an address that
  // was left can say the next one again with a bad word, and an address whose every word fails would leave the row.
  for (const st of addressStatementsOf(spineStatements)) {
    const pk = personKeys.get(st.subject);
    const { address, memberProof } = st.payload;
    if (!pk || typeof memberProof !== 'string' || memberProofVersion(memberProof) !== pk.version) continue;
    if (verifyMemberProof({ circleId: st.circleId ?? null, memberWebid: st.subject, circleAddress: address, memberProof }, pk)) addVouch(st.subject, st.circleId ?? null, address, memberProof);
  }

  // Every row is what the circle's own record says: the trail, the spine, and what the member SAID about themselves.
  // No display cache is joined in: a name in this device's contact book is a label in the book, never a roster fact.
  const out = [];
  for (const rec of roster.values()) {
    // The trail carries the handle a person chose AT JOIN (`peerDisplay`); what the member SAID about themselves on
    // the lane (`member-props`) supersedes it — the one road for a name change is the member's own signed statement,
    // folded on every device.
    const said = saidByWebid[rec.webid] ?? {};
    const merged = {
      ...rec,
      // THE CEREMONY COMMITMENT (core ceremonyCommitment.js): whose phrase may speak for this member, from their join
      ...(joinPairs[rec.webid] ? { ceremonyCommitment: joinPairs[rec.webid].commitment } : {}),
      // …made from the creation's nonce when this member FOUNDED the circle (core foundingId.js): a reveal is checked with
      // it, and with the first person key it says the facts the circle's id is made from (a founder restored alone says
      // the same creation again from them; the recovery file carries this row)
      ...(typeof joinPairs[rec.webid]?.nonce === 'string' ? { ceremonyNonce: joinPairs[rec.webid].nonce, foundingPersonKey: joinPairs[rec.webid].personKey } : {}),
      ...(typeof said.handle === 'string' && said.handle ? { handle: said.handle } : {}),
      ...(typeof said.displayName === 'string' && said.displayName ? { displayName: said.displayName } : {}),
      ...(typeof said.avatarRef === 'string' && said.avatarRef ? { avatarRef: said.avatarRef } : {}),
      // what kind of member this is, as it says itself (`function`: a household bot)
      ...(typeof said.kind === 'string' && said.kind ? { kind: said.kind } : {}),
      // the persona properties the member released to THIS circle, said on the lane (step two, 2026-09-22): the map
      // replaces the cached/join-time one whole — a key withdrawn from the release is gone from the row
      ...(said.personaProperties && typeof said.personaProperties === 'object' ? { personaProperties: { ...said.personaProperties } } : {}),
      // …and WHICH of them the lane holds, verbatim: the emitter's diff gate compares against this, never against
      // the merged row (the local cache has the new name before any statement exists — measured 2026-09-21).
      ...(Object.keys(said).length ? { said: { ...said } } : {}),
    };
    // `circleAddresses` — the member's full proven address SET, primary first. `circleAddress`
    // stays the primary slot (every existing consumer keeps working); the set is what sender
    // authorization accepts and what delivery tries in order. The primary leads even when it has
    // no in-fold-verifiable proof (the legacy row), because its trust was established at write.
    if (saidPrimary.has(rec.webid)) {
      merged.circleAddress = saidPrimary.get(rec.webid).address;
      merged.circleAddressProof = saidPrimary.get(rec.webid).proof;
    }
    const primary = (typeof merged.circleAddress === 'string' && merged.circleAddress)
      ? merged.circleAddress : null;
    const proven = provenAddresses.get(rec.webid);
    let addressSet = primary ? [primary] : [];
    if (proven) for (const a of proven) { if (a !== primary) addressSet.push(a); }
    // Revocation applies FIRST (before the cap): a revoked device's slot frees up, and — the loss
    // takeover — a revoked PRIMARY hands the slot to the first surviving proven address, so the
    // member stays reachable on the devices they still hold.
    const revoked = revokedAddresses.get(rec.webid);
    if (revoked?.size) {
      const cuts = revokedUpTo.get(rec.webid);
      // ONE CUT FROM ALL THAT WERE SAID, whatever their order: two members who heard them differently hold one roster
      const cutOf = (a) => { const said = [...cuts.get(a)].sort(); return said.length > 1 && typeof earliestCut === 'function' ? (earliestCut(a, said) ?? said[0]) : said[0]; };
      // `held`: THIS MEMBER'S ROW HELD THE ADDRESS, as the fold itself can tell: it stood in the row's own set (proven
      // with a link that names the member, or its primary), or it signed the statement that handed the member's place
      // over. A retirement can name any address; the sender check refuses an address as retired only when it was the
      // author's own (circleSenderAuthorization.js), so that nobody retires a newcomer's address for them.
      const own = new Set([...addressSet, ...(handedOver.get(rec.webid) ?? []).flatMap((h) => [h.from, h.to])]);
      const retiredOf = (a) => ({ address: a, atSeq: revoked.get(a), ...(cuts?.has(a) ? { upTo: cutOf(a) } : {}), ...(own.has(a) ? { held: true } : {}) });
      const retired = addressSet.filter((a) => revoked.has(a)).map(retiredOf);
      addressSet = addressSet.filter((a) => !revoked.has(a));
      if (primary && revoked.has(primary)) {
        if (!retired.some((r) => r.address === primary)) retired.push(retiredOf(primary));
        if (addressSet.length) {
          merged.circleAddress = addressSet[0];
          const p = provenProofs.get(rec.webid)?.get(addressSet[0]);
          if (p) merged.circleAddressProof = p; else delete merged.circleAddressProof;
        } else { delete merged.circleAddress; delete merged.circleAddressProof; }
      }
      // …and every other address of theirs that a revocation names, though the row no longer lists it (a re-key's trail
      // row moved to the new address): what it signed before it stopped still binds through this entry
      for (const a of revoked.keys()) if (!retired.some((r) => r.address === a)) retired.push(retiredOf(a));
      if (retired.length) merged.retiredAddresses = retired;
    }
    // WHAT THE CURRENT PERSON KEY DID NOT VOUCH FOR IS GONE (part 3 of the authority proposal): every device of the
    // person held the older keys, a lost one too, so an address that has words stays only when one of them is AT the
    // member's current version and verifies under that key. A word that does not verify counts for nothing either
    // way. An address that came by a path carrying no word at all (a creation written without one, the admin's
    // address on a join reply) is judged by that path, as before. The rotation says the standing address again
    // (realAgent `rotatePersonKey`).
    const pk = personKeys.get(rec.webid);
    const words = vouches.get(rec.webid);
    // A RETIREMENT NAMED A VERSION ABOVE THE ONE THIS ROW SHOWS: its ceremony rotated the person key past every device it
    // retired, and the rotation has not folded here. Until it does, no word counts: each one is by a key a lost device holds.
    const floor = keyVersionFloor.get(rec.webid) ?? 0;
    const belowFloor = !!pk && floor > pk.version;
    // …and an address only an announcement gave them has to be shown to be theirs: by such a word, or, until their
    // person key changes, by the join that let them in
    const announcedHere = announcedAddresses.get(rec.webid);
    const unshown = (a) => announcedHere?.has(a) === true
      && !(admittedAddress.get(rec.webid) === a && !!pk && pk.hash === joinPairs[rec.webid]?.hash)
      && !(trailAdmitted && !pk && (words?.get(a)?.length || trailAdmitted.get(rec.webid)?.some((x) => x.address === a)));
    if ((pk && words?.size) || announcedHere?.size || (floor > 0 && laneSaid.get(rec.webid)?.size)) {
      const stale = (a) => {
        const list = words?.get(a);
        // once a retirement of theirs named a version, an address the member's OWN LANE gave the row stands only on a word
        // at the current version (kept only when it verifies, above): what the lane says carries one whenever the device
        // holds a person key, and a word of the old version or none is what a lost device says, before the retirement too
        if (floor > 0 && !list?.length && laneSaid.get(rec.webid)?.has(a)) return true;
        if (!pk || !list?.length) return unshown(a);
        if (belowFloor) return true;
        return !list.some((w) => memberProofVersion(w.memberProof) === pk.version
          && verifyMemberProof({ circleId: w.circleId, memberWebid: rec.webid, circleAddress: a, memberProof: w.memberProof }, pk));
      };
      const kept = addressSet.filter((a) => !stale(a));
      if (kept.length !== addressSet.length) {
        addressSet = kept;
        if (primary && stale(primary)) {
          if (addressSet.length) {
            merged.circleAddress = addressSet[0];
            const p = provenProofs.get(rec.webid)?.get(addressSet[0]);
            if (p) merged.circleAddressProof = p; else delete merged.circleAddressProof;
          } else { delete merged.circleAddress; delete merged.circleAddressProof; delete merged.memberProof; }
        }
      }
    }
    if (addressSet.length) merged.circleAddresses = addressSet;
    else delete merged.circleAddresses;
    // WHAT THE SEALED CIRCLE'S KEY FOLLOWS (keyAudienceCheck.js). `vouchedAddresses`: the current addresses a word of the
    // current person key stands for (one that came without a word is not among them). `droppedAddresses`: those with
    // words of which none does. Apart from `retiredAddresses`: no signed cut, so nothing signed by one binds through it.
    if (pk && words?.size) {
      const standing = (a, list) => (belowFloor ? null : list?.find((w) => memberProofVersion(w.memberProof) === pk.version
        && verifyMemberProof({ circleId: w.circleId, memberWebid: rec.webid, circleAddress: a, memberProof: w.memberProof }, pk)) ?? null);
      const stands = ([a, list]) => !!standing(a, list);
      // the row shows the word that stands for its primary address, whichever path brought it: whoever hands the address on
      // (the admin to a newcomer, any member to one who misses it) sends this word, and the receiver takes none without it
      const shown = standing(merged.circleAddress, words.get(merged.circleAddress));
      if (shown) merged.memberProof = shown.memberProof;
      const byWord = new Set([...words].filter(stands).map(([a]) => a));
      const vouched = addressSet.filter((a) => byWord.has(a));
      const dropped = [...words.keys()].filter((a) => !byWord.has(a) && !addressSet.includes(a) && !revoked?.has(a));
      if (vouched.length) merged.vouchedAddresses = vouched;
      if (dropped.length) merged.droppedAddresses = dropped;
    }
    if (pk) merged.personKey = { version: pk.version, pubKey: pk.pubKey };
    if (floor > 0) merged.personKeyFloor = floor;
    if (handedOver.has(rec.webid)) merged.movedAddresses = handedOver.get(rec.webid);
    out.push(merged);
  }
  for (const r of out) {
    if (!r) continue;
    // The 'bot' label is the admitting admin's declaration (only persons vote rests on it): a proven function profile
    // reads as one from its join — not once its own word (member-props) reaches this device — and its own word cannot
    // un-bot it; a member's self-said 'function', unproven, labels nobody.
    if (kindProven.has(r.webid)) {
      r.provenKind = 'function';
      r.kind = 'function';
    } else {
      delete r.provenKind;
      if (r.kind === 'function') delete r.kind;
    }
  }
  return out;
}

export default deriveRoster;
