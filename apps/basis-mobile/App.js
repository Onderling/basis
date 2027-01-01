/**
 * App.js — basis-mobile root.
 *
 * M1 (2026-05-29) — the agent bundle is booted ONCE here and shared
 * with BOTH the chat screen and the circle launcher, so the circle
 * screens can load/create over the same agent (one NKN identity, one
 * pinboard cache).  ChatScreen attaches its peer-wiring after mount via
 * `bundle.attachPeerWiring` — the inbound router closes over ChatScreen's
 * thread state, which App can't see, so it can't be passed at boot time.
 *
 * Per the polyfill discipline in index.js, all global setup must happen
 * there — App.js stays safe to import from a test context where
 * polyfills aren't loaded (the portable core in src/core/ has no RN
 * imports).
 */
import { storageName } from '../basis/src/v2/storageRegister.js';   // every storage name from the one register
import React, { useEffect, useRef, useState, useCallback } from 'react';
import * as sodium from 'react-native-libsodium';
import { installPhoneSignatureEquation, installPhoneSigning, installPhoneSecretbox } from '../basis/src/v2/signatureEquations.js';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { View, Pressable, Text, StyleSheet, BackHandler, AppState } from 'react-native';
import { flushPendingSaves, notReadableStores, onNotReadableChange } from '@onderling/local-store';
import { StatusBar } from 'expo-status-bar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { asyncStorageMappingsStore, MAPPINGS_DEVICE } from './src/core/mappingsStoreRN.js';
import { sweepCircleFileCopies } from './src/core/fileSave.js';
import * as SecureStore from 'expo-secure-store';
import * as LocalAuthentication from 'expo-local-authentication';

import { theme } from './src/screens/v2/theme.js';
import { ThemeProvider } from './src/screens/v2/themeContext.js';

import ChatScreen from './src/screens/ChatScreen.js';
import CircleLauncherScreen from './src/screens/v2/CircleLauncherScreen.js';
import ConfirmWindowHost from './src/screens/v2/ConfirmWindowHost.js';
import RestoreFlowModal from './src/screens/v2/RestoreFlowModal.js';
import { pendingEnrollOffer, restoreFinishApplies } from '../basis/src/v2/enrollOffer.js';
import RestoreFinishModal from './src/screens/v2/RestoreFinishModal.js';
import RestartRequiredScreen from './src/screens/v2/RestartRequiredScreen.js';
import ActStateBar from './src/rn/ActStateBar.js';
// Delivery honesty (2026-07-28) — the ONE per-message delivery map, lifted here so ChatScreen's
// peer-router (inbound receipts) and CircleLauncherScreen's bubbles (rendering) share an instance.
// Two maps would mean receipts advancing a state no bubble reads.
import { createAppDeliveryMap } from '../basis/src/v2/deliveryState.js';
import { onStoredValueRefused } from '../basis/src/v2/localStoreSeal.js';
import { checkPhraseForThisDevice, startDeviceOver, readStartOverMark, cancelStartOver, cancelStartOverAsks } from '../basis/src/v2/startOver.js';
import { finishRemoveEverythingAtBoot, cancelRemoveEverything, isRemoveMark, removeClearBegan } from '../basis/src/v2/removeEverythingHere.js';
import * as FileSystem from 'expo-file-system';
import { makeSecureStoreRootKeyStore } from './src/core/secureStoreRootKeyStore.js';
import { wipePhone as wipePhoneWith, phoneClearedInThisRun, confirmStartOver, confirmCancelCleared, confirmRemoveAtStart } from './src/core/startOverPhone.js';

/** This phone's wipe for a start-over (L1115). */
const wipePhone = () => wipePhoneWith({ AsyncStorage, SecureStore, FileSystem });
import { makeGiveUpConsumers } from '../basis/src/v2/deliveryGiveUp.js';
import {
  makeReceiptSender, asyncStorageDeliveryIo, createDeliverySettingsStore,
  setDeliverySettingsChangedHook,
  createFallbackOffer, fallbackOfferStateIo, takeBackFallbackOffer, membersStillWithoutAddress, setAddressFallbackReportHook,
  // #36 — the retention choice comes from the parameter register, applied to the shared EventLog at boot.
  retentionFromDays,
} from '@onderling-app/basis';
import FirstRunWelcomeScreen from './src/screens/FirstRunWelcomeScreen.js';
import MnemonicEntryScreen from './src/screens/MnemonicEntryScreen.js';
import { initLocalisation, subscribeLang, t, deviceLang } from './src/core/localisation.js';
import { bootAgentBundle } from './src/core/agentBundle.js';
import { bootMark } from '../basis/src/log/bootTimeline.js';
import { attachSurfacePrefAgent } from './src/core/surfacePrefStore.js';
import { attachThemeAgent } from './src/screens/v2/themeContext.js';
import { asyncStorageRelayIo, resolveRelayUrl } from '../basis/src/v2/relayPref.js';
import { flushOnLeave } from '../basis/src/v2/flushOnLeave.js';
import {
  shouldShowFirstRunWelcome, markWelcomeDismissed,
} from './src/core/firstRun.js';
import { restoreFromMnemonic } from './src/core/restoreFromMnemonic.js';
import { dlog } from './src/core/devLog.js';
import { EventLog } from '../basis/src/eventLog.js';
import { createSettingsPodMedium } from '../basis/src/v2/settingsPodMedium.js';
import { createHistoryPodMedium } from '../basis/src/v2/historyMirror.js';
import { createRegistryPodMedium } from '../basis/src/v2/registryCarrier.js';
import { createAsBackend } from '@onderling/react-native/pseudo-pod-adapter';
import { sealedLocalBackend, sealedKeyValue } from '../basis/src/v2/localStoreSeal.js';   // every local store seals at rest — one shared call, web ≡ mobile
import { backendSnapshotIo } from '../basis/src/v2/eventLogPersistence.js';
import { OidcSessionRN } from '@onderling/oidc-session-rn';
import { circlePodWriterFor, openPodSessionDoor } from './src/core/phonePodSession.js';
// γ-next.recipe — per-circle pending-recipe cache (AsyncStorage-backed).
// One store per app; shared between ChatScreen (receiver) and
// CircleLauncherScreen (editor pull + send-side clear).
import { makeCircleRecipePendingStoreRN } from './src/core/circleRecipePendingStorageRN.js';
import { setCircleMediaCallSkill, boardSealFor } from './src/core/circleMedia.js';
import { initCirclePods, circleControlAgentRouter, setCirclePodSession, setCircleKeyEventWiring, setCircleWriteGate, provisionCircleMedium, circleSendDataMove, circlePodWrite, getCirclePodFetch, getActiveRealPodRouting, getCirclePodWebId } from './src/core/circlePods.js';
// γ-next.rules — per-circle pending-rules cache (AsyncStorage-backed).
// Mirrors the recipe wire: ChatScreen writes via the receiver,
// CircleLauncherScreen reads on rules-screen open + clears after the
// γ.4 resolver applies / discards.
// γ-next.policy — per-circle pending-policy cache (AsyncStorage-backed).
// Mirrors the rules wire: ChatScreen writes via the receiver,
// CircleLauncherScreen's settings editor reads on open + clears after
// the γ.4 resolver applies / discards.
import { makeCirclePolicyStoreRN } from './src/core/circleStoresRN.js';
import { forgetCircleSealStrategyFor } from './src/core/circlePods.js';
import { makeCirclePolicyLane, sealedPolicyHeadStore, membersOfViaSkill } from '../basis/src/v2/policyUpdateLane.js';
import { makeCircleMembraneOpts, makeCircleGroupsIndex } from '../basis/src/v2/circleMembrane.js';
import { makeMemberOverrideStoreRN } from './src/core/circleStoresRN.js';
import { runPendingForget, markerVaultOver } from '../basis/src/v2/enrolForgets.js';
import Constants from 'expo-constants';
import { StartLineCover, afterStartLine, leaveStartLine } from './src/rn/StartLineCover.js';
import { yieldToUi } from '../basis/src/v2/startLine.js';

