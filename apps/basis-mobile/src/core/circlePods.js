/**
 * basis-mobile — per-circle pod producers + content-seal strategies (RN parity
 * with web's `circleApp.js` S4 wiring). One producer per circle (sealing identity +
 * control agent over an in-memory pseudo-pod) lives OUTSIDE the single pinboard agent;
 * `getCircleSealStrategy` resolves the circle's `{seal,open}` content strategy so
 * `scopePinboardCallSkill` can transparently seal a p2/p3 circle's noticeboard posts.
 *
 * The crypto is now pure-JS (tweetnacl + @noble/hashes — the RNG is polyfilled at app
 * entry via `react-native-get-random-values`), so this runs on Metro. The vault is
 * AsyncStorage-backed and injected via `initCirclePods` (kept off module scope so vitest
 * can import this without an AsyncStorage native module); the group-key resource persists
 * there for durability across reloads.
 */
import { storageName } from '../../../basis/src/v2/storageRegister.js';   // every storage name from the one register
import { onPolicyPostureChange } from '../../../basis/src/v2/circlePolicyStore.js';
import { VaultAsyncStorage } from '@onderling/react-native/identity/VaultAsyncStorage';
import { createAsBackend } from '@onderling/react-native/pseudo-pod-adapter';
import { sealedNamedBackend, circleStorageName, sealedLocalVault } from '../../../basis/src/v2/localStoreSeal.js';   // every local store seals at rest — one shared call, web ≡ mobile
import { createPseudoPod, createMemoryBackend } from '@onderling/pseudo-pod';
import { PodClient, generateKeypair as podGenerateKeypair, SolidOidcAuth,
  recipientStrategy as podRecipientStrategy,
  sealingPublicKeyFromNetworkKey as podSealingPublicKeyFromNetworkKey } from '@onderling/pod-client';
import { sealItem } from '@onderling/item-store';
import { circleListsOverAgent } from '../../../basis/src/v2/circleListsService.js';   // a circle's lists over the agent's circle store
import { makeKeyEventLogSink, recipientAddrsFromRoster, recipientWebidsFromRoster } from '@onderling/kring-host/keyEventLogSink';

/** A circle's roster, for the key fan's recipient match (web parity). */
const keyFanRoster = async (circleId) => {
  if (typeof _keyEventWiring?.callSkill !== 'function') return [];
  try {
    const r = await _keyEventWiring.callSkill('pinboard', 'listGroupMembers', { groupId: circleId });
    return Array.isArray(r?.members) ? r.members : [];
  } catch { return []; }
};
import { createKeyEventStore, circleContentStrategy } from '../../../basis/src/v2/keyEventStore.js';
import { KEY_STATEMENT_BROADCAST, keyLaneLanded, selfMayEstablishKey, keyLaneOf, keyRefreshInFlight } from '../../../basis/src/v2/keyRail.js';
import { createCirclePodProducer, createCircleControlAgentRouter, notePodAgentFor, seedCircleRoster, createProducerKeyWait, followRestoreAnswers, isSealedPosture, memberStatusReader } from '../../../basis/src/v2/circlePodProducer.js';
import { createSingleFlight } from '../../../basis/src/v2/singleFlight.js';
import { realPodRouting, circleRootFor, recordedCirclePodUri, ownsCircleRoot } from '../../../basis/src/v2/circleRealPod.js';
import { createConnectionPoints } from '../../../basis/src/v2/connectionPoints.js';
import { phoneConnectionPointsIo } from './connectionPointsRN.js';   // sealed at rest on the phone
import { createCirclePodSharing } from '../../../basis/src/v2/circlePodSharing.js';
// the SHARED cross-circle SHARE logic + the platform-neutral enforcement assembly.
// Mobile calls the SAME builder + ops as web (circleApp.js) — invariant #1/#2, no mobile fork.
import { buildCircleShareEnforcement } from '../../../basis/src/v2/circleShareEnforcement.js';
import { recipientSealingKeyResolver } from '../../../basis/src/v2/shareRecipients.js';
import { shareItemAcrossCircles, shareItemToPublishedKey as sharedShareItemToPublishedKey, listSharedResolved, revokeItemShare, circleMemberWebids, circleAudienceWebids, shareAudience, shareAudienceKeys, shareWhoNames, adminOutboundShares, revokeAllForMember, writableStoreOf } from '../../../basis/src/v2/circleShare.js';
// Cache-mode mirroring (RN parity): the SHARED custody-resolution + cache medium, fed by mobile's own
// ensureCirclePod / getCircleSealStrategy / policy resolver / AsyncStorage backend.
import { createCirclePodCustody } from '../../../basis/src/v2/circlePodCustody.js';
import { createCircleCacheMedium } from '../../../basis/src/v2/circleCacheMedium.js';
import { circleStoreMode } from '../../../basis/src/v2/circleDataPolicy.js';
import { buildHouseholdDataSource } from '../../../basis/src/household/persist.js';
// objective L follow-up — the mobile per-circle policy store (AsyncStorage-backed, `basis.circlePolicy.<id>`
// keys). Mirror of web circleApp.js's module-level `policyStore`: the composition-root's `policyOf` reads the
// LIVE per-circle `sharePosture` from here instead of the deny-by-default `{}`.
import { makeCirclePolicyStoreRN } from './circleStoresRN.js';
import { processRefusalLog, noteKeyFanFailed } from '../../../basis/src/v2/refusalLog.js';
import { runKeyAudienceCheck } from '../../../basis/src/v2/keyAudienceCheck.js';
// pod versioning — the RN twin of web's src/web/circleVersioning.js (expo-crypto hash;
// crypto.subtle fallback for vitest/web). One store per circle, on the circle pod's own backend.
import { circleVersioningFor } from './circleVersioning.js';

let circleVault = null;                       // VaultAsyncStorage (durable) — set by initCirclePods
let podSessionRef = null;                     // App-owned OidcSessionRN ref — set by setCirclePodSession
let asyncStorageRef = null;                   // raw RN AsyncStorage — the pseudo-pods, connection points and policy store
const circlePods = new Map();                 // circleId → producer
const circleSealStrategies = new Map();       // circleId → {seal,open} | null

