/**
 * circleEntryRail — THE RAIL: the one write path that turns a circle-scoped system
 * event into durable, signed truth on the device log, and the verified read that projects it back out.
 *
 *   append:  sign (circle-scoped key) → chain (parent + deps — order is DERIVED at fold, never stamped)
 *            → append to the device EventLog (stable id, first-write-wins on audit kinds) → hand to the fan.
 *   read:    verify every stored statement (signature + chain + circle) → check the CLAIMED actor is the
 *            statement's own authorRef (nobody votes as someone else) → verify the key↔ref BINDING
 *            (self-binding or the injected membership resolver — never trusted from the claim) → compute
 *            equivocators (two statements, one author, same parent → disputed) → project the flat events
 *            the pure folds consume.
 *
 * WHY (principles): no central arbiter + tamper-evident trust — governance was trust-based (unsigned events;
 * any device could fabricate an approval); a signed chained statement makes forgery fail verification and
 * double-voting a self-verifying fork-proof. One central surface — one chokepoint every rider (governance
 * now; membership, chat later) enters through. Enforceability — the gate binds at verify-on-read/ingest,
 * not at the sender. Declared kinds — a kind the lane's declaration doesn't carry is refused LOUDLY at
 * append (a misconfigured add-on fails at its own write, not silently).
 *
 * This module is transport- and storage-free by DI: it needs only `eventLog` ({query, appendSilentEntry})
 * and the per-circle signer resolver. The fan stays the caller's (best-effort, never blocks the write).
 */
import { processRefusalLog } from './refusalLog.js';
import { signSpine, verifySpine, authorHead, frontier, isCeremonyKind, processSignatureMemo, processVerdictMemo, spineVerdictKey, signatureEquationBatches, spineSignedMessage, createTimeSlice } from '@onderling/core';
import { laneBodies, authorTips } from './retiredContentCut.js';

/**
 * @param {object} deps
 * @param {{query:Function, appendSilentEntry:Function}} deps.eventLog  the device log
 * @param {(circleId:string)=>Promise<{identity:object, ref:string}|null>} deps.signerFor
 *   the circle-scoped signer + the member ref it represents (basis: realAgent's circleSignerFor).
 * @param {string} deps.entryKind      the EventLog lane these statements ride (e.g. 'governance')
 * @param {string[]} deps.declaredKinds  the statement kinds the manifest declares for this lane (D6 gate)
 * @param {(a:{author:string, ref:string, circleId:string, kind?:string, payload?:object, subject?:string})=>Promise<boolean>|boolean} [deps.verifyBinding]
 *   verifies a FOREIGN author-key ↔ ref binding (roster circleAddress lookup). Receives the statement's
 *   verified kind + payload alongside, for verifiers whose proof rides the statement itself (the grants
 *   lane's carried delegation record). Absent → only self-signed statements resolve (single-device honest
 *   degrade; the fan's ingest supplies the full resolver).
 */
/**
 * `compactableKinds`: the kinds this lane's fold may call dead and compact to a tombstone (only the membership lane's
 * `member-props` today). A tombstone of any other kind is never made here, so one found in the log was planted: the
 * read side drops it. Empty by default: a lane that never compacts takes no tombstone at all.
 */
/**
 * A FORK NAMES ITS KEY. Beside the disputed refs (the person, which the vote count discounts), each read names the SIGNING
 * KEY that forked and each parent it forked off (`null`: its first slot). Content alone, so every device that holds both
 * siblings names the same; what the key signed is then judged by its causal place against those parents
 * (forkedKeyActs.js). A person's next address, admitted by the retire ceremony, is another key and is not named.
 */
function forkTracker() {
  const forkedKeys = new Map();
  const seen = new Map();   // `${key}|${parent}` → Set(hash)
  const keySiblings = (b) => {
    if (typeof b?.author !== 'string' || !b.author || typeof b.hash !== 'string') return;
    const k = `${b.author}|${b.parentHash ?? ''}`;
    const set = seen.get(k) ?? new Set();
    set.add(b.hash);
    seen.set(k, set);
    if (set.size < 2) return;
    const parents = forkedKeys.get(b.author) ?? new Set();
    parents.add(b.parentHash ?? null);
    forkedKeys.set(b.author, parents);
  };
  return { forkedKeys, keySiblings };
}

