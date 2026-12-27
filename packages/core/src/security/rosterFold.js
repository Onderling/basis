/**
 * rosterFold — fold a circle's SPINE membership statements into the roster HEAD (who is a member, who is admin).
 *
 * This is the membership head over the spine chain (see spineStatement.js): a pure, DETERMINISTIC projection so
 * every peer that holds the same statements computes the SAME roster (principle 10 — what must be agreed is
 * folded identically everywhere), and a partition simply diverges then re-converges as statements propagate
 * (principle 2 — an append-only peer log; "verwijderen kun je vragen, niet afdwingen": eviction is a folded
 * request, not instant global enforcement). No wall-clock — a deterministic causal order + authority-at-fold-
 * point + deny-wins is enough for safe + convergent membership. See PLAN-membership-on-the-log.md §8.
 *
 * The order is the deps-DAG causal order (DESIGN-log-ordering-unification §2–4). Each statement's causal DEPTH
 * is its longest path over the multi-parent DAG — its author's own `parentHash` chain UNION its `deps` (the
 * cross-author frontier the author had SEEN). That depth IS the Lamport scalar derived from the DAG (max over
 * all parents + 1); folding by (depth, author, hash) linearises the log the SAME way on every peer, and the DAG
 * says which adjacent acts were genuinely CONCURRENT (same depth) so deny-wins fires only there. Because a
 * cross-author edge raises depth, a promoted non-founder's later evict folds AFTER its own promotion (so it has
 * authority), and a past eviction folded before a later demotion of its evictor stays applied (deny-wins falls
 * out of the order — no separate "was it before?" test). An equivocating author (two statements off one
 * `parentHash` — including same content but a different frontier, since deps is bound in the hash) is REMOVED at
 * the fork's causal depth: what it signed before the fork stands, nothing it signs from there counts (Frits
 * 2026-09-25 — it used to be discounted wholesale, which took down every member an admin had ever admitted).
 *
 * Statements in are the VERIFIED spine bodies (verifySpine passed): `{ kind, circleId, subject, author,
 * parentHash, hash, payload? }`, kind ∈ 'join' · 'leave' · 'evict' · 'role' (payload `{ role:'admin'|'member' }`).
 */
import { verifyJoinPair } from '../identity/joinPair.js';
import { foundingGivesId } from '../identity/foundingId.js';


import { parentsOf } from './authorChain.js';

/** Kinds this fold understands; anything else is ignored (a future kind folds where its own head does). */
import { hashHex } from '../hashHex.js';
import { RAIL_PAYLOAD_FIELDS } from './spineStatement.js';

/**
 * THE caretaker succession order — one implementation, exported so nothing computes a second one.
 *
 * A deterministic shuffle of the candidates seeded by the departing admin's final event hash:
 * `hashHex(seed|candidate)` ascending, ties broken on the candidate itself. Every replica computes
 * the same order from the same log, which is the whole point — a locally-rolled pick would diverge
 * and the FIX would itself be a fork (docs/decisions.md 2026-07-25).
 *
 * KEYED ON THE MEMBER REF, not the per-circle address the decision names. The fold speaks refs and
 * holds no address map; in basis the ref IS the derived signing key, so they coincide, and where
 * they do not the ref is the identifier every replica provably shares — agreeing-without-forking is
 * the property the decision cares about. Grinding an identifier to win buys nothing either way: the
 * seed is a departure hash nobody can know before joining.
 *
 * @param {string[]} candidates
 * @param {string} seed  the departing admin's final event hash
 * @returns {string[]} the candidates, in succession order
 */
export function caretakerOrder(candidates, seed) {
  return (Array.isArray(candidates) ? candidates : [])
    .filter((c) => typeof c === 'string' && c)
    .map((ref) => ({ ref, key: hashHex(`${String(seed)}|${ref}`) }))
    .sort((x, y) => (x.key < y.key ? -1 : x.key > y.key ? 1 : (x.ref < y.ref ? -1 : 1)))
    .map(({ ref }) => ref);
}

const MEMBERSHIP_KINDS = new Set(['join', 'leave', 'evict', 'role', 'rules-accept', 'member-props']);
/** `member-props` — the fields a member may say about THEMSELVES (2026-09-21). Anything else on the statement — a role,
 *  an address, a key — is an admin-owned or ceremony-owned fact, and a statement naming one is refused WHOLE: a
 *  partial acceptance would let a stray field ride a harmless one. `authorRef` is the self-only proof, not a field. */
// `personaProperties` (2026-09-22, step two): the persona's RELEASE for this circle — coarse, reveal-gated, media by sealed
// reference — as one map that wins whole (a key that leaves the release leaves the row; `{}` clears). It rides the same
// self-subject statement, so the admin-mediated side wire for it could be retired.
/**
 * What a member may say about THEMSELVES. The kernel owns this list because the kernel is where it BINDS —
 * a statement naming anything else is refused whole, on every receiver, whatever app version wrote it. The
 * writer in `@onderling/circles` imports it rather than keeping its own: it had a second frozen copy that
 * called itself "one place, shared with the fold's allowlist", and it went stale the moment a field landed.
 */
export const MEMBER_PROPS_FIELDS = Object.freeze(['handle', 'displayName', 'avatarRef', 'personaProperties', 'kind']);

/**
 * What kind of member this is, as the member says it (`member-props.kind`, 2026-10-04): a person, or a FUNCTION — a
 * household bot on its own node says so on its row, the circle paints it a bot and a person's local assistant stays
 * quiet for its name. Self-said, not an authority: a person who says `function` only silences their own name. The same
 * two words a profile record holds (`PROFILE_KINDS` in agent-registry is this list).
 */
export const MEMBER_KINDS = Object.freeze(['person', 'function']);

/**
 * The most an inline face thumbnail may be. See the note at its use: the picture itself lives behind the blob
 * gateway, but the SEALING LINE carries a small preview inline, and this lane keeps every statement for ever.
 */
export const FACE_THUMB_MAX_CHARS = 4096;

/** A released picture is within the cap, or there is no picture to check. Anything malformed is not a face. */
function faceThumbWithinCap(pic) {
  if (pic == null) return true;                                   // no picture disclosed — nothing to cap
  if (!pic || typeof pic !== 'object' || Array.isArray(pic)) return false;
  const src = (pic.type === 'media' && pic.source && typeof pic.source === 'object') ? pic.source : pic;
  const thumb = src?.enc?.thumb;
  if (thumb == null) return true;                                 // a ref with no inline preview is fine
  return typeof thumb === 'string' && thumb.length <= FACE_THUMB_MAX_CHARS;
}
const MEMBER_PROPS_FIELD_SET = new Set(MEMBER_PROPS_FIELDS);

const isPlainMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * Authors that equivocated (two statements off the same parent with different content), each with the statements
 * that FORM its fork — the siblings off the shared parent. `author → Set<hash>`.
 */
function equivocators(stmts) {
  // A chain is PER SIGNING KEY, never per person: a member's devices each sign with their own per-circle key and
  // each chains from its own head (`circleEntryRail.authorHead`), so two of one person's devices both signing a
  // first statement in a circle both have a null parent — honest concurrency, not a fork. The rail hands the
  // signing key beside the resolved ref as `authorKey`; a body without one (the legacy store path, one key per
  // person) forks by its author as before. The REMOVAL a fork causes is still by ref: the person whose key forked.
  const byParent = new Map();   // `${signing key}\n${parentHash}` → first hash seen
  const forks = new Map();
  for (const s of stmts) {
    const key = `${s.authorKey ?? s.author}\n${s.parentHash ?? ''}`;
    const prev = byParent.get(key);
    if (prev === undefined) byParent.set(key, s.hash);
    else if (prev !== s.hash) {
      if (!forks.has(s.author)) forks.set(s.author, new Set());
      forks.get(s.author).add(prev).add(s.hash);
    }
  }
  return forks;
}

/**
 * WHERE `b` STANDS AGAINST `a` in the lane's own causal order (the deps-DAG: each statement's `parentHash` chain union its
 * `deps`), the same answer on every device that holds both: 'after' when `a` is an ancestor of `b`, 'before' when `b` is an
 * ancestor of `a`, 'same' for one statement, 'concurrent' when neither reaches the other, and null when either is not in
 * `statements` (it cannot be placed). Never a wall clock, never the fold's depth tiebreak: equal or greater depth does not
 * make an act later, only an ancestry path does.
 * @param {Array<object>} statements
 * @param {string} a  a statement hash
 * @param {string} b  a statement hash
 * @returns {'after'|'before'|'same'|'concurrent'|null}
 */
export function causalPlace(statements, a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return null;
  const byHash = new Map((Array.isArray(statements) ? statements : []).filter((s) => s && typeof s.hash === 'string').map((s) => [s.hash, s]));
  if (!byHash.has(a) || !byHash.has(b)) return null;
  if (a === b) return 'same';
  const reaches = (from, target) => {   // is `target` an ancestor of `from`?
    const seen = new Set();
    const stack = [from];
    while (stack.length) {
      const h = stack.pop();
      if (h === target) return true;
      if (seen.has(h)) continue;
      seen.add(h);
      const s = byHash.get(h);
      if (s) for (const p of parentsOf(s)) if (!seen.has(p)) stack.push(p);
    }
    return false;
  };
  if (reaches(b, a)) return 'after';
  if (reaches(a, b)) return 'before';
  return 'concurrent';
}

/**
 * IS THIS MEMBER IN, AFTER THE ADMISSION A KEY CHANGE FOLLOWS? Decided from a roster fold and the statements it was
 * given (the key router's question, pinboard `memberStatus`). 'in' only when the subject is on the FOLDED roster (the fold
 * admitted them: its gates, the author's authority, deny-wins at a depth) and no exit of theirs comes after the admission;
 * 'out' when their last exit comes AFTER it (by ancestry, `causalPlace`); null when it cannot be said:
 *   - a named admission that is not a `join` of THIS subject (another statement, another member's join);
 *   - a join the fold did not admit (an author who may not admit, a redemption row not arrived yet, a removal that won
 *     at the same depth) with no exit after it: not on the roster, so not 'in';
 *   - an exit concurrent with the admission, or an admission or exit this device does not hold.
 * With no admission named: the subject's last join that took effect; a subject on the roster with NO join at all was
 * admitted by the circle's creation or its seed (a founder, a seeded member) and is 'in'. Once such a member is removed
 * the answer is null, not 'out' (there is no admission to place the exit after): safe, the change is not made.
 * @param {{ folded: object, statements: Array<object>, webid: string, after?: (string|null) }} a
 * An 'in' names the admission it was judged by (`admission`, the join's hash; null where there is none), so a caller can
 * tell one stay of a member from the next.
 * @returns {{ status: ('in'|'out'|null), admission?: (string|null), reason?: string }}
 */
export function memberStatusFrom({ folded, statements = [], webid, after = null } = {}) {
  if (!folded || typeof webid !== 'string' || !webid) return { status: null, reason: 'no-fold' };
  const onRoster = Array.isArray(folded.members) && folded.members.includes(webid);
  if (after) {
    const named = statements.find((s) => s?.hash === after);
    if (!named) return { status: null, reason: 'admission-not-folded' };
    if (named.kind !== 'join' || named.subject !== webid) return { status: null, reason: 'not-their-join' };
  }
  const admission = after ?? folded.lastJoinBy?.[webid] ?? null;
  const exit = folded.lastExitBy?.[webid] ?? null;
  if (!admission) return onRoster && !exit ? { status: 'in', admission: null } : { status: null, reason: 'no-admission' };
  if (!exit) return onRoster ? { status: 'in', admission } : { status: null, reason: 'not-admitted' };
  const place = causalPlace(statements, admission, exit);
  if (place === 'after') return { status: 'out' };
  if (place === 'before') return onRoster ? { status: 'in', admission } : { status: null, reason: 'not-admitted' };
  return { status: null, reason: place === 'concurrent' ? 'concurrent' : 'exit-not-held' };
}

/**
 * Causal depth of each statement over the deps-DAG: its longest path from a root along ALL its parents — the
 * author's own `parentHash` chain UNION its `deps` (the cross-author frontier). This is the Lamport scalar the
 * DAG induces (max over present parents + 1), so a cross-author causal edge raises depth and a genuinely
 * concurrent act keeps an equal depth. A parent NOT present (a gap under partition) is skipped, so the fold
 * stays deterministic on whatever set a peer holds and converges when the gap fills.
 */
function depthOf(stmts) {
  const byHash = new Map(stmts.map((s) => [s.hash, s]));
  const memo = new Map();
  const inProgress = new Set();
  const depth = (s) => {
    if (memo.has(s.hash)) return memo.get(s.hash);
    if (inProgress.has(s.hash)) return 0;   // cycle guard (a forged parent-loop counts as a root)
    inProgress.add(s.hash);
    const parents = parentsOf(s).map((h) => byHash.get(h)).filter(Boolean);
    const d = parents.length ? 1 + Math.max(...parents.map(depth)) : 0;
    inProgress.delete(s.hash);
    memo.set(s.hash, d);
    return d;
  };
  const out = new Map();
  for (const s of stmts) out.set(s.hash, depth(s));
  return out;
}