/** Wire the durable AsyncStorage vault (call once at app boot with the RN AsyncStorage). */
export function initCirclePods(asyncStorage) {
  if (asyncStorage) asyncStorageRef = asyncStorage;
  if (asyncStorage && !circleVault) {
    // SEALED at rest: it holds two private keys per circle. Built here rather than in `realAgent`,
    // which is why `sealedVault()` never reached it and its rows sat readable — see `sealedLocalVault`.
    circleVault = sealedLocalVault(new VaultAsyncStorage({ prefix: storageName('vaultCirclePod'), asyncStorage }));
  }
}

/** Share the App-owned OidcSessionRN (a ref or the session). When signed in, sealed circles
 *  route to the user's REAL pod via the session's authenticated fetch (else the pseudo-pod). */
export function setCirclePodSession(sessionOrRef) { podSessionRef = sessionOrRef; }

// Story 1.2 — the Contacten roster, injected by the shell (the launcher owns the bundle/peerGraph; this module
// doesn't). It backs `sealingKeyForRecipient`: an out-of-circle grantee's sealing key is RE-DERIVED from their
// published network key, so a revoke can evict exactly that grantee instead of rotating away from all of them.
// Absent ⇒ the enforcement falls back to the conservative roster-only rotation (safe, lossy).
/** The agent's gate for a share's own write into its source circle (`agent.mayWriteInto`), set by the bundle at boot. */
let _writeGate = null;
export function setCircleWriteGate(fn) { _writeGate = typeof fn === 'function' ? fn : null; }
const mayWriteInto = async (circleId, act) => (_writeGate ? (await _writeGate(circleId, act)) ?? null : null);

let _contactsSource = null;
export function setCircleContactsSource(fn) { _contactsSource = typeof fn === 'function' ? fn : null; }

// ── No-pod group-key rotation (G11, RN parity with web circleApp.js) ────────────────────────────────
// The LOCAL per-circle key-event log this device holds: its OWN emitted key-events (recorded by the sink's
// `recordLocal` below) + every event fanned to it by another member (the `group-key-event` receive handler
// in ChatScreen's peer router → `recordCircleKeyEvent`). A content read folds these into the key chain, so
// a sealed circle stays readable with NO pod, and a removed member — never sent the rotation event —
// cannot open post-removal content. Same shared store module + handler as web (invariants #1/#2).
const circleKeyEventStore = createKeyEventStore();
export function recordCircleKeyEvent(groupId, event) {
  const recorded = circleKeyEventStore.record(groupId, event);
  // A key-event means the circle's key state MOVED (typically a rotation). Drop the cached seal strategy so
  // the next seal re-resolves against the new state — a stale cached strategy would keep sealing NEW content
  // under the OLD version, which the departed member still holds. Backward secrecy must not depend on a
  // cache's lifetime. (Rotation does not depend on the REMOVED client deleting anything — they never receive
  // the new key; this guards the REMAINING members' seal side.)
  if (recorded) circleSealStrategies.delete(groupId);
  return recorded;
}
// A NEWER KEY VERSION STORED, by either way into the store (web parity): the strategy and what was composed from it
// go. The media compositions live in circleMedia.js, which listens through `onCircleKeyVersionRaised`.
const keyVersionRaisedListeners = new Set();
/** Told `(circleId, version)`: the version is the highest this device's key store now holds, the one its next seal uses. */
export function onCircleKeyVersionRaised(fn) { if (typeof fn !== 'function') return () => {}; keyVersionRaisedListeners.add(fn); return () => keyVersionRaisedListeners.delete(fn); }
circleKeyEventStore.onNewerVersion((circleId, version) => {
  circleSealStrategies.delete(circleId); _shareEnforcementByCircle.delete(circleId);
  for (const fn of [...keyVersionRaisedListeners]) { try { fn(circleId, version); } catch { /* a listener never blocks the store */ } }
});
// The lane-projection refresh (web parity): the local key-event store mirrors the KEY LANE's
// verified, dispute-discounted statement set — called by the statement handler and the lane
// catch-up's onChange in ChatScreen.
export function refreshCircleKeyEventsFromLane(rail, groupId) {
  return keyLaneLanded({ rail, store: circleKeyEventStore, router: circleControlAgentRouter })(groupId)
    .then((n) => { if (n) circleSealStrategies.delete(groupId); return n; });
}

// The EMIT side's transport wiring — the peer sender + skill dispatch live in the agent bundle, which this
// module doesn't own; the bundle injects them at boot (mirror of web's lazy `_peerAgent`/`rawCallSkill`
// refs). The sink only fires on a later membership change, so late injection is safe; absent ⇒ the sink
// records locally and fans to nobody (single-device behaviour, unchanged).
let _keyEventWiring = null;   // { sendPeer(addr,payload,opts), callSkill(origin,opId,args) }
export function setCircleKeyEventWiring(wiring) {
  _keyEventWiring = wiring ?? null;
  // the agent is bound, so are its per-circle sealing key pairs: build the producers that waited for them (web parity)
  if (_keyEventWiring) {
    const buildWaitingProducers = () => producerKeyWait.drain((circleId, policy) => {
      // what was derived while the circle had no producer goes, so the next ask builds it on the producer
      circleSealStrategies.delete(circleId); _shareEnforcementByCircle.delete(circleId);
      return seedCircleRosterFor({ circleId, policy, callSkill: _keyEventWiring?.callSkill })
        .then(() => circlePods.get(circleId) ?? null);
    }).catch(() => {});
    buildWaitingProducers();
    // a restored phone: the ones that waited for the circle's key history, and the rotations refused until it answered (web parity)
    followRestoreAnswers({ onAnswer: _keyEventWiring.onRestoreAnswer ?? null, build: buildWaitingProducers, circles: () => circlePods.keys(), router: circleControlAgentRouter });
  }
}
/** The sealed circles whose producer waits for the agent's key pairs (built on the bind above, never with a stand-in key). */
const producerKeyWait = createProducerKeyWait();
// The history sidecar's per-circle snapshot (the replace ceremony's absorbed group keys — web parity):
// refreshed from the agent through the wiring's `historyKeyChainFor` whenever a seal strategy is (re)built.
const circleHistoryKeys = new Map();
async function refreshCircleHistoryKeys(circleId) {
  try {
    const chain = await _keyEventWiring?.historyKeyChainFor?.(circleId);
    if (Array.isArray(chain)) circleHistoryKeys.set(circleId, chain);
  } catch { /* an empty sidecar changes nothing */ }
}
/** After a replace ceremony: drop every cached strategy so the next open re-reads the sidecar. */
export function forgetCircleSealStrategies() { circleSealStrategies.clear(); }
/** One circle's cached strategy — a policy that arrived may have changed its storage posture (a cached "none" included). */
export function forgetCircleSealStrategyFor(circleId) { circleSealStrategies.delete(circleId); }

