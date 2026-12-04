/**
 * basis v2 — circle "kind" factory family (policy · rules · recipe).
 *
 * ── Why this file exists ────────────────────────────────────────────────
 * The three circle broadcast "kinds" — policy (γ-next.policy), rules
 * (γ-next.rules), recipe (γ-next.recipe) — each historically shipped their
 * own Receiver, Pending store, and Pending-storage (localStorage IO)
 * module.  Those nine files were ~pure identifier substitution
 * (policy ↔ rules ↔ recipe): the same substrate shape with a different
 * broadcast subtype, payload field, storage key-prefix, and log tag.
 * This module holds that shared shape ONCE; the per-kind modules become
 * thin instantiations driven by a small descriptor, so the triplet can't
 * silently re-diverge (CLAUDE.md invariant #3, "no duplication").
 *
 * Behaviour is preserved EXACTLY — same envelope validation, same msgId
 * LRU dedup, same on-disk key prefixes (`cc.circle<Kind>Pending.<id>`),
 * same wire subtypes.  This is a structural collapse, not a behaviour
 * change; the per-kind suites are the gate.
 *
 * ── What is NOT here ────────────────────────────────────────────────────
 * A conflict layer: the rules and the policy each had a flat-doc resolver here until their incoming copies
 * moved onto the governance lane (the policy 2026-09-26, the rules 2026-11-26), where a versioned statement is
 * applied and nothing is left to reconcile. The RECIPE conflict layer (`recipeConflict.js`) is its own module.
 */

import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';
import { sealedKeyValue } from './localStoreSeal.js';

// Parameter register (#36) — bounded dedup-map cap (scope:device, kind:internal). Caller-overridable via arg.
const DEFAULT_DEDUP_CAP = param({ key: 'circleKind.dedupCap', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 256 });

/* ─────────────────────────────────────────────────────────────────────── */
/* Receiver substrate — one shape for policy / rules / recipe             */
/* ─────────────────────────────────────────────────────────────────────── */

/**
 * Build a circle-<kind>-broadcast peer-handler *factory* for one kind.
 *
 * The returned factory has the exact signature the three per-kind
 * receivers historically exposed (`makeCircle<Kind>PeerHandler({ ... })`).
 * All that differs between kinds is the descriptor:
 *
 * @param {object} descriptor
 * @param {string} descriptor.subtype     wire subtype, e.g. 'circle-recipe-broadcast'
 * @param {string} descriptor.payloadKey  envelope field holding the doc, e.g. 'policy'
 * @param {string} descriptor.logTag      log prefix, e.g. '[circle-policy]'
 * @returns {(args?: object) => (fromPeerAddr: string, payload: object) => Promise<void>}
 */
export function makeCircleKindReceiver({ subtype, payloadKey, logTag }) {
  return function makeCirclePeerHandler({
    pendingStore,
    dedup    = null,
    logger   = console,
    dedupCap = DEFAULT_DEDUP_CAP,
    // a member of THAT circle on this device's own roster (`agent.isMemberOf`); absent, nothing is kept (fail closed).
    // A circle's broadcast arrives at the person address, which the wire does not authorize against any roster.
    isMember = null,
    onRefused = null,
  } = {}) {
    if (!pendingStore || typeof pendingStore.set !== 'function') {
      throw new Error(`${logTag} makeCirclePeerHandler: pendingStore.set required`);
    }
    const seen = dedup ?? new LruSet(dedupCap);

    return async function onCircleBroadcast(fromPeerAddr, payload) {
      if (!isValidEnvelope(payload, subtype, payloadKey)) {
        logger.warn?.(`${logTag} dropping malformed envelope`, payload);
        return;
      }
      if (seen.has(payload.msgId)) {
        logger.debug?.(`${logTag} duplicate msgId, skipping`, payload.msgId);
        return;
      }
      let member = false;
      try { member = typeof isMember === 'function' && (await isMember(payload.circleId, fromPeerAddr)) === true; } catch { member = false; }
      if (!member) { try { onRefused?.('not-a-member'); } catch { /* */ } return; }
      seen.add(payload.msgId);

      try {
        await pendingStore.set(payload.circleId, payload[payloadKey]);
        logger.info?.(`${logTag} cached pending`, payload.msgId,
          'circle=' + payload.circleId);
      } catch (err) {
        logger.warn?.(`${logTag} pendingStore.set failed`, err?.message ?? err);
      }
    };
  };
}

