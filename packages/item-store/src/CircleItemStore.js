/**
 * CircleItemStore — a generic, per-circle, TYPE-INDEXED item store (cluster L · L1, the keystone).
 *
 * The data half of the dissolve: storage is keyed by **circle (scope) + data-type**, NOT by app-origin.
 * One store per circle (the `rootContainer` is the circle's routed pod path — `PodRouting` already keys the
 * pod by `circleId ≡ circleId`). Items are typed (`{id, type, …}`) and validated against the injected registry
 * (`@onderling/item-types`) on write. So ANY function over the registry's types can read/write here, and
 * `app-origin` is demoted to a capability/provenance TAG, not the storage key.
 *
 * Deliberately MINIMAL + generic: pure typed CRUD + a `type` index. Type-specific lifecycle (a task's
 * claim/submit/approve, a list's ordering, …) lives in FUNCTIONS over this store — NOT baked in here (that
 * coupling is exactly what the per-app `ItemStore` had, and what dissolve unwinds). Cross-peer propagation
 * (decentralised tier) + sealing are layered by the substrate (PodRouting + the SealedPodClient DataSource),
 * NOT this class — `dataSource` is injected, so a sealed/pod-backed source plugs in transparently.
 *
 * Isolation is preserved WITHOUT app-keyed storage: the per-circle SEAL + the capability boundary (cluster B)
 * gate access, so mixing apps' typed items in one circle store loses nothing. (See REMAINING-WORK.md cluster L.)
 *
 * WHAT IT HOLDS IN MEMORY. Once read, the store keeps each item's stored text (id → text, with its type, which is the
 * type index) and serves reads from there while nothing beneath it has changed — Vandaag's blocks list every circle's
 * store on each landing, and reading, parsing and walking every record again was most of a 2 s block of JS per screen
 * on a phone. "Nothing changed" is the data source's own `revision` (bumped on every change to the medium): a write the
 * store did not make itself — another circle's on a shared medium, a pod pull, a forget, a restore — drops what it
 * holds and the next read loads once more. A source without a `revision` gets no memory. What is held is the text a
 * read already returns in the clear on this device (the medium below seals it at rest), for as long as this store
 * object lives — no copy outlives the agent, and every read still hands out fresh objects.
 *
 * @example
 *   const store = new CircleItemStore({ dataSource, rootContainer, registry });
 *   await store.put({ type: 'task', text: 'fix the tap' });   // validated, id assigned
 *   await store.listByType('task');                            // the type index
 */
import { ulid } from './ulid.js';
import { causalWinner, reconcileClaim, applyClaimOverlay, claimClusterEqual, mergeFieldClocks, mergeSetUnion } from './causalMerge.js';
import { defaultResolutionRegistry, RESOLUTION } from './resolutionPolicy.js';
import { parseUntrustedJson, param, PARAM_SCOPE, PARAM_KIND } from '@onderling/core';

/**
 * How far ahead of this store's own counter an INBOUND row's clock may be. The merge orders content by the Lamport
 * clock and a store advances its counter to the highest clock it sees, so one row stamped near the top of the number
 * range would lift every reader past where +1 counts: its writer wins every tie, and an honest later change never
 * crosses. Wide on purpose: a device far behind, or just restarted (its counter is rebuilt lazily), still takes in an
 * honest circle's rows. Not yet covered: a device that holds nothing in a circle whose counters passed the bound. A
 * member can still hold a row inside the bound; the check against the statement's parent and deps is the later step.
 */
export const ROW_CLOCK_LEAD_MAX = param({ key: 'items.rowClockLeadMax', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 1_000_000 });
/** The error code of an inbound row refused for its clock (not a safe integer, or too far ahead). */
export const ROW_CLOCK_TOO_FAR = 'row-clock-too-far';

/** The one check a held text gets, at the write (a loaded text gets it as it is loaded): held text is then parsed plainly. */
function heldSafe(text) {
  try { parseUntrustedJson(text); return true; } catch { return false; }
}

