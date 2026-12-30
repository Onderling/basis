// circlePodCustody.js — per-circle pod custody-resolution, SHARED (moved out of the web shell).
//
// A circle member already holds the circle group key (this device's per-circle X25519 sealing identity,
// vault-backed, unwraps it from the control agent's key resource + the no-pod key-event fold). So sealing /
// reading pod rows with that key is device-local MEMBER custody — not a broker/proxy. This module resolves,
// per circle, the {backend, sealed, strategy} triple and the seal-or-refuse write / read / ref operations
// the send + catch-up paths use, so the ONE agent seals→writes / range-queries→opens each circle's shared
// pod at call time (invariant #6).
//
// It lived in `apps/basis/web/v2/circleApp.js` (web-only), which (a) violated invariants 1+2 (a shell must
// carry no such logic) and (b) meant the shared store-construction path could not reach a circle's pod
// backend — the blocker for cache-mode mirroring (the store's pod feed). Extracting it behind an injected-
// dependency seam makes it platform-neutral: the PLATFORM supplies `ensureCirclePod` (how to stand up / get
// a circle's pod producer — web-woven today, RN later) + the policy and seal-strategy resolvers; everything
// here is pure of web/RN specifics. Reuses existing primitives only — no new crypto.

import { processRefusalLog } from './refusalLog.js';
import {
  podStorageBackend, writeSealedMessage, readSealedMessage, readSealedMessagesSince,
} from '@onderling/pod-client';
import { resolveCircleDataPolicy, circleHasPod } from './circleDataPolicy.js';
import { settleKeyRefresh, KEY_REFRESH_NONE, KEY_REFRESH_SETTLED, KEY_REFRESH_TIMED_OUT, SEALED_KEY_NOT_READY } from './keyEventStore.js';

/**
 * Build the per-circle pod custody-resolution surface over injected platform deps.
 *
 * @param {object} deps
 * @param {(circleId:string, policy:object)=>Promise<{podClient:object}|null>} deps.ensureCirclePod
 *        Stand up / fetch a circle's pod producer (platform-specific; provides `.podClient`).
 * @param {(circleId:string)=>Promise<{pod:string, storagePosture?:string}>} deps.policyFor
 *        The circle's data-policy (`policy.pod` + `policy.storagePosture`).
 * @param {(circleId:string, policy:object)=>Promise<{seal:Function, open:Function}|null>} deps.sealStrategyFor
 *        The live group-key {seal,open} for the circle (null for a p0/p1 posture or no key).
 */
