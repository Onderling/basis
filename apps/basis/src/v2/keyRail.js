/**
 * keyRail — the group-key lane: sealed key envelopes as SIGNED SPINE STATEMENTS on the device log.
 *
 * Implements the recorded route (docs/architecture.md §"Consistency & governance" + the three
 * append channels; docs/decisions.md 2026-07-25, re-ratified 2026-08-16): key rotations are spine
 * material — equivocation is an attack (key-splitting: serving different "current" keys to
 * different members), so each key-event rides a per-author chained, circle-signed statement, and
 * two rotations off one parent are a self-verifying fork-proof. The sealed envelope itself is the
 * statement's PAYLOAD, untouched: the pod-client machinery (establish/rotate/fold/open) neither
 * knows nor cares that its events now travel signed.
 *
 * AUTHORITY (the L4 decision-class, receiver-enforced like the rules-update rider):
 *   · `key-establish` (version 1) — the author must hold the ADMIN role (the creator is the
 *     admin at sealing time; founder-authority in ref space, same family as the roster fold).
 *   · `key-rotate` — governed by the circle policy's `rotateKey` class. The recorded default is
 *     `any-admin`: the author must hold the admin role. A circle whose class is STRICTER
 *     (admin-quorum / member-vote) refuses a bare rotation — fail closed — until the rotation
 *     statement can carry its resolving governance decision (the resolve-reference linkage, a
 *     named follow-up). The class hook is injected; absent, the ratified default applies.
 *
 * DISPUTE (the L3 rule, as built for governance): a forked author is DISPUTED and their
 * statements are DISCOUNTED — the projected chain simply stays at the last undisputed head, so
 * members keep sealing under it and the contested version is never adopted. Deny-wins, softly.
 */
import { selfRefIn } from './selfRef.js';
import { makeCircleEntryRail } from './circleEntryRail.js';
import { addressBindsOnRow } from './membershipRail.js';
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';
import { KEY_LANE } from './keyManifest.js';
import { NOT_TAKEN } from '../core/handlers/peerRouter.js';   // a verdict the receive record reads: not taken, so a repeat is handed on again

export const KEY_RAIL_KINDS = ['key-establish', 'key-rotate'];

/** The wire subtype a fanned key statement rides (replaces the retired raw `group-key-event` door). */
export const KEY_STATEMENT_BROADCAST = 'circle-key-statement';

/** The key lane's catch-up pair (pull-all — the chain is one small statement per version). */
export const KEY_CATCHUP_SUBTYPES = Object.freeze({
  request: 'circle-key-catchup-request',
  batch: 'circle-key-catchup-batch',
});

/**
 * WHO MAY ESTABLISH A CIRCLE'S FIRST KEY: a self that holds the ADMIN role on the circle's folded roster (the founder,
 * a co-admin). One rule for both ends: the receivers' key rail refuses a `key-establish` from anyone else, and a device
 * builds its producer's first key only when its own self passes it (a member's device minted its own first key and
 * sealed under it, unreadable to the founder: found 2026-11-14).
 * @param {object|null} row  the self's row on the circle's folded roster (`listGroupMembers`)
 */
export function rowMayEstablishKey(row) { return row?.role === 'admin'; }

/**
 * Whether THIS device's self in a circle may establish its first key (`rowMayEstablishKey` over the folded roster).
 * THREE answers: `true` (may), `false` (the self is on the roster and is not an admin), `null` (CANNOT TELL: the roster
 * could not be read, or does not hold this self yet). A caller treats `null` as it treats a missing key pair: nothing
 * built yet, nothing kept, asked again at the next ask. It never falls to 'may' (a member would mint), nor to 'may not'
 * kept for good (a founder whose first read failed could never mint, and could not post in their own circle).
 * @param {{ callSkill: Function, circleId: string, selfRef: string|null }} a
 * @returns {Promise<boolean|null>}
 */
export async function selfMayEstablishKey({ callSkill, circleId, selfRef }) {
  if (typeof callSkill !== 'function' || !circleId || typeof selfRef !== 'string' || !selfRef) return null;
  try {
    const r = await callSkill('pinboard', 'listGroupMembers', { groupId: circleId });
    const row = (Array.isArray(r?.members) ? r.members : []).find((m) => m && (m.webid ?? m.addr ?? m.ref) === selfRef);
    return row ? rowMayEstablishKey(row) : null;
  } catch { return null; }
}

