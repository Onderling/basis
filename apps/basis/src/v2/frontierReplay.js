/**
 * frontierReplay — the generic, WINDOWED lane catch-up: "here are my heads, send me what I'm missing,
 * at most this much".
 *
 * The pull-all catch-up (governance/membership) is right for small deny-wins lanes where completeness is
 * the point. Content lanes (tasks now, chat next) are unbounded — pulling everything is exactly the
 * unnegotiated byte-dump the chat protocol grew its machinery to avoid. This module is the replacement
 * shape, built on what already exists:
 *
 *   - The FRONTIER is the id-set of statement HEAD HASHES — the same `frontier(bodies)` the rail already
 *     chains appends with (`parentHash` + `deps` make every statement reachable from the heads).
 *   - The receiver declares its own `limit` up front — that IS the size negotiation for ordinary rounds.
 *     One consent rung survives, THRESHOLD-GATED (the chat-lane sitting): above the provider's
 *     `offerThreshold` the provider sends a SIZE SIGNAL (an offer: count + approx bytes) instead of
 *     streaming, and serves only a request carrying an explicit `allowance`. The receiver auto-allows up
 *     to its `autoAllow` ceiling (system lanes never prompt anyone); above that the `onOffer` seam lets a
 *     chat surface ask the user the real question before the bytes move.
 *   - Replies are CHUNKED with the shared chunk discipline (`chunkItems` + the registered chunk-size
 *     param), each carrying `seq` and a `done`/`more` tail so the receiver can page.
 *
 * Serve algorithm: mark every statement reachable from the receiver's frontier (a walk over OUR stored
 * bodies through `parentHash`/`deps`), serve the rest oldest-first up to `limit`. A frontier hash this
 * device PRUNED (entries age out; the store row is the durable head) marks nothing — the receiver may be
 * re-sent statements it already has, and its idempotent ingest drops them. `statementsFor` lets a lane
 * extend the serve set (the items lane adds sign-only snapshots of live heads whose entries aged out).
 *
 * HOLES: beside its heads the receiver names what it lacks IN THE MIDDLE (`lacks`, laneHoles.js): the walk does not enter
 * a named hash, so it and what only it leads to are served. An older build ignores the field and answers as before.
 *
 * Paging: a batch tail with `more:true` makes the receiver re-request with its ADVANCED frontier — but
 * only when the previous round actually landed something new (the no-progress guard, so two peers that
 * have diverged beyond each other's windows never ping-pong).
 */
import { frontier, causalOrder } from '@onderling/core';
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';
import { chunkItems, DEFAULT_CHUNK_SIZE } from './chunking.js';
import { catchUpTargets, targetsByMember, askMembers } from './catchUpTargets.js';
import { sendOnOnlyChecked } from './sendOnOnlyChecked.js';
import { ownAsk, askerOf, answerTo } from './ownAsk.js';
import { holesIn, lacksOf } from './laneHoles.js';

/** The most statements one replay round serves. The window a long-offline device converges through —
 *  several rounds page through a bigger backlog. `param()` returns the default (200). */
/** One deferred re-ingest for statements refused at verify — the governance catch-up's number, for the
 *  same race (a sibling's proven address folding a moment after the statement that needs it). */
const RETRY_REFUSED_MS = 2000;
const REPLAY_WINDOW_LIMIT = param({ key: 'replay.windowLimit', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 200 });
/** Above this many missing statements the PROVIDER answers with a size signal (an OFFER) instead of
 *  streaming, and serves only after the receiver re-requests with an explicit allowance. */
const REPLAY_OFFER_THRESHOLD = param({ key: 'replay.offerThreshold', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 200 });
/** Up to this many offered statements the RECEIVER allows automatically (system lanes never prompt);
 *  above it the offer is handed to the lane's `onOffer` seam — chat surfaces the real question there. */
