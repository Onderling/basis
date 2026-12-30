/**
 * resolutionPolicy — THE DECLARATION LAYER (task #34): `(item-type, field) → resolution policy` + the
 * delivery-reliability tier it implies. This is the receiver-enforced home for "how do two concurrent writes
 * to the same item reconcile" (DESIGN-log-ordering-unification §5c/§6).
 *
 * ── Why a sibling of `entryKinds`, not a column ON it ────────────────────────────────────────────────────
 * `entryKinds` is keyed by KIND (chat-message / task / governance / …) and answers lane/wakes/retain/audit.
 * The resolution policy MUST distinguish `claimTask→assignee` (first-wins) from `editTask→text` (LWW) on the
 * SAME `task` type — so it is keyed by (item-type, FIELD), a finer key a by-kind table cannot express. It is
 * the same PATTERN as `entryKinds` (a frozen substrate table + accessors + a conservative default + a
 * registration seam), homed in this same substrate package, keyed differently — hence a sibling module.
 *
 * ── The three policies (a CRDT system, named — §5) ───────────────────────────────────────────────────────
 *   • content — LWW-register: the latest edit survives (posts, notes, task text). The conservative DEFAULT.
 *   • claim   — first-wins / immutable-once-set: first grab wins permanently (task assignee). Reconciled by
 *               `causalMerge.reconcileClaim` over the exported `CLAIM_FIELDS` cluster.
 *   • field-clock — a declared FIELD-SET merges by its own clock field (the set's `*At` time): the side whose
 *               clock is newer supplies the whole set, whichever row won the content merge. For rows that
 *               different devices change in different parts (a contact's hidden mark, its persona). Declared on
 *               the TYPE (`@onderling/item-types` CANONICAL_FIELD_CLOCKS), read here; merged by
 *               `causalMerge.mergeFieldClocks`. Fields outside every set stay content-LWW. The clock is
 *               WRITER-STAMPED (a device's own time), which is safe only when every writer is one person's own
 *               device: so it is refused for any type not in the dictionary's OWN_SCOPE_TYPES. The spine refuses
 *               wall clocks for the same reason (a revote supersedes by ancestry); a circle-shared type that needs
 *               a per-field merge gets a causal (ancestry) version of this, never a wall clock.
 *   • spine   — deny-wins meet-semilattice (membership / authority). Selected by ITEM-TYPE, NOT by this
 *               (type,field) table, and merged on a SEPARATE path (`@onderling/core` rosterFold / spine
 *               appender) — it never reaches `CircleItemStore.put`'s content/claim funnel. It appears here
 *               only as a named policy + delivery tier so a completeness guard can reason about it.
 *
 * ── Receiver-enforced, never sender-chosen (§6) ──────────────────────────────────────────────────────────
 * The policy is DECLARED per-op by an app manifest but ENFORCED by the receiver against this immutable
 * (item-type, field) table — so a sender cannot shape an item to dodge the intended merge (e.g. tag a
 * membership item LWW so a re-join overwrites an eviction). `CircleItemStore.put` consults the registry, not
 * the payload.
 *
 * ── The two layers, and the ONE that is the safe floor ───────────────────────────────────────────────────
 * `defaultResolutionRegistry()` is the code DEFAULT per type (§6 "code default per type — safe base"): it
 * declares task's whole claim cluster as `claim` and leaves everything else at the content default, so the
 * dispatch is behaviour-preserving even for a store composed WITHOUT a manifest (every existing test path).
 * An app then declares its ops' field-policies INTO a registry seeded from that floor
 * (`resolutionRegistryFromManifests`) — injected DOWN at composition (invariant 5: the app hands data to the
 * substrate registry; the substrate never up-imports the app). A completeness/agreement guard pins that the
 * manifest declarations agree with the floor, so the two layers cannot drift.
 */

import { CLAIM_FIELDS } from './causalMerge.js';
import { CANONICAL_FIELD_CLOCKS, CANONICAL_SET_UNIONS, CANONICAL_CLAIMS, OWN_SCOPE_TYPES } from '@onderling/item-types';

/** The resolution policies, under their CRDT-system names. */
export const RESOLUTION = Object.freeze({ CONTENT: 'content', CLAIM: 'claim', SPINE: 'spine', FIELD_CLOCK: 'field-clock', SET_UNION: 'set-union' });

