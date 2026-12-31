// One circle's screen (chat, tabs, screen panels), opened from CircleLauncherScreen.js.
import { storageName } from '../../../../basis/src/v2/storageRegister.js';   // every storage name from the one register
import Btn from './Btn.js';
import PartWindow from './PartWindow.js';
import { MenuRow, ScreenHeader, CircleTabs } from './Parts.js';
import { moreMenuRows, attachMenuRows, messageMenuRows } from '../../../../basis/src/v2/menuWindows.js';
import { GOVERNANCE_OPEN_ACTION } from '../../../../basis/src/v2/governanceNotices.js';
import { TRANSPORT_MODES } from '../../../../basis/src/v2/circleSettingsControls.js';   // the one list of transport modes
import { noticeWants } from '../../../../basis/src/v2/noticeSettings.js';
import { readCircleCardFile } from '../../../../basis/src/v2/circleFileView.js';   // a card's file: the receiver's type and name
import { openFileWithPhone, fileOpenWords } from '../../core/fileSave.js';
import { chunkBubble } from '../../../../basis/src/v2/chunkBubble.js';
import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { View, Text, Pressable, ScrollView, Modal, findNodeHandle, Image } from 'react-native';
import { useTheme } from './themeContext.js';
import DeliveryChip from '../../rn/DeliveryChip.js';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  loadCircleItems, normalizeCircleMembers, oneToOneBotLabel, isFeatureEnabled, composerGate,
  defaultViewModeFromPolicy, chatRows, mutedActorSet, agentActivityRows, actionsForStreamRow,
  conversationKindsOf, sendersToPlace, CHAT_KIND, eventCircleId, MEMBERSHIP_LANE, itemKindChip,
  buildTaskRows, taskStatusShown, taskRowItem, transportsStatusLine, buildCircleTabs, DEFAULT_CIRCLE_TAB,
  featureTabId, featureForTabId, getActiveRecipe, materializeRecipe, materializeBlock, createAppDeliveryMap,
  circleChatMessageEvent, makeCircleLookup, beginFollowUp, beginFormFollowUp, completeMultiFieldFollowUp,
  circleReplyText, circleReplySaid, scopeCatalogueToApps, parseInput, resolveDispatch, runDispatch,
  scopeReadyDispatch, executeBulkDispatch,
} from '@onderling-app/basis';
import { followCircleChanges } from '../../../../basis/src/v2/followCircleChanges.js';   // the open Tasks tab follows its circle (the Lists tab's way)
import { embedButtonsForReply, embedsFromReply } from '../../../../basis/src/v2/replyEmbeds.js';
import { embedChipsOf, embedTypeLabelKey, shortRef, screenForEmbedType } from '../../../../basis/src/v2/embedChips.js';
import { buildManifestsByOrigin } from '../../core/composeManifests.js';
// D / Surface 2 — the detail ACTION BAR roster, projected from manifest.actions
// via the shared selector (web≡mobile; NOT a hand-written ⋯-menu list).
import { circleActionsMobile } from '../../../../basis/src/v2/actionProjection.js';
import { basisManifest } from '../../../../basis/src/index.js';
// S6.B/C — open-screen surface + per-circle gate (shared with web).
import { isAppSurfaceEnabled } from '../../../../basis/src/v2/appFeature.js';
import { effectiveCapabilities, checkCapability } from '../../../../basis/src/v2/capabilityGate.js';
import { gateRefusalKey } from '../../../../basis/src/v2/circleActGate.js';   // a refusal's words, the same for a typed line and a tap
import { buildCapabilityMatrix } from '@onderling/app-manifest';
// S6.C — per-user surface preference (inline / screen / minimal), shared selector + the mobile store.
import { selectSurfaceButtons } from '../../../../basis/src/v2/surfacePref.js';
// "only you" vs "whole circle" — message scope (data property; the badge renders it).
import { scopeForReply } from '../../../../basis/src/v2/messageScope.js';
import { buildFindExtras } from '../../../../basis/src/v2/offeringFit.js';
import { surfacePrefStore } from '../../core/surfacePrefStore.js';
import MultiFieldFormBubble from '../../rn/MultiFieldFormBubble.js';   // 2+-field inline form (parity with web)
import { addressesBot, stripBotTag } from '../../../../basis/src/v2/circleDispatch.js';
import { createPeek } from '../../../../basis/src/v2/circlePeek.js';
import { doorOnly } from '../../../../basis/src/ownActions.js';   // the door a turn came through, and only that, down to the waist
import { createAssistantEngine } from '../../../../basis/src/v2/assistantEngine.js';
import { followUpClaim } from '../../../../basis/src/v2/assistantFollowUp.js';
import { revealedMemberLabel } from '../../../../basis/src/v2/circleViewAs.js';
import { labelShown } from '../../../../basis/src/v2/personLabel.js';
import { resolveCircleLlm } from '../../../../basis/src/v2/llmPicker.js';
import { parseCircleBuiltin } from '../../../../basis/src/v2/circleComposerBuiltins.js';
import { createComposerCommands } from '../../../../basis/src/v2/composerCommands.js';
import { HELP_CIRCLE_ID, helpCircleRoster } from '../../../../basis/src/v2/helpCircle.js';
import { alphaViewModes, alphaViewMode } from '../../../../basis/src/v2/alphaSurface.js';
import { chatComposerVisible } from '../../../../basis/src/v2/circleTabs.js';
import { circleViewHead } from '../../../../basis/src/v2/circleHead.js';
import { CHAT_LINE_LOOK } from '../../../../basis/src/v2/uiParts.js';
import { chatLineFoot, chatLineFace, chatLineFile } from '../../../../basis/src/v2/chatLine.js';
import { buildOnboardingTemplate } from '../../../../basis/src/v2/onboardingTemplate.js';
import { startGuidedSetup } from '../../../../basis/src/v2/guidedSetup.js';
import { onboardingTurn, answerOnboarding, parseOnboardingAction } from '../../../../basis/src/v2/onboardingChat.js';
import { botIsAddressed, namesAFunctionMember } from '../../../../basis/src/v2/botAddress.js';
import {
  routeHelpMessage, helpTopicChips, resolveHelpTopic, parseHelpAction, helpConsentAction, helpLlmLabelKeys,
} from '../../../../basis/src/v2/helpChat.js';
// #38 — the DEDICATED help-answer LLM path (shared with web): a freeform layer-2 ask is ANSWERED, grounded
// in the kaartjes, instead of routed through the tool-selection prompt (→ null → fallback).
import { answerHelpViaLlm } from '../../../../basis/src/v2/help/helpLlm.js';
import { helpCardsDeck as helpDeck } from '../../../../basis/src/v2/help/helpCards.js';   // the site's cards + the app's how-to cards
import { makePickerFetcher } from '../../../../basis/src/forms/pickerChoices.js';
import OpPageModal from './OpPageModal.js';
import {
  attachEntriesFor, attachEntryForType, attachFormOp, attachEntryArgs, attachEntryPinnable,
} from '../../../../basis/src/v2/attachEntries.js';
import { cardForCreatedItem, composerArgs } from '../../../../basis/src/v2/createdCard.js';
import { computeEmbedButtons } from '../../../../basis/src/core/embedButtons.js';
import { pickRowText } from '../../../../basis/src/v2/rowText.js';
import { makeOpAvailability, adminStateOf } from '../../../../basis/src/v2/opAvailability.js';
import { composerReplyToStream } from '../../../../basis/src/v2/composerReply.js';
import { cardSummary } from '../../../../basis/src/v2/cardSummary.js';
import { useItemDeliveryOf } from '../../core/itemDelivery.js';   // the line under an item written here that has not left
import ItemDeliveryLine from '../../rn/ItemDeliveryLine.js';   // the lists + basis's ops on the waist, composed once
import { recentCircleTurns } from '../../../../basis/src/v2/circleMemory.js';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { createAsBackend } from '@onderling/react-native/pseudo-pod-adapter';
import { sealedLocalBackend, onShellContentSeal } from '../../../../basis/src/v2/localStoreSeal.js';   // every local store seals at rest — one shared call, web ≡ mobile
import { resolveCircleEmbedder } from '../../../../basis/src/v2/embedPicker.js';
// Telling someone the circle became theirs. The decision (WHO is told, and whether they have
// signed for it yet) is shared; the shell only paints the line and carries the button.
import { caretakerNotice } from '../../../../basis/src/v2/caretakerNotice.js';
import { interpretToCommand } from '../../../../basis/src/v2/interpretCommand.js';
import { scopePinboardCallSkill } from '../../../../basis/src/v2/circlePinboardScope.js';
import { sealedAnswer } from '../../../../basis/src/v2/circlePodProducer.js';
import { getCircleMediaComposition } from '../../core/circleMedia.js';
import { openCircleFilePicker, encodePickedImage } from '../../core/mediaPicker.js';
import { buildMediaCardModel } from '../../core/mediaCardModel.js';
import { circleFileMessage } from '../../../../basis/src/core/handlers/mediaEmbed.js';
import { resolveSealedThumbUri } from '../../core/mijHost.js';
import FaceView from './FaceView.js';
import {
  getCircleSealStrategy, seedCircleRosterFor, getCirclePodFetch, getCircleActorWebId,
} from '../../core/circlePods.js';
import CircleMandatePicker from './CircleMandatePicker.js';
import { createClarifyingDispatch } from '../../../../basis/src/v2/clarifyingDispatch.js';
import { runConfirmGate, windowConfirmPresenter } from '../../core/confirmDispatch.js';
import { createUserLlmDefaultStore, asyncStorageUserLlmIo } from '../../../../basis/src/v2/userLlmDefault.js';
import { buildUserLlmRuntime, circleRoutesOf } from '../../../../basis/src/v2/userLlmRuntime.js';
import { circleAssistantReply, sendOnceLine } from '../../../../basis/src/assistant/circleWords.js';
import { t, lang } from '../../core/localisation.js';
import { makeMemberOverrideStoreRN } from '../../core/circleStoresRN.js';
// the mobile list-screen surface (web≡mobile).
import CircleListScreen from './CircleListScreen.js';
// D-mig-mobile-1b — list-screen config is now SOURCED from the projected manifest
// section (shared `sectionForScreen`), mirroring web 1b. The old hardcoded
// list-screen literal is retired: each screenId resolves to `{section, appOrigin}`
// over the composed manifests, and the section's dataSource/labelField/categoryField/
// searchFields drive the fetch + render — no per-shell duplication (invariant #1/#3).
import { sectionForScreen } from '../../../../basis/src/v2/pageProjection.js';
import {
  screenPanelContext, drilldownForScreen, selectionContextFor, fetchScreenItems, itemsFromReply,
  recordFromReply,
} from '../../core/screenPanelDrilldown.js';
import CircleRecordScreen from './CircleRecordScreen.js';
import { sendOfferingAsk } from '../../../../basis/src/v2/offeringAskForm.js';   // Ask on a member's card
import { askMatchThreadId } from '../../../../basis/src/v2/askMatches.js';
import CircleMemberCardScreen from './CircleMemberCardScreen.js';   // §2 — member-persona card + self-view
import CircleScreenView from './CircleScreenView.js';
import { appendCircleLine, fanCircleLine } from '../../../../basis/src/v2/circleLine.js';
import CircleNoticeboard from './CircleNoticeboard.js';
import CircleListsScreen from './CircleListsScreen.js';   // composable lists (web≡mobile)
import { createOpenDecisions } from '../../../../basis/src/v2/openDecisions.js';
import { FALLBACK_OFFER_ACTION } from '../../../../basis/src/v2/addressFallback.js';
import { useSheetCap, SHEET_SCROLL } from './sheetCap.js';
import ThemedTextInput from './ThemedTextInput.js';   // every text input's colours come from the theme (lint-themed-inputs)
import { makeStyles } from './circleLauncherStyles.js';
import { actionFrequency } from './circleActionFrequency.js';
import {
  CIRCLE_LLM_BASEURL, CIRCLE_LLM_POLICY, CIRCLE_LLM_APPS, CIRCLE_LLM_MODEL, CIRCLE_EMBED_BASEURL,
  CIRCLE_EMBED_MODEL, CIRCLE_LLM_TIMEOUT_MS, CIRCLE_BOT_NAME,
} from './circleLlmEnv.js';
import PersonaEditor from './PersonaEditor.js';

// F-retrieve persistence (web parity): one app-level StorageBackend for the
// circle-bot RAG vector index, scoped per-circle inside the retriever to
// private/state/search-index/circle-rag/<circleId>/ (never sharing/ — invariant
// #7). Same @onderling/pseudo-pod substrate the circle pods run on (see
// src/core/circlePods.js). Since 2026-07-08 it is AsyncStorage-PERSISTENT on
// device (createAsBackend over the RN AsyncStorage) so embedded vectors survive a
// restart instead of re-embedding — mirrors web's IndexedDB wiring; falls back to
// in-memory when AsyncStorage is unusable (tests use a Map-backed stub, so this
// path is exercised there). The remaining path — a real signed-in Solid pod —
// stays the live-pod tail.
const circleSearchVectorStore = (AsyncStorage && typeof AsyncStorage.getItem === 'function')
  ? sealedLocalBackend(createAsBackend({ AsyncStorage, scope: storageName('circleRag') }), { scope: storageName('circleRag') })
  : createMemoryBackend();

// D1 (§5A) — in-memory fallback recipe (just the Veel-gebruikt row) for a
// circle with no authored screen.  Never persisted.
const DEFAULT_SCREEN_RECIPE = Object.freeze({
  // #16 — quick-actions + the noticeboard (circle noticeboard via pinboard listOpen), so a
  // screen-landing circle surfaces the open posts even with the chat tab hidden.
  id: '__default__', name: '', blocks: [
    { id: 'qa-default', type: 'quickActions', config: { limit: 4 } },
    { id: 'nb-default', type: 'noticeboard',  config: { limit: 8 } },
  ],
});

// circle content view. Replaces the action-grid
// scaffolding as the per-circle landing surface.  Admin actions
// (Settings, Mine, ViewAs, …) collapse into a `⋯` overflow menu in the
// header, gated on the Functies axis (same gates the old grid used).
// B (circle bot) — the one-line circle-bubble reply text is now the SHARED `circleReplyText` (verb-aware
// Added:/Completed: phrasing); web + mobile use it so add/complete no longer read identically.