const REPLAY_AUTO_ALLOW = param({ key: 'replay.autoAllow', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 200 });
// A content lane's catch-up asks this many members per circle at a start (own devices first, the rest at random), and
// waits this long for an answer before it asks the next few (the start burst, 2026-11-20).
export const CATCHUP_ASK_FEW = param({ key: 'replay.askFew', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 3 });
const CATCHUP_ASK_WAIT_MS = param({ key: 'replay.askWaitMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 4_000 });
// How long an ask stays this device's own: a batch from that peer for that circle within it is ASKED (the rail then
// takes a head the peer served, not only statements its writers signed). A request held for an offline peer that is
// answered later than this is asked again at the next start.
const CATCHUP_ASKED_WINDOW_MS = param({ key: 'replay.askedWindowMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 10 * 60_000 });
/** A shuffled copy (Fisher-Yates over Math.random): a different pick at each start, never a fixed or supplied list. */
function shuffled(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i -= 1) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/**
 * @param {object} deps
 * @param {{ storedStatements: Function, ingest: Function }} deps.rail  the lane's rail
 * @param {(peerAddr: string, payload: object, opts?: object) => Promise<*>|*} deps.sendToPeer  opts carries `holdKey`
 * @param {{ request: string, batch: string }} deps.subtypes  the lane's wire pair
 * @param {(circleId: string) => Promise<object[]>|object[]} [deps.statementsFor]  serve-set override
 * @param {(circleId: string) => void} [deps.onChange]
 * @param {(fromPeerAddr: string, circleId: string) => Promise<boolean>|boolean} [deps.mayServe]
 *   whether to answer this peer's request (circleLanes `serveMembersOnly`). Without it nobody is answered.
 * @param {number} [deps.limit]      per-round statement cap (default the registered window param)
 * @param {number} [deps.chunkSize]  statements per chunk (default the registered chunk-size param)
 * @param {number} [deps.offerThreshold]  provider: above this many missing, offer first (default param)
 * @param {number} [deps.autoAllow]  receiver: auto-allow offers up to this size (default param)
 * @param {(offer: {peerAddr:string, circleId:string, count:number, approxBytes:number, allow:()=>Promise<*>}) => void} [deps.onOffer]
 *   the consent seam for offers ABOVE the auto-allow ceiling — a chat surface shows the real question and
 *   calls `allow()` when the user says yes. Absent → the offer waits (nothing downloads).
 */
export function makeFrontierReplay({
  rail, sendToPeer, subtypes, statementsFor = null, onChange = null, mayServe = null,
  limit = REPLAY_WINDOW_LIMIT, chunkSize = DEFAULT_CHUNK_SIZE,
  offerThreshold = REPLAY_OFFER_THRESHOLD, autoAllow = REPLAY_AUTO_ALLOW, onOffer: offerSeam = null,
  onRefused = null, selfWebid = null, allowGlobal = null,
  // ASK A FEW, NOT ALL (the start burst, 2026-11-20): `askFew` members per circle — this person's own other devices
  // first (`ownDevicesIn(circleId)`: their device addresses, the device map), the rest shuffled at each start — widening
  // to the next few after `askWaitMs` of silence, or at once when an answer leaves a gap. Absent: every member is asked,
  // own devices first too (the deny-wins lanes keep that). `ownAddressFor(circleId)`: this device's own address, never asked.
  askFew = null, askWaitMs = CATCHUP_ASK_WAIT_MS, ownAddressFor = null, ownDevicesIn = null, shuffle = shuffled,
  askedWindowMs = CATCHUP_ASKED_WINDOW_MS, now = Date.now,
  // A COMPLETE ANSWER from one peer for one circle: its last chunk, with nothing more behind it (an empty answer too).
  // The restore's hold lifts a lane of a circle on it (restoreHold.js); an observer, never part of ingest.
  onAnswered = null,
  // while this device holds (restoreHold.js) its asks carry its ask id, and a device never answers its own ask
  answerEmpty = null, askerId = null,
} = {}) {
  if (!rail || typeof rail.storedStatements !== 'function' || typeof rail.ingest !== 'function') {
    throw new Error('frontierReplay: a rail (storedStatements + ingest) is required');
  }
  if (typeof sendToPeer !== 'function') throw new Error('frontierReplay: sendToPeer required');
  if (!subtypes?.request || !subtypes?.batch) throw new Error('frontierReplay: a {request, batch} subtype pair is required');
  const REQ = subtypes.request;
  const BATCH = subtypes.batch;
  const OFFER = subtypes.offer ?? `${REQ}-offer`;
  const { isOwnAsk, askerField } = ownAsk(askerId);
  const holding = () => { try { return typeof answerEmpty === 'function' && answerEmpty() === true; } catch { return false; } };

  /** This device's lane frontier for a circle — the head hashes of its stored statement DAG. */
  const localFrontier = (circleId) => frontier(rail.storedStatements(circleId).map((s) => s.body));

  /** What this device lacks in the middle of the lane (laneHoles.js); none on a rail that cannot say the order of arrival. */
  const localLacks = (circleId) => {
    try { return typeof rail.statementsAsArrived === 'function' ? holesIn(rail.statementsAsArrived(circleId).map((s) => s?.body)) : []; } catch { return []; }
  };

  /** Approximate wire size of a statement set — a small sample extrapolated, so a huge backlog's offer
   *  never costs a full serialization. */
  function approxBytesOf(statements) {
    const sample = statements.slice(0, 20);
    let bytes = 0;
    for (const s of sample) { try { bytes += JSON.stringify(s).length; } catch { /* skip */ } }
    return sample.length ? Math.round((bytes / sample.length) * statements.length) : 0;
  }

  /** Allowances this receiver granted, per `peer|circle` — carried on every subsequent request so paging
   *  through an allowed backlog never re-triggers the offer gate. */
  const granted = new Map();

  /** Every hash reachable from `heads` through OUR statements' `parentHash`/`deps` edges, never entering one of `lacks`. */
  function reachableFrom(heads, statements, lacks) {
    const byHash = new Map();
    for (const s of statements) { if (s?.body?.hash) byHash.set(s.body.hash, s.body); }
    const seen = new Set();
    const queue = (Array.isArray(heads) ? heads : []).filter((h) => typeof h === 'string' && h);
    while (queue.length) {
      const h = queue.pop();
      if (seen.has(h) || lacks.has(h)) continue;
      seen.add(h);
      const b = byHash.get(h);
      if (!b) continue;                       // pruned/foreign hash — marks nothing further
      if (b.parentHash) queue.push(b.parentHash);
      for (const d of (Array.isArray(b.deps) ? b.deps : [])) queue.push(d);
    }
    return seen;
  }

  /** SERVE — send what the receiver is missing, oldest-first, chunked, capped at the round limit. */
  async function onRequest(fromPeerAddr, payload) {
    if (!payload || payload.subtype !== REQ) return;
    const { circleId } = payload;
    if (typeof circleId !== 'string' || !circleId) return;
    if (isOwnAsk(payload)) return;   // my own ask, come back to me: never answered here
    try {
      // who may ask is the composer's to say (circleLanes `serveMembersOnly`); a lane nobody said it for serves nobody
      if (typeof mayServe !== 'function' || !(await mayServe(fromPeerAddr, circleId))) return;
      const all = typeof statementsFor === 'function'
        ? (await statementsFor(circleId)) ?? []
        : rail.storedStatements(circleId);
      const known = reachableFrom(payload.frontier, all, lacksOf(payload));
      // only what this device can still vouch for (checked here, now): an unchecked one would be refused there and
      // leave the receiver a hole it cannot explain
      // OLDEST FIRST by the statements' own causal links, never the log's reading order (the device log reads
      // newest-first): a remove served before its add would let the add put the row back, and the round cap below
      // must keep the earliest, not the newest
      const unsent = all.filter((s) => s?.body?.hash && !known.has(s.body.hash));
      const atBody = new Map(unsent.map((s) => [s.body, s]));
      const missing = sendOnOnlyChecked(causalOrder(unsent.map((s) => s.body)).map((b) => atBody.get(b)), circleId, rail);
      // nothing to serve: say so — an empty answer, so the asker can tell "nothing new" from "not reached" (it widens only
      // on silence); an older asker reads it as a batch that landed nothing and stops paging, as before
      if (missing.length === 0) {
        await sendToPeer(fromPeerAddr, { subtype: BATCH, circleId, ...answerTo(payload), statements: [], seq: 0, done: true, more: false }, { circleId });
        return;
      }
      const allowance = Number.isFinite(payload.allowance) && payload.allowance > 0 ? Math.floor(payload.allowance) : 0;
      // The consent gate (Frits, the chat-lane sitting): above the provider's threshold, do not stream —
      // answer with a SIZE SIGNAL and serve only a request that carries an explicit allowance. Small
      // backlogs flow without ceremony; the gate binds HERE, at the sender (enforceable).
      if (missing.length > offerThreshold && allowance === 0) {
        await sendToPeer(fromPeerAddr, {
          subtype: OFFER, circleId, count: missing.length, approxBytes: approxBytesOf(missing),
        }, { circleId });
        return;
      }
      // An allowance AUTHORIZES the transfer; it does not change the round size — the window + paging
      // discipline stays the same, the receiver just keeps carrying its allowance while it pages.
      const asked = Number.isFinite(payload.limit) && payload.limit > 0 ? Math.floor(payload.limit) : limit;
      const cap = Math.min(asked, limit);
      const window = missing.slice(0, cap);
      const more = missing.length > window.length;
      const chunks = chunkItems(window, chunkSize);
      for (let i = 0; i < chunks.length; i += 1) {
        await sendToPeer(fromPeerAddr, {
          subtype: BATCH, circleId, ...answerTo(payload), statements: chunks[i],
          seq: i, done: i === chunks.length - 1, more,
        }, { circleId });
      }
    } catch { /* serving is best-effort — the requester retries on its next reconnect */ }
  }

  /**
   * WHAT THIS DEVICE ASKED, per peer and circle, until that peer's last batch for it or the window passes. An asked batch
   * is handed to the rail as `{asked: true}`: a lane may take from it what it takes from nobody else (the items lane: a
   * head the peer SERVED for a row whose statements aged out). A batch nobody asked for is ingested as any statement.
   */
  const askedAt = new Map();   // `${peer}|${circleId}` → when this device asked
  const askKey = (peer, circleId) => `${peer}|${circleId}`;
  function wasAsked(peer, circleId) {
    const at = askedAt.get(askKey(peer, circleId));
    if (typeof at !== 'number') return false;
    if (now() - at > Number(askedWindowMs)) { askedAt.delete(askKey(peer, circleId)); return false; }
    return true;
  }

  /** RECEIVE — every statement passes the rail's full ingest gate; on a `more` tail with real progress,
   *  page on with the advanced frontier. */
  async function onBatch(fromPeerAddr, payload, { to = null } = {}) {
    if (!payload || payload.subtype !== BATCH) return;
    const { circleId, statements } = payload;
    if (typeof circleId !== 'string' || !circleId || !Array.isArray(statements)) return;
    const ctx = { asked: wasAsked(fromPeerAddr, circleId) };
    // the ask is answered with the last chunk; paging on below asks again
    if (payload.done) askedAt.delete(askKey(fromPeerAddr, circleId));
    let landed = 0;
    const refused = [];
    for (const s of statements) {
      // Only a NEW statement counts as progress — a re-delivered duplicate (`existed`) must not feed the
      // paging guard, or a provider that can no longer relate to our frontier would loop us forever.
      try {
        const r = await rail.ingest(circleId, s, ctx);
        if (r?.ok && !r.existed) landed += 1;
        // A refusal is silent to the sender by design and must not be silent here: said through the
        // seam, so a device can log why it is behind.
        else if (r && !r.ok) { refused.push(s); try { onRefused?.({ circleId, fromPeerAddr, reason: r.reason ?? 'refused', statement: s }); } catch { /* observer only */ } }
      } catch { /* one bad statement never blocks the rest */ }
    }
    await afterAnswer(circleId, fromPeerAddr, statements);
    if (payload.done === true && payload.more !== true && typeof onAnswered === 'function') {
      try { onAnswered(circleId, fromPeerAddr, to, askerOf(payload)); } catch { /* an observer never breaks ingest */ }
    }
    // ONE deferred re-ingest for refusals — the governance catch-up's own posture, for the same reason:
    // a pull-burst's batches race each other, and a statement whose binding needs a fact another
    // batch is still folding (a sibling's proven address, arriving by its announce-back a moment after
    // the seed) fails now and verifies moments later. Seen 2026-09-13 on the box's enrol walk: the
    // circle's conversation pulled from the phone was refused as unbindable, dropped, and nothing
    // pulled it again until the next connect. A forged statement stays refused — this retries the
    // VERIFY, it never weakens it.
    if (refused.length > 0) {
      setTimeout(async () => {
        let relanded = 0;
        for (const s of refused) {
          try { const r = await rail.ingest(circleId, s, ctx); if (r?.ok && !r.existed) relanded += 1; } catch { /* still refused → next pull */ }
        }
        if (relanded > 0 && typeof onChange === 'function') {
          try { onChange(circleId); } catch { /* re-render is best-effort */ }
        }
      }, RETRY_REFUSED_MS);
    }
    if (landed > 0 && typeof onChange === 'function') {
      try { onChange(circleId); } catch { /* re-render is best-effort */ }
    }
    if (payload.done && payload.more && landed > 0 && typeof fromPeerAddr === 'string' && fromPeerAddr) {
      // The no-progress guard: only page on when this round landed something new.
      try { await requestFrom(fromPeerAddr, circleId); } catch { /* next reconnect retries */ }
    }
    return { landed, refused: refused.length };
  }

  /** RECEIVE AN OFFER — the provider says the backlog is big. Up to the auto-allow ceiling, consent is
   *  automatic (system lanes never prompt); above it the lane's `onOffer` seam decides — a chat surface
   *  shows the real question ("download N messages, ~X MB?") and calls `allow()` on yes. No seam → the
   *  offer waits; nothing downloads. */
  async function onOffer(fromPeerAddr, payload) {
    if (!payload || payload.subtype !== OFFER) return;
    const { circleId, count, approxBytes } = payload;
    if (typeof circleId !== 'string' || !circleId || !Number.isFinite(count) || count < 1) return;
    const allow = () => {
      granted.set(`${fromPeerAddr}|${circleId}`, Math.ceil(count));
      return requestFrom(fromPeerAddr, circleId);
    };
    if (count <= autoAllow) return allow();
    if (typeof offerSeam === 'function') {
      try { offerSeam({ peerAddr: fromPeerAddr, circleId, count, approxBytes: approxBytes ?? 0, allow }); }
      catch { /* the consent surface is best-effort — the offer just waits */ }
    }
  }

  /** Ask one peer for one circle's missing statements (this device's frontier + window + any allowance). */
  const requestFrom = (peerAddr, circleId) => {
    const allowance = granted.get(`${peerAddr}|${circleId}`) ?? 0;
    askedAt.set(askKey(peerAddr, circleId), now());
    const lacks = localLacks(circleId);
    // One slot per lane per circle: a request held for an offline peer is superseded by the next boot's,
    // never stacked — the frontier in the newest is the only one worth answering.
    // Spoken as this circle's identity — see `governanceCatchUp.requestFrom` for why a canonical request
    // was refused at every member's sender gate.
    return sendToPeer(peerAddr, {
      subtype: REQ, circleId, frontier: localFrontier(circleId), limit,
      ...(lacks.length > 0 ? { lacks } : {}),
      ...(allowance > 0 ? { allowance } : {}),
      ...(holding() ? askerField() : {}),
    }, { holdKey: `${REQ}:${circleId}`, circleId });
  };

  /** The reconnect kick — same roster walk as the pull-all catch-up (any ONE complete peer suffices). */
  async function requestAll({ callSkill }) {
    let circles = [];
    try { circles = (await callSkill('pinboard', 'listMyCircles', {}))?.circles ?? []; } catch { return { requested: 0 }; }
    let requested = 0;
    for (const b of circles) {
      // `listMyCircles` answers with plain string ids — see the same branch in `governanceCatchUp`.
      const circleId = typeof b === 'string' ? b : (b?.groupId ?? b?.id);
      if (typeof circleId !== 'string' || !circleId) continue;
      requested += (await requestCircle(circleId, { callSkill })).requested;
    }
    return { requested };
  }

  /** circleId → the ask in progress when asking a few: `{ own, others, next, asked, answered, timer, lacks, lookedOn }`. */
  const asking = new Map();

  /** Does this device still lack a statement this ask named? (whoever answered did not hold it either) */
  const stillLacks = (circleId, st) => {
    if (!st.lacks.length) return false;
    const have = new Set(rail.storedStatements(circleId).map((s) => s?.body?.hash));
    return st.lacks.some((h) => !have.has(h));
  };

  /**
   * Ask the next few OTHER members of this circle (the first round also asks this person's own other devices, on top);
   * when more remain, look again after the wait: silence widens, and so does a hole the answers left open, ONCE per ask
   * (a hole nobody can fill must not ask every member at every connect; the next connect asks others at random).
   */
  async function askNext(circleId, st) {
    if (st.timer) { clearTimeout(st.timer); st.timer = null; }
    const round = [...(st.next === 0 ? targetsByMember(st.own) : []), ...st.others.slice(st.next, st.next + Number(askFew))];
    st.next += Math.min(Number(askFew), Math.max(0, st.others.length - st.next));
    st.answered = false;
    for (const t of round.flat()) st.asked.add(t.addr);
    const requested = await askMembers(round, (addr) => requestFrom(addr, circleId));
    if (st.next < st.others.length) {
      st.timer = setTimeout(() => {
        st.timer = null;
        const open = st.answered && !st.lookedOn && stillLacks(circleId, st);
        if (open) st.lookedOn = true;
        if (!st.answered || open) askNext(circleId, st).catch(() => {});
      }, Number(askWaitMs));
      st.timer?.unref?.();
    }
    return requested;
  }

  /**
   * A batch for a circle being asked. It counts as the answer only from a member ASKED in this ask who is not this person
   * (an own device is the least independent source: it was often away at the same time) — or from an own device when
   * no other member can be asked. A GAP in an asked member's batch (a predecessor this device still lacks) widens at once.
   */
  async function afterAnswer(circleId, fromPeerAddr, statements) {
    const st = asking.get(circleId);
    if (!st || !st.asked.has(fromPeerAddr)) return;
    const own = st.own.some((t) => t.addr === fromPeerAddr);
    if (!own || st.others.length === 0) {
      st.answered = true;
      if (st.timer && (st.lookedOn || !stillLacks(circleId, st))) { clearTimeout(st.timer); st.timer = null; }
    }
    const have = new Set(rail.storedStatements(circleId).map((s) => s?.body?.hash).filter(Boolean));
    const lacks = (h) => typeof h === 'string' && h && !have.has(h);
    const gap = (statements ?? []).some((s) => lacks(s?.body?.parentHash) || (Array.isArray(s?.body?.deps) && s.body.deps.some(lacks)));
    if (gap && st.next < st.others.length) { try { await askNext(circleId, st); } catch { /* the next start asks again */ } }
  }

  /** ONE circle's replay request: this person's own devices first, by device address, then each other member's per-circle
   *  addresses (`catchUpTargets`, the one target function of every lane). */
  async function requestCircle(circleId, { callSkill }) {
    const own = typeof ownAddressFor === 'function' ? (() => { try { return ownAddressFor(circleId) ?? null; } catch { return null; } })() : null;
    const targets = await catchUpTargets({ callSkill, circleId, selfWebid, allowGlobal, ownDevices: ownDevicesIn, ownAddress: own });
    if (!(Number(askFew) > 0)) {
      return { requested: await askMembers(targetsByMember(targets), (addr) => requestFrom(addr, circleId)) };
    }
    const prior = asking.get(circleId);
    if (prior?.timer) clearTimeout(prior.timer);
    // a few MEMBERS, not a few addresses
    const st = { own: targets.filter((t) => t.own), others: shuffle(targetsByMember(targets.filter((t) => !t.own))), next: 0, asked: new Set(), answered: false, timer: null, lacks: localLacks(circleId), lookedOn: false };
    asking.set(circleId, st);
    return { requested: await askNext(circleId, st) };
  }

  return { onRequest, onBatch, onOffer, requestFrom, requestAll, requestCircle, localFrontier, subtypes: { request: REQ, batch: BATCH, offer: OFFER } };
}

export default makeFrontierReplay;
