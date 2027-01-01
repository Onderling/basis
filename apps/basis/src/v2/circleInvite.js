/**
 * basis v2 — circle invite/join glue (OBJ-2 membership, no-pod).
 *
 * v2 builds ON the classic shell: this module is THIN glue over the already-shared
 * membership core (`src/core/wizards/*State.js`) + pinboard skills, so web and mobile
 * surface the SAME two operations without re-implementing any logic:
 *
 *   - buildCircleInviteUri  — an admin reads the circle's current membership code
 *     (`pinboard.getCurrentMembershipCode`), stamps its peer address, and encodes a
 *     `onderling-invite://…` URI (the QR payload) via the classic `encodeMembershipCodeUrl`.
 *   - joinCircleFromInvite  — a joiner decodes a scanned/pasted invite and runs the
 *     classic `finalSubmit` chain (local redeem → peer-bridge fallback). No pod.
 *
 * `callSkill` here is the RAW 3-arg form `(appOrigin, opId, args)` — the same the
 * classic wizards use. `sendPeerRedeem` is the host's joiner-side peer-redeem sender
 * (request/response correlated by the shell); pass it through unchanged.
 */

import { encodeMembershipCodeUrl } from '../core/wizards/createGroupState.js';
import { isPodUrl, isRelayUrl } from './connectionPoints.js';
import { initialState, decodeInvite, finalSubmit, existingSelvesFrom, setLinkChoice, setPersona } from '../core/wizards/joinGroupState.js';
import { rulesDocFromAnswer } from './circleRules.js';
import { redeemMayAskOverNkn } from '../core/handlers/groupRedeem.js';

/**
 * Build a `onderling-invite://` URI for an EXISTING circle so the admin can show it as a QR.
 * Admin-gated by the substrate (getCurrentMembershipCode returns {error:'admin-only'} otherwise).
 *
 * the invite optionally EMBEDS the circle's freedom template (`capabilities` +
 * `apps`), symmetric with the embedded rules doc. It lets the joiner review the circle's OPT-OUTABLE
 * capabilities at join (before redeeming) and record their opt-outs — see `circleConsent.js`. Purely
 * additive: an invite built without a policy carries no template and the join consent step is a no-op.
 *
 * Skills→property fold-in phase C — the invite optionally EMBEDS `offeringsMatching: true`, the
 * circle's "this circle is about skills-matching" charter signal (the board-8 circle-offering record,
 * `offeringsMatchingEnabled` in @onderling/kring-host/circleOfferings — readable only on the ADMIN device
 * that builds the invite, so it must ride the invite to reach the joiner pre-join). The join wizard
 * turns it into the visible pre-checked "share skills as category" default. Purely additive: absent
 * on older invites / non-matching circles ⇒ the joiner's default stays withhold.
 *
 * B2 / G13 (Phase 1) — the invite advertises the admin's FULL address set: the
 * canonical `adminPeerAddr` (the Ed25519 pubKey — the relay-routable address, kept
 * for back-compat) PLUS the admin's `adminNknAddr` (the NKN native address) when
 * known. A pure-NKN joiner (no relay up) needs the NKN address to reach the admin
 * for the redeem handshake; an invite that carried only the pubKey addressed a
 * string NKN can't route. A relay-only admin simply omits `adminNknAddr`.
 *
 * The NKN address is the persona's that admins the circle, and it is ASKED OF THE AGENT (`inviteNkn`, decision
 * 2026-12-03): no shell computes it. An invite made with no connection point keeps that persona's NKN on until the
 * invite ends; the answer says so (`nknKeptOn`), for the one line the admin is told.
 *
 * @param {{ callSkill:Function, circleId:string, adminPeerAddr?:string|null,
 *           inviteNkn?:(a:{circleId:string, inviteId:string, until:number|null, noConnectionPoint:boolean})=>Promise<{nknAddr:string|null, keptOn:boolean}>,
 *           capabilities?:object|null, apps?:string[]|null, offeringsMatching?:boolean|null }} a
 * @returns {Promise<{uri:string, expiresAt?:number} | {error:string}>}
 */