// a policy write that changes the circle's pod or posture: the producer, the strategy and the share enforcement built
// from the old one go (web parity); the next use builds them from the policy in force
onPolicyPostureChange((circleId) => { circlePods.delete(circleId); circleSealStrategies.delete(circleId); _shareEnforcementByCircle.delete(circleId); });

/** The no-pod distribution sink for ONE circle — a membership change (notably a REMOVE → rotation) fans the
 * new versioned key AS a log key-event to the circle's REMAINING members over the SAME peer channel content
 * rides — sealed to them only, so the departed cannot open post-removal content with no shared pod. The pod
 * key resource is still written (defence-in-depth); the log is the source for a no-pod circle. */
function makeCircleKeyEventLog(circleId) {
  return makeKeyEventLogSink({
    groupId: circleId,
    // Through recordCircleKeyEvent so the EMIT side also drops the cached seal strategy (see there).
    recordLocal: (event) => recordCircleKeyEvent(circleId, event),
    // THE SIGNED LANE (web parity): each key-event is appended to the device log as a circle-signed,
    // chained statement, and the STATEMENT is what fans — receivers verify signature, chain and
    // rotateKey authority at their key rail. Contract with the sink: a wiring WITHOUT a key lane
    // (stub boots, log-less tests) returns `undefined` → the raw degrade; a lane that refuses to
    // sign returns `null` → fail closed, nothing fans bare.
    emitStatement: (gid, event) => (_keyEventWiring?.keyEmit
      ? (_keyEventWiring.keyEmit(gid ?? circleId, event) ?? null)
      : undefined),
    statementSubtype: KEY_STATEMENT_BROADCAST,
    onFanFailed: noteKeyFanFailed,   // the fan runs on after the append; a failure is said (web parity)
    // THE FAN — through the waist (web parity), so the statement leaves under this member's
    // per-circle address. A direct peer send carries the canonical identity and is refused at
    // every receiver inside a circle.
    fanStatement: (gid, statement, only) => (typeof _keyEventWiring?.callSkill === 'function'
      ? _keyEventWiring.callSkill('pinboard', 'broadcastCircleKeyStatement', {
        groupId: gid ?? circleId, event: statement,
        msgId: `key:${statement?.body?.hash ?? statement?.body?.subject}`, ts: Date.now(),
        ...(only ? { only } : {}),
      })
      : Promise.resolve()),
    sendPeer: (addr, payload, opts) => (typeof _keyEventWiring?.sendPeer === 'function'
      ? _keyEventWiring.sendPeer(addr, payload, opts)
      : Promise.resolve()),
    // Held (not lost) for an offline member, flushed on reconnect — the same channel content fans over.
    sendOptions: { hold: true, firstSendTimeoutMs: 0, retryDelays: [] },
    resolveRecipientAddrs: async (event) => recipientAddrsFromRoster(
      event, await keyFanRoster(circleId), { deriveSealingKey: podSealingPublicKeyFromNetworkKey },
    ),
    // The same recipients as webids — the key the fan-out core's `only` set matches on.
    resolveRecipientWebids: async (event) => recipientWebidsFromRoster(
      event, await keyFanRoster(circleId), { deriveSealingKey: podSealingPublicKeyFromNetworkKey },
    ),
  });
}

/** The signed-in user's AUTHED fetch (OidcSessionRN bearer), or null when signed
 *  out. embed-ref resolution uses it to read the user's OWN private-pod items. */
export function getCirclePodFetch() {
  const s = podSessionRef?.current ?? podSessionRef;
  try {
    if (s && typeof s.canAuthenticate === 'function' && s.canAuthenticate()
        && typeof s.getAuthenticatedFetch === 'function') {
      return s.getAuthenticatedFetch();
    }
  } catch { /* best-effort */ }
  return null;
}

/** The signed-in member's WebID (the acting identity), or null when signed out. objective L — threaded as
 *  `by`/`recipient` into the share/read wrappers so the initiator + read gates see a REAL actor. Mirrors web's
 *  `circleOwnerWebId` (the signed-in webid). Lean: reads only the session's webid (no authenticated fetch). */
export function getCircleActorWebId() {
  const s = podSessionRef?.current ?? podSessionRef;
  try {
    if (s && typeof s.canAuthenticate === 'function' && s.canAuthenticate() && s.webid) return s.webid;
  } catch { /* best-effort */ }
  return null;
}

/** Adapt an OidcSessionRN → the {webid, isLoggedIn, fetch} shape realPodRouting expects. */
function sessionShape() {
  const s = podSessionRef?.current ?? podSessionRef;
  if (!s || typeof s.canAuthenticate !== 'function' || !s.canAuthenticate() || !s.webid) return null;
  let fetch;
  try { fetch = s.getAuthenticatedFetch(); } catch { return null; }
  return { webid: s.webid, isLoggedIn: true, fetch };
}

/** The WebID the signed-in pod session holds (or null): what a pod-backed circle's read grant has to name. */
export function getCirclePodWebId() { return sessionShape()?.webid ?? null; }

/** The active real-pod routing from the signed-in session (or null → pseudo-pod). */
export function getActiveRealPodRouting() {
  const shaped = sessionShape();
  return shaped ? realPodRouting(shaped, { PodClient, SolidOidcAuth }) : null;
}

/** A pseudo-pod client for one circle (no OIDC; group key persisted via the vault). Objective L: the
 * backend is AsyncStorage-persistent (scoped per circle) when the RN AsyncStorage was injected at boot
 * (initCirclePods), so the circle's items survive a restart; falls back to in-memory otherwise (tests). */