const ITEMS_DIR = 'items';

/**
 * Generic, per-circle, type-indexed item store over an injected `core.DataSource`: typed
 * `put` / `get` / `delete` / `list` / `listByType`, optional schema validation via an injected
 * item-types registry, causal inbound merge (`put` with `origin: true`), and an optional
 * publish-on-write sync hook (`setSyncHook`). Type-specific lifecycle lives in functions over this
 * store, not in the class. See the module doc for the design rationale.
 */
export class CircleItemStore {
  /** @type {import('@onderling/core').DataSource} */ #source;
  /** @type {string} */                            #root;
  /** @type {((item:object)=>{ok:boolean,errors?:Array})|null} */ #validate;
  /** @type {{publishItem?:(item:object)=>any, publishItemRemoved?:(id:string)=>any}|null} */ #syncHook = null;
  // The per-(device, circle) LAMPORT clock — the content-LWW ordering coordinate (#33 / DESIGN §4). This is its
  // HOME: this store IS the circle's log for this device, and `createCircleStores` caches one instance per circle,
  // so an in-memory counter here is exactly "per (device, circle)". It re-derives from the log rather than being
  // persisted separately (principle 4 — rebuildable): the canonical Lamport rule is "counter ≥ every clock this
  // device has SEEN", so the counter is advanced whenever an item is READ (`get`/`list`) or RECEIVED (origin
  // ingest) — see `#observeClock`. A read-modify-write therefore always ticks ABOVE the value it read, so a fresh
  // process re-derives a correct counter from the items it touches, with no cold-start scan blocking the write path.
  /** @type {number} */ #clock = 0;
  // The DECLARATION LAYER (#34): the receiver-enforced `(item-type, field) → resolution policy` registry the
  // inbound merge dispatches on. Injected DOWN at composition (the manifest declares into it); defaults to the
  // safe code floor (`defaultResolutionRegistry` — task's claim cluster is `claim`, everything else content),
  // so a store built without a manifest still dispatches identically to the pre-declaration behaviour.
  /** @type {{ hasChannel:(t:string,r:string)=>boolean }} */ #resolution;
  /** @type {(() => object|null) | null} */ #originOf;
  // WHO MADE A ROW (`madeBy`): this device's circle-scoped self, the SAME ref the items lane signs with (handed down at
  // composition), stamped on a LOCAL write of a NEW row only (one with no `createdAt` yet). Every receiving device sets
  // it from the verified author of that row's first statement; so the maker's own device and every other agree.
  /** @type {(() => string|null) | null} */ #makerRef = null;
  // What this store holds of its items (id → {text, type}) and the source revision it is current at; null = nothing
  // held (never read, a source without a revision, or a change beneath it). See the module doc.
  /** @type {Map<string, {text: string, type: string|undefined}>|null} */ #held = null;
  /** @type {number} */ #heldAt = -1;