/**
 * This device's key lane for a circle, as a producer asks it: the key events it holds, and whether that history is here.
 * The restore's hold says the second (restoreHold.js): true on a device that was not restored, in a circle founded here,
 * where the lane's catch-up answered, and where the person said they were alone.
 *
 * THE EVENTS ARE READ FROM THE LANE ITSELF, through the store's one refresh. A catch-up says "answered" while the refresh
 * it started still runs: a producer that looked in the store at that moment found nothing, and made a first key beside
 * the circle's own.
 * @param {{ circleId: string, store: object, rail: object|null, mayChain: ((circleId: string, lane: string) => Promise<boolean>)|null }} a
 *   `store` is the shell's key event store, `rail` the agent's key rail, `mayChain` its `restoreMayChain`; without the
 *   last (an agent without the hold): answered.
 */
export function keyLaneOf({ circleId, store, rail = null, mayChain = null }) {
  return {
    events: async () => { if (rail) await projectKeyEventsIntoStore({ rail, store, circleId }); return store.list(circleId) ?? []; },
    answered: async () => (typeof mayChain === 'function' ? (await mayChain(circleId, KEY_LANE)) === true : true),
    /** Every rotation on the lane: the ADDRESS that signed it, and whom it went to. */
    rotations: async () => (rail ? (await rail.readVerifiedBodies(circleId)).bodies : [])
      .filter((b) => b.kind === 'key-rotate' && Array.isArray(b.payload?.event?.recipients))
      .map((b) => ({ by: b.authorKey ?? null, recipients: b.payload.event.recipients })),
  };
}

/**
 * What a key statement that landed does, on every shell: the store is refreshed from the lane, and the device that owns
 * the circle's key runs its round, so a key that came late is taken over or rotated past at once, not at the next start.
 * @param {{ rail: object|null, store: object, router: { audienceRound: Function } }} a
 * @returns {(circleId: string) => Promise<number>}
 */
export function keyLaneLanded({ rail, store, router }) {
  return async (circleId) => {
    const n = await projectKeyEventsIntoStore({ rail, store, circleId });
    // started, never waited for: the round's own rotation lands here too, and would wait for itself
    Promise.resolve(router?.audienceRound?.(circleId)).catch(() => {});
    return n;
  };
}

/**
 * The key lane's binding — the base roster rule (author key ∈ the ref's proven address set) PLUS
 * the authority rule above. Spineless roster reads, like every binding verifier (no recursion).
 *
 * @param {Function} callSkill
 * @param {{rotateClassFor?: (circleId:string)=>Promise<string>|string}} [opts]
 *   the circle's `rotateKey` decision-class; absent → the ratified default `any-admin`.
 */
const isLiveOn = (row, address) => !!row && (row.circleAddress === address || (Array.isArray(row.circleAddresses) && row.circleAddresses.includes(address)));
const isRetiredOn = (row, address) => Array.isArray(row?.retiredAddresses) && row.retiredAddresses.some((x) => x?.address === address);
const laneOf = (laneStatements, circleId) => {
  try { return typeof laneStatements === 'function' ? (laneStatements(circleId) ?? []) : []; } catch { return []; }
};

/**
 * Does a key version BOUND BY AN ADDRESS NOT RETIRED descend from the statement `hash`, through parents (its author's
 * own `parentHash` and the `deps` it had seen)? Only statements this lane holds count, and each held one passed this
 * lane's binding when it landed. The walk goes through a retired address's statements too (an old chain of several),
 * and succeeds at the first one whose signing address is live on its author's row. A statement the old address signs
 * after its retirement has no such descendant (nothing live builds on a forgery), so it never binds this way.
 * @param {string|null} hash  the statement asked about
 * @param {Array<{body:object}>} statements  the lane's stored statements for the circle
 * @param {Array<object>} members  the folded roster's rows
 */