function makeCirclePodClient(circleId) {
  const deviceId = `circle-${circleId}`;
  const backend = asyncStorageRef
    ? sealedNamedBackend(circleStorageName.store(circleId), (scope) => createAsBackend({ AsyncStorage: asyncStorageRef, scope }))
    : createMemoryBackend();
  // versioning: displaced bytes (overwrites · peer-updates · dropped
  // concurrent forks · deletes) land in `versions/` on the SAME backend —
  // the substrate under the my-data restore ops. Best-effort by design
  // (a throwing store never breaks a write).
  const versioning = circleVersioningFor(circleId, deviceId, backend);
  const pseudoPod = createPseudoPod({ backend, mode: 'standalone', deviceId, versioning });
  return new PodClient({ podRoot: `pseudo-pod://${deviceId}/`, auth: { getAuthHeaders: async () => ({}) }, pseudoPod });
}

// One build per circle at a time (web parity): concurrent callers share the first's producer, so a circle gets one
// group key — not one per caller.
const podFlight = createSingleFlight();
const strategyFlight = createSingleFlight();

/** Ensure a per-circle producer exists (idempotent). Best-effort; null when no vault / on failure. */
export async function ensureCirclePod(circleId, policy) {
  if (!circleId || !circleVault || circlePods.has(circleId)) return circlePods.get(circleId) ?? null;
  // No policy yet (a circle view opens before its policy is read from the store): the posture is unknown, so build
  // nothing and keep nothing — a producer made now would be the default p0 one, cached for the circle for good.
  if (policy == null || policy.policyPending === true) return null;   // not known (a joined circle's policy not arrived)
  return podFlight(circleId, () => buildCirclePod(circleId, policy));
}

async function buildCirclePod(circleId, policy) {
  if (circlePods.has(circleId)) return circlePods.get(circleId) ?? null;
  let producer = null;
  // Circle OIDC: when signed in, route a sealed circle to the user's REAL pod via the RN
  // session's authenticated fetch (the fetch is no longer hidden); else the pseudo-pod.
  const routing = getActiveRealPodRouting();
  // On a REAL pod, wire a real ACP `sharing` (member redeem → pod read grant) for true
  // multi-device. web parity (circleApp). Pseudo-pod keeps the no-op.
  const shaped = sessionShape();
  const sharing = (routing && shaped)
    ? createCirclePodSharing({ fetch: shaped.fetch, ownerWebId: shaped.webid })
    : undefined;
  // where the circle's pod data lives — one answer for every member (circleRootFor, web parity): a central-pod circle's
  // own address, never this member's own pod; with none recorded there is no producer, and the send degrades honestly
  let circleRootUri;
  if (routing) {
    let points = null;
    try { if (asyncStorageRef) points = createConnectionPoints({ initial: await phoneConnectionPointsIo(asyncStorageRef).load(), save: () => {} }); } catch { points = null; }
    const recorded = await recordedCirclePodUri({ callSkill: _keyEventWiring?.callSkill, points, circleId });
    circleRootUri = circleRootFor({ pod: policy?.pod, recordedPodUri: recorded, ownCircleRoot: routing.circleRootUri(circleId) });
    if (!circleRootUri) {
      if (typeof console !== 'undefined') console.warn(`[circlePods] circle ${String(circleId).slice(0, 12)}… is a central-pod circle with no recorded pod address — not using any pod`);
      return null;   // not cached: the address can still arrive (a joiner's recorded point), as on web
    }
  }
  try {
    let sealingKeyPair = null;   // the device's per-circle sealing keypair (one key family — web parity)
    try { sealingKeyPair = _keyEventWiring?.circleSealingKeyPairFor?.(circleId) ?? null; } catch { sealingKeyPair = null; }
    const ownsRoot = !routing || ownsCircleRoot({ podRoot: routing.podRoot, circleRootUri });
    producer = await createCirclePodProducer({
      circleId, storagePosture: policy?.storagePosture ?? 'p0', vault: circleVault,
      generateKeypair: podGenerateKeypair, sealingKeyPair,
      sealingKeyPairNow: () => (_keyEventWiring?.circleSealingKeyPairFor?.(circleId) ?? null),   // after a re-key: the pair of the address this device presents now
      leftKeys: () => (_keyEventWiring?.sealingKeysLeftIn?.(circleId) ?? []),   // the addresses left here never get the key again (web parity)
      makePodClient: routing ? routing.makePodClient : makeCirclePodClient,
      circleRootUri,
      // only the pod that holds the circle's root takes access rules from this device (web parity)
      sharing: ownsRoot ? sharing : undefined,
      ownsRoot,
      // only a device whose self may admit in the circle mints its first key (the key rail's own rule)
      // (asked only with the agent's wiring bound, which a sealed circle's producer waits for; a stub boot without it is
      // the single-device composition, as before)
      mayEstablish: _keyEventWiring?.callSkill ? () => selfMayEstablishKey({ callSkill: _keyEventWiring.callSkill, circleId, selfRef: _keyEventWiring?.circleSelfRef?.(circleId) ?? null }) : null,
      keyLane: keyLaneOf({ circleId, store: circleKeyEventStore, rail: _keyEventWiring?.keyRail ?? null, mayChain: _keyEventWiring?.restoreMayChain ?? null, askFirst: _keyEventWiring?.askKeyLaneFirst ?? null }),
      // G11 — no-pod key distribution: rotations fan as log key-events (web parity, see makeCircleKeyEventLog).
      keyEventLog: makeCircleKeyEventLog(circleId),
    });
  } catch (err) {
    // asked for before the agent is bound: no producer YET, and nothing cached — built on the bind (web parity)
    // cannot tell yet whether this device may establish the circle's first key (its roster not readable, or not holding
    // this self yet; on a restored phone the circle's key history not here yet): nothing built, NOTHING KEPT, asked again
    // at the next ask and built when the hold answers (web parity)
    if (err?.code === 'ESTABLISH_NOT_KNOWN') { producerKeyWait.note(circleId, policy); return null; }
    if (err?.code === 'NO_SEALING_KEY_PAIR') {
      if (!_keyEventWiring) { producerKeyWait.note(circleId, policy); return null; }
      // the agent IS bound and still gives no key pair: a fault, said, not a wait nobody drains again (web parity)
      processRefusalLog().note({ tag: 'key', lane: 'key', check: 'producer', reason: 'no-sealing-key-pair' });
      if (typeof console !== 'undefined') console.warn('[circlePods] ensureCirclePod failed:', err?.message ?? err);
      return null;   // not cached: a later ask tries again
    }
    // a key or key copy that is there but cannot be read (the group-key copy): nothing was changed (web parity)
    if (err?.code === 'key-unreadable') processRefusalLog().note({ tag: 'key', lane: 'key', check: 'producer', reason: `key-unreadable:${err.what ?? 'key'}` });
    if (typeof console !== 'undefined') console.warn('[circlePods] ensureCirclePod failed:', err?.message ?? err);
  }
  circlePods.set(circleId, producer);
  return producer;
}

