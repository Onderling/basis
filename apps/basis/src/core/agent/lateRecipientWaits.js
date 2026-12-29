/**
 * WHO A STATEMENT OR A CHAT LINE STILL WAITS FOR, and telling them again. A fan reaches the members whose address this
 * device holds at that moment. This remembers the others (membershipLateRecipient.js holds the memory), tells them when
 * their address lands, says on the log whom a chat line waits for, and tells a departure again for the members whose copy
 * was lost. The agent hands in what it composes later as functions, and points its own refs at what comes back.
 */
import { makeLateRecipientRetell } from '../../v2/membershipLateRecipient.js';
import { awaitingChatRecipients, ON_ITS_WAY, CHAT_STATEMENT_BROADCAST } from '../../v2/chatRail.js';
import { classifyFanOut, fanOutReason } from '@onderling/kring-host/circleBroadcast';
import { ITEMS_BROADCAST } from '../../v2/itemsRail.js';
import { isReportStatementKind, reportRetellTo } from '../../v2/reportLane.js';
import { itemFanEntry } from '../../v2/itemDelivery.js';

const CHAT_FAN = 'broadcastCircleChatStatement';
const REPORT_FAN = 'broadcastCircleReport';
/** The content and governance lanes' fans, by the kind of copy each sends: what is remembered for a member it did not reach. */
const CONTENT_FANS = Object.freeze({
  [CHAT_STATEMENT_BROADCAST]: CHAT_FAN, [ITEMS_BROADCAST]: 'broadcastCircleItems',
  'circle-governance-broadcast': 'broadcastCircleGovernance', 'circle-report-broadcast': REPORT_FAN,
});
const REFUSED = (out) => (out?.outcomes ?? []).filter((o) => o?.outcome === 'peer-unreachable' && o.addr);

/**
 * @param {object} a
 * @param {object} a.deviceLog                     this device's event log
 * @param {number} [a.windowMs]                    how long a statement is remembered; absent: the parameter's
 * @param {Function} a.callSkill                   the waist
 * @param {(circleId: string) => string|null} a.circleAddressFor  the address this device presents there
 * @param {(circleId: string) => string|null} a.circleSelfRef     who this device is in that circle
 * @param {() => string} a.myKey                   this device's own key
 * @param {(circleId: string) => Array<object>} [a.governanceStatements]  the circle's governance statements held here (who filed a report)
 * @param {() => boolean} a.canTell                whether this device can say a membership statement yet
 */
