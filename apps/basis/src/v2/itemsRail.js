/**
 * itemsRail — task items ride THE RAIL (the content re-root, tasks first).
 *
 * The items lane is the first CONTENT lane: no authority fold — the truth about a task is its materialised
 * STORE ROW, and the lane's job is to carry each writer's row (a full-item snapshot, signed with the
 * per-circle key) to the circle's other devices, where it lands through the SAME causal merge every store
 * ingest uses (`put(..., {sync:false, origin:true})`: content LWW on the Lamport clock + the claim fold, so
 * the CAS guarantee and the writer-computed claim cluster — claimSeq, confirmation, `confirmedSig` — arrive
 * intact). The statement signature authenticates the CARRIER (whoever fanned it); the item's own authorship
 * facts (`updatedBy`, `confirmedSig`) travel inside the snapshot and are judged by the merge, so a
 * republished head remains as valid as a fresh write.
 *
 * This lane replaces the unsigned peer-mirror carry for task items (per-type one-path): the store's publish
 * hook routes every circle-content publish onto the lane — see `routeItemsMirror` (unsigned carry deleted).
 */
import { selfRefIn } from './selfRef.js';
import { isLaneCarriedItem } from '@onderling/circles';
import { signSpine, authorHead, frontier } from '@onderling/core';
import { makeCircleEntryRail } from './circleEntryRail.js';
import { entryKindRegistryFromManifests, ROW_CLOCK_TOO_FAR } from '@onderling/item-store';
import { itemsManifest, ITEMS_LANE } from './itemsManifest.js';
import { rosterBindingVerifier, makeMembershipRail, actUnprovenOnRow } from './membershipRail.js';
import { contentCutOn } from './retiredContentCut.js';
import { keepLinesOfTheAddressLeft } from './linesOfTheAddressLeft.js';
import { forkedActJudge, forkViewOf } from './forkedKeyActs.js';
import { judgeItemStatement } from './contentJudge.js';
import { linksIndex, lineRelation } from './contentLine.js';
import { keptPolicyChangesOf, onKeptPolicyChanges, requestKeptPolicyChanges } from './keptPolicyChanges.js';
import { contentJudgmentsOn } from './contentJudgments.js';
import { processRefusalLog } from './refusalLog.js';
import { NOT_TAKEN } from '../core/handlers/peerRouter.js';   // a verdict the receive record reads: not taken, so a repeat is handed on again

/** The statement kinds the items lane carries — DERIVED from the manifest's declared appends. */
export const ITEMS_RAIL_KINDS = entryKindRegistryFromManifests(itemsManifest).kindsFor(ITEMS_LANE);

/*
 * There is deliberately NO list of item types here. Whatever the circle's store holds rides this lane: the
 * store's registry already decided what may be written, and a second list at the valve could only disagree
 * with it — a type the registry accepted but the list did not know (an announcement, a calendar entry, the
 * next feature's rows) silently never reached a device that was away. The publish valve has no type gate
 * either (`routeItemsMirror`); catch-up below serves every row the store has a head for.
 */

/**
 * Oldest arrival first. The device log reads most-recent-first; a statement's place on it (`atSeq`, stamped where it
 * landed, never by a writer) is the order it arrived here in. Every statement with a place is taken by its place (equal
 * places in reading order); one without a place (a minimal log, a test's, reads oldest-first) comes after them, in the
 * order it reads: its arrival is not known, so it is taken as the newest. One order for any mix (a comparator that
 * compares places only when both have one is not an order, and the sort's answer would depend on where they started).
 * @param {object[]} bodies
 * @returns {object[]}
 */
export function inArrivalOrder(bodies) {
  const placed = [];
  const unplaced = [];
  (Array.isArray(bodies) ? bodies : []).forEach((b, i) => {
    if (Number.isFinite(b?.atSeq)) placed.push({ b, i, at: b.atSeq }); else unplaced.push(b);
  });
  placed.sort((x, y) => (x.at - y.at) || (x.i - y.i));
  return [...placed.map(({ b }) => b), ...unplaced];
}

/** Where `b` stands to `body`: 'behind' when b follows it. What `body` itself follows is asked first: the short walk. */
const placeAfter = (body, b, linksOf) => (lineRelation(b.hash, [body.hash], linksOf) === 'behind'
  ? 'not-behind' : lineRelation(body.hash, [b.hash], linksOf));

/**
 * One row's statements as they arrived; where one of them is a removal, each stands before what follows it by the links
 * (a removal that came late removes what was there before it, never what came after; an add that came after its removal
 * is still the one it removed). Without a removal the order of arrival is enough: a snapshot's merge has its own clock.
 */
function inRowOrder(list, linksOf) {
  if (list.length < 2 || !list.some((b) => b?.kind === 'remove')) return list;
  const out = [];
  for (const b of list) {
    const at = out.findIndex((x) => placeAfter(b, x, linksOf) === 'behind');
    if (at < 0) out.push(b); else out.splice(at, 0, b);
  }
  return out;
}

/** The wire subtypes for the items lane's fan + catch-up (the governance/membership pairs' sibling). */
export const ITEMS_BROADCAST = 'circle-items-broadcast';
/** The row a statement is about, as its body says it (a snapshot carries the item; a remove names it). Not for an own
 *  lane's sealed snapshot, whose item only the rail can open. */
export const statementRowId = (body) => (body?.kind === 'snapshot' ? (body.payload?.item?.id ?? body.subject) : body?.payload?.id ?? body?.subject);
export const ITEMS_CATCHUP_SUBTYPES = Object.freeze({
  request: 'circle-items-catchup-request',
  batch:   'circle-items-catchup-batch',
  offer:   'circle-items-catchup-offer',
});
/** The same replay for the person's OWN scope — its own wire pair, asked of and served to the person's devices only. */
export const OWN_ITEMS_CATCHUP_SUBTYPES = Object.freeze({
  request: 'own-items-catchup-request',
  batch:   'own-items-catchup-batch',
  offer:   'own-items-catchup-offer',
});

/**
 * Build the items rail over the device log. Mirrors `makeMembershipRail`, with one addition: a VERIFIED
 * ingest also APPLIES the statement to the circle's store head (the causal merge), so every arrival path —
 * live fan and catch-up alike — materialises without extra wiring.
 *
 * @param {object} a
 * @param {object} a.eventLog            the device log
 * @param {(circleId:string)=>Promise<object>} a.circleIdentityFor  per-circle signer (profile-seed derived)
 * @param {string} a.myRef               this member's ref (webid == chat pubKey in the basis binding)
 * @param {Function} a.callSkill         the waist (roster lookups for the key↔ref binding)
 * @param {(circleId:string)=>({put:Function, delete:Function}|null)} a.storeFor  the circle's CircleItemStore
 * @param {Function} [a.verifyBinding]   override the roster binding verifier (tests)
 * @param {object} [a.own]   THE PERSON'S OWN SCOPE (the own-devices store): rides the same lane between the person's
 *   own devices only — one lane per SELF the device holds (the default's and each persona's). `isOwn(scope)` says
 *   whether a scope is one of them (or `scope` names the only one); `signer(scope)` is this device's delegation key for
 *   that lane's self (`{identity, ref}`, or null when the device is not enrolled — then nothing is sent);
 *   `verifyBinding` is that self's device-set binding (never a roster: there is none); `seal()` is the person's
 *   seal-to-self strategy (null → nothing is sent: own items never ride in the clear); `delegation(scope)` the record
 *   carried so a sibling verifies the chain without the registry. `belongs(scope, item)` says which lane an item of the
 *   one shared own store rides: a lane serves and applies only its own items (none of another self's).
 */