// S4 — routes pinboard membership events (redeem/leave) to the joined circle's producer for
// multi-member sealing (the joiner's sealing key is wrapped into the group key). Pass to
// bootAgentBundle as `pinboardControlAgent`. V0: routes to a live (opened) circle's producer.
// every join's key change re-asks whether the member is still in after the admission it follows (web parity)
export const circleControlAgentRouter = createCircleControlAgentRouter((id) => circlePods.get(id) ?? null, {
  // an admission before the circle was opened builds its producer (a pod circle), or keeps the joiner's pod WebID in
  // this device's pod-agents note for the seed (web parity)
  policyOf: (gid) => _defaultPolicyOf(gid),
  ensureCirclePod: (gid, policy) => ensureCirclePod(gid, policy),
  notePodAgent: (gid, webId, podAgent) => notePodAgentFor({ vault: circleVault, circleId: gid, webId, podAgent }),
  memberStatusOf: memberStatusReader((...a) => (typeof _keyEventWiring?.callSkill === 'function' ? _keyEventWiring.callSkill(...a) : Promise.reject(new Error('not bound')))),
  // after each membership event it handles: one audience round on the key owner's device (web parity)
  audienceCheck: (gid, prod) => runKeyAudienceCheck({ circleId: gid, producer: prod, callSkill: _keyEventWiring?.callSkill }),
});

/** Ensure a circle's producer, then seed its group-key roster with prior members (web parity). */
export async function seedCircleRosterFor({ circleId, policy, callSkill }) {
  const prod = await ensureCirclePod(circleId, policy);
  if (!prod?.controlAgent) return 0;
  const n = await seedCircleRoster({
    callSkill, circleId, router: circleControlAgentRouter,
    deriveSealingKey: podSealingPublicKeyFromNetworkKey,
  });
  // the producer has started and its roster is seeded: one audience round (the key owner's device only; web parity),
  // through the router's one-round-per-circle runner, never beside a round a landing started
  await circleControlAgentRouter.audienceRound(circleId);
  return n;
}

/** Resolve (+ cache) a circle's content seal/open strategy via the device's own sealing identity. */
export async function getCircleSealStrategy(circleId, policy) {
  if (circleSealStrategies.has(circleId)) return circleSealStrategies.get(circleId);
  if (policy == null || policy.policyPending === true) return null;   // not known yet: no answer to keep (see ensureCirclePod)
  return strategyFlight(circleId, () => buildCircleSealStrategy(circleId, policy));
}

async function buildCircleSealStrategy(circleId, policy) {
  if (circleSealStrategies.has(circleId)) return circleSealStrategies.get(circleId);
  let strat = null;
  try {
    await refreshCircleHistoryKeys(circleId);
    const prod = await ensureCirclePod(circleId, policy);
    // assembled once for every shell (circleContentStrategy): the producer's key pair read now, the key log for a
    // member's device of a circle without a pod, the fold over the stored key events and the history sidecar at
    // open, and the seal hold after an address move (web parity)
    strat = await circleContentStrategy({
      producer: prod, circleId, posture: policy?.storagePosture,
      listEvents: () => circleKeyEventStore.list(circleId),
      extraChain: () => circleHistoryKeys.get(circleId) ?? null,
      heldAbove: () => (_keyEventWiring?.sealHeldAbove?.(circleId) ?? null),
      onRefused: () => _keyEventWiring?.retryHeldRotation?.(circleId),
      // a seal waits for the store's refresh from the lane that runs now (a rotation not yet in the store)
      refreshInFlight: () => keyRefreshInFlight({ store: circleKeyEventStore, circleId }),
    });
  } catch { strat = null; }
  // "none" is the plaintext answer, so it is kept only for a circle that does not seal (web parity)
  if (strat || !isSealedPosture(policy?.storagePosture)) circleSealStrategies.set(circleId, strat);
  return strat;
}

// ── · objective L — the cross-circle SHARE composition root (RN mirror of web circleApp.js) ────────
// Web≡mobile by construction: the SHARED share ops (circleShare.js) + the SHARED enforcement assembly
// (circleShareEnforcement.js) are wired here to the mobile pod objects (session/routing/producer). Absent a
// pod session + a sealing strategy the pod path declines (returns null) and the op degrades to the in-memory
// `shared-ref` behaviour — the same additive fallback web uses. No mobile-specific share/seal reimplementation.

// The app-wide DEFAULT lists service, persistent via an AsyncStorage-backed DataSource (in-memory fallback).
// Lazy + memoised. Mirrors web's getDefaultCircleLists (IDB there).
// The circle's lists over the circle's OWN store (web parity, circleApp.js): what a share writes there is in the store
// the circle's members sync, read through `agent.circleStoreFor` (handed over in the agent's wiring, so read lazily).
let _defaultListsPromise = null;
function getDefaultCircleLists() {
  if (!_defaultListsPromise) {
    // the one composition every shell uses (circleListsService.js): the circle's own store, opened before a share writes
    _defaultListsPromise = (async () => circleListsOverAgent(() => _keyEventWiring))();
  }
  return _defaultListsPromise;
}

