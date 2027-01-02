/**
 * membershipRail — membership statements ride THE RAIL (the membership rider, decision A).
 *
 * The membership writers (`@onderling/circles`: redeem → join, leaveGroup → leave, removeMember → evict)
 * already emit signed spine statements; this moves their destination from pinboard's unsynced store to the
 * DEVICE LOG's membership lane — reusing everything the governance rider proved: the declared-kind gate,
 * verify-on-ingest (signature + key↔ref binding — the receiver-enforced eviction guard), the live fan, and
 * the pull-all catch-up. `deriveRoster` folds the rail's VERIFIED bodies (author resolved to ref) as the
 * AUTHORITATIVE membership — the wall-clock exit path retires with this rider.
 */
import { selfRefIn } from './selfRef.js';
import { inAuthorChainUpTo, earliestCut, walkToCut, CUT_WALK } from './authorChainCut.js';
import { contentCutOn } from './retiredContentCut.js';
import { CHAT_LANE } from './chatManifest.js';
import { membershipGrounds, verifyCeremonyReveal, isCeremonyKind, ceremonyRevealFacts, PERSON_KEY_KIND } from '@onderling/core';
import { creationBindsItself } from './creationProof.js';
import { makeCircleEntryRail } from './circleEntryRail.js';
import { entryKindRegistryFromManifests, param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';
import { membershipManifest, MEMBERSHIP_LANE } from './membershipManifest.js';
import { GOVERNANCE_LANE } from './governanceManifest.js';
import { ITEMS_LANE } from './itemsManifest.js';
import { NOT_TAKEN } from '../core/handlers/peerRouter.js';   // a verdict the receive record reads: not taken, so a repeat is handed on again

/** The statement kinds the membership lane carries — DERIVED from the manifest's declared appends. */
export const MEMBERSHIP_RAIL_KINDS = entryKindRegistryFromManifests(membershipManifest).kindsFor(MEMBERSHIP_LANE);

/**
 * COMPACTION OF SUPERSEDED MEMBER PROPERTIES IS ON AGAIN (format v2, docs/decisions.md). It was paused on 2026-11-12:
 * a tombstone then had no signature, so a member who joined later could not accept it, lacked that parent and could
 * fold a different roster (`test/v2/lateJoinerFoldOrder.test.js`). In format v2 the tombstone keeps the signed header
 * (the payload goes, its digest stays), so it proves itself, a catch-up serves it, and the late joiner keeps the edge
 * and folds the same roster (`test/v2/tombstoneProvesItself.test.js`).
 */
export const COMPACT_SUPERSEDED_PROPS = true;

/** The wire subtypes for the membership lane's fan + catch-up (the governance pair's sibling). */
export const MEMBERSHIP_BROADCAST = 'circle-membership-broadcast';
export const MEMBERSHIP_CATCHUP_SUBTYPES = Object.freeze({
  request: 'circle-membership-catchup-request',
  batch:   'circle-membership-catchup-batch',
});

/** The default key↔ref binding source: the roster's proof-checked circleAddress rows (shared with governance). */

/**
 * THIS DEVICE'S SELVES, each a persona runtime (the default and every persona it runs): their member refs (`refs`), and
 * in one circle, each one's own key there with its ref (`keysIn`). A leave takes the circle off the persona that was in
 * it, so afterwards the circle's self here is the default; these let the device still know a statement it signed there
 * as a persona (its own leave), and ask every self whether it left a circle. Owning a key grants nothing: the fold and
 * the rail still decide what the statement means.
 * @param {{ runtimes: () => Iterable<object>, refOf: (rt: object) => string|null }} a
 */
export function deviceSelves({ runtimes, refOf }) {
  const all = () => [...(runtimes?.() ?? [])];
  return {
    refs: () => all().map((rt) => refOf(rt)).filter((r) => typeof r === 'string' && r),
    keysIn: async (circleId) => {
      const out = [];
      for (const rt of all()) {
        const ref = refOf(rt);
        let pubKey = null;
        try { pubKey = (await rt?.circleIdentityFor?.(circleId))?.pubKey ?? null; } catch { pubKey = null; }
        if (typeof ref === 'string' && ref && typeof pubKey === 'string' && pubKey) out.push({ pubKey, ref });
      }
      return out;
    },
  };
}

/**
 * Does `author` bind to this roster row for a statement at log position `atSeq`? Live addresses always;
 * a RETIRED address only for statements that landed on this device's log BEFORE the retirement did
 * (`row.retiredAddresses`, each with the `atSeq` of its revocation as folded here). Revocation cuts the
 * future, not the past: a revoked device's earlier key events, tasks and votes stay verifiable, while
 * anything that arrives after — including a backdated statement, whose writer-stamped time is never
 * consulted — is refused. A retirement whose position is unknown retires everything (deny-favouring).
 */
export function addressBindsOnRow(row, author, atSeq = null, { hash = null, chainOf = null, beforeCut = null } = {}) {
  if (!row || typeof author !== 'string' || !author) return false;
  if (row.circleAddress === author) return true;
  if (Array.isArray(row.circleAddresses) && row.circleAddresses.includes(author)) return true;
  if (!Array.isArray(row.retiredAddresses)) return false;
  return row.retiredAddresses.some((r) => {
    if (r?.address !== author) return false;
    // WHERE IT STOPPED, when the retirement says so (a re-key): on the MEMBERSHIP lane, where `upTo` lives and the chain
    // is at hand (`chainOf`), the address binds exactly the statements of its own author chain up to and including
    // `upTo` — the same on every device, in any arrival order; nothing after it. Local arrival order cannot be that cut
    // there (a fresh device may hear the retirement first), nor causal depth (the signer picks its own parents).
    // …EXCEPT WHILE THE CHAIN HAS A GAP (docs/decisions.md 2027-01-02): the end, or a link on the way back to it, is not
    // held here, so the walk cannot say. Then what already stood on this device's log before the retirement keeps binding
    // by its position, as a retirement naming no end does; what arrives has no position and is not taken (the named end
    // itself, and what the chain then shows below it, is). Once the gap closes, the chain alone decides again.
    if (typeof r.upTo === 'string' && r.upTo && typeof chainOf === 'function') {
      if (typeof hash !== 'string') return false;
      const walked = walkToCut(chainOf, author, r.upTo, hash);
      if (walked !== CUT_WALK.CANNOT_SAY) return walked === CUT_WALK.BEFORE;
      return Number.isFinite(atSeq) && Number.isFinite(r.atSeq) && atSeq < r.atSeq;
    }
    // a CONTENT lane (chat, items, rules and votes) binds what the address provably signed before it stopped
    // (`beforeCut`, retiredContentCut.js: a member who was away hears the retirement first), and by the POSITION rule what
    // landed here before the retirement did. The second is weaker (a forged line backdated into the window before the
    // retirement reached this device binds), and stays: erasing lines a member already has is worse.
    if (typeof r.upTo === 'string' && r.upTo && typeof hash === 'string' && typeof beforeCut === 'function' && beforeCut(author, r.upTo, hash)) return true;
    // The KEY lane adds a rule of its own on top (keyRail.js `liveVersionDescends`): a retired address's version also
    // binds when a version bound by a live address descends from it.
    return Number.isFinite(atSeq) && Number.isFinite(r.atSeq) && atSeq < r.atSeq;
  });
}

/**
 * AN ACT ON OTHERS NEEDS THE PROOF, NOT THE POSITION (docs/decisions.md 2026-12-26). Did `author`, an address its person left
 * at a named statement (`upTo`), sign `hash` without the chain showing it came before? What it SAID stays by the position
 * rule above; what it decides for others (a rules or settings change, a vote, an admin's hand on someone's item) does not
 * count, or a line forged with a lost device's key counts for whoever heard it before the retirement and for nobody else.
 * A retirement that names no end proves nothing either way: false.
 */
export function actUnprovenOnRow(row, author, hash, beforeCut) {
  if (!row || row.circleAddress === author || (Array.isArray(row.circleAddresses) && row.circleAddresses.includes(author))) return false;
  return (Array.isArray(row.retiredAddresses) ? row.retiredAddresses : [])
    .some((r) => r?.address === author && typeof r.upTo === 'string' && r.upTo && !beforeCut(author, r.upTo, hash));
}

/** Does a content-lane statement bind to one of its person's rows? `needsProof(kind)`: the kinds that are acts on others. */
export function bindsOnRows(rows, { author, atSeq = null, hash = null, kind = null }, { beforeCut = null, needsProof = null } = {}) {
  if (beforeCut && typeof hash === 'string' && needsProof?.(kind) && rows.some((m) => actUnprovenOnRow(m, author, hash, beforeCut))) return false;
  return rows.some((m) => addressBindsOnRow(m, author, atSeq, { hash, beforeCut }));
}

/** Is this address on the row as one its person left? */
export const addressRetiredOnRow = (row, address) => Array.isArray(row?.retiredAddresses) && row.retiredAddresses.some((x) => x?.address === address);

/**
 * The content lanes' binding. `eventLog`: the device log, to read where a retired address stopped (without it only the
 * position rule is left). `onAwaitingCut(circleId, hash)`: refused, but its address was a member's until it stopped at a
 * named statement, so a later arrival can still prove it. `needsProof(kind)`: the lane's kinds that are acts on others.
 */
export function rosterBindingVerifier(callSkill, { eventLog = null, onAwaitingCut = null, needsProof = null } = {}) {
  const cut = eventLog ? contentCutOn(eventLog) : null;
  // NO re-entrancy breaker, BY CONSTRUCTION (2026-08-21): this verifier reads the roster
  // SPINELESS (trail + display only), so verifying a statement never re-enters the statement
  // fold — there is no recursion left to break. The old per-circle inFlight breaker could not
  // tell recursion from CONCURRENT SIBLING reads and refused valid statements nondeterministically
  // (roster stamps oscillated per read on a seeded device — the bug that forced this design).
  return async ({ author, ref, circleId, kind = null, atSeq = null, hash = null }) => {
    try {
      // The DERIVED roster (`listGroupMembers`) is the projection that carries the address facts:
      // `webid` + the primary `circleAddress` + the proven `circleAddresses` SET (each entry
      // admitted to the fold only through its own circle-link proof). The flat routing list
      // (`listGroupRoster`) this used to read carries NEITHER field — every foreign statement
      // failed the binding by shape, invisibly, because the test harness substituted its own
      // resolver: the three-device walk was the first thing to run the verifier for real.
      // THE FULL read — spine folded (F-019, 2026-08-23).
      //
      // This read used to be SPINELESS (trail + display only), to guarantee that verifying a
      // statement never re-enters the statement fold. The guarantee is right; the scope was too
      // wide. An EVICTION is a spine statement, so a spineless reader cannot see it — and a removed
      // member therefore still bound, on every content lane. Measured: after a legitimate removal
      // their fan resolved the remaining members, the send reported `{sent: 2, errors: []}`, and the
      // statement landed and was stored at the bystander. The eviction did not hold on chat.
      //
      // Why folding here is safe, stated so the next reader does not have to re-derive it: the
      // recursion risk is a lane verifying against ITS OWN lane. This verifier serves the CONTENT
      // lanes (chat · tasks · governance), and it folds MEMBERSHIP — a different lane, no cycle. The
      // chain terminates at the membership lane's own verifier (`membershipBindingVerifier` below),
      // which keeps the spineless read and is the base case:
      //
      //   chat statement → this verifier → full roster → membership fold
      //     → membershipBindingVerifier → SPINELESS roster → no fold. Terminates.
      //
      // The rule, in one line: a content lane verifies against the membership FOLD; the membership
      // lane verifies against the TRAIL.
      const r = await callSkill('pinboard', 'listGroupMembers', { groupId: circleId });
      // SET-AWARE (add-a-device): a statement signed at ANY of the member's proven addresses
      // binds to the member; checking the primary alone would refuse every second device's
      // statements on every rail.
      const rows = (Array.isArray(r?.members) ? r.members : []).filter((m) => m && (m.webid ?? m.addr ?? m.ref) === ref);
      const beforeCut = cut ? (...a) => cut(circleId, ...a) : null;
      if (bindsOnRows(rows, { author, atSeq, hash, kind }, { beforeCut, needsProof })) return true;
      if (cut && typeof hash === 'string' && rows.some((m) => addressRetiredOnRow(m, author))) onAwaitingCut?.(circleId, hash);
      return false;
    } catch { return false; }
  };
}

/** Build the membership rail over the device log. Mirrors `makeGovernanceRail`. */
/**
 * The membership lane's binding — rosterBindingVerifier's semantics plus the CEREMONY rule: an
 * `address-revoke` binds ONLY by its ROOT REVEAL — the owner root's public key plus the root's signature
 * over this statement's facts — verified against the row's `ceremonyCommitment` (core
 * ceremonyCommitment.js). The root exists only inside a ceremony, so no device, stolen or not, can mint
 * one; the author key is simply whichever device ran the ceremony. A row with no commitment cannot be
 * revoked by statement at all — deny, never the any-attested rule. Spineless roster reads, like the base
 * verifier (no recursion, no breaker).
 */
export function membershipBindingVerifier(callSkill, { circleIdentityFor = null, ownCeremonyCommitmentFor = null, ownCeremonyNonceFor = null, chainFor = null, storedFor = null, revokesFor = null } = {}) {
  /** The creation's nonce where this device's self FOUNDED the circle (its commitment there is made from it), else null. */
  const ownNonce = (circleId) => {
    if (typeof ownCeremonyNonceFor !== 'function') return null;
    try { const n = ownCeremonyNonceFor(circleId); return typeof n === 'string' && n ? n : null; } catch { return null; }
  };
  /** The lane's stored `address-revoke` bodies in one circle: the rail's index when it hands one (`revokesFor`, built once
   *  per log version), else a scan of the stored statements. */
  const revokeBodies = (circleId) => (typeof revokesFor === 'function'
    ? (revokesFor(circleId) ?? [])
    : (storedFor(circleId) ?? []).map((st) => st?.body).filter((b) => b?.kind === 'address-revoke'));
  /** THIS SELF's own retired address, where it stopped: its retirement is on this lane, and its reveal verifies against
   *  this self's OWN commitment (derived from the persona's authority this device holds) — no roster involved. A
   *  device that has just re-keyed and reloaded holds no trail row yet, and its own history must still bind. The
   *  commitment is asked for only once a stored revoke names this author: almost no statement's author has one. */
  const ownRetiredCut = (circleId, author, ref) => ownRetirement(circleId, author, ref, (b) => typeof b.payload?.upTo === 'string', true);
  /** The statement that retired this self's own address `author`, its reveal verified as above, or null; with `cut`, where
   *  it stopped by all of them (two devices of this self can each have retired it). */
  const ownRetirement = (circleId, author, ref, wanted = () => true, cut = false) => {
    if (typeof ownCeremonyCommitmentFor !== 'function' || typeof storedFor !== 'function') return null;
    let commitment;
    const cuts = [];
    for (const b of revokeBodies(circleId)) {
      if (b?.kind !== 'address-revoke' || b.subject !== author || b.payload?.authorRef !== ref || !wanted(b)) continue;
      if (commitment === undefined) {
        try { commitment = ownCeremonyCommitmentFor(circleId) ?? null; } catch { commitment = null; }
      }
      if (!commitment) return null;
      const facts = ceremonyRevealFacts({ kind: b.kind, payload: b.payload });
      if (verifyCeremonyReveal(b.payload?.reveal, { circleId, kind: b.kind, subject: author, authorRef: ref, commitment, facts, nonce: ownNonce(circleId) })) { if (!cut) return b; cuts.push(b.payload.upTo); }
    }
    return cuts.length ? earliestCut(typeof chainFor === 'function' ? chainFor(circleId) : () => null, author, cuts) : null;
  };
  // Spineless read → no recursion → no breaker (see rosterBindingVerifier above). Two of them: the base binding reads the
  // trail WITH the ceremony retirements folded in (they verify by their root reveal, so folding them reads only the
  // plain trail below — no recursion); the ceremony rule reads the plain trail.
  // NO ANSWER KEPT HERE. A fold verifies every statement of a circle, so these reads come in bursts; the burst is answered
  // by the agent's one roster window at the waist (rosterReadCache.js), which every membership landing clears
  // (`membershipLanded`, the rail's own ingest). A copy of the answer kept beside that window outlived the landing: for a
  // moment a retired address still bound the statements after its cut, and a catch-up batch lands the retirement and
  // those statements together.
  const spinelessRoster = (circleId, { retirements = true } = {}) =>
    callSkill('pinboard', 'listGroupMembers', { groupId: circleId, spineless: true, ...(retirements ? {} : { withRetirements: false }) });
  const verify = async ({ author, ref, circleId, kind, payload, subject, own = false, atSeq = null, hash = null }) => {
    try {
      // THE CEREMONY RULE, first and without a self-binding shortcut: even my own device's revoke must
      // carry the root's reveal, or my local fold would accept what every other member refuses.
      if (isCeremonyKind(kind)) {
        // A person announces only their OWN key: the statement's subject is the author's ref, or nothing binds.
        if (kind === PERSON_KEY_KIND && subject !== ref) return false;
        const facts = ceremonyRevealFacts({ kind, payload });
        if (kind === PERSON_KEY_KIND && facts === null) return false;   // malformed announcement — no key, no version
        // The commitment the reveal must match: the row's — or, for this device's OWN statement (its own key, as its own
        // self: the rail says so), the commitment it derives from its self's authority public key (a device holds no row
        // for itself where it founded the circle, and records no commitment of its own). The reveal is required either way.
        let commitment = null;
        let nonce = null;
        if (own && typeof ownCeremonyCommitmentFor === 'function') {
          try { commitment = ownCeremonyCommitmentFor(circleId) ?? null; } catch { commitment = null; }
          nonce = ownNonce(circleId);
        }
        if (!commitment) {
          const r = await spinelessRoster(circleId, { retirements: false });   // the plain trail: the retirements fold through here
          const row = (Array.isArray(r?.members) ? r.members : []).find((m) => m && (m.webid ?? m.addr ?? m.ref) === ref);
          if (!row) return false;
          commitment = row.ceremonyCommitment ?? null;
          nonce = typeof row.ceremonyNonce === 'string' ? row.ceremonyNonce : null;
        }
        return verifyCeremonyReveal(payload?.reveal, {
          circleId, kind, subject, authorRef: ref, commitment, facts, nonce,
        });
      }
      // SELF-BINDING — a device can always verify its OWN key, with no roster involved. This is the
      // only way out of a genuine circularity: the roster of a brand-new circle is empty, so the
      // creator's own first statement could not bind, so the roster stayed empty. Proving "I signed
      // this with my per-circle key for this circle" grants no authority — the fold still decides
      // whether that ref may do anything — it only lets a device attest its own signature.
      if (typeof circleIdentityFor === 'function') {
        try {
          const mine = await circleIdentityFor(circleId);
          if (mine?.pubKey && mine.pubKey === author) return true;
        } catch { /* fall through to the roster read */ }
      }
      // …and an address this self RETIRED (a re-key), for exactly its chain up to where it stopped
      if (typeof hash === 'string' && typeof chainFor === 'function') {
        const upTo = ownRetiredCut(circleId, author, ref);
        if (upTo && inAuthorChainUpTo(chainFor(circleId), author, upTo, hash)) return true;
      }
      // THE CREATION PROVES ITSELF: the founder never joins, so no roster may know their address yet (creationProof.js)
      if (kind === 'create' && creationBindsItself({ circleId, author, ref, subject, payload },
        typeof storedFor === 'function' ? (storedFor(circleId) ?? []).map((st) => st?.body) : [])) return true;
      // SPINELESS, for the same reason as the base verifier above. One read per burst (the waist's window), and a row
      // that landed is seen by the next check, whether it adds a binding (a second device's first act) or cuts one.
      // a RETIRED address still binds what it signed before it stopped — a re-key retires the address the person's whole
      // earlier history was signed with (the circle's creation, the joins it admitted)
      const binds = (r) => {
        const row = (Array.isArray(r?.members) ? r.members : [])
          .find((m) => m && (m.webid ?? m.addr ?? m.ref) === ref);
        return !!row && addressBindsOnRow(row, author, atSeq, { hash, chainOf: typeof chainFor === 'function' ? chainFor(circleId) : null });
      };
      return binds(await spinelessRoster(circleId));
    } catch { return false; }
  };
  return Object.assign(verify, { ownRetirement });
}

export function makeMembershipRail({ eventLog, circleIdentityFor, myRef, callSkill, verifyBinding = null, ownCeremonyCommitmentFor = null, ownCeremonyNonceFor = null, mayChain = null, ownKeysIn = null }) {
  const refIn = selfRefIn(myRef);   // in each circle, the self this device is there
  if (typeof circleIdentityFor !== 'function') return null;
  const railRef = { current: null };
  // the lane's own statements by hash, for the retired-address cut (a chain walk reads them, it verifies nothing)
  // …built ONCE per circle while the log is unchanged (a read binds every statement, and each binding asked for it again)
  const chains = new Map();   // circleId → { version, lookup }
  const chainFor = (circleId) => {
    const version = typeof eventLog?.version === 'number' ? eventLog.version : null;
    const had = chains.get(circleId);
    if (had && version !== null && had.version === version) return had.lookup;
    const byHash = new Map();
    try { for (const x of railRef.current?.storedStatements?.(circleId) ?? []) if (x?.body?.hash) byHash.set(x.body.hash, x.body); } catch { /* none */ }
    const lookup = (h) => byHash.get(h) ?? null;
    if (version !== null) chains.set(circleId, { version, lookup });
    return lookup;
  };
  // …and its `address-revoke` statements, the same way (the retired-address rule looks for one at every binding)
  const revokes = new Map();   // circleId → { version, bodies }
  const revokesFor = (circleId) => {
    const version = typeof eventLog?.version === 'number' ? eventLog.version : null;
    const had = revokes.get(circleId);
    if (had && version !== null && had.version === version) return had.bodies;
    let bodies = [];
    try { bodies = (railRef.current?.storedStatements?.(circleId) ?? []).map((x) => x?.body).filter((b) => b?.kind === 'address-revoke'); } catch { bodies = []; }
    if (version !== null) revokes.set(circleId, { version, bodies });
    return bodies;
  };
  const ownFacts = {
    circleIdentityFor, ownCeremonyCommitmentFor, ownCeremonyNonceFor, chainFor, revokesFor,
    storedFor: (circleId) => { try { return railRef.current?.storedStatements?.(circleId) ?? []; } catch { return []; } },
  };
  const rail = makeCircleEntryRail({
    // a statement here also names its author's own heads on the governance, items and chat lanes: their rules and settings
    // changes, their moderation and their lines came before it, readably on every device (a forked key's earlier acts
    // stand by that order, forkedKeyActs.js; a retired address's lines too, retiredContentCut.js)
    crossLanes: [GOVERNANCE_LANE, ITEMS_LANE, CHAT_LANE],
    mayChain,
    eventLog,
    // `others`: this device's other selves there (`ownKeysIn`, deviceSelves): its own leave as a persona still binds; a
    // function, so a signing (every write) derives no other self's key
    signerFor: async (circleId) => ({ identity: await circleIdentityFor(circleId), ref: refIn(circleId), others: () => (typeof ownKeysIn === 'function' ? ownKeysIn(circleId).catch(() => []) : []) }),   // asked only when the own key does not bind
    entryKind: MEMBERSHIP_LANE,
    groundsOf: membershipGrounds,
    declaredKinds: MEMBERSHIP_RAIL_KINDS,
    // the only statements the roster fold calls dead (`superseded`: member properties a later one replaced)
    compactableKinds: ['member-props'],
    verifyBinding: verifyBinding ?? membershipBindingVerifier(callSkill, ownFacts),
  });
  const { ownRetirement } = membershipBindingVerifier(callSkill, ownFacts);
  /** Whether the address this device speaks from in a circle is retired, as its OWN copy of this lane says: what it signs
   *  now reaches no member who folded that. So until a ceremony or a hand-over moves it, a person's line is kept. */
  rail.ownAddressRetired = async (circleId) => {
    try {
      const mine = (await circleIdentityFor(circleId))?.pubKey;
      return !!mine && ownRetirement(circleId, mine, refIn(circleId)) !== null;
    } catch { return false; }
  };
  /** Whether THIS address of the circle's self was retired, as this device's own copy of the lane says (the retirement's
   *  reveal verified against the self's own ceremony): kept across a restart, unlike what one run heard. */
  rail.ownAddressWasRetired = (circleId, address) => {
    try { return typeof address === 'string' && !!address && ownRetirement(circleId, address, refIn(circleId)) !== null; } catch { return false; }
  };
  /**
   * Whether ANOTHER device signed on this lane as the address this one speaks from now, without knowing of this one. What
   * an address signs is one chain, and each device that takes an address over goes on from its last statement; two first
   * statements are two devices that each thought the address was new. After a retire that moved here, that other one is
   * the lost phone: nobody who knew of its move was there to say so, and it still counts as the person.
   */
  rail.ownAddressUsedElsewhere = async (circleId) => {
    try {
      const mine = (await circleIdentityFor(circleId))?.pubKey;
      const firsts = new Set((rail.storedStatements?.(circleId) ?? []).map((x) => x?.body).filter((b) => b?.author === mine && b.hash && !b.parentHash).map((b) => b.hash));
      return !!mine && firsts.size > 1;
    } catch { return false; }
  };
  /** Of several cuts for one retired address, the one that counts (authorChainCut.js): the roster fold asks it. */
  rail.earliestCut = (circleId, address, cuts) => earliestCut(chainFor(circleId), address, cuts);
  railRef.current = rail;
  return rail;
}

/**
 * The emitSpine-compatible adapter the membership writers call (`emitSpine({kind, circleId, subject,
 * payload, actor})` → the signed statement, or null). Appends to the rail, then hands the STATEMENT to the
 * injected fan (best-effort — the local write never blocks on delivery).
 *
 * The self-leave guard lives here (author==subject in REF space — a leave for anyone else is a dead
 * statement the fold discards; never persist one). Joins/evicts are authority-checked at the fold.
 */
export function makeMembershipEmitter({ rail, myRef, fan = null, beforeSigning = null }) {
  const refIn = selfRefIn(myRef);   // in each circle, the self this device is there
  if (!rail) return null;
  // `statement`: one this person signed before (`rail.sign`): written and said as it is
  return async function emitSpine({ kind, circleId, subject, payload, actor, signer, statement = null } = {}) {
    if (kind === 'leave' && subject !== refIn(circleId)) return null;
    // a re-key moving this person's address there: an act of theirs waits for it (actsWaitForMove.js)
    if (typeof beforeSigning === 'function' && !statement) await beforeSigning(circleId, kind);
    const res = await rail.append(circleId, { kind, subject, payload, actor, signer, ...(statement ? { statement } : {}) });
    if (!res) return null;
    if (typeof fan === 'function') {
      // Fire-and-forget, EXCEPT for an eviction. A slow fan must never block a local write, which is
      // right for every kind but one: `evict` is the only statement whose recipient is about to become
      // unreachable. `removeMember` emits it and then rotates the key and drops the member from the
      // MemberMap — and the fan resolves its addresses when it finally runs, by which point the person
      // it is about is gone from the map it resolves against. `resolveMemberAddress` then returns
      // `blocked-by-setting` (no per-circle address, and routing over a global key is refused by the
      // privacy default) and the notice is not sent at all.
      //
      // That is why a removed member's device showed an unchanged circle, an unchanged roster and a
      // working composer, with nothing in its console: nothing had reached it (walked 2026-08-27).
      // Reordering the caller does not fix it — the race is here, not there.
      //
      // So an evict WAITS for its fan. It costs one send on the one path where a person is being told
      // something they cannot be told later, and the caller still completes if it fails: the await is
      // wrapped, and `removeMember` reports `told` either way.
      //
      // A LEAVE waits too (2026-09-22): it is the last thing this device ever says in the circle, and the shells'
      // `leaveCircleLocally` forgets the members' keys and drops the circle's authorize snapshot the moment
      // `leaveGroup` returns — so a fire-and-forget fan resolved its addresses against a device that had just
      // forgotten how to reach anyone, greeted, could not accept the answer, and held the statement for ever. The
      // members learned of the leave only by luck (the journeys leave without the hygiene, so they never saw it);
      // on web and mobile a leave did not travel. Found by the leave-follows relay walk.
      //
      // An ADDRESS-REVOKE waits as well (2026-11-01): when a persona moves to its next circle root (a full device was
      // revoked), retiring the old address is the last thing that address ever says, and the device switches keys the
      // moment the ceremony returns — a fan still in flight then left under the NEW key, which no member authorizes yet,
      // and the retirement never reached them. Found by the full-device re-key walk.
      // …and a re-key's ADDRESS statement (2026-12-07), for the same reason: it is said by the address being left, right
      // before the device switches keys
      //
      // …and a rotation's PERSON-KEY (2026-12-15): the address statements after it are taken only by a member who holds
      // the new key. Each broadcast looks up the members' addresses first, so without this wait the later ones overtook
      // it; a member who then went away never got the key, and refused every new address of that person after it.
      if (kind === 'evict' || kind === 'leave' || kind === 'address-revoke' || kind === 'address' || kind === PERSON_KEY_KIND) {
        try { await fan(circleId, res.statement); } catch { /* reported by the caller as told:false */ }
      } else {
        try { fan(circleId, res.statement); } catch { /* fan is best-effort — never block the writer */ }
      }
    }
    return res.statement;
  };
}

/** Peer handler for `circle-membership-broadcast` → the rail's full ingest gate (verify + declared kind +
 *  key↔ref binding) before a fanned statement lands on this device's log. Signed-only, like governance. */
/** `onLanded(circleId, statement, fromPeerAddr)` fires once per NEW statement — the sibling carry's seam. */
/**
 * The statements this one chains from that this device does NOT hold: its author's own parent AND its deps (the other
 * authors' heads it saw, a promotion its removal stands on), the fold's own parents. A GAP: a frame lost, or held back by
 * a relay. Empty when every parent is here. Pure over the rail's stored statements.
 */
export function missingParentsOf(stored, body) {
  // …and a retirement's named END (`upTo`): while it is not held the old address's past binds by position only
  // (addressBindsOnRow), so it is asked for as a parent is; any member may serve it, it binds by its hash
  const end = body?.kind === 'address-revoke' ? body?.payload?.upTo : null;
  const parents = [body?.parentHash, ...(Array.isArray(body?.deps) ? body.deps : []), end].filter((h) => typeof h === 'string' && h);
  if (!parents.length) return [];
  const have = new Set((Array.isArray(stored) ? stored : []).map((s) => s?.body?.hash).filter(Boolean));
  return [...new Set(parents)].filter((h) => !have.has(h));
}

/** How long a gap may stay open before the circle is asked: frames cross in ordinary use (two carries, a sibling's
 *  copy), and a parent that arrives inside this wait asks nobody. */
export const MEMBERSHIP_GAP_WAIT_MS = param({ key: 'membership.gapWaitMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 3000 });

/** How long a device that founded a circle through the point (it handed its creation over) waits for that creation to
 *  land here before it says so: an invite asked earlier is refused, since this device is no admin until the creation is
 *  on its rail. A hand-over that answers 'held' waits for nothing; but over a relay the hand-over never answers held
 *  (the relay accepts the act and queues it for the point's device address), so with the point off the wait runs to
 *  this bound and the request is answered without an invite — the next turn invites. */
export const FOUNDING_CREATE_WAIT_MS = param({ key: 'membership.foundingCreateWaitMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 15000 });

/** The rail holds this circle's creation. */
export const railHoldsCreate = (rail, circleId) => {
  try { return (rail?.storedStatements?.(circleId) ?? []).some((x) => x?.body?.kind === 'create'); } catch { return false; }
};

/**
 * Wait for a circle's creation to land on this device's rail: true once it is stored (at once when it already is),
 * false after `waitMs`. It waits on the log itself (every rail write is an append there), never on a poll.
 * @param {{ eventLog: object, rail: object, circleId: string, waitMs?: number }} a
 * @returns {Promise<boolean>}
 */
export function whenCreateStored({ eventLog, rail, circleId, waitMs = FOUNDING_CREATE_WAIT_MS } = {}) {
  if (railHoldsCreate(rail, circleId)) return Promise.resolve(true);
  if (typeof eventLog?.subscribe !== 'function') return Promise.resolve(false);
  return new Promise((resolve) => {
    let off = () => {};
    const timer = setTimeout(() => { off(); resolve(railHoldsCreate(rail, circleId)); }, waitMs);
    timer?.unref?.();
    off = eventLog.subscribe((e) => {
      if (e?.circleId !== circleId || e?.type !== MEMBERSHIP_LANE || e?.payload?.body?.kind !== 'create') return;
      clearTimeout(timer); off(); resolve(true);
    });
  });
}

/**
 * The ONE answer to a gap (L1299): after a short wait (`MEMBERSHIP_GAP_WAIT_MS`), look again, and only for what is still
 * missing ask the circle's members for the lane through the pull-all that exists (the author is among them). Once per
 * missing hash for the life of this answerer (one build of the lanes, so one connect): a gap nobody can fill is not
 * asked again until the next connect's kick. The shells' lanes and the test harness compose this.
 * @param {{ requestCircle: Function, callSkill: Function, rail: object, waitMs?: number }} a  the membership catch-up's
 *   `requestCircle`, the waist, and the membership rail (looked at again after the wait)
 * @returns {(circleId: string, missing: string[]) => Promise<object|null>}
 */
export function makeGapAsk({ requestCircle, callSkill, rail, waitMs = MEMBERSHIP_GAP_WAIT_MS } = {}) {
  const asked = new Set();
  return async (circleId, missing) => {
    const fresh = (Array.isArray(missing) ? missing : [missing]).filter((h) => h && !asked.has(`${circleId}|${h}`));
    if (!fresh.length || typeof requestCircle !== 'function') return null;
    for (const h of fresh) asked.add(`${circleId}|${h}`);   // claimed now: a second landing inside the wait asks nothing
    if (waitMs > 0) await new Promise((r) => { setTimeout(r, waitMs); });
    let left = fresh;
    try { left = missingParentsOf(rail?.storedStatements?.(circleId) ?? [], { deps: fresh }); } catch { left = fresh; }
    if (!left.length) return null;   // the parents came on their own: nobody asked
    return requestCircle(circleId, { callSkill });
  };
}

/**
 * @param {object} a
 * @param {Function} [a.onGap]  `(circleId, missingHashes, fromPeerAddr)`: a statement landed whose parents (own or deps) are not all here;
 *   the host asks the circle's members for the lane (L1299: a gap must fill, never wait for the author to speak again)
 */
export function makeMembershipPeerHandler({ rail, onChange = null, onLanded = null, onGap = null } = {}) {
  if (!rail) throw new Error('makeMembershipPeerHandler: a membership rail is required');
  // WHAT A NEW STATEMENT SETS OFF, one function for both ways it lands: from the wire here, and later from the hold
  // (heldBindings.js: a statement refused for its binding, ingested again once the address came). The hold calls it
  // through `handler.carryOn`, so the roster, the shell, the person's other devices and the gap ask run for it too.
  const carryOn = async (circleId, statement, fromPeerAddr = null) => {
    if (typeof onChange === 'function') { try { onChange(circleId); } catch { /* best-effort */ } }
    if (typeof onLanded === 'function') {
      try { await onLanded(circleId, statement, fromPeerAddr); } catch { /* side effects are best-effort */ }
    }
    if (typeof onGap === 'function') {
      try {
        const missing = missingParentsOf(rail.storedStatements?.(circleId) ?? [], statement.body);
        // not awaited: the ask waits a while first, and the handler answers the sender now
        if (missing.length) Promise.resolve(onGap(circleId, missing, fromPeerAddr)).catch(() => {});
      } catch { /* a gap ask is best-effort */ }
    }
  };
  return Object.assign(async function onCircleMembership(fromPeerAddr, payload) {
    if (!payload || payload.subtype !== MEMBERSHIP_BROADCAST) return NOT_TAKEN;
    const { circleId, event: statement } = payload;
    if (typeof circleId !== 'string' || !circleId || !statement?.body || !statement?.sig) return NOT_TAKEN;
    try {
      const res = await rail.ingest(circleId, statement);
      // a statement that arrived and was refused says why: a member who never learns of a leave is then the fold's
      // gate, not delivery
      if (res && !res.ok) console.info(`[membership] refused a ${statement?.body?.kind ?? '?'} from ${String(fromPeerAddr ?? '').slice(0, 8)} in ${String(circleId).slice(0, 8)}: ${res.reason ?? '?'}`);
      // …and a leave or an evict that LANDED says so too: with the leaver's line (where each copy went), the two ends of
      // one statement can be read side by side
      if (res?.ok && !res.existed && (statement?.body?.kind === 'leave' || statement?.body?.kind === 'evict')) console.info(`[membership] landed a ${statement.body.kind} from ${String(fromPeerAddr ?? '').slice(0, 8)} in ${String(circleId).slice(0, 8)}`);
      if (res?.ok && !res.existed) await carryOn(circleId, statement, fromPeerAddr);
      // Taken only when the fold took it: a refusal (its signer not on the roster yet, a bad signature) stays
      // retryable, so the copy that arrives after the fold is not dropped as a repeat.
      return res?.ok ? undefined : NOT_TAKEN;
    } catch { return NOT_TAKEN; /* ingest is best-effort — never throw on a peer message */ }
  }, { carryOn });
}
