/**
 * basis-mobile — in-process agent bundle.
 *
 * Composition shell: the same `createRealHouseholdAgent` factory
 * that powers web basis (lifted to portable code in)
 * gets booted here with RN-friendly opts.  Cross-peer mesh wires
 * the RN NknTransport when a runtime nkn-sdk module is
 * available.
 *
 * Portable: zero RN, zero DOM at import time.  The actual factory
 * boot may need browser-globals (createRealHouseholdAgent uses
 * `typeof globalThis.localStorage` guards), so on RN the caller
 * passes `opts.chatVault` + `opts.hostVault` to bypass the
 * localStorage default. See (AsyncStorage adapter follow
 * up) for the production storage path.
 *
 * Three boot modes, picked by opts:
 *   1. `opts.skillStub` — test-only stub; bypasses the real factory.
 *      Returned bundle's callSkill delegates straight to the stub.
 *   2. Real boot with `opts.chatVault` (+ optional opts.hostVault) —
 *      the production path.  createRealHouseholdAgent runs; the
 *      returned controller exposes its callSkill verbatim.
 *   3. No vaults + no stub — the factory tries `makeBrowserVault`,
 *      which uses localStorage; on Hermes this throws.  We catch
 *      and surface a clear error rather than crash silently.
 *
 * The V0 'agent-not-booted' stub fell away in V1 (replaced by
 * boot-failure error or the real factory's reply).
 */
import { contactRowNamed } from '../../../basis/src/v2/contactId.js';
import { buildShellSealedDataSource } from '../../../basis/src/v2/shellSealedDataSource.js';   // a shell's own store: sealed, never before the key
import { storageName } from '../../../basis/src/v2/storageRegister.js';   // every storage name from the one register
import { sealedNknChoiceStore } from '../../../basis/src/v2/nknSwitch.js';   // NKN per persona: the person's choices
import { composeManifests, buildManifestsByOrigin } from './composeManifests.js';
import { connectionManifests } from '../../../basis/src/v2/connectionManifests.js';
import { getCircleVersionStore } from './circleVersioning.js';
// Shared extension-mapping loader (feedback-extension) — web≡mobile core.
import { loadVerifyMappings } from '../../../basis/src/v2/mappingsLoader.js';
import { bootMark } from '../../../basis/src/log/bootTimeline.js';
import { getActiveCircle } from '../../../basis/src/v2/activeCircle.js';
import { PERSON_NODE_STORE_OPTS } from '../../../basis/src/v2/personNodeStore.js';
import { lazyOwnStore } from '../../../basis/src/v2/ownDevicesStore.js';
// Shared contact/bot exposed-skill registry (feedback-extension) — web≡mobile core.
import { createContactSkillRegistry } from '../../../basis/src/v2/contactSkillsLive.js';
import { createContactThreadChannel } from '../../../basis/src/v2/contactThreadChannel.js';
import { createPairRoster } from '../../../basis/src/v2/pairRoster.js';
import { announceOwnCircleAddress } from '../../../basis/src/v2/circleAddressAnnounce.js';
import { makeSyncSelection } from '../../../basis/src/v2/syncSelection.js';
import { createContactDmStore } from '../../../basis/src/v2/contactDmStore.js';
import { createAttachmentBlobStoreRN } from './attachmentBlobStoreRN.js';
import { sealedBlobStore } from '../../../basis/src/v2/attachmentBlobStore.js';
import { buildHouseholdDataSource } from '../../../basis/src/household/persist.js';
// Calendar cross-peer fan-out — wrap the bundle callSkill so a successful calendar
// op fans its invite/RSVP envelopes out over the peer transport (web parity).
import { withCalendarOutbound } from '../../../basis/src/core/handlers/calendarOutbound.js';
import { createActState, wrapCallSkillWithActState } from '../../../basis/src/v2/actState.js';
import { sealBoardWrites, boardPostOpener } from '../../../basis/src/v2/sealedBoardCall.js';
// OBJ-2 membership — shared joiner-side peer-redeem sender (correlated by the bundle's pending-map).
import { makeSendGroupRedeemRequest, relayMayCome, lateRedeemSender } from '../../../basis/src/core/handlers/groupRedeem.js';
// personas#2 — post-join "share to this circle" sender (member → admin roster-property push).
import { createDisclosureShareMemo, shareDisclosureToCircle } from '../../../basis/src/core/handlers/personaPropsUpdate.js';
import { sendA2ATask } from '@onderling/core';
// The Nearby SURFACE — one control over every discovering transport, and one merged peer list. App code
// must go through these rather than reaching into `bundle.mdns` (`CLAUDE.md`): reaching for a transport is
// the signal the surface is missing an affordance, and the Nearby screen doing exactly that is why it was
// mDNS-only and blind to BLE.
import { createMeshSurface } from '@onderling/core';
import { createNearbyRoomBinding } from '../../../basis/src/v2/nearbyRoomBinding.js';
import { createNearbyRoomKey } from '../../../basis/src/v2/nearbyRoomKey.js';
import { createNearbyIdentity } from '../../../basis/src/v2/nearbyIdentity.js';
import { acceptMessageRequest } from '../../../basis/src/v2/messageRequestAccept.js';
import { readNearbyRadio } from './nearbyAllowsStore.js';
import { PeerGraph } from '@onderling/core';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createLocalStoragePeerBackend } from '../../../basis/src/web/localStoragePeerBackend.js';
import { sealedKeyValue } from '../../../basis/src/v2/localStoreSeal.js';
import { phoneConnectionPointsIo } from './connectionPointsRN.js';
import { resolveRelayUrl, asyncStorageRelayIo } from '../../../basis/src/v2/relayPref.js';
import { relayRefusalSince } from '../../../basis/src/v2/relayCodes.js';   // why a relay refused this device (its tester code)
import { registerCircleAddressesOnRelays } from '../../../basis/src/v2/circleAddressRegistration.js';
import { makeCircleReachable } from '../../../basis/src/v2/householdRosterPairing.js';
import { pullCircleLanes } from '../../../basis/src/v2/circleLanes.js';
import { createConnectionPoints, bootRelayUrl, bootRelayUrls, recordJoinedCirclePoints, recordMadeCirclePoints, circleRelayUrls } from '../../../basis/src/v2/connectionPoints.js';
// SILENT out-of-circle delivery — the per-user "shared with me" store (TIERED: AsyncStorage canonical + pod
// mirror) and THIS device's network-derived sealing OPENER. Both are shared-src logic (web≡mobile): the store
// factory mirrors web's tiered wiring in circleApp.js; the opener bridge injects the pod-client sealing adapter
// into the ENCAPSULATED identity secret (only the closure escapes).
import { makeSharedWithMeStoreRN, makeAvailabilityStoreRN, makeCirclePolicyStoreRN, makeMemberOverrideStoreRN } from './circleStoresRN.js';
import { openerForIdentity } from '../../../basis/src/v2/sharedCopyOpener.js';
import { primeCircleSecurity, announceCircleAddresses, presenceCircleIds } from '../../../basis/src/v2/circleSecurityPriming.js';
import { createPresenceRounds } from '../../../basis/src/v2/presenceRounds.js';

// The relay URL to connect with: the in-app setting (Settings → Mij) wins over the build-time env var,
// so the no-server cross-device relay is configurable without a rebuild. Async (AsyncStorage) — boot +
// the /peer-connect reconnect both read it fresh. Empty setting ⇒ env fallback. web≡mobile (relayPref.js).
export async function resolveMobileRelayUrl() {
  try { return resolveRelayUrl(await asyncStorageRelayIo(AsyncStorage).load(), process.env.EXPO_PUBLIC_CIRCLE_RELAY_URL); }
  catch { return process.env.EXPO_PUBLIC_CIRCLE_RELAY_URL || null; }
}

/**
 * The relay to connect with at BOOT — the setting if there is one, else a connection point we already
 * hold (2026-07-30).
 *
 * Without this a device was only on a circle's relay *while joining it*: the join dials the endpoint the
 * invite names and does not persist it, so after a restart the device was on no relay, registered its
 * per-circle addresses nowhere, and could not be reached in that circle at all. The point was recorded the
 * whole time; nothing reconnected to it. `bootRelayUrl` holds the ordering (an explicit choice always
 * wins) — see its header for why a suggested point and a pod are both excluded.
 */
export async function resolveBootRelayUrl() {
  return (await resolveBootRelayUrls())[0] ?? null;
}

/**
 * EVERY relay to be on at boot (2026-09-08): the primary first, then each relay a circle recorded.
 * @returns {Promise<string[]>}
 */
export async function resolveBootRelayUrls() {
  const stored = await resolveMobileRelayUrl();
  try {
    const points = await loadConnectionPoints();
    return bootRelayUrls({ stored, list: points.list() });
  } catch {
    return stored ? [stored] : [];      // no points store ⇒ exactly the previous behaviour
  }
}

/** A read-only view of the persisted connection points (the launcher owns the writing store). */
async function loadConnectionPoints() {
  const io = phoneConnectionPointsIo(AsyncStorage);
  return createConnectionPoints({ initial: await io.load(), save: () => {} });
}
import { discoverA2A } from '@onderling/core';

// `createRealHouseholdAgent` is loaded LAZILY (dynamic import below)
// so importing agentBundle.js doesn't transitively pull in
// `@onderling/oidc-session` and the rest of the realAgent chain.  This
// lets vitest exercise the stub-mode test seam (opts.skillStub) plus
// composeManifests / buildNavModels even when the real-boot chain
// isn't installed (e.g. basis-mobile's `npm install` doesn't
// declare @onderling/oidc-session yet, but the symlinked-vitest mode
// would).  Metro on Android still eagerly resolves the chain because
// Hermes loads the module top-to-bottom.
//
// VaultAsyncStorage from @onderling/react-native is pure JS, accepts an
// injected asyncStorage instance so vitest works without an RN runtime.
import { VaultAsyncStorage } from '@onderling/react-native/identity/VaultAsyncStorage';
import { RootKeyStoreVault } from '@onderling/vault';
import { makeSecureStoreRootKeyStore } from './secureStoreRootKeyStore.js';
import { makeDeviceLockPresence } from './deviceLockPresence.js';
import { pushInThisBuild } from '../v2/nativePush.js';