/**
 * The lists service for a circle: ONE service, over the circle's own store (web parity, `getCircleLists` in
 * circleApp.js). There is no pod-backed lists path of its own: a circle whose data lives on a pod has that as its data-move branch, and a
 * lists-only pod store kept a seal strategy of its own, which after a rotation sealed under the old version (a removed
 * member read it) and then refused every write until the app restarted.
 */
export async function getCircleLists() {
  return getDefaultCircleLists();
}

// The POD-TIER enforcement binder for a circle's cross-circle SHARE — built from the SHARED assembly. Returns
// the `{onShare, onShareCanonical, revokeCanonical, policy}` binder when the pod path is ACTIVE (signed-in
// real-pod routing + the pod-client's ACP `sharing` + a resolved seal strategy); else null (memory path).
const _shareEnforcementByCircle = new Map();   // circleId → Promise<enforcement | null>
export async function getCircleShareEnforcement(circleId, policy) {
  if (!circleId) return null;
  const routing = getActiveRealPodRouting();
  const podRoot = routing?.podRoot;
  if (!podRoot) return null;                    // not signed in → memory path
  if (!_shareEnforcementByCircle.has(circleId)) {
    _shareEnforcementByCircle.set(circleId, (async () => {
      try {
        const prod     = await ensureCirclePod(circleId, policy);
        const strategy = await getCircleSealStrategy(circleId, policy);
        const sharing  = prod?.podClient?.sharing;   // client.sharing = { grant, list, revoke } (resourceUri shape)
        let idKey = null;
        try { idKey = prod?.sealingIdentity ? await prod.sealingIdentity.ensure() : null; } catch { idKey = null; }
        // The SAME platform-neutral builder web uses — requires a real ACP sharing + seal strategy, wires the
        // canonical controller from the control agent's group-key resource + this device's sealing identity.
        return buildCircleShareEnforcement({
          sharing, strategy, podRoot, controlAgent: prod?.controlAgent, idKey,
          // web parity — the same shared resolver, over the shell-injected Contacten roster.
          sealingKeyForRecipient: recipientSealingKeyResolver({
            contacts: () => (_contactsSource ? _contactsSource() : []),
            deriveSealingKey: podSealingPublicKeyFromNetworkKey,
          }),
        });
      } catch (err) {
        if (typeof console !== 'undefined') console.warn('[circlePods] share enforcement unavailable:', err?.message ?? err);
        return null;
      }
    })().then((enf) => {
      // "none" is not kept: the producer it needs may come with the agent's bind, or a later policy (web parity)
      if (!enf) _shareEnforcementByCircle.delete(circleId);
      return enf;
    }));
  }
  return _shareEnforcementByCircle.get(circleId);
}

// objective L follow-up — the composition-root's per-circle policy SOURCE, mirroring web circleApp.js's
// module-level `policyStore` + `_circlePolicy`. Lazily built from the AsyncStorage wired via `initCirclePods`;
// reads the SAME `basis.circlePolicy.<id>` keys the launcher's store writes, so the initiator gate sees the LIVE
// per-circle `sharePosture` (normalized via normalizeCirclePolicy inside the store's `.get`). Null until a
// store is wired (no AsyncStorage) — then `policyOf` falls back to {} (deny-by-default), unchanged + safe.
let _circlePolicyStore = null;
function getCirclePolicyStore() {
  if (!_circlePolicyStore && asyncStorageRef) {
    try { _circlePolicyStore = makeCirclePolicyStoreRN(asyncStorageRef); } catch { _circlePolicyStore = null; }
  }
  return _circlePolicyStore;
}

// Read a circle's REAL policy (`sharePosture`/`admins`/`storagePosture`) best-effort — the mobile mirror of
// web's `_circlePolicy`. Absent a store (no session/AsyncStorage) it returns {} → normalizeCirclePolicy →
// 'closed' (deny-by-default), the same safe fallback as before.
const _defaultPolicyOf = async (circleId) => {
  const store = getCirclePolicyStore();
  if (!store || !circleId) return {};
  try { return (await store.get(circleId)) ?? {}; } catch { return {}; }
};
/** A circle's policy as this phone holds it, for a reader outside this module (the match judge's "no model" check). */
export const circlePolicyOf = _defaultPolicyOf;

// Build the resolveService / enforcementFor pair for a share op, closing over the effective policy lookup so
// each circle picks its own pod-vs-default lists + enforcement (mirrors web's _circleServiceFor / _shareEnforcementFor).
function _shareResolvers(policyOf) {
  const pol = typeof policyOf === 'function' ? policyOf : _defaultPolicyOf;
  const resolveService = async (id) => getCircleLists(id, await pol(id));
  const enforcementFor = async (id) => {
    try { return await getCircleShareEnforcement(id, await pol(id)); } catch { return null; }
  };
  return { resolveService, enforcementFor, policyOf: pol };
}

/**
 * SHARE one item from `fromCircleId` into `toCircleId`'s audience — the mobile-wired path into the shared
 * `shareItemAcrossCircles`. Canonical posture grants IN PLACE (no copy) via the enforcement's onShareCanonical;
 * the copy postures re-seal via `sealCopy` + `recipientKeys`. Callers may inject `resolveService`/`enforcementFor`
 * (the composition root's own by default) and MUST pass `policyOf` (the source circle's admin policy) for the
 * initiator gate. There is no mobile SHARE UI screen yet — this is the invocable composition-root wiring.
 */