function isValidEnvelope(p, subtype, payloadKey) {
  return (
    p
    && typeof p === 'object'
    && p.subtype === subtype
    && typeof p.circleId === 'string' && p.circleId
    && typeof p.msgId    === 'string' && p.msgId
    && typeof p.ts       === 'number' && Number.isFinite(p.ts)
    && p[payloadKey] && typeof p[payloadKey] === 'object'
  );
}

// Tiny LRU set — one shared copy for all circle kinds. Exported so any other
// per-circle broadcast receiver (e.g. the roster "pull-me" signal in
// the silent system lane) reuses THIS dedup rather than growing a second copy.
export class LruSet {
  constructor(cap) { this.cap = cap; this.m = new Map(); }
  has(k) { return this.m.has(k); }
  add(k) {
    if (this.m.has(k)) { this.m.delete(k); this.m.set(k, 1); return; }
    this.m.set(k, 1);
    if (this.m.size > this.cap) {
      const oldest = this.m.keys().next().value;
      if (oldest !== undefined) this.m.delete(oldest);
    }
  }
}

/* ─────────────────────────────────────────────────────────────────────── */
/* Pending store — one shape for policy / rules / recipe                  */
/* ─────────────────────────────────────────────────────────────────────── */

/**
 * Build a per-circle pending-<kind> store from injected IO.  Stashes ONE
 * pending incoming doc per circle; the receiver writes on every valid
 * broadcast, the editor reads on mount and clears after apply/discard.
 * Identical for every kind (the doc is treated opaquely).
 *
 * @param {object} [io]
 * @param {(circleId: string) => Promise<object|null>} [io.load]
 * @param {(circleId: string, doc: object) => Promise<void>} [io.save]
 * @param {(circleId: string) => Promise<void>} [io.remove]
 * @returns {{ get: Function, set: Function, clear: Function }}
 */
export function createCircleKindPendingStore({ load, save, remove } = {}) {
  return {
    async get(circleId) {
      if (typeof circleId !== 'string' || !circleId) return null;
      if (typeof load !== 'function') return null;
      try { return (await load(circleId)) ?? null; }
      catch { return null; }
    },
    async set(circleId, doc) {
      if (typeof circleId !== 'string' || !circleId) return;
      if (typeof save !== 'function') return;
      try { await save(circleId, doc); } catch { /* ignore */ }
    },
    async clear(circleId) {
      if (typeof circleId !== 'string' || !circleId) return;
      if (typeof remove !== 'function') return;
      try { await remove(circleId); } catch { /* ignore */ }
    },
  };
}

/**
 * Build localStorage IO (`load`/`save`/`remove`) for one kind's pending
 * cache, keyed `<keyPrefix><circleId>`.  `keyPrefix` is the ONLY thing
 * that differs between kinds — the on-disk key must not change.
 *
 * @param {string} keyPrefix  e.g. 'basis.circlePolicyPending.'
 * @param {Storage} [storage] window.localStorage or an injected shim
 * @returns {{ load: Function, save: Function, remove: Function }}
 */
export function makeCircleKindPendingLocalIo(keyPrefix, storage = globalThis.localStorage) {
  // SEALED at rest (ledger L1083: an incoming circle recipe or rules document), on web and phone alike
  const kv = sealedKeyValue(storage, { name: `the pending ${keyPrefix}`, kind: 'settings', strict: true });
  return {
    load: async (circleId) => {
      try {
        return await kv.getJson(keyPrefix + circleId);   // not JSON = kept + refused + said
      } catch { return null; }
    },
    save: async (circleId, doc) => {
      try {
        await kv.setItem(keyPrefix + circleId, JSON.stringify(doc));
      } catch { /* quota / disabled / no content key yet */ }
    },
    remove: async (circleId) => {
      try {
        await kv.removeItem(keyPrefix + circleId);
      } catch { /* ignore */ }
    },
  };
}