export function liveVersionDescends(hash, statements, members) {
  if (typeof hash !== 'string' || !hash) return false;
  const children = new Map();   // parent hash → the bodies that name it
  for (const st of statements) {
    const b = st?.body;
    if (!b || typeof b.hash !== 'string') continue;
    for (const p of [b.parentHash, ...(Array.isArray(b.deps) ? b.deps : [])]) {
      if (typeof p !== 'string' || !p) continue;
      if (!children.has(p)) children.set(p, []);
      children.get(p).push(b);
    }
  }
  const rowOfRef = (ref) => members.find((m) => m && (m.webid ?? m.addr ?? m.ref) === ref) ?? null;
  const seen = new Set([hash]);
  const todo = [hash];
  while (todo.length) {
    for (const child of children.get(todo.pop()) ?? []) {
      if (seen.has(child.hash)) continue;
      seen.add(child.hash);
      if (isLiveOn(rowOfRef(child.payload?.authorRef), child.author)) return true;
      todo.push(child.hash);
    }
  }
  return false;
}

export function keyBindingVerifier(callSkill, { rotateClassFor = null, laneStatements = null, onAwaitingDescendant = null, onUnknownAddress = null } = {}) {
  return async ({ author, ref, circleId, kind, payload, atSeq = null, hash = null }) => {
    try {
      // THE FULL READ — spine folded. This asked for the roster `spineless: true` (trail + display
      // only), and that is the right rule for exactly one verifier: the MEMBERSHIP lane's own, where
      // folding would re-enter the fold that is asking. The key lane is a DIFFERENT lane, so there is
      // no cycle — the chain terminates at the membership verifier, which keeps the spineless read.
      // Same correction as F-019 made for the content lanes, and here it is not a nicety:
      //
      // a CARETAKER admin exists only in the FOLD. When the last admin departs, the successor is
      // derived from the log rather than written as a role statement (docs/decisions.md 2026-07-25),
      // so a spineless reader still sees them as a member and refuses their rotations. Measured: the
      // caretaker's own rail took version 2 and the other member's rail held nothing — the caretaker
      // could remove someone but not rotate the key, which is the half that stops the departed
      // opening new content. Backward secrecy silently broken, on a circle that looked administered.
      const r = await callSkill('pinboard', 'listGroupMembers', { groupId: circleId });
      const members = Array.isArray(r?.members) ? r.members : [];
      const row = members.find((m) => m && (m.webid ?? m.addr ?? m.ref) === ref);
      if (!row) return false;
      // A retired admin device's earlier key events stay verifiable (the chain the circle was sealed with
      // must not vanish when the device that established it is revoked): by position (`addressBindsOnRow`), and on this
      // lane also when the live chain builds on them (below): the retirement can reach a device before those versions.
      const byPosition = addressBindsOnRow(row, author, atSeq);
      if (!byPosition && !isRetiredOn(row, author)) {
        // a member of this circle, signed by an address this device does not hold for them: not known YET, perhaps
        if (!isLiveOn(row, author)) { try { onUnknownAddress?.(circleId, hash); } catch { /* the refusal stands */ } }
        return false;
      }
      // The authority rule — receiver-enforced, so a sender cannot pick a weaker one.
      let authorised = false;
      if (kind === 'key-establish') {
        authorised = payload?.event?.version === 1   // an establish IS version 1, by definition
          && rowMayEstablishKey(row);                 // the same rule a device asks before it mints a first key
      } else if (kind === 'key-rotate') {
        let cls = 'any-admin';
        if (typeof rotateClassFor === 'function') {
          try { cls = (await rotateClassFor(circleId)) ?? 'any-admin'; } catch { cls = 'any-admin'; }
        }
        // Stricter classes fail CLOSED until rotations carry their resolving decision.
        authorised = cls === 'any-admin' && row.role === 'admin';
      }
      if (!authorised) return false;   // an undeclared kind never binds (the rail refuses it earlier anyway)
      if (byPosition) return true;
      // A RETIRED ADDRESS'S version, on this lane: it binds when a version bound by a live address descends from it.
      // Not yet: refused for that reason alone, so the rail keeps it and judges it again when a statement lands.
      if (liveVersionDescends(hash, laneOf(laneStatements, circleId), members)) return true;
      try { onAwaitingDescendant?.(circleId, hash); } catch { /* the rail's keeping is its own */ }
      return false;
    } catch { return false; }
  };
}

