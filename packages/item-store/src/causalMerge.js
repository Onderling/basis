/**
 * causalMerge — Lamport-clock + writer-id causal LWW for inbound item ingest (Objective L; unified clock #33).
 *
 * THE PROBLEM (v0 was last-received-wins): `CircleItemStore.put` re-stamped the ordering field to the local
 * ingest time, so when a peer's item arrived it overwrote the local copy purely because it arrived LATER — even
 * when the local copy was causally NEWER. Arrival order clobbered causal order.
 *
 * THE COORDINATE — a per-(device, circle) LAMPORT clock (`item.clock`), NOT the wall clock. Each item carries an
 * integer `clock` stamped by its writer (tick-on-write: the writer's per-circle counter + 1) and `updatedBy` (the
 * writer id). On inbound ingest the store advances its local counter to `max(local, incoming.clock)`
 * (max-on-receive) — see `CircleItemStore.put`. Wall-clock skew no longer decides ordering, so two devices whose
 * clocks drift still converge. `updatedAt` STAYS on the item as a DISPLAY field (when-edited) but is no longer
 * read for ordering (design DESIGN-log-ordering-unification §4). This is Phase 1 (the content-LWW coordinate); the
 * CLAIM cluster keeps its own `claimSeq` Lamport counter and the notify-envelope its own `_v` for now.
 *
 * DESIGN CHOICE — Lamport scalar + writer-id causal LWW, NOT a full per-writer version vector.
 *   • Guarantees: an inbound item that is causally OLDER (lower `clock`) can NOT overwrite a newer local edit; a
 *     causally-NEWER inbound wins; two truly concurrent edits (equal `clock`) resolve by a DETERMINISTIC tiebreak
 *     on writer id — so every peer converges to the SAME survivor regardless of the order envelopes arrived.
 *   • Limits: this is last-WRITER-wins at ITEM granularity, not a field-level merge — the losing side of a true
 *     concurrent edit is dropped whole (its distinct fields are not merged in). The deps-DAG + version-vector
 *     upgrade (detect concurrency vs causal descent, enable a 3-way field merge) is a later slice, additive on top.
 */

/**
 * The causal coordinate of an item: `{ at, by }`.
 *   at — the item's Lamport `clock` (an integer); `NaN` when absent (⇒ "no comparable clock").
 *   by — writer id (`updatedBy`) used only as the concurrency tiebreak; `''` when absent.
 * @param {object} item
 * @returns {{ at: number, by: string }}
 */
export function causalRank(item) {
  const raw = item == null ? undefined : item.clock;
  const at = typeof raw === 'number' ? raw : NaN;
  const by = (item && typeof item.updatedBy === 'string') ? item.updatedBy : '';
  return { at, by };
}

/**
 * Decide which side to keep when an inbound item meets the local copy.
 *
 * @param {object|null|undefined} local     the currently-stored item (has a stamped `clock`), or null/absent
 * @param {object} incoming                 the inbound PAYLOAD (its `clock` is the origin Lamport clock, if present)
 * @returns {'incoming'|'local'}
 *   - no local                          → 'incoming' (first arrival / create)
 *   - incoming has no comparable clock  → 'incoming' (last-received-wins fallback for a clockless item)
 *   - local has no comparable clock     → 'incoming' (local predates the clock; accept the clock-bearing update)
 *   - incoming.clock >  local           → 'incoming' (causally newer wins)
 *   - incoming.clock <  local           → 'local'    (causally OLDER inbound must NOT clobber)
 *   - equal clock, higher writer id     → 'incoming' (deterministic concurrency tiebreak)
 *   - otherwise (fully equal / lower)   → 'local'    (idempotent: no rewrite, no churn)
 */
export function causalWinner(local, incoming) {
  if (!local) return 'incoming';
  const L = causalRank(local);
  const I = causalRank(incoming);
  const iHas = Number.isFinite(I.at);
  const lHas = Number.isFinite(L.at);
  if (!iHas) return 'incoming';   // incoming un-ordered → last-received-wins fallback
  if (!lHas) return 'incoming';   // local predates origin metadata → accept the update
  if (I.at > L.at) return 'incoming';
  if (I.at < L.at) return 'local';
  // Concurrent (identical Lamport clock): deterministic tiebreak on writer id so every
  // peer converges to the same survivor irrespective of arrival order. Ties (same writer,
  // idempotent redelivery) keep local — a no-op.
  return I.by > L.by ? 'incoming' : 'local';
}

