/**
 * keyEventStore — a per-circle LOCAL log of the group-key events a device holds (the no-pod key-chain carrier).
 *
 * This is the RECEIVE-side counterpart to `@onderling/kring-host` `keyEventLogSink` (the EMIT side): where the
 * sink fans a `group-key-event` to the remaining members on a rotation, THIS store is where a member records
 * every key-event it holds — its OWN emitted copies (via the sink's `recordLocal`) and every event fanned to it
 * by another member (via the `group-key-event` receive handler). A content read then FOLDS the recorded events
 * into the key chain (`foldKeyEvents`/`readKeyChain`), so the member opens exactly the versions it is entitled to
 * and nothing sealed after it was removed — with NO pod, purely from what it received.
 *
 * Kept deliberately small + portable (zero DOM/RN, no transport): the web shell (circleApp.js) and the node
 * harness inject the same store, so web≡mobile record + fold identically (CLAUDE.md invariants #1/#2). Storage is
 * in-memory here (session-scoped, like the per-circle pseudo-pod); durability across reloads is a later step that
 * swaps this Map for a vault-/log-backed implementation behind the same interface.
 */
import { KEY_EVENT_KIND, readKeyChain, openAcrossKeyChain, makeOpener, collapseKeyEvents, foldKeyEvents, resolveCircleStorage } from '@onderling/pod-client';
import { heldNow, highestKeyVersion } from './sealHold.js';
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';

/** What a seal in a sealed circle answers while this device holds no key it may seal under (a scoped write's refusal). */
export const SEALED_KEY_NOT_READY = 'sealed-circle-key-not-ready';
/** A kept strategy was asked to seal after a newer key version was stored: build it again (never shown to a person). */
export const SEALED_KEY_OUTDATED = 'sealed-circle-key-outdated';

/** Group a key-event with no explicit groupId under one bucket, so a store used for a single unnamed circle still works. */
const NO_GROUP = '\u0000nogroup';

/**
 * Create a per-circle key-event log. `record` is DE-DUPED BY VERSION within a circle (a re-issued grant for the
 * same version supersedes — e.g. v1 re-wrapped to one more recipient as the roster grows), so the log never
 * grows without bound and the fold sees exactly one event per version.
 *
 * @returns {{
 *   record: (groupId: (string|null|undefined), event: object) => boolean,
 *   list:   (groupId: (string|null|undefined)) => Array<object>,
 *   all:    () => Array<object>,
 *   has:    (groupId: (string|null|undefined), version: number) => boolean,
 * }}
 */
export function createKeyEventStore() {
  const byGroup = new Map();   // groupKey → Map<version, event>
  // A NEWER VERSION STORED is the moment everything kept from the older one must go (a shell's strategy cache, the media
  // composition and whatever else holds a strategy's `seal`): told here, the one place both ways into the store pass
  // (`record` and the lane's `replaceCircle`), so no caller has to remember it.
  const newerListeners = new Set();
  const topOf = (key) => highestKeyVersion(byGroup.get(key) ?? []);
  const tellIfNewer = (groupId, before) => {
    const now = topOf(keyFor(groupId));
    if (now > before) for (const fn of [...newerListeners]) { try { fn(groupId, now); } catch { /* a listener never blocks the store */ } }
  };

  const keyFor = (groupId) => (groupId == null ? NO_GROUP : groupId);

  function record(groupId, event) {
    const gid = groupId ?? event?.groupId ?? null;
    const before = topOf(keyFor(gid));
    const done = put(groupId, event);
    if (done) tellIfNewer(gid, before);
    return done;
  }

  function put(groupId, event) {
    if (!event || event.kind !== KEY_EVENT_KIND || typeof event.sealed !== 'string' || !Number.isInteger(event.version)) {
      return false;   // not a well-formed key-event — ignore (the handler treats false as "not recorded")
    }
    const key = keyFor(groupId ?? event.groupId ?? null);
    let held = byGroup.get(key);
    if (!held) { held = []; byGroup.set(key, held); }
    // De-duped by (version, KEY), not by version — `collapseKeyEvents` owns both rules, so the store and the
    // fold cannot drift apart. They used to do the same "last read wins" collapse independently, which meant
    // fixing one would have left the other doing it again on the next read.
    held.push(event);
    byGroup.set(key, collapseKeyEvents(held));
    return true;
  }

  function list(groupId) {
    return [...(byGroup.get(keyFor(groupId)) ?? [])];
  }

  function all() {
    const out = [];
    for (const held of byGroup.values()) out.push(...held);
    return out;
  }

  function has(groupId, version) {
    return (byGroup.get(keyFor(groupId)) ?? []).some((e) => e.version === version);
  }

  /**
   * Replace ONE circle's events wholesale — the key-LANE projection's refresh: the store mirrors
   * exactly the verified, dispute-discounted set the lane projects, so a version that a later
   * fork-proof discounts DISAPPEARS here too (an additive record() could never take one back).
   */
  function replaceCircle(groupId, events) {
    const before = topOf(keyFor(groupId));
    byGroup.delete(keyFor(groupId));
    let n = 0;
    for (const e of (Array.isArray(events) ? events : [])) { if (put(groupId, e)) n += 1; }
    tellIfNewer(groupId, before);
    return n;
  }

  /** Told `(circleId, version)` each time a circle's highest stored version goes UP. Returns the unsubscribe. */
  function onNewerVersion(fn) {
    if (typeof fn !== 'function') return () => {};
    newerListeners.add(fn);
    return () => newerListeners.delete(fn);
  }

  return { record, list, all, has, replaceCircle, onNewerVersion };
}