/** The delivery-reliability tiers — a policy IMPLIES a transport guarantee, so they are declared together. */
export const DELIVERY = Object.freeze({
  BEST_EFFORT:   'best-effort',    // content — a dropped edit heals on the next merge
  AT_LEAST_ONCE: 'at-least-once',  // claim   — wants idempotent redelivery
  RELIABLE:      'reliable',       // spine   — a lost membership/key event leaves a lingering divergence
});

const DELIVERY_FOR = Object.freeze({
  [RESOLUTION.CONTENT]: DELIVERY.BEST_EFFORT,
  [RESOLUTION.FIELD_CLOCK]: DELIVERY.BEST_EFFORT,   // a set heals on the next merge, like content
  [RESOLUTION.SET_UNION]:   DELIVERY.BEST_EFFORT,   // a grow-only set heals on the next merge (a union never loses)
  [RESOLUTION.CLAIM]:   DELIVERY.AT_LEAST_ONCE,
  [RESOLUTION.SPINE]:   DELIVERY.RELIABLE,
});
/**
 * The delivery tier a resolution policy implies. DERIVED from the policy (a projection), not a second table
 * to keep in sync: pick the policy and the transport guarantee follows. `deliveryOf(...)` is this over
 * `resolutionOf(...)`. An unknown policy gets best-effort.
 */
export function deliveryForResolution(resolution) {
  return DELIVERY_FOR[resolution] ?? DELIVERY.BEST_EFFORT;
}

/**
 * The conservative default for an UNREGISTERED (item-type, field): content-LWW. The safest reading — an
 * undeclared field heals on merge rather than being treated as a claim or a spine aspect (spine aspects,
 * being on a separate path, default to their own deny — never reachable as an accidental content merge here).
 */
export const DEFAULT_RESOLUTION = RESOLUTION.CONTENT;

const isResolution = (p) => Object.values(RESOLUTION).includes(p);

/**
 * A mutable (item-type, field) → resolution registry with `resolutionOf` / `deliveryOf` accessors (mirrors
 * `entryKinds`' `retentionOf` / `kindWakes`) plus the `hasChannel` selector the put dispatch reads. Start
 * from `defaultResolutionRegistry()` (or `createResolutionRegistry()` for an empty one) and `declare(...)`
 * onto it.
 */
