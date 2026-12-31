/**
 * Pinboard skill definitions — `defineSkill` shape.
 *
 * Migrated 2026-05-04 from the legacy `(args, ctx) => result` shape to
 * the SDK-native `({parts, from, agent}) => Parts[]` shape.  Handlers
 * register on a real `core.Agent` and dispatch via
 * `core.taskExchange.handleTaskRequest`.
 *
 * Wire convention: each skill takes a single `DataPart` whose `data`
 * field carries the JSON args, and returns a JSON object that
 * SkillRegistry auto-wraps into a single `DataPart` on the way out.
 *
 * `from` carries the caller's identifier:
 *   - In production over A2A this is `claims.sub` (a WebID URL).
 *   - In direct-handler tests it's whatever the test passes (typically
 *     a WebID for parity).
 *
 * `resolveMember` lives in `@onderling/identity-resolver`'s
 * `buildIdentitySkills` and is registered alongside these by Agent.js.
 *
 * Pinboard V1 Phase 3 (2026-05-06) additions:
 *   - `postRequest` accepts `kind: 'ask'|'offer'|'lend'|'report'|string`
 *     (slots into `Item.type`) and `dueAt` (ms epoch, used by lend).
 *   - When `kind === 'lend'` AND `dueAt` is set AND a notifier is
 *     wired into the bundle, a return-reminder is scheduled via
 *     `notifier.scheduleBefore({ cancelKey: 'due:<itemId>' })`.
 *   - `markReturned({requestId})` cancels that reminder + completes
 *     the item.
 *   - blocking a person lives in the shell's own set (one set for the
 *     whole device); this app only READS it, through `scope.muted`.
 *
 * B★ B3 (2026-07-05) — the op-having skills that fit the pure-core shape are
 * now expressed as module-level `coreFn(scope, args, ctx)` functions wrapped by
 * `wireSkill(coreFn, op, { storeFor })` from `@onderling/sdk` (mirrors tasks-v0's
 * B2).  `wireSkill` decodes `ctx.parts` → `args` (the same DataPart-unwrap the
 * hand-written `dataArgs(parts)` did), validates `args` against the manifest
 * op's declared params, resolves the per-bundle `scope` via `storeFor(ctx)`,
 * then calls the core.  Pinboard has no per-call `bundleResolver` in the
 * single-bundle path (skills close over the `buildSkills` dep bag directly), so
 * `storeFor` returns that exact bag verbatim as `scope` — the byte-identical
 * analogue of B2's `bundleResolver(parts,{envelope,from})→circle`.  The
 * `getBundle` multi-group path is unchanged: `_buildScopedSkills` still rebuilds
 * the (now wireSkill-wrapped) array per group and delegates.
 *
 * Only the wireable universe — the ~33 skills that have a matching `manifest.js`
 * op — is in scope.  Of those, the ones whose op params would make `wireSkill`
 * THROW where a test pins a returned error (conflict class a), or whose real
 * args diverge from the op's declared params (class c), or that treat an
 * op-required param as optional/nullable (class b), stay hand-written below with
 * a one-line note.  The ~96 skills with NO manifest op also stay hand-written
 * (nothing for `wireSkill` to derive from).
 */

import {
  defineSkill, verifyCircleLink, isCircleAdminRole,
  CIRCLE_ADDRESS_ANNOUNCE_KIND, verifyCircleAddressAnnouncement, verifyCircleAddressAnnouncements,
  createSpineAppender, verifySpine, SPINE_STATEMENT_ITEM, foldRoster,
  verifyCeremonyReveal, isCeremonyKind as isCeremonyStatementKind, ceremonyRevealFacts, PERSON_KEY_KIND, verifyPersonKeyChain, memberStatusFrom,
  verifyJoinPair, foundingGivesId, memberProofVersion, encodeInviteUri,
} from '@onderling/core';
import { wireSkill } from '@onderling/sdk';
import { pinboardManifest } from '../../manifest.js';
import { sealingPublicKeyFromNetworkKey as deriveSealingKeyFromAddress } from '@onderling/pod-client';   // one sealing key family: the join grant wraps to the proven address's image
import { validateCanonical, isNoticeboardPost, isNoticeboardPostType, OFFERING_ASK_STATES } from '@onderling/item-types';

// Rows no listing hands out, whatever it is asked for: the admin's invite code (the code itself is in it) and the poster's
// record of who answered. Each is read where it is used (the invite and redeem paths; the poster's own reads).
const SECRET_ROW_TYPES = Object.freeze(['membership-code', 'post-answers']);
// The ONE release comparator (the disclosure home) — the roster gates its own writes on it so an
// unchanged "share to this circle" never touches the row, never acks a change, never announces one.
import { changedReleaseKeys } from '@onderling/agent-registry';
import { itemTreeFor, toWireRefEnvelope } from '@onderling/item-store';
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';
// The circle storage postures — one vocabulary, in the package that owns the persisted shape.
import { isCircleStoragePosture, normaliseCircleStoragePosture, posturePodUriRequired, postureHasSharedPod } from '@onderling/pod-routing';
// The circle fan-out CORE lives in the circles substrate now; pinboard injects its deps + helpers.
// The per-circle ADDRESS announce/record logic lives there too (same DI lift), as does the
// roster read (the persona-property write + the roster-updated fan retired 2026-09-22: the release is the member's own statement on the membership lane).
import {
  createCircleFanOut, recordCircleAddress, fanCircleAddresses,
  listCircleRoster, listCircleMembers,
  createGroupWithRules, createGroupV2,
  redeemMembershipCode as redeemMembershipCodeCore,
  verifyMembershipCodeForPeer as verifyMembershipCodeForPeerCore,
  leaveGroup as leaveGroupCore,
  acceptGroupRules as acceptGroupRulesCore,
  removeMember as removeMemberCore, removalAddressesOf,
  circleNamesFromRules,
} from '@onderling/circles';
import { validatePinboardItem, intentToCanonicalDraft } from '../lib/canonicalAdapter.js';

import { validateHandle, withHandleClaim } from '../lib/handle.js';
import { rosterCallerIsForeign, gateRosterReplyForPeer } from '../lib/rosterAccessGate.js';
import { resolveMemberAddress, makeFallbackReporter, ADDRESS_VIA } from '../lib/memberAddress.js';
import { kindWakes, assigneesOf } from '@onderling/item-store';

/** G13 — one reporter per process, deduping per (circle, member, reason) so the signal stays readable. */
let _fallbackReportHook = null;
/**
 * Let a HOST observe the structured fallback reports (2026-07-28) — the `blocked: true` ones are what
 * drive the chat's offer to enable the per-user fallback setting. Settable because the reporter is
 * per-process and the host arrives later; one hook, last-set wins, null to detach.
 */
export function setAddressFallbackReportHook(fn) {
  _fallbackReportHook = typeof fn === 'function' ? fn : null;
}
const _reportAddressFallback = makeFallbackReporter(undefined, {
  onReport: (info) => { try { _fallbackReportHook?.(info); } catch { /* host hook must never break a send */ } },
});
import { getPrivacyNotice } from '../lib/privacyNotice.js';
import { categoryFor, TAXONOMY } from '../lib/offeringsMatch.js';
import { findNearDuplicate } from '../lib/dupCheck.js';
import { deriveRoster, proveLinksAhead, boundAddressesOf, wordedLaneAddresses } from '../lib/deriveRoster.js';
// B4 — who has LEFT or been REMOVED from ONE circle. The rule lives in one place so the roster
// projection, the fan-out roster and the legacy MemberMap fallback cannot disagree about who is in.
// B5 — how many people ONE invite may admit: circle ceiling → per-invite choice → system cap,
// enforced at redemption on the side that issues the membership.
import {
  circleInviteCeiling, clampInviteMaxRedemptions, inviteMaxRedemptionsOf, redeemersOfCode,
  INVITE_LIMIT_REACHED, INVITE_REDEMPTION_SYSTEM_CAP,
} from '../lib/inviteCeiling.js';
import { startPodSignIn, completePodSignIn, signOutOfPod, podSignInStatus } from '../lib/podSignIn.js';
import { geocode } from '../lib/geocode.js';
import { resolve as resolveTargets, validateTarget, filterMuted } from '../lib/targetResolver.js';
import {
  validateInboundAttachment,
  persistInboundAttachment,
  toBroadcastShape,
  MAX_ATTACHMENTS_PER_POST,
} from '../lib/Attachments.js';
import { encodeContactCard, decodeContactCard } from '../lib/contactCard.js';

/**
 * Canonical circle-admin authority check (roles-authority reconciliation).
 *
 * A circle "admin" gate historically meant `role === 'admin' || role ===
 * 'coordinator'`. Rather than hand-comparing role strings at every gate (which
 * drifts and can't see custom roles), delegate to the canonical rank table in
 * `@onderling/core` (`Roles.js`): a caller has circle-admin authority when their
 * role outranks-or-equals `coordinator`. `roleRank` returns `undefined` for
 * unknown / missing roles, and `undefined >= n` is `false`, so unknown roles
 * fail closed — identical pass/fail set to the old inline comparison for the
 * five standard roles, plus any custom role registered at coordinator rank or
 * above is now correctly admitted. The predicate is core's `isCircleAdminRole`, the same one the menus that offer
 * these acts ask (basis `adminStateOf`), so an act is offered exactly where it is taken.
 */
const isCircleAdmin = isCircleAdminRole;
/** The rules row a joiner writes when the invite carried no circle name: its text, and the one thing `listMyCircles`
 *  must never read back as the name (it holds the circle's key). One definition for the writer and the reader. */
const mirroredRulesPlaceholder = (groupId) => `Rules for ${groupId} (mirrored from invite)`;
/** The circles already said to have no rules row here, once per START (the process): see `listMyCircles`. */
const RULES_ROW_SAID = new Set();

/**
 * Cross-pod ref soft cap on `postRequest({embeds: [...]})`. Eight
 * keeps the noticeboard card from overflowing while still allowing
 * "this offer touches several other items" use cases. A4 / V2
 * functional design §4b.
 */
// Parameter register (#36) — cross-pod embed soft cap per post (scope:device, kind:internal).
const MAX_EMBEDS_PER_POST = param({ key: 'pinboard.maxEmbedsPerPost', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 8 });

function validateEmbed(e) {
  if (!e || typeof e !== 'object') return 'embed-not-object';
  if (typeof e.type !== 'string' || e.type.length === 0) return 'embed-type-missing';
  if (typeof e.ref  !== 'string' || e.ref.length  === 0) return 'embed-ref-missing';
  return null;
}

/**
 * Where a circle's content lives. The vocabulary is `@onderling/pod-routing`'s — this file used to
 * declare its own copy in different words (`no-pod | centralised | decentralised`), which is what
 * made a circle mode read as unestablishable for three attempts: the journey set one field and the
 * provisioner gated on the other. One list now, and `posturePodUriRequired` carries the only rule
 * that ever differed between the values.
 */
function _validateStoragePolicy(storagePolicy, groupPodUri) {
  if (typeof storagePolicy === 'undefined' || storagePolicy === null) return null;
  if (typeof storagePolicy !== 'string') return 'storage-policy-not-string';
  if (!isCircleStoragePosture(storagePolicy)) return `storage-policy-unknown:${storagePolicy}`;
  if (posturePodUriRequired(storagePolicy)) {
    if (typeof groupPodUri !== 'string' || groupPodUri.length === 0) {
      return `storage-policy-needs-groupPodUri:${storagePolicy}`;
    }
  }
  return null;
}

function _buildStoragePolicy(storagePolicy, groupPodUri) {
  const policy = normaliseCircleStoragePosture(storagePolicy);
  return posturePodUriRequired(policy) ? { policy, groupPodUri } : { policy };
}