// ── Immutable-once-set CLAIM reconciliation (the subtask decentralized-tree fix) ─────────────────────────
//
// The whole-item causal LWW above is too blunt for the ONE contended scalar in a subtask tree: the CLAIM.
// Two devices that claim the SAME task while partitioned each write their own claimant; plain item-LWW keeps
// the causally-NEWER write = the LATER claimant — the OPPOSITE of first-come. This resolves the claim cluster
// on its OWN rule, so first-come actually wins and every peer converges identically, independent of the
// content LWW. It is a per-FIELD rule for the claim cluster, NOT a general field merge or an OR-Set: the
// single-writer-per-node property a CONFIRMED claim buys makes a tree CRDT unnecessary (only the claim itself
// is ever contended). Rule (deterministic, order-independent):
//   1. a CONFIRMED claim beats an unconfirmed one (an authority spoke);
//   2. two confirmed claims → earliest `confirmedAt` wins (two authorities acted concurrently), tie by id;
//   3. two pending claims   → earliest `claimedAt` wins (first-come queue), tie by claimant id;
//   4. exactly one side carries a claim → it is preserved, so a concurrent claimLESS content edit on the
//      other side cannot silently drop the claim.
// SCOPE: a concurrent claim-vs-RELEASE is deliberately out of scope here — a release is issuer-driven and
//   rare, and rides the normal content LWW (the lease/expiry path is a separate, later concern).

// The claim cluster the verbs maintain. `claimSeq` is a single monotonic scalar (a Lamport counter on the
// claim, NOT a per-writer vector): every authoritative claim transition (claim/confirm/reassign/revoke) reads
// the current claim and writes `claimSeq+1`, so a transition that HAPPENED-AFTER the claim carries a higher
// sequence and supersedes it — while two CONCURRENT writes from the same base tie on the sequence and fall to
// the first-come rule. That is the precise meaning of "immutable-once-set": once set (seq≥1) only a
// higher-sequence act that read it can change it; a same-sequence race resolves earliest-wins.
// ── DEFERRED (#32) — this fold is TASK-shaped; generalisation waits for a real consumer ──────────────────
// The list below is a single, TASK-specific claim vocabulary, and the whole fold (`claimStateOf` / `claimWinner`
// / `applyClaimOverlay` / `claimClusterEqual`) enumerates it — so the claim channel currently works for `task`
// only. Generalising it to a PER-ITEM-TYPE claim descriptor (each type naming its own claimant + timestamp and,
// only if its feature needs them, the confirm / release / reassign rungs) is deliberately deferred to the FIRST
// real non-task claim consumer (e.g. offer-reservation): the descriptor shape should be driven by that feature's
// actual lifecycle, not guessed now. `resolutionPolicy.declare` FAILS LOUDLY if a non-task claim is declared
// before then, so this deferral can't silently rot into a no-op channel.
//
// claimSeq — THE UNIFIED-CLOCK LOOSE END: `claimSeq` is meant to be the claim's position in the circle's ONE
// Lamport coordinate (the same sequencing #33 moved the content channel onto — one ordering mechanism, used
// everywhere). It idles at 0 (no production writer), so the winner tiebreak below still falls back to WALL-CLOCK
// `claimedAt` — a residual second ordering mechanism the unification was meant to retire. Wire `claimSeq` to the
// Lamport clock WHEN this fold is generalised: it changes the tiebreak for tasks too, so it rides that same
// reviewed change rather than a bespoke one here.
//
// AND that wiring is a SWEEP, not a point-fix (Frits 2026-08-10): audit EVERY procedure that decides CONVERGED
// state or a concurrent-write winner by wall-clock — message/event ordering, any last-writer-wins tiebreak — and
// move it onto the one Lamport coordinate. Expiry/TTL windows and pure display sorts stay wall-clock (correct);
// the target is only ordering that two skewed devices must agree on. Tracked as its own task with a candidate list.
//
/**
 * The claim cluster the verbs maintain — the ONE list of what "the claim" is. Exported so the declaration
 * layer (`resolutionPolicy.js`) declares exactly these fields as the `claim`-policy channel, rather than
 * keeping a second copy of the cluster.
 */
export const CLAIM_FIELDS = [
  'assignees', 'assignee', 'claimedAt', 'confirmedAssignee', 'confirmedAt', 'confirmedBy', 'confirmedSig',
  'claimSeq', 'claimReleasedAt',
];