export function createCirclePodCustody({ ensureCirclePod, policyFor, sealStrategyFor } = {}) {
  if (typeof ensureCirclePod !== 'function') throw new TypeError('createCirclePodCustody: ensureCirclePod(circleId, policy) required');
  if (typeof policyFor !== 'function')       throw new TypeError('createCirclePodCustody: policyFor(circleId) required');
  if (typeof sealStrategyFor !== 'function') throw new TypeError('createCirclePodCustody: sealStrategyFor(circleId, policy) required');

  /**
   * Resolve a circle's live pod backend + seal strategy, or null for a no-pod circle (the seam is inert;
   * fan-out-full stays). A SEALED posture (p2/p3) needs the live group key; p0/p1 seal nothing.
   */
  async function resolveCirclePodCustody(circleId) {
    if (!circleId) return null;
    const policy = await policyFor(circleId);
    if (!circleHasPod(policy.pod)) return null;                      // no-pod circle → inert seam
    const prod = await ensureCirclePod(circleId, policy);
    if (!prod?.podClient) return null;
    const sealed = policy.storagePosture === 'p2' || policy.storagePosture === 'p3';
    const strategy = await sealStrategyFor(circleId, policy);        // live group-key {seal,open}; null for p0/p1 or no key
    // circleRootUri is the deterministic root of this circle's pod area — the group-key resource lives at
    // `${circleRootUri}/.keys/group.json`. Exposed so a caller can record that POINTER as restore-data.
    // the rows live in the CIRCLE's container (on a central-pod circle, another person's pod): based there, a founder
    // writes inside the container it granted and a member reads the same place, each with their own session
    return { backend: podStorageBackend(prod.podClient, { base: prod.circleRootUri ?? null }), sealed, strategy, circleRootUri: prod.circleRootUri ?? null };
  }

  /** Send-path data-move branch for a circle (`policy.pod` → 'fan-out-full' | 'pod-signal' | 'pod-only'). */
  async function circleSendDataMove(circleId) {
    const policy = await policyFor(circleId);
    return resolveCircleDataPolicy(policy.pod).dataMove;
  }

  /**
   * Seal + write one row to the circle's shared pod; return its opaque `ref` (the pod-signal fan carries it
   * in place of the body). SEAL-OR-REFUSE: a sealed circle whose group key is not resolvable THROWS rather
   * than write plaintext — the caller then degrades to fan-out-full, loudly (invariant #7). A p0/p1 circle
   * writes unsealed by design (seal === null).
   *
   * `envelope.lane`: a lane other than chat (the items lane) keeps its rows beside chat's (`<circleId>~<lane>/`), so the
   * chat read-back never meets an item statement and the items read-back never meets a chat line.
   */
  async function circlePodWrite(circleId, envelope) {
    let c = await resolveCirclePodCustody(circleId);
    if (!c) throw new Error(`circlePodWrite: no shared pod for circle ${circleId}`);                       // → fan-out-full degrade
    // a refresh of the circle's key store that runs now is waited for, and the strategy asked again after it: a rotation
    // in the lane the store did not show yet is not sealed past. A refresh that does not end in time refuses the write
    // (the throw below), and the message is not lost: broadcastToCircle (packages/circles/src/circleFanOut.js, the
    // podWrite catch) degrades to fan-out-full, loudly, and the body goes to every member directly instead of by pod ref
    const settled = c.strategy ? await settleKeyRefresh(c.strategy) : KEY_REFRESH_NONE;
    if (settled === KEY_REFRESH_TIMED_OUT) throw new Error(`circlePodWrite: sealed circle ${circleId}: ${SEALED_KEY_NOT_READY}`);
    if (settled === KEY_REFRESH_SETTLED) c = (await resolveCirclePodCustody(circleId)) ?? c;
    if (c.sealed && !c.strategy) throw new Error(`circlePodWrite: sealed circle ${circleId} has no group key — refusing to write plaintext`);
    const ref = await writeSealedMessage(c.backend, c.strategy?.seal ?? null, envelope, { lane: envelope?.lane ?? null });
    return { ref };
  }

  /** Range-query + open the circle's shared-pod rows since a ts (the pod read-back's reader); `q.lane` names a lane other than chat. */
  async function circlePodReadSince(circleId, q) {
    const c = await resolveCirclePodCustody(circleId);
    if (!c) return { items: [] };                                      // no pod → fall back to the local mirror
    if (c.sealed && !c.strategy) {
      // a sealed circle whose key this device cannot open reads NOTHING back from its pod: said, never silent
      processRefusalLog().note({ tag: 'pod', lane: q?.lane ? `pod-${q.lane}` : 'pod-chat', check: 'read-back', reason: 'pod-key-not-opened' });
      return { items: [] };
    }
    return readSealedMessagesSince(c.backend, c.strategy?.open ?? null, { circleId, ...q });
  }

  /** Resolve one pod-signal REF envelope → the full envelope (read the pod row + unseal). */
  async function circleResolveRef(refEnvelope) {
    const c = await resolveCirclePodCustody(refEnvelope?.circleId);
    if (!c || (c.sealed && !c.strategy)) return null;                // no pod / can't open → inbox skips the ref (deferred)
    return readSealedMessage(c.backend, c.strategy?.open ?? null, refEnvelope.ref);
  }

  return { resolveCirclePodCustody, circleSendDataMove, circlePodWrite, circlePodReadSince, circleResolveRef };
}
