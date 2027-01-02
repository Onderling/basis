/**
 * basis v2 — announcing the address you answer on in a circle, and recording someone else's (B2).
 *
 * ── The hole ────────────────────────────────────────────────────────────────────────────────────
 * Per-circle addressing gives every member a different address in every circle. Two devices learn
 * each other's from a JOIN: the joiner proves its address to the admin, and the admin's proven
 * address rides back on the redeem response (2026-07-30). Nothing ever taught two JOINERS each
 * other's. So a circle of three worked between the admin and everyone and, between the two joiners,
 * either fell back to their one global signing key (the linkability leak per-circle addressing
 * exists to close) or — with the per-user fallback off — was refused outright. Both failure modes
 * read to a person as "messages sometimes don't arrive".
 *
 * ── The shape ───────────────────────────────────────────────────────────────────────────────────
 * One self-verifying record (`@onderling/core` `circleAddressAnnouncement`), three moments, one
 * wire kind:
 *
 *   • `announceOwnCircleAddress`      — I tell the circle where to reach me. This is the
 *                                        re-announce: same operation for a first announcement, a
 *                                        changed address, and (later) a key handover.
 *   • `propagateCircleAddressesAfterJoin` — the ADMIN, who is the only party that can reach both
 *                                        sides at that moment, tells the circle about the newcomer
 *                                        and the newcomer about the circle.
 *   • `makeCircleAddressAnnouncePeerHandler` — the receive half.
 *
 * MY OTHER DEVICES LEARN IT TOO. The circle fan reaches one address per member, and a person's devices share their
 * address in a circle: whichever device the relay hands it to records the announcement, the others never hear it (a box
 * that was off, a phone that followed a circle before the newcomer joined). So a device that RECORDS another member's
 * proven address, new or changed (the admin at a redemption, any device in the receive half), hands the same
 * announcement to the person's other devices by the one sibling carry (`siblingCarry.js`); they run it through this
 * same receive half. Carrying is still not vouching: each verifies the proof itself. What a sibling carried here is not
 * carried on (the carry's own `from` rule), and an announcement that changed nothing is not carried at all.
 *
 * Carrying is not vouching: every announcement is verified against the key behind the address it
 * names, by the RECEIVER, deny-by-default. An admin who alters one invalidates it.
 *
 * ── The part that is easy to get subtly wrong ───────────────────────────────────────────────────
 * Since boundary-authentication decision 1, an inbound envelope is verified against the key it
 * CARRIES and then AUTHORIZED against a roster snapshot; a key no roster vouches for is refused.
 * So recording a new address without refreshing that snapshot produces a member who is reachable
 * and then rejected — a failure that appears *after* appearing to work, which is worse than the one
 * being fixed. `bindCircleAddressKeysFor` does both halves from ONE read of ONE source
 * (`registerPeerAddress` + `recordCircleSenders`), and this module calls exactly that, once, after
 * recording. There is deliberately no second read here.
 */

import {
  CIRCLE_ADDRESS_ANNOUNCE_KIND,
  circleAddressAnnouncement,
  ownCircleAddressAnnouncement,
  verifyCircleAddressAnnouncements, verifyMemberProof, memberProofVersion, PERSON_KEY_KIND,
} from '@onderling/core';

import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';
import { bindCircleAddressKeysFor } from './householdRosterPairing.js';