async function loadCreateRealHouseholdAgent() {
  const mod = await import('../../../basis/src/core/agent/realAgent.js');
  return mod.createRealHouseholdAgent;
}

// MdnsTransport is dynamic-imported so vitest's node env (which can't
// resolve `react-native`) doesn't need a top-level mock.  On Hermes the
// native module guard inside MdnsTransport.isAvailable() short-circuits
// to false when MdnsModule isn't compiled in (e.g. iOS, Expo Go) — so
// failure is silent and the "Nearby" UI row simply doesn't render.
import { DISCOVERABILITY } from '@onderling/core';
import { DEFAULT_PERSONA } from '../../../basis/src/v2/contactPersona.js';

async function loadMdnsTransport() {   // (batch 7) unused — kept one release for the pinboard-mobile mirror; builder owns construction now
  try {
    const mod = await import('../../../../packages/react-native/src/transport/MdnsTransport.js');
    return mod.MdnsTransport;
  } catch {
    return null;
  }
}

/**
 * Boot the agent bundle.  See module-doc for the three boot modes.
 *
 * @param {object}  [opts]
 * @param {object}  [opts.householdManifest]   merge an extra manifest into the catalogue
 * @param {object}  [opts.chatVault]           secure-agent chat-side vault (e.g. VaultMemory in tests, VaultAsyncStorage on RN)
 * @param {object}  [opts.hostVault]           host-side vault (defaults inside factory to makeBrowserVault)
 * @param {object}  [opts.asyncStorage]        when provided AND chatVault/hostVault are NOT, synthesises two VaultAsyncStorage instances (basis.chat-id: + basis.host-id: prefixes). RN runtime path; vitest can pass a mock AsyncStorage to exercise it.
 * @param {object}  [opts.registryBackend]      the registry's persistent local StorageBackend
 * @param {function}[opts.provisionRegistryMedium] `(strategy) => medium|null` — the registry's sealed pod mirror
 * @param {function}[opts.onRegistryKeyMismatch] the pod's registry is sealed under a different key (the carrier held)
 * @param {function}[opts.provisionSettingsMedium] `(strategy) => medium|null` — the pod-backed self-sealed settings inner realAgent attaches to the parameter register on sign-in (RN parity with web circleApp)
 * @param {function}[opts.provisionHistoryMirror] `(strategy) => source|null` — the history mirror's sealed pod backend (realAgent gates on the history.mirror switch; RN parity with web circleApp)
 * @param {object}  [opts.secureAgentOpts]     forwarded to createRealHouseholdAgent → createSecureAgent
 * @param {function}[opts.publishEvent]        forwarded; defaults to no-op
 * @param {object}  [opts.nknLib]              optional runtime nkn-sdk module; if present, connectPeerTransport is wired
 * @param {function}[opts.onPeerMessage]       NKN inbound callback (only meaningful when nknLib provided)
 * @param {function}[opts.buildPeerWiring] Bundle H: factory `({agent, callSkill}) => {onPeerMessage}`. Called after agent is created but before connect. Lets the caller build router/trigger that depend on the live agent without a chicken-and-egg with the returned bundle. Takes precedence over the explicit `opts.onPeerMessage` + `opts.requestCatchUp` when present.
 * @param {function}[opts.skillStub]           test-only — bypass the real factory entirely
 *
 * @returns {Promise<{
 *   catalogue: object,
 *   callSkill: (appOrigin: string, opId: string, args?: object) => Promise<object>,
 *   agent: object | null,
 *   transport: { kind: 'none' | 'nkn' | 'stub', connected?: boolean } ,
 *   attachPeerWiring: (wiring: { onPeerMessage?: function }) => void,
 *   dispose: () => Promise<void>,
 * }>}
 */