/** The claim cluster of an item, or null when it carries no claim NOR any claim transition (non-task → null). */
function claimStateOf(item) {
  if (!item || typeof item !== 'object') return null;
  const assignees = Array.isArray(item.assignees) ? item.assignees
    : (item.assignee != null ? [item.assignee] : []);
  const confirmedAssignee = item.confirmedAssignee ?? null;
  const claimedAt = typeof item.claimedAt === 'number' ? item.claimedAt : null;
  const claimSeq = typeof item.claimSeq === 'number' ? item.claimSeq : null;
  const releasedAt = typeof item.claimReleasedAt === 'number' ? item.claimReleasedAt : null;
  // A claim-state exists when there is a live claim OR an authoritative claim TRANSITION on record — a release
  // still counts (it must be able to beat a stale claim on a peer that never saw the revoke).
  if (assignees.length === 0 && confirmedAssignee == null && claimedAt == null
      && claimSeq == null && releasedAt == null) {
    return null;
  }
  return {
    assignees,
    assignee: item.assignee ?? assignees[0] ?? null,
    claimedAt,
    confirmedAssignee,
    confirmedAt: typeof item.confirmedAt === 'number' ? item.confirmedAt : null,
    confirmedBy: item.confirmedBy ?? null,
    confirmedSig: item.confirmedSig ?? null,
    claimSeq: claimSeq ?? 0,
    releasedAt,
    released: assignees.length === 0 && confirmedAssignee == null,   // no live claimant (open / revoked)
  };
}

/** The identity used for the deterministic first-come tiebreak. */
function claimantId(s) {
  return String(s.confirmedAssignee ?? s.assignee ?? s.assignees[0] ?? '');
}

/** Which of two claim states wins. */
function claimWinner(a, b) {
  // (0) Higher authoritative SEQUENCE wins — a transition that read the set claim (confirm/reassign/revoke)
  //     supersedes it. Concurrent writes from the SAME base tie here and fall through to first-come.
  if (a.claimSeq !== b.claimSeq) return a.claimSeq > b.claimSeq ? a : b;
  // (1) Tie on sequence (the concurrent case, e.g. the claim RACE). Safety-over-liveness: a RELEASE/revoke
  //     beats a live claim (deny wins), and two releases resolve by the later marker.
  if (a.released !== b.released) return a.released ? a : b;
  if (a.released && b.released) return (a.releasedAt ?? 0) >= (b.releasedAt ?? 0) ? a : b;
  // (2) two live claims at the same sequence → a confirmed claim beats a pending one
  const aC = a.confirmedAssignee != null;
  const bC = b.confirmedAssignee != null;
  if (aC !== bC) return aC ? a : b;
  // (3)/(4) same status → earliest relevant clock wins (first-come), tie broken deterministically by id
  const [ak, bk] = aC ? [a.confirmedAt, b.confirmedAt] : [a.claimedAt, b.claimedAt];
  const at = ak == null ? Infinity : ak;
  const bt = bk == null ? Infinity : bk;
  if (at !== bt) return at < bt ? a : b;
  return claimantId(a) >= claimantId(b) ? a : b;
}

/**
 * The winning claim cluster to OVERLAY onto the content winner, or null when neither side carries a claim
 * (non-task items are unaffected). See the rule above.
 * @param {object|null|undefined} local
 * @param {object} incoming
 * @returns {object|null}
 */
export function reconcileClaim(local, incoming) {
  const a = claimStateOf(local);
  const b = claimStateOf(incoming);
  if (!a && !b) return null;
  if (a && !b) return a;
  if (b && !a) return b;
  return claimWinner(a, b);
}

/** Replace the claim cluster of `base` with `bundle` (absent fields are deleted, so nothing stale lingers). */
export function applyClaimOverlay(base, bundle) {
  const out = { ...base };
  for (const f of CLAIM_FIELDS) delete out[f];
  if (bundle.claimSeq != null) out.claimSeq = bundle.claimSeq;
  if (bundle.released) {
    // A released/revoked transition: keep the sequence + the release marker, no live claimant.
    if (bundle.releasedAt != null) out.claimReleasedAt = bundle.releasedAt;
    return out;
  }
  if (bundle.assignees && bundle.assignees.length) {
    out.assignees = bundle.assignees;
    out.assignee = bundle.assignee ?? bundle.assignees[0];
  } else if (bundle.assignee != null) {
    out.assignees = [bundle.assignee];
    out.assignee = bundle.assignee;
  }
  if (bundle.claimedAt != null) out.claimedAt = bundle.claimedAt;
  if (bundle.confirmedAssignee != null) {
    out.confirmedAssignee = bundle.confirmedAssignee;
    if (bundle.confirmedAt != null) out.confirmedAt = bundle.confirmedAt;
    if (bundle.confirmedBy != null) out.confirmedBy = bundle.confirmedBy;
    if (bundle.confirmedSig != null) out.confirmedSig = bundle.confirmedSig;   // the attestation rides its claim
  }
  return out;
}

