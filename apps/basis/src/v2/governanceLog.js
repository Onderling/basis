/**
 * basis v2 — governance proposals: the event model + the fold (Phase 4 §5, L4).
 *
 * Governance rides the ONE circle log stream (`eventLog.js`) as typed entries; this module
 * is the PURE reducer over those entries — no storage, no transport. The host reads the
 * `governance`-kind entries off the log and hands their payloads here; the fold groups them
 * into proposals and resolves each live status through `resolveGovernance` (the tally is
 * always over the full membership). Three event kinds:
 *   propose  — opens a proposal (action, subject, proposer, deadline).
 *   vote     — a member's yes/no on a proposal (last vote per voter wins, in the resolver).
 *   resolve  — records enactment/close (approved & enacted, rejected, or cancelled) so a
 *              settled proposal stops showing as open and keeps its final outcome.
 *
 * See docs/decisions.md (2026-07-25).
 */
import { resolveGovernance, DECISION_STATUS } from './governanceDecision.js';

export const GOVERNANCE_KIND = 'governance';
export const GOV_EVENT = { PROPOSE: 'propose', VOTE: 'vote', RESOLVE: 'resolve' };

/** Open a proposal. `subject` is the target (a member ref for removeMember, a patch key for a rule/policy change). */
export function proposeEvent({ proposalId, action, subject = null, by, deadline = null, at = 0 }) {
  return { kind: GOVERNANCE_KIND, event: GOV_EVENT.PROPOSE, proposalId, action, subject, by, deadline, at };
}
/** Cast a vote on a proposal. */
export function voteEvent({ proposalId, voter, choice, at = 0 }) {
  return { kind: GOVERNANCE_KIND, event: GOV_EVENT.VOTE, proposalId, voter, choice, at };
}
/**
 * Record a proposal's close (its final status + who enacted it). `counted`: the members the closer tallied against, each
 * with the role it had then,
 * signed in the closing; a receiver tallies a closed decision against it when an admin closed it (governanceReceiverGate).
 */
export function resolveEvent({ proposalId, status, by = null, at = 0, counted = null }) {
  return { kind: GOVERNANCE_KIND, event: GOV_EVENT.RESOLVE, proposalId, status, by, at, ...(Array.isArray(counted) ? { counted: countedMembers(counted) } : {}) };
}

/** The members a closing counted, each with the role it had then (`{ref, role}`, sorted by ref); anything else dropped. */
export function countedMembers(list) {
  return (Array.isArray(list) ? list : [])
    .filter((m) => typeof m?.ref === 'string' && m.ref && typeof m?.role === 'string' && m.role)
    .map((m) => ({ ref: m.ref, role: m.role }))
    .sort((a, b) => (a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0));
}

/**
 * Reduce a flat list of governance events into resolved proposals.
 *
 * @param {Array<object>} events   governance-kind event payloads (any order)
 * @param {object} deps
 * @param {object} deps.policy     the circle policy (→ decision-class per action)
 * @param {Array<{ref:string, role?:string}>} deps.members  the FULL roster
 * @param {object} [deps.actor]    the viewer/actor (for any-admin authority in the live status)
 * @param {number} [deps.now]      current time (ms) — for deadline evaluation
 * @param {{has: Function, note: Function}} [deps.kept]  this device's kept closes (keptCloses.js): a close folded
 *        once with its author an admin keeps counting; every caller on a device passes it (a fitness test holds that)
 * @returns {{proposals: Array<{proposalId, action, subject, by, deadline, votes, closed,
 *            status, decision}>}}
 */
