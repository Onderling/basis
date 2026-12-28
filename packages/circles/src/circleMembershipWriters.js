import { hasHumanRules } from './circleRulesDoc.js';
import { addressHolderIn } from './circleAddress.js';
import { verifyJoinPair, MEMBER_PROPS_FIELDS, verifyMemberProof } from '@onderling/core';
import { releaseUnchanged } from '@onderling/agent-registry';

/**
 * Key-coupled membership WRITERS — pure-body lift out of pinboard's `buildSkills` (the §8c migration, slice-b).
 * These persist a circle's membership STATE transitions as typed `store.addItems([{type}])` items
 * (`membership-redemption`; a leave and a removal are statements on the membership lane) — validation, redemption-ceiling, the
 * cross-circle-link proof, the admin gate, the roster upsert, the deletePosts loop. The state body is entirely
 * KEY-FREE.
 *
 * The one key-coupled step in each writer — the single trailing group-key grant/revoke — is left as an
 * INJECTED `grantKey`/`revokeKey` callback. Pinboard binds it to `grant/revokePodAccess(controlAgent, …)`; the
 * key custodian (`controlAgent` + the sealing/keyStore handle) therefore NEVER enters this package. This keeps
 * `@onderling/circles` key-custody-agnostic and free of any `@onderling/pod-client` dependency (invariant 5,
 * the pure-DI rule in `index.js`).
 *
 * Each writer ALSO emits its membership transition onto the circle's SIGNED spine — the per-author, hash-chained
 * log the roster folds deterministically (join · leave · evict). That, too, is an INJECTED hook (`emitSpine`),
 * for the same reason the key step is: signing needs the acting device's circle-scoped identity + the chain
 * primitive, neither of which may enter this pure package. Pinboard (and the journey harness) bind it to
 * `createSpineAppender({ store, signer })` from `@onderling/core`. The hook is OPTIONAL — absent, the writer
 * behaves exactly as before (the typed item is still written), so this is purely additive.
 *
 * Pure DI: imports NOTHING — every collaborator (store, members, metrics, simulateSync, notifier, the key hook,
 * and the validation helpers `codeRedeemableNow` · `inviteRedemptionVerdict` · `verifyCircleLink` ·
 * `withHandleClaim` · `isCircleAdmin`, plus the
 * `INVITE_LIMIT_REACHED` constant) is passed in. Byte-identical to the pre-lift skill bodies; the caller's
 * test suite is the safety net.
 */

/**
 * One address, one member in a circle: a proven address another member's row already holds stays theirs, so a joiner
 * presenting it records none (the join itself goes on). An unreadable trail does not block the join's address.
 */
async function addressFreeFor(store, groupId, address, member) {
  let rows = [];
  try { rows = (await store.listOpen({ type: 'membership-redemption' })).filter((i) => i?.source?.groupId === groupId); } catch { rows = []; }
  const holder = addressHolderIn(rows, address);
  return !holder || holder === member;
}

/**
 * redeemMembershipCode(deps, {a, from})
 *   — Phase 25.4 same-device redeem. Validates the presented code (current or within its 24h grace window),
 *   enforces the invite ceiling, records a `membership-redemption` audit item (binding the joiner's
 *   authenticated identity + any PROVEN per-circle address), upserts the roster, then grants pod access.
 *   `a` is the parsed skill args; `from` is the authenticated caller (the joiner).
 *
 * @returns {Promise<object>} `{redemptionId, groupId, validUntil, _sync}` (or `{…, alreadyRedeemed:true}` on
 *   an idempotent repeat), or `{error}`.
 */

/**
 * RULES-GATED ADMISSION (the rules-acceptance decision, sitting 2026-08-20 — added when the
 * modified-client journey proved fold-only gating toothless: the
 * post-join address announce seeds a roster row on every device regardless of the spine, so refusal
 * must ALSO happen at the ADMITTING device, before any announce fires). A circle with a rules doc
 * refuses a redeem that carries no accepted version, or an unknown one — {1..current}, versions being
 * monotonic integers, so acceptance of a then-current version stays valid after a rules change.
 * A circle WITHOUT a rules doc admits exactly as before. The joiner does not control this device.
 */
/** Is this code bound to a key other than the redeemer's? (A bound code is one person's, whoever else holds it.) */
function boundElsewhere(codeItem, redeemer) {
  const bound = codeItem?.source?.boundTo;
  return typeof bound === 'string' && bound !== '' && bound !== redeemer;
}

/**
 * The pod WebID a joiner said their pod session signs in as, for the read grant on a pod-backed circle. It goes to the
 * grant ONLY: never into the redemption item, the roster or the spine — those reach every member, the WebID does not.
 */
/** The hash of a membership statement as the spine appender returned it (null when nothing was appended). */
function statementHashOf(st) {
  const h = st?.body?.hash ?? st?.hash ?? null;
  return typeof h === 'string' && h ? h : null;
}

function podAgentOf(a) {
  const w = a?.podWebId;
  return (typeof w === 'string' && /^https?:\/\/\S+$/.test(w.trim())) ? w.trim() : null;
}

/** ONE sealing key family: a member's group key is wrapped to the ed2curve image of their PROVEN per-circle
 *  address. A joiner-supplied key still wins when present; otherwise it is derived from the verified address
 *  (an unproven address grants nothing — deny-by-default holds here too). */
function sealingKeyFor(a, verifiedCircleAddress, deriveSealingKey) {
  if (typeof a?.sealingPublicKey === 'string' && a.sealingPublicKey) return a.sealingPublicKey;
  if (verifiedCircleAddress && typeof deriveSealingKey === 'function') {
    try { return deriveSealingKey(verifiedCircleAddress); } catch { return null; }
  }
  return null;
}

async function rulesAcceptanceRefusal(store, groupId, rulesAccepted) {
  let latest = null;
  try {
    const rules = await store.listOpen({ type: 'group-rules' });
    for (const it of rules ?? []) {
      if (it?.source?.groupId !== groupId) continue;
      if (typeof it?.source?.rules !== 'object' || !it.source.rules) continue;
      if (!latest || (it.addedAt ?? 0) > (latest.addedAt ?? 0)
        || ((it.addedAt ?? 0) === (latest.addedAt ?? 0) && it.id > latest.id)) latest = it;
    }
  } catch { latest = null; }
  if (!latest || !hasHumanRules(latest.source?.rules)) return null;   // operational-only doc → nothing to accept
  const current = Number.parseInt(latest.source?.version ?? latest.source?.rules?.version ?? 1, 10);
  const top = Number.isFinite(current) && current >= 1 ? current : 1;
  const v = typeof rulesAccepted === 'string' ? Number.parseInt(rulesAccepted, 10) : NaN;
  if (Number.isFinite(v) && v >= 1 && v <= top) return null;    // accepted a version this circle has had
  return { error: 'rules-acceptance-required', currentRulesVersion: String(top) };
}