/**
 * Build the key rail over the device log. Mirrors `makeMembershipRail`. `onUnknownSigner(circleId)` hears that a statement
 * arrived from a member at an address not on their row here, and was refused: a re-keyed member's rotation can arrive
 * before the announcement of the address that signed it. Nothing of the statement is kept; the agent asks the circle
 * again when its roster gains a key (catchUpAfterRefusal.js), or this device would read nothing sealed under it.
 */
export function makeKeyRail({ eventLog, circleIdentityFor, myRef, callSkill, verifyBinding = null, rotateClassFor = null, mayChain = null, onUnknownSigner = null } = {}) {
  const refIn = selfRefIn(myRef);   // in each circle, the self this device is there
  if (typeof circleIdentityFor !== 'function') return null;
  const rail = makeCircleEntryRail({
    mayChain,
    eventLog,
    signerFor: async (circleId) => ({ identity: await circleIdentityFor(circleId), ref: refIn(circleId) }),
    entryKind: KEY_LANE,
    declaredKinds: KEY_RAIL_KINDS,
    // the lane's own statements, for the descent rule: this rail's, read when a statement is verified
    verifyBinding: verifyBinding ?? keyBindingVerifier(callSkill, {
      rotateClassFor,
      laneStatements: (circleId) => rail?.storedStatements(circleId) ?? [],
      onAwaitingDescendant: (circleId, hash) => { if (typeof hash === 'string' && hash) awaitingNow.add(`${circleId}|${hash}`); },
      onUnknownAddress: (circleId, hash) => { unknownNow.add(`${circleId}|${hash}`); },
    }),
  });
  if (!rail) return rail;
  // A RETIRED ADDRESS'S VERSION REFUSED ONLY FOR WANT OF A LIVE DESCENDANT HERE is kept, in memory, and judged again each
  // time a statement lands: its descendant can arrive after it (a chain of several old versions binds from its newest
  // back, one per landing). Never stored until it binds, so nothing reads it before; lost with a restart, when the
  // lane's catch-up brings it again. Bounded per circle: the oldest kept goes first.
  const awaitingNow = new Set();                      // `${circleId}|${hash}` the verifier just reported
  const unknownNow = new Set();                       // …and here, for an address not on the member's row; only an ARRIVAL is told on
  const kept = new Map();                             // circleId → Map(hash → statement)
  const baseIngest = rail.ingest;
  async function judgeKeptAgain(circleId) {
    const here = kept.get(circleId);
    for (let landed = true; landed && here?.size;) {
      landed = false;
      for (const [hash, statement] of [...here]) {
        const r = await baseIngest(circleId, statement);
        if (r?.ok) { here.delete(hash); landed = true; }
      }
    }
  }
  rail.ingest = async (circleId, statement) => {
    const hash = statement?.body?.hash;
    const key = `${circleId}|${hash}`;
    awaitingNow.delete(key); unknownNow.delete(key);
    const r = await baseIngest(circleId, statement);
    const unknown = unknownNow.delete(key);
    if (!r?.ok) {
      if (unknown) { try { onUnknownSigner?.(circleId); } catch { /* the next catch-up remains */ } }
      if (awaitingNow.delete(key)) {
        const here = kept.get(circleId) ?? new Map();
        here.set(hash, statement);
        while (here.size > KEY_KEPT_PER_CIRCLE) here.delete(here.keys().next().value);
        kept.set(circleId, here);
      }
      return r;
    }
    kept.get(circleId)?.delete(hash);
    if (!r.existed) await judgeKeptAgain(circleId);
    return r;
  };
  rail.keptAwaitingDescendant = (circleId) => [...(kept.get(circleId)?.keys() ?? [])];
  return rail;
}

/** How many refused retired-address versions the key rail keeps per circle while their live descendant has not landed.
 *  A circle holds a few versions per re-key. The bound is also the COST per landing: each landing judges every kept
 *  statement again, each with a full roster read, and a holder of a retired key can keep the set full. */
export const KEY_KEPT_PER_CIRCLE = param({ key: 'keys.keptAwaitingDescendantPerCircle', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 16 });