export async function shareItemIntoCircle({
  itemId, fromCircleId, toCircleId, by, recipient, recipients, recipientKeys, sealCopy,
  resolveService, enforcementFor, policyOf, membersOf, rostersOf,
} = {}) {
  const r = _shareResolvers(policyOf);
  // Keys pair with people by place, so keys handed in are taken only with the people they belong to: keys without
  // named recipients would be matched by position to the target's roster, i.e. to the wrong people.
  const named = (Array.isArray(recipients) && recipients.length > 0) || !!recipient;
  if (Array.isArray(recipientKeys) && !named) return { ok: false, error: 'share-keys-without-recipients' };
  // who it is granted to: the one shared decision both shells call (named recipients, else the target's members)
  const who = await shareAudience({ recipients, recipient, toCircleId, membersOf: membersOf ?? _circleAudienceWebidsOf });
  // …and each one's sealing key from the target circle's rosters (shared `shareAudienceKeys`, as web); keys a caller
  // hands in with the named people (a test, a person picked by their published key) are taken as they are
  const keys = Array.isArray(recipientKeys) ? recipientKeys : await shareAudienceKeys({ who, toCircleId, rostersOf: rostersOf ?? _circleRostersOf });
  const res = await shareItemAcrossCircles({
    resolveService: resolveService ?? r.resolveService,
    enforcementFor: enforcementFor ?? r.enforcementFor,
    policyOf: r.policyOf,
    recipientKeys: keys, sealCopy, mayWriteInto,
    // objective L — thread the signed-in member's WebID as the initiator (mirrors web's `by ?? LOCAL_ACTOR`),
    // so the source circle's initiator gate sees a real actor. Null when signed out ⇒ deny-by-default holds.
    itemId, fromCircleId, toCircleId, by: by ?? getCircleActorWebId() ?? undefined, recipient, recipients: who,
  });
  // a refusal that names people (no key, or still granted) names them by their names in the target circle (as web)
  return res?.ok ? res : shareWhoNames(res, { toCircleId, rostersOf: rostersOf ?? _circleRostersOf });
}

/**
 * objective L · Phase 2 — SHARE one canonical item OUT to an OUT-OF-CIRCLE recipient by their PUBLISHED
 * network key (the mobile mirror of web circleApp.js's `shareItemToContact`). Thin pass-through to the SHARED
 * `shareItemToPublishedKey` — no mobile fork of the share/grant logic. The `recipientNetworkKey` is the
 * contact's `pubKey`/`peerAddr` the recipient picker read off the roster row (see `pickableRecipients`).
 */
export async function shareItemToPublishedKey({
  itemId, fromCircleId, toCircleId, by, recipient, recipientNetworkKey, verify, includeHistory,
  resolveService, enforcementFor, policyOf,
} = {}) {
  const r = _shareResolvers(policyOf);
  const resolveSvc = resolveService ?? r.resolveService;
  return sharedShareItemToPublishedKey({
    resolveService: resolveSvc,
    enforcementFor: enforcementFor ?? r.enforcementFor,
    policyOf: r.policyOf,
    // The `silent` policy path's injected pod-layer crypto (mirror of web circleApp.js — the seal is a shell
    // adapter, kept out of shared src). `sealingKeyFromNetworkKey` derives the recipient's sealing key.
    sealCopy: _sealCopyToRecipients,
    sealingKeyFromNetworkKey: podSealingPublicKeyFromNetworkKey,
    mayWriteInto,
    // NOTICE emitters routed by the circle's `notifyOutOfCircle` setting (mirror of web circleApp.js).
    // `notify` (admins) → @onderling/notify-envelope wiring is a follow-up; today it records the event.
    notify: () => { try { console.info?.('[share] out-of-circle'); } catch { /* noop */ } },
    // `post` → write the tagged post to the source circle's noticeboard item store (reuses `type:'post'`).
    // The `category:'permission-log'` tag lets a future logging section filter it out of the main board.
    post: async (taggedPost) => {
      try {
        const svc = await resolveSvc(taggedPost.fromCircleId);
        const store = await writableStoreOf(svc, taggedPost.fromCircleId);   // a write: the circle opened first
        if (store && typeof store.put === 'function') await store.put(taggedPost, { by: taggedPost.by });
      } catch { /* best-effort */ }
    },
    itemId, fromCircleId, toCircleId, by: by ?? getCircleActorWebId() ?? undefined,
    recipient, recipientNetworkKey, verify, includeHistory,
  });
}

// The injected COPY re-sealer (recipientStrategy + item-store sealItem) — mirror of web's sealCopyToRecipients.
// A pod-layer adapter (kept out of shared src by design); both shells inject the same 3-line shape.
function _sealCopyToRecipients(item, keys) {
  const strat = podRecipientStrategy({ recipients: keys });
  return sealItem(item, (text) => strat.seal(text));
}

/** The READ path: everything shared INTO `circleId`, resolved deny-by-default (a non-recipient's ref is dropped). */
export async function listSharedItems(circleId, { recipient, resolveService, enforcementFor, policyOf } = {}) {
  const r = _shareResolvers(policyOf);
  return listSharedResolved({
    resolveService: resolveService ?? r.resolveService,
    enforcementFor: enforcementFor ?? r.enforcementFor,
    // objective L — default the read subject to the signed-in member's WebID (mirrors web's
    // `recipient ?? circleOwnerWebId`), so the deny-by-default read gate resolves against a real identity.
    circleId, recipient: recipient ?? getCircleActorWebId() ?? undefined,
  });
}

/**
 * The admin panel's outbound section on this device: the shared decision (`adminOutboundShares` — what this circle
 * shared out, and whether it may take a share back in place) over mobile's own circle resolvers and policy.
 */
export async function outboundSharesForAdmin({ fromCircleId, circleIds, policyOf, circleNames = null } = {}) {
  const r = _shareResolvers(policyOf);
  return adminOutboundShares({
    resolveService: r.resolveService, fromCircleId, circleIds,
    policy: await r.policyOf(fromCircleId).catch(() => null), circleNames,
  });
}

/** A member removed from `fromCircleId` loses their access to what it shared out — the shared `revokeAllForMember`
 *  over mobile's resolvers, as web's admin panel runs it. Best-effort: the caller never blocks the removal on it. */
export async function revokeOutboundForMember({ fromCircleId, circleIds, recipient, policyOf } = {}) {
  const r = _shareResolvers(policyOf);
  return revokeAllForMember({
    resolveService: r.resolveService, enforcementFor: r.enforcementFor, policyOf: r.policyOf,
    fromCircleId, circleIds, recipient,
  });
}

// A circle's member WebIDs (the pinboard roster op, web parity): who a whole-share stop takes the grant back from.
// null when the roster cannot be read (the agent is not up), so the stop refuses rather than guessing.
const _circleMemberWebidsOf = async (circleId) => {
  if (typeof _keyEventWiring?.callSkill !== 'function') return null;
  try { return circleMemberWebids(await _keyEventWiring.callSkill('pinboard', 'listGroupMembers', { groupId: circleId })); }
  catch { return null; }
};