export function createResolutionRegistry() {
  const table = new Map();   // itemType -> Map(field -> resolution)
  const clockSets = new Map();   // itemType -> [{ clock, fields }] (the field-clock sets, in declaration order)
  const unionSets = new Map();   // itemType -> [{ field, key, at, floor }] (the set-union sets)

  const put = (itemType, field, resolution) => {
    let m = table.get(itemType);
    if (!m) { m = new Map(); table.set(itemType, m); }
    m.set(field, resolution);
  };

  const api = {
    /** Declare `(itemType, field) → resolution`. Last declaration wins; returns `this` for chaining. */
    declare(itemType, field, resolution) {
      if (typeof itemType !== 'string' || !itemType) throw new Error('resolutionRegistry.declare: itemType (string) required');
      if (typeof field !== 'string' || !field) throw new Error('resolutionRegistry.declare: field (string) required');
      if (!isResolution(resolution)) throw new Error(`resolutionRegistry.declare: unknown resolution "${resolution}"`);
      // LOUD-GUARD (#32): the claim fold (`causalMerge.reconcileClaim`) only understands the task claim
      // vocabulary (`CLAIM_FIELDS`). A claim policy declared on any OTHER field would route into the fold, find
      // none of its fields, and SILENTLY fall through to content-LWW — a declared channel that does nothing.
      // Until the fold is generalised to a per-type claim descriptor (deferred to the first real non-task claim
      // consumer — see the note in causalMerge.js), make that a boot-time failure instead of a silent no-op.
      if (resolution === RESOLUTION.CLAIM && !CLAIM_FIELDS.includes(field)) {
        throw new Error(
          `resolutionRegistry.declare: claim policy on (${itemType}, ${field}) — the claim fold only resolves the `
          + `task claim vocabulary [${CLAIM_FIELDS.join(', ')}]. A claim on another field would silently no-op `
          + `(fall through to content-LWW). Generalising the fold to a per-type claim descriptor is deferred to `
          + `the first real non-task claim consumer (#32). Until then declare claim only on a task-vocabulary `
          + `field, or use content/spine.`,
        );
      }
      // A field-clock field means nothing without the clock that orders it: declare the set, not the field.
      if (resolution === RESOLUTION.FIELD_CLOCK) {
        throw new Error(`resolutionRegistry.declare: (${itemType}, ${field}) — a field-clock is declared as a set with its clock, through declareFieldClock(itemType, clock, fields)`);
      }
      // …and a union set means nothing without its key, its members' time and its floor
      if (resolution === RESOLUTION.SET_UNION) {
        throw new Error(`resolutionRegistry.declare: (${itemType}, ${field}) — a set-union is declared with its key, time and floor, through declareSetUnion(itemType, spec)`);
      }
      put(itemType, field, resolution);
      return api;
    },

    /**
     * Declare a FIELD-SET of `itemType` that merges by its own clock field `clock` (a number: the time the set last
     * changed). The clock and every field of the set resolve `field-clock`. A field belongs to one set at most.
     */
    declareFieldClock(itemType, clock, fields = [], { stamped = false } = {}) {
      if (typeof itemType !== 'string' || !itemType) throw new Error('resolutionRegistry.declareFieldClock: itemType (string) required');
      if (typeof clock !== 'string' || !clock) throw new Error('resolutionRegistry.declareFieldClock: clock (string) required');
      // A STAMPED set's clock is the store's own counter, stamped by the store on a local write that changes the set, and
      // on merge never counts as newer than its row's own clock (`mergeFieldClocks`): a writer can make one set win only
      // as far as they can already make the whole row win. That is what makes it safe in a circle, where a writer-stamped
      // time is not (a member could stamp a far future and win that set for good).
      if (!stamped && !OWN_SCOPE_TYPES.includes(itemType)) {
        throw new Error(`resolutionRegistry.declareFieldClock: "${itemType}" is not an own-devices type — a writer-stamped clock is safe only among one person's own devices (OWN_SCOPE_TYPES)`);
      }
      const list = Array.isArray(fields) ? fields.filter((f) => typeof f === 'string' && f) : [];
      const sets = clockSets.get(itemType) ?? [];
      const taken = new Set(sets.flatMap((s) => [s.clock, ...s.fields]));
      for (const f of [clock, ...list]) {
        if (taken.has(f)) throw new Error(`resolutionRegistry.declareFieldClock: (${itemType}, ${f}) is already in a field-clock set`);
      }
      sets.push(Object.freeze({ clock, fields: Object.freeze([...list]), ...(stamped ? { stamped: true } : {}) }));
      clockSets.set(itemType, sets);
      for (const f of [clock, ...list]) put(itemType, f, RESOLUTION.FIELD_CLOCK);
      return api;
    },

    /**
     * Declare a grow-only SET of `itemType` (`spec.field`, an array of members keyed by `spec.key`, each with its own
     * time `spec.at`) that merges as a UNION whichever row wins the content merge, pruned by the floor `spec.floor`
     * (merged by its maximum; members before it are dropped). A union needs no clock, so it cannot be out-clocked; it is
     * still kept to the own-devices types, like the field-clock (one rule for what a person's devices alone may merge).
     */
    declareSetUnion(itemType, spec = {}) {
      if (typeof itemType !== 'string' || !itemType) throw new Error('resolutionRegistry.declareSetUnion: itemType (string) required');
      if (!OWN_SCOPE_TYPES.includes(itemType)) {
        throw new Error(`resolutionRegistry.declareSetUnion: "${itemType}" is not an own-devices type (OWN_SCOPE_TYPES)`);
      }
      const { field, key, at, floor } = spec ?? {};
      for (const [n, v] of Object.entries({ field, key, at, floor })) {
        if (typeof v !== 'string' || !v) throw new Error(`resolutionRegistry.declareSetUnion: (${itemType}) ${n} (string) required`);
      }
      const sets = unionSets.get(itemType) ?? [];
      if (sets.some((x) => x.field === field)) throw new Error(`resolutionRegistry.declareSetUnion: (${itemType}, ${field}) is already a set-union`);
      sets.push(Object.freeze({ field, key, at, floor }));
      unionSets.set(itemType, sets);
      put(itemType, field, RESOLUTION.SET_UNION);
      put(itemType, floor, RESOLUTION.SET_UNION);
      return api;
    },

    /** The set-union sets declared for `itemType` (`[{ field, key, at, floor }]`, a copy; empty when none). */
    setUnionsOf(itemType) {
      return (unionSets.get(itemType) ?? []).map((x) => ({ ...x }));
    },

    /** The field-clock sets declared for `itemType` (`[{ clock, fields }]`, a copy; empty when none). */
    fieldClocksOf(itemType) {
      return (clockSets.get(itemType) ?? []).map((s) => ({ clock: s.clock, fields: [...s.fields], ...(s.stamped ? { stamped: true } : {}) }));
    },

    /** The declared resolution for `(itemType, field)`, or the conservative content default. */
    resolutionOf(itemType, field) {
      return table.get(itemType)?.get(field) ?? DEFAULT_RESOLUTION;
    },

    /** The delivery tier implied by `(itemType, field)`'s resolution (derived — §5). */
    deliveryOf(itemType, field) {
      return deliveryForResolution(api.resolutionOf(itemType, field));
    },

    /**
     * Does this item-type declare ANY field with the given resolution channel? — the put dispatch selector.
     * `hasChannel(type, 'claim')` decides whether the receive funnel runs the claim reconciliation for a
     * type at all; the field-level cluster it then merges is `causalMerge`'s own `CLAIM_FIELDS`.
     */
    hasChannel(itemType, resolution) {
      const m = table.get(itemType);
      if (!m) return false;
      for (const p of m.values()) if (p === resolution) return true;
      return false;
    },

    /** Introspection for the guards/agreement: the declared field→resolution map for a type (a copy). */
    fieldsOf(itemType) { return new Map(table.get(itemType) ?? []); },
    /** Every declared item-type. */
    types() { return [...table.keys()]; },
  };
  return api;
}