/**
 * The emit half the key-event SINK calls: wrap a raw key-event as a signed lane statement and
 * append it (the device log IS the local record — the projection below feeds the fold's store).
 * Returns the statement for the sink to fan, or null when no circle signer resolves.
 */
export function makeKeyEmitter({ rail }) {
  if (!rail) return null;
  return async function emitKeyStatement(circleId, event) {
    if (!event || !Number.isInteger(event.version)) return null;
    const kind = event.version === 1 ? 'key-establish' : 'key-rotate';
    const res = await rail.append(circleId, {
      kind,
      subject: `v${event.version}`,
      // The raw sealed key-event rides as-is — the fold's input, byte-identical to what the
      // sealing machinery emitted. Nothing here can read it; nothing here needs to.
      payload: { event },
    });
    return res?.statement ?? null;
  };
}

/** The receive half: verify-and-land a fanned key statement at the rail. Mirrors the other lanes. */
/** `onLanded(circleId, statement, fromPeerAddr)` fires once per NEW statement — the sibling carry's seam. */
export function makeKeyPeerHandler({ rail, onChange = null, onLanded = null }) {
  return async function handleKeyStatement(fromAddr, payload) {
    if (!payload || payload.subtype !== KEY_STATEMENT_BROADCAST) return NOT_TAKEN;
    const { circleId, event: statement } = payload;
    if (typeof circleId !== 'string' || !circleId || !statement) return NOT_TAKEN;
    try {
      const r = await rail.ingest(circleId, statement);
      if (r?.ok && !r.existed && typeof onChange === 'function') { try { onChange(circleId); } catch { /* observer */ } }
      if (r?.ok && !r.existed && typeof onLanded === 'function') {
        try { await onLanded(circleId, statement, fromAddr); } catch { /* side effects are best-effort */ }
      }
      return r?.ok ? undefined : NOT_TAKEN;   // a refusal stays retryable (see the membership handler)
    } catch { return NOT_TAKEN; /* refusal is silent — catch-up reconciles */ }
  };
}

/**
 * THE PROJECTION — the circle's key-events, folded from VERIFIED lane bodies with the L3
 * discount applied PREFIX-PRESERVING: a fork-proof proves dishonesty FROM THE FORK POINT — the
 * shared prefix below it is signed into BOTH halves by the forker themselves, the one thing even
 * the equivocator agrees on. So a disputed author keeps their statements up to the fork's shared
 * parent and loses everything at and after it: the chain stays at the LAST UNDISPUTED HEAD (the
 * recorded rule, literally) — a contested rotation never becomes anyone's current key, and the
 * circle keeps reading and sealing at the last honest version instead of going dark entirely.
 * The result feeds `foldKeyEvents`/`readKeyChain` unchanged; `createKeyEventStore` consumers
 * refresh their store from this (replace-not-patch — see `projectKeyEventsIntoStore`).
 */