function CircleDetail({
  // this device knows no relay: the composer says the message waits (the relay question's predicate, web parity)
  noRelay = false,
  // the phone's ONE governance binding: which decisions are still open here (openDecisions.js)
  governance = null,
  // "Pin to +" on an attach entry (`onPinEntry(entry)`), and a bookmark opened from the "+" sheet (`openOp`: that op's
  // form, run once the circle's menu has resolved, then `onOpenOpDone()`)
  onPinEntry = null, openOp = null, onOpenOpDone = null,
  // the self this device is in this circle (a persona's circle is the persona's): whose drivers it reads
  selfProfileId = 'default',
  // the self's ref in a circle (`agent.circleSelf(cid).webid`) — one function, not the bundle; null → the device's ref
  selfIn = null,
  circle, items, resolveSkill, rawCallSkill, catalogue: rawCatalogue, policy, override = null, myListTasks = [],
  // the circle's policy as it is now (one function, not the store): read at each scoped write
  policyNow = null,
  deliveryStateMap = null,
  registerCircleBotSink = null,
  onAcceptFallback = null,
  // The chat lane's sign-the-appended-entry hook (`agent.chatRail.signEntry`) — threaded narrowly, the
  // file's style: the fan needs one function, not the whole bundle.
  signChatStatement = null,
  // Reads this circle's verified membership statements (one function, not the bundle). Absent → the
  // removal line still says something true, it just cannot name who did it.
  readMembershipStatements = null,
  // The members this device has no address for past the re-tell window (one function, not the bundle): said on their row.
  unreachableMembersOf = null,
  eventLog,
  circles = [],
  recipeStore = null, circleStoreFor = null, onCircleChanged = null, onPinboardEvent, emitMemberProps, disclosureShareMemo = null, resealMediaForCircle = null, profilePicture = null, coreIdentity = null,
  onCircleControl = null, circleTransport = null,
  // Task #13 — onboarding first-run flags (shared store) + the create-flow handoff.
  onboardingFlags = null, onCreateCircle = null,
  onBack, onSettings, onViewAs, onAdvisor, onSkills, onFiles, onRules, onRecipes, onAdmin, onLists, onShare, onInvite, onGovernance, onReportMember, onReportPost, onReportMessage,
  // A reply to a post persists into (and opens) the poster's contact thread — the launcher owns both.
  contactChannel = null, askOffering = null, notePeer = null, identityOf = null, onOpenContact = null,
  // a circle an admin removed this person from: the close (`dismissRemovedCircle`), offered where the composers were
  onCloseRemoved = null,
}) {
  const sheetCap = useSheetCap(0.85);   // the panels' card cap in window pixels (sheetCap.js)
  const theme = useTheme();
  const insets = useSafeAreaInsets();   // clear the status bar so the header bar is fully tappable
  const styles = useMemo(() => makeStyles(theme, insets), [theme, insets]);
  // Part D — scope the bot/suggest catalogue to the circle's apps: drops basis's infra ops (/me etc.)
  // that the circle bot can't run (they threw `circle.bot.failed`) and keeps them out of the suggest list.
  const catalogue = useMemo(
    () => (rawCatalogue ? scopeCatalogueToApps(rawCatalogue, policy?.apps) : rawCatalogue),
    [rawCatalogue, policy],
  );
  // S6.A — {appOrigin → manifest} for computing inline buttons on bot replies.
  const manifestsByOrigin = useMemo(() => buildManifestsByOrigin(), []);
  // the manifest sources the capability gate reads (deduped; web≡mobile with circleApp.baseSources).
  const capabilitySources = useMemo(
    () => [...new Set(Object.values(manifestsByOrigin))].map((manifest) => ({ manifest })),
    [manifestsByOrigin],
  );
  // the member-override store (per-circle opt-outs) that the capability matrix reads.
  // CircleDetail is a separate component from the outer CircleLauncherScreen, so it needs its own
  // handle; the store is a stateless AsyncStorage wrapper, so a second instance is free.
  const overrideStore = useMemo(() => makeMemberOverrideStoreRN(AsyncStorage), []);
  // Per-circle pinboard restructure (parity with web circleApp.js `pinboardCall`): the
  // noticeboard + screen noticeboard block call the raw 3-arg `callSkill('pinboard', …)`
  // directly, bypassing scopeReadyDispatch — so scope them to THIS circle here.
  // Writes get the circle id as the pinboard scope key; list reads are filtered to the
  // circle. One shared agent, per-circle scope key (NOT N agents). NB: the 3-arg raw
  // dispatch is the `rawCallSkill` PROP (the parent's `bundle.callSkill`) — `bundle`
  // is not in scope in this component.
  // Sealed media (2026-07-11): thread THIS circle's media gateway into the wrapper (4th arg,
  // web parity with circleApp.js `getPinboardMedia`) so a noticeboard image attachment seals + rides
  // the SAME `{type:'media'}` blob pointer basis's own circle chat images use — one
  // circle's gateway per wrapper ⇒ per-circle by construction (no cross-seal). A p0/p1 circle
  // resolves no composition → the wrapper refuses attachments (sealed-only) and the 📎 hides.
  const getPinboardMedia = useCallback(async () => {
    const comp = await getCircleMediaComposition(circle?.id, policy);
    return (comp && comp.mediaGateway)
      ? { mediaGateway: comp.mediaGateway, localActor: getCircleActorWebId() || 'me', t }
      : null;
  }, [circle?.id, policy]);
  const pinboardCall = useMemo(
    () => scopePinboardCallSkill(
      rawCallSkill, circle?.id, (p) => getCircleSealStrategy(circle?.id, p ?? policy), getPinboardMedia,
      // the policy as it is at each write (a joined circle's policy lands after the screen was built) — web parity
      { sealed: (p) => sealedAnswer(p ?? policy), policyNow: typeof policyNow === 'function' && circle?.id ? () => policyNow(circle.id) : null },
    ),
    [rawCallSkill, circle?.id, policy, getPinboardMedia, policyNow],
  );
  // Resolve this circle's sealed-media composition for the noticeboard: gate the 📎 affordance
  // (null for p0/p1 → hidden, web parity `circleMedia ? ... : null`) + open sealed full images on
  // tap. Async: the seal strategy rides the pod producer; null until it resolves and FOREVER for
  // p0/p1 (sealed-only, no unsealed upload fallback).
  const [circleMedia, setCircleMedia] = useState(null);
  useEffect(() => {
    let alive = true;
    setCircleMedia(null);
    getCircleMediaComposition(circle?.id, policy).then((m) => { if (alive) setCircleMedia(m || null); });
    return () => { alive = false; };
  }, [circle?.id, policy]);
  // A member's released picture, opened with this circle's key — the members rows (the card has its own).
  const resolveMemberFace = useCallback((ref) => resolveSealedThumbUri(ref, circleMedia?.mediaGateway?.opener), [circleMedia]);
  // Seed a sealed circle's group-key roster with members who joined before the producer
  // was live (web parity with showCircle). Best-effort; no-op for unsealed circles.
  useEffect(() => {
    if (circle?.id && typeof rawCallSkill === 'function') {
      seedCircleRosterFor({ circleId: circle.id, policy, callSkill: rawCallSkill }).catch(() => {});
    }
  }, [circle?.id, rawCallSkill, policy]);
  // Functies-axis gating for the overflow menu items now rides the
  // projection: the shared `circleActionsMobile` selector evaluates each
  // action's `requires` gate against `policy` (see the ⋯-menu render below).

  // circle stream rows scoped to this circle (chat-style).
  // EventLog has no subscribe seam yet; bumping `streamTick` after
  // local appends forces the memo to re-pull.
  const [streamTick, setStreamTick] = useState(0);
  // A CHAT projection: the log's silent system lane (the `roster-updated` pull-me and
  // friends) never surfaces here; the cross-circle Stream tab is the firehose. Web parity.
  // The conversation shows what THIS circle chose — its admin setting, else its template's, else the
  // permissive default (`conversationKinds.js`, web≡mobile). A filter, never a data change: turning a kind
  // back on brings its history with it.
  // Decision 3 (2026-07-29) — read both fields from the POLICY, which is where a create now writes them.
  // They were only ever read off the circle record, where nothing put them, so every circle resolved to
  // the permissive default no matter which template made it. The circle record is still
  // consulted as a fallback, for a circle whose kind arrived by some other route.
  // `policy` — CircleDetail's own prop name for it. This block was written against `selectedPolicy`, which
  // is the LAUNCHER's state variable (it is what gets passed down as `policy`), so inside this component the
  // name resolved to nothing and opening a circle threw `Property 'selectedPolicy' doesn't exist`. It never
  // showed up because the render already died one prop earlier on `onAcceptFallback`; two crashes stacked in
  // the same render, both from a name that reads perfectly plausibly in the file it sits in.
  const allowedKinds = useMemo(() => conversationKindsOf({ policy, circle }),
    [policy?.kind, policy?.conversationKinds, circle?.kind, circle?.conversationKinds]);
  // Declared HERE (not with the entrust/MEMBERS blocks below) because the rows memo reads them: the
  // viewer signals gate the owner-only entrust action AND the reveal-gated sender labels, and the
  // roster is what the labels resolve against. The circle roster via listGroupMembers (web≡mobile);
  // null = not loaded yet, [] = loaded empty. Loads at circle OPEN (batch 4): the chat tab needs it
  // for sender labels the moment it paints, not first when MEMBERS is opened.
  const [mandateViewer, setMandateViewer] = useState({ viewerWebid: null, isAdmin: null });   // isAdmin null until the roster answers
  const [tabMembers, setTabMembers] = useState(null);
  const [unreachable, setUnreachable] = useState(() => new Set());
  // The RAW rows the same load returns. `normalizeCircleMembers` is the member-list projection and
  // drops the acknowledgement flag; the caretaker notice is the one reader that needs it.
  const [rosterRows, setRosterRows] = useState(null);
  const [mutedActors, setMutedActors] = useState(new Set());   // the person-mute hide set (web parity)
  // "A decision opened" only while it is open: read at open, and again when a decision or the membership moves (web parity)
  const [openDecisions, setOpenDecisions] = useState(null);
  useEffect(() => {
    setOpenDecisions(null);
    if (!circle?.id || !governance) return undefined;
    let alive = true;
    const reader = createOpenDecisions({ governance: () => governance, circleId: circle.id, onChange: (ids) => { if (alive) setOpenDecisions(ids); } });
    const stop = reader.follow(eventLog);
    reader.refresh();
    return () => { alive = false; stop(); };
  }, [circle?.id, governance, eventLog]);
  const rows = useMemo(() => chatRows({
    events:    eventLog?.query ? eventLog.query({ excludeMuted: true }) : [],
    circles,
    circleId:  circle?.id ?? null,
    kinds:     allowedKinds,
    // Membership + governance notices are RENDERED from the log by the shared projection (web≡mobile by
    // construction); `wants` is the person's per-kind setting (decision 4: circle default, private override).
    t,
    wants: noticeWants({ policy, override }),
    // Sender labels through the reveal ladder (batch 4, web≡mobile): the projector stamps
    // `senderLabel`/`senderLabelKey`, the view only paints. `tabMembers` is null until the
    // circle-open roster load resolves — rows stay unstamped for that window, never a wire name.
    members:   tabMembers,
    // The person-mute HIDE filter (mute lands + hides; unmute restores — the sitting's rule).
    excludeActors: mutedActors,
    openDecisions,
    viewerId:  mandateViewer.viewerWebid ?? null,
    policy:    policy?.revealPolicy ?? 'pairwise',
  }), [eventLog, circles, circle?.id, allowedKinds, streamTick,
    tabMembers, mutedActors, mandateViewer, openDecisions, policy]);
  // Conversation memory — a ref so the bot reads the LATEST rows without re-creating.
  const rowsRef = useRef(rows);
  rowsRef.current = rows;

  // δ.2 — per-message delivery state.  Lives in a ref so the map is
  // stable across renders; we bump `deliveryTick` (a state value the
  // bubble render reads through `deliveryStateFor`) to force re-renders
  // when state flips.  The map itself isn't deps-tracked.
  const deliveryStateMapRef = useRef(null);
  const [expandedBubbles, setExpandedBubbles] = useState(() => new Set());   // bot bubbles whose long text is fully shown
  const toggleBubble = useCallback((id) => setExpandedBubbles((prev) => {
    const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n;
  }), []);
  const lastCircleListingRef = useRef(null); // { appOrigin, items } from the last list reply, for bulk "/done all"
  const streamScrollRef = useRef(null);     // the Conversation viewport — kept at the newest bubble (see the ScrollView)
  // Prefer the SHARED map from App.js — inbound receipts land there. The local fallback keeps older
  // callers/tests working, but a private map here means receipts advance a state no bubble reads.
  if (deliveryStateMapRef.current == null) {
    deliveryStateMapRef.current = deliveryStateMap ?? createAppDeliveryMap();
  }
  const [deliveryTick, setDeliveryTick] = useState(0);
  // …and REDRAW when something else writes to that map. The send path bumps the tick itself (it owns the
  // `onChange` hook), so an inbound RECEIPT was the one writer with nothing to announce it: the receipt
  // arrived, the map advanced to `stored`, and the bubble kept saying "maybe received" until an unrelated
  // render happened to repaint it. The map has had `subscribe` since δ.2; nobody had used it.
  // Unconditional here (web narrows to `stored`): a tick is a cheap React state bump rather than a DOM
  // rebuild, and App.js writes `failed` into this same map from outside this screen with no other hook.
  useEffect(() => deliveryStateMapRef.current?.subscribe?.(() => setDeliveryTick((n) => n + 1)), []);
  const deliveryStateFor = useCallback((msgId) => {
    // eslint-disable-next-line no-unused-expressions
    deliveryTick; // read tick so memoised consumers re-evaluate on bumps
    return deliveryStateMapRef.current.get(msgId);
  }, [deliveryTick]);
  // why a failed send failed, when known — the chip's words (the shared `deliveryPresentation` picks them)
  const deliveryReasonFor = useCallback((msgId) => {
    // eslint-disable-next-line no-unused-expressions
    deliveryTick;
    return deliveryStateMapRef.current.reasonOf?.(msgId) ?? null;
  }, [deliveryTick]);
  // who a circle line still waits for, `{ sent, of }` (the map's `waitingOf`): the chip says how many it was sent to
  const deliveryWaitingFor = useCallback((msgId) => {
    // eslint-disable-next-line no-unused-expressions
    deliveryTick;
    return deliveryStateMapRef.current.waitingOf?.(msgId) ?? null;
  }, [deliveryTick]);
  // the relay gave up on it (the map's `relayGaveUpOf`): a retry hint beside the rung, never a rung of its own
  const deliveryRelayGaveUpFor = useCallback((msgId) => {
    // eslint-disable-next-line no-unused-expressions
    deliveryTick;
    return deliveryStateMapRef.current.relayGaveUpOf?.(msgId) ?? null;
  }, [deliveryTick]);
  const [composerText, setComposerText] = useState('');
  // The "+" — mobile had no attach affordance at all, so a phone could not put a photo or an
  // appointment in a conversation by any route. Same projected entries as web, narrowed the same way.
  const [attachOpen, setAttachOpen] = useState(false);
  const [attachForm, setAttachForm] = useState(null);   // the entry whose params must be filled first
  // THE ONE FOLD (`opAvailability`) for this circle — composed app · feature · capability, deny-wins. Every surface below asks
  // it: the attach menu, slash-suggest, the reply buttons and the ⋯ roster (web parity: `circleOpAvailability`).
  // The capability half reads the member's overrides, which are async, so the matrix is kept per circle.
  const [circleCapMatrix, setCircleCapMatrix] = useState([]);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const ovr = circle?.id ? (await overrideStore.get(circle.id)) : null;
        const m = buildCapabilityMatrix(capabilitySources, {
          enabledApps: Array.isArray(policy?.apps) && policy.apps.length ? policy.apps : null,
          template: policy?.capabilities || {}, optOuts: ovr?.capabilityOptOuts || [],
        });
        if (alive) setCircleCapMatrix(m);
      } catch { if (alive) setCircleCapMatrix([]); }
    })();
    return () => { alive = false; };
  }, [circle?.id, policy]);
  // `isAdmin`: null until the roster answers, so an admin-only act waits out of the "+" (web: circleApp's "+" builder)
  const circleAvailability = useMemo(() => makeOpAvailability({
    catalogue: catalogue ?? null, manifestsByOrigin, policy: policy ?? null, capabilityMatrix: circleCapMatrix,
    isAdmin: mandateViewer.isAdmin,
  }), [catalogue, manifestsByOrigin, policy, circleCapMatrix, mandateViewer.isAdmin]);
  // the open circle's screen blocks (materialized below); the "+" reads their types
  const [screenBlocks, setScreenBlocks] = useState(null);
  const attachEntries = useMemo(() => attachEntriesFor({
    manifestsByOrigin,
    availability: circleAvailability,
    // An entry whose dispatch path is not wired is NOT painted (never offer what does not work): the
    // file entry rides the sealed-media pipeline, which a circle with no media composition lacks.
    mediaWired: !!circleMedia,
  }), [manifestsByOrigin, circleAvailability, circleMedia]);
  // Conversational follow-up: a single-field needsForm awaiting the user's next message (shared followUp).
  // A ref, not state: the assistant's lane reads it when a line's turn comes (`followUpClaim`), after the turn before it.
  const pendingFollowUpRef = useRef(null);
  const [pendingForm, setPendingForm] = useState(null);   // 2+-field needsForm → inline form (parity with web)
  // The bot asked a free-text QUESTION (an llm-reply containing '?') — route the user's NEXT line straight
  // back to it (no '@assistant' needed) so the conversation continues. We stash {question, query} so the
  // answer is interpreted WITH the prior exchange threaded as conversation. Cleared once consumed.
  const [awaitingBotReply, setAwaitingBotReply] = useState(null);
  const noteBotTurn = useCallback((r, query) => {
    const reply = r && r.via === 'llm-reply' && typeof r.reply === 'string' ? r.reply.trim() : '';
    setAwaitingBotReply(reply && /\?/.test(reply) ? { question: reply, query: String(query || '') } : null);
  }, []);
  // Composer parity — slash-command auto-suggest off the merged catalogue (shared `suggestCommands`,
  // same logic + set as web's dropdown). Tapping a row fills the command; the bash-style ArrowUp/Down
  // history that web also has is a keyboard affordance with no touch-gesture equivalent, so it's
  // intentionally desktop-only (the suggest list is the mobile parity surface).
  // Through the shared composer seam, which the contact thread uses too: one entry point, one filter
  // rule, two contexts (a circle's scoped catalogue here; the peer's exposed skills there).
  const composerCommands = useMemo(
    () => createComposerCommands({ kind: 'circle', catalogue, availability: circleAvailability }), [catalogue, circleAvailability]);
  const suggestMatches = useMemo(
    () => composerCommands.suggest(composerText), [composerCommands, composerText],
  );
  // Permission gate (classic shell's `allowCommands` analog): chat disabled for this circle ⇒ read-only.
  // the shared gate: chat off, or a circle an admin removed me from (read-only, with the close)
  const gate = composerGate(policy, circle);
  const canPost = gate.canPost;
  // the circle's tabs, derived from policy.features, and its head (circleHead.js): a contact's conversation (the help
  // bot's) keeps only the conversation and wears the contact's head, not a circle's
  const head = useMemo(() => circleViewHead(circle, t, buildCircleTabs(policy, t)), [policy, circle?.id]);
  const tabs = head.tabs;
  const [activeTab, setActiveTab] = useState(DEFAULT_CIRCLE_TAB);
  // Reset to CONVERSATION whenever we switch circles so a non-default tab
  // doesn't persist across opens.
  useEffect(() => { setActiveTab(DEFAULT_CIRCLE_TAB); }, [circle?.id]);
  // a tap on the open tab re-reads it (web parity): the board takes this as its refresh signal
  const [tabRetap, setTabRetap] = useState(0);

  // (roster state `tabMembers` is declared above the rows memo — it feeds the sender labels.)
  // A member's row moved — a statement on this circle's MEMBERSHIP lane (a join, a leave, a role, what a member
  // says about themselves): bump this tick to re-read the roster (no bubble, no toast — just a refresh). Until
  // 2026-09-22 this read the `roster-updated` pull-me, which the admin fanned after writing someone's disclosure;
  // the disclosure is the member's own statement on that same lane now, so one subscription covers both.
  const [membersReloadTick, setMembersReloadTick] = useState(0);
  // a line from someone this roster cannot place yet (a member this device admitted, a first line ahead of the
  // membership): read the roster once more for each such sender (sendersToPlace, shared; web twin: circleApp.js)
  const sendersAskedRef = useRef(new Set());
  useEffect(() => { sendersAskedRef.current = new Set(); }, [circle?.id]);
  useEffect(() => {
    if (!Array.isArray(tabMembers)) return;
    const unplaced = sendersToPlace(rows, sendersAskedRef.current);
    if (!unplaced.length) return;
    for (const a of unplaced) sendersAskedRef.current.add(a);
    setMembersReloadTick((n) => n + 1);
  }, [rows, tabMembers]);
  useEffect(() => {
    if (!eventLog?.subscribe || !circle?.id) return undefined;
    return eventLog.subscribe((e) => {
      if (e?.type === MEMBERSHIP_LANE && eventCircleId(e) === circle.id) {
        setMembersReloadTick((n) => n + 1);
      }
      // …and the conversation itself. `rows` is a memo re-pulled off a hand-bumped `streamTick`, and the
      // SEND path was the only thing bumping it — so a message that ARRIVED while this pane was open
      // could not appear until something unrelated re-rendered it. Web has no equivalent gap: it
      // re-renders on every event. `eventCircleId` reads the same circle the projection filters on, so a
      // first-class `circleId` and the older payload dig both match.
      if (e?.type === CHAT_KIND && eventCircleId(e) === circle.id) setStreamTick((n) => n + 1);
    });
  }, [eventLog, circle?.id]);
  useEffect(() => {
    if (!circle?.id || typeof rawCallSkill !== 'function') return undefined;
    let alive = true;
    setTabMembers(null); setRosterRows(null);
    (async () => {
      let mem = [];
      let raw = [];
      try {
        const res = await rawCallSkill('pinboard', 'listGroupMembers', { groupId: circle.id });
        raw = Array.isArray(res?.members) ? res.members : [];
        mem = normalizeCircleMembers(res);
      } catch { /* keep empty */ }
      if (alive) { setTabMembers(mem); setRosterRows(raw); }
      if (typeof unreachableMembersOf === 'function') {
        try { const far = await unreachableMembersOf(circle.id); if (alive) setUnreachable(new Set(far ?? [])); } catch { /* the line is a courtesy */ }
      }
      // The person-mute set, resolved to actor refs against this roster (web parity: the chat
      // projection HIDES these — muted messages land, unmute restores). Rides the same effect because
      // the key→ref resolution needs the roster; `membersReloadTick` refreshes both together.
      try {
        // ONE block set (web parity): the act that refuses a person's envelopes is the act that hides
        // their posts. Two sets meant "blocked" depended on which button you pressed.
        const mk = (await rawCallSkill('basis', 'muted', {}))?.peers ?? [];
        if (alive) setMutedActors(mutedActorSet(mk, mem));
      } catch { /* keep the previous set — hiding is best-effort */ }
    })();
    return () => { alive = false; };
  }, [circle?.id, rawCallSkill, membersReloadTick]);

  // Taken (tasks) tab — the circle's tasks from the composed tasks agent, projected to
  // stream rows via the SHARED buildTaskRows (web≡mobile), so the tab's lifecycle chips +
  // the owner-only entrust action come from the same actionsForStreamRow the chat stream
  // uses. Loads lazily when the tab opens; `tasksReloadTick` forces a refresh after a task
  // op or an /addtask turn. The explicit circleId scopes the read (basis is multi-pod).
  const [circleTasks, setCircleTasks] = useState([]);
  // a task added here that has not left this device says so on the tasks tab (shared: followItemDelivery), asked by the
  // task's own id (`taskRowItem`: the row's id is not the item's); a new function when a line moves, so the tab repaints
  const taskDeliveryOf = useItemDeliveryOf(circle?.id ?? null);
  const [tasksReloadTick, setTasksReloadTick] = useState(0);
  useEffect(() => {
    if (activeTab !== 'tasks' || !circle?.id || typeof rawCallSkill !== 'function') return undefined;
    let alive = true;
    (async () => {
      let items = [];
      try {
        const res = await rawCallSkill('tasks', 'listOpen', { circleId: circle.id });
        items = Array.isArray(res?.items) ? res.items : (Array.isArray(res) ? res : []);
      } catch { items = []; }
      if (alive) setCircleTasks(buildTaskRows(items, { circleId: circle.id }));
    })();
    return () => { alive = false; };
  }, [activeTab, circle?.id, rawCallSkill, tasksReloadTick]);
  // …and the OPEN Tasks tab follows the circle's change feed (the Lists tab's way, web alike): a task made by the tab's
  // own form, the "+", the bot or a member paints without the tab being left and the circle opened again
  useEffect(() => {
    if (activeTab !== 'tasks' || !circle?.id) return undefined;
    return followCircleChanges({ onCircleChanged, circleId: circle.id, onChange: () => setTasksReloadTick((n) => n + 1) });
  }, [activeTab, circle?.id, onCircleChanged]);

  // α.1e — materialized screen blocks for the active recipe.  null
  // until the load below resolves; [] when the book is empty.
  // `screenReloadTick` bumps after a quickActions tap to re-rank.
  const [screenReloadTick, setScreenReloadTick] = useState(0);
  useEffect(() => {
    let alive = true;
    setScreenBlocks(null);  // reset on circle change
    if (!recipeStore || !circle?.id) { setScreenBlocks([]); return () => { alive = false; }; }
    (async () => {
      try {
        const book = await recipeStore.get(circle.id);
        // D1 (§5A) — fall back to the quickActions-only default recipe so
        // every screen leads with the Veel-gebruikt row.
        const active = getActiveRecipe(book) ?? DEFAULT_SCREEN_RECIPE;
        const blocks = await materializeRecipe({
          recipe:   active,
          circleId: circle.id,
          // Policy + actionFrequency feed the quickActions block. The block
          // materializers call `callSkill(appOrigin, opId, args)` (3-arg), so pass
          // the RAW 3-arg dispatch, not the 2-arg `callSkill` resolver (#16; also
          // un-breaks the tasks/agenda screen blocks that shared the latent bug).
          // `pinboardCall` = the raw 3-arg `rawCallSkill` scoped to this circle (the
          // earlier `bundle?.callSkill` was undefined here — `bundle` isn't a prop).
          hostOps:  {
            callSkill: pinboardCall, eventLog, circles, policy, actionFrequency,
            fetchImpl: getCirclePodFetch() || undefined,
            // Sender labels through the reveal ladder (batch 4, web≡mobile) — the noticeboard
            // block stamps `senderLabel`; `revealPolicy` (not `policy`, taken above) gates names.
            members: tabMembers, viewerId: mandateViewer.viewerWebid ?? null,
            revealPolicy: policy?.revealPolicy ?? 'pairwise',
          },
        });
        if (alive) setScreenBlocks(blocks);
      } catch (err) {
        console.warn('[CircleDetail] recipe load failed:', err?.message ?? err);
        if (alive) setScreenBlocks([]);
      }
    })();
    return () => { alive = false; };
  }, [recipeStore, circle?.id, resolveSkill, eventLog, circles, policy, screenReloadTick,
    tabMembers, mandateViewer]);

  // Chat ↔ Screen pill state (v2 §4 "De mode switch").
  // Per-circle preference persists in AsyncStorage at basis.circleViewMode.
  // §4 — until the member has flipped the pill for this circle, the
  // landing surface is the admin's policy.view front door
  // (defaultViewModeFromPolicy): 'screen' → screen, else → chat.
  const [viewMode, setViewModeState] = useState(() => alphaViewMode(defaultViewModeFromPolicy(policy)));
  useEffect(() => {
    let alive = true;
    (async () => {
      if (!circle?.id) return;
      const fallback = alphaViewMode(defaultViewModeFromPolicy(policy));
      try {
        const raw = await AsyncStorage.getItem(storageName('circleViewMode'));
        const map = raw ? JSON.parse(raw) : {};
        const saved = map?.[circle.id];
        // clamped to what the alpha paints: a mode saved before the cut opens as chat (alphaSurface.js)
        if (alive) setViewModeState(saved === 'screen' || saved === 'chat' ? alphaViewMode(saved) : fallback);
      } catch { if (alive) setViewModeState(fallback); }
    })();
    return () => { alive = false; };
  }, [circle?.id, policy]);
  const setViewMode = useCallback(async (mode) => {
    if (mode !== 'chat' && mode !== 'screen') return;
    setViewModeState(mode);
    if (!circle?.id) return;
    try {
      const raw = await AsyncStorage.getItem(storageName('circleViewMode'));
      const map = raw ? JSON.parse(raw) : {};
      map[circle.id] = mode;
      await AsyncStorage.setItem(storageName('circleViewMode'), JSON.stringify(map));
    } catch { /* quota / disabled */ }
  }, [circle?.id]);

  // D1 (§5A) — a "Veel-gebruikt" pill tap: bump the feature's count, route
  // it (tab feature → switch to it in chat view; houseRules → rules panel),
  // then re-rank the row.  Mirrors the web onScreenAction.
  const onScreenAction = useCallback((featureKey) => {
    if (!circle?.id) return;
    actionFrequency.bump(circle.id, featureKey);
    if (featureKey === 'houseRules') { onRules?.(); }
    else {
      const tabId = featureTabId(featureKey);
      if (tabId) { setActiveTab(tabId); setViewMode('chat'); }
    }
    setScreenReloadTick((n) => n + 1);
  }, [circle?.id, onRules, setViewMode]);

  // δ.2 — fan-out helper used by both the initial send and the
  // tap-to-retry handler for failed bubbles.  Re-fires with the
  // SAME msgId so receiver-side dedup suppresses duplicates.
  const broadcastFanOut = useCallback(({ msgId, text, ts, card }) => {
    // Shared fan-out (Phase 2). RAW 3-arg callSkill (app-targeted at pinboard) — the 2-arg resolving one
    // arg-shifts (op→'pinboard') and never delivers. The helper marks δ.2 delivery state; onChange = the
    // RN rerender tick. The `card` rides through like on web — the helper's wire whitelist projects it —
    // so a media-carrying message fans with its embed instead of arriving as bare text. `signStatement`
    // is the chat lane's cutover hook (web parity): the appended entry is signed in place and the
    // SIGNED statement fans; no rail/circle key yet → the legacy plain envelope, honestly.
    fanCircleLine({
      rawCallSkill, circleId: circle?.id, msgId, text, ts, card,
      deliveryStateMap: deliveryStateMapRef.current,
      onChange: () => setDeliveryTick((n) => n + 1),
      signStatement: signChatStatement,
    });
  }, [rawCallSkill, circle?.id, signChatStatement]);

  // append a circle chat bubble to the local eventLog (optimistic). Returns {msgId, ts}
  // so the caller can fan out the same id (receiver-side dedup suppresses any mirrored echo).
  const appendCircleMessage = useCallback(({ actor, text, buttons, scope, embeds, card, review, provenance, consent, said }) => {
    if (!eventLog?.append || !circle?.id) return null;
    // A bubble's text is a STRING. Anything else reaches React as a child and takes the whole screen
    // down with "Objects are not valid as a React child" — a render error, several frames from whoever
    // actually passed the wrong thing. Coerce, and say who did it, so the next one is a one-line fix
    // rather than a stack walk.
    if (text != null && typeof text !== 'string') {
      const shape = typeof text === 'object' ? Object.keys(text).join(',') : typeof text;
      if (typeof console !== 'undefined') console.warn(`[circle] a bubble was given a non-string text (${shape}) — coerced`, new Error('bubble text').stack);
      text = typeof text?.message === 'string' ? text.message : JSON.stringify(text);
    }
    const msgId = `circle-${circle.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const ts    = Date.now();
    // `provenance`/`consent` (Task #13 help Q&A) light the transparency badge + the dashed-rust consent card.
    // `card` — one embed card riding the message (a photo, an appointment, an item, a file).
    eventLog.append(circleChatMessageEvent({ msgId, ts, circleId: circle.id, actor, text, buttons, scope: review ? 'self' : scope, embeds, card, review, provenance, consent, said }));
    setStreamTick((n) => n + 1);
    return { msgId, ts };
  }, [eventLog, circle?.id]);
  // the person's own line, shared with the circle: step one of the one send of a circle line (`circleLine.js`, web and
  // the "+" message take the same); the bot, or the card's own send, fans it with `broadcastFanOut`
  const appendOwnLine = useCallback(({ text, card, buttons }) => {
    if (!eventLog?.append || !circle?.id) return null;
    const sent = appendCircleLine({ eventLog, circleId: circle.id, text, card, buttons });
    setStreamTick((n) => n + 1);
    return sent;
  }, [eventLog, circle?.id]);
  // a tap the circle refused (its capability set, asked at the waist: L1042) is told in the circle's thread, in the typed
  // line's words (web parity: circleApp's toldTap)
  const tellRefusal = useCallback((refusal) => appendCircleMessage({ actor: 'bot', text: t(gateRefusalKey(refusal?.code)) }), [appendCircleMessage]);

  /**
   * Run a device op for this conversation and put what it answered where it belongs — the mobile twin
   * of web's `runComposerOp`. The DECISION (card or note) is the shared `composerReplyToStream`; only
   * the painting differs. A card is a message the circle sees, so it is appended AND fanned out.
   */
  const runComposerOp = useCallback(async (opId, args, appOrigin = 'basis') => {
    // `rawCallSkill` — the app-TARGETED 3-arg waist. `callSkill` in this scope is the circle's
    // RESOLVING 2-arg form, which reads (opId, args): handing it (app, op, args) shifts the arguments
    // and the call goes nowhere, silently. The same trap `broadcastCircleFanOut` documents.
    const declared = (manifestsByOrigin?.[appOrigin]?.operations ?? (appOrigin === 'basis' ? basisManifest.operations : []))
      .find((o) => o.id === opId) ?? null;
    // an op that writes into the circle (the + menu's Appointment) is made in the circle it was opened in
    const runArgs = composerArgs(declared, args, circle?.id ?? null);
    const reply = appOrigin === 'basis'
      ? await onCircleControl?.(opId, runArgs)
      : await rawCallSkill?.(appOrigin, opId, runArgs);
    // A CREATOR answers `{ok, itemId}`; if it declares how its card is read, read it, so the thing
    // appears in the conversation it was made in and not only in its own tab.
    const card = await cardForCreatedItem({
      reply, op: declared, appOrigin, callSkill: rawCallSkill, localActor: 'me',
    });
    const out = composerReplyToStream(card ?? reply, { t });
    if (!out) return reply;
    if (out.kind === 'note') { appendCircleMessage({ actor: 'bot', text: out.text }); return reply; }
    // The card's own row actions — web parity: a card without them is a picture of a thing.
    let buttons;
    try { buttons = computeEmbedButtons({ manifestsByOrigin, embed: out.card }); } catch { buttons = undefined; }
    const sent = appendOwnLine({
      text: out.text, card: out.card,
      buttons: buttons?.length ? buttons.map((b) => ({ ...b, id: b.callbackData ?? b.opId })) : undefined,
    });
    if (sent) broadcastFanOut({ msgId: sent.msgId, text: out.text, ts: sent.ts, card: out.card });
    return reply;
  }, [onCircleControl, rawCallSkill, manifestsByOrigin, appendCircleMessage, appendOwnLine, broadcastFanOut, t, circle?.id]);
  // the "+" form's choosers: a field that names a thing already here (the list an entry goes on) offers THIS circle's,
  // through the shared fetcher, never a typed name (web twin: openAttachEntryForm's pickerFetcher)
  const [attachChoices, setAttachChoices] = useState(null);
  useEffect(() => {
    setAttachChoices(null);
    if (!attachForm || typeof rawCallSkill !== 'function') return undefined;
    let alive = true;
    const origin = attachForm.appOrigin ?? 'basis';
    const declared = (manifestsByOrigin?.[origin]?.operations ?? basisManifest.operations).find((o) => o.id === attachForm.opId) ?? null;
    const pickFrom = makePickerFetcher((app, op, a = {}) => rawCallSkill(app, op, { ...a, circleId: circle?.id ?? null }), origin, t);
    const picked = (attachFormOp(attachForm, declared, t).params ?? []).filter((p) => p?.pickerSource);
    Promise.all(picked.map(async (p) => [p.name, await pickFrom(p.pickerSource).catch(() => [])]))
      .then((pairs) => { if (alive) setAttachChoices(Object.fromEntries(pairs)); })
      .catch(() => {});
    return () => { alive = false; };
  }, [attachForm, rawCallSkill, manifestsByOrigin, circle?.id, t]);
  // "+ → File" (the entry declaring `via: 'media'`): sealed into THIS circle's media by the shared step web runs too,
  // then said in the conversation and fanned; never through the waist, which would make an unsealed folio card
  const circleAttachMedia = useCallback(async () => {
    // the tap never does nothing: a circle with no sealed media yet says so, before any picker opens
    if (!circleMedia?.mediaGateway) { appendCircleMessage({ actor: 'bot', text: t('media.no_gateway') }); return; }
    const r = await circleFileMessage({
      openFilePicker: openCircleFilePicker, mediaGateway: circleMedia.mediaGateway, encodeImage: encodePickedImage,
      localActor: 'me', t,
    });
    if (!r.ok) {
      if (!r.cancelled) appendCircleMessage({ actor: 'bot', text: r.error });
      return;
    }
    const sent = appendOwnLine({ text: r.text, card: r.embed });
    if (sent) broadcastFanOut({ msgId: sent.msgId, text: r.text, ts: sent.ts, card: r.embed });
  }, [circleMedia, appendCircleMessage, appendOwnLine, broadcastFanOut, t]);
  // one entry run, from the attach menu and from a bookmark the "+" sheet opened alike: an entry that needs input opens the
  // op's OWN form (the shared page sheet the Advanced drawer uses); one that needs none dispatches straight away
  const runAttachEntry = useCallback((e) => {
    if (e.via === 'media') { circleAttachMedia(); return; }
    const required = (Array.isArray(e.params) ? e.params : []).filter((p) => p?.required);
    if (required.length > 0) setAttachForm(e);
    else runComposerOp(e.opId, attachEntryArgs(e), e.appOrigin);
  }, [runComposerOp, circleAttachMedia]);
  // a BOOKMARK from the "+" sheet: this circle, that op's form — once the circle's menu has resolved (web twin:
  // `_pendingPinOpen`); an op the menu does not offer here opens nothing
  useEffect(() => {
    if (!openOp || openOp.circleId !== circle?.id || !attachEntries.length) return;
    const e = attachEntries.find((x) => attachEntryPinnable(x) && x.appOrigin === openOp.appOrigin && x.opId === openOp.opId);
    onOpenOpDone?.();
    if (e) runAttachEntry(e);
  }, [openOp, circle?.id, attachEntries, runAttachEntry, onOpenOpDone]);

  // The fallback offer speaks HERE while this circle is open (web parity: the chat makes the offer, at the
  // moment the person is confused about why nobody replied). `scope: 'self'` — a local bubble, never
  // fanned: the offer is about MY setting, and broadcasting it would tell the circle I have it off.
  useEffect(() => {
    if (typeof registerCircleBotSink !== 'function') return undefined;
    registerCircleBotSink(({ messageKey, costKey, actionKey, takenBack } = {}) => {
      if (takenBack) { setStreamTick((n) => n + 1); return; }   // a line left the log: paint without it
      const text = [messageKey && t(messageKey), costKey && t(costKey)].filter(Boolean).join(' ');
      if (!text) return;
      // The one-tap accept rides the EXISTING bubble-button pipeline (`onBubbleButton` routes by id).
      const buttons = actionKey ? [{ id: FALLBACK_OFFER_ACTION, label: t(actionKey) }] : undefined;
      appendCircleMessage({ actor: 'bot', text, buttons, scope: 'self' });
    });
    return () => registerCircleBotSink(null);
  }, [registerCircleBotSink, appendCircleMessage]);

  // When the last admin walks out, the roster fold appoints a successor. That is DERIVED — every
  // device reaches it alone and offline, with nobody to ask — and so it happened in total silence.
  // This is the line that breaks it, in the circle, at the moment they open it (web parity).
  //
  // WHO is told, and whether they have already signed for it, is the shared decision's call
  // (`caretakerNotice`); the shell only paints. The one thing the shell owns is the memory of what it
  // has already said, which here is "once per open" — the roster reloads on a `roster-updated` entry
  // and after an acknowledgement, and three identical bubbles in one sitting reads as a bug. It is
  // deliberately NOT a cooldown: until they sign, a later open says it again. `scope: 'self'` — the
  // line is addressed to one person, and fanning it would announce it to the circle.
  const caretakerSaidForRef = useRef(null);
  useEffect(() => {
    // in a persona's circle the caretaker is the persona — the self this device is there
    const notice = caretakerNotice({ members: rosterRows, myRef: mandateViewer.viewerWebid ?? '' });
    if (!notice || caretakerSaidForRef.current === circle?.id) return;
    caretakerSaidForRef.current = circle?.id ?? null;
    appendCircleMessage({
      actor: 'bot',
      text: t(notice.key),
      buttons: [{ id: 'caretaker:acknowledge', label: t('circle.caretaker.acknowledge') }],
      scope: 'self',
    });
  }, [rosterRows, mandateViewer.viewerWebid, circle?.id, appendCircleMessage]);

  // "You are no longer in this circle" is not appended here any more: the evict statement on the log IS
  // the notice, and `chatRows` renders it for the person it concerns (membershipNotices.js) — on both
  // shells, from the same projection, with nothing to remember.

  // The act on that notice. Signing is what makes "acknowledged" mean the person SAW it, so it can
  // only ever be a tap — never something the render did on their behalf. The op derives the
  // appointment from this device's own fold (there is no seed to pass); the reload afterwards is what
  // makes the member list say the appointment is acknowledged.
  const acknowledgeCaretakerNotice = useCallback(async () => {
    if (!circle?.id || typeof rawCallSkill !== 'function') return;
    try { await rawCallSkill('pinboard', 'acknowledgeCaretaker', { groupId: circle.id }); }
    catch { /* the reload reflects the real state; an unsigned notice returns on a later open */ }
    setMembersReloadTick((n) => n + 1);
  }, [circle?.id, rawCallSkill]);

  // Entrust (mandate) — the open picker's gathered inputs (null = closed), plus my
  // owner-visibility signals (WebID + admin role in THIS circle). The signals gate
  // the owner-only "entrust" row action via the SHARED actionsForStreamRow (web≡mobile);
  // fail-closed until resolved (a locally-authored row still offers it via isOwn).
  const [mandatePicker, setMandatePicker] = useState(null);
  // 1:1-bot chat gate (web≡mobile) — the assistant-header strip shows ONLY when this circle is
  // you + exactly one participant, and that participant is a bot. Computed from THIS circle's raw
  // roster (relation/webid rows) + my webid via the SHARED oneToOneBotLabel; null (roster not yet
  // resolved, group, or 1:1-human) → NO strip (fail-closed). Rides the same listGroupMembers load.
  const [botLabel, setBotLabel] = useState(null);
  // Task #13 — this circle's raw roster + my webid, captured on open so the standing help Q&A can run the
  // shared `botIsAddressed` gate (1:1 help circle → always; a group → only when @-tagged). The help
  // circle's membership is a product constant, so its roster comes from the shared `helpCircleRoster`.
  const circleMembersRef = useRef(null);
  const myWebidRef = useRef(null);
  // Task #13 — set below to the latest onboarding/help button router (so onBubbleButton, a memoised
  // callback defined earlier, always reaches the current handlers without a stale closure).
  const task13ButtonRef = useRef(null);
  const circleBotRef = useRef(null);   // the circle's assistant, for a button defined above it
  useEffect(() => {
    let cancelled = false;
    circleMembersRef.current = null; myWebidRef.current = null;
    if (!circle?.id || typeof rawCallSkill !== 'function') { setMandateViewer({ viewerWebid: null, isAdmin: null }); setBotLabel(null); return undefined; }
    setBotLabel(null);   // reset on circle change — fail-closed until the roster resolves
    (async () => {
      let webid = null;
      // in a persona's circle, the persona: who this device is THERE decides admin, the caretaker notice and the help roster
      try { webid = (typeof selfIn === 'function' ? selfIn(circle.id) : null) ?? null; } catch { webid = null; }
      if (!webid) { try { const r = await rawCallSkill('pinboard', 'whoAmI', {}); webid = r?.webid ?? r?.webId ?? null; } catch { /* best-effort */ } }
      if (!cancelled) myWebidRef.current = webid;
      // The help circle: you + the Onderling-bot (a product constant) — no listGroupMembers round-trip.
      if (circle.id === HELP_CIRCLE_ID) {
        const roster = helpCircleRoster({ selfWebid: webid || null, botName: t('circle.onboarding.help_name') });
        if (!cancelled) {
          circleMembersRef.current = roster;
          setBotLabel(oneToOneBotLabel({ members: roster, selfWebid: webid, fallbackLabel: t('circle.view.bot_header') }));
          setMandateViewer({ viewerWebid: webid, isAdmin: true });
        }
        return;
      }
      let isAdmin = null;   // stays unknown when the roster does not answer
      try {
        const res = await rawCallSkill('pinboard', 'listGroupMembers', { groupId: circle.id });
        const mem = Array.isArray(res?.members) ? res.members : [];
        if (!cancelled) circleMembersRef.current = mem;
        const me = mem.find((m) => (m?.webid ?? m?.id) === webid);
        isAdmin = adminStateOf(me?.role ?? '');
        // Shared gate — decides the assistant-header strip from the raw roster (carries `relation`).
        if (!cancelled) setBotLabel(oneToOneBotLabel({ members: mem, selfWebid: webid, fallbackLabel: t('circle.view.bot_header') }));
      } catch { /* creator/own-row path still works; the handler gate is the real boundary */ }
      if (!cancelled) setMandateViewer({ viewerWebid: webid, isAdmin });
    })();
    return () => { cancelled = true; };
  }, [circle?.id, rawCallSkill]);

  // B (circle bot) — run a FULLY-RESOLVED command ({opId, args}) against the circle's catalogue, scoped
  // to THIS circle, and post a one-line bot reply. Local-only (the command's substrate effect reaches
  // members on its own). Target resolution / ambiguity is handled upstream by the clarifying dispatch.
  // The capability gate every dispatch here passes (and the bot's read-then-act look too): the refusal code, or null.
  const capabilityDenyFor = useCallback((dispatch) => {
    if (!circle?.id) return null;
    const gateEntry = catalogue?.opsById?.get(dispatch.opId);
    const gOrigin = dispatch.appOrigin || gateEntry?.appOrigin;
    if (!gOrigin) return null;
    const enabled = isAppSurfaceEnabled(gOrigin, policy, isFeatureEnabled);
    const eff = effectiveCapabilities(capabilitySources, { apps: enabled ? [gOrigin] : [] });
    const verdict = checkCapability({ op: gateEntry?.op, appOrigin: gOrigin, args: dispatch.args }, eff);
    return verdict.allow ? null : (verdict.code || 'capability-denied');
  }, [catalogue, circle?.id, policy, capabilitySources]);

  // `turn`: the turn's (or a tap's) context; only its door goes down to the waist (`doorOnly`), web parity
  const runCircleCommandResolved = useCallback(async ({ opId, args, appOrigin }, turn) => {
    if (!catalogue) { appendCircleMessage({ actor: 'bot', text: t('circle.bot.unknown') }); return; }
    let dispatch;
    try {
      // K0 de-shadow: forward the app-origin hint so a colliding bare op-id (from the gate) routes to the
      // gate's app, not the merge's first-declarer (web≡mobile parity with circleApp.dispatchReady).
      dispatch = resolveDispatch({ kind: 'slash', opId, args: args || {}, appOrigin, command: '(bot)', body: '' }, catalogue);
    } catch { appendCircleMessage({ actor: 'bot', text: t('circle.bot.unknown') }); return; }
    if (dispatch.kind === 'needsForm') {
      // Conversational elicitation (parity with web): single missing field → ask in the circle + capture
      // the user's next message (sendCircleChat's pending branch); 2+ missing fields → an inline form bubble.
      const pending = beginFollowUp({ dispatch, t });
      if (pending) { pendingFollowUpRef.current = pending; appendCircleMessage({ actor: 'bot', text: pending.promptText }); return; }
      const form = beginFormFollowUp({ dispatch, t });
      if (form) { setPendingForm(form); return; }   // renderer draws MultiFieldFormBubble
      appendCircleMessage({ actor: 'bot', text: t('circle.bot.needsInfo') });   // no missing param names
      return;
    }
    // confirm gate (web≡mobile parity with circleApp.dispatchReady) — an op declaring
    // surfaces.ui.confirm (warn/danger) NEVER executes without an explicit accept. Sits at the dispatch
    // waist, so the row-button path and the chat/slash path are gated uniformly (shared runConfirmGate;
    // Alert.alert with a destructive accept is only the presenter). Cancel = quiet notice.
    if (dispatch.kind === 'needsConfirm') {
      await runConfirmGate({
        route: dispatch, catalogue, t,
        present: windowConfirmPresenter,
        onCancelNotice: () => appendCircleMessage({ actor: 'bot', text: t('circle.confirm.cancelled') }),
        execute: executeResolved,
      });
      return;
    }
    if (dispatch.kind !== 'ready')     { appendCircleMessage({ actor: 'bot', text: t('circle.bot.unknown') }); return; }
    await executeResolved(dispatch);

    // The execute tail every accepted route runs (direct 'ready' or confirmed 'needsConfirm' → 'ready').
    async function executeResolved(dispatch) {
      // DEFAULT-DENY capability gate (web≡mobile parity with circleApp.dispatchReady). Every
      // user-initiated dispatch (slash/LLM/gate/button/follow-up) converges on runCircleCommandResolved.
      // Enablement comes from the SAME per-circle source the UI uses (isAppSurfaceEnabled → policy.features,
      // already consulted for the screen button below); the pure (verb×noun) gate evaluates the capability.
      const denied = capabilityDenyFor(dispatch);
      if (denied) {
        appendCircleMessage({ actor: 'bot', text: t(gateRefusalKey(denied)) });
        return;
      }
      // scopeReadyDispatch takes the active-circle id STRING (it writes it into the scope arg keys);
      // an {id} object would land as the literal scope value (device-verify 2026-06-11).
      const scoped = scopeReadyDispatch(dispatch, circle?.id);
      if (typeof rawCallSkill !== 'function') { appendCircleMessage({ actor: 'bot', text: t('circle.bot.unknown') }); return; }
      let reply;
      // runDispatch calls callSkill(appOrigin, opId, args) — the RAW 3-arg shape, with appOrigin from
      // resolveDispatch. Pass the raw `rawCallSkill` (bundle.callSkill) DIRECTLY. The 2-arg *resolving*
      // callSkill (used for the picker lookup) silently arg-shifts here: appOrigin→opId, opId→args, real
      // args dropped — so the dispatched op was literally 'tasks-v0' and NO circle-bot command ever
      // executed on mobile (device-verify 2026-06-11: logs showed `[callSkill] tasks-v0 →` not `addTask →`).
      try { reply = await runDispatch(scoped, rawCallSkill, doorOnly(turn)); }
      catch (e) { appendCircleMessage({ actor: 'bot', text: t('circle.bot.failed', { msg: e?.message ?? String(e) }) }); return; }
      // The op's verb drives Added:/Completed: phrasing (a bare "✓ X" was identical for add + complete).
      const entry = catalogue?.opsById?.get(dispatch.opId);
      const verb = entry?.op?.verb;
      // S6.A — manifest-driven inline buttons for the reply's item(s), gated by appliesTo (web parity).
      // B · (4c) — grey/hide affordances per the member's effective capability + consequence (web≡mobile).
      let capMatrix = [];
      try {
        const ovr = circle?.id ? (await overrideStore.get(circle.id)) : null;
        capMatrix = buildCapabilityMatrix(capabilitySources, {
          enabledApps: Array.isArray(policy?.apps) && policy.apps.length ? policy.apps : null,
          template: policy?.capabilities || {}, optOuts: ovr?.capabilityOptOuts || [],
        });
      } catch { /* best-effort — no greying on error */ }
      const inlineButtons = embedButtonsForReply({ reply, appOrigin: entry?.appOrigin, manifestsByOrigin, capabilityMatrix: capMatrix, availability: circleAvailability });
      // S6.B/C — a screen surface (surfaces.ui.screen) becomes an "Open …" button,
      // gated by the circle's policy.features for that app (web parity).
      const screen = entry?.op?.surfaces?.ui?.screen;
      const screenButton = (screen && isAppSurfaceEnabled(entry?.appOrigin, policy, isFeatureEnabled))
        ? [{ id: `screen:${screen}`, screen, label: t(`circle.screen.open.${screen}`, { defaultValue: t('circle.screen.open_generic') }) }]
        : [];
      // S6.C — the user's preference picks the projection (inline / screen / minimal). web parity.
      const buttons = selectSurfaceButtons({ inlineButtons, screenButton, pref: surfacePrefStore.get() });
      // Scope: a mutating op's reply reaches the whole circle; a read/info/error reply is private (web parity).
      const scope = scopeForReply({ verb, error: !!reply?.error });
      // embeds[] — the bot reply references the item it acted on (web parity); title pre-filled.
      const embeds = embedsFromReply(reply, { appOrigin: entry?.appOrigin });
      appendCircleMessage({ actor: 'bot', text: circleReplyText(reply, { verb, t }), buttons, scope, embeds, said: circleReplySaid(reply) });
      // Remember the most-recent listing so a bulk "/done all" can fan out over it (web≡mobile).
      if (Array.isArray(reply?.payload?.items)) lastCircleListingRef.current = { appOrigin: entry?.appOrigin, items: reply.payload.items };
      // Shared find-result enrichment (skill matches), web≡mobile via buildFindExtras. Best-effort.
      try {
        const { offeringMatches } = await buildFindExtras({
          query: reply?.payload?.query, circleId: circle?.id, callSkill: (op, a) => rawCallSkill('pinboard', op, a),
        });
        if (offeringMatches.length) appendCircleMessage({ actor: 'bot', text: `${t('circle.offeringMatches.title')}\n${offeringMatches.map((m) => `• ${m.label} — ${m.skill}`).join('\n')}` });
      } catch { /* enrichment is non-essential */ }
    }
  }, [catalogue, circle?.id, rawCallSkill, appendCircleMessage, manifestsByOrigin, policy, capabilitySources, overrideStore, capabilityDenyFor]);

  // Entrust (mandate) — open the task-scoped grant picker. Gathers WHO (the circle
  // roster), WHAT (MY offerings, kind 'offering'), my WebID (the granter), and any
  // mandates already on the task (legibility) — the SAME reads web's openMandatePicker
  // uses, via the mobile 3-arg rawCallSkill. All best-effort; a miss just narrows.
  const openMandatePicker = useCallback(async ({ taskId }) => {
    if (!taskId || !circle?.id || typeof rawCallSkill !== 'function') return;
    let myWebid = '';
    try { const r = await rawCallSkill('pinboard', 'whoAmI', {}); myWebid = r?.webid ?? r?.webId ?? ''; } catch { /* */ }
    let members = [];
    try {
      const res = await rawCallSkill('pinboard', 'listGroupMembers', { groupId: circle.id });
      members = Array.isArray(res?.members) ? res.members : [];
    } catch { members = []; }
    // WHAT — only offerings I hold appear; that IS the attenuation, made visible.
    let offerings = [];
    try {
      const drivers = (await rawCallSkill('agents', 'getProfileDrivers', { id: selfProfileId }))?.drivers ?? {};
      offerings = Object.entries(drivers)
        .filter(([, v]) => v && v.kind === 'offering')
        .map(([key, v]) => ({ key, text: v.text || key }));
    } catch { offerings = []; }
    let existingGrants = [];
    try {
      const snap = await rawCallSkill('tasks', 'getTaskSnapshot', { id: taskId, circleId: circle.id });
      const grants = snap?.source?.taskGrants ?? snap?.taskGrants ?? snap?.item?.source?.taskGrants ?? null;
      existingGrants = Array.isArray(grants) ? grants : [];
    } catch { existingGrants = []; }
    setMandatePicker({ taskId, members, offerings, myWebid, existingGrants });
  }, [circle?.id, rawCallSkill]);

  // Confirm → route the mandate through the SAME dispatch waist the bot/slash path uses
  // (runCircleCommandResolved). attachTaskGrant declares surfaces.ui.confirm, so this hits
  // the shared confirm gate (needsConfirm → "weet je het zeker?" Alert) before ANY grant
  // issues — no direct callSkill bypass — and the op's success/failure surfaces as a circle
  // bubble. Close the picker first so the confirm Alert isn't stacked under it.
  const onMandateConfirm = useCallback(async ({ taskId, member, grant }) => {
    setMandatePicker(null);
    await runCircleCommandResolved({
      opId: 'attachTaskGrant',
      args: { taskId, member, grant, circleId: circle?.id },
      appOrigin: 'tasks',
    });
  }, [runCircleCommandResolved, circle?.id]);

  // Row-action dispatcher for the stream bubbles — the "entrust" (mandate) action opens the
  // picker (owner-only visibility got it here; the handler is the real gate). Other row actions
  // are not yet wired on mobile (parity gap tracked in web-mobile-exceptions is unrelated).
  const onRowAction = useCallback(async (a, row) => {
    if (a?.action === 'mandate') {
      const taskId = a?.payload?.taskId ?? a?.payload?.ref ?? null;
      if (taskId) openMandatePicker({ taskId });
      return;
    }
    // Task lifecycle — claim / done route to the tasks agent through the SAME dispatch waist
    // (runCircleCommandResolved → scope-injected to the active circle), then refresh the tab.
    if (a?.action === 'claim' || a?.action === 'done') {
      const taskId = a?.payload?.taskId ?? a?.payload?.ref ?? null;
      if (taskId && a.opId) {
        await runCircleCommandResolved({ opId: a.opId, args: { id: taskId }, appOrigin: 'tasks' });
        setTasksReloadTick((n) => n + 1);
      }
      return;
    }
    console.info('[circle] action', a?.action, row?.id);
  }, [openMandatePicker, runCircleCommandResolved]);

  // Run a bulk route ("/done all") over the most-recent listing's items (web≡mobile parity via the shared
  // executeBulkDispatch). Mobile has no filter-router; cross-thread propagation is the fan-out itself.
  const handleCircleBulk = useCallback(async (route) => {
    const itemIds = (lastCircleListingRef.current?.items ?? []).map((it) => it.id).filter(Boolean);
    if (!itemIds.length) { appendCircleMessage({ actor: 'bot', text: t('circle.bulk.noList') }); return; }
    try {
      const { message } = await executeBulkDispatch({ bulk: route, itemIds, callSkill: rawCallSkill, opLabel: route.opId });
      appendCircleMessage({ actor: 'bot', text: message });
    } catch (e) { appendCircleMessage({ actor: 'bot', text: t('circle.bot.failed', { msg: e?.message ?? String(e) }) }); }
  }, [appendCircleMessage, rawCallSkill]);

  // 2+-field inline form submit: echo the filled values, complete the dispatch, run it (parity with web).
  const onFormSubmit = useCallback((values) => {
    const pending = pendingForm;
    if (!pending) return;
    setPendingForm(null);
    const summary = (pending.fields || []).map((f) => `${f.label || f.name}: ${values?.[f.name] ?? ''}`).join(' · ');
    if (summary) appendCircleMessage({ actor: 'me', text: summary });
    const ready = completeMultiFieldFollowUp({ pending, values });
    runCircleCommandResolved({ opId: ready.opId, args: ready.args });
  }, [pendingForm, appendCircleMessage, runCircleCommandResolved]);

  // B (clarification) — candidate source for an id-like param. Base = the circle's already-loaded
  // items (tasks + pinboard posts, circle-scoped). Part C cross-app: ALSO pull the op's OWN list via the
  // auto-resolving callSkill (makeResolvingCallSkill probes the right app by opId), so labels for item
  // types NOT in the preloaded set — folio files (listFiles), calendar events (listEvents) — resolve
  // too. Scoped to the circle (circleId/circleId/groupId); deduped by id; best-effort (failures keep base).
  // B (clarification) — the SHARED circle lookup (Phase 3, src/v2/circleLookup): base = the circle's
  // already-loaded items (tasks + pinboard posts), plus the op's OWN list via the app-qualified
  // rawCallSkill (so `listOpen` resolves on the right app, not probe-first-origin). Was an inline copy.
  const circleLookup = useMemo(
    () => makeCircleLookup({ getBase: () => items, appCallSkill: rawCallSkill }),
    [items, rawCallSkill],
  );

  // B (clarification) — wraps dispatch: a unique target dispatches; an ambiguous one posts a bot
  // message with candidate BUTTONS (tapping → pick → re-run bound to that id); a missing one asks.
  const clarify = useMemo(() => createClarifyingDispatch({
    catalogue: () => catalogue,
    lookup: circleLookup,
    dispatchReady: runCircleCommandResolved,
    ask: ({ query, candidates }) => appendCircleMessage({
      actor: 'bot',
      text: t('circle.clarify.which', { query }),
      buttons: candidates.map((c) => ({ id: c.id, label: c.hint ? `${c.label} — ${c.hint}` : c.label })),
    }),
    askMissing: async ({ opId, param, query }) => {
      // A non-empty label that matched nothing → "couldn't find X". A picker command given with NO value
      // (bare /complete-task) shouldn't say «couldn't find ''» — list the options to choose from.
      if (query && query.trim()) { appendCircleMessage({ actor: 'bot', text: t('circle.clarify.notFound', { query }) }); return; }
      const entry = catalogue?.opsById?.get(opId);
      const listOp = (entry?.op?.params || []).find((p) => p.name === param)?.pickerSource?.listOp;
      let cand = [];
      try { if (listOp) cand = (await circleLookup(listOp, '', circle?.id, entry?.appOrigin)) || []; } catch { /* keep empty */ }
      if (cand.length) {
        appendCircleMessage({ actor: 'bot', text: `${t('circle.clarify.whichMissing')}\n${cand.map((c) => `• ${c.label}`).join('\n')}` });
      } else {
        appendCircleMessage({ actor: 'bot', text: t('circle.clarify.noneToPick') });
      }
    },
  }), [catalogue, circleLookup, runCircleCommandResolved, appendCircleMessage, circle?.id]);

  // S6.B — chat-triggered screen panel ({screen} | null) + its materialized blocks.
  const [screenPanel, setScreenPanel] = useState(null);
  // §2 — the MEMBERS-tab card overlay: `{ member, self }` when a member row is tapped
  // (self = the row is the viewer's own → self-view; otherwise the member-persona card).
  const [memberCard, setMemberCard] = useState(null);
  const [panelBlocks, setPanelBlocks] = useState(null);
  const [listScreenData, setListScreenData] = useState(null);   // { items, categoryField, appOrigin, capabilityMatrix }
  const [aboutMePersona, setAboutMePersona] = useState(null);   // personas#1 — the persona id whose "About me" view is open
  // S6.B precise scroll-to — the panel ScrollView, its content wrapper, and the
  // single highlighted row.  measureLayout(row → content) gives the row's y in
  // content space, which scrollTo consumes directly.
  const panelScrollRef = useRef(null);
  const panelContentRef = useRef(null);
  const highlightRowRef = useRef(null);
  const scrollPanelToHighlight = useCallback(() => {
    const row = highlightRowRef.current;
    const content = panelContentRef.current;
    const scroller = panelScrollRef.current;
    if (!row || !content || !scroller || typeof row.measureLayout !== 'function') return;
    const contentNode = findNodeHandle(content);
    if (contentNode == null) return;
    row.measureLayout(
      contentNode,
      (_x, y) => { scroller.scrollTo({ y: Math.max(0, y - 12), animated: true }); },
      () => { /* measure failed (row unmounted) — leave scroll where it is */ },
    );
  }, []);
  // Re-nav within the panel (tapping a chip in an open panel changes highlightRef
  // without remounting the row, so onLayout won't refire) — scroll on ref change.
  useEffect(() => {
    if (screenPanel?.highlightRef) scrollPanelToHighlight();
  }, [screenPanel?.highlightRef, panelBlocks, scrollPanelToHighlight]);
  useEffect(() => {
    if (!screenPanel) { setPanelBlocks(null); setListScreenData(null); return undefined; }
    let alive = true;
    setPanelBlocks(null); setListScreenData(null);   // loading

    // a declared LIST-SCREEN fetches rows + builds the member matrix, then renders the
    // interactive CircleListScreen (search + category chips + capability-gated rows) instead of a block.
    // D-mig-mobile-1b — resolve the list-screen config from the projected manifest
    // section (shared selector) instead of the retired hardcoded literal.
    // (web parity with openCircleScreenPanel) — the fetch now rides the SHARED
    // seam `fetchScreenItems`: static `dataSource.args` merged with `argsFromContext`
    // `$keys` substituted from the panel's context (`$circleId` host-materialized
    // from the active circle; `$uri`/`$agentId` selection-derived from a picked row).
    // The old path passed ONLY the static args — argsFromContext was ignored.
    const found = sectionForScreen(manifestsByOrigin, screenPanel.screen);
    if (found) {
      const { section, appOrigin } = found;
      const categoryField = section.categoryField;
      const searchFields = section.searchFields;
      const labelField = section.labelField ?? 'label';
      const screenContext = screenPanelContext(circle?.id, screenPanel.context);
      (async () => {
        try {
          const res = await fetchScreenItems(section, {
            callSkill: (skillId, args) => rawCallSkill(appOrigin, skillId, args),
            context: screenContext,
          });
          // a record-shaped DETAIL (e.g. agent-detail) renders as a
          // read-only key→value record, not a list (web parity).
          if (section.shape === 'record') {
            // The ACTIVITY CARD on an agent's detail (web parity): the device log narrowed
            // to this one actor via the shared projection — opened deliberately, per agent.
            const activity = (screenPanel.screen === 'agent-detail' && screenContext?.agentId)
              ? agentActivityRows({ actor: screenContext.agentId, events: eventLog?.query?.() ?? [] })
              : null;
            if (alive) setListScreenData({ shape: 'record', record: recordFromReply(res), appOrigin, activity });
            return;
          }
          const items = itemsFromReply(res);
          let capabilityMatrix = [];
          try {
            const ovr = circle?.id ? (await overrideStore.get(circle.id)) : null;
            capabilityMatrix = buildCapabilityMatrix(capabilitySources, {
              enabledApps: Array.isArray(policy?.apps) && policy.apps.length ? policy.apps : null,
              template: policy?.capabilities || {}, optOuts: ovr?.capabilityOptOuts || [],
            });
          } catch { /* best-effort */ }
          // drill-down — when a sibling DETAIL view needs a selection-derived
          // context key (shared screenDrilldown over renderMobile), picking a row
          // opens it with that key materialized from the picked row; no drill
          // target → the rows stay plain (no row-open affordance), like web.
          const drill = drilldownForScreen(manifestsByOrigin, screenPanel.screen, screenContext);
          // the section's declared audience, as web hands it: the shared model filters by it and says so
          if (alive) setListScreenData({ items, categoryField, searchFields, labelField, defaultAudience: section.audience, appOrigin, capabilityMatrix, drill, screenContext });
        } catch {
          if (alive) {
            setListScreenData(section.shape === 'record'
              ? { shape: 'record', record: null, appOrigin }
              : { items: [], categoryField, searchFields, labelField, appOrigin, capabilityMatrix: [], drill: null, screenContext });
          }
        }
      })();
      return () => { alive = false; };
    }

    const block = { id: `panel-${screenPanel.screen}`, type: screenPanel.screen, config: { scope: 'all' } };
    materializeBlock({ block, circleId: circle?.id, hostOps: { callSkill: rawCallSkill, eventLog, circles, fetchImpl: getCirclePodFetch() || undefined } })
      .then((m) => { if (alive) setPanelBlocks([m]); })
      .catch(() => { if (alive) setPanelBlocks([]); });
    return () => { alive = false; };
  }, [screenPanel, circle?.id, rawCallSkill, eventLog, circles, policy, capabilitySources, overrideStore, manifestsByOrigin]);

  // A tapped bubble button: S6.B screen button (has screen) → open the panel;
  // S6.A inline manifest button (has opId) → dispatch its op against the item;
  // otherwise (B clarification candidate) → bind the id + re-run.
  const onBubbleButton = useCallback((button) => {
    // One-tap fallback accept (the offer bubble's button) — App owns the store + offer.
    if (button?.id === FALLBACK_OFFER_ACTION) { onAcceptFallback?.(); return; }
    // The caretaker signing for the appointment nobody made (the notice bubble's button).
    if (button?.id === 'caretaker:acknowledge') { acknowledgeCaretakerNotice(); return; }
    // "A decision opened" leads in: the Decisions screen, the same target as the circle menu's entry (web parity)
    if (button?.id === GOVERNANCE_OPEN_ACTION) { onGovernance?.(); return; }
    // Task #13 — an onboarding option (onboarding:*) or help affordance (help:topic:* / help:consent:*)
    // routes to the shared onboarding/help handlers before anything else.
    if (typeof button?.id === 'string' && task13ButtonRef.current?.(button.id)) return;
    // "send once" under an answer that lacked the circle's words → the same question again, with them (web parity).
    const once = sendOnceLine(button?.id);
    if (once != null) {
      Promise.resolve(circleBotRef.current?.sendOnce?.(once, { id: circle?.id })).then((r) => { if (r) noteBotTurn(r, once); }).catch(() => {});
      return;
    }
    if (button?.screen) { setScreenPanel({ screen: button.screen }); return; }
    if (button?.opId) {
      // A DEVICE op (an item's "share here") goes through the composer runner — web parity. The circle
      // catalogue does not carry basis on purpose, so resolving there would find nothing.
      const deviceOp = basisManifest.operations.find((o) => o.id === button.opId);
      if (deviceOp) {
        const deviceArg = (deviceOp.params ?? []).find((p) => p?.required)?.name ?? 'itemId';
        runComposerOp(
          button.opId,
          { ...(button.itemId != null ? { [deviceArg]: button.itemId } : {}), ...(button.app ? { app: button.app } : {}) },
          'basis',
        );
        return;
      }
      const op = catalogue?.opsById?.get(button.opId)?.op;
      const arg = op?.surfaces?.slash?.match?.arg
        ?? (op?.params || []).find((p) => p?.pickerSource)?.name
        ?? 'id';
      runCircleCommandResolved({ opId: button.opId, args: button.itemId != null ? { [arg]: button.itemId } : {} });
      return;
    }
    if (button?.id) clarify.pick(button.id, { id: circle?.id });
  }, [clarify, circle?.id, catalogue, runCircleCommandResolved, runComposerOp, onAcceptFallback, acknowledgeCaretakerNotice, noteBotTurn]);

  // B (two-level LLM policy) — the member's PERSONAL default, consulted when the circle policy is
  // 'user'. Persisted via AsyncStorage; seeded from the configured route until a settings UI lands
  // (a stored preference always wins once set).
  const [userLlmDefault, setUserLlmDefault] = useState({ mode: CIRCLE_LLM_BASEURL ? 'local' : 'off' });
  useEffect(() => {
    let alive = true;
    // sealed (ledger L1083): read once the content key is published (at once if it is)
    const off = onShellContentSeal(() => {
      createUserLlmDefaultStore(asyncStorageUserLlmIo(AsyncStorage)).get()
        .then((v) => { if (alive && v && v.mode !== 'off') setUserLlmDefault(v); })
        .catch(() => {});
    });
    return () => { alive = false; off(); };
  }, []);

  // B (per-circle policy) — THIS circle's llmTool is authoritative (same basis.circlePolicy.<id> store the
  // settings screen writes). Unset → the deployment default CIRCLE_LLM_POLICY. Reloads per circle.
  const [circleLlmPolicy, setCircleLlmPolicy] = useState(CIRCLE_LLM_POLICY);
  // This circle's app scope for the LLM tool list (the S6.C per-circle apps). Empty → fall back to the
  // deployment env default (CIRCLE_LLM_APPS), else all apps. Per-circle so a household circle offers
  // household tools while a chores circle offers its own — not a blunt global switch.
  const [circleApps, setCircleApps] = useState([]);
  useEffect(() => {
    let alive = true;
    if (!circle?.id) { setCircleLlmPolicy(CIRCLE_LLM_POLICY); setCircleApps([]); return undefined; }
    AsyncStorage.getItem(`${storageName('circlePolicy')}${circle.id}`)
      .then((s) => {
        if (!alive) return;
        let raw = null;
        try { raw = s ? JSON.parse(s) : null; } catch { raw = null; }
        setCircleLlmPolicy(raw && typeof raw.llmTool === 'string' ? raw.llmTool : CIRCLE_LLM_POLICY);
        setCircleApps(Array.isArray(raw?.apps) ? raw.apps.filter((a) => typeof a === 'string' && a) : []);
      })
      .catch(() => { if (alive) { setCircleLlmPolicy(CIRCLE_LLM_POLICY); setCircleApps([]); } });
    return () => { alive = false; };
  }, [circle?.id]);
  // Per-circle apps win; deployment env is the fallback; neither → all apps (undefined → no scoping).
  const llmApps = circleApps.length ? circleApps : (CIRCLE_LLM_APPS.length ? CIRCLE_LLM_APPS : null);

  // B (circle bot) — the circle composer router: slash command → dispatch; free text addressed to the
  // bot (when the circle's LLM route is on) → interpret → dispatch; everything else → normal circle
  // post (fan-out the already-echoed message). Shared core with web (createCircleDispatch).
  // LLM + embed providers from the member's saved endpoint config (settings), falling back to the
  // EXPO_PUBLIC_* env. Shared with web via buildUserLlmRuntime (the confidential-route guard runs inside).
  // Rebuilds when userLlmDefault changes → a settings save live-applies (the bot useMemo depends on it).
  const llmRuntime = useMemo(() => {
    const env = {
      mode: CIRCLE_LLM_BASEURL ? 'local' : 'off',
      llmBaseUrl: CIRCLE_LLM_BASEURL, llmModel: CIRCLE_LLM_MODEL,
      embedBaseUrl: CIRCLE_EMBED_BASEURL, embedModel: CIRCLE_EMBED_MODEL,
      timeoutMs: CIRCLE_LLM_TIMEOUT_MS,
    };
    const routes = circleRoutesOf(userLlmDefault, { env });
    try { return { ...buildUserLlmRuntime(userLlmDefault, { env }), routes }; }
    catch { return { llmProviders: {}, embedProviders: {}, mode: 'off', routes }; }
  }, [userLlmDefault]);
  const hasEmbedProvider = !!(llmRuntime.embedProviders.local || llmRuntime.embedProviders.cloud);

  // The ONE assistant composition (assistantEngine.js, shared with web + the Telegram shell): the
  // deterministic gate for the user's locale, retrieval over this circle's items (semantic when an embed
  // route is configured, else lexical; ranking lives once in circleRetriever), the recent circle turns as
  // memory, and the interpreter over the circle's policy + the member's default. This shell injects only
  // its adapters: the circle policy, the live providers, loadItems, the vector store, and the sinks below.
  const circleBot = useMemo(() => createAssistantEngine({
    catalogue,
    lang: lang(),
    // Circle policy is authoritative (this circle's own llmTool); 'user' delegates to the member default.
    // `apps` scopes the LLM's tool list to the relevant app origins (per-circle policy.apps, env fallback).
    policy: { llmTool: circleLlmPolicy, ...(llmApps ? { apps: llmApps } : {}) },
    userDefault: { mode: llmRuntime.mode },
    llmProviders: llmRuntime.llmProviders,
    interpret: interpretToCommand,
    // On a route somebody outside can read, the circle's words stay here (the engine's rule), web parity.
    route: () => llmRuntime.routes.llm,
    embedRoute: () => llmRuntime.routes.embed,
    // Conversation memory — the recent circle turns (latest via rowsRef), web parity.
    recentTurns: (o) => recentCircleTurns({ ...o, rows: rowsRef.current, limit: 6 }),
    botName: CIRCLE_BOT_NAME,
    embed: hasEmbedProvider
      ? async (texts) => {
          const embedder = resolveCircleEmbedder({
            circlePolicy: { llmTool: circleLlmPolicy },
            userDefault:  { mode: llmRuntime.mode },
            providers:    llmRuntime.embedProviders,
            route:        llmRuntime.routes.embed,   // on a route somebody outside can read: by words (the shared rule)
          });
          if (!embedder) throw new Error('no-embedder');   // → graceful tier-1 lexical fallback
          return embedder.embed(texts);
        }
      : undefined,
    loadItems: (ctx) => loadCircleItems({ callSkill: resolveSkill, circleId: ctx?.circleId ?? circle?.id }),
    // Persistence seam (vectorStore) — PodSearch persists vectors under private/state/search-index/circle-rag/<id>/
    // (never sharing/); the circle's available pseudo-pod StorageBackend, in-memory in the standalone posture.
    vectorStore: circleSearchVectorStore,
    retrieverScope: 'circle-rag',
    dispatch: (input, ctx) => {
      let cmd = input;
      if (typeof input === 'string') {
        const parsed = catalogue ? parseInput(input, catalogue) : null;
        cmd = parsed && parsed.kind === 'slash' && parsed.opId ? { opId: parsed.opId, args: parsed.args || {} } : null;
      }
      if (!cmd || !cmd.opId) { appendCircleMessage({ actor: 'bot', text: t('circle.bot.unknown') }); return; }
      // E2 bulk fan-out ("/done all"): resolveDispatch flags it; run over the last listing, bypassing clarify.
      try {
        const r = resolveDispatch({ kind: 'slash', opId: cmd.opId, args: cmd.args || {} }, catalogue);
        if (r && r.kind === 'bulk') return handleCircleBulk(r);
      } catch { /* not bulk → normal path */ }
      return clarify.run(cmd, { id: circle?.id, ...doorOnly(ctx) });   // the door the engine named rides the clarify scope
    },
    postToCircle: (text, ctx) => { if (ctx?.msgId) broadcastFanOut({ msgId: ctx.msgId, text, ts: ctx.ts ?? Date.now() }); },
    // Addressed the bot, but the LLM mapped it to no tool → reply instead of going silent.
    // When circle words stayed here, the bubble says so and offers to send them for this one question (web parity).
    onNoMatch: (line, _ctx, opts) => { appendCircleMessage({ actor: 'bot', ...circleAssistantReply(opts, { line, route: llmRuntime.routes.llm, t, fallbackKey: 'circle.bot.unknown' }) }); },
    // Smart chat off / unreachable → plain-language "basic mode" reply (contextual indicator, no badge).
    onLlmUnavailable: () => { appendCircleMessage({ actor: 'bot', text: t('circle.bot.basic_mode') }); },
    // Read-then-act (web parity): a read the model picks is looked at — the same gate as every dispatch here, painted
    // nowhere — and handed back to it once, so "haal de melk eraf" acts instead of showing the list.
    peek: createPeek({
      catalogue: () => catalogue,
      deny: async (ready) => capabilityDenyFor(ready),
      run: (ready, ctx) => runDispatch(scopeReadyDispatch(ready, circle?.id), rawCallSkill, doorOnly(ctx)),
    }),
    // No collect window here (web parity): in a circle composer a person types one line on purpose, and a wait on
    // every bot reply would read as a slow app. The lane still takes the circle's lines one turn at a time.
    collectMs: 0,
    // The pending ask ("which list?") is answered in the lane, so a line typed while the turn that asks is still
    // running answers it, instead of going to the circle or to the model as a new request.
    claim: followUpClaim({
      pending: () => pendingFollowUpRef.current,
      clear: () => { pendingFollowUpRef.current = null; },
      dispatchReady: (cmd) => runCircleCommandResolved(cmd),
      catalogue,
    }),
  }), [catalogue, clarify, circle?.id, resolveSkill, appendCircleMessage, broadcastFanOut, llmRuntime, hasEmbedProvider, circleLlmPolicy, llmApps, handleCircleBulk, runCircleCommandResolved, rawCallSkill, capabilityDenyFor]);
  circleBotRef.current = circleBot;

  // ── Task #13 — onboarding-as-bot-chat + standing help Q&A (thin twin of web circleApp.js) ──────────
  // The confidential-route-aware help LLM binding (parity with web's circleHelpLlm): ready() reflects
  // whether an LLM is actually resolved for this circle; confidential() carries the #37 honesty signal;
  // answer() returns the model's spoken reply (or null → never faked). Reuses the SAME resolution the
  // circle bot uses (resolveCircleLlm over this circle's policy + the member's live providers).
  const circleHelpLlm = useMemo(() => {
    const resolve = () => resolveCircleLlm({
      circlePolicy: { llmTool: circleLlmPolicy },
      userDefault:  { mode: llmRuntime.mode },
      providers:    llmRuntime.llmProviders,
    });
    return {
      ready: () => { try { return resolve() != null; } catch { return false; } },
      confidential: () => !!llmRuntime.confidential,
      answer: async (query) => {
        const llm = resolve();
        if (!llm) return null;
        // #38 — DEDICATED help-answer path (grounded in the kaartjes), NOT interpretToCommand's tool prompt.
        const ans = await answerHelpViaLlm({ query, lang: lang(), client: llm, deck: helpDeck });
        return ans && ans.text ? ans.text : null;
      },
    };
  }, [circleLlmPolicy, llmRuntime]);

  // The onboarding conversation run-state (shared driver) + the first-run guards. The template is built for
  // the language ACTIVE when the flow starts (see maybeStartOnboarding) — NOT at mount, which resolved
  // before the app language settled and rendered English bubbles on a Dutch app. Mirrors how the kaartjes
  // answers localise at call-time. (Web additionally hot-loads a remote copy — parity tail.)
  const onboardingTemplateRef = useRef(null);
  const onboardingRunStateRef = useRef(null);
  const onboardingPostedRef = useRef(false);
  const helpPendingQueryRef = useRef(null);   // the miss awaiting a "ja, doorsturen" tap

  // Post the driver's bot bubbles into the circle (each a bot bubble; a choice bubble carries its option
  // buttons, mapped from the shared {label, action} to the mobile {id, label} bubble-button model).
  const postOnboardingBubbles = useCallback((bubbles) => {
    for (const b of (Array.isArray(bubbles) ? bubbles : [])) {
      const buttons = Array.isArray(b.buttons) ? b.buttons.map((btn) => ({ id: btn.action, label: btn.label })) : undefined;
      appendCircleMessage({ actor: 'bot', text: b.text, buttons });
    }
  }, [appendCircleMessage]);

  // Kick off onboarding the first time the help circle opens (unless it already ran, or an onboarding is
  // already in the persisted stream — a reopen mid-flow). Idempotent via the persisted onboardingDone flag.
  const maybeStartOnboarding = useCallback(async () => {
    if (circle?.id !== HELP_CIRCLE_ID || onboardingPostedRef.current || !onboardingFlags) return;
    if (await onboardingFlags.isOnboardingDone()) { onboardingPostedRef.current = true; return; }
    if ((rowsRef.current || []).some((r) => r.actor === 'bot' || r.event?.actor === 'bot')) { onboardingPostedRef.current = true; return; }
    onboardingPostedRef.current = true;
    const template = buildOnboardingTemplate(lang());   // resolve language NOW, not at mount
    onboardingTemplateRef.current = template;
    const turn = onboardingTurn(template, startGuidedSetup(template));
    postOnboardingBubbles(turn.bubbles);
    onboardingRunStateRef.current = turn.state;
    if (turn.done) {
      if (turn.handoff) onCreateCircle?.();
      await onboardingFlags.markOnboardingDone();
    }
  }, [circle?.id, onboardingFlags, postOnboardingBubbles, onCreateCircle]);

  // A tapped onboarding option: echo the pick, advance the flow, post the next bubbles, and on a handoff
  // open the mobile create flow (marking onboarding done either way).
  const handleOnboardingAnswer = useCallback(async (value) => {
    if (circle?.id !== HELP_CIRCLE_ID || !onboardingRunStateRef.current) return;
    const r = answerOnboarding(onboardingTemplateRef.current, onboardingRunStateRef.current, value);
    if (r.echo) appendCircleMessage({ actor: 'me', text: r.echo });
    onboardingRunStateRef.current = r.state;
    if (r.handoff) { await onboardingFlags?.markOnboardingDone(); onCreateCircle?.(); return; }
    postOnboardingBubbles(r.bubbles);
    if (r.done) await onboardingFlags?.markOnboardingDone();
  }, [circle?.id, appendCircleMessage, postOnboardingBubbles, onboardingFlags, onCreateCircle]);

  // Post the deterministic set-topic chips ("of kies zelf"); honest=true frames them as the ONLY answerable
  // topics (the no-assistant fallback). Each chip carries its help:topic:<id> action as the mobile button id.
  // After a question (`query`): its five likeliest topics, the rest behind "all topics"; without one, every topic (web parity).
  const postHelpTopicChips = useCallback(({ honest = false, query = null } = {}) => {
    const chips = helpTopicChips({ lang: lang(), query, allLabel: t('circle.help.all_topics') }).map((c) => ({ id: c.action, label: c.label }));
    appendCircleMessage({ actor: 'bot', text: honest ? t('circle.help.no_llm_topics') : t('circle.help.pick_topic'), buttons: chips });
  }, [appendCircleMessage]);

  // Layer-2 execution — forward the query through the consent-gated route; badge the provenance for the
  // ACTUAL route (#37). A null/failed answer is surfaced HONESTLY (never faked) + the set topics.
  const runHelpLlm = useCallback(async (query) => {
    let reply = null;
    try { reply = await circleHelpLlm.answer(query); }
    catch { appendCircleMessage({ actor: 'bot', text: t('circle.help.llm_unavailable') }); return; }
    if (reply) {
      const { badgeKey } = helpLlmLabelKeys({ confidential: circleHelpLlm.confidential() });
      appendCircleMessage({ actor: 'bot', text: reply, provenance: t(badgeKey) });
      return;
    }
    appendCircleMessage({ actor: 'bot', text: t('circle.help.llm_no_answer') });
    postHelpTopicChips();
  }, [circleHelpLlm, appendCircleMessage, postHelpTopicChips]);

  // Answer a posted help message. HIT → the card + its transparency badge (deterministic, nothing leaves).
  // MISS → the consent card when an LLM is connected, else the honest set-topics.
  const answerHelpMessage = useCallback(async (query) => {
    const route = routeHelpMessage(query, { lang: lang(), llmReady: circleHelpLlm.ready() });
    if (route.kind === 'hit') { appendCircleMessage({ actor: 'bot', text: route.text, provenance: route.provenance }); return; }
    if (route.kind === 'consent') {
      helpPendingQueryRef.current = { circleId: circle?.id, query };
      // #37 — name the route honestly: "vertrouwelijke assistent" only when it truly is confidential.
      const { consentKey } = helpLlmLabelKeys({ confidential: circleHelpLlm.confidential() });
      appendCircleMessage({
        actor: 'bot', text: t(consentKey), consent: true,
        buttons: [
          { id: helpConsentAction('yes'), label: t('circle.help.consent_yes'), variant: 'primary' },
          { id: helpConsentAction('no'),  label: t('circle.help.consent_no'),  variant: 'secondary' },
        ],
      });
      return;
    }
    postHelpTopicChips({ honest: true, query });
  }, [circleHelpLlm, appendCircleMessage, circle?.id, postHelpTopicChips]);

  // A tapped help button: a topic chip resolves deterministically; a consent choice forwards to the LLM
  // ("ja, doorsturen") or offers the set topics to pick from ("nee, ik kies zelf").
  const handleHelpAction = useCallback(async (help) => {
    // "all topics" after the likeliest few: the whole list (web parity)
    if (help.kind === 'all') { postHelpTopicChips(); return; }
    if (help.kind === 'topic') {
      const ans = resolveHelpTopic(help.id, { lang: lang() });
      if (ans) appendCircleMessage({ actor: 'bot', text: ans.text, provenance: ans.provenance });
      return;
    }
    if (help.kind === 'consent') {
      if (help.value === 'no') { postHelpTopicChips({ query: helpPendingQueryRef.current?.circleId === circle?.id ? helpPendingQueryRef.current.query : null }); return; }
      if (help.value === 'yes') {
        const pending = helpPendingQueryRef.current && helpPendingQueryRef.current.circleId === circle?.id ? helpPendingQueryRef.current.query : null;
        helpPendingQueryRef.current = null;
        if (pending != null) await runHelpLlm(pending);
      }
    }
  }, [appendCircleMessage, postHelpTopicChips, circle?.id, runHelpLlm]);

  // Latest-ref for onBubbleButton (defined earlier): route an onboarding/help button id, or return false.
  const routeTask13Button = useCallback((id) => {
    const ob = parseOnboardingAction(id);
    if (ob) { handleOnboardingAnswer(ob); return true; }
    const hp = parseHelpAction(id);
    if (hp) { handleHelpAction(hp); return true; }
    return false;
  }, [handleOnboardingAnswer, handleHelpAction]);
  task13ButtonRef.current = routeTask13Button;

  // Run the guided onboarding the first time the help circle opens; reset the per-circle guards on change.
  useEffect(() => {
    onboardingPostedRef.current = false;
    onboardingRunStateRef.current = null;
    helpPendingQueryRef.current = null;
    maybeStartOnboarding().catch((e) => console.warn('[circle] onboarding start failed', e?.message ?? e));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [circle?.id, maybeStartOnboarding]);

  // circle chat send: echo + route to the circle bot.
  const sendCircleChat = useCallback(async () => {
    const text = composerText.trim();
    if (!text || !eventLog?.append || !circle?.id) return;
    // a slash command opens a declared list-screen (the CHAT entry; web≡mobile).
    const scr = text.match(/^\/(contacts|noticeboard)\b/i);
    if (scr && sectionForScreen(manifestsByOrigin, scr[1].toLowerCase())) { setComposerText(''); setScreenPanel({ screen: scr[1].toLowerCase() }); return; }
    // G17 — circle/transport slash commands (`/set-relay`, `/transport-mode`, `/settings`, `/transports`)
    // dispatch as BUILT-INS (settings/transport handlers) instead of routing to the bot/LLM. Same shared
    // classifier the web composer uses (invariants #1/#2).
    const builtin = parseCircleBuiltin(text);
    if (builtin) {
      setComposerText('');
      if (builtin.opId === 'settings') { onSettings?.(); return; }
      if (builtin.opId === 'set-relay') {
        // web≡mobile: report the STORED/effective relay + whether the reconnect actually
        // succeeded — not a blind echo of the typed URL (circleApp.js set-relay builtin).
        const r = await onCircleControl('set-relay', builtin.args);
        appendCircleMessage({ actor: 'bot', text: r?.ok
          ? t('circle.settings.relay_applied', { url: r.effective || t('circle.settings.transports_none') })
          : t('circle.settings.relay_failed', { error: r?.error ?? 'unknown' }) });
        return;
      }
      if (builtin.opId === 'transport-mode') {
        const mode = builtin.args?.mode;
        if (TRANSPORT_MODES.includes(String(mode))) {
          await onCircleControl('transport-mode', builtin.args);
          appendCircleMessage({ actor: 'bot', text: t('circle.settings.transport_set', { mode: t(`circle.settings.transportMode_opt.${mode}`) }) });
        } else {
          appendCircleMessage({ actor: 'bot', text: t('circle.settings.transport_bad', { mode: mode ?? '—' }) });
        }
        return;
      }
      if (builtin.opId === 'transports') {
        // the mode by its label, never the value 'relay' (shared with web)
        appendCircleMessage({ actor: 'bot', text: transportsStatusLine(circleTransport || {}, t) });
        return;
      }
      if (builtin.opId === 'security-status') {
        // web≡mobile parity (circleApp.js): the shared security-status report — what the circle boundary is
        // ENFORCING (refused senders + members still on their canonical key). Without this branch it fell
        // through to the bot path and never ran (#18). Routed via `onCircleControl` (the launcher owns the
        // agent `bundle`; CircleDetail is threaded the specific callback, not the whole bundle).
        const r = await onCircleControl?.('security-status', {});
        appendCircleMessage({ actor: 'bot', text: r?.message ?? '' });
        return;
      }
    }
    // Any OTHER command this device declares — the typed door for basis's own ops, now that they are on
    // the waist. The five above are hand-written because each does more than dispatch an op (opens a
    // screen, persists a relay URL, flips a transport); everything else IS just the op, so it goes
    // through the same `{opId, args} → callSkill` every other surface uses, with the args read by the
    // rule the manifest declared. web ≡ mobile: circleApp.js does exactly this, from the same seam.
    const typedCommand = composerCommands.parse(text);
    if (typedCommand && typedCommand.appOrigin === 'basis') {
      setComposerText('');
      const r = await onCircleControl?.(typedCommand.opId, typedCommand.args ?? {});
      const said = typeof r?.message === 'string' ? r.message
        : typeof r?.error === 'string' ? r.error
        : r == null ? '' : JSON.stringify(r);
      if (said) appendCircleMessage({ actor: 'bot', text: said });
      return;
    }
    setComposerText('');
    // An answer to the bot's pending ask ("which list?") is not handled here: it goes to the bot below like any line,
    // and the assistant's lane hands it to the ask (`followUpClaim`) when its turn comes — also when the turn that
    // asks was still running as it was typed. So nothing else may take the line first while an ask is pending.
    const answering = pendingFollowUpRef.current != null;
    // A line naming a bot MEMBER of this circle (a household bot that says it is a function) is that member's: the
    // local assistant stays quiet for it — one line, one answer (web parity, the shared `namesAFunctionMember`).
    const forAnotherBot = namesAFunctionMember(text, circleMembersRef.current);
    // Conversational follow-up: the bot just asked a free-text question (llm-reply '?'). Route THIS line
    // back to it — force-addressed so handle() interprets it (recent turns give it the context) — instead
    // of broadcasting it to the circle. So "which list?" → "shopping" continues the conversation, no tag.
    if (!answering && awaitingBotReply && !text.startsWith('/') && !forAnotherBot) {
      const prev = awaitingBotReply;
      setAwaitingBotReply(null);
      const appended = appendCircleMessage({ actor: 'me', text });
      const line = addressesBot(text, CIRCLE_BOT_NAME) ? text : `@${CIRCLE_BOT_NAME} ${text}`;
      // Thread the prior exchange so a bare answer resolves: [original ask] → [bot's question] → [answer].
      const history = [
        { role: 'user', content: prev.query },
        { role: 'assistant', content: prev.question },
      ].filter((m) => m.content);
      const r = await Promise.resolve(circleBot.handle(line, { id: circle.id, msgId: appended?.msgId, ts: appended?.ts, history })).catch(() => null);
      noteBotTurn(r, text);
      return;
    }
    // Task #13 — /help (+/hulp) opens the deterministic set-topic chips (no assistant needed).
    if (/^\/(help|hulp)\b/i.test(text)) { appendCircleMessage({ actor: 'me', text }); postHelpTopicChips(); return; }
    // Task #13 — standing help Q&A. When the Onderling-bot is ADDRESSED in this circle (the 1:1 help
    // circle: always; a group: only when @-tagged, per the shared botIsAddressed gate), answer from the
    // deterministic kaartjes engine BEFORE the command bot / fan-out. A miss offers the consent-gated LLM
    // (when one is connected) or the honest set topics. Uses the #37 route-conditional wording (shared).
    const members = circleMembersRef.current;
    const helpBot = (members || []).find((m) => m && (m.relation === 'agent' || m.isBot === true));
    if (!answering && helpBot && botIsAddressed({ text, circleMembers: members, selfWebid: myWebidRef.current || null, botMember: helpBot })) {
      // Strip the @-tag from a GROUP mention before matching; a 1:1 line (no tag) is passed verbatim.
      const solo = oneToOneBotLabel({ members, selfWebid: myWebidRef.current || null, fallbackLabel: 'bot' }) != null;
      const q = solo ? text : stripBotTag(text, helpBot.name ?? helpBot.displayName ?? helpBot.label ?? '');
      appendOwnLine({ text });
      await answerHelpMessage(q);
      return;
    }
    // A plain typed line fans out to the whole circle → scope 'circle' (web parity).
    const appended = appendOwnLine({ text });
    // Fire-and-forget: the bot posts its own reply bubble; swallow rejections so a failed turn can't
    // surface as an unhandled promise rejection. noteBotTurn arms the conversational follow-up if the
    // bot replied with a question.
    Promise.resolve(circleBot.handle(text, { id: circle.id, msgId: appended?.msgId, ts: appended?.ts, ...(forAnotherBot ? { forAnotherBot: true } : {}) })).then((r) => {
      noteBotTurn(r, text);
      // An /addtask (or any task-touching) turn ran through the bot — refresh the Taken tab
      // so a newly-created task appears there without a manual reload.
      if (activeTab === 'tasks') setTasksReloadTick((n) => n + 1);
    }).catch(() => {});
  }, [composerText, eventLog, circle?.id, appendCircleMessage, appendOwnLine, circleBot, awaitingBotReply, noteBotTurn, manifestsByOrigin, postHelpTopicChips, answerHelpMessage, activeTab, onCircleControl, circleTransport, onSettings, composerCommands, t]);

  // δ.2 — tap-to-retry on the failed icon.  Looks up the original
  // text from the eventLog so we don't have to remember it elsewhere.
  const onRetryDelivery = useCallback((msgId) => {
    if (!eventLog?.query) return;
    const evt = eventLog.query({ excludeMuted: true }).find((e) => e.id === msgId);
    const text = evt?.payload?.text;
    const ts   = evt?.ts ?? Date.now();
    if (typeof text !== 'string' || !text) return;
    // Web parity: a retry re-fans the ORIGINAL message including its media embed, not a text-only copy.
    broadcastFanOut({ msgId, text, ts, card: evt?.payload?.card });
  }, [eventLog, broadcastFanOut]);

  // Proof-of-Location: the passive placeholder row was removed 2026-06-25 (parked feature, /
  // ). The seam stays in the tree (src/v2/circlePol.js + getPolStatus + circle.pol.* locale) so
  // re-surfacing it later is just re-adding the row. See REMAINING-WORK.md "Proof-of-Location (parked)".

  const [menuOpen, setMenuOpen] = useState(false);
  // a chat line's long-press menu: { row, title, rows } (`messageMenuRows`), null while shut
  const [lineMenu, setLineMenu] = useState(null);

  return (
    <View style={styles.page} testID="circle-detail">
      {/* The head: the shared header part — the back link above ("‹ Circles": circleHead.js says where it goes and what it
          says), the circle's name with the "⋯" beside it; the tabs follow right under it. */}
      <ScreenHeader
        back={{ label: head.back.place, onBack }}
        title={head.title}
        button={head.menu ? { label: '⋯', variant: 'ghost', a11yLabel: t('circle.view.more'), onPress: () => setMenuOpen(true) } : null}
        testID="circle-detail-head" backTestID="circle-detail-back" buttonTestID="circle-detail-more" />
      {/* Chat ↔ Screen pill (v2 §4).
          React Native's accessibilityRole vocabulary doesn't include
          'group' (that's a web-only ARIA role).  The buttons inside
          carry their own role + accessibilityState; the wrapper just
          needs a label for screen-reader context. */}
      {alphaViewModes().length > 1 ? (
      <View
        style={styles.viewToggle}
        accessibilityLabel={t('circle.view.view_toggle_label')}
        testID="circle-detail-view-toggle"
      >
        {alphaViewModes().map((mode) => (
          <Pressable
            key={mode}
            accessibilityRole="button"
            accessibilityState={{ selected: mode === viewMode }}
            testID={`circle-detail-view-${mode}`}
            onPress={() => { if (mode !== viewMode) setViewMode(mode); }}
            style={[styles.viewToggleBtn, mode === viewMode && styles.viewToggleBtnActive]}
          >
            <Text style={[styles.viewToggleText, mode === viewMode && styles.viewToggleTextActive]}>
              {t(`circle.view.view_${mode}`)}
            </Text>
          </Pressable>
        ))}
      </View>
      ) : null}
      {head.memberLine && circle.memberCount != null ? (
        <Text style={styles.tileMeta}>{t('circle.members', { count: circle.memberCount })}</Text>
      ) : null}
      {/* the circle's tabs, under its name (derived from policy.features by the shared buildCircleTabs). Only with ≥ 2
          tabs (a single-tab circle has nothing to switch between), never in screen mode. */}
      {tabs.length >= 2 && viewMode !== 'screen' ? (
        <CircleTabs
          tabs={tabs}
          active={activeTab}
          testID="circle-detail-tabs"
          tabTestID={(id) => `circle-detail-tab-${id}`}
          onTab={(id) => {
            if (id === activeTab) { setTabRetap((n) => n + 1); return; }
            setActiveTab(id);
            // count tab use so the often-used row reflects reality
            const f = featureForTabId(id);
            if (f && circle?.id) actionFrequency.bump(circle.id, f);
          }} />
      ) : null}

      {/* The "⋯" menu: the shared window, titled with the circle's name, a row per projected action (`moreMenuRows`
          over the shared `circleActionsMobile` selector, web ≡ mobile by construction), each opening its place; an
          admin-only row waits grey with the sentence that says why while the roster is unknown. id → the host-wired
          handler; each shell wires its own mechanism for a destination (e.g. `contacts` → setScreenPanel here). */}
      <PartWindow visible={menuOpen} title={circle.name || circle.id} onClose={() => setMenuOpen(false)} testID="circle-detail-more-menu">
        {menuOpen ? moreMenuRows(circleActionsMobile(basisManifest, { policy, availability: circleAvailability, isAdmin: mandateViewer.isAdmin }))
          .map((row) => {
            const handlers = {
              invite: onInvite, settings: onSettings, lists: onLists,
              contacts: () => setScreenPanel({ screen: 'contacts' }),   // filterable list-screen
              viewAs: onViewAs, advisor: onAdvisor, skills: onSkills,
              files: onFiles, rules: onRules, recipes: onRecipes, admin: onAdmin, share: onShare,
              governance: onGovernance,
            };
            const on = handlers[row.id];
            const token = { override: 'mine', viewAs: 'viewas' }[row.id] ?? row.id;
            return (
              <MenuRow key={row.id} label={t(row.labelKey)} opens={row.opens} disabled={row.disabled}
                reason={row.reasonKey ? t(row.reasonKey) : null}
                onPress={() => { setMenuOpen(false); on?.(); }} testID={`circle-detail-${token}`} />
            );
          }) : null}
      </PartWindow>

      {/* A chat line's long-press menu: the shared window, a row per `messageMenuRows` row (web: a right-click on the
          line opens the same rows). */}
      <PartWindow visible={!!lineMenu} title={lineMenu?.title ?? ''} onClose={() => setLineMenu(null)} testID="circle-line-menu">
        {lineMenu ? lineMenu.rows.map((r) => {
          const acts = { report: typeof onReportMessage === 'function' ? () => onReportMessage(lineMenu.row) : null };
          if (typeof acts[r.id] !== 'function') return null;
          return (
            <MenuRow key={r.id} label={t(r.labelKey)} sub={r.subKey ? t(r.subKey) : null} opens={r.opens} danger={r.danger}
              onPress={() => { setLineMenu(null); acts[r.id](); }} testID={`circle-line-menu-${r.id}`} />
          );
        }) : null}
      </PartWindow>

      {/* Proof-of-Location row removed 2026-06-25 (parked — see REMAINING-WORK.md). */}
      {myListTasks.length > 0 ? (
        <View style={styles.onYourList} testID="circle-detail-on-your-list">
          <Text style={styles.onYourListTitle}>{t('circle.on_your_list')}</Text>
          {myListTasks.map((task) => (
            <View key={task.id} style={styles.onYourListRow}>
              <Text style={styles.onYourListText} numberOfLines={2}>
                {task.text || task.title || task.label || String(task.id ?? '')}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      {/* body switches by active tab. CONVERSATION = chat-style
          mixed stream; other tabs are placeholders until their content
          surfaces land in follow-up slices.
          screen-mode wins over the tab body: the whole pane
          becomes the (placeholder) recept'd page. */}
      {/* Bulletin restyle — the CONVERSATION chat stream renders as ONE bot card (mirror of
          onderling.org's .chatbox / web's circle-view__chat-card): a header strip (green
          presence dot + the circle assistant's name) over the message log, framed by a
          2px-ink border. The noticeboard / screen / members tabs keep the plain body. The
          header + the bordered scroll are stacked siblings that read as one contiguous
          card (matching 2px-ink sides). */}
      {viewMode !== 'screen' && activeTab === 'conversation' && botLabel ? (
        <View style={styles.chatHead} testID="circle-detail-bot-head">
          <View style={styles.chatDot} />
          <Text style={styles.chatName}>{botLabel}</Text>
        </View>
      ) : null}
      <ScrollView
        contentContainerStyle={viewMode !== 'screen' && activeTab === 'conversation' ? [styles.list, styles.chatListPad] : styles.list}
        style={viewMode !== 'screen' && activeTab === 'conversation' ? styles.chatScroll : undefined}
        testID="circle-detail-stream"
        // A button pressed with the keyboard up must PRESS, not only close the keyboard: the board's Post took two taps
        // (the first was eaten), so an ask typed and posted once was never posted (walked on an emulator 2026-10-22).
        keyboardShouldPersistTaps="handled"
        ref={streamScrollRef}
        // "My own message never appears in the Conversation" — it DID appear, at the bottom, below the
        // fold. Bubbles render oldest-first, this pane never scrolled, and nothing here moved the
        // viewport, so a send into a conversation that already filled the screen looked like a message
        // that had been dropped (it reached the peers the whole time). The sibling chat surface
        // (`ChatScreen`) has had this since it was written; this one never got it.
        // Gated on the chat tab: the noticeboard / members / taken bodies are lists you read from the top.
        onContentSizeChange={() => {
          if (viewMode === 'screen' || activeTab !== 'conversation') return;
          streamScrollRef.current?.scrollToEnd?.({ animated: true });
        }}
      >
        {viewMode === 'screen' ? (
          // α.1e — render the materialized recipe blocks.  CircleScreenView
          // handles per-block status (ok / empty / error) + top-level
          // empty-state when no recipe is set up yet.
          <CircleScreenView circleId={circle?.id ?? null} blocks={screenBlocks} onAction={onScreenAction}
            onEmbedOpen={({ screen, ref }) => { if (screen) setScreenPanel({ screen, highlightRef: ref }); }} />
        ) : activeTab === 'noticeboard' ? (
          // S1 #1 — the circle noticeboard (its own composer + post list), scoped to
          // the open circle (S4 per-circle restructure — see pinboardCall above).
          <CircleNoticeboard circleId={circle?.id ?? null} callSkill={pinboardCall} onRefusal={tellRefusal} onPinboardEvent={onPinboardEvent} refreshKey={tabRetap} media={circleMedia} selfProfileId={selfProfileId}
            readOnlyNote={gate.canClose ? t(gate.noteKey) : null} onCloseRemoved={gate.canClose ? onCloseRemoved : null}
            contactChannel={contactChannel}
            askOffering={askOffering}
            notePeer={notePeer}
            identityOf={identityOf}
            members={tabMembers}
            viewerId={mandateViewer?.viewerWebid ?? null}
            revealPolicy={policy?.revealPolicy ?? 'pairwise'}
            onReplied={({ toPubKey, contactId }) => onOpenContact?.({ contactId: contactId ?? toPubKey, peerAddr: toPubKey, name: toPubKey })}
            onOpenContact={onOpenContact}
            onPeerMuted={() => setMembersReloadTick((n) => n + 1)}
            onReportPost={onReportPost}
            onEmbedOpen={({ screen, ref }) => { if (screen) setScreenPanel({ screen, highlightRef: ref }); }} />
        ) : activeTab === 'members' ? (
          // MEMBERS — the circle's member roster (listGroupMembers → normalizeCircleMembers). web≡mobile.
          // An admin invites from where the members are: the ⋯ menu's own `invite` act (onInvite), not a second one.
          <>
          {mandateViewer.isAdmin && typeof onInvite === 'function' ? (
            <Btn variant="primary" testID="circle-members-invite" label={t('circle.invite.menu')} onPress={() => onInvite()} />
          ) : null}
          {tabMembers == null ? (
            <Text style={styles.placeholder}>{t('circle.members_tab.loading')}</Text>
          ) : tabMembers.length === 0 ? (
            <Text style={styles.placeholder}>{t('circle.members_tab.empty')}</Text>
          ) : (<>
            {/* Stale-rules banner (web parity) — YOUR acceptance is older than the circle's current
                rules version. Informative + voluntary: staleness never locks anyone out. The button
                emits the member's own signed rules-accept, then reloads the roster. */}
            {(() => {
              const selfRow = mandateViewer.viewerWebid != null
                ? tabMembers.find((m) => m.id === mandateViewer.viewerWebid) : null;
              if (!selfRow?.rules?.stale) return null;
              return (
                <View style={styles.rulesBanner} testID="circle-rules-banner">
                  <Text style={styles.rulesBannerText}>
                    {t('circle.members_tab.rules_banner', { accepted: selfRow.rules.accepted, current: selfRow.rules.current })}
                  </Text>
                  <Pressable
                    style={styles.rulesBannerBtn}
                    accessibilityRole="button"
                    onPress={async () => {
                      try { await pinboardCall('pinboard', 'acceptGroupRules', { groupId: circle.id }); } catch { /* voluntary */ }
                      setMembersReloadTick((n) => n + 1);
                    }}
                  >
                    <Text style={styles.rulesBannerBtnText}>{t('circle.members_tab.rules_banner_accept')}</Text>
                  </Pressable>
                </View>
              );
            })()}
            {tabMembers.map((m) => {
              const isSelf = mandateViewer.viewerWebid != null && m.id === mandateViewer.viewerWebid;
              return (
                // §2 — tap a member row → their persona card; tap your own row → self-view.
                <Pressable
                  key={m.id}
                  style={styles.memberRow}
                  accessibilityRole="button"
                  testID="circle-member-row"
                  onPress={() => setMemberCard({ member: m, self: isSelf })}
                >
                  {/* THE FACE — the same slot Contacten and the thread header use; the initial comes from the
                      reveal-gated label, never an unreleased name. web≡mobile. */}
                  <FaceView
                    row={{ ...m, name: revealedMemberLabel(m, { viewerId: mandateViewer.viewerWebid ?? null, policy: policy?.revealPolicy ?? 'pairwise' }).primary }}
                    resolvePicture={resolveMemberFace}
                    size={28}
                  />
                  <View style={{ flex: 1 }}>
                    {/* Reveal-gated via the SHARED helper (web parity): the roster row carries `realName`
                        ungated, so an unrevealed member must show their handle, never their name. */}
                    <Text style={styles.memberHandle} numberOfLines={1}>
                      {(() => {
                        const l = revealedMemberLabel(m, { viewerId: mandateViewer.viewerWebid ?? null, policy: policy?.revealPolicy ?? 'pairwise' });
                        return labelShown(l, t);   // a member nobody has named is "Onbekend" (numbered), never their key
                      })()}
                    </Text>
                    {(() => {
                      const sec = revealedMemberLabel(m, { viewerId: mandateViewer.viewerWebid ?? null, policy: policy?.revealPolicy ?? 'pairwise' }).secondary;
                      return sec ? <Text style={styles.memberName} numberOfLines={1}>{sec}</Text> : null;
                    })()}
                    {/* WHO RUNS THE CIRCLE, and how they came to: the role badge (the same rule
                        the admin panel uses) plus the provenance clause — made the circle ·
                        appointed by an admin · took it over because the circle had none left.
                        Both ride the normalised member (m.role, m.admin), computed in shared
                        code; an admin the projection cannot explain shows the badge alone,
                        never a borrowed reason. web≡mobile. */}
                    {/* A BOT on the roster (a member that says it is a function) — said on its row. web≡mobile. */}
                    {m.bot ? <Text style={styles.memberRole} testID="member-bot" numberOfLines={1}>{t('circle.members_tab.bot')}</Text> : null}
                    {/* NOT REACHABLE YET — no address for them here past the re-tell window; heals by itself. web≡mobile. */}
                    {unreachable.has(m.id) ? <Text style={styles.memberRole} testID="member-not-reachable">{t('circle.membership.not_reachable', { name: revealedMemberLabel(m, { viewerId: mandateViewer.viewerWebid ?? null, policy: policy?.revealPolicy ?? 'pairwise' }).primary })}</Text> : null}
                    {m.role && m.role !== 'member' ? (
                      <View style={styles.memberRoleLine}>
                        <Text style={styles.memberRole} numberOfLines={1}>{t(`circle.admin.role.${m.role}`)}</Text>
                        {m.admin ? (
                          <Text
                            style={[styles.memberVia, m.admin.via === 'caretaker' ? styles.memberViaCaretaker : null]}
                            numberOfLines={2}
                          >{t(m.admin.labelKey)}</Text>
                        ) : null}
                      </View>
                    ) : null}
                    {/* Rules acceptance — computed in shared code (memberRulesStatus rides the
                        normalised member as m.rules); stale is visible-but-valid. web≡mobile. */}
                    {m.rules ? (
                      <Text style={[styles.memberRules, m.rules.stale ? styles.memberRulesStale : null]} numberOfLines={1}>
                        {m.rules.stale
                          ? t('circle.members_tab.rules_stale', { accepted: m.rules.accepted, current: m.rules.current })
                          : t('circle.members_tab.rules_ok', { version: m.rules.accepted })}
                      </Text>
                    ) : null}
                  </View>
                  {isSelf ? <Text style={styles.memberYou}>{t('circle.members_tab.you')}</Text> : null}
                </Pressable>
              );
            })}
          </>)}
          </>
        ) : activeTab === 'lists' ? (
          // Lists tab: the circle's lists screen itself (make a list, add an entry, tick one off), the one its menu opened
          <View testID="circle-detail-lists" style={{ flex: 1 }}>
            <CircleListsScreen embedded circleId={circle?.id} storeFor={circleStoreFor} onCircleChanged={onCircleChanged} callSkill={rawCallSkill} onRefusal={tellRefusal} />
          </View>
        ) : activeTab === 'tasks' ? (
          // Taken (tasks) tab — list the circle's tasks with their lifecycle chips + the
          // owner-only entrust chip (the same seam the chat stream uses). Tapping entrust
          // opens the mandate picker; claim/done route to the tasks agent. web≡mobile.
          <View testID="circle-detail-taken">
            {/* the SAME form "+ → Task" opens (attachEntryForType): it used to put "/addtask " into a composer this tab
                does not show, so the button did nothing (walk, 2026-11-05); not painted where no task can be made */}
            {attachEntryForType(attachEntries, 'task') ? (
              <Pressable
                style={styles.takenAdd}
                accessibilityRole="button"
                testID="circle-taken-add"
                onPress={() => runAttachEntry(attachEntryForType(attachEntries, 'task'))}
              >
                <Text style={styles.takenAddText}>{t('circle.view.tasks_add')}</Text>
              </Pressable>
            ) : null}
            {circleTasks.length === 0 ? (
              <Text style={styles.placeholder}>{t('circle.view.tasks_empty')}</Text>
            ) : (
              circleTasks.map((row) => (
                <View key={row.id} style={styles.taskCard} testID="circle-task-row">
                  <Text style={styles.taskText} numberOfLines={2}>
                    {row.text || t('circle.view.tasks_untitled')}
                  </Text>
                  <Text style={styles.taskStatus}>
                    {/* a claimed task says who holds it, through the reveal ladder (shared with web: taskStatusShown) */}
                    {taskStatusShown(row, { members: tabMembers ?? [], viewerId: mandateViewer.viewerWebid ?? null, policy: policy?.revealPolicy ?? 'pairwise', t })}
                  </Text>
                  <View style={styles.rowActions}>
                    {actionsForStreamRow(row, {
                      viewerWebid: mandateViewer.viewerWebid ?? null,
                      isAdmin: mandateViewer.isAdmin ?? false,
                      availability: circleAvailability,
                    }).map((a) => (
                      <Pressable
                        key={a.id}
                        style={[styles.rowActionBtn, a.action === 'mandate' && styles.taskChipMandate, a.disabled ? { opacity: 0.45 } : null]}
                        accessibilityRole="button"
                        disabled={a.disabled === true}   // greyed by the one fold
                        testID={`circle-task-chip-${a.action}`}
                        onPress={() => onRowAction(a, row)}
                      >
                        <Text style={styles.rowActionText}>{t(a.label)}</Text>
                      </Pressable>
                    ))}
                  </View>
                  <ItemDeliveryLine presentation={taskDeliveryOf(taskRowItem(row))} itemId={row.taskId ?? ''} />
                </View>
              ))
            )}
          </View>
        ) : activeTab !== 'conversation' ? null   /* a tab whose surface has not loaded yet paints nothing (web parity) */
        : rows.length === 0 ? (
          <Text style={styles.muted}>{t('circle.view.empty')}</Text>
        ) : (
          renderBubblesWithDayDividers(rows, t, {
            // a picture in the conversation opens with THIS circle's key
            mediaOpener: circleMedia?.mediaGateway?.opener ?? null,
            // a tap on a file card opens it in the phone's own viewer (a PDF reader, a player); a file this phone does not
            // hold is asked of the member who posted it (the message's author); one that cannot open says why
            onOpenCardFile: async (card, text, posterRef) => {
              const read = await readCircleCardFile({ card, media: circleMedia, text, circleId: circle?.id ?? null, posterRef, callSkill: pinboardCall });
              const words = fileOpenWords(read.ok ? await openFileWithPhone(read) : read);
              if (words) appendCircleMessage({ actor: 'bot', text: t(words.key, words.params) });
            },
            deliveryStateFor,
            deliveryReasonFor,
            deliveryWaitingFor,
            deliveryRelayGaveUpFor,
            localActor: 'me',
            onRetryDelivery,
            onBubbleButton,
            // Long BOT bubbles (e.g. a verify-summary) chunk to a preview + Show more/less instead of the 4-line cap.
            isBubbleExpanded: (id) => expandedBubbles.has(id),
            onToggleBubble: toggleBubble,
            // tap a "See also" embed chip → open the item's screen panel (S6.B).
            onEmbedOpen: ({ screen, ref }) => { if (screen) setScreenPanel({ screen, highlightRef: ref }); },
            // Entrust (mandate) — owner-visibility signals + the row-action dispatcher (opens the picker).
            mandateViewer: { ...mandateViewer, localActor: 'me' },
            onRowAction,
            // The circle's one fold — a chip or button whose op the circle withholds is left out or greyed.
            availability: circleAvailability,
            // a line's long-press menu (`messageMenuRows`: "Report message" on someone else's line, a governance
            // `message` report to the circle's admins); the bubble itself holds no button for it
            canReport: typeof onReportMessage === 'function',
            onLineMenu: (row, rows, title) => setLineMenu({ row, rows, title }),
          }, styles)
        )}
      </ScrollView>

      {/* S6.B — chat-triggered screen panel (tasks/agenda overview) in a modal. */}
      <Modal visible={!!screenPanel} animationType="slide" transparent onRequestClose={() => setScreenPanel(null)}>
        <View style={styles.panelBackdrop}>
          <View style={[styles.panelCard, sheetCap]} testID="circle-screen-panel">
            <View style={styles.panelHead}>
              <Text style={styles.panelTitle}>
                {screenPanel ? t(`circle.screen.open.${screenPanel.screen}`, { defaultValue: t('circle.screen.open_generic') }) : ''}
              </Text>
              <Pressable onPress={() => setScreenPanel(null)} testID="circle-screen-panel-close">
                <Text style={styles.panelClose}>✕</Text>
              </Pressable>
            </View>
            {listScreenData?.shape === 'record' ? (
              /* a record-shaped DETAIL screen (read-only key→value, web parity). */
              <ScrollView keyboardShouldPersistTaps="handled" style={SHEET_SCROLL}>
                <CircleRecordScreen record={listScreenData.record} activity={listScreenData.activity ?? null} />
              </ScrollView>
            ) : listScreenData ? (
              /* the interactive list-screen (owns its own scroll + search). */
              <CircleListScreen
                circleId={circle?.id ?? null}
                items={listScreenData.items}
                categoryField={listScreenData.categoryField}
                searchFields={listScreenData.searchFields}
                labelField={listScreenData.labelField}
                defaultAudience={listScreenData.defaultAudience}
                circleNameOf={(id) => circles.find((c) => c?.id === id)?.name ?? null}
                manifestsByOrigin={manifestsByOrigin}
                appOrigin={listScreenData.appOrigin}
                capabilityMatrix={listScreenData.capabilityMatrix}
                onRowAction={({ opId, itemId }) => { setScreenPanel(null); runCircleCommandResolved({ opId, args: { id: itemId } }); }}
                onRowOpen={(screenPanel?.screen === 'agents' || listScreenData.drill)
                  /* personas#1 — on the agents surface a PROFILE row opens the
                     "About me" persona view; other rows keep the drill-down
                     (web parity with openCircleScreenPanel's onRowOpen). */
                  ? ({ item }) => {
                      if (screenPanel?.screen === 'agents' && item?.role === 'profile') {
                        setScreenPanel(null);
                        setAboutMePersona(item?.agentId ?? item?.id);
                        return;
                      }
                      if (listScreenData.drill) setScreenPanel({
                        screen: listScreenData.drill.screenId,
                        context: selectionContextFor(listScreenData.drill, item, listScreenData.screenContext),
                      });
                    }
                  : undefined}
              />
            ) : (
              <ScrollView keyboardShouldPersistTaps="handled" ref={panelScrollRef}>
                <View ref={panelContentRef} collapsable={false}>
                  <CircleScreenView circleId={circle?.id ?? null} blocks={panelBlocks} highlightRef={screenPanel?.highlightRef}
                    highlightRowRef={highlightRowRef} onHighlightLayout={scrollPanelToHighlight}
                    onEmbedOpen={({ screen, ref }) => { if (screen) setScreenPanel({ screen, highlightRef: ref }); }} />
                </View>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* §2 — member-persona card / self-view, opened by tapping a MEMBERS-tab row. */}
      <Modal visible={!!memberCard} animationType="slide" transparent onRequestClose={() => setMemberCard(null)}>
        <View style={styles.panelBackdrop}>
          <View style={[styles.panelCard, sheetCap]}>
            {memberCard ? (
              <CircleMemberCardScreen
                member={memberCard.member}
                self={memberCard.self}
                roster={Array.isArray(tabMembers) ? tabMembers : []}
                myWebid={mandateViewer.viewerWebid ?? null}
                policy={policy?.revealPolicy ?? 'pairwise'}
                onBack={() => setMemberCard(null)}
                onReport={onReportMember ? (m) => { onReportMember(m); setMemberCard(null); } : undefined}
                resolvePicture={(ref) => resolveSealedThumbUri(ref, circleMedia?.mediaGateway?.opener)}
                onSendAsk={typeof askOffering === 'function' && memberCard.member?.circleAddress
                  ? (o, text) => sendOfferingAsk({ ask: askOffering, circleId: circle?.id, who: memberCard.member.id, offering: o.text, text }) : null}
                onOpenThread={() => {
                  const m = memberCard.member;
                  const contactId = askMatchThreadId({ address: m.circleAddress }, { identityOf, persona: selfProfileId });
                  setMemberCard(null);
                  if (contactId) onOpenContact?.({ contactId, peerAddr: m.circleAddress, name: m.handle ?? null });
                }}
              />
            ) : null}
          </View>
        </View>
      </Modal>

      {/* The "Mij → persona's" surface, opened from a profile row on the agents surface. */}
      <PersonaEditor
        personaId={aboutMePersona} onClose={() => setAboutMePersona(null)}
        callSkill={rawCallSkill} circles={circles} emitMemberProps={emitMemberProps}
        lastShared={disclosureShareMemo} resealMediaForCircle={resealMediaForCircle}
        profilePicture={profilePicture}
      />

      {/* Entrust (mandate) — the task-scoped grant picker (RN twin of web's openMandatePicker
          overlay). Confirm routes through the shared confirm/gate waist via onMandateConfirm. */}
      <CircleMandatePicker
        visible={!!mandatePicker}
        members={mandatePicker?.members ?? []}
        offerings={mandatePicker?.offerings ?? []}
        taskId={mandatePicker?.taskId ?? null}
        myWebid={mandatePicker?.myWebid ?? null}
        existingGrants={mandatePicker?.existingGrants ?? []}
        onConfirm={onMandateConfirm}
        onCancel={() => setMandatePicker(null)}
      />

      {/* 2+-field needsForm → an inline labelled form above the composer (parity with web). */}
      {pendingForm && viewMode !== 'screen' && activeTab === 'conversation' ? (
        <MultiFieldFormBubble pending={pendingForm} onSubmit={onFormSubmit} />
      ) : null}

      {/* inline composer. V0 appends a chat-message event to
          the local EventLog so the user sees their own write; peer
          broadcast lands in. Slash commands stay as a
          deeper follow-up (would need the chat-shell composition).
          composer suppressed in screen-mode (recept page is
          not a chat surface). */}
      {/* S1 #1 — the noticeboard (noticeboard) tab owns its own composer. */}
      {viewMode !== 'screen' && activeTab === 'noticeboard' ? null
      : viewMode !== 'screen' && !canPost ? (
        /* Permission gate — chat disabled for this circle; read-only note in place of the composer. */
        <View>
          <Text style={styles.composerDisabled} testID="circle-detail-composer-disabled">
            {t(gate.noteKey ?? 'circle.view.chat_disabled')}
          </Text>
          {gate.canClose && typeof onCloseRemoved === 'function' ? (
            <Btn variant="primary" testID="close-removed-circle" label={t('circle.membership.removed_close')} onPress={onCloseRemoved} />
          ) : null}
        </View>
      ) : viewMode !== 'screen' ? (
      <>
        {/* Slash-command auto-suggest — sits above the composer, mirrors the web dropdown. Tap a row
            to fill the command + a trailing space (then keep typing args). Hidden when there's no
            "/command" prefix match (suggestCommands closes once a space is typed). */}
        {suggestMatches.length > 0 ? (
          <View style={styles.suggest} testID="circle-detail-suggest">
            {suggestMatches.map((m) => (
              <Pressable
                key={m.command}
                style={styles.suggestItem}
                accessibilityRole="button"
                testID={`circle-detail-suggest-${m.opId}`}
                onPress={() => setComposerText(`${m.command} `)}
              >
                <Text style={styles.suggestCmd}>{m.command}</Text>
                {m.hint ? <Text style={styles.suggestHint} numberOfLines={1}>{m.hint}</Text> : null}
              </Pressable>
            ))}
          </View>
        ) : null}
        {/* An entry that needs input opens the op's OWN form — the same shared sheet the Advanced
            drawer opens, built from the op's declared params. Its dispatch goes through the same
            runner, so a card filled in here lands exactly where a no-input tap's card lands. */}
        {attachForm ? (
          <OpPageModal
            visible
            appOrigin={attachForm.appOrigin ?? 'basis'}
            // the entry's form (its declared fields, its label as title), not the op's raw params: shared with web
            op={attachFormOp(attachForm, (manifestsByOrigin?.[attachForm.appOrigin ?? 'basis']?.operations ?? basisManifest.operations)
              .find((o) => o.id === attachForm.opId) ?? null, t)}
            callSkill={async (app, opId, args) => runComposerOp(opId, attachEntryArgs(attachForm, args), app)}   // a preset's fixed args ride along
            choices={attachChoices}
            onClose={() => setAttachForm(null)}
            onDispatched={() => setAttachForm(null)}
          />
        ) : null}
        {/* The "+" menu — the projected entries, in the composer, exactly as web paints them. Rendered
            ABOVE the row so it opens upward like the web dropdown; absent entirely when this circle
            offers nothing that works. */}
        {chatComposerVisible(activeTab) ? (<>
        {/* the composer is the conversation's — hidden under Leden and the other tabs */}
        {/* The composer's "+": the shared window "Add to <circle>", a row per entry (`attachMenuRows`), and behind
            what can be kept in the person's own "+" the text button "Pin to +" (a bookmark: an address only, it never
            runs the op from there). */}
        <PartWindow visible={attachOpen && attachEntries.length > 0} title={t('circle.view.attach_title', { name: circle.name || circle.id })}
          onClose={() => setAttachOpen(false)} testID="circle-attach-menu">
          {attachOpen ? attachMenuRows(attachEntries, { canPin: typeof onPinEntry === 'function' }).map((r) => (
            <MenuRow key={r.id} label={t(r.labelKey) === r.labelKey ? r.labelKey : t(r.labelKey)}
              onPress={() => { setAttachOpen(false); runAttachEntry(r.entry); }}
              testID={`circle-attach-${r.entry.opId}${r.entry.args ? `-${Object.values(r.entry.args).join('-')}` : ''}`}
              pin={r.pin ? { label: t('circle.vandaag.pin_to_plus'), onPin: () => { setAttachOpen(false); onPinEntry(r.entry); } } : null}
              pinTestID={`circle-attach-pin-${r.entry.opId}`} />
          )) : null}
        </PartWindow>
        {noRelay ? <Text style={styles.placeholder} testID="composer-no-point">{t('circle.composer.no_point')}</Text> : null}
        <View style={styles.composer} testID="circle-detail-composer">
          {attachEntries.length > 0 ? (
            <Pressable
              style={styles.composerAttach}
              accessibilityRole="button"
              accessibilityLabel={t('circle.view.attach')}
              testID="circle-detail-composer-attach"
              onPress={() => setAttachOpen((v) => !v)}
            >
              <Text style={styles.composerAttachText}>+</Text>
            </Pressable>
          ) : null}
          <ThemedTextInput
            style={styles.composerInput}
            autoCapitalize="none"
            value={composerText}
            onChangeText={setComposerText}
            placeholder={t('circle.view.composer_placeholder')}
            placeholderTextColor={theme.color.inkSoft}
            accessibilityLabel={t('circle.view.composer_placeholder')}
            returnKeyType="send"
            onSubmitEditing={sendCircleChat}
            testID="circle-detail-composer-input"
          />
          <Pressable
            style={styles.composerSend}
            accessibilityRole="button"
            accessibilityLabel={t('circle.view.send')}
            testID="circle-detail-composer-send"
            onPress={sendCircleChat}
          >
            <Text style={styles.composerSendText}>↑</Text>
          </Pressable>
        </View>
        </>) : null}
      </>
      ) : null}

    </View>
  );
}

// render rows chronologically with day-dividers, mirroring
// the web circleView renderer.  Keeps the mobile parity tight.
// δ.2 — `deliveryOpts` carries the per-message delivery-state hooks
// for locally-sent bubbles (clock / warning + tap-to-retry).
function renderBubblesWithDayDividers(rows, t, deliveryOpts = null, styles) {
  const chronological = [...rows].reverse();
  const nodes = [];
  let lastKey = null;
  for (const row of chronological) {
    const key = dayKeyOf(row.ts);
    if (key !== lastKey) {
      nodes.push(
        <Text key={`d-${row.id}`} style={styles.dayDivider}>
          {formatDayLabel(row.ts, t)}
        </Text>,
      );
      lastKey = key;
    }
    nodes.push(renderBubble(row, t, deliveryOpts, styles));
  }
  return nodes;
}

function renderBubble(row, t, deliveryOpts = null, styles) {
  const payload = row.event?.payload ?? {};
  // The SHARED reader — `payload.body` is not always text: on a lane-statement entry it is the
  // statement's own body, and handing React an object takes the whole screen down. Web read this with a
  // string check and mobile did not, which is the divergence that made a crash here and nothing there.
  const text = pickRowText(row) ?? String(row.id ?? '');
  // Stamped by `chatRows` through the reveal ladder (batch 4, web≡mobile) — paint only. An
  // unstamped row (roster still loading) shows no label; a stamped-unknown row shows the neutral
  // key. Never a payload-claimed name — that was the leak the old fallback chain carried.
  const sender = row?.senderSelf
    ? null
    : labelShown({ primary: row?.senderLabel, primaryKey: row?.senderLabelKey, primaryNumber: row?.senderLabelNumber }, t);
  // the item's small kind chip (the shared item-kind vocabulary, web parity); plain chat carries none
  const kindChip = itemKindChip(payload.kind);
  const kind = kindChip ? `${kindChip.icon} ${t(kindChip.labelKey)}` : null;
  // Owner-only "entrust" (mandate) action rides the SAME actionsForStreamRow seam as web's
  // circleView — gated by the viewer's identity signals (WebID + admin) plus the locally-
  // authored `isOwn` path. Without signals threaded the mandate action stays hidden (fail-closed).
  const mandateViewer = deliveryOpts?.mandateViewer ?? {};
  const rowIsOwn = mandateViewer.localActor != null && row?.actor === mandateViewer.localActor;
  const actions = actionsForStreamRow(row, {
    viewerWebid: mandateViewer.viewerWebid ?? null,
    isAdmin: !!mandateViewer.isAdmin,
    isOwn: rowIsOwn,
    availability: deliveryOpts?.availability ?? null,
  });
  const onRowAction = typeof deliveryOpts?.onRowAction === 'function' ? deliveryOpts.onRowAction : null;
  // B (clarification) — per-message candidate buttons carried in the payload (e.g. "which item?").
  const msgButtons = Array.isArray(payload.buttons) ? payload.buttons : [];
  const onBubbleButton = typeof deliveryOpts?.onBubbleButton === 'function' ? deliveryOpts.onBubbleButton : null;
  // δ.2 — delivery-state icon for locally-sent chat messages only.
  // Mirrors web circleView renderer's gate.
  const deliveryStateFor = typeof deliveryOpts?.deliveryStateFor === 'function'
    ? deliveryOpts.deliveryStateFor : null;
  const localActor      = deliveryOpts?.localActor ?? null;
  const onRetryDelivery = typeof deliveryOpts?.onRetryDelivery === 'function'
    ? deliveryOpts.onRetryDelivery : null;
  const isLocalChat = deliveryStateFor != null
    && localActor != null
    && row?.actor === localActor
    && (row?.type === 'chat-message' || row?.event?.type === 'chat-message');
  const deliveryState = isLocalChat ? deliveryStateFor(row.id) : null;
  const deliveryReason = isLocalChat && typeof deliveryOpts?.deliveryReasonFor === 'function' ? deliveryOpts.deliveryReasonFor(row.id) : null;
  const deliveryWaiting = isLocalChat && typeof deliveryOpts?.deliveryWaitingFor === 'function' ? deliveryOpts.deliveryWaitingFor(row.id) : null;
  const deliveryRelayGaveUp = isLocalChat && typeof deliveryOpts?.deliveryRelayGaveUpFor === 'function' ? deliveryOpts.deliveryRelayGaveUpFor(row.id) : null;
  // Bulletin restyle (web parity) — my own chat messages align right on --me-bg
  // (no border); everyone else's + the bot's stay left on --bot-bg + --bot-line.
  // Same gate the delivery icon uses: a locally-authored chat-message.
  const isMine = localActor != null
    && row?.actor === localActor
    && (row?.type === 'chat-message' || row?.event?.type === 'chat-message');
  // LLM-forward consent/handoff card — a bot bubble variant (dashed rust border,
  // peach fill). SEAM: nothing emits a consent bubble in the circle yet; the restyle
  // lights up when payload.consent is stamped. No backend consent logic is invented.
  const isConsent = !!payload.consent;
  const isBotRow = row.event?.actor === 'bot' || row.actor === 'bot';
  // THE LINE (the filled chat, shared projection src/v2/chatLine.js): the small face beside someone else's line, the
  // frame holding only what was said, and the one grey line under it (who can read it · how far it got · when)
  const face = chatLineFace(row, { mine: isMine, label: sender });
  const foot = chatLineFoot(row, { mine: isMine, delivery: isLocalChat ? { state: deliveryState, reason: deliveryReason, waiting: deliveryWaiting, relayGaveUp: deliveryRelayGaveUp } : null });
  // a file said in words (its name once, then what it is), in place of the line's text and a box; a picture with its
  // thumbnail above those words; never its mime, its pixel size or a kind icon (Frits 2026-12-27)
  const file = chatLineFile(payload.card, text);
  const fileInWords = !!file;
  const canOpenFile = fileInWords && typeof deliveryOpts?.onOpenCardFile === 'function';
  const picture = file?.picture && typeof deliveryOpts?.mediaOpener === 'function'
    ? buildMediaCardModel(payload.card, { opener: deliveryOpts.mediaOpener }) : null;
  // the line's long-press menu: the rows the shared menu module says (none on my own line or the app's)
  const menuRows = messageMenuRows(row, { mine: isMine, canReport: deliveryOpts?.canReport === true });
  const onLongPress = menuRows.length && typeof deliveryOpts?.onLineMenu === 'function'
    ? () => deliveryOpts.onLineMenu(row, menuRows, sender && !isMine ? sender : '') : undefined;
  return (
    <View
      key={row.id}
      style={[styles.chatLine, isMine && styles.chatLineMine, isConsent && styles.chatLineConsent]}
      testID={`circle-bubble-${row.id}`}
    >
      {face ? (
        <View style={[styles.chatFace, face.colour ? { backgroundColor: face.colour.avatar } : null]} testID={`circle-face-${row.id}`}
          accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Text style={styles.chatFaceText}>{face.initial}</Text>
        </View>
      ) : null}
      <View style={[styles.chatLineCol, isMine && styles.chatLineColMine]}>
        <Pressable style={[styles.bubble, isMine && styles.bubbleMine, isConsent && styles.bubbleConsent]}
          onLongPress={onLongPress} disabled={!onLongPress} testID={`circle-bubble-body-${row.id}`}
          // reporting is a safety path: reachable without a long press too (a screen reader, a switch), same menu
          accessibilityActions={onLongPress ? [{ name: 'report', label: t('circle.governance.report_message') }] : undefined}
          onAccessibilityAction={onLongPress ? () => onLongPress() : undefined}
          accessibilityHint={onLongPress ? t('circle.message_menu.open') : undefined}>
          {sender && !isMine ? <Text style={styles.bubbleSender}>{sender}</Text> : null}
          {fileInWords ? (
            <Pressable disabled={!canOpenFile} accessibilityRole={canOpenFile ? 'button' : 'text'} testID={`circle-file-${row.id}`}
              onPress={() => deliveryOpts.onOpenCardFile(payload.card, text, row.event?.actor ?? null)} onLongPress={onLongPress}>
              {picture?.thumbUri ? (
                <Image source={{ uri: picture.thumbUri }} style={[styles.chatFileThumb, picture.thumbBox]} resizeMode="cover"
                  accessibilityLabel={file.name || t(file.kindKey)} testID={`circle-card-thumb-${row.id}`} />
              ) : null}
              <Text style={styles.chatFileName}>{file.name || t(file.kindKey)}</Text>
              {file.name ? <Text style={styles.chatFileKind}>{t(file.kindKey)}</Text> : null}
            </Pressable>
          ) : null}
          {fileInWords && file.text ? <Text style={styles.bubbleText}>{file.text}</Text> : null}
          {fileInWords ? null : (() => {
            // Long BOT bubbles (verify-summary et al.) chunk to a preview + a Show more/less toggle so a long
            // summary isn't hard-truncated at 4 lines; short bot bubbles + non-bot bubbles keep the 4-line cap.
            const isBot = row.event?.actor === 'bot' || row.actor === 'bot';
            const { head, rest } = isBot ? chunkBubble(text) : { head: text, rest: '' };
            const chunked = rest !== '';
            const shown = !chunked || deliveryOpts?.isBubbleExpanded?.(row.id) ? text : `${head}…`;
            const expanded = chunked && deliveryOpts?.isBubbleExpanded?.(row.id);
            return (
              <>
                <Text style={styles.bubbleText} numberOfLines={chunked ? undefined : 4}>
                  {kind ? (<Text style={styles.bubbleKind}>{kind}  </Text>) : null}
                  {shown}
                </Text>
                {chunked ? (
                  <Pressable onPress={() => deliveryOpts?.onToggleBubble?.(row.id)} hitSlop={6} testID={`circle-more-${row.id}`}>
                    <Text style={styles.bubbleMore}>{expanded ? t('circle.bubble.show_less') : t('circle.bubble.show_more')}</Text>
                  </Pressable>
                ) : null}
              </>
            );
          })()}
          {/* A card riding this message — an appointment, a shared item, a file, a photo. Web paints this
              through the shared dom adapter, which RN cannot use; both shells read the SAME `cardSummary`
              so a card cannot say different things on the two platforms. The message's own text is the
              caption, so a card that fails to summarise still leaves a readable line. */}
          {(() => {
            // a card that is no file (an appointment, a shared item): the shared `cardSummary`, as web's card renderer
            const summary = fileInWords ? null : cardSummary(payload.card);
            if (!summary) return null;
            return (
              <View style={styles.bubbleCard} testID={`circle-card-${summary.kind}-${row.id}`}>
                <Text style={styles.bubbleCardTitle}>{summary.icon} {summary.title || (summary.kindKey ? t(summary.kindKey) : '')}</Text>
                {summary.detail ? <Text style={styles.bubbleCardDetail}>{summary.detail}</Text> : null}
              </View>
            );
          })()}
          {/* Per-answer transparency badge (web parity, site .msg .src) — how a BOT
              answer came about. Only when a bot row carries payload.provenance: a string
              renders verbatim (pipeline-stamped, already localized), an object {llmUsed}
              localizes here. SEAM: nothing stamps provenance onto circle replies yet, so
              it stays dormant until the answer pipeline carries it. Never fabricated. */}
          {payload.provenance != null && isBotRow ? (
            <Text style={styles.bubbleProvenance} testID={`circle-provenance-${row.id}`}>
              {typeof payload.provenance === 'string'
                ? payload.provenance
                : t(payload.provenance.llmUsed ? 'circle.view.provenance_llm' : 'circle.view.provenance_direct')}
            </Text>
          ) : null}
          {embedChipsOf(payload).length > 0 ? (
            <View style={styles.bubbleEmbeds}>
              {embedChipsOf(payload).map((e) => {
                const typeKey = embedTypeLabelKey(e.type);
                const typeLabel = t(typeKey);
                const typeText = (typeLabel && typeLabel !== typeKey) ? typeLabel : e.type;
                const screen = screenForEmbedType(e.type);
                const onEmbedOpen = deliveryOpts?.onEmbedOpen;
                const tappable = !!(screen && !e.locked && typeof onEmbedOpen === 'function');
                const label = `${e.icon} ${typeText}: ${e.label ?? shortRef(e.ref)}`;
                return tappable ? (
                  <Pressable key={e.ref} style={styles.bubbleEmbed} testID={`circle-embed-${e.ref}`}
                    onPress={() => onEmbedOpen({ type: e.type, ref: e.ref, screen })}>
                    <Text style={styles.bubbleEmbedText}>{label}</Text>
                  </Pressable>
                ) : (
                  <View key={e.ref} style={styles.bubbleEmbed} testID={`circle-embed-${e.ref}`}>
                    <Text style={styles.bubbleEmbedText}>{label}</Text>
                  </View>
                );
              })}
            </View>
          ) : null}
          {actions.length > 0 ? (
            <View style={styles.rowActions}>
              {actions.map((a) => (
                <Pressable
                  key={a.id}
                  style={[styles.rowActionBtn, a.disabled ? { opacity: 0.45 } : null]}
                  disabled={a.disabled === true}   // greyed by the one fold
                  testID={`circle-rowaction-${a.action}`}
                  onPress={() => { if (onRowAction) onRowAction(a, row); else console.info('[circle] action', a.action, row.id); }}
                >
                  <Text style={styles.rowActionText}>{t(a.label)}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          {msgButtons.length > 0 ? (
            <View style={styles.rowActions}>
              {msgButtons.map((b) => {
                // Bulletin restyle — a consent-card button carries `variant` so the
                // "ja, doorsturen" (primary, filled ink) / "nee, ik kies zelf"
                // (secondary, ink-outline) pair reads right (web parity).
                const primary = b.variant === 'primary';
                const secondary = b.variant === 'secondary';
                return (
                  <Pressable
                    key={b.id}
                    style={[styles.rowActionBtn, primary && styles.consentBtnPrimary, secondary && styles.consentBtnSecondary, b.disabled ? { opacity: 0.45 } : null]}
                    accessibilityRole="button"
                    disabled={b.disabled === true}   // an inline button whose op the circle greys
                    testID={`circle-msgbtn-${b.id}`}
                    onPress={() => { if (onBubbleButton) onBubbleButton(b); }}
                  >
                    <Text style={[styles.rowActionText, primary && styles.consentBtnPrimaryText]}>
                      {/* web parity: a declared `labelKey` is resolved, a literal `label` printed as given. */}
                      {b.labelKey ? t(b.labelKey) : b.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
        </Pressable>
        {foot.parts.length ? (
          <View style={[styles.chatFoot, foot.align === 'end' && styles.chatFootEnd]} testID={`circle-foot-${row.id}`}>
            {foot.parts.flatMap((part, i) => {
              // the parts joined by the look's mark (CHAT_LINE_LOOK.foot.join), as web's ::before
              const sep = i > 0 ? [<Text key={`j${i}`} style={styles.chatFootText}>{CHAT_LINE_JOIN}</Text>] : [];
              if (part.part === 'audience') {
                return [...sep, <Text key="a" style={styles.chatFootText} testID={`circle-scope-${part.scope}-${row.id}`}>{t(part.key)}</Text>];
              }
              if (part.part === 'delivery') {
                // the ONE chip (rn/DeliveryChip.js) the contact thread paints too, over the SHARED presentation table
                return [...sep, <DeliveryChip key="d" inline state={deliveryState} reason={deliveryReason} waiting={deliveryWaiting} relayGaveUp={deliveryRelayGaveUp} rowId={row.id} onRetry={onRetryDelivery} />];
              }
              return [...sep, <Text key="t" style={styles.chatFootText}>{part.text}</Text>];
            })}
          </View>
        ) : null}
      </View>
    </View>
  );
}

const CHAT_LINE_JOIN = CHAT_LINE_LOOK.foot.join;

function dayKeyOf(ts) {
  if (typeof ts !== 'number' || !Number.isFinite(ts)) return 'unknown';
  const d = new Date(ts);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}
function formatDayLabel(ts, t) {
  if (typeof ts !== 'number' || !Number.isFinite(ts)) return '';
  const d = new Date(ts);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const yest = new Date(today); yest.setDate(today.getDate() - 1);
  const isYest = d.toDateString() === yest.toDateString();
  if (sameDay) return t('circle.view.day_today');
  if (isYest)  return t('circle.view.day_yesterday');
  return d.toLocaleDateString();
}

export default CircleDetail;