// THE SIGNATURE CHECK: libsodium's C over JSI behind the one strict rule. The kernel takes it only after it agreed on
// the edge-case vectors and on an honest and a tampered signature; until then (and on a refusal) tweetnacl answers.
installPhoneSignatureEquation(sodium)
  .then((eq) => console.info(`[security] signature equation: ${eq.ok ? eq.name : `tweetnacl (${eq.reason})`}`))
  .catch(() => { /* tweetnacl stays */ });
// …and SIGNING + key derivation through the same module (L619): taken only on tweetnacl's exact bytes.
{ const s = installPhoneSigning(sodium); console.info(`[security] signing: ${s.ok ? s.name : `tweetnacl (${s.reason})`}`); }
// …and SECRETBOX (every sealed store's rows, the tunnel seal) through the same module (L619): the same exact-bytes rule.
{ const s = installPhoneSecretbox(sodium); console.info(`[security] secretbox: ${s.ok ? s.name : `tweetnacl (${s.reason})`}`); }

export default function App() {
  const [localeReady, setLocaleReady] = useState(false);
  const [, setLangVersion] = useState(0);   // bumped on app-language change → re-render the tree with new t()
  useEffect(() => subscribeLang(() => setLangVersion((v) => v + 1)), []);
  // A circle file opened in another app left a plain copy if this app was ended while the viewer had it: it goes now.
  useEffect(() => {
    sweepCircleFileCopies().catch(() => {});
  }, []);
  // An app sent to the background writes what is waiting: the stores save behind a short debounce, and the
  // system may end a backgrounded app without another word — the last change would be lost.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      // the stores AND the person's copy on their pod (the history mirror): one shared act, `flushOnLeave`
      if (state === 'background' || state === 'inactive') {
        const b = bundleRef.current;
        flushOnLeave({ flushPendingSaves, callSkill: typeof b?.callSkill === 'function' ? (app, op, args) => b.callSkill(app, op, args) : null }).catch(() => {});
      }
    });
    return () => sub.remove();
  }, []);
  // cluster J — podAuth is built in the (hidden) ChatScreen; lift it here so the visible v2 launcher can
  // drive pod sign-in (the launcher had no sign-in entry, stranding the OidcSessionRN flow).
  const [podAuth, setPodAuth] = useState(null);
  // 5.9b — first-run welcome gate.  States:
  //  - 'checking'  — haven't probed AsyncStorage yet (render nothing; boot
  //                  useEffect waits too).
  //  - 'show'      — no identity + no dismissal marker (render welcome).
  //  - 'restore'   — user picked "I have a recovery phrase" (5.9b-followup);
  //                  render MnemonicEntryScreen.  On success we seed the
  //                  chat vault BEFORE flipping to 'dismissed', so the boot
  //                  useEffect finds the seeded keypair instead of generating
  //                  a fresh one.
  //  - 'dismissed' — proceed with the normal boot path.
  const [firstRun, setFirstRun] = useState('checking');
  // a first screen without the tab bar (the welcome, a restore or start-over page): the start's logo has nothing to
  // land on, so it goes; once gone it stays gone for this start
  useEffect(() => { if (['show', 'restart', 'startover', 'restore'].includes(firstRun)) leaveStartLine(); }, [firstRun]);
  // Bulletin design (2026-07): system fonts only — the Source Serif
  // useFonts load is gone with the linen theme.
  // there is no separate classic chat shell as a
  // routable screen.  ChatScreen stays mounted invisibly so its peer-
  // wiring keeps routing inbound DMs / mesh events; the launcher is the
  // ONLY visible top-level surface.  Chat now lives inside the circle
  // view as the CONVERSATION tab (will fill the surface; until then
  // there's a hole where chat used to be reachable as a standalone).
  const [bundle, setBundle] = useState(null);
  // The restore-settings flow's pending flag — raised by the boot hooks, consumed by the modal
  // once the bundle is live (React state ordering makes the gate race-free by construction).
  const [restoreFlowPending, setRestoreFlowPending] = useState(false);
  // A phrase ceremony ran on this device and the restore-finish flow has not asked yet (web parity).
  const [restoreFinishPending, setRestoreFinishPending] = useState(false);
  // An op's result asked for a restart: this process is the device's former self and writes nothing (restartRequired.js).
  // The agent holds the state, so a remount inside the same process paints the stop again.
  const [restartStop, setRestartStop] = useState(false);
  useEffect(() => bundle?.agent?.onRestartRequired?.(() => setRestartStop(true)), [bundle]);
  const [bootError, setBootError] = useState(null);
  // the boot's error itself (the launcher reads its kind: `bootFailureNotice`), a counter "try again" bumps to run the
  // boot once more, and a save refused because the value it would replace could not be opened (L1115)
  const [bootFailure, setBootFailure] = useState(null);
  const [bootAttempt, setBootAttempt] = useState(0);
  const retryBoot = useCallback(() => { setBootError(null); setBootFailure(null); setBootAttempt((n) => n + 1); }, []);
  // said once a session: dismissed, it does not come back
  const [storedRefusal, setStoredRefusal] = useState(false);
  const storedRefusalSaid = useRef(false);
  useEffect(() => onStoredValueRefused(() => { if (!storedRefusalSaid.current) setStoredRefusal(true); }), []);
  // Data this phone keeps but a store could not read (kept, never saved over): the launcher says so, from the register.
  const [unreadableStores, setUnreadableStores] = useState(() => notReadableStores());
  useEffect(() => onNotReadableChange((list) => setUnreadableStores(list)), []);
  const dismissStoredRefusal = useCallback(() => { storedRefusalSaid.current = true; setStoredRefusal(false); }, []);

  // Shared EventLog: boot-time agent events + ChatScreen's inbound peer
  // events land in one log so /logs shows everything.
  const eventLogRef = useRef(null);
  if (!eventLogRef.current) {
    eventLogRef.current = new EventLog({ initial: [], muted: [] });
    // #36 — the chat-retention window now lives in the parameter register; it is applied to the eventLog once
    // the agent bundle is ready (see below, at `bundleRef.current = b`), parity with web circleApp.
  }
  // ε.1 — single normalization gate for circle-chat inserts.  The
  // inbox owns msgId dedup + envelope validation + ingest mirror +
  // eventLog append.  Both the boot rehydrator (below) AND
  // ChatScreen's NKN peer-router route through this one instance, so
  // a chat that's already in pinboard's itemStore can't double-append
  // mid-boot.  Built once per launch alongside `eventLogRef`.
  //
  // The `ingest` closure reads `bundleRef` lazily so we can construct
  // the inbox before the bundle boots — ChatScreen / launcher both
  // read `inbox` via props from boot, no second pass needed.
  const bundleRef = useRef(null);
  const deliveryStateMapRef = useRef(null);
  // The mute membrane's circle↔person index — one per agent lifetime; the roster feed fills it
  // (householdRosterPairing reads `agent._circleGroupsIndex`), the receive path consumes it.
  const circleGroupsIndexRef = useRef(makeCircleGroupsIndex());
  if (!deliveryStateMapRef.current) deliveryStateMapRef.current = createAppDeliveryMap();
  const deliverySettingsStoreRef = useRef(null);
  // The agent reads `allowFallback` LIVE through this cache (batch 4): a sync read, because the send
  // path cannot await AsyncStorage per message. Primed from the store at mount; kept fresh by the
  // shared change hook — the My-data screen owns its OWN store instance over the same key, so
  // without the hook a flipped toggle would not reach the send path until reboot.
  const deliverySettingsCacheRef = useRef({ sendReceipts: true, allowFallback: false });
  if (!deliverySettingsStoreRef.current) {
    deliverySettingsStoreRef.current = createDeliverySettingsStore(asyncStorageDeliveryIo(AsyncStorage));
    // Whichever door flipped it (the offer's button, the My-data toggle): the cache follows, and a fallback
    // that just came ON re-drives what was held under the old terms (parity with web circleApp).
    setDeliverySettingsChangedHook((s) => {
      const cameOn = s.allowFallback && !deliverySettingsCacheRef.current.allowFallback;
      deliverySettingsCacheRef.current = s;
      if (cameOn) Promise.resolve(bundleRef.current?.agent?.retryHeldUnderCurrentTerms?.()).catch(() => { /* holds stay held */ });
    });
    deliverySettingsStoreRef.current.get()
      .then((s) => { deliverySettingsCacheRef.current = s; })
      .catch(() => { /* keep defaults */ });
  }
  // The fallback OFFER (2026-07-28), mobile half. The offer logic is app-level (its evidence and cooldown
  // must survive circle switches); the MOUTH is whichever circle chat is open, registered below. When the
  // offer fires with no circle open it is BUFFERED, not dropped — the moment a chat mounts, it speaks and
  // arms the cooldown. Same dormancy as web: nothing fires until `preferCircleAddress` is enabled.
  const circleBotSinkRef = useRef(null);
  const pendingFallbackOfferRef = useRef(null);
  const fallbackOfferRef = useRef(null);
  if (!fallbackOfferRef.current) {
    fallbackOfferRef.current = createFallbackOffer({
      // Its memory across restarts: a declined offer stays declined for its cooldown, not until the next boot.
      io: fallbackOfferStateIo(sealedKeyValue(AsyncStorage, { name: 'the fallback offer', overwritable: true })),   // a remembered 'no': lost, the offer is simply made again (L1115)
      // only about members who stay without an address, and gone again when they have one
      stillWithout: membersStillWithoutAddress((...a) => bundleRef.current.callSkill(...a)),
      onReached: () => {
        pendingFallbackOfferRef.current = null;
        if (takeBackFallbackOffer(eventLogRef.current)) circleBotSinkRef.current?.({ takenBack: true });
      },
      onOffer: (payload) => {
        const sink = circleBotSinkRef.current;
        if (sink) { sink(payload); fallbackOfferRef.current.decline(); }
        else pendingFallbackOfferRef.current = payload;
      },
    });
    setAddressFallbackReportHook((info) => fallbackOfferRef.current.report(info));
  }
  // One-tap accept: same store the My-data toggle reads, offer evidence cleared, confirmation spoken
  // through the current mouth. Threaded to CircleDetail's button router (App owns store + offer).
  const acceptFallbackOffer = useCallback(async () => {
    try { await deliverySettingsStoreRef.current.set({ allowFallback: true }); }
    catch { return; }   // confirm only on success
    fallbackOfferRef.current?.accept();
    circleBotSinkRef.current?.({ messageKey: 'circle.nearbyScreen.delivery_fallback_on' });
  }, []);

  // "The circle list is stale" — a counter, owned here because BOTH screens stay mounted.
  //
  // The launcher loads its circles on mount and after its OWN create/join wizards. A join that happens
  // anywhere else — a tapped invite link opens the wizard in the chat shell — never told it, and since App
  // renders both screens simultaneously (one hidden behind a View) switching tabs does not remount it
  // either. So you joined a circle and it was simply not in "Your circles" until the app was relaunched
  // (found 2026-07-30, right after the first message round-trip landed). Bumping this is the notification.
  const [circlesRevision, setCirclesRevision] = useState(0);
  const onCirclesChanged = useCallback(() => setCirclesRevision((n) => n + 1), []);
  // A contact card opened as a LINK is drained by the hidden ChatScreen; its own sheet and its 'added' line would be
  // invisible there, so it hands the card to the launcher, which opens its own add sheet (the scanner's path).
  const [contactLink, setContactLink] = useState(null);
  const onContactLink = useCallback((payload) => setContactLink({ payload, at: Date.now() }), []);
  const onContactLinkDone = useCallback(() => setContactLink(null), []);

  const registerCircleBotSink = useCallback((fn) => {
    circleBotSinkRef.current = typeof fn === 'function' ? fn : null;
    // A buffered offer speaks as soon as a mouth exists — and only then arms the cooldown, so an offer
    // that never got shown does not silently burn its one chance.
    if (circleBotSinkRef.current && pendingFallbackOfferRef.current) {
      circleBotSinkRef.current(pendingFallbackOfferRef.current);
      pendingFallbackOfferRef.current = null;
      fallbackOfferRef.current.decline();
    }
  }, []);

  // Delivery honesty — ONE receipt sender, for the signed-statement receive path in ChatScreen (web's
  // `onCircleStored` parity).
  const chatReceiptSenderRef = useRef(null);
  if (!chatReceiptSenderRef.current) {
    chatReceiptSenderRef.current = makeReceiptSender({
      getSettings: () => deliverySettingsStoreRef.current.get(),
      // The bundle has no `sendPeer` — it never had; every mobile receipt was rejected here with "no peer
      // send yet" and nobody's chip ever reached `stored`. The agent's `sendPeerMessage` is the send seam
      // (web parity), and it takes the circle scope so the receipt leaves as the per-circle identity.
      sendTo: (to, payload, opts = {}) => (typeof bundleRef.current?.agent?.sendPeerMessage === 'function'
        ? bundleRef.current.agent.sendPeerMessage(to, payload, opts)
        : Promise.reject(new Error('no peer send yet'))),
    });
  }
  // γ-next.recipe — shared circle-recipe-broadcast pending store.
  // ChatScreen's peer-router writes via the receiver handler;
  // CircleLauncherScreen's editor reads on mount + clears after the
  // γ.3 resolver applies/discards.
  const circleRecipePendingStoreRef = useRef(null);
  if (!circleRecipePendingStoreRef.current) {
    circleRecipePendingStoreRef.current = makeCircleRecipePendingStoreRN(AsyncStorage);
  }
  // S4 — wire the durable AsyncStorage vault for per-circle pod producers (sealing
  // identities + group keys); enables content sealing on a p2/p3 circle (web parity).
  initCirclePods(AsyncStorage);
  // γ-next.recipe — shared LRU dedup for the recipe-broadcast handler.
  const circleRecipeDedupRef = useRef(null);
  if (!circleRecipeDedupRef.current) {
    circleRecipeDedupRef.current = new Set();
  }
  // THE CIRCLE'S POLICY ON THE GOVERNANCE LANE (web parity: circleApp's `circlePolicyLane`) — built once and handed
  // to both screens: ChatScreen APPLIES it (it holds the governance rail), the launcher STATES it (an admin's save,
  // the founder's first write). It replaced the settings-save broadcast, which a joiner never received.
  const circlePolicyLaneRef = useRef(null);
  if (!circlePolicyLaneRef.current) {
    const policyStore = makeCirclePolicyStoreRN(AsyncStorage);
    circlePolicyLaneRef.current = makeCirclePolicyLane({
      emitter: () => bundleRef.current?.agent?.emitPolicyUpdate ?? null,
      headStore: sealedPolicyHeadStore(AsyncStorage),   // sealed at rest: it keeps the policy's original statement
      readPolicy: (cid) => policyStore.get(cid),
      // a policy that arrives may change the circle's storage posture — drop the strategy composed from the old one
      writePolicy: async (cid, policy) => { const r = await policyStore.update(cid, policy, { seen: true }); forgetCircleSealStrategyFor(cid); return r; },
      membersOf: membersOfViaSkill((...a) => bundleRef.current?.callSkill?.(...a)),   // the roster the receiver gate counts
    });
  }

  // 5.4c (2026-05-30) — single OidcSessionRN, lifted from ChatScreen so
  // BOTH the chat shell AND the circle launcher see the same restored
  // session.  ChatScreen still drives sign-in / sign-out through the
  // `useBasisAuth` hook (and now reads this ref via props); the launcher
  // builds its own `getPodWriter` thunk from THIS ref
  // (`sessionToPodWriterRN(sessionRef.current)`), so it is live on every
  // call.  Until a session restores the thunk returns null and circle
  // policy IO stays local-only — see tieredPolicyIo + makeCirclePolicyStoreRN.
  //
  // `getCirclePodWriter` below is a DIFFERENT reader of the same idea
  // (`circlePodWriterRef.current`) and belongs to the bundle
  // (`getSharedWithMePodWriter`). It used to be handed to the launcher too, as
  // a `getPodWriter` prop the launcher never destructured or read — dead, and
  // the comment here claimed otherwise. Removed 2026-07-30, found by the
  // prop-destructuring fitness guard while fixing the `onAcceptFallback`
  // render crash of the same shape.
  const sessionRef = useRef(null);
  if (!sessionRef.current) {
    sessionRef.current = new OidcSessionRN({ store: SecureStore, appId: 'basis' });
  }
  // S4 — share the session with circlePods so a signed-in user's sealed circles route to
  // their REAL pod (via the session's authenticated fetch).
  setCirclePodSession(sessionRef);
  // 5.4c — pod writer slot the launcher's getPodWriter thunk reads on
  // every load/save.  `null` while no session is restored → tieredPolicyIo
  // falls through to the local AsyncStorage side.  Refreshed on mount and
  // every time the SecureStore restore completes.
  const circlePodWriterRef = useRef(null);
  // the sign-in's steps live in src/core/phonePodSession.js (the phone in Node runs the same ones). Pinboard's own
  // store is not attached to the pod (web parity; scripts/lint-no-pinboard-pod-attach.mjs).
  const refreshCirclePodWriter = useCallback(async () => {
    const w = await circlePodWriterFor(sessionRef.current);
    circlePodWriterRef.current = w;
    if (w) dlog.boot('circle pod writer ready @', w.podRoot);
    // the pod session is ready (a cold start's session restored after the agent booted, or a sign-in in place): the
    // registry's pod mirror attaches now, through the same op the sign-in calls (a no-op when it is already attached).
    // When the bundle is not up yet, its boot opens the door instead (below, after `bundleRef.current = b`).
    openPodSessionDoor({ bundle: bundleRef.current, writer: w });
  }, []);
  const getCirclePodWriter = useCallback(() => circlePodWriterRef.current, []);

  useEffect(() => {
    // Follow the device locale (English default, Dutch when the device is nl) so the app UI matches the
    // a bot's language — Hermes has Intl, so no expo-localization dependency.
    initLocalisation({ lng: deviceLang() }).then(() => { bootMark('locale.ready'); setLocaleReady(true); });
  }, []);

  // the chat shell is no longer a separate routable screen, so
  // the App-level back handler has nothing to pop.  The launcher's own
  // back handler (CircleLauncherScreen) handles popping sub-views.

  // 5.9b — first-run probe.  Reads AsyncStorage to decide whether to
  // show the welcome screen before booting the bundle.  Errors fall
  // open as "show welcome" — better to greet an extra time than to
  // silently skip on a real first run.
  useEffect(() => {
    // FIRST: a start-over cut short (L1115) opens its phrase page again before anything reads. The mark clears nothing
    // by itself: the phrase is asked again, checked against the mark's fingerprint
    // A REMOVAL OF EVERYTHING asked in Settings is finished here, before that, after one tap (a mark alone clears
    // nothing; "keep it" removes it): the clear, then a first start; not finished, it says to open the app again (the
    // mark stays, so the next start goes on).
    readStartOverMark(markerVaultOver(AsyncStorage))
      .catch(() => null)
      .then(async (mark) => {
        if (isRemoveMark(mark)) {
          await initLocalisation({ lng: deviceLang() }).catch(() => {});   // the ask in the person's language
          // a clear that began and did not finish is not asked again: it goes on (one process here: no other answer
          // can come between, so the phone needs no lock around it)
          if (!removeClearBegan(mark) && !(await confirmRemoveAtStart(t))) {
            await cancelRemoveEverything(markerVaultOver(AsyncStorage)).catch(() => {});
            return shouldShowFirstRunWelcome(AsyncStorage);
          }
          const gone = await finishRemoveEverythingAtBoot({
            mark, markerVault: markerVaultOver(AsyncStorage), wipe: () => wipePhoneWith({ AsyncStorage, SecureStore, FileSystem, beforeAnyBoot: true, allFiles: true }),
          }).catch(() => ({ ok: false }));
          // not run = no removal asked any more (the finish reads the mark again): a start as before
          return gone.ok || !gone.ran ? shouldShowFirstRunWelcome(AsyncStorage) : 'removefailed';
        }
        if (mark) { setStartOverMark(mark); return 'startover'; }
        return shouldShowFirstRunWelcome(AsyncStorage);
      })
      .then((show) => { bootMark('firstrun.checked', { welcome: !!show }); setFirstRun(show === 'startover' || show === 'removefailed' ? show : (show ? 'show' : 'dismissed')); })
      .catch(() => setFirstRun('show'));
  }, []);

  // THE FIRST OPEN's door (basis/src/v2/firstOpen.js): which one was chosen on the welcome, run by the launcher once
  // it is up (the scanner, the introduction); "just continue" asks for nothing more
  const [firstOpenDoor, setFirstOpenDoor] = useState(null);
  const [openPointsRequest, setOpenPointsRequest] = useState(0);   // bumped to send the launcher to its connection points
  const dismissFirstRun = useCallback((door = 'continue') => {
    markWelcomeDismissed(AsyncStorage).catch(() => { /* non-fatal */ });
    setFirstOpenDoor(typeof door === 'string' ? door : 'continue');
    setFirstRun('dismissed');
  }, []);

  // 5.9b-followup — user tapped "I have a recovery phrase" on the welcome
  // screen.  Route to MnemonicEntryScreen; boot stays paused until either
  // restore succeeds (→ 'dismissed', seeded vault) or the user cancels
  // back to 'show'.
  const startRestore = useCallback(() => setFirstRun('restore'), []);
  // START THIS DEVICE OVER FROM YOUR PHRASE (L1115), from the start-failure notice: the phrase first and checked, the
  // confirm in words, then the shared order (startOver.js): mark, wipe, the ordinary restore, unmark; then the restart
  const [startOverMark, setStartOverMark] = useState(null);   // a start-over cut short, found at boot
  const startOver = useCallback(() => setFirstRun('startover'), []);
  const submitStartOver = useCallback(async (phrase) => {
    const checked = await checkPhraseForThisDevice(phrase, { rootKeyStore: makeSecureStoreRootKeyStore(SecureStore), markerVault: markerVaultOver(AsyncStorage), markFingerprint: startOverMark?.fingerprint ?? null });
    if (!checked.ok) return checked;
    const yes = await confirmStartOver(t, { known: checked.known });
    if (!yes) return { ok: false, code: 'not-confirmed' };
    const r = await startDeviceOver({
      phrase: checked.phrase, fingerprint: checked.fingerprint, markerVault: markerVaultOver(AsyncStorage), wipe: wipePhone,
      restore: (p) => restoreFromMnemonic({ mnemonic: p, asyncStorage: AsyncStorage, secureStore: SecureStore }),
    }).catch(() => ({ ok: false, code: 'storage' }));
    if (!r.ok) return r;
    try { await markWelcomeDismissed(AsyncStorage); } catch { /* non-fatal */ }
    setBootError(null); setBootFailure(null); setStartOverMark(null);
    setFirstRun('restart');   // never a boot in this run: what it built before the clear still holds the old key
    return r;
  }, [startOverMark]);
  // Cancel. No start-over under way: back to the app, nothing changed. One cut short (any mark: a stop inside the clear
  // leaves no sure sign how far it got): it says first that this device may already be cleared and may start as a NEW
  // identity; on yes the mark goes, nothing more is cleared. What Cancel asks is `cancelStartOverAsks`'s.
  const cancelStartOverPage = useCallback(async () => {
    if (!cancelStartOverAsks(startOverMark)) { setFirstRun('dismissed'); return; }
    if (!(await confirmCancelCleared(t))) return;
    try { await cancelStartOver(markerVaultOver(AsyncStorage)); } catch { /* the next start asks again */ }
    const cleared = startOverMark.stage === 'cleared';
    setStartOverMark(null);
    setFirstRun(cleared ? 'show' : 'dismissed');
  }, [startOverMark]);
  const cancelRestore = useCallback(() => setFirstRun('show'), []);

  // 5.9b-followup — invoked from MnemonicEntryScreen with the raw text.
  // Validate + seed the chat vault, then flip to 'dismissed' so boot
  // proceeds against the existing keypair.  Returns the helper's result
  // so the screen can surface error codes inline.
  const submitMnemonic = useCallback(async (phrase) => {
    const result = await restoreFromMnemonic({
      mnemonic:     phrase,
      asyncStorage: AsyncStorage,
      secureStore:  SecureStore,   // the root seed's key door — must match the boot's
    });
    if (result.ok) {
      // Mark welcome dismissed too — otherwise next launch would re-show
      // it before the new identity is detected (probe order in firstRun.js).
      try { await markWelcomeDismissed(AsyncStorage); } catch { /* non-fatal */ }
      setFirstRun('dismissed');
    }
    return result;
  }, []);

  // 5.4c — fire-and-forget SecureStore restore.  Mirrors web's
  // circleApp.js handleRedirect flow: when the session resolves with a
  // real WebID, build the writer; otherwise stay local-only.  Non-blocking
  // so the launcher renders immediately with local IO; the NEXT save
  // automatically picks up the writer once the ref is populated (no
  // re-render needed — the thunk reads `.current` live).
  useEffect(() => {
    sessionRef.current?.restoreFromVault?.()
      .then(() => refreshCirclePodWriter())
      .catch(() => { /* fresh install — circlePodWriterRef stays null */ });
  }, [refreshCirclePodWriter]);

  useEffect(() => {
    // 5.9b — wait until the user has cleared the welcome (or there's no
    // welcome to clear) before booting.  Boot generates an identity in
    // the vault, which would race a future restore-from-mnemonic path.
    if (firstRun !== 'dismissed') return;
    // a start-over cleared the phone in this run (done, or cancelled after it failed): the next start boots
    if (phoneClearedInThisRun()) { setFirstRun('restart'); return; }
    let cancelled = false;
    (async () => {
      try {
        dlog.boot('booting agent bundle (App)');
        // Perf — first-boot seed flag.  tasks-v0's CachingDataSource
        // is not persistent on mobile, so the listOpen probe inside
        // realAgent always sees an empty circle and re-seeds 4 addTasks
        // (+ setMyHandle + setMyDisplayName for pinboard profile).  Cost:
        // ~2.5s of the cold-boot wall clock on every launch.  This
        // flag flips after the first successful boot so subsequent
        // boots skip the seed regardless of circle persistence.  When
        // tasks-v0 gains AsyncStorage persistence the flag becomes
        // redundant (the probe will return non-empty); leaving the
        // flag in place is harmless.
        // THE DEVICE LOG IS DURABLE, and now SEALED — the same storage web uses, by construction.
        //
        // It used to hydrate here, over `asyncStorageSnapshotIo(AsyncStorage)`: raw AsyncStorage, no
        // seal at all. When content was sealed at rest on 2026-09-10 the commit said "both shells" and
        // only the web line was changed — and under `record` retention the device log IS the chat
        // record, so a phone kept every message in the clear. The guard could not see it either: it
        // looks for the backend factories, and this path used none.
        //
        // Now it is a sealed StorageBackend like web's, and the AGENT hydrates it — at the first moment
        // the content key exists, which is why this no longer happens before the bundle boots. Reading
        // it here would hand back an envelope nobody can open yet.
        // ── FINISH A CEREMONY'S CLEAR, if one is owed (web parity: circleApp's boot does this first) ────
        // The add-a-device ceremony and the owner-root restore leave a `forget-pending` note in the vault;
        // this is where it is read, before any store is touched. The note carries the throwaway self's circle
        // ids, captured while its registry was still readable. Removed only when every drop succeeded, so a
        // storage that refuses simply tries again on the next launch.
        try {
          const forgot = await runPendingForget({
            markerVault: markerVaultOver(AsyncStorage),
            shell: {
              listKeys: async () => { try { return await AsyncStorage.getAllKeys(); } catch { return []; } },
              dropStore: async (name) => {
                const all = await AsyncStorage.getAllKeys().catch(() => []);
                // `…<name>::state` is how a pinboard-style cache keys its one record (prefix + db name), so it is the store too
                const mine = all.filter((k) => k === name || k.startsWith(`${name}:`) || k.startsWith(`${name}/`) || k.endsWith(`${name}::state`));
                if (mine.length) await AsyncStorage.multiRemove(mine);
              },
              dropKey: async (key) => { await AsyncStorage.removeItem(key); },
            },
          });
          if (forgot.ran) console.info(`[enrol] forgot the throwaway self: ${forgot.stores} store(s), ${forgot.keys} key(s)`);
        } catch { /* a clear that cannot run never blocks a launch */ }

        const deviceLogIo = backendSnapshotIo(
          sealedLocalBackend(createAsBackend({ AsyncStorage, scope: storageName('deviceLog') }), { scope: storageName('deviceLog') }),
        );
        const SEED_FLAG = storageName('firstBootSeeded');
        const alreadySeeded = await AsyncStorage.getItem(SEED_FLAG).catch(() => null) === '1';
        let eventSeq = 0;
        // THE STAGED START (shared startLine.js): stage 1, the first screen, read without the agent, decides the landing;
        // the agent (stage 2) starts at that decision, while the line moves on the native driver (afterStartLine, at most
        // START_LINE_AGENT_WAIT_MS), and hands the JS thread back at its phase edges (yieldToUi); the network (stage 3)
        // follows the agent inside bootAgentBundle.
        await afterStartLine();
        if (cancelled) return;
        bootMark('agent.boot');
        const b = await bootAgentBundle({
          // the agent's own lines (list and calendar defaults, task confirmations) in the person's language — as web
          t,
          // the boot's long stretches are cut at their phase edges: a tap, a layout and the cover's timers get the thread
          yieldToUi,
          // A message the hold queue GIVES UP ON must stop claiming "maybe received" (review, 2026-07-30).
          // `createSecureAgent` reports every drop; without a consumer the bubble kept the optimistic
          // state for a message that is gone — the one place the UI could say something untrue. App owns
          // the delivery map and hands the SAME instance to both shells, so writing here is web≡mobile by
          // construction. `failed` is an existing terminal state the bubble already renders with a retry.
          // The two give-up reports, from the ONE shared rule (web's circleApp.js calls the same).
          // This was an inline copy here and absent on web, which is how web ended up unable to say that
          // a message had been given up on.
          // ADMISSION + delivery, one opts object — EXTEND, never replace (web ≡ mobile; the same
          // membrane fragment both shells spread; the toggles wrote overrides for months while nothing
          // on the receive path read them).
          secureAgentOpts: {
            ...makeGiveUpConsumers({ deliveryMap: deliveryStateMapRef.current }),
            ...makeCircleMembraneOpts({
              overrideStore: makeMemberOverrideStoreRN(AsyncStorage),
              groupsIndex: circleGroupsIndexRef.current,
              policyStore: makeCirclePolicyStoreRN(AsyncStorage),   // the circle's `agents` policy (web the same)
            }),
          },
          // The per-user address-fallback setting, read LIVE (batch 4, web≡mobile) — a sync read off
          // the hook-fed cache, because the send path cannot await AsyncStorage per message.
          allowAddressFallback: () => deliverySettingsCacheRef.current.allowFallback === true,
          // Which kringen I share with a PERSON (2026-09-08, web parity), so a message with no circle —
          // a DM, a receipt — can ride a relay they are actually on instead of only my own. The same
          // index the membrane above enforces with; the roster feed keeps it live.
          circlesForPeer: (addr) => circleGroupsIndexRef.current.groupsFor(addr),
          // Persist the agent identity (chat + host vaults + pinboard
          // cache) to AsyncStorage so the NKN address — derived from the
          // identity keypair — stays stable across reboots (otherwise a
          // peer's cached peerAddr from a /share-my-contact QR breaks).
          asyncStorage: AsyncStorage,
          // The owner-root seed's key door — the OS keystore (Android Keystore / iOS Keychain
          // via expo-secure-store). The phrase itself is never persisted.
          secureStore: SecureStore,
          // the phone's screen lock, asked by the OS before the recovery phrase is shown (deviceLockPresence.js)
          localAuth: LocalAuthentication,
          // The restore-settings FLOW (web parity): the boot hooks only raise a flag — they fire
          // DURING boot, before the bundle exists, and the flow's first act is a waist call. The
          // modal (gated on the bundle state below) starts the declared flow, whose probe
          // re-branches; the old per-hook Alert chains are retired with the #44 dialogs.
          onSettingsKeyMismatch: () => setRestoreFlowPending(true),
          onSettingsConflicts: () => setRestoreFlowPending(true),
          // SILENT out-of-circle delivery — the writer thunk for the bundle's TIERED "shared with me" store
          // (received sealed copies mirror to the user's pod once signed in; local-only while null). Same
          // thunk the launcher's other tiered stores read (getCirclePodWriter → circlePodWriterRef.current).
          getSharedWithMePodWriter: getCirclePodWriter,
          // a JOINED circle's posture is not known until its policy arrives: the join marks it pending in the policy store
          markPolicyPending: (cid) => makeCirclePolicyStoreRN(AsyncStorage).markPending(cid),
          // S4 — multi-member sealing: route pinboard redeem/leave to the circle's producer.
          pinboardControlAgent: circleControlAgentRouter,
          // Cache-mode mirroring (RN parity): a pod-backed circle's store rides a cache-mode PseudoPod.
          provisionCircleMedium,
          // Settings pod-sync (RN parity with web circleApp): seal the parameter register's agent/circle params
          // to <pod>/basis/settings/… under the owner-derived key, so they open on the user's other devices.
          // Same shared factory + attachInner path realAgent already runs; mobile only supplies the pod
          // fetch + root, exactly like provisionCircleMedium above. Null fetch/root → factory returns null → local.
          // The membership rider: hand the device log so membership statements ride its lane.
          deviceLog: eventLogRef.current ?? undefined,
          deviceLogIo,          // the agent hydrates it once the content key exists — see the note there
          // the phone's model, recorded as this device's label when it is enrolled (the person's own device list)
          enrolDeviceName: () => Constants.deviceName ?? null,
          provisionSettingsMedium: async (strategy) => createSettingsPodMedium({
            fetch:   getCirclePodFetch(),
            podRoot: getActiveRealPodRouting()?.podRoot ?? null,
            strategy,
          }),
          // The owner's REGISTRY survives the device (web parity): AsyncStorage locally, and a
          // sealed mirror on the user's own pod under an opaque name when signed in.
          // NOT wrapped here on purpose: realAgent seals the registry itself, because it also owns the
          // pod mirror's strategy and the two must be the same key. Wrapping it again would seal twice.
          registryBackend: createAsBackend({ AsyncStorage, scope: storageName('agentRegistry') }),
          provisionRegistryMedium: async (strategy) => createRegistryPodMedium({
            fetch:   getCirclePodFetch(),
            podRoot: getActiveRealPodRouting()?.podRoot ?? null,
            strategy,
          }),
          onRegistryKeyMismatch: () => setRestoreFlowPending(true),
          // The personal history mirror's pod backend (parity with web circleApp): same pod, same
          // seal-to-self strategy; realAgent gates on the history.mirror switch (off by default).
          provisionHistoryMirror: async (strategy) => createHistoryPodMedium({
            fetch:   getCirclePodFetch(),
            podRoot: getActiveRealPodRouting()?.podRoot ?? null,
            strategy,
          }),
          // Connectivity Phase 3 — LIVE shared-pod key-custody seams (member-side), RN parity with web
          // circleApp. A shared/hybrid circle WITH a pod + group key seals→writes the pod + fans a ref
          // (pod-signal); catch-up range-queries→opens it. A no-pod circle keeps fan-out-full unchanged.
          pinboardCircleDataMove: circleSendDataMove,
          pinboardPodWrite:       circlePodWrite,
          podWebId: getCirclePodWebId,   // a pod-backed circle's redeem names this device's pod WebID to the admin
          // G11 — the no-pod key-event fan's transport (a REMOVE → rotation fans the new key to the
          // remaining members). The bundle injects its peer sender + skill dispatch at boot.
          // …and the same skill dispatch carries a circle file's bytes to the members (circleMedia.js)
          setKeyEventWiring: (wiring) => { setCircleKeyEventWiring(wiring); setCircleMediaCallSkill(wiring?.callSkill ?? null); },
          setWriteGate: setCircleWriteGate,
          boardSeal: boardSealFor(makeCirclePolicyStoreRN(AsyncStorage), t),   // a board write is sealed whichever door it came through
          // Extension mappings (feedback-extension) — load installed extensions from AsyncStorage at boot,
          // verify them against the base catalogue, and merge the accepted ones into the dispatch catalogue.
          mappingsStore:    asyncStorageMappingsStore(AsyncStorage),
          mappingsDeviceId: MAPPINGS_DEVICE,
          // Skip the demo seed on warm boot.  Saves ~2.5s of boot time.
          seedTasks:        !alreadySeeded,
          seedPinboardProfile: !alreadySeeded,
          seedPinboardPosts:   !alreadySeeded,
          publishEvent: (e) => {
            if (!e || typeof e !== 'object') return;
            const evt = {
              ...e,
              id: e.id ?? `mob-${Date.now()}-${(eventSeq += 1).toString(36)}`,
              ts: e.ts ?? Date.now(),
            };
            try { eventLogRef.current?.append?.(evt); } catch { /* defensive */ }
          },
        });
        if (cancelled) { b.dispose?.(); return; }
        dlog.boot('bundle ready (App)', {
          transport:  b.transport,
          appOrigins: [...b.catalogue.appOrigins],
          opCount:    b.catalogue.opsById?.size ?? 0,
        });
        // ε.1 — expose the bundle to the inbox's lazy-bound ingest
        // closure built above.  Must happen BEFORE the rehydrator
        // fires (next block) so the first ingest call sees callSkill.
        bundleRef.current = b;
        // the pod session may have been restored before this boot: open its door now ('podSessionReady', idempotent)
        openPodSessionDoor({ bundle: b, writer: circlePodWriterRef.current });
        // The Nearby room confirms landed asks/cards/chat/invites with the SAME receipt chat uses, and
        // counts receipts on the SAME delivery map — no second receipt path (nearbyRoomBinding.js).
        try {
          b.nearbyRoom?.setLandedHook?.((info) => chatReceiptSenderRef.current?.(info));
          b.nearbyRoom?.setDeliveryMap?.(deliveryStateMapRef.current);
        } catch { /* the room works without receipts */ }
        // Register-backed surface preference (the device-params consolidation): bind the booted
        // agent into the module store, which hydrates the cached value from the register.
        attachSurfacePrefAgent(b.agent);
        // Same for the theme (the register is the authority; the AsyncStorage key stays the
        // pre-boot paint cache — the attach reconciles cache←register through the provider).
        attachThemeAgent(b.agent);
        // Relay-URL reconcile (register = authority; the bare key is the pre-boot connect cache):
        // adopt a differing register value into the cache and reconnect live.
        (async () => {
          try {
            const reg = b.agent?.getParamValue?.('relay.url');
            const io = asyncStorageRelayIo(AsyncStorage);
            const cached = resolveRelayUrl(await io.load(), '') || '';
            if (typeof reg === 'string' && reg && reg !== cached) {
              await io.save(reg);
              await b.reconnectPeer?.();
            }
          } catch { /* the cache stands — the next explicit set converges both */ }
        })();
        // #36 — apply the persisted chat-retention (from the parameter register, hydrated at agent boot) to the
        // shared eventLog, parity with web circleApp. Reads via callSkill('params',…) (the bundle exposes it).
        b.callSkill?.('params', 'get-param', { key: 'retention.chatDays' })
          .then((r) => eventLogRef.current?.setRetention?.(retentionFromDays(r?.value)))
          .catch(() => { /* defaults stand */ });
        // web ≡ mobile: same attach as circleApp.js — the roster feed fills the membrane's index.
        if (b?.agent) b.agent._circleGroupsIndex = circleGroupsIndexRef.current;
        bootMark('agent.ready');
        setBundle(b);
        // Ask once, after the reload the ceremony asked for — but only after a RESTORE (web parity): an add-a-device
        // from an offer is not one (the offer brings the circles; "your circles are not here" would be wrong). The
        // stash is read here, before ChatScreen consumes it; the note is dropped without the flow for an add.
        if (b?.agent?.restorePending?.()) {
          pendingEnrollOffer(AsyncStorage).catch(() => null).then((offer) => {
            if (restoreFinishApplies({ restorePending: true, offerPending: !!offer })) setRestoreFinishPending(true);
            else b.agent.dismissRestorePending?.().catch?.(() => {});
          });
        }
        // Mark the first-boot seed as done so the next launch skips it.
        // Fire-and-forget; failures are non-fatal (next launch re-seeds,
        // which is harmless because realAgent's listOpen probe is the
        // outer guard).
        if (!alreadySeeded) {
          AsyncStorage.setItem(SEED_FLAG, '1').catch(() => { /* non-fatal */ });
        }
      } catch (err) {
        dlog.warn('boot failed (App)', err?.message ?? err);
        if (!cancelled) { setBootError(err?.message ?? String(err)); setBootFailure(err ?? null); }
      }
    })();
    return () => { cancelled = true; };
  }, [firstRun, bootAttempt]);

  // before the first screen is known: the start's logo, as Android's own start drew it (the cover follows the phone's
  // light or dark here; the person's look comes with the theme provider)
  if (!localeReady) return <StartLineCover />;
  if (firstRun === 'checking') return <StartLineCover />;   // probe still in-flight
  if (firstRun === 'show') {
    return (
      <SafeAreaProvider>
        <StatusBar style="auto" />
        <FirstRunWelcomeScreen onDoor={dismissFirstRun} onRestore={startRestore} />
      </SafeAreaProvider>
    );
  }
  if (firstRun === 'removefailed') {
    return (
      <SafeAreaProvider>
        <StatusBar style="auto" />
        <RestartRequiredScreen visible removalNotFinished />
      </SafeAreaProvider>
    );
  }
  if (firstRun === 'restart') {
    return (
      <SafeAreaProvider>
        <StatusBar style="auto" />
        <RestartRequiredScreen visible />
      </SafeAreaProvider>
    );
  }
  if (firstRun === 'startover') {
    return (
      <SafeAreaProvider>
        <StatusBar style="auto" />
        <MnemonicEntryScreen onSubmit={submitStartOver} onCancel={cancelStartOverPage} />
      </SafeAreaProvider>
    );
  }
  if (firstRun === 'restore') {
    return (
      <SafeAreaProvider>
        <StatusBar style="auto" />
        <MnemonicEntryScreen onSubmit={submitMnemonic} onCancel={cancelRestore} />
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <StatusBar style="auto" />
      {/* Reactive display theme (systeem / licht / donker). The provider reads the
          stored preference, resolves 'system' against the live OS scheme, and
          re-renders on change — the My-data toggle recolours render-time readers live. */}
      <ThemeProvider>
      {/* Every touch is noted for the shared act state (actState.js): only an act begun right after one paints its
          pending · done · failed — background work through the same waist paints nothing. `false`: the touch goes on. */}
      <View style={styles.root} onStartShouldSetResponderCapture={() => { bundleRef.current?.actState?.noteInteraction?.(); return false; }}>
        {/* ChatScreen stays mounted (peer-wiring keeps routing
            inbound DMs / mesh) but is visually hidden behind the launcher
            overlay.  No "← chat" route reveals it; chat now lives inside
            the circle view as the CONVERSATION tab.
            The styles.hiddenChat below uses absolute positioning so the
            ChatScreen is mounted + peer-wired but never visible. */}
        <View style={styles.hiddenChat} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <ChatScreen
            // A join completed in THIS shell (the invite-link path) must reach the launcher's list.
            onCirclesChanged={onCirclesChanged}
            onContactLink={onContactLink}
            bundle={bundle}
            bootError={bootError}
            eventLog={eventLogRef.current}
            chatStoredReceipt={(info) => chatReceiptSenderRef.current(info)}
            addressesLearned={() => fallbackOfferRef.current?.recheck()}
            deliveryStateMap={deliveryStateMapRef.current}
            circleRecipePendingStore={circleRecipePendingStoreRef.current}
            circleRecipeDedup={circleRecipeDedupRef.current}
            circlePolicyLane={circlePolicyLaneRef.current}
            sessionRef={sessionRef}
            onSessionChanged={refreshCirclePodWriter}
            onPodAuthReady={setPodAuth}
          />
        </View>
        <CircleLauncherScreen
          bundle={bundle}
          bootError={bootError}
          bootFailure={bootFailure}
          onRetryBoot={retryBoot}
          onStartOver={startOver}
          storedRefusal={storedRefusal}
          unreadableStores={unreadableStores}
          onDismissStoredRefusal={dismissStoredRefusal}
          deliveryStateMap={deliveryStateMapRef.current}
          registerCircleBotSink={registerCircleBotSink}
          onAcceptFallback={acceptFallbackOffer}
          // Bumped when a circle is joined/created from another surface → the launcher reloads its list.
          circlesRevision={circlesRevision}
          // a contact card opened as a link, handed over by the hidden ChatScreen: the launcher opens its add sheet
          contactLink={contactLink}
          onContactLinkDone={onContactLinkDone}
          // the first open's door, run once the launcher is up (the welcome chose it before the first boot)
          firstOpenDoor={firstOpenDoor}
          onFirstOpenDoorDone={() => setFirstOpenDoor(null)}
          // bumped by a screen outside the launcher that sends the person to the connection points (the restore finish)
          openPointsRequest={openPointsRequest}
          sessionRef={sessionRef}
          podAuth={podAuth}
          eventLog={eventLogRef.current}
          circleRecipePendingStore={circleRecipePendingStoreRef.current}
          circlePolicyLane={circlePolicyLaneRef.current}
          /* no onBack (no chat shell to fall back to) +
             no onChatRoute (the circle view IS the chat, no route). */
        />
        {/* The act the person just took: pending · done · failed, one shared strip for every op (web parity: cc-act-state). */}
        <ActStateBar store={bundle?.actState ?? null} />
        <RestoreFlowModal
          visible={restoreFlowPending && !!bundle}
          callSkill={bundle?.callSkill}
          onClose={() => setRestoreFlowPending(false)}
          onPhrase={startRestore}
        />
        <RestoreFinishModal
          visible={restoreFinishPending && !!bundle}
          callSkill={bundle?.callSkill}
          onClose={() => setRestoreFinishPending(false)}
          // no connection point after a restore: the finish screen's button opens the launcher's connection points
          onOpenPoints={() => setOpenPointsRequest((n) => n + 1)}
        />
        {/* the confirm gate's question, in the shared window (any screen's runConfirmGate hands it windowConfirmPresenter) */}
        <ConfirmWindowHost />
        {/* last, over everything: the stop after a restart-required result — no close, no input */}
        <RestartRequiredScreen visible={restartStop} />
        {/* the start: the logo until the first screen is there, then its line becomes the tab bar's edge */}
        <StartLineCover />
      </View>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  // ChatScreen is kept mounted for its peer-wiring side-effect
  // but parked off-screen so it never paints over the launcher.  An
  // alternative is `display: 'none'` but RN can lose layout in that
  // path on some platforms; absolute-zero-size + pointerEvents=none is
  // the proven invisible-but-mounted recipe.
  hiddenChat: {
    position: 'absolute',
    top: 0, left: 0,
    width: 0, height: 0,
    overflow: 'hidden',
  },
});