export function createLateRecipientWaits({ deviceLog, windowMs, callSkill, circleAddressFor, circleSelfRef, myKey, canTell, governanceStatements = () => [] }) {
  // A LINE THAT WAITS FOR A MEMBER WITHOUT AN ADDRESS: msgId → { refs: the member refs it still waits for, of }, the RAM mirror
  // of the log's `on-its-way` entries (awaitingChatRecipients)
  const waitingByMsg = new Map();
  // A DEPARTURE IS TOLD ONCE BY THE ONE WHO LEAVES — and a copy to one member can be lost (a hold that never meets
  // the recipient's presence, a send into a reconnect): that member then keeps the departed on their roster, and keeps
  // fanning to them, for good (L128, seen on CI). So an ADMIN who lands someone else's leave or evict tells the circle
  // again: the same signed statement, the same message id (every rail dedupes it), the fold untouched. Once per
  // statement — on its first landing here — and only by admins, so a circle hears it at most once more per admin.
  // One case the admins cannot cover: the LAST admin leaving. The fold then appoints a caretaker, but only where the
  // leave landed — a caretaker whose copy was lost never learns it is admin, and the members who landed it are not
  // admins. So ANY member who lands a departure that EMPTIED the admin set (every admin before it is gone after) tells
  // it again too: a local, exact condition, for a rare event, bounded by the circle's size and deduped by the id.
  function isDeparture(statement) {
    const kind = statement?.body?.kind;
    const author = statement?.body?.payload?.authorRef ?? null;
    return (kind === 'leave' || kind === 'evict') && Boolean(author) && author !== myKey();
  }
  async function adminsOf(circleId) {
    const rows = (await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? [];
    return rows.filter((m) => m?.role === 'admin' && m?.webid).map((m) => m.webid);
  }
  // A STATEMENT THIS DEVICE FANNED REACHES A MEMBER WHOSE ADDRESS LANDED LATER (membershipLateRecipient.js): the fan
  // records whom each statement reached; a landed statement that grows the roster tells the remembered ones again.
  const lateRecipients = makeLateRecipientRetell({
    // the window is the param's; a walk may shorten it to see the "not reachable yet" line without waiting minutes
    ...(Number.isFinite(windowMs) ? { windowMs } : {}),
    // a line whose recipient still waits for an address is kept while the log says so, not for a window
    retellOf: (payload) => {
      const op = CONTENT_FANS[payload?.subtype];
      if (op === CHAT_FAN && typeof payload.msgId === 'string' && !notGone.has(payload.msgId)) notGone.set(payload.msgId, new Set());
      return op ? retellBy(op, { event: payload.event, msgId: payload.msgId }) : null;
    },
    rowsOf: rosterRowsOf, keep: (_circleId, msgId) => (waitingByMsg.get(msgId)?.refs?.size ?? 0) > 0,
    retell: (circleId, statement, { only = null } = {}) => callSkill('pinboard', 'broadcastCircleMembership', {
      groupId: circleId, event: statement, msgId: `mem:${statement.body.hash}`, ts: Date.now(), ...(only ? { only } : {}),
    }).then((r) => { console.info(`[membership-fan] ${statement.body.kind} ${String(statement.body.hash).slice(0, 8)} in ${String(circleId).slice(0, 8)}: retold to a member who arrived after the fan — sent ${r?.sent ?? 0}/${r?.attempted ?? 0}`);
      lateRecipients.notReached(circleId, statement, REFUSED(r)); return r; }),   // refused again: wait again
  });
  // the current members' circle addresses on this device's roster (never this device's own)
  async function rosterRowsOf(circleId) {
    return (await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }).catch(() => null))?.members ?? [];
  }
  function addressesOfRow(m, circleId = null) {
    const mine = circleId ? circleAddressFor(circleId) : null;
    return (Array.isArray(m?.circleAddresses) ? m.circleAddresses : [m?.circleAddress]).filter((x) => x && x !== mine);
  }
  async function rosterAddressesOf(circleId) {
    const mine = circleAddressFor(circleId);
    return (await rosterRowsOf(circleId)).flatMap((m) => addressesOfRow(m)).filter((x) => x !== mine);
  }
  function tellLateRecipients(circleId) {
    if (!circleId) return;
    const waitsHere = [...waitingByMsg.values()].some((w) => w.circleId === circleId);
    if (!lateRecipients.holds(circleId) && !waitsHere) return;
    rosterRowsOf(circleId).then((rows) => {
      if (waitsHere) dropDepartedFromWaits(circleId, rows);
      const byAddress = new Map();
      for (const m of rows) for (const a of addressesOfRow(m, circleId)) if (m?.webid) byAddress.set(a, m.webid);
      return lateRecipients.rosterAddresses(circleId, [...byAddress.keys()], { webidsOf: (fresh) => fresh.map((a) => byAddress.get(a)) });
    })
      .catch(() => { /* best-effort: the catch-up remains */ });
  }
  // THE CONTENT LANES TOO: with the address-fallback setting off, a member whose circle address this device does not
  // hold yet is reached nowhere — not held — so an item or a chat line fanned in that moment never reached them (the
  // household bot writing in a circle it had just joined). Each is remembered like a membership statement and told
  // again, by its own lane's broadcast as the circle, when that member's address lands; never at the global key.
  // The governance lane as well: a vote that never came leaves a removal it decides undone on that member's device.
  const retellBy = (op, args) => async (cid, st, { only = null } = {}) => {
    if (!isReportStatementKind(st?.body?.kind)) return callSkill('pinboard', op, { ...args, groupId: cid, event: st, ts: Date.now(), ...(only ? { only } : {}) });
    // a REPORT is told again to its readers alone, worked out now; a re-tell that names nobody is never the whole circle
    const to = await reportRetellTo(st, { circleId: cid, only, statements: governanceStatements(cid) }, { callSkill });
    return to.length ? callSkill('pinboard', REPORT_FAN, { groupId: cid, event: st, msgId: args.msgId, ts: Date.now(), to }) : null;
  };
  const isContentFan = (op, args) => Object.values(CONTENT_FANS).includes(op) && typeof args?.groupId === 'string' && Boolean(args?.event?.body?.hash);
  /** Before a content fan goes (every shell's send passes here): remembered against the addresses known now. */
  const contentFanStarts = async (op, args) => {
    if (!isContentFan(op, args)) return;
    try {
      const meta = op === CHAT_FAN && typeof args.msgId === 'string' ? { msgId: args.msgId } : null;
      lateRecipients.fanned(args.groupId, args.event, await rosterAddressesOf(args.groupId), retellBy(op, args), meta);
    } catch { /* remembering is best-effort: the member's own catch-up remains */ }
  };
  /** After it: a copy REFUSED to an address this device had given up on is told again when the address shows life, to that
   *  member alone; a chat line that left members without an address, or a re-tell that reached them, is said on the log;
   *  and so is whether an item's fan left this device. */
  const contentFanEnded = (op, args, out) => {
    try {
      if (isContentFan(op, args)) lateRecipients.notReached(args.groupId, args.event, REFUSED(out), retellBy(op, args));
      // an ITEM's fan says on the log whether it left this device: the line under the item follows it (itemDelivery.js)
      const item = itemFanEntry(op, args, out);
      if (item) deviceLog?.appendSilentEntry?.({ circleId: args.groupId, kind: 'delivery-state', payload: item });
      if (op === CHAT_FAN && typeof args?.groupId === 'string' && typeof args?.msgId === 'string') {
        chatFanEnded(args.groupId, args.msgId, out);
        sayRetold(args, out);
      }
    } catch { /* the fan itself stands */ }
  };
  /**
   * A LINE WHOSE COPY WAS REFUSED, AND IS TOLD AGAIN: once it is refused to nobody and failed for nobody, the log says
   * what that fan came to, in the words a retry's own fan has (`classifyFanOut`), and the bubble follows the log
   * (`rehydrateDeliveryState`). Nothing is said while a member is still without it, and never that it arrived.
   */
  const notGone = new Map();   // msgId → the members whose copy failed for a reason no refusal remembers (lines that failed only)
  const sayRetold = ({ groupId, event, msgId, only = null }, out) => {
    const failed = (out?.outcomes ?? []).filter((o) => o?.webid && o.outcome !== 'written' && !String(o.outcome ?? '').startsWith('held'));
    const before = notGone.get(msgId);
    if (!before) { if (out?.error || failed.length) notGone.set(msgId, new Set(out?.error ? ['*'] : failed.filter((o) => o.outcome !== 'peer-unreachable').map((o) => o.webid))); return; }
    if (out?.error) return;
    // a fan of the whole circle starts over; one to some members answers for them alone
    const left = only ? before : new Set();
    for (const o of out?.outcomes ?? []) left.delete(o?.webid);
    for (const o of failed) if (o.outcome !== 'peer-unreachable') left.add(o.webid);
    notGone.set(msgId, left);
    if (failed.length || left.size || lateRecipients.stillRefused(groupId, event)) return;
    notGone.delete(msgId);
    const reason = fanOutReason(out);
    deviceLog?.appendSilentEntry?.({ circleId: groupId, kind: 'delivery-state', payload: { msgId, retold: true, state: classifyFanOut(out), ...(reason ? { reason } : {}) } });
  };
  // A LINE SOME MEMBERS GOT WHILE OTHERS HAD NO ADDRESS YET: the fan says, on the log, whom the line
  // still waits for — a silent `delivery-state` entry per change, never a store. The re-tell (a fan of the whole
  // circle again, deduped by every receiver) writes the next one; an empty `waiting` ends it. One receipt from
  // someone else ends nothing here. A restart reads it back (`seedWaiting`), so the late member is not lost with
  // the process.
  const chatFanEnded = (circleId, msgId, out) => {
    const outcomes = Array.isArray(out?.outcomes) ? out.outcomes : null;
    if (!outcomes) return;
    // a re-tell goes to the late members ALONE (`only`), so its outcomes name only them: who still waits is the earlier
    // set, plus whom this fan found without an address, minus whom it now sent to; `of` is the first fan's
    const sentTo = new Set(outcomes.filter((o) => o?.webid && (o.outcome === 'written' || String(o.outcome ?? '').startsWith('held'))).map((o) => o.webid));
    const noAddress = outcomes.filter((o) => o?.outcome === 'no-address' && o?.webid).map((o) => o.webid);
    const prev = waitingByMsg.get(msgId) ?? null;
    if (!noAddress.length && !prev) return;
    const waiting = [...new Set([...(prev?.refs ?? []), ...noAddress])].filter((w) => !sentTo.has(w));
    if (prev && prev.refs.size === waiting.length && waiting.every((w) => prev.refs.has(w))) return;   // nothing changed: no new entry
    const of = prev?.of ?? outcomes.length;
    writeWait(circleId, msgId, waiting, of);
  };
  function writeWait(circleId, msgId, waiting, of) {
    deviceLog?.appendSilentEntry?.({ circleId, kind: 'delivery-state', payload: { msgId, state: ON_ITS_WAY, waiting, reached: Math.max(0, of - waiting.length), of } });
    if (waiting.length) { waitingByMsg.set(msgId, { circleId, refs: new Set(waiting), of }); lateRecipients.noAddress(circleId, waiting); }
    else waitingByMsg.delete(msgId);
  }
  // A MEMBER A LINE WAITS FOR WHO LEFT (or was removed) will never be reached: off the wait, so the bubble stops saying
  // the rest follows. Read against the roster the tell reads anyway.
  function dropDepartedFromWaits(circleId, rows) {
    const onRoster = new Set(rows.map((m) => m?.webid).filter(Boolean));
    for (const [msgId, w] of [...waitingByMsg]) {
      if (w.circleId !== circleId) continue;
      const still = [...w.refs].filter((r) => onRoster.has(r));
      if (still.length !== w.refs.size) writeWait(circleId, msgId, still, w.of);
    }
  }
  const seedWaiting = (circleId) => {
    const owed = awaitingChatRecipients({ eventLog: deviceLog, circleId, myRef: circleSelfRef(circleId) });
    for (const o of owed) {
      waitingByMsg.set(o.msgId, { circleId, refs: new Set(o.waiting), of: o.of });
      // remembered as reached by NOBODY, without a roster read here: the next tell (any roster change, an address
      // landing) finds every address new and tells the line to the circle once — every receiver dedupes it — and
      // that fan writes who still waits
      // …and the re-tell goes to the members this line still WAITS for, never to the others whose address is merely new
      // to this fresh memory (they hold it already): one whole-circle fan per waiting line at a start would be the burst
      // the narrowing removed
      lateRecipients.fanned(circleId, o.statement, [], async (cid, st, { only = null } = {}) => {
        const waits = waitingByMsg.get(o.msgId)?.refs ?? new Set();
        const to = (only ?? [...waits]).filter((w) => waits.has(w));
        if (!to.length) return { sent: 0, attempted: 0, outcomes: [] };
        return callSkill('pinboard', 'broadcastCircleChatStatement', { groupId: cid, event: st, msgId: o.msgId, ts: Date.now(), only: to });
      }, { msgId: o.msgId });
      lateRecipients.noAddress(circleId, o.waiting);
    }
  };
  // NOT REACHABLE YET (Frits, 2026-11-02): a current member the fan had no address for, still without one after the
  // re-tell window, is said on their row — and said once in this device's log (the box has no row to paint)
  const saidUnreachable = new Set();
  const unreachableMembers = async (circleId) => {
    const rows = (await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }).catch(() => null))?.members ?? [];
    const out = lateRecipients.unreachable(circleId, rows.map((m) => ({
      webid: m?.webid, addresses: (Array.isArray(m?.circleAddresses) ? m.circleAddresses : [m?.circleAddress]).filter(Boolean),
    })));
    for (const w of out) {
      const key = `${circleId}|${w}`;
      if (saidUnreachable.has(key)) continue;
      saidUnreachable.add(key);
      console.info(`[membership-fan] a member of ${String(circleId).slice(0, 8)} (…${String(w).slice(-6)}) has no address here yet — they get the circle's changes once they or another member are online`);
    }
    return out;
  };
  function retellDeparture(circleId, statement, adminsBefore = null) {
    if (!circleId || !isDeparture(statement) || !canTell()) return;
    const kind = statement.body.kind;
    (async () => {
      const rows = (await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? [];
      const amAdmin = rows.find((m) => m?.webid === myKey())?.role === 'admin';
      const present = new Set(rows.map((m) => m?.webid));
      const emptied = Array.isArray(adminsBefore) && adminsBefore.length > 0 && adminsBefore.every((a) => !present.has(a));
      if (!amAdmin && !emptied) return;
      const r = await callSkill('pinboard', 'broadcastCircleMembership', {
        groupId: circleId, event: statement, msgId: `mem:${statement.body.hash}`, ts: Date.now(),
      });
      console.info(`[membership-fan] retold a ${kind} in ${String(circleId).slice(0, 8)} ${amAdmin ? 'as its admin' : 'as the departure emptied its admins'}: sent ${r?.sent ?? 0}/${r?.attempted ?? 0}`);
    })().catch(() => { /* best-effort: the departed's own copy and catch-up remain */ });
  }
  /**
   * ONE PINBOARD OP WITH ITS FAN HOOKS: the start above, the op, the end above; held per circle while it runs, so a
   * forget of the circle (a household bot that left it) waits for it (`fansSettled`): the end writes the fan's row on the
   * log, and one written after the forget would keep a trace of the circle the forget let go of.
   */
  const inFlight = new Map();   // circleId → the spans running in it
  const fanSpan = async (op, args, run) => {
    const cid = typeof args?.groupId === 'string' ? args.groupId : null;
    const span = (async () => { await contentFanStarts(op, args); const out = await run(); contentFanEnded(op, args, out); return out; })();
    if (!cid) return span;
    const held = inFlight.get(cid) ?? new Set(); held.add(span); inFlight.set(cid, held);
    try { return await span; } finally { held.delete(span); if (!held.size && inFlight.get(cid) === held) inFlight.delete(cid); }
  };
  const fansSettled = async (circleId) => { await Promise.allSettled([...(inFlight.get(circleId) ?? [])]); };
  return { lateRecipients, isDeparture, adminsOf, retellDeparture, tellLateRecipients, rosterAddressesOf, contentFanStarts, contentFanEnded, fanSpan, fansSettled, seedWaiting, unreachableMembers };
}