/**
 * The built-in SAFE DEFAULT registry — the "code default per type": task's whole claim cluster (`CLAIM_FIELDS`)
 * resolves `claim` (first-wins), the canonical types' declared field-clock sets resolve `field-clock`, and
 * everything else falls to the content default.
 * Reuses `causalMerge`'s `CLAIM_FIELDS` so there is no second definition of what the claim cluster is.
 */
export function defaultResolutionRegistry() {
  const r = createResolutionRegistry();
  for (const f of CLAIM_FIELDS) r.declare('task', f, RESOLUTION.CLAIM);
  // …and the other canonical types whose claim is first-wins (a contact link used once across the person's devices)
  for (const type of CANONICAL_CLAIMS) for (const f of CLAIM_FIELDS) r.declare(type, f, RESOLUTION.CLAIM);
  // the field-clock sets the canonical types declare (the type is where a per-field rule is stated)
  for (const [type, sets] of Object.entries(CANONICAL_FIELD_CLOCKS)) {
    for (const s of sets) r.declareFieldClock(type, s.clock, s.fields, { stamped: s.stamped === true });
  }
  // …and the grow-only sets they declare (a union, pruned by a shared floor)
  for (const [type, sets] of Object.entries(CANONICAL_SET_UNIONS)) {
    for (const s of sets) r.declareSetUnion(type, s);
  }
  return r;
}

/**
 * Normalise `appliesTo.type` (a string, an array, or absent) to a list of item-types.
 */
function normalizeTypes(t) {
  if (Array.isArray(t)) return t.filter((x) => typeof x === 'string' && x);
  return (typeof t === 'string' && t) ? [t] : [];
}

/**
 * Populate a registry from an app manifest's DECLARED per-op field policies (the DI seam — invariant 5: the
 * app declares its policy INTO the substrate registry, never an up-import). Reads
 * `operations[{ appliesTo.type, resolves: [{ field, policy }] }]`. An op with no `resolves` declares nothing.
 */
export function declareManifestPolicies(registry, manifest) {
  const ops = manifest && Array.isArray(manifest.operations) ? manifest.operations : [];
  for (const op of ops) {
    const decls = op && Array.isArray(op.resolves) ? op.resolves : [];
    if (decls.length === 0) continue;
    const types = normalizeTypes(op.appliesTo && op.appliesTo.type);
    for (const t of types) {
      for (const d of decls) {
        if (d && typeof d.field === 'string' && d.field && typeof d.policy === 'string') {
          registry.declare(t, d.field, d.policy);
        }
      }
    }
  }
  return registry;
}

/**
 * Build the effective registry for one or more app manifests: the safe default floor
 * (`defaultResolutionRegistry`) with each manifest's declarations layered on. This is what a composition root
 * injects into `createCircleStores({ resolution })`.
 */
export function resolutionRegistryFromManifests(...manifests) {
  const r = defaultResolutionRegistry();
  for (const m of manifests.flat()) if (m) declareManifestPolicies(r, m);
  return r;
}