// Parameter register (#36) — default skill task timeout (scope:device, kind:internal).
const DEFAULT_TIMEOUT_MS = param({ key: 'pinboard.skillTimeoutMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 30_000 });
// Parameter register (#36) — lend return-reminder lead time (scope:device, kind:internal).
/** Default lead time for lend return reminders: 24 hours before dueAt. */
const DEFAULT_LEND_LEAD_MS = param({ key: 'pinboard.lendLeadMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 24 * 60 * 60 * 1000 });
/** Default channel id used to schedule lend reminders. Apps wire the channel into the notifier. */
const DEFAULT_LEND_CHANNEL = 'push';

/** Read the first DataPart's `data` from a Parts[] input. Defaults to `{}`. */
function dataArgs(parts) {
  if (!Array.isArray(parts)) return {};
  const dp = parts.find((p) => p?.type === 'DataPart');
  return dp?.data ?? {};
}

/**
 * Generate a fresh membership code — short, human-shareable string
 * (12 base64url chars ≈ 72 bits of entropy).  Used out-of-band as a
 * shared secret a new joiner presents to redeem their group proof.
 */
function _freshMembershipCode() {
  const bytes = new Uint8Array(9);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  const std = (typeof btoa === 'function') ? btoa(bin) : Buffer.from(bytes).toString('base64');
  return std.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

/**
 * Sync-envelope stub consumed by the chat-shell renderer (mirrors
 * folio's `simulateSync` so the `_sync` reply-envelope convention
 * works without a real pod-write round-trip).  Pure JS; no deps —
 * keeps `skills/index.js` portable per the node-portability
 * convention.
 */
function simulateSync() {
  return {
    plannedPaths:  [],
    durationMs:    0,
    bytesPushed:   0,
    bytesPulled:   0,
    conflictCount: 0,
    queueDepth:    0,
  };
}

/**
 * Decorate list items with `_lastSync` (epoch ms) so the chat-shell
 * renderer's per-row staleness badge has something to render.  Uses
 * the item's own `addedAt` as the most reasonable "freshness" stamp
 * we can produce without a real sync layer.  Items without an
 * `addedAt` get `Date.now()`.  Non-object entries are returned
 * unchanged.
 */
function decorateWithLastSync(items) {
  if (!Array.isArray(items)) return items;
  const now = Date.now();
  return items.map((it) => {
    if (!it || typeof it !== 'object') return it;
    return { ...it, _lastSync: it.addedAt ?? it.lastSentAt ?? now };
  });
}

/** Latest `kind: 'group-rules'` item for the given group. */
async function _findLatestGroupRules(store, groupId) {
  const all = await store.listOpen({ type: 'group-rules' });
  let latest = null;
  for (const it of all) {
    if (it.source?.groupId !== groupId) continue;
    if (!latest) { latest = it; continue; }
    const tsA = latest.addedAt ?? 0;
    const tsB = it.addedAt     ?? 0;
    if (tsB > tsA || (tsB === tsA && it.id > latest.id)) latest = it;
  }
  return latest;
}


/**
 * How much clock difference a REDEEM tolerates past a code's expiry.
 *
 * A different question from the one above, and it took an attack to see that they had been sharing a
 * constant. Redeeming asks *may this code still admit a stranger*, so 24 hours was not a grace — it was
 * the code's real lifetime, plus a day. Walked 2026-07-29 (S6/J-A6): an invite clamped to 15 minutes and
 * shouted into a café was still redeemable 16 minutes later, and at two hours with its own `expiresAt`
 * already past. The comment that justified it spoke about members "mid-handoff" being evicted — which
 * this path cannot do, because it is how people join, not how they stay.
 *
 * Two minutes is what clock skew actually needs.
 */
// Parameter register (#36) — redeem clock-skew tolerance past code expiry (scope:device, kind:internal).
const CODE_SKEW_MS = param({ key: 'pinboard.codeSkewMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 2 * 60 * 1000 });

/**
 * The ONE gate for "may this code be redeemed right now".
 *
 * Both redeem paths (the local skill and the peer/admin-side handler) used to carry their own copy of this
 * predicate. They agreed, which is the only reason the bug was one bug rather than two — and it is exactly
 * the drift `docs/conventions/shared-vocabularies.md` warns about. One function now, so a change to the
 * rule cannot land in one path and miss the other.
 *
 * A code with no `expiresAt` is refused rather than treated as eternal: an unstamped code is a malformed
 * one, and the safe reading of malformed is no.
 */
/**
 * B5 — the ONE ceiling check, shared by both redeem paths (the local skill and the admin-side peer
 * validator), for exactly the reason `codeRedeemableNow` above is shared: two copies of a rule are
 * two chances for a fix to land in one of them.
 *
 * Three answers, and the middle one is the interesting one:
 *   • `{ allow: true }`               — room left (or the ceiling is not reached yet).
 *   • `{ allow: true, already }`      — this identity has ALREADY redeemed this invite. An
 *     idempotent success: re-scanning a QR is a thing people do, and punishing it with a refusal
 *     teaches nothing while breaking a legitimate retry. `already` is their existing redemption
 *     item, so the caller can answer with the original id instead of writing a second audit row —
 *     the duplicate row found by J-A9, which nothing counting rows could tell from a second person.
 *   • `{ allow: false }`              — a NEW identity beyond what this invite permits. Refused here,
 *     on the device that would otherwise write the membership.
 *
 * A repeat by someone the circle no longer holds is not a repeat. `memberStatus` (the folded roster, the same read
 * `listGroupMembers` answers from, and the circle's removals) says which:
 *   • they LEFT → a JOIN again: `{ allow: true, rejoin }` — a new redemption and a new join statement, without a new
 *     slot (they were counted). Without it the leave stood: the joiner was told "joined" and nobody's roster showed
 *     them (ledger L193).
 *   • they were REMOVED → refused (`removed-from-circle`): an invite they kept does not undo an admin's removal; a
 *     new invite from an admin (a new code) is the way back.
 *   • a member, or a roster that cannot say → the idempotent answer, as before.
 *
 * @returns {Promise<{allow: boolean, already?: object, rejoin?: boolean, error?: string, used: number, max: number}>}
 */
async function inviteRedemptionVerdict({ store, groupId, codeItem, requesterWebid, memberStatus = null }) {
  const rulesItem = await _findLatestGroupRules(store, groupId);
  const ceiling = circleInviteCeiling(rulesItem?.source?.rules);
  const max = inviteMaxRedemptionsOf(codeItem, ceiling);
  let redemptions = [];
  try { redemptions = await store.listOpen({ type: 'membership-redemption' }); } catch { redemptions = []; }
  const redeemers = redeemersOfCode({
    redemptions, groupId, codeId: codeItem?.id ?? null,
  });
  const already = requesterWebid ? redeemers.get(requesterWebid) ?? null : null;
  if (already) {
    let status = null;
    if (typeof memberStatus === 'function') { try { status = await memberStatus(groupId, requesterWebid); } catch { status = null; } }
    if (status === 'left') return { allow: true, rejoin: true, used: redeemers.size, max };
    if (status === 'removed') return { allow: false, error: 'removed-from-circle', used: redeemers.size, max };
    return { allow: true, already, used: redeemers.size, max };
  }
  if (redeemers.size >= max) return { allow: false, used: redeemers.size, max };
  return { allow: true, used: redeemers.size, max };
}

function codeRedeemableNow(codeItem, now = Date.now()) {
  const expiresAt = codeItem?.source?.expiresAt;
  if (typeof expiresAt !== 'number' || !Number.isFinite(expiresAt)) return false;
  // Superseded by a rotation ⇒ done, whatever its own expiry said.
  if (typeof codeItem?.source?.supersededAt === 'number') return false;
  return now <= expiresAt + CODE_SKEW_MS;
}

/**
 * Latest `kind: 'membership-code'` item for the group whose
 * `expiresAt` is still in the future.  Returns null when no active
 * code exists (e.g. all expired).  Redemption applies its own small
 * clock-skew allowance — see `codeRedeemableNow`.
 */
async function _findLatestActiveCode(store, groupId) {
  const all = await store.listOpen({ type: 'membership-code' });
  const now = Date.now();
  const forGroup = all
    // a bound code is one person's, a bot code one bot's: neither is ever passed on as the circle's code
    .filter(i => i?.source?.groupId === groupId && !i.source?.boundTo && !i.source?.forFunction)
    .filter(i => (i.source.expiresAt ?? 0) > now);
  if (forGroup.length === 0) return null;
  // Latest issuedAt wins; tie-break on the item's ulid (monotonic
  // within the same ms) so back-to-back rotations resolve correctly.
  forGroup.sort((a, b) => {
    const tsDiff = (b.source.issuedAt ?? 0) - (a.source.issuedAt ?? 0);
    if (tsDiff !== 0) return tsDiff;
    return (b.id ?? '').localeCompare(a.id ?? '');
  });
  return forGroup[0];
}

/**
 * @param {object} args
 * @param {import('@onderling/item-store').ItemStore} args.store
 * @param {import('@onderling/offering-match').OfferingMatch} args.offeringMatch
 * @param {object} [args.notifier]                            optional Notifier (lend reminders)
 * @param {object} [args.members]                             optional MemberMap
 * @param {Set<string>} [args.muted]                          per-viewer mute set (local only)
 * @param {string} [args.localActor]                          this member's webid (used as recipient for lend reminders)
 * @returns {Array<object>} array of `defineSkill` definitions
 */
// Household sealed-pod membership hooks. Best-effort + gated: no-op without a control-agent (instances
// that don't run a sealed pod) or without the joiner's sealing public key. A failure here never breaks
// the membership audit — key management is recoverable, the redemption record is the source of truth.
async function grantPodAccess(controlAgent, { webId, sealingPublicKey, role = 'member', groupId, metrics, podAgent = null, admittedBy = null }) {
  if (!controlAgent || !sealingPublicKey || !webId) return;
  // Forward groupId so a per-circle control-agent ROUTER can route the grant to the right
  // circle's producer (basis runs one pinboard agent + N per-circle control agents). A
  // single (non-routing) control agent simply ignores the extra field.
  try { await controlAgent.addMember({ webId, publicKey: sealingPublicKey, role, groupId, ...(podAgent ? { podAgent } : {}), ...(admittedBy ? { admittedBy } : {}) }); }
  catch { metrics?.record?.('control-agent-grant-failed'); }
}
async function revokePodAccess(controlAgent, { webId, force = false, policy = 'graceful', groupId, metrics, addresses = null, othersAddresses = null }) {
  if (!webId) return null;
  let result = null;
  if (controlAgent) {
    // Rotate the content key (forward secrecy) + re-seal history per policy (graceful keeps the
    // departed's prior access; ban strips it). See packages/pod-client controlAgent.removeMember.
    // Routed per circle by the control-agent ROUTER (`groupId`), so this half was already local.
    try { result = await controlAgent.removeMember({ webId, force, policy, groupId, ...(addresses ? { addresses, othersAddresses: othersAddresses ?? [] } : {}) }); }
    catch (err) {
      result = { keyChange: 'not-changed' };
      metrics?.record?.('control-agent-revoke-failed');
      // BEST-EFFORT, BUT NOT SILENT. Key management is recoverable and the membership record is the
      // source of truth, so a failure here must not fail the leave/removal — that part is deliberate.
      // What was wrong was that it left NO trace a person could see: a counter nobody reads, and a
      // caller that gets the same `{ok}` back either way. A revoke that failed and a revoke that
      // worked were indistinguishable, while the difference between them is whether the departed
      // member can still open the circle's new content. Say what did not happen, by name.
      console.warn(
        `[pinboard] control-agent revoke failed for ${webId} in circle ${groupId ?? '(none given)'} `
        + `→ the group key was NOT rotated; the departed can still open new content:`,
        err?.message ?? err,
      );
    }
  }
  // B4 (2026-08-02) — what used to be here was `members.removeMember(webId)`, and it was the bug.
  // The MemberMap is ONE global display cache with no circle on a row, so dropping the departed
  // stopped fan-out in the circle they were removed from AND erased them everywhere else: removing
  // someone from one circle severed the relationship in every circle you shared with them. Fan-out
  // no longer reads that cache for membership anyway — it reads the per-circle trail projection
  // (`projectCircleRoster`), which folds the circle's own `leave`/`evict` statements for THAT circle.
  // So the coupling is kept and the collateral is gone.
  return result;
}

/**
 * Resolve a member roster to the recipient webids (everyone but `selfWebid`) and
 * fan a `chat.send` out to each. The single member-loop the circle `broadcast*`
 * skills share, so the roster filter, per-peer error capture, and the return
 * shape can't drift across them (E1 drift-guard).
 *
 * @param {object} a
 * @param {{list:()=>Promise<Array>}} a.members
 * @param {{send:(env:object)=>Promise<{ok?:boolean,reason?:string}>}} a.chat
 * @param {string|null} a.selfWebid     webid to omit from the fan-out (the sender)
 * @param {string} a.subtype            chat.send subtype
 * @param {string} a.threadId           chat.send threadId (the circle/group id)
 * @param {string} [a.body]             chat.send body (default '')
 * @param {object} [a.extras]           chat.send extras payload
 * @returns {Promise<{sent:number, attempted:number, errors:Array<{webid:string,reason:string}>}>}
 */
async function _fanOutToMembers({ members, chat, selfWebid, subtype, threadId, body = '', extras = {}, only = null }) {
  const list = await members.list();
  const allow = only instanceof Set ? only : (Array.isArray(only) ? new Set(only) : null);
  const webids = new Set();
  for (const m of list ?? []) {
    const w = typeof m === 'string' ? m : (m?.webid ?? m?.webId ?? null);
    if (!w || w === selfWebid) continue;
    if (allow && !allow.has(w)) continue;      // narrowed fan (e.g. reports → admins only)
    webids.add(w);
  }
  let sent = 0;
  const errors = [];
  await Promise.all([...webids].map(async (webid) => {
    try {
      const r = await chat.send({ toWebid: webid, subtype, threadId, body, extras });
      if (r?.ok) sent += 1;
      else errors.push({ webid, reason: r?.reason ?? 'unknown' });
    } catch (err) {
      errors.push({ webid, reason: String(err?.message ?? err) });
    }
  }));
  return { sent, attempted: webids.size, errors };
}

/**
 * Fan a circle chat message out to every other member over a host-injected RELIABLE
 * sender (`bundle.reliableSend` = basis's `sa.peer.sendTo(..., {guarantee:'hold-forward'})`),
 * instead of the bus-local `chat.send`. This is what lets a circle chat inherit the SAME
 * failover + offline hold-forward durable circle content already has: a member who is
 * briefly offline has the envelope HELD and delivered on their next presence signal
 * (`held:true`), which counts as a successful send — NOT a failure.
 *
 * The envelope is the conforming `circle-chat-message` wire shape the existing receiver
 * validates and renders — carrying a top-level `text` (the chat.send path emitted `body`,
 * which that receiver rejects), `circleId`, `msgId`, `ts`, `fromActor`. Dedup stays on
 * `msgId` at the receiver; ordering + persistence + catch-up are unchanged.
 *
 * Return shape mirrors `_fanOutToMembers` ({sent, attempted, errors}) so the delivery-state
 * classifier (`classifyFanOut`) is unaffected. A recipient with no resolvable address is an
 * honest `recipient-pubkey-unknown` (permanent) — same reason code chat.send produced.
 *
 * @param {object} a
 * @param {{list:()=>Promise<Array>, resolveByWebid:Function}} a.members
 * @param {(addr:string, envelope:object, opts?:object)=>Promise<any>} a.reliableSend
 * @param {string|null} a.selfWebid    webid to omit from the fan-out (the sender)
 * @param {object} a.envelope          the conforming circle-chat-message wire envelope
 * @returns {Promise<{sent:number, attempted:number, errors:Array<{webid:string,reason:string}>}>}
 */
async function _fanOutViaReliableSend({
  members, reliableSend, selfWebid, envelope, only = null, circleId = null, preferCircleAddress = false,
  allowFallback = false,
}) {
  const list = await members.list();
  const allow = only instanceof Set ? only : (Array.isArray(only) ? new Set(only) : null);
  const targets = new Map();      // primary routable address → { webid, candidates } (dedupe by address)
  const unresolved = [];
  for (const m of list ?? []) {
    const webid = typeof m === 'string' ? m : (m?.webid ?? m?.webId ?? null);
    if (!webid || webid === selfWebid) continue;
    if (allow && !allow.has(webid)) continue;  // narrowed fan (e.g. reports → admins only)
    // G13 step C — prefer the member's PER-CIRCLE address, so a relay no longer sees one identity across
    // every circle. `resolveMemberAddress` owns the ladder (circleAddress → pubKey → webid) so the two fan
    // paths cannot drift, and it REPORTS each fallback: that report is how we learn when step D (dropping
    // the fallback) is safe rather than a guess.
    const { addr, addrs, via } = await resolveMemberAddress(m, {
      circleId,
      preferCircleAddress,
      // Resolved per fan, not per boot: the user can flip the setting mid-session, and a send after the
      // flip must honour it. A `blocked` report (setting off, no circle address) still fires — it is the
      // only signal the setting is costing someone messages, and it is what drives the chat's offer.
      allowFallback: typeof allowFallback === 'function' ? allowFallback() === true : allowFallback === true,
      resolveByWebid: (w) => members.resolveByWebid(w),
      onFallback: _reportAddressFallback,
    });
    if (!addr) { unresolved.push(webid); continue; }
    // A member can hold a SET of proven per-circle addresses (a second device, a restored profile) —
    // the fan tries them IN ORDER, primary first, and stops at the first address that takes the
    // envelope (delivered or held). Sequential on purpose: one member, one delivery, fewest points.
    // Reached at their GLOBAL key (the person chose the fallback): the send goes person to person — never as my circle
    // address to their global key, which is neither a circle message nor a personal one, and which their reply in
    // kind would make the circle refuse. The circle statement inside is still signed by the circle key.
    const asPerson = via !== ADDRESS_VIA.CIRCLE;
    if (!targets.has(addr)) targets.set(addr, { webid, candidates: (addrs && addrs.length) ? addrs : [addr], asPerson });
  }
  let sent = 0;
  const errors = unresolved.map((webid) => ({ webid, reason: 'recipient-pubkey-unknown' }));
  // what happened to each recipient — delivered, HELD (counted as sent: queued for their next presence), failed or
  // without an address — so a statement that must arrive can say where it went (a probe that names its branch)
  const outcomes = unresolved.map((webid) => ({ webid, outcome: 'no-address' }));
  await Promise.all([...targets.values()].map(async ({ webid, candidates, asPerson }) => {
    let failure = null;
    let last = null;
    for (const addr of candidates) {
      try {
        // Circle-scoped: this traffic belongs to `circleId`, and the host constrains it to that circle's
        // connection points. pinboard names the CIRCLE and nothing else — which transports exist, and which of
        // them the circle rides, are not its business. → plans/NOTE-circle-scoped-routing.md
        const r = await reliableSend(addr, envelope, { guarantee: 'hold-forward', circleId, ...(asPerson ? { asPerson: true } : {}) });
        // held (offline → queued for hold-forward) AND delivered both count as sent; a send
        // that explicitly reports neither is the only genuine transient failure — try the member's
        // next proven address before giving up on them.
        if (r && r.held === false && r.delivered === false) {
          // the send's own reason when it gave one (`persona-no-connection`: this circle's persona has no socket of
          // its own) — the bubble says it; else the plain transient failure
          const why = typeof r.reason === 'string' && r.reason ? r.reason : 'not-delivered';
          failure = { webid, reason: why }; last = { webid, addr, outcome: why }; continue;
        }
        sent += 1;
        failure = null;
        last = { webid, addr, outcome: r?.held ? `held${r.reason ? `:${r.reason}` : ''}` : 'written' };   // written to the transport: a claim about this device, never about the recipient
        // Held because this circle has NO route it may use (its points cannot carry per-circle addressing
        // and the user has not accepted the fallback) — a standing fact, not a peer being briefly offline.
        // Report it as BLOCKED so it reaches the same offer the other blocked case does: holding silently
        // is indistinguishable from the app being broken, which is the failure we keep designing against.
        if (r?.held && r.reason === 'no-eligible-route') {
          _reportAddressFallback({ circleId, webid, via: 'blocked-by-transport', blocked: true });
        }
        break;
      } catch (err) {
        failure = { webid, reason: String(err?.message ?? err) };
        last = { webid, addr, outcome: 'threw' };
      }
    }
    if (failure) errors.push(failure);
    if (last) outcomes.push(last);
  }));
  return { sent, attempted: targets.size + unresolved.length, errors, outcomes };
}

// ── B★ B3 pure cores: (scope, a, ctx) → result ───────────────────────────────
//
// `scope`  the resolved per-bundle dep bag (what `buildSkills` closes over):
//          `{ store, members, notifier, muted, metrics, groupId,
//             chat, bundle, controlAgent, offeringMatch, localActor, … }`.
// `a`      the decoded args object (wireSkill's decodeArgs; identical to the old
//          `dataArgs(parts)` for the single-DataPart wire convention).
// `ctx`    the full core skill context — `{ from, parts, envelope, agent, … }`.
//
// These are byte-identical bodies of the former hand-written skills, with
// `dataArgs(parts)` → `a`, `from` → `ctx.from`, and closure deps → `scope.*`.
// Each keeps its own return-shaped guards (empty-string / business errors);
// wireSkill only pre-empts the MISSING op-required-param case (→ throw), which
// no test pins for these skills.

async function listMyRequestsCore(scope, a, ctx) {
  const { store } = scope;
  const open = await store.listOpen();
  const mine = open.filter((i) => i.addedBy === ctx.from);
  return { items: decorateWithLastSync(mine), _sync: simulateSync() };
}

async function cancelRequestCore(scope, a, ctx) {
  const { store, notifier, metrics } = scope;
  const [id] = await store.removeItems(
    [{ id: a.requestId }],
    { actor: ctx.from },
  );
  // Also cancel any lend reminder if one was scheduled.
  if (notifier) {
    try { await notifier.cancel(`due:${a.requestId}`); } catch {}
  }
  metrics?.record?.('cancel-request');
  return { id, _sync: simulateSync() };
}

/** A lend, in the current vocabulary: an offer whose kind says it comes back. */
function isLendItem(item) {
  return item?.type === 'offer' && item?.kind === 'lend';
}

async function assignLendCore(scope, a, ctx) {
  const { store } = scope;
  if (typeof a.itemId        !== 'string' || !a.itemId)        return { error: 'itemId required' };
  if (typeof a.borrowerWebid !== 'string' || !a.borrowerWebid) return { error: 'borrowerWebid required' };

  const current = await store.getById(a.itemId);
  if (!current)              return { error: 'not-found' };
  // A lend is `{type: 'offer', kind: 'lend'}` — what `canonicalAdapter` has produced since the
  // vocabulary refresh replaced supply-offer/demand-offer/lend-request with type+kind. This guard
  // still read the retired flat `type: 'lend'`, which nothing creates, so it refused every lend the
  // app itself had just written.
  if (!isLendItem(current)) return { error: 'not-a-lend' };
  if (current.completedAt)   return { error: 'already-returned', current };

  const claimResult = await store.claim(a.itemId, { actor: a.borrowerWebid });
  if (claimResult.error) {
    return { error: 'already-assigned', current: claimResult.current };
  }
  return { item: claimResult, by: ctx.from, _sync: simulateSync() };
}

async function getHolidayModeCore(scope, a, ctx) {
  // Holiday mode IS the coarse 'away' value of the person's `availability` property (their own profile).
  const me = (await scope.selfProfile?.get?.(ctx.from).catch?.(() => null)) ?? null;
  return { holidayMode: me?.availability === 'away' };
}

async function getGroupRulesCore(scope, a, ctx) {
  const { store } = scope;
  if (typeof a.groupId !== 'string' || !a.groupId) return { error: 'groupId required' };
  const all = await store.listOpen({ type: 'group-rules' });
  // Latest-wins: prefer addedAt (ms epoch), fall back to ULID
  // tiebreak.  Robust against sub-millisecond ULID collisions.
  let latest = null;
  for (const it of all) {
    if (it.source?.groupId !== a.groupId) continue;
    if (!latest) { latest = it; continue; }
    const tsA = latest.addedAt ?? 0;
    const tsB = it.addedAt     ?? 0;
    if (tsB > tsA || (tsB === tsA && it.id > latest.id)) latest = it;
  }
  return { rules: latest };
}

// WHAT THE FOLD OF ONE CIRCLE SAYS OF ONE SELF: their last exit, whether they are on the roster, an admin, and how many
// are in it. The circle list asks it for every circle, a write into one circle for that one (`myCircleExit`). The host
// may keep it per circle and asker until that circle changes (`membershipRead.kept`); null where the circle has no
// roster yet, which is never kept.
async function circleSaysOf(scope, gid, self) {
  const kept = typeof scope.membershipRead?.kept === 'function' ? scope.membershipRead.kept : (_gid, _self, run) => run();
  return kept(gid, self, async () => {
    let folded = null;
    const rows = await projectCircleRoster({
      store: scope.store, groupId: gid, circleSignerFor: scope.circleSignerFor, membershipRead: scope.membershipRead,
      selfSigner: scope.selfSigner ?? null, observeFold: (f) => { folded = f; },
    });
    const mine = Array.isArray(rows) ? rows.find((m) => (m?.webid ?? m?.id) === self) : null;
    const exit = folded?.lastExit?.[self] ?? null;
    return Array.isArray(rows) || exit
      ? { exit, onRoster: !!mine, admin: !!mine && isCircleAdmin(mine.role), ...(Array.isArray(rows) ? { members: rows.length } : {}) }
      : null;
  });
}

/** A self's exit from a circle, read from what the fold says of them: their last word is a leave (an admin's evict) and
 *  they are off its roster. `'left'`, `'removed'` or null. The circle list and a write's check read it the same. */
export function exitOfSays(says) {
  if (!says || says.onRoster) return null;
  return says.exit === 'leave' ? 'left' : (says.exit === 'evict' ? 'removed' : null);
}

/**
 * IS THIS MEMBER STILL IN, AFTER THE ADMISSION A KEY CHANGE FOLLOWS? The question every join's key grant asks again on
 * each recompute (a grant recomputed after a lost race must not put back someone removed meanwhile). Read from the SAME
 * fold as the invite verdict (projectCircleRoster: the roster plus each subject's last exit), placed in the membership
 * lane's own CAUSAL order (causalPlace over the statements the fold was given: an ancestry path in the deps-DAG, the same
 * on every device that has folded both; never a clock, never the fold's depth tiebreak):
 *   'out'  — their last exit (a leave or an eviction) comes AFTER `after`;
 *   'in'   — `after` is folded and no exit of theirs follows it (none at all, or the last one is before it);
 * `after` absent: the member's last folded join (the roster seed, a repeated redeem, a device's owner).
 * 'in' needs the named statement to be a join of THIS subject AND the subject on the folded roster (memberStatusFrom).
 * A member with no join at all (a founder, a seeded member) is 'in'; once removed the answer is null, not 'out' (no
 * admission to place the exit after): safe, the key change is not made. PRIVATE: no peer may ask it ('is X still in'
 * answered to a peer would be a disclosure about a third person).
 *   null   — it cannot be placed: `after` is not folded on this device yet, the exit is not held, or the exit and the
 *            admission are CONCURRENT (neither saw the other). The caller treats null as "cannot say": nothing written.
 */
async function memberStatusCore(scope, a) {
  const groupId = a?.groupId ?? scope.groupId;
  const webid = typeof a?.webid === 'string' && a.webid ? a.webid : null;
  const asked = typeof a?.after === 'string' && a.after ? a.after : null;
  if (!groupId || !webid) return { status: null, reason: 'args' };
  let folded = null; let statements = [];
  const rows = await projectCircleRoster({
    store: scope.store, groupId, circleSignerFor: scope.circleSignerFor, membershipRead: scope.membershipRead,
    selfSigner: scope.selfSigner ?? null, observeFold: (f, s) => { folded = f; statements = Array.isArray(s) ? s : []; },
  });
  if (!Array.isArray(rows) || !folded) return { status: null, reason: 'no-fold' };
  return memberStatusFrom({ folded, statements, webid, after: asked });
}

/**
 * A CIRCLE'S CURRENT BOTS by name, from its folded roster: `provenKind: 'function'` is the admitting admin's word, never
 * a member's own claim. The one rule both name doors ask: the admin at a join (`botNamesIn`) and `setMyHandle`.
 */
async function botNamesInCircle(scope, groupId, from) {
  const r = await listGroupMembersCore(scope, { groupId }, { from });
  return (r?.members ?? []).filter((m) => m?.provenKind === 'function' && typeof m.handle === 'string' && m.handle.trim())
    .map((m) => ({ webid: m.webid, handle: m.handle }));
}

async function listGroupMembersCore(scope, a, ctx) {
  // Thin wrapper: the full roster-read logic — the foreign-caller ALLOWLIST gate AND the
  // local-viewer release read — lives in `@onderling/circles` (`listCircleMembers`). Pinboard
  // injects the store, the MemberMap, the per-circle membership
  // projection, the shared exit helpers, and the foreign-caller + allowlist gate helpers,
  // and passes the parsed args + carrier context.
  const { store, members, groupId, localActor, circleSignerFor, membershipRead } = scope;
  // Thread the circle-scoped signer resolver into the projection so it can verify THIS device's own
  // circle-key↔ref binding when folding spine statements (see projectCircleRoster). `spineless`
  // (the rails' binding verifiers) folds TRAIL + display only — verifying a statement must never
  // recurse through the statement fold itself.
  const skipSpine = a?.spineless === true;
  // the spineless read folds the CEREMONY retirements unless asked not to (the ceremony rule's own read): they bind by
  // their root reveal against the plain trail, so folding them here recurses nowhere
  const withRetirements = skipSpine && a?.withRetirements !== false;
  const selfSigner = scope.selfSigner ?? null;
  const project = (circleSignerFor || membershipRead || selfSigner || skipSpine)
    ? ((a2) => projectCircleRoster({ ...a2, circleSignerFor, membershipRead, selfSigner, skipSpine, withRetirements }))
    : projectCircleRoster;
  const r = await listCircleMembers(
    {
      store, members, projectCircleRoster: project,
      rosterCallerIsForeign, gateRosterReplyForPeer,
    },
    { a, from: ctx?.from ?? null, localActor: scope.localActorIn ? scope.localActorIn(a?.groupId ?? groupId) : localActor, groupId },
  );
  // every address the fold ever bound, to a local caller (a peer's gated reply is a new list without it): the ask-back's read
  const bound = r?.members?.boundAddresses;
  return Array.isArray(bound) ? { ...r, bound } : r;
}

/**
 * The per-circle membership PROJECTION — one source, read by BOTH the roster skill
 * (`listGroupMembers`) and the circle FAN-OUT (`broadcastToCircle`).
 *
 * B1 fix (C2) — proof-derived membership: a circle's members are a PROJECTION of the
 * durable, signed `membership-redemption` trail, NOT `MemberMap.list()`. The MemberMap is a
 * lossy, GLOBAL display cache: it holds every member of every circle this device ever admitted (with no circle
 * key on the row), and it holds nothing for a circle whose members this device
 * learned from the trail alone — which is exactly a JOINER's view of the admin
 * (`recordRemoteRedemption` records only the joiner's own row; the admin is known
 * only through `confirmedBy`). `deriveRoster` starts FROM the trail and joins nothing in from outside it.
 *
 * @param {object} a
 * @param {{listOpen: Function}} a.store
 * @param {string} a.groupId
 * @returns {Promise<Array<object>|null>} the circle's members, or `null` when the
 *   circle has NO redemption trail (the caller keeps its pre-trail behaviour).
 */
export async function projectCircleRoster({ store, groupId, circleSignerFor, membershipRead, selfSigner = null, skipSpine = false, withRetirements = false, observeFold = null } = {}) {
  if (!store || typeof store.listOpen !== 'function' || !groupId) return null;
  let redemptions = [];
  // `groupId` narrows a routed store to this circle's stores; without it every open circle is read for rows dropped below
  try { redemptions = await store.listOpen({ type: 'membership-redemption', groupId }); } catch { redemptions = []; }
  const forGroup = (redemptions ?? []).filter((i) => i?.source?.groupId === groupId);
  // Founder(s) — the creator never redeems their own code, so a circle whose only member is its
  // creator has an EMPTY redemption trail and must still project that one member. Derived from the
  // circle's own durable record: the `group-rules` author (skipping the joiner-side MIRROR, whose
  // `addedBy` is the joiner — the joiner learns the admin through `confirmedBy` instead), plus a
  // peer-carried rules UPDATE's verified `updatedBy`.
  //
  // There is deliberately NO fallback to the MemberMap here. See the absence rule below.
  // FOUNDERS — the author of the creation whose facts give the circle's id (core foundingId.js), folded in by
  // `addGenesisFounders` below once the spine has been read. Nothing else founds: not who admitted people, not who
  // recorded a rules item (on a MIRRORED store `addedBy` is the local recorder, so every device read itself as the
  // founder). A device that does not hold the creation yet has no founder for the circle until the lane brings it.
  const founderWebids = new Set();
  const founderKinds = {};   // founder → 'function', from its own verified creation statement
  const founderFacts = {};   // founder → what their creation statement says: their proven address, their handle
  /**
   * Fold the circle's CREATION statement into the founder set: its author founded the circle only when the facts its
   * pair says (the founder's commitment, their first person key, the nonce) give the circle's id. A second creation, a
   * member's own `create`, a creation for an id someone chose: none gives the id, and none founds. A creation that gives
   * it can be said again, at any place in the lane, by a lost device of the founder: what the founder says there about
   * themselves (their address, handle and kind) counts only while every such creation says the same. When two disagree
   * none of it counts (deny-wins): no place in the lane, no hash and no order of reading says which one is real.
   */
  const founds = (b) => {
    const pair = verifyJoinPair(b?.payload?.joinPair, { circleId: groupId, memberWebid: b.author });
    return typeof pair?.nonce === 'string'
      && foundingGivesId(groupId, { founder: b.author, commitment: pair.commitment, personKey: pair.personKey, nonce: pair.nonce });
  };
  const foundingSays = new Map();   // founder → what their founding creations say about them; null once two disagree
  const addGenesisFounders = (bodies) => {
    for (const b of bodies ?? []) {
      if (b?.kind !== 'create' || typeof b.author !== 'string' || !b.author) continue;
      if (b.author !== b.subject) continue;                       // self-subject only
      if (!founds(b)) continue;
      founderWebids.add(b.author);
      // what the founder said about themselves: their per-circle address (proven like a joiner's; deriveRoster checks
      // the proof before it projects), the handle they go by, and a function profile's kind (the founder is the
      // circle's root authority, so the claim grants nothing it could not take)
      const p = b.payload && typeof b.payload === 'object' ? b.payload : {};
      const says = {
        ...(typeof p.circleAddress === 'string' && typeof p.circleAddressProof === 'string' ? { circleAddress: p.circleAddress, circleAddressProof: p.circleAddressProof, ...(typeof p.memberProof === 'string' ? { memberProof: p.memberProof } : {}) } : {}),
        ...(typeof p.peerDisplay === 'string' && p.peerDisplay ? { handle: p.peerDisplay } : {}),
        ...(p.kind === 'function' ? { kind: 'function' } : {}),
      };
      const seen = foundingSays.get(b.author);
      if (seen === undefined) foundingSays.set(b.author, says);
      else if (seen !== null && JSON.stringify(seen) !== JSON.stringify(says)) foundingSays.set(b.author, null);
      const agreed = foundingSays.get(b.author);
      const { kind = null, ...facts } = agreed ?? {};
      founderFacts[b.author] = { groupId, ...facts };
      if (kind === 'function') founderKinds[b.author] = 'function'; else delete founderKinds[b.author];
    }
  };
  // The circle's policy blob rides the same read: the LATEST rules item's `source.rules`
  // (same tie-break as _findLatestGroupRules) feeds the fold's rules gate on joins.
  let latestRulesItem = null;
  try {
    const rules = await store.listOpen({ type: 'group-rules', groupId });
    for (const it of rules ?? []) {
      if (it?.source?.groupId !== groupId) continue;
      if (typeof it?.source?.rules === 'object' && it.source.rules) {
        if (!latestRulesItem
          || (it.addedAt ?? 0) > (latestRulesItem.addedAt ?? 0)
          || ((it.addedAt ?? 0) === (latestRulesItem.addedAt ?? 0) && it.id > latestRulesItem.id)) {
          latestRulesItem = it;
        }
      }
      // NOTHING here confers founder authority any more — this read is for the POLICY BLOB alone
      // (`latestRulesItem`, whose `rules` feeds the fold's rules gate).
      //
      // What used to be here: `addedBy` off every rules item, plus a mirror's `updatedBy`. On a
      // mirrored store `addedBy` is the local recorder rather than the author, so a device could
      // read ITSELF as the circle's founder — and since `editGroupRules` derives its version from
      // the caller's input, a member's own rules write looked exactly like a creation. Founders now
      // come from the admission structure above, where a member cannot put themselves.
    }
  } catch { /* no rules item → the trail path still stands, and absence stays absence */ }

  // THE ABSENCE RULE (M1a, 2026-08-23) — no durable record of this circle means "I do not know",
  // never "fall back to everything I know globally".
  //
  // What used to be here: a member-map admin row conferred founder authority whenever the durable
  // sources yielded nothing. It was narrowed once (to fire only on empty) and that was not enough,
  // because empty is exactly the case it was wrong in. Every device holds ITSELF in its MemberMap
  // as `role: 'admin'` (of its own household), so the fallback made every device an implicit
  // founder of any circle whose founder it could not derive — measured on a plain three-person
  // circle where each device saw itself as admin and the other two correctly. Since the roster
  // seed, a device-set parcel can write that map, so it had also become wire-reachable.
  //
  // The architecture already said so: the roster is the fold of trail + spine, and the MemberMap
  // "never decides existence". It is a display cache; it is left-joined for names below and
  // decides nothing here.
  //
  // The check itself now runs AFTER the spine read below, because a brand-new circle's only record
  // IS a spine statement — its creation — and deciding "I have no record of this circle" before
  // reading the spine answered the question with half the evidence. That ordering is what kept a
  // creator locked out of the circle they had just made even once the statement was being written.

  // The membership SPINE — the per-author SIGNED statements (join/leave/evict) the roster folds
  // deterministically (identical on every device, no wall-clock). Verified on read: only a genuine,
  // untampered, chain-consistent statement for THIS circle folds. When present, `deriveRoster` folds these
  // ON TOP of the trail-derived roster (the pre-spine head); when absent, the trail projection stands alone.
  // AUTHOR RESOLUTION (circle-scoped signing): a statement signed with a per-circle key carries the member
  // ref as `payload.authorRef` — a CLAIMED binding that must be VERIFIED before the fold sees it, because the
  // fold's authority rules (founders, self-authored leave, admin evict) key on member refs. Verification, in
  // order: (1) THIS device's own binding via the injected `circleSignerFor` (covers every self-authored
  // statement on the device that wrote it — the whole live surface today); (2) the durable trail: a redemption
  // row whose proof-checked `circleAddress` matches the author (joiners), or `confirmedByCircleAddress`
  // (the admin as recorded on a joiner's trail). Unverifiable → the statement is IGNORED — the strengthen-only
  // fold means it can never corrupt who-is-in. A statement WITHOUT authorRef is legacy (author IS the ref).
  let selfBinding = null;
  // …and this device's OTHER selves there (`others`: each persona's own key in this circle, with its ref). A leave takes
  // the circle off the persona that was in it, so the circle's self here is the default afterwards: without these the
  // persona's own leave bound to nobody on its own device and was skipped, and the persona stayed on its own roster.
  let ownOthers = [];
  if (typeof circleSignerFor === 'function') {
    try {
      const r = await circleSignerFor(groupId);
      const id = r?.identity ?? r;
      if (id?.pubKey) selfBinding = { pubKey: id.pubKey, ref: r?.ref ?? id.pubKey };
      const others = typeof r?.others === 'function' ? await r.others() : r?.others;   // a function: asked only here, never per signing
      ownOthers = (Array.isArray(others) ? others : []).filter((o) => typeof o?.pubKey === 'string' && o.pubKey && typeof o?.ref === 'string' && o.ref && o.pubKey !== selfBinding?.pubKey);
    } catch (err) {
      // Said out loud: without its own per-circle key this device reads its own statements as someone else's.
      console.error(`[pinboard] no per-circle signer for ${groupId}: ${err?.message ?? err} — own statements will not bind to this device`);
      selfBinding = null;
    }
  }
  // THE SAME RULE FOR THE LEGACY STORE PATH: a device can always verify its OWN key. Where there is
  // no per-circle signer, statements are signed with the device's global identity, so `author` is
  // that pubKey while `subject` is the person's webid. Those are the same string in basis (webid IS
  // the signing address) and different strings wherever they are not — and the difference silently
  // cost a creator their own circle, because the genesis derivation compares author to subject.
  //
  // Attesting our own signature grants nothing: the fold still decides what the statement means. It
  // only lets this device say "that key is mine, and it speaks for this webid" about its own store —
  // exactly the carve-out `membershipBindingVerifier` already makes, for the same reason.
  if (!selfBinding && selfSigner?.pubKey && selfSigner?.ref) {
    selfBinding = { pubKey: selfSigner.pubKey, ref: selfSigner.ref };
  }
  const resolveAuthor = (body, pairs = {}) => {
    const claimed = body?.payload?.authorRef;
    if (typeof claimed !== 'string' || !claimed) {
      // Legacy: the author is already the member ref — UNLESS it is our own device key, which speaks
      // for our own webid. Without this the two are different strings wherever webid is not the
      // signing address, and every self-authored statement fails every author===subject test.
      if (selfBinding && body?.author === selfBinding.pubKey) return { ...body, author: selfBinding.ref };
      return body;
    }
    if (selfBinding && body.author === selfBinding.pubKey && claimed === selfBinding.ref) {
      return { ...body, author: claimed };
    }
    if (ownOthers.some((o) => o.pubKey === body.author && o.ref === claimed)) return { ...body, author: claimed };
    // A trail row can hold a SET of proven addresses (primary slot + the plural extras written by the
    // announce path) — a statement signed at ANY of them binds to the member, same trust as the
    // primary: every pair on the row was proof-verified before it was written. CEREMONY statements
    // (address-revoke) bind STRICTLY instead: only the row's ceremony address (the join-time,
    // phrase-derived key — custody D1) may author them, so a stolen device's key cannot revoke.
    const rowHolds = (address, extras, author) => address === author
      || (Array.isArray(extras) && extras.some((p) => p?.address === author && typeof p?.proof === 'string' && p.proof));
    // CEREMONY statements (address-revoke) bind by their ROOT REVEAL against the row's ceremony commitment
    // (core ceremonyCommitment.js): only the owner root — present only inside a ceremony, never on a
    // device — can sign one. The author key is whichever device ran the ceremony; it need not be on the row.
    // The set of ceremony kinds and what each reveal must cover live in core (ceremonyKinds.js), so this
    // door and the rail's verifier cannot disagree. A person-key announcement is SELF-SUBJECT and its
    // reveal covers the announced key; a malformed one (no key, no version) binds nowhere.
    const isCeremonyKind = isCeremonyStatementKind(body.kind);
    const facts = isCeremonyKind ? ceremonyRevealFacts(body) : null;
    const wellFormed = body.kind !== PERSON_KEY_KIND || (facts !== null && body.subject === claimed);
    // a founder's commitment is made from the creation's nonce, which their pair carries (core foundingId.js)
    const revealBinds = (pair) => !!pair?.commitment && wellFormed && verifyCeremonyReveal(body.payload?.reveal, {
      circleId: body.circleId, kind: body.kind, subject: body.subject, authorRef: claimed, commitment: pair.commitment, facts,
      nonce: typeof pair.nonce === 'string' ? pair.nonce : null,
    });
    for (const it of forGroup) {
      const src = it?.source ?? {};
      if (isCeremonyKind) {
        if ((src.redeemedBy === claimed || src.confirmedBy === claimed) && revealBinds(pairs[claimed])) return { ...body, author: claimed };
        continue;
      }
      if (rowHolds(src.circleAddress, src.circleAddresses, body.author)
        && src.redeemedBy === claimed) return { ...body, author: claimed };
      if (rowHolds(src.confirmedByCircleAddress, src.confirmedByCircleAddresses, body.author)
        && src.confirmedBy === claimed) return { ...body, author: claimed };
    }
    return null;   // claimed binding unverifiable on this device → ignore (never trust, never corrupt)
  };
  let spineStatements = [];
  let ceremonyRetirements = [];
  let joinPairs = null;
  let unheardJoins = null;   // joins left out below for their author's fork: what the joiner brought stands
  /** What each member brought when they joined (core joinPair.js), by the roster's own fold over `bodies`. */
  const joinPairsOf = (bodies) => foldJoins(bodies).joinPairs;
  const foldJoins = (bodies) => foldRoster(bodies, {
    founders: [...founderWebids, ...(bodies ?? []).filter((b) => b?.kind === 'create' && b.author === b.subject && founds(b)).map((b) => b.author)],
  });
  let trailAdmitted = null;   // the trail-only read: webid → the addresses their landed join or creation admitted
  let laterPersonKeys = [];   // …and the person keys said since, by their root's reveal: an older word ends there too
  let laneSaid = [];          // the trail-only read: what landed on the lane, for the addresses members said there
  let laneJoinPairs = null;   // …and what each member brought when they joined, by the same fold: their first person key
  if (skipSpine) {
    // TRAIL + display only (the binding verifiers' read): no statement fold, no spine store —
    // the trail carries the address facts a verifier needs, and reading the statements here
    // would recurse into the very verification that asked. The one exception: the CEREMONY retirements (address-
    // revoke, bound by the root's reveal against the plain trail's commitment — no recursion), so a retired address
    // still binds what it signed before it stopped (a re-key retires the address a person's history was signed with).
    // the PLAIN trail is what a ceremony statement is checked against, so it says whose phrase may speak for each member:
    // read off the statements this lane took in (each checked as it landed), never through their bindings again
    trailAdmitted = new Map();
    if (typeof membershipRead?.landed === 'function') {
      // `landed` hands each author as the MEMBER REF it signed as (its authorRef), the signing address beside it as
      // `authorKey`: so a founder's own creation gives its pair here too, and `author !== subject` means somebody else
      try {
        const landed = membershipRead.landed(groupId) ?? [];
        const folded = foldJoins(landed);
        const admits = (webid, a) => trailAdmitted.set(webid, [...(trailAdmitted.get(webid) ?? []), a]);
        for (const b of landed) {
          // a founder never joins: each landed creation that gives the id speaks for the address it was written from
          // (two that disagree give the ROW no address, and each still binds what its own key signed)
          if (b?.kind === 'create' && b.author === b.subject && founds(b) && b.payload?.circleAddress === b.authorKey) {
            founderWebids.add(b.author);
            admits(b.author, { address: b.authorKey, proof: b.payload.circleAddressProof, memberProof: b.payload.memberProof });
          }
          if (b?.kind === 'join' && b.hash && folded.lastJoinBy?.[b.subject] === b.hash && typeof b.payload?.circleAddress === 'string') admits(b.subject, { address: b.payload.circleAddress });
        }
        laneSaid = landed;
        laneJoinPairs = folded.joinPairs;
        if (!withRetirements) joinPairs = folded.joinPairs;
      } catch { joinPairs = null; }
    }
    if (withRetirements && typeof membershipRead?.ceremony === 'function') {
      try {
        const said = (await membershipRead.ceremony(groupId))?.bodies ?? [];
        ceremonyRetirements = said.filter((b) => b?.kind === 'address-revoke');
        laterPersonKeys = said.filter((b) => b?.kind === 'person-key');
      } catch { ceremonyRetirements = []; laterPersonKeys = []; }
    }
    // …and the address a member SAID on this lane themselves (a re-key's introduction), as the full read folds it. The
    // roster shows it from that statement; this read knew it only from the live announce, so a member who missed the
    // announce showed the address and refused all it signed, a leave too. `landed` is not read against a later
    // retirement's cut, so a statement is taken only on a word that VERIFIES at the member's current person key (the
    // person keys said since over the key each member joined with), and never from an address a retirement names
    // (`wordedLaneAddresses`). No person key known: nothing.
    if (trailAdmitted) {
      for (const b of wordedLaneAddresses(laneSaid, { personKeyStatements: laterPersonKeys, joinPairs: joinPairs ?? laneJoinPairs, retirements: ceremonyRetirements, circleId: groupId })) {
        trailAdmitted.set(b.subject, [...(trailAdmitted.get(b.subject) ?? []), { address: b.payload.address, proof: b.payload.proof, memberProof: b.payload.memberProof }]);
      }
    }
  } else if (typeof membershipRead === 'function') {
    // THE RAIL (the membership rider): statements live on the DEVICE LOG's membership lane — the injected
    // reader returns VERIFIED bodies with the key↔ref binding already resolved. Two fold-side gates apply
    // HERE (where the trail rows are at hand), per the join-proof decision:
    //   • a SELF-authored join must carry `payload.redemptionRef` naming an existing redemption row for the
    //     same subject — deny-favouring: a row that hasn't arrived yet defers the join to the next read;
    //   • a join authored by SOMEONE ELSE is passed on to the fold, which admits it only when its author is an
    //     admin AT THAT CAUSAL POINT (`canAct`, as for role and evict — Frits 2026-09-24, L127: any admin may
    //     re-admit someone who left). This was founders-only, so a promoted admin could never re-admit anyone.
    try {
      const { bodies, forkedKeys } = await membershipRead(groupId);
      addGenesisFounders(bodies);          // creation first: the join filter below reads the result
      // A FORKED KEY'S ACTS ON OTHERS (an admission, a removal, a role change) signed at or after its fork do not count;
      // the person stays, their own acts stand. Judged by causal place, so every device folds the same (the rail names
      // the forked keys and the parents they forked off; the host's judge reads the place).
      const stands = typeof membershipRead.forkedActJudge === 'function'
        ? membershipRead.forkedActJudge({ forkedKeys, statements: bodies ?? [] }) : () => true;
      unheardJoins = (bodies ?? []).filter((b) => b.kind === 'join' && b.author !== b.subject && !stands(b));
      spineStatements = (bodies ?? []).filter((b) => {
        // a statement of the phrase is not that key's act: its reveal was checked at the rail, whoever's key is on the
        // envelope. By KIND: a field on the payload is the signer's to add
        if (b.author !== b.subject && !isCeremonyStatementKind(b.kind) && !stands(b)) return false;
        if (b.kind !== 'join') return true;
        if (b.author === b.subject) {
          const ref = b.payload?.redemptionRef;
          return typeof ref === 'string' && !!ref
            // an admission, never an announced address: that row says where somebody is, not that they were let in
            && forGroup.some((it) => it.id === ref && it?.source?.redeemedBy === b.subject && it.source.channel !== 'announce');
        }
        return true;   // the fold decides, by the author's authority at that depth
      });
    } catch { spineStatements = []; }
  } else {
  try {
    const spineItems = await store.listOpen({ type: SPINE_STATEMENT_ITEM });
    const held = [];
    for (const it of spineItems ?? []) {
      if (it?.source?.groupId !== groupId) continue;
      const stmt = it?.source?.statement;
      const v = stmt && verifySpine(stmt, { expectedCircleId: groupId });
      if (v && v.ok) held.push(v.body);
    }
    // the joins first: a ceremony statement is checked against what its member brought when they joined
    spineStatements = held.filter((b) => !isCeremonyStatementKind(b.kind)).map((b) => resolveAuthor(b)).filter(Boolean);
    const pairs = joinPairsOf(spineStatements);
    spineStatements.push(...held.filter((b) => isCeremonyStatementKind(b.kind)).map((b) => resolveAuthor(b, pairs)).filter(Boolean));
    // A log-less composition writes its spine to the STORE, so the creation statement arrives here
    // rather than on the lane. Same corroboration, same result — otherwise a circle's creator would
    // hold it only in compositions that happen to have a device log.
    addGenesisFounders(spineStatements);
  } catch { spineStatements = []; }
  }

  // NO RECORD AT ALL ⇒ NO ANSWER. Now that both the trail and the spine have been read: no
  // admissions, no derivable founder, and no creation statement means this device genuinely does not
  // hold this circle — and the honest answer to that is nothing, for every caller.
  if (forGroup.length === 0 && founderWebids.size === 0) return null;

  // the link proofs the fold will check, checked first with the thread given back between them (the fold is synchronous)
  await proveLinksAhead({ redemptions: forGroup, founderWebids: [...founderWebids], founderFacts, spineStatements });
  const rosterArgs = {
    redemptions: forGroup,
    founderWebids: [...founderWebids],
    founderKinds,
    founderFacts,
    // Authoritative ONLY on the rail path: its statements carry verified per-circle-key bindings. The
    // legacy store path keeps the pre-rider semantics until pinboard dissolves.
    foldAuthoritative: typeof membershipRead === 'function',
    // the trail-only read (a binding verifier's) sees no statement, so it keeps the announced addresses it is asked about
    announcedRowsAdmit: skipSpine,
    trailAdmitted,
    laterPersonKeys,
    circleId: groupId,
    selfRef: selfBinding?.ref ?? null,
    rules: latestRulesItem?.source?.rules ?? null,
    // The CURRENT rules version (monotonic integer: createGroupV2 starts at 1, updateGroupRules
    // increments). The fold's rules gate derives its valid set {1..current} from it.
    rulesVersion: latestRulesItem?.source?.version ?? latestRulesItem?.source?.rules?.version ?? null,
    // The signed spine deltas fold ON TOP of the trail head (the cutover model — no data migration).
    spineStatements,
    ceremonyRetirements,
    earliestCut: typeof membershipRead?.earliestCut === 'function' ? (address, cuts) => membershipRead.earliestCut(groupId, address, cuts) : null,
    joinPairs,
    unheardJoins,
    // The fold's compaction verdict goes back to the rail (L121): only on the rail path, only when the fold names
    // something, fire-and-forget — a read never waits on a write.
    onFolded: (folded) => {
      if (typeof membershipRead?.compact === 'function' && Array.isArray(folded?.superseded) && folded.superseded.length) membershipRead.compact(groupId, folded.superseded).catch(() => {});
      // a caller that needs more of the fold than the rows (the invite verdict: each subject's last exit)
      if (typeof observeFold === 'function') { try { observeFold(folded, spineStatements); } catch { /* a reader never breaks the read */ } }
    },
  };
  // THE GOVERNED GATE (the circle's "who decides" at the receiver): the host says first whether this circle needs one
  // at all (no rule in its settings chain ever asked a vote for a removal or a role change: no gate, one fold, as
  // before). Where it does, the roster is folded once WITHOUT the gate (the members a proposal's tally counts), then
  // with it: a removal or role change that skipped the vote never takes effect. A property on the reader, like
  // `compact`, so nothing between here and the fold learns a new name.
  let gateBuilder = null;
  if (typeof membershipRead?.governedGateFor === 'function') {
    try { gateBuilder = await membershipRead.governedGateFor(groupId); } catch { gateBuilder = null; }
  }
  if (typeof gateBuilder === 'function') {
    const firstPass = deriveRoster(Object.assign({}, rosterArgs, { onFolded: null }));
    let governedGate = null;
    try { governedGate = await gateBuilder(firstPass); } catch { governedGate = null; }
    // the circle's rule is KNOWN to need a vote here: a gate that could not be built holds every governed change back
    // (fail closed) until the next read can judge it; a person's own acts never ask it
    if (typeof governedGate !== 'function') governedGate = () => false;
    return withBoundAddresses(deriveRoster(Object.assign({}, rosterArgs, { governedGate })), rosterArgs);
  }
  return withBoundAddresses(deriveRoster(rosterArgs), rosterArgs);
}

/**
 * The rows, carrying every address the fold ever bound (`boundAddresses`, deriveRoster.js `boundAddressesOf`) on the
 * array itself: one read, one cache. Not a row, so nothing that maps the rows carries it; `listGroupMembers` says it to
 * a local caller as `bound`, never to a peer (a gated reply is a new list).
 */
function withBoundAddresses(rows, args) {
  if (!Array.isArray(rows)) return rows;
  Object.defineProperty(rows, 'boundAddresses', { value: boundAddressesOf({ ...args, rows }), enumerable: false });
  return rows;
}

async function respondToItemCore(scope, a, ctx) {
  const { chat, store, members, bundle } = scope;
  if (!chat) return { error: 'chat-not-wired' };
  if (typeof a.itemId !== 'string' || !a.itemId) return { error: 'itemId required' };
  if (typeof a.body !== 'string' || !a.body) return { error: 'body required' };

  // Look up by direct id first (single-agent path), then fall
  // back to the cross-agent path: the substrate mirror writes
  // incoming broadcasts with a fresh ULID +
  // `source.requestId === <broadcast-id>`.
  let post = await store.getById(a.itemId);
  if (!post) {
    const open = await store.listOpen({});
    post = open.find(i => i?.source?.requestId === a.itemId) ?? null;
  }
  if (!post) return { error: 'not-found' };

  // Resolve the post-author's pubKey from the broadcast metadata
  // (substrate mirror writes `source.fromPubKey`) or from MemberMap.
  let toPubKey = post.source?.fromPubKey ?? null;
  let toWebid  = post.source?.from ?? post.addedBy ?? null;
  let toStableId = null;
  // A post read from its circle's own store names its poster by webid only (no carrier stamped a sender key on it):
  // the poster's key is on the circle's roster, which is where a co-member's address is known.
  let sendTo = null;   // where the answer travels, when it is not `toPubKey` (a circle post: the poster's circle address)
  const circleOfPost = post.source?.groupId
    ?? (Array.isArray(post.source?.targets) ? post.source.targets.find((t) => t?.kind === 'group' && typeof t.groupId === 'string')?.groupId : null)
    ?? null;
  // WHO answers: an op that names an ITEM, not a circle, arrives as the device's general self — but the answer belongs to
  // the self this device is in the POST's circle (a persona in its own circle). That self reads the roster, claims, and
  // the 1:1 answer leaves AS it: as the general self it would not find the poster on a persona's roster, and its key in a
  // persona's circle would tie the two together. A foreign caller stays who they are.
  const asSelf = (circleOfPost && ctx.from && ctx.from === scope.localActor && typeof scope.localActorIn === 'function')
    ? scope.localActorIn(circleOfPost) : ctx.from;
  const sendAs = asSelf && asSelf !== ctx.from ? asSelf : null;
  if (toWebid && circleOfPost) {
    try {
      const roster = (await listGroupMembersCore(scope, { groupId: circleOfPost }, { from: asSelf }))?.members ?? [];
      const row = roster.find((m) => m && m.webid === toWebid);
      // the answer goes to the poster's address IN this circle (the circle's traffic), never their person key; the
      // person key stays what the shell opens the thread under
      sendTo = row?.circleAddress ?? null;
      if (!toPubKey) toPubKey = row?.pubKey ?? row?.circleAddress ?? null;
    } catch { /* not on the roster: no address, and no guess */ }
  }
  // A circle post whose poster has NO address in that circle yet (no announce reached this device): refused here, with
  // its reason, rather than sent to their person key (the person path) or as circle traffic to a person key (which their
  // circle refuses: "delivered", never applied). The shell says why; their next announce makes the answer possible.
  if (circleOfPost && toWebid && !sendTo) return { error: 'no-circle-address' };
  // the contact book only for a post that names no circle — a circle post's poster is known by its roster
  if (toWebid && !circleOfPost) {
    const peer = await bundle?.contacts?.get?.(toWebid);
    toStableId = peer?.stableId ?? null;
    if (!toPubKey) toPubKey = peer?.pubKey ?? null;
  }

  // Soft-claim locally so it shows in the requester's listMyRequests
  // when the broadcast loops back (substrate mirror writes their copy).
  try { await store.claim(a.itemId, { actor: asSelf }); } catch { /* race-OK */ }

  // The answer is threaded under the POSTER's request id (a mirror copy names it as `source.requestId`) — the poster's
  // device holds that id, files the DM under its own request, and records who answered (`recordResponse`).
  const threadId = post.source?.requestId ?? post.id;

  // Send the chat message.
  const r = await chat.send({
    toStableId,
    toWebid,
    toPubKey: sendTo ?? toPubKey,
    threadId,
    body:     a.body,
    subtype:  'chat-message',
    ...(sendAs ? { sendAs } : {}),
    // an answer to a CIRCLE post is that circle's traffic (its self, its points), never the person path
    ...(circleOfPost ? { circleId: circleOfPost } : {}),
  });
  if (!r.ok) return { error: r.reason };

  // `toPubKey` names the poster so the shell can open (and persist into) the contact thread the
  // reply starts — the answer to a post is a 1:1 conversation with its author.
  return { ok: true, threadId, itemId: r.itemId, toPubKey };
}

async function signOutOfPodCore(scope, a, ctx) {
  const { bundle, metrics } = scope;
  const r = await signOutOfPod({ bundle });
  metrics?.record?.('pod-sign-out');
  return r;
}

async function addContactCore(scope, a, ctx) {
  const { bundle, metrics } = scope;
  if (!bundle?.contacts) return { error: 'no-contacts' };
  if (typeof a.webid !== 'string' || !a.webid) return { error: 'webid required' };
  try {
    // The op's `name` (the manifest's word, what `/add-contact --name` sends) IS the contact's
    // `displayName` — the field the book keeps and every list shows. Passed through as `name` it was
    // dropped by the member map's whitelist, and a contact added by the assistant showed its key.
    const { name, ...rest } = a;
    const record = (typeof name === 'string' && name.trim() && !rest.displayName) ? { ...rest, displayName: name.trim() } : rest;
    const m = await bundle.contacts.addContact(record);
    metrics?.record?.('contact-added');
    return { contact: m };
  } catch (err) {
    return { error: err?.message ?? String(err) };
  }
}

/**
 * B★ B3 (Workstream B) — the single source of truth for the wireable pinboard
 * ops: opId → pure `(scope, args, ctx) → result` core.  BOTH projections read
 * from here:
 *   • the WIRE route — `buildSkills`'s `wire(id, …)` wraps `PINBOARD_CORES[id]`
 *     with `wireSkill(core, op, { storeFor })` and registers it as a `defineSkill`.
 *   • the LOCAL route — `createPinboardService().callSkill` calls `PINBOARD_CORES[id]`
 *     directly (no synthetic `DataPart` round-trip).
 * The `local ≡ wire` fitness test (`test/localWireFitness.test.js`) asserts this
 * set stays in lock-step with the manifest ops + the wire registrations.
 */
export const PINBOARD_CORES = Object.freeze({
  listMyRequests:   listMyRequestsCore,
  cancelRequest:    cancelRequestCore,
  assignLend:       assignLendCore,
  getHolidayMode:   getHolidayModeCore,
  getGroupRules:    getGroupRulesCore,
  listGroupMembers: listGroupMembersCore,
  memberStatus: memberStatusCore,
  respondToItem:    respondToItemCore,
  signOutOfPod:     signOutOfPodCore,
  addContact:       addContactCore,
});

/**
 * Assemble the per-bundle `scope` dep bag `wireSkill` hands each core — the ONE
 * shape both `buildSkills` (wire route) and `createPinboardService` (local route)
 * use, so the direct-core call and the wire call operate on an IDENTICAL scope.
 * `groupId` is defaulted exactly as the single-bundle path always did
 * (`explicitGroupId ?? offeringMatch?.group ?? null`).
 */
export function buildPinboardScope(deps = {}) {
  const {
    store, offeringMatch, notifier, members, controlAgent,
    muted, localActor, groupId: explicitGroupId, dataLocationConfig, chat, metrics, bundle, circleSignerFor, membershipRead,
    selfWebidFor = null, selfProfile = null,
  } = deps;
  // This device's own key paired with the webid it speaks for, for reading back statements this same composition
  // wrote with the global identity (`author` a pubKey, `subject` a webid). Only where there is no per-circle
  // signer is the bundle's key the one that signs; with one, the bundle key is never guessed in its place.
  const selfSigner = deps.selfSigner ?? (typeof circleSignerFor !== 'function' && bundle?.agent?.identity?.pubKey && localActor
    ? { pubKey: bundle.agent.identity.pubKey, ref: localActor } : null);
  const groupId = explicitGroupId ?? offeringMatch?.group ?? null;
  // THIS DEVICE in a circle: its persona there (host-injected `selfWebidFor`), else `localActor`. The cores' "is
  // this my own call?" compares against it — the host's `pinboardActAs` hands a persona's circle's own calls the persona's
  // webid as `from`, so the local/foreign line must be drawn at the same webid or the device's own call reads foreign.
  const localActorIn = (gid) => {
    let self = null;
    try { self = (typeof gid === 'string' && gid && typeof selfWebidFor === 'function') ? selfWebidFor(gid) : null; } catch { self = null; }
    return (typeof self === 'string' && self) ? self : localActor;
  };
  return {
    selfSigner, localActorIn,
    store, offeringMatch, notifier, members, controlAgent, selfProfile,
    muted, localActor, groupId, dataLocationConfig, chat, metrics, bundle, circleSignerFor, membershipRead,
  };
}

/**
 * Spread a skill def under its canonical id PLUS one or more legacy alias
 * ids (same handler). Lets an op id be renamed without breaking a peer's
 * `callSkill(oldId)` or a stored slash trigger — the old id still dispatches
 * to the same handler. Pure back-compat; adds no behaviour.
 */
function withLegacyIds(def, ...legacyIds) {
  return [def, ...legacyIds.map((id) => ({ ...def, id }))];
}

export function buildSkills({
  store,
  offeringMatch,
  notifier,
  members,
  // Household sealed-pod control-agent (optional). When present, membership events drive pod
  // ACL + group-key grant/revoke: redeem → addMember (seal the group key to the joiner's sealing
  // public key, carried in the redemption item); leaveGroup → removeMember (revoke + rotate). Absent
  // on instances that don't run a sealed household pod — the calls are simply skipped (non-breaking).
  // The sealing key is a SEPARATE family from the member's transport identity (NKN/p2p/relay).
  controlAgent,
  muted,
  localActor,
  // WHO this device is per circle, `(circleId) => webid|null` (its persona there) — host-injected; the local/foreign
  // line in the cores follows it (`localActorIn`). Absent → `localActor` for every circle.
  selfWebidFor = null,
  // The identity THIS DEVICE's own card and requests name, `() => ({ pubKey, stableId })` — host-injected (basis: the
  // chat identity, the address people reach). Absent → this agent's own identity (the standalone app, where it is one).
  selfCard = null,
  groupId: explicitGroupId,
  dataLocationConfig,
  // Circle-scoped spine signer resolver `(circleId) => {identity, ref}` (principle 5) — host-injected;
  // absent → the legacy global-identity signer below (author==ref by the basis binding).
  circleSignerFor,
  // THE MEMBERSHIP RIDER (host-injected): `membershipEmit` replaces the store-based spine appender (the
  // statement rides the DEVICE LOG's membership lane + the fan); `membershipRead(circleId)` returns the
  // rail's VERIFIED bodies for the roster fold. Absent → the legacy store-based spine path, unchanged.
  membershipEmit,
  membershipRead,
  // Let go of ONE circle's content on this device (host-injected `(circleId) => Promise<{ok}>`): its store's rows and its
  // device-log entries, beneath the store. Closing a circle you were removed from uses it. Absent → nothing to forget.
  forgetCircleContent = null,
  // The person key this device announces on a join or create (host-injected `() => {version, pubKey} | null`).
  joinPairFor = null,
  // THE PERSON'S OWN PROFILE (handle, display name, availability, place) — lib/selfProfile.js; the host injects it over
  // the persona record, so whoAmI, getMyProfile and the join read one record.
  selfProfile = null,
  // THE RULES-UPDATE RIDER (host-injected): a rules-doc edit also appends + fans a signed
  // `rules-update` statement on the governance lane, so the new doc reaches every member
  // peer-to-peer (pod-free) and their stale-banner lights. Absent → store-local only, unchanged.
  rulesUpdateEmit,
  // G13 step C — route circle traffic to each member's PER-CIRCLE address instead of their one global
  // signing key. **ON since 2026-07-29.**
  //
  // The precondition was never "NKN is decided" — it was G12, the membership binding: `SecurityLayer`
  // keys a peer's pubKey by the ADDRESS you send to, and the HI handshake only populates that under the
  // peer's canonical pubKey. So a send to a per-circle address threw `No pubKey registered` above the
  // transport and held forever, identically on relay, NKN and in-process. That is now closed: the shells
  // bind each member's `circleAddress → pubKey` from the roster (the two facts the roster has carried
  // side by side since join, where the address was PROVEN). → `basis/src/v2/circleAddressKeys.js`.
  //
  // What this buys, exactly (docs/decisions.md 2026-07-27): unlinkable to other members, to anyone
  // watching the wire, and to every relay you did NOT use. The relay you chose still correlates your
  // circles — one device has one push token — but reads nothing. The relay's-view journeys (J-R1, J-R5)
  // keep that concession observable rather than denied.
  //
  // Still threaded from the host: a deployment that must talk to pre-flip peers passes `false`.
  preferCircleAddress = true,
  // The per-USER half of the same ladder (2026-07-28): may a send fall back to the member's global key
  // when no per-circle address is known? OFF is the private default; the host threads the live setting as
  // a value or a function, because unlike `preferCircleAddress` (a deployment fact) this one changes at
  // runtime when the user flips the toggle — a boolean captured at boot would ignore every change after.
  allowAddressFallback = false,
  chat,           // Phase 14: wireChat controller (chat.send / chat.detach)
  metrics,        // Phase 18: UsageMetrics; record() called from key handlers
  bundle,         // Phase 20: factory hands itself in for sign-in skills
  // ── Group-aware dispatch (single-agent refactor 2026-05-08) ────────────
  // When `getBundle` is supplied, every skill is wrapped: at dispatch
  // time the wrapper resolves the right per-group bundle from
  // `args.groupId` (or the envelope's pubsub topic) via getBundle, then
  // delegates to a per-group cached skill array built with that bundle's
  // store/members/offeringMatch/etc.  Apps with multiple groups (Pinboard
  // mobile, future Tasks-mobile) pass `getBundle`; single-bundle callers
  // (testbed, web Pinboard) keep using the bundle args above.
  //
  // See `Project Files/Pinboard/single-agent-refactor-2026-05-08.md`.
  getBundle,
}) {
  if (typeof getBundle === 'function') {
    return _buildScopedSkills({ getBundle, dataLocationConfig });
  }

  // OfferingMatch's #group is private; Agent.js passes the configured
  // groupId through here as the bundle's default circle.
  const groupId = explicitGroupId ?? offeringMatch?.group ?? null;

  // B★ B3 — the per-bundle dep bag every skill closes over, packaged as the
  // `scope` wireSkill hands each core.  Pinboard's single-bundle path has no
  // per-call resolver (the bag is fixed for this buildSkills call), so
  // `storeFor` returns it verbatim — the byte-identical analogue of B2's
  // `bundleResolver(parts,{envelope,from})`.  `wire(id, coreFn, opts)` looks the
  // op up in `pinboardManifest`, generates the `defineSkill`-shaped handler via
  // `wireSkill`, and re-attaches the same description/visibility.
  // This device's own key paired with the webid it speaks for (see buildPinboardScope): the bundle's key only where
  // there is no per-circle signer, because only then is it the key that signs.
  const selfSigner = (typeof circleSignerFor !== 'function' && bundle?.agent?.identity?.pubKey && localActor)
    ? { pubKey: bundle.agent.identity.pubKey, ref: localActor } : null;
  const scope = buildPinboardScope({
    store, offeringMatch, notifier, members, controlAgent,
    muted, localActor, groupId, dataLocationConfig, chat, metrics, bundle, circleSignerFor, membershipRead,
    selfSigner, selfWebidFor, selfProfile,
  });
  const localActorIn = scope.localActorIn;
  /** The caller's own profile (empty when the caller is not one of this device's selves). */
  const ownProfileOf = async (webid) => (await selfProfile?.get?.(webid).catch?.(() => null)) ?? {};
  // An op that names an ITEM, not a circle, arrives as the device's general self even when the item lives in a
  // persona's circle (the host's `actAs` reads the circle off the args). The device's own call acts on an item as the
  // self it is in the item's circle; a foreign caller stays who they are.
  const itemCircleOf = (it) => it?.source?.groupId
    ?? (Array.isArray(it?.source?.targets) ? it.source.targets.find((t) => t?.kind === 'group' && typeof t.groupId === 'string')?.groupId : null)
    ?? null;
  const actorOnItem = (from, it) => (from && from === localActor ? localActorIn(itemCircleOf(it)) : from);
  // THE RESPONSE IS THE CARRIER of "who answered": a responder's answer (`respondToItem`) reaches the poster as a DM
  // threaded under the poster's request id, and the host hands this device's pinboard the envelope's VERIFIED sender
  // address with it (`recordResponse`, below — the host's own call only). The responder is recorded on THIS device's
  // copy of the request: the webid the circle's roster binds that address to (a proven per-circle address, or the
  // member's own key), never a name in the body, and only on a request this device posted, as its self in that circle. `acceptResponder` accepts
  // only someone recorded here.
  const recordResponse = async ({ threadId, fromPubKey } = {}) => {
    if (typeof threadId !== 'string' || !threadId || typeof fromPubKey !== 'string' || !fromPubKey) return { recorded: false, reason: 'no-ids' };
    const item = await Promise.resolve(store.getById(threadId)).catch(() => null);
    if (!item || item.type === 'chat-message') return { recorded: false, reason: 'no-such-request' };   // a DM in any other thread
    const drop = (reason) => {
      metrics?.record?.('response-dropped');
      try { console.info(`[pinboard] a response was not recorded: ${reason} (${item.type} ${threadId.slice(0, 12)}…, from ${fromPubKey.slice(0, 12)}…)`); } catch { /* logging never breaks ingest */ }
      return { recorded: false, reason };
    };
    const circle = itemCircleOf(item);
    if (!circle) return drop('no-circle');
    const self = localActorIn(circle);
    if (item.addedBy !== self) return drop('not-my-request');
    const roster = (await listGroupMembersCore(scope, { groupId: circle }, { from: self }).catch(() => null))?.members ?? [];
    // The roster's own ladder: the member's proven per-circle address first, else the member's own key (in basis' binding a
    // member's webid IS their chat key — and a 1:1 answer travels from it, not from a circle address).
    const row = roster.find((m) => m && (m.circleAddress === fromPubKey
      || (Array.isArray(m.circleAddresses) && m.circleAddresses.some((p) => p?.address === fromPubKey && typeof p?.proof === 'string' && p.proof))))
      ?? roster.find((m) => m && (m.webid === fromPubKey || m.pubKey === fromPubKey));
    const webid = typeof row?.webid === 'string' && row.webid ? row.webid : null;
    if (!webid) return drop('sender-not-on-roster');
    const prior = Array.isArray(item.source?.responders) ? item.source.responders : [];
    if (!prior.includes(webid)) {
      await store.update(item.id, { source: { ...item.source, responders: [...prior, webid] } }, { actor: self });
      // an open board re-reads on this (both shells), so the poster sees the answer without leaving the tab
      try { bundle?.agent?.emit?.('pinboard:response-recorded', { itemId: item.id }); } catch { /* a listener never breaks ingest */ }
    }
    return { recorded: true, webid };
  };
  // The invite verdict with the roster's word (both redeem paths), from the requester's LATEST exit: on the roster →
  // a member; else the membership lane's last exit for them, in the fold's own order (`lastExit`: their leave, or an
  // admin's evict). Left → may join again on an invite they hold; removed → needs a new one. Null when nothing can
  // say.
  // where someone stands in a circle by the roster this device folds: member · removed · left · outside (never in it,
  // as far as this device knows) · null (no roster could be read)
  // …and, of a member, whether they were an admin no longer by something read here
  const standingOf = async (gid, webid) => {
    let folded = null;
    let statements = [];
    const rows = await projectCircleRoster({
      store: scope.store, groupId: gid, circleSignerFor: scope.circleSignerFor,
      membershipRead: scope.membershipRead, selfSigner: scope.selfSigner ?? null, observeFold: (f, s) => { folded = f; statements = Array.isArray(s) ? s : []; },
    });
    if (!Array.isArray(rows)) return { status: null };
    const row = rows.find((m) => (m?.webid ?? m?.id) === webid);
    // `demoted`: no admin now, and a statement read here took it from them: a lower role, or their removal or leave before
    // they were let in again (a device that has read no such thing cannot say)
    const tookAdmin = (b) => b?.subject === webid && (b.kind === 'evict' || b.kind === 'leave' || (b.kind === 'role' && b.payload?.role !== 'admin'));
    if (row) return { status: 'member', demoted: !isCircleAdmin(row.role) && statements.some(tookAdmin) };
    const last = folded?.lastExit?.[webid];
    if (last === 'evict') return { status: 'removed' };
    if (last === 'leave') return { status: 'left' };
    return { status: 'outside' };
  };
  const memberStatus = async (gid, webid) => (await standingOf(gid, webid)).status;
  const verdictWithRoster = () => (args) => inviteRedemptionVerdict({ ...args, memberStatus });
  /** This device's own person left the circle, was removed, or is no admin of it any more, by the roster folded here.
   *  `outside` is not enough: a device that has read only part of a circle (just restored) may still hold a good invite. */
  // The circle's storage policy `{policy, groupPodUri}`: the live config first, then the latest group-rules item, then
  // `none` (never assume a pod). One lookup for `getCircleStoragePolicy` and the code check of a join asked over NKN.
  const circleStoragePolicyOf = async (gid) => {
    const live = bundle?.podRouting?.circlePolicy?.(gid);
    if (live && typeof live === 'object' && typeof live.policy === 'string') {
      return { policy: live.policy, groupPodUri: live.groupPodUri ?? null };
    }
    const stored = (await _findLatestGroupRules(store, gid))?.source?.rules?.storage;
    if (stored && typeof stored === 'object') return { policy: stored.policy ?? 'none', groupPodUri: stored.groupPodUri ?? null };
    return { policy: 'none', groupPodUri: null };
  };
  const admitterMayNot = async (gid) => {
    const { status, demoted } = await standingOf(gid, localActorIn(gid));
    return status === 'removed' || status === 'left' || demoted === true;
  };
  /** This device's own person, asking their own device, for a circle they are not in now: an invite of their own making. */
  const onOwnInvite = async (gid, from) => from === localActorIn(gid)
    && ['removed', 'left', 'outside'].includes(await memberStatus(gid, from));
  const storeFor = () => scope;
  const op = (id) => {
    const found = pinboardManifest.operations.find((o) => o.id === id);
    if (!found) throw new Error(`buildSkills: no manifest op "${id}"`);
    return found;
  };
  const wire = (id, opts) => {
    const coreFn = PINBOARD_CORES[id];
    if (!coreFn) throw new Error(`buildSkills: no core in PINBOARD_CORES for "${id}"`);
    return defineSkill(id, wireSkill(coreFn, op(id), { storeFor }), opts);
  };

  // The circle fan-out CORE — the ONE fan the whole `broadcastCircle*` family
  // rides (roster-fan, transport choice, the pod data-move branch, delivery-state
  // accounting, the `{sent, attempted, errors}` contract) — now lives in
  // `@onderling/circles`. Pinboard wires it ONCE here with its deps + the helpers it
  // shares with the roster skills (`projectCircleRoster`, injected because it is NOT owned by the fan) and its two
  // private fan helpers
  // (`_fanOutViaReliableSend`/`_fanOutToMembers`, which close over the member-address
  // resolver, so they stay in pinboard and are injected). `toWireRefEnvelope` is injected
  // rather than imported into the package so the package needs no item-store dep.
  // Every `broadcastCircle*` skill keeps calling `broadcastToCircle(...)` unchanged.
  const broadcastToCircle = createCircleFanOut({
    chat, members, store, metrics, bundle,
    preferCircleAddress, allowAddressFallback,
    projectCircleRoster: ((circleSignerFor || membershipRead)
      ? ((a2) => projectCircleRoster({ ...a2, circleSignerFor, membershipRead }))
      : projectCircleRoster),
    fanOutViaReliableSend: _fanOutViaReliableSend,
    fanOutToMembers: _fanOutToMembers,
    toWireRefEnvelope,
  });

  // Puts each membership transition (join/leave/evict) onto the circle's SIGNED spine, the per-author chained
  // log the roster folds deterministically. The membership writers stay identity-free and call this injected
  // emitter. SIGNER: when the host injects `circleSignerFor` (basis: the per-circle identity derived from the
  // profile seed + the member's webid ref), statements are CIRCLE-SCOPED (principle 5 — one global key across
  // circles would re-link a person's memberships) and carry the signed `authorRef` binding the read side
  // verifies. Absent, the legacy fallback signs with the device's GLOBAL identity — in the basis binding that
  // pubKey IS the member's webid, so author==ref coincide (this fallback is NOT circle-scoped; the old comment
  // claiming it was, was wrong). No signer at all → no emitter: the writer still records its typed item, just
  // no spine statement — additive, never a regression.
  const _spineSigner = bundle?.agent?.identity;

  /**
   * A contact's CURRENT person key — and the PIN of their link key. Nothing known yet → the claim is taken (the card
   * is the person's own word, the same trust as the profile key on it), the link key's public half with it. Something
   * known → the claim must be reached by walking the chain of links from the known version, every link signed by the
   * PINNED link key; a claim the chain does not reach is ignored and the known key kept. The pin is never replaced:
   * a card or reply carrying a different link key is refused (logged once per contact) — that is the whole point,
   * since a revoked device still answers at the profile address and would otherwise serve a card of its own. A record
   * from before link keys (a key, no pin) takes the first pin that arrives with the SAME key — a one-time TOFU.
   * Returns what is now on record, or null when nothing could be recorded.
   */
  const linkKeyRefusedFor = new Set();
  const adoptContactPersonKey = async (webid, claimed, links, persona = null) => {
    if (!bundle?.contacts || !claimed || !Number.isInteger(claimed.version) || claimed.version < 1 || typeof claimed.pubKey !== 'string' || !claimed.pubKey) return null;
    const claimedPin = (typeof claimed.linkKeyPub === 'string' && claimed.linkKeyPub) ? claimed.linkKeyPub : null;
    const existing = (await bundle.contacts.get?.(webid, { persona }))?.personKey ?? null;
    let next = null;
    if (!existing) next = { version: claimed.version, pubKey: claimed.pubKey, ...(claimedPin ? { linkKeyPub: claimedPin } : {}) };
    else {
      if (existing.linkKeyPub && claimedPin && claimedPin !== existing.linkKeyPub) {
        if (!linkKeyRefusedFor.has(webid)) { linkKeyRefusedFor.add(webid); console.warn(`[person-key] ${String(webid).slice(0, 24)}… presented a DIFFERENT link key — refused; the pinned one stands (a new link key means a new Hi)`); }
        return existing;
      }
      const known = (!existing.linkKeyPub && claimedPin && existing.version === claimed.version && existing.pubKey === claimed.pubKey)
        ? { ...existing, linkKeyPub: claimedPin }   // the one-time pin onto a record from before link keys
        : existing;
      const reached = verifyPersonKeyChain(Array.isArray(links) ? links : [], known);
      if (reached && reached.version > existing.version) next = reached;
      else if (reached && reached.version === claimed.version && reached.pubKey === claimed.pubKey) next = reached;
      else return existing;   // nothing the chain vouches for beyond what is known — keep it
      if (next.version === existing.version && next.pubKey === existing.pubKey && (next.linkKeyPub ?? null) === (existing.linkKeyPub ?? null)) return existing;
    }
    await bundle.contacts.addContact({ webid, personKey: next }, { self: persona });
    return next;
  };
  const emitSpine = (typeof membershipEmit === 'function')
    // THE MEMBERSHIP RIDER: statements ride the device log's membership lane (signed, fanned, verified on
    // ingest, caught-up) — the store-based appender below is the legacy path for compositions without it.
    ? membershipEmit
    : (typeof circleSignerFor === 'function')
      ? createSpineAppender({ store, signerFor: circleSignerFor })
      : ((_spineSigner?.pubKey && typeof _spineSigner.sign === 'function')
          ? createSpineAppender({ store, signer: _spineSigner })
          : undefined);

  /* ─── THE ONE MEMBERSHIP ANSWER (M1b/M2, 2026-08-23) ──────────────────────────────────────────
   * Every authority question in this file resolves through here: the caller's role IN THIS CIRCLE,
   * from the same projection `listGroupMembers` and the circle fan-out read.
   *
   * It replaces `members.resolveByWebid(from)` — the global MemberMap, which holds one role per
   * person with no circle in the key. Every device holds ITSELF there as admin of its own
   * household, so that read answered "admin" for everybody, and the gates built on it never
   * refused anyone. `null` means this device has no record of the circle, and every caller below
   * treats that as a refusal rather than a pass.
   */
  const circleRoleOfCore = async (circleId, webid) => {
    if (!circleId || !webid) return null;
    // THE FOLDED head, not the trail-only one: `circleSignerFor` + `membershipRead` are what let the
    // projection fold the membership SPINE. Without them this reads the redemption trail alone and
    // cannot see a promotion, a demotion or an eviction — so a freshly promoted admin was refused by
    // the very gate that had just been told they were an admin, and every device's roster agreed
    // they were. Same shape as the content lanes' spineless verifier: a gate must read the head that
    // carries the authority it is checking.
    // `selfSigner` rides along for the same reason: where there is no per-circle signer the
    // statements this device wrote carry its global key as `author` and a webid as `subject`, and
    // without the self-binding the fold cannot tell they are the same person — which locked a
    // creator out of the circle they had just made.
    const rows = await projectCircleRoster({
      store, groupId: circleId, circleSignerFor, membershipRead, selfSigner,
    });
    if (!Array.isArray(rows)) return null;
    return rows.find((r) => (r?.webid ?? r?.addr ?? r?.ref) === webid)?.role ?? null;
  };
  /** "Is this caller an admin of THIS circle?" — the shape the role-gated skills ask. */
  const isCircleAdminOfCircle = (circleId, webid) => circleRoleOfCore(circleId, webid);

  /** The caller's whole folded roster ROW — for the questions a bare role cannot answer, like HOW
   *  they hold the role. Same projection, same head; only the projection out of it differs. */
  const circleRowOf = async (circleId, webid) => {
    if (!circleId || !webid) return null;
    const rows = await projectCircleRoster({
      store, groupId: circleId, circleSignerFor, membershipRead, selfSigner,
    });
    if (!Array.isArray(rows)) return null;
    return rows.find((r) => (r?.webid ?? r?.addr ?? r?.ref) === webid) ?? null;
  };

  /**
   * A card into the book, exactly as a scanned or pasted card goes in: the one add both `addContactFromQr` and a message
   * request's accept use. `a.payload` is the `onderling-contact://` card; `a.persona` / `a.revealPreset` as the op's.
   */
  async function addFromCard(a) {
      const card = decodeContactCard(a.payload.slice('onderling-contact://'.length));
      if (!card?.webid) return { error: 'malformed-card' };
      const trustLevel = card.trustOffer === 'vertrouwd' || card.trustOffer === 'bekend'
        ? card.trustOffer : 'bekend';
      const m = await bundle.contacts.addContact({
        webid:       card.webid,
        pubKey:      card.pubKey      ?? null,
        stableId:    card.stableId    ?? null,
        handle:      card.handle      ?? null,
        displayName: card.displayName ?? null,
        avatarUrl:   card.avatarUrl   ?? null,
        // 2026-05-27 — preserve the NKN peer address embedded in the
        // QR card so the chat-shell can DM straight after add.
        ...(typeof card.peerAddr === 'string' && card.peerAddr ? { peerAddr: card.peerAddr } : {}),
        // The card's relays become the contact's POINTS — where a message to them goes first.
        ...(Array.isArray(card.relays) && card.relays.length ? { points: card.relays.filter((u) => typeof u === 'string' && u) } : {}),
        // …and those of them the person chose on the add sheet although they name her own network: for this contact only
        ...(Array.isArray(a.pointsChosen) && Array.isArray(card.relays) && a.pointsChosen.some((u) => card.relays.includes(u))
          ? { pointsChosen: a.pointsChosen.filter((u) => typeof u === 'string' && card.relays.includes(u)) } : {}),
        // The card's own NKN address, proven by the card's key (decodeContactCard keeps it only then): where a line to
        // them goes over NKN. The newest card is their word: one without it (their publication lock on) clears it.
        nknAddr: typeof card.nknAddr === 'string' && card.nknAddr ? card.nknAddr : null,
        // A node's card says where its agenda links are served (a household's companion): kept, so a bot builds the link
        // from the contact it holds.
        ...(typeof card.serves === 'string' && /^https?:\/\//.test(card.serves) ? { serves: card.serves } : {}),
        // a card that says it is a bot (display only — what a person's app signs to is decided by their own admission)
        ...(card.bot === true ? { bot: true } : {}),
        // WHICH PERSONA this contact was added through — what they see of you (the release their pair roster
        // will carry). Chosen in the add flow with the default prefilled; absent when the caller did not ask,
        // and then left ABSENT rather than defaulted, so a row that was never chosen for is distinguishable
        // from one that was. Only the explicit backfill may write `default`, and only where it can prove it.
        ...(typeof a.persona === 'string' && a.persona.trim() ? { persona: a.persona.trim() } : {}),
        // the level chosen in the add sheet; absent when nobody was asked (a card arriving with a message)
        ...(['handle', 'profile', 'full'].includes(a.revealPreset) ? { revealPreset: a.revealPreset, personaAt: Date.now() } : {}),
        // the shared link's one-time token, when the card came from a link (L806): the first turn to them carries it
        ...(typeof a.linkToken === 'string' && /^[A-Za-z0-9_-]{16,}$/.test(a.linkToken) ? { linkToken: a.linkToken } : {}),
        trustLevel,
      }, { self: 'default' });   // no persona named: the general persona's own contact, beside another's
      metrics?.record?.('contact-added-from-qr');
      // The card's person key: the first one is taken on the card's word (the same trust as its profile key — the
      // person handed it over); a later card must chain from the version already known.
      const pk = card.personKey ? await adoptContactPersonKey(card.webid, card.personKey, card.personKeyLinks, a.persona ?? 'default') : null;
      return { contact: m, ...(pk ? { personKey: pk } : {}) };
  }

  // a skill of this set, by id, for another to ask (read when called, never while the set is built)
  const ownSkill = (id) => skills.find((sk) => sk.id === id)?.handler ?? null;
  const skills = [
    /**
     * postRequest({text, intent?, kind?, requiredSkills?, dueAt?, timeoutMs?, expectClaims?})
     *
     * Records the post as an item, then broadcasts via L1e and waits for
     * claims.
     *
     * Phase 52.7.2 cut-over (2026-05-14): API input `intent` carries
     * the Pinboard UI vocab ('ask' | 'offer' | 'lend' | 'request' |
     * 'report' | ...). Items are stored with the canonical
     * `@onderling/item-types` shape — `type` + `kind` — via the
     * translator in `lib/canonicalAdapter.js`. The optional `kind`
     * arg lets a future UI sub-choice ("Lend / Iets klein om te
     * delen / Iets gratis krijgen") pin the canonical kind directly.
     *
     * For lend-shaped writes (`intent: 'lend'` / canonical
     * `item.kind === 'lend'`) with `dueAt` set + a notifier wired
     * into the bundle, schedules a return reminder via
     * `notifier.scheduleBefore({ cancelKey: 'due:<itemId>' })`.
     */
    // B★ B3 NOT wired (conflict c): the op's `intent` enum (ask/offer/lend) is
    // narrower than the skill's real contract — `intentToCanonicalDraft` also
    // accepts request/report/bespoke intents; wireSkill's enum check would
    // reject those valid inputs. Kept hand-written.
    defineSkill('postRequest', async ({ parts, from }) => {
      const a = dataArgs(parts);

      // Phase 27.1 — back-compat: legacy callers without `targets`
      // get the active group injected.
      const rawTargets = Array.isArray(a.targets) && a.targets.length > 0
        ? a.targets
        : (groupId ? [{ kind: 'group', groupId }] : []);
      const targets = rawTargets.filter(t => !validateTarget(t));

      // Phase 52.7.2 cut-over — translate UI-vocab `intent` to
      // canonical {type, kind}. Bespoke intents (`report`, etc.)
      // pass through as `{type}` only.
      const canonicalDraft = intentToCanonicalDraft(a.intent, a.kind);

      // A4 (cross-pod refs, 2026-05-14) — `embeds: [{type, ref}, ...]`.
      // Each entry references another item (a Tasks task, a Folio note,
      // another Pinboard post) — see V2 web functional design §4b.
      // Validated minimally here; the receiving substrate carries the
      // shape through. Max 8 entries to keep the UI sane.
      const inboundEmbeds = Array.isArray(a.embeds) ? a.embeds : [];
      if (inboundEmbeds.length > MAX_EMBEDS_PER_POST) {
        return { error: `embeds-too-many:${inboundEmbeds.length}` };
      }
      const embeds = [];
      for (const e of inboundEmbeds) {
        const err = validateEmbed(e);
        if (err) return { error: err };
        embeds.push({ type: e.type, ref: e.ref });
      }

      const itemDraft = {
        ...canonicalDraft,
        text:           a.text,
        requiredSkills: a.requiredSkills ?? [],
        visibility:     'household',
        // Phase 27 — store targets on the item so local UI can render them and receivers can re-check.
        source: {
          targets,
          ...(embeds.length > 0 ? { embeds } : {}),
          // Drivers #5 — an OPTIONAL explicit driver signature { text?, tags[] } the author attaches so
          // this post matches peers' private drivers on-device. Absent → the matcher falls back to the
          // post's text + skillTags/requiredSkills (itemSignature), so tagging already works without this.
          ...(a.driverSignature && typeof a.driverSignature === 'object' && !Array.isArray(a.driverSignature)
            ? { driverSignature: a.driverSignature } : {}),
          // the category the author accepted with the post's labels; only one the taxonomy knows is kept
          ...(typeof a.categoryId === 'string' && TAXONOMY.categories.some((c) => c.id === a.categoryId)
            ? { categoryId: a.categoryId } : {}),
        },
      };
      if (typeof a.dueAt === 'number') itemDraft.dueAt = a.dueAt;

      const [item] = await store.addItems([itemDraft], { actor: from });

      // Phase 52.7.2 — warn-only canonical-shape validation. Pinboard's
      // legacy `type` values ('ask'/'offer'/'lend'/'request') route
      // through a translator to the canonical taxonomy + kind enum;
      // bespoke types ('report' / 'membership-code' / etc.) skip.
      // Adoption is observational — never blocks a write.
      try {
        const v = validatePinboardItem(item);
        if (v && v.ok === false) {
          console.warn(`item-types[${item.type}]:`, JSON.stringify(v.errors));
        }
      } catch { /* validator outage must not break writes */ }

      // Sealed attachments (2026-07-11).  Each inbound entry is an OPAQUE,
      // already-SEALED canonical `media` item (`{type:'media', source:{type:
      // 'blob', ref:'blob://…', enc:{sealed:true,…,thumb}}, mime, width,
      // height}`) — the per-circle pinboard wrapper (basis's
      // `scopePinboardCallSkill`) sealed the bytes + thumbnail through the circle
      // media gateway before the call reached here.  Pinboard is key-agnostic: it
      // validates the sealed shape (REFUSING any inline-`dataB64` plaintext),
      // then stores the pointer on `source.attachments`.  NO bytes are decoded
      // and nothing is written to a local cache — the ciphertext lives in the
      // gateway bucket, and recipients open it through their own circle
      // gateway (`openThumbnail`/`openBlob`).
      const inboundAttachments = Array.isArray(a.attachments) ? a.attachments : [];
      const persistedAttachments = [];
      if (inboundAttachments.length > 0) {
        if (inboundAttachments.length > MAX_ATTACHMENTS_PER_POST) {
          return { error: `attachments-too-many:${inboundAttachments.length}` };
        }
        if (!bundle?.cache) {
          return { error: 'attachments-need-cache' };
        }
        for (const inbound of inboundAttachments) {
          const err = validateInboundAttachment(inbound);
          if (err) return { error: err };
          const persisted = await persistInboundAttachment({
            att:   inbound,
            actor: from,                // → the media item's createdBy
          });
          persistedAttachments.push(persisted);
        }
        // Patch the just-stored item record with the (opaque, sealed) attachment
        // pointers.  ItemStore writes via `bundle.cache` under the
        // `mem://neighbourhood/items/<id>.json` path; rewrite the same key.
        item.source = { ...(item.source ?? {}), attachments: persistedAttachments };
        await bundle.cache.write(`mem://neighbourhood/items/${item.id}.json`, JSON.stringify(item));
      }

      // Lend lifecycle: schedule a return reminder when applicable.
      // Phase 52.7.2 cut-over — canonical lends are
      // `{type: 'offer', kind: 'lend'}`; legacy `item.type === 'lend'`
      // disappears with the cut-over.
      if (notifier
          && item.kind === 'lend'
          && typeof item.dueAt === 'number') {
        const leadMs = typeof a.leadMs === 'number' ? a.leadMs : DEFAULT_LEND_LEAD_MS;
        const recipient = a.reminderRecipient ?? localActor ?? from;
        try {
          await notifier.scheduleBefore({
            dueAt:      item.dueAt,
            leadMs,
            recipient,
            channel:    a.reminderChannel ?? DEFAULT_LEND_CHANNEL,
            builder:    async () => ({
              text: `Reminder: '${item.text}' is due back ${new Date(item.dueAt).toISOString()}`,
            }),
            cancelKey:  `due:${item.id}`,
          });
        } catch {
          // Non-fatal — apps that haven't wired the requested channel
          // shouldn't see lend posts fail because of it.
        }
      }

      // ── Phase 27.3 sender-side filter ─────────────────────
      // Resolve targets → recipient set. Drop muted.  The
      // result drives both the group broadcast (when targets
      // include a 'group') AND the per-recipient direct fan-out
      // for non-group targets (Phase 27.4 wireup happens via chat
      // for now — direct fan-out is a future contactFanout module).
      const hasGroupTarget    = targets.some(t => t.kind === 'group');
      const hasNonGroupTarget = targets.some(t => t.kind !== 'group');

      let recipients = new Set();
      if (hasNonGroupTarget) {
        const r = await resolveTargets(targets.filter(t => t.kind !== 'group'),
          { members, contacts: bundle?.contacts, selfWebid: from });
        recipients = r.recipients;
        if (muted) recipients = await filterMuted(recipients, muted, members);
      }

      // The broadcast target (group pubsub) carries the targets
      // so receivers can re-validate. By default we
      // DON'T await broadcast results — posts go up immediately
      // and claims (if any) flow back via the substrate mirror +
      // the chat-based reply path (Phase 14).
      // Phase 40.20 (2026-05-08): caller can request a wider
      // broadcast audience via `scope: 'group+contacts' |
      // 'group+contacts+hops'`.  When the scope is wider than
      // 'group', the OfferingMatch substrate also subscribes to the
      // user's `extraAudience` peers (resolved from ContactBook
      // entries / MemberMap hop-flags by the bundle bring-up).  The
      // `scope` field is published in the request payload so
      // receivers can apply a different sensitivity.
      const broadcastScope = (typeof a.scope === 'string'
        && ['group', 'group+contacts', 'group+contacts+hops'].includes(a.scope))
        ? a.scope
        : 'group';

      // The broadcast payload — shared between the legacy skill-match
      // pubsub fan-out (claim-flow) and the new substrate-mirror path
      // (Phase 52.9.2 / Q-B 2026-05-14).
      const broadcastPayload = {
        requestId: item.id,
        text:      item.text,
        from,
        // Phase 52.7.2 cut-over — send canonical `type` + `kind`
        // (was `kind: item.type` in legacy shape; receivers
        // reconstructed items with `type: kind`).
        type:      item.type,
        kind:      item.kind ?? null,
        dueAt:     item.dueAt,
        categoryId:  a.categoryId  ?? null,
        skillTags:   Array.isArray(a.skillTags) ? a.skillTags : [],
        // Phase 27 — pass targets through so receivers can re-check.
        targets,
        // Phase 39 — attachment metadata + thumbnails (no
        // full bytes).  Recipients render the sealed thumbnails and
        // open the full sealed blob through their circle media gateway.
        attachments: toBroadcastShape(persistedAttachments),
        // A4 (2026-05-14) — cross-pod refs travel with the broadcast.
        ...(embeds.length > 0 ? { embeds } : {}),
        requiredSkills: a.requiredSkills ?? [],
      };

      // Phase 52.9.2 / Q-B (2026-05-14) — substrate-mirror fan-out.
      // The legacy `groupMirror` pubsub-tap retired in favour of
      // `notify-envelope` + `pseudo-pod` (kind=`request` envelopes).
      // We dual-publish: `offeringMatch.broadcast` still runs the
      // claim-flow on the pubsub topic; the substrate path replicates
      // the post into every group member's local pseudo-pod with the
      // Q-D Lamport version compare on receive.
      const substrateMirror   = bundle?.mirror;
      const substratePseudo   = bundle?.pseudoPod;
      const substrateEnvelope = bundle?.notifyEnvelope;
      const substrateDeviceId = bundle?.substrateDeviceId;
      if (hasGroupTarget && substratePseudo && substrateEnvelope && substrateDeviceId && groupId) {
        const substrateRecipients = substrateMirror?.getPeers?.() ?? [];
        if (substrateRecipients.length > 0) {
          // `fromActor` carries the publisher's pubKey (agent address),
          // not the webid. substrateMirror copies it into the mirrored
          // item's `source.fromPubKey` — same shape legacy groupMirror
          // produced (where pubKey came from the pubsub topic owner).
          const publisherPubKey = bundle?.agent?.address ?? null;
          (async () => {
            try {
              const uri = `pseudo-pod://${substrateDeviceId}/pinboard/${groupId}/requests/${item.id}`;
              const { etag, _v } = await substratePseudo.write(uri, broadcastPayload);
              await substrateEnvelope.publish({
                type:       'request',
                ref:        uri,
                payload:    broadcastPayload,
                etag,
                _v,
                recipients: substrateRecipients,
                ...(publisherPubKey ? { fromActor: publisherPubKey } : {}),
                circleId:     groupId,
              });
            } catch (_err) {
              // best-effort fan-out (parity with offeringMatch.broadcast)
            }
          })();
        }
      }

      const broadcastP = hasGroupTarget
        ? offeringMatch.broadcast({
            // The task-item field stays `requiredSkills`; map it into the
            // renamed broadcast wire arg `requiredOfferings`.
            requiredOfferings: a.requiredSkills ?? [],
            payload:        broadcastPayload,
            timeoutMs:      a.timeoutMs ?? DEFAULT_TIMEOUT_MS,
            expectClaims:   a.expectClaims ?? 0,
            scope:          broadcastScope,
          }).catch(() => ({ claims: [] }))
        : Promise.resolve({ claims: [] });

      // Direct fan-out to non-group recipients via chat envelopes
      // — receiver-side wireChat in contactFanout (Phase 27.4) will
      // store + filter.  Subtype 'broadcast-post' carries the post
      // metadata; receivers reconstruct the item locally.
      if (recipients.size > 0 && chat?.send) {
        for (const w of recipients) {
          chat.send({
            toWebid:  w,
            subtype:  'broadcast-post',
            extras: {
              postId:        item.id,
              attachments:   toBroadcastShape(persistedAttachments),
              text:          item.text,
              // Phase 52.7.2 cut-over — canonical type + kind.
              // the item's type as `postType`: `type` is the wire message's own
              postType:      item.type,
              kind:          item.kind ?? null,
              dueAt:         item.dueAt ?? null,
              targets,
              categoryId:    a.categoryId   ?? null,
              skillTags:     Array.isArray(a.skillTags) ? a.skillTags : [],
              requiredSkills: a.requiredSkills ?? [],
            },
          }).catch(() => { /* fire-and-forget */ });
        }
      }

      // Phase 52.7.2 cut-over (2026-05-14): tag by canonical `kind`
      // when present (more informative than `type` alone — both
      // 'offer'+'lend' intents collapse to type:'offer' after the
      // cut-over). Bespoke types (report, etc.) carry no kind, so
      // fall back to `type` for them.
      metrics?.record?.(`post-${item.kind ?? item.type}`);
      if (recipients.size > 0) metrics?.record?.('post-fanned-out');

      if (typeof a.expectClaims === 'number' && a.expectClaims > 0) {
        const result = await broadcastP;
        return { requestId: item.id, claims: result.claims, _sync: simulateSync() };
      }
      // Don't leave an unhandled rejection sitting around.
      void broadcastP;
      return { requestId: item.id, claims: [], _sync: simulateSync() };
    }, {
      description: 'Post an item (ask/offer/lend) and broadcast it; returns immediately. Pass `expectClaims > 0` to wait for claims.',
      visibility:  'authenticated',
    }),

    /**
     * acceptResponder({requestId, responderWebid})
     * Requester picks a claim's responder; CAS to set assignee, then complete.
     */
    /**
     * recordResponse({requestId, senderAddress})  — the HOST's own call, never a peer's: an answer to one of this
     *   device's requests arrived from `senderAddress` (the envelope's verified sender, which the host read off the
     *   transport). Records the responder on this device's copy (`recordResponse` above).
     */
    defineSkill('recordResponse', async ({ parts, from }) => {
      if (!from || from !== localActor) return { error: 'not-yours' };
      const a = dataArgs(parts);
      return recordResponse({ threadId: a.requestId, fromPubKey: a.senderAddress });
    }, {
      description: "The host's own: record who answered one of this device's requests (from the verified sender address).",
      visibility:  'authenticated',
    }),

    defineSkill('acceptResponder', async ({ parts, from }) => {
      const a = dataArgs(parts);
      const current = await store.getById(a.requestId);
      if (!current) return { error: 'not-found' };
      if (current.completedAt) return { error: 'already-fulfilled', current };
      // Accepting is the poster's word about their own request — never a co-member's or an admin's (an admin's tool
      // for a post that should go is report → remove, which leaves a governance record).
      const actor = actorOnItem(from, current);
      if (!actor || current.addedBy !== actor) return { error: 'not-the-poster' };

      // ...and only someone who answered it: their response recorded them on this copy (`recordResponse`).
      const responders = Array.isArray(current.source?.responders) ? current.source.responders : [];
      if (!responders.includes(a.responderWebid)) return { error: 'not-a-responder' };
      // The accepted one is written as the claim.
      if (!assigneesOf(current).includes(a.responderWebid)) {
        const claimResult = await store.claim(a.requestId, { actor: a.responderWebid });
        if (claimResult.error) return { error: 'already-fulfilled', current: claimResult.current };
      }
      const [completed] = await store.markComplete(
        [{ id: a.requestId }],
        { actor },
      );
      metrics?.record?.('accept-responder');
      return { request: completed, _sync: simulateSync() };
    }, {
      description: 'Mark a request as fulfilled by a chosen responder.',
      visibility:  'authenticated',
    }),

    /**
     * cancelRequest({requestId})
     */
    wire('cancelRequest', {
      description: 'Cancel an open request.',
      visibility:  'authenticated',
    }),

    /**
     * listMyRequests({})  — open requests posted by `from`.
     */
    wire('listMyRequests', {
      description: 'List open requests posted by the calling actor.',
      visibility:  'authenticated',
    }),

    /**
     * listOpen({skill?, intent?})  — open requests, optionally filtered.
     *
     * Phase 52.7.2 cut-over (2026-05-14): `intent` filter accepts the
     * Pinboard UI vocab ('ask' | 'offer' | 'lend' | 'request' | 'report'
     * | …) and is mapped to a canonical `{type, kind?}` filter under
     * the hood:
     *
     *   - 'ask'     → type=request (any kind)
     *   - 'offer'   → type=offer, kind=give     (excludes lends)
     *   - 'lend'    → type=offer, kind=lend
     *   - 'request' → type=request (legacy fallback)
     *   - 'report'  → type=report (bespoke; pass-through)
     *   - other     → type=<intent>             (bespoke pass-through)
     *
     * Item-store's `listOpenRequests` only filters by `type`; the `kind`
     * post-filter happens in JS.
     */
    // B★ B3 NOT wired (conflict c): a test pins `listOpen({intent:'report'})`
    // (web.test.js) — 'report' is outside the op's `intent` enum
    // (ask/offer/lend), so wireSkill would throw. Kept hand-written.
    defineSkill('listOpenRequests', async ({ parts, from }) => {
      const a = dataArgs(parts);
      // A secret row is never listed, whatever is asked: the admin's invite code, who answered my post.
      if (typeof a.type === 'string' && SECRET_ROW_TYPES.includes(a.type)) return { items: [], _sync: simulateSync() };
      const filter = {};
      if (a.skill) filter.requiredSkill = a.skill;
      // asked for one type (the roster seed reads the trail this way), that type
      if (typeof a.type === 'string' && a.type && !a.intent) filter.type = a.type;
      let kindPostFilter = null;
      if (a.intent) {
        const canon = intentToCanonicalDraft(a.intent);
        filter.type = canon.type;
        // For 'offer' intent we narrow to kind:give (the "Offer"
        // tab); for 'lend' we narrow to kind:lend. Other intents
        // ('ask', 'request', 'report', bespoke) match by `type`
        // alone — no kind narrowing.
        if (a.intent === 'offer' || a.intent === 'lend') {
          kindPostFilter = canon.kind;
        }
      }
      const open = (await store.listOpen(filter)).filter((it) => !SECRET_ROW_TYPES.includes(it?.type))
        // no type asked: the noticeboard's posts only — never a circle's rules head, trail or other bookkeeping
        .filter((it) => filter.type || isNoticeboardPostType(it));
      const matched = kindPostFilter
        ? open.filter((it) => it.kind === kindPostFilter)
        : open;
      return { items: decorateWithLastSync(matched), _sync: simulateSync() };
    }, {
      description: 'List open posts; optional `skill` + `intent` filters, or one `type`.',
      visibility:  'authenticated',
    }),

    /**
     * pinboard_briefSummary — contributor for basis's /brief
     * aggregator.  Declared by `listOpen.surfaces.chat.brief` in the
     * pinboard manifest.  Mirrors folio's `folio_briefSummary` shape:
     * returns `{ok: true}` when no open posts exist (brief.js skips
     * that section) or `{items, message}` listing the topmost rows +
     * a count.  Takes no args.
     */
    defineSkill('pinboard_briefSummary', async () => {
      // Only REAL noticeboard posts count as "circle requests" — the store also holds chat lines and
      // the membership/rules bookkeeping, and an unfiltered listOpen counted (and displayed!) them.
      // The gate is the shared one every posts surface uses (@onderling/item-types), importable here
      // since it moved out of basis into the type taxonomy.
      const open = (await store.listOpen() ?? []).filter(isNoticeboardPost);
      if (open.length === 0) {
        return { ok: true };          // brief.js's isEmpty skips this section
      }
      return {
        items:   open.slice(0, 3).map((it) => ({
          id:    it.id,
          label: it.text ?? it.id,
        })),
        message: `${open.length} circle request${open.length === 1 ? '' : 's'}`,
      };
    }, {
      description: 'Q30 brief-summary contributor: open-posts count + topmost rows.',
      visibility:  'authenticated',
    }),

    /**
     * getItemTree({itemId})  — Phase 3.3c decentralised cross-pod read.
     *
     * Walks the item's `embeds`/`dependencies` graph via item-store's
     * `treeOf`, resolving the 3 canonical cross-pod ref shapes
     * (`urn:dec:item:` → local, `pseudo-pod://` → pseudo-pod ring,
     * `http(s)://` → another member's pod) through
     * `createCrossPodRefResolver`. Permission failures surface as
     * `{source:'placeholder', reason:'PERMISSION_DENIED'}` nodes (the
     * cross-pod-refs.md three-tier render fallback), never throwing.
     *
     * Agent-side by design: Pinboard web + mobile are both thin A2A
     * clients, so the walk lives here and serves BOTH equally — one
     * device-independent path (the platform-parity principle). Pinboard
     * *emits* embeds (`postRequest`) but did not *walk* them until now.
     */
    // B★ B3 NOT wired (conflict a): getItemTree.test.js pins
    // `getItemTree({})` → returned `.error` matching /itemId/, but the op
    // declares itemId required so wireSkill would THROW instead. Kept hand-written.
    defineSkill('getItemTree', async ({ parts }) => {
      const a = dataArgs(parts);
      // One implementation, in the package that owns `treeOf` — tasks has the same op and had a
      // copy of this body.
      return itemTreeFor({
        itemId:        a.itemId,
        getById:       (id) => store.getById(id),
        pseudoPodRead: typeof bundle?.pseudoPod?.read === 'function' ? (ref) => bundle.pseudoPod.read(ref) : undefined,
      });
    }, {
      description: 'Walk an item\'s embeds/deps tree, materialising cross-pod refs (the decentralised read path).',
      visibility:  'authenticated',
    }),

    // ── Pinboard V1 Phase 3 (2026-05-06) additions ────────────────────────────
    //
    // **Substrate candidate (rule of two — first consumer):** the
    // moderation skill set below (the deferred `removeMember`, `leaveGroup`,
    // `setMemberRole`, `requestProofRefresh`) is generic to any
    // closed-group SDK app.  When the second app (likely `apps/household`,
    // `apps/archive`, or `apps/tasks-v0`) needs these, extract into
    // `@onderling/group-mod`.  Tracked in
    // `Project Files/Substrates/substrate-candidates.md`.
    //
    // roles-authority reconciliation (canonical role-change path): when
    // `setMemberRole` is built, it MUST route through the canonical, signed
    // `core.GroupManager.setRole(memberPubKey, groupId, newRole)`
    // (`packages/core/src/permissions/GroupManager.js`) — the single
    // atomic role-change op (Q-D.5) — gated on
    // `GroupManager.canChangeRole(actor, target, groupId)` (which delegates to
    // `Roles.canPromote`). Do NOT hand-write a `circlesStore.update({ roles })`
    // or a `revokeProof`+`issueProof` sequence as a parallel governance path.
    // Materialising the role's capability bundle on assignment is Phase 3, not
    // here. (Pinboard currently has NO role-change op — role is only stamped at
    // member-add: `grantPodAccess` role='member', `createGroupV2` role='admin'.)

    /**
     * assignLend({itemId, borrowerWebid})  — record who currently has the lent item.
     *
     * Different shape from `acceptResponder` (which marks the item
     * complete — appropriate for a one-shot ask/offer).  A lend
     * stays *open* until `markReturned`; assignLend just stamps the
     * `assignee` + `claimedAt` so the board can show "uitgeleend
     * aan Bob" without closing the listing.
     *
     * Composes `item-store.claim`'s CAS — race-safe between two
     * borrowers grabbing the same item.
     */
    wire('assignLend', {
      description: 'Assign a lent item to a borrower without closing it.',
      visibility:  'authenticated',
    }),

    /**
     * markReturned({requestId})  — close out a lend.
     * Cancels the scheduled return reminder + marks the item complete.
     */
    // B★ B3 NOT wired (conflict c): the skill accepts `a.requestId ?? a.itemId`
    // (itemId alias), but the op declares only `requestId` required — wireSkill
    // would reject an itemId-only call the skill supports. Kept hand-written.
    defineSkill('markReturned', async ({ parts, from }) => {
      const a = dataArgs(parts);
      // 2026-05-27 slash audit close-out — accept the user-facing slash
      // arg name `itemId` as an alias for `requestId`.  Real pinboard
      // manifest declares the slash shape `/lend-return <itemId>`, so
      // typing `/lend-return abc` historically failed with "requestId
      // required" (surprising — the slash help says `<itemId>`).  Now
      // either arg name reaches this skill cleanly.
      const id = a.requestId ?? a.itemId;
      if (typeof id !== 'string' || !id) return { error: 'requestId required' };
      const current = await store.getById(id);
      if (!current) return { error: 'not-found' };
      if (current.completedAt) return { error: 'already-returned', current };
      // "Returned" is the lender's word about their own lend (as acceptResponder above).
      const actor = actorOnItem(from, current);
      if (!actor || current.addedBy !== actor) return { error: 'not-the-poster' };

      if (notifier) {
        try { await notifier.cancel(`due:${id}`); } catch {}
      }
      const [completed] = await store.markComplete(
        [{ id }],
        { actor },
      );
      metrics?.record?.('mark-returned');
      return { item: completed, _sync: simulateSync() };
    }, {
      description: 'Mark a lend item as returned; cancels its return reminder.',
      visibility:  'authenticated',
    }),


    // ── Pinboard V1 Phase 6 (2026-05-06) — handle / displayName / reveal ─────

    /**
     * setMyHandle({handle})  — validate + store the caller's name in circles on their own profile.
     *
     * The name is for people (any letters, spaces, capitals; `validateHandle`) and is kept as typed. Two people may
     * share a name in a circle (Frits 2026-11-06): uniqueness stays on the key, and the members list tells two
     * equal names apart with a small number (`normalizeCircleMembers`). A bot's name stays its own: the roster fold
     * refuses a person's statement that takes a bot's name.
     */
    defineSkill('setMyHandle', async ({ parts, from }) => {
      const a = dataArgs(parts);
      const v = validateHandle(a.handle ?? '');
      if (!v.ok) return { error: 'invalid-handle', reason: v.reason };
      // A BOT'S NAME IS ITS OWN: the name in circles reaches every circle the self is on, so a name a current bot of
      // any of them goes by (case-blind; the bot itself excepted) is refused before anything is written, at this one
      // door every name-setter goes through (the name card, a create, a join, Nearby)
      const want = v.handle.trim().toLowerCase();
      const circles = new Set([...(((await ownSkill('listMyCircles')?.({ from }).catch(() => null))?.circles) ?? []), ...(typeof a.groupId === 'string' && a.groupId ? [a.groupId] : [])]);
      for (const gid of circles) {
        const bots = await botNamesInCircle(scope, gid, from).catch(() => []);
        if (bots.some((b) => b.webid !== from && b.handle.trim().toLowerCase() === want)) return { error: 'handle-taken', reason: 'handle-taken', bot: true };
      }
      const updated = await selfProfile?.set?.(from, { handle: v.handle });
      if (!updated) return { error: 'not-a-self-here' };
      return { handle: v.handle, _sync: simulateSync() };
    }, {
      description: 'Set the calling actor\'s name in circles (any letters, spaces and capitals, 1 to 40 characters).',
      visibility:  'authenticated',
    }),

    /**
     * listMyOfferings() — diagnostic / settings UI.
     */
    ...withLegacyIds(defineSkill('listMyOfferings', async ({ from }) => {
      if (!members) return { offerings: [], skills: [], _sync: simulateSync() };
      const me = await members.resolveByWebid(from);
      const off = me?.offerings ?? me?.skills ?? [];
      return { offerings: off, skills: off, _sync: simulateSync() };
    }, {
      description: 'List the calling actor\'s offerings.',
      visibility:  'authenticated',
    }), 'listMySkills'),

    /**
     * setHolidayMode({on})  — Phase 23.4, now a THIN SHIM over the unified
     *   `availability` property (availability unification decision).
     *   Holiday mode IS the coarse 'away' value: `on:true` sets availability
     *   to 'away', `on:false` back to 'open'. `holidayMode` is kept mirrored
     *   on the member so legacy readers (the UI banner, getHolidayMode) still
     *   work. Persists via MemberMapCache; syncs to a connected pod.  Doesn't
     *   touch per-skill `status` — those stay where the user left them.
     */
    // B★ B3 NOT wired (conflict a+c): phase23.test.js pins
    // `setHolidayMode({})` → `{error:'on (bool) required'}` returned, and the op
    // declares `on` as enum on/off while the skill wants a BOOLEAN — wireSkill's
    // enum check would reject the real boolean input. Kept hand-written.
    defineSkill('setHolidayMode', async ({ parts, from }) => {
      const a = dataArgs(parts);
      if (typeof a.on !== 'boolean') return { error: 'on (bool) required' };
      const updated = await selfProfile?.set?.(from, { availability: a.on ? 'away' : 'open' });
      if (!updated) return { error: 'not-a-self-here' };
      return { holidayMode: updated.availability === 'away', _sync: simulateSync() };
    }, {
      description: 'Toggle the calling actor\'s holiday-mode flag (thin shim over the unified availability property; away == on).',
      visibility:  'authenticated',
    }),

    /**
     * getHolidayMode()  — Phase 23.4.  Read the calling actor's flag.
     */
    wire('getHolidayMode', {
      description: 'Read the calling actor\'s holiday-mode flag.',
      visibility:  'authenticated',
    }),

    /**
     * listOfferingCategories({lang?})
     *   — return the taxonomy categories for UI dropdowns.  Lang
     *   defaults to NL.  Lib: `apps/pinboard/src/lib/skillsTaxonomy.json`.
     *   Registered under the legacy id `listSkillCategories` too, since a
     *   stored slash trigger or a peer's callSkill(oldId) may still reach it.
     */
    ...withLegacyIds(defineSkill('listOfferingCategories', async ({ parts }) => {
      const a = dataArgs(parts);
      const lang = a.lang === 'en' ? 'en' : 'nl';
      return {
        categories: TAXONOMY.categories.map(c => ({
          id:    c.id,
          label: c.label[lang] ?? c.label.nl,
          hint:  c.hint?.[lang] ?? c.hint?.nl ?? '',
        })),
      };
    }, {
      description: 'Return the Pinboard V1 offering-category taxonomy with localised labels.',
      visibility:  'authenticated',
    }), 'listSkillCategories'),

    /**
     * suggestCategory({text})
     *   — Layer-1 matcher: extract a category + canonical tags from
     *   free-text post body.  Pure dictionary lookup; <1ms.
     */
    defineSkill('suggestCategory', async ({ parts }) => {
      const a = dataArgs(parts);
      if (typeof a.text !== 'string') return { categoryId: null, tags: [] };
      return categoryFor(a.text);
    }, {
      description: 'Suggest a skill category + canonical tags for a post body.',
      visibility:  'authenticated',
    }),

    /**
     * setMyDisplayName({displayName})  — opt-in real / chosen name.
     *
     * What a peer sees of it is the persona / disclosure release (the
     * contact's revealPreset, the circle's personaProperties).
     */
    defineSkill('setMyDisplayName', async ({ parts, from }) => {
      const a = dataArgs(parts);
      const name = typeof a.displayName === 'string' ? a.displayName.trim() : '';
      if (!name) return { error: 'displayName required' };
      const updated = await selfProfile?.set?.(from, { displayName: name });
      if (!updated) return { error: 'not-a-self-here' };
      return { displayName: name, _sync: simulateSync() };
    }, {
      description: 'Set the calling actor\'s display name (shown as each release allows).',
      visibility:  'authenticated',
    }),




    // ── Pinboard V1 Phase 7 (2026-05-06) — onboarding ───────────────────────

    /**
     * createGroupWithRules({groupId, name, rules})
     *   — admin skill (V1).  Persists the 6-question governance
     *   answers as a `kind: 'group-rules'` item.  Kept for back-compat;
     *   V2 callers use `createGroupV2` which adds rotating-code config.
     */
    defineSkill('createGroupWithRules', async ({ parts, from }) => {
      // Thin wrapper: the write lives in `@onderling/circles` (`createGroupWithRules`, §8c slice-a). Pinboard
      // injects the store + its `_sync` producer and passes the parsed args + carrier.
      return createGroupWithRules({ store, simulateSync, emitSpine, joinPairFor }, { a: dataArgs(parts), from });
    }, {
      description: 'Persist a group\'s governance rules (V1 admin wizard output).',
      visibility:  'authenticated',
    }),

    /**
     * createGroupV2({groupId, name, rules, keyRotationMode?, rotationDays?})
     *   — Phase 25.3.  V2 self-create flow.  Caller becomes admin
     *   automatically.  Persists the rules **with rotation config
     *   embedded** + mints an initial random membership code (Phase
     *   25.4 lets admins / members rotate it later).
     *
     *   The membership code is a string used out-of-band (WhatsApp,
     *   paper, in person) to certify a new joiner got the code from
     *   a trusted source — see functional design § B7-B9.  It is NOT
     *   a cryptographic primitive; the actual access control is the
     *   per-member proof that `redeemMembershipCode` mints.
     */
    defineSkill('createGroupV2', async ({ parts, from }) => {
      // Thin wrapper: the create-v2 write lives in `@onderling/circles` (`createGroupV2`, §8c slice-a). Pinboard
      // injects the store/members/metrics + `_sync`, the pinboard-local storage + code helpers, the
      // invite-ceiling clamp + cap, and a best-effort pod-routing policy push (the closure carries the
      // optional chain over an absent bundle — legacy/test setups where podRouting isn't wired).
      return createGroupV2({
        store, members, metrics, simulateSync, emitSpine, joinPairFor, rulesUpdateEmit,
        clampInviteMaxRedemptions, INVITE_REDEMPTION_SYSTEM_CAP,
        validateStoragePolicy: _validateStoragePolicy,
        buildStoragePolicy:    _buildStoragePolicy,
        freshMembershipCode:   _freshMembershipCode,
        setCirclePolicy:       (gid, storage) => bundle?.podRouting?.setCirclePolicy?.(gid, storage),
      }, { a: dataArgs(parts), from });
    }, {
      description: 'V2: create a group + initial membership code; caller becomes admin.',
      visibility:  'authenticated',
    }),

    /**
     * getCircleStoragePolicy({groupId})
     *   — A3 (2026-05-14). Returns the circle's storage policy
     *   `{policy, groupPodUri?}`. Pulls from `bundle.podRouting`
     *   first (live config), falls back to the latest group-rules
     *   item, then to the default `'none'`. Used by /group.html
     *   + /create-group.html UI.
     */
    defineSkill('getCircleStoragePolicy', async ({ parts }) => {
      const a = dataArgs(parts);
      if (typeof a.groupId !== 'string' || !a.groupId) return { error: 'groupId required' };
      return circleStoragePolicyOf(a.groupId);
    }, {
      description: "A3: read the circle's storage policy (§II.2: no-pod / centralised / decentralised / hybrid).",
      visibility:  'authenticated',
    }),

    /**
     * setCircleStoragePolicy({groupId, storagePolicy, groupPodUri?})
     *   — A3 / A5 (2026-05-14). Admin-only. Updates the circle's
     *   storage policy. **One-way** by design (§4c of the V2 web
     *   functional design): downgrade to `'none'` is rejected
     *   once a pod-having policy is active. Substrate data
     *   migration is the user's concern (per the
     *   `storage-migration-design-2026-05-14.md` decision).
     */
    defineSkill('setCircleStoragePolicy', async ({ parts, from }) => {
      const a = dataArgs(parts);
      if (typeof a.groupId !== 'string' || !a.groupId) return { error: 'groupId required' };
      if (members) {
        // The folded head, like every other authority question here, refusing when it has no answer.
        const isAdmin = isCircleAdmin(typeof isCircleAdminOfCircle === 'function'
          ? await isCircleAdminOfCircle(a.groupId ?? groupId, from) : null);
        if (!isAdmin) return { error: 'admin-only' };
      }
      const err = _validateStoragePolicy(a.storagePolicy, a.groupPodUri);
      if (err) return { error: err };
      const next = _buildStoragePolicy(a.storagePolicy, a.groupPodUri);
      const currentLive = bundle?.podRouting?.circlePolicy?.(a.groupId);
      const currentRules = (await _findLatestGroupRules(store, a.groupId))?.source?.rules?.storage;
      const current = (currentLive && currentLive.policy) ? currentLive : currentRules;
      if (current && current.policy && current.policy !== 'none' && next.policy === 'none') {
        return { error: 'storage-policy-downgrade-not-supported' };
      }
      // The writer has to EXIST before we claim to have written (2026-07-30).
      //
      // This was `await bundle?.podRouting?.setCirclePolicy?.(…)` and then an unconditional success. When
      // `podRouting` is absent — which it always is in basis, where it is a tasks-* concept the app never
      // wires — the optional chain evaluated to `undefined`, nothing was stored, and the caller was told
      // `ok: true` with the policy it had asked for echoed back. Walking S4's pod set found it: the only
      // way a basis circle becomes pod-backed is to be CREATED that way, and nobody could tell, because
      // the op that was supposed to change it reported success every time.
      //
      // `?.()` is the right tool for a genuinely optional collaborator. It is the wrong one when its
      // absence means the operation did not happen.
      const writeCirclePolicy = bundle?.podRouting?.setCirclePolicy;
      if (typeof writeCirclePolicy !== 'function') {
        return { error: 'storage-policy-writer-unavailable' };
      }
      try {
        await writeCirclePolicy.call(bundle.podRouting, a.groupId, next);
      } catch (e) {
        return { error: `storage-policy-write-failed:${e?.message ?? 'unknown'}` };
      }
      metrics?.record?.('group-storage-policy-update');
      return { groupId: a.groupId, storage: next, _sync: simulateSync() };
    }, {
      description: 'A3/A5: admin-only upgrade of the circle storage policy. One-way.',
      visibility:  'authenticated',
    }),

    /**
     * rotateMyGroupCode({groupId})
     *   — Phase 25.4.  Admin-only.  Mints a fresh membership code and
     *   SUPERSEDES every previous one for the circle.
     *
     *   It used to say it marked the previous one stale, and it did not: it only added a newer row, and
     *   the redeem gate accepted any row inside its own expiry plus a day. So rotating a code did not
     *   remove anybody — the old code kept admitting strangers for up to 24 hours (walked 2026-07-29,
     *   S6/J-A8). Rotation is an act of REMOVAL, and it now behaves like one; it removes no MEMBER: a
     *   membership has no expiry (a trail row's `expiresAt` is the invite's lifetime), so nobody already inside
     *   is evicted by this.
     */
    defineSkill('rotateMyGroupCode', async ({ parts, from }) => {
      const a = dataArgs(parts);
      if (typeof a.groupId !== 'string' || !a.groupId) return { error: 'groupId required' };
      if (members) {
        // The folded head, like every other authority question here, refusing when it has no answer.
        const isAdmin = isCircleAdmin(typeof isCircleAdminOfCircle === 'function'
          ? await isCircleAdminOfCircle(a.groupId ?? groupId, from) : null);
        if (!isAdmin) return { error: 'admin-only' };
      }

      // Look up rotation config from the latest group-rules item.
      const rulesItem = await _findLatestGroupRules(store, a.groupId);
      const rules = rulesItem?.source?.rules ?? {};
      const keyRotationMode = rules.keyRotationMode ?? 'admin-only';
      const rotationDays    = rules.rotationDays    ?? 30;
      // Per-call override > rules-stored admin pref > 1 h default.
      // Pre-2026-05-24 groups have no inviteExpiresInHours in rules —
      // they used to inherit rotationDays * 24, so honour that as the
      // legacy fallback before clamping to the 1 h default.
      const legacyHours = rotationDays * 24;
      const inviteExpiresInHours = (typeof a.inviteExpiresInHours === 'number'
          && a.inviteExpiresInHours >= 1 && a.inviteExpiresInHours <= 8760)
        ? a.inviteExpiresInHours
        : (typeof rules.inviteExpiresInHours === 'number'
            ? rules.inviteExpiresInHours
            : legacyHours);

      // B5 — this invite's own limit, chosen within the circle's ceiling (never above it).
      const inviteCeiling = circleInviteCeiling(rules);
      // A code BOUND to one person's key (the household bot's invite to someone who said yes): only that key
      // redeems it, once. It closes nobody else's code, and no rotation closes it.
      const boundTo = typeof a.boundTo === 'string' && a.boundTo ? a.boundTo : null;
      // "INVITE A BOT": the admin's choice that whoever redeems this code — and says it runs a function profile —
      // is admitted AS one (the admin's signed join then carries kind 'function'). Kept on this code record only, the
      // admin's own; single-use, and like a bound invite it does not rotate the circle's ordinary code.
      const forFunction = a.forFunction === true;
      const maxRedemptions = (boundTo || forFunction) ? 1 : clampInviteMaxRedemptions(a.maxRedemptions, inviteCeiling);

      const code = _freshMembershipCode();
      // Guarantee the rotated code has a strictly later issuedAt than
      // every existing code for this group (defends `_findLatestActiveCode`
      // ordering when calls land in the same ms).
      const allCodes = await store.listOpen({ type: 'membership-code' });
      const maxPrev = allCodes
        .filter(i => i?.source?.groupId === a.groupId)
        .reduce((m, i) => Math.max(m, i.source?.issuedAt ?? 0), 0);
      const issuedAt  = Math.max(Date.now(), maxPrev + 1);
      const expiresAt = issuedAt + inviteExpiresInHours * 60 * 60 * 1000;
      // Supersede the codes this one replaces, BEFORE minting the new one — if the mint fails we would
      // rather have closed the old door than leave two open.
      for (const prev of ((boundTo || forFunction) ? [] : allCodes).filter((i) => i?.source?.groupId === a.groupId
        && typeof i.source?.supersededAt !== 'number' && !i.source?.boundTo && !i.source?.forFunction)) {
        try {
          await store.update(prev.id, { source: { ...prev.source, supersededAt: issuedAt } }, { actor: from });
        } catch { /* best-effort per row: one un-superseded code must not abort the rotation */ }
      }
      const [codeItem] = await store.addItems(
        [{
          type:       'membership-code',
          text:       `Membership code for ${a.groupId}`,
          source:     {
            groupId: a.groupId, code, issuedAt, expiresAt,
            issuedBy: from, rotationDays, keyRotationMode, inviteExpiresInHours,
            maxRedemptions, ...(boundTo ? { boundTo } : {}), ...(forFunction ? { forFunction: true } : {}),
          },
          visibility: 'household',
        }],
        { actor: from },
      );
      metrics?.record?.('group-code-rotated');
      return {
        codeId: codeItem.id, code, expiresAt, maxRedemptions,
        inviteMaxRedemptions: inviteCeiling, _sync: simulateSync(),
      };
    }, {
      description: 'Admin-only: mint a fresh membership code (rotates the group secret).',
      visibility:  'authenticated',
    }),

    /**
     * getCurrentMembershipCode({groupId})
     *   — Phase 25.4.  Admins always.  Members only when the group's
     *   keyRotationMode is 'peer-distributable'.  Returns the latest
     *   non-expired code so the caller can pass it OOB to a newcomer.
     *   With `code`: what became of THAT code (`state`: open | superseded | used | expired; `no-code` when the circle
     *   never issued it), admin-only whatever the mode. The device that made an invite asks it to end what it kept up
     *   for that invite (its NKN, kept on for an invite with no connection point) when the invite ends sooner.
     */
    defineSkill('getCurrentMembershipCode', async ({ parts, from }) => {
      const a = dataArgs(parts);
      if (typeof a.groupId !== 'string' || !a.groupId) return { error: 'groupId required' };
      const rulesItem = await _findLatestGroupRules(store, a.groupId);
      const mode = rulesItem?.source?.rules?.keyRotationMode ?? 'admin-only';

      let isAdmin = false;
      if (members) {
        isAdmin = isCircleAdmin(typeof isCircleAdminOfCircle === 'function'
          ? await isCircleAdminOfCircle(a.groupId ?? groupId, from) : null);
      }
      if (mode === 'admin-only' && !isAdmin) return { error: 'admin-only' };

      if (typeof a.code === 'string' && a.code) {
        if (!isAdmin) return { error: 'admin-only' };
        const item = (await store.listOpen({ type: 'membership-code' }))
          .find((i) => i?.source?.groupId === a.groupId && i.source?.code === a.code);
        if (!item) return { error: 'no-code' };
        let state = 'open';
        if (typeof item.source.supersededAt === 'number') state = 'superseded';
        else if (!codeRedeemableNow(item)) state = 'expired';
        else {
          const v = await inviteRedemptionVerdict({ store, groupId: a.groupId, codeItem: item, requesterWebid: null });
          if (Number.isFinite(v.max) && v.used >= v.max) state = 'used';
        }
        return { code: a.code, state, expiresAt: item.source.expiresAt };
      }

      const latest = await _findLatestActiveCode(store, a.groupId);
      if (!latest) return { error: 'no-code' };
      // B5 — an invite that says nothing about how many people it can still admit is how "one code,
      // 300 members" stays invisible. The admin surfaces read these two straight off the answer.
      const verdict = await inviteRedemptionVerdict({
        store, groupId: a.groupId, codeItem: latest, requesterWebid: null,
      });
      return {
        code:       latest.source.code,
        issuedAt:   latest.source.issuedAt,
        expiresAt:  latest.source.expiresAt,
        keyRotationMode: mode,
        maxRedemptions:     verdict.max,
        redemptionsUsed:    verdict.used,
        inviteMaxRedemptions: circleInviteCeiling(rulesItem?.source?.rules),
      };
    }, {
      description: 'Read the current membership code (admin always; member if mode=peer-distributable).',
      visibility:  'authenticated',
    }),

    /**
     * redeemMembershipCode({groupId, code})
     *   — Phase 25.4.  Caller presents a code obtained out-of-band.
     *   If it matches the current code (or is within the 24h grace
     *   window of a previous one), the bundle records a
     *   `kind: 'membership-redemption'` audit item.  The actual
     *   GroupProof minting happens in `core.GroupManager.issueProof`
     *   — admins call that out-of-band after seeing the redemption.
     *   In V2 we keep the proof flow untouched; this skill is the
     *   "I have the code, please add me" half.
     */
    defineSkill('redeemMembershipCode', async ({ parts, from }) => {
      // Thin wrapper: the membership-state body lives in `@onderling/circles`
      // (`redeemMembershipCode`, §8c slice-b). Pinboard injects the store + helpers and binds the trailing
      // group-key grant to `grantPodAccess(controlAgent, …)` (the key custodian stays here, not in circles).
      return redeemMembershipCodeCore({
        store, members, metrics, simulateSync, emitSpine,
        grantKey: (opts) => grantPodAccess(controlAgent, opts),
        deriveSealingKey: deriveSealingKeyFromAddress,
        codeRedeemableNow, inviteRedemptionVerdict: verdictWithRoster(), INVITE_LIMIT_REACHED, verifyCircleLink, onOwnInvite,
      }, { a: dataArgs(parts), from });
    }, {
      description: 'Present a membership code obtained out-of-band; records redemption.',
      visibility:  'authenticated',
    }),

    /**
     * verifyMembershipCodeForPeer({groupId, code, requesterWebid})
     *   — 2026-05-24 cross-instance redeem.
     *
     *   Called by the ADMIN's substrate after receiving a peer-redeem
     *   request over NKN.  Validates the code in the admin's local
     *   store + records a `membership-redemption` for the requester.
     *   The peer-bridge layer reads this skill's reply and forwards
     *   to the joiner so they can write their own audit record.
     *
     *   Differs from redeemMembershipCode only in that the `from`
     *   actor is the admin (the substrate runner) but the recorded
     *   redemption tracks `requesterWebid` (the joiner) so the
     *   admin's roster sees the new member.
     *
     *   The reply intentionally includes the code's `codeId` so the
     *   joiner can mirror a local redemption that references it.
     */
    defineSkill('verifyMembershipCodeForPeer', async ({ parts, from }) => {
      // Thin wrapper: the admin-side peer-redeem body lives in `@onderling/circles`
      // (`verifyMembershipCodeForPeer`, §8c slice-b). Both grant sites (idempotent-repeat + main path) bind to
      // `grantPodAccess(controlAgent, …)`; the handle-uniqueness helpers are injected so circles stays pure.
      return verifyMembershipCodeForPeerCore({
        store, members, metrics, simulateSync, emitSpine,
        grantKey: (opts) => grantPodAccess(controlAgent, opts),
        deriveSealingKey: deriveSealingKeyFromAddress,
        codeRedeemableNow, inviteRedemptionVerdict: verdictWithRoster(), INVITE_LIMIT_REACHED, verifyCircleLink,
        withHandleClaim, admitterMayNot,
        // a join asked over NKN needs the pod the members share: the same storage answer `getCircleStoragePolicy` gives
        keepsSharedPod: async (gid) => postureHasSharedPod((await circleStoragePolicyOf(gid)).policy),
        // the circle's current bots, from the folded roster (provenKind: the admitting admin's word, never a member's
        // own claim): a joiner may not take a bot's name
        botNamesIn: (gid) => botNamesInCircle(scope, gid, from),
      }, { a: dataArgs(parts), from });
    }, {
      description: 'Admin-side peer validator: confirms a joiner-presented code + records redemption.',
      visibility:  'authenticated',
    }),

    /**
     * recordRemoteRedemption({groupId, code, codeId, expiresAt, confirmedBy})
     *   — 2026-05-24 cross-instance redeem (joiner-side mirror).
     *
     *   After the peer-bridge receives a successful
     *   verifyMembershipCodeForPeer reply from the admin, the joiner
     *   calls this skill locally to write its OWN
     *   `membership-redemption` row: the joiner's own roster reads its local trail.
     *
     *   `codeId` is the admin-side item-id (the joiner has no matching
     *   `membership-code` item locally — that's the whole point of
     *   the peer-bridge — so the codeId here is a foreign reference,
     *   useful only as an audit pointer back to the admin's substrate).
     */
    defineSkill('recordRemoteRedemption', async ({ parts, from }) => {
      const a = dataArgs(parts);
      if (typeof a.groupId !== 'string' || !a.groupId)
        return { error: 'groupId required' };
      if (typeof a.code !== 'string' || !a.code)
        return { error: 'code required' };
      // The ADMIN's per-circle address, as it rode back on the redeem response (2026-07-30). Same
      // deny-by-default check the admin applies to OURS in `verifyMembershipCodeForPeer`, and for the
      // same reason: an address is only ever recorded when its presenter PROVED control of the key
      // behind it, so a co-member who has merely seen the admin's address elsewhere cannot plant it.
      // Unproven ⇒ dropped, and the joiner keeps reaching the admin the old way.
      const verifiedAdminCircleAddress = (a.confirmedByCircleAddress
        && verifyCircleLink({
          groupId:   a.groupId,
          address:   a.confirmedByCircleAddress,
          memberRef: a.confirmedBy,   // the proof names the admin who confirmed: the row's own `confirmedBy`
          proof:     a.confirmedByCircleAddressProof,
        }))
        ? a.confirmedByCircleAddress : null;
      // The joiner's OWN per-circle address (wave 1 batch 5) — the row this skill writes is the row the
      // joiner's own roster projects for THEMSELVES, and until now it carried neither their address nor
      // their signing key: complete only on the ADMIN's side, locally not until a later announce healed
      // it (the canonical-only lag). Same deny-by-default proof check as every other address on this
      // path — it is the joiner's own device, but an unproven address must not enter a roster row here
      // any more than anywhere else (one rule, many enforcement points).
      const verifiedOwnCircleAddress = (a.circleAddress
        && verifyCircleLink({ groupId: a.groupId, address: a.circleAddress, memberRef: from, proof: a.circleAddressProof }))
        ? a.circleAddress : null;
      const [item] = await store.addItems([{
        type:       'membership-redemption',
        text:       `${from} (peer-confirmed) for ${a.groupId}`,
        source:     {
          groupId:     a.groupId,
          // the code is an admin's secret and this row lives in the circle's store: it names the code by id only
          codeId:      a.codeId ?? null,
          redeemedBy:  from,
          redeemedAt:  Date.now(),
          expiresAt:   a.expiresAt ?? null,
          confirmedBy: a.confirmedBy ?? null,
          channel:     'peer',
          // The joiner's own signing key — webid == the secure-mesh signing address in this
          // architecture (the same identity the admin-side row records as `signingPublicKey`).
          signingPublicKey: from,
          // …and their own per-circle address + proof (verified above), so the local roster row is
          // COMPLETE AT REDEEM, exactly as the admin's copy of it is.
          ...(verifiedOwnCircleAddress ? { circleAddress: verifiedOwnCircleAddress } : {}),
          ...(verifiedOwnCircleAddress ? { circleAddressProof: a.circleAddressProof } : {}),
          // …and the per-circle ADDRESS that admin answers on in this circle (proof-verified above).
          // `deriveRoster` projects it onto the admin's roster row, which is what lets a send to them
          // resolve on the circle-address rung instead of falling through to their global key.
          ...(verifiedAdminCircleAddress ? { confirmedByCircleAddress: verifiedAdminCircleAddress } : {}),
          // …and its proof, for the same relay reason as the joiner's own (2026-08-02).
          ...(verifiedAdminCircleAddress ? { confirmedByCircleAddressProof: a.confirmedByCircleAddressProof } : {}),
          // …and the admin's display (W10): `deriveRoster` projects it as their handle on THIS device's roster.
          ...(typeof a.confirmedByDisplay === 'string' && a.confirmedByDisplay ? { confirmedByDisplay: a.confirmedByDisplay } : {}),
          // Handle presented in THIS circle (Wave B) — recorded joiner-side so
          // `listMyHandles` can surface it as a prior handle later.
          ...(typeof a.peerDisplay === 'string' && a.peerDisplay ? { peerDisplay: a.peerDisplay } : {}),
        },
        visibility: 'household',
      }], { actor: from });
      // THE ADMIN'S JOIN, carried on the reply: a joiner who LEFT or was removed holds its own exit on its lane and no
      // longer hears the circle's fan, so without this its fold keeps saying "out" after a redeem the admin accepted. It
      // lands through this device's membership rail — the same gate a fanned statement passes (the admin's address is
      // proven on the row written just above) — and the fold re-admits causally: a join after the exit.
      let rejoined = null;
      if (a.joinStatement?.body && a.joinStatement?.sig && typeof membershipRead?.ingest === 'function') {
        try { rejoined = !!(await membershipRead.ingest(a.groupId, a.joinStatement))?.ok; } catch { rejoined = false; }
      }
      // 2026-05-24 — also persist the rules locally so /group-rules
      // works on the joiner side after join.  Caller (basis's
      // join-group wizard) reads `rules` from the invite URL payload
      // and forwards it here.  Idempotent: skip if a group-rules
      // item for this groupId already exists.
      if (a.rules && typeof a.rules === 'object') {
        const existing = await store.listOpen({ type: 'group-rules' });
        const already = existing.find(i => i?.source?.groupId === a.groupId);
        if (!already) {
          // `text` is what `listMyCircles` reads back as the circle's NAME — for the admin it is the
          // name they typed (createGroupV2 writes it there). A joiner's copy used to carry a synthetic
          // label, so a joined circle could never read as anything but its id even once the rules had
          // arrived. The invite now carries the name (L55); it lands here, and the tile names itself.
          await store.addItems([{
            type:       'group-rules',
            text:       (typeof a.name === 'string' && a.name.trim())
              ? a.name.trim()
              : mirroredRulesPlaceholder(a.groupId),
            // The doc's OWN version, not a constant: the invite now carries the admin's current doc
            // (L55), and a v3 doc stamped "version 1" made a fresh joiner read as three versions behind
            // a head it already held.
            source:     { groupId: a.groupId, rules: a.rules, version: Number.isFinite(a.rules?.version) ? a.rules.version : 1, mirrored: true },
            visibility: 'household',
          }], { actor: from });
        }
      }
      return {
        redemptionId: item.id,
        groupId:      a.groupId,
        validUntil:   a.expiresAt ?? null,
        // whether the admin's join landed here (null: none came with the reply)
        rejoined,
        _sync:        simulateSync(),
      };
    }, {
      description: 'Joiner-side mirror: records a peer-confirmed redemption + rules locally.',
      visibility:  'authenticated',
    }),

    /**
     * listCirclePostsSince({groupId, sinceMs})
     *   — (2026-05-24). Returns broadcast posts in groupId
     *   added after `sinceMs`.  Used by the catch-up flow:
     *
     *     - Joiner comes online → asks each peer "anything new in
     *       circle X since timestamp T?"
     *     - Peer (admin or member) calls this skill → packages each
     *       result as a circle-post envelope back to the joiner
     *
     *   Output items match what fan-out's payload-builder needs:
     *   {requestId, text, type, kind, from, targets, ...} so the
     *   caller can re-package without extra lookups.
     */
    defineSkill('listCirclePostsSince', async ({ parts, from }) => {
      const a = dataArgs(parts);
      if (typeof a.groupId !== 'string' || !a.groupId)
        return { error: 'groupId required' };
      const sinceMs = (typeof a.sinceMs === 'number' && Number.isFinite(a.sinceMs))
        ? a.sinceMs : 0;
      const all = await store.listOpen();
      const posts = [];
      for (const it of all) {
        // Only broadcast-shaped (mirrored OR locally-posted-to-group) items.
        const targets = it?.source?.targets ?? [];
        const inGroup = Array.isArray(targets)
          && targets.some(t => t?.kind === 'group' && t?.groupId === a.groupId);
        if (!inGroup) continue;
        const ts = it.addedAt ?? 0;
        if (ts <= sinceMs) continue;
        // Reuse the broadcast payload shape (Phase 52.7.2) so the
        // caller can dispatch via the existing circle-post envelope.
        posts.push({
          requestId:      it.source?.requestId ?? it.id,
          text:           it.text ?? '',
          from:           it.source?.from ?? it.addedBy ?? null,
          fromPubKey:     it.source?.fromPubKey ?? null,
          fromPeerAddr:    it.source?.fromPeerAddr ?? null,
          type:           it.type ?? 'request',
          kind:           it.kind ?? null,
          dueAt:          it.dueAt ?? null,
          categoryId:     it.source?.categoryId ?? null,
          skillTags:      Array.isArray(it.source?.skillTags) ? it.source.skillTags : [],
          requiredSkills: it.requiredSkills ?? [],
          targets,
          // toBroadcastShape — this payload feeds circle-post envelopes
          // to a catching-up joiner; the local-only `ref` (install-local
          // cache path) must never ride along (Phase 39 privacy
          // invariant — previously leaked here).
          attachments:    toBroadcastShape(it.source?.attachments),
          ...(Array.isArray(it.source?.embeds) && it.source.embeds.length > 0
            ? { embeds: it.source.embeds } : {}),
          // Drivers #5 — carry the author's explicit driver signature to catch-up receivers (skillTags
          // already ride above, so the matcher works even without this; this is the explicit intent).
          ...(it.source?.driverSignature && typeof it.source.driverSignature === 'object'
            ? { driverSignature: it.source.driverSignature } : {}),
          _addedAt:       ts,
        });
      }
      posts.sort((a, b) => (a._addedAt ?? 0) - (b._addedAt ?? 0));
      const decorated = posts.map((p) => ({ ...p, _lastSync: p._addedAt ?? Date.now() }));
      return { groupId: a.groupId, sinceMs, posts: decorated, _sync: simulateSync() };
    }, {
      description: 'List broadcast posts in groupId added after sinceMs (catch-up).',
      visibility:  'authenticated',
    }),

    /**
     * getLatestPostAddedAt({groupId})
     *   — (2026-05-24). Returns the max `addedAt` we have
     *   for broadcast posts in groupId — joiner's catch-up
     *   high-water mark.  0 when never received anything.
     */
    defineSkill('getLatestPostAddedAt', async ({ parts }) => {
      const a = dataArgs(parts);
      if (typeof a.groupId !== 'string' || !a.groupId)
        return { error: 'groupId required' };
      const all = await store.listOpen();
      let max = 0;
      for (const it of all) {
        const targets = it?.source?.targets ?? [];
        const inGroup = Array.isArray(targets)
          && targets.some(t => t?.kind === 'group' && t?.groupId === a.groupId);
        if (!inGroup) continue;
        const ts = it.addedAt ?? 0;
        if (ts > max) max = ts;
      }
      return { groupId: a.groupId, latestAt: max };
    }, {
      description: 'High-water mark: latest addedAt for broadcast posts in groupId.',
      visibility:  'authenticated',
    }),

    /**
     * recordCircleAddressAnnouncement({groupId, memberWebid?, circleAddress, circleAddressProof})
     *   — the RECEIVE half of per-circle address announcing (B2, 2026-08-02).
     *
     *   A join teaches exactly two devices about each other: the joiner proves its per-circle
     *   address to the admin, and the admin's proven address rides back on the redeem response.
     *   Two JOINERS were never taught each other's, so in a circle of three, admin↔joiner delivery
     *   worked and joiner↔joiner silently did not — with the per-user global-address fallback off
     *   (the default) a send to them is refused rather than downgraded. This skill is where the
     *   missing fact lands.
     *
     *   PROOF, not claim. The announcement is verified with the same deny-by-default
     *   `verifyCircleLink` the join uses, via `verifyCircleAddressAnnouncement`. An unproven or
     *   forged address writes NOTHING and answers `{ok:false, reason:'unproven-address'}` — an
     *   honest refusal, never a silent no-op.
     *
     *   WHOSE row may this write? A REMOTE caller may
     *   only ever write their OWN row (`memberWebid` ignored, `from` wins) and may only UPDATE a row
     *   that already exists — a stranger cannot announce themselves into a circle. The LOCAL path
     *   (the peer bridge, which substitutes the authenticated envelope sender, and the admin
     *   relaying a member's announcement on) may name a member and may create their row: that is
     *   the join-time relay of a proven address, which only the local side can carry.
     *
     *   It PATCHES the durable trail rather than appending a second row, because
     *   `deriveRoster` merges trail rows first-non-null-wins: a second row carrying a NEW address
     *   would lose to the stale one it was meant to replace. Both shapes are patched — the member's
     *   own `circleAddress` and, when they are the admin we joined through, `confirmedByCircleAddress`.
     *
     *   Returns: { ok:true, groupId, memberWebid, circleAddress, patched, created, unchanged }
     *          | { ok:false, reason }.
     */
    defineSkill('recordCircleAddressAnnouncement', async ({ parts, from }) => {
      // Thin wrapper: the receive-half logic lives in `@onderling/circles`
      // (`recordCircleAddress`). Pinboard injects the store, the proof verifier,
      // and its `_sync` producer, and passes the parsed args + carrier context.
      return recordCircleAddress(
        { store, verifyCircleAddressAnnouncement, simulateSync, memberProofVersion },
        { a: dataArgs(parts), from, localActor: localActorIn(dataArgs(parts).groupId) },
      );
    }, {
      description: 'Record a member\'s PROVEN per-circle address for a circle (the receive half of address announcing).',
      visibility:  'authenticated',
    }),

    /**
     * listConsentingPeers({groupId})
     *   — (2026-05-24). Returns members of groupId who
     *   gave a `shareCard` (consented to mesh address-sharing).
     *   Used by admin to decide who to propagate when a new
     *   joiner arrives.  Skips self.
     */
    defineSkill('listConsentingPeers', async ({ parts, from }) => {
      const a = dataArgs(parts);
      if (typeof a.groupId !== 'string' || !a.groupId)
        return { error: 'groupId required' };
      const all = await store.listOpen({ type: 'membership-redemption' });
      const peers = [];
      const seen = new Set();
      for (const it of all) {
        const src = it.source ?? {};
        if (src.groupId !== a.groupId) continue;
        if (!src.shareCard) continue;
        const addr = src.redeemedBy;
        if (typeof addr !== 'string' || !addr) continue;
        if (addr === from) continue;
        if (seen.has(addr)) continue;
        seen.add(addr);
        peers.push({ addr, display: src.peerDisplay ?? null });
      }
      return { peers, _sync: simulateSync() };
    }, {
      description: 'List circle members who consented to mesh address-sharing.',
      visibility:  'authenticated',
    }),

    /**
     * listMyCircles()
     *   — 2026-05-24 cross-instance fan-out support.
     *
     *   Returns the set of circle groupIds the calling actor is in,
     *   from TWO sources combined:
     *
     *   1. `membership-redemption` items where redeemedBy === from
     *      (joiner side — the actor redeemed someone else's code).
     *   2. `group-rules` items where addedBy === from (creator/admin
     *      side — admins don't have a redemption for circles they
     *      created themselves; they ARE the implicit owner).
     *
     *   Used by the basis fan-out layer to address every
     *   relevant circle when /post doesn't pin one explicitly.
     */
    defineSkill('listMyCircles', async ({ from }) => {
      const ids = new Set();
      const redemptions = await store.listOpen({ type: 'membership-redemption' });
      for (const it of redemptions) {
        if (it?.source?.redeemedBy !== from) continue;
        const gid = it?.source?.groupId;
        if (typeof gid !== 'string' || !gid) continue;
        ids.add(gid);
      }
      const rules = await store.listOpen({ type: 'group-rules' });
      /**
       * groupId → the name a PERSON gave the circle. `createGroupV2` writes it as the rules item's
       * `text`, and until now this op returned ids only — so every shell fell back to showing the id.
       * That was invisible while an id was a slug of the name (it looked like a name); the moment ids
       * became derived, circle headers and tiles started reading `9fccd3f727b081ab20566840`.
       *
       * Collected from EVERY rules row for the circle, not only the ones this device authored: a joiner
       * holds the circle's rules without having written them, and they are owed its name just as much.
       */
      // THE ONE NAME READ (circleNamesFromRules): the highest-version head that carries a name, never the key, never a
      // joiner's placeholder (a shell shows no name rather than a key)
      const names = circleNamesFromRules(rules, { isPlaceholder: (label, gid) => label === mirroredRulesPlaceholder(gid) });
      for (const it of rules) {
        const gid = it?.source?.groupId;
        if (typeof gid !== 'string' || !gid) continue;
        if (it?.addedBy !== from) continue;
        ids.add(gid);
      }
      // A circle I have LEFT (or been removed from) is not one of "my circles" — and the membership lane's fold is what
      // says so: my own `leave` (or an admin's `evict`) as my last word there, and me not on the folded roster. My own
      // leave is a statement in this device's own log, so it folds offline, at boot, with nothing else to read; a leave
      // made on a sibling arrives by the lane's catch-up. This is not cosmetic: this list drives `primeCircleSecurity`
      // and the relay's per-circle address registration, so a circle wrongly listed is one re-registered on the relay.
      const left = [];
      // …and one an admin REMOVED me from: out of "my circles" too (its security half — the address off the relays, the
      // keys unbound — ran when the evict folded), but a person's shells still show it, marked and read-only, until they
      // close it (which forgets the circle's rows here). A box lists `circles` only.
      const removed = [];
      const memberCounts = {};
      for (const gid of [...ids]) {
        let says = null;
        try { says = await circleSaysOf(scope, gid, from); } catch { says = null; }
        const { admin = false, members = null } = says ?? {};
        // the roster read above also says how many are in it: the list row's "N members" (none where no roster folded)
        if (Number.isInteger(members)) memberCounts[gid] = members;
        // A CIRCLE WITH NO RULES ROW HERE (the Fairphone's nameless circle, 2026-11-30: its rules row and code gone with no
        // delete anywhere) is said once per start, with counts and admin yes/no only, never a row's content: the next
        // one is caught with its data. Its name, its invite's rules and a rules change all hang on that row.
        if (!RULES_ROW_SAID.has(gid) && !rules.some((it) => it?.source?.groupId === gid)) {
          RULES_ROW_SAID.add(gid);
          let codes = 0;
          try { codes = (await store.listOpen({ type: 'membership-code' })).filter((it) => it?.source?.groupId === gid).length; } catch { codes = 0; }
          const redemptionsHere = redemptions.filter((it) => it?.source?.groupId === gid).length;
          console.warn(`[rules] circle ${String(gid).slice(0, 12)}: no rules row here (codes ${codes}, redemptions ${redemptionsHere}, admin ${admin ? 'yes' : 'no'})`);
        }
        const out = exitOfSays(says);
        if (out) { ids.delete(gid); (out === 'removed' ? removed : left).push(gid); }
      }
      return {
        circles: [...ids],
        // Names alongside the ids, so a shell never has to show an identifier where a name belongs.
        names: Object.fromEntries([...ids].filter((g) => names.has(g)).map((g) => [g, names.get(g)])),
        // …and how many members each has (the folded roster), so a shell's row can say "N members"
        memberCounts: Object.fromEntries([...ids].filter((g) => g in memberCounts).map((g) => [g, memberCounts[g]])),
        // …the circles this device's person LEFT — what a sibling that slept through the leave is told on connect…
        left,
        // …and the ones an admin removed them from, with their names: shown read-only until the person closes them.
        removed: removed.map((g) => ({ id: g, name: names.get(g) ?? null })),
        _sync: simulateSync(),
      };
    }, {
      description: 'List the circle groupIds the calling actor is a member or admin of, with the names people gave them.',
      visibility:  'authenticated',
    }),
    /**
     * HAS THIS DEVICE'S PERSON LEFT THIS ONE CIRCLE, or been removed from it? The same reading the circle list makes of
     * each circle (`circleSaysOf` + `exitOfSays`), for one circle, of every self the caller names (`selves`: this
     * device's own, the default and each persona; absent, the caller). A leave takes the circle off the persona that
     * was in it, so afterwards the circle is nobody's on this device: which self left cannot be asked of the circle.
     * Out = no self named is on its roster, and one of them left it (removed: an admin's evict). Asked before every
     * write into a circle: kept reads of one circle, not a list of every circle.
     * `{exit: 'left'|'removed'|null}`; null also where nothing could be read (a read failing is not a leave).
     */
    defineSkill('myCircleExit', async ({ parts, from }) => {
      const a = dataArgs(parts) ?? {};
      const groupId = a.groupId;
      if (typeof groupId !== 'string' || !groupId) return { exit: null, error: 'missing-groupId' };
      const named = Array.isArray(a.selves) ? a.selves.filter((x) => typeof x === 'string' && x) : [];
      const selves = named.length ? [...new Set(named)] : [from];
      let exit = null;
      for (const self of selves) {
        let says = null;
        try { says = await circleSaysOf(scope, groupId, self); } catch { says = null; }
        if (says?.onRoster) return { exit: null };
        exit = exit ?? exitOfSays(says);
      }
      return { exit };
    }, {
      description: 'Has this device\'s person (the selves named) left this circle, or been removed from it? left / removed / null, by the fold of its membership lane.',
      visibility:  'private',
    }),
    /**
     * CLOSE a circle an admin removed me from. Refused unless the fold says so (my last word there is an `evict` and I
     * am off its roster) — never a way to drop a circle I am in. Forgets what this device held of it (the store's rows,
     * the device-log entries) and the rows here that listed it, so it is in neither list and a restart keeps it gone.
     * All of it local, beneath the stores: no member hears of it.
     */
    defineSkill('dismissRemovedCircle', async ({ parts, from }) => {
      const groupId = dataArgs(parts)?.groupId;
      if (typeof groupId !== 'string' || !groupId) return { ok: false, error: 'missing-groupId' };
      let folded = null;
      let rows = null;
      try {
        rows = await projectCircleRoster({
          store: scope.store, groupId, circleSignerFor: scope.circleSignerFor, membershipRead: scope.membershipRead,
          selfSigner: scope.selfSigner ?? null, observeFold: (f) => { folded = f; },
        });
      } catch { rows = null; }
      const onRoster = Array.isArray(rows) && rows.some((m) => (m?.webid ?? m?.id) === from);
      if (folded?.lastExit?.[from] !== 'evict' || onRoster) return { ok: false, error: 'not-removed' };
      const listing = [
        ...(await store.listOpen({ type: 'membership-redemption' })),
        ...(await store.listOpen({ type: 'group-rules' })),
      ].filter((it) => it?.source?.groupId === groupId);
      if (listing.length === 0) return { ok: false, error: 'not-removed' };   // already closed here
      const forgot = typeof forgetCircleContent === 'function' ? await forgetCircleContent(groupId) : null;
      const dropped = await store.removeItems(listing.map((it) => it.id), { actor: localActor });
      return { ok: true, rows: forgot?.rows ?? 0, entries: forgot?.entries ?? 0, listed: dropped.length };
    }, {
      description: 'Close a circle an admin removed you from: forget what this device held of it. Refused for a circle you are in.',
      visibility:  'private',
    }),

    /**
     * listMyHandles()
     *   — Phase 4 Wave B (NOTE-identity-and-linkability, Decision B).
     *
     *   Returns the DISTINCT handles the calling actor has used across the circles
     *   they belong to, drawn from the caller's OWN `membership-redemption` rows
     *   (`source.peerDisplay` where `redeemedBy === from`). This is the source for
     *   the join wizard's prior-handle suggestion dropdown — your own information
     *   only, so surfacing it leaks nothing about anyone else, and it lets you re-use
     *   a handle you like. Case-folded + de-duplicated; newest first.
     *
     *   Returns: { handles: [string, ...] }
     */
    defineSkill('listMyHandles', async ({ from }) => {
      const redemptions = await store.listOpen({ type: 'membership-redemption' });
      const mine = redemptions
        .filter((it) => it?.source?.redeemedBy === from && typeof it?.source?.peerDisplay === 'string' && it.source.peerDisplay)
        .sort((p, q) => (q?.source?.redeemedAt ?? 0) - (p?.source?.redeemedAt ?? 0));
      const seen = new Set();
      const handles = [];
      for (const it of mine) {
        const h = String(it.source.peerDisplay).trim().toLowerCase();
        if (!h || seen.has(h)) continue;
        seen.add(h);
        handles.push(h);
      }
      return { handles, _sync: simulateSync() };
    }, {
      description: 'List the DISTINCT handles the calling actor has used across their circles (own info).',
      visibility:  'authenticated',
    }),

    /**
     * listGroupRoster({groupId})
     *   — 2026-05-24 cross-instance fan-out support.
     *
     *   Returns the addresses we know for the calling actor's circle
     *   peers, drawn from `membership-redemption` items.  The chat
     *   layer uses this to fan out /post envelopes over NKN.
     *
     *   Two sources collapse into the same list:
     *     - On the ADMIN side: rows we wrote via
     *       `verifyMembershipCodeForPeer` carry `redeemedBy = joinerPeerAddr`.
     *     - On the JOINER side: rows we wrote via
     *       `recordRemoteRedemption` carry `confirmedBy = adminPeerAddr`.
     *
     *   We collect every non-self, non-empty `redeemedBy` + `confirmedBy`
     *   for the group, dedupe, and return as a flat list.  Caller can
     *   pass any of them to its transport layer for fan-out.
     *
     *   Returns: { members: [{addr, role: 'admin'|'member'}, ...] }
     */
    defineSkill('listGroupRoster', async ({ parts, from }) => {
      // Thin wrapper: the roster-read logic (including the foreign-caller gate) lives
      // in `@onderling/circles` (`listCircleRoster`). Pinboard injects the store, the
      // shared exit + foreign-caller helpers, and its `_sync` producer, and passes the
      // parsed args + carrier context.
      return listCircleRoster(
        {
          store, rosterCallerIsForeign, simulateSync,
          // The SAME folded projection every other authority answer here reads, spine and all — so
          // "am I still in this circle" gets the same answer at this door as at every other.
          projectCircleRoster: ({ groupId: gid }) => projectCircleRoster({
            store, groupId: gid, circleSignerFor, membershipRead, selfSigner,
          }),
        },
        { a: dataArgs(parts), from, localActor: localActorIn(dataArgs(parts).groupId) },
      );
    }, {
      description: 'List addresses for the calling actor\'s circle peers (fan-out roster).',
      visibility:  'authenticated',
    }),


    /**
     * getGroupRules({groupId})
     *   — return the latest `group-rules` item for `groupId` (or null).
     */
    wire('getGroupRules', {
      description: 'Return the latest group-rules item for a group.',
      visibility:  'authenticated',
    }),

    /**
     * acceptGroupRules({groupId})
     *   — the calling actor read + accepted the circle's CURRENT rules: the member's own signed `rules-accept`
     *   statement on the membership spine, which supersedes the version on their signed join on EVERY device (the
     *   re-accept half of the rules-acceptance decision, 2026-08-20). The statement is the one record of the act;
     *   `rulesAccepted` rides the result when it was emitted, and the core's refusal (no human rules, no rail) is said.
     */
    defineSkill('acceptGroupRules', async ({ parts, from }) => {
      const a = dataArgs(parts);
      if (typeof a.groupId !== 'string' || !a.groupId) return { error: 'groupId required' };
      const spine = await acceptGroupRulesCore({ store, emitSpine }, { a, from });
      if (!spine?.ok) return { error: spine?.error ?? 'not-accepted', _sync: simulateSync() };
      return { ok: true, rulesAccepted: spine.rulesAccepted, _sync: simulateSync() };
    }, {
      description: 'Accept the circle\'s current rules: the member\'s signed rules-accept on the membership spine.',
      visibility:  'authenticated',
    }),

    /**
     * getDataLocation()
     *   — names the operator + pod / data location so the "Where is
     *   my data?" screen has something to render.  Values come from
     *   `dataLocationConfig` injected at factory time; defaults are
     *   placeholders.
     */
    defineSkill('getDataLocation', async () => ({
      relayOperator: dataLocationConfig?.relayOperator ?? null,
      relayUrl:      dataLocationConfig?.relayUrl      ?? null,
      podIssuer:     dataLocationConfig?.podIssuer     ?? null,
      podRoot:       dataLocationConfig?.podRoot       ?? null,
    }), {
      description: 'Return where the user\'s data + traffic live (relay operator + pod).',
      visibility:  'authenticated',
    }),

    /**
     * getPrivacyNotice({lang?})
     *   — Pinboard's closed-beta privacy notice.  Defaults to NL.
     */
    defineSkill('getPrivacyNotice', async ({ parts }) => {
      const a = dataArgs(parts);
      const lang = a.lang ?? 'nl';
      // the storage item says what is true for THIS device: on a pod when a pod session is there, else on the device
      const onPod = podSignInStatus({ bundle }).signedIn === true || !!dataLocationConfig?.podRoot;
      return { lang, sections: getPrivacyNotice(lang, { onPod }) };
    }, {
      description: 'Return the closed-beta privacy notice in the requested language.',
      visibility:  'authenticated',
    }),

    // ── Pinboard V1 Phase 10 (2026-05-06) — closed-beta hardening ────────────

    // ── Pinboard V1 Phase 13 (2026-05-06) — UX completeness ─────────────────

    /**
     * checkDuplicate({text})
     *   — pre-submit check: would this near-duplicate one of my
     *   last 5 posts in the current group?  Pure read; doesn't
     *   write or claim.
     */
    defineSkill('checkDuplicate', async ({ parts, from }) => {
      const a = dataArgs(parts);
      if (typeof a.text !== 'string' || !a.text) return { duplicate: null };
      const open = await store.listOpen({});
      const mine = open.filter(i => i.addedBy === from)
        .sort((p, q) => (q.addedAt ?? 0) - (p.addedAt ?? 0))
        .slice(0, 5);
      const hit = findNearDuplicate(a.text, mine);
      if (!hit) return { duplicate: null };
      return {
        duplicate: { id: hit.duplicate.id, text: hit.duplicate.text },
        ratio:     hit.ratio,
      };
    }, {
      description: 'Soft-warn if a candidate post body is a near-duplicate of one of my recent posts.',
      visibility:  'authenticated',
    }),

    /**
     * listMyStalePosts({thresholdDays?: number=30})
     *   — return the calling actor\'s open posts older than
     *   `thresholdDays`.  Powers the stale-post nudge UI.
     */
    defineSkill('listMyStalePosts', async ({ parts, from }) => {
      const a = dataArgs(parts);
      const days = typeof a.thresholdDays === 'number' ? a.thresholdDays : 30;
      const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
      const open = await store.listOpen({});
      const mine = open.filter(i =>
        i.addedBy === from
        && (i.type === 'ask' || i.type === 'offer' || i.type === 'lend' || i.type === 'request')
        && (i.addedAt ?? 0) < cutoff,
      );
      return { stale: decorateWithLastSync(mine), _sync: simulateSync() };
    }, {
      description: 'Return my open posts older than thresholdDays (default 30).',
      visibility:  'authenticated',
    }),

    /**
     * exportMyData()
     *   — POJO snapshot of everything the agent knows about the
     *   calling actor: MemberMap entry, items they authored, and
     *   the audit trail.  Apps offer this as a "Take my data"
     *   download (frontend serialises to .json or .zip).
     */
    defineSkill('exportMyData', async ({ from }) => {
      const member = (await selfProfile?.get?.(from).catch?.(() => null)) ?? null;
      const allOpen   = await store.listOpen({});
      const allAudit  = await store.auditLog?.({ actor: from }).catch(() => []) ?? [];
      const myItems   = allOpen.filter(i => i.addedBy === from);
      // Closed-completed items: listOpen excludes them; ItemStore exposes
      // listOpen + listAll(?)  Use listOpen now — closed items don't
      // belong in an "active state" export. adds listAll if the
      // export needs it.
      return {
        webid:          from,
        member,
        items:          myItems,
        audit:          Array.isArray(allAudit) ? allAudit : [],
        exportedAt:     Date.now(),
      };
    }, {
      description: 'Snapshot the calling actor\'s data (member entry + own items + audit).',
      visibility:  'authenticated',
    }),

    /**
     * leaveGroup({groupId, deletePosts?: bool=false})
     *   — record an audit-trail "I left this group" item; optionally
     *   delete the calling actor's own items.  Pod-side notification
     *   to admin / other members is V2 (needs chat-agent integration);
     *   V1 leaves a footprint in item-store the admin can spot.
     */
    // B★ B3 NOT wired (conflict a): phase10.test.js pins
    // `leaveGroup({})` → `{error:'groupId required'}` returned, but the op
    // declares groupId required so wireSkill would THROW instead. Kept hand-written.
    defineSkill('leaveGroup', async ({ parts, from }) => {
      // Thin wrapper: the leave-state body lives in `@onderling/circles` (`leaveGroup`, §8c slice-b). The
      // trailing revoke+rotate binds to `revokePodAccess(controlAgent, …)`; `metrics` rides inside that hook.
      return leaveGroupCore({
        store, simulateSync, notifier, emitSpine,
        revokeKey: (opts) => revokePodAccess(controlAgent, { ...opts, metrics }),
      }, { a: dataArgs(parts), from });
    }, {
      description: 'Record group-leave audit + optionally delete the actor\'s own items.',
      visibility:  'authenticated',
    }),

    // ── Pinboard V1 Phase 6 (2026-05-06) — handle / displayName / reveal ─────
    // (skill block below — kept in original location for git friendliness)

    /**
     * getMyProfile()
     *   — the calling actor's own profile: their self's persona record (handle, display name, availability, place).
     */
    defineSkill('getMyProfile', async ({ from }) => {
      const p = await selfProfile?.get?.(from).catch?.(() => null);
      if (!p) return { entry: null };
      return { entry: { webid: from, handle: p.handle, displayName: p.displayName, availability: p.availability, holidayMode: p.availability === 'away', location: p.location } };
    }, {
      description: 'Return the calling actor\'s own profile (their self\'s persona record: handle, name, away, place).',
      visibility:  'authenticated',
    }),

    // ── Pinboard V1 Phase 14 (2026-05-06) — peer chat + reply ───────────────

    /**
     * respondToItem({itemId, body})
     *   — open a chat thread with the post author.  threadId =
     *   originating post's id; first message body becomes the
     *   thread's first chat-message; the post's claim is recorded
     *   (via item-store.claim) so the requester sees a claim too.
     */
    wire('respondToItem', {
      description: 'Open a chat thread on a post + send the first message; soft-claims the post.',
      visibility:  'authenticated',
    }),


    // ── Pinboard V1 Phase 16 (2026-05-06) — group ops admin polish ──────────

    /**
     * listGroupMembers({groupId})
     *   — return the members of a group as MemberMap entries.
     *   `groupId` defaults to the bundle's current group.
     */
    wire('memberStatus', {
      description: 'Is a member still in, after the admission a key change follows? in / out / null (cannot place), in the membership lane\'s causal order.',
      visibility:  'private',
    }),

    wire('listGroupMembers', {
      description: 'List the members of a group. To a member peer: identity + keys + address + role + handle + their own release only (allowlist); a non-member peer is refused; the local shell gets the full view. circleAddress when known).',
      visibility:  'authenticated',
    }),

    /**
     * broadcastCircleMedia({groupId, key, sealed, msgId?, ts?})
     *   — a circle file's sealed bytes, to every member once (files in a circle). The circle media composition's fan
     *   bucket calls it when a member posts a file; receivers keep the bytes in their device blob store
     *   (basis `circleMediaFan.js`, the `circle-media-bytes` door). Only the sealed text travels.
     */
    defineSkill('broadcastCircleMedia', async ({ parts, from }) => {
      const a = dataArgs(parts);
      const _groupId = a.groupId ?? groupId;
      if (!_groupId)                                          return { error: 'groupId-required' };
      if (typeof a.key !== 'string' || !a.key)                return { error: 'key-required' };
      if (typeof a.sealed !== 'string' || !a.sealed)          return { error: 'sealed-required' };
      const msgId = typeof a.msgId === 'string' && a.msgId ? a.msgId : `circle-media-${a.key}`;
      const ts = typeof a.ts === 'number' && Number.isFinite(a.ts) ? a.ts : Date.now();
      return broadcastToCircle({
        circleId: _groupId, kind: 'circle-media-bytes', from,
        extras: { circleId: _groupId, msgId, ts, key: a.key, sealed: a.sealed, fromActor: a.fromActor ?? from ?? null },
        metric: 'circle-media-fanout',
        // `to` narrows it to the members named: the answer to a member who asked for a file goes to that member alone
        only: Array.isArray(a.to) ? a.to.filter((x) => typeof x === 'string' && x) : null,
      });
    }, {
      description: "Send a circle file's sealed bytes to every other member once (chat.send subtype:circle-media-bytes), or with `to` to those members alone; receivers keep them in their device blob store.",
      visibility:  'authenticated',
    }),

    /**
     * A member whose device missed a circle file asks the member who posted it (`to`: the poster alone) for its bytes
     * (chat.send subtype:circle-media-request, `{circleId, key, digest}`). The poster's device answers through
     * `broadcastCircleMedia` narrowed to the asker (basis `circleMediaFan.js`, the `circle-media-request` door).
     */
    defineSkill('askCircleMedia', async ({ parts, from }) => {
      const a = dataArgs(parts);
      const _groupId = a.groupId ?? groupId;
      const to = Array.isArray(a.to) ? a.to.filter((x) => typeof x === 'string' && x) : [];
      if (!_groupId)                                          return { error: 'groupId-required' };
      if (typeof a.key !== 'string' || !a.key)                return { error: 'key-required' };
      if (typeof a.digest !== 'string' || !a.digest)          return { error: 'digest-required' };
      if (to.length === 0)                                    return { error: 'to-required' };
      return broadcastToCircle({
        circleId: _groupId, kind: 'circle-media-request', from,
        // the file's digest (the post's line names it): the device asked answers only with the copy it names
        extras: { circleId: _groupId, msgId: `circle-media-request-${a.key}-${Date.now()}`, ts: Date.now(), key: a.key,
          digest: a.digest },
        metric: 'circle-media-request', only: to,
      });
    }, {
      description: "Ask the member who posted a circle file for its bytes (chat.send subtype:circle-media-request to that member alone).",
      visibility:  'authenticated',
    }),

    /**
     * broadcastCircleRecipe({groupId, recipe, msgId, ts?})
     *   — γ-next.recipe — circle screen recipe fan-out to every member
     *   of a circle.  Sibling of `broadcastCircleMessage`: same fan-out
     *   plumbing (chat.send, WebID→pubKey resolution, signing,
     *   transport routing), different subtype + payload.
     *
     *   Receivers route the envelope to basis's
     *   `makeCircleRecipePeerHandler`, which stashes the recipe in a
     *   per-circle "pending" cache.  The recipe editor reads the cache
     *   on next open and passes it via γ.3's `incomingRecipe` opt; the
     *   resolver pops if the incoming diverges from local.
     *
     *   Best-effort + fire-and-forget: per-peer failures land in the
     *   returned `errors[]` array but never throw.
     */
    defineSkill('broadcastCircleRecipe', async ({ parts, from }) => {
      const a = dataArgs(parts);
      const _groupId = a.groupId ?? groupId;
      if (!_groupId)                                              return { error: 'groupId-required' };
      if (!a.recipe || typeof a.recipe !== 'object')              return { error: 'recipe-required' };
      if (typeof a.msgId !== 'string' || !a.msgId)                return { error: 'msgId-required' };

      const ts = typeof a.ts === 'number' && Number.isFinite(a.ts) ? a.ts : Date.now();

      // Fan the recipe out via the ONE shared circle-broadcast core (chat.send
      // subtype `circle-recipe-broadcast`); receivers cache it as pending.
      return broadcastToCircle({
        circleId: _groupId, kind: 'circle-recipe-broadcast', from,
        extras: { circleId: _groupId, msgId: a.msgId, ts, recipe: a.recipe, fromActor: a.fromActor ?? from ?? null },
        metric: 'circle-recipe-fanout',
      });
    }, {
      description: 'Fan a circle screen recipe out to every other member via chat.send subtype:circle-recipe-broadcast; receivers cache as pending incomingRecipe for the γ.3 conflict resolver.',
      visibility:  'authenticated',
    }),

    /**
     * broadcastCircleGovernance({groupId, event, msgId, ts?})
     *   — Wave C: fan a governance event (a propose / vote / resolve) out to every member
     *   so the one circle log replicates. Receivers ingest it into their local EventLog
     *   (deduped by the event's stable id). Sibling of broadcastCircleRecipe; same plumbing.
     */
    defineSkill('broadcastCircleGovernance', async ({ parts, from }) => {
      const a = dataArgs(parts);
      const _groupId = a.groupId ?? groupId;
      if (!_groupId)                                                  return { error: 'groupId-required' };
      if (!a.event || typeof a.event !== 'object')                    return { error: 'event-required' };
      if (typeof a.msgId !== 'string' || !a.msgId)                    return { error: 'msgId-required' };
      const ts = typeof a.ts === 'number' && Number.isFinite(a.ts) ? a.ts : Date.now();
      // Wake-gate: only a decision OPENING may wake an offline device; an individual vote/resolve is
      // routine and must not. This used to be re-derived here because pinboard cannot import basis app code
      // (invariant #5), which meant the rule existed TWICE and was held together by a fitness test. It now
      // comes from the shared substrate table (`@onderling/item-store` entryKinds), so there is one rule.
      // `only` (member webids): told again to members whose address this device did not hold at the first fan, to them alone
      const only = Array.isArray(a.only) && a.only.length ? a.only : null;
      const wakes = kindWakes('governance', a.event);
      return broadcastToCircle({
        circleId: _groupId, kind: 'circle-governance-broadcast', from,
        extras: { circleId: _groupId, msgId: a.msgId, ts, event: a.event },
        metric: 'circle-governance-fanout',
        noWake: !wakes,
        ...(only ? { only } : {}),
      });
    }, {
      description: 'Fan a governance event (propose/vote/resolve) to every other member via chat.send subtype:circle-governance-broadcast; receivers ingest it into their local EventLog. Only a propose wakes an offline device (governanceWakeHint).',
      visibility:  'authenticated',
    }),

    /**
     * broadcastCircleMembership({groupId, event, msgId, ts?})
     *   — the membership rider: fan a SIGNED membership statement (join/leave/evict/role) to every other
     *   member; receivers verify it at their membership rail before it lands on their device log. Same
     *   plumbing as broadcastCircleGovernance; subtype circle-membership-broadcast. A membership transition
     *   never wakes an offline device by itself (the roster converges via catch-up; principle: silent
     *   system lane).
     */
    defineSkill('broadcastCircleKeyStatement', async ({ parts, from }) => {
      const a = dataArgs(parts);
      const _groupId = a.groupId ?? groupId;
      if (!_groupId)                                                  return { error: 'groupId-required' };
      if (!a.event || typeof a.event !== 'object')                    return { error: 'event-required' };
      if (typeof a.msgId !== 'string' || !a.msgId)                    return { error: 'msgId-required' };
      const ts = typeof a.ts === 'number' && Number.isFinite(a.ts) ? a.ts : Date.now();
      const only = Array.isArray(a.only) && a.only.length ? a.only : null;
      return broadcastToCircle({
        circleId: _groupId, kind: 'circle-key-statement', from,
        extras: { circleId: _groupId, msgId: a.msgId, ts, event: a.event },
        metric: 'circle-key-statement-fanout',
        // A key rotation is plumbing, not news: it must never wake a device on its own. The content
        // that needs the new version wakes it when the content arrives.
        noWake: true,
        only,
      });
    }, {
      description: 'Fan a signed group-key statement (establish/rotate) to a circle via subtype:circle-key-statement; receivers verify signature, chain and rotate authority at their key rail before it lands. Never wakes.',
      visibility:  'authenticated',
    }),

    defineSkill('broadcastCircleMembership', async ({ parts, from }) => {
      const a = dataArgs(parts);
      const _groupId = a.groupId ?? groupId;
      if (!_groupId)                                                  return { error: 'groupId-required' };
      if (!a.event || typeof a.event !== 'object')                    return { error: 'event-required' };
      if (typeof a.msgId !== 'string' || !a.msgId)                    return { error: 'msgId-required' };
      const ts = typeof a.ts === 'number' && Number.isFinite(a.ts) ? a.ts : Date.now();
      // AN EVICTION GOES TO THE PERSON IT IS ABOUT, TOO. By the time this fans, the roster no longer
      // holds them — so a fan that resolves members reaches everyone EXCEPT the one who most needs
      // it, and the removed device kept showing a circle that had already closed behind it (F-011).
      // The statement is signed and already says what happened; the only thing missing was delivery.
      //
      // BOTH policies tell (Frits, 2026-08-24): `graceful` and `ban` differ in what the departed may
      // still OPEN, not in whether they may know they were removed.
      //
      // Derived from the statement rather than passed in, so no caller can forget it and no new op
      // param can drift out of step with the statement it describes.
      const evictedSubject = a.event?.body?.kind === 'evict' ? a.event.body.subject : null;
      // `only` (member webids): a RE-TELL to members whose address arrived after the first fan goes to them alone, never
      // to the whole circle again (the founder's per-join fan grew with the circle and ran its socket over the relay's rate)
      const only = Array.isArray(a.only) && a.only.length ? a.only : null;
      return broadcastToCircle({
        circleId: _groupId, kind: 'circle-membership-broadcast', from,
        extras: { circleId: _groupId, msgId: a.msgId, ts, event: a.event },
        metric: 'circle-membership-fanout',
        noWake: true,
        ...(only ? { only } : {}),
        ...(typeof evictedSubject === 'string' && evictedSubject ? { alsoTo: [evictedSubject] } : {}),
      });
    }, {
      description: 'Fan a signed membership statement (join/leave/evict/role) to every other member via subtype:circle-membership-broadcast — and, for an evict, to the removed member as well, so a device learns it was removed. Receivers verify at their membership rail before it lands. Never wakes. Pass `only` (member webids) to narrow a re-tell to them.',
      visibility:  'authenticated',
    }),

    /**
     * broadcastCircleChatStatement({groupId, event, msgId, ts?})
     *   — the chat re-root: fan a SIGNED chat statement to every other member; receivers verify it at
     *   their chat rail (signature + roster binding — the eviction gate) before it lands on their device
     *   log AND renders as the bubble. Same plumbing as the other rail fans; subtype circle-chat-statement.
     *   A chat message MAY wake an offline device (the shared kind table says the conversation wakes —
     *   parity with the legacy plain-envelope fan it replaces).
     */
    defineSkill('broadcastCircleChatStatement', async ({ parts, from }) => {
      const a = dataArgs(parts);
      const _groupId = a.groupId ?? groupId;
      if (!_groupId)                                                  return { error: 'groupId-required' };
      if (!a.event || typeof a.event !== 'object')                    return { error: 'event-required' };
      if (typeof a.msgId !== 'string' || !a.msgId)                    return { error: 'msgId-required' };
      const ts = typeof a.ts === 'number' && Number.isFinite(a.ts) ? a.ts : Date.now();
      // A real wire ENVELOPE (not just extras) so the circle's data-policy applies to the SIGNED path
      // exactly as it did to the legacy one: a pod-backed circle's statement is sealed + written to the
      // shared pod (pod-only: no fan — members read the pod; pod-signal: a ref envelope fans, carrying
      // this subtype so the resolver routes the row back to the chat rail). The pod stays transport,
      // never authority — whoever reads the row verifies the statement like any fanned one.
      // `only` (member webids): a RE-TELL to members whose address arrived after the first fan goes to them alone, never
      // to the whole circle again (the founder's per-join fan grew with the circle and ran its socket over the relay's rate)
      const only = Array.isArray(a.only) && a.only.length ? a.only : null;
      return broadcastToCircle({
        circleId: _groupId, kind: 'circle-chat-statement', from,
        envelope: {
          type: 'p2p-chat', subtype: 'circle-chat-statement',
          circleId: _groupId, msgId: a.msgId, ts, event: a.event, fromWebid: from,
        },
        extras: { circleId: _groupId, msgId: a.msgId, ts, event: a.event },
        metric: 'circle-chat-statement-fanout',
        noWake: !kindWakes('chat-message'),
        ...(only ? { only } : {}),
      });
    }, {
      description: 'Fan a signed chat statement to every other member via subtype:circle-chat-statement; receivers verify at their chat rail before it lands and renders. Wakes per the shared kind table (the conversation may wake).',
      visibility:  'authenticated',
    }),

    /**
     * broadcastCircleItems({groupId, event, msgId, ts?})
     *   — the content re-root: fan a SIGNED item statement (a full-item snapshot, or a remove) to every
     *   other member; receivers verify it at their items rail before it lands on their device log and
     *   causally merges into their store head. Same plumbing as broadcastCircleMembership; subtype
     *   circle-items-broadcast. Never wakes an offline device by itself (the head converges via catch-up;
     *   an assignment nudge belongs to the notifications model, not this fan).
     */
    defineSkill('broadcastCircleItems', async ({ parts, from }) => {
      const a = dataArgs(parts);
      const _groupId = a.groupId ?? groupId;
      if (!_groupId)                                                  return { error: 'groupId-required' };
      if (!a.event || typeof a.event !== 'object')                    return { error: 'event-required' };
      if (typeof a.msgId !== 'string' || !a.msgId)                    return { error: 'msgId-required' };
      const ts = typeof a.ts === 'number' && Number.isFinite(a.ts) ? a.ts : Date.now();
      // `only` (member webids): a RE-TELL to members whose address arrived after the first fan goes to them alone, never
      // to the whole circle again (the founder's per-join fan grew with the circle and ran its socket over the relay's rate)
      const only = Array.isArray(a.only) && a.only.length ? a.only : null;
      return broadcastToCircle({
        circleId: _groupId, kind: 'circle-items-broadcast', from,
        extras: { circleId: _groupId, msgId: a.msgId, ts, event: a.event },
        // a pod-signal circle writes the signed statement to its pod (the items lane's own rows) and fans a ref to it;
        // a re-tell to named members (`only`) carries the statement itself, as before
        ...(only ? {} : { podRow: { subtype: 'circle-items-broadcast', circleId: _groupId, msgId: a.msgId, ts, event: a.event, lane: 'items' } }),
        metric: 'circle-items-fanout',
        noWake: true,
        ...(only ? { only } : {}),
      });
    }, {
      description: 'Fan a signed item statement (full-item snapshot or remove) to every other member via subtype:circle-items-broadcast; receivers verify at their items rail and causally merge the head. Never wakes.',
      visibility:  'authenticated',
    }),

    /**
     * broadcastCircleReport({groupId, event, msgId, ts?})
     *   — Wave C §8: fan a report event to every member (so an admin on another device sees
     *   it). Same plumbing as broadcastCircleGovernance; subtype circle-report-broadcast.
     */
    defineSkill('broadcastCircleReport', async ({ parts, from }) => {
      const a = dataArgs(parts);
      const _groupId = a.groupId ?? groupId;
      if (!_groupId)                                                  return { error: 'groupId-required' };
      if (!a.event || typeof a.event !== 'object')                    return { error: 'event-required' };
      if (typeof a.msgId !== 'string' || !a.msgId)                    return { error: 'msgId-required' };
      const ts = typeof a.ts === 'number' && Number.isFinite(a.ts) ? a.ts : Date.now();
      // Wake-gate: a report is a silent-lane event — it's hold-forwarded so an
      // admin sees it on their next presence, but it must never OS-wake a device.
      // `to` NARROWS the fan to the circle's admins (basis passes them). A report used to go to every
      // member, which put the reporter's identity and the reason onto the REPORTED person's own device.
      // Absent `to`, the fan is unnarrowed — older callers behave as before.
      const only = Array.isArray(a.to) ? a.to.filter((x) => typeof x === 'string' && x) : null;
      return broadcastToCircle({
        circleId: _groupId, kind: 'circle-report-broadcast', from,
        extras: { circleId: _groupId, msgId: a.msgId, ts, event: a.event },
        metric: 'circle-report-fanout',
        noWake: true,
        only,
      });
    }, {
      description: 'Fan a report event via chat.send subtype:circle-report-broadcast; receivers ingest it into their local EventLog. Pass `to` (the circle admins) to narrow the fan — a report must not reach the person it is about. Never wakes an offline device (silent lane).',
      visibility:  'authenticated',
    }),


    /**
     * broadcastCircleAddresses({groupId, announcements, to?, msgId?, ts?})
     *   — the SEND half of per-circle address announcing (B2, 2026-08-02): circle-scoped fan-out
     *   plumbing, subtype `circle-address-announce`.
     *
     *   It carries a LIST because one mechanism serves all three moments:
     *     • a member RE-ANNOUNCING their own address  → one announcement, unnarrowed fan;
     *     • the admin telling the circle about a NEW member → one announcement, unnarrowed fan;
     *     • the admin telling that new member about EVERYONE → many announcements, `to:[joiner]`.
     *   The third is what actually closes the joiner↔joiner gap: a fresh joiner cannot yet address
     *   the other members, so the fact has to travel from someone who can reach both — and it can,
     *   without trusting them, because every announcement carries its own proof.
     *
     *   Verified BEFORE it is fanned, not only on arrival: nothing unprovable should occupy the
     *   wire, and a caller who assembled the list wrongly finds out here rather than in silence.
     *
     *   Never wakes a device (silent lane): learning where to send is housekeeping, not news.
     */
    defineSkill('broadcastCircleAddresses', async ({ parts, from }) => {
      // Thin wrapper: the send-half logic lives in `@onderling/circles`
      // (`fanCircleAddresses`). Pinboard injects the list verifier, the announce
      // kind, and the fan-out core, and passes the parsed args + active-circle
      // default.
      return fanCircleAddresses(
        {
          verifyCircleAddressAnnouncements,
          broadcastToCircle,
          announceKind: CIRCLE_ADDRESS_ANNOUNCE_KIND,
        },
        { a: dataArgs(parts), groupId, from },
      );
    }, {
      description: 'Fan proven per-circle ADDRESS announcements to a circle (subtype:circle-address-announce); receivers verify each proof themselves and record it. Pass `to` to narrow the fan. Never wakes a device.',
      visibility:  'authenticated',
    }),

    /**
     * postAnnouncement({text, groupId?})
     *   — admin-only.  Persists a `kind: 'announcement'` item that
     *   the board pins at the top.  Visibility / pinning is a
     *   client-side rendering choice; the storage shape is what
     *   makes it discoverable.
     */
    defineSkill('postAnnouncement', async ({ parts, from }) => {
      const a = dataArgs(parts);
      if (typeof a.text !== 'string' || !a.text) return { error: 'text required' };
      const _groupId = a.groupId ?? groupId;
      // Lightweight admin gate: caller must be in the configured
      // admin list for the group.  V1 reads from `members`'s `role`
      // field; pre-Phase-11 entries default to non-admin.
      if (members) {
        // The folded head, like every other authority question here, refusing when it has no answer.
        const isAdmin = isCircleAdmin(typeof isCircleAdminOfCircle === 'function'
          ? await isCircleAdminOfCircle(a.groupId ?? groupId, from) : null);
        if (!isAdmin) return { error: 'admin-only' };
      }
      const [item] = await store.addItems([{
        type:       'announcement',
        text:       a.text,
        visibility: 'household',
        source:     { groupId: _groupId, postedBy: from, postedAt: Date.now() },
      }], { actor: from });

      // Phase 52.7 — warn-only canonical-shape validation. Adoption is
      // observational: log drift but never block a write.
      try {
        const v = validateCanonical(item);
        if (!v.ok) console.warn('item-types[announcement]:', JSON.stringify(v.errors));
      } catch { /* validator outage must not break writes */ }

      return { announcementId: item.id };
    }, {
      description: 'Admin-only: post a group-wide announcement pinned to the board.',
      visibility:  'authenticated',
    }),

    /**
     * editGroupRules({groupId, rules})
     *   — admin-only.  Re-runs the create-group wizard's persistence
     *   step with new rules.  Latest-wins per `getGroupRules`.
     */
    defineSkill('editGroupRules', async ({ parts, from }) => {
      const a = dataArgs(parts);
      if (typeof a.groupId !== 'string' || !a.groupId) return { error: 'groupId required' };
      if (typeof a.rules !== 'object' || a.rules === null) return { error: 'rules object required' };
      // A RULES CHANGE KEEPS THE CIRCLE'S NAME (it lives in the doc, circleName.js): a doc saved without one carries the
      // current name on, so the new head and its statement are named, never keyed (measured: v2's text was the key)
      if (!(typeof a.rules.name === 'string' && a.rules.name.trim())) {
        const current = circleNamesFromRules(await store.listOpen({ type: 'group-rules' }), { isPlaceholder: (label, gid) => label === mirroredRulesPlaceholder(gid) }).get(a.groupId);
        if (current) a.rules = { ...a.rules, name: current };
      }
      // THE CIRCLE'S ADMIN GATE, asked of the circle (Frits, 2026-08-23 — local ops DO gate).
      //
      // The binding gate is still the receiver's: `applyRulesUpdates` refuses a member-authored
      // update on every device, and that is what actually protects the circle from a modified
      // client. This one refuses the act at the door instead of accepting a write the circle will
      // never take — the caller learns now rather than never.
      //
      // It reads the folded head, like every other authority question here, and refuses when it has
      // no answer. It used to read the global MemberMap inside `if (members)`: one role per person
      // with no circle in the key, skipped entirely when no map was present. Every device holds
      // itself there as admin of its own household, so it refused nobody.
      if (typeof isCircleAdminOfCircle !== 'function') return { error: 'authority-unavailable' };
      if (!isCircleAdmin(await isCircleAdminOfCircle(a.groupId, from))) return { error: 'admin-only' };
      // WHY IT IS NOT REPLACED, pending a decision (2026-08-23).
      //
      // The gate that was here read the global MemberMap (`members.resolveByWebid(from)`) inside
      // `if (members)` — F-009's twin, and equally vacuous: every device holds itself there as admin
      // of its own household, so it refused nobody. Replacing it with the per-circle resolver was a
      // two-line change and it worked (a removed member and a stranger both got `admin-only`).
      //
      // It was reverted because `rulesUpdatePropagation.test.js` asserts, in its own words, that
      // "the local write is not the gate": a member-authored rules update is expected to WRITE
      // locally and be refused at APPLY on every receiver. That is the enforceability principle
      // working as intended — the real gate is where it binds — and a local gate is defence in
      // depth, not the boundary. Adding one changes a tested decision, so it is Frits' to make.
      //
      // What stands meanwhile, measured: an outsider's rules edit never reaches a member
      // (J-eviction asserts it), so the exposure is that the CALLER is told a version landed when
      // the circle never took it — a divergence a shell would render as current.
      // The next version comes from the STORED head, not the caller's input. Trusting the caller
      // made every edit without a version field fan out as v1 — and since the invite carries the
      // current doc, every receiver already HELD v1, so the strictly-newer apply refused the update
      // on every device while the writer's own screen showed it (found by the absence/last-admin
      // journeys, 2026-08-31). The caller's version still counts as a floor for compositions that
      // track it themselves; it can no longer roll the circle back.
      const _head = await _findLatestGroupRules(store, a.groupId).catch(() => null);
      const _headVersion = Number.parseInt(_head?.source?.version ?? _head?.source?.rules?.version ?? 0, 10) || 0;
      const newVersion = Math.max(_headVersion, Number.parseInt(a.rules.version, 10) || 0) + 1;
      // The rules-update rider: the new doc + version also ride the governance lane as a signed
      // statement, so every member's device learns the CURRENT version peer-to-peer (their
      // stale-banner lights without a pod). Emitted FIRST so the durable head below can PRESERVE
      // the signed statement (`source.statement`): the lane's entry ages out with governance's
      // audit window, but the head never does — the catch-up serves the preserved original to a
      // member who was offline past the window, verifiable exactly like a live fan. Best-effort:
      // no emitter / a failed emit still writes the head (store-local degrade, unchanged).
      let statement = null;
      if (typeof rulesUpdateEmit === 'function') {
        try { statement = await rulesUpdateEmit({ groupId: a.groupId, rules: a.rules, version: newVersion, ...(typeof a.proposalId === 'string' && a.proposalId ? { proposalId: a.proposalId } : {}), ...(Number.isFinite(Number.parseInt(a.policyVersion, 10)) ? { policyVersion: Number.parseInt(a.policyVersion, 10) } : {}) }); }
        catch { statement = null; /* the fan is best-effort — catch-up reconciles */ }
      }
      const [item] = await store.addItems([{
        type:       'group-rules',
        text:       a.rules.name ?? a.groupId,
        source:     {
          groupId: a.groupId, rules: a.rules, version: newVersion,
          ...(statement ? { statement } : {}),
        },
        visibility: 'household',
      }], { actor: from });
      return { rulesId: item.id, version: newVersion };
    }, {
      description: 'Admin-only: replace the group\'s rules with a new version.',
      visibility:  'authenticated',
    }),

    /**
     * recordGroupRulesUpdate({groupId, rules, version})
     *   — the RECEIVE half of the rules-update rider: land a peer-carried rules doc as the local
     *   mirrored `group-rules` item. The AUTHORITY check (the statement's author holds the admin
     *   role) happens at the caller (`applyRulesUpdates`), against the signed statement — this
     *   skill only guards idempotency: a version at or below the local head never writes.
     */
    defineSkill('recordGroupRulesUpdate', async ({ parts, from }) => {
      const a = dataArgs(parts);
      if (typeof a.groupId !== 'string' || !a.groupId) return { error: 'groupId required' };
      if (typeof a.rules !== 'object' || a.rules === null) return { error: 'rules object required' };
      const version = Number.parseInt(a.version, 10);
      if (!Number.isFinite(version) || version < 1) return { error: 'version must be a positive integer' };
      const latest = await _findLatestGroupRules(store, a.groupId);
      const localVersion = Number.parseInt(latest?.source?.version ?? latest?.source?.rules?.version ?? 0, 10) || 0;
      const statement = (a.statement && typeof a.statement === 'object'
        && a.statement.body && typeof a.statement.sig === 'string') ? a.statement : null;
      // ONE SOURCE (L1313): the invite's mirrored copy is the doc shown before the join, the lane's SIGNED doc is the truth
      // the device converges on. A signed statement of the SAME version replaces an unsigned head (the invite's copy, or
      // a head written before the making signed its v1); a signed head is never replaced by an equal version.
      const replacesUnsigned = version === localVersion && statement && !latest?.source?.statement;
      // …and a head whose own statement does not count after all (the caller judged it: signed with a key its person had left,
      // or one that forked) gives way to a lower version. Named by its hash, so only that very head.
      const headHash = latest?.source?.statement?.body?.hash ?? null;
      const replacesWithdrawn = !!statement && !!headHash && statement.body.hash !== headHash && Array.isArray(a.insteadOf) && a.insteadOf.includes(headHash);
      if (version <= localVersion && !replacesUnsigned && !replacesWithdrawn) return { applied: false, version: localVersion };
      const [item] = await store.addItems([{
        type:       'group-rules',
        text:       a.rules.name ?? a.groupId,
        // `updatedBy` — the statement's verified admin author, carried so the roster's
        // founder-authority derivation has an authority fact on the RECEIVING device (whose only
        // rules item is this mirror; a mirror's `addedBy` is the local recorder, not the admin).
        // `statement` — the ORIGINAL signed statement, preserved so this device can serve it at
        // catch-up after the governance lane's audit window compacted the entry away: the final
        // setting is never deletable, and it stays verifiable (never re-signed).
        source:     {
          groupId: a.groupId, rules: a.rules, version, mirrored: true,
          ...(typeof a.updatedBy === 'string' && a.updatedBy ? { updatedBy: a.updatedBy } : {}),
          ...(statement ? { statement } : {}),
        },
        visibility: 'household',
      }], { actor: from });
      return { applied: true, rulesId: item.id, version };
    }, {
      description: 'Land a peer-carried rules-doc update locally (idempotent by version; authority verified at the statement).',
      visibility:  'authenticated',
    }),

    /**
     * recordRosterSeed({groupId, rows})
     *   — the roster-seed rider's LOCAL write (PLAN-podless-enroll-completeness S1): land the
     *   sibling-served membership-redemption trail rows id-preserved, so the per-circle roster
     *   projection has the head it folds statements onto. The DEVICE-SET authority (the parcel's
     *   signature + delegation chain) is verified at the caller (`makeRosterSeedReceiver`) — this
     *   skill guards only SHAPE + idempotency: redemption rows for THIS circle, first-write-wins
     *   by item id (an existing row is never overwritten — trail history cannot be rewritten by a
     *   later parcel).
     */
    defineSkill('recordRosterSeed', async ({ parts, from }) => {
      const a = dataArgs(parts);
      if (typeof a.groupId !== 'string' || !a.groupId) return { error: 'groupId required' };
      // THE CIRCLE'S RULES ROWS (its name is their text), from the owner's own recovery file: ingested as stored, id-preserved,
      // author and statement untouched (nothing re-signed); a newer head the rules lane brings later folds on top by version
      const rulesRows = (Array.isArray(a.rules) ? a.rules : []).filter((r) => r
        && typeof r.id === 'string' && r.id
        // a read through listOpen renders a rules row as `type: 'post'`: known by its rules doc, stored back as group-rules
        && (r.type === 'group-rules' || r.kind === 'group-rules' || (r.source?.rules && typeof r.source.rules === 'object'))
        && r.source?.groupId === a.groupId);
      // ONLY THE DEVICE'S OWN CALL (the recovery file's import) may land rules rows: a rules head names the circle and is
      // read for its founder authority, and this op checks only shape. A peer's rules are refused, nothing landed; the
      // rules a member sends arrive by the rules lane, whose statement is verified (recordGroupRulesUpdate)
      if (rulesRows.length && from !== localActorIn(a.groupId)) return { error: 'rules-own-only' };
      let rulesIngested = 0;
      if (rulesRows.length && typeof store.ingestItems === 'function') {
        const got = await store.ingestItems(rulesRows.map((r) => ({ ...r, type: 'group-rules' })), { actor: from, reason: 'roster-seed' });
        rulesIngested = got?.ingested ?? 0;
      }
      if ((!Array.isArray(a.rows) || a.rows.length === 0) && rulesRows.length) return { ingested: 0, skipped: 0, rulesIngested, membersRecorded: 0 };
      if (!Array.isArray(a.rows) || a.rows.length === 0) return { error: 'rows required' };
      // Redemption-SHAPED rows only: what `projectCircleRoster` consumes is the source facet
      // (groupId + redeemedBy), while the ITEM type is the legacy 'post' with kind
      // 'membership-redemption' — validate the facts the fold reads, not the storage-era label.
      const rows = a.rows.filter((r) => r
        && typeof r.id === 'string' && r.id
        && typeof r.text === 'string' && r.text
        && (r.type === 'membership-redemption' || r.kind === 'membership-redemption'
          || typeof r.source?.redeemedBy === 'string')
        && r.source?.groupId === a.groupId);
      if (rows.length === 0) return { error: 'no-valid-rows' };
      if (typeof store.ingestItems !== 'function') return { error: 'store-cannot-ingest' };
      // Restore the STORED type before ingest: the serve reads rows through the skill's listOpen,
      // whose canonical ADAPTER renders redemption rows as `type: 'post'` — ingesting that view
      // raw would store them under the wrong type and the roster projection's typed read
      // (`{type:'membership-redemption'}`) would never find them (found live 2026-08-21: the
      // seeded device held the rows yet projected none).
      const stored = rows.map((r) => (typeof r.source?.redeemedBy === 'string'
        ? { ...r, type: 'membership-redemption' } : r));
      const { ingested, skipped } = await store.ingestItems(stored, { actor: from, reason: 'roster-seed' });
      // The MEMBER rows — DISPLAY facts only. `role` is stripped: the seed carries names, avatars
      // and addresses, never authority.
      //
      // It used to carry the role, because the founder derivation read it back out of the member map
      // — and the two of them formed a loop with no ground truth, where a wrong role written by
      // either became a wrong role in both. Authority now comes from the circle's own record: the
      // admission trail, and the creation statement for a circle that has admitted nobody yet. A
      // seeded device learns who runs a circle the way every other device does, by folding it.
      //
      // The SELF row (same webid — every device of one person shares it) is NOT written from the
      // display rows at all. Its addresses are the sibling's own devices' addresses, and an address
      // reaches a roster only PROVEN — the projection admits a per-circle address to a row's set when
      // its proof verifies and from nowhere else (deriveRoster's deny-by-default gate). A merge that
      // wrote `circleAddresses` onto the member map sat here from 2026-08-21 to 2026-09-13 and did
      // nothing: the map's whitelist dropped the field on write, the projection would not have read
      // it, and the full row must not land either (`addMember` merges field-over-field, and the
      // sibling's PRIMARY would overwrite this device's own bindings). The sibling's address arrives
      // the proven way, inside the seed parcel as its own announcement, recorded through the
      // announce's door by the receiver (`rosterSeed.js`).
      let membersRecorded = 0;
      if (Array.isArray(a.members) && members) {
        for (const m of a.members) {
          if (!m || typeof m.webid !== 'string' || !m.webid || m.webid === from) continue;
          try {
            // …and the HANDLE is stripped too (2026-09-21): the seeded trail folds it (`peerDisplay`), and the member
            // map is also the CONTACT BOOK's row — written there, a roster fact became the person's handle in Contacten,
            // and a pair circle's quiet placeholder handle was painted as a visitor's name on every device the seed reached.
            const { role: _role, handle: _handle, ...displayOnly } = m;
            await members.addMember(displayOnly);
            membersRecorded += 1;
          } catch { /* per-row best-effort */ }
        }
      }
      return { ok: true, ingested: ingested.length, skipped: skipped.length, membersRecorded };
    }, {
      description: 'Land sibling-served roster-seed rows locally (id-preserved, first-write-wins; device-set authority verified at the caller).',
      visibility:  'authenticated',
    }),

    /**
     * getGroupRulesUpdateStatement({groupId})
     *   — the durable-head read for the rules-update rider's catch-up serve: the ORIGINAL signed
     *   `rules-update` statement preserved on the latest local `group-rules` item, for the case
     *   where the governance lane's audit window already compacted the entry. `{}` when the head
     *   carries none (a pre-rider circle, or the v1-at-creation doc that never had an update).
     */
    defineSkill('getGroupRulesUpdateStatement', async ({ parts }) => {
      const a = dataArgs(parts);
      if (typeof a.groupId !== 'string' || !a.groupId) return { error: 'groupId required' };
      const latest = await _findLatestGroupRules(store, a.groupId);
      const s = latest?.source?.statement;
      if (!s || typeof s !== 'object' || !s.body || typeof s.sig !== 'string') return {};
      return { statement: s, version: latest?.source?.version ?? null };
    }, {
      description: 'Read the preserved signed rules-update statement for a circle (the catch-up serve\'s durable head).',
      visibility:  'authenticated',
    }),

    /**
     * removeMember({memberStableId? | memberWebid?, groupId?, reason?})
     *   — admin-only.  Records a `kind: 'group-removal'` audit item
     *   carrying the target member's identity + the reason.  This is
     *   the *intent record*; the relay-side revocation list (Phase 2)
     *   is updated by an external operator step (the Pinboard Relay
     *   Kit, V2).  In V1 the admin's local state notes the removal
     *   so the next group-rules push can include it.
     */
    /**
     * setMemberRole({groupId, memberWebid, role})
     *   — promote a member to admin, or demote an admin to member. Emits the membership lane's
     *   `role` statement: signed with the per-circle key, chained, fanned, and folded identically
     *   on every device.
     *
     *   The check below is the caller's convenience — the BINDING gate is the fold, which re-derives
     *   whether the author held admin authority at that point in the causal chain. A client that
     *   skips this check emits a statement every other device refuses.
     */
    /**
     * acknowledgeCaretaker({groupId})
     *   — the caretaker signs for the appointment nobody made.
     *
     * When the last admin walks out, the roster fold appoints a successor. That has to be DERIVED —
     * an offline device replaying the log alone must reach the same answer, with nobody to ask — and
     * being derived, it happened in complete silence: no entry recorded it, and the person it
     * happened to had no way to learn it except by noticing a button they had never had.
     *
     * So the appointee signs. The statement grants NOTHING: the fold admits it only where it has
     * independently derived the same appointment with the same seed, by which point the signer is
     * already an admin. The derivation stays authoritative and the log gains the event.
     *
     * THE SEED IS DERIVED HERE, NOT SUPPLIED. A caller that could name its own would be signing for
     * an appointment of its choosing; the device reads the one its own fold reached, and if that is
     * not a caretaker appointment held by this caller there is nothing to sign.
     */
    defineSkill('acknowledgeCaretaker', async ({ parts, from }) => {
      const a = dataArgs(parts);
      const _groupId = a.groupId ?? groupId;
      if (!_groupId) return { ok: false, reason: 'groupId required' };
      const row = await circleRowOf(_groupId, from);
      if (!row) return { ok: false, reason: 'not-a-member' };
      const via = typeof row.adminVia === 'string' ? row.adminVia : '';
      if (!via.startsWith('caretaker:')) return { ok: false, reason: 'not-a-caretaker' };
      if (row.adminViaAcknowledged === true) return { ok: false, reason: 'already-acknowledged' };
      const seed = via.slice('caretaker:'.length);
      if (!seed) return { ok: false, reason: 'not-a-caretaker' };
      if (typeof emitSpine !== 'function') return { ok: false, reason: 'spine-unavailable' };
      const res = await emitSpine({
        kind: 'role', circleId: _groupId, subject: from,
        payload: { role: 'admin', caretakerFor: seed }, actor: from,
      });
      if (!res) return { ok: false, reason: 'not-signed' };
      return { ok: true, groupId: _groupId, seed, _sync: simulateSync() };
    }),

    defineSkill('setMemberRole', async ({ parts, from }) => {
      const a = dataArgs(parts);
      const _groupId = a.groupId ?? groupId;
      if (!_groupId) return { error: 'groupId required' };
      if (typeof a.memberWebid !== 'string' || !a.memberWebid) return { error: 'memberWebid required' };
      if (a.role !== 'admin' && a.role !== 'member') return { error: 'role must be admin or member' };
      // Absence refuses. A composition that cannot answer "what is this caller's role in this
      // circle" must not fall through to a yes.
      if (typeof isCircleAdminOfCircle !== 'function') return { error: 'authority-unavailable' };
      if (!isCircleAdmin(await isCircleAdminOfCircle(_groupId, from))) return { error: 'admin-only' };
      if (typeof emitSpine !== 'function') return { error: 'spine-unavailable' };
      const res = await emitSpine({
        kind: 'role', circleId: _groupId, subject: a.memberWebid,
        // the decision rides the statement: the proposal that decided it and the settings version held (the receiver gate)
        payload: { role: a.role, ...(typeof a.proposalId === 'string' && a.proposalId ? { proposalId: a.proposalId } : {}), ...(Number.isFinite(Number.parseInt(a.policyVersion, 10)) ? { policyVersion: Number.parseInt(a.policyVersion, 10) } : {}) }, actor: from,
      });
      if (!res) return { error: 'not-signed' };   // no per-circle signer → nothing lands unsigned
      // handed to the person's main device to sign (`held`: it is offline) — not applied yet, and the screen says so
      const handed = res.forwarded === true ? { forwarded: true, held: res.held === true, ...(res.waitingCatchUp === true ? { waitingCatchUp: true } : {}) } : {};
      return { ok: true, groupId: _groupId, memberWebid: a.memberWebid, role: a.role, ...handed, _sync: simulateSync() };
    }, {
      description: 'Admin-only: promote a member to admin or demote an admin to member; the roster fold on every device is the gate.',
      visibility:  'authenticated',
    }),

    defineSkill('removeMember', async ({ parts, from }) => {
      // Thin wrapper: the admin-only removal-state body lives in `@onderling/circles` (`removeMember`, §8c
      // slice-b). The closure `groupId` default is injected as `defaultGroupId`; the forced revoke+rotate+reseal
      // binds to `revokePodAccess(controlAgent, …)` (metrics ride inside the hook).
      return removeMemberCore({
        store, members, isCircleAdmin, emitSpine, defaultGroupId: groupId,
        revokeKey: (opts) => revokePodAccess(controlAgent, { ...opts, metrics }),
        // THE ONE MEMBERSHIP ANSWER (M1b/M2) — the caller's role IN THIS CIRCLE, from the same
        // projection `listGroupMembers` and the circle fan-out read. No per-circle record ⇒ null ⇒
        // the gate refuses, rather than falling through to a global cache that says everyone is an
        // admin of everything.
        circleRoleOf: async ({ circleId, webid }) => circleRoleOfCore(circleId, webid),
        // every address the departing member's row ever named, and those the members who stay stand under
        addressesOf: async ({ circleId, webid }) => removalAddressesOf((await listGroupMembersCore(scope, { groupId: circleId }, { from }))?.members ?? [], webid),
      }, { a: dataArgs(parts), from });
    }, {
      description: 'Admin-only: remove a member — record it + rotate the group key + drop them from the mesh (policy: graceful|ban).',
      visibility:  'authenticated',
    }),

    // ── Pinboard V1 Phase 17 (2026-05-06) — onboarding polish ───────────────

    /**
     * getInviteQrPayload({invite})
     *   — produce the canonical string an invite QR encodes.  Apps
     *   pass this to any QR-rendering library; Pinboard ships no
     *   renderer.  Wire shape: core's `encodeInviteUri` (`onderling-invite://<base32>`),
     *   the one writer of the code.
     */
    defineSkill('getInviteQrPayload', async ({ parts }) => {
      const a = dataArgs(parts);
      if (!a.invite || typeof a.invite !== 'object') return { error: 'invite required' };
      return { payload: encodeInviteUri(a.invite) };
    }, {
      description: 'Canonical encoding of an invite for QR/URL display.',
      visibility:  'authenticated',
    }),

    /**
     * getContactShareQr({trustOffer? = 'bekend'})  — Phase 24.5.
     *   Produce a `onderling-contact://` payload containing the calling
     *   actor's webid + pubKey + handle + optional avatar/displayName
     *   + the offered trust level.  Recipient scans and decides
     *   themselves whether to accept; trustOffer is a *suggestion*,
     *   not coerced.
     */
    // B★ B3 NOT wired (conflict c): the op declares param `trust`, but the skill
    // reads `a.trustOffer` (+ `a.peerAddr`) and needs `ctx.agent` — the declared
    // param diverges from the real args. Kept hand-written.
    defineSkill('getContactShareQr', async ({ parts, from, agent }) => {
      const a = dataArgs(parts);
      const trustOffer = (a.trustOffer === 'vertrouwd' || a.trustOffer === 'bekend')
        ? a.trustOffer : 'bekend';
      const me = await ownProfileOf(from);
      // A card asked AS a persona (the host's `actAs`, `from` is not this device's own webid) is that persona's alone:
      // no fallback to this agent's identity, which every self of the device shares and so would link them.
      const asPersona = !!localActor && from !== localActor;
      const own = !asPersona && typeof selfCard === 'function' ? selfCard() : null;
      const card = {
        webid:        from,
        pubKey:       own?.pubKey   ?? (asPersona ? from : agent?.identity?.pubKey ?? null),
        stableId:     own?.stableId ?? (asPersona ? null : agent?.identity?.stableId ?? null),
        handle:       me?.handle       ?? null,
        displayName:  me?.displayName  ?? null,
        trustOffer,
        // 2026-05-27 — embed the caller's NKN peer address so the
        // scanner can DM the contact straight after add, without
        // needing a Solid pod lookup (lookupPeerAddrByWebid).  Caller
        // (basis's realAgent) passes args.peerAddr; the pinboard
        // substrate doesn't have its own NKN identity.
        ...(typeof a.peerAddr === 'string' && a.peerAddr ? { peerAddr: a.peerAddr } : {}),
        // A household bot's card says it is one — for display and the add-flow's words only, never for trust
        ...(a.bot === true ? { bot: true } : {}),
        // the persona's own NKN address and its two proofs (basis's realAgent; @onderling/core personaNkn.js)
        ...(typeof a.nknAddr === 'string' && /^[0-9a-f]{64}$/.test(a.nknAddr) && typeof a.nknProof === 'string' && typeof a.nknKeyProof === 'string'
          ? { nknAddr: a.nknAddr, nknProof: a.nknProof, nknKeyProof: a.nknKeyProof } : {}),
        // Where this person can be FOUND — the relay(s) the caller chose to put on the card (basis
        // hands in the primary by default and any extra the person ticked). A message to a contact
        // rides these before any kring's relay; two people who share no kring have no other route.
        ...(Array.isArray(a.relays) && a.relays.length ? { relays: a.relays.filter((u) => typeof u === 'string' && u) } : {}),
        // The person's CURRENT (rotating) key and the chain that vouches for it from any earlier version — the Hi
        // between persons is where a contact learns it (2026-09-16); circles learn it root-revealed, per circle.
        ...(a.personKey && typeof a.personKey === 'object' ? { personKey: a.personKey } : {}),
        ...(Array.isArray(a.personKeyLinks) && a.personKeyLinks.length ? { personKeyLinks: a.personKeyLinks } : {}),
      };
      return { payload: `onderling-contact://${encodeContactCard(card)}`, ...(card.relays ? { relays: card.relays } : {}) };
    }, {
      description: 'Canonical QR/URL payload for sharing this actor as a contact.',
      visibility:  'authenticated',
    }),

    /**
     * addContactFromQr({payload})  — Phase 24.5.
     *   Parse a `onderling-contact://` payload and add the contact
     *   to the local ContactBook.  Honours the `trustOffer` from
     *   the QR (defaults to 'bekend' if missing).  Asymmetric —
     *   adding a contact here does *not* notify them.
     */
    defineSkill('addContactFromQr', async ({ parts }) => {
      const a = dataArgs(parts);
      if (typeof a.payload !== 'string' || !a.payload.startsWith('onderling-contact://')) {
        return { error: 'invalid-payload' };
      }
      if (!bundle?.contacts) return { error: 'no-contacts' };
      return addFromCard(a);
    }, {
      description: 'Add a contact from a onderling-contact:// QR/URL payload. `persona` records which of your personas they were added through — what they see of you.',
      visibility:  'authenticated',
    }),

    /**
     * startPodSignIn({ issuer, redirectUrl })
     *   — Phase 20.  Begin Solid OIDC sign-in.  Returns the IdP's
     *   authorize URL for the browser to navigate to.  After the
     *   IdP redirects back to `redirectUrl`, the page calls
     *   `completePodSignIn` with the full callback URL.
     */
    defineSkill('startPodSignIn', async ({ parts }) => {
      const a = dataArgs(parts);
      const r = await startPodSignIn({
        bundle, issuer: a.issuer, redirectUrl: a.redirectUrl,
      });
      if (r.ok) metrics?.record?.('pod-sign-in-start');
      return r;
    }, {
      description: 'Begin Solid OIDC sign-in; returns the authorize URL.',
      visibility:  'authenticated',
    }),

    /**
     * completePodSignIn({ callbackUrl })
     *   — Phase 20.  Complete the OIDC dance + attach a SolidPodSource.
     */
    defineSkill('completePodSignIn', async ({ parts }) => {
      const a = dataArgs(parts);
      const r = await completePodSignIn({
        bundle, callbackUrl: a.callbackUrl,
      });
      if (r.ok) metrics?.record?.('pod-sign-in-complete');
      return r;
    }, {
      description: 'Complete OIDC sign-in + attach SolidPodSource to the bundle cache.',
      visibility:  'authenticated',
    }),

    /**
     * signOutOfPod()
     *   — Phase 20.  Clears OIDC tokens + detaches the pod inner.
     *   Local cache state is preserved.
     */
    wire('signOutOfPod', {
      description: 'Sign out of the pod; local cache is preserved.',
      visibility:  'authenticated',
    }),

    /**
     * podSignInStatus()
     *   — Phase 20.  Returns `{ signedIn, webid?, podAttached }`.
     */
    defineSkill('podSignInStatus', async () => podSignInStatus({ bundle }), {
      description: 'Read-only Solid pod sign-in status.',
      visibility:  'authenticated',
    }),

    /**
     * getBulkSyncStatus()
     *   — Phase 34 (2026-05-06). Reports the latest snapshot
     *   of the cache's bulk-sync state during attachInner.  Phases:
     *     - 'idle'     before any attach (or no cache).
     *     - 'running'  bulk-sync in flight; `done` and `total` move.
     *     - 'finished' last attach completed cleanly.
     *     - 'error'    last attach errored mid-flush.
     *   The UI on /auth-callback.html polls this while
     *   `completePodSignIn` is in flight to render a progress bar.
     */
    defineSkill('getBulkSyncStatus', async () => ({
      bulkSync: bundle?.bulkSyncState ?? {
        phase: 'idle', done: 0, total: 0, errored: false, updatedAt: null,
      },
    }), {
      description: 'Read-only snapshot of the CachingDataSource bulk-sync progress.',
      visibility:  'authenticated',
    }),

    /* ── Phase 26: Geo (location + geocoding + distance) ────── */

    /**
     * geocode({query, gridM?})
     *   — Phase 26.2.  Place-name → coarse cell + label via
     *   Nominatim.  Returns `{cell, label, source: 'geocode', raw}`
     *   or `{error}`.  Tests stub via `_setHttpFactory` in
     *   `lib/geocode.js`.
     */
    defineSkill('geocode', async ({ parts }) => {
      const a = dataArgs(parts);
      return geocode({ query: a.query, gridM: a.gridM });
    }, {
      description: 'Place-name → coarse-grain cell via OpenStreetMap Nominatim.',
      visibility:  'authenticated',
    }),

    /**
     * setMyLocation({label})
     *   — the person's coarse place, on their own profile (the persona record's `location` property). The geocoder's
     *   grid cell is not kept: a label is all a person's place ever is.
     */
    defineSkill('setMyLocation', async ({ parts, from }) => {
      const a = dataArgs(parts);
      // The person's place is the COARSE label only (a municipality-like name): no grid cell or coordinate is kept
      const label = typeof a.label === 'string' ? a.label.trim() : '';
      if (!label) return { error: 'label required' };
      const updated = await selfProfile?.set?.(from, { location: label });
      if (!updated) return { error: 'not-a-self-here' };
      return { location: updated.location };
    }, {
      description: 'Set the calling actor\'s coarse place (a label, never a coordinate).',
      visibility:  'authenticated',
    }),

    defineSkill('clearMyLocation', async ({ from }) => {
      const updated = await selfProfile?.set?.(from, { location: null });
      if (!updated) return { error: 'not-a-self-here' };
      return { location: null };
    }, {
      description: 'Clear the calling actor\'s coarse place.',
      visibility:  'authenticated',
    }),

    /** getMyLocation() — read the calling actor's coarse place (a label, or null). */
    defineSkill('getMyLocation', async ({ from }) => {
      return { location: (await ownProfileOf(from))?.location ?? null };
    }, {
      description: 'Read the calling actor\'s coarse place.',
      visibility:  'authenticated',
    }),

    /* ── Phase 24: Contact graph + lists ────────────────────── */

    /**
     * addContact({webid, pubKey?, handle?, displayName?, trustLevel?, tags?, ...})
     *   — upsert a contact in the calling actor's ContactBook.
     *   Sets `relation: 'contact'` on the MemberMap entry.
     *   Asymmetric: doesn't notify the contact themselves.
     */
    wire('addContact', {
      description: 'Add or update a 1:1 contact.',
      visibility:  'authenticated',
    }),

    /** setContactTrust({webid, level: 'bekend'|'vertrouwd'|null}) */
    // B★ B3 NOT wired (conflict b+c): the op declares `level` required with enum
    // known/trusted/none, but the skill treats level optional (`a.level ?? null`)
    // and its real value space is bekend/vertrouwd/null (realAgent translates) —
    // both the required-ness and the enum values diverge. Kept hand-written.
    defineSkill('setContactTrust', async ({ parts }) => {
      const a = dataArgs(parts);
      if (!bundle?.contacts) return { error: 'no-contacts' };
      try {
        const m = await bundle.contacts.setTrustLevel(a.webid, a.level ?? null, { persona: a.persona ?? null });
        return { contact: m };
      } catch (err) {
        return { error: err?.message ?? String(err) };
      }
    }, {
      description: 'Set a contact\'s trust level (bekend / vertrouwd / null).',
      visibility:  'authenticated',
    }),

    /** setContactHidden({webid, hidden}) — hide a contact from sight, or show them again (L106). */
    defineSkill('setContactHidden', async ({ parts }) => {
      const a = dataArgs(parts);
      if (!bundle?.contacts) return { error: 'no-contacts' };
      try {
        // `hiddenAt` is a landing's (a sibling's newer change carried here); a person's own tap has none and gets now.
        const m = await bundle.contacts.setHidden(a.webid, a.hidden === true, Number.isFinite(a.hiddenAt) ? a.hiddenAt : Date.now(), {
          // L114: a delete is a hide that also left the pair circle — recorded so a return can say so
          deleted: a.deleted === true, deletedAt: Number.isFinite(a.deletedAt) ? a.deletedAt : null,
          persona: a.persona ?? null,   // whose contact: a person two personas know is two
        });
        return { contact: m };
      } catch (err) {
        return { error: err?.message ?? String(err) };
      }
    }, {
      description: 'Hide a contact from Contacten (the row stays; their next message brings them back), or show them again.',
      visibility:  'authenticated',
    }),

    // ── Requests: first messages from people not chosen (lib/MessageRequests.js) ──
    /** listMessageRequests({persona?, state?}) — this self's requests, newest last turn first. */
    defineSkill('listMessageRequests', async ({ parts }) => {
      const a = dataArgs(parts);
      if (!bundle?.messageRequests) return { requests: [] };
      const state = a.state === 'open' || a.state === 'ignored' ? a.state : null;
      return { requests: await bundle.messageRequests.list({ persona: a.persona ?? null, state }) };
    }, {
      description: 'List first messages from people you did not choose, waiting for your answer (open and ignored).',
      visibility:  'authenticated',
    }),

    /** holdMessageRequest({from, messageId, ts, text?, card?, file?, persona?, memberName?, refused?}) — the door's write: a
     *  turn from someone not known (`memberName`: a co-member never answered, held without a card; `refused`: the door's
     *  fallback after a refusal, held anyway). */
    defineSkill('holdMessageRequest', async ({ parts }) => {
      const a = dataArgs(parts);
      if (!bundle?.messageRequests) return { held: false, reason: 'no-contacts' };
      try {
        return await bundle.messageRequests.hold({
          from: a.from, messageId: a.messageId, ts: a.ts, text: typeof a.text === 'string' ? a.text : '',
          card: typeof a.card === 'string' ? a.card : null, file: a.file === true, persona: a.persona ?? null,
          ...(typeof a.memberName === 'string' && a.memberName.trim() ? { member: { name: a.memberName } } : {}),
          ...(typeof a.refused === 'string' && a.refused ? { refused: a.refused } : {}),
        });
      } catch (err) {
        return { held: false, reason: 'invalid', error: err?.message ?? String(err) };
      }
    }, {
      description: 'Hold a turn from someone not known to this self as a message request (the contact channel\'s door; self only).',
      visibility:  'private',
    }),

    /**
     * acceptMessageRequest({from, persona?, revealPreset?}) — the person accepts: the held card goes into the book exactly as a
     * scanned card does, the request goes, and the held turns come back for the caller to put on the thread (the
     * contact channel's, which pinboard does not hold: `acceptMessageRequest` in basis's src/v2 does both).
     */
    defineSkill('acceptMessageRequest', async ({ parts }) => {
      const a = dataArgs(parts);
      if (!bundle?.messageRequests || !bundle?.contacts) return { error: 'no-contacts' };
      const persona = typeof a.persona === 'string' && a.persona.trim() ? a.persona.trim() : null;
      const request = await bundle.messageRequests.get(a.from, { persona });
      if (!request) return { error: 'no-such-request' };
      // A REQUEST WITHOUT A CARD. From a member of one of this self's circles (named as in the circle): Accept IS the
      // choice (Frits 2026-11-14), so they go into the book now, by their identity and their circle name, as an answer
      // would have put them there; their next message lands in the thread. From a stranger (a turn held after a
      // refusal, no card): nothing to put in the book, as before; the held turns go onto the thread.
      const asMember = !request.card && request.member === true;
      const added = request.card
        ? await addFromCard({ payload: request.card, persona, revealPreset: a.revealPreset })
        : asMember
          ? { contact: await bundle.contacts.addContact({
            webid: a.from,
            ...(request.name ? { displayName: request.name } : {}),
            ...(persona ? { persona } : {}),
            ...(['handle', 'profile', 'full'].includes(a.revealPreset) ? { revealPreset: a.revealPreset, personaAt: Date.now() } : {}),
            trustLevel: 'bekend',
          }, { self: 'default' }) }
          : { contact: null };
      if (added?.error) return added;
      await bundle.messageRequests.remove(a.from, { persona });
      metrics?.record?.('message-request-accepted');
      return { ...added, turns: request.turns };
    }, {
      description: 'Accept a message request: the sender becomes a contact; the held messages are returned for their thread.',
      visibility:  'authenticated',
    }),

    /** removeMessageRequest({from, persona?}) — the request goes without becoming a contact (the block act). */
    defineSkill('removeMessageRequest', async ({ parts }) => {
      const a = dataArgs(parts);
      if (!bundle?.messageRequests) return { error: 'no-contacts' };
      return (await bundle.messageRequests.remove(a.from, { persona: a.persona ?? null })) ? { removed: a.from } : { error: 'no-such-request' };
    }, {
      description: 'Remove a message request without accepting it (the block act from Contacten).',
      visibility:  'authenticated',
    }),

    /** ignoreMessageRequest({from, persona?}) — kept, marked; later turns still land; still acceptable. */
    defineSkill('ignoreMessageRequest', async ({ parts }) => {
      const a = dataArgs(parts);
      if (!bundle?.messageRequests) return { error: 'no-contacts' };
      const request = await bundle.messageRequests.ignore(a.from, { persona: a.persona ?? null });
      return request ? { request } : { error: 'no-such-request' };
    }, {
      description: 'Ignore a request: it stays, marked, and can still be accepted. The sender sees nothing different.',
      visibility:  'authenticated',
    }),

    // ── Questions about what I offer: one own row per question, the answer its state (lib/OfferingAsks.js) ──
    /** listOfferingAsks({persona?, state?}) — this self's questions, the open ones first. */
    defineSkill('listOfferingAsks', async ({ parts }) => {
      const a = dataArgs(parts);
      if (!bundle?.offeringAsks) return { asks: [] };
      const state = OFFERING_ASK_STATES.includes(a.state) ? a.state : null;
      return { asks: await bundle.offeringAsks.list({ persona: a.persona ?? null, state }) };
    }, {
      description: 'List the questions circle members put to you about what you offer (open first).',
      visibility:  'authenticated',
    }),

    /** decideOfferingAsk({id, verdict: accept|answer|decline-told|decline, text?, persona?}) — the person's answer, as state on the row. */
    defineSkill('decideOfferingAsk', async ({ parts }) => {
      const a = dataArgs(parts);
      if (!bundle?.offeringAsks) return { error: 'no-contacts' };
      const done = await bundle.offeringAsks.decide(a.id, { verdict: a.verdict, text: typeof a.text === 'string' ? a.text : '', persona: a.persona ?? null });
      return done.ok ? { ask: done.ask } : { error: done.reason };
    }, {
      description: 'Accept, answer or decline a question about what you offer. It is kept on your own devices only.',
      visibility:  'authenticated',
    }),

    // ── Shared contact links: each let on for its first opener only (lib/SharedCards.js) ──
    /** mintSharedCard({persona?}) — a new link for the persona shared as (the share screen, once per showing). */
    defineSkill('mintSharedCard', async ({ parts }) => {
      const a = dataArgs(parts);
      if (!bundle?.sharedCards) return { error: 'no-contacts' };
      const minted = await bundle.sharedCards.mint({ persona: a.persona ?? null });
      return minted ?? { error: 'no-self' };
    }, {
      description: 'Make a new contact link for the persona shared as: its first opener reaches you; anyone after is a request.',
      visibility:  'authenticated',
    }),

    /** listSharedCards({persona?}) — this persona's live links, newest first, each not used yet or used (when). */
    defineSkill('listSharedCards', async ({ parts }) => {
      const a = dataArgs(parts);
      if (!bundle?.sharedCards) return { links: [] };
      return { links: await bundle.sharedCards.list({ persona: a.persona ?? null }) };
    }, {
      description: 'List the contact links you shared that still live: not used yet, or used on which day.',
      visibility:  'authenticated',
    }),

    /** withdrawSharedCard({token, persona?}) — the link goes; whoever opens it later lands in requests. */
    defineSkill('withdrawSharedCard', async ({ parts }) => {
      const a = dataArgs(parts);
      if (!bundle?.sharedCards) return { error: 'no-contacts' };
      return (await bundle.sharedCards.withdraw(a.token, { persona: a.persona ?? null })) ? { withdrawn: true } : { error: 'no-such-link' };
    }, {
      description: 'Withdraw a contact link you shared: whoever opens it later lands in requests.',
      visibility:  'authenticated',
    }),

    /** clearContactLinkToken({webid}) — the opener's side: the token left with the first turn; the row drops it. */
    defineSkill('clearContactLinkToken', async ({ parts }) => {
      const a = dataArgs(parts);
      if (!bundle?.contacts) return { error: 'no-contacts' };
      if (typeof a.webid !== 'string' || !a.webid) return { error: 'webid-required' };
      try { await bundle.contacts.clearLinkToken(a.webid, { persona: a.persona ?? null }); return { cleared: true }; } catch (err) { return { error: err?.message ?? String(err) }; }
    }, {
      description: 'Drop the shared link token a contact row kept, once the first turn to them carried it (self only).',
      visibility:  'private',
    }),

    /** useSharedCard({token, by, persona?}) — the door's write: a first turn carrying a link's token. */
    defineSkill('useSharedCard', async ({ parts }) => {
      const a = dataArgs(parts);
      if (!bundle?.sharedCards) return { ok: false, reason: 'no-contacts' };
      try {
        return await bundle.sharedCards.use({ token: a.token, by: a.by, persona: a.persona ?? null, card: typeof a.card === 'string' ? a.card : null });
      } catch (err) {
        return { ok: false, reason: 'invalid', error: err?.message ?? String(err) };
      }
    }, {
      description: 'Let on the first opener of a contact link this self shared (the contact channel\'s door; self only).',
      visibility:  'private',
    }),

    /** setContactPersona({webid, persona, revealPreset?, personaAt?}) — what a contact sees of you (L125). */
    defineSkill('setContactPersona', async ({ parts }) => {
      const a = dataArgs(parts);
      if (!bundle?.contacts) return { error: 'no-contacts' };
      try {
        const m = await bundle.contacts.setPersona(a.webid, a.persona, {
          revealPreset: a.revealPreset ?? null,
          // a landing carries the sibling's time; a person's own tap gets now
          personaAt: Number.isFinite(a.personaAt) ? a.personaAt : Date.now(),
          from: a.from ?? null,   // whose contact it is now
        });
        return { contact: m };
      } catch (err) {
        return { error: err?.message ?? String(err) };
      }
    }, {
      description: 'Change which persona a contact sees you as, and the level it discloses to them. The lens: the contact talks to the same you.',
      visibility:  'authenticated',
    }),

    /** setContactTags({webid, tags: string[]}) */
    defineSkill('setContactTags', async ({ parts }) => {
      const a = dataArgs(parts);
      if (!bundle?.contacts) return { error: 'no-contacts' };
      try {
        const m = await bundle.contacts.setTags(a.webid, a.tags ?? [], { persona: a.persona ?? null });
        return { contact: m };
      } catch (err) {
        return { error: err?.message ?? String(err) };
      }
    }, {
      description: 'Replace the per-contact tag list.',
      visibility:  'authenticated',
    }),

    /** setContactFlag({webid, flag, value}) */
    defineSkill('setContactPersonKey', async ({ parts }) => {
      const a = dataArgs(parts);
      if (!bundle?.contacts) return { error: 'no-contacts' };
      if (typeof a.webid !== 'string' || !a.webid) return { error: 'webid required' };
      try {
        const pk = await adoptContactPersonKey(a.webid, a.personKey, a.links, a.persona ?? null);
        return pk ? { ok: true, personKey: pk } : { ok: false, reason: 'not-adopted' };
      } catch (err) { return { error: err?.message ?? String(err) }; }
    }, {
      description: "Record a contact's current person key: taken on first sight, or verified as a chain from the version already known.",
      visibility:  'authenticated',
    }),

    defineSkill('setContactFlag', async ({ parts }) => {
      const a = dataArgs(parts);
      if (!bundle?.contacts) return { error: 'no-contacts' };
      try {
        const m = await bundle.contacts.setFlag(a.webid, a.flag, !!a.value, { persona: a.persona ?? null });
        return { contact: m };
      } catch (err) {
        return { error: err?.message ?? String(err) };
      }
    }, {
      description: 'Toggle a per-contact flag (shareLocation / allowHopThrough / allowAutomatching).',
      visibility:  'authenticated',
    }),

    /** listContacts({minTrust?, tag?}) — filter by trust or tag. */
    // B★ B3 NOT wired (conflict c): the op declares the filter param `min-trust`
    // (hyphenated, translated by realAgent), but the skill reads `a.minTrust` —
    // the declared param name diverges from the real arg. Kept hand-written.
    defineSkill('listContacts', async ({ parts }) => {
      const a = dataArgs(parts);
      if (!bundle?.contacts) return { contacts: [] };
      let contacts;
      if (a.tag) contacts = await bundle.contacts.listContactsByTag(a.tag);
      else if (a.minTrust) contacts = await bundle.contacts.listContactsByMinTrust(a.minTrust);
      else contacts = await bundle.contacts.listContacts();
      return { contacts };
    }, {
      description: 'List contacts; optional minTrust ("bekend"|"vertrouwd") or tag filter.',
      visibility:  'authenticated',
    }),


    /**
     * whoAmI()
     *   — Returns `{ webid, stableId, pubKey, handle, displayName }`
     *   for the calling actor.  The web UI uses this instead of
     *   parsing /.well-known/agent.json so the "other party" detection
     *   in chat threads compares apples to apples (WebID vs WebID,
     *   not WebID vs URL).
     */
    defineSkill('whoAmI', async ({ from, agent }) => {
      const me = await ownProfileOf(from);
      // WHO this is: the host's own card for this device's general self (its chat identity), and for a persona the webid
      // it speaks as. Never this pinboard agent's key: it stays in the process.
      const asPersona = !!localActor && from !== localActor;
      const own = !asPersona && typeof selfCard === 'function' ? selfCard() : null;
      return {
        webid:       from,
        stableId:    own?.stableId ?? (asPersona || typeof selfCard === 'function' ? null : agent?.identity?.stableId ?? null),
        pubKey:      own?.pubKey   ?? (asPersona || typeof selfCard === 'function' ? from : agent?.identity?.pubKey ?? null),
        handle:      me?.handle      ?? null,
        displayName: me?.displayName ?? null,
      };
    }, {
      description: 'Return the calling actor\'s identity tuple {webid, stableId, pubKey, handle, displayName}.',
      visibility:  'authenticated',
    }),

    /* ── Phase 21: Web Push subscription management ─────────────── */

    /**
     * getVapidPublicKey()
     *   — Returns the VAPID public key the SW needs for
     *   `pushManager.subscribe({applicationServerKey: ...})`.
     *   `null` when push is disabled on this bundle.
     */
    defineSkill('getVapidPublicKey', async () => ({
      publicKey: bundle?.webPushPublicKey ?? null,
    }), {
      description: 'Return the VAPID public key for Web Push subscription.',
      visibility:  'authenticated',
    }),

    /**
     * subscribeWebPush({ subscription })
     *   — Register a browser PushSubscription against the calling
     *   actor's WebID.  The bundle's PushRegistry holds these in
     *   process; durability is V2.
     */
    defineSkill('subscribeWebPush', async ({ parts, from }) => {
      const a = dataArgs(parts);
      if (!a.subscription?.endpoint) return { error: 'subscription with endpoint required' };
      const r = bundle.pushRegistry.add(from, a.subscription);
      metrics?.record?.('push-subscribed');
      return { ok: true, ...r };
    }, {
      description: 'Register a Web Push subscription for the calling actor.',
      visibility:  'authenticated',
    }),

    /**
     * unsubscribeWebPush({ endpoint? })
     *   — Drop one subscription by endpoint, or all subscriptions
     *   for the calling actor when `endpoint` is omitted.
     */
    defineSkill('unsubscribeWebPush', async ({ parts, from }) => {
      const a = dataArgs(parts);
      const r = bundle.pushRegistry.remove(from, a.endpoint);
      metrics?.record?.('push-unsubscribed');
      return { ok: true, ...r };
    }, {
      description: 'Drop one Web Push subscription (by endpoint) or all of mine.',
      visibility:  'authenticated',
    }),

    /**
     * triggerSelfPush({ title?, body })
     *   — Demo / smoke skill: deliver a push notification to ALL of
     *   the caller's own subscriptions.  Useful for verifying that
     *   the SW + VAPID setup is wired end-to-end before hooking the
     *   real notifier-driven delivery.
     */
    defineSkill('triggerSelfPush', async ({ parts, from }) => {
      const a = dataArgs(parts);
      // S6.6 — route each subscription to its sender: Expo tokens → expoPushSender,
      // Web Push subscriptions → pushSender. Either may be absent.
      if (!bundle.pushSender && !bundle.expoPushSender) return { error: 'push-disabled (no sender)' };
      const subs = bundle.pushRegistry.list(from);
      if (subs.length === 0) return { error: 'no-subscriptions' };
      const payload = {
        title: a.title ?? 'Onderling',
        body:  a.body  ?? 'Test push',
      };
      const results = await Promise.all(subs.map((s) => {
        const sender = s?.kind === 'expo' ? bundle.expoPushSender : bundle.pushSender;
        if (!sender) return { ok: false, error: `no-sender-for-kind:${s?.kind ?? 'web'}` };
        return sender.send(s, payload);
      }));
      const ok    = results.filter(r => r?.ok).length;
      const fail  = results.length - ok;
      metrics?.record?.('push-self-triggered');
      return { delivered: ok, failed: fail };
    }, {
      description: 'Send a test push to all of my own subscriptions (Web Push + Expo).',
      visibility:  'authenticated',
    }),

    /**
     * subscribeExpoPush({ token })  — S6.6 (mobile-native push).
     *   Register an Expo push token (`ExponentPushToken[…]`) against the
     *   calling actor. Stored in the same PushRegistry as Web Push
     *   subscriptions, tagged `kind: 'expo'` + keyed by a synthetic
     *   `endpoint: 'expo:<token>'` so dedup/remove work uniformly.
     */
    defineSkill('subscribeExpoPush', async ({ parts, from }) => {
      const a = dataArgs(parts);
      const token = typeof a.token === 'string' ? a.token.trim() : '';
      if (!token) return { error: 'expo push token required' };
      const r = bundle.pushRegistry.add(from, { endpoint: `expo:${token}`, kind: 'expo', token });
      metrics?.record?.('expo-push-subscribed');
      return { ok: true, ...r };
    }, {
      description: 'Register an Expo push token for the calling actor (mobile-native push).',
      visibility:  'authenticated',
    }),

    /**
     * unsubscribeExpoPush({ token? })  — drop one Expo token, or all of
     * mine when omitted.
     */
    defineSkill('unsubscribeExpoPush', async ({ parts, from }) => {
      const a = dataArgs(parts);
      const token = typeof a.token === 'string' ? a.token.trim() : '';
      const r = bundle.pushRegistry.remove(from, token ? `expo:${token}` : undefined);
      metrics?.record?.('expo-push-unsubscribed');
      return { ok: true, ...r };
    }, {
      description: 'Drop one Expo push token (or all of mine).',
      visibility:  'authenticated',
    }),

    /* ── Post relevance ──────────────────────────────────────────── */

    /**
     * scorePostRelevance({ text, intent, categoryId?, tags?, circleId? })
     *   — Does the post meet what I offer: the host's `matchesMine` over the drivers of the self I am in that circle.
     *   `intent` is the post's board word (ask · offer · lend · announcement); a post that states none meets nothing.
     *   Returns `{matched, via: 'offering'}` on a match, `{matched: false, reason}` otherwise.
     */
    defineSkill('scorePostRelevance', async ({ parts, from }) => {
      const a = dataArgs(parts);
      // It answers over the person's PRIVATE offerings (the host's matchesMine): to anyone but this device it would be an
      // oracle over them — per category, and per circle the caller names (linking one persona to another). Only this
      // device's own call gets a verdict: its own actor, or its self in the named circle (`localActorIn`).
      if (!from || (from !== localActor && from !== localActorIn(a.circleId ?? null))) return { error: 'not-yours' };
      if (typeof a.text !== 'string' || !a.text) return { error: 'text required' };

      const mine = typeof bundle?.matchesMine === 'function'
        ? await bundle.matchesMine(a.circleId ?? null, { text: a.text, ...(typeof a.intent === 'string' && a.intent ? { intent: a.intent } : {}), categoryId: a.categoryId ?? null, skillTags: Array.isArray(a.tags) ? a.tags : [] }).catch(() => false)
        : false;
      return mine ? { matched: true, via: 'offering' } : { matched: false, reason: 'no-offering-match' };
    }, {
      description: 'Does a post body meet what I offer (my drivers in that circle).',
      visibility:  'authenticated',
    }),

    /**
     * getMetrics()
     *   — Phase 18.  Returns a read-only snapshot of in-process
     *   `UsageMetrics` counters (event-name → {count, lastAt}).  Used
     *   by the closed-beta dashboard to surface usage signal to the
     *   beta facilitators; counters are local-only + reset on
     *   restart (apps that need durable metrics snapshot to the pod).
     */
    defineSkill('getMetrics', async () => {
      const snapshot = metrics?.snapshot?.() ?? {};
      return { snapshot, capturedAt: Date.now() };
    }, {
      description: 'Read-only snapshot of in-process usage counters.',
      visibility:  'authenticated',
    }),
  ];
  return skills;
}

// ── Group-aware skill dispatch wrapper ─────────────────────────────────────

/**
 * Sentinel bundle used to introspect the canonical skill-id list +
 * metadata at registration time. Skill bodies are closures that don't
 * fire until the first dispatch — passing harmless placeholders here
 * is safe; the real per-group bundle resolves at dispatch.
 */
const _SENTINEL_BUNDLE = Object.freeze({
  store:      null,
  offeringMatch: null,
  notifier:   null,
  members:    null,
  muted:      new Set(),
  localActor: null,
  groupId:    null,
  chat:       null,
  metrics:    null,
  bundle:     null,
});

/**
 * Wrap each skill with a group-aware dispatch prelude.
 *
 * For each skill defined by buildSkills, we register a shim that:
 *   1. Reads `args.groupId` (or derives it from the pubsub topic).
 *   2. Calls `getBundle(args, ctx)` to fetch the per-group bundle.
 *   3. Reuses (cached per-groupId) a real skill array built against
 *      that bundle, and delegates to the matching skill's handler.
 *
 * The cache is the user-managed `Map<groupId, Map<skillId, def>>`.
 * Apps invalidate via the returned `_invalidateGroup(groupId)` when a
 * bundle is torn down (group removed).
 */
function _buildScopedSkills({ getBundle, dataLocationConfig }) {
  // Build templates once with the sentinel — gives us the canonical
  // skill IDs + metadata for registration.
  const templates = buildSkills({ ..._SENTINEL_BUNDLE, dataLocationConfig });

  /** @type {Map<string, Map<string, object>>} */
  const cache = new Map();

  function _resolveSkill(bundleCtx, skillId) {
    const groupId = bundleCtx.groupId;
    let group = cache.get(groupId);
    if (!group) {
      const arr = buildSkills({ ...bundleCtx, dataLocationConfig });
      group = new Map(arr.map(s => [s.id, s]));
      cache.set(groupId, group);
    }
    return group.get(skillId) ?? null;
  }

  const wrapped = templates.map((tmpl) => {
    const handler = async (skillCtx) => {
      let args = {};
      try {
        args = dataArgs(skillCtx.parts);
      } catch { /* malformed parts → still let getBundle handle */ }

      const bundleCtx = getBundle(args, skillCtx);
      if (!bundleCtx) return { error: 'groupId required' };

      const skill = _resolveSkill(bundleCtx, tmpl.id);
      if (!skill) return { error: `skill-not-built: ${tmpl.id}` };

      return skill.handler(skillCtx);
    };
    // Preserve template metadata so SkillRegistry's tier/posture
    // filtering still works correctly.
    return defineSkill(tmpl.id, handler, {
      description:    tmpl.description,
      visibility:     tmpl.visibility,
      inputModes:     tmpl.inputModes,
      outputModes:    tmpl.outputModes,
      tags:           tmpl.tags,
      streaming:      tmpl.streaming,
      humanInTheLoop: tmpl.humanInTheLoop,
      posture:        tmpl.posture,
    });
  });

  // Stash the cache invalidator on the array (out-of-band; non-enumerable
  // so it doesn't end up serialised by accident).
  Object.defineProperty(wrapped, '_invalidateGroup', {
    value: (groupId) => cache.delete(groupId),
    enumerable: false,
  });

  return wrapped;
}