export async function redeemMembershipCode({
  store, members, metrics, simulateSync, grantKey, emitSpine,
  codeRedeemableNow, inviteRedemptionVerdict, INVITE_LIMIT_REACHED, verifyCircleLink, deriveSealingKey = null,
  onOwnInvite = null,
}, { a, from } = {}) {
  if (typeof a.groupId !== 'string' || !a.groupId) return { error: 'groupId required' };
  if (typeof a.code    !== 'string' || !a.code)    return { error: 'code required' };

  const all = await store.listOpen({ type: 'membership-code' });
  const forGroup = all.filter(i => i?.source?.groupId === a.groupId);
  const now = Date.now();
  const valid = forGroup.find(i => i.source.code === a.code && codeRedeemableNow(i, now));
  if (!valid) return { error: 'invalid-or-expired-code' };
  // a code bound to one key: only that key (the authenticated redeemer) — see the peer path below
  if (boundElsewhere(valid, from)) return { error: 'invalid-or-expired-code' };
  // NOBODY ADMITS THEMSELVES: someone who is out of the circle and opens the invite their own device made would sign their
  // own join, which carries no join pair and which no other member takes, while their app says they are in.
  if (typeof onOwnInvite === 'function' && await onOwnInvite(a.groupId, from)) return { error: 'own-invite' };
  // Rules-gated admission (task #80) — refused BEFORE any row, key grant, announce or spine entry exists.
  const rulesRefusal = await rulesAcceptanceRefusal(store, a.groupId, a.rulesAccepted);
  if (rulesRefusal) return rulesRefusal;

  // The invite ceiling, checked on the store that HOLDS the code (this path is the same-device
  // redeem, so the issuer and the redeemer are the same store). A repeat by the same identity is
  // an idempotent success returning the original redemption; a new identity beyond the invite's
  // limit is refused here rather than admitted and counted afterwards.
  const limit = await inviteRedemptionVerdict({
    store, groupId: a.groupId, codeItem: valid, requesterWebid: from,
  });
  if (!limit.allow) return { error: limit.error ?? INVITE_LIMIT_REACHED, used: limit.used, max: limit.max };
  if (limit.already) {
    return {
      redemptionId: limit.already.id,
      groupId:      a.groupId,
      validUntil:   valid.source.expiresAt,
      alreadyRedeemed: true,
      _sync:        simulateSync(),
    };
  }

  // ── Signing pubKey capture (circle fan-out fix) ────────────────────────
  // Bind the joiner's SIGNING pubKey to the AUTHENTICATED sender of the
  // redeem — `from` is the skill-invocation actor (= `envelope._from`,
  // stamped by the transport AFTER signature-verify), NOT a body field the
  // joiner could spoof.  In this architecture a member's webid IS their
  // secure-mesh signing address (basis binds `localActor` +
  // `members[].webid` to `chatId.pubKey`; the peer-bridge sets
  // `requesterWebid` from the authenticated NKN `fromAddr`), so the
  // authenticated identity for the joiner is `from` itself.  We DO NOT read
  // any body-supplied pubKey for the binding — a self-asserted key would let
  // a joiner claim another member's routing address.  Recording it lets
  // circle fan-out (`wireChat.send` → `MemberMap.resolveByWebid(webid).pubKey`)
  // route to a code-redeemer instead of returning `recipient-pubkey-unknown`.
  const signingPubKey = (typeof from === 'string' && from) ? from : null;
  // Wave B (SENSITIVE — cross-circle linkability): a presented per-circle address must be
  // PROVEN, not asserted. "Continue as an existing self" = present the address you already
  // use in another circle; anyone who has SEEN that address (a co-member there) could assert
  // it, so we require a signature by the key BEHIND the address over a challenge bound to
  // THIS join (Decision B — the signing proof). Deny-by-default: an unproven or forged
  // address is DROPPED — the join still succeeds, just WITHOUT the cross-circle linkage.
  const verifiedCircleAddress = (a.circleAddress
    && verifyCircleLink({ groupId: a.groupId, address: a.circleAddress, memberRef: from, proof: a.circleAddressProof })
    && await addressFreeFor(store, a.groupId, a.circleAddress, from))
    ? a.circleAddress : null;
  const [item] = await store.addItems([{
    type:       'membership-redemption',
    text:       `${from} redeemed membership code for ${a.groupId}`,
    source:     {
      groupId:   a.groupId,
      codeId:    valid.id,
      redeemedBy: from,
      // WHO ADMITTED THEM — the admin who issued the code. The peer path has always recorded this;
      // this one did not, and the roster derives a circle's FOUNDER structurally, as the people who
      // confirmed admissions and never redeemed one themselves. So a circle joined through this path
      // lost its creator from its own roster the moment anyone joined: the creation statement alone
      // does not confer founder once a trail exists (a self-signed `create` would otherwise let any
      // member crown themselves), and nothing else named them. Recording it here states a fact that
      // was already true rather than widening what a `create` is trusted for.
      ...(typeof valid?.source?.issuedBy === 'string' && valid.source.issuedBy
        ? { confirmedBy: valid.source.issuedBy } : {}),
      redeemedAt: now,
      expiresAt:  valid.source.expiresAt,
      // Sealing public key the joiner publishes so the household control-agent can wrap the
      // group key to them (distinct from their transport identity).
      ...(a.sealingPublicKey ? { sealingPublicKey: a.sealingPublicKey } : {}),
      // Signing pubKey (the joiner's transport/chat-agent identity) — mirror
      // of sealingPublicKey but for the OTHER key family: fan-out routing.
      ...(signingPubKey ? { signingPublicKey: signingPubKey } : {}),
      // Per-circle ADDRESS the joiner presents in THIS circle (identity step 5B/C —
      // deriveCircleAddress). Recorded ONLY when the signing proof verified above
      // (`verifiedCircleAddress`): a "continue as an existing self" linkage is provable,
      // never a bare claim a co-member could forge. Unproven ⇒ omitted (join still succeeds).
      ...(verifiedCircleAddress ? { circleAddress: verifiedCircleAddress } : {}),
      // …and the PROOF itself (2026-08-02). Kept, not discarded, because it is what lets this
      // device later RELAY the fact to a member who was not here — the receiver re-verifies it,
      // so carrying it grants the carrier nothing (`circleAddressAnnouncement.js`).
      ...(verifiedCircleAddress ? { circleAddressProof: a.circleAddressProof } : {}),
      // …and the member's word for that address (`memberProof`), signed by the first person key their join pair brings,
      // checked here as every receiver checks it: what lets anyone's re-tell of this address count for a member who
      // missed the join
      ...(verifiedCircleAddress && verifyMemberProof({ circleId: a.groupId, memberWebid: from, circleAddress: verifiedCircleAddress, memberProof: a.memberProof },
        verifyJoinPair(a.joinPair, { circleId: a.groupId, memberWebid: from })?.personKey ?? null)
        ? { memberProof: a.memberProof } : {}),
      // Property layer — the coarse background values the joiner CHOSE to disclose in THIS circle when
      // joining AS a persona (getPersonaRelease). Self-asserted like circleAddress; opt-in (absent = shared
      // nothing). A map {key: coarseValue}.
      ...(a.personaProperties && Object.keys(a.personaProperties).length ? { personaProperties: a.personaProperties } : {}),
      // Handle the joiner presented in THIS circle (Wave B). Recorded on the
      // JOINER's own redemption too so `listMyHandles` can surface it as a prior
      // handle next time (your own info; self-asserted like circleAddress).
      ...(typeof a.peerDisplay === 'string' && a.peerDisplay ? { peerDisplay: a.peerDisplay } : {}),
    },
    visibility: 'household',
  }], { actor: from });
  metrics?.record?.('group-code-redeemed');
  // Populate the MemberMap with the joiner's signing pubKey so fan-out can
  // resolve them.  Best-effort + additive — never throws (back-compat: an
  // older/no-auth redeem with no `from`, or a bundle with no MemberMap,
  // simply skips this and the redemption item is still written).
  if (members && signingPubKey) {
    try {
      await members.addMember({
        webid: from,
        pubKey: signingPubKey,
        ...(verifiedCircleAddress ? { circleAddress: verifiedCircleAddress } : {}),
        ...(a.personaProperties && Object.keys(a.personaProperties).length ? { personaProperties: a.personaProperties } : {}),
      });
    }
    catch { /* roster upsert is best-effort — never block the redeem */ }
  }
  // ALSO record this JOIN on the circle's membership spine — the durable, per-author SIGNED log the roster
  // folds deterministically (identical on every device, no wall-clock). This is a same-device redeem, so the
  // acting device IS the joiner: the injected emitter signs `join` with the joiner's own identity (author =
  // subject = the joiner) and chains it to their frontier. Additive: the typed redemption item above is
  // unchanged. Optional — a caller that has not wired the spine simply skips it.
  // The join's authorization rides the SIGNED payload: the redemption row it stands on. The fold admits a
  // self-authored join only when that row exists (deny-favouring: a not-yet-arrived row defers, never forges).
  const ownJoin = await emitSpine?.({ kind: 'join', circleId: a.groupId, subject: from, actor: from, payload: {
    redemptionRef: item.id,
    // WHEN, by this device's clock (self-declared, signed): the Decisions screen counts the joins since a proposal from it,
    // as a shown hint only; nothing decides on it
    at: now,
    // The handle the joiner presented, so every device that folds this join can name them — the redemption
    // row above carries it too, but only the admitting device ever holds that row. Self-asserted, like the
    // circle address; uniqueness within the circle is enforced at redemption, before this is emitted.
    ...(typeof a.peerDisplay === 'string' && a.peerDisplay ? { peerDisplay: a.peerDisplay } : {}),
    // Rules acceptance rides the SIGNED join (task #80): the version the joiner accepted, or absent —
    // and absence is what a rules-gated fold refuses, on every receiving device.
    ...(typeof a.rulesAccepted === 'string' && a.rulesAccepted ? { rulesAccepted: a.rulesAccepted } : {}),
    // No join pair (core joinPair.js): a join its own subject signs sets none, on every device that folds it.
  } });
  // MEMBERSHIP FIRST, THE KEY FOLLOWS: the grant comes after the join stands on the lane, and names it as the admission
  // it follows, so a recompute after a lost race can ask whether an exit came AFTER it (memberStatus). A grant that fails
  // here is re-driven by the roster seed at the next producer start (the join is there, the key is not yet).
  await grantKey({ webId: from, sealingPublicKey: sealingKeyFor(a, verifiedCircleAddress, deriveSealingKey), groupId: a.groupId, metrics, podAgent: podAgentOf(a), admittedBy: statementHashOf(ownJoin) });
  return {
    redemptionId: item.id,
    groupId:      a.groupId,
    validUntil:   valid.source.expiresAt,
    _sync:        simulateSync(),
  };
}