export async function bootAgentBundle(opts = {}) {
  let catalogue             = composeManifests({ householdManifest: opts.householdManifest });
  // Extension mappings (feedback-extension mobile parity) — OPT-IN via opts.mappingsStore so node-vitest
  // boots (no store passed) skip the AsyncStorage path. Best-effort: verify each against the base catalogue
  // (sandbox-by-construction; unknown-op mappings refused), then re-merge the accepted ones. Never blocks boot.
  if (opts.mappingsStore) {
    try {
      const { sources } = await loadVerifyMappings({
        store: opts.mappingsStore, deviceId: opts.mappingsDeviceId || 'mobile', catalogue,
      });
      if (sources.length) {
        catalogue = composeManifests({ householdManifest: opts.householdManifest, extraSources: sources });
      }
    } catch { /* extensions never block boot */ }
  }
  // Same source-of-truth as the catalogue — used by renderReply opts so
  // list bubbles get per-row inline-keyboard buttons (see
  // docs/manifest-pipeline.md + test/chatRender.test.js).
  const manifestsByOrigin = buildManifestsByOrigin({ householdManifest: opts.householdManifest });

  // Mode 1 — test stub.  No real factory boot; callSkill delegates
  // to the injected stub.  Used by vitest tests that don't want to
  // pay the createRealHouseholdAgent cost (which provisions a vault,
  // signs WebID claims, etc.).
  if (typeof opts.skillStub === 'function') {
    const callSkill = async (appOrigin, opId, args) =>
      opts.skillStub(opId, args ?? {}, { appOrigin });
    return {
      catalogue,
      manifestsByOrigin,
      callSkill,
      agent:     null,
      transport: { kind: 'stub' },
      attachPeerWiring: () => {},   // no transport in stub mode
      dispose:   async () => {},
    };
  }

  // Mode 2 + 3 — real boot.  Factory throws on Hermes if no chatVault
  // is provided (it tries makeBrowserVault → localStorage).  Surface
  // the error in a useful shape rather than letting it crash the bundle.
  //
  // if the caller passed `opts.asyncStorage` but no explicit
  // vaults, synthesise VaultAsyncStorage instances under the same
  // prefix convention the web factory uses ('basis.chat-id:' /
  // 'basis.host-id:').  This is the canonical RN-runtime path; vitest
  // tests use it with a mock AsyncStorage.
  const chatVault = opts.chatVault
    ?? (opts.asyncStorage
      ? new VaultAsyncStorage({ prefix: storageName('vaultChatId'), asyncStorage: opts.asyncStorage })
      : undefined);
  const hostVault = opts.hostVault
    ?? (opts.asyncStorage
      ? new VaultAsyncStorage({ prefix: storageName('vaultHostId'), asyncStorage: opts.asyncStorage })
      : undefined);
  // The OWNER ROOT — and it was missing (2026-07-30). Two vaults were synthesised here and this third one
  // was not, so `realAgent` fell back to its `makeBrowserVault('basis.owner-root:')`, which on React Native
  // finds no `localStorage` and quietly returns a **VaultMemory**. A new owner root was therefore minted on
  // every launch, and two things followed:
  //
  //   • every per-circle address is derived from that root, so they ALL changed on every app start. A
  //     member's address on the roster stopped matching the address their device registers, and nobody
  //     could reach them in a circle after a restart. Found running the first message round-trip on
  //     hardware — the peer sent to the recorded address and it answered from nowhere.
  //   • the 24-word recovery phrase shown during onboarding derives from the same root, so it was
  //     regenerated each launch. The screen says "without these words you can't get back to your things";
  //     they would not have got anyone back to anything.
  const ownerRootVault = opts.ownerRootVault
    ?? (opts.asyncStorage
      ? new VaultAsyncStorage({ prefix: storageName('vaultOwnerRoot'), asyncStorage: opts.asyncStorage })
      : undefined);

  // Custody cutover: the root SEED lives behind the device keystore (expo-secure-store, passed in
  // from App bootstrap like asyncStorage is). The AsyncStorage vault above survives as the LEGACY
  // migration source (pre-cutover installs stored the cleartext phrase there) and as the fallback
  // door when no keystore module is provided (tests, Expo Go without the native module).
  const rootKeyStore = opts.rootKeyStore
    ?? (opts.secureStore ? makeSecureStoreRootKeyStore(opts.secureStore, {
      // the phone's screen lock before the words are shown (expo-local-authentication, passed in like secureStore)
      confirmPresence: makeDeviceLockPresence(opts.localAuth, { promptMessage: () => (typeof opts.t === 'function' ? opts.t('circle.mydata.mnemonic_lock_prompt') : 'circle.mydata.mnemonic_lock_prompt') }),
    })
      : ownerRootVault ? new RootKeyStoreVault({ vault: ownerRootVault })
        : undefined);

  // when asyncStorage is provided, also seed the pinboard
  // per-agent cache adapter so pinboard's web-style boot survives app
  // reloads on Hermes.  createRealHouseholdAgent threads `opts.
  // pinboardPersistDb` into createBrowserPinboardAgent (which delegates
  // to apps/pinboard/src/lib/persistPicker.js → AsyncStoragePersist).
  const pinboardPersistDb = opts.pinboardPersistDb
    ?? (opts.asyncStorage
      ? { dbName: storageName('pinboard'), asyncStorage: opts.asyncStorage }
      : undefined);

  // Parallel synthesis for tasks-v0 — without this, the tasks
  // CachingDataSource is in-memory only and every cold boot loses any
  // user-added tasks + re-runs the 4-seed dance (the data-loss bug
  // behind the `basis.firstBootSeeded.v1` flag in App.js).
  // createRealHouseholdAgent threads `opts.tasksPersistDb` into
  // createBrowserMultiCircleTasksAgent → buildBundle → tasks-v0's own
  // persistPicker (mirrors pinboard's three-adapter shape).
  const tasksPersistDb = opts.tasksPersistDb
    ?? (opts.asyncStorage
      ? { dbName: storageName('tasks'), asyncStorage: opts.asyncStorage }
      : undefined);

  // OBJ-2 S1e (mobile) — persist the household store across reloads, same shape
  // as tasks/pinboard. createRealHouseholdAgent threads `householdPersistDb` into
  // new HouseholdStore({ dataSource }) → buildHouseholdDataSource → AsyncStoragePersist.
  const householdPersistDb = opts.householdPersistDb
    ?? (opts.asyncStorage
      ? { dbName: storageName('household'), asyncStorage: opts.asyncStorage }
      : undefined);
  // #36 — persist the parameter register's settings (retention etc.) across app opens (AsyncStorage), parity
  // with web circleApp's `settingsPersistDb`.
  const settingsPersistDb = opts.settingsPersistDb
    ?? (opts.asyncStorage ? { dbName: storageName('settings'), asyncStorage: opts.asyncStorage } : undefined);

  let agent;
  try {
    const createRealHouseholdAgent = await loadCreateRealHouseholdAgent();
    bootMark('agent.module');
    agent = await createRealHouseholdAgent({
      // the start's stage 2 hands the JS thread back at the boot's phase edges (App.js passes startLine.js yieldToUi)
      yieldToUi: opts.yieldToUi,
      // the contacts' peer graph, for the router's per-transport addresses: built below, after the agent (it is sealed
      // with the agent's content key), so handed as a getter; until it exists the agent reads no graph
      peerGraph: () => peerGraph,
      // the shell's translator (App.js hands it): the agent's own lines follow the person's language
      t: opts.t,
      // the person's one availability record (read here; the launcher's store writes it): away matches no offering
      availability: () => makeAvailabilityStoreRN(AsyncStorage).get(),
      // the person's NKN choices, sealed at rest: every persona's NKN client runs only while the reader says on
      nknChoices: sealedNknChoiceStore(AsyncStorage),
      // a circle's appointments are that circle's store's items (read and written with its id); no circle → my own calendar
      ...PERSON_NODE_STORE_OPTS,
      // …which is my OWN store (the own-devices scope): sealed, in AsyncStorage, back after a restart
      ownStore: lazyOwnStore(opts.asyncStorage ? { dbName: storageName('ownDevices'), asyncStorage: opts.asyncStorage } : null),
      chatVault,
      hostVault,
      ownerRootVault,
      // Every other vault realAgent makes for itself (the in-process agents' identities, history keys, trust
      // registries, agent tokens): on the phone there is no localStorage, so without this each became a MEMORY
      // vault and the four in-process agents minted a new key on every start. One AsyncStorage vault per prefix.
      vaultFor: opts.asyncStorage ? (prefix) => new VaultAsyncStorage({ prefix, asyncStorage: opts.asyncStorage }) : undefined,
      rootKeyStore,
      pinboardPersistDb,
      tasksPersistDb,
      householdPersistDb,
      settingsPersistDb,
      // Held messages + the dead-address verdict survive a launch (AsyncStorage, like the settings cache).
      outboxPersistDb: opts.asyncStorage ? { dbName: storageName('outbox'), asyncStorage: opts.asyncStorage } : undefined,
      // Push subscriptions: their own device-local store (never the pod, never a sibling).
      pinboardPushPersistDb: opts.asyncStorage ? { dbName: storageName('pushDevice'), asyncStorage: opts.asyncStorage } : undefined,
      pinboardControlAgent: opts.pinboardControlAgent,   // S4 — multi-member sealing router (redeem/leave)
      // Connectivity Phase 3 — LIVE shared-pod key-custody seams (member-side, keyed by circleId), RN
      // parity with web circleApp. A shared/hybrid circle WITH a pod + group key seals→writes the pod +
      // fans a ref (pod-signal), and catch-up range-queries→opens it; a no-pod circle keeps fan-out-full /
      // local-mirror reads. App.js passes circlePods' lazy wrappers; absent → the pre-Phase-3 behaviour.
      pinboardCircleDataMove: opts.pinboardCircleDataMove,
      pinboardPodWrite:       opts.pinboardPodWrite,
      // Cache-mode mirroring (RN parity with web circleApp): provision a pod-backed circle's store MEDIUM
      // (a cache-mode PseudoPod sealing→write-throughing to the pod). App.js passes circlePods'
      // `provisionCircleMedium`; absent → no cache media → shared local backing, unchanged.
      provisionCircleMedium: opts.provisionCircleMedium,
      // Settings pod-sync inner (RN parity): realAgent attaches this self-sealed pod medium to the parameter
      // register's settings store on sign-in. App.js passes circlePods' fetch/root; absent → local-only.
      provisionSettingsMedium: opts.provisionSettingsMedium,
      // The registry carrier (web parity): persistent local backend + sealed pod mirror.
      registryBackend:         opts.registryBackend,
      provisionRegistryMedium: opts.provisionRegistryMedium,
      onRegistryKeyMismatch:   opts.onRegistryKeyMismatch,
      // The personal history mirror's pod backend (RN parity): realAgent gates on the history.mirror
      // switch (off by default) and seals with the same seal-to-self strategy. Absent → no mirror.
      provisionHistoryMirror: opts.provisionHistoryMirror,
      // #44 — the restore choices (web parity): the coarse mismatch dialog + the per-param
      // merge list ride the same two realAgent seams; the App shell paints them with Alerts.
      onSettingsKeyMismatch: opts.onSettingsKeyMismatch,
      onSettingsConflicts: opts.onSettingsConflicts,
      // The membership rider: the device log (the shells' EventLog) — membership statements ride its lane.
      deviceLog: opts.deviceLog,
      deviceLogIo: opts.deviceLogIo,   // hydrated inside the agent, once the content key exists
      enrolDeviceName: opts.enrolDeviceName,   // the model, as this device's label at enrol
      // The A2A surface (web parity): these manifests' ops become kernel skills a granted agent can
      // invoke, each gated by a CapabilityToken naming exactly that op. The list is the SHARED one the
      // connection menu paints from, so what this shell offers is what it exposes — and matches web.
      a2aManifests: connectionManifests({ householdManifest: opts.householdManifest }),
      secureAgentOpts:  opts.secureAgentOpts,
      // The per-user address-fallback setting, read LIVE (batch 4) — forwarded as-is (function or
      // bool); realAgent threads it into both halves of the choice (the fan's address pick and
      // reliableSend's `requireAliasCapable`). Absent → the pre-existing default (on), unchanged.
      allowAddressFallback: opts.allowAddressFallback,
      // The circle → relays map (2026-09-08, web parity): a circle-scoped send rides the relays the circle
      // recorded, nothing else. Sends are synchronous readers, the store is AsyncStorage-backed, so this
      // reads the snapshot refreshed at boot and at every presence registration (which a join triggers).
      circlePointsFor: (cid) => circlePointsSnapshot(cid),
      onCircleMade: (made) => recordMadeCircle(made),
      // …and the peer → kringen half of the same map, so a DM reaches someone on a relay of a kring we
      // share rather than only on mine. App.js owns the index (the membrane enforces with it).
      circlesForPeer: opts.circlesForPeer,
      // Where a scanned add-a-device offer waits out the ceremony reload (web parity): a recovery-file
      // import stashes the bootstrap it builds here, where the boot-time consume reads.
      enrollOfferStorage: AsyncStorage,
      publishEvent:     opts.publishEvent,
      // recovery — resolve a circle's pod version store for the
      // listDataVersions/restoreDataVersion skills (RN twin of web's
      // circleVersioning; see src/core/circleVersioning.js).
      versionStoreFor:  getCircleVersionStore,
      // Perf — skip the demo seed on warm boot.  Without persistence
      // on the tasks-v0 itemStore, realAgent's listOpen probe always
      // returns empty and re-runs 4 addTask + setMyHandle +
      // setMyDisplayName round-trips (~2.5s of the cold-boot wall
      // clock).  Forward seedTasks / seedPinboardProfile / seedPinboardPosts
      // from the host so it can flip them based on its own first-boot
      // flag.  Default left undefined (truthy) so the first boot still
      // seeds.
      // Opt-in demo scaffolding (seeded demo members/tasks/posts). OFF by
      // default so a real circle shows only real members; forwarded here so
      // the demo deploy + fixtures can enable it via the bundle.
      seedDemoData:     opts.seedDemoData,
      seedTasks:        opts.seedTasks,
      seedPinboardProfile: opts.seedPinboardProfile,
      seedPinboardPosts:   opts.seedPinboardPosts,
      getActiveCircleId: getActiveCircle,   // per-circle store scoping — the active circle scopes chat ops
      // a person's write in a circle asks that circle's capability set at the outer waist (L1042): the phone hands in
      // only its stores (the same AsyncStorage keys the launcher's stores read); the decision is the agent's
      circleCapabilityInputs: (() => {
        let stores = null;
        const open = () => (stores ??= { policy: makeCirclePolicyStoreRN(AsyncStorage), override: makeMemberOverrideStoreRN(AsyncStorage) });
        return async (circleId) => ({
          policy: (await open().policy.get(circleId).catch(() => null)) ?? {},
          override: (await open().override.get(circleId).catch(() => null)) ?? {},
        });
      })(),
      // L3 — household routes through the uniform wired path (dissolved cores over the per-circle
      // CircleItemStore) by default; the legacy registry is retired. No flag: it's unconditional now.
    });
    bootMark('agent.created');
  } catch (err) {
    // Wrap with a localised-error-friendly shape so the RN UI can
    // surface it via `t('boot.boot_failed', { message: err.message })`.
    throw Object.assign(new Error(`agent-wiring-failed: ${err.message}`), {
      cause: err,
      code:  'AGENT_WIRING_FAILED',
    });
  }

  // SILENT out-of-circle delivery — the per-user "shared with me" inbox (received sealed copies).
  //   • STORE (TIERED): AsyncStorage-canonical + pod-mirror (`makeSharedWithMeStoreRN`, the SAME tiered
  //     wiring web uses in circleApp.js). The receive handler (ChatScreen buildPeerWiring, subtype
  //     `shared-copy`) persists inbound copies here; the launcher's SharedWithMeScreen lists + opens them.
  //     `opts.getSharedWithMePodWriter` is the writer thunk (App.js's `getCirclePodWriter`): null while
  //     unsigned → local-only; a live writer once the Solid session restores → copies SYNC across devices.
  //   • OPENER: built ONCE from the chat agent's identity (`agent.sa.agent.identity` — the same one the peer
  //     address, hence the recipient network key, derives from) via the shared `openerForIdentity` bridge.
  //     The network secret stays ENCAPSULATED in the identity; only the opener closure escapes. Null when no
  //     identity → the view degrades to a deny-safe no-op on tap.
  const sharedWithMeStore = makeSharedWithMeStoreRN(AsyncStorage, {
    getPodWriter: typeof opts.getSharedWithMePodWriter === 'function' ? opts.getSharedWithMePodWriter : undefined,
  });
  const sharedWithMeOpener = openerForIdentity(agent?.sa?.agent?.identity ?? null);

  // Cross-peer transport. Bundle G2 (2026-05-27): NKN is the
  // primary public layer.  Mobile loads nkn-sdk as a runtime peer-dep
  // (web uses `window.nkn` from CDN); we import it here + pass to
  // realAgent's connectPeerTransport which REQUIRES nknLib explicitly
  // (the substrate NknTransport could dynamic-import on its own, but
  // realAgent's gate throws first if nknLib is undefined).  Fire-and-
  // forget so boot stays fast — nkn-sdk's seed-node handshake can take
  // 5-90s.  Web does the same (main.js:1325 — connectPeerImpl().then).
  //
  // peer-router + catch-up trigger. `buildPeerWiring`
  // is called now (agent ready, callSkill present) so the caller can
  // produce both pieces without waiting for the bundle return.
  // Peer-wiring is held in a MUTABLE slot so the caller can attach it
  // AFTER boot (M1, 2026-05-29).  Lifting the bundle boot to App.js
  // means ChatScreen — which owns the thread state the router closes
  // over — can no longer pass `buildPeerWiring` at boot time; it
  // attaches via `bundle.attachPeerWiring(...)` once it has mounted.
  // The connectPeerTransport handshake takes seconds, so a same-tick
  // mount attach lands well before any inbound message or the 1.5s
  // catch-up fires.  `buildPeerWiring`/`opts.onPeerMessage` are still
  // honoured for the boot-time path (tests, single-screen callers).
  const peerWiringRef = { onPeerMessage: undefined };
  // Captured at connect so `reconnectPeer` (in-app relay setting change) can re-invoke connectPeerTransport
  // with the fresh relay URL + the same nkn/rtc libs — a LIVE reconnect, no app reload. Mirrors web.
  let _connNknLib = null; let _connRtcLib = null;
  // The relay this device is actually on. The connection-points store describes points; this is the
  // socket fact behind `setActive`, and the join path reads it to decide whether an invite's endpoint
  // still needs dialling (J-CP1).
  let _activeRelayUrl = null;
  let _pointsList = [];          // the connection points as last loaded — see `circlePointsFor`
  const circlePointsSnapshot = (cid) => circleRelayUrls(_pointsList, cid);
  // A circle MADE here is recorded on the relay it rides, as a joined one is from its invite (web parity): through a
  // SAVING store, and the send-time snapshot is refreshed at once, so the founder's first send is scoped right.
  const recordMadeCircle = async ({ circleId }) => {
    const pointsIo = phoneConnectionPointsIo(AsyncStorage);
    const store = createConnectionPoints({ initial: await pointsIo.load(), save: pointsIo.save });
    const r = recordMadeCirclePoints({ store, circleId, saved: await asyncStorageRelayIo(AsyncStorage).load(), arg: process.env.EXPO_PUBLIC_CIRCLE_RELAY_URL ?? null });
    _pointsList = store.list();
    return r;
  };
  if (typeof opts.buildPeerWiring === 'function') {
    try {
      const w = opts.buildPeerWiring({ agent, callSkill: agent.callSkill });
      peerWiringRef.onPeerMessage  = w?.onPeerMessage;
    } catch (err) {
      console.warn('[cc/boot] buildPeerWiring threw', err?.message ?? err);
    }
  }
  peerWiringRef.onPeerMessage  ??= opts.onPeerMessage;

  const attachPeerWiring = ({ onPeerMessage } = {}) => {
    if (typeof onPeerMessage === 'function') peerWiringRef.onPeerMessage = onPeerMessage;
  };

  // 5.9c — best-effort local mDNS discovery for the "Nearby" row on the
  // circle launcher.  Mirrors pinboard-mobile/agentBundle.js's wiring (look
  // for the `MdnsTransport.isAvailable()` block).  Fire-and-forget so
  // boot stays fast; if the native module is missing (vitest, iOS, Expo
  // Go) or the start times out (Wi-Fi off), `bundle.mdns` simply stays
  // unset and the UI row hides itself.
  let mdns = null;

  // The mesh SURFACE — built BEFORE the transport exists, deliberately, so the UI holds one stable object
  // from boot; the builder below fills it in when mDNS lands (or never, on iOS / Expo Go / Wi-Fi off), which
  // settles anything a screen asked meanwhile and seeds the peer list. One surface, the same one the
  // builder returns — not a second pair over a second thunk (that duplicate is how "unavailable" stuck).
  const meshSurface = createMeshSurface({
    onDegraded: (r) => console.warn(
      `[cc/boot] discoverability: asked for '${r.requested}', actually '${r.effective}'`,
    ),
  });
  const { discoverability, nearbyPeers } = meshSurface;
  // The Nearby room's wire binding (nearbyRoomBinding.js): outbound over the agent's peer send to the
  // room's current peers, inbound through the shell's peer router (`...nearbyRoom.handlers`). Lazy on the
  // agent, like everything else here built before the agent lands.
  // who this device enters the room as — the Nearby screen hands the getter in (`setNearbyRoomSelf`); none yet: no face (never the general persona by default)
  const nearbyRoomSelfRef = { current: () => null };
  // what the room is told about me, and what an ask in it is weighed against (nearbyIdentity.js) — one per bundle
  const nearbyIdentity = createNearbyIdentity({
    // the call's context (a self it is made as, the selves a block reads for) is passed on, never dropped
    callSkill: (app, op, args, ctx) => (ctx === undefined ? agent.callSkill?.(app, op, args) : agent.callSkill?.(app, op, args, ctx)),
    roomSelf: () => nearbyRoomSelfRef.current(),   // set by the Nearby screen (it holds the switcher's set)
    // the room self's own chat key signs the card it shares (the key that card names)
    signAs: (selfId, roomKey, card) => agent?.nearbyRoomOwnerSign?.(selfId, roomKey, card) ?? null,
    // a card shared in the room is decided at the contact channel's door, as a first turn carrying it is (the channel is
    // built further down; a card only arrives once the room is open)
    door: (m) => contactChannel.cardAtDoor(m),
    // Accept on the room screen is the message request's own accept (the one every Contacten row uses)
    acceptRequest: (from, persona) => acceptMessageRequest({ callSkill: (app, op, args) => agent.callSkill?.(app, op, args), channel: contactChannel, from, ...(persona ? { persona } : {}) }),
  });
  // The room KEY (nearbyRoomKey.js): the one key this device speaks on the LAN while in the room, a fresh one per
  // entry, owned by the room self; the mesh surface carries it to the LAN transport, never a relay.
  const nearbyRoomKey = createNearbyRoomKey({
    roomSelf: () => nearbyRoomSelfRef.current(),
    identityFor: (selfId, namespace) => agent.nearbyRoomIdentityFor(selfId, namespace),
    ownerOf: (selfId) => agent?.nearbyRoomOwnerOf?.(selfId) ?? null,
    registerSelfIdentity: (address, identity, o) => agent?.sa?.registerSelfIdentity?.(address, identity, o) === true,
    forgetSelfIdentity: (address) => agent?.sa?.forgetSelfIdentity?.(address),
    setLanIdentity: (identity, o) => meshSurface.setLanIdentity(identity, o),
    listPeers: () => nearbyPeers.list(),
    subscribeToPeers: (fn) => nearbyPeers.subscribe(fn),
    onError: (err, phase) => console.warn(`[nearby] room key ${phase}:`, err?.message ?? err),
  });
  // Known people on the LAN (own devices, contacts) find each other by a WHISPER inside the bound channel: the agent
  // says what this device shares with whom; the surface hands it to the LAN transport.
  meshSurface.setLanWhisper((o) => agent?.lanWhisperSecrets?.(o) ?? []);   // in a room: only the room self's secrets
  const nearbyRoom = createNearbyRoomBinding({
    sendPeerMessage: (addr, payload, opts) => agent.sendPeerMessage(addr, payload, opts),
    listPeers: () => nearbyPeers.list(),
    subscribeToPeers: (fn) => nearbyPeers.subscribe(fn),   // a newcomer is told the room as it stands
    myAddress: () => nearbyRoomKey.address(),   // the room key; null = not in the room, nothing is sent
    // what this device keeps of a room conversation (the person's setting), filed under the current visit
    keep: {
      line: (x) => agent?.nearbyKeeper?.(() => nearbyRoomKey.visitId())?.line(x),
      card: (x) => agent?.nearbyKeeper?.(() => nearbyRoomKey.visitId())?.card(x),
    },
    // What the room is told about me — the face and "share how to reach me" (my card) — and what happens to a card
    // that arrives (into the book), decided once (nearbyIdentity.js).
    myFace: () => nearbyIdentity.myFace(),
    myReachCard: (roomKey) => nearbyIdentity.myReachCard(roomKey),
    takeCard: (card, m) => nearbyIdentity.takeReachCard(card, m),
    acceptCard: (contactId) => nearbyIdentity.acceptReachCard(contactId),
    onError: (err, phase) => console.warn(`[nearby] ${phase}:`, err?.message ?? err),
  });

  (async () => {
    try {
      // Batch 7 — the shared BUILDER, mDNS-only, replaces the hand-rolled block that duplicated its
      // hostname derivation, availability guard, 6000 ms time-box and discoverability wiring (the
      // SURFACE rule). Adoptable now that the builder's BleTransport import is lazy (+ the metro
      // bleAbsent shim). `permissions: { ble: false }` — mDNS needs no prompt, and the hand-rolled
      // block never showed one; letting the builder ask for BLE/location here would be a regression.
      // The bundle's own discoverability/nearbyPeers surfaces (built pre-transport, lazy thunks over
      // `mdns` above) stay THE surfaces — they pick this instance up on assignment.
      if (opts.yieldToUi) await opts.yieldToUi();   // stage 3, the network, after the agent: the UI first
      const { buildMeshTransports } = await import('../../../../packages/react-native/src/buildMeshTransports.js');
      // The full chat AgentIdentity (with pubKey/sign/encrypt) lives
      // inside sa.agent.identity — same one the peer address is derived
      // from, so peers see one consistent identifier.
      const chatIdentity = agent?.sa?.agent?.identity;
      if (!chatIdentity?.pubKey) return;
      bootMark('mesh.start');
      const built = await buildMeshTransports({
        identity: chatIdentity,
        enable: { ble: false, relay: false },
        // Rest in BROWSE: see the room, announce nothing. The builder's default is PUBLISH and the native
        // start() announces, so without this the phone advertised `_onderling._tcp` with its pubKey at all
        // times — a presence beacon nobody asked for. Opening the Nearby screen raises to PUBLISH for as
        // long as it is open (nearbyDiscoverability.js); closing it drops back. The persisted radio
        // switch outranks all of it: off means OFF from the first boot moment, nothing browsed either.
        discoverability: readNearbyRadio() === 'off' ? DISCOVERABILITY.OFF : DISCOVERABILITY.BROWSE,
        hostnamePrefix: 'cc',
        permissions: { ble: false },
        surface: meshSurface,
      });
      bootMark('mesh.built');
      if (!built?.mdns) return;   // no radio / Wi-Fi off / native module absent — Nearby row hides
      const inst = built.mdns;
      mdns = inst;
      // T5.2d — inject the built mDNS into the unified secure-mesh router so
      // peers found on the local network are actually ROUTABLE (mdns > relay >
      // nkn), not merely listed in the Nearby row. `addSecureTransport`
      // security-wraps it (same SecurityLayer as the chat agent) + registers it
      // on the router; connect:false because we already time-boxed the
      // pre-connect above. Best-effort: a failure leaves the Nearby UI working
      // and the agent routing over nkn/relay.
      try {
        await agent.addSecureTransport?.('mdns', inst, { connect: false });
        console.log('[cc/boot] mDNS injected into router — local-network routing live');
      } catch (err) {
        console.warn('[cc/boot] mDNS router-inject failed (Nearby still works):', err?.message ?? err);
      }
    } catch (err) {
      console.warn('[cc/boot] mDNS init failed (best-effort):', err?.message ?? err);
    }
  })();

  // G13 — register this device's per-circle addresses on the connected relay, SCOPED to the
  // relay-diversity rule (docs/decisions.md): a circle's address goes only to relays that circle rides.
  // Fire-and-forget BY DESIGN (mirrors web's registerCirclePresence): registering is harmless before the
  // `preferCircleAddress` flip, the port replays aliases on reconnect of the same socket, `reconnectPeer`'s
  // NEW socket re-runs this, and the relay holds+drains messages per registration — boot never waits on it.
  // Circle ids come from the launcher after its load (the connect-time call may run before circles are
  // known); idempotent, so calling twice is free. The points store is read here as a read-only view — the
  // owning, saving instance stays in the connection-points screen.
  let _circleIdsForRegistration = [];
  //
  // Called with NO argument, this now asks the substrate which circles this device is in rather than
  // reusing whatever list the launcher screen last pushed in. That default was the bug (2026-07-30): the
  // only caller feeding fresh ids was `CircleLauncherScreen`'s circles-load effect, so a circle joined
  // from anywhere else -- a tapped invite link opens the join wizard over whatever screen you were on --
  // was absent from the cached list, its per-circle address was never registered, and the new member was
  // unreachable until the app was relaunched and the launcher happened to load. Asking the substrate makes
  // a bare `registerCirclePresence()` correct from any caller, which is what the post-join seam needs.
  const listMine = async () => { try { return await agent.callSkill?.('pinboard', 'listMyCircles', {}); } catch { return null; } };
  const registerPresenceRound = async (circleIds) => {   // primes security, then relay scoping; the circles covered, or null
    // Union with the cached list (a circle the substrate has not caught up on yet must not be DE-registered by a
    // refresh; registration is idempotent), and an explicit list as given — both through the one shared filter that
    // drops a circle the fold says was left or removed.
    const mine = await listMine();
    // a given list (the joined circle, a re-keyed set) comes BESIDE what the substrate and the cache hold, never instead
    // of it: as web and the box do (a list alone would leave the other circles out of this pass)
    const ids = presenceCircleIds(mine, mine?.circles, _circleIdsForRegistration, circleIds);
    _circleIdsForRegistration = ids;
    // Decisions 4 + 1 — the per-circle SIGNING identity AND the roster snapshot that authorizes senders,
    // for EVERY circle the substrate knows, before (and independently of) the relay scoping below.
    // One shared primer, called identically by web (`circleApp.js`); until 2026-08-02 the roster half was
    // fed only by screens, so a circle you had not OPENED accepted its traffic unchecked.
    try { await primeCircleSecurity({ agent, circleIds: ids }); }
    catch (err) { console.warn('[cc/boot] circle security priming failed:', err?.message ?? err); }
    try {
      // The relay this device is ACTUALLY on, not the one it was configured with (2026-07-30).
      //
      // These disagree in the case that matters most: joining a circle dials the endpoint the invite
      // names WITHOUT persisting it — deliberately, so joining does not silently rewrite a relay someone
      // chose. But registration read the stored preference, so a joiner ended up connected to the
      // circle's relay while registering its per-circle addresses against a different url — or none at
      // all. The relay then knew the device only by its pubKey, and every message addressed to its
      // per-circle address timed out. Found by walking the first message round-trip on hardware.
      const relayUrl = agent?.relay?.url ?? _activeRelayUrl ?? await resolveMobileRelayUrl();
      if (!relayUrl || !agent?.relay?.supportsAliases) return null;
      const points = await loadConnectionPoints();
      _pointsList = points.list();   // the send-time circle → relays snapshot (see `circlePointsFor`)
      const circlesForPoint = (url) => points.circlesFor(url);
      circlesForPoint.pointsFor = (cid) => points.pointsFor(cid);   // the reverse view the scoper duck-types
      // On EVERY relay this device is on (2026-09-08), each scoped to the circles that ride it — the
      // facade's per-relay port, never the transport itself.
      await registerCircleAddressesOnRelays({
        relays: agent.relays?.list?.() ?? [],
        circleIds: ids,
        circleAddressFor: (cid) => agent.circleAddressFor?.(cid) ?? null,
        circleAddressSignerFor: (cid) => agent.circleAddressSignerFor?.(cid) ?? null,
        alsoAddresses: agent.ownAddressBindings?.() ?? [],   // the person address beside the per-circle ones
        // each self on its own sockets: a persona's circle registers on the persona's, beside its own person address
        relaysOf: (cid) => agent.relaysFor?.(cid) ?? null,
        alsoAddressesOf: (cid) => agent.ownAddressBindingsFor?.(cid) ?? [],
        // …and where each circle moved from at the last re-key, on the same relays (a member away through it writes there)
        formerAddressesFor: (cid) => agent.formerCircleAddressesFor?.(cid) ?? [],
        circlesForPoint,
        // The relay this device connects to IS the deployment default — unmapped circles land here alone.
        defaultRelayUrl: relayUrl,
        onError: (err, cid) => console.warn(`[cc/boot] circle-address register failed (${cid}):`, err?.message ?? err),
      });
      return ids;   // NOW the announce (presenceRounds.js): the aliases are bound, so it is signed per-circle
    } catch (err) { console.warn('[cc/boot] circle-address registration failed:', err?.message ?? err); return null; }
  };
  const registerCirclePresence = createPresenceRounds({
    register: registerPresenceRound, announce: (ids) => announceCircleAddresses({ agent, circleIds: ids }),
  });

  let transport = { kind: 'none' };
  if (typeof agent.connectPeerTransport === 'function') {
    transport = { kind: 'nkn', connecting: true };
    (async () => {
      try {
        // Resolve nkn-sdk: caller-injected (tests) > runtime import.
        let nknLib = opts.nknLib;
        if (!nknLib) {
          // Perf #5 (2026-05-30): nkn-sdk tries to load a WebAssembly
          // module for hash/sig speedups; Hermes (RN's JS engine) has
          // no WebAssembly so nkn falls back to pure JS — works fine
          // but emits two scary-looking warnings on every boot.  Mute
          // just the WASM-prep + Aborted lines during the import +
          // initial connect, then restore the real warn.  Other warns
          // pass through untouched.
          const originalWarn = console.warn;
          const isWasmNoise = (msg) => typeof msg === 'string'
            && (msg.includes('asynchronously prepare wasm')
                || msg.startsWith('Aborted(ReferenceError: Property \'WebAssembly\''));
          console.warn = (...a) => { if (!isWasmNoise(a[0])) originalWarn(...a); };
          try {
            bootMark('nkn.import');
            const mod = await import('nkn-sdk');
            nknLib = mod.default ?? mod;
            bootMark('nkn.loaded');
          } catch (err) {
            console.warn = originalWarn;
            originalWarn('[cc/boot] nkn-sdk import failed:', err?.message ?? err);
            return;
          }
          // Restore the real warn after a short window so the connect's
          // own WASM-prep also gets filtered, then anything later (real
          // warnings) surfaces normally.
          setTimeout(() => { console.warn = originalWarn; }, 2000);
        }
        // T5.2d — best-effort WebRTC rendezvous. Needs a dev build with
        // react-native-webrtc; in Expo Go / a plain build the loader returns
        // null and rendezvous stays signalling-only (nkn/relay keep routing).
        // Loaded from the specific module (not the @onderling/react-native barrel)
        // so no unrelated native dep is pulled at boot.
        let rtcLib = null;
        try {
          const rtcMod = await import('../../../../packages/react-native/src/transport/rendezvousRtcLib.js');
          rtcLib = await rtcMod.loadRendezvousRtcLib?.();
        } catch { /* absent — non-fatal, rendezvous just stays off */ }
        // Stable wrapper reads the mutable slot at delivery time, so a
        // router attached after connect still receives messages.
        _connNknLib = nknLib; _connRtcLib = rtcLib;   // capture for reconnectPeer (live relay reconnect)
        const bootRelays = await resolveBootRelayUrls();
        _activeRelayUrl = bootRelays[0] ?? null;
        try { _pointsList = (await loadConnectionPoints()).list(); } catch { /* no store yet */ }
        bootMark('peer.connect');
        await agent.connectPeerTransport({
          nknLib,
          onPeerMessage: (addr, payload) => peerWiringRef.onPeerMessage?.(addr, payload),
          // T3a — relay alongside NKN (routed); the in-app setting wins over the env (no rebuild). unset → NKN-only.
          relayUrl: _activeRelayUrl,
          // …and every other relay my circles ride (2026-09-08), one socket each, beside the primary.
          extraRelayUrls: bootRelays.slice(1),
          // T5.2d — direct WebRTC upgrade over the nkn/relay signalling path.
          rendezvous: true,
          rtcLib,
        });
        console.log('[cc/boot] peer transport connected, address:', agent.peer?.address);
        bootMark('peer.connected');
        registerCirclePresence();   // G13 — fire-and-forget; never awaited (self-catching)
        // a re-key moved this person's circle addresses: register the new ones (the ceremony waits for it)
        agent.onCircleRootMoved?.(({ circleIds }) => registerCirclePresence(circleIds));
      } catch (err) {
        // Connect failures are non-fatal — local-only flows stay live.
        // Log so /me can be debugged when it shows "not connected".
        console.warn('[cc/boot] NKN connect failed:', err?.message ?? err);
      }
    })();
  }

  // (feedback-extension) — contact/bot exposed skills + the DM channel, LIVE
  // (web≡mobile, same shared modules). basis's secure-agent keeps NO core
  // PeerGraph (agent.peers is undefined / agent.sa.agent.peers null), so contacts
  // are APP-OWNED: one PeerGraph the skill registry + the Contacten roster
  // read, populated as bots are discovered/added. The agent stays the transport
  // (sendPeerMessage → core RoutingStrategy: mdns > rendezvous > relay > nkn). The
  // registry synthesises a contact-thread catalogue + a router (sendA2ATask for
  // a2a bots); the channel carries the conversation over sa.peer. Exposed on
  // the bundle for the Contacten screens + Detox.
  // Persist the roster so v2 Contacten survives a reload (AsyncStorage on RN);
  // the shared peer backend implements the PeerGraph storageBackend interface
  // (get/set/delete/list). Same pattern as pinboard-mobile's agentBundle.
  // …SEALED at rest (ledger L1083), through the same backend the web uses; built here, after the agent, so the key exists
  const peerGraph = new PeerGraph({
    storageBackend: createLocalStoragePeerBackend({ prefix: storageName('peerGraph'), storage: sealedKeyValue(AsyncStorage, { name: 'the peer graph', strict: true }) }),
  });
  const sendContactTask = async (peerUrl, skillId, args) => {
    const task = sendA2ATask(agent, peerUrl, skillId, args);
    const { parts } = await task.done();
    return { parts };
  };
  const contactSkills = createContactSkillRegistry({ peerGraph, sendTask: sendContactTask });
  contactSkills.start().catch(() => { /* discovery is best-effort — never blocks boot */ });
  // The durable DM home (web parity — the G18 fix's storage half was web-only until 2026-09-02, so a
  // received peer-wire FILE persisted into nothing here and the thread opened empty). Same shared
  // wrapper, same db name, AsyncStorage-backed; no storage seam → ephemeral, exactly as before.
  let _dmStorePromise = null;
  const getContactDmStore = () => {
    if (!_dmStorePromise) {
      _dmStorePromise = (async () => {
        try {
          let dataSource = null;
          if (opts.asyncStorage) {
            try { dataSource = await buildShellSealedDataSource({ dbName: storageName('contactDms'), asyncStorage: opts.asyncStorage, kind: 'messages' }); }   // sealed at rest, built once the key is there
            catch { dataSource = null; }
          }
          return createContactDmStore({ dataSource, localActor: 'me' });
        } catch { return null; }   // channel falls back to ephemeral
      })();
    }
    return _dmStorePromise;
  };
  // A received file's BYTES go to the FILESYSTEM (2026-09-03), never into the DM thread's
  // AsyncStorage snapshot. Per-key AsyncStorage would not help: one photo is still one oversized row.
  const contactAttachmentBlobs = sealedBlobStore(createAttachmentBlobStoreRN());   // sealed at rest, like the thread
  // THE PAIR ROSTER (L105, web parity): the roster a contact lacks, made automatically on the first exchange from
  // the circle mechanics. The redeem sender and the post-join step are composed further down — late-bound here.
  const pairSeams = { sendPeerRedeem: null, onJoined: null };
  /** A persona's release said on one circle — ONE composition for every door on this device: the pair roster founding
   *  a contact's circle, and the create wizard founding yours (web's `shareCircleRelease`). The memo is declared
   *  below and read at call time, long after boot. The picture reseal is the launcher's to compose and passes in. */
  const shareCircleRelease = (circleId, personaId, { resealMediaForCircle = null } = {}) => shareDisclosureToCircle({
    callSkill: (app, op, args) => agent.callSkill(app, op, args), emitMemberProps: (a) => agent.emitMemberProps?.(a),
    circleId, personaId, lastShared: disclosureShareMemo, resealMediaForCircle,
  });
  const pairRoster = createPairRoster({
    // who I am to a contact: its persona's webid when it is filed under one
    selfWebidOf: (personaId) => agent.personaWebid?.(personaId) ?? null,
    // a pair circle founded through the point: its invite waits for the creation to land here (as every shell composes it)
    createLanded: (cid) => agent.circleCreateLanded?.(cid) ?? true,
    // every self of this person (each persona's key): another of my selves on a pair roster is me, not a third
    ownAddresses: () => agent.ownAddresses?.() ?? [],
    selfWebid: agent.identity?.chat?.pubKey ?? agent.pubKey ?? agent.identity?.pubKey,
    callSkill: (app, op, args) => agent.callSkill(app, op, args),
    sendPeerRedeem: lateRedeemSender(() => pairSeams.sendPeerRedeem),
    circleAddressFor: (cid) => agent.circleAddressFor?.(cid) ?? null,
    signCircleLink: (cid, gid, addr) => agent.signCircleLink?.(cid, gid, addr) ?? null,
    onJoined: (a) => pairSeams.onJoined?.(a),
    announceOwn: (cid) => announceOwnCircleAddress({ agent, circleId: cid }),
    identityOf: (addr) => agent.identityOfAddress?.(addr) ?? addr,
    myHandle: async () => { try { return (await agent.callSkill('pinboard', 'whoAmI', {}))?.handle ?? null; } catch { return null; } },
    relayUrl: () => { try { return agent?.relays?.list?.()?.[0]?.url ?? _activeRelayUrl ?? null; } catch { return _activeRelayUrl ?? null; } },
    // the lens (web parity): the founder says on the new pair circle what this contact's persona discloses. No
    // picture reseal here — the picture reaches the pair circle by the next Mij share, where the launcher composes
    // the reseal.
    shareRelease: (cid, personaId) => shareCircleRelease(cid, personaId),
  });
  const contactChannel = createContactThreadChannel({
    // a receipt only to someone the person kept (a non-hidden contact, or a contact's other device)
    isKept: (id, to) => agent.isKeptContact?.(id, to) ?? false,
    // a contact filed under a persona talks to THAT persona — sent as it, nothing of the default along
    selfFor: (peerAddr) => agent.contactSelf?.(peerAddr) ?? null,
    blobStore: contactAttachmentBlobs,
    pair: pairRoster,
    // whoever writes to me becomes a row in Contacten — a turn the box took and carried here included (web parity)
    notePeer: (addr) => peerGraph?.upsert?.({ pubKey: addr, lastSeen: Date.now() })?.catch?.(() => {}),
    // a carried turn lands in the thread THIS device keys by identity, whatever address the sibling keyed it by
    identityOf: (addr) => agent.identityOfAddress?.(addr) ?? addr,
    // a hidden contact who writes again comes back (L106, web parity): the book says who is hidden; a landed
    // turn from one of them — direct, or carried by my own device — unhides the row (through the waist, so the
    // mark carries to the other devices). The thread's one-line marker rides the TURN (`returned`), painted by
    // the thread screen. Hiding is Contacten only: their circles, the thread and the pair roster never change.
    // For the seeded contact this is only ever a REPLY — the box never initiates.
    isHidden: async (contactId) => {
      return contactRowNamed((await agent.callSkill('pinboard', 'listContacts', {}))?.contacts, contactId)?.hidden === true;
    },
    onReturned: async (contactId) => { await agent.callSkill('pinboard', 'setContactHidden', { webid: contactId, hidden: false }); },
    // the first message to a contact carries MY card; a card that arrives (naming its sender) goes into the book, so
    // whoever writes to me is a named row on every device (web parity, 2026-09-21)
    myCard: async (personaId = null) => { try { return (await agent.callSkill('pinboard', 'getContactShareQr', personaId ? { persona: personaId } : {}))?.payload ?? null; } catch { return null; } },
    // web parity (circleApp's contactCardArrived): a card riding a message has no moment to choose in, so
    // the default is recorded EXPLICITLY rather than left absent — "not recorded" is a different fact.
    onCard: async ({ card, persona = null }) => { await agent.callSkill('pinboard', 'addContactFromQr', { payload: card, persona: persona ?? DEFAULT_PERSONA }); },
    // the route (a contact with a pair roster) rides as send options (web parity)
    sendToPeer: (addr, payload, opts) =>
      (typeof agent.sendPeerMessage === 'function'
        ? (opts ? agent.sendPeerMessage(addr, payload, opts) : agent.sendPeerMessage(addr, payload))
        : Promise.reject(new Error('agent.sendPeerMessage unavailable'))),
    itemStore:  () => getContactDmStore(),
    // Direct messages sealed to the PERSON's current key (2026-09-16); absent a known key the turn goes as before.
    sealFor: agent.contactSeal?.sealFor ?? null,
    openFor: agent.contactSeal?.openFor ?? null,
    // a turn to a bot my identity is linked to (`/koppel`) carries this device's statement over it (web parity)
    authFor: agent.linkedTurnAuth ?? null,
    // a first message from someone the person did not choose is a request, decided before anything is kept
    messageRequests: agent.messageRequests ?? null,
    // a question about what the person offers, or an answer to one they asked: judged behind that door, and the way out
    offeringAsks: agent.offeringAsks ?? null,
    localActor: 'me',
    // A DM is addressed to a PERSON but arrives at ONE device: pass every turn, sent or received, to
    // this person's other devices so the thread reads the same on all of them (web parity).
    fanToOwnDevices: agent.contactTurnFan,
    // what THIS device keeps of contact turns and of a file's bytes (Mij / My data → sync selection)
    selection: makeSyncSelection({ getParamValue: (k) => agent.getParamValue?.(k) }),
  });
  const coreAgent = agent.sa?.agent ?? null;   // discoverA2A's hello/native-upgrade target

  // Offline delivery M1 — the device's wake-nudge switch (OFF by default; a token reaches the
  // relay only after the person enables it in Settings). Built lazily so a boot without
  // AsyncStorage (tests) or without the relay facade simply has no switch. `restore()` is
  // fire-and-forget: a relay restart forgets sleeping devices, so a switched-on device
  // re-registers its token on every boot; registerPushToken itself awaits the relay connection.
  let wakeNudges = null;
  if (opts.asyncStorage && agent.relay) {
    try {
      const { createWakeNudges } = await import('@onderling/react-native/push');
      // The switch's persistence is the parameter register (device scope) since the params
      // consolidation — the orchestrator keeps its injected storage seam (a package cannot import
      // app composition), so the app injects a register-backed adapter: reads mirror the live
      // register value, writes go through the ONE kind-gated set-param.
      const registerStore = {
        getItem: async () => (agent.getParamValue?.('wake.nudges') === true ? 'on' : 'off'),
        setItem: async (_k, v) => { await agent.callSkill('params', 'set-param', { key: 'wake.nudges', value: v === 'on' }); },
      };
      wakeNudges = createWakeNudges({
        agent: coreAgent ?? agent,
        relay: agent.relay,
        asyncStorage: registerStore,
        projectId: process.env.EXPO_PUBLIC_EAS_PROJECT_ID,
        // a build without push (expo-notifications is its stand-in): nothing is asked, flipped or registered
        deps: { inBuild: () => pushInThisBuild() },
      });
      wakeNudges.restore()
        .then((r) => { if (r.restored) console.log('[cc/boot] wake-nudges: token re-registered on the relay'); })
        .catch(() => { /* fire-and-forget — the Settings row shows the live truth */ });
    } catch (err) {
      console.warn('[cc/boot] wake-nudges unavailable:', err?.message ?? err);
    }
  }

  // Calendar cross-peer fan-out (web parity) — a successful calendar dispatch
  // fans its invite/RSVP envelopes out over the peer transport. Gated on the
  // transport being connected; a no-op otherwise. The hook's snapshot lookups
  // use the raw agent.callSkill (no re-entrancy).
  // …and EVERY ACT the person takes paints pending · done · failed through the one shared store (actState.js): the
  // waist is wrapped once here, so a screen invents no Save feedback of its own and a new act gets it for free. App.js
  // paints `actState.current` (ActStateBar) and notes the person's touches (`noteInteraction`). web ≡ mobile (circleApp).
  const actState = createActState();
  // …and every write to a circle's board is sealed (or refused) here, whichever door it came through (App.js hands the keys)
  const boardCall = opts.boardSeal ? sealBoardWrites(agent.callSkill, opts.boardSeal) : agent.callSkill;
  const callSkill = wrapCallSkillWithActState(withCalendarOutbound(boardCall, {
    sendPeer: (addr, payload) =>
      (typeof agent.sendPeerMessage === 'function'
        ? agent.sendPeerMessage(addr, payload)
        : Promise.reject(new Error('agent.sendPeerMessage unavailable'))),
    // transport-NEUTRAL reachability (NKN OR relay) — not peer.status alone.
    isPeerConnected: () => agent.isPeerReachable?.() ?? (agent.peer?.status === 'connected'),
    publishEvent: opts.publishEvent,
  }), { store: actState, manifestsByOrigin });

  // G11 — wire the no-pod key-event fan's transport (circlePods' sink reads these lazily; the sink only
  // fires on a membership change, e.g. a REMOVE → rotation, so wiring here at boot is always in time).
  // Injected as an opts hook so this module keeps zero RN/screen imports; App.js passes circlePods'
  // setCircleKeyEventWiring. Absent (tests / stub boots) ⇒ single-device behaviour, unchanged.
  // a share's own copy into its source circle asks that circle first, as its receivers will (the agent decides;
  // App.js passes circlePods' setCircleWriteGate, which the share wrappers read)
  opts.setWriteGate?.((circleId, act) => agent.mayWriteInto?.(circleId, act) ?? null);
  opts.setKeyEventWiring?.({
    sendPeer: (addr, payload, sendOpts) => (typeof agent.sendPeerMessage === 'function'
      ? agent.sendPeerMessage(addr, payload, sendOpts)
      : Promise.resolve()),
    callSkill,
    // The KEY LANE's emit (web parity): the sink hands each key-event here to be signed, chained
    // and appended to the device log; the returned statement is what fans.
    keyEmit: (gid, event) => agent.keyEmit?.(gid, event) ?? null,
    // ONE sealing key family: the producer opens with the device's per-circle address key's image.
    circleSealingKeyPairFor: (gid) => agent.circleSealingKeyPairFor?.(gid) ?? null,
    sealingKeysLeftIn: (gid) => agent.sealingKeysLeftIn?.(gid) ?? [],
    // the seal hold after an address move (web parity): the key version the address this device left held there
    sealHeldAbove: (gid) => agent.sealHeldAbove?.(gid) ?? null,
    // a seal the hold refused: the agent tries the circle's missing rotation again (web parity)
    retryHeldRotation: (gid) => agent.retryHeldRotation?.(gid) ?? null,
    // this device's self in a circle: who asks whether it may establish the circle's first key (the key rail's rule)
    circleSelfRef: (gid) => agent.circleSelf?.(gid)?.webid ?? agent.identity?.chat?.pubKey ?? null,
    // the restore's hold as the producer asks it: whether the circle's key history is here, and told when it answers
    keyRail: agent.keyRail ?? null,
    restoreMayChain: agent.restoreMayChain ?? null,
    askKeyLaneFirst: agent.askKeyLaneFirst ?? null,   // before this phone rotates a circle's key by itself (keyLaneAsk.js)
    onRestoreAnswer: (fn) => agent.onRestoreAnswer?.(fn),
    // The history sidecar (the replace ceremony's absorbed keys), read by the open path.
    historyKeyChainFor: (gid) => agent.historyKeyChainFor?.(gid) ?? null,
    // the circle's ONE store: the lists service the share ops and the share screen use is built over it (web parity)
    circleStoreFor: (gid) => agent.circleStoreFor?.(gid) ?? null,
    circleStorePeek: (gid) => agent.circleStorePeek?.(gid) ?? null,   // a read's look: never builds a store
    // …opened before a share writes into it, so its sync runs (web parity: the agent's own `ensureCircleSync`)
    ensureCircleSync: (gid) => agent.ensureCircleSync?.(gid),
  });

  // OBJ-2 membership — ONE shared peer-redeem pending-map + sender. ChatScreen wires the response
  // handler against this map (and uses this sender for the classic join wizard); the v2 launcher uses
  // the same sender, so a v2 join correlates with the already-wired response handler. No double-wiring.
  const pendingPeerRedeems = new Map();
  const sendPeerRedeem = makeSendGroupRedeemRequest({
    sendPeer:        (addr, payload, opts) => agent.sendPeerMessage(addr, payload, opts),
    joinPairFor: (gid) => agent.joinPairFor?.(gid) ?? null,   // what this self brings, signed by it, on the join
    circleSelfFor:   (gid) => agent.circleSelf?.(gid) ?? null,   // WHO joins: the circle's persona (its redeem leaves as it)
    profileKind:     () => agent.profileKind?.() ?? 'person',   // a bot's node says so; the admin decides what it means
    isPeerConnected: () => agent.isPeerReachable?.() ?? (agent.peer?.status === 'connected'),
    pendingMap:      pendingPeerRedeems,
    // Identity 5B/C — present this device's per-circle address on the peer redeem path (parity with web).
    circleAddressFor: (gid) => agent.circleAddressFor?.(gid) ?? null,
    // …and PROVE it: a fresh per-circle address is signed with its own key (source circle == the
    // circle being joined), so the admin records it instead of dropping it as unproven.
    signCircleAddress: (gid, addr) => agent.signCircleLink?.(gid, gid, addr) ?? null,
    memberProofFor: (gid, addr) => agent.memberProofFor?.(gid, addr) ?? null,
    // a pod-backed circle's redeem tells the admitting admin which pod WebID to grant (web parity)
    podWebId: () => opts.podWebId?.() ?? null,
    // the request to the invite's address may leave on the person key for this redeem (the send gate's invite exchange)
    inviteExchange: agent.inviteExchange ?? null,
    relayPending: relayMayCome(agent),   // no connection point at all: a join without a route is told at once
  });
  pairSeams.sendPeerRedeem = sendPeerRedeem;

  // "Share to this circle" says the persona's release on the circle's membership lane (`member-props`, step two
  // 2026-09-22) — the agent's writer, no admin in the loop; the About-me/Mij screens call it via shareDisclosureToCircle.
  const emitMemberProps = (a) => agent.emitMemberProps?.(a);
  // Diff-gate memo (profile-update propagation): what this device last shared with each
  // (persona, circle). In-memory for the session (parity with web's localStorage-backed memo);
  // the share screens pass it so an open-and-save-unchanged is a true no-op.
  const disclosureShareMemo = createDisclosureShareMemo();

  // In-app relay setting live-reconnect: re-invoke connectPeerTransport with the FRESH relay URL + the
  // params captured at boot. Returns { ok, effective } — the URL now in use. Mirrors web's applyRelayUrl.
  /**
   * Live relay reconnect. With no argument it re-reads the in-app setting (the "I changed my relay"
   * case). With an explicit `relayUrl` it dials THAT endpoint — which is how a join reaches a circle
   * whose admin lives on a relay this device is not on yet (J-CP1). One reconnect path either way:
   * a second way to open a socket is a second way to get the alias replay wrong.
   */
  // `awaitReady`: the person pressed "Save & connect" and is told what the relay answered (`reached`), bounded by the
  // transport's ready timeout; a background reconnect leaves it off (it must not stall on an unreachable relay)
  const reconnectPeer = async ({ relayUrl: override = null, awaitReady = false } = {}) => {
    if (typeof agent?.connectPeerTransport !== 'function') return { ok: false, error: 'no transport' };
    const relayUrl = (typeof override === 'string' && override) ? override : await resolveMobileRelayUrl();
    // Already on a relay ⇒ the invite's relay comes BESIDE it (2026-09-08, web parity): a join used to swap
    // the device's relay for the circle's, which put the person on the new relay and off their own.
    if (override && _activeRelayUrl && override !== _activeRelayUrl && typeof agent?.addRelay === 'function') {
      const r = await agent.addRelay(override, { awaitReady: true });
      if (r.ok) { registerCirclePresence(); return { ok: true, effective: override }; }
      return { ok: false, error: r.error, effective: _activeRelayUrl };
    }
    const since = Date.now();   // a tester-code refusal from THIS connect is said (`refused`), not an older one
    try {
      await agent.connectPeerTransport({
        nknLib: _connNknLib ?? undefined,
        onPeerMessage: (addr, payload) => peerWiringRef.onPeerMessage?.(addr, payload),
        relayUrl,
        // An explicit URL means a caller is about to send over it (the join dial). Wait for the socket:
        // routing consults the real `canReach`, so a send issued before it opens quietly picks another
        // transport and waits out its timeout instead.
        awaitRelayReady: (typeof override === 'string' && !!override) || awaitReady === true,
        rendezvous: true,
        rtcLib: _connRtcLib ?? undefined,
      });
      _activeRelayUrl = relayUrl;
      registerCirclePresence();   // G13 — a NEW socket starts with no aliases; re-register (fire-and-forget)
      // what the relay ANSWERED, when this connect waited for it (never "connected" because the call returned)
      const outcome = agent.relayConnectOutcome?.() ?? null;
      const refused = relayRefusalSince(agent, relayUrl, since);
      return { ok: true, effective: relayUrl, ...(relayUrl && outcome?.waited ? { reached: outcome.ok === true } : {}), ...(refused ? { refused } : {}) };
    } catch (err) { return { ok: false, error: err?.message ?? String(err), effective: relayUrl }; }
  };

  // 5.9c — expose `mdns` as a live getter so the launcher reads the
  // current instance (initially null, populated when the async
  // connect() resolves a tick later).  Callers should not cache the
  // returned value across renders.
  const laneCatchUpsRef = { current: null };
  // Rule 1 — the joined circle's connection point(s) from the invite, through a SAVING store (the boot-time
  // `loadConnectionPoints` is a read-only snapshot), recorded before presence and the pull; the send-time
  // circle → relays snapshot is refreshed from it at once, so the first send after a join is scoped right.
  const recordPointsFromInvite = async ({ invite, circleId }) => {
    const pointsIo = phoneConnectionPointsIo(AsyncStorage);   // the POINTS store's io (not the relay pref's)
    const store = createConnectionPoints({ initial: await pointsIo.load(), save: pointsIo.save });
    const r = recordJoinedCirclePoints({ store, invite, circleId });
    _pointsList = store.list();
    return r;
  };
  // ONE "after a join" for every join screen (the launcher's wizard, the chat screen's, the pair flow): record the
  // invite's connection point(s), register this device's per-circle address, bind the members' addresses, pull the
  // circle's lanes. There were two, and the one the join screens got did not record the point: after a restart the
  // phone was on no relay and every line waited ("No connection point"). Web has one (`circleOnJoined`).
  const onCircleJoined = ({ circleId, invite = null } = {}) => makeCircleReachable({
    agent, circleId, invite,
    recordPoints: recordPointsFromInvite,
    registerCirclePresence,
    // The joiner pulls the circle's lanes (authority and content, `JOIN_PULL_LANES`) from the members it
    // now knows — the screen that builds the lane table fills `laneCatchUps` (ChatScreen); before it has,
    // the reconnect kick covers it.
    pullLanes: (cid) => pullCircleLanes(laneCatchUpsRef.current, cid, { callSkill }),
    // its posture is not known until its policy arrives (App.js hands the policy store's mark; the lane's write clears it)
    markPolicyPending: typeof opts.markPolicyPending === 'function' ? opts.markPolicyPending : null,
  });
  pairSeams.onJoined = onCircleJoined;
  return {
    catalogue,
    manifestsByOrigin,
    callSkill,
    openBoardPost: opts.boardSeal ? boardPostOpener(opts.boardSeal) : null,   // the inbound wiring's: a sealed post opened as it arrives
    /** The shared act state (pending · done · failed of the act the person just took) — App.js paints it. */
    actState,
    agent,
    reconnectPeer,
    /** The relay this device is on right now (null = none). Read live; do not cache across renders. */
    activeRelayUrl: () => _activeRelayUrl,
    /** Every relay this device is on — the primary and the ones its circles ride (2026-09-08). */
    relayUrls: () => {
      try { const live = agent?.relays?.list?.().map((r) => r.url) ?? []; return live.length ? live : (_activeRelayUrl ? [_activeRelayUrl] : []); }
      catch { return _activeRelayUrl ? [_activeRelayUrl] : []; }
    },
    registerCirclePresence,   // G13 — callable with no args from anywhere; asks the substrate for the list
    /**
     * Post-join: make a circle reachable (G13). Register this device's per-circle address AND bind the
     * other members' circle addresses to their keys from the roster.
     *
     * Wired into the join wizard's `onJoined` seam. Both halves used to run only from
     * `CircleLauncherScreen`, so joining from anywhere else left the member on the roster at an address
     * their own device had never registered — unreachable until the app was relaunched.
     */
    onCircleJoined,
    /**
     * THE JOIN WIZARD'S SEAMS, one set for both of its hosts (the launcher's join and the chat screen's wizard host,
     * where a tapped invite link lands). The chat screen once passed none of the address seams, so a join from a link
     * wrote no membership record and the next start did not know the circle was a persona's.
     */
    joinWizardSeams: {
      sendPeerRedeem,
      circleAddressFor: (cid) => agent?.circleAddressFor?.(cid) ?? null,
      signCircleLink: (cid, gid, addr) => agent?.signCircleLink?.(cid, gid, addr) ?? null,
      // which persona this device holds a circle as: the join warns before a second persona of the person joins it
      profileIdOf: (cid) => agent?.profileIdOf?.(cid) ?? null,
      // be on the circle's endpoint BEFORE the redeem: the invite names it, and a relay-only admin hears only that
      dialEndpoint: (url) => reconnectPeer({ relayUrl: url }),
      activeEndpointUrl: () => {
        try { const live = agent?.relays?.list?.().map((r) => r.url) ?? []; if (live.length) return live; } catch { /* below */ }
        return _activeRelayUrl ?? null;
      },
    },
    /** The pair roster for contacts (L105): the screen's redeem handler hands it every admission. */
    pairRoster,
    /** The lane table's catch-ups, set by the screen that builds them (`bundle.laneCatchUps = lanes.catchUps`). */
    set laneCatchUps(v) { laneCatchUpsRef.current = v; },
    get laneCatchUps() { return laneCatchUpsRef.current; },
    transport,
    pendingPeerRedeems,
    sendPeerRedeem,
    // a circle that arrives without its policy is marked pending (App.js hands the policy store's mark)
    markPolicyPending: typeof opts.markPolicyPending === 'function' ? opts.markPolicyPending : null,
    emitMemberProps,
    disclosureShareMemo,
    /** Say a persona's release on one circle (the create wizard's founding persona; web parity). */
    shareCircleRelease,
    contactSkills,
    peerGraph,
    contactChannel,
    coreAgent,
    discoverA2A,
    // SILENT out-of-circle delivery — the receive handler (ChatScreen) persists into this store; the launcher
    // lists + opens from it. `sharedWithMeOpener` is this device's network-derived sealing opener (or null).
    sharedWithMeStore,
    sharedWithMeOpener,
    wakeNudges,               // offline delivery M1 — the Settings toggle dispatches through this (null = no switch on this boot)
    get mdns() { return mdns; },
    // The surface. Prefer these over `mdns` in app code — see the import comment above.
    discoverability,
    nearbyPeers,
    nearbyRoom,
    nearbyIdentity,
    /** The Nearby screen hands in who this device enters the room as (`() => ({id, name}|null)`). */
    setNearbyRoomSelf: (fn) => { nearbyRoomSelfRef.current = typeof fn === 'function' ? fn : () => null; nearbyRoomKey.selfChanged(); },
    nearbyRoomKey,
    attachPeerWiring,
    dispose: async () => {
      try { contactSkills.dispose(); } catch { /* defensive */ }
      try { await mdns?.disconnect?.(); } catch { /* defensive */ }
      try { await agent?.sa?.shutdown?.(); } catch { /* defensive */ }
    },
  };
}