export function makeItemsRail({ eventLog, circleIdentityFor, myRef, callSkill, storeFor, verifyBinding = null, onItemApplied = null, onItemRemoved = null, own = null, judge = null, changedByOf = null, mayChain = null }) {
  const refIn = selfRefIn(myRef);   // in each circle, the self this device is there
  if (typeof circleIdentityFor !== 'function' || typeof storeFor !== 'function') return null;
  const isOwn = (circleId) => (typeof own?.isOwn === 'function' ? own.isOwn(circleId) === true : (Boolean(own?.scope) && circleId === own.scope));
  const left = keepLinesOfTheAddressLeft();   // refused for now: a retired address's statement that came before what proves it
  const rosterBinding = verifyBinding ?? rosterBindingVerifier(callSkill, { eventLog, onAwaitingCut: left.awaiting });
  const ownSigner = async (scope) => { try { return (await own?.signer?.(scope)) ?? null; } catch { return null; } };
  const ownBelongs = (scope, item) => { try { return typeof own?.belongs === 'function' ? own.belongs(scope, item) === true : true; } catch { return false; } };
  const ownSeal = () => { try { return own?.seal?.() ?? null; } catch { return null; } };
  const ownDelegation = (scope) => { try { const d = own?.delegation?.(scope); return d ? { delegation: d } : {}; } catch { return {}; } };
  /** An own item as it rides: sealed to the person, with the device's delegation for that lane; null when it cannot be sealed. */
  const ownSnapshotPayload = (scope, item) => {
    const strategy = ownSeal();
    if (!strategy || !item) return null;
    return { sealed: strategy.seal(JSON.stringify(item)), ...ownDelegation(scope) };
  };
  const base = makeCircleEntryRail({
    mayChain,
    eventLog,
    signerFor: async (circleId) => (isOwn(circleId) ? ownSigner(circleId) : { identity: await circleIdentityFor(circleId), ref: refIn(circleId) }),
    entryKind: ITEMS_LANE,
    declaredKinds: ITEMS_RAIL_KINDS,
    verifyBinding: (a) => (isOwn(a?.circleId) ? (own.verifyBinding?.(a) ?? false) : rosterBinding(a)),
  });

  /** The item a snapshot carries: in the clear on a circle's lane, sealed to the person on the own scope. */
  function itemOf(circleId, body) {
    if (!isOwn(circleId)) return body.payload?.item;
    const strategy = ownSeal();
    if (!strategy || typeof body.payload?.sealed !== 'string') return null;
    try { return JSON.parse(strategy.open(body.payload.sealed)); } catch { return null; }
  }

  /** Apply a VERIFIED item statement to the circle's materialised head. Idempotent: a re-delivered
   *  snapshot re-merges to the same result; a re-delivered remove re-deletes nothing. */
  /** The item types this node was handed a row of and does not hold — each said once. */
  const notHeldTypes = new Set();
  /** Whether the folded roster (the projection every binding here reads) names this author an admin of the circle. */
  async function authorIsAdmin(circleId, ref) {
    if (typeof ref !== 'string' || !ref || typeof callSkill !== 'function') return false;
    try {
      const r = await callSkill('pinboard', 'listGroupMembers', { groupId: circleId });
      return (Array.isArray(r?.members) ? r.members : []).some((m) => m && (m.webid ?? m.addr ?? m.ref) === ref && m.role === 'admin');
    } catch { return false; }
  }
  const refusedAuthors = new Set();
  function refusedOnce(circleId, ref) {
    const key = `${circleId}\u0000${ref}`;
    if (refusedAuthors.has(key)) return;
    refusedAuthors.add(key);
    console.warn(`[items-lane] refused an announcement in ${circleId}: its author ${String(ref).slice(0, 12)}… is not an admin there`);
  }

  // ── THE CIRCLE'S SWITCHES BIND HERE (`contentJudge.js`) ─────────────────────────────────────────────────────────────
  // Every statement that reaches the head is judged first, whatever brought it: the live fan, a catch-up, the re-apply
  // when a store opens. Refused: kept on the log, not applied, said once per author. Parked (the settings it is judged
  // by are not known here yet, or its place on the line is unknown and the readings differ): kept, judged again when
  // the settings lane notes its kept changes or a link arrives. The own scope has no circle switches.
  const judging = Boolean(judge) && Boolean(base.deviceLog);
  const manifestsOf = () => { try { return (typeof judge?.manifests === 'function' ? judge.manifests() : judge?.manifests) ?? []; } catch { return []; } };
  const parked = new Map();       // circleId → Map<hash, body>
  const parkedIn = (cid) => parked.get(cid) ?? parked.set(cid, new Map()).get(cid);
  const storeless = new Set();    // hashes that arrived while their circle's store was not open (their act is read on landing)
  // what this device proved, and the row as it was where a take-back needs it: on the device log (`contentJudgments.js`)
  const judgmentsOf = (cid) => contentJudgmentsOn(base.deviceLog, cid);
  const switchRefused = new Set();
  let noLaneSaid = false;
  function saySwitchRefusal(circleId, ref, code) {
    const key = `${circleId}\u0000${ref ?? ''}`;
    if (switchRefused.has(key)) return;
    switchRefused.add(key);
    processRefusalLog().note({ tag: 'gate', lane: 'items', check: 'circle-switch', reason: code ?? 'capability-denied' });
  }
  /** A head SERVED in answer to a catch-up (signed by whoever served it, marked so inside the signed body): not an act. */
  const isServedHead = (circleId, b) => !isOwn(circleId) && b?.kind === 'snapshot' && b?.payload?.served === true;
  function refuseServed() {
    processRefusalLog().note({ tag: 'gate', lane: 'items', check: 'served-head', reason: 'a served head this device did not ask for' });
  }

  // ── WHOSE ITEM IT IS BINDS HERE ─────────────────────────────────────────────────────────────────────────────────────
  // Each item type declares who may change and remove a row (`changedByOf(type)`): 'author' (the member who added it,
  // and any admin) or 'circle' (any member); nothing declared = 'author'. The receiver knows whose a row is from the
  // statement that added it: its VERIFIED author, kept on the row as `madeBy` (the circle-scoped ref the rail checked,
  // never `createdBy`, which is the writer's own id and travels unchecked). A new row gets its author as `madeBy`
  // whatever it carries; a change keeps the held `madeBy` (one that names another is refused). A head SERVED in answer
  // to a catch-up is not an act: it keeps the `madeBy` the server holds. A row whose maker is not known here (made
  // before this, or served without one) takes any member's change: said in enforceability.md.
  const whoseRefusedOnce = new Set();
  function sayWhoseRefusal(circleId, ref, code) {
    const key = `${circleId}\u0000${ref ?? ''}\u0000${code}`;
    if (whoseRefusedOnce.has(key)) return;
    whoseRefusedOnce.add(key);
    processRefusalLog().note({ tag: 'gate', lane: 'items', check: 'whose-item', reason: code });
  }
  const ruleOf = (type) => {
    if (typeof changedByOf !== 'function') return null;   // not composed with the declarations: no whose-check here
    try { return changedByOf(type) === 'circle' ? 'circle' : 'author'; } catch { return 'author'; }
  };
  /** The maker of a held row (`madeBy`); null when not known here (made before makers were kept, or served without one). */
  const makerOf = (_circleId, previous) => previous?.madeBy ?? null;
  /**
   * ADMIN AUTHORITY, judged once per statement on this device and KEPT: the first judgment asks the roster (the author an
   * admin then); a re-apply or rebuild finds the kept verdict and takes the statement again without asking the roster as
   * it stands now, so demoting an admin does not undo their moderation here. The membership lane is not linked to the
   * items line, so "an admin at the statement's own place" has no causal answer yet (a cross-lane frontier: later); a
   * device that first judges an old admin act after the demotion (a late joiner) refuses it (enforceability.md).
   */
  // A FORKED KEY'S MODERATION (forkedKeyActs.js): an admin act on someone else's row, signed by a key that forked on the
  // SPINE (membership, governance), counts only from before the fork. Only the spine: one device per person (the point)
  // signs there, so two siblings are a fork; items are any-device (docs/decisions.md, the persona's one circle key), and
  // two full devices signing items off one head is ordinary. Read only when an admin act is judged, over read-only rails
  // on this same log; asked ahead of a kept verdict, so a fork that landed since is never outvoted by it.
  let forkRails = null;
  const forkRailsFor = async () => {
    if (forkRails) return forkRails;
    const { makeGovernanceRail } = await import('./governanceAppWiring.js');
    const args = { eventLog, circleIdentityFor, myRef, callSkill, mayChain };
    forkRails = [makeMembershipRail(args), makeGovernanceRail(args)].filter(Boolean);
    return forkRails;
  };
  async function forkedKeyStands(circleId, body) {
    if (isOwn(circleId) || typeof body?.hash !== 'string') return true;
    let view = null;
    try { view = await forkViewOf(await forkRailsFor(), circleId); } catch { view = null; }
    if (!view?.forkedKeys?.size) return true;
    return forkedActJudge(view)({ ...body, authorKey: body.authorKey ?? body.author });
  }
  // …and one signed by an address its person left counts only when it provably came before that (membershipRail.js)
  const cut = contentCutOn(eventLog);
  async function provenIfLeft(circleId, body) {
    if (isOwn(circleId) || typeof body?.hash !== 'string') return true;
    let rows = [];
    try { rows = (await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? []; } catch { rows = []; }
    return !rows.some((m) => actUnprovenOnRow(m, body.authorKey ?? body.author, body.hash, (...a) => cut(circleId, ...a)));
  }
  async function adminAuthority(circleId, author, body) {
    if (!(await forkedKeyStands(circleId, body)) || !(await provenIfLeft(circleId, body))) return false;
    const hash = body?.hash;
    const kept = judging && typeof hash === 'string' && hash ? judgmentsOf(circleId) : null;
    if (kept?.adminTaken?.(hash)) return true;
    if (!(await authorIsAdmin(circleId, author))) return false;
    kept?.noteAdminTaken?.(hash);
    return true;
  }
  /** Why this statement may not change the row (a code), or null. `previous` is the row as held here (null: not held). */
  async function whoseRefusal(circleId, item, body, previous, { remove = false } = {}) {
    if (isOwn(circleId) || !previous) return null;   // a new row: its maker is its author (`fixMaker`)
    const rule = ruleOf(previous.type ?? item?.type);
    if (!rule) return null;
    const author = body?.payload?.authorRef ?? null;
    if (isServedHead(circleId, body)) return null;
    const maker = makerOf(circleId, previous);
    if (!remove && item && item.madeBy != null && maker != null && item.madeBy !== maker) return 'changed-maker';
    if (rule === 'circle' || maker == null || maker === author) return null;
    if (await adminAuthority(circleId, author, body)) return null;
    return 'not-yours';
  }
  /** The row as it is put here: a new row's maker is the statement's verified author; a change keeps the held one. */
  const fixMaker = (circleId, item, body, previous) => {
    if (isOwn(circleId) || !item || typeof changedByOf !== 'function') return item;
    if (previous) { const maker = makerOf(circleId, previous); return maker != null ? { ...item, madeBy: maker } : item; }
    if (isServedHead(circleId, body)) return item;
    const author = body?.payload?.authorRef;
    return author ? { ...item, madeBy: author } : item;
  };
  const rowIdOf = (circleId, b) => (b?.kind === 'snapshot' ? (itemOf(circleId, b)?.id ?? b.subject) : (b?.payload?.id ?? b?.subject));
  /**
   * WHICH ACT a snapshot was is a fact of its ARRIVAL here: a row this device did not hold is an add, a held one a
   * change. Read from the store when it first lands (`fresh`), and kept (`contentJudgments.js`), because a later
   * judging cannot tell it from the log: the row's making may have aged out, and a sender chooses its own links.
   * `held`: the row as the statements before this one left it (a re-judge); `undefined`: read it from the store.
   * `unknownAct`: no kept act and no earlier statement of the row here: judged as both, and the same answer or none.
   * `keptAct`: whether the kept act is the truth. Only for a row's FIRST statement on this log (nothing older here can
   * say what came before it); every later statement of the row is the act `held` makes it, so a change whose add was
   * taken back is an add of a row no longer held.
   */
  async function verdictFor(circleId, body, { held = undefined, linksOf = null, fresh = false, unknownAct = false, keptAct = true } = {}) {
    if (!judging || isOwn(circleId) || (body?.kind !== 'snapshot' && body?.kind !== 'remove')) return { verdict: 'apply' };
    const judgments = judgmentsOf(circleId);
    let row = held;
    if (row === undefined) {
      const id = rowIdOf(circleId, body);
      try { row = (typeof id === 'string' && id) ? ((await storeFor(circleId)?.get?.(id)) ?? null) : null; } catch { row = null; }
    }
    let acts; let type;
    if (body.kind === 'snapshot') {
      type = itemOf(circleId, body)?.type ?? null;
      const known = keptAct ? judgments.act(body.hash) : undefined;
      if (known) acts = [known];
      else if (fresh) { acts = [row ? 'change' : 'add']; judgments.noteAct(body.hash, acts[0]); }
      else acts = unknownAct ? ['add', 'change'] : [row ? 'change' : 'add'];
    } else { if (!row) return { verdict: 'apply' }; acts = ['remove']; type = row.type ?? null; }
    let kept = keptPolicyChangesOf(base.deviceLog, circleId);
    // not known: asked of this device's settings lane. A composition with NO settings lane cannot judge at all: it
    // applies as before and says so once (every shell hands its lane the rail at boot: the shell seams hold that)
    if (kept === undefined && !requestKeptPolicyChanges(base.deviceLog, circleId)) {
      if (!noLaneSaid) { noLaneSaid = true; console.warn('[items-lane] no settings lane on this device: the circle switches are not judged on arrival here'); }
      kept = [];
    }
    const links = linksOf ?? linksIndex(base.storedStatements(circleId).map((st) => st.body));
    // a head served in answer to this device's own catch-up ask (only such a one is on the log: see `ingest`)
    const served = isServedHead(circleId, body);
    const verdicts = acts.map((act) => judgeItemStatement({ body, act, type, linksOf: links, kept, manifests: manifestsOf(), served, proofs: judgments }));
    return verdicts.every((v) => v.verdict === verdicts[0].verdict) ? verdicts[0] : { verdict: 'park' };
  }

  /**
   * Judge every held statement of a circle again (the settings lane noted new kept changes, or a link arrived). A row
   * with a statement that is now refused or still parked, or one a parked statement now joins, is REBUILT from the
   * statements of it that are allowed, in log order, by the store's own merge (snapshots are whole rows): a later
   * allowed change survives a take-back. No allowed statement left: an add taken back is dropped (no tombstone); a row
   * older than the log goes back to the copy kept before the refused change, when this device kept one.
   */
  /**
   * `reapply` (the store opened, `rebuildHead`): every row is put to the head again, not only the rows a verdict
   * touched, so a statement that arrived while the store was not open lands now. Returns the statements applied.
   */
  async function rejudge(circleId, { reapply = false } = {}) {
    if (!judging || isOwn(circleId)) return 0;
    const store = storeFor(circleId);
    if (!store) return 0;
    let bodies = [];
    try { ({ bodies = [] } = await base.readVerifiedBodies(circleId)); } catch { return 0; }
    bodies = inArrivalOrder(bodies);
    const linksOf = linksIndex(bodies);
    const byRow = new Map();
    for (const b of bodies) {
      if (b?.kind !== 'snapshot' && b?.kind !== 'remove') continue;
      const id = rowIdOf(circleId, b);
      if (typeof id === 'string' && id) (byRow.get(id) ?? byRow.set(id, []).get(id)).push(b);
    }
    const waiting = parkedIn(circleId);
    let applied = 0;
    for (const [rowId, arrived] of byRow) {
      const list = inRowOrder(arrived, linksOf);
      // A ROW ANOTHER LANE CARRIES (the rules head, a roster row) is never this lane's to rebuild: it never puts one on the
      // head, so a rebuild that deleted it first could only lose it (a circle's rules head, after a restart's re-judge)
      if (await laneCarriedRow(circleId, store, rowId, list)) { for (const b of list) waiting.delete(b.hash); continue; }
      // in arrival order: whether the row is held at a statement follows from the ones taken before it, and the first
      // one here is the act it was when it arrived (kept; a change: the row was held before it)
      const first = list[0];
      // …and only when it was also the first to ARRIVE: one that came after what follows it met THAT row, not its own past
      const led = first === arrived[0];
      let firstAct = first?.kind === 'snapshot' && led ? judgmentsOf(circleId).act(first.hash) : null;
      // a row's first statement that arrived while the store was not open lands on the head HERE for the first time: the
      // act it arrived as is read now, as `ingest` reads it on a landing (a row not held: an add). Left unknown, a later
      // re-judge that parks it could not tell its own add from a row older than the log, and kept it on the head
      if (first?.kind === 'snapshot' && led && !firstAct && storeless.has(first.hash)) {
        let row = null;
        try { row = (await store.get?.(rowId)) ?? null; } catch { row = null; }
        firstAct = row ? 'change' : 'add';
        judgmentsOf(circleId).noteAct(first.hash, firstAct);
      }
      for (const b of list) storeless.delete(b.hash);
      let held = null;
      if (firstAct === 'change' || (first?.kind === 'remove' && led)) {
        held = judgmentsOf(circleId).previous(first.hash);
        if (!held) { try { held = (await store.get?.(rowId)) ?? null; } catch { held = null; } }
      }
      const judged = [];
      const removed = list.some((b) => b.kind === 'remove');
      for (const b of list) {
        const v = await verdictFor(circleId, b, { held, linksOf, keptAct: b === first && led, unknownAct: b === first && first.kind === 'snapshot' && !firstAct });
        judged.push({ b, v });
        if (v.verdict === 'apply') held = removed ? await heldAfter(circleId, b, held) : (itemOf(circleId, b) ?? held);
      }
      const touched = judged.some(({ b, v }) => v.verdict !== 'apply' || waiting.has(b.hash));
      if (!touched) {
        if (!reapply) continue;
        for (const { b } of judged) {
          try { await landOnHead(circleId, store, b); applied += 1; } catch { /* one bad body must not stop the rest */ }
        }
        continue;
      }
      for (const { b, v } of judged) {
        if (v.verdict === 'park') waiting.set(b.hash, b);
        else waiting.delete(b.hash);
        if (v.verdict === 'refuse') saySwitchRefusal(circleId, b.payload?.authorRef, v.code);
      }
      applied += await rebuildRow(circleId, store, rowId, judged);
    }
    return applied;
  }

  /** `fromNothing`: the row was removed before the first of these, so none allowed leaves no row (nothing is restored). */
  async function rebuildRow(circleId, store, rowId, judged, { fromNothing = false } = {}) {
    const allowed = judged.filter(({ v }) => v.verdict === 'apply').map(({ b }) => b);
    let before = null;
    try { before = (await store.get?.(rowId)) ?? null; } catch { before = null; }
    try { await store.delete(rowId, { sync: false }); } catch { return 0; }
    // the row as the rebuild has made it so far, tracked here (never read back mid-rebuild: no extra wait in it)
    let held = null;
    for (const b of allowed) {
      if (b.kind === 'snapshot') {
        const item = itemOf(circleId, b);
        // the same refusals as a landing (a lane-carried row, an announcement by a non-admin): a rebuild is no back door
        if (item && !(await refusedOnHead(circleId, item, b, held))) {
          const row = fixMaker(circleId, item, b, held);
          if (!held && await undoneSince(circleId, b, row)) continue;
          try { held = (await store.put(row, { sync: false, origin: true })) ?? row; } catch { /* a type not held here */ }
        }
      } else if (!(held && await whoseRefusal(circleId, null, b, held, { remove: true }))) {
        // what follows it comes after it in this list; asked here only so a place not known yet is looked at again
        followed(circleId, b);
        try { await store.delete(rowId, { sync: false }); held = null; } catch { /* already gone */ }
      }
    }
    if (allowed.length === 0 && !fromNothing) {
      // the row's first statement here arrived as an add and is not allowed: the row goes. It changed a row held before:
      // the copy kept beside it, or, when none was kept, the row as it stands (never lost on a guess)
      const firstTaken = judged.find(({ b }) => b.kind === 'snapshot');
      const kept = firstTaken ? judgmentsOf(circleId).previous(firstTaken.b.hash) : null;
      const wasAdd = Boolean(firstTaken) && !kept && judgmentsOf(circleId).act(firstTaken.b.hash) === 'add';
      const restore = kept ?? (wasAdd ? null : before);
      if (restore) { try { await store.put(restore, { sync: false, origin: true }); } catch { /* best effort */ } }
    }
    let after = null;
    try { after = (await store.get?.(rowId)) ?? null; } catch { after = null; }
    if (!after && before && typeof onItemRemoved === 'function') { try { await onItemRemoved(circleId, rowId); } catch { /* never fails */ } }
    return allowed.length;
  }

  if (judging) onKeptPolicyChanges(base.deviceLog, (cid) => { rejudge(cid).catch(() => {}); });

  /** Does the log hold another statement of this row? Then the log rebuilds it, and no copy is kept beside this one. */
  function otherStatementOf(circleId, rowId, hash) {
    try {
      return base.storedStatements(circleId).some((st) => st?.body?.hash !== hash && rowIdOf(circleId, st?.body) === rowId);
    } catch { return true; }
  }

  async function applyToHead(circleId, body, { fresh = false, keptAct = true } = {}) {
    const store = storeFor(circleId);
    if (!store) { if (fresh && judging && !isOwn(circleId) && body?.hash) storeless.add(body.hash); return; }
    if (judging && !isOwn(circleId)) {
      const v = await verdictFor(circleId, body, { fresh, keptAct });
      if (v.verdict === 'park') { if (body?.hash) parkedIn(circleId).set(body.hash, body); return; }
      if (body?.hash) parkedIn(circleId).delete(body.hash);
      if (v.verdict === 'refuse') { saySwitchRefusal(circleId, body.payload?.authorRef, v.code); return; }
    }
    await landOnHead(circleId, store, body, { fresh });
  }

  /** Whether a snapshot's row may not land here whatever the switches say (true: refused, and said where it is news). */
  async function refusedOnHead(circleId, item, body, previous = undefined) {
    // on an own lane, only that lane's self's items (one lane never writes another self's into the shared own store)
    if (isOwn(circleId) && !ownBelongs(circleId, item)) return true;
    // A roster row never lands through this lane: its addresses are proven facts patched in place,
    // and a peer's snapshot of "the person's row" is that peer's view, not this device's — nor does the circle's
    // rules head, which its own lane carries past an admin check. Refused here whatever served it (`rosterTrail.js`).
    if (isLaneCarriedItem(item)) return true;
    // An ANNOUNCEMENT is the store door's, but an admin's word: one whose author the folded roster does not name an
    // admin is refused here, on the receiving device — the writer's own admin check binds only the writer's app.
    if (item.type === 'announcement' && !(await adminAuthority(circleId, body.payload?.authorRef, body))) {
      refusedOnce(circleId, body.payload?.authorRef);
      return true;
    }
    let held = previous;
    if (held === undefined) { try { held = (await storeFor(circleId)?.get?.(item.id)) ?? null; } catch { held = null; } }
    const whose = await whoseRefusal(circleId, item, body, held);
    if (whose) { sayWhoseRefusal(circleId, body.payload?.authorRef, whose); return true; }
    return false;
  }

  /** Is this row one another lane carries (a statement of it names one, or the row held here is one)? */
  async function laneCarriedRow(circleId, store, rowId, list) {
    if (list.some((b) => b?.kind === 'snapshot' && isLaneCarriedItem(itemOf(circleId, b)))) return true;
    let held = null;
    try { held = (await store.get?.(rowId)) ?? null; } catch { held = null; }
    return isLaneCarriedItem(held);
  }

  /** Whether a remove may not take the row away here: whose it is (its maker, or an admin, for an 'author' type). */
  async function removeRefused(circleId, store, id, body) {
    let held = null;
    try { held = (await store.get?.(id)) ?? null; } catch { held = null; }
    if (!held) return false;
    // a row another lane carries (the rules head, a roster row) is never taken away by this one, as it is never put here
    if (isLaneCarriedItem(held)) return true;
    const whose = await whoseRefusal(circleId, null, body, held, { remove: true });
    if (whose) { sayWhoseRefusal(circleId, body.payload?.authorRef, whose); return true; }
    return false;
  }

  // ── A LATE STATEMENT DOES NOT UNDO WHAT CAME AFTER IT ───────────────────────────────────────────────────────────────
  // A catch-up brings what was missed in the middle (laneHoles.js), so an add can land after its removal, and a removal
  // after the row was put back. The store keeps no trace of a removed row: the statements' own links say which is later.
  // A place not known yet (a link still missing) lands as it always did, and is looked at again when a statement arrives.
  const unplaced = new Map();   // circleId → Map<hash, body>: landed while their place beside the row's others was unknown
  const notePlace = (circleId, body, unknown) => {
    if (unknown) (unplaced.get(circleId) ?? unplaced.set(circleId, new Map()).get(circleId)).set(body.hash, body);
    else unplaced.get(circleId)?.delete(body.hash);
  };
  /** The other held statements of this one's row (an own lane's snapshot is sealed: its subject names the row). */
  const othersOfRow = (circleId, body, stored) => {
    const id = rowIdOf(circleId, body);
    return stored.filter((b) => (b?.kind === 'snapshot' || b?.kind === 'remove') && b.hash !== body.hash
      && (isOwn(circleId) && b.kind === 'snapshot' ? b.subject : rowIdOf(circleId, b)) === id);
  };
  /** Is this snapshot's row removed by a held statement that follows it? */
  async function undoneSince(circleId, body, row) {
    const stored = base.storedStatements(circleId).map((st) => st?.body);
    const removals = othersOfRow(circleId, body, stored).filter((b) => b.kind === 'remove');
    if (removals.length === 0) return false;
    const linksOf = linksIndex(stored);
    let unknown = false;
    for (const b of removals) {
      const place = lineRelation(body.hash, [b.hash], linksOf);
      if (place === 'not-behind') continue;
      // a removal its author may not make undoes nothing
      if (await whoseRefusal(circleId, null, b, row, { remove: true })) continue;
      if ((await verdictFor(circleId, b, { held: row, linksOf })).verdict !== 'apply') continue;
      if (place === 'behind') { notePlace(circleId, body, false); return true; }
      unknown = true;
    }
    notePlace(circleId, body, unknown);
    return false;
  }

  /** The row as it is held after a statement the switches allow, where one of its statements is a removal (null: not held). */
  async function heldAfter(circleId, b, held) {
    if (b.kind === 'remove') return held && await whoseRefusal(circleId, null, b, held, { remove: true }) ? held : null;
    const item = itemOf(circleId, b);
    if (!item || await refusedOnHead(circleId, item, b, held)) return held;
    const row = fixMaker(circleId, item, b, held);
    return !held && await undoneSince(circleId, b, row) ? null : row;
  }

  /** Does a held snapshot of the row follow this removal? */
  function followed(circleId, body) {
    const stored = base.storedStatements(circleId).map((st) => st?.body);
    const snapshots = othersOfRow(circleId, body, stored).filter((b) => b.kind === 'snapshot');
    const linksOf = snapshots.length ? linksIndex(stored) : null;
    const places = snapshots.map((b) => placeAfter(body, b, linksOf));
    const after = places.includes('behind');
    notePlace(circleId, body, !after && places.includes('unknown'));
    return after;
  }

  /**
   * A removal that lands after statements that follow it: the row it removed goes, and the row is what those make of it
   * from nothing, each judged as it stands AFTER the removal (in the order a re-judge takes them: `inRowOrder`). A statement refused on arrival (it changed another's row)
   * may be a new row of its own once that row is gone; one that is refused either way keeps nothing.
   */
  async function landLateRemoval(circleId, store, id, body) {
    // the verified bodies, not the stored ones: only these say when each arrived here
    const { bodies = [] } = await base.readVerifiedBodies(circleId);
    const linksOf = linksIndex(bodies);
    const row = inRowOrder(inArrivalOrder([body, ...othersOfRow(circleId, body, bodies)]
      .map((b) => bodies.find((x) => x.hash === b.hash) ?? b)), linksOf);
    const after = row.slice(row.findIndex((b) => b.hash === body.hash) + 1);
    const judged = [];
    let held = null;
    for (const b of after) {
      const v = await verdictFor(circleId, b, { held, linksOf, keptAct: false });
      judged.push({ b, v });
      if (v.verdict === 'park') parkedIn(circleId).set(b.hash, b); else parkedIn(circleId).delete(b.hash);
      if (v.verdict === 'apply') held = await heldAfter(circleId, b, held);
    }
    let before = null;
    try { before = (await store.get?.(id)) ?? null; } catch { before = null; }
    // the row here is already what followed (it was put back, and that landed first): nothing to do
    if (before && held && before.updatedAt === held.updatedAt && makerOf(circleId, before) === makerOf(circleId, held)) return;
    if (!before && !held) return;
    await rebuildRow(circleId, store, id, judged, { fromNothing: true });
    let now = null;
    try { now = (await store.get?.(id)) ?? null; } catch { now = null; }
    if (now && typeof onItemApplied === 'function') {
      try { await onItemApplied(circleId, now, { fresh: !before, previous: before, authorRef: makerOf(circleId, now) }); } catch { /* indexed later by catch-up */ }
    }
  }

  /** A statement arrived: the rows that held one of unknown place are taken again, when its place is known now. */
  async function placeAgain(circleId) {
    const waiting = unplaced.get(circleId);
    const store = waiting?.size ? storeFor(circleId) : null;
    if (!store) return;
    for (const body of [...waiting.values()]) {
      if (body.kind === 'remove') {
        // it was taken when it landed (its author's right was asked then, of the row it removed): only what follows is new
        if (followed(circleId, body)) await landLateRemoval(circleId, store, rowIdOf(circleId, body), body);
        continue;
      }
      const id = rowIdOf(circleId, body);
      let row = null;
      try { row = (await store.get?.(id)) ?? null; } catch { row = null; }
      if (!(await undoneSince(circleId, body, row ?? itemOf(circleId, body))) || !row) continue;
      await store.delete(id, { sync: false });
      // what else is held of the row is taken again, in the order it arrived, each the act the row as it now stands makes it
      const stored = (await base.readVerifiedBodies(circleId)).bodies ?? [];
      const rest = inRowOrder(inArrivalOrder(othersOfRow(circleId, body, stored)), linksIndex(stored));
      for (const b of rest) await applyToHead(circleId, b, { keptAct: false });
      let after = null;
      try { after = (await store.get?.(id)) ?? null; } catch { after = null; }
      if (!after && typeof onItemRemoved === 'function') { try { await onItemRemoved(circleId, id); } catch { /* never fails the merge */ } }
    }
  }

  /** Put a statement the switches allow (or that no switch judges) on the circle's head: the store's causal merge. */
  async function landOnHead(circleId, store, body, { fresh = false } = {}) {
    if (body.kind === 'snapshot') {
      const item = itemOf(circleId, body);
      if (!item || typeof item.id !== 'string' || !item.id) return;
      // the row as held here, read ONCE: the whose-check and the merge below see the same row, and no second read sits
      // between the switches' verdict and the write (a re-judge running in that gap would be overtaken)
      let previous = null;
      try { previous = (await store.get?.(item.id)) ?? null; } catch { previous = null; }
      if (await refusedOnHead(circleId, item, body, previous)) return;
      if (!previous && await undoneSince(circleId, body, fixMaker(circleId, item, body, null))) return;
      // sync:false — an ingest never re-publishes (the echo loop); origin:true — the causal merge keeps
      // the writer's clock and runs the claim fold, exactly like the legacy mirror's inbound path.
      // whether this device held the row before: a snapshot that is an UPDATE (a claim, an edit) is not a new arrival.
      // A read then a put: two snapshots of one new row landing in the same tick may both read 'new' (one extra
      // announcement at most, never a missed one).
      // …and the row as it was: an assignment is news only when it changed (`assignedEntryFor`)
      const existed = !!previous;
      // the row as it was, kept only where a take-back would need it: a fresh change of a row whose making is not on the
      // log (it is older than the log, or arrived by catch-up), so no allowed statement could rebuild it
      if (fresh && judging && !isOwn(circleId) && previous && body?.hash && !otherStatementOf(circleId, item.id, body.hash)) {
        judgmentsOf(circleId).keepPrevious(body.hash, previous);
      }
      try { await store.put(fixMaker(circleId, item, body, previous), { sync: false, origin: true }); }
      catch (err) {
        // a type this node does not hold (an extension it does not run): the row is not held, the statement stays on
        // the log — the head picks it up the day the type is installed here (a rebuild re-applies what the log holds).
        // Said once per type, never per row.
        // a row whose clock is far ahead of this device's own (or no integer): refused, so one member cannot freeze every
        // later change in the circle; noted once per row, the statement is not taken
        if (err?.code === ROW_CLOCK_TOO_FAR) {
          processRefusalLog().note({ tag: 'gate', lane: 'items', check: 'row-clock', reason: ROW_CLOCK_TOO_FAR });
          return;
        }
        if (/unknown type/.test(String(err?.message ?? err))) {
          if (!notHeldTypes.has(item.type)) { notHeldTypes.add(item.type); console.warn(`[lane] ${circleId}: a "${item.type}" row is not held here (no such type on this node); kept on the log`); }
          return;
        }
        throw err;
      }
      // A snapshot that LANDED (verified, merged) — the seam for anything that indexes what the store holds
      // (the noticeboard bridge into pinboard's index). Best-effort: an indexer must never fail the merge.
      if (typeof onItemApplied === 'function') { try { await onItemApplied(circleId, item, { fresh: !existed, previous, authorRef: body.payload?.authorRef ?? null }); } catch { /* indexed later by catch-up */ } }
    } else if (body.kind === 'remove') {
      const id = body.payload?.id ?? body.subject;
      if (typeof id === 'string' && id) {
        if (await removeRefused(circleId, store, id, body)) return;
        if (followed(circleId, body)) { await landLateRemoval(circleId, store, id, body); return; }
        await store.delete(id, { sync: false });
        if (typeof onItemRemoved === 'function') { try { await onItemRemoved(circleId, id); } catch { /* never fails the merge */ } }
      }
    }
  }

  /**
   * The catch-up serve set: the stored statements PLUS a signed snapshot for every live task head no stored
   * statement covers. Lane entries age out after their retention window while the store row lives on — so a
   * device that was away longer than the window would otherwise never receive the older heads. The extra
   * snapshots are SIGN-ONLY (chained like an append but never persisted here): the requester's ingest lands
   * them on ITS log and merges the head; this device's log is not churned by serving.
   */
  async function catchUpStatements(circleId) {
    const stored = base.storedStatements(circleId);
    const store = storeFor(circleId);
    if (!store || typeof store.list !== 'function') return stored;
    const covered = new Set();
    for (const s of stored) {
      const id = statementRowId(s?.body);
      if (typeof id === 'string' && id) covered.add(id);
    }
    let rows = [];
    try { rows = (await store.list()) ?? []; } catch { return stored; }
    const uncovered = rows.filter((it) => it && typeof it.id === 'string' && !covered.has(it.id) && !isLaneCarriedItem(it)
      && (!isOwn(circleId) || ownBelongs(circleId, it)));
    if (uncovered.length === 0) return stored;
    let resolved = null;
    let ref = refIn(circleId);
    try {
      if (isOwn(circleId)) { const s = await ownSigner(circleId); resolved = s?.identity ?? null; ref = s?.ref ?? null; }
      else resolved = await circleIdentityFor(circleId);
    } catch { return stored; }
    if (!resolved?.pubKey || typeof resolved.sign !== 'function') return stored;
    // a restored device serves no head it would have to chain from nothing (restoreHold): it serves what it holds
    if (typeof mayChain === 'function' && !(await mayChain(circleId, ITEMS_LANE))) return stored;
    const bodies = stored.map((s) => s.body);
    const synthesized = [];
    for (const item of uncovered) {
      const parent = authorHead(bodies, resolved.pubKey);
      const deps = frontier(bodies).filter((h) => h !== parent);
      // the own scope serves what it sends: sealed to the person, or not at all
      const carried = isOwn(circleId) ? ownSnapshotPayload(circleId, item) : { item };
      if (!carried) return stored;
      // `served`: a head this device SERVES, not an act of its writer: marked inside the signed body, so the asker can
      // tell it from an author's statement (the person's own scope has no circle switches and is not marked)
      const statement = signSpine(resolved, {
        kind: 'snapshot', circleId, subject: item.id,
        payload: { ...carried, authorRef: ref, ...(isOwn(circleId) ? {} : { served: true }) }, parent, deps,
      });
      bodies.push(statement.body);   // chain the next synthesized statement after this one
      synthesized.push(statement);
    }
    return [...stored, ...synthesized];
  }

  /**
   * Re-apply every statement this device ALREADY HOLDS for a circle to that circle's head.
   *
   * `storeFor` peeks and never builds (see the realAgent comment where this rail is composed): a
   * statement that arrives for a circle whose store is not open yet PARKS on the log, and the head
   * is supposed to converge "when the circle opens and catch-up runs". It did not. `applyToHead`
   * returned silently on the missing store, nothing re-applied the parked statement, and catch-up
   * could not heal it either — catch-up re-delivers statements the rail does not have, and the rail
   * HAD this one. Permanent loss, deterministic, in the window right after someone joins (F-016).
   *
   * This is the convergence that was described and never wired. It belongs here rather than in a
   * caller because the rail is what knows which statements it holds — and it costs nothing when a
   * head is already current: a re-applied snapshot re-merges to the same result, and a re-applied
   * remove re-deletes nothing (the same idempotence `ingest` already relies on).
   *
   * A circle whose switches are judged here re-applies through the same per-row pass as a re-judge: the statements of a
   * row in arrival order, each the act the allowed ones before it make it (the kept act is the truth only for the row's
   * first statement on this log). Statement by statement, a change whose add was taken back would be read against the
   * store and its kept act, and put back a row the re-judge had dropped.
   *
   * @returns {Promise<number>} statements applied (0 when the store still is not there)
   */
  async function rebuildHead(circleId) {
    if (!storeFor(circleId)) return 0;
    if (judging && !isOwn(circleId)) return rejudge(circleId, { reapply: true });
    let bodies = [];
    try { ({ bodies = [] } = await base.readVerifiedBodies(circleId)); } catch { return 0; }
    let applied = 0;
    // in arrival order: the log reads most-recent-first, and a remove taken before the add it follows would let the add
    // put the row back (a snapshot's merge is order-free by its clock; a remove is not)
    for (const body of inArrivalOrder(bodies)) {
      try { await applyToHead(circleId, body); applied += 1; } catch { /* one bad body must not stop the rest */ }
    }
    return applied;
  }

  return left.on({
    ...base,
    /** The ref this device signs a circle's item statements with (null on an own lane): the maker a local new row is
     *  stamped with (`madeBy`), so the maker's own device and every receiver hold the same one. */
    selfRefFor: (circleId) => (isOwn(circleId) ? null : refIn(circleId)),
    /** The one write path; on the own scope the item is sealed to the person (or nothing is written to the lane). */
    async append(circleId, opts = {}) {
      if (!isOwn(circleId)) {
        const res = await base.append(circleId, opts);
        // this device's own write: the act it was is what the store stamped (a new row is made and changed at one moment)
        const item = opts.kind === 'snapshot' ? opts.payload?.item : null;
        if (judging && res?.statement?.body?.hash && typeof item?.createdAt === 'string' && typeof item?.updatedAt === 'string') {
          judgmentsOf(circleId).noteAct(res.statement.body.hash, item.createdAt === item.updatedAt ? 'add' : 'change');
        }
        return res;
      }
      if (opts.kind === 'snapshot') {
        const payload = ownSnapshotPayload(circleId, opts.payload?.item);
        if (!payload) return null;
        return base.append(circleId, { ...opts, payload });
      }
      if (!ownSeal()) return null;
      return base.append(circleId, { ...opts, payload: { ...(opts.payload ?? {}), ...ownDelegation(circleId) } });
    },
    catchUpStatements,
    rebuildHead,
    /** Judge the circle's held statements again (the settings lane calls it through the kept-changes note). */
    rejudge,
    /**
     * VERIFY without landing (a device that does not hold the lane, carrying on): a served head is never carried on,
     * whoever asked for it asked for itself.
     */
    async verify(circleId, statement) {
      if (isServedHead(circleId, statement?.body)) { refuseServed(); return { ok: false, reason: 'served head not asked for' }; }
      return base.verify(circleId, statement);
    },
    /**
     * The full gate (signature + declared kind + key↔ref binding), then the head apply. `ctx.asked`: the statement came in
     * a catch-up batch this device asked for (`frontierReplay.js`); only then is a SERVED head taken.
     */
    async ingest(circleId, statement, ctx = {}) {
      if (isServedHead(circleId, statement?.body) && ctx?.asked !== true) { refuseServed(); return { ok: false, reason: 'served head not asked for' }; }
      const res = await base.ingest(circleId, statement);
      // a statement this log already holds was applied when it first landed: applying it again would put back what a
      // later statement removed (a sibling re-carrying an old snapshot after the delete)
      if (res?.ok && !res.existed) {
        try { await applyToHead(circleId, statement.body, { fresh: true }); }
        catch { /* the entry landed; the head converges on the next snapshot/catch-up */ }
        if ((unplaced.get(circleId)?.size ?? 0) > 0) { try { await placeAgain(circleId); } catch { /* next arrival */ } }
        // a statement that arrived may be the link a parked one waited for
        if (judging && (parked.get(circleId)?.size ?? 0) > 0) { try { await rejudge(circleId); } catch { /* next arrival */ } }
      }
      return res;
    },
  });
}

/**
 * The write-side emitter: append the signed statement to the local log, then hand it to the fan
 * (best-effort — the local write never blocks on delivery). The local STORE write already happened
 * (the emitter is fed by the store's publish hook), so there is no head apply here.
 */
export function makeItemsEmitter({ rail, fan = null }) {
  if (!rail) return null;
  async function emit(circleId, kind, subject, payload) {
    const res = await rail.append(circleId, { kind, subject, payload });
    if (!res) return null;
    if (typeof fan === 'function') {
      // Best-effort stays best-effort — the local write never blocks on delivery — but a refusal is
      // REPORTED, never swallowed. A fan that fails silently is indistinguishable from one that
      // delivered, which is exactly how a lost statement cost a bisect to find (2026-08-20).
      try { fan(circleId, res.statement); }
      catch (err) {
        console.warn(`[items-lane] fan threw for ${circleId} ${kind}(${String(subject).slice(0, 24)}):`, err?.message ?? err);
      }
    }
    return res.statement;
  }
  return {
    // a roster row and a rules head are never signed onto this lane, whatever path asks (the publish valve, a catch-up
    // republish, anything added later): their own lanes carry them, and a snapshot of one on this lane's log is a
    // statement every receiver refuses while the sender's own log keeps it (a phone's republish signed its rules head,
    // 2026-12-05)
    snapshot: async (circleId, item) => (isLaneCarriedItem(item) ? null : emit(circleId, 'snapshot', item?.id, { item })),
    remove:   (circleId, id)   => emit(circleId, 'remove', id, { id }),
  };
}

/**
 * The publish valve (mirror-shaped, so `wireStoreMirror` wraps it unchanged). The unsigned mirror carry
 * is DELETED: with a lane emitter (a device log was composed — every production shell) everything
 * publishes as a signed lane statement; without one there is NO peer fan at all — content convergence
 * between devices requires the signed lane, and a composition that wants it composes a device log
 * (as every converted test does, through a real join).
 *
 * `requireSigned` closes the downgrade window LOUDLY. The emitter is handed over AFTER boot, while this
 * valve is wired when a circle opens — a write in between must fail visibly on a composition that asked
 * for signed lanes, never silently not-fan.
 */
export function routeItemsMirror({ circleId, emitter, requireSigned = false } = {}) {
  const noDowngrade = () => {
    if (requireSigned && !emitter) {
      throw new Error(
        `routeItemsMirror(${circleId}): a signed lane was required but no emitter is wired yet — `
        + 'refusing to publish (the unsigned mirror carry is deleted)',
      );
    }
  };
  return {
    publishItem(item) {
      noDowngrade();
      // a roster-trail row and a rules head travel by their own lanes' carriers, never as a lane snapshot (rosterTrail.js)
      if (isLaneCarriedItem(item)) return undefined;
      if (emitter && item) return emitter.snapshot(circleId, item);
      return undefined;   // no lane → no fan (the write stays local)
    },
    publishItemRemoved(id) {
      noDowngrade();
      if (emitter) return emitter.remove(circleId, id);
      return undefined;
    },
  };
}

/** Peer handler for `circle-items-broadcast` → the rail's full ingest gate + the head apply. */
/** `onLanded(circleId, statement, fromPeerAddr)` fires once per NEW statement — the sibling carry's seam. */
export function makeItemsPeerHandler({ rail, onChange = null, onLanded = null, holds = null, onPassed = null, resolveRef = null } = {}) {
  if (!rail) throw new Error('makeItemsPeerHandler: a items rail is required');
  return async function onCircleTask(fromPeerAddr, payload) {
    if (!payload || payload.subtype !== ITEMS_BROADCAST) return NOT_TAKEN;
    const { circleId } = payload;
    if (typeof circleId !== 'string' || !circleId) return NOT_TAKEN;
    // Two carriages, one subtype (as chat): the statement INLINE, or a POD REF (a pod-signal circle's row pointer)
    // resolved through the injected sealed-pod reader. The row holds the signed statement and passes the SAME gate as a
    // fanned one: the pod is transport, never authority. A ref the pod cannot serve yet stays retryable.
    let statement = payload.event ?? null;
    if (!statement && typeof payload.ref === 'string' && payload.ref && typeof resolveRef === 'function') {
      try { statement = (await resolveRef(payload))?.event ?? null; } catch { statement = null; }
    }
    if (!statement?.body || !statement?.sig) return NOT_TAKEN;
    // This device's selection (sync-policy §11) — the same three answers as the chat handler: land · verify
    // and pass on (hold nothing, still carry) · refuse (the kring is off here).
    const h = typeof holds === 'function' ? holds(circleId) : true;
    if (h === null) return NOT_TAKEN;
    try {
      if (h === false) {
        const v = typeof rail.verify === 'function' ? await rail.verify(circleId, statement) : { ok: false };
        if (v?.ok && typeof onPassed === 'function') { try { await onPassed(circleId, statement, fromPeerAddr); } catch { /* best-effort */ } }
        return v?.ok ? undefined : NOT_TAKEN;
      }
      const res = await rail.ingest(circleId, statement);
      if (res?.ok && typeof onChange === 'function') { try { onChange(circleId); } catch { /* best-effort */ } }
      if (res?.ok && !res.existed && typeof onLanded === 'function') {
        try { await onLanded(circleId, statement, fromPeerAddr); } catch { /* side effects are best-effort */ }
      }
      return res?.ok ? undefined : NOT_TAKEN;   // a refusal stays retryable (see the membership handler)
    } catch { return NOT_TAKEN; /* ingest is best-effort — never throw on a peer message */ }
  };
}