export function makeCircleEntryRail({ eventLog, signerFor, entryKind, declaredKinds, verifyBinding, crossLanes = [], groundsOf = null, signatureMemo = null, verdictMemo = null, compactableKinds = [], refusalLog = processRefusalLog(), mayChain = null } = {}) {
  if (!eventLog || typeof eventLog.query !== 'function' || typeof eventLog.appendSilentEntry !== 'function') {
    throw new Error('circleEntryRail: an eventLog with query + appendSilentEntry is required');
  }
  if (typeof entryKind !== 'string' || !entryKind) throw new Error('circleEntryRail: entryKind required');
  if (!Array.isArray(declaredKinds) || declaredKinds.length === 0) {
    throw new Error('circleEntryRail: declaredKinds required (a rail lane with no declared kinds is inert)');
  }
  const compactable = new Set((Array.isArray(compactableKinds) ? compactableKinds : []).filter((k) => declaredKinds.includes(k)));

  /** This lane's entries in one circle: from the log's index when it has one (the device EventLog), so a read costs the
   *  lane and not a copy of the whole log; else the whole-log filter (a minimal log, a test's). Same entries, same order. */
  const laneEntries = (circleId) => (typeof eventLog.entriesOf === 'function'
    ? eventLog.entriesOf(entryKind, circleId)
    : eventLog.query({})).filter((e) => e && e.type === entryKind && e.circleId === circleId && e.payload?.body);
  /** The stored signed statements for one circle (raw — verification is the read side's job). */
  const storedStatements = (circleId) => laneEntries(circleId).map((e) => e.payload);
  /** The same, oldest ARRIVAL here first (the log reads newest-first). */
  const statementsAsArrived = (circleId) => storedStatements(circleId).reverse();
  /** The same, with each statement's POSITION on this device's log (`seq`, stamped at append/ingest, never by
   *  a writer). A re-read hands it to the binding: a statement that landed here BEFORE a retirement landed
   *  keeps binding to the address it was signed with — revocation cuts the future, not the past. */
  const storedEntries = (circleId) => laneEntries(circleId)
    .map((e) => ({ statement: e.payload, atSeq: Number.isFinite(e.seq) ? e.seq : null }));

  const entryId = (stmt) => `${entryKind}:${stmt.body.hash}`;

  /**
   * THE LANE IS SERIALISED PER CIRCLE — one queue that both append and ingest ride.
   *
   * APPEND: `appendOne` computes its `parent` by READING the log, then appends. Today the section after
   * its one await is synchronous, so overlapping appends happen not to interleave — but that is
   * incidental, one refactor away from a self-fork (one author, two statements, one parent = the fold's
   * equivocation shape). The queue makes the append-order contract STRUCTURAL; the pin in
   * circleEntryRail.test.js goes red without it the moment an await lands in that window.
   *
   * INGEST — and this one is a live bug fixed, not a hardening (2026-08-20): the binding verifier
   * (`rosterBindingVerifier`) carries a per-circle re-entrancy breaker, because the roster projection it
   * calls reads the membership rail, which verifies through the same gate — true recursion, correctly
   * refused. But the breaker's `inFlight` set cannot tell recursion from CONCURRENT SIBLINGS: two
   * statements arriving in the same tick both reach `await listGroupMembers`, and the second is refused
   * as "unverifiable key-ref binding" — a valid, signed, correctly-bound statement silently dropped.
   * Observed live: a task and its claim fanned back-to-back; the second arrival never landed on the
   * peer's log. Serialising ingest per circle means sibling verifies never overlap, so the breaker only
   * ever trips on genuine recursion.
   *
   * ONE queue for both: an append never calls ingest and an ingest never calls append (folds only read;
   * `applyToHead` writes with sync:false, which fires no publish hook), so sharing cannot deadlock — and
   * it also stops an append's head-read racing an ingest's landing. Different circles stay concurrent.
   */
  const laneQueues = new Map();   // circleId → promise chain tail
  function serialised(circleId, run) {
    const prior = laneQueues.get(circleId) ?? Promise.resolve();
    // A failed step must not wedge the lane: the chain is rebuilt from a caught tail.
    const next = prior.then(run, run);
    laneQueues.set(circleId, next.then(() => undefined, () => undefined));
    return next;
  }

  function append(circleId, opts = {}) {
    return serialised(circleId, () => appendOne(circleId, opts));
  }

  /**
   * The one write path. Returns `{ entry, statement }`, or null when no circle signer resolves
   * (the caller may fall back to its legacy path during the per-type cutover — one path per type at a time).
   */
  async function appendOne(circleId, { actor, statement: before = null, ...act } = {}) {
    // one this person signed earlier (`sign`): written as it is, through the gate every statement passes. An append, not
    // an ingest: it is this device's own act, and what follows a statement HEARD does not follow it.
    if (before) { const r = await ingestOne(circleId, before); return r.ok ? { entry: r.entry, statement: before } : null; }
    const signed = await signOne(circleId, act);
    if (!signed) return null;
    const { statement, ref } = signed;
    const entry = eventLog.appendSilentEntry({
      circleId, kind: entryKind, payload: statement, id: entryId(statement), actor: actor ?? ref,
    });
    return { entry, statement };
  }

  /**
   * SIGNED AND NOT WRITTEN: the statement `append` would make now, for a caller that keeps it and writes it later
   * (`append` with `statement`). Signed by the key this device has in the circle NOW, so it can be said after that key is gone. `after`: it
   * follows this statement, itself signed and not written yet, instead of the author's head on the log.
   * @returns {Promise<object|null>}
   */
  function sign(circleId, act = {}) {
    return serialised(circleId, async () => (await signOne(circleId, act))?.statement ?? null);
  }

  async function signOne(circleId, { kind, subject, payload, signer, after = null } = {}) {
    if (!declaredKinds.includes(kind)) {
      // An undeclared kind is a bug at the DECLARING side — fail loudly at the write, never silently.
      throw new Error(`circleEntryRail(${entryKind}): kind "${kind}" is not declared [${declaredKinds.join(', ')}]`);
    }
    // A RESTORED DEVICE WITHOUT ITS HISTORY chains from nothing: a second statement off the parent its earlier device
    // already used, a fork every member answers by distrusting the address. Held until the history answered (restoreHold).
    // `kind` rides along: a circle's creation passing the hold founds it there (restoreHold.js). A held statement is never
    // dropped in silence: the log says what waited.
    if (typeof mayChain === 'function' && !(await mayChain(circleId, entryKind, { kind }))) {
      console.info(`[restore-hold] held a ${kind} in ${String(circleId).slice(0, 12)} (${entryKind}): this device's history there has not answered yet`);
      return null;
    }
    // The signer AFTER that: a re-key can move this device's address while it waits (actsWaitForMove.js).
    let resolved = null;
    // A per-call signer override: ceremony statements are signed with the CEREMONY key
    // (phrase-derived), not the device's circle identity (custody D1).
    try { resolved = signer ?? await signerFor(circleId); } catch { resolved = null; }
    const identity = resolved?.identity ?? resolved;
    const ref = resolved?.ref ?? identity?.pubKey ?? null;
    if (!identity?.pubKey || typeof identity.sign !== 'function') return null;
    const bodies = storedStatements(circleId).map((s) => s.body);
    const parent = after ?? authorHead(bodies, identity.pubKey);
    // `groundsOf`: what an act of this lane rests on, named too, so its place does not hang on a statement in between arriving
    const deps = [...frontier(bodies), ...(typeof groundsOf === 'function' ? groundsOf(bodies, { kind, subject, ref }) : [])].filter((h) => h !== parent);
    // …and the author's OWN heads on the circle's linked lanes (`crossLanes`), in the signed payload as `laneHeads`: what
    // this key signed there came before this statement, and only a link in the signed statement lets every device read
    // that order. A fork judge keeps a forked key's acts from before its fork by it (forkedKeyActs.js). Not in `deps`:
    // those are this lane's parents (the fold's depth, a gap's ask), and a hash from another lane is never here.
    const laneHeads = [];
    for (const lane of Array.isArray(crossLanes) ? crossLanes : []) {
      if (typeof lane !== 'string' || !lane || lane === entryKind) continue;
      // every one: another device of this person at the same address has its own, and nobody names it for that device
      for (const head of authorTips(laneBodies(eventLog, lane, circleId), identity.pubKey)) if (!laneHeads.includes(head)) laneHeads.push(head);
    }
    // The member ref rides the SIGNED payload — the read side verifies the binding, never trusts the claim.
    const statement = signSpine(identity, {
      kind, circleId, subject, payload: { ...(payload ?? {}), ...(laneHeads.length ? { laneHeads } : {}), authorRef: ref }, parent, deps,
    });
    return { statement, ref };
  }

  /**
   * INGEST — a statement received from a peer: verify (signature + chain + circle + declared kind + the
   * key↔ref binding) BEFORE it may land on this device's log. Idempotent by stable id.
   */
  /** verifySpine THROWS on structurally-garbage input (e.g. a wrong-size signature) — a malicious peer must
   *  get a refusal, never an exception, so every verify on the receive path goes through this wrapper. */
  // Verify-on-read verifies each distinct signed statement ONCE per PROCESS: the one memo (`processSignatureMemo`, or a
  // test's own) keeps only the pure signature check, keyed by the verifier, the key, the signature and the statement's
  // exact bytes (a tampered stored statement misses and is refused); the chain, kind, circle and every binding below
  // are re-decided on every read. Every rail over the same log (the agent's and a shell's) shares it.
  const memo = signatureMemo ?? processSignatureMemo();
  const verifySignature = memo.verifierFor('spine');
  // …and one level up, the VERDICT memo (the process's, unless a test hands its own signature memo and no verdict memo):
  // a statement that passed on one read, asked the same on the next, skips the canonical form and the hashes as well
  // (a cold start on the Samsung re-checked 71 statements 554 times). Only a pass; the binding and every rule below are
  // still decided on every read.
  const verdicts = verdictMemo ?? (signatureMemo ? null : processVerdictMemo('spine'));
  // Where the device's fast check is a BATCH off the thread (WebCrypto on the web), a read checks its statements ahead
  // as one batch into the memo, and the synchronous checks below are answered from memory. Elsewhere (the box's
  // node:crypto, tweetnacl) the synchronous check is the fast one and nothing is done twice. The memo's only writer is
  // still the real check; everything below is re-decided as before.
  const checkAhead = async (entries, circleId) => {
    if (!signatureEquationBatches() || typeof memo.checkBatch !== 'function') return;
    const items = [];
    for (const { statement: s } of entries) {
      // a statement whose verdict is already known needs no canonical form and no batch slot
      if (verdicts) { const k = spineVerdictKey(s, { expectedCircleId: circleId }); if (k && verdicts.has(k)) continue; }
      // the bytes the author SIGNED (format v2: the header, which commits to the payload): a tombstone keeps that header,
      // so it is checked ahead like any other statement
      if (typeof s?.sig !== 'string' || typeof s?.body?.author !== 'string') continue;
      try { items.push({ msg: spineSignedMessage(s.body), sig: s.sig, pubKey: s.body.author }); } catch { /* the check below refuses it */ }
    }
    try { await memo.checkBatch('spine', items); } catch { /* the synchronous check answers */ }
  };
  // EVERY REFUSAL SAYS WHY (L857): a statement this rail refuses leaves one record in the device's structured log
  // (lane, check, reason code; repeats counted), never the circle, the key or the content
  const refused = (check, reason) => { try { refusalLog?.note?.({ lane: entryKind, check, reason }); } catch { /* never breaks a read */ } };
  const safeVerify = (statement, circleId) => {
    let v;
    try { v = verifySpine(statement, { expectedCircleId: circleId, verifySignature, verdictMemo: verdicts }); }
    catch (err) { v = { ok: false, reason: `unverifiable: ${err?.message ?? err}` }; }
    if (!v?.ok) refused('verify', v?.reason);
    return v;
  };

  function ingest(circleId, statement) {
    return serialised(circleId, () => ingestOne(circleId, statement));
  }

  /**
   * VERIFY without landing — the same gate `ingest` applies (signature, declared kind, author↔ref binding) and
   * nothing appended. What a device that does not HOLD this lane runs before it carries a statement on to its
   * siblings (sync-policy §11.3: hold nothing, still carry — and never carry what did not verify).
   */
  async function verify(circleId, statement) {
    const v = statement && safeVerify(statement, circleId);
    if (!v || !v.ok) return { ok: false, reason: v?.reason ?? 'malformed' };
    if (!declaredKinds.includes(v.body.kind)) return { ok: false, reason: `undeclared kind: ${v.body.kind}` };
    // a TOMBSTONE (the payload dropped by a compacting device) is taken only for a kind this lane compacts; it names who
    // said it in its signed header
    const tomb = statement.tombstone === true;
    if (tomb && !compactable.has(v.body.kind)) return { ok: false, reason: `not a compactable kind: ${v.body.kind}` };
    const ref = tomb ? v.body.authorRef : v.body.payload?.authorRef;
    if (typeof ref !== 'string' || !ref) return { ok: false, reason: 'missing authorRef' };
    const payloadForBinding = tomb ? { authorRef: ref } : v.body.payload;
    if (!(await bindingOk(v.body.author, ref, circleId, v.body.kind, payloadForBinding, v.body.subject, null, v.body.hash))) return { ok: false, reason: 'unverifiable key-ref binding' };
    return { ok: true, body: v.body };
  }
  async function ingestOne(circleId, statement) {
    const v = await verify(circleId, statement);
    if (!v.ok) return v;
    // Report whether this statement is NEW here — a windowed catch-up's progress guard must not count a
    // re-delivered duplicate as progress (that is how two diverged peers would page forever).
    const id = entryId(statement);
    const prior = typeof eventLog.entryById === 'function' ? eventLog.entryById(id) : (eventLog.query({}).find((e) => e && e.id === id) ?? null);
    // A FULL statement takes the place of a tombstone that ARRIVED with its hash (the header both signed). A tombstone
    // proves itself, so anyone holding a statement can strip it and pass it on; the log keeps the first write of a
    // membership entry, so without this the full one arriving later was a "duplicate" and a member's current properties
    // were gone here for good. Never in place of one THIS device compacted (its fold called it superseded: the bytes stay
    // gone), and never the other way round (a tombstone does not replace a full statement: the first write stays).
    if (prior && prior.payload?.tombstone === true && prior.compactedHere !== true && statement.tombstone !== true
      && typeof eventLog.compactEntries === 'function') {
      eventLog.compactEntries([id], (e) => ({ ...e, payload: statement }));
      return { ok: true, entry: eventLog.entryById?.(id) ?? prior, existed: false };
    }
    const entry = eventLog.appendSilentEntry({ circleId, kind: entryKind, payload: statement, id });
    return { ok: true, entry, existed: !!prior };
  }

  /** Is `author` (a circle key) genuinely `ref`'s key IN this circle? Self-binding, else the injected resolver. */
  async function bindingOk(author, ref, circleId, kind = null, payload = null, subject = null, atSeq = null, hash = null) {
    // Self-binding: a statement signed with this device's own circle key, as its own self. Never enough for a CEREMONY
    // kind — that binds only by the root's reveal (the binding verifier's rule), and a person's full devices share one
    // circle key, so "signed with my key" includes a lost device of mine; the verifier is told it is OWN, so it checks
    // the reveal against this self's own commitment (a device holds no row for itself where it founded the circle).
    let own = false;
    try {
      const mine = await signerFor(circleId);
      const myId = mine?.identity ?? mine;
      own = myId?.pubKey === author && (mine?.ref ?? myId.pubKey) === ref;
      // …or one of this device's OTHER selves there (`others`: a persona's own key in this circle): a leave takes the
      // circle off the persona, and its own leave must still bind on its own device
      const others = !own && mine?.others ? (typeof mine.others === 'function' ? await mine.others() : mine.others) : null;
      if (Array.isArray(others)) own = others.some((o) => o?.pubKey === author && o?.ref === ref);
    } catch { own = false; }
    if (own && !isCeremonyKind(kind)) return true;
    if (typeof verifyBinding === 'function') {
      let bound = false;
      try { bound = !!(await verifyBinding({ author, ref, circleId, kind, payload, subject, atSeq, hash, own })); } catch { bound = false; }
      if (!bound) refused('binding', 'key not bound to its member');
      return bound;
    }
    return false;   // no resolver → only self-signed statements fold (honest single-device degrade)
  }

  /**
   * READ — verify + resolve + project the flat events the pure folds consume, plus the DISPUTED ref set
   * (equivocators: two statements by one author off the same parent — the fork-proof, discounted by the fold).
   *
   * Projection contract (governance): statement kind → `event`, statement subject → `proposalId`, the payload
   * carries the rest; the statement's own `authorRef` must BE the claimed actor (`voter` ?? `by`) — a valid
   * signature does not let a member act as someone else.
   *
   * VERIFIED IS NOT AUTHORISED: a statement lists here when it is signed, of a declared kind, and its key is bound to a
   * row the circle's trail holds. That row outlives a removal, so a removed member's later statements list here too
   * (the lane cannot judge by the roster it builds, and a statement made before a removal that lands late must count).
   * Whether one TAKES EFFECT is the fold's: the author's authority at its causal point, deny-wins, a redemption admits once.
   */
  async function readVerified(circleId) {
    const events = [];
    const seenByAuthorParent = new Map();   // `${author}|${parent}` → Set(hash) — fork detection
    const disputedRefs = new Set();
    const { forkedKeys, keySiblings } = forkTracker();   // the signing key that forked → the parents it forked off
    const stored = storedEntries(circleId);
    await checkAhead(stored, circleId);
    const slice = createTimeSlice();   // a read of many statements gives the thread back between checks
    for (const { statement: stmt, atSeq } of stored) {
      await slice();
      if (stmt?.tombstone === true) continue;   // a compacted statement has no event to project (L121)
      const v = safeVerify(stmt, circleId);
      if (!v.ok) continue;
      const b = v.body;
      if (!declaredKinds.includes(b.kind)) continue;
      // THE KEY FORKED whatever it is bound to now: its signature on both siblings is the proof (a statement whose
      // binding no longer holds, a retired address's, still shows that this key signed it)
      keySiblings(b);
      const ref = b.payload?.authorRef;
      if (typeof ref !== 'string' || !ref) continue;
      const actor = b.payload.voter ?? b.payload.by ?? null;
      if (actor !== null && actor !== ref) continue;              // acting-as-someone-else → drop
      if (!(await bindingOk(b.author, ref, circleId, b.kind, b.payload, b.subject, atSeq, b.hash))) continue;  // unverifiable binding → drop
      const forkKey = `${b.author}|${b.parentHash ?? ''}`;
      const set = seenByAuthorParent.get(forkKey) ?? new Set();
      set.add(b.hash);
      seenByAuthorParent.set(forkKey, set);
      if (set.size > 1) disputedRefs.add(ref);                    // the self-verifying fork-proof
      const { authorRef, laneHeads, ...payload } = b.payload;   // the rail's own fields (RAIL_PAYLOAD_FIELDS) are not said
      // `hash` + `parentHash` ride into the projection so a fold can order one AUTHOR's statements by
      // their own chain (a revote supersedes by ancestry, never by a writer-stamped wall clock).
      events.push({ ...payload, kind: entryKind, event: b.kind, proposalId: b.subject, hash: b.hash, parentHash: b.parentHash ?? null, atSeq });
    }
    return { events, disputed: disputedRefs, forkedKeys };
  }

  /**
   * READ (body-shaped) — for folds that consume raw statement BODIES (rosterFold-style) rather than the
   * flat-event projection above. Same gates: verify, declared kind, actor==authorRef when claimed, the
   * key↔ref binding — and the AUTHOR IS RESOLVED TO ITS REF, because those folds' authority rules
   * (founders, self-authored leave, admin evict) live in ref space. Returns the disputed ref set alongside.
   * Verified, not authorised: see readVerified.
   */
  async function readVerifiedBodies(circleId, { kinds = null } = {}) {
    const bodies = [];
    const seenByAuthorParent = new Map();
    const disputed = new Set();
    const { forkedKeys, keySiblings } = forkTracker();
    const stored = storedEntries(circleId);
    await checkAhead(Array.isArray(kinds) ? stored.filter(({ statement: s }) => kinds.includes(s?.body?.kind)) : stored, circleId);
    const slice = createTimeSlice();
    for (const { statement: stmt, atSeq } of stored) {
      await slice();
      if (stmt?.tombstone === true) {
        // A TOMBSTONE (format v2): the header and its signature, the payload dropped on the fold's own word. It is
        // checked like any statement (the signature over the header, the chain hash), only a kind this lane compacts is
        // taken, and it hands the fold the header's authorRef and nothing else. Its key↔ref BINDING was checked where it
        // entered (ingest, or the bound statement it was compacted from), and the signed header cannot change the ref;
        // checking it again here awaited a roster read from INSIDE a roster read (the shared in-flight read waited on
        // itself: a deadlock, measured in memberPropsSupersede).
        if (!compactable.has(stmt?.body?.kind)) continue;
        const v = safeVerify(stmt, circleId);
        if (!v.ok) continue;
        const b = v.body;
        const ref = b.authorRef;
        if (typeof ref !== 'string' || !ref) continue;
        bodies.push({ ...b, payload: { authorRef: ref }, author: ref, authorKey: b.author, atSeq, tombstone: true });
        continue;
      }
      // A NARROWED READ (the ceremony retirements alone) drops other kinds BEFORE the signature check: the kind is inside
      // the signed bytes, so a statement kept by a changed kind fails its check below, and one dropped is never used. Fork
      // detection here already runs only over the statements kept, so nothing it computes changes.
      if (Array.isArray(kinds) && !kinds.includes(stmt?.body?.kind)) continue;
      const v = safeVerify(stmt, circleId);
      if (!v.ok) continue;
      const b = v.body;
      if (!declaredKinds.includes(b.kind)) continue;
      // THE KEY FORKED whatever it is bound to now: its signature on both siblings is the proof (a statement whose
      // binding no longer holds, a retired address's, still shows that this key signed it)
      keySiblings(b);
      const ref = b.payload?.authorRef;
      if (typeof ref !== 'string' || !ref) continue;
      // The read side verifies with the SAME kind-aware rule as ingest (decided 2026-08-20): what
      // the fold consumes must pass the gate the wire passed — a statement whose kind demands a
      // stricter signer (membership's ceremony rule) is held to it on every re-read too. The one
      // thing a re-read knows that ingest did not: WHEN this statement landed here (`atSeq`), so an
      // address retired since then still binds for what it signed before the retirement landed.
      if (!(await bindingOk(b.author, ref, circleId, b.kind, b.payload, b.subject, atSeq, b.hash))) continue;
      const forkKey = `${b.author}|${b.parentHash ?? ''}`;
      const set = seenByAuthorParent.get(forkKey) ?? new Set();
      set.add(b.hash);
      seenByAuthorParent.set(forkKey, set);
      if (set.size > 1) disputed.add(ref);
      // `authorKey` keeps the SIGNING key beside the resolved ref: a member's devices each chain from their
      // own key, so a fold that detects forks must key them by the key, not by the member (two devices of
      // one person are two chains, not one author equivocating).
      bodies.push({ ...b, author: ref, authorKey: b.author, atSeq });
    }
    return { bodies, disputed, forkedKeys };
  }

  /**
   * TOMBSTONE the statements the FOLD has called dead (L121 — `rosterFold.superseded`, statement hashes the roster
   * fold computes identically on every device). The entry stays; its payload becomes a skeleton that keeps every
   * CHAIN field (hash · author · parentHash · deps · kind · subject · the authorRef) and sheds the content — so the
   * author's chain and every later statement's causal depth are exactly what they were, and only the bytes go.
   * The rail translates hashes to entry ids and decides nothing. Returns how many entries were tombstoned.
   */
  // A TOMBSTONE keeps the signed HEADER and its signature and drops only the payload (format v2: the header commits to
  // the payload by its digest, so the tombstone still proves itself, can be served to a late joiner, and a planted one fails)
  const tombstoneOf = (stmt) => {
    // keeping `payload: { authorRef }` only, which the chain walks read (the verifier accepts exactly that on a tombstone)
    const { payload, ...head } = stmt?.body ?? {};
    const ref = typeof head.authorRef === 'string' ? head.authorRef : null;
    return { tombstone: true, body: { ...head, ...(ref ? { payload: { authorRef: ref } } : {}) }, sig: stmt?.sig, ...(stmt?.by ? { by: stmt.by } : {}) };
  };
  function compact(circleId, hashes) {
    if (typeof eventLog.compactEntries !== 'function') return 0;
    const ids = [...(hashes ?? [])].filter((h) => typeof h === 'string' && h).map((h) => `${entryKind}:${h}`);
    if (ids.length === 0) return 0;
    // only a kind this lane compacts: tombstoning anything else would be read back as planted and dropped
    const live = new Set(eventLog.query({}).filter((e) => e && e.type === entryKind && e.circleId === circleId && e.payload?.body && e.payload.tombstone !== true && compactable.has(e.payload.body.kind)).map((e) => e.id));
    // `compactedHere`: THIS device's fold called it superseded (so a re-sent original never brings the bytes back), as
    // opposed to a tombstone that ARRIVED (which may be a live statement someone stripped: the full one replaces it)
    return eventLog.compactEntries(ids.filter((id) => live.has(id)), (e) => ({ ...e, payload: tombstoneOf(e.payload), compactedHere: true }));
  }

  /**
   * Is this STORED statement still what its author signed (its chain hash recomputes and its own signature passes, on
   * this device, now)? What a catch-up or a carry sends on must pass this: a statement whose stored bytes or signature
   * changed after it landed would be refused by every receiver, which then holds a silent hole. A tombstone passes only
   * for a kind this lane compacts, and only if its header still checks (format v2: it keeps its signature). Not the
   * binding: who the author was is history, judged by the receiver.
   */
  const checkSigned = (circleId, statement) => !!statement && (statement.tombstone !== true || compactable.has(statement?.body?.kind)) && safeVerify(statement, circleId)?.ok === true;

  /** A STORED LOG ENTRY of this lane, judged as an arrival: its statement must verify here, now (what a history restore
   *  runs before an entry lands on a fresh device's log). The binding is not judged here: every read re-decides it. */
  const checkEntry = (entry) => !!entry && entry.type === entryKind && typeof entry.circleId === 'string'
    && checkSigned(entry.circleId, entry.payload);

  // `deviceLog`: what a judge keyed per device reads by (the content judge's kept settings changes)
  return { entryKind, deviceLog: eventLog, append, sign, ingest, verify, readVerified, readVerifiedBodies, storedStatements, statementsAsArrived, compact, checkSigned, checkEntry };
}

export default makeCircleEntryRail;