/**
 * verifyMembershipCodeForPeer(deps, {a, from})
 *   — 2026-05-24 cross-instance redeem, ADMIN side. Validates the joiner-presented code in the admin's local
 *   store, enforces the ceiling + per-circle handle uniqueness (serialised per (circle, handle)), records the
 *   `membership-redemption` for `a.requesterWebid`, upserts the admin's roster, then grants pod access. Two
 *   grant sites (the idempotent-repeat branch and the main path). `from` is the admin (substrate runner).
 *
 * @returns {Promise<object>} `{redemptionId, codeId, groupId, validUntil, _sync}` (or `{…,
 *   alreadyRedeemed:true}`), or `{error}` (incl. `handle-taken`, `join-pair-missing`).
 */
export async function verifyMembershipCodeForPeer({
  store, members, metrics, simulateSync, grantKey, emitSpine,
  codeRedeemableNow, inviteRedemptionVerdict, INVITE_LIMIT_REACHED, verifyCircleLink,
  withHandleClaim, deriveSealingKey = null, botNamesIn = null, admitterMayNot = null, keepsSharedPod = null,
}, { a, from } = {}) {
  if (typeof a.groupId !== 'string' || !a.groupId)
    return { error: 'groupId required' };
  if (typeof a.code !== 'string' || !a.code)
    return { error: 'code required' };
  if (typeof a.requesterWebid !== 'string' || !a.requesterWebid)
    return { error: 'requesterWebid required' };

  const all = await store.listOpen({ type: 'membership-code' });
  const forGroup = all.filter(i => i?.source?.groupId === a.groupId);
  // NOT WHERE THE INVITE LIVES. A person's devices share one address, so a peer redeem reaches all of them, and the
  // joiner takes the first reply. A device holding no code for this circle at all (a sibling that never minted one) says
  // so, and the handler stays silent: its "invalid code" would otherwise overtake the answer of the device that holds it.
  // How many codes it holds for OTHER circles goes with it, for the log only (the handler sends nothing): "none at all"
  // and "none for this circle" are two different faults, and the line that says "no code" has to tell them apart.
  if (forGroup.length === 0) return { error: 'no-code-here', heldElsewhere: all.filter((i) => i?.source?.groupId).length };
  const now = Date.now();
  const valid = forGroup.find(i => i.source.code === a.code && codeRedeemableNow(i, now));
  if (!valid) return { error: 'invalid-or-expired-code' };
  // A code bound to one key is that key's alone — before any other check, and the same answer as a wrong code (no
  // oracle for "this code exists but is someone else's"). Fail closed: never the shared rule.
  // checked against the redeemer's canonical key, which the admin's handler resolved from the verified sender
  if (boundElsewhere(valid, a.requesterKey || a.requesterWebid)) return { error: 'invalid-or-expired-code' };
  // ONLY AN ADMIN ADMITS: the invite of someone who left, was removed, or is an admin no more is over, though their device
  // still holds its code. A join signed by one who is out is taken by no other member, so the joiner would read "joined"
  // in a circle that never sees them.
  if (typeof admitterMayNot === 'function' && await admitterMayNot(a.groupId)) return { error: 'invalid-or-expired-code' };
  // NOBODY JOINS A CIRCLE THAT CANNOT REACH THEM. A joiner who asked over NKN is reached afterwards only through the
  // circle's shared pod (NKN carries no circle address), so the admin's handler asks for one (`mustKeepSharedPod`).
  // Here, on the device that holds the code, and before anything is spent; fail closed when nobody can say.
  if (a.mustKeepSharedPod === true && !(typeof keepsSharedPod === 'function' && await keepsSharedPod(a.groupId))) {
    return { error: 'circle-cannot-reach-you' };
  }
  // A REFUSAL THE ADMIN'S HANDLER DECIDED (a pair circle that holds two people already): said here, where the code lives,
  // so a device without the code stays silent as above, and before anything is spent or written
  if (typeof a.refuseWith === 'string' && a.refuseWith) return { error: a.refuseWith };
  // Rules-gated admission (task #80) — refused BEFORE any row, key grant, announce or spine entry exists.
  const rulesRefusal = await rulesAcceptanceRefusal(store, a.groupId, a.rulesAccepted);
  if (rulesRefusal) return rulesRefusal;

  // The invite-ceiling gate. This runs on the ADMIN's device, which is the device that writes the
  // membership; a joiner on any build, patched or not, cannot get past it, because getting in is
  // this function returning a row. A repeat by the same identity answers with the ORIGINAL
  // redemption id and writes nothing new (idempotent — re-scanning a QR must not punish anyone,
  // and a duplicate audit row is indistinguishable from a second person to anything counting).
  const limit = await inviteRedemptionVerdict({
    store, groupId: a.groupId, codeItem: valid, requesterWebid: a.requesterWebid,
  });
  if (!limit.allow) {
    metrics?.record?.('group-code-redeem-refused-limit');
    return { error: limit.error ?? INVITE_LIMIT_REACHED, used: limit.used, max: limit.max };
  }

  // Wave B (SENSITIVE) — the peer path's copy of the cross-circle link proof check
  // (mirrors redeemMembershipCode): a presented per-circle address is recorded ONLY when
  // the joiner proved control of the key behind it. Deny-by-default; unproven ⇒ dropped.
  const verifiedCircleAddress = (a.circleAddress
    && verifyCircleLink({ groupId: a.groupId, address: a.circleAddress, memberRef: a.requesterWebid, proof: a.circleAddressProof })
    && await addressFreeFor(store, a.groupId, a.circleAddress, a.requesterWebid))
    ? a.circleAddress : null;

  // The joiner's name rides the redeem as `peerDisplay`. Two people may share a name in a circle (Frits
  // 2026-11-06: the name is for people; uniqueness stays on the key, and the members list tells two equal
  // names apart with a small number), so the redeem refuses no name.
  // Signing pubKey for the peer path — the joiner's authenticated identity
  // is `requesterWebid`, which the admin-side basis handler
  // (`makeHandleGroupRedeemRequest`) takes from the request's envelope, NOT
  // from a joiner-supplied claim: on a relay the sender's address, which is
  // their key; on NKN the key that signed the envelope (an NKN address is
  // only where someone is). A malicious joiner controls the request body
  // (code/shareCard/…) but neither of these, so they cannot bind another
  // member's key, and the joiner's signing pubKey IS `requesterWebid`.
  // Declared OUTSIDE the handle-claim section below, which it outlives (roster upsert reads it).
  const peerSigningPubKey = a.requesterWebid;

  // The same identity, again: no second membership row. Their pod access + display row are
  // still refreshed below (both idempotent, and a reinstalled joiner may have a new sealing key),
  // so the repeat is a no-op in the ledger and a refresh everywhere it is safe to be one.
  if (limit.already) {
    if (members && a.requesterWebid) {
      try {
        await members.addMember({
          webid: a.requesterWebid,
          pubKey: a.requesterWebid,
          ...(verifiedCircleAddress ? { circleAddress: verifiedCircleAddress } : {}),
        });
      } catch { /* best-effort, exactly as on the first redeem */ }
    }
    await grantKey({ webId: a.requesterWebid, sealingPublicKey: sealingKeyFor(a, verifiedCircleAddress, deriveSealingKey), groupId: a.groupId, metrics, podAgent: podAgentOf(a) });
    return {
      redemptionId: limit.already.id,
      codeId:       valid.id,
      groupId:      a.groupId,
      validUntil:   valid.source.expiresAt,
      alreadyRedeemed: true,
      _sync:        simulateSync(),
    };
  }

  // THE JOIN THIS ADMISSION SIGNS, built once: signed below, and kept on the redemption row, so a join the restore's hold
  // kept back (a restored device whose history has not answered) is signed from the row when it does (`signHeldJoins`)
  // NOBODY JOINS WITHOUT WHAT THEY BRING (core joinPair.js), signed by themselves: without it no member can ever check
  // their next person key, so from a later retire on the others keep an address this person left, and a lost device of
  // theirs is never shut out. Refused before any row, key grant or statement exists; every device that folds the join
  // checks the pair again.
  if (verifyJoinPair(a.joinPair, { circleId: a.groupId, memberWebid: a.requesterWebid }) === null) return { error: 'join-pair-missing' };
  const joinPayload = {
    // WHEN, by this device's clock (self-declared, signed): the Decisions screen counts the joins since a proposal from it,
    // as a shown hint only; nothing decides on it
    at: now,
    // A FUNCTION PROFILE, stated by THIS admin: only for a code the admin minted for a bot, and only when the
    // redeemer says it runs one. The fold reads it from this admin-signed join; a claim on an ordinary code says nothing.
    ...(valid?.source?.forFunction === true && a.profileKind === 'function' ? { kind: 'function' } : {}),
    // The handle the joiner presented, so every device that folds this join can name them — the redemption
    // row above carries it too, but only the admitting device ever holds that row. Self-asserted, like the
    // circle address; uniqueness within the circle is enforced at redemption, before this is emitted.
    ...(typeof a.peerDisplay === 'string' && a.peerDisplay ? { peerDisplay: a.peerDisplay } : {}),
    // The remote joiner's acceptance, forwarded from the redeem request (task #80). The admin signs the
    // join; the acceptance value is the joiner's — recorded verbatim, refused-at-fold when absent on a
    // rules-gated circle.
    ...(typeof a.rulesAccepted === 'string' && a.rulesAccepted ? { rulesAccepted: a.rulesAccepted } : {}),
    // WHAT THE JOINER BRINGS (core joinPair.js): whose phrase may speak for them, and their first person key
    joinPair: a.joinPair,
    // THE ADDRESS THIS ADMISSION ADMITS, as verified above (its proof checked): for a person whose key forked, the fold
    // hears again what this address signs from here, and only this address (rosterFold.js, the way back after a fork)
    ...(verifiedCircleAddress ? { circleAddress: verifiedCircleAddress } : {}),
  };
  // SERIALISED per (circle, name), so the bot-name check below and the write cannot interleave with a second
  // joiner of the same name; unrelated joins still run concurrently.
  const claimed = await withHandleClaim(store, a.groupId, a.peerDisplay, async () => {
    // A BOT'S NAME IS ITS OWN (a bot is addressed by its name in chat). People may share a name, but a joiner named
    // like a CURRENT bot of this circle (case-blind) is refused here, where the roster is: the roster fold checks a
    // member's later `member-props` but not a join's name, so this is the front door. `botNamesIn` is the host's
    // read of the folded roster's function members; absent, nothing is refused.
    if (typeof a.peerDisplay === 'string' && a.peerDisplay.trim() && typeof botNamesIn === 'function') {
      const want = a.peerDisplay.trim().toLowerCase();
      let bots = [];
      try { bots = (await botNamesIn(a.groupId)) ?? []; } catch { bots = []; }
      if (bots.some((b) => b && b.webid !== a.requesterWebid && typeof b.handle === 'string' && b.handle.trim().toLowerCase() === want)) {
        return { error: 'handle-taken', reason: 'handle-taken' };
      }
    }

    const [item] = await store.addItems([{
      type:       'membership-redemption',
      text:       `${a.requesterWebid} redeemed (via peer) membership code for ${a.groupId}`,
      source:     {
        groupId:        a.groupId,
        codeId:         valid.id,
        redeemedBy:     a.requesterWebid,
        redeemedAt:     now,
        // the join this admission signs (below), kept so a join the restore's hold kept back is signed later (`signHeldJoins`)
        joinPayload,
        expiresAt:      valid.source.expiresAt,
        confirmedBy:    from,
        channel:        'peer',
        // Signing pubKey (fan-out routing) — see note above; mirrors sealingPublicKey.
        ...(peerSigningPubKey ? { signingPublicKey: peerSigningPubKey } : {}),
        // joiner's mesh-consent token.
        // When true, admin propagates this peer's address to
        // other members (+ propagates other consenting members'
        // addresses to this joiner).  When false, the joiner
        // stays star-routed via admin.
        ...(a.shareCard ? { shareCard: true } : {}),
        ...(typeof a.peerDisplay === 'string' && a.peerDisplay ? { peerDisplay: a.peerDisplay } : {}),
        // The joiner's sealing public key (forwarded by the peer bridge) → the control-agent wraps
        // the group key to them. Admin-side: this is where the sealed household pod grants access.
        ...(a.sealingPublicKey ? { sealingPublicKey: a.sealingPublicKey } : {}),
        // Per-circle ADDRESS the joiner presents in THIS circle (identity step 5B/C) —
        // forwarded by the peer bridge, recorded ONLY when its cross-circle link proof verified.
        ...(verifiedCircleAddress ? { circleAddress: verifiedCircleAddress } : {}),
        // …and its PROOF (2026-08-02), so the ADMIN can relay this member's address on to the
        // other members — who verify it themselves rather than taking the admin's word.
        ...(verifiedCircleAddress ? { circleAddressProof: a.circleAddressProof } : {}),
        // …and the joiner's word for that address (`memberProof`), signed by the first person key their join pair brings,
        // checked here as every receiver checks it: what lets anyone's re-tell of this address count for a member who
        // missed the join
        ...(verifiedCircleAddress && verifyMemberProof({ circleId: a.groupId, memberWebid: a.requesterWebid, circleAddress: verifiedCircleAddress, memberProof: a.memberProof },
          verifyJoinPair(a.joinPair, { circleId: a.groupId, memberWebid: a.requesterWebid })?.personKey ?? null)
          ? { memberProof: a.memberProof } : {}),
        // Property layer — the joiner's disclosed persona properties (forwarded by the peer bridge).
        ...(a.personaProperties && Object.keys(a.personaProperties).length ? { personaProperties: a.personaProperties } : {}),
      },
      visibility: 'household',
    }], { actor: from });
    return { item };
  });
  if (claimed?.error) return claimed;
  const item = claimed.item;
  metrics?.record?.('group-code-redeemed-peer');
  // Populate the admin's MemberMap so the admin (and, via mesh-intro
  // propagation, other members) can fan out to the new joiner.  Best-effort.
  if (members && peerSigningPubKey) {
    try {
      await members.addMember({
        webid: a.requesterWebid,
        pubKey: peerSigningPubKey,
        ...(verifiedCircleAddress ? { circleAddress: verifiedCircleAddress } : {}),
        ...(a.personaProperties && Object.keys(a.personaProperties).length ? { personaProperties: a.personaProperties } : {}),
      });
    }
    catch { /* roster upsert is best-effort — never block the redeem */ }
  }
  // ALSO record this JOIN on the circle's membership spine (as `redeemMembershipCode` does). This is the
  // ADMIN's device confirming a REMOTE joiner, who is not here to sign — so the ADMIN signs `join` with their
  // own identity (author = admin, subject = the joiner). Admin authorship is sound: the admin is the authority
  // that validated the code + enforced the ceiling, and a join needs no authority in the fold anyway. Additive.
  const joinStatement = await emitSpine?.({ kind: 'join', circleId: a.groupId, subject: a.requesterWebid, actor: from, payload: {
    redemptionRef: item.id,
    ...joinPayload,
  } });
  // MEMBERSHIP FIRST, THE KEY FOLLOWS (as in the self redeem): the grant names the join it follows.
  await grantKey({ webId: a.requesterWebid, sealingPublicKey: sealingKeyFor(a, verifiedCircleAddress, deriveSealingKey), groupId: a.groupId, metrics, podAgent: podAgentOf(a), admittedBy: statementHashOf(joinStatement) });
  return {
    redemptionId: item.id,
    codeId:       valid.id,
    groupId:      a.groupId,
    validUntil:   valid.source.expiresAt,
    // The signed join itself, for the redeem reply: a joiner who LEFT (or was removed) no longer hears this circle's
    // fan, and its own fold still says "out" until a join after its exit reaches it. The statement travels with the act
    // that caused it; the joiner ingests it through its own membership rail (verified there, never trusted from here).
    ...(joinStatement && typeof joinStatement === 'object' && joinStatement.body && joinStatement.sig ? { joinStatement } : {}),
    _sync:        simulateSync(),
  };
}

