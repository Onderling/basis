/**
 * governanceCatchUp — pull-all catch-up for the governance lane (the reliable tier's second half).
 *
 * Live fan covers ONLINE members; this covers the device that was OFFLINE while the circle decided things:
 * on reconnect it asks a peer for the circle's governance statements and ingests them through the SAME rail
 * gate the live fan uses (signature + declared kind + key↔ref binding; idempotent by stable id). PULL-ALL,
 * no cursor: governance statements are causally chained (no meaningful wall-clock window), the set is small
 * (bounded by decision churn, not chat volume), and re-delivery is free — so completeness is cheap, and for
 * a deny-wins lane completeness is the point: a missed vote or resolve is a lingering divergence.
 *
 * Transport: one request/one batch over the existing peer router — no new channel, no negotiation (the
 * chat protocol's offer/mode machinery exists because chat is big and windowed; governance is neither).
 */
import { GOV_EVENT } from './governanceLog.js';
import { catchUpTargets, targetsByMember, askMembers } from './catchUpTargets.js';
import { sendOnOnlyChecked } from './sendOnOnlyChecked.js';
import { RECORD_STATEMENTS } from '@onderling/item-store';
import { ownAsk, askerOf, answerTo } from './ownAsk.js';
import { isAskBack } from './restoredCircleAskBack.js';

export const GOV_CATCHUP_REQUEST = 'circle-governance-catchup-request';
export const GOV_CATCHUP_BATCH   = 'circle-governance-catchup-batch';

/** Far above any real circle's decision count; a runaway/hostile batch is truncated, never trusted. */
const MAX_BATCH = 500;
/** One deferred re-ingest for batch statements refused at verify — long enough for the pull-burst's
 *  sibling batches (membership roles/addresses) to fold, short enough to matter within one connect. */
const RETRY_REFUSED_MS = 2000;

/**
 * @param {object} deps
 * @param {{ storedStatements: Function, ingest: Function }} deps.rail  the governance rail (makeGovernanceRail)
 * @param {(peerAddr: string, payload: object, opts?: object) => Promise<*>|*} deps.sendToPeer  opts carries `holdKey`
 * @param {(circleId: string) => void} [deps.onChange]   re-render an open panel after a batch lands
 *   A repeated batch runs it too, and the governance lane needs that: a settings change that came before its author's admin
 *   role is applied by the next answer, nothing else tries again.
 * @param {(circleId: string) => void} [deps.onNew]   once per batch that held something NEW here: what follows a change of
 *   who is a member (circleLanes `membershipLanded`), which reads the roster and is too dear for a repeated answer
 * @param {(fromPeerAddr: string, circleId: string) => Promise<boolean>|boolean} [deps.mayServe]
 *   whether to answer this peer's request: the composer says who may ask (circleLanes `serveMembersOnly`). Without it
 *   nobody is answered.
 * @param {(circleId: string) => Promise<string[]>} [deps.noAddressFor]  the members this device has no address for: an ask
 *   to a whole circle names them (missingAddresses.js, the membership lane only)
 * @param {(a: {circleId: string, to: string, names: string[], own: object|null}) => Promise<void>} [deps.tellAddresses]  answers
 *   those; `own`: the announcement the asker sent of itself
 * @param {(circleId: string, to: string) => string|null} [deps.answerAsFor]  the address an ask-back that arrived at `to` is
 *   answered as (circleLanes `serveMembersOnly`: `to`, unless this device retired it); null: the agent picks
 * @param {(circleId: string) => Promise<string[]>} [deps.ownDevicesIn]  this device's live siblings there, by device address:
 *   asked first (`catchUpTargets`)
 * @param {(circleId: string) => string|null} [deps.ownAddressFor]  this device's own address there: never asked
 */