export async function buildCircleInviteUri({ callSkill, circleId, adminPeerAddr = null, inviteNkn = null, capabilities = null, apps = null, offeringsMatching = null, podBacked = null, podUrl = null, relayUrl = null, boundTo = null, boundForHours = 24, forFunction = false } = {}) {
  if (typeof callSkill !== 'function' || !circleId) return { error: 'missing-args' };
  let res;
  // An invite for ONE person: a fresh code bound to their key, for one use (never the circle's shared code).
  // An invite for a BOT: a fresh single-use code the admin marks as one, so the redeemer that runs a function profile
  // is admitted as one. Neither replaces the circle's shared code.
  const forBot = forFunction === true;
  if ((typeof boundTo === 'string' && boundTo) || forBot) {
    const args = forBot ? { groupId: circleId, forFunction: true } : { groupId: circleId, boundTo, inviteExpiresInHours: boundForHours };
    try { res = await callSkill('pinboard', 'rotateMyGroupCode', args); }
    catch (err) { res = { error: err?.message || 'rotate-failed' }; }
    if (!res?.code) return { error: res?.error || 'no-code' };
    res = { ...res, redemptionsUsed: 0 };
  } else {
    try { res = await callSkill('pinboard', 'getCurrentMembershipCode', { groupId: circleId }); }
    catch (err) { res = { error: err?.message || 'code-fetch-failed' }; }
  }
  let code = res?.code;
  let expiresAt = res?.expiresAt;
  // B5 — how much of this invite is already spent. An invite surface that cannot say "3 of 6 places
  // used" is exactly how "one code, 300 members" stays invisible to the person holding the code.
  let maxRedemptions  = typeof res?.maxRedemptions === 'number' ? res.maxRedemptions : null;
  let redemptionsUsed = typeof res?.redemptionsUsed === 'number' ? res.redemptionsUsed : null;
  if (!code) {
    // A non-'no-code' error (e.g. admin-only) is terminal — don't try to mint. Otherwise there's simply
    // no ACTIVE code (expired, or the circle predates code-minting) → mint a fresh one (admin-gated;
    // surfaces 'admin-only' itself if the caller can't). So an invite always works for an admin.
    if (res?.error && res.error !== 'no-code') return { error: res.error };
    let rot;
    try { rot = await callSkill('pinboard', 'rotateMyGroupCode', { groupId: circleId }); }
    catch (err) { rot = { error: err?.message || 'rotate-failed' }; }
    if (!rot?.code) return { error: rot?.error || 'no-code' };
    code = rot.code; expiresAt = rot.expiresAt;
    // A freshly minted code has admitted nobody yet, and carries its own limit.
    maxRedemptions  = typeof rot.maxRedemptions === 'number' ? rot.maxRedemptions : null;
    redemptionsUsed = 0;
  }
  // The circle's NAME and RULES ride the invite (L55, Frits 2026-08-29: "must be part of the invite;
  // otherwise how can the joiner decide?"). The creation-time invite always embedded `rules`; this one —
  // the ⋯ invite both shells actually ship — never asked for them, so every joiner saw "(no rules set)"
  // under a hex id. The name IS the rules row's `text` (that is where `createGroupV2` puts it, and where
  // `listMyCircles` reads it back), so one local read gives both. Best-effort: the code is the invite,
  // the name is a courtesy — a failed rules read must not fail the invite.
  //
  // Two reads, because the two facts have two honest sources. The NAME comes from `listMyCircles`'s
  // `names` — the one place the app already derives "the name a person gave the circle" for every tile
  // and header, so the invite can never disagree with the screen. The RULES come from `getGroupRules`,
  // which answers in two shapes depending on the path: the raw row (`{rules: item}` with the doc under
  // `item.source.rules`) from the skill itself, or the projected reply (`{rules: <text>, doc}`) through
  // the app's waist. Reading the row's `text` as the name was wrong on the projected path — it is a
  // rendered summary there — which is why the first live invite carried neither.
  let name = null;
  try {
    const mine = await callSkill('pinboard', 'listMyCircles', {});
    const n = mine?.names?.[circleId] ?? mine?.names?.get?.(circleId) ?? null;
    name = typeof n === 'string' && n.trim() ? n.trim() : null;
  } catch { name = null; }
  let rules = null;
  try {
    const res = await callSkill('pinboard', 'getGroupRules', { groupId: circleId });
    rules = rulesDocFromAnswer(res);
  } catch { rules = null; }
  // the admin persona's NKN address, asked of the agent; with no connection point it keeps NKN on until the invite ends
  let adminNknAddr = null;
  let nknKeptOn = false;
  if (typeof inviteNkn === 'function') {
    try {
      const n = await inviteNkn({ circleId, inviteId: code, until: Number.isFinite(expiresAt) ? expiresAt : null, noConnectionPoint: !isRelayUrl(relayUrl) });
      adminNknAddr = typeof n?.nknAddr === 'string' && n.nknAddr ? n.nknAddr : null;
      nknKeptOn = n?.keptOn === true;
    } catch { adminNknAddr = null; nknKeptOn = false; }   // an invite without the NKN address: the other routes stand
  }
  const invite = {
    groupId: circleId, code, expiresAt,
    ...(name  ? { name }  : {}),
    ...(rules ? { rules } : {}),
    ...(adminPeerAddr ? { adminPeerAddr } : {}),
    // B2 — the NKN native address, so a pure-NKN joiner can route the redeem to
    // the admin (the pubKey alone isn't NKN-routable). Additive; absent = pubKey-only.
    ...(adminNknAddr ? { adminNknAddr } : {}),
    // embed the freedom template so the joiner can review + opt out at join.
    ...(capabilities && typeof capabilities === 'object' && !Array.isArray(capabilities) && Object.keys(capabilities).length
      ? { capabilities } : {}),
    // as set: an empty list (every app off) travels as [] and means none; absent means every app (circleAppsNarrowing)
    ...(Array.isArray(apps) ? { apps } : {}),
    // Fold-in phase C — only ever embedded as an explicit true; false/null stays absent.
    ...(offeringsMatching === true ? { offeringsMatching: true } : {}),
    // NKN+pod circle (2026-07-28) — the circle's shared store is its meeting place, and the pod host can
    // see the membership. Embedded so the JOINER is told BEFORE redeeming (J-NP3): the creator accepting
    // that disclosure on the joiner's behalf is exactly the pattern the disclosure model exists to prevent.
    // Same additive rule as offeringsMatching: explicit true or absent, so older invites are unchanged.
    // …and WHERE. The two travel TOGETHER or not at all (2026-07-30). They used to be independent, and the
    // combination that produced was the worst one: the URL failed a stricter gate than the one that stored
    // it, got dropped, and `podBacked: true` stayed — so the joiner was told a pod host could see them and
    // never told which pod. A disclosure you cannot act on is worse than none, because it reads as
    // informed consent. Found walking J-NP1 against a real Community Solid Server (S4, 2026-07-30).
    //
    // `isPodUrl` is now the ONE rule (connectionPoints.js); three places had their own and disagreed.
    ...(podBacked === true && isPodUrl(podUrl) ? { podBacked: true, podUrl } : {}),
    // …and the RELAY endpoint (the same invite-carries-endpoint decision, the relay case): a pasted
    // invite has no deep-link context, so without this the joiner reaches the circle only if their
    // device happens to ride the same default relay. Rule 1 (join populates the connection-point list)
    // needs the url ON the invite. Additive: older invites simply omit it.
    ...(isRelayUrl(relayUrl)
      ? { relayUrl: relayUrl.trim() } : {}),
  };
  return {
    uri: encodeMembershipCodeUrl(invite), expiresAt,
    // Deliberately NOT embedded in the invite object above: how many places a code has left is the
    // ISSUER's business, and putting it on the wire would tell a scanner how full the circle is
    // without telling them anything they need. It rides the RETURN value, for the admin's own screen.
    ...(maxRedemptions  != null ? { maxRedemptions }  : {}),
    ...(redemptionsUsed != null ? { redemptionsUsed } : {}),
    // the admin's own screen says NKN stays on until this invite ends (never on the wire), and who can join over it:
    // a join over NKN reaches only a circle that keeps a shared pod (`redeemMayAskOverNkn`; the admin refuses the rest
    // with `circle-cannot-reach-you`), so with no pod the line says nobody can join with this invite
    ...(nknKeptOn ? {
      nknKeptOn: true,
      nknNotice: redeemMayAskOverNkn({ podBacked: podBacked === true && isPodUrl(podUrl) }) ? 'circle.invite.nkn_kept_on' : 'circle.invite.nkn_kept_on_no_pod',
    } : {}),
    // …and that the invite names no relay: nobody can join it over the Nearby room or the same Wi-Fi (a join leaves as
    // the joiner's circle address, which a local network does not carry); the announcer's screen says so
    ...(isRelayUrl(relayUrl) ? {} : { noRelayPoint: true }),
  };
}