/**
 * signHeldJoins(deps, {circleId, selfRef})
 *   — the joins this device admitted in `circleId` whose signing the restore's hold kept back, signed now. A restored
 *   device whose history in a circle has not answered signs nothing there (it would fork its address), so a newcomer it
 *   admitted meanwhile got a redemption row and a key but no `join`, and the roster is the fold over signed statements:
 *   every device that folds the lane later misses them. When the hold frees the lane, each redemption row this device
 *   confirmed (`confirmedBy` is its self there) that kept its `joinPayload` and whose redeemer no join, leave or evict on
 *   the lane names yet is signed with that same payload. Any of the three: a join by anyone (the joiner's own, another
 *   admin's, this one's on a second try) means it is done; a leave or an evict means the person left or was removed while
 *   the join was held, and a late join would come after it and admit them again. The rows live in the store, so a
 *   restart between the hold and the answer keeps them.
 *
 * @param {{rows: () => Promise<object[]>, laneBodies: () => object[], emitSpine: Function}} deps
 *   `rows`: the circle's membership-redemption items; `laneBodies`: the statement bodies on the circle's membership lane now
 * @returns {Promise<{signed: object[]}>}  the join statements signed (the emitter fans them)
 */
const DECIDING_KINDS = new Set(['join', 'leave', 'evict']);
export async function signHeldJoins({ rows, laneBodies, emitSpine }, { circleId, selfRef } = {}) {
  const signed = [];
  if (typeof circleId !== 'string' || !circleId || typeof selfRef !== 'string' || !selfRef || typeof emitSpine !== 'function') return { signed };
  let items = [];
  try { items = (await rows()) ?? []; } catch { items = []; }
  // a join, a leave or an evict naming the person: done, or they left or were removed while the join was held
  const decided = new Set((laneBodies() ?? []).filter((b) => DECIDING_KINDS.has(b?.kind) && typeof b.subject === 'string').map((b) => b.subject));
  for (const it of items) {
    const src = it?.source;
    if (src?.groupId !== circleId || src.confirmedBy !== selfRef) continue;
    const who = src.redeemedBy;
    if (typeof who !== 'string' || !who || decided.has(who)) continue;
    if (!src.joinPayload || typeof src.joinPayload !== 'object') continue;
    const st = await emitSpine({ kind: 'join', circleId, subject: who, actor: selfRef, payload: { redemptionRef: it.id, ...src.joinPayload } }).catch(() => null);
    if (st) { signed.push(st); decided.add(who); }
  }
  return { signed };
}