/**
 * Open sealed content by FOLDING the recorded key-events into the member's key chain, then opening across it.
 * The no-pod reader: `readKeyChain` folds the events (`foldKeyEvents`) into the versions this member can unwrap
 * with its `opener` (a `(sealedText) => plaintext` closure bound to the member's sealing PRIVATE key — the key
 * never crosses this boundary), and `openAcrossKeyChain` resolves the content's version by authenticated trial.
 * Throws when no version the member holds opens it — precisely the backward-secrecy denial for content sealed
 * after the member's removal.
 *
 * @param {{sealed:string}|string} env             a seal-resolver envelope or a raw sealed string.
 * @param {object} o
 * @param {Array<object>} o.events                 the member's recorded key-events (e.g. `store.list(groupId)`).
 * @param {string} [o.groupId]                     restrict the fold to one circle's events.
 * @param {(sealedText:string)=>string} o.opener   the member's sealing opener.
 * @returns {string} plaintext
 */
export function openViaKeyEvents(env, { events, groupId, opener } = {}) {
  const chain = readKeyChain(events, { groupId, opener });
  return openAcrossKeyChain(env, chain);
}

/**
 * No-pod defence-in-depth over a circle's content strategy: wrap `open` so content sealed under a group-key
 * version carried in the LOG (a key-event fanned to this device, not the pod key resource) still opens. The
 * pod strategy is tried FIRST and unchanged; only on its miss do we trial the chain folded from the recorded
 * key-events, using this device's per-circle sealing opener. `listEvents` is read lazily at OPEN time, so
 * fans that land after the strategy was cached are still seen. Additive — a circle with no key-events
 * behaves exactly as before, and neither reader opening it surfaces the original (pod) denial.
 *
 * Shared by both shells (invariants #1/#2): web's circleApp and mobile's circlePods wrap the SAME way.
 *
 * @param {{seal:Function, open:Function}} strat   the circle's resolved content strategy.
 * @param {object} o
 * @param {() => Array<object>} o.listEvents       lazy read of the circle's recorded key-events.
 * @param {string} o.groupId                       the circle id (restricts the fold).
 * @param {string} o.privateKey                    this device's per-circle sealing PRIVATE key.
 * @param {(() => (number|null))|null} [o.heldAbove]  the seal hold: the key version the address this device left held (the agent's `sealHeldAbove`), null when none.
 * @param {(() => any)|null} [o.onRefused]          called when the hold refused a seal (the agent's `retryHeldRotation`).
 * @param {(() => (Promise<any>|null))|null} [o.refreshInFlight]  the refresh of this circle's key store running now, null when none.
 * @returns {{seal:Function, open:Function}}
 */