/**
 * Join a circle from a scanned/pasted invite URI, reusing the classic no-pod join chain.
 *
 * Cross-circle linkability (SENSITIVE — NOTE-identity-and-linkability, Decision B): the join
 * defaults to a FRESH, unlinkable per-circle key. A caller may CONTINUE as an existing self by
 * passing `linkChoice = <sourceCircleId>` PLUS the same two seams the wizards pass — `circleAddressFor`
 * (present that source circle's per-circle key) and `signCircleLink` (prove control of it, signed by
 * the source circle's identity, bound to the joining circle). `circles` scopes the choice: an unknown
 * source id falls back to fresh (deny-by-default). Without the seams the proof is absent and the admin
 * drops the linkage — so an existing-self claim only lands when it is genuinely provable. Fully
 * additive: default args ⇒ exactly the previous fresh-only behaviour.
 *
 * @param {{ inviteUri:(string|object), callSkill:Function, sendPeerRedeem?:Function, handle:string,
 *           profileHandle?:boolean,
 *           shareAddress?:boolean, linkChoice?:string, circles?:Array<{id:string,name?:string}>,
 *           circleAddressFor?:(circleId:string)=>(string|null),
 *           signCircleLink?:(sourceCircleId:string, groupId:string, address:string)=>(any),
 *           onJoined?:(a:{circleId:string})=>(any) }} a
 * @returns {Promise<{ ok:true, circleId:string, message?:string, handle?:string } | { error:string }>}
 */