/**
 * leaveGroup(deps, {a, from})
 *   — revoke the leaver's pod ACL + rotate the group key (graceful:
 *   the leaver keeps content they already hold), then optionally delete the actor's own items + cancel any
 *   pending lend reminders. `from` is the leaving actor. The revoke is forced — see the note at the call:
 *   a departure is never refusable, so the ≥1-admin guard must not be what decides whether it rotates.
 *   The leave itself is the signed `leave` statement on the circle's membership lane: every reader asks the fold.
 *
 * @returns {Promise<{deletedItems, _sync}|{error}>}
 */
export async function leaveGroup({
  store, simulateSync, notifier, revokeKey, emitSpine,
}, { a, from } = {}) {
  if (typeof a.groupId !== 'string' || !a.groupId) return { error: 'groupId required' };

  // `followed`: this leave FOLLOWS a sibling's (2026-09-22) — the person already left on another device, whose
  // self-signed `leave` folded them out of the circle everywhere and whose custodian rotated the key. That statement is
  // what this device's fold reads too, so there is nothing to write here: no second statement (it would be refused —
  // the row is gone), no second rotation, no deleting.
  const followed = a.followed === true;
  if (followed) return { deletedItems: 0, followed: true, _sync: simulateSync() };

  // Sealed household pod: revoke the leaver's ACL + rotate the group key (forward secrecy) + drop
  // them from the MemberMap so fan-out stops. A self-leave is 'graceful' — the leaver keeps access
  // to content they already had on their device.
  //
  // WHY A LEAVE FORCES THE REVOKE. The key custodian refuses to remove the LAST ADMIN unless the caller
  // forces it, so that nobody can strip a circle of its last admin by removing them. A leave is not that
  // act. The person is walking out, and no layer here can refuse it: the signed `leave` goes onto the spine just
  // below, and the
  // roster fold answers a departure that empties the admin set by appointing a caretaker from whoever
  // remains — the circle is never stranded by a departure. So the guard could not keep the admin; it only
  // threw on the way past, and every layer above swallowed the throw. The leave reported success, the
  // group key was NOT rotated, and the departed admin went on opening new content — forward secrecy
  // failing on exactly the path where a circle changes hands. `force` carries the same meaning here as in
  // `removeMember` below: the caller holds its own authority for this revoke. There it is the admin gate;
  // here it is that the subject IS the actor.
  await revokeKey({ webId: from, force: true, policy: 'graceful', groupId: a.groupId });

  // ALSO record the LEAVE on the circle's membership spine. A leave is always self-authored (the fold only
  // honours a leave whose author IS its subject), so the acting device signs `leave` with its own identity
  // (author = subject = the leaver). It is the leave's only record: every reader asks the membership fold.
  // On a device that is not the person's point the leave is signed THERE: the emit hands it over and answers so, and
  // the leave is not applied here until it lands back — the caller hears that (`held`: the point is offline).
  const spine = await emitSpine?.({ kind: 'leave', circleId: a.groupId, subject: from, actor: from });
  const handed = spine?.forwarded === true ? { forwarded: true, held: spine.held === true } : {};

  let deleted = 0;
  if (a.deletePosts) {
    const myItems = (await store.listOpen({})).filter(i => i.addedBy === from);
    for (const it of myItems) {
      await store.removeItems([{ id: it.id }], { actor: from });
      // Also cancel any lend reminders the user had pending.
      if (notifier) {
        try { await notifier.cancel(`due:${it.id}`); } catch {}
      }
      deleted += 1;
    }
  }
  return { deletedItems: deleted, ...handed, _sync: simulateSync() };
}