/**
 * What a membership act RESTS ON, for its signer to name in `deps`: the latest admission or exit and the latest role of
 * the person it is about and of the person who signs it. The fold skips a parent it does not hold, so an act chained only
 * to its author's previous statement sits at the start of the lane when that one never arrived: a leave before the join it
 * ends, a removal before its author's rank. Named here, the order no longer hangs on a statement in between. They are
 * ancestors already, so on a device that holds everything no depth changes.
 * @param {Array<object>} bodies  the lane's statement bodies the signer holds
 * @param {{kind: string, subject: string, ref: string}} act  `ref`: the member the signer is
 * @returns {string[]} statement hashes; empty for a kind that changes nobody's standing
 */
export function membershipGrounds(bodies, { kind, subject, ref } = {}) {
  const standing = ['join', 'leave', 'evict', 'role'];
  if (!standing.includes(kind)) return [];
  const list = (Array.isArray(bodies) ? bodies : []).filter((b) => typeof b?.hash === 'string');
  const depth = depthOf(list);
  const latest = new Map();   // person + (role | in-or-out) → the deepest such statements (concurrent ones all)
  for (const b of list) {
    if (!standing.includes(b.kind) || (b.subject !== subject && b.subject !== ref)) continue;
    const key = `${b.kind === 'role' ? 'role' : 'place'}\n${b.subject}`;
    const had = latest.get(key);
    const d = depth.get(b.hash);
    if (!had || d > had.d) latest.set(key, { d, hashes: [b.hash] });
    else if (d === had.d) had.hashes.push(b.hash);
  }
  return [...new Set([...latest.values()].flatMap((x) => x.hashes))];
}

/**
 * Fold spine membership statements into the roster head.
 *
 * @param {Array<object>} statements  VERIFIED spine bodies (verifySpine passed) for ONE circle.
 * @param {object} [opts]
 * @param {Record<string, string>} [opts.founderKinds]  a founder's kind from its own VERIFIED creation statement
 *   (`{ <founder>: 'function' }` when a function profile founded); returned as `kinds` with the admin-authored joins'
 * @param {Array<string>} [opts.founders]  the circle's creators — admin + member by construction, and
 *   the fold's starting authority. They are **not evictable**: you cannot be put out of a circle you
 *   made. They ARE demotable once another admin exists (Frits, 2026-08-23), so a founder who steps
 *   back hands over rather than holding the circle open forever; the last-admin rule is what supplies
 *   the "once another admin exists" half.
 * @param {{ members?: string[], admins?: string[] }} [opts.seed]  the roster the spine folds ON TOP OF — the
 *   pre-spine materialised HEAD at cutover (the current trail-derived roster). Seed members/admins are the
 *   starting state; UNLIKE founders they are ordinary members (evictable, demotable). Absent (the default) the
 *   fold starts from the founders alone, exactly as before — so pure-spine callers are unchanged.
 * @param {(statement: object, ctx: {admins: Set<string>}) => boolean} [opts.governedGate]  the circle's "who decides" at
 *   the receiver: asked for another person's `evict` / `role` (never a person's own acts); false → it does not take
 *   effect. Absent → unchanged (the kernel holds no policy).
 * @param {{ versions?: string[]|Set<string> }} [opts.rulesGate]  RULES-GATED JOINS (task #80, sitting-A
 *   decision). When present, a `join` folds ONLY if its signed payload carries a non-empty
 *   `rulesAccepted` string — and, when `versions` is a non-empty set, one that is IN it (the set of
 *   rules-doc versions this circle has ever had; acceptance of a then-current version stays valid
 *   forever). Deny-favouring both ways: no acceptance → the join does not fold, on every device
 *   independently — the statement stays on the log as evidence, the joiner lands on nobody's roster.
 *   Founders and seed members never fold via `join`, so the gate cannot touch them. Absent (the
 *   default), joins fold exactly as before — the projector opts in, the kernel stays pure.
 * @param {Array<object>|null} [opts.unheardJoins]  joins the host does not hand in because their author's key forked; they
 *   admit nobody, and say only what their subject brought (`joinPairs`)
 * @returns {{ members: string[], admins: string[], rulesAccepted: Record<string,string>, handles: Record<string,string>,
 *   adminProvenance: Record<string,string>, caretakerAcknowledged: Record<string,string> }}
 *   sorted members/admins for a stable, comparable result, plus each member's latest accepted
 *   rules version (from the join's payload, superseded by later `rules-accept` statements — the
 *   per-member "accepted v1, current v2" visibility rides this map), plus HOW each admin holds it:
 *   `'founder'` · `'role'` · `` `caretaker:<hash>` `` (see the note where `adminVia` is built), plus
 *   which caretakers have SIGNED for their own appointment (`caretakerAcknowledged`: ref → seed hash).
 */