// …and the people a share into it goes to by default: the members minus its bots (a bot gets a share only when named).
const _circleAudienceWebidsOf = async (circleId) => {
  if (typeof _keyEventWiring?.callSkill !== 'function') return null;
  try { return circleAudienceWebids(await _keyEventWiring.callSkill('pinboard', 'listGroupMembers', { groupId: circleId })); }
  catch { return null; }
};

// A circle's rosters a share's sealing keys are read from, in order (web parity, `_circleRostersOf` in circleApp.js):
// the circle pod's control agent, then the pinboard roster.
const _circleRostersOf = async (circleId) => {
  const rosters = [];
  try {
    const prod = await ensureCirclePod(circleId, await _defaultPolicyOf(circleId));
    rosters.push(typeof prod?.controlAgent?.members === 'function' ? prod.controlAgent.members() : []);
  } catch { /* the pinboard roster below */ }
  if (typeof _keyEventWiring?.callSkill === 'function') {
    try { rosters.push(await _keyEventWiring.callSkill('pinboard', 'listGroupMembers', { groupId: circleId })); } catch { /* none */ }
  }
  return rosters;
};

/** A circle's stored policy (the share resolvers' default), for a screen that knows only its own circle's. */
export const readCirclePolicy = (circleId) => _defaultPolicyOf(circleId);

/** UN-SHARE (revoke) a recipient's canonical access — rotate the group key + ACP-revoke. `not-canonical` otherwise. */
export async function unshareItemFromCircle({
  itemId, fromCircleId, toCircleId, recipient, recipients, remainingRecipients,
  resolveService, enforcementFor, policyOf, membersOf, wholeShare = false,
} = {}) {
  const r = _shareResolvers(policyOf);
  return revokeItemShare({
    resolveService: resolveService ?? r.resolveService,
    enforcementFor: enforcementFor ?? r.enforcementFor,
    policyOf: r.policyOf,
    membersOf: membersOf ?? _circleMemberWebidsOf,
    itemId, fromCircleId, toCircleId, recipient, recipients, remainingRecipients, wholeShare,
  });
}

// ── Cache-mode mirroring — the store MEDIUM for a pod-backed circle (RN parity with web's circleApp) ──────
// The circle-pod custody, reusing the SHARED resolver over mobile's own ensureCirclePod + seal-strategy +
// policy resolver. Lazy so all three are defined by call time.
let _circlePodCustodyRN = null;
function circlePodCustodyRN() {
  if (!_circlePodCustodyRN) {
    _circlePodCustodyRN = createCirclePodCustody({
      ensureCirclePod,
      policyFor:       _defaultPolicyOf,
      sealStrategyFor: getCircleSealStrategy,
    });
  }
  return _circlePodCustodyRN;
}

/**
 * Provision a pod-backed circle's store MEDIUM (a cache-mode PseudoPod that seals→write-throughs to the
 * circle's pod). realAgent calls this once per circle at circle-open, BEFORE the store is built. A no-pod
 * circle → null → the shared local backing, unchanged. RN parity with web's circleApp `provisionCircleMedium`.
 */
export async function provisionCircleMedium(circleId) {
  try {
    const policy = await _defaultPolicyOf(circleId);
    const mode = circleStoreMode(policy?.pod);
    // Say which posture the store answered with: "pod-carried" for a circle its creator made "No pod" is
    // otherwise unexplainable from the log alone (the walk's W27).
    if (typeof console !== 'undefined') console.info(`[cache-medium] ${circleId}: posture=${JSON.stringify(policy?.pod ?? null)} → ${mode}`);
    if (mode !== 'cache') return null;   // no-pod → shared local backing
    const localBackend = asyncStorageRef
      ? sealedNamedBackend(circleStorageName.cache(circleId), (scope) => createAsBackend({ AsyncStorage: asyncStorageRef, scope }))
      : createMemoryBackend();
    const medium = createCircleCacheMedium({
      localBackend,
      deviceId:   `circle-cache-${circleId}`,
      resolvePod: () => circlePodCustodyRN().resolveCirclePodCustody(circleId),
    });
    // Restore-robustness, RN parity with web: tag the medium with WHERE this circle's wrapped
    // group-key resource lives, so a wiped device re-attaches by an explicit pointer (survives a
    // routing/scheme change), not only by re-deriving the URI. realAgent upserts it into the registry.
    try {
      const custody = await circlePodCustodyRN().resolveCirclePodCustody(circleId);
      if (custody?.circleRootUri) medium.keyRef = { ref: `${custody.circleRootUri}/.keys/group.json`, posture: policy?.storagePosture };
    } catch { /* the pointer is optional — never break the medium */ }
    return medium;
  } catch { return null; }   // any failure → local-only (honest degrade)
}

// ── Connectivity Phase 3 — LIVE shared-pod key-custody seams (member-side, keyed by circleId) ────────────
// RN parity with web's circleApp, which threads `pinboardCircleDataMove`/`pinboardPodWrite`/`pinboardPodReadSince`
// into the agent + `resolveRef` into the chat inbox. Thin LAZY wrappers over the SAME shared custody the
// cache medium already uses (`circlePodCustodyRN()` → `createCirclePodCustody`), so a shared/hybrid circle
// WITH a pod + group key really seals→writes the pod + fans a ref (pod-signal), and catch-up range-
// queries→opens it; a no-pod circle keeps fan-out-full / local-mirror reads unchanged. realAgent maps the
// three into circleDataMove/podWrite/podReadSince; the inbox uses circleResolveRef to resolve a REF envelope.
// Lazy (resolve at call time) because the custody's ensureCirclePod/policy/seal seams settle after boot.
export const circleSendDataMove = (circleId)          => circlePodCustodyRN().circleSendDataMove(circleId);
export const circlePodWrite     = (circleId, envelope) => circlePodCustodyRN().circlePodWrite(circleId, envelope);
export const circlePodReadSince = (circleId, q)        => circlePodCustodyRN().circlePodReadSince(circleId, q);
export const circleResolveRef   = (refEnvelope)        => circlePodCustodyRN().circleResolveRef(refEnvelope);