/**
 * removeMember(deps, {a, from})
 *   — admin-only. Rotates the group key + re-seals history per policy (graceful|ban) via the injected
 *   revoke hook (`force` overrides the ≥1-admin guard — the op's own admin gate is the authority). `from` is
 *   the admin. The removal itself is the admin-signed `evict` statement on the circle's membership lane (below):
 *   every reader asks the fold.
 *
 * @returns {Promise<{revoked, policy, told, keyChange?}|{error}>}  `keyChange`, where the key side knows: 'changed',
 *   'not-changed' (the removal stands, the key did not move) or 'not-here' (another device's to change, or no key)
 */
export async function removeMember({
  store, members, revokeKey, isCircleAdmin, emitSpine, defaultGroupId = null, circleRoleOf = null, addressesOf = null,
}, { a, from } = {}) {
  const _groupId = a.groupId ?? defaultGroupId;
  if (!_groupId) return { error: 'groupId required' };
  if (!a.memberStableId && !a.memberWebid) {
    return { error: 'memberStableId or memberWebid required' };
  }
  // THE AUTHORITY QUESTION (M2, 2026-08-23) — asked of THIS CIRCLE, and failing closed.
  //
  // This used to read `members.resolveByWebid(from)`: the global MemberMap, which holds one role per
  // person with no circle in the key. Every device holds ITSELF there as admin of its own household,
  // so the gate answered "yes" for everybody and never refused anyone — an ordinary member and a
  // total stranger both got `{revoked: true}` back for removing someone from a circle they had no
  // standing in. It was also wrapped in `if (members)`, so a composition without a MemberMap skipped
  // the check entirely: absence failed OPEN, twice over.
  //
  // Now: the caller's role in this circle, from the circle's own projection, and no resolver means
  // no removal. The gate runs BEFORE `revokeKey` below — an unauthorised call must not rotate a key
  // on its way to being refused.
  if (typeof circleRoleOf !== 'function') return { error: 'authority-unavailable' };
  let role = null;
  try { role = await circleRoleOf({ circleId: _groupId, webid: from }); }
  catch { return { error: 'authority-unavailable' }; }
  if (!isCircleAdmin(role)) return { error: 'admin-only' };
  // Resolve the target's webid (webid === signing key). Prefer an explicit webid; fall back to a
  // stableId resolver if the MemberMap offers one.
  let memberWebid = a.memberWebid ?? null;
  if (!memberWebid && a.memberStableId && members && typeof members.resolveByStableId === 'function') {
    memberWebid = (await members.resolveByStableId(a.memberStableId))?.webid ?? null;
  }
  const policy = a.policy === 'ban' ? 'ban' : 'graceful';


  // ACTUALLY remove (not just record intent): tell the person, then rotate the group key + re-seal
  // history per policy + drop them from the MemberMap so the fan-out stops. Both steps below, in that
  // order — see why immediately inside.
  let revoked = false;
  let told = false;
  let keyChange = null;
  if (memberWebid) {
    // read before the evict: after it the row is gone, and with it what names the keys of her devices
    const known = typeof addressesOf === 'function' ? await Promise.resolve(addressesOf({ circleId: _groupId, webid: memberWebid })).catch(() => null) : null;
    // TELL THEM FIRST, THEN CLOSE THE DOOR. The EVICT statement is recorded on the circle's membership
    // spine — the admin authored the removal (their admin gate above is the authority) and signs it with
    // their own identity (author = admin, subject = the removed member); every device's roster fold
    // re-derives who may evict, deny-wins, from the same statements. Its fan carries `alsoTo: [subject]`
    // precisely so the person it is about learns it.
    //
    // THE ORDER IS THE POINT (2026-08-27, walked). `revokeKey` also drops the member from the MemberMap
    // — which is where their per-circle address lives. Emitting after it meant the fan had no address
    // for them, and routing over someone's GLOBAL key is refused by the privacy default, so the notice
    // was not merely late: `resolveMemberAddress` returned `blocked-by-setting` and nothing was sent.
    // The removed device showed an unchanged circle, an unchanged roster and a working composer, and
    // its console showed nothing at all, because nothing had reached it.
    //
    // Emitting first grants the removed member nothing: the statement is signed, the fold decides, and
    // the key they still hold for the next few milliseconds is one they already had. The failure modes
    // are not symmetric either — a notice sent whose rotation then fails is recoverable and every
    // device already folds them as out; a rotation with nobody told is the state we were shipping.
    //
    // NOTHING SIGNED IS NO REMOVAL. The statement is what every member's roster folds; without one (a restored device
    // whose history has not answered, no signer) they stay a member on every device, this one too. So the caller hears
    // `not-signed`, as for a role, and the key is left alone: changed now, it would shut out somebody the circle still
    // lists. A statement that was signed and did not reach them stands: every member folds it when it comes.
    // the decision rides the statement: the proposal that decided it and the settings version held (the receiver gate)
    const decided = { ...(typeof a.proposalId === 'string' && a.proposalId ? { proposalId: a.proposalId } : {}), ...(Number.isFinite(Number.parseInt(a.policyVersion, 10)) ? { policyVersion: Number.parseInt(a.policyVersion, 10) } : {}) };
    try { told = !!(await emitSpine?.({ kind: 'evict', circleId: _groupId, subject: memberWebid, ...(Object.keys(decided).length ? { payload: decided } : {}), actor: from })); }
    catch { told = false; }
    if (!told && typeof emitSpine === 'function') return { error: 'not-signed' };

    // Now close it: rotate the key + drop them from the MemberMap, so the fan-out stops and what comes
    // next is unreadable to them. `force` — an admin removal overrides the ≥1-admin guard for a
    // non-self target; the op's own admin gate above is the authority.
    keyChange = (await revokeKey({ webId: memberWebid, force: true, policy, groupId: _groupId, ...(known ?? {}) }))?.keyChange ?? null;
    revoked = true;
  }
  return { revoked, policy, told, ...(keyChange ? { keyChange } : {}) };
}