export async function joinCircleFromInvite({
  inviteUri, callSkill, sendPeerRedeem, handle, shareAddress = true,
  linkChoice = 'fresh', circles = null, circleAddressFor = null, signCircleLink = null,
  dialEndpoint = null, activeEndpointUrl = null, onJoined = null,
  // Join AS this persona: the release that lands on the roster is this persona's for this circle (the lens —
  // `contactPersona.js`). `null` = join minimally, as the wizard's protective default.
  persona = null,
  // task #80 (sitting-A decision): the PROGRAMMATIC path passes acceptance EXPLICITLY — no exemption.
  // `true` means the caller has shown/accepted the circle's rules and the join statement will carry the
  // current version; the default (false) sends nothing, and a rules-gated fold refuses the join on
  // every member's device. There is deliberately no way to join a rules-gated circle without saying so.
  rulesAccepted = false,
  // `false`: the handle is for this circle's roster row only and the person's PROFILE handle is left alone — the
  // pair roster joins a person who has no handle under a derived placeholder (2026-09-21). Default: the join
  // handle IS the person's handle, as the wizard has always had it.
  profileHandle = true,
} = {}) {
  const h = String(handle ?? '').trim();
  if (!h) return { error: 'handle-required' };
  const state = initialState();
  decodeInvite(inviteUri, state);
  if (state.inviteParseError) return { error: state.inviteParseError };
  if (!state.invite || !state.invite.groupId) return { error: 'bad-invite' };
  state.handle = h;
  state.profileHandle = profileHandle !== false;
  state.shareAddress = shareAddress !== false;
  state.rulesAccepted = rulesAccepted === true;   // task #80 — explicit, never inferred
  setPersona(state, persona);
  // Wave B — the "continue as an existing self" choice (default fresh/unlinkable). Populate the
  // existing-selves list so setLinkChoice VALIDATES the chosen source circle before honouring it
  // (an unknown/absent choice ⇒ fresh). The signing proof is generated inside finalSubmit from the
  // circleAddressFor + signCircleLink seams; a missing seam ⇒ no proof ⇒ the admin drops the link.
  state.existingSelves = existingSelvesFrom(Array.isArray(circles) ? circles : [], state.invite.groupId);
  setLinkChoice(state, linkChoice);
  const { result, state: out } = await finalSubmit({
    state, callSkill, sendPeerRedeem, circleAddressFor, signCircleLink, dialEndpoint, activeEndpointUrl,
    // Forwarded, not handled here: `finalSubmit` is the choke point the WIZARD also goes
    // through, so the post-join reachability step must fire there or the UI path skips it.
    onJoined,
  });
  if (!result) {
    // Carry the typed reason and the locale key, not just a flattened string. A caller needs to tell
    // "this invite has expired — ask for a fresh one" from "the admin is offline — try again later";
    // until 2026-07-30 both arrived here as a bare `join-failed`.
    return {
      error:    out?.submitError || out?.submitErrorReason || 'join-failed',
      reason:   out?.submitErrorReason ?? 'join-failed',
      ...(out?.submitErrorKey ? { errorKey: out.submitErrorKey } : {}),
      // the admin did not answer and the device asks again by itself (joinReask.js): the join may still stand
      ...(out?.reasking === true ? { reasking: true } : {}),
    };
  }
  return { ok: true, circleId: result.groupId, message: result.message, handle: result.handle };
}