/** How long after an announcement came before its member's join (or person key) had folded it goes through the door again. */
export const EARLY_ADDRESS_RETRY_MS = param({ key: 'circle.earlyAddressRetryMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 2000 });

export { CIRCLE_ADDRESS_ANNOUNCE_KIND };

/**
 * This device's own member id in a circle — the canonical chat signing key, which a basis circle
 * binds as the member's `webid`. One place, because three call sites below need it and each shell
 * exposes the agent slightly differently.
 *
 * @param {object} agent
 * @returns {string|null}
 */
export function selfWebidOf(agent, circleId = null) {
  // in a circle, the circle's OWN self (a persona's circle: the persona) — the device is one member per circle
  if (circleId) {
    let w = null;
    try { w = agent?.circleSelf?.(circleId)?.webid ?? null; } catch { w = null; }
    if (typeof w === 'string' && w) return w;
  }
  return agent?.identity?.chat?.pubKey
    ?? agent?.identity?.pubKey
    ?? agent?.peer?.address
    ?? null;
}

/**
 * Project a circle roster into the announcements it can prove — the admin's relay payload.
 *
 * A row with an address but no proof is SKIPPED rather than sent unproven: it would be dropped by
 * every receiver anyway, and sending it would make a failure look like a delivery. Rows predating
 * 2026-08-02 carry no proof, so an admin that has not re-read them relays fewer members than it
 * knows — visible as members still using the fallback, which is exactly the signal that reads right.
 *
 * @param {object} a
 * @param {Array<object>} a.members   roster rows (`pinboard listGroupMembers`)
 * @param {string} a.circleId
 * @param {string|null} [a.exceptWebid]  omit one member (the person we are sending TO)
 * @returns {Array<{circleId, memberWebid, circleAddress, circleAddressProof}>}
 */
export function announcementsFromRoster({ members, circleId, exceptWebid = null } = {}) {
  const out = [];
  for (const m of Array.isArray(members) ? members : []) {
    const memberWebid = typeof m?.webid === 'string' ? m.webid : null;
    if (!memberWebid || memberWebid === exceptWebid) continue;
    if (typeof m?.circleAddress !== 'string' || !m.circleAddress) continue;
    if (typeof m?.circleAddressProof !== 'string' || !m.circleAddressProof) continue;
    out.push(circleAddressAnnouncement({
      circleId,
      memberWebid,
      circleAddress:      m.circleAddress,
      circleAddressProof: m.circleAddressProof,
      // the member's own key over the address, where the row holds it: a receiver that does not have the address on
      // the member's row yet takes it only with this (checked against the member's key, whoever carries it)
      ...(typeof m?.memberProof === 'string' && m.memberProof ? { memberProof: m.memberProof } : {}),
      // The member's per-circle RELEASE rides along, completing the roster projection: the row this
      // reads from holds only what the member disclosed to THIS circle, so a member who released
      // nothing carries nothing. `circleAddressAnnouncement` drops an empty/junk value at the boundary.
      personaProperties:  m.personaProperties,
    }));
  }
  return out;
}

/** Mint THIS device's announcement for a circle, or `null` when it cannot prove an address. */
export function ownAnnouncementFor({ agent, circleId, primary = false } = {}) {
  return ownCircleAddressAnnouncement({
    circleId,
    primary,
    memberWebid:       selfWebidOf(agent, circleId),
    circleAddressFor:  (cid) => agent?.circleAddressFor?.(cid) ?? null,
    // The same signature the join and the redeem response already carry: signed by the key behind
    // the address, over a challenge bound to this circle (`signCircleLink`). No new primitive.
    signCircleAddress: (cid, address) => agent?.signCircleLink?.(cid, cid, address) ?? null,
    // …and the member's own key over the same message (`memberProof`): a new address on a member's row needs it
    memberProofFor: (cid, address) => agent?.memberProofFor?.(cid, address) ?? null,
    personKeyStatementFor: (cid, version) => agent?.personKeyStatementFor?.(cid, version) ?? null,
  });
}

/**
 * "MAKE THIS MY PRIMARY CONTACT ADDRESS" (sync-policy §12, Frits 2026-09-16): the member's choice of which of
 * their devices others deliver to first — the device is one reason to choose, not the name. A primary is a
 * per-circle address, so the tap announces THIS device's address in every circle it is in with `primary: true`;
 * every member folds it onto this member's row (the primary slot; the other proven addresses stay behind it,
 * in order) and their fan delivers here first, falling to the next only when this one does not take the envelope.
 * Announcing without the flag (every boot does) never moves the slot — enrolling a box does not make it primary.
 *
 * @param {object} a
 * @param {object} a.agent
 * @param {string[]} [a.circleIds]  defaults to every circle this device is in (`listMyCircles`)
 * @returns {Promise<{ circles: number, announced: number, failed: string[] }>}
 */
/**
 * The words for the "make this my main device" tap's result: its own line when this device could not also become the
 * POINT (it holds no circle root — it signs with its own key, and a phrase ceremony on it hands it the root), else the
 * usual count.
 * @param {{announced?: number, device?: {point?: {ok?: boolean, reason?: string}}}|null} r  what `makeThisDevicePrimary` returned
 * @returns {{key: string, params: object}}
 */
export function makePrimaryResultWords(r) {
  if (r?.device?.point?.ok === false && r.device.point.reason === 'no-circle-root') return { key: 'circle.mydata.make_primary_no_point', params: { count: r?.announced ?? 0 } };
  return { key: 'circle.mydata.make_primary_done', params: { count: r?.announced ?? 0 } };
}

export async function makeThisDevicePrimary({ agent, circleIds = null, personas = null, logger = console } = {}) {
  if (!agent || typeof agent.callSkill !== 'function') return { circles: 0, announced: 0, failed: [] };
  let ids = Array.isArray(circleIds) ? circleIds : null;
  if (!ids) {
    try { ids = ((await agent.callSkill('pinboard', 'listMyCircles', {}))?.circles ?? []).filter((c) => typeof c === 'string' && c); }
    catch { ids = []; }
  }
  let announced = 0;
  const failed = [];
  for (const circleId of ids) {
    try {
      const r = await announceOwnCircleAddress({ agent, circleId, primary: true, logger });
      if (r?.announced) announced += 1; else failed.push(circleId);
    } catch { failed.push(circleId); }
  }
  // …and the DM half (sync-policy §12, L104 option b): this device becomes the PRIMARY DEVICE — the one that
  // registers the profile and person addresses as primary on every relay; the claim is carried to the siblings.
  let device = null;
  // …and the POINT of each persona the person has on (the main device for those personas' circles)
  try { device = (await agent.claimPrimaryDevice?.(Array.isArray(personas) && personas.length ? { personas } : undefined)) ?? null; } catch { device = null; }
  return { circles: ids.length, announced, failed, device };
}

/**
 * ANNOUNCE (and re-announce): tell the circle which address I answer on, and record it on my own
 * roster row so the claim and my own view of it agree.
 *
 * Recording locally is not bookkeeping — it is what makes this quiet. The trigger below fires when
 * my row disagrees with the address I derive; without writing my own row, that disagreement would
 * be permanent and every boot would re-announce.
 *
 * @param {object} a
 * @param {object} a.agent
 * @param {string} a.circleId
 * @param {{warn?: Function, info?: Function}} [a.logger]
 * @returns {Promise<{announced: boolean, sent: number, reason?: string}>}
 */
export async function announceOwnCircleAddress({ agent, circleId, primary = false, logger = console } = {}) {
  if (!agent || typeof agent.callSkill !== 'function' || !circleId) {
    return { announced: false, sent: 0, reason: 'no-agent' };
  }
  const announcement = ownAnnouncementFor({ agent, circleId, primary });
  if (!announcement) return { announced: false, sent: 0, reason: 'no-provable-address' };

  let sent = 0;
  let reached = false;
  try {
    const res = await agent.callSkill('pinboard', 'broadcastCircleAddresses', {
      groupId: circleId, announcements: [announcement],
    });
    sent = Number(res?.sent) || 0;
    // "Nobody was left out" — including the circle-of-one case, where there was nobody to tell.
    // A hold-forwarded send counts as reached: it is queued, not lost.
    //
    // ⚠ 2026-08-02 — READ THIS BEFORE TRUSTING `reached`. It is a SEND-side signal. The fan reports what
    // it handed to the transport; it cannot see the recipient REFUSING the envelope, and since per-circle
    // signing became enforced there is a refusal that hits exactly this path: an announcement sent before
    // our alias is bound goes out signed by the canonical key and is refused as
    // `a-members-canonical-key-where-they-sign-per-circle`. The fan still says "sent, no errors".
    //
    // So `reached` means "nothing failed locally", NOT "the circle knows me" — and it must never again be
    // used to decide that we are done announcing. See the trigger below.
    reached = !res?.error && (Array.isArray(res?.errors) ? res.errors.length === 0 : true);
  } catch (err) {
    logger?.warn?.('[circle-address] announce fan-out failed', err?.message ?? err);
  }

  // Then mine, locally — but ONLY if the fan left nobody out.
  //
  // The order is the point. Recording my own row is what makes the boot trigger quiet next time, and
  // it is also what lets me relay my own address to a member who joins later. Recording it after a
  // fan that failed would do both of those on the strength of an announcement nobody received: the
  // trigger would go silent for good and the circle would never learn where I am. So a failed fan
  // leaves the row alone, and the next boot tries again.
  if (reached) {
    try {
      await agent.callSkill('pinboard', 'recordCircleAddressAnnouncement', {
        groupId:            circleId,
        memberWebid:        announcement.memberWebid,
        circleAddress:      announcement.circleAddress,
        circleAddressProof: announcement.circleAddressProof,
        ...(announcement.primary ? { primary: true } : {}),
        // my own word for it, kept beside the pair: my row shows what my current person key vouched (part 3)
        ...(typeof announcement.memberProof === 'string' ? { memberProof: announcement.memberProof } : {}),
      });
    } catch (err) {
      logger?.warn?.('[circle-address] recording my own address failed', err?.message ?? err);
    }
  }
  return { announced: true, sent, reached };
}

/**
 * The general TRIGGER: announce only when the circle's own roster does not already say where I am.
 *
 * "Where a member's per-circle address becomes known or changes" turns out to be one question the
 * roster can answer: does my row carry the address I derive, with a proof? A fresh joiner's own row
 * carries none (the joiner-side mirror records the ADMIN's address, not their own), a founder's row
 * carries none (founders never redeem), and a device whose derivation changed carries the old one.
 * All three want the same announcement, and every other boot wants silence.
 *
 * `members` is passed in by the caller that just read the roster (`primeCircleSecurity`, via
 * `bindCircleAddressKeysFor`) so this costs no extra read. Absent → it reads for itself.
 *
 * @param {object} a
 * @param {object} a.agent
 * @param {string} a.circleId
 * @param {Array<object>|null} [a.members]  the roster rows, when the caller already has them
 * @param {(msg: string, err?: any) => void} [a.onWarn]
 * @returns {Promise<{announced: boolean, sent?: number, reason?: string}>}
 */
/**
 * Circles we have already announced ourselves in during THIS process.
 *
 * Deliberately in memory and deliberately not persisted: its whole job is to be forgotten on restart, so
 * every boot re-announces once and a refusal can never become permanent.
 */
const announcedThisBoot = new Set();

export async function announceOwnCircleAddressIfChanged({
  agent, circleId, members = null, onWarn = null,
} = {}) {
  const logger = { warn: (msg, err) => (typeof onWarn === 'function' ? onWarn(msg, err) : console.warn(msg, err)) };
  if (!agent || typeof agent.callSkill !== 'function' || !circleId) {
    return { announced: false, reason: 'no-agent' };
  }
  const mine = ownAnnouncementFor({ agent, circleId });
  if (!mine) return { announced: false, reason: 'no-provable-address' };

  let rows = Array.isArray(members) ? members : null;
  if (!rows) {
    try {
      const res = await agent.callSkill('pinboard', 'listGroupMembers', { groupId: circleId });
      rows = Array.isArray(res?.members) ? res.members : [];
    } catch { return { announced: false, reason: 'roster-unreadable' }; }
  }
  const myRow = rows.find((m) => m?.webid === mine.memberWebid) ?? null;
  // Both halves have to be there: an address with no proof cannot be relayed on, so a row in that
  // state is not yet "known" for the purpose this exists to serve.
  // "Current" = my address is on my row WITH its proof — as the primary, or behind it in the proven set: the
  // primary slot is the member's choice (sync-policy §12), so a device that is not the primary is still known.
  const rowIsCurrent = (myRow?.circleAddress === mine.circleAddress
    && typeof myRow?.circleAddressProof === 'string' && !!myRow.circleAddressProof)
    || (Array.isArray(myRow?.circleAddresses) && myRow.circleAddresses.includes(mine.circleAddress));

  // ⚠ Our own row is NOT evidence that anyone else heard us.
  //
  // It used to be treated as exactly that: `announceOwnCircleAddress` recorded our row locally whenever
  // the fan reported no errors, and this check then read that row back and stayed silent forever. The
  // three-party run (2026-08-02) measured the consequence — a joiner's announcement was refused by every
  // recipient, the joiner recorded success anyway, and never announced again. The circle only worked
  // because the ADMIN teaches both sides separately; the joiner's own announcement contributed nothing.
  //
  // So: announce ONCE PER BOOT per circle regardless of the row, and let the row suppress only the
  // repeats within a boot. Announcing is idempotent (deny-by-default verification, patched in place) and
  // costs one small fan; a silent-forever failure costs a member nobody can address. Anything stronger
  // needs a RECEIPT for the announcement, which does not exist — and inventing an optimistic stand-in
  // for one is the bug this replaces.
  if (rowIsCurrent && announcedThisBoot.has(`${circleId}\u0000${mine.memberWebid}`)) {
    return { announced: false, reason: 'unchanged' };
  }
  announcedThisBoot.add(`${circleId}\u0000${mine.memberWebid}`);
  return announceOwnCircleAddress({ agent, circleId, logger });
}

/**
 * ADMIN, right after a successful join: close the addressing loop in BOTH directions.
 *
 * This is the half that a member cannot do for themselves. A fresh joiner holds an address for the
 * admin and for nobody else, and the existing members hold none for the joiner — so neither side can
 * send the other an announcement. The admin can reach both, and (because announcements carry their
 * own proofs) can hand each side the other's without being trusted about either.
 *
 * Binds first: the admin has just written the joiner's proven address onto its own roster, but
 * nothing has bound it in the security layer yet, so a send to it would throw `No pubKey registered`
 * above the transport and hold. One read, both halves — see the module note.
 *
 * @param {object} a
 * @param {object} a.agent
 * @param {string} a.circleId
 * @param {string} a.newMemberWebid
 * @param {{warn?: Function, info?: Function}} [a.logger]
 * @returns {Promise<{toCircle: number, toNewMember: number, announced: number}>}
 */
export async function propagateCircleAddressesAfterJoin({
  agent, circleId, newMemberWebid, logger = console,
} = {}) {
  const out = { toCircle: 0, toNewMember: 0, announced: 0 };
  if (!agent || typeof agent.callSkill !== 'function' || !circleId || !newMemberWebid) return out;

  // The joiner's row is fresh; bind it (and refresh who may speak) before sending anything to it.
  try { await bindCircleAddressKeysFor({ agent, circleId }); }
  catch { /* best-effort — the fan below still tries */ }

  // THE NEWCOMER IS ALIVE: they just redeemed. (The redeem arrived from their PERSONA's own key, not from their per-circle
  // address, which has not answered anything yet: so this is a belief about that address, and a sound one at this
  // moment: the person is online and their device is binding it now.) Before this moment the circle's own fans (the join's membership
  // broadcast, the create statement re-told to a late recipient, a key event) went to their per-circle address while it
  // was not yet answering, each timed out, and the give-up counter wrote the address off after a few; this fan to them
  // was then refused outright ('peer-unreachable') and the newcomer never learned the other members' addresses. A
  // presence signal (the secure agent's own seam) clears that count for every address of theirs and re-sends what was
  // held for them. Bound above, so their per-circle address is one of those addresses.
  try { await agent.presenceSignal?.(newMemberWebid); }
  catch { /* best-effort — the fan below still tries */ }

  let members = [];
  try {
    const res = await agent.callSkill('pinboard', 'listGroupMembers', { groupId: circleId });
    members = Array.isArray(res?.members) ? res.members : [];
  } catch (err) {
    logger?.warn?.('[circle-address] roster read failed after join', err?.message ?? err);
    return out;
  }

  const newcomer = announcementsFromRoster({ members, circleId })
    .filter((x) => x.memberWebid === newMemberWebid);
  const others = announcementsFromRoster({ members, circleId, exceptWebid: newMemberWebid });
  out.announced = newcomer.length + others.length;

  // 0. My other devices learn the newcomer: the redemption recorded their proven address HERE only.
  if (newcomer.length) await carryToMyDevices({ agent, circleId, announcements: newcomer, logger });

  // 1. The circle learns the newcomer — over the ordinary circle fan, i.e. at each member's own
  //    per-circle address. Narrowed to the members who are NOT the newcomer: they are settled, so
  //    that path is known to work, and it keeps the announcement off the one address that is not
  //    ready yet (below).
  const settled = members
    .map((m) => (typeof m?.webid === 'string' ? m.webid : null))
    .filter((w) => w && w !== newMemberWebid && w !== selfWebidOf(agent, circleId));
  if (newcomer.length && settled.length) {
    try {
      const r = await agent.callSkill('pinboard', 'broadcastCircleAddresses', {
        groupId: circleId, announcements: newcomer, to: settled,
      });
      out.toCircle = Number(r?.sent) || 0;
    } catch (err) {
      logger?.warn?.('[circle-address] announcing the newcomer failed', err?.message ?? err);
    }
  }

  // 2. The newcomer learns the circle — over the circle fan as well, narrowed to them.
  //
  //    Until 2026-09-19 this went DIRECT to their global address ("the channel that demonstrably works":
  //    the redeem response had just reached them there), and the fan was avoided because their per-circle
  //    address might not be registered yet. Two things changed under it. The relay HOLDS a send to an
  //    address nobody has registered and delivers it when they do (measured in the feedback walk), so the
  //    fan is not a race. And since 2026-09-16 a circle-scoped envelope must be signed by the sender's
  //    per-circle identity: the direct send left signed as the person, and every joiner refused it —
  //    "a member's canonical identity where they sign per-circle" — then learned the circle from the
  //    admin's own per-circle announce that followed. The fan signs as this circle, hold-forwards to the
  //    newcomer's per-circle address, and is the one envelope shape the receiver verifies.
  if (others.length) {
    try {
      const r = await agent.callSkill('pinboard', 'broadcastCircleAddresses', {
        groupId: circleId, announcements: others, to: [newMemberWebid],
      });
      out.toNewMember = Number(r?.sent) || 0;
    } catch (err) {
      logger?.warn?.('[circle-address] telling the newcomer about the circle failed', err?.message ?? err);
    }
  }
  return out;
}

/**
 * Hand proven announcements to the person's other devices, by the one sibling carry. `from`: the address they arrived
 * from, so what a sibling carried here goes no further. Best-effort: a device that cannot be reached gets it held, or
 * learns it at the next announce.
 */
async function carryToMyDevices({ agent, circleId, announcements, from = null, logger = console } = {}) {
  if (typeof agent?.siblingCarry?.carry !== 'function' || !announcements?.length) return null;
  try {
    return await agent.siblingCarry.carry({ subtype: CIRCLE_ADDRESS_ANNOUNCE_KIND, circleId, announcements }, { from });
  } catch (err) {
    logger?.warn?.(`[circle-address] could not hand ${announcements.length} address(es) for ${circleId} to my other devices: ${err?.message ?? err}`);
    return null;
  }
}

/** Envelope guard — same shape as the other per-circle broadcasts. */
export function isValidCircleAddressAnnounceEnvelope(p) {
  return !!(
    p
    && typeof p === 'object'
    && p.subtype === CIRCLE_ADDRESS_ANNOUNCE_KIND
    && typeof p.circleId === 'string' && p.circleId
    && Array.isArray(p.announcements) && p.announcements.length > 0
  );
}

/**
 * RECEIVE: record every announcement whose proof holds, then refresh the address binding AND the
 * authorize snapshot together — from the one read `bindCircleAddressKeysFor` performs.
 *
 * The refresh is not optional and not deferrable. Recording an address without it leaves a member
 * this device can now send to but whose envelopes it will refuse as a stranger's
 * (`SENDER_NOT_AUTHORIZED`) — working, then failing, which is the worst shape a fix can take.
 *
 * @param {object} a
 * @param {object} a.agent
 * @param {{warn?: Function, info?: Function}} [a.logger]
 * @param {(code: string) => void} [a.onRefused]  the refusal log (a sender not on the circle's roster here)
 * @param {(circleId: string) => any} [a.onRecorded]  told once per envelope that recorded any, also by the second look
 * @returns {(fromPeerAddr: string, payload: object) => Promise<{recorded: number, unproven: number, refused?: true}>}
 *   `refused: true` (the receive record's verdict) when a PROVEN announcement could not be recorded yet — its member
 *   not on this device's roster yet, or the person key that vouches for it not folded here — so the copy that comes again after the fold is handed on, not dropped.
 */
export function makeCircleAddressAnnouncePeerHandler({ agent, logger = console, grantSealedAudience = null, onRefused = null, onRecorded = null } = {}) {
  const take = async function onCircleAddressAnnounce(fromPeerAddr, payload, { again = false } = {}) {
    if (!isValidCircleAddressAnnounceEnvelope(payload)) {
      logger?.warn?.('[circle-address] dropping malformed announcement envelope');
      return { recorded: 0, unproven: 0 };
    }
    const circleId = payload.circleId;
    const proven = verifyCircleAddressAnnouncements(payload.announcements, circleId);
    const unproven = payload.announcements.length - proven.length;
    if (unproven > 0) {
      // Deny-by-default is silent to the sender by design, but never silent to us: an unprovable
      // announcement is either a bug in a peer or someone trying something.
      logger?.warn?.(`[circle-address] refused ${unproven} unproven announcement(s) for ${circleId}`);
    }
    // NOBODY JOINS BY AN ANNOUNCEMENT: only a folded join makes a member (pinboard `deriveRoster`). An address for someone
    // who is not one here is KEPT, so they are reachable the moment their join folds, but it puts them on no roster and
    // asks no key for them; it is answered `refused` (not taken yet), so the copy that comes again after the fold does.
    // It is kept only from a sender who is a member (the admin relaying a newcomer after the join) or from one of my own
    // devices (carrying what it learned); from anyone else nothing is written.
    // WHO MAY GIVE A MEMBER A NEW ADDRESS: the address proof is signed by the address's own key, which anyone can mint
    // naming any member. An address already on the member's row goes on as before; a NEW one is kept only when the
    // member's CURRENT person key vouched for it (`memberProof`, verified against the person key on the row here, at its
    // version): the key a revoke rotates, which a lost device stops holding. A proof at a LATER version than the row's is
    // one this device has not folded yet: not now, and the copy that comes again after the fold is taken. A relay passes
    // the field on unchanged, so the carrier is never what is trusted.
    const ask = async (fn, ...a) => { try { return typeof fn === 'function' && (await fn(...a)) === true; } catch { return false; } };
    let senderMayRelay = null;   // asked once, only when needed
    let early = 0;               // kept for someone whose join has not folded here
    let rows = null;                 // this circle's roster here, read only when needed
    // Read again for a member the last read does not show: membership is asked live, so a join that folded since (a
    // newcomer's lanes land while the admin's list of everyone is being read) is a member with no row in the older copy,
    // and their address, told once, was set aside for good: neither could reach the other in this circle.
    const rowOf = async (webid) => {
      const shown = () => rows?.find((r) => r?.webid === webid) ?? null;
      if (!shown()) {
        try { rows = (await agent?.callSkill?.('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? []; } catch { rows = []; }
      }
      return shown();
    };
    const addressesOf = (row) => (row ? [row.circleAddress, ...(Array.isArray(row.circleAddresses) ? row.circleAddresses.map((x) => (typeof x === 'string' ? x : x?.address)) : [])].filter(Boolean) : []);
    const admitted = [];
    let newWithoutMember = 0;
    let belowFloor = 0;   // vouched below the person-key version a retirement of the member named: refused for good
    let notYet = 0;   // vouched by a person key this device has not folded
    // ONCE MORE, THROUGH THE SAME DOOR, what came before its member's join or key had folded here: the two travel apart
    // and the join is mostly seconds behind. Nothing unchecked is kept for it: an address told early stands on the row
    // without the member's word, and only a word checked here lets this device hand the address on to somebody else.
    const tooEarly = [];
    for (const one of proven) {
      if (await ask(agent?.isMemberOf, circleId, one.memberWebid)) {
        let row = await rowOf(one.memberWebid);
        const ahead = () => Number.isInteger(row?.personKey?.version) && (memberProofVersion(one.memberProof) ?? 0) > row.personKey.version;
        // no person key on the row at all: the member's join is not folded here yet (a newcomer knows the admin who let them
        // in from the join reply alone). A word that names a version cannot be checked yet, which is not a wrong word.
        const keyNotHere = () => !row?.personKey && (memberProofVersion(one.memberProof) ?? 0) > 0;
        // vouched at a version not folded here: the statement that made it current rides along; this device's own lane
        // checks it (the root reveal against the row's commitment) and folds it, and the proof is checked once more
        // …also where the row shows NO person key: a re-key's withdrawal says the old address holds up to this very statement,
        // so a member who missed it finds no cut, and lets go of all that address signed, the join with its key too. The
        // address is gone with it, so nobody is left to ask: this copy is the way back, and the lane checks it the same.
        // …and only THAT statement: the announced member's person key at the proof's version. Anything else riding here
        // (another kind, another member, another version) is left unread: this door is no way into the lane.
        const st = one.personKeyStatement?.body;
        const carriesItsKey = st?.kind === PERSON_KEY_KIND && st.subject === one.memberWebid
          && st.payload?.version === memberProofVersion(one.memberProof);
        if (!verifyMemberProof(one, row?.personKey ?? null) && (ahead() || (row && keyNotHere())) && carriesItsKey && typeof agent?.membershipRail?.ingest === 'function') {
          try {
            const r = await agent.membershipRail.ingest(circleId, one.personKeyStatement);
            if (r?.ok && !r.existed) agent.membershipChanged?.(circleId);   // also when the address itself is not taken below
          } catch { /* the lane refused it: not yet, as before */ }
          rows = null;
          row = await rowOf(one.memberWebid);
        }
        // A RETIREMENT OF THE MEMBER NAMED A VERSION ABOVE THIS WORD'S (`personKeyFloor`, deriveRoster.js): every device of the
        // person held that older key, a lost one too, so no such word counts, however well it verifies under the key the row
        // still shows (its rotation has not folded here). Refused for good: no later fold makes it count.
        if (Number.isInteger(row?.personKeyFloor) && (memberProofVersion(one.memberProof) ?? 0) < row.personKeyFloor) { belowFloor += 1; continue; }
        // the member's word is kept with the address only when it verified HERE: a re-tell of a known address carries
        // whatever proof the teller holds, and an unchecked one must not replace the word the row keeps (part 3)
        if (verifyMemberProof(one, row?.personKey ?? null)) admitted.push({ ...one, wordChecked: true });
        else if (addressesOf(row).includes(one.circleAddress)) admitted.push(one);
        // FROM THE MEMBER THEMSELF, one version ahead: a re-key said before the member's own lane held the statement, and
        // nothing says it again. The row holds it until that key folds: kept with its word and never as the primary, the
        // roster shows an address only on a word at the member's current version (deriveRoster), so it appears when the
        // statement folds and never before; dropped with the member. Only the next version and only from an address the
        // row already gives the member, so nobody else can fill a member's row with words this device cannot check.
        else if (ahead() && memberProofVersion(one.memberProof) === row.personKey.version + 1 && addressesOf(row).includes(fromPeerAddr)) {
          admitted.push({ ...one, primary: false, wordWaits: true });
        }
        else if (ahead() || keyNotHere()) { notYet += 1; tooEarly.push(one); }
        else newWithoutMember += 1;
        continue;
      }
      senderMayRelay ??= (await ask(agent?.isMemberOf, circleId, fromPeerAddr)) || (await ask(agent?.isOwnDevice, fromPeerAddr));
      if (senderMayRelay) { admitted.push({ ...one, notYetMember: true }); early += 1; tooEarly.push(one); }
    }
    if (tooEarly.length && !again) {
      const t = setTimeout(() => { take(fromPeerAddr, { ...payload, announcements: tooEarly }, { again: true }).catch(() => { /* the next ask brings it */ }); }, EARLY_ADDRESS_RETRY_MS);
      t?.unref?.();
    }
    if (newWithoutMember > 0) {
      logger?.warn?.(`[circle-address] refused ${newWithoutMember} new address(es) for ${circleId}: not vouched by the member's current person key`);
      try { onRefused?.('not-the-member'); } catch { /* the log never breaks a receive */ }
    }
    if (belowFloor > 0) {
      logger?.warn?.(`[circle-address] refused ${belowFloor} address(es) for ${circleId}: vouched below the person-key version the member's own retirement named`);
      try { onRefused?.('below-retired-key-version'); } catch { /* the log never breaks a receive */ }
    }
    if (notYet > 0) logger?.info?.(`[circle-address] ${notYet} new address(es) for ${circleId} vouched by a person key not folded here yet: taken when it comes again`);
    const notAdmitted = proven.length - admitted.length - newWithoutMember - notYet - belowFloor;
    if (newWithoutMember + belowFloor > 0 && admitted.length === 0 && notAdmitted === 0 && notYet === 0) return { recorded: 0, unproven };
    if (notAdmitted > 0) {
      logger?.warn?.(`[circle-address] refused ${notAdmitted} announcement(s) for ${circleId}: a member not on its roster here, from a sender who may not introduce one`);
      try { onRefused?.('not-a-member'); } catch { /* the log never breaks a receive */ }
      if (admitted.length === 0) return { recorded: 0, unproven, refused: true };
    }
    proven.length = 0; proven.push(...admitted);
    let recorded = 0;
    const changed = [];   // recorded AND new or changed here: what the person's other devices may not hold yet
    for (const one of proven) {
      try {
        const r = await agent?.callSkill?.('pinboard', 'recordCircleAddressAnnouncement', {
          groupId:            circleId,
          memberWebid:        one.memberWebid,
          circleAddress:      one.circleAddress,
          circleAddressProof: one.circleAddressProof,
          // the member's choice of primary rides the announcement (sync-policy §12)
          ...(one.primary ? { primary: true } : {}),
          ...((one.wordChecked || one.wordWaits) ? { memberProof: one.memberProof } : {}),
          // somebody not on the roster here: kept apart from any row of a join they made before (circleAddress.js)
          ...(one.notYetMember ? { notOnRoster: true } : {}),
          // The member's release rides along, completing the roster projection (a released name
          // reaches this device). Absent on a release-less announcement — carried only when present.
          ...(one.personaProperties ? { personaProperties: one.personaProperties } : {}),
        });
        if (r?.ok) {
          recorded += 1;
          if (r.unchanged !== true) changed.push(one);
        }
      } catch (err) {
        logger?.warn?.('[circle-address] recording an announcement failed', err?.message ?? err);
      }
    }
    // ONE refresh for the whole batch, and only when something actually changed: it re-reads the
    // roster and rewrites both the sealing bindings and the authorize snapshot.
    if (recorded > 0) {
      try { await bindCircleAddressKeysFor({ agent, circleId }); }
      catch (err) {
        logger?.warn?.(
          `[circle-address] recorded ${recorded} address(es) for ${circleId} but could not refresh the `
          + `binding — those members may be unreachable until the next circle open: ${err?.message ?? err}`,
        );
      }
      try { Promise.resolve(onRecorded?.(circleId)).catch(() => {}); } catch { /* a listener never breaks a receive */ }
      // SEALED-CIRCLE AUDIENCE (the custody arc): a freshly proven device address joins the
      // group key's readers on the device that holds this circle's producer. REQUIRED under
      // delegation custody — an enrolled device cannot derive the member sealing key, so without
      // this grant a sealed circle's second device reads nothing. Best-effort per address: an
      // unsealed circle (or a producer living elsewhere) no-ops. Only an address the roster SHOWS as theirs now: one
      // kept as waiting is granted by the key owner's round when the person key that vouches for it folds.
      if (typeof grantSealedAudience === 'function') {
        rows = null;
        for (const one of proven) {
          if (one.notYetMember || !addressesOf(await rowOf(one.memberWebid)).includes(one.circleAddress)) continue;
          try { await grantSealedAudience(circleId, one.circleAddress, one.memberWebid ?? null); }
          catch (err) { logger?.warn?.('[circle-address] sealed-audience grant failed', err?.message ?? err); }
        }
      }
      // A DEVICE OF MINE just appeared in this circle. Handing it what this device knows (the bindings, the own-devices
      // rows) happens where its RECORD is learned (the device map), at its device address — not here, at a circle address.
      const me = agent?.identity?.chat?.pubKey ?? null;
      const ownHere = (() => { try { return agent?.circleAddressFor?.(circleId) ?? null; } catch { return null; } })();
      // …and INTRODUCE it to the circle. A fresh device's own announcement cannot reach the other
      // members: they authorize a circle-scoped envelope by the key that signed it, and its key is on
      // nobody's roster yet — the announce that would put it there is refused as a stranger's. Its
      // sibling is on every roster, so the sibling fans the announcement on; the proof inside it is
      // the new device's own, re-verified by every receiver. Until 2026-09-14 no one did this, and a
      // second device was a member of its circles toward its sibling only: nobody else ever fanned to
      // it. Same shape as the admin introducing a joiner; no loop, because the receivers are not the
      // person (and the device itself skips its own address above).
      let introduced = 0;
      for (const one of proven) {
        if (!me || one.memberWebid !== me || one.circleAddress === ownHere) continue;
        try {
          const r = await agent?.callSkill?.('pinboard', 'broadcastCircleAddresses', { groupId: circleId, announcements: [one] });
          if (r && !r.error) introduced += 1;
        } catch (err) { logger?.warn?.('[circle-address] could not introduce a new device of mine to the circle', err?.message ?? err); }
      }
      if (introduced > 0) logger?.info?.(`[circle-address] introduced ${introduced} new device(s) of mine to ${circleId}`);
      // …and my other devices learn what changed here (never what a sibling carried here: `from` stops it)
      if (changed.length) await carryToMyDevices({ agent, circleId, announcements: changed, from: fromPeerAddr, logger });
    }
    return { recorded, unproven, ...(recorded < proven.length || notAdmitted > 0 || notYet > 0 || early > 0 ? { refused: true } : {}) };
  };
  return (fromPeerAddr, payload) => take(fromPeerAddr, payload);
}