  /**
   * @param {object} args
   * @param {import('@onderling/core').DataSource} args.dataSource  read/write/delete/list (routed to the circle's pod)
   * @param {string} args.rootContainer  the circle's store root (e.g. a PodRouting-resolved `…/<circleId>/`)
   * @param {{ validate?: (item:object)=>{ok:boolean,errors?:Array} }} [args.registry]  @onderling/item-types registry;
   *        when present, `put` rejects items that fail `validate`. Injected (no hard dep) — pass a fresh
   *        `createRegistry()` (with any third-party `registerType`d schemas) or the default canonical one.
   * @param {{ hasChannel:(t:string,r:string)=>boolean }} [args.resolution]  the (item-type,field)→policy
   *        registry (`@onderling/item-store` `resolutionPolicy`) the inbound merge enforces. Defaults to the
   *        safe code floor; a composition root injects a manifest-declared one.
   * @param {() => object|null} [args.originOf]  WHAT a local write is made for, when it is made by something other
   *        than a person's own act (a fired planned row: `{ intention: <row> }`): stamped on the item as `origin`, so
   *        every host that holds it can tell — and cleared by a local write made without one. An inbound write
   *        keeps the origin it arrived with.
   */
  constructor({ dataSource, rootContainer, registry, resolution, originOf, makerRef } = {}) {
    if (!dataSource || typeof dataSource.read !== 'function' || typeof dataSource.write !== 'function') {
      throw new Error('CircleItemStore: dataSource (core.DataSource: read/write/delete/list) required');
    }
    if (typeof rootContainer !== 'string' || !rootContainer) {
      throw new Error('CircleItemStore: rootContainer required');
    }
    this.#source   = dataSource;
    this.#root     = rootContainer.endsWith('/') ? rootContainer : `${rootContainer}/`;
    this.#validate = registry && typeof registry.validate === 'function' ? registry.validate : null;
    this.#resolution = (resolution && typeof resolution.hasChannel === 'function') ? resolution : defaultResolutionRegistry();
    this.#originOf = typeof originOf === 'function' ? originOf : null;
    this.#makerRef = typeof makerRef === 'function' ? makerRef : null;
  }

  /** A local write's origin: the provider's, or none (an earlier one is cleared). */
  #stampOrigin(stored) {
    let o = null;
    try { o = this.#originOf?.() ?? null; } catch { o = null; }
    if (o && typeof o === 'object') stored.origin = { ...o };
    else delete stored.origin;
  }

  #uri(id) { return `${this.#root}${ITEMS_DIR}/${id}.json`; }