/**
 * acceptGroupRules(deps, {a, from})
 *   — RE-ACCEPTANCE after a rules change: the calling member signs that they stand on the circle's
 *   CURRENT rules version. Emits a `rules-accept` statement on the membership spine (self-subject:
 *   the fold ignores any authored for someone else) which supersedes the version on their signed
 *   join. Always the member's own act — an older acceptance is stale-but-valid, so nothing here is
 *   an obligation, and there is nothing to accept in a circle without HUMAN rules.
 *
 * @returns {Promise<object>} `{ok, rulesAccepted}` or `{error}`.
 */
export async function acceptGroupRules({ store, emitSpine }, { a, from } = {}) {
  if (typeof a?.groupId !== 'string' || !a.groupId) return { error: 'groupId required' };
  if (typeof from !== 'string' || !from) return { error: 'not-authenticated' };
  let latest = null;
  try {
    const rules = await store.listOpen({ type: 'group-rules' });
    for (const it of rules ?? []) {
      if (it?.source?.groupId !== a.groupId) continue;
      if (typeof it?.source?.rules !== 'object' || !it.source.rules) continue;
      if (!latest || (it.addedAt ?? 0) > (latest.addedAt ?? 0)
        || ((it.addedAt ?? 0) === (latest.addedAt ?? 0) && it.id > latest.id)) latest = it;
    }
  } catch { latest = null; }
  if (!latest || !hasHumanRules(latest.source?.rules)) return { error: 'no-rules-to-accept' };
  const current = Number.parseInt(latest.source?.version ?? latest.source?.rules?.version ?? 1, 10);
  const version = String(Number.isFinite(current) && current >= 1 ? current : 1);
  if (typeof emitSpine !== 'function') return { error: 'no-membership-rail' };
  const stmt = await emitSpine({
    kind: 'rules-accept', circleId: a.groupId, subject: from, actor: from,
    payload: { rulesAccepted: version },
  });
  if (!stmt) return { error: 'no-membership-rail' };
  return { ok: true, rulesAccepted: version };
}