export function foldRoster(statements, { founders = [], seed = null, rulesGate = null, founderKinds = {}, governedGate = null, unheardJoins = null } = {}) {
  // THE GOVERNED GATE (the circle's "who decides" at the receiver): the host may hand one predicate, asked for another
  // person's `evict` and `role` only, with the admins at THIS depth; a statement it refuses does not take effect. Never
  // asked for a person's own acts (a self-leave, stepping down from one's own admin role, the caretaker's
  // acknowledgement). Absent: the fold is what it was; the kernel holds no policy.
  const governed = (s, admins) => typeof governedGate !== 'function' || governedGate(s, { admins }) === true;
  const shaped = (Array.isArray(statements) ? statements : []).filter(
    (s) => s && typeof s === 'object'
      && typeof s.author === 'string' && typeof s.subject === 'string' && typeof s.hash === 'string',
  );
  const stmts = shaped.filter((s) => MEMBERSHIP_KINDS.has(s.kind));

  // FROM THE FORK ONWARD (Frits 2026-09-25, L131). A fork proves the key can no longer be trusted — almost always a
  // stolen key — from the fork on; it does not undo what the key did before. So the author's statements at or past
  // the fork's causal depth are discounted, those before it stand (the people an admin admitted in March do not fall
  // off every roster in September), and the fork itself acts as a REMOVAL of the author at that depth (below). It
  // used to discount every statement the author ever signed. Depth is measured over ALL statements, so where the fork
  // sits does not depend on what is dropped; with no fork this is the same depth as before. ALL means every
  // statement handed in, not only the membership kinds: a role change whose parent is an address revocation
  // or a person-key announcement comes after what that parent came after. Taken over the membership kinds
  // alone, such a parent counted as missing, the change sat at depth 0, and the promotion it undid won.
  const forks = equivocators(stmts);
  const depth = depthOf(shaped);
  const forkAt = new Map();      // author → the causal depth of their fork (the shallowest forked sibling)
  const forkSeed = new Map();    // author → the fork's smallest sibling hash: the same name for the removal everywhere
  for (const [author, hashes] of forks) {
    let at = Infinity; let seedHash = null;
    for (const h of hashes) {
      const d = depth.get(h) ?? Infinity;
      if (d < at) at = d;
      if (seedHash === null || h < seedHash) seedHash = h;
    }
    forkAt.set(author, at);
    forkSeed.set(author, seedHash);
  }
  // THE WAY BACK AFTER A FORK (Frits 2026-12-04). An admission of the forked person signed by SOMEONE ELSE, causally
  // past the fork, that names the address it admits (`payload.circleAddress`: the joiner's proven address, as an
  // admin's join from a redeem carries it) gives the person's voice back for what THAT address signs after the
  // admission. The forked key stays dead: an admission naming a key that signed the fork gives it nothing, and the
  // person cannot name their own way back. Matched on the signing key the rail hands beside the ref (`authorKey`).
  //
  // DECIDED INSIDE THE ORDERED FOLD: only an admission the fold ACCEPTS gives the voice back (recorded where the join
  // folds, below), so a join the fold refuses (a plain member's, a removed person's) names nothing. A statement past
  // its author's fork is weighed at its own depth, after every shallower admission has been decided.
  //
  // PER SIGNING KEY, a key that forks is dead from its own fork on: the original key at the first fork, and an
  // address given back that forks in turn from that fork. The second fork removes the person again (as the first
  // did), but only when it is an address the circle was hearing; a dead key forking again changes nothing.
  const keyForkAt = new Map();   // `${author}\n${signing key}` → the causal depth of that key's first fork
  const keyForkSeed = new Map(); // the same key → its smallest forked sibling hash
  for (const [author, hashes] of forks) {
    for (const st of stmts) {
      if (st.author !== author || !hashes.has(st.hash)) continue;
      const k = `${author}\n${st.authorKey ?? st.author}`;
      const d = depth.get(st.hash) ?? Infinity;
      if (!keyForkAt.has(k) || d < keyForkAt.get(k)) keyForkAt.set(k, d);
      if (!keyForkSeed.has(k) || st.hash < keyForkSeed.get(k)) keyForkSeed.set(k, st.hash);
    }
  }
  const admittedAt = new Map();  // `${person}\n${address}` → the depth of the first ACCEPTED admission naming it
  const pastFork = (s) => forkAt.has(s.author) && (depth.get(s.hash) ?? 0) >= forkAt.get(s.author);
  // heard: an accepted admission named this address at a shallower depth, and the address has not forked by now
  const voiced = (s) => {
    if (!pastFork(s)) return true;
    const k = `${s.author}\n${s.authorKey ?? s.author}`;
    const at = depth.get(s.hash) ?? 0;
    const admitted = admittedAt.get(k);
    return admitted !== undefined && at > admitted && !(keyForkAt.get(k) <= at);
  };
  // Deterministic total order: causal depth (parents before children), then author, then hash.
  const byPlace = (a, b) =>
    (depth.get(a.hash) - depth.get(b.hash)) || (a.author < b.author ? -1 : a.author > b.author ? 1 : 0)
    || (a.hash < b.hash ? -1 : a.hash > b.hash ? 1 : 0);
  const ordered = [...stmts].sort(byPlace);

  const founderSet = new Set(founders.filter((f) => typeof f === 'string' && f));
  // WHAT EACH MEMBER BROUGHT WHEN THEY JOINED (identity/joinPair.js): whose phrase may speak for them, and their first
  // person key. The FIRST that counts decides, a later one changes neither. What counts: a founder's own creation (a
  // member's `create` founds nothing), or a join the fold ACCEPTED (below) that somebody else signed. Never a join its
  // own subject signed: the member's lost device can sign that one, at any place in the lane it likes.
  const joinPairs = Object.create(null);
  const takePair = (s) => {
    if (joinPairs[s.subject]) return;
    const pair = verifyJoinPair(s.payload?.joinPair, { circleId: s.circleId, memberWebid: s.subject });
    if (pair) joinPairs[s.subject] = { ...pair, hash: s.hash };
  };
  // A FOUNDER'S PAIR is the one from the creation whose facts give the circle's id (foundingId.js): a lost device of the
  // founder can write a second creation, at any place in the lane, carrying a pair of its own (signed by the member key it
  // holds), but it cannot make that pair's facts give the id. Every other creation of the founder sets nothing.
  const founderCreates = shaped.filter((x) => x.kind === 'create' && x.author === x.subject && founderSet.has(x.author)).sort(byPlace);
  for (const s of founderCreates) {
    const p = verifyJoinPair(s.payload?.joinPair, { circleId: s.circleId, memberWebid: s.subject });
    if (p && typeof p.nonce === 'string' && foundingGivesId(s.circleId, { founder: s.subject, commitment: p.commitment, personKey: p.personKey, nonce: p.nonce })) takePair(s);
  }
  // a member's KIND — 'function' only, from the statement that admitted it: a founder's own creation (handed in by the
  // caller from the verified \`create\` statement, as the founders are), or an admin-authored join (below)
  const kinds = {};
  for (const [who, k] of Object.entries(founderKinds ?? {})) if (founderSet.has(who) && k === 'function') kinds[who] = 'function';
  const asKeys = (xs) => (Array.isArray(xs) ? xs.filter((x) => typeof x === 'string' && x) : []);
  // Seed = the pre-cutover roster the spine deltas fold onto. Founders are always in both sets; seed members
  // start IN but are ordinary (evictable) — a later evict/leave in the spine removes them like any member.
  const members = new Set([...founderSet, ...asKeys(seed?.members)]);
  const admins  = new Set([...founderSet, ...asKeys(seed?.admins)]);
  const everAdmin = new Set(admins);   // who may have let somebody in, whatever came of them later (see the pairs, at the end)
  const rulesAccepted = Object.create(null);   // subject → latest accepted rules version (fold-ordered)
  // subject → the handle they presented on their latest folded join. The redemption row that also carries it
  // reaches only the device that admitted them; the join reaches every device, so this is where the others
  // learn what to call a member (walked 2026-09-14: everyone but the admin saw `peer-…`).
  const handles = Object.create(null);
  // subject → the kind of their LATEST exit, in the fold's own order: `leave` (their own) or `evict` (an admin's, or a
  // fork's removal). Kept when they are back — membership answers "in or out"; this answers "how did they last go",
  // which a rejoin on an invite they hold is decided by (left → may; removed → needs a new invite).
  const lastExit = Object.create(null);
  const usedRedemptions = new Map();   // subject → the redemption rows their joins have named (a redemption admits once)
  // subject → the HASH of the statement that made their latest exit, in the same fold order (a fork's removal: the
  // forked sibling it was seeded from). With `causalPlace` a reader can ask "did this exit come AFTER that admission?"
  const lastExitBy = Object.create(null);
  // subject → the HASH of their latest join that took effect (the admission a key grant follows when it names none)
  const lastJoinBy = Object.create(null);
  // subject → { displayName?, avatarRef? } — what a member has said about themselves (`member-props`, 2026-09-21).
  // The handle lives in `handles` (one map for the join's and the later change); these are the rest.
  const props = Object.create(null);
  // SUPERSESSION (L121, 2026-09-24). This lane keeps every statement for ever (`RETAIN.RECORD`), so a member who
  // changes their face weekly grows every device's log by a thumb a week, for the life of the circle. The fold
  // itself decides which `member-props` statements are DEAD: accepted, setting NO handle, and every field they
  // set overwritten by a LATER accepted statement of the same subject. Dropping those changes no fold on any
  // device — the newest setter of each field survives, `handles` is untouched at every depth (a handle-bearing
  // statement is never dead: uniqueness is evaluated against history and the history must stay), and a refused
  // statement is never named here (its acceptance depends on the very history compaction would remove).
  // Computed identically everywhere, so every device drops the same statements — or none.
  const propSetters = new Map();   // subject → Map<field, hash of the latest ACCEPTED setter>
  const propStatements = [];       // every ACCEPTED member-props: { hash, subject, fields, setsHandle }

  // ── HOW EACH ADMIN CAME TO BE ONE ──────────────────────────────────────────────────────────────
  // Three ways in, and until now all three rendered as the same word. `role: 'admin'` on a roster row
  // could mean the person made the circle, that someone promoted them, or that the log appointed them
  // because the last admin walked out and nobody was asked. The third is the one a person most needs
  // told, and it was the one nothing could distinguish.
  //
  //   'founder'              they made the circle (or were seeded as admin at cutover)
  //   'role'                 an admin promoted them — a decision someone took
  //   `caretaker:<hash>`     the fold appointed them when a departure emptied the admin set; the hash
  //                          is the statement that emptied it, so the same appointment has the same
  //                          name on every device, and a NEW departure yields a NEW name (which is
  //                          what lets a notice fire once per transition rather than once per fold).
  //
  // Derived, not stored: it is a projection of the same statements, so it cannot disagree with the
  // roster it describes.
  const adminVia = new Map();
  for (const f of founderSet) adminVia.set(f, 'founder');
  for (const a of asKeys(seed?.admins)) if (!adminVia.has(a)) adminVia.set(a, 'founder');

  // ── AND WHO HAS ACKNOWLEDGED BEING ONE ─────────────────────────────────────────────────────────
  // A caretaker appointment is the one authority change nobody performs: it is derived, so that every
  // replica reaches it alone and offline. That makes it correct, and it also made it SILENT — there
  // was no entry anywhere saying it happened, and no way to tell whether the person it happened to
  // had noticed.
  //
  // So the appointee signs for it. A self-authored `role` statement with `payload
  // { role: 'admin', caretakerFor: <the hash that emptied the admin set> }` is admissible ONLY when
  // the fold has independently derived that same appointment with that same seed. It grants nothing —
  // by the time it can be admitted the signer is already an admin — which is exactly the point: the
  // derivation stays authoritative and the log gains the event, rather than the log becoming a second
  // authority that could disagree with it.
  //
  // What it buys, beyond the record: the other members can see that the caretaker KNOWS. "The log says
  // you are running this circle" and "you know you are running this circle" are different facts, and
  // only the second one is any use to the people relying on it.
  const caretakerAcknowledged = Object.create(null);   // ref → the seed hash they signed for

  // The rules gate (see the option's doc above). `versions` normalised once; empty set = presence-only.
  const gateVersions = rulesGate
    ? new Set([...(rulesGate.versions ?? [])].filter((v) => typeof v === 'string' && v))
    : null;
  const joinPassesGate = (s) => {
    if (!rulesGate) return true;
    const v = s.payload && typeof s.payload === 'object' ? s.payload.rulesAccepted : undefined;
    if (typeof v !== 'string' || !v) return false;               // deny-favouring: no acceptance, no fold
    return gateVersions.size === 0 || gateVersions.has(v);       // wrong/unknown version → refused too
  };

  // Process DEPTH-BATCHED so concurrent (same-depth) conflicts resolve by DENY-WINS, not by the tiebreak: at a
  // depth, a removal (leave/evict) beats a join for the same subject, and a demotion beats a concurrent
  // promotion. Authority for a depth's actions is the admin set BEFORE the depth (minus any concurrent
  // demotion), so a just-promoted key cannot act at the same depth as its own promotion.
  //
  // DYNAMIC role authority is CORRECT because the depth is the deps-DAG causal depth: a promoted non-founder's
  // later act carries the promotion in its `deps`, so it folds at a STRICTLY GREATER depth than the promotion —
  // a separate, later batch where the key is already admin. And a past eviction folded before a later demotion
  // of its evictor (the demotion sees the eviction, so folds deeper) stays applied. Only genuinely CONCURRENT
  // acts (a demotion and an evict at the same depth, neither seeing the other) resolve by deny-wins here.
  // …the fork depths are batches too: a key that forks at a depth where nothing else lands is still removed there.
  const depths = [...new Set([...ordered.map((s) => depth.get(s.hash)), ...[...forkAt.values(), ...keyForkAt.values()].filter(Number.isFinite)])].sort((a, b) => a - b);
  for (const d of depths) {
    const batch = ordered.filter((s) => depth.get(s.hash) === d && voiced(s));
    const adminBefore = new Set(admins);
    const memberBefore = new Set(members);
    const canAct = (author) => adminBefore.has(author) && memberBefore.has(author);

    const viaBefore = new Map(adminVia);
    const promoted = new Set(), demoted = new Set();
    const demotedBy = new Map();   // subject → the hash of the statement that demoted them (a seed, like a departure)
    for (const s of batch) {
      if (s.kind !== 'role' || !canAct(s.author)) continue;
      const p = s.payload && typeof s.payload === 'object' ? s.payload : {};
      // An acknowledgement is not a promotion. Once a caretaker is admin, `canAct` passes for their own
      // self-signed statement, and folding it as an ordinary promote would re-title them as `'role'` —
      // erasing the very provenance the statement exists to record.
      if (s.author === s.subject && typeof p.caretakerFor === 'string' && p.caretakerFor) continue;
      const role = p.role;
      const ownStepDown = s.author === s.subject && role === 'member';
      if (!ownStepDown && !governed(s, adminBefore)) continue;   // the circle's rule asked for a vote this change lacks
      if (role === 'admin') promoted.add(s.subject);
      // A FOUNDER IS DEMOTABLE (Frits, 2026-08-23) — once the circle has another admin, which the
      // last-admin rule below supplies without a second condition here. The organiser who moves away
      // hands the street over and stops running it; permanence was never the point, continuity was.
      //
      // They stay a MEMBER, though: `evict` below still exempts them. You cannot be put out of the
      // circle you made — only relieved of running it.
      else if (role === 'member') { demoted.add(s.subject); demotedBy.set(s.subject, s.hash); }
    }
    for (const x of demoted) promoted.delete(x);                    // deny-wins: demote beats concurrent promote

    // A CIRCLE WITH MEMBERS ALWAYS HAS AN ADMIN — the one rule, and now it has one mechanism.
    //
    // This is not the deny-wins axis (that one asks "did someone lose a right"); it is the
    // governance-liveness one: a circle nobody can administer cannot admit, evict, or change its own
    // rules ever again, and there is no act left that could repair it.
    //
    // A demotion that would empty the admin set used to be REFUSED, while a departure that emptied it
    // appointed a caretaker. Two answers to one question, and the refusal was the worse of them: it
    // told an organiser stepping back that their own act had simply not happened, silently, on a path
    // where the very next thing they would do is stop paying attention. Both cases HAND OVER now —
    // the caretaker block at the end of this depth does it, seeded by whichever statement emptied the
    // set (a departure's hash or a demotion's), so the two paths cannot drift apart.
    //
    // The demotion only fails to stand when there is nobody to hand to (every remaining member was
    // demoted at this same depth), and that case is restored there rather than pre-empted here.
    // AUTHORITY AT THIS DEPTH: an admin before the depth, a member before it, and NOT demoted in it — a concurrent
    // demotion voids what that key does in the same batch, whether it narrows the circle (an evict) or widens it (an
    // admission it signed for someone else). Deny-wins in both directions; the demotion is the deny. (L127 review.)
    const canAuthorise = (author) => canAct(author) && !demoted.has(author);
    const canEvict = canAuthorise;

    const removed = new Set();
    const removedBy = new Map();   // subject → the hash of the statement that removed them (the seed)
    const removedHow = new Map();  // subject → 'leave' | 'evict' (a fork's removal is an eviction)
    // A key that forks at this depth is removed here, founder or not: it loses its place and its rank, deny-wins
    // over anything concurrent. If that empties the admin set, the caretaker rule below hands over as for a departure.
    for (const [author, at] of forkAt) {
      if (at === d) { removed.add(author); removedBy.set(author, forkSeed.get(author)); removedHow.set(author, 'evict'); }
    }
    // …and an address given back that forks in turn, here (the first fork's own key is handled just above)
    for (const [k, at] of keyForkAt) {
      if (at !== d) continue;
      const author = k.slice(0, k.indexOf('\n'));
      const admitted = admittedAt.get(k);
      if (at === forkAt.get(author) || admitted === undefined || admitted >= at) continue;
      removed.add(author); removedBy.set(author, keyForkSeed.get(k)); removedHow.set(author, 'evict');
    }
    for (const s of batch) {
      if (s.kind === 'leave' && s.author === s.subject) { removed.add(s.subject); removedBy.set(s.subject, s.hash); if (!removedHow.has(s.subject)) removedHow.set(s.subject, 'leave'); }
      else if (s.kind === 'evict' && canEvict(s.author) && !founderSet.has(s.subject) && governed(s, adminBefore)) { removed.add(s.subject); removedBy.set(s.subject, s.hash); removedHow.set(s.subject, 'evict'); }
    }
    const joined = new Set();
    const joinedBy = new Map();   // subject → the hash of the join that admits them at this depth
    const acceptedJoins = [];     // every join that took effect at this depth (the way back reads these)
    for (const s of batch) {
      if (s.kind !== 'join' || !joinPassesGate(s)) continue;
      // A join signed by SOMEONE ELSE — an admin confirming a remote joiner — stands on that author's authority AT
      // THIS DEPTH, the same demotion-aware test an evict answers to (Frits 2026-09-24: "any admin should be able to
      // readmit someone who left"; a concurrently demoted admin admits nobody — L127 review). A self-signed join needs no authority here: it stands on its redemption row,
      // which the roster read checks where the rows are.
      if (s.author !== s.subject && !canAuthorise(s.author)) continue;
      // A REDEMPTION ADMITS ONCE. A self-signed join stands on the redemption row it names (`payload.redemptionRef`, which
      // the roster read checks exists); after an exit, a self-signed join that names no row, or a row an earlier join of
      // theirs already named, admits nobody. A removed member keeps their old row, and the lane that carries their join
      // binds by the trail rows (it cannot judge by the roster it makes), so without this their own join was their way
      // back. The real way back is a new invite: a new row, or the admin's own join for them.
      const ref = s.payload && typeof s.payload === 'object' ? s.payload.redemptionRef : undefined;
      if (s.author === s.subject && lastExit[s.subject]
        && (typeof ref !== 'string' || !ref || usedRedemptions.get(s.subject)?.has(ref))) continue;
      if (typeof ref === 'string' && ref) usedRedemptions.set(s.subject, (usedRedemptions.get(s.subject) ?? new Set()).add(ref));
      joined.add(s.subject);
      joinedBy.set(s.subject, s.hash);
      acceptedJoins.push(s);
      // The acceptance rides the join's signed payload — record it with the membership it establishes.
      const v = s.payload && typeof s.payload === 'object' ? s.payload.rulesAccepted : undefined;
      if (typeof v === 'string' && v) rulesAccepted[s.subject] = v;
      const h = s.payload && typeof s.payload === 'object' ? s.payload.peerDisplay : undefined;
      if (typeof h === 'string' && h) handles[s.subject] = h;
      // A FUNCTION PROFILE is a fact the ADMITTING ADMIN states, in the join they sign for a bot they invited as one;
      // a self-signed join's claim is ignored — a member never sets its own kind. Proven by the join itself.
      if (s.author !== s.subject && s.payload && typeof s.payload === 'object' && s.payload.kind === 'function') kinds[s.subject] = 'function';
    }

    // Apply: removals win over same-depth joins/promotes (deny-wins).
    for (const x of removed)  { members.delete(x); admins.delete(x); adminVia.delete(x); delete rulesAccepted[x]; delete handles[x]; delete props[x]; delete kinds[x]; lastExit[x] = removedHow.get(x) ?? 'evict'; if (removedBy.get(x)) lastExitBy[x] = removedBy.get(x); }
    for (const s of acceptedJoins) if (s.author !== s.subject && !removed.has(s.subject)) takePair(s);
    for (const x of joined)   if (!removed.has(x)) { members.add(x); if (joinedBy.get(x)) lastJoinBy[x] = joinedBy.get(x); }
    // THE WAY BACK, decided here: an admission the fold just ACCEPTED, signed by someone else, past the person's fork,
    // names the address that is heard again from the next depth on (see `voiced` above)
    for (const s of acceptedJoins) {
      if (s.author === s.subject || !forkAt.has(s.subject) || d <= forkAt.get(s.subject) || removed.has(s.subject)) continue;
      const named = s.payload && typeof s.payload === 'object' ? s.payload.circleAddress : undefined;
      if (typeof named !== 'string' || !named) continue;
      const k = `${s.subject}\n${named}`;
      if (!admittedAt.has(k)) admittedAt.set(k, d);
    }
    for (const x of promoted) if (!removed.has(x)) { members.add(x); admins.add(x); adminVia.set(x, 'role'); }
    for (const x of demoted)  { admins.delete(x); adminVia.delete(x); }
    for (const x of admins) everAdmin.add(x);

    // `rules-accept` — re-acceptance after a rules change (task #80 slice d's statement kind; the fold
    // understands it from day one so catch-up replay is version-independent). SELF-only (author signs
    // for their own ref: the rail's read gate already pins authorRef = actor; here the subject must be
    // the statement's own authorRef so nobody accepts on another's behalf), and only for someone who IS
    // a member after this depth's joins/removals — an outsider's "acceptance" records nothing.
    for (const s of batch) {
      if (s.kind !== 'rules-accept') continue;
      const p = s.payload && typeof s.payload === 'object' ? s.payload : {};
      const v = p.rulesAccepted;
      if (typeof v !== 'string' || !v) continue;
      if (p.authorRef !== s.subject) continue;             // self-only
      if (!members.has(s.subject)) continue;               // members only
      rulesAccepted[s.subject] = v;
    }

    // `member-props` — what a member says about themselves: handle · displayName · avatarRef (2026-09-21, the note
    // `NOTE-member-props-on-the-membership-lane.md`, Fable's review). Self-only (subject == authorRef), members only
    // (after this depth's joins and removals), the allowlist (a statement naming an admin-owned fact is refused
    // whole), newest wins per field (fold order; an absent field leaves the old value). A BOT'S NAME IS ITS OWN: a name
    // that a current bot holds, or a bot's statement taking a name another member holds, refuses the whole statement,
    // deny-wins, on every device independently. People may share a name (2026-11-06). Ordered by hash within the
    // depth, so two devices fold the same collision the same way.
    for (const s of [...batch].filter((x) => x.kind === 'member-props').sort((a, b) => (a.hash < b.hash ? -1 : 1))) {
      const p = s.payload && typeof s.payload === 'object' ? s.payload : null;
      if (!p || p.authorRef !== s.subject) continue;                       // self-only
      if (!members.has(s.subject)) continue;                                // members only
      const keys = Object.keys(p).filter((k) => !RAIL_PAYLOAD_FIELDS.includes(k));   // the rail's own fields are not said
      if (keys.length === 0 || keys.some((k) => !MEMBER_PROPS_FIELD_SET.has(k))) continue;   // the allowlist: refused whole
      if ('personaProperties' in p && !isPlainMap(p.personaProperties)) continue;          // a map or nothing — refused whole
      if ('kind' in p && !MEMBER_KINDS.includes(p.kind)) continue;                         // one of the two words — refused whole
      // THE FACE'S CAP. A released `profilePicture` carries an inline thumbnail in its sealing line, and this
      // lane is EXEMPT FROM COMPACTION (`entryKinds.js`: "the roster refolds from these — never drops"), so
      // anything said here is kept by every device for ever — except what THIS fold names in `superseded`, which the
      // rail tombstones (chain kept, bytes gone; L121). A rejected statement is never named, so the cap still binds. A photo-sized thumb would therefore grow the one
      // lane that never sheds anything. Two numbers, on purpose: `MAX_SEALED_THUMB_CHARS` (48 KB, a device
      // param) is the ceiling for a PHOTO's inline preview anywhere; 4 KB is the ceiling for a FACE, because a
      // face is 96 px and a photo is not. Refused whole and deny-wins, like the handle collision above: a
      // refused picture must not quietly land a display name with it. It binds HERE because every receiver
      // folds independently — a writer's own limit is whatever app version the sender happens to run.
      if (p.personaProperties && !faceThumbWithinCap(p.personaProperties.profilePicture)) continue;
      if (typeof p.handle === 'string' && p.handle) {
        // Two PEOPLE may share a name (Frits 2026-11-06: the name is for people, uniqueness stays on the key, and the
        // members list tells two equal names apart). A BOT's name stays its own: a bot is addressed by its name in
        // chat, so a statement that would give a bot and anyone else one name (case-blind) is refused, deny-wins.
        const want = p.handle.trim().toLowerCase();
        const subjectIsBot = kinds[s.subject] === 'function';
        const clash = [...members].some((m) => m !== s.subject && typeof handles[m] === 'string'
          && handles[m].trim().toLowerCase() === want && (subjectIsBot || kinds[m] === 'function'));
        if (clash) continue;                                                // deny-wins, the old name stays
      }
      const mine = props[s.subject] ?? (props[s.subject] = {});
      {   // record what this ACCEPTED statement set, for supersession (see `propSetters` above)
        const setFields = [];
        if (typeof p.handle === 'string' && p.handle) setFields.push('handle');
        for (const k of ['displayName', 'avatarRef', 'kind']) if (typeof p[k] === 'string' && p[k]) setFields.push(k);
        if (isPlainMap(p.personaProperties)) setFields.push('personaProperties');
        const mineSetters = propSetters.get(s.subject) ?? new Map();
        for (const f of setFields) mineSetters.set(f, s.hash);
        propSetters.set(s.subject, mineSetters);
        propStatements.push({ hash: s.hash, subject: s.subject, fields: setFields, setsHandle: setFields.includes('handle') });
      }
      // the handle goes to `handles` (one map with the join's) AND to `props` — a projection needs to know a handle
      // came from the member's own later statement, which beats a cached rename, not from the join, which does not
      if (typeof p.handle === 'string' && p.handle) { handles[s.subject] = p.handle; mine.handle = p.handle; }
      for (const k of ['displayName', 'avatarRef', 'kind']) if (typeof p[k] === 'string' && p[k]) mine[k] = p[k];
      if (isPlainMap(p.personaProperties)) mine.personaProperties = { ...p.personaProperties };   // whole map, newest wins
    }

    // ── THE LAST-ADMIN CARETAKER ────────────────────────────────────────────────────────────────
    // If this depth left the circle with members but no admin, appoint one HERE — before the next
    // depth folds, so a later statement finds an authority to check against.
    //
    // Why the fold and not an op: the appointment must be AGREED without coordination, and the only
    // thing every replica provably shares is the log. Decided 2026-07-25 (docs/decisions.md,
    // "Last-admin"): a deterministic caretaker rather than a fresh vote, because a vote needs quorum
    // and leaves an adminless gap — and rather than a local random pick, because independent dice
    // diverge and the FIX would itself be a fork. `hashHex` lives in the kernel for exactly this
    // (its own header says so).
    //
    // This is why `leave` is deliberately unconditional above: you may always walk out. The circle
    // is not left unadministrable, because the walking-out appoints a successor. Without this half
    // wired, a founder leaving stranded the circle permanently — every appointing act is admin-gated
    // and admin is only ever granted at creation.
    //
    // SEEDED BY THE DEPARTURE, ordered `hashHex(seed|candidate)` ascending. Two deliberate notes:
    //   · The decision names the member's PER-CIRCLE ADDRESS as the hash input; the fold speaks REFS
    //     and has no address map. In basis the ref IS the derived signing key, so they coincide;
    //     where they do not, the ref is the identifier every replica provably shares, and
    //     agreeing-without-forking is the property the decision cares most about.
    //   · Skipping UNREACHABLE candidates (next-in-line) needs a live fact the log does not carry,
    //     so it is not done here. `appointCaretaker` in the app layer takes `unreachable` for that;
    //     this is the floor — a circle always has an admin — not the whole refinement.
    if (members.size > 0 && admins.size === 0) {
      // Seeded by whatever emptied the set: a departure (leave/evict) or a demotion. Sorted so that
      // several at the same depth pick the same one on every device.
      const seeds = [
        ...[...removed].map((r) => removedBy.get(r)),
        ...[...demoted].map((d) => demotedBy.get(d)),
      ].filter((h) => typeof h === 'string' && h).sort();
      const seed2 = seeds[seeds.length - 1];
      // Never the person just demoted. Appointing them back would undo the demotion while reporting
      // that it worked — the one outcome worse than refusing it.
      const candidates = [...members].filter((m) => !demoted.has(m));
      const [caretaker] = (seed2 && candidates.length) ? caretakerOrder(candidates, seed2) : [];
      if (caretaker) {
        admins.add(caretaker);
        adminVia.set(caretaker, `caretaker:${seed2}`);
      } else if (demoted.size > 0) {
        // Nobody to hand to — every remaining member was demoted at this depth. The demotion cannot
        // stand: a circle whose only members have all stepped down has no act left that could repair
        // it, and no authority exists that could appoint one later.
        for (const x of demoted) { admins.add(x); adminVia.set(x, viaBefore.get(x) ?? 'role'); }
      }
    }

    // ── THE CARETAKER'S OWN SIGNATURE ON IT ─────────────────────────────────────────────────────
    // Admitted only where it MATCHES the derivation (see the note where `caretakerAcknowledged` is
    // built). A statement naming a seed the fold did not derive — a stale one, a guessed one, a
    // hostile one — records nothing; it stays on the log as evidence and moves no authority.
    for (const s of batch) {
      if (s.kind !== 'role' || s.author !== s.subject) continue;
      const p = s.payload && typeof s.payload === 'object' ? s.payload : {};
      if (p.role !== 'admin' || typeof p.caretakerFor !== 'string' || !p.caretakerFor) continue;
      if (adminVia.get(s.subject) === `caretaker:${p.caretakerFor}`) caretakerAcknowledged[s.subject] = p.caretakerFor;
    }
    // Someone who is no longer an admin has nothing to have acknowledged.
    for (const x of [...removed, ...demoted]) delete caretakerAcknowledged[x];
  }

  // A join that does not count because its author's key forked (here, or at the host: `unheardJoins`) admits nobody, and
  // still says what its subject brought: the pair is the subject's own signature. Only where an admin signed it, and
  // last, so that a pair from a join the fold accepted goes first.
  const unheard = [...ordered.filter((s) => s.kind === 'join' && !voiced(s)), ...(unheardJoins ?? [])].filter((s) => s.author !== s.subject && everAdmin.has(s.author));
  if (unheard.length) {
    const at = depthOf([...shaped, ...(unheardJoins ?? [])]);
    for (const s of unheard.sort((a, b) => (at.get(a.hash) - at.get(b.hash)) || (a.hash < b.hash ? -1 : 1))) takePair(s);
  }

  const adminProvenance = Object.create(null);
  for (const a of [...admins].sort()) adminProvenance[a] = adminVia.get(a) ?? 'role';
  // The dead statements: see `propSetters`. Sorted so the list itself is identical on every device.
  //
  // NOT WHILE THE AUTHOR'S CHAIN HAS A GAP (L1299, Fable's ruling 2026-11-30). The order above ranks a statement over
  // its PRESENT parents only, so a statement whose own parent has not arrived (lost, or held back by a relay) can rank
  // below an older one and look overwritten. Compacting it then threw its bytes away for good, and when the gap filled
  // the older value stayed: a "stop sharing" lost to the share before it. So a statement with a gap anywhere along its
  // author's own `parentHash` chain on this device is never named dead; it waits until the chain is whole. The ORDER
  // rule is unchanged: during the gap the roster shows what the present statements say (the honest answer here).
  const byHashAll = new Map(shaped.map((s) => [s.hash, s]));
  // memoised per hash (the fold's hot path): a statement's answer is its parent's, so one walk serves its whole chain
  const gapMemo = new Map();
  const gapBelow = (hash) => {
    const path = []; const onPath = new Set();
    let cursor = byHashAll.get(hash)?.parentHash ?? null;
    let gap = false;
    while (cursor) {
      if (gapMemo.has(cursor)) { gap = gapMemo.get(cursor); break; }
      const parent = byHashAll.get(cursor);
      if (!parent) { gap = true; break; }
      if (onPath.has(cursor)) break;   // a forged parent-loop ends the walk (no gap of its own)
      path.push(cursor); onPath.add(cursor);
      cursor = parent.parentHash ?? null;
    }
    // every statement walked has the same answer below it: a missing link under it, or none
    for (const h of path) gapMemo.set(h, gap);
    gapMemo.set(hash, gap);
    return gap;
  };
  const superseded = propStatements
    .filter((st) => !st.setsHandle && st.fields.length > 0 && st.fields.every((f) => propSetters.get(st.subject)?.get(f) !== st.hash))
    .filter((st) => !gapBelow(st.hash))
    .map((st) => st.hash).sort();
  return { members: [...members].sort(), admins: [...admins].sort(), rulesAccepted, adminProvenance, caretakerAcknowledged, handles, props, superseded, lastExit, lastExitBy, lastJoinBy, kinds, joinPairs };
}

export default foldRoster;