export function makeGovernanceCatchUp({ rail, sendToPeer, onChange = null, mayServe = null, subtypes = null, extraStatementsFor = null, narrowServe = null, selfWebid = null, allowGlobal = null, onBatchFrom = null, answerEmpty = null, askerId = null, ownAnnouncementFor = null, noAddressFor = null, tellAddresses = null, onNew = null, answerAsFor = null, ownDevicesIn = null, ownAddressFor = null } = {}) {
  // Lane-parametrized: the governance pair by default; a second lane (membership) passes its own pair —
  // one mechanism, per-lane wire names. (Content lanes don't use this — they ride the windowed
  // `frontierReplay`; pull-all is for the small deny-wins lanes where completeness is the point.)
  const REQ = subtypes?.request ?? GOV_CATCHUP_REQUEST;
  const { isOwnAsk, askerField } = ownAsk(askerId);
  const BATCH = subtypes?.batch ?? GOV_CATCHUP_BATCH;
  if (!rail || typeof rail.storedStatements !== 'function' || typeof rail.ingest !== 'function') {
    throw new Error('governanceCatchUp: a governance rail (storedStatements + ingest) is required');
  }
  if (typeof sendToPeer !== 'function') throw new Error('governanceCatchUp: sendToPeer required');

  /** SERVE — a reconnecting peer asks for a circle's governance statements; reply with all of them.
   *  `extraStatementsFor` adds DURABLE-HEAD statements whose lane entries aged out (the items-lane
   *  relationship: the entry compacts, the head survives elsewhere and is still the ORIGINAL signed
   *  statement — the receiver's ingest gate verifies it exactly like a live one). Deduped by hash. */
  async function onRequest(fromPeerAddr, payload, { to = null } = {}) {
    if (!payload || payload.subtype !== REQ) return;
    const { circleId } = payload;
    if (typeof circleId !== 'string' || !circleId) return;
    // my OWN ask, come back to me (a restored device holds the person's old address again): never answered here
    if (isOwnAsk(payload)) return;
    try {
      // who may ask is the composer's to say (circleLanes `serveMembersOnly`); a lane nobody said it for serves nobody
      if (typeof mayServe !== 'function' || !(await mayServe(fromPeerAddr, circleId))) return;
      // beside the statements, and also when there are none to serve
      if (Array.isArray(payload.noAddressFor) && typeof tellAddresses === 'function') {
        Promise.resolve(tellAddresses({ circleId, to: fromPeerAddr, names: payload.noAddressFor, own: payload.announcement ?? null })).catch(() => { /* the next start asks again */ });
      }
      // the record statements first (`RECORD_STATEMENTS`: the settings history), so a busy lane never pushes one of them
      // past the batch: a joiner needs the whole chain to place a content statement's line, a head alone cannot
      const all = rail.storedStatements(circleId);
      const isRecord = (s) => RECORD_STATEMENTS.governance.includes(s?.body?.kind);
      const statements = [...all.filter(isRecord), ...all.filter((s) => !isRecord(s))].slice(0, MAX_BATCH);
      if (typeof extraStatementsFor === 'function') {
        const seen = new Set(statements.map((s) => s?.body?.hash).filter(Boolean));
        try {
          for (const s of (await extraStatementsFor(circleId)) ?? []) {
            if (s?.body?.hash && s?.sig && !seen.has(s.body.hash) && statements.length < MAX_BATCH) {
              seen.add(s.body.hash);
              statements.push(s);
            }
          }
        } catch { /* the durable-head read is best-effort */ }
      }
      // only what this device can still vouch for (checked here, now), then what this requester may hold of them
      // (the lane's own rule — the governance lane narrows its report kinds)
      const vouched = sendOnOnlyChecked(statements, circleId, rail);
      // said, not swallowed: a joiner that refuses a settings change because its decision never came needs this line
      // on the SERVING device to tell "withheld here" from "never held here" (a phone walk, 2026-11-27)
      if (vouched.length < statements.length && typeof console !== 'undefined') {
        const kept = new Set(vouched);
        const kinds = statements.filter((s) => !kept.has(s)).map((s) => s?.body?.kind ?? (s?.tombstone ? 'tombstone' : '?'));
        console.warn(`[${REQ}] ${circleId}: withheld ${kinds.length} of ${statements.length} statements this device cannot vouch for (${kinds.join(', ')})`);
      }
      const served = typeof narrowServe === 'function' ? await narrowServe(vouched, { fromPeerAddr, circleId }) : vouched;
      // nothing to serve — silence, not an empty batch; unless the asker needs to hear it (a restored device holds its
      // statements in this circle until a lane has answered: "I hold nothing here" is that answer — restoreHold.js)
      if (served.length === 0 && payload.answerEmpty !== true) return;
      // the answer names its question: it can be held a long time, and come when another one is out (ownAsk.js)
      // …and, when asked, my own announcement (only mine: the lane's own option says how to build it)
      let own = null;
      if (payload.withOwnAddress === true && typeof ownAnnouncementFor === 'function') { try { own = ownAnnouncementFor(circleId) ?? null; } catch { own = null; } }
      // AN ASK-BACK IS ANSWERED AS THE ADDRESS IT ARRIVED AT, and no other. The asker does not admit that address yet and
      // lets in only the answer that comes from it (restoredCircleAskBack.js `admits`). The address this member is
      // otherwise spoken to from (speakAsHeard.js) can be an older one, which the asker may have folded as retired: the
      // answer sent as that one was refused at its door, and it never learned the address it asked.
      // …unless this device RETIRED that address (the composer says which to answer as instead: the present one). Whoever
      // keeps a lost device of ours holds that key too; an answer signed by it would be a second voice of it.
      let as = isAskBack(payload) && typeof to === 'string' && to ? to : null;
      if (as && typeof answerAsFor === 'function') { try { as = answerAsFor(circleId, as) ?? null; } catch { as = null; } }
      const asAsked = as ? { sendAs: as, requireSendAs: true } : {};
      await sendToPeer(fromPeerAddr, { subtype: BATCH, circleId, statements: served, ...answerTo(payload), ...(own ? { announcement: own } : {}) }, { circleId, ...asAsked });
    } catch { /* serving is best-effort — the requester retries on its next reconnect */ }
  }

  /** RECEIVE — every statement passes the rail's full ingest gate; unverifiable ones drop, the rest land. */
  async function onBatch(_fromPeerAddr, payload, { to = null } = {}) {
    if (!payload || payload.subtype !== BATCH) return;
    const { circleId, statements } = payload;
    if (typeof circleId !== 'string' || !circleId || !Array.isArray(statements)) return;
    let landed = 0;
    let fresh = 0;   // of those, the ones that were not here yet
    const react = (took, added) => {
      for (const [n, fn] of [[took, onChange], [added, onNew]]) {
        if (n > 0 && typeof fn === 'function') { try { fn(circleId); } catch { /* what follows never breaks ingest */ } }
      }
    };
    const refused = [];
    for (const s of statements.slice(0, MAX_BATCH)) {
      try {
        const r = await rail.ingest(circleId, s);
        if (r?.ok && !r.existed) fresh += 1;
        if (r?.ok) landed += 1;
        else refused.push(s);
      } catch { /* one bad statement never blocks the rest */ }
    }
    // ONE deferred re-ingest for refusals (idempotent, so a retry is free): a statement can be
    // refused for a reason that is about to stop being true — a pull-burst's batches RACE each
    // other, and a statement whose binding needs facts another lane's batch is still folding
    // (roles, proven addresses) fails now and verifies moments later. Observed live on the relay
    // walk (2026-08-22): the key lane's batch lost its race against the membership fold and the
    // chain was silently dropped until the next boot. A forged statement stays refused — this
    // retries the VERIFY, it never weakens it.
    if (refused.length > 0) {
      setTimeout(async () => {
        let relanded = 0; let added = 0;
        for (const s of refused) {
          try {
            const r = await rail.ingest(circleId, s);
            if (r?.ok) { relanded += 1; if (!r.existed) added += 1; }
          } catch { /* still refused → next reconnect */ }
        }
        react(relanded, added);
      }, RETRY_REFUSED_MS);
    }
    react(landed, fresh);
    // a batch ARRIVED and was ingested, whatever it added: this device now holds what that source holds for the circle
    // (a new point waits for this before it signs — it may already have held all of it)
    if (typeof onBatchFrom === 'function') {
      try { onBatchFrom(circleId, _fromPeerAddr, to, askerOf(payload)); } catch { /* the listener never breaks ingest */ }
    }
    return { landed, refused: refused.length };
  }

  /** Ask one peer for one circle's governance statements. */
  // One held request per lane per circle (see frontierReplay): the newest supersedes, never stacks.
  // SPOKEN AS THIS CIRCLE'S IDENTITY (`circleId` in the send options): a request that left as the
  // canonical self was refused at every member — their sender gate admits a circle's traffic only from
  // a key on that circle's roster, and a member who has proved a per-circle address is refused by their
  // canonical key on purpose. Nine refusals per reconnect, silently, measured 2026-09-14: the pull-all
  // catch-ups between members had never served once. The reply below is scoped the same way.
  // `asker`: an ask of its own (a restored circle's ask-back), named in the answer, so that one answer can be told apart
  // `withOwnAddress`: the answer carries the answering member's own proven announcement (a restored circle's ask-back
  // learns the member and where they are in one answer: restoredCircleAskBack.js)
  // `wantsAnswer`: this ask is answered also when the member holds nothing to send (a rotation that waits for every member
  // asked to have answered: keyLaneAsk.js)
  const requestFrom = (peerAddr, circleId, { asker = null, withOwnAddress = false, missing = [], own = null, wantsAnswer = false } = {}) => {
    let needsAnswer = wantsAnswer === true;
    try { needsAnswer = needsAnswer || (typeof answerEmpty === 'function' && answerEmpty(circleId) === true); } catch { needsAnswer = wantsAnswer === true; }
    const named = typeof asker === 'string' && asker ? { asker } : (needsAnswer ? askerField() : {});
    return sendToPeer(peerAddr, { subtype: REQ, circleId, ...(needsAnswer ? { answerEmpty: true } : {}), ...named, ...(withOwnAddress === true ? { withOwnAddress: true } : {}), ...(missing.length ? { noAddressFor: missing, ...(own ? { announcement: own } : {}) } : {}) }, { holdKey: `${REQ}:${circleId}${named.asker ? `:${peerAddr}` : ''}`, circleId });
  };

  // this device's own address in a circle, never asked as a member's
  const ownAddressOf = (circleId) => { try { return typeof ownAddressFor === 'function' ? (ownAddressFor(circleId) ?? null) : null; } catch { return null; } };

  /**
   * The reconnect kick: request every circle's governance statements from that circle's reachable members
   * (same member source the chat catch-up uses — `listMyCircles` + the derived roster's per-circle addresses). Best-effort,
   * deduped per (peer, circle); a failed peer costs nothing — any ONE complete peer suffices (pull-all +
   * idempotent ingest converge regardless of who answers).
   */
  async function requestAll({ callSkill }) {
    let circles = [];
    try { circles = (await callSkill('pinboard', 'listMyCircles', {}))?.circles ?? []; } catch { return { requested: 0 }; }
    let requested = 0;
    for (const b of circles) {
      // `listMyCircles` answers with plain string ids. Reading `.groupId`/`.id` off a string yields
      // undefined, which the guard below then skips — so this walk used to request nothing at all,
      // for every lane, on both shells. Same branch `circleSecurityPriming` and `realAgent` use.
      const circleId = typeof b === 'string' ? b : (b?.groupId ?? b?.id);
      if (typeof circleId !== 'string' || !circleId) continue;
      requested += (await requestCircle(circleId, { callSkill })).requested;
    }
    return { requested };
  }

  /**
   * ONE circle's pull-all, from every member address this device's roster holds for it. The reconnect kick
   * above is this over every circle; a FRESH JOIN is this for the circle just joined — until 2026-09-16 a
   * joiner pulled nothing until its next boot, so the circle's `create` (and every statement older than its
   * own join: earlier joins, roles, evictions) never reached it, and the creator's row on the joiner had no
   * person key. Best-effort per peer; any one complete peer suffices (idempotent ingest).
   */
  // THIS PERSON'S OWN DEVICES FIRST, by device address, then each member's per-circle addresses (`catchUpTargets`, the one
  // target function of every lane).
  // `asker`, `wantsAnswer`: as `requestFrom`; `onTargets`: told the members asked, each with every address they are asked at
  async function requestCircle(circleId, { callSkill, asker = null, wantsAnswer = false, onTargets = null }) {
    const targets = await catchUpTargets({ callSkill, circleId, selfWebid, allowGlobal, ownDevices: ownDevicesIn, ownAddress: ownAddressOf(circleId) });
    const members = targetsByMember(targets);
    try { onTargets?.(members.map((m) => m.map((t) => t.addr))); } catch { /* the asker's own bookkeeping */ }
    let missing = [];
    try { missing = typeof noAddressFor === 'function' ? await noAddressFor(circleId) : []; } catch { missing = []; }
    // whoever answers tells the named ones where this device is, and they take it only with this member's own word
    let own = null;
    if (missing.length && typeof ownAnnouncementFor === 'function') { try { own = ownAnnouncementFor(circleId) ?? null; } catch { own = null; } }
    return { requested: await askMembers(members, (addr) => requestFrom(addr, circleId, { missing, own, asker, wantsAnswer })) };
  }

  return { onRequest, onBatch, requestFrom, requestAll, requestCircle, subtypes: { request: REQ, batch: BATCH } };
}

export { GOV_EVENT };
export default makeGovernanceCatchUp;