/** True iff two items carry the SAME claim cluster (used to keep an origin merge idempotent — no churn). */
export function claimClusterEqual(a, b) {
  const sa = claimStateOf(a);
  const sb = claimStateOf(b);
  if (!sa && !sb) return true;
  if (!sa || !sb) return false;
  return sa.assignee === sb.assignee
    && sa.claimedAt === sb.claimedAt
    && sa.confirmedAssignee === sb.confirmedAssignee
    && sa.confirmedAt === sb.confirmedAt
    && sa.confirmedBy === sb.confirmedBy
    && sa.confirmedSig === sb.confirmedSig
    && sa.claimSeq === sb.claimSeq
    && sa.releasedAt === sb.releasedAt
    && sa.assignees.length === sb.assignees.length
    && sa.assignees.every((x, i) => x === sb.assignees[i]);
}

/**
 * FIELD-CLOCK MERGE (the `field-clock` resolution policy). `base` is the content winner of the row merge; `local` and
 * `incoming` are the two sides. For each declared set, the side whose clock is NEWER supplies the whole set — its
 * clock and its fields, a field absent on that side is absent in the result — so a set can never carry the other
 * side's old value just because the other row won. A clock that is not a finite number counts as never set. On an
 * equal clock the content winner's set stands (deterministic: the row merge already broke that tie).
 * @param {object} base      the row the content merge kept
 * @param {object|null} local
 * @param {object} incoming
 * @param {Array<{clock:string, fields:string[], stamped?:boolean}>} sets
 * @returns {object} `base` with every set taken from its newer side (a new object only when something changed)
 */
export function mergeFieldClocks(base, local, incoming, sets) {
  if (!Array.isArray(sets) || sets.length === 0 || !base) return base;
  // a STAMPED set (the store's own counter) counts no newer than its row's own clock: a writer cannot make one set
  // outlast the rest of the row by stamping it high
  const at = (row, clock, stamped) => {
    const v = Number.isFinite(row?.[clock]) ? row[clock] : -Infinity;
    return stamped && Number.isFinite(row?.clock) ? Math.min(v, row.clock) : v;
  };
  let out = base;
  for (const { clock, fields, stamped = false } of sets) {
    const l = at(local, clock, stamped);
    const i = at(incoming, clock, stamped);
    if (l === i) continue;                       // same clock: the content winner's set stands
    const from = l > i ? local : incoming;
    if (from === base) continue;
    for (const f of [clock, ...fields]) {
      if (out[f] === from[f]) continue;
      if (out === base) out = { ...base };
      if (from[f] === undefined) delete out[f]; else out[f] = from[f];
    }
  }
  return out;
}


/**
 * Merge an item's declared grow-only SETS as a union (the `set-union` policy): for each set, the members of both sides
 * keyed by `key` (a member's time is the source's own, the same on every device), the floor `floor` taken at its
 * maximum, and only members at or after the floor kept. Two devices adding at once both keep their members; a device
 * that pruned less cannot bring back a member below the other's floor. Applied onto `base` (the content winner);
 * returns `base` itself when nothing changes (no churn).
 *
 * @param {object} base      the row that won the content merge
 * @param {object} local
 * @param {object} incoming
 * @param {Array<{field: string, key: string, at: string, floor: string}>} sets
 * @returns {object}
 */
export function mergeSetUnion(base, local, incoming, sets) {
  if (!Array.isArray(sets) || sets.length === 0 || !base) return base;
  let out = base;
  for (const { field, key, at, floor } of sets) {
    const num = (v) => (Number.isFinite(v) ? v : 0);
    const lo = Math.max(num(local?.[floor]), num(incoming?.[floor]), num(base?.[floor]));
    const byKey = new Map();
    for (const side of [local, incoming]) {
      for (const m of Array.isArray(side?.[field]) ? side[field] : []) {
        const k = m?.[key];
        if (typeof k !== 'string' || !k) continue;
        if (num(m?.[at]) < lo) continue;
        if (!byKey.has(k)) byKey.set(k, m);
      }
    }
    const merged = [...byKey.values()].sort((a, b) => num(a[at]) - num(b[at]) || String(a[key]).localeCompare(String(b[key])));
    const same = Array.isArray(base[field]) && base[field].length === merged.length
      && base[field].every((m, i) => m?.[key] === merged[i][key]) && num(base[floor]) === lo;
    if (same) continue;
    if (out === base) out = { ...base };
    out[field] = merged;
    out[floor] = lo;
  }
  return out;
}