export function foldGovernance(events, { policy, members = [], actor = null, now = 0, disputed = null, kept = null } = {}) {
  // L3: a disputed author (caught equivocating) has their votes discounted — an equivocator
  // must not be able to sway a decision. `disputed` is a Set of author refs (foldDisputes).
  const isDisputed = disputed instanceof Set ? (ref) => disputed.has(ref) : () => false;
  const adminRefs = new Set((Array.isArray(members) ? members : []).filter((m) => m?.role === 'admin').map((m) => m.ref));
  const isAdminRef = (ref) => typeof ref === 'string' && adminRefs.has(ref);
  const byId = new Map();
  const resolves = [];
  const get = (id) => {
    if (!byId.has(id)) byId.set(id, { proposalId: id, action: null, subject: null, by: null, deadline: null, votes: [], closed: false, closedStatus: null, closedBy: null, _proposedAt: 0, _proposeHash: null, _resolveHash: null, _resolveRank: 2, counted: null });
    return byId.get(id);
  };
  for (const e of Array.isArray(events) ? events : []) {
    if (!e || e.kind !== GOVERNANCE_KIND || typeof e.proposalId !== 'string') continue;
    const p = get(e.proposalId);
    if (e.event === GOV_EVENT.PROPOSE) {
      // ONE propose owns the proposal's identity — chosen DETERMINISTICALLY (the lexicographically
      // smallest statement hash), never by fold/arrival order: two devices that received competing
      // proposes for the same id in different orders must still agree on which one stands.
      const better = p.action === null
        || (typeof e.hash === 'string' && String(e.hash).localeCompare(String(p._proposeHash ?? '￿')) < 0);
      if (better) {
        p.action = e.action; p.subject = e.subject ?? null; p.by = e.by ?? null;
        p.deadline = e.deadline ?? null; p._proposedAt = e.at ?? 0; p._proposeHash = e.hash ?? null;
      }
    } else if (e.event === GOV_EVENT.VOTE) {
      if (typeof e.voter === 'string' && (e.choice === 'yes' || e.choice === 'no') && !isDisputed(e.voter)) {
        // hash/parentHash ride along so the tally can order one voter's REVOTES by their own chain.
        p.votes.push({ voter: e.voter, choice: e.choice, at: e.at ?? 0, hash: e.hash ?? null, parentHash: e.parentHash ?? null });
      }
    } else if (e.event === GOV_EVENT.RESOLVE) {
      resolves.push(e);   // judged after every propose is in: who may close depends on who proposed (any arrival order)
    }
  }
  // WHO MAY CLOSE: an admin (it enacts or rejects), or the proposal's own proposer withdrawing it (never an enactment).
  // Anyone else's close is not folded: it would freeze the proposal on every device (the admin's sweep skips a closed
  // one, `tally` returns its recorded status without enacting, `override` refuses), a veto any member held, with an
  // outcome on screen nobody decided. The rail keeps a resolve only when its `by` is its signer.
  for (const e of resolves) {
    const p = get(e.proposalId);
    // an admin now, or when this device first folded this close (kept): a later demotion does not open it again
    const adminNow = isAdminRef(e.by);
    if (adminNow && typeof e.hash === 'string') kept?.note?.(e.hash);
    const keptOnly = !adminNow && typeof e.hash === 'string' && !!kept?.has?.(e.hash);
    const withdrawal = typeof e.by === 'string' && e.by === p.by && e.status !== DECISION_STATUS.APPROVED;
    if (!adminNow && !keptOnly && !withdrawal) continue;
    // Competing closes settle deterministically: an admin's NOW first (only an admin enacts, and an admin's closing is
    // what a receiver tallies a closed decision by), then a kept one (its author no longer an admin: it keeps the
    // proposal closed when nothing better exists, never beats a current admin's), then the proposer's withdrawal;
    // within a rank the smallest hash wins the recorded outcome.
    const rank = adminNow ? 0 : keptOnly ? 1 : 2;
    const better = !p.closed || rank < p._resolveRank
      || (rank === p._resolveRank && typeof e.hash === 'string' && String(e.hash).localeCompare(String(p._resolveHash ?? '\uffff')) < 0);
    if (better) {
      p.closed = true; p.closedStatus = e.status ?? null; p.closedBy = e.by ?? null; p.closedAt = e.at ?? 0; p._resolveHash = e.hash ?? null;
      p._resolveRank = rank;
      p.counted = Array.isArray(e.counted) ? countedMembers(e.counted) : null;
    }
  }

  const proposals = [];
  for (const p of byId.values()) {
    if (p.action === null) continue;   // votes/resolves with no matching propose — drop
    const decision = resolveGovernance({ action: p.action, policy, actor, members, votes: p.votes, deadline: p.deadline, now, seed: p._proposeHash ?? p.proposalId, subject: p.subject, by: p.by });
    proposals.push({
      proposalId: p.proposalId, action: p.action, subject: p.subject, by: p.by, deadline: p.deadline,
      proposedAt: p._proposedAt, votes: p.votes, closed: p.closed,
      closedAt: p.closed ? (p.closedAt ?? 0) : null,   // the resolve's own signed time (a receiver judges an override by it, never its clock)
      // who closed it (the rail keeps a resolve only when its `by` is its signer) and the members that closing counted
      closedBy: p.closed ? (p.closedBy ?? null) : null,
      counted: p.closed ? (p.counted ?? null) : null,
      seed: p._proposeHash ?? p.proposalId,   // what a drawn sample (`random-sample`) is drawn from
      // a closed proposal keeps its recorded outcome; an open one shows the live decision.
      status: p.closed ? (p.closedStatus ?? DECISION_STATUS.REJECTED) : decision.status,
      decision,
    });
  }
  // Stable order: open first, then by proposed time.
  proposals.sort((a, b) => (a.closed === b.closed ? (a.proposedAt ?? 0) - (b.proposedAt ?? 0) : (a.closed ? 1 : -1)));
  return { proposals };
}

/** The still-open proposals (not closed and not yet auto-resolved to a terminal status). */
export function openProposals(fold) {
  return (fold?.proposals ?? []).filter((p) => !p.closed);
}

/**
 * Is this governance event worth NUDGING a member about? A decision OPENING (`propose`) is —
 * it may need their vote. Individual votes + resolves are routine and must not spam every
 * member. The in-app notifier + (future) the relay wake-gate both read this so an open vote
 * nudges, but a busy vote doesn't. (§5 / the `shouldWakeForEntry` intent, governance-specific.)
 */
export function governanceWakeHint(event) {
  return !!event && event.event === GOV_EVENT.PROPOSE;
}

/**
 * A STABLE EventLog entry id for a governance event, so the LOCAL append and any
 * fanned/received copy collapse to the same entry (the EventLog dedups by id). A chained
 * event carries its content hash; fall back to its identity fields otherwise.
 */
export function governanceEntryId(event) {
  if (event && typeof event.hash === 'string' && event.hash) return `gov:${event.hash}`;
  return `gov:${event?.proposalId ?? ''}:${event?.event ?? ''}:${event?.voter ?? event?.by ?? ''}:${event?.at ?? ''}`;
}