/** How long a seal waits for the refresh of its circle's key store that is running (the lane verifies every statement). */
export const SEAL_WAITS_FOR_KEY_REFRESH_MS = param({ key: 'keys.sealWaitsForRefreshMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 10_000 });
/** What `settleKeyRefresh` answers: no refresh ran, the one that ran ended (also by failing), or it did not end in time. */
export const KEY_REFRESH_NONE = 'none';
export const KEY_REFRESH_SETTLED = 'settled';
export const KEY_REFRESH_TIMED_OUT = 'timed-out';

/**
 * BEFORE A SEAL PICKS ITS VERSION: wait for the refresh of the circle's key store that runs now (`keyRefreshInFlight` on
 * the strategy). A rotation's statement is in the lane a while before the store shows it; a seal in that moment would use
 * the version a just-removed member still holds. No refresh running: answered at once, nothing waited for. A refresh that
 * does not end within `waitMs` is TIMED OUT, and the caller refuses the seal (fail-closed: the old version is never the
 * answer to a slow lane).
 * @param {{keyRefreshInFlight?: Function}|null} strategy
 * @param {{ waitMs?: number }} [o]
 * @returns {Promise<'none'|'settled'|'timed-out'>}
 */
export async function settleKeyRefresh(strategy, { waitMs } = {}) {
  let running = null;
  try { running = typeof strategy?.keyRefreshInFlight === 'function' ? strategy.keyRefreshInFlight() : null; } catch { running = null; }
  if (!running || typeof running.then !== 'function') return KEY_REFRESH_NONE;
  const limit = Number.isFinite(waitMs) ? waitMs : SEAL_WAITS_FOR_KEY_REFRESH_MS;
  let timer = null;
  const outcome = await Promise.race([
    Promise.resolve(running).then(() => KEY_REFRESH_SETTLED, () => KEY_REFRESH_SETTLED),
    new Promise((res) => { timer = setTimeout(() => res(KEY_REFRESH_TIMED_OUT), limit); }),
  ]);
  clearTimeout(timer);
  if (outcome === KEY_REFRESH_TIMED_OUT && typeof console !== 'undefined') {
    console.warn(`[keyEventStore] the key store's refresh did not end within ${limit} ms: the seal is refused, not made under the old version`);
  }
  return outcome;
}

/**
 * Seal under the NEWEST key version: with the strategy in hand, and when it answers that a newer version was stored since
 * it was built (`SEALED_KEY_OUTDATED`), with one built again. One rebuild, no loop: a second refusal is passed on.
 * @param {{seal: Function}} strategy
 * @param {string} text
 * @param {() => (Promise<{seal: Function}|null>|{seal: Function}|null)} rebuild  the caller's getter, after it dropped what it kept
 * @param {{ waitMs?: number }} [o]  how long to wait for a key refresh that runs (default `SEAL_WAITS_FOR_KEY_REFRESH_MS`)
 * @returns {Promise<string>}
 */
export async function sealWithNewest(strategy, text, rebuild, { waitMs } = {}) {
  // a refresh of the circle's key store that runs now may carry a newer version: waited for first, so the version below is
  // the newest the lane gave this device (the kept strategy then refuses with OUTDATED and is built again)
  if (await settleKeyRefresh(strategy, { waitMs }) === KEY_REFRESH_TIMED_OUT) throw new Error(SEALED_KEY_NOT_READY);
  try { return strategy.seal(text); }
  catch (err) {
    if (err?.message !== SEALED_KEY_OUTDATED || typeof rebuild !== 'function') throw err;
    const again = await rebuild();
    if (!again) throw new Error(SEALED_KEY_NOT_READY);
    return again.seal(text);
  }
}

export function wrapStrategyWithKeyEventFold(strat, { listEvents, groupId, privateKey, extraChain = null, heldAbove = null, onRefused = null, refreshInFlight = null } = {}) {
  if (!strat || typeof listEvents !== 'function' || !privateKey) return strat;
  const opener = makeOpener(privateKey);
  // the key version this device's store showed when the strategy was built: the strategy seals under a SNAPSHOT of the
  // key resource, so a version stored later is one it does not seal under
  const builtAt = highestKeyVersion(listEvents());
  return {
    ...strat,
    // the refresh of this circle's key store running now (null when none): a seal waits for it before it picks the version
    // (`settleKeyRefresh`), so a rotation already in the lane is not sealed past
    keyRefreshInFlight: () => (typeof refreshInFlight === 'function' ? (refreshInFlight() ?? null) : null),
    // THE SEAL HOLD (sealHold.js): after this device's address moved in the circle (a re-key), it seals nothing until
    // its key store shows a version newer than the one the left address held. Asked at EVERY seal, so a strategy a
    // caller kept from before the move is held too. Answered as a write with no key yet is.
    // A KEPT STRATEGY IS NOT SEALED UNDER AFTER A ROTATION (the backstop; the shells drop their cache and what they
    // composed from it when a newer version is stored): the store shows a version newer than this strategy was built
    // with, so its seal is the one a removed member or a revoked device still holds. Refused with its own reason, so the
    // caller builds the strategy again and seals under the newest (`sealWithNewest`); never a dead end.
    seal: (text) => {
      const events = listEvents();
      if (typeof heldAbove === 'function' && heldNow({ above: heldAbove(), events })) {
        // the refusal is told (the agent tries the rotation that ends the hold again); telling never changes the answer
        try { Promise.resolve(onRefused?.()).catch(() => {}); } catch { /* the refusal stands */ }
        throw new Error(SEALED_KEY_NOT_READY);
      }
      if (highestKeyVersion(events) > builtAt) throw new Error(SEALED_KEY_OUTDATED);
      return strat.seal(text);
    },
    open: (text) => {
      try { return strat.open(text); }
      catch (podErr) {
        try { return openViaKeyEvents(text, { events: listEvents(), groupId, opener }); }
        catch {
          // THE HISTORY SIDECAR (the replace ceremony): group-key versions this person absorbed from a
          // retired device's key — raw keys, held locally, read lazily so a ceremony that ran after this
          // strategy was cached is still seen. Last resort; an empty sidecar changes nothing.
          if (typeof extraChain === 'function') {
            try {
              const chain = extraChain();
              if (Array.isArray(chain) && chain.length) return openAcrossKeyChain(text, chain);
            } catch { /* fall through to the original denial */ }
          }
          throw podErr;   // no reader opens it — surface the original (pod) denial
        }
      }
    },
  };
}

/**
 * A MEMBER'S STRATEGY FROM THE KEY LOG. A device that may not establish a circle's first key (only a device whose
 * self may admit does) holds no key resource of its own in a circle without a pod; what it holds is the key log: the
 * founder's key events, each wrapping the group key to the members. Folded (`foldKeyEvents`) they ARE a key resource,
 * so the strategy is the one the control agent builds over its key store (`resolveCircleStorage`): it seals under the
 * current version and opens every version this device was given. Null while no key event reached this device: its
 * scoped writes are then refused ('sealed-circle-key-not-ready'), never sealed under a key of its own making.
 * @param {{ events: object[], groupId: string, posture: string, privateKey: string }} a
 */
export function strategyFromKeyLog({ events, groupId, posture, privateKey }) {
  // p2 only: a p3 circle seals to the roster's keys, not under a group key (the control agent's own path)
  if (!Array.isArray(events) || !events.length || !privateKey || posture !== 'p2') return null;
  let resource = null;
  try { resource = foldKeyEvents(events, { groupId }); } catch { resource = null; }
  if (!resource) return null;
  try { return resolveCircleStorage({ posture, resource, privateKey }); } catch { return null; }
}

/**
 * A CIRCLE'S CONTENT STRATEGY, built once for every shell: `{seal, open}` from the circle's key producer and this
 * device's key store, or null while the device holds no key it can open (a sealed circle's writes are then refused).
 *   - the key pair is the producer's sealing identity, read NOW (after a re-key it is the pair of the new address);
 *   - a member's device of a circle without a pod (`keyFromLog`) seals from the key LOG, everyone else from the key
 *     resource (the control agent's strategy);
 *   - the result is wrapped (`wrapStrategyWithKeyEventFold`): versions that only the log or the history sidecar carry
 *     still open, and the seal hold after an address move is asked at every seal.
 * A shell keeps the cache and its own producer; it does not assemble this.
 * @param {object} a
 * @param {object|null} a.producer                 the circle's producer (`createCirclePodProducer`)
 * @param {string} a.circleId
 * @param {string} [a.posture]                     the circle's storage posture (`policy.storagePosture`)
 * @param {() => object[]} a.listEvents            lazy read of this device's key store for the circle
 * @param {(() => (object[]|null))|null} [a.extraChain]  the history sidecar's snapshot, read lazily
 * @param {(() => (number|null))|null} [a.heldAbove]     the agent's `sealHeldAbove` for this circle
 * @param {(() => any)|null} [a.onRefused]               the agent's `retryHeldRotation` for this circle
 * @param {(() => (Promise<any>|null))|null} [a.refreshInFlight]  the refresh of this device's key store for the circle running now (`keyRefreshInFlight`)
 * @returns {Promise<{seal:Function, open:Function}|null>}
 */
export async function circleContentStrategy({ producer, circleId, posture, listEvents, extraChain = null, heldAbove = null, onRefused = null, refreshInFlight = null } = {}) {
  if (!producer?.controlAgent || !producer.sealingIdentity || typeof listEvents !== 'function') return null;
  const idKey = await producer.sealingIdentity.ensure();
  if (!idKey?.privateKey) return null;
  const strat = (producer.keyFromLog === true)
    ? strategyFromKeyLog({ events: listEvents(), groupId: circleId, posture, privateKey: idKey.privateKey })
    : await producer.controlAgent.sealingStrategy(idKey.privateKey);
  if (!strat) return null;
  return wrapStrategyWithKeyEventFold(strat, { listEvents, groupId: circleId, privateKey: idKey.privateKey, extraChain, heldAbove, onRefused, refreshInFlight });
}