/**
 * The fields a member may say about themselves on the lane. RE-EXPORTED from the kernel, not restated: this
 * was a second frozen copy that called itself "one place, shared with the fold's allowlist", and it proved the
 * point by going stale the moment `avatarThumb` landed in the fold and not here. The fold is where the list
 * binds, so the fold owns it.
 */
export { MEMBER_PROPS_FIELDS };
// The persona properties are a MAP (the persona's release for one circle — computed whole, media by sealed reference),
// compared whole against what the lane holds: the same `releaseUnchanged` the diff-gate memo has always used.
const isPlainMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const sameSaid = (k, laneValue, v) => (k === 'personaProperties'
  ? isPlainMap(laneValue) && releaseUnchanged(laneValue, v)
  : laneValue === v);

/**
 * WHAT A MEMBER SAYS, PER CIRCLE: one persona name everywhere, another only by choice (decision 2026-11-06, the join
 * fold's optional mask; Frits 2026-11-30). A circle with a name CHOSEN for it (`chosenHandleOf(circleId)`, off the
 * circle's registry record) hears that name and nothing else of the persona's names: neither the handle nor the
 * display name leaves the device for it. Every other circle hears `props` as given. Pure; the caller emits each group.
 * @param {{ circleIds: string[], props: object, chosenHandleOf: (circleId: string) => (string|null) }} args
 * @returns {Array<{ circleIds: string[], props: object }>}
 */
export function memberPropsPerCircle({ circleIds = [], props = {}, chosenHandleOf = () => null } = {}) {
  const plain = [];
  const masked = new Map();   // chosen name → its circles
  for (const cid of Array.isArray(circleIds) ? circleIds : []) {
    const chosen = chosenHandleOf(cid);
    if (typeof chosen === 'string' && chosen) {
      if (!masked.has(chosen)) masked.set(chosen, []);
      masked.get(chosen).push(cid);
    } else plain.push(cid);
  }
  const out = plain.length ? [{ circleIds: plain, props }] : [];
  for (const [handle, ids] of masked) out.push({ circleIds: ids, props: { handle } });
  return out;
}

/**
 * `member-props` — what a member says about THEMSELVES, on every roster they are on (2026-09-21; the note
 * `NOTE-member-props-on-the-membership-lane.md`, Fable's review). Replaces the admin-mediated persona-props side
 * wire and the card-on-a-message update road with the one road every roster fact takes: a self-subject statement
 * on the membership lane, signed with that circle's key, folded on every device (self-only, members-only, the
 * handle unique in the circle — `rosterFold.js`).
 *
 * ONE STATEMENT PER CIRCLE, carrying only the fields that differ from that circle's roster row as this device
 * holds it — the diff gate: an unchanged save appends nothing, and a circle joined later gets what it lacks. A
 * circle whose append fails is named and the loop goes on; the next save retries it.
 *
 * THE PICTURE, in two halves (narrowed 2026-09-23 from "never inline"). The lane is exempt from compaction —
 * `entryKinds.js` declares the membership kind `RETAIN.RECORD`, "the roster refolds from these — never drops" —
 * so anything said here is kept by every device for ever. That forbids an UNBOUNDED picture, not a bounded one.
 * A face (`avatarThumb`) rides inline, hard-capped at 4 KB and `data:image/` only, refused at the fold by every
 * receiver independently. The FULL-SIZE picture still rides by REFERENCE (`avatarRef`: a hash/path into the
 * item store) and waits on the media carrier.
 *
 * @param {object} deps
 * @param {Function|undefined} deps.emitSpine  the membership rail's appender (`{kind, circleId, subject, actor, payload}`)
 * @param {(circleId: string) => Promise<Array<object>>} deps.myRowIn  the circle's roster rows as this device holds them
 * @param {object} args
 * @param {string} args.from        the member (their webid — subject and actor)
 * @param {string[]} args.circleIds every circle to tell — pair circles included
 * @param {object} args.props       `{ handle?, displayName?, avatarRef? }` — the values now
 * @returns {Promise<{ok: true, emitted: string[], unchanged: string[], failed: string[]}|{error: string}>}
 */
export async function emitMemberProps({ emitSpine, myRowIn }, { from, circleIds = [], props = {} } = {}) {
  if (typeof emitSpine !== 'function') return { error: 'no-membership-rail' };
  if (typeof from !== 'string' || !from) return { error: 'not-authenticated' };
  const wanted = {};
  for (const k of MEMBER_PROPS_FIELDS) {
    if (k === 'personaProperties') { if (isPlainMap(props?.[k])) wanted[k] = { ...props[k] }; }
    else if (typeof props?.[k] === 'string' && props[k]) wanted[k] = props[k];
  }
  const emitted = []; const unchanged = []; const failed = [];
  for (const circleId of Array.isArray(circleIds) ? circleIds : []) {
    if (typeof circleId !== 'string' || !circleId) continue;
    let row = null;
    try { row = ((await myRowIn?.(circleId)) ?? []).find((m) => m && (m.webid ?? m.ref) === from) ?? null; } catch { row = null; }
    // The diff is against what the LANE holds for me in this circle (`row.said`, the fold's props) — never against the
    // merged row, whose display fields the local cache fills before any statement exists.
    const laneHas = row?.said && typeof row.said === 'object' ? row.said : {};
    const payload = {};
    for (const [k, v] of Object.entries(wanted)) {
      // an empty release where the lane never said anything is not a change; where it said something, it is a clear
      if (k === 'personaProperties' && !isPlainMap(laneHas[k]) && Object.keys(v).length === 0) continue;
      if (!sameSaid(k, laneHas[k], v)) payload[k] = v;
    }
    if (Object.keys(payload).length === 0) { unchanged.push(circleId); continue; }
    try {
      const stmt = await emitSpine({ kind: 'member-props', circleId, subject: from, actor: from, payload });
      if (stmt) emitted.push(circleId); else failed.push(circleId);
    } catch { failed.push(circleId); }
  }
  return { ok: true, emitted, unchanged, failed };
}