export async function keyEventsFromRail(rail, circleId) {
  if (!rail) return [];
  const { bodies } = await rail.readVerifiedBodies(circleId);
  const laneBodies = bodies.filter((b) => KEY_RAIL_KINDS.includes(b.kind) && b.payload?.event);
  // Fork points per author: a parent two statements share marks the split. Everything from that
  // parent's CHILDREN onward is contested; the parent itself and its ancestry are the agreed prefix.
  const forkParentsByAuthor = new Map();   // author → Set(shared parentHash)
  const seen = new Map();                  // `${author}|${parent}` → count
  // Fork detection is per SIGNING KEY (`authorKey`), not per member: a member's devices each chain from
  // their own key, and two chains starting from nothing are two devices, not one author forking. Keying by
  // the member made every second device's establish look like a fork of the first's and discounted BOTH —
  // hidden until a retired device's chain stopped being dropped (2026-09-05).
  const keyOf = (b) => b.authorKey ?? b.author;
  for (const b of laneBodies) {
    const k = `${keyOf(b)}|${b.parentHash ?? ''}`;
    const n = (seen.get(k) ?? 0) + 1;
    seen.set(k, n);
    if (n > 1) {
      const set = forkParentsByAuthor.get(keyOf(b)) ?? new Set();
      set.add(b.parentHash ?? '');
      forkParentsByAuthor.set(keyOf(b), set);
    }
  }
  // Walk each disputed author's own chain from its root; KEEP only what the walk reaches clean
  // (the agreed prefix, up to but excluding the fork's children). A statement the walk cannot
  // place — its local ancestry is missing — drops too: unknown position on a forked chain is
  // contested until the chain fills in (conservative; the catch-up's pull-all fills gaps).
  const keptOfDisputed = new Set();
  for (const [author, forkParents] of forkParentsByAuthor) {
    const byParent = new Map();            // parentHash → [bodies] (this author only)
    for (const b of laneBodies) {
      if (keyOf(b) !== author) continue;
      const p = b.parentHash ?? '';
      byParent.set(p, [...(byParent.get(p) ?? []), b]);
    }
    const walk = (parentKey) => {
      if (forkParents.has(parentKey)) return;   // the fork point: its children are the contested halves
      for (const b of (byParent.get(parentKey) ?? [])) {
        keptOfDisputed.add(b.hash);
        walk(b.hash);
      }
    };
    walk('');
  }
  // CHAIN ORDER, not arrival order. The fold collapses same-version re-issues LAST-WINS, so the order this
  // returns decides which re-issue is current. A device that catches up receives statements in whatever
  // order the peer stored them — newest-first, as it happens — so ordering by arrival let an OLDER
  // re-issue (fewer recipients) clobber the newer one on every catch-up (found 2026-09-04: an enrolled
  // device was granted, received the grant, and still held the pre-grant version). Each author's
  // statements chain by parent hash; their depth in that chain is the order the author meant.
  const kept = laneBodies.filter((b) => !forkParentsByAuthor.has(keyOf(b)) || keptOfDisputed.has(b.hash));
  const byHash = new Map(kept.map((b) => [b.hash, b]));
  const depth = new Map();
  const depthOf = (b) => {
    if (depth.has(b.hash)) return depth.get(b.hash);
    depth.set(b.hash, 0);   // cycle guard
    const parent = b.parentHash ? byHash.get(b.parentHash) : null;
    const d = parent ? depthOf(parent) + 1 : 0;
    depth.set(b.hash, d);
    return d;
  };
  return kept
    .map((b, i) => ({ b, i, d: depthOf(b) }))
    // ties (two statements at one depth) by hash, never by reading order: the last one wins the fold, and the same set must
    // fold the same on every device
    .sort((x, y) => (x.d - y.d) || String(x.b.hash ?? '').localeCompare(String(y.b.hash ?? '')) || (x.i - y.i))
    .map(({ b }) => b.payload.event);
}

/**
 * Refresh a `createKeyEventStore` from the lane — the store is the lane's materialised head,
 * REPLACED wholesale so a version a later fork-proof discounts disappears from it too (an
 * additive record could never take a contested version back).
 */
export async function projectKeyEventsIntoStore({ rail, store, circleId }) {
  if (!rail || !store || typeof store.replaceCircle !== 'function') return 0;
  // ONE REFRESH AT A TIME PER STORE AND CIRCLE, AND THE LAST READ IS THE NEWEST. The store is replaced with what a
  // refresh READ, and the read is slow (every statement is verified): a refresh asked by a catch-up batch could read
  // the lane, a rotation be written and refreshed, and the first one then land and put the older list back, with
  // nothing to refresh again; the device then held no key for what was sealed next. So a refresh asked while one
  // runs does not read beside it: the running one reads once more when it is done, after everything asked so far.
  // A version the lane no longer shows (a discounted fork) still leaves the store: it is still replaced, not merged.
  let byCircle = refreshes.get(store);
  if (!byCircle) { byCircle = new Map(); refreshes.set(store, byCircle); }
  const running = byCircle.get(circleId);
  if (running) { running.again = true; return running.done; }
  const flight = { again: false, done: null };
  flight.done = (async () => {
    try {
      let n = 0;
      do { flight.again = false; n = store.replaceCircle(circleId, await keyEventsFromRail(rail, circleId)); } while (flight.again);
      return n;
    } finally { byCircle.delete(circleId); }
  })();
  byCircle.set(circleId, flight);
  return flight.done;
}
const refreshes = new WeakMap();   // store → Map(circleId → the refresh in flight)

export default makeKeyRail;