  /** The source's revision, or null when it keeps none (then nothing is held). */
  #revision() { const r = this.#source.revision; return typeof r === 'number' ? r : null; }
  /** Whether what is held is current: something is held and nothing changed beneath it since. */
  #fresh() { return this.#held !== null && this.#revision() === this.#heldAt; }
  /** Parse a stored text (someone else's JSON) and let its clock advance ours. */
  #parse(raw) {
    const item = typeof raw === 'string' ? parseUntrustedJson(raw) : raw;
    if (item && typeof item === 'object') this.#observeClock(item.clock);   // Lamport: seeing an item advances the clock
    return item;
  }
  /**
   * Parse a HELD text: one that passed the unsafe-key check when it was loaded (`list`) or written (`#change`), so a
   * plain parse gives the same item. Memory is read on every list, and the reviver's walk over every key was the cost.
   */
  #parseHeld(text) {
    const item = JSON.parse(text);   // a held text: checked at its load or its write
    if (item && typeof item === 'object') this.#observeClock(item.clock);
    return item;
  }
  /**
   * Every write and delete of this store goes through here: what is held follows the store's own change only when the
   * source moved by exactly that one change; anything else beneath it in the meantime drops what is held.
   */
  async #change(id, text, type, writeOpts) {
    const wasFresh = this.#fresh();
    const before = this.#revision();
    // the memory this change started from: another change in the await may replace or drop it, and then this one's
    // update belongs to nothing (it is dropped instead — the next read loads)
    const held = this.#held;
    if (text === null) { if (typeof this.#source.delete === 'function') await this.#source.delete(this.#uri(id)); }
    else await this.#source.write(this.#uri(id), text, writeOpts);
    const after = this.#revision();
    const same = wasFresh && held !== null && this.#held === held && this.#heldAt === before;
    if (same && after === before + 1 && (text === null || heldSafe(text))) {
      if (text === null) held.delete(id); else held.set(id, { text, type });
      this.#heldAt = after;
    } else if (!(same && after === before)) {
      // also a text that fails the unsafe-key check: never held, so the next read loads it and refuses it there
      this.#held = null;
    }
  }

  /**
   * Register a SYNC HOOK — fired publish-on-write (cluster L3 / no-pod-sync-off-household). On every `put` the
   * stored item is handed to `publishItem`; on every `delete`, the id to `publishItemRemoved`. This is the seam
   * the household `InMemoryStore` had (`setSyncHook`) that let a peer mirror fan-out writes — now generic on the
   * per-circle store, so the no-pod cross-device sync can ride the CircleItemStore independent of the household
   * agent. Best-effort + non-blocking: a hook throw/rejection never fails the write. Pass `null` to detach.
   * @param {{publishItem?:(item:object)=>any, publishItemRemoved?:(id:string)=>any}|null} hook
   */
  setSyncHook(hook) { this.#syncHook = (hook && typeof hook === 'object') ? hook : null; }

  #emitWrite(item) {
    const fn = this.#syncHook && this.#syncHook.publishItem;
    if (typeof fn !== 'function') return;
    try { const r = fn(item); if (r && typeof r.catch === 'function') r.catch(() => {}); } catch { /* best-effort */ }
  }

  #emitRemove(id, removedItem = null) {
    const fn = this.#syncHook && this.#syncHook.publishItemRemoved;
    if (typeof fn !== 'function') return;
    try { const r = fn(id, removedItem); if (r && typeof r.catch === 'function') r.catch(() => {}); } catch { /* best-effort */ }
  }

  // ── The per-(device, circle) Lamport clock (content-LWW coordinate; #33 / DESIGN §4) ──────────────────────
  /** MAX-ON-OBSERVE — advance the local counter to `max(local, seen)` for any clock this device READS or RECEIVES. */
  /**
   * An inbound row's clock, when it has one, is a safe non-negative integer within ROW_CLOCK_LEAD_MAX of the counter.
   * The counter is rebuilt lazily (each parsed item advances it), so a store just opened may sit far below its circle:
   * before refusing, everything held is read once, which brings the counter up to what this device has seen.
   */
  async #refuseFarClock(seen) {
    if (seen === undefined || seen === null) return;
    const within = () => Number.isSafeInteger(seen) && seen >= 0 && seen - this.#clock <= ROW_CLOCK_LEAD_MAX;
    if (within()) return;
    if (Number.isSafeInteger(seen) && seen >= 0) { await this.list(); if (within()) return; }
    const err = new Error(`CircleItemStore.put: a row clock of ${String(seen)} is refused (this store is at ${this.#clock}; at most ${ROW_CLOCK_LEAD_MAX} ahead)`);
    err.code = ROW_CLOCK_TOO_FAR;
    throw err;
  }

  #observeClock(seen) {
    if (typeof seen === 'number' && seen > this.#clock) this.#clock = seen;
  }

  /** TICK-ON-WRITE — the next Lamport stamp for a LOCAL write (counter + 1, strictly above everything seen). */
  #nextClock() { this.#clock += 1; return this.#clock; }

  /**
   * A LOCAL write that changes a field of a type's STAMPED field-set stamps that set's clock with the write's own clock
   * (the type declares its sets; the store is the one writer of the clock, so no verb stamps it by hand). A set the
   * write leaves as it was keeps its clock (also when the write left the clock out). A clock the writer moved itself is
   * left as written.
   */
  async #stampFieldSets(stored, id) {
    if (!this.#resolution.hasChannel(stored.type, RESOLUTION.FIELD_CLOCK)) return;
    const sets = this.#resolution.fieldClocksOf(stored.type).filter((x) => x.stamped);
    if (!sets.length) return;
    const before = await this.get(id);
    const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
    for (const { clock, fields } of sets) {
      // a clock the writer set itself is left as written; one it left out is the stored one, carried forward
      if (stored[clock] !== undefined) { if (before && !same(stored[clock], before[clock])) continue; }
      else if (before?.[clock] !== undefined) stored[clock] = before[clock];
      if (fields.some((f) => !same(stored[f], before?.[f]))) stored[clock] = stored.clock;
    }
  }

  /**
   * Create or replace a typed item. Requires `item.type` (validated against the registry when one is
   * injected); assigns a ULID `id` when absent. Returns the stored item (with its `id`).
   *
   * `origin:true` — INBOUND CAUSAL INGEST (Objective L). Used by the sync inbound path for a peer's item so the
   * merge resolves by CAUSAL order, not arrival order:
   *   1. Origin metadata is PRESERVED, not re-stamped: the payload's `clock` (the origin's Lamport stamp),
   *      `updatedAt` (display) and `updatedBy` (writer id) survive transport instead of being overwritten with
   *      the local ingest time. The local Lamport counter advances to `max(local, incoming.clock)` (max-on-receive).
   *   2. Before writing, the stored copy is compared via `causalWinner`: a causally-OLDER inbound item (lower
   *      `clock`) does NOT overwrite a newer local edit (it returns the existing item, no write, no fan-out); a
   *      causally-newer inbound wins; true concurrency (equal `clock`) resolves by a deterministic writer-id
   *      tiebreak. See `causalMerge.js` for the guarantees/limits (item-level last-writer-wins, not a field merge).
   * Default `origin:false` is a LOCAL write: it TICKS the counter, stamping a fresh `clock`, and `updatedAt` is the
   * local write time (display only).
   */
  async put(item, { by, now, sync = true, origin = false } = {}) {
    if (!item || typeof item !== 'object') throw new Error('CircleItemStore.put: an item object is required');
    if (typeof item.type !== 'string' || !item.type) throw new Error('CircleItemStore.put: item.type is required');
    if (origin) await this.#refuseFarClock(item.clock);
    const id = (typeof item.id === 'string' && item.id) ? item.id : ulid();
    // Stamp the base metadata (BASE_REQUIRED: type·id·createdAt·createdBy) so every item is well-formed +
    // validates against strict canonical schemas. createdAt/createdBy are PRESERVED on replace. For a LOCAL
    // write updatedAt is always the write time; for an `origin` (inbound) write it PRESERVES the payload's
    // origin clock/writer so causal order can be recovered (falls back to `ts` when the payload omits them).
    // `by` (the actor) is injectable; `now` (an ISO-string clock) for deterministic tests.
    const ts = (typeof now === 'function' ? now() : now) ?? new Date().toISOString();
    const stored = {
      ...item,
      id,
      createdAt: item.createdAt ?? ts,
      createdBy: item.createdBy ?? by ?? 'unknown',
      updatedAt: origin ? (item.updatedAt ?? ts) : ts,     // DISPLAY only (when-edited); no longer read for ordering
      updatedBy: origin ? (item.updatedBy ?? by ?? item.createdBy ?? 'unknown') : (by ?? item.createdBy ?? 'unknown'),
    };
    // The content-LWW coordinate: a LOCAL write TICKS the per-circle Lamport counter (counter + 1); an ORIGIN
    // (inbound) write PRESERVES the payload's `clock` (already spread above) and advances the counter to
    // max(local, incoming) — MAX-ON-RECEIVE — so a later local write out-clocks everything seen. See causalMerge.
    if (!origin && stored.madeBy == null && item.createdAt == null && this.#makerRef) {
      let maker = null;
      try { maker = this.#makerRef(); } catch { maker = null; }
      if (typeof maker === 'string' && maker) stored.madeBy = maker;
    }
    if (origin) this.#observeClock(item.clock);
    else { stored.clock = this.#nextClock(); this.#stampOrigin(stored); await this.#stampFieldSets(stored, id); }
    if (this.#validate) {
      const res = this.#validate(stored);
      if (res && res.ok === false) {
        const msg = (res.errors || []).map((e) => e?.message || JSON.stringify(e)).join('; ');
        throw new Error(`CircleItemStore.put: invalid "${stored.type}": ${msg || 'unknown type / schema error'}`);
      }
    }
    if (origin) {
      // Causal guard: keep the causally-newer side for CONTENT. Compare against the RAW payload (its real origin
      // clock) so a payload without `updatedAt` correctly falls back to last-received-wins rather than tying on
      // the fallback `ts`.
      const existing = await this.get(id);
      if (existing) {
        const keepLocalContent = causalWinner(existing, item) === 'local';
        // RECEIVER-ENFORCED DISPATCH (declaration layer, #34). The claim cluster resolves on its OWN
        // immutable-once-set rule (first-come wins), independent of the content LWW — otherwise the
        // causally-LATER claimant would win, the opposite of first-come (see `reconcileClaim`). WHICH types
        // get that path is decided HERE by the declared `(item-type → claim channel)` registry, NOT by
        // sniffing the payload for claim fields: the receiver enforces the policy, so a sender cannot shape a
        // non-claim item (e.g. a chat message carrying a stray `assignee`) to steal the first-wins merge. A
        // type with no declared `claim` channel resolves by pure content-LWW. (task declares it → identical to
        // the previous always-reconcile behaviour, since only task ever carried the cluster.)
        const overlay = this.#resolution.hasChannel(stored.type, RESOLUTION.CLAIM)
          ? reconcileClaim(existing, item)
          : null;
        // The type's FIELD-CLOCK sets (declared on the type, read from the registry) merge by their own clocks
        // whichever row wins the content merge: each set comes from the side whose clock is newer.
        const clockSets = this.#resolution.hasChannel(stored.type, RESOLUTION.FIELD_CLOCK)
          ? this.#resolution.fieldClocksOf(stored.type)
          : null;
        // …and its grow-only sets merge as a union, whichever row wins (a set only grows; pruned by a shared floor)
        const unionSets = this.#resolution.hasChannel(stored.type, RESOLUTION.SET_UNION)
          ? this.#resolution.setUnionsOf(stored.type)
          : null;
        if (keepLocalContent) {
          // Content stays local; but a CONTENDED claim may still have to change hands even though the content
          // is older, and a field-clock set the inbound changed later still comes across. Resolve just those onto
          // the local copy.
          let merged = overlay ? applyClaimOverlay(existing, overlay) : existing;
          if (overlay && claimClusterEqual(existing, merged)) merged = existing;   // local claim already won
          if (clockSets) merged = mergeFieldClocks(merged, existing, item, clockSets);
          if (unionSets) merged = mergeSetUnion(merged, existing, item, unionSets);
          if (merged === existing) return existing;                        // nothing of the inbound is newer → no churn
          await this.#change(id, JSON.stringify(merged), merged.type);
          if (sync !== false) this.#emitWrite(merged);
          return merged;
        }
        // Content winner is the inbound item; overlay the WINNING claim (which may be the LOCAL one — first-come)
        // onto it so a causally-newer content edit cannot drop an earlier claim, and the newer side of each
        // field-clock set (which may be the local one).
        if (overlay || clockSets || unionSets) {
          let merged = overlay ? applyClaimOverlay(stored, overlay) : stored;
          if (clockSets) merged = mergeFieldClocks(merged, existing, item, clockSets);
          if (unionSets) merged = mergeSetUnion(merged, existing, item, unionSets);
          await this.#change(id, JSON.stringify(merged), merged.type);
          if (sync !== false) this.#emitWrite(merged);
          return merged;
        }
        // no claim and no field-clock set → fall through to write the plain content winner (`stored`)
      }
    }
    await this.#change(id, JSON.stringify(stored), stored.type);
    // `sync:false` suppresses the fan-out — used for INBOUND writes (a peer's item we just received) so a sync
    // ingest never re-publishes the same item back to the mesh (the echo loop). Local writes default sync:true.
    if (sync !== false) this.#emitWrite(stored);
    return stored;
  }

  /**
   * CAS (compare-and-set) AUTHORITATIVE write — the single-writer path for
   * ops that must be winner-take-all (claim / reassign / approve), distinct
   * from `put`'s causal/CRDT path.
   *
   * **Authoritative single-writer ops (claim/reassign/approve) use CAS;
   * replicated content uses `put()`'s causal path.** `put` resolves
   * concurrent writes with `causalWinner` (last-causally-newer-wins): correct
   * for mesh content, but NOT winner-take-all — two peers can each "win" and
   * the store converges. Claiming a task is winner-take-all: exactly ONE
   * writer may succeed. This method gives that guarantee by threading an
   * `If-Match: <etag>` precondition, so a racing second writer is REJECTED
   * (surfaced as a conflict) rather than silently merged. It does NOT touch
   * the causal path — it is an ADDITIONAL authoritative-write path.
   *
   * Mechanism — mirrors `ItemStore.#casWriteOrConflict` (both wrap the SAME
   * `core.DataSource`, and etag support is DataSource-level):
   *   1. Resolve the base etag: `expectedEtag` when the caller passes the etag
   *      it read (the genuine race — both racers share one base), else
   *      `readEtag(uri)` (duck-typed via `typeof src.readEtag === 'function'`).
   *   2. `write(uri, data, { ifMatch: baseEtag })` — a `null`/absent base
   *      (a fresh item with no prior version) writes unconditionally.
   *   3. A precondition failure (`err.code === 'CONFLICT'` / HTTP 409 / 412)
   *      → re-read the winner and RETURN `{ error:'conflict', current }`
   *      (never thrown), mirroring ItemStore's `{ error, current }` conflict
   *      shape. Lifecycle verbs map this to their own tag (claim →
   *      `'already-claimed'`). Any other error propagates.
   *
   * **FALLBACK — non-CAS DataSource** (`readEtag` absent, e.g. `MemorySource`):
   * a plain guarded write with a documented WEAKER guarantee — last-write-wins
   * with no cross-process race protection. A single-process / synchronous
   * source still serialises awaited calls (a second in-process write sees the
   * first), so a caller that needs the conflict surfaced on a non-CAS source
   * must read-check first before calling (as `ItemStore.claim` does).
   *
   * @param {object} item  a fully-formed typed item (needs `type`; `id` assigned if absent)
   * @param {object} [opts]
   * @param {string} [opts.expectedEtag]  base etag the caller read; overrides `readEtag`
   * @param {string} [opts.by]            actor id (stamped onto `updatedBy`)
   * @param {string|(()=>string)} [opts.now]  ISO clock (deterministic tests)
   * @param {boolean} [opts.sync=true]    `false` = inbound write; suppress fan-out (matches `put`)
   * @returns {Promise<object | {error:'conflict', current: object|null}>}
   *   the stored item on success; the conflict result on a precondition failure.
   */
  async putIfMatch(item, { expectedEtag, by, now, sync = true } = {}) {
    if (!item || typeof item !== 'object') throw new Error('CircleItemStore.putIfMatch: an item object is required');
    if (typeof item.type !== 'string' || !item.type) throw new Error('CircleItemStore.putIfMatch: item.type is required');
    const id = (typeof item.id === 'string' && item.id) ? item.id : ulid();
    // Authoritative write: `updatedAt` is always the write time (no origin/causal
    // preservation — that is `put`'s job). createdAt/createdBy are PRESERVED.
    const ts = (typeof now === 'function' ? now() : now) ?? new Date().toISOString();
    const stored = {
      ...item,
      id,
      createdAt: item.createdAt ?? ts,
      createdBy: item.createdBy ?? by ?? 'unknown',
      updatedAt: ts,                                        // DISPLAY only (when-edited)
      updatedBy: by ?? item.updatedBy ?? item.createdBy ?? 'unknown',
    };
    // A CAS write is still a LOCAL circle-item write, so it TICKS the content-LWW Lamport clock — its stored item
    // then carries a coordinate for the ordinary content merge when it later syncs to a peer. (Winner-take-all
    // among CAS racers is the etag precondition below; the claim's OWN ordering is `claimSeq`, not this clock.)
    stored.clock = this.#nextClock();
    this.#stampOrigin(stored);
    // the parts it changes carry this write's clock, as a local `put` stamps them: an approve (written here) that left
    // the done part on its old stamp lost to an EARLIER reassignment from a device whose row clock ran ahead
    await this.#stampFieldSets(stored, id);
    if (this.#validate) {
      const res = this.#validate(stored);
      if (res && res.ok === false) {
        const msg = (res.errors || []).map((e) => e?.message || JSON.stringify(e)).join('; ');
        throw new Error(`CircleItemStore.putIfMatch: invalid "${stored.type}": ${msg || 'unknown type / schema error'}`);
      }
    }
    const uri = this.#uri(id);
    const src = this.#source;
    // Resolve the base etag: caller-supplied wins (the genuine race); else read
    // it (CAS-capable sources only). A null/absent etag → unconditional write.
    let baseEtag = expectedEtag ?? null;
    if (baseEtag == null && typeof src.readEtag === 'function') {
      try { baseEtag = await src.readEtag(uri); } catch { baseEtag = null; }
    }
    try {
      await this.#change(id, JSON.stringify(stored), stored.type, baseEtag != null ? { ifMatch: baseEtag } : undefined);
    } catch (err) {
      const conflict = err && (err.code === 'CONFLICT' || err.status === 409 || err.status === 412);
      if (conflict) return { error: 'conflict', current: await this.get(id) };
      throw err;
    }
    // Successful authoritative write fans out like `put` (unless it's inbound).
    if (sync !== false) this.#emitWrite(stored);
    return stored;
  }

  /** Read one item by id, or `null` if absent. */
  async get(id) {
    if (this.#fresh()) { const h = this.#held.get(id); return h ? this.#parseHeld(h.text) : null; }
    const raw = await this.#source.read(this.#uri(id));
    if (raw === null || raw === undefined) return null;
    return this.#parse(raw);
  }

  /** Delete one item by id (no-op if absent, mirroring DataSource.delete). */
  async delete(id, { sync = true } = {}) {
    // Read the row BEFORE deleting so the hook receives the removed item alongside the id — a publisher
    // that routes per item TYPE (e.g. tasks over the signed lane, the rest over the legacy mirror) cannot
    // route a bare id. Best-effort: an unreadable/absent row hands null and the hook falls back on the id.
    let removed = null;
    if (sync !== false) { try { removed = await this.get(id); } catch { removed = null; } }
    await this.#change(id, null);
    if (sync !== false) this.#emitRemove(id, removed);   // `sync:false` = inbound delete (don't re-publish the removal)
  }

  /** Every item in the circle (all types). */
  async list() {
    if (this.#fresh()) return this.#fromHeld(() => true);
    const at = this.#revision();
    const prefix = `${this.#root}${ITEMS_DIR}/`;
    const keys = await this.#source.list(prefix);
    const out = [];
    const held = new Map();
    for (const k of (keys || [])) {
      const raw = await this.#source.read(k);
      if (raw === null || raw === undefined) continue;
      try {
        const text = typeof raw === 'string' ? raw : JSON.stringify(raw);
        const item = this.#parse(text);
        out.push(item);
        held.set(k.slice(prefix.length).replace(/\.json$/, ''), { text, type: item?.type });
      } catch { /* skip malformed */ }
    }
    // held only when nothing changed beneath while it was being read (else the next read loads again)
    if (at !== null && this.#revision() === at) { this.#held = held; this.#heldAt = at; } else this.#held = null;
    return out;
  }

  /** The held items whose type passes `keep`, each parsed afresh (a caller's change never reaches what is held). */
  #fromHeld(keep) {
    const out = [];
    for (const { text, type } of this.#held.values()) {
      if (!keep(type)) continue;
      try { out.push(this.#parseHeld(text)); } catch { /* skip malformed */ }
    }
    return out;
  }

  /**
   * Items of a given canonical `type` — the type index ("all tasks in this circle", "all offers"): once the store is
   * held, the type each held item was stored with picks them, and only those are parsed.
   */
  async listByType(type) {
    if (this.#fresh()) return this.#fromHeld((t) => t === type);
    return (await this.list()).filter((it) => it && it.type === type);
  }
}
