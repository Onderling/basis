/**
 * basis-mobile v2 — circle launcher + detail screen (boards 1B / F1).
 *
 * Mobile counterpart of web's circleLauncher + circleDetail + circleApp,
 * over the same shared model ('@onderling-app/basis'). The launcher is
 * the app's default screen; the classic ChatScreen stays reachable via
 * "← chat". Opening a circle sets the active circle (F1) and shows an
 * inline scoped detail; "+ new circle" creates one via the existing
 * createGroupV2 path and refreshes.
 *
 * Data: with a `bundle` (callSkill) real circles + items + create work via
 * the shared helpers; otherwise the empty states show + create is a no-op.
 * Flagged for device verification.
 */
import { storageName } from '../../../../basis/src/v2/storageRegister.js';   // every storage name from the one register
import { markerVaultOver } from '../../../../basis/src/v2/enrolForgets.js';   // the device's plain marker vault (a removal's mark)
import { flushPendingSaves } from '@onderling/local-store';
import Btn from './Btn.js';
import PartWindow from './PartWindow.js';
import { MenuRow, ScreenHeader, CircleTabs, EmptyLine } from './Parts.js';
import { moreMenuRows, tileMenuRows, attachMenuRows, messageMenuRows } from '../../../../basis/src/v2/menuWindows.js';
import { GOVERNANCE_OPEN_ACTION } from '../../../../basis/src/v2/governanceNotices.js';
import { pendingEnrollOffer } from '../../../../basis/src/v2/enrollOffer.js';
import { pinsOf, pinKey, paintablePins, openPin } from '../../../../basis/src/v2/plusPins.js';
import { dayHeader, dateLocaleOf } from '../../../../basis/src/v2/whenWords.js';
import { ensureVandaagBook, expandedPage, customiseModel, customiseOp, vandaagLandingKey } from '../../../../basis/src/v2/vandaag.js';
import { createScreenHead } from '../../../../basis/src/v2/screenHead.js';
import { createReadMarks } from '../../../../basis/src/v2/readMarks.js';
import { watchCircleChanges, knowsNamedCircle } from '../../../../basis/src/v2/headCircleWatch.js';
import { startTabFor, startScreenStillApplies, firstFrameTab, LAST_TAB_STORAGE_KEY } from '../../../../basis/src/v2/startScreen.js';
import { meshCapable } from '@onderling/react-native/meshCapable';

// This device kind has a mesh (the native mDNS module is built in): known at the first frame, so the Nearby tab shows
// from it; the screen says it is starting until mDNS is up, or unavailable if it never comes (ledger L1051).
const HAS_MESH = meshCapable();
// The view the first frame paints, before the agent is there: the default start (Vandaag). A person's other start
// moves it once, only while this view stands (startScreenStillApplies' `first`).
const FIRST_VIEW = firstFrameTab() === 'screens' ? 'screens' : 'list';
import { TRANSPORT_MODES, wakeSwitchShown } from '../../../../basis/src/v2/circleSettingsControls.js';   // the one list of transport modes
import { pushInThisBuild } from '../../v2/nativePush.js';
import { noticeWants } from '../../../../basis/src/v2/noticeSettings.js';
import { readCircleCardFile } from '../../../../basis/src/v2/circleFileView.js';   // a card's file: the receiver's type and name
import { openFileWithPhone, fileOpenWords } from '../../core/fileSave.js';
import { chunkBubble } from '../../../../basis/src/v2/chunkBubble.js';
import { faceNoticeFor, reachShareNotice, nearbyNoticeText, announceInviteText, announceReachNote } from '../../../../basis/src/v2/nearbyRoomBinding.js';
import { readNearbyAllows, writeNearbyAllows, readNearbyAsked, markNearbyAsked, readNearbyRadio, writeNearbyRadio, readNearbySelf, writeNearbySelf } from '../../core/nearbyAllowsStore.js';
import { nearbyRoomSelf, nearbyRoomSelfView, roomSelfFor, nearbyAppearLine } from '../../../../basis/src/v2/nearbyIdentity.js';
import { NEARBY_LEVELS, nearbyLevelLabelKey, nearbyFirstUse } from '../../../../basis/src/v2/nearbyLevel.js';
import { nearbyFirstOpenIntro, nearbyIntroAfter } from '../../../../basis/src/v2/introDeck.js';   // the introduction's Nearby words, the first open
import { nearbyWizardStep, nearbyWizardPress, nearbyCardTags } from '../../../../basis/src/v2/nearbyWizard.js';
import { nearbyTabs, nearbyTabHolding } from '../../../../basis/src/v2/nearbyTabs.js';
import { nearbyStream, nearbyTabNews } from '../../../../basis/src/v2/nearbyStream.js';
import { nearbyMenu, nearbyHereChoose } from '../../../../basis/src/v2/nearbyMenu.js';
import { subscribeContactReplies } from '../../core/contactReplyInbox.js';
import { buildContactUnread, totalUnread, sealedContactSeenStore } from '../../../../basis/src/v2/contactUnread.js';
import { createCircleSeenMarks, circleSeenMarksIo } from '../../../../basis/src/v2/circleSeenMarks.js';
import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import Constants from 'expo-constants';
import { View, Text, Pressable, ScrollView, StyleSheet, BackHandler, Modal, Alert, findNodeHandle, NativeModules, AppState, Image, Share } from 'react-native';
import { CONTACT_NKN_CHOICES, nknSettingsState, nknSettingsArgs } from '../../../../basis/src/v2/contactNkn.js';
import { useTheme, useSetLookSeed } from './themeContext.js';
import DeliveryChip from '../../rn/DeliveryChip.js';
import { FAB_CLEARANCE, PERSONA_BUTTON, SETTINGS_BUTTON_GAP } from './fab.js';
// The status bar overlaps a full-screen View on Android/iOS. Every screen in this file draws its own
// header bar at the very top of `styles.page`, so the inset belongs to that style — see `makeStyles`.
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createKeptCircles, keptCirclesStorage, keptCircleRow, keptPictureView, mayKeepPicture } from '../../../../basis/src/v2/keptPicture.js';   // the kept picture: shown until the live state is caught up
// Network-change sources for the Nearby re-announce. AppState is always available; netinfo is an OPTIONAL
// peer, so it is loaded defensively — a shell without it keeps foreground-return detection and simply loses
// the in-foreground Wi-Fi-switch case.
import { subscribeToNetworkChange as subscribeAppState, combineSources } from '@onderling/react-native';
import { createPersonClock } from '../../../../basis/src/v2/personClock.js';
import {
  loadCircles, loadRemovedCircles, withLeavingMarks, circleSourcesFromAgent, makeResolvingCallSkill,
  loadCircleItems, quickCreateCircle, setActiveCircle, normalizeCircleMembers,
  circleFilesFromListFiles,
  // 1:1-bot chat gate — the assistant-header strip shows ONLY in a genuine 1:1-with-a-bot chat.
  oneToOneBotLabel,
  // per-circle feature-flag consumption.
  isFeatureEnabled, composerGate,
  // §4 — admin's policy.view → default Chat/Screen landing surface.
  defaultViewModeFromPolicy,
  // per-circle activity preview + unread badge.
  buildTilePreviews, seenOnLeave, subscribeActiveCircle, subscribeTileChanges,
  // Nearby model + label helpers (the action map + banner rule are SHARED with web — invariant 3).
  buildNearbyModel, NEARBY_ACTION_LABELS, NEARBY_ASK_LABELS, NEARBY_INVITE_LABELS, NEARBY_INVITE_NOTES,
  nearbyStateLine, createNearbyScreen, POINT_SOURCE_LABELS, POINT_STATUS_LABELS, pointStatus,
  createConnectionPoints, adoptExistingRelay, inviteRelayUrl, removingForgetsRelaySetting, takeUpPointByHand, withRiddenCircles, pointCarriesLine, pointRemoveImpactLines,
  // "My things" private notes-list.
  myThingsFromListFiles,
  // circle-scoped event stream + per-row action chips.
  chatRows, mutedActorSet, agentActivityRows, actionsForStreamRow, conversationKindsOf, sendersToPlace,
  // recognising an inbound CHAT entry for THIS circle — the same kind + the same circle-id read the
  // conversation projection itself uses, so the refresh cannot key off something the filter ignores.
  CHAT_KIND, eventCircleId,
  // the membership lane's entry kind — a statement about who is in this circle (join · leave · role · what a
  // member says about themselves) is what makes the members tab re-read
  MEMBERSHIP_LANE,
  // the small kind chip on a conversation item (the shared item-kind vocabulary)
  itemKindChip,
  // Taken (tasks) tab — task-store item → stream-row projection (shared web≡mobile).
  buildTaskRows, taskStatusShown, taskRowItem,
  // the /transports line (the mode by its label; shared with web)
  transportsStatusLine,
  // per-circle bottom tabs from policy.features (v2 §1).
  buildCircleTabs, DEFAULT_CIRCLE_TAB,
  // D1 (§5A) — quickActions row: feature↔tab mapping + frequency counter.
  featureTabId, featureForTabId, createActionFrequencyStore, actionFrequencyIo,
  // α.1a/b — screen recipe model + per-block materializer.
  getActiveRecipe, materializeRecipe, materializeBlock,
  // α.1d.3 — recipe-editor mutation helpers.
  addRecipe, renameRecipe, removeRecipe, setActiveRecipe,
  addBlock, removeBlock, moveBlock, updateBlock, updateRecipe,
  // the person's own pages (Vandaag): read here, edited only through the screen ops
  getActiveScreen, materializeScreen, forYouRows,
  // the in-app banner over the same rows (the shared driver; this screen only paints it)
  createBannerDriver, notifyPolicyKey,
  // δ.2 — per-message delivery state for optimistic circle chat sends.
  createAppDeliveryMap,
  // Phase 2 — shared circle chat send primitives (optimistic event + best-effort fan-out).
  circleChatMessageEvent,
  // Phase 3 — the shared circle label→candidate lookup (base items + app-qualified live fetch).
  makeCircleLookup,
  // Composer parity — the classic shell's slash-command suggest, shared so mobile renders the same set.
  // Conversational follow-up for needsForm (shared) — ask for a missing field, next message answers.
  // beginFormFollowUp/completeMultiFieldFollowUp drive the 2+-field inline form (parity with web).
  beginFollowUp, beginFormFollowUp, completeMultiFieldFollowUp,
  // Shared one-line bot reply (verb-aware Added:/Completed:) + Part D catalogue scoping (drops /me etc.).
  circleReplyText, circleReplySaid, scopeCatalogueToApps,
  // B (circle bot) — dispatch primitives to run an interpreted command in the circle.
  parseInput, resolveDispatch, runDispatch, scopeReadyDispatch, executeBulkDispatch,
  statingPolicyStore, saveCircleSettings,
  // profile-update propagation — the silent "pull-me" entry kind (the roster PULL trigger).
} from '@onderling-app/basis';
import { followCircleChanges } from '../../../../basis/src/v2/followCircleChanges.js';   // the open Tasks tab follows its circle (the Lists tab's way)
// B (circle bot) — v2 free-text→LLM→command surface (shared with web). Deep-imported like the other
// v2 modules (circleChatReceiver etc.) since they're not on the basis barrel.
// S6.A — manifest-driven inline buttons on bot replies (the resurrected inline menu), shared with web.
import { embedButtonsForReply, embedsFromReply } from '../../../../basis/src/v2/replyEmbeds.js';
import { embedChipsOf, embedTypeLabelKey, shortRef, screenForEmbedType } from '../../../../basis/src/v2/embedChips.js';
import { buildManifestsByOrigin } from '../../core/composeManifests.js';
// D / Surface 2 — the detail ACTION BAR roster, projected from manifest.actions
// via the shared selector (web≡mobile; NOT a hand-written ⋯-menu list).
import { circleActionsMobile } from '../../../../basis/src/v2/actionProjection.js';
// B4 — leaving a circle prunes it on THIS device (address bindings + the authorize snapshot), and
// de-registers its per-circle address on the transport. Both shared with web; the transport handle
// is the only per-shell part, passed in as `unregister`.
import { leaveCircleLocally } from '../../../../basis/src/v2/circleMembershipHygiene.js';
import { unregisterCircleAddressesOnRelays } from '../../../../basis/src/v2/circleAddressRegistration.js';
import { basisManifest } from '../../../../basis/src/index.js';
// Which ops the DEVICE declares — the gate on the typed door's general case, read from the one contract
// rather than from a list kept beside it.
const basisDeclaresOp = (opId) => basisManifest.operations.some((o) => o.id === opId);

// S6.B/C — open-screen surface + per-circle gate (shared with web).
import { isAppSurfaceEnabled } from '../../../../basis/src/v2/appFeature.js';
// the capability gate + the affordance matrix (web≡mobile, shared core).
import { effectiveCapabilities, checkCapability } from '../../../../basis/src/v2/capabilityGate.js';
import { gateRefusalKey } from '../../../../basis/src/v2/circleActGate.js';   // a refusal's words, the same for a typed line and a tap
import { buildCapabilityMatrix, renderMobile } from '@onderling/app-manifest';
// S6.C — per-user surface preference (inline / screen / minimal), shared selector + the mobile store.
import { selectSurfaceButtons } from '../../../../basis/src/v2/surfacePref.js';
// "only you" vs "whole circle" — message scope (data property; the badge renders it).
import { scopeForReply } from '../../../../basis/src/v2/messageScope.js';
import { buildFindExtras } from '../../../../basis/src/v2/offeringFit.js';
// S6.D — is the conversational "chat" projection LLM-enriched here? (user LLM + circle permits)
import { resolveChatAi } from '../../../../basis/src/v2/chatAi.js';
import { surfacePrefStore } from '../../core/surfacePrefStore.js';
import MultiFieldFormBubble from '../../rn/MultiFieldFormBubble.js';   // 2+-field inline form (parity with web)
import { addressesBot, stripBotTag } from '../../../../basis/src/v2/circleDispatch.js';
import { createPeek } from '../../../../basis/src/v2/circlePeek.js';
import { doorOnly } from '../../../../basis/src/ownActions.js';   // the door a turn came through, and only that, down to the waist
import { createAssistantEngine } from '../../../../basis/src/v2/assistantEngine.js';
import { followUpClaim } from '../../../../basis/src/v2/assistantFollowUp.js';
import { revealedMemberLabel } from '../../../../basis/src/v2/circleViewAs.js';
import { labelShown, nameShown } from '../../../../basis/src/v2/personLabel.js';
import { resolveCircleLlm } from '../../../../basis/src/v2/llmPicker.js';
// Phase 4 §9/§10 — the settings-surface transport state (relayPref) + the shared composer built-in classifier (G17).
import { resolveRelayUrl, asyncStorageRelayIo } from '../../../../basis/src/v2/relayPref.js';
import { parseCircleBuiltin } from '../../../../basis/src/v2/circleComposerBuiltins.js';
import { createComposerCommands } from '../../../../basis/src/v2/composerCommands.js';
// The SHARED security-status report — the SAME handler web reaches (circleApp.js). Mobile's circle composer
// classified `/security-status` (it's in CIRCLE_BUILTIN_COMMANDS) but had no branch, so it fell through to the
// bot path — a web≡mobile drift (#18). This restores parity.
import { securityStatus } from '../../../../basis/src/core/localBuiltins.js';
// Task #13 — the onboarding + standing help-bot flow, all logic shared with web (circleApp.js). The mobile
// shell wires the SAME thin seams: provision the help circle, drive onboarding as the bot's chat, and run
// the standing Q&A router with the honest (#37) route-conditional wording.
import {
  HELP_CIRCLE_ID, helpCircleSpec, helpCircleRoster, onderlingBotMember, provisionHelpCircle,
} from '../../../../basis/src/v2/helpCircle.js';
import { createOnboardingFlags, asyncStorageOnboardingIo, keyCardPending } from '../../../../basis/src/v2/onboardingFlags.js';
import { alphaViewModes, alphaViewMode, isAlphaTab } from '../../../../basis/src/v2/alphaSurface.js';
import { chatComposerVisible } from '../../../../basis/src/v2/circleTabs.js';
import { circleHeadBack, backToCircle, circleViewHead } from '../../../../basis/src/v2/circleHead.js';
import { backText, CHAT_LINE_LOOK, CLOSE_MARK } from '../../../../basis/src/v2/uiParts.js';
import { chatLineFoot, chatLineFace, chatLineFile } from '../../../../basis/src/v2/chatLine.js';
import { chatLineStyles } from './partStyles.js';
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
// the admin's addresses from the invite go into the peer graph before the redeem (web twin: circleApp's join)
import { decodeInvite as decodeInviteForPopulate, populateAdminAddressesFromInvite } from '../../../../basis/src/core/wizards/joinGroupState.js';
// OBJ-2 membership — reuse the classic RN join wizard + the camera scanner + the shared invite glue.
import JoinGroupWizardModal from '../../../../basis/src/rn/wizards/joinGroupWizardModal.js';
import CreateGroupWizardModal from '../../../../basis/src/rn/wizards/createGroupWizardModal.js';
import QrScannerModal from '../../rn/QrScannerModal.js';
import EnrollDeviceModal from './EnrollDeviceModal.js';
import CeremonyFlowModal from './CeremonyFlowModal.js';
import { useContactLensSheet } from '../../../../basis/src/rn/ContactLensSheet.js';
import { SCAN_TARGETS, scanOpResultWords, botAddConfirm } from '../../../../basis/src/v2/scanRoute.js';
import { keepRelayCode } from '../../../../basis/src/v2/inviteDeepLink.js';   // a scanned invite's relay tester code
import { addBotToGraph } from '../../../../basis/src/v2/addBot.js';
import { opFormOrRun } from '../../../../basis/src/forms/opFormOrRun.js';
import { makePickerFetcher } from '../../../../basis/src/forms/pickerChoices.js';
import { contactPointAdopter, useRelayQuestion, relayQuestion, readKnownRelay } from './RelayQuestionModal.js';
// basis's own ops on the agent's waist. Mobile has ASSEMBLED this table since the chat era
// (`hostOps.js`) but only ChatScreen ever held one, so the v2 drawer's rows dispatched
// `callSkill('basis', …)` into an agent that had never heard of the app. Same table, mounted where the
// shell we ship can reach it.
import OpPageModal from './OpPageModal.js';
import { attachEntriesFor, attachEntryForType, attachFormOp, attachEntryArgs, attachEntryPinnable } from '../../../../basis/src/v2/attachEntries.js';
import { readInviteUsage, joinedSince, memberIdsOf } from '../../../../basis/src/v2/inviteUsage.js';
import { cardForCreatedItem, composerArgs } from '../../../../basis/src/v2/createdCard.js';
import { computeEmbedButtons } from '../../../../basis/src/core/embedButtons.js';
import { pickRowText } from '../../../../basis/src/v2/rowText.js';
import { makeOpAvailability, adminStateOf } from '../../../../basis/src/v2/opAvailability.js';
import { composerReplyToStream } from '../../../../basis/src/v2/composerReply.js';
import { cardSummary } from '../../../../basis/src/v2/cardSummary.js';
import { mountPhoneAppOps } from '../../core/phoneAppOps.js';
import { useItemDeliveryOf } from '../../core/itemDelivery.js';   // the line under an item written here that has not left
import ItemDeliveryLine from '../../rn/ItemDeliveryLine.js';   // the lists + basis's ops on the waist, composed once
import { openFilePicker as openMobileFilePicker } from '../../core/filePicker.js';
import QrWithNote from './QrWithNote.js';
import { buildCircleInviteUri } from '../../../../basis/src/v2/circleInvite.js';
import { feedHouseholdRoster } from '../../../../basis/src/v2/householdRosterPairing.js';
// Conversation memory — recent circle turns woven into the bot's interpret context.
import { recentCircleTurns } from '../../../../basis/src/v2/circleMemory.js';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { createAsBackend } from '@onderling/react-native/pseudo-pod-adapter';
import { sealedLocalBackend, onShellContentSeal, sealedKeyValue } from '../../../../basis/src/v2/localStoreSeal.js';   // every local store seals at rest — one shared call, web ≡ mobile
import { buildCircleEmbedProviders } from '../../../../basis/src/v2/circleEmbedProviders.js';
import { resolveCircleEmbedder } from '../../../../basis/src/v2/embedPicker.js';
// Telling someone the circle became theirs. The decision (WHO is told, and whether they have
// signed for it yet) is shared; the shell only paints the line and carries the button.
import { caretakerNotice } from '../../../../basis/src/v2/caretakerNotice.js';
import { interpretToCommand } from '../../../../basis/src/v2/interpretCommand.js';
import { scopePinboardCallSkill } from '../../../../basis/src/v2/circlePinboardScope.js';
import { sealedAnswer } from '../../../../basis/src/v2/circlePodProducer.js';
// Sealed media (2026-07-11): the per-circle media composition is SHARED src/ (platform-neutral,
// no DOM). Mobile reuses it verbatim — same seal path as web's pinboard noticeboard — so a noticeboard
// image seals per-circle instead of being refused. Do NOT reimplement sealing in the shell.
import { circleMediaBucket, getCircleMediaComposition, circlePictureResolver } from '../../core/circleMedia.js';
import { buildSelfMediaComposition, makeResealMediaForCircle, circleCarriesMedia } from '../../../../basis/src/v2/profileMediaReseal.js';
import { openMediaFilePicker, openCircleFilePicker, encodePickedImage } from '../../core/mediaPicker.js';
import { buildMediaCardModel } from '../../core/mediaCardModel.js';
import { circleFileMessage } from '../../../../basis/src/core/handlers/mediaEmbed.js';
import { resolveSealedThumbUri } from '../../core/mijHost.js';
import { loadPersonaAvatar } from '../../../../basis/src/v2/personaAvatar.js';
import { headerColourSeed } from '../../../../basis/src/v2/looks.js';
import { activeSelves, circlesInSet, contactsInSet, writeAs, switcherModel } from '../../../../basis/src/v2/personaSet.js';
import PersonaSwitcherModal from './PersonaSwitcherModal.js';
import FaceView from './FaceView.js';
import { getCircleSealStrategy, seedCircleRosterFor, getCirclePodFetch, getCircleActorWebId, getCirclePodWebId, setCircleContactsSource, outboundSharesForAdmin, revokeOutboundForMember, unshareItemFromCircle } from '../../core/circlePods.js';
import CircleMandatePicker from './CircleMandatePicker.js';
import { buildCircleLlmProviders } from '../../../../basis/src/v2/circleLlmProviders.js';
import { createClarifyingDispatch } from '../../../../basis/src/v2/clarifyingDispatch.js';
// the shared confirm gate at the dispatch waist (mobile presenter: Alert.alert, destructive style).
import { runConfirmGate, windowConfirmPresenter } from '../../core/confirmDispatch.js';
import { createUserLlmDefaultStore, asyncStorageUserLlmIo } from '../../../../basis/src/v2/userLlmDefault.js';
import { buildUserLlmRuntime, validateUserLlmConfig, ownModelOf, ownRouteOf, circleRoutesOf } from '../../../../basis/src/v2/userLlmRuntime.js';
import { circleAssistantReply, sendOnceLine } from '../../../../basis/src/assistant/circleWords.js';
import { t, lang } from '../../core/localisation.js';
import {
  makeCirclePolicyStoreRN, makeMemberOverrideStoreRN, makeAvailabilityStoreRN,
  // Objective D — session → podWriter so the availability pref publishes.
  sessionToPodWriterRN,
  // persisted multi-admin proposals.
  // α.1e — screen recipe book persistence.
  makeCircleRecipeStoreRN,
  // α.3 — per-user screens persistence.
  makeUserScreenStoreRN,
  // β.5 — per-user pin-to-top persistence.
  makeCirclePinStoreRN,
} from '../../core/circleStoresRN.js';
// δ.1 — per-screen materialized-blocks cache (cache-first render).
import { makeScreenBlocksCacheRN } from '../../core/screenBlocksCacheStorageRN.js';
import CircleSettingsScreen from './CircleSettingsScreen.js';
// the mobile list-screen surface (web≡mobile).
import CircleListScreen from './CircleListScreen.js';
// D-mig-mobile-1b — list-screen config is now SOURCED from the projected manifest
// section (shared `sectionForScreen`), mirroring web 1b. The old hardcoded
// list-screen literal is retired: each screenId resolves to `{section, appOrigin}`
// over the composed manifests, and the section's dataSource/labelField/categoryField/
// searchFields drive the fetch + render — no per-shell duplication (invariant #1/#3).
import { sectionForScreen } from '../../../../basis/src/v2/pageProjection.js';
// generic screen drill-down (row → detail with selection context),
// the mobile twin of web's openCircleScreenPanel wiring.  The drill/selection/
// fetch logic is SHARED (src/v2/screenDrilldown.js) — the portable core module
// only binds renderMobile + the {circleId, ...selection} host-context shape.
import {
  screenPanelContext, drilldownForScreen, selectionContextFor,
  fetchScreenItems, itemsFromReply, recordFromReply,
} from '../../core/screenPanelDrilldown.js';
import CircleRecordScreen from './CircleRecordScreen.js';
import CircleAvailabilityScreen from './CircleAvailabilityScreen.js';
import CircleViewAsScreen from './CircleViewAsScreen.js';
import { sendOfferingAsk } from '../../../../basis/src/v2/offeringAskForm.js';   // Ask on a member's card
import { askMatchThreadId } from '../../../../basis/src/v2/askMatches.js';
import CircleMemberCardScreen from './CircleMemberCardScreen.js';   // §2 — member-persona card + self-view
import CircleAdvisorScreen from './CircleAdvisorScreen.js';
import CircleOfferingEditorScreen from './CircleOfferingEditorScreen.js';
import CircleFolioScreen from './CircleFolioScreen.js';
import CircleRulesScreen from './CircleRulesScreen.js';
import { changeRulesDoor, readCircleRules, rulesForSave } from '../../../../basis/src/v2/governanceDoors.js';
import CircleRulesConsentScreen from './CircleRulesConsentScreen.js';
import CircleTabBar, { PlusDialButtons } from './CircleTabBar.js';
import { landStartLine, startScreenReady } from '../../rn/StartLineCover.js';
import { plusDialFor, plusPress, PLUS_MIDDLE_KEY } from '../../../../basis/src/v2/plusDial.js';
import CircleScreenView from './CircleScreenView.js';
import PersonaButton from './PersonaButton.js';
import { watchRelayConnected } from '../../../../basis/src/v2/connectionWatch.js';
import CircleRecipeEditorScreen from './CircleRecipeEditorScreen.js';
import VandaagCustomiseModal from './VandaagCustomiseModal.js';
import VandaagPlusModal from './VandaagPlusModal.js';
import { createPlusThread, plusThreadId } from '../../../../basis/src/v2/plusThread.js';
import { heldCardAnswer } from '../../../../basis/src/v2/connectionYes.js';   // a connected program's card (web twin)
import { createPlusDoor, plusRouteLine } from '../../../../basis/src/assistant/plusDoor.js';
import { createBotThreads, memoryThreadStore } from '../../../../basis/src/v2/botThreads.js';
import { plusSuggestionPoolInSlices, plusOp, plusFollowUp, plusEditFor, plusSaveOp, plusRemoveOp, plusShareOp, plusShareTargets, orderedPlusActs, PLUS_ACTS, OWN_USAGE_SCOPE, plusLabel, plusCircleOp, plusCardCommands, plusDoneLine, plusOwnLists } from '../../../../basis/src/v2/vandaagPlus.js';
import { sendCircleLine, appendCircleLine, fanCircleLine } from '../../../../basis/src/v2/circleLine.js';
import { sendContactLine } from '../../../../basis/src/v2/passLine.js';
import { circleReplyRows, contactReplyRows } from '../../../../basis/src/v2/passedReply.js';
import { circleListsFor } from '../../../../basis/src/v2/circleGate.js';
import { circleAvailabilityFor, viewerAdminState } from '../../../../basis/src/v2/opAvailability.js';
import { usageRows } from '../../../../basis/src/v2/actionFrequency.js';
import { isPairCircleId } from '../../../../basis/src/v2/pairCircleId.js';
import { saveNameCard, nameCardWords, keySnoozeUntil } from '../../../../basis/src/v2/onboardingStrip.js';
import MnemonicCreateScreen from '../MnemonicCreateScreen.js';
import OwnerPhraseTypeBack from './OwnerPhraseTypeBack.js';
import { revealSaid } from '../../../../basis/src/v2/ownerPhraseWords.js';
import ContactsScreen from './ContactsScreen.js';
import { contactOpenTarget, tileCircles, helpDoorTarget } from '../../../../basis/src/v2/helpContact.js';
import ContactThreadScreen from './ContactThreadScreen.js';
// objective L · Phase 2 — the Contacten roster feeds CircleShareScreen's out-of-circle recipient picker.
import { loadContactRoster, sealedContactNameStore, threadRowFor } from '../../../../basis/src/v2/contactsSource.js';
import { FEEDBACK_CARD } from '../../core/feedbackCard.js';
import { circleOfferingDraftIo } from '../../../../basis/src/v2/circleOfferingDraft.js';
import { phoneConnectionPointsIo } from '../../core/connectionPointsRN.js';   // sealed at rest on the phone
import { saveRelaySetting, applyRelaySetting, phonePointTakeUp } from '../../core/relaySettingRN.js';
import { forgetCircleSealStrategies } from '../../core/circlePods.js';   // a retire re-keys: the seal strategies are read again
import { showsBotActionsSetting } from '../../../../basis/src/v2/surfacePref.js';
import CircleNoticeboard from './CircleNoticeboard.js';
import CircleListsScreen from './CircleListsScreen.js';   // composable lists (web≡mobile)
import CircleShareScreen from './CircleShareScreen.js';   // objective L — cross-circle share UI (web≡mobile)
import { useMeBlocks } from './useMeBlocks.js';
import { meActionsMobile } from '../../../../basis/src/v2/meActionProjection.js';
import ShareMyContactScreen from './ShareMyContactScreen.js';
import { bootMark } from '../../../../basis/src/log/bootTimeline.js';
import CircleBlockedScreen from './CircleBlockedScreen.js';
import LogReportScreen from './LogReportScreen.js';
import CircleAdvancedScreen from './CircleAdvancedScreen.js';
import CircleAdminPanelScreen from './CircleAdminPanelScreen.js';
import CircleMyDataScreen from './CircleMyDataScreen.js';
import SettingsHomeScreen, { CircleSettingsChooserScreen } from './SettingsHomeScreen.js';
import { settingsGroupFor, settingsGroupForAction, settingsBackFor, SETTINGS_PAGE_CHROME } from '../../../../basis/src/v2/settingsHome.js';
import { personaPanelModel, mePanelView } from '../../../../basis/src/v2/personaPanel.js';
import PersonaPanelSheet from './PersonaPanelSheet.js';
import { todayTopBlocks } from '../../../../basis/src/v2/mijScreen.js';
import { resolveMobileRelayUrl } from '../../core/agentBundle.js';
// invite parity (J-NP3 + the invite-carries-endpoint decision) — the same policy/storage reads web's
// showCircleInvite does, so a mobile-built invite carries the SAME disclosure + endpoint fields.
import { loadCircleStoragePod, circleKeepsSharedPod } from '../../../../basis/src/v2/circleStoragePolicy.js';
// OPBERGEN (Frits 2026-09-24): out of sight — put away by the person, or not held on this device — one fact (web parity)
import { splitBySight, SIGHT } from '../../../../basis/src/v2/circleSight.js';
// Circles and Contacts are one kind of list: one row, one header, one name filter (web parity: web/v2/listRow.js)
import { circleRowView, filterByName } from '../../../../basis/src/v2/listRows.js';
import { circleTint } from '../../../../basis/src/v2/theme.js';
import { ListRow, ListHeader } from './ListRow.js';
import AddWindow, { AddRows } from './AddWindow.js';
import { addWindowFor } from '../../../../basis/src/v2/addWindows.js';   // the lists' "+ Add" windows, declared in the manifest
import { makeSyncSelection } from '../../../../basis/src/v2/syncSelection.js';
import CircleMijScreen from './CircleMijScreen.js';   // mij#personas — the "Mij → persona's" surface (replaces the single-persona About-me content, web parity with openAboutMePanel)
import IntroDeckModal from './IntroDeckModal.js';   // the introduction's seven cards (web twin: web/v2/introDeck.js)
import { firstOpenThen } from '../../../../basis/src/v2/firstOpen.js';   // the first open's doors (web twin: showFirstOpen)
import CircleGovernanceScreen from './CircleGovernanceScreen.js';   // Wave C §5 — governance surface (web≡mobile)
import { createOpenDecisions } from '../../../../basis/src/v2/openDecisions.js';
import { FALLBACK_OFFER_ACTION } from '../../../../basis/src/v2/addressFallback.js';
import { createProposalCounts } from '../../../../basis/src/v2/proposalCounts.js';
import { bindCircleGovernance, REPORT_NO_READER_KEY, openPolicyProposals, proposePolicyChange, makeGovernanceBroadcast } from '../../../../basis/src/v2/governanceAppWiring.js';   // §8 reports + settings-consensus governance
import { onCirclePolicyChange } from '../../../../basis/src/v2/circlePolicyStore.js';   // the open circle follows its policy
import SharedWithMeScreen from './SharedWithMeScreen.js';   // SILENT out-of-circle delivery — personal "shared with me" inbox (web≡mobile)
import { launcherListPaint } from './launcherListPaint.js';
import { bootFailureNotice, storedValueRefusedNotice } from '../../../../basis/src/v2/bootFailure.js';
import { storeNoticeView } from '../../../../basis/src/v2/storeNotice.js';
import { DEVELOPER_PARAM_KEY } from '../../../../basis/src/v2/paramsService.js';
import { useSheetCap, SHEET_SCROLL } from './sheetCap.js';
import ThemedTextInput from './ThemedTextInput.js';   // every text input's colours come from the theme (lint-themed-inputs)

// B (circle bot) — host LLM route for NL→command in the circle. Mirrors web's VITE_CIRCLE_LLM_BASEURL.
// Unset → no provider → the LLM branch
// stays inert (slash commands + plain circle chat still work).
const CIRCLE_LLM_BASEURL = process.env.EXPO_PUBLIC_CIRCLE_LLM_BASEURL || null;
const CIRCLE_LLM_MODEL   = process.env.EXPO_PUBLIC_CIRCLE_LLM_MODEL || undefined;
// Per-call LLM timeout (web parity: VITE_CIRCLE_LLM_TIMEOUT_MS). The provider's 12s default is fine for a
// fast enclave but aborts a CPU-only local model (qwen2.5:7b warms up + answers in 60–120s) → the bot
// silently drops to "basic mode". Default generous (120s); override via env.
const CIRCLE_LLM_TIMEOUT_MS = Number(process.env.EXPO_PUBLIC_CIRCLE_LLM_TIMEOUT_MS ?? 120000) || 120000;
// F-retrieve tier-2 embeddings (web parity) — base defaults to the LLM base (the
// enclave serves /v1/chat/completions + /v1/embeddings), so semantic RAG rides the
// same trust boundary; null base → semantic inert (tier-1 lexical).
const CIRCLE_EMBED_BASEURL = process.env.EXPO_PUBLIC_CIRCLE_EMBED_BASEURL || CIRCLE_LLM_BASEURL;
const CIRCLE_EMBED_MODEL   = process.env.EXPO_PUBLIC_CIRCLE_EMBED_MODEL || undefined;
const CIRCLE_BOT_NAME    = process.env.EXPO_PUBLIC_CIRCLE_BOT_NAME || 'assistant';
// Default circle posture (off|local|cloud|user); 'user' = each member's personal default decides.
const CIRCLE_LLM_POLICY  = process.env.EXPO_PUBLIC_CIRCLE_LLM_POLICY || 'user';
// Scope the LLM's tool list to these app origins (comma-list, e.g. "household,tasks"). Unset → the bot
// offers ALL circle apps' ops (~105 tools) — a big, slow prompt. Narrowing to the relevant apps cuts the
// tool count dramatically (household alone ≈ 16), so the per-turn prompt is far smaller + faster.
const CIRCLE_LLM_APPS = (process.env.EXPO_PUBLIC_CIRCLE_LLM_APPS || '').split(',').map((s) => s.trim()).filter(Boolean);

// F-retrieve persistence (web parity): one app-level StorageBackend for the
// circle-bot RAG vector index, scoped per-circle inside the retriever to
// private/state/search-index/circle-rag/<circleId>/ (never sharing/ — invariant
// #7). Same @onderling/pseudo-pod substrate the circle pods run on (see
// src/core/circlePods.js). Objective L (2026-07-08): AsyncStorage-PERSISTENT on
// device (createAsBackend over the RN AsyncStorage) so embedded vectors survive a
// restart instead of re-embedding — mirrors web's IndexedDB wiring; falls back to
// in-memory when AsyncStorage is unusable (tests use a Map-backed stub, so this
// path is exercised there). The remaining path — a real signed-in Solid pod —
// stays the live-pod tail.
const circleSearchVectorStore = (AsyncStorage && typeof AsyncStorage.getItem === 'function')
  ? sealedLocalBackend(createAsBackend({ AsyncStorage, scope: storageName('circleRag') }), { scope: storageName('circleRag') })
  : createMemoryBackend();

// Sealed media: the per-circle composition (ONE dev bucket per app session, the compositions cached per circle) lives
// in src/core/circleMedia.js, so the Node phone reaches the same one; `getCircleMediaComposition` and
// `circlePictureResolver` are imported from there.

// D1 (§5A) — per-circle action-frequency counter behind the quickActions
// row.  Module singleton (shared across circle opens), hydrated once from
// AsyncStorage and persisting its snapshot on every bump.  In-memory reads
// work before hydration completes (just yield the default feature order).
// The snapshot is SEALED at rest (which ops the person uses: ledger L1083); it is read once the content key exists and
// merged in without a write (the store no longer re-persists what it just read).
const actionFrequencyStorage = actionFrequencyIo(AsyncStorage);
const actionFrequency = createActionFrequencyStore({}, { onChange: (snap) => { actionFrequencyStorage.save(snap); } });
onShellContentSeal(() => { actionFrequencyStorage.load().then((snap) => actionFrequency.merge(snap)).catch(() => {}); });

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

// Wrap a top-level surface (Circles / Stroom / Mij) with the bottom tab bar.
/**
 * The "Mij → persona's" surface as a panel, so BOTH places that can reach it render the same one:
 * a circle's agents surface (a profile row) and the Me tab, whose profile page points at it twice —
 * "offerings now live under Me → personas" and the location-disclosure hint. It used to be written
 * inline inside `CircleDetail`, so the Me tab had nothing to open and its pointer degraded to plain
 * text: the signpost was real, the door was not.
 *
 * The circle-scoped extras are optional on purpose. Opened from Me there is no ONE circle — the
 * panel takes the whole circle LIST and shows the per-circle table, which is what it does on web
 * too, where it has always been a global overlay.
 */
function PersonaEditor({
  personaId, onClose, callSkill, circles = [],
  emitMemberProps = null, lastShared = null, resealMediaForCircle = null, profilePicture = null,
}) {
  // Which circles can carry a picture right now (a seal strategy for their media) — Mij does not offer the picture
  // where a share would have to drop it, and says why (web parity: circleApp's `carriesMedia`).
  const [carriesMedia, setCarriesMedia] = useState(() => new Map());
  useEffect(() => {
    if (!personaId) return undefined;
    let alive = true;
    (async () => {
      const store = makeCirclePolicyStoreRN(AsyncStorage);
      const m = new Map();
      for (const c of circles) {
        const cid = c?.id ?? c?.circleId;
        if (!cid) continue;
        const pol = await store.get(cid).catch(() => null);
        m.set(cid, circleCarriesMedia(pol, await getCircleMediaComposition(cid, pol).catch(() => null)));
      }
      if (alive) setCarriesMedia(m);
    })();
    return () => { alive = false; };
  }, [personaId, circles]);
  const canCarryMedia = useCallback((cid) => (carriesMedia.has(cid) ? carriesMedia.get(cid) : null), [carriesMedia]);
  return (
    // the shared window (PartWindow): title, ✕, a touch outside, the back key and a swipe down close it; it scrolls,
    // and has no Save at its foot (only the name has its own Save beside it)
    <PartWindow visible={!!personaId} title={t('circle.mij.title')} onClose={onClose} testID="circle-aboutme-panel">
      {personaId ? (
        <CircleMijScreen
          callSkill={callSkill} emitMemberProps={emitMemberProps} lastShared={lastShared}
          resealMediaForCircle={resealMediaForCircle} profilePicture={profilePicture}
          personaId={personaId} circles={circles} canCarryMedia={canCarryMedia}
        />
      ) : null}
    </PartWindow>
  );
}

// A page under the settings button (its home, a group, the circle chooser, the log report, Advanced) stands in the frame
// by the shared rule (web's too): the bar shows, no tab is lit (Settings is on none), and no gear
const settingsPageBar = (openSettings) => ({ active: SETTINGS_PAGE_CHROME.activeTab, onSettings: SETTINGS_PAGE_CHROME.gear ? openSettings : null });

function WithTabBar({ active, onSelect, badges, avatar = null, onAvatar = null, onSettings = null, overlay = null, hasMesh = false, plus = null, plusSheet = null, children }) {
  // The tab frame paints the app's GROUND. It used to be a bare `flex: 1` View, which is transparent,
  // so any screen inside it that themed its text but not its background showed the platform's default
  // white — themed (light) ink on white, unreadable, and glaring beside an otherwise dark app. The
  // Advanced tab was where that showed; the frame is where it belongs, because a screen should not have
  // to remember to paint the ground it did not choose to stand on.
  const theme = useTheme();
  const barRef = useRef(null);
  return (
    <View style={{ flex: 1, backgroundColor: theme.color.paper }}>
      <View style={{ flex: 1 }}>{children}</View>
      {/* the persona button, top-right on every tab: the persona's picture or initials; a tap opens the persona panel over
          the tab. Left of it, the settings button: the settings home from anywhere (web twin: personaButton.js) */}
      {avatar ? <PersonaButton avatar={avatar} availability={avatar.availability ?? null} connected={!!avatar.connected} onPress={onAvatar} /> : null}
      {avatar && typeof onSettings === 'function' ? <SettingsButton onPress={onSettings} /> : null}
      {overlay}
      {/* THE "+" is docked in the tab bar (manifest `plus`, shared plusDial.js). Open, the screen is dimmed: a touch on it
          folds the buttons back and presses nothing under it (web twin: .circle-plusdial__backdrop) */}
      {plus?.open ? (
        <Pressable onPress={() => plus.onPress?.('outside')} accessibilityLabel={t('circle.plus.close')} testID="plus-dial-outside"
          style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.35)' }} />
      ) : null}
      <PlusDialButtons plus={plus} />
      {plusSheet}
      {/* the bar laid out: the start's line lands on its top edge (once per start, StartLineCover.js) */}
      <View ref={barRef} onLayout={() => barRef.current?.measureInWindow?.((x, y) => landStartLine(y))} collapsable={false}>
        <CircleTabBar active={active} onSelect={onSelect} badges={badges} hasMesh={hasMesh} plus={plus} />
      </View>
    </View>
  );
}

function SettingsButton({ onPress }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={t('circle.persona_button.settings')} testID="settings-button"
      style={{ position: 'absolute', top: (insets?.top ?? 0) + PERSONA_BUTTON.top, right: PERSONA_BUTTON.right + PERSONA_BUTTON.size + SETTINGS_BUTTON_GAP, width: PERSONA_BUTTON.size, height: PERSONA_BUTTON.size,
        alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ fontSize: 22, color: theme.color.ink }}>⚙</Text>
    </Pressable>
  );
}

export default function CircleLauncherScreen({
  bundle,
  // Delivery honesty — the shared per-message map (App.js owns it; ChatScreen's router feeds it).
  deliveryStateMap = null,
  // The fallback offer's MOUTH (App.js owns the offer): the open circle chat registers its bot bubble
  // while mounted, so an app-level offer can speak in the conversation the person is looking at.
  registerCircleBotSink = null,
  // …and its ACCEPT (App.js `acceptFallbackOffer`: sets the setting, clears the offer, speaks the confirm).
  //
  // This line was missing, and it broke EVERY circle-open (found 2026-07-30). App.js passed the prop, the
  // detail component declared it, and the render at ~1733 forwarded a bare `onAcceptFallback` that existed
  // in no scope — so opening any circle threw `Property 'onAcceptFallback' doesn't exist`, React aborted the
  // render, and the launcher stayed on the list. It read as a dead tap: no navigation and nothing in the log,
  // because the press handler ran fine and the RENDER it caused is what failed. The redbox was there the
  // whole time, minimised.
  onAcceptFallback = null,
  // Bumped by App.js when a circle is joined/created from another surface. The launcher loads its list on
  // mount and after its OWN wizards; both screens stay mounted, so nothing else told it.
  circlesRevision = 0,
  // A contact card opened as a link (`{payload, at}`), handed over by the hidden ChatScreen: opened here in the add
  // sheet the person sees, then cleared (`onContactLinkDone`).
  contactLink = null,
  onContactLinkDone = null,
  // THE FIRST OPEN's door the welcome chose (basis/src/v2/firstOpen.js), run once the launcher is up, then cleared
  firstOpenDoor = null,
  openPointsRequest = 0,
  onFirstOpenDoorDone = null,
  // cluster J — the OidcSessionRN ref (App.js:187), the Solid session the pod writer authenticates with.
  sessionRef = null,
  // cluster J — podAuth (lifted from the hidden ChatScreen) so the "Me" screen can drive pod sign-in.
  podAuth = null,
  eventLog,
  circleRecipePendingStore = null,
  // A failed agent boot, said HERE (web parity: `bootFailure` on the launcher). App.js used to hand it
  // only to the hidden ChatScreen, so the person saw "No circles yet." and concluded their data was gone.
  bootError = null,
  // the boot's error itself (its kind decides the words: `bootFailureNotice`), "try again" (App.js runs the boot once
  // more), and a save refused because the value it would replace could not be opened (L1115)
  bootFailure = null,
  onRetryBoot = null,
  onStartOver = null,
  storedRefusal = false,
  onDismissStoredRefusal = null,
  // The stores holding data this phone could not read (`notReadableStores()`, App.js follows the register): said
  // through the one shared notice, never dismissed while it stands.
  unreadableStores = [],
  // The circle's policy on the governance lane (App.js builds it): stated here when an admin saves and when the
  // create wizard writes a new circle's first policy.
  circlePolicyLane = null,
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();   // clear the status bar so the header bar is fully tappable
  const styles = useMemo(() => makeStyles(theme, insets), [theme, insets]);
  const [circles, setCircles] = useState([]);
  // a circle's name as the launcher shows it (Contacten's questions section names the circle a question was asked in)
  const circleNameOf = useCallback((id) => circles.find((c) => c?.id === id)?.name ?? null, [circles]);
  // the circles an admin removed this person from: marked, read-only tiles until closed — never in `circles`, which
  // sharing, invites and presence read
  const [removedCircles, setRemovedCircles] = useState([]);
  // the boot timeline's last steps: the launcher mounted, and the first time it had circles read from the agent
  useEffect(() => { bootMark('launcher.mount', { bundle: !!bundle }); }, []);
  // a boot that failed gives the screen no content to wait for: the start's line lands on what is there
  useEffect(() => { if (bootError) startScreenReady(); }, [bootError]);
  const circlesMarked = useRef(false);
  // circles left here whose leave the main device has not signed yet (id → { held }): the tile says so (web parity)
  const leavingCircles = useRef(new Map());
  // The persona the Me tab's pointers open (the general one — there is no circle context here).
  const [myPersona, setMyPersona] = useState(null);
  const [introOpen, setIntroOpen] = useState(false);   // the introduction's seven cards (IntroDeckModal), from Today's intro card
  const [loading, setLoading] = useState(true);
  // Whether the list has had a real answer: "No circles yet." is said only then, never in "not known yet" (see
  // `launcherListPaint`).
  const [launcherSettled, setLauncherSettled] = useState(false);
  const launcherSettledRef = useRef(false);
  launcherSettledRef.current = launcherSettled;
  // THE KEPT CIRCLES LIST (`keptPicture.js`): the last caught-up list, sealed, read once the content key is there, painted
  // instead of the loading line until the list is read. A tap on a kept tile is remembered and opens the circle once
  // the live list holds it.
  const keptCirclesStore = useMemo(() => createKeptCircles(keptCirclesStorage(AsyncStorage)), []);
  const [keptCircles, setKeptCircles] = useState(null);
  const keptOpenRef = useRef(null);
  useEffect(() => {
    let alive = true;
    keptCirclesStore.read().then((rows) => { if (alive && rows?.length) setKeptCircles(rows); }).catch(() => {});
    return () => { alive = false; };
  }, [keptCirclesStore]);
  // The developer switch (`app.developer`, a register param, off by default in every build): the Advanced screen — raw
  // parameter keys and values, a developer tool — is offered only when it is on. Read each time Me opens.
  const [developerOn, setDeveloperOn] = useState(false);
  const [selected, setSelected] = useState(null);
  // The OPEN circle, readable from a closure that outlives a render — the mounted waist ops need "which
  // circle am I in" at CALL time, and an effect that mounts once would otherwise hold whichever circle
  // was open when it ran (none, at boot: every list op answered "open a circle first").
  const selectedIdRef = useRef(null);
  // the person's clock (a promise of it, once the agent is up): their own planned rows while the app is in front
  const personClockRef = useRef(null);
  useEffect(() => { selectedIdRef.current = selected?.id ?? null; }, [selected]);
  // M3 — sub-view within the launcher: 'list' | 'availability' | 'detail'
  // | 'settings'.  `selected` carries the active circle for
  // detail/settings/override.
  // Boot lands on CIRCLES ('list') for now (Frits, 2026-08-31) — the social front door, not the
  // screen manager. The landing choice is to become a SETTING later, "last used" among its options.
  const [view, setView] = useState(FIRST_VIEW);
  // does this device know a relay at all (the relay question's own predicate)? true until read, so no false warning;
  // re-read on every view change (a relay added on the connection points comes back to a composer that knows it)
  const [relayKnown, setRelayKnown] = useState(true);
  useEffect(() => { relayQuestion.knows().then(setRelayKnown).catch(() => {}); }, [view]);
  const [settingsGroupId, setSettingsGroupId] = useState(null);   // which settings group's screen is open (the gear on Mij)
  const [settingsFocus, setSettingsFocus] = useState(null);   // the section "Find a setting" opened that screen at (marked briefly)
  // the screen state for the feedback prefill; the builtin names its kind (feedbackScreenId), never a circle's name
  const feedbackScreenRef = useRef(null);
  feedbackScreenRef.current = () => ({ inCircle: view === 'detail', screen: view, settingsGroup: settingsGroupId });
  // The member's saved assistant endpoint config (settings → My data). Persisted to AsyncStorage;
  // CircleDetail re-reads it on mount, so a save applies the next time a circle opens.
  const [userLlmCfg, setUserLlmCfg] = useState({});
  useEffect(() => {
    let alive = true;
    // the setting is sealed (ledger L1083): read once the content key is published — at once when it already is
    const off = onShellContentSeal(() => {
      createUserLlmDefaultStore(asyncStorageUserLlmIo(AsyncStorage)).get().then((v) => { if (alive) setUserLlmCfg(v); }).catch(() => {});
    });
    return () => { alive = false; off(); };
  }, []);
  const onSaveUserLlm = useCallback(async (cfg) => {
    const err = validateUserLlmConfig(cfg);
    if (err) return err;                       // confidential-route guard → inline message
    const saved = await createUserLlmDefaultStore(asyncStorageUserLlmIo(AsyncStorage)).set(cfg).catch(() => cfg);
    setUserLlmCfg(saved);
    return null;
  }, []);
  // Phase 4 §9 — device transport state for the circle settings fold (relay availability greys the
  // private-DM toggle per the §7 route × capability matrix). Loaded from AsyncStorage (relay URL +
  // transport-mode); the settings controls apply changes live via onCircleControl. When it can't be
  // read the fold defaults ENABLED + logs a seam (never a faked disable).
  const [circleTransport, setCircleTransport] = useState(null);
  const loadCircleTransport = useCallback(async () => {
    try {
      const relayUrl = resolveRelayUrl(await asyncStorageRelayIo(AsyncStorage).load(), process.env.EXPO_PUBLIC_CIRCLE_RELAY_URL) || '';
      // The register is the one home since the device-params consolidation.
      const m = bundle?.agent?.getParamValue?.('transport.mode');
      const mode = (m === 'nkn' || m === 'relay' || m === 'both') ? m : null;
      // canWakePush: mobile HAS a killed-app state an OS push can wake; wakeNudges = the register
      // switch (OFF by default) the Settings toggle reads back — consolidated from the bare
      // AsyncStorage key into the parameter register (device scope).
      const wakeNudges = bundle?.agent?.getParamValue?.('wake.nudges') === true;
      // pushBuilt: this build carries push (a build without it greys the switch and shows it off: wakeSwitchShown)
      const pushBuilt = pushInThisBuild();
      setCircleTransport({ mode, relayUrl, relayConnected: !!relayUrl, canWakePush: true, pushBuilt, wakeNudges: wakeSwitchShown({ on: wakeNudges, pushBuilt }) });
    } catch { setCircleTransport(null); }
  }, []);
  useEffect(() => { loadCircleTransport(); }, [loadCircleTransport]);
  // Device-scoped settings controls (transport-mode · relay endpoint) dispatch as built-ins here —
  // the SAME handlers the /set-relay + /transport-mode composer built-ins use (invariants #1/#2).
  const onCircleControl = useCallback(async (opId, args) => {
    if (opId === 'set-relay') {
      // the phone's one set-relay (relaySettingRN.js, web twin applyRelayUrl): saved, read back, dialled live; then the
      // launcher's transport line follows
      const r = await applyRelaySetting(bundle, args?.clear ? '' : String(args?.url ?? ''), AsyncStorage);
      loadCircleTransport();
      return r;
    }
    if (opId === 'transport-mode' && TRANSPORT_MODES.includes(String(args?.mode))) {
      // One home, one application point (web parity): the kind-gated write; realAgent's set-param
      // hook applies it to the live transport router.
      try { await bundle?.callSkill?.('params', 'set-param', { key: 'transport.mode', value: args.mode }); } catch { /* the control re-reads */ }
    }
    if (opId === 'wake-nudges') {
      // Offline delivery M1 — the whole enable/disable ladder lives in the bundle's orchestrator
      // (permission → token → relay registration → persisted switch); this dispatcher only routes
      // and reports. No orchestrator on this boot (no relay facade) → the honest refusal.
      if (!bundle?.wakeNudges) return { ok: false, error: 'wake-nudges-unavailable' };
      const r = args?.enabled === true
        ? await bundle.wakeNudges.enable()
        : await bundle.wakeNudges.disable();
      loadCircleTransport();
      return r;
    }
    if (opId === 'security-status') {
      // The SHARED security-status report (web≡mobile — circleApp.js): what the circle boundary is ENFORCING.
      // `bundle.agent` is the household agent (web's `circleHouseholdAgent`); the message rides back to the
      // composer as a bot bubble. Routed HERE because `bundle` is the launcher's prop, not CircleDetail's (#18).
      try {
        const r = await securityStatus({}, { agent: bundle?.agent, t });
        return { ok: true, message: r?.message ?? String(r ?? '') };
      } catch (err) {
        return { ok: false, message: String(err?.message ?? err) };
      }
    }
    loadCircleTransport();
    // Anything else the DEVICE declares — the typed door's general case. The branches above exist
    // because each does more than dispatch an op (persists a relay URL, flips a transport, reads live
    // state); this is the rest, and it is the same `{opId, args} → callSkill` every other surface uses.
    // It lives here, not in CircleDetail, because the launcher owns the agent bundle — CircleDetail is
    // threaded the specific callback on purpose.
    if (basisDeclaresOp(opId)) {
      try { return await bundle?.callSkill?.('basis', opId, args ?? {}); }
      catch (err) { return { ok: false, error: String(err?.message ?? err) }; }
    }
    return null;
  }, [bundle, loadCircleTransport]);
  // The relay question (there is no default relay): asked by an invite when this device knows none, saved through
  // the same set-relay path the settings use.
  const { askRelayIfNone, relayQuestionModal } = useRelayQuestion(
    useCallback((url) => onCircleControl('set-relay', { url }), [onCircleControl]),
    bundle?.callSkill ?? null,
  );
  // the contact (bot/peer) whose DM thread is open under the Contacten tab.
  const [contactThread, setContactThread] = useState(null);
  // WHAT IS NEW IN CONTACTEN (2026-09-21, web parity): the seen-marks on this device (AsyncStorage), the unread map
  // from the channel's durable turns, the count on each row and the sum on the tab. Recomputed when a turn lands
  // (the reply inbox) and when a thread is opened (its seen-mark moves to now).
  const contactSeen = useMemo(() => sealedContactSeenStore(AsyncStorage), []);   // sealed; null before the key (no badge), a mark waits for it
  // WHAT THE PERSON READ ON ANY OF THEIR DEVICES (`readMarks.js`, web parity): the one read set the tiles, Vandaag and
  // the contact badges test; opening a circle or a conversation adds to it; re-read when a sibling's marks land.
  const [readTick, setReadTick] = useState(0);
  const readMarks = useMemo(() => createReadMarks({ callSkill: (...a) => bundle?.callSkill?.(...a), onChange: () => setReadTick((n) => n + 1) }), [bundle]);
  const readMarksRef = useRef(readMarks);
  readMarksRef.current = readMarks;
  useEffect(() => {
    readMarks.refresh();
    return readMarks.follow((fn) => bundle?.agent?.onCircleChanged?.(fn));
  }, [readMarks, bundle]);
  // …and what each row LAST READ here — the rename marker's left-hand side (web parity).
  const contactNames = useMemo(() => sealedContactNameStore(AsyncStorage), []);   // sealed; a read before the key waits
  const [contactUnread, setContactUnread] = useState({});
  // …and "Nieuw voor jou" on Vandaag reads the same turns, named by the contact book (web parity)
  const [contactTurns, setContactTurns] = useState([]);
  // each contact's name and pair circle, for "Nieuw voor jou" (a direct message is filed under its pair circle's persona)
  const [contactBook, setContactBook] = useState({});
  const refreshContactUnread = useCallback(async () => {
    try {
      const turns = (await bundle?.contactChannel?.rehydrateAll?.()) ?? [];
      setContactTurns(turns);
      loadContactRoster({ peerGraph: bundle?.peerGraph ?? null, agent: bundle?.agent ?? null, callSkill: bundle?.callSkill ?? null, names: contactNames, feedbackCard: FEEDBACK_CARD })
        .then((rows) => setContactBook(Object.fromEntries((rows ?? []).filter((r) => r?.contactId).map((r) => [r.contactId, { name: nameShown(r, t), pairCircleId: r.pairCircleId ?? null }]))))
        .catch(() => {});
      setContactUnread(buildContactUnread({ turns, seenAt: await contactSeen.read(), readIds: readMarks.ids() }));
    } catch { setContactUnread({}); }
  }, [bundle, contactSeen, readMarks, readTick, contactNames]);
  useEffect(() => { refreshContactUnread(); }, [refreshContactUnread]);
  useEffect(() => onShellContentSeal(() => { refreshContactUnread(); }), [refreshContactUnread]);   // the marks are known now
  useEffect(() => subscribeContactReplies(() => { refreshContactUnread(); }), [refreshContactUnread]);
  // 'How the bot shows actions' only for a person with a bot that acts: read from the contact book when a settings group opens
  const [botActionsShown, setBotActionsShown] = useState(false);
  useEffect(() => {
    if (view !== 'settingsGroup') return undefined;
    let live = true;
    loadContactRoster({ peerGraph: bundle?.peerGraph ?? null, agent: bundle?.agent ?? null, callSkill: bundle?.callSkill ?? null, names: contactNames, feedbackCard: FEEDBACK_CARD })
      .then((rows) => { if (live) setBotActionsShown(showsBotActionsSetting(rows)); })
      .catch(() => {});
    return () => { live = false; };
  }, [view, bundle, contactNames]);
  const openContactThread = useCallback((contact) => {
    setContactThread(contact);
    // opening the thread is reading it — the seen-mark moves to now, the badge is gone, on every device (read marks)
    readMarks.markContact(contact?.contactId, contactUnread[contact?.contactId]?.unreadIds ?? []).catch(() => {});
    contactSeen.mark(contact?.contactId, Date.now()).then(refreshContactUnread).catch(() => {});
    // …and it acknowledges a rename: the "was: …" line under the row clears (web parity)
    contactNames.seen(contact?.contactId, contact?.name).catch(() => {});
  }, [contactSeen, contactNames, refreshContactUnread, readMarks, contactUnread]);
  // A THREAD OPENED BY ID (a notice, Today's "new for you" row, the feedback door): through the row Contacten paints, so
  // it is titled and faced as the person tapped it there (web parity: showContactThread). `name` is the caller's own
  // words for when no row names them; `draft` goes into the composer.
  // `handed`: the row the opener had (a reply's key and address); the contacts list's row wins over it (threadRowFor).
  const openContactThreadById = useCallback(async (contactId, { draft = null, name = null, handed = null } = {}) => {
    // whose contact, when the opener named only the person (web parity)
    contactId = (await bundle?.contactChannel?.contactFor?.(contactId)) ?? contactId;
    let rows = null;
    try {
      rows = await loadContactRoster({ peerGraph: bundle?.peerGraph ?? null, agent: bundle?.agent ?? null, callSkill: bundle?.callSkill ?? null, names: contactNames, feedbackCard: FEEDBACK_CARD });
    } catch { rows = null; }
    const row = threadRowFor(rows, contactId, handed ?? { contactId, name });
    openContactThread({ ...row, ...(draft != null ? { draft } : {}) });
    setView('contacten');
  }, [bundle, contactNames, openContactThread]);
  // the feedback door: the contact's thread, opened with the draft in the composer
  const openFeedbackThread = useCallback((webid, draft) => openContactThreadById(webid, { draft }), [openContactThreadById]);
  const tabBadges = useMemo(() => ({ contacten: totalUnread(contactUnread) }), [contactUnread]);
  const [viewAsPolicy, setViewAsPolicy] = useState('pairwise');
  const [viewAsMembers, setViewAsMembers] = useState([]);
  const [folioFiles, setFolioFiles] = useState([]);
  // the acting member's capability matrix for the folio file
  // browser. Gates the file-OPEN row action (get × file) the SAME way the list
  // surface gates its row buttons. Empty until built ⇒ 'show' ⇒ unchanged.
  const [folioCapMatrix, setFolioCapMatrix] = useState([]);
  const [skillDraft, setSkillDraft] = useState(null);
  const [rulesDoc, setRulesDoc] = useState(null);
  const [rulesHead, setRulesHead] = useState(null);     // the circle's whole rules object, kept under the edited questions
  const [rulesNotice, setRulesNotice] = useState(null); // what the last rules save came to (a proposal opened · refused)
  const [rulesPreview, setRulesPreview] = useState(null);
  // γ-next.policy — pending incoming policy doc (from peer broadcast).
  // Loaded when the settings screen opens; cleared after the γ.4
  // resolver applies or discards.
  // α.1d.3 — recipe editor state (lives in the parent so book + mode
  // survive the BOOK ↔ RECIPE round-trip).  Callbacks land below
  // after recipeStore is declared.
  const [recipeBook, setRecipeBook] = useState({ recipes: [], activeId: null });
  const [recipeEditorMode, setRecipeEditorMode] = useState('book');
  const [recipeEditingId, setRecipeEditingId] = useState(null);
  // γ-next.recipe — pending incoming recipe (from peer broadcast).
  // Loaded when the recipe screen opens; cleared after γ.3 resolver
  // applies or discards.
  const [incomingRecipe, setIncomingRecipe] = useState(null);
  // Vandaag (the screens tab): the book and the painted blocks live here, so a page change does not refetch.
  const [screensBook, setScreensBook] = useState({ screens: [], activeId: null });
  // the book has been read at least once: before that, no page is "not loaded yet", not "the admin set up nothing"
  const [screensBookLoaded, setScreensBookLoaded] = useState(false);
  // Vandaag: a block of the page opened whole ("meer"), or null; the customise sheet open or not
  const [expandedBlockId, setExpandedBlockId] = useState(null);
  const [customiseOpen, setCustomiseOpen] = useState(false);
  const [plusOpen, setPlusOpen] = useState(false);   // Vandaag's "+": the person's own acts
  // the assistant panel's tab last chosen (Gesprek / Maken), remembered on this device (web twin: showVandaagPlus)
  const [assistantTab, setAssistantTab] = useState(null);
  useEffect(() => { AsyncStorage.getItem(storageName('assistantTab')).then((v) => { if (v) setAssistantTab(v); }).catch(() => {}); }, []);
  // a screen's connect code scanned on Me: handed to 'connect a screen' on Apparaten once (web twin: showMyData screenOffer)
  const [scannedScreenOffer, setScannedScreenOffer] = useState(null);
  const [plusDialOpen, setPlusDialOpen] = useState(false);   // THE "+" in the bar, opened into its round buttons
  const [plusEdit, setPlusEdit] = useState(null);     // …opened on an own row: `{ act, id, values, asSelf }` (shared `plusEditFor`)
  // …and, when its act shares, the contacts it can go to (the shared `plusShareTargets`; read when the sheet opens on it)
  const [plusShareList, setPlusShareList] = useState(null);
  // a repaint after My data clears this device's usage counts (the store is module-level, not React state)
  const [, setFrequencyTick] = useState(0);
  // Vastgezet: a bookmark the "+" sheet opened (its circle opens, then that op's form); and the pins as paintable now
  const [pendingPinOpen, setPendingPinOpen] = useState(null);
  const [pinnedView, setPinnedView] = useState([]);
  useEffect(() => {
    if (!plusEdit?.act?.share) { setPlusShareList(null); return undefined; }
    let live = true;
    plusShareTargets(plusEdit.act, (app, op, args) => bundle?.callSkill?.(app, op, args)).then((list) => { if (live) setPlusShareList(list); }).catch(() => { if (live) setPlusShareList([]); });
    return () => { live = false; };
  }, [plusEdit, bundle]);
  const [screenViewBlocks, setScreenViewBlocks] = useState(null);
  // δ.1 — true while a fresh materialize runs after a cache-hit render.
  // Drives the subtle refresh pip in CircleScreenView.
  const [screenViewRefreshing, setScreenViewRefreshing] = useState(false);
  const [items, setItems] = useState([]);
  const [creating, setCreating] = useState(false);
  // the Circles "+ Add" window (manifest `addWindows`): "Make a circle", "I have an invitation"
  const [circlesAddOpen, setCirclesAddOpen] = useState(false);
  // OBJ-2 — join a circle: scan an invite QR → run the shared join wizard. Invite modal: show this
  // circle's membership QR. Both reuse the classic membership core; nothing new below the surface.
  const [joinScanOpen, setJoinScanOpen] = useState(false);
  // the recovery words, opened ONLY by the key card's explicit "Toon" (null = closed; the phrase is read on that tap)
  const [keyPhrase, setKeyPhrase] = useState(null);
  // the words are on paper: typing every one back ends the key card, and the phone stops keeping them
  const [keyTypeBack, setKeyTypeBack] = useState(false);
  const [keyNoLock, setKeyNoLock] = useState(null);   // the line for a phone without a screen lock, beside the words
  // What a scan opened that is a FLOW with its own painter here (enrol · claim): its declared id + the needs it starts with.
  const [scanTask, setScanTask] = useState(null);
  const [scanForm, setScanForm] = useState(null);   // a scanned code's op, asking what the code did not say (`opFormOrRun`)
  // The "what will they see of you" sheet — the painter of the add-contact flow's needs (persona + reveal), asked first.
  // a device with no relay of its own adopts the point a scanned card brings (said once)
  const contactAdopter = useMemo(() => contactPointAdopter(bundle?.agent ?? null), [bundle]);
  const contactLens = useContactLensSheet({
    callSkill: bundle?.callSkill, pairCircleIdOf: bundle?.pairRoster?.pairCircleIdFor, shareRelease: bundle?.shareCircleRelease, adoptPoint: contactAdopter, cardPointOf: bundle?.agent?.cardPointFor, checkPoint: bundle?.agent?.cardPointAnswers, t, theme,
  });
  // a card opened as a link: the same add sheet the scanner's path opens, once per handed link
  useEffect(() => {
    if (!contactLink?.payload || !bundle?.callSkill) return;
    onContactLinkDone?.();
    contactLens.addWithSheet(contactLink.payload).catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contactLink, bundle]);
  const [joinArgs, setJoinArgs] = useState(null);     // {invite} → JoinGroupWizardModal runs
  // A join about to run: the admin's relay key and NKN address go into the peer graph first, so the redeem send routes
  // to the NKN address a relay-less admin's invite carries instead of the bare key NKN cannot route (web: circleApp).
  useEffect(() => {
    if (!joinArgs?.invite || !bundle?.peerGraph) return;
    try {
      const decoded = {};
      decodeInviteForPopulate(joinArgs.invite, decoded);
      if (decoded.invite) populateAdminAddressesFromInvite({ peerGraph: bundle.peerGraph, invite: decoded.invite }).catch(() => {});
    } catch { /* population must never block the join */ }
  }, [joinArgs, bundle]);
  const [inviteFor, setInviteFor] = useState(null);   // {circleId, uri, error} → invite-QR modal
  // selected circle's policy (loaded when `selected` changes); used
  // to gate detail action buttons on the Functies axis.
  const [selectedPolicy, setSelectedPolicy] = useState(null);
  // Decision 4 — the open circle's member override (my private per-kind notice choices), read with the policy.
  const [selectedOverride, setSelectedOverride] = useState(null);
  const [chatAi, setChatAi] = useState({ enriched: false, reason: 'no-provider' });   // S6.D — chat LLM enrichment for My-data
  // circle tile activity preview ({subtitle, ts, unread} per circle)
  // + the seen-marks (the per-circle "last-open" marker that drives the unread badge), held by the shared
  // `createCircleSeenMarks` (web alike): sealed, loaded when the content key is published, `null` ("not known yet": no
  // unread counts) until then; an open before the load is applied to the loaded map, never written over it.
  const circleSeenMarks = useMemo(() => createCircleSeenMarks(circleSeenMarksIo(AsyncStorage)), []);
  const [seenAt,   setSeenAt]   = useState(null);
  const [previews, setPreviews] = useState({});
  useEffect(() => {
    const unsub = circleSeenMarks.subscribe((m) => setSeenAt(m));
    const off = onShellContentSeal(() => { circleSeenMarks.load().catch(() => {}); });
    return () => { unsub(); off(); };
  }, [circleSeenMarks]);
  // The circle you LEAVE is seen up to that moment (the shared rule, web alike) — every way out (← circles, a tab, Nearby)
  // goes through the active-circle signal, so one subscription covers them all.
  useEffect(() => subscribeActiveCircle(seenOnLeave((id) => {
    circleSeenMarks.open(id).catch(() => {});
    // …and what is in it is read on every device of the person (web parity)
    readMarksRef.current?.markCircleFrom({ events: eventLog?.query ? eventLog.query({ excludeMuted: true }) : [], circleId: id, myRefs: myRefsRef.current }).catch(() => {});
  })), []);   // eslint-disable-line react-hooks/exhaustive-deps
  // Whose lines are MINE for the unread count: 'me' (local stamps) and every address this person's devices speak as.
  const [unreadMyRefs, setUnreadMyRefs] = useState(['me']);
  const myRefsRef = useRef(unreadMyRefs);
  myRefsRef.current = unreadMyRefs;
  useEffect(() => {
    let alive = true;
    Promise.resolve(bundle?.agent?.ownAddresses?.()).then((a) => {
      if (alive && Array.isArray(a)) setUnreadMyRefs(['me', ...a.filter((x) => typeof x === 'string' && x)]);
    }).catch(() => {});
    return () => { alive = false; };
  }, [bundle, circles]);
  // …and a LINE THAT LANDS (shared rule: subscribeTileChanges, web alike): without it nothing told the list, and a tile
  // kept its old preview and count until something unrelated re-rendered (the upgrade walk, 2026-11-20)
  const [tileTick, setTileTick] = useState(0);
  useEffect(() => subscribeTileChanges(eventLog, () => setTileTick((n) => n + 1)), [eventLog]);
  // Recompute the previews map whenever events / circles / seenAt change.
  useEffect(() => {
    const events = eventLog?.query ? eventLog.query({ excludeMuted: true }) : [];
    // a landed item's subtitle names its kind in words
    setPreviews(buildTilePreviews({ events, circles, seenAt, myRefs: unreadMyRefs, t, readIds: readMarks.ids() }));
  }, [eventLog, circles, seenAt, unreadMyRefs, readMarks, readTick, tileTick]);
  // per-circle voorstellen badge. Populated lazily after
  // circles load; refresh after a settings save (CircleSettingsScreen
  // calls back through onPoll once it persists a new proposal).
  const [proposalCounts, setProposalCounts] = useState({});
  // Mijn dingen state lives here so the screen can render
  // synchronously when entered; `myThingsFiles` is loaded via listFiles.
  const [myThingsFiles, setMyThingsFiles] = useState([]);
  // raw Folio list result for share-toggle re-projection.
  const [rawFolioFiles, setRawFolioFiles] = useState(null);

  // refresh the selected circle's policy whenever `selected` changes,
  // so CircleDetail can gate its feature-bound buttons (houseRules,
  // memberDirectory).  Falls back to null on read failure → the helper
  // applies feature defaults.
  // Read the active circle's policy from the store into `selectedPolicy` (the prop CircleDetail's
  // gate + tabs + catalogue react to). Extracted so an in-place settings save can re-run it — otherwise
  // CircleDetail keeps the policy it loaded on open and a newly-(dis)abled app stays (un)gated until
  // the circle is fully re-opened (device-verify #80, 2026-07-02).
  // The person's own switches (the member override) are read again with it: the settings page writes them, and the
  // conversation's notices read the copy held here.
  const reloadSelectedPolicy = useCallback(async () => {
    if (!selected?.id) { setSelectedPolicy(null); return; }
    let p = null; let o = null;
    try { p = await policyStore.get(selected.id); } catch { /* defaults */ }
    try { o = await overrideStore.get(selected.id); } catch { /* defaults */ }
    setSelectedPolicy(p ?? {});   // read: {} when the circle has no record (web parity) — null means not read yet
    setSelectedOverride(o);
  }, [selected, policyStore, overrideStore]);
  // …and again when this circle's policy changes while it is open (an admin's save on another device, a vote decided):
  // the policy store announces every write that moved it (web alike), so the tabs, gates and "+" follow without the
  // circle being left and opened again. The circle's change feed fires earlier, when the statement lands.
  useEffect(() => {
    if (!selected?.id) return undefined;
    return onCirclePolicyChange((cid) => { if (cid === selected.id) reloadSelectedPolicy().catch(() => {}); });
  }, [selected?.id, reloadSelectedPolicy]);
  useEffect(() => {
    if (!selected?.id) { setSelectedPolicy(null); return; }
    let alive = true;
    (async () => {
      let p = null; let o = null;
      try { p = await policyStore.get(selected.id); } catch { /* defaults */ }
      try { o = await overrideStore.get(selected.id); } catch { /* defaults */ }
      if (alive) { setSelectedPolicy(p ?? {}); setSelectedOverride(o); }   // {} = read, no record; null = not read yet
    })();
    return () => { alive = false; };
  }, [selected, policyStore, overrideStore]);

  // S6.D — is the conversational "chat" projection LLM-enriched in the active circle?
  // (the circle's policy.llmTool + the member's loaded LLM + a configured provider).
  useEffect(() => {
    let alive = true;
    // the own model setting is sealed (ledger L1083): computed once the content key is published (at once if it is)
    const off = onShellContentSeal(() => { (async () => {
      let userLlm = { mode: CIRCLE_LLM_BASEURL ? 'local' : 'off' };
      try { const v = await createUserLlmDefaultStore(asyncStorageUserLlmIo(AsyncStorage)).get(); if (v) userLlm = v; } catch { /* default */ }
      const r = resolveChatAi({
        circleLlmTool: selectedPolicy?.llmTool ?? CIRCLE_LLM_POLICY,
        userLlmMode: userLlm?.mode,
        hasProvider: !!CIRCLE_LLM_BASEURL,
      });
      if (alive) setChatAi(r);
    })(); });
    return () => { alive = false; off(); };
  }, [selectedPolicy]);


  // M3 — AsyncStorage-backed circle stores (keys match web's localStorage
  // convention).  Created once; the sub-screens load/save through them.
  const policyStore       = useMemo(() => makeCirclePolicyStoreRN(AsyncStorage), []);
  // The OWNER-sealed source media composition (SHARED seal path — web ≡ mobile): the
  // picture is sealed to my OWN key, so it is circle-independent (the general/truth
  // layer). Memoised once per identity; both the picture SET/preview and the disclosure
  // re-sealer draw from it. Reuses this shell's dev media bucket.
  const getSelfMediaComposition = useMemo(() => {
    const identity = bundle?.coreAgent?.identity ?? null;
    let selfCompPromise;
    return () => {
      if (!selfCompPromise) {
        selfCompPromise = buildSelfMediaComposition({
          identity, bucket: circleMediaBucket, localActor: getCircleActorWebId() || 'me',
        }).catch(() => null);
      }
      return selfCompPromise;
    };
  }, [bundle?.coreAgent?.identity]);
  // Profile-picture disclosure re-sealer: turns the owner-sealed source picture into a
  // per-circle copy on share (Frits: option (a)). Injected into shareDisclosureToCircle.
  const resealMediaForCircle = useMemo(() => makeResealMediaForCircle({
    getSelfComposition:   getSelfMediaComposition,
    getCircleComposition: getCircleMediaComposition,
    getPolicy:            (circleId) => policyStore.get(circleId),
  }), [getSelfMediaComposition, policyStore]);
  // The picture SET/preview seam handed to CircleMijScreen (thin RN row → host helpers).
  // `pick()` opens the picker + seals to the self gateway; `resolve()` renders the sealed
  // thumb as a data: URI. Both no-op safely when the self composition is unavailable.
  const profilePicture = useMemo(() => ({
    getGateway: async () => (await getSelfMediaComposition())?.mediaGateway ?? null,
    getOpener:  async () => (await getSelfMediaComposition())?.mediaGateway?.opener ?? null,
    openFilePicker: openMediaFilePicker,
    encodeImage:    encodePickedImage,
    localActor: getCircleActorWebId() || 'me',
  }), [getSelfMediaComposition]);
  // THE PERSONA BUTTON — loaded from the shared loader, the picture opened with this device's self-opener; reloaded when
  // the person's editor closes (a new picture or name shows at once). A tap goes to Mij and opens the editor there.
  const [personaButton, setPersonaButton] = useState(null);
  const setLookSeed = useSetLookSeed();
  // THE SWITCHER'S SET: this device's selves and which of them the app shows (the screens book's `personaSet`, changed
  // only through `screen-set-personas`). With one self there is nothing to switch.
  const [heldSelves, setHeldSelves] = useState([]);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const refreshPersonaButton = useCallback(async () => {
    if (typeof bundle?.callSkill !== 'function') return;
    let held = [];
    try { held = (await bundle?.agent?.personasHere?.()) ?? []; } catch { held = []; }
    setHeldSelves(held);
    const selfId = writeAs(held.length ? activeSelves(screensBook ?? {}, held) : ['default']) ?? 'default';
    setLookSeed(headerColourSeed(held, selfId));   // the accent is the colour of the self the header shows
    const a = await loadPersonaAvatar({ callSkill: bundle.callSkill, profileId: selfId, name: held.find((p) => p.id === selfId)?.name ?? null });
    const opener = a.picture ? await profilePicture.getOpener().catch(() => null) : null;
    setPersonaButton({ ...a, uri: a.picture && opener ? resolveSealedThumbUri(a.picture, opener) : null });
  }, [bundle, profilePicture, screensBook, setLookSeed]);
  useEffect(() => { refreshPersonaButton(); }, [refreshPersonaButton]);
  const selvesOn = useMemo(() => (heldSelves.length ? activeSelves(screensBook ?? {}, heldSelves) : ['default']), [screensBook, heldSelves]);
  const profileIdOfCircle = useCallback((cid) => { try { return bundle?.agent?.profileIdOf?.(cid) ?? 'default'; } catch { return 'default'; } }, [bundle]);
  /** The circles of the selves ticked in the header (all of them with one self). */
  // a circle being left is marked at render time (web parity), so a load that started before the mark cannot drop it
  const circlesShown = useMemo(() => withLeavingMarks(heldSelves.length > 1 ? circlesInSet(circles, selvesOn, profileIdOfCircle) : circles, leavingCircles.current), [circles, heldSelves, selvesOn, profileIdOfCircle]);
  // THE PERSONA PANEL (shared `personaPanelModel`; web twin: circleApp showPersonaPanel): the persona button opens it over
  // the tab that is showing, on the tab of the one persona the switcher shows (else the general self); a tab picks
  // another persona; "Laat zien als" opens the switcher. `panelSelf` is the tab picked, null = the default choice.
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelSelf, setPanelSelf] = useState(null);
  const openPersonaPanel = useCallback(() => { setPanelSelf(null); setPanelOpen(true); }, []);
  // the switcher over any tab: a tick is the op on the book (logged, undoable); "Aanpassen" opens that self's editor
  const switcherModal = (
    <PersonaSwitcherModal visible={switcherOpen} model={switcherModel({ book: screensBook ?? {}, held: heldSelves })}
      onAct={async ({ opId, args }) => {
        try { await bundle?.callSkill?.('basis', opId, args); } catch (err) { console.warn('[switcher] op failed:', err?.message ?? err); }
        try { setScreensBook(await userScreenStore.get()); } catch { /* the book as painted stands */ }   // read at tap time, long after the store is made
      }}
      onEdit={(id) => { setSwitcherOpen(false); setMyPersona(id); }}
      onClose={() => setSwitcherOpen(false)} />
  );
  // §8 unification — the ONE report write path (member · post · message) → the governance
  // report host, so every report propagates + shows in the governance Reports section (folds
  // the older reportPost). Best-effort; scoped to the active circle.
  const fileCircleReportMobile = useCallback(async (targetType, targetRef, targetLabel = null, reason = '', about = null) => {
    const circleId = selected?.id; if (!circleId || !targetRef) return;
    try {
      // the phone's ONE governance binding (govPolicy below), never a second one with its own options
      const gov = govPolicyRef.current;
      if (!gov) return;
      // only the member reported could read it (the circle's only admin): say so, send nothing (the shared `reaches`)
      const can = await gov.reports.reaches({ circleId, targetType, targetRef, about });
      if (can?.ok === false) { Alert.alert(t(REPORT_NO_READER_KEY)); return; }
      await gov.reports.file({ circleId, targetType, targetRef, targetLabel, reason, about });
    } catch { /* best-effort */ }
  }, [selected]);
  // The ops this phone mounts on the waist (the lists, basis's own), composed once in src/core/phoneAppOps.js — the
  // same function the Node phone calls. This screen hands in exactly its platform: how it picks a file, scans a code,
  // asks the person, opens the feedback thread.
  useEffect(() => {
    const agent = bundle?.agent;
    const mounted = mountPhoneAppOps({
      agent, catalogue: bundle?.catalogue, callSkill: bundle?.callSkill, t, eventLog, podAuth, sessionRef,
      activeCircle: () => selectedIdRef.current,
      platform: {
        openFilePicker: openMobileFilePicker,
        // The camera IS this platform's answer for `scanQr`; the modal's own parser decides what a code
        // means. An invite routes into the join wizard, as a scan from anywhere else on this screen does.
        openQrScanner: () => setJoinScanOpen(true),
        // feedback about the app: the build's feedback contact (the seeded card), its thread opened with the prefill
        openFeedback: ({ webid, draft }) => { openFeedbackThread(webid, draft).catch(() => {}); },
        // adding the feedback contact is the person's own tap: the offer says who receives what, and only yes adds it
        confirmFeedbackOffer: ({ title, line }) => new Promise((resolve) => {
          Alert.alert(title, line, [
            { text: t('circle.confirm.cancel'), style: 'cancel', onPress: () => resolve(false) },
            { text: t('circle.confirm.accept'), onPress: () => resolve(true) },
          ], { cancelable: true, onDismiss: () => resolve(false) });
        }),
        feedbackCard: FEEDBACK_CARD,
        appVersion: Constants.expoConfig?.extra?.appVersion ?? '',
        currentScreen: () => feedbackScreenRef.current?.() ?? null,
        // the person's clock shows them a card (their week): this platform's alert, until they close it
        // remove everything from this device: the op's mark, on the vault the next start reads first (App.js)
        removeEverythingDevice: { markerVault: markerVaultOver(AsyncStorage) },
        showPersonCard: (card) => Alert.alert(card.title, [...(card.lines?.length ? card.lines : [t('circle.profile.planned_none')]), '', card.note].join('\n'), [{ text: t('circle.profile.week_card_close') }]),
      },
    });
    if (!mounted) return;   // older composition — the agent's default serves
    // THE PERSON'S CLOCK: their own planned rows (their week on Saturday), run while the app is in front — it stops in the
    // background (the OS decides there; an always-on device of theirs delivers on time)
    if (!personClockRef.current) {
      personClockRef.current = createPersonClock({ agent, log: eventLog, AppState })
        .then(async (c) => { await c.start(); return c; })
        .catch((e) => { console.warn('[person-clock] not started:', e?.message ?? e); return null; });
    }
  }, [bundle, eventLog, podAuth, sessionRef, t]);

  const overrideStore     = useMemo(() => makeMemberOverrideStoreRN(AsyncStorage), []);
  // Objective D — mirror the pref to the user's pod so other agents read it.
  // getPodWriter is a thunk: null while unsigned (→ local-only), a live
  // writer once the Solid session (sessionRef) is authenticated.
  const availabilityStore = useMemo(() => makeAvailabilityStoreRN(AsyncStorage, {
    getPodWriter: () => sessionToPodWriterRN(sessionRef?.current ?? null),
  }), []);
  // the stored availability the persona button's ring and the panel's row say (read again on every view change: it comes
  // back from the availability screen)
  const [availabilityNow, setAvailabilityNow] = useState(null);
  // …with the connection: the relay fact the connection points list shows (connected at one of this device's relays)
  const [connectedNow, setConnectedNow] = useState(false);
  // …kept current by the shared watcher, not read once per view change: after a cold start the first read comes before
  // the relay socket opens, and the button said "not connected" until the next tab change
  const watchedAgent = bundle?.agent ?? null;
  useEffect(() => watchRelayConnected(watchedAgent, setConnectedNow), [watchedAgent]);
  useEffect(() => {
    let alive = true;
    Promise.resolve().then(() => availabilityStore.get()).then((r) => { if (alive) setAvailabilityNow(r ?? null); }).catch(() => {});
    return () => { alive = false; };
  }, [view, availabilityStore]);
  // the persona button with the ring's record (every tab bar hands this one)
  const personaButtonRinged = useMemo(() => (personaButton ? { ...personaButton, availability: availabilityNow, connected: connectedNow } : null), [personaButton, availabilityNow, connectedNow]);
  // What the persona panel's and Vandaag's declared blocks read beside the waist (the agents list, "Wacht op jou")
  // the governance binding, for Mij's reads (made further down; read through a ref when Mij asks, after render)
  const govPolicyRef = useRef(null);
  const mijSources = useMemo(() => ({
    eventLog, circles: circlesShown, seenAt, myRefs: unreadMyRefs, readIds: readMarks.ids(),
    // "wat wacht op jou": the votes open in each circle (the same fold the tile badge reads), a device offer here
    openProposals: (cid) => (govPolicyRef.current ? openPolicyProposals(govPolicyRef.current, cid) : Promise.resolve({ proposals: [] })),
    pendingDeviceOffer: () => pendingEnrollOffer(AsyncStorage),
    // what was shared with the person: a chip on Mij (once a door on My data)
    sharedWithMeCount: async () => ((await bundle?.sharedWithMeStore?.list?.()) ?? []).length,
    deviceId: () => bundle?.agent?.myDeviceId?.() ?? null,
    // the phone's own name, for "this device" when the person never named it
    deviceName: () => Constants.deviceName ?? null,
    selfIn: (cid) => { try { return bundle?.agent?.circleSelf?.(cid ?? null)?.webid ?? null; } catch { return null; } },
    // Mij follows the switcher: with one persona ticked, that persona's name and devices; otherwise the person's
    ...(() => {
      const one = writeAs(selvesOn);
      if (!one || one === 'default') return {};
      return { mijSelf: { id: one, name: heldSelves.find((p) => p.id === one)?.name ?? null, deviceId: bundle?.agent?.persona?.(one)?.enrolledDevice?.deviceId ?? null } };
    })(),
  }), [eventLog, circles, circlesShown, seenAt, unreadMyRefs, bundle, selvesOn, heldSelves]);
  // SILENT out-of-circle delivery — the per-user "shared with me" inbox. The store is instantiated ON THE
  // BUNDLE (agentBundle.js) so the ChatScreen receive handler + this launcher share ONE instance; here we just
  // LOAD its list when the Mij sub-view opens (web≡mobile: mirrors web's `showSharedWithMe` reading the store).
  const sharedWithMeStore = bundle?.sharedWithMeStore ?? null;
  const [sharedWithMeList, setSharedWithMeList] = useState([]);
  useEffect(() => {
    if (view !== 'sharedWithMe' || !sharedWithMeStore) return;
    let alive = true;
    (async () => {
      let list = [];
      try { list = await sharedWithMeStore.list(); } catch { list = []; }
      if (alive) setSharedWithMeList(list);
    })();
    return () => { alive = false; };
  }, [view, sharedWithMeStore]);
  // build the folio capability matrix from the selected circle's
  // policy + this member's opt-outs (same inputs the list surface uses). Feeds
  // CircleFolioScreen so its file-OPEN row action greys/hides per the gate.
  useEffect(() => {
    if (!selected?.id) { setFolioCapMatrix([]); return; }
    let alive = true;
    (async () => {
      let matrix = [];
      try {
        const sources = [...new Set(Object.values(buildManifestsByOrigin()))].map((manifest) => ({ manifest }));
        const ovr = await overrideStore.get(selected.id);
        matrix = buildCapabilityMatrix(sources, {
          enabledApps: Array.isArray(selectedPolicy?.apps) && selectedPolicy.apps.length ? selectedPolicy.apps : null,
          template: selectedPolicy?.capabilities || {}, optOuts: ovr?.capabilityOptOuts || [],
        });
      } catch { /* best-effort — empty ⇒ show */ }
      if (alive) setFolioCapMatrix(matrix);
    })();
    return () => { alive = false; };
  }, [selected, selectedPolicy, overrideStore]);
  // multi-admin proposal store. Settings consults this to persist
  // pending consensus proposals + commit on unanimous approval.
  // Settings consensus rides GOVERNANCE (changePolicy on the log) — the AsyncStorage proposal
  // side-store is retired. One handle serves the badge count, the settings propose, and (via the
  // wired setPolicy enactor) apply-on-approval; proposals cross devices because the events fan.
  const govPolicy = useMemo(() => {
    if (!bundle?.callSkill || !eventLog) return null;
    const broadcast = makeGovernanceBroadcast((...a) => bundle.callSkill(...a));   // the one shared fan
    return bindCircleGovernance({
      eventLog, callSkill: bundle.callSkill, getPolicy: (cid) => policyStore.get(cid),
      actState: bundle?.actState ?? null,   // a person's acts on it said on the act strip, in their own words (web parity)
      agent: bundle?.agent ?? null,   // an enacted removal is the whole removal (unbind + the authorize snapshot)
      myRef: (cid) => { try { return bundle?.agent?.circleSelf?.(cid)?.webid ?? (getCircleActorWebId() || ''); } catch { return getCircleActorWebId() || ''; } }, genId: () => `gov-${Math.random().toString(36).slice(2, 10)}`, broadcast,
      circleIdentityFor: bundle?.agent?.circleIdentityFor ?? null,
      spineGate: bundle?.agent?.spineGate ?? null,   // spine acts only from the point (as every other binding)
      // an enacted settings change: written here, then stated on the lane so every member's device applies it (this
      // binding used to write the store only: an approved settings proposal enacted on the phone reached nobody)
      // a decided change is stated first and written only when stated (the settings save's own rule, web alike)
      saveSettings: (cid, patch, meta) => saveCircleSettings({ lane: circlePolicyLane, circleId: cid, policy: patch, proposalId: meta?.proposalId ?? null }),
      policyVersionOf: (cid) => (circlePolicyLane ? circlePolicyLane.headVersion(cid) : 0),   // a rules change is stamped with it
    });
  }, [bundle, eventLog, policyStore, circlePolicyLane]);
  govPolicyRef.current = govPolicy;
  // α.1e — per-circle screen recipe book (multi-recipe; one marked active).
  const recipeStore       = useMemo(() => makeCircleRecipeStoreRN(AsyncStorage), []);
  // α.3 — per-user screens store.  One book per user.
  const userScreenStore   = useMemo(() => makeUserScreenStoreRN(AsyncStorage), []);
  // δ.1 — per-screen materialized-blocks cache (cache-first render +
  // background refresh).  Instantiated inline rather than threaded
  // through App.js as a ref because this cache is purely a UI optimisation
  // owned by the Screens tab; no peer-receiver writes to it from outside.
  const screenBlocksCache = useMemo(() => makeScreenBlocksCacheRN(AsyncStorage), []);
  // β.5 — per-user "pin to top" store + cached maps.  Pin = float a tile
  // to the top of its kind section; mute = per-circle `chatOff` override
  // already exposed via the override store (no new substrate).  Menu =
  // `menuCircle` is the circle whose context menu is open (null when
  // closed).
  const pinStore          = useMemo(() => makeCirclePinStoreRN(AsyncStorage), []);
  const [pinnedMap, setPinnedMap] = useState({});
  const [mutedMap,  setMutedMap]  = useState({});
  // OPBERGEN — the person's put-away marks (registry records, carried between devices) and the fold's open state
  const [sights, setSights] = useState({});
  const [sightFoldOpen, setSightFoldOpen] = useState(false);
  // the name typed in the Circles header's filter: part of a name, case and accents ignored (shared `filterByName`)
  const [nameQuery, setNameQuery] = useState('');
  const refreshSights = useCallback(async () => {
    try { setSights((await bundle?.agent?.circleSights?.()) ?? {}); } catch { /* keep what we had */ }
  }, [bundle]);
  useEffect(() => { refreshSights(); }, [refreshSights, circles]);
  const onPutAwayCircle = useCallback(async (cid, putAway) => {
    try { await bundle?.agent?.setCircleSight?.(cid, putAway); } catch { /* the launcher keeps what it had */ }
    await refreshSights();
  }, [bundle, refreshSights]);
  const kringOn = useCallback((id) => makeSyncSelection({ getParamValue: (k) => bundle?.agent?.getParamValue?.(k) }).kringOn(id), [bundle]);
  const bySight = useMemo(() => splitBySight(tileCircles(circlesShown), { sights, kringOn }), [circlesShown, sights, kringOn]);
  // only a caught-up list becomes the next start's picture (an early empty read would be its lie)
  useEffect(() => {
    if (!mayKeepPicture({ caughtUp: launcherSettled })) return;
    keptCirclesStore.keep(bySight.shown.map((c) => keptCircleRow(c, previews?.[c.id], { pinned: !!pinnedMap[c.id] })).filter(Boolean), { caughtUp: launcherSettled }).catch(() => {});
  }, [launcherSettled, bySight, previews, pinnedMap, keptCirclesStore]);   // eslint-disable-line react-hooks/exhaustive-deps -- previews is declared further up
  const [menuCircle, setMenuCircle] = useState(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      try { const m = await pinStore.get(); if (alive) setPinnedMap(m); }
      catch { /* keep {} */ }
    })();
    return () => { alive = false; };
  }, [pinStore]);
  // Refresh the muted-map whenever the circle list changes; reads
  // each circle's override and surfaces chatOff===true as "muted".
  const refreshMutedMap = useCallback(async () => {
    const next = {};
    for (const c of circles) {
      try {
        const o = await overrideStore.get(c.id);
        if (o?.chatOff) next[c.id] = true;
      } catch { /* skip */ }
    }
    setMutedMap(next);
  }, [circles, overrideStore]);
  useEffect(() => { refreshMutedMap(); }, [refreshMutedMap]);
  // α.1d.3 — recipe-editor helpers (defined here so recipeStore is in scope).
  const refreshRecipeBook = useCallback(async (cid) => {
    if (!cid) return;
    try { setRecipeBook(await recipeStore.get(cid)); }
    catch { setRecipeBook({ recipes: [], activeId: null }); }
  }, [recipeStore]);
  const applyRecipeMutation = useCallback(async (cid, mutator) => {
    if (!cid) return;
    let nextBook = null;
    try {
      nextBook = await recipeStore.update(cid, mutator);
      setRecipeBook(nextBook);
    } catch (err) { console.warn('[recipe] mutation failed:', err?.message ?? err); }
    // γ-next.recipe — fan the just-updated active recipe out to peers.
    // Fire-and-forget; per-peer errors land in result.errors which we
    // log.  No-op when callSkill / no agent / no active recipe.
    if (!nextBook || typeof bundle?.callSkill !== 'function') return;
    const active = nextBook.recipes?.find?.((r) => r.id === nextBook.activeId);
    if (!active) return;
    const msgId = `circle-recipe-${cid}-${Date.now()}`;
    const ts    = Date.now();
    bundle.callSkill('pinboard', 'broadcastCircleRecipe', {
      groupId: cid, recipe: active, msgId, ts,
    }).then((r) => {
      if (r?.error) console.warn('[circle-recipe] fan-out skipped:', r.error);
    }).catch((err) => {
      console.warn('[circle-recipe] fan-out failed:', err?.message ?? err);
    });
  }, [recipeStore, bundle]);

  // γ-next.recipe — pull cached pending recipe whenever the recipe
  // editor view opens for a selected circle.  γ.3's resolver runs
  // automatically from inside the editor when incomingRecipe is
  // non-null + diverges from local.
  useEffect(() => {
    if (view !== 'recipes' || !selected?.id || !circleRecipePendingStore) {
      setIncomingRecipe(null);
      return;
    }
    let alive = true;
    (async () => {
      try {
        const cached = await circleRecipePendingStore.get(selected.id);
        if (alive) setIncomingRecipe(cached ?? null);
      } catch { if (alive) setIncomingRecipe(null); }
    })();
    return () => { alive = false; };
  }, [view, selected, circleRecipePendingStore]);

  // γ-next.recipe — clear the cached pending recipe after the γ.3
  // resolver applies or discards.  Both paths route through here so
  // a fresh broadcast can land in the slot again.
  const clearIncomingRecipe = useCallback(async () => {
    setIncomingRecipe(null);
    if (selected?.id && circleRecipePendingStore) {
      try { await circleRecipePendingStore.clear(selected.id); } catch { /* ignore */ }
    }
  }, [selected, circleRecipePendingStore]);

  // α.3 — Screens helpers.
  const refreshScreensBook = useCallback(async () => {
    let book;
    try { book = await userScreenStore.get(); }
    catch { book = { screens: [], activeId: null }; }
    // First run: the one Vandaag page (the coming week, my tasks, the circles with news), seeded once — shared with web
    try { book = await ensureVandaagBook({ store: userScreenStore, t }); } catch { /* the book as read stands */ }
    setScreensBook(book);
    setScreensBookLoaded(true);
  }, [userScreenStore]);
  // AFTER AN OWN ACT that changes what Today shows without writing a store (a device flag: the intro seen, the key card
  // put away): the head is told, as screenHead.js asks, and repaints the shown page (web twin: _showVandaag, which
  // invalidates on every paint that follows an act). Without it the card stayed until the next landing (walk 2026-11-17).
  const repaintAfterOwnAct = () => { vandaagHead.current?.invalidate(); return refreshScreensBook(); };
  // every edit of the person's pages is a screen op (kept, logged, undoable); the book is re-read after it
  const runScreenOp = useCallback(async (opId, args) => {
    try { await bundle?.callSkill?.('basis', opId, args); }
    catch (err) { console.warn('[vandaag] op failed:', err?.message ?? err); }
    try { setScreensBook(await userScreenStore.get()); } catch { /* the book as painted stands */ }
  }, [bundle, userScreenStore]);
  // Refresh + materialize whenever we land on the screens view.
  useEffect(() => {
    if (view !== 'screens') return;
    refreshScreensBook();
  }, [view, refreshScreensBook]);
  // ONE MATERIALIZE PER LANDING: the run reads what it is made from out of this ref, and fires again only when the
  // landing key changes (the page, the block opened whole, the circles shown, the selves) — not when an input becomes
  // a new object with the same content. Keyed on the objects, the run fired three times per landing, ~2.2 s each on a
  // phone (the refreshed page book, the re-read circle list, the seen-marks).
  // what "Nieuw voor jou" reads beside the log: the direct-message turns and the contact book's names (read at call time)
  const forYouRef = useRef({ turns: [], book: {} });
  forYouRef.current = { turns: contactTurns, book: contactBook };
  const vandaagInputs = useRef({});
  vandaagInputs.current = { screensBook, circles, circlesShown, selvesOn, heldSelves, seenAt, unreadMyRefs, expandedBlockId };
  const vandaagKey = useMemo(() => vandaagLandingKey({
    book: screensBook, circles: circlesShown, expandedBlockId,
    selves: [...selvesOn, ...heldSelves.map((p) => `held:${p?.id ?? p}`)],
    circlesKnown: launcherSettled,
  }), [screensBook, circlesShown, expandedBlockId, selvesOn, heldSelves, launcherSettled]);
  // what Today's blocks, "Nieuw voor jou" and the banner read, as the page stands now (web parity: `forYouHostOps`)
  const forYouHostOpsNow = useCallback(() => {
    const { circles, circlesShown, selvesOn, heldSelves, unreadMyRefs } = vandaagInputs.current;
    return {
      eventLog, circles: circlesShown, allCircles: circles, myRefs: unreadMyRefs, readIds: readMarksRef.current?.ids(),
      t, turns: forYouRef.current.turns, contactName: (id) => forYouRef.current.book[id]?.name ?? null,
      contactCircleOf: (id) => forYouRef.current.book[id]?.pairCircleId ?? null,
      notifyWindowDays: bundle?.agent?.getParamValue?.('notify.windowDays'),
      // the person's table per kind (banner · list · off): off is no row either
      notifyPolicyOf: (kind) => bundle?.agent?.getParamValue?.(notifyPolicyKey(kind)),
      // my open questions in the Nearby room: the way back to them from Today (web parity)
      myAsks: () => bundle?.nearbyRoom?.myAsks?.() ?? [],
      // whose circle it is (every persona's rows show, each with its face)
      profileIdOf: (cid) => { try { return bundle?.agent?.profileIdOf?.(cid) ?? 'default'; } catch { return 'default'; } },
      ...(heldSelves.length > 1 ? { selfSet: { on: selvesOn, held: heldSelves } } : {}),
      // "mine" in each circle is the self this device speaks as there (a persona's circle is the persona's)
      selfIn: (cid) => { try { return bundle?.agent?.circleSelf?.(cid ?? null)?.webid ?? null; } catch { return null; } },
    };
  }, [bundle, eventLog]);
  // THE BANNER (the shared driver over the same rows, web parity): new, of a banner kind, for a ticked persona, not on
  // the screen the person is looking at; it reads again on every log append and when a direct message is stored
  const [banner, setBanner] = useState(null);
  const bannerRef = useRef(null);
  const onSourceRef = useRef({ thread: null, circle: null });
  onSourceRef.current = { thread: view === 'contacten' ? (contactThread?.contactId ?? null) : null, circle: view === 'detail' ? (selected?.id ?? null) : null };
  useEffect(() => {
    if (!bundle?.agent) return undefined;
    const d = createBannerDriver({
      readRows: () => forYouRows(forYouHostOpsNow(), { fold: false }),
      selvesOn: () => { const { selvesOn, heldSelves } = vandaagInputs.current; return heldSelves.length > 1 ? selvesOn : null; },
      onSource: (o) => (o?.kind === 'thread' ? onSourceRef.current.thread === o.id : (o?.kind === 'circle' ? onSourceRef.current.circle === o.id : false)),
      policyOf: (kind) => bundle?.agent?.getParamValue?.(notifyPolicyKey(kind)),
      t, show: setBanner, hide: () => setBanner(null),
    });
    bannerRef.current = d;
    d.poke();
    const off = typeof eventLog?.subscribe === 'function' ? eventLog.subscribe(() => { d.poke(); }) : null;
    return () => { d.dismiss(); bannerRef.current = null; if (typeof off === 'function') off(); };
  }, [bundle, eventLog, forYouHostOpsNow]);
  useEffect(() => { bannerRef.current?.poke(); }, [contactTurns]);
  // a thread or circle opened another way than from the banner: a banner for it has said its piece, and it would lie
  // over that screen's header (the shared driver asks onSource, which reads this render's open thread and circle)
  const openThreadId = view === 'contacten' ? (contactThread?.contactId ?? null) : null;
  const openCircleId = view === 'detail' ? (selected?.id ?? null) : null;
  useEffect(() => { bannerRef.current?.recheck(); }, [openThreadId, openCircleId]);
  // painted over every tab beside the switcher (the tab frame's overlay); a tap opens the thing, or Today for a burst
  const bannerView = banner ? (
    <Pressable testID="notify-banner" accessibilityRole="button" accessibilityLabel={banner.text}
      onPress={() => {
        bannerRef.current?.dismiss();
        const o = banner.open;
        if (o?.kind === 'thread') { openContactThreadById(o.id).catch(() => {}); }
        else if (o?.kind === 'circle') { const c = (vandaagInputs.current.circles ?? []).find((x) => x?.id === o.id); if (c) openCircle(c); }
        else if (o?.kind === 'nearby') { setActiveCircle(null); setSelected(null); setView('nearby'); }
        else setView('screens');
      }}
      style={{ position: 'absolute', top: (insets?.top ?? 0) + 8, left: 16, right: 16, paddingVertical: 10, paddingHorizontal: 14,
        backgroundColor: theme.color.card, borderColor: theme.color.line, borderWidth: 1, borderRadius: 12, elevation: 6 }}>
      <Text style={{ color: theme.color.ink, fontSize: 15 }} numberOfLines={2}>{banner.text}</Text>
    </Pressable>
  ) : null;

  // Vandaag read from the stores as the page stands now — the head's one read (web parity: `materializeVandaag`)
  const materializeVandaagNow = useCallback(async () => {
    const { screensBook, circles, circlesShown, selvesOn, heldSelves, seenAt, unreadMyRefs, expandedBlockId: open } = vandaagInputs.current;
    const active = getActiveScreen(screensBook);
    if (!active) return [];
    const screen = open ? (expandedPage(active, open) ?? active) : active;
    return materializeScreen({
      screen,
      // The TARGETED 3-arg waist: materializers call `callSkill('calendar', 'listEvents', …)`.
      // This site held the 2-arg resolver — the arity trap's third catch (#16 fixed the recipe
      // path and this sibling kept the wrong one): 'calendar' arg-shifted into the opId and the
      // agenda materialised empty. Found by the rename that makes the two waists unmistakable.
      // …and the circles-with-news block counts what the circle tiles count (their 'seen' and 'me')
      hostOps: { callSkill: bundle?.callSkill, fetchImpl: getCirclePodFetch() || undefined, seenAt,
        // the log, the circles, the switcher's set, whose rows are mine, what is read: what Today's blocks and
        // "Nieuw voor jou" (and the banner) read, one function (web parity: `forYouHostOps`)
        ...forYouHostOpsNow(),
        // on top (the shared projection; web parity): the declared `todayBlocks` ("Wacht op jou"), then "Nieuw voor jou"
        forYou: true,
        todayTop: todayTopBlocks(),
        openProposals: mijSources.openProposals, pendingDeviceOffer: mijSources.pendingDeviceOffer, sharedWithMeCount: mijSources.sharedWithMeCount,
        // the onboarding strip: every circle (not only the shown ones), and this device's mark for the intro card
        introSeen: () => onboardingFlags.isIntroSeen(), keyPending: () => keyCardPending(onboardingFlags, { wordsHere: () => bundle?.agent?.recoveryWordsHere?.() }),
        // the reach card: does this device know any relay (the relay question's own predicate, web parity)
        relayKnown: () => relayQuestion.knows(),
        // the retire card: a restored device whose other devices are not retired yet (the agent's own mark, web parity)
        retirePending: () => bundle?.agent?.restoreHoldStatus?.()?.retirePending === true,
        // the circles are known once the list was read: before, the strip says nothing (not "in no circle")
        circlesKnown: () => launcherSettledRef.current },
    });
  }, [bundle, eventLog, forYouHostOpsNow, mijSources, availabilityStore]);   // eslint-disable-line react-hooks/exhaustive-deps -- onboardingFlags is a stable memo declared further down (read at call time, never during render)
  const materializeVandaagNowRef = useRef(materializeVandaagNow);
  materializeVandaagNowRef.current = materializeVandaagNow;
  // VANDAAG'S HEAD (`screenHead.js`, web parity): the blocks as last read for the landing's key, kept current by the
  // circles' item changes and the event log — a tab landing on a fresh head reads nothing
  const vandaagHead = useRef(null);
  const vandaagKeptRef = useRef(null);   // Today's kept blocks while they stand in for a live read (`keptPicture.js`)
  const viewNow = useRef(view);
  viewNow.current = view;
  useEffect(() => {
    const agent = bundle?.agent;
    if (typeof agent?.onCircleChanged !== 'function') return undefined;
    const head = createScreenHead({
      materialize: () => materializeVandaagNowRef.current(),   // the reader as it is now: a new one never rebuilds the head
      // a change in a circle the list does not hold yet (joined elsewhere, through an offer, by an op) re-reads the list first
      subscribe: [watchCircleChanges({
        onCircleChanged: (fn) => agent.onCircleChanged(fn),
        knows: (cid) => knowsNamedCircle(circlesRef.current, cid),   // held AND named: a name that lands re-reads the list
        refresh: () => loadRef.current?.(),
      }), ...(typeof eventLog?.subscribe === 'function' ? [(fn) => eventLog.subscribe(fn)] : []),
      // the restore's hold: the retire card comes and goes with the retire, whichever door ran it (web parity)
      (fn) => agent.onRestoreHoldChanged?.(fn)],
    });
    const off = head.onUpdate((blocks) => {
      if (viewNow.current !== 'screens') return;
      const v = keptPictureView({ kept: vandaagKeptRef.current, live: blocks, caughtUp: launcherSettledRef.current });
      if (v.source === 'live') vandaagKeptRef.current = null;
      setScreenViewBlocks(v.value);
      setScreenViewRefreshing(v.refreshing);
    });
    vandaagHead.current = head;
    return () => { off(); head.dispose(); if (vandaagHead.current === head) vandaagHead.current = null; };
  }, [bundle, eventLog]);
  // A new reader (its inputs moved) makes the head stale, never a new head: a rebuilt head is not shown until Today lands
  // again, so while Today stood on screen every change went unread (the retire card after a refused retire, phone walk
  // 2026-12-06: eight rebuilds in 48 s). Stale, a shown head refolds; a hidden one reads at the next landing.
  useEffect(() => { vandaagHead.current?.invalidate(); }, [materializeVandaagNow]);
  // the circles-with-news block counts what is not yet seen, and the marks live in AsyncStorage, not in a store
  useEffect(() => { vandaagHead.current?.invalidate(); mijHead?.invalidate(); }, [seenAt, readTick, contactTurns]);   // eslint-disable-line react-hooks/exhaustive-deps
  // MIJ'S HEAD (web parity): Me's blocks kept current by the circles' items, the event log and the agent registry (a
  // profile's facts are the registry's); the Me panel's reader (useMeBlocks) lands on it. Only a TAB landing reads
  // the head as it is (`mijByTab`): every other way into Mij follows an act and reads again.
  const [mijHead, setMijHead] = useState(null);
  const mijByTab = useRef(false);
  useEffect(() => {
    const agent = bundle?.agent;
    if (typeof agent?.onCircleChanged !== 'function') return undefined;
    const head = createScreenHead({ subscribe: [
      (fn) => agent.onCircleChanged(fn),
      ...(typeof eventLog?.subscribe === 'function' ? [(fn) => eventLog.subscribe(fn)] : []),
      ...(typeof agent.onRegistryChanged === 'function' ? [(fn) => agent.onRegistryChanged(fn)] : []),
    ] });
    setMijHead(head);
    return () => { head.dispose(); setMijHead((h) => (h === head ? null : h)); };
  }, [bundle, eventLog]);
  useEffect(() => { if (!panelOpen) mijHead?.hide(); }, [panelOpen, mijHead]);
  // the persona panel over the tab, and the person's own editor ("Aanpassen") over it: in the overlay every tab paints
  const panelModel = personaPanelModel({ held: heldSelves.length ? heldSelves : [{ id: 'default' }], selected: panelSelf ?? writeAs(selvesOn) });
  const panelSources = useMemo(() => ({ ...mijSources, ...(panelModel.mijSelf
    ? { mijSelf: { ...panelModel.mijSelf, deviceId: bundle?.agent?.persona?.(panelModel.mijSelf.id)?.enrolledDevice?.deviceId ?? null } }
    : { mijSelf: undefined }) }), [mijSources, panelModel.mijSelf?.id, bundle]);   // eslint-disable-line react-hooks/exhaustive-deps
  // the Me panel's rows: the shared projection over the declared Me blocks (web twin: circleApp showPersonaPanel)
  const panelBlocks = useMeBlocks({ open: panelOpen, callSkill: bundle?.callSkill, sources: panelSources, head: mijHead, landedByTab: mijByTab });
  const panelView = mePanelView({ model: panelModel, blocks: panelBlocks, availability: availabilityNow, connected: connectedNow,
    shown: selvesOn, actions: meActionsMobile(basisManifest), t });
  const personaPanelSheet = (
    <PersonaPanelSheet visible={panelOpen} view={panelView}
      onRow={(id) => {
        setPanelOpen(false);
        if (id === 'availability') setView('availability');
        else if (id === 'name') setMyPersona(panelModel.selected);
        else if (id === 'show-as') setSwitcherOpen(true);
        else if (id === 'devices') { setSettingsGroupId(settingsGroupForAction({ kind: 'open-my-data' })); setView('settingsGroup'); }
      }}
      onTab={(id) => setPanelSelf(id)}
      onAction={(id) => { setPanelOpen(false); onMeAction(id); }}
      onClose={() => setPanelOpen(false)} />
  );
  const personaEditor = (
    <PersonaEditor
      personaId={myPersona} onClose={() => { setMyPersona(null); refreshPersonaButton(); }}
      callSkill={bundle?.callSkill} circles={circles}
    />
  );
  const screenOverlay = (<>{switcherModal}{personaPanelSheet}{personaEditor}{bannerView}</>);
  // THE SETTINGS BUTTON (web twin: showSettingsHome({ from })): the settings home from any tab; its back returns there
  const settingsFromRef = useRef(null);
  const openSettings = () => { settingsFromRef.current = lastTabRef.current; setView('settingsHome'); };
  useEffect(() => {
    if (view !== 'screens') {
      vandaagHead.current?.hide();   // not shown: a change waits for the next landing
      setScreenViewBlocks(null);
      setScreenViewRefreshing(false);
      return;
    }
    const { screensBook } = vandaagInputs.current;
    const active = getActiveScreen(screensBook);
    // no page yet: Loading while the book was never read (the first frame), the empty line only once it was
    if (!active) { setScreenViewBlocks(screensBookLoaded ? [] : null); setScreenViewRefreshing(false); return; }
    // only the page is cached (not one of its blocks opened whole, "meer")
    const cacheKey = expandedBlockId ? null : active.id;
    const head = vandaagHead.current;
    // a fresh head: what it holds, no read and no cache-first paint
    if (head?.isFresh(vandaagKey)) {
      let alive = true;
      head.land(vandaagKey).then((blocks) => { if (alive) { setScreenViewBlocks(blocks); setScreenViewRefreshing(false); } }).catch(() => {});
      return () => { alive = false; };
    }
    // δ.1 — cache-first render: paint the last materialized payload
    // immediately so the press feels instant, then materialize fresh
    // in the background.  On a cache miss we keep the existing null →
    // Loading… → fresh flow.  `alive` doubles as the race-token: if
    // the user navigates away while materialize is in flight, drop
    // the result.
    let alive = true;
    (async () => {
      // Cache-first read.  Any failure → fall through to the cold path.
      let cached = null;
      if (cacheKey) { try { cached = await screenBlocksCache.get(cacheKey); } catch { /* ignore */ } }
      if (!alive) return;
      vandaagKeptRef.current = Array.isArray(cached) ? cached : null;
      if (Array.isArray(cached)) {
        setScreenViewBlocks(cached);
        setScreenViewRefreshing(true);
      } else {
        setScreenViewBlocks(null);
        setScreenViewRefreshing(false);
      }
      try {
        const blocks = head ? await head.land(vandaagKey) : await materializeVandaagNow();
        if (!alive) return;
        // THE KEPT PICTURE STAYS UNTIL CAUGHT UP (`keptPicture.js`): a read made before the circles were known is not
        // an answer (it said "nothing planned" over the kept day for ten seconds); the landing key holds circlesKnown, so
        // this effect runs again once they are, and that read replaces the picture and becomes the next one
        const caughtUp = launcherSettledRef.current;
        const v = keptPictureView({ kept: vandaagKeptRef.current, live: blocks, caughtUp });
        if (v.source === 'live') vandaagKeptRef.current = null;
        setScreenViewBlocks(v.value);
        setScreenViewRefreshing(v.refreshing);
        // Best-effort: write the fresh blocks back so the next open is also instant, only a caught-up read.
        if (cacheKey && mayKeepPicture({ caughtUp })) screenBlocksCache.set(cacheKey, blocks).catch(() => { /* ignore */ });
      } catch (err) {
        console.warn('[screens] materialize failed:', err?.message ?? err);
        if (!alive) return;
        // Keep the cached payload visible on materialize failure rather
        // than blanking the screen; just stop the pip.  If there was no
        // cache to begin with, fall back to the empty array.
        setScreenViewRefreshing(false);
        if (!Array.isArray(cached)) setScreenViewBlocks([]);
      }
    })();
    return () => { alive = false; };
  }, [view, vandaagKey, bundle, eventLog, screenBlocksCache, screensBookLoaded]);   // eslint-disable-line react-hooks/exhaustive-deps

  // `resolveSkill`, not `callSkill`: the 2-arg RESOLVING waist. The targeted 3-arg one lives on
  // `bundle.callSkill`; giving them one name is the arity trap (it has now bitten three times).
  const resolveSkill = useMemo(
    // Pass a catalogue getter so the resolver skips origins that don't declare the op
    // (no probe-storm). Lazy → read at dispatch time. The launcher-level resolver uses
    // the RAW merged catalogue (`bundle.catalogue`); per-circle app scoping happens in
    // CircleDetail. (`catalogue` is CircleDetail-local — not in scope here.)
    () => (bundle?.callSkill ? makeResolvingCallSkill(bundle.callSkill, undefined, () => bundle?.catalogue) : null),
    [bundle],
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const sources = resolveSkill
        ? circleSourcesFromAgent({ callSkill: resolveSkill, helpCircleName: () => helpCircleSpec(t).name, unnamedCircleName: () => t('circle.launcher.unnamed'), policyStore })
        : {};
      const _l = await loadCircles(sources);
      setCircles(_l);
      setRemovedCircles(await loadRemovedCircles(sources));
      if (!circlesMarked.current) { circlesMarked.current = true; bootMark('launcher.circles', { n: _l.length }); }
      // G13 — feed the bundle's per-circle relay registration fresh ids (fire-and-forget, self-catching).
      bundle?.registerCirclePresence?.(_l.map((c) => c?.id).filter(Boolean));
      return _l.length;
    } catch {
      setCircles([]);
      return 0;
    } finally {
      setLoading(false);
      // the first read through the agent, kept or failed: the screen has what it will show, the start's line may land
      if (resolveSkill) startScreenReady();
    }
  }, [resolveSkill, bundle]);

  // Task #13 — the two first-run flags (help-circle provisioned · onboarding done), over AsyncStorage IO.
  // The SAME shared store the web shell uses; passed down to CircleDetail so onboarding persists identically.
  const onboardingFlags = useMemo(() => createOnboardingFlags(asyncStorageOnboardingIo(AsyncStorage)), []);
  // Live circle ids for the provisioner's existence check without re-arming the boot effect.
  const circlesRef = useRef(circles);
  circlesRef.current = circles;
  // Vandaag's head re-reads the circle list through this when a circle it does not know changes (headCircleWatch)
  const loadRef = useRef(load);
  loadRef.current = load;
  // Provision the default HELP circle (you + the Onderling-bot) ONCE, through the real mobile create path
  // (quickCreateCircle), mirroring web's maybeProvisionHelpCircle. Idempotent + first-run-guarded via the
  // shared provisionHelpCircle orchestrator; best-effort — a failure leaves the marker unset so it retries
  // next boot. Runs after the first circle load so the existence check sees the persisted circles.
  const provisionedRef = useRef(false);
  useEffect(() => {
    if (provisionedRef.current || loading || typeof bundle?.callSkill !== 'function') return;
    provisionedRef.current = true;
    (async () => {
      try {
        const spec = helpCircleSpec(t);
        const r = await provisionHelpCircle({
          isProvisioned: () => onboardingFlags.isHelpCircleProvisioned(),
          listCircleIds: () => (circlesRef.current || []).map((c) => c.id),
          // Real create path (raw callSkill → createGroupV2), the SAME the launcher's "+ new circle" uses.
          createHelpCircle: (s) => quickCreateCircle({ callSkill: bundle.callSkill, name: s.name, id: s.id }),
          // The help circle's roster is a product constant surfaced at render time (helpCircleRoster), so
          // there's no separate member-add op here — parity with the shared provisioner (web≡mobile).
          addBotMember: () => {},
          markProvisioned: () => onboardingFlags.markHelpCircleProvisioned(),
          spec,
          // The circle's name (spec.name) is now its own title ('Uitleg'/'Help'); the bot keeps its own
          // name ('Onderling', circle.onboarding.help_name) so the roster/1:1-header still reads 'Onderling'.
          bot: onderlingBotMember(t('circle.onboarding.help_name')),
        });
        if (r.provisioned) load();
      } catch (err) {
        console.warn('[launcher] help-circle provisioning failed', err?.message ?? err);
        provisionedRef.current = false;   // let the next boot retry
      }
    })();
  }, [loading, bundle, load, onboardingFlags]);

  // objective L · Phase 2 — the unified Contacten roster (PeerGraph bots/peers + pinboard ContactBook people),
  // via the SAME shared helpers ContactsScreen uses. Fed to CircleShareScreen for the out-of-circle recipient
  // picker. Loaded lazily when the share view opens (below); best-effort, never blocks the launcher.
  const [shareContacts, setShareContacts] = useState([]);
  const loadShareContacts = useCallback(async () => {
    try {
      const merged = await loadContactRoster({ peerGraph: bundle?.peerGraph ?? null, agent: bundle?.agent ?? null, callSkill: bundle?.callSkill ?? null, names: contactNames, feedbackCard: FEEDBACK_CARD });
      setShareContacts(merged);
      // Story 1.2 — hand the roster to the pod layer so a canonical REVOKE can re-derive an out-of-circle
      // grantee's sealing key and evict exactly that grantee (instead of rotating away from all of them).
      setCircleContactsSource(() => merged);
    } catch { setShareContacts([]); }
  }, [bundle]);

  useEffect(() => {
    if (view !== 'profile' || typeof bundle?.callSkill !== 'function') return undefined;
    let alive = true;
    bundle.callSkill('params', 'get-param', { key: DEVELOPER_PARAM_KEY })
      .then((r) => { if (alive) setDeveloperOn(r?.value === true); })
      .catch(() => { if (alive) setDeveloperOn(false); });
    return () => { alive = false; };
  }, [view, bundle]);

  // The first load WITH the agent bundle is the answer: pinboard's store is loaded inside the agent's boot, which the
  // bundle awaits — instrumented on a phone (2026-10-08): the store loaded, then the first load with the bundle listed
  // the circle at once. (A comment here used to say the store hydrated "a beat after" the bundle and retried boot on a
  // timer; it no longer does.) Before the bundle exists there is no answer yet, so nothing is settled.
  // A circle arriving from ELSEWHERE (`circlesRevision`, e.g. a join through an invite link) may still take a beat to
  // reach the store, so that path keeps a short, bounded retry while the list is empty.
  const bootLoadedRef = useRef(false);
  useEffect(() => {
    let cancelled = false;
    let tries = 0;
    const afterJoin = bootLoadedRef.current;   // a re-run after the first answer is a circle arriving from elsewhere
    const tick = async () => {
      const n = await load();
      if (cancelled) return;
      if (resolveSkill) { setLauncherSettled(true); bootLoadedRef.current = true; }
      if (afterJoin && n === 0 && resolveSkill && (tries += 1) < 5) {
        setTimeout(() => { if (!cancelled) tick(); }, 1200);
      }
    };
    tick();
    return () => { cancelled = true; };
  }, [load, resolveSkill, circlesRevision]);

  // the tiles' badge: how many decisions wait per circle, counted again when the circle list changes, one round at a time
  // (proposalCounts.js, web alike). It reads the list and the binding through refs: they are newer when the round starts.
  const refreshProposals = useMemo(() => createProposalCounts({
    circleIds: () => circlesRef.current.map((c) => c.id),
    countFor: async (cid) => (govPolicyRef.current ? (await openPolicyProposals(govPolicyRef.current, cid)).proposals.length : 0),
    onCounts: setProposalCounts,
  }), []);
  useEffect(() => { refreshProposals(); }, [refreshProposals, circles, govPolicy]);
  useEffect(() => refreshProposals.follow(eventLog), [refreshProposals, eventLog]);   // a proposal or vote that lands

  // the claim mirror ("Tasks → My things"): the agent writes a claimed task's copy into the person's own personal list
  // (claimMirror.js, shared, web alike); this screen hands only the circle's switch and its name
  const [onYourListRev, setOnYourListRev] = useState(0);   // a landed copy: "On your list" reads again
  useEffect(() => {
    if (typeof bundle?.agent?.useClaimMirror !== 'function') return;
    bundle.agent.useClaimMirror({
      getOverride:       (id) => overrideStore.get(id),
      resolveCircleName: async (id) => circles.find((c) => c.id === id)?.name ?? null,
      onChanged: () => setOnYourListRev((n) => n + 1),   // the copy landed: "On your list" reads again
    });
  }, [bundle, overrideStore, circles]);

  // "ON YOUR LIST": what the person claimed in the selected circle, read back from their own personal list
  // (`agent.onYourList`, shared, web alike). Read again when the circle, its items (a claim given back, done or removed)
  // or a landed copy change.
  const [myListTasks, setMyListTasks] = useState([]);
  useEffect(() => {
    if (!selected?.id || typeof bundle?.agent?.onYourList !== 'function') { setMyListTasks([]); return; }
    let alive = true;
    bundle.agent.onYourList(selected.id).then((items) => { if (alive) setMyListTasks(items); }, () => { if (alive) setMyListTasks([]); });
    return () => { alive = false; };
  }, [selected, bundle, items, onYourListRev]);

  // a tile's proposals badge leads to where a proposal is answered: the circle's settings
  const openProposals = useCallback((c) => { setSelected(c); setView('settings'); }, []);
  // the vote chip on Vandaag: straight to the circle's open votes, cast in one tap (Frits 2026-11-20; web: showGovernance)
  const openVotes = useCallback((c) => { setSelected(c); setView('governance'); }, []);
  useEffect(() => {
    const id = keptOpenRef.current;
    if (!id || !launcherSettled) return;
    const c = circles.find((x) => x?.id === id);
    keptOpenRef.current = null;
    if (c) openCircleRef.current?.(c);
  }, [launcherSettled, circles]);   // eslint-disable-line react-hooks/exhaustive-deps
  const openCircleRef = useRef(null);
  const openCircle = useCallback(async (c) => {
    setActiveCircle(c.id);
    // bump the seenAt marker so the unread badge clears on the next launcher render (sealed; an open before the marks
    // are loaded is remembered and applied to them, never written over them — ledger L1085)
    circleSeenMarks.open(c.id).catch(() => {});
    // …and mark what is in it read on every device of the person (web parity)
    readMarksRef.current?.markCircleFrom({ events: eventLog?.query ? eventLog.query({ excludeMuted: true }) : [], circleId: c.id, myRefs: myRefsRef.current }).catch(() => {});
    // no chat-route fallback anymore. Every tap-on-circle
    // opens the circle view (which will host the CONVERSATION tab in).
    setSelected(c);
    setView('detail');
    setItems([]);
    // OBJ-2 — pair this circle's members as no-pod household-sync peers (web parity). Both devices do
    // this on open → they become mutual sync peers, so writes fan out. Best-effort; never blocks open.
    feedHouseholdRoster({ agent: bundle?.agent, circleId: c.id }).catch(() => {});
    if (!resolveSkill) return;
    try {
      const got = await loadCircleItems({ callSkill: resolveSkill, circleId: c.id });
      setSelected((cur) => { if (cur && cur.id === c.id) setItems(got); return cur; });
    } catch { /* keep empty */ }
  }, [resolveSkill, bundle]);
  openCircleRef.current = openCircle;

  // THE HELP DOOR (Settings' Help, the intro's "more"): the Help circle, or the line that says it is not here (shared, web twin)
  const openHelpDoor = () => {
    const r = helpDoorTarget(circles);
    if (r.kind === 'circle') { const c = circles.find((x) => x.id === r.circleId); if (c) openCircle(c); return; }
    Alert.alert('', t(r.key));
  };
  const closeCircle = () => { setActiveCircle(null); setSelected(null); setItems([]); setView('list'); };
  // back from a circle goes where its head says (circleHead.js): the circle list, or Contacten for a contact's
  // conversation (the help bot's), web parity
  const leaveCircle = () => {
    if (circleViewHead(selected, t).back.to !== 'contacten') { closeCircle(); return; }
    setActiveCircle(null); setSelected(null); setItems([]); setContactThread(null); setView('contacten');
  };

  /**
   * A card shared in the room made a CONTACT: rung 4, the deliberate exchange (an answer opens no thread). The card
   * is in the book by now (the room binding took it through the one add): the contact is that book row, never the
   * room key the card came from, and the thread with it opens and says so. The ask-back bar lives in the thread screen
   * (ContactThreadScreen), which reads pendingReachFrom.
   */
  useEffect(() => {
    const sub = bundle?.nearbyRoom?.subscribeToReach;
    if (typeof sub !== 'function') return undefined;
    return sub((r) => {
      if (!r?.contactId) return;
      const face = r.name ?? bundle?.nearbyRoom?.presenceOf?.(r.from)?.label ?? r.contactId.slice(0, 8);
      // the contacts list's row (what the card said), and the thread opens WITH the line: a line pushed to the reply
      // inbox before the thread is mounted reaches nobody (web parity: showContactThread puts it into the thread)
      openContactThreadById(r.contactId, { name: face, handed: { contactId: r.contactId, name: face, peerAddr: r.address,
        seed: [{ id: `reach-${r.contactId}-${Date.now()}`, origin: 'bot', text: t('circle.nearbyScreen.reach_received', { name: face }) }] } }).catch(() => {});
    });
  }, [bundle, openContactThreadById]);

  // Nearby row actions (Nearby step E, host wiring).
  //
  // Only the two the app can actually carry out are offered — `supportedActions` in `NearbyScreenHost`
  // withholds `request-join`, which needs the ask/invite exchange (steps F + H). This handler is therefore
  // allowed to assume it can service what it receives; an id it does not know is logged rather than
  // silently swallowed, so a new shared action shows up as a gap instead of a dead button.
  const handleNearbyAction = useCallback(async (action, row) => {
    const peerId = row?.id ?? null;
    if (!peerId) return;

    if (action === 'open-shared-circle') {
      // The row says "member" because the ROSTER said so. Find a circle we actually share, and open it —
      // never invent one from the fact that we can see each other.
      const shared = circlesRef.current.find((c) =>
        Array.isArray(c?.members) && c.members.some((m) => (m?.pubKey ?? m?.id ?? m) === peerId));
      if (shared) { await openCircle(shared); return; }
      // The roster said member and no circle matched: a stale row, not a reason to open something else.
      console.warn('[nearby] open-shared-circle: no shared circle found for', peerId.slice(0, 12));
      return;
    }

    if (action === 'invite-to-circle') {
      // Invites are per-circle, so this needs a circle chosen first. Sending the user to the list to pick
      // one is honest; guessing which circle they meant is not.
      setView('list');
      return;
    }

    console.warn('[nearby] unhandled action:', action);
  }, [openCircle]);


  // β.5 — context-menu handlers (long-press a tile to open).  Pin / Mute
  // are local toggles; Settings reuses the existing per-circle Settings
  // sub-screen; Leave fires /leave-group (via pinboard.leaveGroup) after a
  // native Alert confirmation.
  const onPinCircle = useCallback(async (cid) => {
    try { setPinnedMap(await pinStore.toggle(cid)); }
    catch { /* tolerate */ }
  }, [pinStore]);

  const onMuteCircle = useCallback(async (cid) => {
    try {
      const cur = await overrideStore.get(cid);
      await overrideStore.update(cid, { chatOff: !cur.chatOff });
    } catch { /* tolerate */ }
    refreshMutedMap();
  }, [overrideStore, refreshMutedMap]);

  const onLeaveCircle = useCallback((cid, circle, onLeft = null) => {
    const name = circle?.name ?? cid;
    Alert.alert(
      t('circle.tile.menu.leave'),
      t('circle.tile.menu.leave_confirm', { name }),
      [
        { text: t('circle.confirm.cancel'), style: 'cancel' },
        {
          text: t('circle.tile.menu.leave'),
          style: 'destructive',
          onPress: async () => {
            // B4 — the SAME shared leave web uses: the substrate leave, then unbind every member's
            // per-circle address and drop this circle's authorize snapshot. Mobile also had no
            // address de-registration at all, which web has had since J-R4.
            if (typeof bundle?.callSkill === 'function') {
              try {
                const left = await leaveCircleLocally({
                  agent: bundle.agent, callSkill: bundle.callSkill,
                  circleId: cid,
                  unregister: () => unregisterCircleAddressesOnRelays({
                    relays: bundle.agent?.relays?.list?.() ?? [], relaysOf: (id) => bundle.agent?.relaysFor?.(id) ?? null, circleIds: [cid],
                    circleAddressFor: (id) => bundle.agent?.circleAddressFor?.(id) ?? null,
                  }),
                });
                if (left?.forwarded) leavingCircles.current.set(cid, { held: left.held === true });
              } catch (err) {
                console.warn('[circleLauncher] leaveGroup failed:', err?.message ?? err);
              }
            }
            // Reload circles + drop any pin entry.
            try {
              const cur = await pinStore.get();
              if (cur[cid]) setPinnedMap(await pinStore.toggle(cid));
            } catch { /* tolerate */ }
            load();
            onLeft?.();   // a caller inside the circle (the admin panel) goes back to the list
          },
        },
      ],
    );
  }, [bundle, pinStore, load]);

  // β.5 — long-press on a tile opens the modal menu.
  const openTileMenu = useCallback((circle) => {
    setMenuCircle(circle);
  }, []);
  const closeTileMenu = useCallback(() => setMenuCircle(null), []);

  // Android back-gesture / hardware back button — pop the current sub-view
  // instead of exiting the app.  Mirrors each screen's existing onBack
  // semantics (the in-screen back button still works the same way).
  // Returning `true` consumes the event; `false` lets the system handle
  // it (exits the app — only when we're at the launcher root + nothing
  // inline to cancel).
  useEffect(() => {
    const handler = () => {
      // the open "+" folds back first, and nothing else happens (the web's Escape)
      if (plusDialOpen) { setPlusDialOpen(false); return true; }
      // β.5 — tile context menu open → close it.  Highest priority since
      // any subsequent state-based pop would feel wrong while the modal
      // is on top.
      if (menuCircle) { setMenuCircle(null); return true; }
      // Inline cancel: creating-circle input row.
      if (creating) { setCreating(false); return true; }   // back closes the create wizard
      // Vandaag: a block opened whole → back to the page
      if (view === 'screens' && expandedBlockId) { setExpandedBlockId(null); return true; }
      // Sub-views under a selected circle → back to detail.
      if (selected && (
        view === 'settings' || view === 'viewas'
        || view === 'advisor' || view === 'skills' || view === 'folio'
        || view === 'rules' || view === 'lists'
      )) { setView('detail'); return true; }
      // Rules consent preview → back to rules editor.
      if (selected && view === 'rulesconsent') { setView('rules'); return true; }
      if (view === 'blocked') { setView('contacten'); return true; }
      if (view === 'logReport') { setView('settingsHome'); return true; }   // its door sits on the settings home, beside feedback
      if (view === 'shareContact') { onTab(lastTabRef.current); return true; }
      // shared-with-me opens from Vandaag's chip; availability from Vandaag's block (blocked from Contacten, above)
      if (view === 'sharedWithMe') { onTab(lastTabRef.current); return true; }
      if (view === 'availability') { onTab('screens'); return true; }
      if (view === 'points') { setSettingsGroupId('connection'); setView('settingsGroup'); return true; }
      // the person's settings behind the gear: a group → the home → Mij; the circle chooser → the home
      if (view === 'settingsGroup' || view === 'settingsCircles') { setView('settingsHome'); return true; }
      if (view === 'settingsHome') { onTab(settingsBackFor(settingsFromRef.current, basisManifest).tab); return true; }
      if (view === 'advanced') { setView('settingsHome'); return true; }
      // S3 — admin panel is a sub-view of the circle detail.
      if (selected && view === 'admin') { setView('detail'); return true; }
      if (selected && view === 'governance') { setView('detail'); return true; }
      // Top-level tab screens → back to launcher list.
      if (view === 'nearby' || view === 'mythings') {
        setView('list'); return true;
      }
      // Circle detail → back where its head says (the launcher list, or Contacten for a contact's conversation).
      if (selected) { leaveCircle(); return true; }
      // no onBack fallback (no chat shell to fall back to);
      // at the launcher root, let the system handle (exit).
      return false;
    };
    const sub = BackHandler.addEventListener('hardwareBackPress', handler);
    return () => sub.remove();
  }, [view, selected, creating, menuCircle, expandedBlockId, plusDialOpen]);

  // Bottom tab bar (Screens / Circles / Mij).  α.3 — Screens is the
  // new primary; Stroom is retired (now lives as the seeded "Stream"
  // screen on the Screens tab).
  // the tab showing (a screen opened from the persona panel, the "+" or the settings button returns to it)
  const lastTabRef = useRef('screens');
  const onTab = (id) => {
    if (!isAlphaTab(id, { hasMesh: HAS_MESH })) id = 'circles';   // a hidden surface lands on the circles list (alphaSurface.js)
    // a filter is a moment's tool, not a setting: a tab tap clears the Circles one (web parity: carryFilter keeps it only
    // while the same list repaints). Contacts' own filter goes with its screen, which unmounts when its tab is left.
    setNameQuery('');
    if (id === 'screens') setView('screens');
    else if (id === 'circles') { setActiveCircle(null); setSelected(null); setView('list'); }
    else if (id === 'nearby') { setActiveCircle(null); setSelected(null); setView('nearby'); }
    else if (id === 'contacten') { setContactThread(null); setView('contacten'); }
    lastTabRef.current = id;
    // the last tab used on this device, for the start-screen setting's "last used" (a convenience, not a setting)
    AsyncStorage.setItem(LAST_TAB_STORAGE_KEY, id).catch(() => {});
  };
  // WHERE THE APP OPENS — the person's setting on this device (startScreen.js): Vandaag by default, the circles list,
  // or the tab last used. Once, when the agent is there; a person who already moved somewhere keeps their place.
  // "Moved" is read when the start is applied, after the await, never from this effect's own render: a tap during the
  // cold start (even on Circles, the tab already showing), an opened circle or "Make a circle" all count. The start
  // screen used to take over anyway (the emulator walk of 2026-11-13).
  const startedRef = useRef(false);
  const personMovedRef = useRef(false);   // set by a tab-bar tap; the start's own onTab does not set it
  const onTabTap = (id) => { personMovedRef.current = true; onTab(id); };
  const placeRef = useRef(null);
  placeRef.current = { view, selected, creating };
  useEffect(() => {
    if (startedRef.current || !bundle?.agent) return;
    startedRef.current = true;
    (async () => {
      let lastTab = null;
      try { lastTab = await AsyncStorage.getItem(LAST_TAB_STORAGE_KEY); } catch { /* none */ }
      if (!startScreenStillApplies({ tapped: personMovedRef.current, ...placeRef.current, first: FIRST_VIEW })) return;
      onTab(startTabFor(bundle.agent.getParamValue?.('home.startScreen'), lastTab));
    })();
  }, [bundle]);   // eslint-disable-line react-hooks/exhaustive-deps

  // OBJ-2 — scanned a circle invite QR → hand it to the shared join wizard.
  const onJoinScan = useCallback((res) => {
    setJoinScanOpen(false);
    if (!(res && res.kind === 'invite' && res.payload)) return;
    // A scanned code is either a bare invite URI (payload is the string) or the app's own deep link,
    // which the classifier has already read into `{inviteUri, relayUrl}` (2026-09-08).
    const parsed = typeof res.payload === 'string' ? { inviteUri: res.payload, relayUrl: null, relayCode: null } : res.payload;
    if (parsed.relayUrl) {
      // BESIDE, not INSTEAD: scanning someone's invite must not move this device off its own relay.
      // Recorded first so it survives a restart even if the socket does not open now.
      (async () => {
        try {
          const io = phoneConnectionPointsIo(AsyncStorage);
          createConnectionPoints({ initial: await io.load(), save: (v) => { io.save(v); } }).addManually(parsed.relayUrl);
        } catch { /* the list is a convenience; never block a join on it */ }
        // the relay's tester code, when the link brought one: kept for that relay before it is dialled
        await keepRelayCode(bundle?.callSkill, parsed);
        try { await bundle?.agent?.addRelay?.(parsed.relayUrl, { awaitReady: true }); } catch { /* best-effort */ }
      })();
    }
    setJoinArgs({ invite: parsed.inviteUri });
  }, [bundle]);
  // A declared op from a scan: what the code did not say is asked in the shared form (`opFormOrRun`), or it runs.
  const sayScanResult = (reply) => { const w = scanOpResultWords(reply); Alert.alert(t('circle.profile.scan'), t(w.key, w.params)); };
  const runOpFromScan = async (target, needs) => {
    const call = (app, op, args) => bundle?.callSkill?.(app, op, args);
    const next = await opFormOrRun(target, needs, makePickerFetcher(call, target.app, t));
    if (next.error) { sayScanResult({ ok: false, outcome: next.error }); return; }
    if (next.run) { sayScanResult(await Promise.resolve(call(next.run.app, next.run.opId, next.run.args)).catch((e) => ({ ok: false, error: e?.message ?? String(e) }))); return; }
    setScanForm({ target, form: next.form, choices: next.choices });
  };
  // THE PER-ID PAINTER MAP — the one shell-side piece of the scan route: the route table names a DECLARED target
  // (`SCAN_TARGETS`), this map names who paints it here today. Every declared id has an entry.
  const SCAN_PAINTERS = {
    'add-contact':     (needs) => { contactLens.addWithSheet(needs.payload).catch(() => {}); },
    joinGroup:         (needs, res) => onJoinScan({ kind: 'invite', payload: res.payload }),
    'enroll-device':   (needs) => setScanTask({ id: 'enroll-device', needs }),
    'claim-companion': (needs) => setScanTask({ id: 'claim-companion', needs }),
    // the code names the address; the circle is the person's pick (none asked with one circle)
    pairCirclePeer:    (needs) => runOpFromScan({ app: 'household', id: 'pairCirclePeer' }, needs),
    // a screen's connect code: Apparaten opens with the offer in 'connect a screen' (the code pick follows there)
    screenPairing:     (needs) => { setScannedScreenOffer(needs.offer); setSettingsGroupId(settingsGroupForAction({ kind: 'connect-screen' })); setView('settingsGroup'); },
    // a bot: asked first (its host or address named), nothing fetched before the yes; then the shared add (web twin)
    addBot:            (needs) => {
      const q = botAddConfirm(needs.input);
      Alert.alert('', t(q.key, q.params), [
        { text: t('circle.confirm.cancel'), style: 'cancel' },
        { text: t('circle.contacts.add_sheet.add'), onPress: () => {
          addBotToGraph({ input: needs.input, peerGraph: bundle?.peerGraph, coreAgent: bundle?.coreAgent, discover: bundle?.discoverA2A })
            .catch(() => Alert.alert('', t('circle.contacts.add_failed')));
        } },
      ]);
    },
  };
  const onScan = (res) => {
    setJoinScanOpen(false);
    const target = SCAN_TARGETS[res?.kind];
    const paint = target ? SCAN_PAINTERS[target.id] : undefined;
    if (!target || paint === undefined) { Alert.alert(t('circle.profile.scan'), t('scan_qr.scan_unknown')); return; }
    paint(target.needs(res.payload), res);
  };
  // The Me actions (declared in the manifest): share opens the existing view; scan runs the `scanQr` op, whose seam is
  // the one scanner above — one door with `/scan-qr`.
  const onMeAction = (id) => {
    if (id === 'share-contact') { setView('shareContact'); return; }
    if (id === 'scan') {
      // ONE door: the op opens the scanner through its seam. If it refuses, say so — opening the scanner anyway would be
      // a second door to the same act.
      Promise.resolve(bundle?.callSkill?.('basis', 'scanQr', {}))
        .then((r) => { if (r?.ok === false || r?.error) Alert.alert(t('circle.profile.scan'), String(r?.error?.message ?? r?.error ?? '')); })
        .catch((err) => Alert.alert(t('circle.profile.scan'), String(err?.message ?? err)));
    }
  };

  // THE "+", docked in the bar (manifest `plus`, shared plusDial.js): which button sits where, and what a press does, are
  // the shared model's; this shell keeps whether it is open and runs the target a press hands back (web twin: circleApp
  // paintTabBar / onPlusPress / runPlusTarget). The person's middle-spot choice is the `plus.middle` device setting.
  const plusDial = plusDialFor(basisManifest, { middle: bundle?.agent?.getParamValue?.(PLUS_MIDDLE_KEY), renderer: renderMobile });
  const runPlusTarget = (button) => {
    const target = button?.target;
    if (target?.kind === 'op') {
      Promise.resolve(bundle?.callSkill?.('basis', target.opId, {}))
        .then((r) => { if (r?.ok === false || r?.error) Alert.alert(t(button.labelKey), String(r?.error?.message ?? r?.error ?? '')); })
        .catch((err) => Alert.alert(t(button.labelKey), String(err?.message ?? err)));
      return;
    }
    const views = { plusThread: () => { setPlusEdit(null); setPlusOpen(true); }, shareContact: () => setView('shareContact') };
    views[target?.to]?.();
  };
  const onPlusPress = (pressed) => {
    const r = plusPress(plusDialOpen, plusDial, pressed);
    setPlusDialOpen(r.open);
    if (r.run) runPlusTarget(r.run);
  };
  const plusBar = { dial: plusDial, open: plusDialOpen, onPress: onPlusPress };
  // A "+ Add" window row's declared target (manifest `addWindows`): an op through the waist, or the view this shell
  // paints for its nav name — the same views the Today card's doors and the "+" open (web twin: circleApp runAddRow).
  const runAddRow = (row) => {
    const target = row?.target;
    if (target?.kind === 'op') { Promise.resolve(bundle?.callSkill?.('basis', target.opId, {})).catch(() => null); return; }
    const views = { createCircle: () => setCreating(true), joinCircle: () => setJoinScanOpen(true), shareContact: () => setView('shareContact') };
    views[target?.to]?.();
  };
  const circlesAdd = addWindowFor(basisManifest, 'circles');

  // THE FIRST OPEN's door, once the app is up: the one scanner (the scanQr op, as Me's Scan) or the introduction's cards
  // over Today (marked seen as "Lees meer" does); "just continue" asks for nothing (web twin: showFirstOpen)
  useEffect(() => {
    if (!firstOpenDoor || !bundle?.callSkill) return;
    const then = firstOpenThen(firstOpenDoor);
    onFirstOpenDoorDone?.();
    if (then === 'scan') onMeAction('scan');
    else if (then === 'intro') { setView('screens'); onboardingFlags.markIntroSeen().then(() => setIntroOpen(true)); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstOpenDoor, bundle]);
  // a screen outside the launcher sent the person to the connection points (the restore finish, no point on this device)
  useEffect(() => { if (openPointsRequest > 0) setView('points'); }, [openPointsRequest]);

  // OBJ-2 — show THIS circle's membership QR (admin-gated by the substrate). Carries the same fields a
  // web-built invite does (invariant 2): the freedom template (join-time consent), the pod disclosure +
  // its url (J-NP3, rule 1), the admin's NKN address (B2) and the RELAY endpoint (the invite-carries-
  // endpoint decision — a pasted invite has no deep-link context to learn the relay from). Every read is
  // best-effort: a failure omits the field, never blocks the invite. (`offeringsMatching` stays a listed
  // web-only exception — the board-8 admin draft lives in web localStorage.)

  const openCircleInvite = useCallback(async (circleId, { forFunction = false } = {}) => {
    await askRelayIfNone();   // an invite without a relay gives the person joining none either
    let r;
    try {
      let pol = {};
      try { pol = (await policyStore.get(circleId)) ?? {}; } catch { pol = {}; }
      let storage = null;
      try { storage = await loadCircleStoragePod({ callSkill: bundle?.callSkill, circleId }); } catch { storage = null; }
      const podBacked = circleKeepsSharedPod(storage);
      // The relay THIS circle rides per the points mapping, else the device's live relay (web parity).
      // A point added by hand counts (shared `inviteRelayUrl`): the stored setting alone said "no connection point".
      let relayUrl = null;
      try {
        const known = await readKnownRelay();
        const store = createConnectionPoints({ initial: await phoneConnectionPointsIo(AsyncStorage).load(), save: () => {} });
        relayUrl = inviteRelayUrl({ circleId, pointsFor: (id) => store.pointsFor(id), ...known });
      } catch { relayUrl = null; }
      r = await buildCircleInviteUri({
        callSkill: bundle?.callSkill, circleId,
        // the circle's OWN self as the admin to redeem with (a persona's circle: the persona) — never the default there
        adminPeerAddr: bundle?.agent?.circleSelf?.(circleId)?.webid ?? bundle?.agent?.householdSelfAddr ?? null,
        // the admin persona's NKN address is the agent's answer, under the publication lock; no shell computes it
        inviteNkn: bundle?.agent?.inviteNkn,
        capabilities: pol.capabilities, apps: pol.apps,
        podBacked, podUrl: podBacked ? (storage?.groupPodUri ?? null) : null,
        relayUrl,
        ...(forFunction ? { forFunction: true } : {}),
      });
    } catch { r = { error: 'failed' }; }
    setInviteFor({ circleId, ...(forFunction ? { forFunction: true } : {}), ...(r || {}) });
    // who is in the circle as the invite opens, so a later membership change can name who came in
    readInviteUsage({ callSkill: bundle?.callSkill, circleId }).then(({ members }) => {
      setInviteFor((cur) => (cur && cur.circleId === circleId ? { ...cur, before: memberIdsOf(members) } : cur));
    }).catch(() => {});
  }, [bundle, policyStore, askRelayIfNone]);
  // THE OPEN INVITE KEEPS UP: the membership lane's signal reloads `circles` (onCirclesChanged); an open invite then
  // re-reads its count and names each newcomer — the walk's invite said "0 of 6" while someone joined (web ≡ mobile)
  useEffect(() => {
    const cid = inviteFor?.circleId;
    if (!cid || !inviteFor?.before) return;
    readInviteUsage({ callSkill: bundle?.callSkill, circleId: cid }).then(({ used, max, members }) => {
      setInviteFor((cur) => (cur && cur.circleId === cid ? {
        ...cur,
        ...(typeof used === 'number' ? { redemptionsUsed: used } : {}),
        ...(typeof max === 'number' ? { maxRedemptions: max } : {}),
        joined: joinedSince(cur.before, members, t),
      } : cur));
    }).catch(() => {});
  }, [circles]);   // eslint-disable-line react-hooks/exhaustive-deps — the signal is `circles`; the invite is read inside

  // ONE mount for everything a scan or the Join button opens, painted beside whichever view is up (the Mij view returns
  // early, so a modal living in one branch's return never shows in another). The scanner is the `scanQr` op's seam
  // (`openQrScanner` above); its result goes through the route table (`scanRoute.js`) to the painter for the declared
  // target (`SCAN_PAINTERS`).
  const scanOverlays = (
    <>
      <QrScannerModal visible={joinScanOpen} onClose={() => setJoinScanOpen(false)} onResult={onScan} t={t} />
      <Modal visible={keyPhrase !== null} animationType="slide" onRequestClose={() => setKeyPhrase(null)}>
        <MnemonicCreateScreen
          mnemonic={keyPhrase ?? ''}
          noLockLine={keyNoLock ? t(keyNoLock) : null}
          onTypeBack={() => { setKeyPhrase(null); setKeyTypeBack(true); }}
          onLater={() => { onboardingFlags.snoozeKey(keySnoozeUntil()).then(() => { setKeyPhrase(null); refreshScreensBook(); }); }}
        />
      </Modal>
      <OwnerPhraseTypeBack visible={keyTypeBack} mode="confirm" callSkill={bundle?.callSkill}
        onConfirmed={() => { onboardingFlags.markKeySaved().then(() => refreshScreensBook()); }}
        onClose={() => setKeyTypeBack(false)} />
      {scanForm ? (
        <OpPageModal visible appOrigin={scanForm.target.app} op={{ id: scanForm.form.opId }} spec={scanForm.form} choices={scanForm.choices}
          // a refusal stays in the form, in the shared words; done closes it and says so
          callSkill={async (app, opId, args) => { const r = await bundle?.callSkill?.(app, opId, args); if (r?.ok !== false) return r; const w = scanOpResultWords(r); return { ok: false, error: t(w.key, w.params) }; }}
          onClose={() => setScanForm(null)} onDispatched={(r) => { setScanForm(null); sayScanResult(r); }} />
      ) : null}
      {contactLens.sheet}
      <EnrollDeviceModal visible={scanTask?.id === 'enroll-device'} callSkill={bundle?.callSkill} needs={scanTask?.needs ?? null}
        onClose={() => setScanTask(null)} />
      <CeremonyFlowModal visible={scanTask?.id === 'replace-device'} flowId="replace-device" keyPrefix="replace" callSkill={bundle?.callSkill}
        onClose={() => { forgetCircleSealStrategies(); setScanTask(null); repaintAfterOwnAct(); }} onOpenPoints={() => setView('points')} />
      <CeremonyFlowModal visible={scanTask?.id === 'claim-companion'} flowId="claim-companion" keyPrefix="companionClaim" inputName="claim"
        placeholderKey="circle.companionClaim.placeholder" callSkill={bundle?.callSkill} needs={scanTask?.needs ?? null}
        onClose={() => setScanTask(null)} />
      {/* Mount only once we have the invite — the wizard decodes it in its useState initializer (runs
          once on mount), so an always-mounted modal would cache a "no invite" error. */}
      {joinArgs ? (
        <JoinGroupWizardModal
          visible
          // the seams every join needs (the redeem, the circle's address and link proof, the endpoint dial), one set
          // for both hosts of this wizard (agentBundle `joinWizardSeams`)
          {...(bundle?.joinWizardSeams ?? {})}
          args={joinArgs}
          callSkill={bundle?.callSkill}
          t={t}
          // The join sheet is the first surface a new person meets; it was hardcoded light and arrived
          // as a white sheet in a dark app (S3, 2026-07-30). The theme lives here, in the shell.
          theme={theme}
          circles={circles}
          // Post-join reachability (G13) — the same seam the chat-shell host passes, so a join is
          // equally complete from either surface. This screen already bound the roster keys in
          // `onDispatched`; what it never did was RE-REGISTER this device's per-circle address, so the
          // circle just joined was missing from the relay until the next circles load.
          onJoined={bundle?.onCircleJoined}
          onClose={() => setJoinArgs(null)}
          onDispatched={(r) => {
            setJoinArgs(null);
            const gid = r?.groupId ?? r?.joinedGroupId ?? null;
            if (gid) feedHouseholdRoster({ agent: bundle?.agent, circleId: gid }).catch(() => {});
            // (The joined circle's connection point is recorded by the bundle's `onCircleJoined`, before presence
            // and the pull — web parity by construction.)
            load();
          }}
        />
      ) : null}
    </>
  );

  // the invite QR for a circle (admin shows it; another device scans): ONE element, painted beside every view (the
  // final return). It lived in the list and the open circle only, so an invite opened anywhere else painted nothing.
  const inviteModal = (
        <Modal visible={!!inviteFor} transparent animationType="fade" onRequestClose={() => setInviteFor(null)}>
          <Pressable style={styles.inviteBackdrop} onPress={() => setInviteFor(null)}>
            <Pressable style={styles.inviteCard} onPress={() => {}}>
              <Text style={styles.inviteTitle}>{t('circle.invite.title')}</Text>
              {inviteFor?.uri ? (
                <>
                  <QrWithNote value={inviteFor.uri} size={200} />
                  {/* the link itself under the code, selectable, as web shows it: for someone who cannot scan */}
                  <Text style={styles.inviteLink} selectable numberOfLines={3} testID="invite-link">{inviteFor.uri}</Text>
                  <Text style={styles.inviteHint} testID={inviteFor.forFunction ? 'invite-bot-hint' : 'invite-hint'}>{t(inviteFor.forFunction ? 'circle.invite.for_bot_hint' : 'circle.invite.hint')}</Text>
                  {/* made with no connection point: this persona's NKN stays on until the invite ends (web twin: invite-nkn-kept-on) */}
                  {inviteFor.nknKeptOn ? (
                    <Text style={styles.inviteHint} testID="invite-nkn-kept-on">{t('circle.invite.nkn_kept_on')}</Text>
                  ) : null}
                  {/* B5 — web ≡ mobile: the same "n of m places used" line, from the same key. */}
                  {typeof inviteFor.maxRedemptions === 'number' && typeof inviteFor.redemptionsUsed === 'number' ? (
                    <Text style={styles.inviteHint}>
                      {t('circle.invite.uses_left', { used: inviteFor.redemptionsUsed, max: inviteFor.maxRedemptions })}
                    </Text>
                  ) : null}
                  {(inviteFor.joined ?? []).length ? (
                    <Text style={styles.inviteHint} testID="invite-joined">{inviteFor.joined.join(' ')}</Text>
                  ) : null}
                  {/* The door into the Nearby room (PLAN-nearby §5): the same invite, announced to whoever is
                      listed nearby for 15 minutes. Only an admin reaches this branch (a uri exists). */}
                  <Pressable
                    accessibilityRole="button"
                    testID="invite-announce-nearby"
                    onPress={async () => {
                      const res = await bundle?.nearbyRoom?.announceInvite?.({
                        uri: inviteFor.uri, circleId: inviteFor.circleId, expiresAt: inviteFor.expiresAt ?? null,
                        circleName: circles.find((c) => c.id === inviteFor.circleId)?.name ?? '',
                      }) ?? { ok: false, reason: 'nobody-nearby' };
                      setInviteFor((cur) => (cur ? { ...cur, announced: res } : cur));
                    }}
                  >
                    <Text style={styles.inviteHint}>{t('circle.invite.announce_nearby')}</Text>
                  </Pressable>
                  {inviteFor.announced ? (
                    <Text style={styles.inviteHint} testID="invite-announce-result">
                      {announceInviteText(inviteFor.announced, t)}
                    </Text>
                  ) : null}
                  {announceReachNote(inviteFor, t) ? (
                    <Text style={styles.inviteHint} testID="invite-announce-needs-point">{announceReachNote(inviteFor, t)}</Text>
                  ) : null}
                  {/* for someone who is not in the room: the invite through the phone's share sheet (web: share sheet or copy) */}
                  <Btn variant="primary" testID="invite-send-link" label={t('circle.invite.send_link')}
                    onPress={() => { Share.share({ message: inviteFor.uri }).catch(() => {}); }} />
                  {/* A bot's own invite: single-use; the admin's signed join then says the bot is one (web parity). */}
                  {!inviteFor.forFunction ? (
                    <Btn testID="invite-for-bot" label={t('circle.invite.for_bot')}
                      onPress={() => { const cid = inviteFor.circleId; setInviteFor(null); openCircleInvite(cid, { forFunction: true }); }} />
                  ) : null}
                </>
              ) : inviteFor?.pending ? (
                <Text style={styles.inviteHint} testID="invite-pending">{t('circle.invite.making')}</Text>
              ) : (
                <Text style={styles.inviteHint}>{inviteFor?.error === 'admin-only' ? t('circle.invite.admin_only') : t('circle.invite.no_code')}</Text>
              )}
              {/* the way out — the backdrop closes it too, but nobody should have to know that */}
              <Btn variant="ghost" testID="invite-close" label={t('common.close')} onPress={() => setInviteFor(null)} />
            </Pressable>
          </Pressable>
        </Modal>
  );
  const page = (() => {
  // who this device is in a circle the "+" reads (a persona's circle: the persona), for the role the roster gives it there
  const plusSelfIn = (cid) => { try { return bundle?.agent?.circleSelf?.(cid ?? null)?.webid ?? null; } catch { return null; } };
  // the pins as they can be painted now (a bookmark only while its circle is the person's and shows the op there)
  useEffect(() => {
    if (!plusOpen) return;
    let alive = true;
    (async () => {
      const pins = pinsOf(screensBook ?? {});
      const manifests = buildManifestsByOrigin();
      const sources = [...new Set(Object.values(manifests))].map((manifest) => ({ manifest }));
      const ids = [...new Set(pins.filter((p) => p.kind === 'bookmark').map((p) => p.circleId))];
      const avs = Object.fromEntries(await Promise.all(ids.map(async (cid) => [cid, await circleAvailabilityFor(cid, { isAdmin: await viewerAdminState(cid, { callSkill: bundle?.callSkill, self: plusSelfIn(cid) }), policyStore, overrideStore, sources, catalogue: bundle?.catalogue ?? null, manifestsByOrigin: manifests }).catch(() => null)])));
      const entries = attachEntriesFor({ manifestsByOrigin: manifests });
      const mine = (circles ?? []).filter((c) => c?.id && !isPairCircleId(c.id));
      const view = paintablePins(pins, { circles: mine, availabilityOf: (cid) => avs[cid] ?? null, ownActIds: PLUS_ACTS.map((x) => x.id) }).map((p) => {
        if (p.kind === 'own') { const a = PLUS_ACTS.find((x) => x.id === p.actId); return { ...p, key: pinKey(p), label: a ? plusLabel(t, a) : p.actId }; }
        const e = entries.find((x) => x.appOrigin === p.appOrigin && x.opId === p.opId);
        return { ...p, key: pinKey(p), label: t('circle.vandaag.pin_bookmark', { name: p.name || t('circle.screens.untitled'), op: t(e?.label ?? p.opId) }) };
      });
      if (alive) setPinnedView(view);
    })().catch(() => {});
    return () => { alive = false; };
  }, [plusOpen, screensBook, circles, policyStore, overrideStore, bundle?.catalogue]);

  // a circle's act the "+" line read: as the person, through the waist with the circle named, so the circle's own doors
  // and governance decide (the "+" has no authority the circle's composer lacks); answers what it did, or why not
  // `door`: the door the line came through when the "+" ran it at once (`phrase`); none for a pick on the card (a tap)
  // a line passed on from the "+" goes out by the sends the two composers use (web twin: circleApp `passLineBy`)
  const plusContacts = useCallback(() => loadContactRoster({ peerGraph: bundle?.peerGraph ?? null, agent: bundle?.agent ?? null, callSkill: bundle?.callSkill ?? null, names: contactNames, feedbackCard: FEEDBACK_CARD }), [bundle, contactNames]);
  useEffect(() => {
    bundle?.agent?.passLineBy?.({
      circle: async (circleId, text) => {
        sendCircleLine({ eventLog, rawCallSkill: bundle?.callSkill, deliveryStateMap: deliveryStateMap ?? createAppDeliveryMap(), circleId, text,
          signStatement: (cid, mid) => bundle?.agent?.chatRail?.signEntry?.(cid, mid) ?? null });
        return { ok: true, name: (circles ?? []).find((c) => c?.id === circleId)?.name ?? '' };
      },
      contact: async (contactId, text) => sendContactLine({ channel: bundle?.contactChannel, rows: await plusContacts(), contactId, text, deliveryMap: deliveryStateMap }),
    });
  }, [bundle, eventLog, deliveryStateMap, circles, plusContacts]);
  const plusRunInCircle = async (command, circleId, asSelf = null, door = undefined) => {
    const op = plusCircleOp(command, circleId);
    if (!op) return { error: t('circle.vandaag.plus_line_unread') };
    // an own list's op runs as the ticked self (`plusAsSelf`); a circle's as the person
    const r = await Promise.resolve(op.own ? plusAsSelf(asSelf, door)(op.app, op.opId, op.args) : (door ? bundle?.callSkill?.(op.app, op.opId, op.args, { door }) : bundle?.callSkill?.(op.app, op.opId, op.args))).catch((e) => ({ ok: false, error: e?.message ?? String(e) }));
    if (r?.ok === false || r?.error) return { error: t('circle.vandaag.plus_failed', { error: r.error ?? '' }) };
    refreshScreensBook();
    return { done: plusDoneLine(r, { opId: op.opId, args: op.args, t }) };
  };
  // a call AS the self ticked in the "+" (the waist's actAs): it rides that self's own lane; the default needs no saying.
  // Through the wrapped waist for every self (a persona's act paints the strip and names its door as the general self's
  // does); `door`: the door the "+" read it through (its own record, ownActions.js) — web twin: circleApp `callAs`
  const plusAsSelf = (asSelf, door = undefined) => {
    const actAs = asSelf && asSelf !== 'default' ? (heldSelves.find((p) => p.id === asSelf)?.webid ?? null) : null;
    const ctx = actAs || door ? { ...(actAs ? { actAs } : {}), ...(door ? { door } : {}) } : undefined;
    return (app, opId, args) => (ctx ? bundle?.callSkill?.(app, opId, args, ctx) : bundle?.callSkill?.(app, opId, args));
  };
  // the person's OWN lists, of the ticked self (read as that self, so another self's are never read) — web twin: ownLists
  const plusOwnListsOf = (asSelf) => plusOwnLists(plusAsSelf(asSelf));

  // the "+" is the person's KEPT assistant thread: its turns are the bot's own turn entries on this device's log (the
  // chat retention class, never carried), one thread per person — web twin: circleApp.js `plusThreadNow`
  const plusSelf = bundle?.agent?.identity?.chat?.pubKey ?? null;
  const plusThread = useMemo(() => (eventLog?.append ? createPlusThread({ threads: bundle?.agent?.plusThreads?.() ?? createBotThreads({ eventLog, store: memoryThreadStore() }), threadId: plusThreadId(plusSelf) }) : null), [eventLog, plusSelf, bundle?.agent]);   // the agent's threads: a held card obeys their memory (web twin)
  // a turn kept or forgotten paints the sheet again (it asks the door for the conversation on render)
  const [plusTurnsTick, setPlusTurnsTick] = useState(0);
  // the conversation the sheet shows is the self's it is written as: asked of the door by the sheet (`turns(asSelf)`)
  // the circles the "+" line is read against (what each offers, its lists): the read uses them, and so does the pool of
  // suggestions, read when the sheet opens — a suggestion is a line the "+" reads here (web twin: circleApp.js plusCircles)
  const plusCircles = async () => {
    const manifests = buildManifestsByOrigin();
    const sources = [...new Set(Object.values(manifests))].map((manifest) => ({ manifest }));
    return Promise.all((circles ?? []).filter((c) => c?.id && !isPairCircleId(c.id)).map(async (c) => ({
      // `unnamed`: no name reached this circle yet (its name is the placeholder): the "+" waits for the real one (web twin)
      id: c.id, name: c.name ?? '', ...(c.unnamed ? { unnamed: true } : {}), manifestsByOrigin: manifests,
      // the viewer named (an admin-only act only for an admin; unknown keeps it out): web twin `plusCircles`
      availability: await circleAvailabilityFor(c.id, { isAdmin: await viewerAdminState(c.id, { callSkill: bundle?.callSkill, self: plusSelfIn(c.id) }), policyStore, overrideStore, sources, catalogue: bundle?.catalogue ?? null, manifestsByOrigin: manifests }).catch(() => null),
      lists: await circleListsFor((app, op, args = {}) => bundle?.callSkill?.(app, op, { ...args, circleId: c.id })).catch(() => []),
    })));
  };
  const [plusPool, setPlusPool] = useState([]);
  useEffect(() => {
    if (!plusOpen) return undefined;
    let alive = true;
    plusCircles().then((list) => plusSuggestionPoolInSlices({ circles: list, lang: lang() })).then((pool) => { if (alive) setPlusPool(pool); }).catch(() => {});
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plusOpen]);
  // the person's own "+" door (web twin: circleApp.js plusDoorNow): their own model as set now, this thread, these
  // circles; composed per read (the conversation lives in the thread, so nothing is lost between reads)
  // a self's key: the general self's chat key, a persona's webid (what its rows are made by)
  const plusSelfKeyOf = (id) => (!id || id === 'default' ? plusSelf : (heldSelves.find((p) => p.id === id)?.webid ?? null));
  const plusDoorNow = () => createPlusDoor({
    llm: plusSelf ? ownModelOf(userLlmCfg) : null, threads: plusThread?.threads ?? null, selfKeyOf: plusSelfKeyOf, readAs: plusAsSelf,
    // what no op shows (a proposal declined, a line placed nowhere) in the person's own record — web twin: circleApp
    noteOwn: (e) => bundle?.agent?.noteOwnAct?.(e),
    householdManifest: bundle?.agent?.manifest, t, lang: lang(), circles: plusCircles, contacts: plusContacts, ownListsOf: plusOwnListsOf, runInCircle: plusRunInCircle,
    // what the "+" told this person it can reach, kept on this device's log (`plus-told`) — web twin: circleApp toldLog
    toldLog: eventLog,
    // who can read the route: on a company's, sensitive text is asked about first (`askSend`) — web twin: circleApp ownRoute
    ownRoute: () => ownRouteOf(userLlmCfg),
    // help's last line: the route that answers (the header's own line) — web twin: circleApp routeLine
    routeLine: () => plusRouteLine(ownRouteOf(userLlmCfg), { t }),
    // where the reply to a line passed on is read (a quote in the sheet, never kept in the conversation) — web twin: circleApp
    replyRows: { circle: (id) => circleReplyRows(eventLog, id), contact: async (id) => contactReplyRows(await bundle?.contactChannel?.rehydrate?.(id)) },
  });
  // what the sheet READS while it paints (its turns, its suggestions): one door per render, made only when read; an act
  // (a read, a send, a card) keeps a door of its own, since a door holds the line it is reading
  let plusPaintDoor = null;
  const plusDoorToPaint = () => (plusPaintDoor ??= plusDoorNow());

  // THE "+" SHEET, on every tab (the person's own entry): its line, their own acts, their Me actions — one element the tab
  // frame paints wherever it is (`WithTabBar` plusSheet), opened by the floating "+" there or by an own row on Vandaag
  const plusSheet = (
      <VandaagPlusModal acts={orderedPlusActs(PLUS_ACTS, actionFrequency)}
        tab={assistantTab} onTab={(id) => { setAssistantTab(id); AsyncStorage.setItem(storageName('assistantTab'), id).catch(() => {}); }}
        // an act that makes nothing and asks nothing (feedback) runs at once — the sheet closes, the op opens its thread
        onRunAct={(a) => {
          setPlusOpen(false);
          Promise.resolve(bundle?.callSkill?.(a.appOrigin, a.opId, { screen: t('circle.vandaag.plus') }))
            .then((r) => { if (r?.error) Alert.alert('', String(r.error)); }).catch(() => {});
        }}
        pinned={pinnedView} pinnedActIds={pinsOf(screensBook ?? {}).filter((p) => p.kind === 'own').map((p) => p.actId)}
        onTogglePin={(actId) => { const own = { kind: 'own', actId }; const on = pinsOf(screensBook ?? {}).some((p) => pinKey(p) === pinKey(own)); runScreenOp(on ? 'screen-unpin' : 'screen-pin', on ? { key: pinKey(own) } : own); }}
        onUnpin={(key) => runScreenOp('screen-unpin', { key })}
        // an own pin chooses its act here; a BOOKMARK opens its circle with that op's form — never run from the sheet
        onOpenPin={(p) => {
          const r = openPin(p, { circles: (circles ?? []).filter((c) => c?.id && !isPairCircleId(c.id)) });
          if (r.error) return t(r.error);
          if (r.kind === 'own') return { actId: r.actId };
          const c = circles.find((x) => x.id === r.circleId);
          setPlusOpen(false); setPlusEdit(null); setPendingPinOpen(r); if (c) openCircle(c);
          return null;
        }}
        visible={plusOpen} edit={plusEdit}
        // closing with a form the "+" opened from a line still unsaved: refused, nothing stored, the conversation says so
        onClose={(o) => {
          if (o?.actId && !o.editing) plusDoorNow().settled({ asSelf: o.asSelf }, { saved: false }).then(() => setPlusTurnsTick((n) => n + 1)).catch(() => null);
          setPlusOpen(false); setPlusEdit(null);
        }}
        selves={heldSelves.filter((p) => selvesOn.includes(p.id))} writeAsSelf={writeAs(selvesOn)}
        // the free line: an own act; or, for something that lives in a circle, that circle's act: run at once where the
        // circle is clear, else the card asks which (plusLineOutcome); the own model reads only what the plain reading
        // missed (their settings' route only; none set = no model). Web twin: circleApp.js
        turns={(asSelf) => plusDoorToPaint().turns({ asSelf })}
        repliesFor={(asSelf) => plusDoorNow().replies({ asSelf })} turnsTick={plusTurnsTick}
        // a connected program's card: Yes / No answer it on this device (the one op), then the thread shows how it ended (web twin)
        onHeldAnswer={async (held, yes) => {
          const c = heldCardAnswer(held, yes);
          const r = await Promise.resolve(bundle?.callSkill?.(c.app, c.op, c.args)).catch((e) => ({ ok: false, error: e?.message ?? String(e) }));
          if (r?.ok === false) Alert.alert('', typeof r.error === 'string' ? r.error : String(r.error?.message ?? ''));
          setPlusTurnsTick((n) => n + 1);
        }}
        onOpenReply={(q) => {
          setPlusOpen(false); setPlusEdit(null);
          if (q.kind === 'circle') { const c = circles.find((x) => x.id === q.id); if (c) openCircle(c); } else openContactThreadById(q.id, { name: q.name }).catch(() => {});
        }}
        // what the "+" says as it opens: the intro the first time, the circles joined since once (web twin: opening)
        openingFor={(asSelf) => plusDoorNow().opening({ asSelf })}
        routeLine={plusRouteLine(ownRouteOf(userLlmCfg), { t })}
        // forgetting the conversation is the door's own op (`assistant-forget`), as in a private Telegram chat (web twin)
        onForget={plusThread ? async (asSelf) => { await plusDoorNow().forget({ asSelf }); setPlusTurnsTick((n) => n + 1); } : null}
        // under the line: on "/" the door's commands (the "/" list), else the lines it reads here (web twin: circleApp.js)
        suggestFor={(typed) => plusDoorToPaint().suggest(typed, { pool: plusPool })}
        onRead={async (line, asSelf, o) => {
          // the ONE "+" door (shared with web): help, then the plain reading, then the person's own model through the
          // assistant engine; it keeps the line and what it answered in the thread
          const r = await plusDoorNow().read(line, { asSelf, onSlow: o?.onSlow });
          setPlusTurnsTick((n) => n + 1);
          return r;
        }}
        // the answer on the question before sending: the same turn goes on, or nothing is sent (web twin: onSendAnswer)
        onSendAnswer={async (asked, answer, asSelf, o) => {
          const r = await plusDoorNow().answerSend(asked, answer, { asSelf, onSlow: o?.onSlow });
          setPlusTurnsTick((n) => n + 1);
          return r;
        }}
        // what the card carries, in order (the make-a-list card: the list, then the item on it); the first failure stops it
        onCircleRun={async (card, circleId, asSelf, how) => {
          const r = await plusDoorNow().exchange({ asSelf }, async () => {
            let last = null;
            for (const c of plusCardCommands(card)) { last = await plusRunInCircle(c, circleId, asSelf, card?.door); if (last?.error) break; }   // the yes by the line's door, as the no (web twin)
            return last;
          }, card, { ...how, to: circleId });
          setPlusTurnsTick((n) => n + 1);
          return r;
        }}
        // the card's no: the line was not done, said in the conversation (web twin: onCircleCancel)
        onCircleCancel={async (card, asSelf) => { await plusDoorNow().cardRefused({ asSelf }, card); setPlusTurnsTick((n) => n + 1); }}
        shareTargets={plusShareList}
        onShare={plusEdit ? async (actId, contact) => {
          const op = plusShareOp(actId, { id: plusEdit.id, with: contact });
          if (op.error) return t(op.error);
          const r = await Promise.resolve(bundle?.callSkill?.(op.app, op.opId, op.args)).catch((e) => ({ ok: false, error: e?.message ?? String(e) }));
          if (r?.ok === false) return r.error ?? t('circle.vandaag.plus_failed', { error: '' });
          setPlusOpen(false); setPlusEdit(null); refreshScreensBook();
          return null;
        } : null}
        onRemove={plusEdit ? async (actId) => {
          const op = plusRemoveOp(actId, { id: plusEdit.id });
          if (op.error) return t(op.error);
          // taken away as the self that made it, like a change
          const actAs = plusEdit.asSelf && plusEdit.asSelf !== 'default' ? (heldSelves.find((p) => p.id === plusEdit.asSelf)?.webid ?? null) : null;
          // through the wrapped waist, the door named (web parity: circleApp passes { actAs, door }), so the circle is asked (L1042)
          const r = await Promise.resolve(bundle?.callSkill?.(op.app, op.opId, op.args, actAs ? { actAs, door: 'tap' } : { door: 'tap' }))
            .catch((e) => ({ ok: false, error: e?.message ?? String(e) }));
          if (r?.ok === false) return t('circle.vandaag.plus_failed', { error: r.error ?? '' });
          setPlusOpen(false); setPlusEdit(null); refreshScreensBook();
          return null;
        } : null}
        onSave={async (actId, values, asSelf) => {
          // the act's op through the waist (shared `plusOp`, or `plusSaveOp` on an own row), written as the ticked self;
          // a page with no block showing it gets one (undoable)
          const op = plusEdit ? plusSaveOp(actId, values, { id: plusEdit.id }) : plusOp(actId, values);
          if (op.error) return t(op.error);
          // made AS the ticked self (`plusAsSelf`: the wrapped waist, its actAs), by the door of the line the "+" opened
          // this form from (a yes as its no); a form opened by its button, a tap (web twin: circleApp onSave)
          const r = await Promise.resolve(plusAsSelf(asSelf, plusEdit ? undefined : plusDoorNow().formDoor({ asSelf }, actId))(op.app, op.opId, op.args))
            .catch((e) => ({ ok: false, error: e?.message ?? String(e) }));
          if (r?.ok === false) return t('circle.vandaag.plus_failed', { error: r.error ?? '' });
          // counted on this device: the sheet offers what this person makes most first (My data shows and clears it)
          if (!plusEdit) actionFrequency.bump(OWN_USAGE_SCOPE, actId);
          // a form the "+" opened from a line: the conversation says it was saved (web twin: circleApp.js)
          if (!plusEdit) await plusDoorNow().settled({ asSelf }, { saved: true, actId }).catch(() => null);
          const follow = plusEdit ? null : plusFollowUp(screensBook, actId);
          if (follow) await runScreenOp(follow.opId, follow.args);
          setPlusOpen(false); setPlusEdit(null); refreshScreensBook();
          return null;
        }} />
  );
  if (view === 'screens') {
    // VANDAAG: the active page of the person's own pages, its blocks capped with "meer"; the pages as sub-tabs only
    // when there is more than one; "Pas aan" opens the customise sheet (every control a screen op). Web: circleApp.js.
    const active = getActiveScreen(screensBook);
    return (
      <WithTabBar avatar={personaButtonRinged} onAvatar={openPersonaPanel} onSettings={openSettings} plus={plusBar} plusSheet={plusSheet} overlay={screenOverlay} active="screens" onSelect={onTabTap} badges={tabBadges} hasMesh={HAS_MESH}>
        {/* clear the status bar: the day's header sat under the clock */}
        <View style={{ flex: 1, padding: 16, paddingTop: 16 + (insets?.top ?? 0), backgroundColor: theme.color.paper }}>
          {/* the day this page is about, above everything: a day, not a list (web twin: circle-vandaag__day) */}
          <Text style={{ color: theme.color.ink, fontSize: 20, fontWeight: '600', marginBottom: 8 }} testID="vandaag-day">
            {dayHeader(Date.now(), { locale: dateLocaleOf(t) })}
          </Text>
          {screensBook.screens.length > 1 && !expandedBlockId ? (
            // the pages are the ordinary tabs under the date (the shared tabs part, as a circle's; web twin)
            <CircleTabs tabs={screensBook.screens.map((page) => ({ id: page.id, label: page.name || t('circle.screens.untitled') }))}
              active={active?.id ?? null} testID="vandaag-pages" tabTestID={(id) => `vandaag-page-${id}`}
              onTab={(id) => { if (id !== active?.id) { setExpandedBlockId(null); runScreenOp('screen-set-active', { pageId: id }); } }} />
          ) : null}
          {/* a block opened whole: the ordinary back link, named for the place it returns to ("‹ Today"; web twin) */}
          {expandedBlockId ? (
            <Pressable onPress={() => setExpandedBlockId(null)} accessibilityRole="button"
              accessibilityLabel={t('circle.tab.vandaag')} testID="vandaag-more-back">
              <Text style={{ color: theme.color.inkSoft, fontSize: 14, marginBottom: 8 }}>{backText(t('circle.tab.vandaag'))}</Text>
            </Pressable>
          ) : null}
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: FAB_CLEARANCE }} testID="vandaag-scroll">
            <CircleScreenView blocks={screenViewBlocks} refreshing={screenViewRefreshing}
              onMore={expandedBlockId ? null : setExpandedBlockId}
              onAction={(a) => {
                if (a?.kind === 'open-circle') { const c = circles.find((x) => x.id === a.circleId); if (c) openCircle(c); }
                // "Wacht op jou" (web parity: onScreenAction): a vote opens that circle's OPEN VOTES (the decisions view,
                // where it is cast in one tap), a device offer the devices group, what was shared its list
                else if (a?.kind === 'open-votes') { const c = circles.find((x) => x.id === a.circleId); if (c) openVotes(c); }
                else if (settingsGroupForAction(a)) { setSettingsGroupId(settingsGroupForAction(a)); setView('settingsGroup'); }
                else if (a?.kind === 'open-shared-with-me') setView('sharedWithMe');
                // "Nieuw voor jou": opening a row is reading it (on every device), and it goes to the thing itself
                else if (a?.kind === 'for-you-open' && a.row) {
                  readMarks.markRows([a.row]).catch(() => {});
                  if (a.row.open?.kind === 'thread') { openContactThreadById(a.row.open.id, { name: a.row.group?.name ?? null }).catch(() => {}); }
                  else if (a.row.open?.kind === 'nearby') { setActiveCircle(null); setSelected(null); setView('nearby'); }
                  else { const c = circles.find((x) => x.id === a.row.open?.id); if (c) openCircle(c); }
                }
                else if (a?.kind === 'for-you-read' && Array.isArray(a.rows)) readMarks.markRows(a.rows).catch(() => {});
                // an own row (no circle): the "+" sheet opened on it — change it or take it away
                else if (a?.kind === 'edit-own') { const e = plusEditFor(a.item, a.noun); if (e) { setPlusEdit(e); setPlusOpen(true); } }
                // the onboarding strip's acts: the handle through the profile op, the intro card seen here, begin
                else if (a?.kind === 'set-handle') {
                  // the typed name is the display name, the handle is made from it; never silent
                  saveNameCard(a.value, { callSkill: bundle?.callSkill })
                    .then((r) => { Alert.alert(nameCardWords(r, t)); if (r.ok) refreshScreensBook(); });
                }
                else if (a?.kind === 'intro-seen') onboardingFlags.markIntroSeen().then(() => repaintAfterOwnAct());
                // "Lees meer": the introduction's seven cards (shared model, src/v2/introDeck.js; web twin: openIntroDeck)
                else if (a?.kind === 'intro-more') onboardingFlags.markIntroSeen().then(() => setIntroOpen(true));
                // the key card: its explicit "Toon" reads the owner phrase and opens it; "Later" puts the card away
                else if (a?.kind === 'key-show') {
                  // the op asks the phone's own lock first (the OS prompt); a refusal is said, the words stay hidden
                  Promise.resolve(bundle?.callSkill?.('household', 'revealOwnerPhrase', {})).catch(() => null).then((res) => {
                    const said = revealSaid(res);
                    if (said.refusedKey) { Alert.alert(t(said.refusedKey)); return; }
                    setKeyNoLock(said.noLockKey);
                    setKeyPhrase(said.words);
                  });
                }
                else if (a?.kind === 'key-later') onboardingFlags.snoozeKey(keySnoozeUntil()).then(() => repaintAfterOwnAct());
                // the reach card: the connection points, where a relay is added (the relay question stays quiet after 'Later')
                else if (a?.kind === 'open-points') setView('points');
                // the retire card: Retire my other devices again (the one retire screen, web parity)
                else if (a?.kind === 'open-retire') setScanTask({ id: 'replace-device' });
                else if (a?.kind === 'create-circle') setCreating(true);
                else if (a?.kind === 'join-circle') setJoinScanOpen(true);
                // a card's one action that IS an op (a chore done): through the waist, then the page repaints
                else if (a?.kind === 'row-op' && a.op?.app && a.op?.opId) {
                  Promise.resolve(bundle?.callSkill?.(a.op.app, a.op.opId, a.op.args ?? {})).catch(() => null).then(() => refreshScreensBook());
                }
              }} />
            {/* "Customise this page": a text button at the foot of the page, not a subtitle under the date (web twin);
                the "+" is the floating button on every tab (WithTabBar) */}
            {expandedBlockId ? null : (
              <Btn variant="ghost" onPress={() => setCustomiseOpen(true)} testID="vandaag-customise"
                label={t('circle.vandaag.customise')} style={{ alignSelf: 'flex-start', marginTop: 4 }} />
            )}
          </ScrollView>
        </View>
        <VandaagCustomiseModal visible={customiseOpen} model={customiseModel(screensBook, { circles })}
          onAct={(act, args) => { const { opId, args: opArgs } = customiseOp(act, args ?? {}); runScreenOp(opId, opArgs); }}
          onClose={() => setCustomiseOpen(false)} />
        <IntroDeckModal visible={introOpen} onClose={() => { setIntroOpen(false); repaintAfterOwnAct(); }} />
      </WithTabBar>
    );
  }
  // The BLOCKED list — sub-view of Mij (web parity: showBlocked). The device-wide block set with
  // its only undo, in a place a person can find without being any circle's admin.
  if (view === 'blocked') {
    return (
      <WithTabBar avatar={personaButtonRinged} onAvatar={openPersonaPanel} onSettings={openSettings} plus={plusBar} plusSheet={plusSheet} overlay={screenOverlay} active={lastTabRef.current} onSelect={onTabTap} badges={tabBadges} hasMesh={HAS_MESH}>
        <CircleBlockedScreen callSkill={bundle?.callSkill} circles={circles} onBack={() => setView('contacten')} />
      </WithTabBar>
    );
  }
  // This device's log, to copy — a My data sub-view (web parity: showLogReport); nothing is sent from it.
  if (view === 'logReport') {
    return (
      <WithTabBar avatar={personaButtonRinged} onAvatar={openPersonaPanel} plus={plusBar} plusSheet={plusSheet} overlay={screenOverlay} {...settingsPageBar(openSettings)} onSelect={onTabTap} badges={tabBadges} hasMesh={HAS_MESH}>
        <LogReportScreen onBack={() => setView('settingsHome')} />
      </WithTabBar>
    );
  }
  // Share my contact — a Mij sub-view (web parity: showShareMyContact); back returns to profile.
  if (view === 'shareContact') {
    return (
      <WithTabBar avatar={personaButtonRinged} onAvatar={openPersonaPanel} onSettings={openSettings} plus={plusBar} plusSheet={plusSheet} overlay={screenOverlay} active={lastTabRef.current} onSelect={onTabTap} badges={tabBadges} hasMesh={HAS_MESH}>
        <ShareMyContactScreen callSkill={bundle?.callSkill} onBack={() => onTab(lastTabRef.current)}
          backLabel={t('circle.back_to', { place: t(settingsBackFor(lastTabRef.current, basisManifest).labelKey) })} />
      </WithTabBar>
    );
  }
  // The ADVANCED surface — sub-view of Mij (web parity: showAdvanced). Every surface-less
  // op + the settable params, from the shared projections; back returns to profile.
  if (view === 'advanced') {
    return (
      <WithTabBar avatar={personaButtonRinged} onAvatar={openPersonaPanel} plus={plusBar} plusSheet={plusSheet} overlay={screenOverlay} {...settingsPageBar(openSettings)} onSelect={onTabTap} badges={tabBadges} hasMesh={HAS_MESH}>
        <CircleAdvancedScreen manifestsByOrigin={buildManifestsByOrigin()} callSkill={bundle?.callSkill} onBack={() => setView('settingsHome')} />
      </WithTabBar>
    );
  }
  // SILENT out-of-circle delivery — the personal, cross-circle "shared with me" inbox
  // (sealed copies peers pushed to this device). Sub-view of Mij; back returns to profile.
  // web ≡ mobile: renders the SAME SharedWithMeScreen over the SAME shared selector web uses.
  // `received` is loaded from the bundle's per-user shared-with-me store (the effect above);
  // `opener` is this device's own network-derived sealing opener (bundle.sharedWithMeOpener,
  // built from the encapsulated identity secret). A null opener makes a row tap a deny-safe no-op.
  if (view === 'sharedWithMe') {
    return (
      <WithTabBar avatar={personaButtonRinged} onAvatar={openPersonaPanel} onSettings={openSettings} plus={plusBar} plusSheet={plusSheet} overlay={screenOverlay} active={lastTabRef.current} onSelect={onTabTap} badges={tabBadges} hasMesh={HAS_MESH}>
        <SharedWithMeScreen
          received={sharedWithMeList}
          opener={bundle?.sharedWithMeOpener ?? null}
          onBack={() => onTab(lastTabRef.current)}
          backLabel={t('circle.back_to', { place: t(settingsBackFor(lastTabRef.current, basisManifest).labelKey) })}
        />
      </WithTabBar>
    );
  }
  // My data, and a settings group's screen: ONE element with every section's handlers — a group passes `only`,
  // `groupTitle` and its own back (the gear's home), and paints just its declared sections.
  const myDataScreen = (extra = {}) => (
    <CircleMyDataScreen screenOffer={scannedScreenOffer} onScreenOfferTaken={() => setScannedScreenOffer(null)} selvesOn={selvesOn} showBotActions={botActionsShown} frequent={usageRows(actionFrequency.snapshot(), { names: { ...Object.fromEntries((circles ?? []).map((c) => [c.id, c.name ?? ''])), [OWN_USAGE_SCOPE]: t('circle.mydata.frequent_own') }, t, labelOf: (scope, key) => { if (scope !== OWN_USAGE_SCOPE) return null; const a = PLUS_ACTS.find((x) => x.id === key); return a ? plusLabel(t, a) : key; } })} onClearFrequent={() => { actionFrequency.clear(); setFrequencyTick((n) => n + 1); }} callSkill={bundle?.callSkill} circles={circles} agent={bundle?.agent} eventLog={eventLog} onBack={() => setView('settingsHome')} onSetRelay={(args) => onCircleControl('set-relay', args)} chatAi={chatAi} userLlm={userLlmCfg} onSaveUserLlm={onSaveUserLlm} validateUserLlm={validateUserLlmConfig} onReconnectPeer={bundle?.reconnectPeer}
          doors={{ points: () => setView('points') }}
          personClock={personClockRef.current} selfSet={{ held: heldSelves, on: selvesOn }} {...extra} />
  );
  // The person's settings behind the settings button (web parity: showSettingsHome / showSettingsCircleChooser).
  if (view === 'settingsHome') {
    return (
      <WithTabBar avatar={personaButtonRinged} onAvatar={openPersonaPanel} plus={plusBar} plusSheet={plusSheet} overlay={screenOverlay} {...settingsPageBar(openSettings)} onSelect={onTabTap} badges={tabBadges} hasMesh={HAS_MESH}>
        <SettingsHomeScreen onBack={() => onTab(settingsBackFor(settingsFromRef.current, basisManifest).tab)}
          backPlace={t(settingsBackFor(settingsFromRef.current, basisManifest).labelKey)}
          onAdvanced={developerOn ? () => setView('advanced') : undefined}
          onOpenGroup={(id, { focus } = {}) => { setSettingsGroupId(id); setSettingsFocus(focus ?? null); setView('settingsGroup'); }}
          onOpenPerCircle={() => setView('settingsCircles')}
          onOpenDoor={(d) => {
            // help: the Help circle, where the Onderling bot answers (the intro's "more" opens the same; web parity)
            if (d?.target?.kind === 'nav' && d.target.to === 'help') { openHelpDoor(); return; }
            // the introduction's seven cards again (the manifest's settings door), over Today where the deck is drawn
            if (d?.target?.kind === 'nav' && d.target.to === 'intro') { setView('screens'); setIntroOpen(true); return; }
            // "Meld een probleem" beside Feedback geven: this device's log to copy (web parity)
            if (d?.target?.kind === 'nav' && d.target.to === 'logReport') { setView('logReport'); return; }
            if (d?.target?.kind !== 'op') return;
            // the op's own answer when it cannot open (no feedback contact in this build): said, never swallowed (web parity)
            Promise.resolve(bundle?.callSkill?.('basis', d.target.opId, { screen: 'settingsHome' }))
              .then((r) => { if (r?.error) Alert.alert('', String(r.error)); }).catch(() => {});
          }} />
      </WithTabBar>
    );
  }
  if (view === 'settingsGroup') {
    const group = settingsGroupFor(basisManifest, settingsGroupId);
    return (
      <WithTabBar avatar={personaButtonRinged} onAvatar={openPersonaPanel} plus={plusBar} plusSheet={plusSheet} overlay={screenOverlay} {...settingsPageBar(openSettings)} onSelect={onTabTap} badges={tabBadges} hasMesh={HAS_MESH}>
        {myDataScreen({ only: group ? group.sections.map((sec) => sec.id) : [], groupTitle: group ? t(group.labelKey) : null, onBack: () => { setSettingsFocus(null); setView('settingsHome'); },
          focus: settingsFocus, onFocusShown: () => setSettingsFocus(null) })}
      </WithTabBar>
    );
  }
  if (view === 'settingsCircles') {
    return (
      <WithTabBar avatar={personaButtonRinged} onAvatar={openPersonaPanel} plus={plusBar} plusSheet={plusSheet} overlay={screenOverlay} {...settingsPageBar(openSettings)} onSelect={onTabTap} badges={tabBadges} hasMesh={HAS_MESH}>
        <CircleSettingsChooserScreen circles={circles ?? []} onBack={() => setView('settingsHome')}
          onOpenCircle={(c) => { setSelected(c); setView('settings'); }} />
      </WithTabBar>
    );
  }
  if (view === 'availability') {
    return (
      <WithTabBar avatar={personaButtonRinged} onAvatar={openPersonaPanel} onSettings={openSettings} plus={plusBar} plusSheet={plusSheet} overlay={screenOverlay} active={lastTabRef.current} onSelect={onTabTap} badges={tabBadges} hasMesh={HAS_MESH}>
        <CircleAvailabilityScreen
          store={availabilityStore}
          // opened from the persona panel's availability row: back to the tab it came from (the ring reads it again)
          onBack={() => onTab(lastTabRef.current ?? 'screens')}
        />
      </WithTabBar>
    );
  }
  // Contacten: the bot/peer roster + a 1:1 DM thread (mobile parity with web).
  if (view === 'contacten') {
    if (contactThread) {
      // the 1:1 thread has no "+": its composer is the act, and the button would float over its send button
      return (
        <WithTabBar avatar={personaButtonRinged} onAvatar={openPersonaPanel} onSettings={openSettings} plusSheet={plusSheet} overlay={screenOverlay} active="contacten" onSelect={onTabTap} badges={tabBadges} hasMesh={HAS_MESH}>
          <ContactThreadScreen
            key={contactThread?.contactId}
            onMoved={(id) => openContactThreadById(id)}
            deliveryStateMap={deliveryStateMap}
            bundle={bundle}
            contact={contactThread}
            draft={contactThread?.draft ?? ''}
            resolvePicture={circlePictureResolver(contactThread?.pairCircleId)}
            onBack={() => setContactThread(null)}
            onOpenPoints={() => { setContactThread(null); setView('points'); }}
            onRead={() => {
              // a turn read as it arrives: on every device too (read marks, web parity)
              readMarks.markContact(contactThread?.contactId, contactUnread[contactThread?.contactId]?.unreadIds ?? []).catch(() => {});
              contactSeen.mark(contactThread?.contactId, Date.now()).then(refreshContactUnread).catch(() => {});
            }}
          />
        </WithTabBar>
      );
    }
    return (
      <WithTabBar avatar={personaButtonRinged} onAvatar={openPersonaPanel} onSettings={openSettings} plus={plusBar} plusSheet={plusSheet} overlay={screenOverlay} active="contacten" onSelect={onTabTap} badges={tabBadges} hasMesh={HAS_MESH}>
        <ContactsScreen bundle={bundle} unread={contactUnread}
          helpAvailable={circles.some((c) => c.id === HELP_CIRCLE_ID)}
          onOpen={(c) => { const target = contactOpenTarget(c); if (target.kind === 'circle') { const hc = circles.find((x) => x.id === target.circleId); if (hc) openCircle(hc); } else openContactThread(c); }}
          resolvePictureFor={(c) => circlePictureResolver(c?.pairCircleId)}
          onRouted={onScan} onBlocked={() => setView('blocked')}
          onAddRow={runAddRow}
          circleNameOf={circleNameOf}
          keep={heldSelves.length > 1 ? (list) => contactsInSet(list, selvesOn, profileIdOfCircle) : null} />
      </WithTabBar>
    );
  }
  // (Batch 5) the `stream` view is GONE — the cross-circle Stream VIEW retired (its tab left the bar
  // long ago; nothing could `setView('stream')` since). The LOG is untouched; every remaining surface
  // projects it via `circleRows`/`chatRows`. Web's `showStream` retired in the same batch (web≡mobile).
  // S3 — group admin panel (member roster + remove + announcements + moderation).
  // a screen inside the circle goes back to it, and its back link names it (circleHead.js)
  const toCircle = selected ? backToCircle(selected).text : '';
  if (selected && view === 'admin') {
    return (
      <CircleAdminPanelScreen
        callSkill={bundle?.callSkill}
        agent={bundle?.agent}
        governance={govPolicy}   // the members panel's Remove goes through the circle's rule (governanceDoors.js)
        groupId={selected.id}
        resolvePicture={circlePictureResolver(selected.id)}
        // the circle's reveal ladder: a member's real name shows on the admin page only when it lets the admin see it
        revealPolicyOf={async () => (await policyStore.get(selected.id).catch(() => null))?.revealPolicy ?? 'pairwise'}
        onBack={() => setView('detail')}
        // a member's own row offers LEAVING (the shared decision): the same leave the tile menu runs, with its confirm
        onLeave={() => onLeaveCircle(selected.id, selected, () => setView('list'))}
        // what this circle shared out, and taking it back — the shared decision over this device's resolvers
        outboundFor={() => outboundSharesForAdmin({ fromCircleId: selected.id, circleIds: circles.map((c) => c.id), circleNames: Object.fromEntries(circles.filter((c) => c?.name).map((c) => [c.id, c.name])) })}
        stopShare={(s) => unshareItemFromCircle({ itemId: s.itemId, fromCircleId: selected.id, toCircleId: s.toCircleId, wholeShare: true })}
        revokeForRemoved={(webid) => revokeOutboundForMember({ fromCircleId: selected.id, circleIds: circles.map((c) => c.id), recipient: webid })}
      />
    );
  }
  if (selected && view === 'governance') {   // Wave C §5 — governance surface (web≡mobile)
    return (
      <CircleGovernanceScreen
        callSkill={bundle?.callSkill}
        governance={govPolicy}   // the phone's one governance binding
        selfIn={(cid) => { try { return bundle?.agent?.circleSelf?.(cid ?? null)?.webid ?? null; } catch { return null; } }}
        circleId={selected.id}
        onBack={() => setView('detail')} backLabel={toCircle}
        onCircleChanged={(fn) => bundle?.agent?.onCircleChanged?.(fn) ?? (() => {})}
      />
    );
  }
  if (selected && view === 'lists') {   // the composable lists/container UI (web≡mobile)
    return (
      <CircleListsScreen
        circleId={selected.id}
        storeFor={(cid) => bundle?.agent?.circleStorePeek?.(cid)}
        onCircleChanged={(fn) => bundle?.agent?.onCircleChanged?.(fn) ?? (() => {})}
        callSkill={bundle?.callSkill}
        onBack={() => setView('detail')}
      />
    );
  }
  if (selected && view === 'share') {   // objective L — the cross-circle share UI (web≡mobile)
    // Thread the signed-in member's WebID as the acting identity (initiator gate `by` + read subject
    // `recipient`), mirroring web's circleOwnerWebId. Null when signed out ⇒ the wrappers keep deny-by-default.
    const actorWebId = getCircleActorWebId();
    return (
      <CircleShareScreen
        circleId={selected.id} policy={selectedPolicy}
        by={actorWebId} recipient={actorWebId}
        circles={circles} contacts={shareContacts}
        onBack={() => setView('detail')}
      />
    );
  }
  if (selected && view === 'settings') {
    // The settings editor owns the `store.update` call (proposal and commit paths route through one place); the
    // store is wrapped here so every save also STATES the policy on the governance lane (circlePolicyLane).
    // The settings are STATED to the circle and written here only when that went out (`statingPolicyStore`, web alike)
    const stating = statingPolicyStore(policyStore, circlePolicyLane);
    const broadcastingStore = {
      ...stating,
      update: async (cid, next) => {
        // Save says what happened (web parity): the policy save is not an op, so the act strip is told by hand
        const saving = stating.update(cid, next);
        return bundle?.actState?.track ? await bundle.actState.track({ appOrigin: 'basis', opId: 'circle-settings-save' }, saving) : await saving;
      },
    };
    return (
      <CircleSettingsScreen
        store={broadcastingStore}
        selfIn={(cid) => { try { return bundle?.agent?.circleSelf?.(cid ?? null)?.webid ?? null; } catch { return null; } }}
        // a member's proposal, or an admin's under consensus — signed as this device's self in the circle (the host decides the ref)
        onProposePolicy={async (cid, patch, { asMember = false } = {}) => {
          // the governance handle tells the act strip (governanceActs.js): the proposal was sent, what it changes (web parity)
          return proposePolicyChange(govPolicy, { circleId: cid, patch, asMember });
        }}
        loadPolicyProposals={govPolicy ? (cid) => openPolicyProposals(govPolicy, cid) : null}
        onAnswerPolicyProposal={govPolicy ? (cid, proposalId, choice) => govPolicy.vote({ circleId: cid, proposalId, choice }) : null}
        circleId={selected.id}
        callSkill={bundle?.callSkill}
        // B · consent-card — inject the member-override store (records declined optional caps as
        // capabilityOptOuts) + the pod session's authed fetch, exactly as web circleApp.js does.
        overrideStore={overrideStore}
        podFetch={getCirclePodFetch() || undefined}
        // OBJ-2 — paired devices (no-pod sync). The agent exposes the household roster surface.
        householdSelfAddr={bundle?.agent?.householdSelfAddr ?? null}
        householdPeers={bundle?.agent?.listHouseholdPeers?.(selected.id) ?? []}
        onAddHouseholdPeer={(addr) => (bundle?.agent?.pairWithPeer ?? bundle?.agent?.addCirclePeer)?.(selected.id, addr)}
        onRemoveHouseholdPeer={(addr) => bundle?.agent?.removeHouseholdPeer?.(selected.id, addr)}
        // Phase 4 §9 — the device transport state the enabledWhen fold reads + the built-in dispatcher
        // for device-scoped controls (transport-mode · relay endpoint). web parity with circleApp.js.
        transport={circleTransport}
        onControl={onCircleControl}
        // #80 — re-read the just-saved policy so CircleDetail's gate/tabs/catalogue update live
        // (the settings onSave awaits store.update before calling onBack, so this sees the new value).
        onBack={() => { refreshProposals.now(); reloadSelectedPolicy(); setView('detail'); }} backPlace={selected ? backToCircle(selected).place : ''}
      />
    );
  }
  if (selected && view === 'viewas') {
    // F-5.1 — real member directory loaded in onViewAs via listGroupMembers.
    return <CircleViewAsScreen members={viewAsMembers} policy={viewAsPolicy} onBack={() => setView('detail')} backLabel={toCircle} />;
  }
  if (view === 'points') {
    // Connection points (Nearby step I). The store is hydrated + migrated by the host component below.
    return <ConnectionPointsHost bundle={bundle} setRelay={(url) => onCircleControl('set-relay', { url })} onBack={() => { setSettingsGroupId('connection'); setView('settingsGroup'); }} />;
  }
  if (view === 'nearby') {
    // Nearby screen. Driven by `createNearbyScreen` (shared with web), fed from the SURFACE — the
    // discoverability control + merged peer source on the bundle — never from `bundle.mdns` directly.
    // On a device with no discovering transport the surface is honest about it rather than silent:
    // the banner says "unavailable" instead of the screen looking like an empty room.
    return (
      <WithTabBar avatar={personaButtonRinged} onAvatar={openPersonaPanel} onSettings={openSettings} plus={plusBar} plusSheet={plusSheet} overlay={screenOverlay} active="nearby" onSelect={onTabTap} badges={tabBadges} hasMesh={HAS_MESH}>
        <NearbyScreenHost
          bundle={bundle}
          heldSelves={heldSelves}
          selvesOn={selvesOn}
          onBack={() => setView('list')}
          onAction={handleNearbyAction}
          // a tap on a contact in the room: their thread, through the Contacts list's own door (web parity)
          onOpenContact={(tap) => openContactThreadById(tap.contactId, { name: tap.name })}
          onJoinInvite={(uri) => setJoinArgs({ invite: uri })}
          // an offer for a circle this phone is in says so and opens it; the list changing (a join landing) re-reads it
          circles={circles}
          onOpenCircle={(circleId) => { const c = circlesRef.current.find((x) => x?.id === circleId); if (c) openCircle(c); }}
        />
      </WithTabBar>
    );
  }
  if (view === 'mythings') {
    // Mijn dingen (private circle as notes-list).
    return (
      <MyThingsScreen files={myThingsFiles} onBack={() => setView('list')} />
    );
  }
  if (selected && view === 'advisor') {
    return <CircleAdvisorScreen eventLog={eventLog} circleId={selected.id} onBack={() => setView('detail')} backLabel={toCircle} />;
  }
  if (selected && view === 'skills') {
    return (
      <CircleOfferingEditorScreen
        skill={skillDraft}
        onSave={async (s) => {
          await circleOfferingDraftIo(AsyncStorage).save(selected.id, s);   // sealed at rest
          setSkillDraft(s);
          setView('detail');
        }}
        onBack={() => setView('detail')} backLabel={toCircle}
      />
    );
  }
  if (selected && view === 'folio') {
    // F-5.2 — real files loaded in onFiles via listFiles, scoped to the circle.
    return (
      <CircleFolioScreen
        files={folioFiles}
        rawFiles={rawFolioFiles}
        circleId={selected.id}
        myCircles={circles}
        capabilityMatrix={folioCapMatrix}
        appOrigin="folio"
        onBack={() => setView('detail')} backLabel={toCircle}
      />
    );
  }
  if (selected && view === 'rules') {
    // Saving goes through the circle's rule for changing the rules (governanceDoors.js): where any admin may, written at
    // once and fanned by the rules-update rider; where the admins or the circle decide together, a proposal opens.
    return (
      <CircleRulesScreen
        doc={rulesDoc}
        notice={rulesNotice}
        onBack={() => setView('detail')} backLabel={toCircle}
        onPreview={(working) => { setRulesPreview(working); setView('rulesconsent'); }}
        onSave={async (doc) => {
          let r;
          try {
            r = await changeRulesDoor({
              governance: govPolicy, circleId: selected.id, rules: rulesForSave(rulesHead, doc),
              actorRef: bundle?.agent?.circleSelf?.(selected.id)?.webid ?? null,
            });
          } catch { r = { outcome: 'refused' }; }
          setRulesDoc(doc);
          if (r.outcome === 'done') { setView('detail'); return; }
          setRulesNotice(r.outcome === 'proposed' ? t('circle.rules.change_proposed') : t('circle.rules.change_refused'));
        }}
      />
    );
  }
  if (selected && view === 'rulesconsent') {
    // Preview from the editor: Agree/Decline just return (real join-flow consent is the follow-on).
    return (
      <CircleRulesConsentScreen
        doc={rulesPreview}
        onBack={() => setView('rules')} backLabel={backText(t('circle.rules.title'))}
        onAgree={() => setView('rules')}
        onDecline={() => setView('rules')}
      />
    );
  }
  if (selected && view === 'recipes') {
    // α.1d.3 — recipe editor (book ↔ recipe modes; persistence flows
    // through recipeStore via applyRecipeMutation).
    return (
      <CircleRecipeEditorScreen
        book={recipeBook}
        policy={selectedPolicy ?? undefined}
        mode={recipeEditorMode}
        editingRecipeId={recipeEditingId}
        // γ-next.recipe — broadcast cache → editor → γ.3 resolver.
        incomingRecipe={incomingRecipe}
        recipeStore={recipeStore}
        circleId={selected.id}
        onIncomingApplied={clearIncomingRecipe}
        onIncomingDiscarded={clearIncomingRecipe}
        onBack={() => setView('detail')} backLabel={toCircle}
        onOpenRecipe={(rid) => { setRecipeEditingId(rid); setRecipeEditorMode('recipe'); }}
        onBackToBook={() => { setRecipeEditorMode('book'); setRecipeEditingId(null); }}
        onAddRecipe={(name) => applyRecipeMutation(selected.id, (cur) => addRecipe(cur, name))}
        onRenameRecipe={(rid, name) => applyRecipeMutation(selected.id, (cur) => renameRecipe(cur, rid, name))}
        onRemoveRecipe={(rid) => applyRecipeMutation(selected.id, (cur) => removeRecipe(cur, rid))}
        onSetActive={(rid) => applyRecipeMutation(selected.id, (cur) => setActiveRecipe(cur, rid))}
        onAddBlock={(rid, type) => applyRecipeMutation(selected.id, (cur) => updateRecipe(cur, rid, (r) => addBlock(r, type)))}
        onRemoveBlock={(rid, bid) => applyRecipeMutation(selected.id, (cur) => updateRecipe(cur, rid, (r) => removeBlock(r, bid)))}
        onMoveBlock={(rid, bid, idx) => applyRecipeMutation(selected.id, (cur) => updateRecipe(cur, rid, (r) => moveBlock(r, bid, idx)))}
        onUpdateBlock={(rid, bid, patch) => applyRecipeMutation(selected.id, (cur) => updateRecipe(cur, rid, (r) => updateBlock(r, bid, patch)))}
      />
    );
  }

  if (selected) {
    return (
      <>
      <CircleDetail
        noRelay={!relayKnown}
        governance={govPolicy}
        circleStoreFor={(cid) => bundle?.agent?.circleStorePeek?.(cid)}
        onCircleChanged={(fn) => bundle?.agent?.onCircleChanged?.(fn) ?? (() => {})}
        onCloseRemoved={async () => {
          const id = selected?.id;
          if (!id) return;
          const r = await bundle?.callSkill?.('pinboard', 'dismissRemovedCircle', { groupId: id }).catch((err) => ({ ok: false, error: err?.message }));
          if (r?.ok !== true) { console.warn('[circle] closing a removed circle failed:', r?.error ?? r); return; }
          setRemovedCircles((rs) => rs.filter((c) => c.id !== id));
          closeCircle();
        }}
        onPinEntry={(e) => { if (selected?.id) runScreenOp('screen-pin', { kind: 'bookmark', circleId: selected.id, appOrigin: e.appOrigin, opId: e.opId }); }}
        openOp={pendingPinOpen} onOpenOpDone={() => setPendingPinOpen(null)}
        selfProfileId={profileIdOfCircle(selected?.id)}
        selfIn={(cid) => { try { return bundle?.agent?.circleSelf?.(cid ?? null)?.webid ?? null; } catch { return null; } }}
        unreachableMembersOf={(cid) => Promise.resolve(bundle?.agent?.unreachableMembersOf?.(cid) ?? [])}
        circle={selected}
        deliveryStateMap={deliveryStateMap}
        registerCircleBotSink={registerCircleBotSink}
        onAcceptFallback={onAcceptFallback}
        items={items}
        resolveSkill={resolveSkill}
        rawCallSkill={bundle?.callSkill}
        policyNow={(cid) => policyStore.get(cid)}
        // One function, not the whole bundle (this file's style, stated in CircleDetail's props): the
        // removed-from-a-circle line reads the verified membership statements to name WHO removed you.
        readMembershipStatements={async (cid) => {
          const rail = bundle?.agent?.membershipRail;
          if (!rail || typeof rail.readVerifiedBodies !== 'function') return null;
          try { return (await rail.readVerifiedBodies(cid))?.bodies ?? null; } catch { return null; }
        }}
        catalogue={bundle?.catalogue}
        policy={selectedPolicy}
        override={selectedOverride}
        signChatStatement={(cid, mid) => bundle?.agent?.chatRail?.signEntry?.(cid, mid) ?? null}
        myListTasks={myListTasks}
        eventLog={eventLog}
        circles={circles}
        recipeStore={recipeStore}
        onPinboardEvent={bundle?.agent?.onPinboardEvent}
        emitMemberProps={bundle?.emitMemberProps}
        disclosureShareMemo={bundle?.disclosureShareMemo}
        resealMediaForCircle={resealMediaForCircle}
        profilePicture={profilePicture}
        coreIdentity={bundle?.coreAgent?.identity ?? null}
        onCircleControl={onCircleControl}
        circleTransport={circleTransport}
        /* Task #13 — first-run flags (shared with the launcher's provisioner) + the onboarding
           "Ja, help me" handoff → the mobile create flow (close the help circle, open "+ new circle"). */
        onboardingFlags={onboardingFlags}
        onCreateCircle={() => { closeCircle(); setCreating(true); }}
        onBack={leaveCircle}
        onInvite={() => openCircleInvite(selected.id)}
        onSettings={() => setView('settings')}
        onAdmin={() => setView('admin')}
        onGovernance={() => setView('governance')}
        onReportMember={(m) => { const ref = m?.webid || m?.id; if (ref) fileCircleReportMobile('member', ref, m?.handle || m?.realName || ref); }}
        onReportPost={(post) => { if (post?.id) fileCircleReportMobile('post', post.id, (post.text || '').slice(0, 48), '', post.addedBy ?? null); }}
        contactChannel={bundle?.contactChannel ?? null}
        askOffering={bundle?.agent?.offeringAsks?.ask ?? null}
        notePeer={(addr) => bundle?.peerGraph?.upsert?.({ pubKey: addr, lastSeen: Date.now() })}
        identityOf={(addr) => bundle?.agent?.identityOfAddress?.(addr) ?? addr}
        // …and GO there. A contact thread only paints under the contacts view (the circle-detail
        // branch renders instead while one is open), so setting the thread alone left the replier
        // looking at the noticeboard with nothing to show for their reply (walked on a phone).
        // The row comes from the contacts list (the card's NKN address, points, persona), the same row a tap in the
        // list opens; the reply or the person tap only names who.
        onOpenContact={(c) => openContactThreadById(c?.contactId, { handed: c })}
        onReportMessage={(row) => { if (row?.id) fileCircleReportMobile('message', row.id, (row?.event?.payload?.text || '').slice(0, 48), '', typeof row?.actor === 'string' ? row.actor : null); }}
        onViewAs={async () => {
          const p = await policyStore.get(selected.id);
          setViewAsPolicy(p?.revealPolicy ?? 'pairwise');
          let mem = [];
          if (resolveSkill) {
            try { mem = normalizeCircleMembers(await resolveSkill('listGroupMembers', { groupId: selected.id })); } catch { /* keep empty */ }
          }
          setViewAsMembers(mem);
          setView('viewas');
        }}
        onAdvisor={() => setView('advisor')}
        onSkills={async () => {
          let raw = null;
          try { raw = await circleOfferingDraftIo(AsyncStorage).load(selected.id); } catch { /* fresh */ }
          setSkillDraft(raw);
          setView('skills');
        }}
        onFiles={async () => {
          let fs = [];
          let raw = null;
          if (resolveSkill) {
            try {
              raw = await resolveSkill('listFiles', {});
              fs = circleFilesFromListFiles(raw, selected.id);
            } catch { /* keep empty */ }
          }
          setFolioFiles(fs);
          // keep the raw list so the share-toggle pills can
          // re-project without a refetch.  Unwrap to a plain array if the
          // result is wrapped (`{items}` / `{files}`).
          const rawArr = !raw ? null
            : Array.isArray(raw.items) ? raw.items
            : Array.isArray(raw.files) ? raw.files
            : Array.isArray(raw) ? raw : null;
          setRawFolioFiles(rawArr);
          setView('folio');
        }}
        onRules={async () => {
          // THE CIRCLE'S RULES: the head the invite carries and a joiner agrees to (governanceDoors.js), not a local copy
          const { head, doc } = await readCircleRules({ callSkill: bundle?.callSkill, circleId: selected.id });
          setRulesHead(head);
          setRulesDoc(doc);
          setRulesNotice(null);
          setView('rules');
        }}
        onRecipes={async () => {
          await refreshRecipeBook(selected.id);
          setRecipeEditorMode('book');
          setRecipeEditingId(null);
          setView('recipes');
        }}
        onLists={() => setView('lists')}
        onShare={() => { loadShareContacts(); setView('share'); }}
      />
      </>
    );
  }

  const listPaint = launcherListPaint({ loading, settled: launcherSettled, count: circles.length, bootError, keptCount: keptCircles?.length ?? 0 });
  const bootNotice = bootFailureNotice(bootFailure ?? bootError);
  // THE NAME FILTER over every part of the list (in sight, removed, folded away, the kept paint): one rule, shared
  const byName = (list) => filterByName(list ?? [], nameQuery, (c) => c.name);
  const shownNamed = byName(bySight.shown);
  const removedNamed = byName(removedCircles);
  const foldedNamed = byName(bySight.folded);
  const anyCircle = bySight.shown.length + bySight.folded.length + removedCircles.length + (keptCircles?.length ?? 0) > 0;
  const noneNamed = Boolean(nameQuery.trim()) && anyCircle && listPaint !== 'kept'
    && shownNamed.length + removedNamed.length + foldedNamed.length === 0;
  return (
    <WithTabBar avatar={personaButtonRinged} onAvatar={openPersonaPanel} onSettings={openSettings} plus={plusBar} plusSheet={plusSheet} overlay={screenOverlay} active="circles" onSelect={onTabTap} badges={tabBadges} hasMesh={HAS_MESH}>
      <View style={styles.page} testID="circle-launcher">
        {/* THE HEADER, the same as Contacts' (one row, one header, web parity): the title, ONE "+ Add" that opens the
            window with "Make a circle" and "I have an invitation" (Frits 2026-12-23: the two stacked buttons sat
            awkwardly and took a quarter of the screen at the largest text size), the name filter. Not while loading,
            nor while the create wizard is up (it opens over this view). */}
        <ListHeader
          title={t('circle.title')}
          button={listPaint === 'loading' || creating || !circlesAdd ? null : { label: t(circlesAdd.buttonKey), testID: 'launcher-add', onPress: () => setCirclesAddOpen(true) }}
          filterHint={listPaint !== 'loading' && anyCircle ? t('circle.launcher.filter_hint') : null}
          query={nameQuery}
          onQuery={setNameQuery}
          filterTestID="launcher-filter"
        />
        <AddWindow decl={circlesAdd} visible={circlesAddOpen} onClose={() => setCirclesAddOpen(false)} onRow={runAddRow} />
        {noneNamed ? <Text style={styles.muted} testID="launcher-filter-none">{t('circle.launcher.filter_none', { query: nameQuery.trim() })}</Text> : null}

        {/* A RELOAD MUST NOT REMOVE WHAT IS ALREADY ON SCREEN — this is the two-taps-to-open bug.
            `load()` sets `loading` for the whole round-trip, and this branch used to swap the entire list
            for the loading line. React Native ends an in-flight press when the row it started on
            unmounts, so any tap that straddled a reload was simply dropped and the user tapped again.
            And reloads are common exactly where the miss was seen: joining from an invite link bumps
            `circlesRevision`, and the boot retry re-runs `load()` up to five times.
            So the placeholder is for an EMPTY list only — a refresh now repaints in place. */}
        {listPaint === 'loading' ? (
          <Text style={styles.muted}>{t('circle.loading')}</Text>
        ) : listPaint === 'kept' ? (
          <ScrollView contentContainerStyle={[styles.list, { paddingBottom: FAB_CLEARANCE }]} keyboardShouldPersistTaps="handled" testID="circle-launcher-kept">
            <Text style={styles.muted} accessibilityLabel={t('circle.screen.refreshing')}>{`⟳ ${t('circle.screen.refreshing')}`}</Text>
            {renderLauncherGroups(byName(keptCircles).map((r) => ({ id: r.id, name: r.name, kind: r.kind, memberCount: r.memberCount })), {
              previews: Object.fromEntries(keptCircles.map((r) => [r.id, { subtitle: r.subtitle, unread: r.unread ?? 0, ts: r.ts ?? 0 }])),
              proposalCounts: {}, pinnedMap: Object.fromEntries(keptCircles.filter((r) => r.pinned).map((r) => [r.id, true])), mutedMap: {},
              openCircle: (c) => { keptOpenRef.current = c.id; },
            }, styles)}
          </ScrollView>
        ) : (
          <ScrollView
            contentContainerStyle={[styles.list, { paddingBottom: FAB_CLEARANCE }]}
            // …and the sibling class of first-tap loss: with this unset a ScrollView spends the first tap
            // dismissing the keyboard instead of hitting the row under it. Same value the other circle
            // list already uses (`CircleListScreen.js`).
            keyboardShouldPersistTaps="handled"
          >
            {/* no "Nearby: N devices" row: the Nearby tab is the place for the room */}

            {/* β.1 — Nearby + Mijn dingen launcher shortcuts removed.
                Nearby lives under the Mij tab; My-things is a seeded screen
                under the Screens tab. */}
            {bootNotice ? (
              <Text style={styles.bootFailed} accessibilityRole="alert" testID="launcher-boot-failed">
                {t(bootNotice.key, bootNotice.params)}
              </Text>
            ) : null}
            {bootNotice?.retry && typeof onRetryBoot === 'function' ? (
              <Pressable onPress={onRetryBoot} accessibilityRole="button" testID="launcher-boot-retry">
                <Text style={styles.bootRetry}>{t('circle.boot_retry')}</Text>
              </Pressable>
            ) : null}
            {/* the way out when trying again does not help (L1115): second, after "Try again" */}
            {bootNotice?.startOver && typeof onStartOver === 'function' ? (
              <Pressable onPress={onStartOver} accessibilityRole="button" testID="launcher-boot-start-over">
                <Text style={styles.bootRetry}>{t('circle.start_over.button')}</Text>
              </Pressable>
            ) : null}
            {storedRefusal ? (
              <Text style={styles.bootFailed} accessibilityRole="alert" testID="launcher-stored-refused">
                {t(storedValueRefusedNotice().key)}
              </Text>
            ) : null}
            {(() => {
              const notice = storeNoticeView(unreadableStores, t);
              return notice ? (
                <Text style={styles.bootFailed} accessibilityRole="alert" testID="launcher-store-notice">
                  {`${notice.text} ${notice.cost}`}
                </Text>
              ) : null;
            })()}
            {storedRefusal && typeof onDismissStoredRefusal === 'function' ? (
              <Pressable onPress={onDismissStoredRefusal} accessibilityRole="button" testID="launcher-stored-refused-ok">
                <Text style={styles.bootRetry}>{t('circle.stored_value_unreadable_ok')}</Text>
              </Pressable>
            ) : null}
            {listPaint === 'empty' ? (
              <>
                <Text style={styles.muted}>{t('circle.empty')}</Text>
                {/* with no circle yet, the window's two choices stand in the empty list itself (web parity) */}
                {circlesAdd && !creating ? <AddRows decl={circlesAdd} onRow={runAddRow} /> : null}
              </>
            ) : (
              renderLauncherGroups(shownNamed, {
                previews, proposalCounts, openCircle, openProposals,
                // β.5 — pin partition + long-press menu wiring.
                pinnedMap, mutedMap, onOpenMenu: openTileMenu,
              }, styles)
            )}
            {/* a circle an admin removed this person from: kept, marked, read-only, until they close it from inside */}
            {removedNamed.map((c) => (
              <View key={`removed-${c.id}`} testID={`circle-launcher-removed-${c.id}`}>
                <LauncherTile circle={c} onOpen={openCircle} />
              </View>
            ))}
            {/* OPBERGEN — the fold: put away (every device) and not on this device (the kring opt-out), each saying which */}
            {foldedNamed.length > 0 ? (
              <View testID="circle-launcher-sight-fold">
                <Pressable onPress={() => setSightFoldOpen((o) => !o)} accessibilityRole="button" testID="circle-launcher-sight-fold-toggle">
                  <Text style={styles.sectionTitle}>{t('circle.launcher.fold', { count: foldedNamed.length })}</Text>
                </Pressable>
                {sightFoldOpen ? foldedNamed.map((c) => (
                  <View key={`sight-${c.id}`} testID={`circle-launcher-folded-${c.id}`}>
                    <LauncherTile circle={c} preview={previews?.[c.id]} pending={Number(proposalCounts?.[c.id]) || 0}
                      isPinned={!!pinnedMap[c.id]} isMuted={!!mutedMap[c.id]} onOpen={openCircle} onProposals={openProposals} onLongPress={openTileMenu} />
                    <Text style={styles.muted}>{t(c.sight === SIGHT.notHere ? 'circle.launcher.not_here' : 'circle.launcher.put_away')}</Text>
                  </View>
                )) : null}
              </View>
            ) : null}

          </ScrollView>
        )}
        {/* Starting a circle opens the RICH 5-step wizard (identity · governance · rules · offerings · tech
            → review) — web parity (2026-07-26). It used to render a bare inline name row, so the wizard we
            built was reachable only through the onboarding handoff and every governance/rules/offerings
            choice silently defaulted. `quickCreateCircle` stays the PROGRAMMATIC create (help circle). */}
        {/* The circle's long-press menu: the shared window, titled with the circle's name, with the rows
            `tileMenuRows` says (Invite, Pin to top, Mute, Put away, Settings, Leave), the same rows as web's. */}
        <PartWindow visible={!!menuCircle} title={menuCircle ? (menuCircle.name || menuCircle.id) : ''}
          onClose={closeTileMenu} testID="circle-launcher-tile-menu">
          {menuCircle ? (() => {
            const cid = menuCircle.id;
            const putAway = sights?.[cid]?.putAway === true;
            const acts = {
              invite: () => openCircleInvite(cid),
              pin: () => onPinCircle(cid),
              mute: () => onMuteCircle(cid),
              'put-away': () => onPutAwayCircle(cid, !putAway),
              settings: () => { setSelected(menuCircle); setView('settings'); },
              leave: () => onLeaveCircle(cid, menuCircle),
            };
            return tileMenuRows(menuCircle, { pinned: !!pinnedMap[cid], muted: !!mutedMap[cid], putAway, notHere: menuCircle.sight === SIGHT.notHere })
              .map((r) => (
                <MenuRow key={r.id} label={t(r.labelKey)} sub={r.subKey ? t(r.subKey) : null} opens={r.opens} danger={r.danger}
                  onPress={() => { closeTileMenu(); acts[r.id](); }} testID={`circle-launcher-tile-menu-${r.id}`} />
              ));
          })() : null}
        </PartWindow>
      </View>
    </WithTabBar>
  );
  })();
  return (
    <>
      {page}
      {scanOverlays}
      {/* the relay question and the invite card are modals too: painted ONCE beside every view (they lived in the
          list and the open circle only, so an invite opened from Vandaag — the wizard's last step — never showed) */}
      {relayQuestionModal}
      {inviteModal}
      {/* the create-circle wizard beside whichever view is up: Vandaag's "Make a circle" set `creating` while the
          wizard was mounted in the circles list only, so on Vandaag the tap did nothing (found walking the phone) */}
      {creating ? (
        <CreateGroupWizardModal
          visible
          callSkill={bundle?.callSkill}
          t={t}
          theme={theme}
          getMyPeerAddr={() => bundle?.agent?.peer?.address ?? null}
          persistPolicy={async (groupId, patch) => {
            await policyStore.update?.(groupId, patch);
            // the founder's first policy, on the lane — AWAITED and flushed: the create is not done until the statement is
            // written (a phone closed right after 'Create' lost it, and a joiner then held the sealed circle as plaintext)
            await circlePolicyLane?.state(groupId).catch(() => {});
            await flushPendingSaves().catch(() => {});
          }}
          // the persona the founder picked says what it discloses in the new circle (the picture resealed here)
          shareFounderRelease={(cid, personaId) => bundle?.shareCircleRelease?.(cid, personaId, { resealMediaForCircle })}
          podConnected={!!getCirclePodWebId()}   // no pod session → the new circle is a normal one
          onClose={() => setCreating(false)}
          onDispatched={(r) => {
            setCreating(false);
            const gid = r?.groupId ?? null;
            if (gid) feedHouseholdRoster({ agent: bundle?.agent, circleId: gid }).catch(() => {});
            load();
            // The code Review promised: the circle's invite, through the one builder the ⋯ menu uses (its relay, its
            // policy) — the wizard's own URL was dropped here, so a new circle closed with nothing to share.
            // THE INVITE IS ON SCREEN AT ONCE, saying it is being made: building it takes a few seconds, and a walk found the
            // bare circle list showing all that time — a tap there opened a circle and the invite then came over it
            if (gid) { setInviteFor({ circleId: gid, pending: true }); openCircleInvite(gid).catch(() => {}); }
          }}
        />
      ) : null}
    </>
  );
}

// β.3 — fixed display order for circle-kind section headers; anything not in
// this list is bucketed under 'other' (last).  Mirrors web circleLauncher.js
// and the values produced by the create wizard + circleModel.normalizeCircle.
const KIND_ORDER = ['household', 'neighbourhood', 'friends'];

/**
 * β.1+β.2+β.3+β.5 — render the circles list:
 *   - β.2 sort by recent activity (preview.ts desc; stable name tiebreak)
 *   - β.5 partition into pinned + unpinned within each section (pins
 *     float to the top of their kind section without escaping it)
 *   - β.3 group by `kind` with section headers (KIND_ORDER then 'other');
 *     when all circles share one kind, headers are skipped (flat list).
 */
function renderLauncherGroups(circles, {
  previews, proposalCounts, openCircle, openProposals = null,
  pinnedMap = {}, mutedMap = {}, onOpenMenu,
}, styles) {
  const sorted = [...circles].sort((a, b) => {
    const ta = previews?.[a.id]?.ts ?? 0;
    const tb = previews?.[b.id]?.ts ?? 0;
    if (tb !== ta) return tb - ta;
    return String(a.name || '').localeCompare(String(b.name || ''));
  });
  // β.5 — partition by pin BEFORE grouping so pinned tiles float to the
  // top of their kind section without escaping it.
  const pinned = sorted.filter((c) => pinnedMap[c.id]);
  const unpinned = sorted.filter((c) => !pinnedMap[c.id]);
  const ordered = [...pinned, ...unpinned];

  const groups = new Map();
  for (const c of ordered) {
    const k = KIND_ORDER.includes(c.kind) ? c.kind : 'other';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(c);
  }
  const orderedKinds = [...KIND_ORDER, 'other'].filter((k) => groups.has(k));
  const showHeaders = orderedKinds.length > 1;
  if (!showHeaders) {
    return ordered.map((c) => (
      <LauncherTile
        key={c.id}
        circle={c}
        preview={previews?.[c.id]}
        pending={Number(proposalCounts?.[c.id]) || 0}
        isPinned={!!pinnedMap[c.id]}
        isMuted={!!mutedMap[c.id]}
        onOpen={openCircle} onProposals={openProposals}
        onLongPress={onOpenMenu}
      />
    ));
  }
  return orderedKinds.map((kind) => (
    <View key={`section-${kind}`} style={styles.section} testID={`circle-launcher-section-${kind}`}>
      <Text style={styles.sectionTitle}>{t(`circle.kind.${kind}`)}</Text>
      {groups.get(kind).map((c) => (
        <LauncherTile
          key={c.id}
          circle={c}
          preview={previews?.[c.id]}
          pending={Number(proposalCounts?.[c.id]) || 0}
          isPinned={!!pinnedMap[c.id]}
          isMuted={!!mutedMap[c.id]}
          onOpen={openCircle} onProposals={openProposals}
          onLongPress={onOpenMenu}
        />
      ))}
    </View>
  ));
}

/** Single circle tile (extracted in β.3 so grouped + flat paths share it). */
function LauncherTile({ circle: c, preview, pending, isPinned = false, isMuted = false, onOpen, onLongPress, onProposals = null }) {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  // THE SHARED ROW (Circles and Contacts are one kind of list, web parity): the initial on the circle's tint, the
  // name, one line (the removal, the leave on its way, what was said last, the member count: `circleRowView`), the
  // unread count. What only a circle has (removed mark, proposals, pin) follows.
  const row = circleRowView(c, { preview }, t);
  return (
    <ListRow
      row={row}
      tint={circleTint(c.id)}
      unreadLabel={t('circle.tile_unread', { count: row.unread })}
      lineLines={c.removed ? 3 : 1}
      style={[isPinned && styles.tilePinned, c.removed && styles.tileRemoved]}
      onPress={() => onOpen(c)}
      onLongPress={typeof onLongPress === 'function' ? () => onLongPress(c) : undefined}
      testID={`circle-tile-${c.id}`}
    >
      {c.removed ? <Text style={styles.tileRemovedMark} testID={`circle-tile-removed-${c.id}`}>{t('circle.membership.removed_mark')}</Text> : null}
      {pending > 0 ? (
        <Pressable
          style={styles.tileProposals}
          onPress={onProposals ? () => onProposals(c) : undefined}
          disabled={!onProposals}
          accessibilityRole="button"
          accessibilityLabel={t('circle.tile_proposals', { count: pending })}
          testID={`circle-tile-proposals-${c.id}`}
        >
          <Text style={styles.tileProposalsText}>{pending}</Text>
        </Pressable>
      ) : null}
      {isPinned ? (
        <Text
          style={styles.tilePinIndicator}
          accessibilityElementsHidden
          testID={`circle-tile-pin-${c.id}`}
        >
          {'\u{1F4CC}'}
        </Text>
      ) : null}
      {/* Defensively reference `isMuted` so the tile component reads the
          prop (consumers visualize muted state via the menu's Unmute
          label; a tile-level dim is a follow-up polish). */}
      {isMuted ? null : null}
    </ListRow>
  );
}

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
  // S4 — seed a sealed circle's group-key roster with members who joined before the producer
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
  // C15 — a CHAT projection: the log's silent system lane (the `roster-updated` pull-me and
  // friends) never surfaces here; the cross-circle Stream tab is the firehose. Web parity.
  // The conversation shows what THIS circle chose — its admin setting, else its template's, else the
  // permissive default (`conversationKinds.js`, web≡mobile). A filter, never a data change: turning a kind
  // back on brings its history with it.
  // Decision 3 (2026-07-29) — read both fields from the POLICY, which is where a create now writes them.
  // They were only ever read off the circle record, where nothing put them, so every circle resolved to
  // the permissive default no matter which template made it (S3/J-CW3). The circle record is still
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
  // D1 — `screenReloadTick` bumps after a quickActions tap to re-rank.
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
          // D1 — policy + actionFrequency feed the quickActions block. The block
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

  // E2 — run a bulk route ("/done all") over the most-recent listing's items (web≡mobile parity via the shared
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

// Compose the network sources ONCE. netinfo lives behind its own subpath because it imports a native
// module; if the binary predates it, `require` throws and we fall back to AppState alone rather than
// failing to render the screen.
let _netSource = null;
function subscribeToNetworkChange(fn) {
  if (!_netSource) {
    let netinfo = null;
    // Ask the native side FIRST: on a binary that predates the module, requiring the JS package throws at
    // module load, and Metro's dev overlay reports that throw on every open of Nearby even though it is
    // caught here (seen on a phone with an older APK, 2026-08-30). A missing native module is simply
    // "no network-change signal" — the AppState source alone.
    if (NativeModules?.RNCNetInfo) {
      try {
        // eslint-disable-next-line global-require
        netinfo = require('@onderling/react-native/netinfo').subscribeToNetInfo;
      } catch { netinfo = null; }
    }
    _netSource = netinfo ? combineSources([subscribeAppState, netinfo]) : subscribeAppState;
  }
  return _netSource(fn);
}


// Owns the connection-point store: hydrate from storage, fold in the OLD single-relay setting, and hold
// the remove-confirmation state. The store itself decides everything; this is lifecycle only.
function ConnectionPointsHost({ bundle, setRelay, onBack }) {
  const [points, setPoints] = useState([]);
  // NKN on this screen (contactNkn.js `nknSettingsState`, web parity): from the agent's one view
  const [nkn, setNknState] = useState(null);
  const loadNkn = useCallback(async () => {
    let view = null;
    try { view = await bundle?.callSkill?.('household', 'getNknChoices', {}); } catch { view = null; }
    setNknState(nknSettingsState(view));
  }, [bundle]);
  useEffect(() => { loadNkn(); }, [loadNkn]);
  const setNkn = useCallback(async (scope, choice) => {
    const args = nknSettingsArgs({ scope, choice });
    if (!args) return;
    try { await bundle?.callSkill?.('household', 'setNknChoice', args); } catch { /* the view below says what holds */ }
    await loadNkn();
  }, [bundle, loadNkn]);
  const [removing, setRemoving] = useState(null);
  const [addError, setAddError] = useState(null);
  // Which points have a socket RIGHT NOW. The store remembers; only the agent knows, and since
  // 2026-09-08 it knows about several at once. Re-read whenever the list changes or an add lands.
  const [relays, setRelays] = useState([]);
  const [circleIds, setCircleIds] = useState([]);
  const [circleNames, setCircleNames] = useState({});   // this device's names, so the "Carries:" line names circles
  const storeRef = useRef(null);
  const readRelays = useCallback(() => {
    try { setRelays(bundle?.agent?.relays?.list?.() ?? []); } catch { setRelays([]); }
    // the circles, so each point names the ones riding it now (withRiddenCircles), not only those recorded at a join
    Promise.resolve(bundle?.callSkill?.('pinboard', 'listMyCircles', {}))
      .then((r) => { setCircleIds(Array.isArray(r?.circles) ? r.circles : []); setCircleNames(r?.names && typeof r.names === 'object' ? r.names : {}); })
      .catch(() => {});
    loadNkn();   // "nobody can reach you" follows an added or removed point: the agent's one view is read again
  }, [bundle, loadNkn]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const io = phoneConnectionPointsIo(AsyncStorage);
      const initial = await io.load();
      const store = createConnectionPoints({ initial, save: (v) => { io.save(v); } });
      // Non-destructive: the old key still drives what boot connects to, so this seeds the list from it
      // rather than replacing it — and marks it live, because it IS the connection this device has.
      try { adoptExistingRelay({ relayUrl: await resolveMobileRelayUrl(), points: store }); } catch { /* best-effort */ }
      if (!alive) return;
      storeRef.current = store;
      store.subscribe(setPoints);
      setPoints(store.list());
      readRelays();
    })();
    return () => { alive = false; };
  }, [readRelays]);

  // Record it, then dial it. Both halves are reported: a point that is listed but not connected is a
  // different (and recoverable) state from one that was never accepted at all.
  const addByHand = useCallback(async (url) => {
    // the one way a point is taken up by hand (shared: connectionPoints.js `takeUpPointByHand`, web twin
    // addRelayByHand): listed in this screen's store, then with no relay yet it becomes the relay through the
    // launcher's set-relay, else it is added beside it and the circle addresses are registered again
    const bag = await phonePointTakeUp(bundle, AsyncStorage, { setRelay });
    const r = await takeUpPointByHand(url, { ...bag, points: storeRef.current }, { onListed: () => setAddError(null) });
    setAddError(r.errorKey);
    readRelays();
  }, [bundle, setRelay, readRelays]);

  // the points as shown: the "Carries:" line and the remove warning both read this one list (L1405)
  const shown = withRiddenCircles(points, { circleIds, relays, relaysOf: (cid) => bundle?.agent?.relaysFor?.(cid) ?? null });
  return (
    <ConnectionPointsScreen
      points={shown}
      relays={relays}
      nameOf={(cid) => circleNames?.[cid] ?? null}
      agentUp={!!bundle?.agent}
      onBack={onBack}
      onAdopt={(url) => storeRef.current?.adopt(url)}
      onRemove={(url) => setRemoving({ url, ...storeRef.current?.impactOfRemoving(url, shown) })}
      onCancelRemove={() => setRemoving(null)}
      // Removing DISCONNECTS. Leaving the socket open on a point the person just deleted is the list
      // claiming one thing while the transport does another — the disagreement this screen exists to end.
      onConfirmRemove={(url) => {
        storeRef.current?.remove(url); setRemoving(null);
        // the removed point was the saved relay setting: empty it, or the device still "knows" a relay it was told to forget
        const forget = (async () => {
          const saved = await asyncStorageRelayIo(AsyncStorage).load();
          if (removingForgetsRelaySetting({ url, saved })) await saveRelaySetting(bundle, '', AsyncStorage);
        })();
        Promise.all([forget, Promise.resolve(bundle?.agent?.relays?.remove?.(url))])
          .catch(() => { /* the point is gone either way */ })
          .then(readRelays);
      }}
      onAdd={bundle?.agent?.addRelay ? addByHand : null}
      addError={addError}
      removing={removing}
      nkn={nkn}
      onSetNkn={setNkn}
    />
  );
}

// Connection points (Nearby step I). A projector over `createConnectionPoints` — the shared store makes
// every decision; this draws it.
//
// The one thing it must get right is the removal warning: "cut off" and "still reachable another way" are
// two separate statements, never one merged list of affected circles. Merging them is how someone clicks
// through the warning that mattered.
function ConnectionPointsScreen({
  points = [], relays = [], agentUp = false, onBack, onAdopt, onRemove, onConfirmRemove, onCancelRemove, removing,
  onAdd = null, addError = null, nkn = null, onSetNkn = null, nameOf = null,
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();   // clear the status bar so the header bar is fully tappable
  const styles = useMemo(() => makeStyles(theme, insets), [theme, insets]);
  return (
    <View style={styles.page} testID="circle-points">
      {/* the page header (the shared part): back to Settings › Connection, where its door is */}
      <ScreenHeader back={typeof onBack === 'function' ? { label: t('circle.settings_home.connection'), onBack } : null}
        title={t('circle.nearbyScreen.points_title')} testID="circle-points-header" backTestID="circle-points-back" />
      <Text style={styles.muted}>{t('circle.nearbyScreen.points_intro')}</Text>
      {points.length === 0 ? (
        <Text style={styles.muted}>{t('circle.nearbyScreen.points_empty')}</Text>
      ) : (
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.list}>
          {points.map((point) => (
            <View key={point.url} style={styles.row} testID={`point-${point.url}`}>
              <Text style={styles.rowName}>{point.url}</Text>
              {/* Since 2026-09-08 a device is on its OWN relay and on every relay its kringen ride, all at
                  once — the line says which is yours, which are also connected, and which are not. A POD
                  has no socket at all; it gets its own line + the host-sees disclosure instead. */}
              {point.kind === 'pod' ? (
                <>
                  <Text style={styles.rowMeta} testID={`point-live-${point.url}`}>
                    {t('circle.nearbyScreen.point_kind_pod')}
                  </Text>
                  <Text style={styles.rowMeta}>{t('circle.nearbyScreen.point_pod_host_sees')}</Text>
                </>
              ) : (
                <Text style={styles.rowMeta} testID={`point-live-${point.url}`}>
                  {t(POINT_STATUS_LABELS[pointStatus(point, relays, { agentUp })])}
                </Text>
              )}
              <Text style={styles.rowMeta}>
                {t(POINT_SOURCE_LABELS[point.source] ?? POINT_SOURCE_LABELS.manual)}
              </Text>
              <Text style={styles.rowMeta}>
                {pointCarriesLine(point, { nameOf, t })}
              </Text>
              <View style={styles.nearbyActions}>
                {!point.adopted ? (
                  <Pressable onPress={() => onAdopt?.(point.url)} accessibilityRole="button" testID={`point-adopt-${point.url}`} style={styles.nearbyAction}>
                    <Text style={styles.nearbyActionText}>{t('circle.nearbyScreen.point_adopt')}</Text>
                  </Pressable>
                ) : null}
                <Pressable onPress={() => onRemove?.(point.url)} accessibilityRole="button" testID={`point-remove-${point.url}`} style={styles.nearbyAction}>
                  <Text style={styles.nearbyActionText}>{t('circle.nearbyScreen.point_remove')}</Text>
                </Pressable>
              </View>
              {removing?.url === point.url ? (
                <View style={styles.nearbyBannerAlert} accessibilityRole="alert" testID={`point-impact-${point.url}`}>
                  {/* each circle by its name, as the "Carries:" line gives it (connectionPoints.js), never its id */}
                  {pointRemoveImpactLines(removing, { nameOf, t }).cutOff ? (
                    <Text style={styles.rowName} testID="point-impact-cutoff">
                      {pointRemoveImpactLines(removing, { nameOf, t }).cutOff}
                    </Text>
                  ) : null}
                  {pointRemoveImpactLines(removing, { nameOf, t }).stillOk ? (
                    <Text style={styles.rowMeta}>
                      {pointRemoveImpactLines(removing, { nameOf, t }).stillOk}
                    </Text>
                  ) : null}
                  {removing.wasActive ? (
                    <Text style={styles.rowName}>{t('circle.nearbyScreen.remove_was_active')}</Text>
                  ) : null}
                  {!removing.losesReachability?.length && !removing.stillReachable?.length && !removing.wasActive ? (
                    <Text style={styles.rowMeta}>{t('circle.nearbyScreen.remove_nothing')}</Text>
                  ) : null}
                  <View style={styles.nearbyActions}>
                    <Pressable onPress={() => onConfirmRemove?.(point.url)} accessibilityRole="button" testID="point-confirm" style={styles.nearbyAction}>
                      <Text style={styles.nearbyActionText}>{t('circle.nearbyScreen.remove_confirm')}</Text>
                    </Pressable>
                    <Pressable onPress={onCancelRemove} accessibilityRole="button" testID="point-cancel" style={styles.nearbyAction}>
                      <Text style={styles.nearbyActionText}>{t('circle.nearbyScreen.remove_cancel')}</Text>
                    </Pressable>
                  </View>
                </View>
              ) : null}
            </View>
          ))}
        </ScrollView>
      )}
      <AddRelayForm styles={styles} onAdd={onAdd} addError={addError} />
      {/* NKN on this screen (web parity: circleConnectionPoints' NKN section): this profile always, my own devices */}
      {nkn && typeof onSetNkn === 'function' ? (
        <View style={styles.nearbyBanner} testID="points-nkn">
          <Text style={styles.rowName}>{t('circle.nkn.settings_title')}</Text>
          {nkn.nobodyCanReach ? <Text style={styles.rowMeta} testID="points-nkn-nobody">{t('circle.vandaag.onboarding_reach_nobody')}</Text> : null}
          <Pressable onPress={() => onSetNkn('persona', nkn.personaAlways ? 'off' : 'always')} accessibilityRole="switch" accessibilityState={{ checked: nkn.personaAlways === true }} testID="points-nkn-always" style={styles.nearbyAction}>
            <Text style={styles.nearbyActionText}>{`${nkn.personaAlways ? '☑' : '☐'} ${t('circle.nkn.settings_persona')}`}</Text>
          </Pressable>
          <Text style={styles.rowMeta}>{t('circle.nkn.settings_own_devices')}</Text>
          <View style={styles.nearbyActions}>
            {CONTACT_NKN_CHOICES.map((c) => (
              <Pressable key={c} onPress={() => onSetNkn('ownDevices', c)} accessibilityRole="radio" accessibilityState={{ checked: nkn.ownDevices === c }} testID={`points-nkn-own-${c}`} style={styles.nearbyAction}>
                <Text style={styles.nearbyActionText}>{`${nkn.ownDevices === c ? '● ' : ''}${t(`circle.nkn.choice_${c}`)}`}</Text>
              </Pressable>
            ))}
          </View>
          {nkn.ownDevicesEnded ? <Text style={styles.rowMeta}>{t('circle.nkn.settings_own_ended')}</Text> : null}
        </View>
      ) : null}
    </View>
  );
}

/**
 * Add a relay by hand — for someone running their own box, or handed one by a friend (web parity).
 *
 * It ADDS: the device stays on the relays it is already on. That is worth saying out loud in the hint,
 * because the old model was one relay that a new one replaced, and that is what people expect.
 */
function AddRelayForm({ styles, onAdd, addError }) {
  const [value, setValue] = useState('');
  if (typeof onAdd !== 'function') return null;
  return (
    <View style={styles.row} testID="point-add">
      <Text style={styles.rowName}>{t('circle.nearbyScreen.point_add_title')}</Text>
      <Text style={styles.rowMeta}>{t('circle.nearbyScreen.point_add_hint')}</Text>
      <ThemedTextInput
        style={styles.nearbyInput}
        value={value}
        onChangeText={setValue}
        placeholder={t('circle.nearbyScreen.point_add_placeholder')}
        autoCapitalize="none"
        autoCorrect={false}
        testID="point-add-input"
      />
      {addError ? (
        <Text style={styles.rowName} accessibilityRole="alert" testID="point-add-error">{t(addError)}</Text>
      ) : null}
      <View style={styles.nearbyActions}>
        <Pressable
          onPress={() => onAdd(value.trim())}
          accessibilityRole="button"
          testID="point-add-submit"
          style={styles.nearbyAction}
        >
          <Text style={styles.nearbyActionText}>{t('circle.nearbyScreen.point_add_button')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

// Host for the Nearby screen: owns the controller's lifecycle so the screen component stays a projector.
//
// Mounting is what makes the device discoverable and unmounting is what stops it, which is rule (c) — and
// it is deliberately tied to the React lifecycle rather than to a button, because the failure mode is a
// user who *thinks* they left. Navigating away, backgrounding, or a crash mid-render all unmount, and all
// must stop the announcement.
function NearbyScreenHost({ bundle, heldSelves = [], selvesOn = ['default'], onBack, onAction, onJoinInvite, onOpenContact = null, circles = [], onOpenCircle = null }) {
  // the circles this phone is in, read by the screen at each model (the screen itself is made once per bundle)
  const inCirclesRef = useRef(circles);
  inCirclesRef.current = circles;
  const [model, setModel] = useState(null);
  // WHO THIS DEVICE ENTERS THE ROOM AS — the switcher's set decides (nearbyIdentity.js); several ticked: the last answer
  // here, else the one question. The bundle's face reads it through the getter handed in here.
  const [roomPick, setRoomPick] = useState(() => readNearbySelf());
  const roomR = useMemo(() => nearbyRoomSelf({ active: selvesOn, held: heldSelves, remembered: roomPick }), [selvesOn, heldSelves, roomPick]);
  // the general persona's handle, as the room sees it ("Je verschijnt hier als …"), read when the room opens
  const [roomHandle, setRoomHandle] = useState(null);
  useEffect(() => {
    let alive = true;
    Promise.resolve(bundle?.callSkill?.('pinboard', 'getMyProfile', {})).then((p) => { if (alive) setRoomHandle(p?.entry?.handle ?? null); }).catch(() => {});
    return () => { alive = false; };
  }, [bundle]);
  const roomView = useMemo(() => nearbyRoomSelfView(roomR, heldSelves, { handle: roomHandle }), [roomR, heldSelves, roomHandle]);
  useEffect(() => {
    bundle?.setNearbyRoomSelf?.(() => roomSelfFor(roomR, heldSelves));   // asking is a state: no face until the answer
  }, [bundle, roomR, heldSelves]);
  const pickRoomSelf = useCallback((id) => {
    writeNearbySelf(id); setRoomPick(id);
    Promise.resolve(bundle?.nearbyRoom?.announceFace?.()).catch(() => {});
    Promise.resolve(bundle?.nearbyIdentity?.getDrivers?.()).catch(() => {});   // weighed as the new self
  }, [bundle]);
  // the room self's level, read from ITS disclosure — re-read whenever the self changes
  const [roomLevel, setRoomLevel] = useState(null);
  // the once-per-self-per-device question ("what may this room see of you?"), while it is open
  // the first-time wizard while it is open: `{step, notice}` (`nearbyWizardPress` moves it), or null
  const [wizard, setWizard] = useState(null);
  // THE FIRST OPEN on this device: the introduction's Nearby words under the title, for this open (marked seen at once;
  // shared decision `nearbyFirstOpenIntro`, the mark one of the first-run flags, web parity)
  const [intro, setIntro] = useState(null);
  useEffect(() => {
    let live = true;
    const flags = createOnboardingFlags(asyncStorageOnboardingIo(AsyncStorage));
    flags.isNearbyIntroSeen().then((seen) => {
      const shown = nearbyFirstOpenIntro({ seen });
      if (!live || !shown) return;
      setIntro(shown);
      flags.markNearbyIntroSeen();
    }).catch(() => {});
    return () => { live = false; };
  }, []);
  // whether the room self chose a level — read by the screen's `levelChosen` port (sync), so kept in a ref;
  // until it is true the device is never announced
  const roomLevelSetRef = useRef(false);
  const screenRef = useRef(null);
  // which self the level is for: null while the room still asks who enters
  const roomSelfId = useMemo(() => { const s = roomSelfFor(roomR, heldSelves); return s?.asking ? null : (s?.id ?? null); }, [roomR, heldSelves]);
  const levelSelfRef = useRef(roomSelfId);
  useEffect(() => {
    let live = true;
    // fail closed on a self switch: the old self's choice does not carry over — unlisted until the new self's level is read
    if (levelSelfRef.current !== roomSelfId) {
      levelSelfRef.current = roomSelfId;
      roomLevelSetRef.current = false;
      screenRef.current?.levelChanged?.();
    }
    (async () => {
      const st = (await bundle?.nearbyIdentity?.levelState?.()) ?? null;
      if (!live || !st) return;
      setRoomLevel(st.level);
      roomLevelSetRef.current = st.set === true;
      screenRef.current?.levelChanged?.();
      const asked = roomSelfId ? await readNearbyAsked(roomSelfId) : true;
      const fu = nearbyFirstUse({ self: roomSelfId ? { id: roomSelfId } : { asking: true }, asked, levelSet: st.set });
      if (fu.mark) markNearbyAsked(roomSelfId);
      if (live && fu.ask) setWizard((w) => w ?? { step: 1 });   // an open wizard stays open (a self picked in step 1 re-reads the level)
    })().catch(() => {});
    return () => { live = false; };
  }, [bundle, roomR, roomSelfId]);
  const changeLevel = useCallback(async (v) => {
    const w = await bundle?.nearbyIdentity?.setLevel?.(v);
    if (!w?.ok) { setNotice({ key: 'level_not_set' }); return { ok: false }; }
    setRoomLevel(v);
    roomLevelSetRef.current = true;
    screenRef.current?.levelChanged?.();   // chosen now: announced, unless the person went quiet
    if (roomSelfId) markNearbyAsked(roomSelfId);   // a chosen level answers the first-time question too
    // Same as web: a face that resolves to nothing is announced as a retraction, and the person is
    // told, because "handle" with no handle looks exactly like "Nobody" from the inside.
    const r = await bundle?.nearbyRoom?.announceFace?.();
    setNotice(faceNoticeFor({ choice: v, result: r }));
    return { ok: true };
  }, [bundle, roomSelfId]);
  // View state, not model state: whether THIS device currently has a text box open says nothing about
  // the room. `answering` holds the ask id being replied to.
  const [composing, setComposing] = useState(false);
  const [answering, setAnswering] = useState(null);
  const [notice, setNotice] = useState(null);

  const screen = useMemo(() => createNearbyScreen({
    ...(bundle?.nearbyRoom?.screenDeps?.() ?? {}),
    allows:             readNearbyAllows(),   // per device, kept across opens
    control:            bundle?.discoverability ?? null,
    roomKey:            bundle?.nearbyRoomKey ?? null,   // the key spoken on the LAN while in the room
    radio:              { get: readNearbyRadio, set: writeNearbyRadio },   // the persisted radio switch
    subscribeToPeers:   bundle?.nearbyPeers ? (fn) => bundle.nearbyPeers.subscribe(fn) : null,
    subscribeToNetwork: (fn) => subscribeToNetworkChange(fn),
    // an ask is weighed against THE ROOM SELF's drivers (on this device, never sent); the shared-skills line shows its offerings
    getDrivers:         () => (bundle?.nearbyIdentity ? bundle.nearbyIdentity.getDrivers() : Promise.resolve({})),
    mySkills:           () => bundle?.nearbyIdentity?.mySkills?.() ?? [],
    roomLevel:          () => (bundle?.nearbyIdentity ? bundle.nearbyIdentity.level() : Promise.resolve('none')),   // `none` sends no card
    levelChosen:        () => roomLevelSetRef.current,
    t,
    // Only what this host can actually carry out today. `request-join` needs the ask/invite exchange
    // (Nearby steps F + H) and is deliberately NOT offered until it works.
    supportedActions:   ['invite-to-circle', 'open-shared-circle'],
    isInCircle:         (id) => (inCirclesRef.current ?? []).some((c) => c?.id === id),
    onError: (err, phase) => console.warn(`[nearby] ${phase}:`, err?.message ?? err),
  }), [bundle]);

  screenRef.current = screen;
  useEffect(() => {
    const off = screen.subscribe(setModel);
    screen.open();
    // the room self's offerings, read on open, so the shared-skills line has them before any ask arrives
    bundle?.nearbyIdentity?.getDrivers?.().then(() => setModel(screen.model())).catch(() => {});
    return () => { off(); screen.close(); };
  }, [screen]);
  // Backgrounding stops advertising. The screen stays mounted when the app goes to the background,
  // so nothing closed the session and the phone kept announcing for as long as it was in a pocket (wire
  // check, 2026-08-30). The room is "while this screen is open" — a screen you cannot see is not open.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') screen.open();
      else if (state === 'background' || state === 'inactive') screen.close();
    });
    return () => { try { sub?.remove?.(); } catch { /* best-effort */ } };
  }, [screen]);
  // An answer to MY ask stays in the room: the shared screen re-reads (screenDeps) and shows it under the ask.
  // 'deel je kaart' on an answer: the one way from the room to a contact (the press goes down with it)
  const shareCard = useCallback(async (from, event) => {
    const r = await bundle?.nearbyRoom?.shareReach?.(from, { wantBack: true, press: { trigger: 'chip', event: event ?? null } });
    setNotice(reachShareNotice(r));   // shared, or why not (a refused share is said, never silent)
  }, [bundle]);
  // Accept on a card the contact door held: the request's own accept; the thread then opens as for any card taken
  const acceptCard = useCallback(async (from, event) => {
    const r = await bundle?.nearbyRoom?.acceptCardAtDoor?.(from, { press: { trigger: 'held-accept', event: event ?? null } });
    setNotice(r?.ok || r?.gone ? null : { key: 'card_at_door_failed' });   // a request already gone just leaves
  }, [bundle]);

  const lastAsk = useRef(null);
  const submitAsk = useCallback(async (text) => {
    const r = await screen.askRoom({ text });
    setComposing(false);
    // Names the REAL reach — "asked 3 of 5 nearby" — rather than implying the whole room heard it; the
    // line then follows the receipts ("heard by 2 of 5") as they come in.
    lastAsk.current = r.ok ? { id: r.ask?.id ?? null, peers: r.peers } : null;
    // a refusal the controller can name (hidden from the room) says so; any other says the ask lapsed
    // sent: the screen's own words for the reach, and who it missed and why (`askReachNotice`, web parity)
    setNotice(r.ok ? r.notice : { key: r.notice ?? 'ask_expired' });
  }, [screen]);
  useEffect(() => {
    const sub = bundle?.nearbyRoom?.subscribeToHeard;
    if (typeof sub !== 'function') return undefined;
    return sub(({ msgId, heard }) => {
      if (lastAsk.current && msgId === lastAsk.current.id) setNotice({ key: 'ask_heard', vars: { heard, peers: lastAsk.current.peers } });
    });
  }, [bundle]);

  const submitAnswer = useCallback(async (text) => {
    const askId = answering;
    setAnswering(null);
    const r = await screen.answer(askId, text);
    if (!r.ok) { setNotice({ key: 'ask_expired' }); return; }
    // Say plainly what just happened: answering is the disclosure. The answer stays in the room: no thread opens.
    setNotice({ key: 'answer_sent' });
  }, [screen, answering]);

  const askAction = useCallback((action, ask) => {
    if (action === 'dismiss-ask') { screen.dismissAsk(ask?.id); return; }
    if (action === 'answer-ask')  { setNotice(null); setAnswering(ask?.id ?? null); }
  }, [screen]);

  // one press in the first-time wizard: what it writes is the shared rule (`nearbyWizardPress`, as on web), through this host's acts
  const wizardPress = useCallback(async (press, input) => {
    const r = await nearbyWizardPress(wizard ?? { step: 1 }, press, input, {
      now: { level: roomLevel, visibility: screen?.visibility?.() ?? null },
      setLevel: (l) => changeLevel(l),
      setQuiet: (q) => screen?.setQuiet?.(q),
      setRadio: (v) => screen?.setRadio?.(v),
      markAsked: () => { if (roomSelfId) markNearbyAsked(roomSelfId); },
      setAllow: (key, value) => { screen.setAllow(key, value); writeNearbyAllows(screen.model().allows); },
      showCard: (fields) => screen.showCard(fields),
      // the card's name names a persona that has none; the room is told the new face (the decision: nearbyIdentity.js)
      nameSelf: async (label) => {
        const r = await bundle?.nearbyIdentity?.nameRoomSelf?.(label);
        if (r?.ok) setRoomHandle(r.name);   // the room's "you appear as" says it now
        return r;
      },
      announceFace: () => bundle?.nearbyRoom?.announceFace?.(),
      // the card reaches the room in its own time; its outcome is the card editor's notice, as on web
      cardShown: (r) => setNotice(r.ok ? { key: 'card_shown', vars: { sent: r.sent, peers: r.peers } } : { key: r.notice ?? 'ask_expired' }),
    });
    setWizard(r.done ? null : { step: r.step, notice: r.notice ?? null });
    if (r.done) setIntro((i) => nearbyIntroAfter(i, 'wizard-done'));   // the note explained the wizard: it goes with it
  }, [wizard, screen, roomLevel, changeLevel, roomSelfId, bundle]);

  // the gear menu's "how you are here": one shared rule for what each choice writes (`nearbyHereChoose`, as on web)
  const hereChoose = useCallback(async (choice) => {
    const r = await nearbyHereChoose(choice, { level: roomLevel, visibility: screen?.visibility?.() ?? null }, {
      setLevel: (l) => changeLevel(l),   // writes the level, announces the face, answers the first-use question
      setQuiet: (q) => screen?.setQuiet?.(q),
      setRadio: (v) => screen?.setRadio?.(v),
    });
    if (!r.ok && r.reason !== 'level_not_set') setNotice({ key: 'level_not_set' });   // changeLevel says its own
  }, [screen, roomLevel, changeLevel]);

  const toggleAllow = useCallback((key, value) => { screen.setAllow(key, value); writeNearbyAllows(screen.model().allows); setNotice(null); }, [screen]);

  const submitCard = useCallback(async (fields) => {
    const r = await screen.showCard(fields);
    // Names the real reach, like an ask — "shown to 3 of 5" rather than "saved".
    setNotice(r.ok ? { key: 'card_shown', vars: { sent: r.sent, peers: r.peers } } : { key: r.notice ?? 'ask_expired' });
  }, [screen]);

  const say = useCallback(async (text) => {
    const r = await screen.say(text);
    if (r?.notice) setNotice({ key: r.notice });   // refused while hidden: say why
  }, [screen]);

  // Joining a broadcast invite runs the SAME join as a scanned QR — the host hands the uri to the existing
  // wizard rather than to anything new, which is the point of step H.
  // a join landing (the circle list changed under the open room): the offer re-reads whether this phone is in it
  useEffect(() => { screenRef.current?.refresh?.(); }, [circles]);
  const inviteAction = useCallback((action, invite) => {
    if (action === 'open-joined-circle') { if (invite?.circleId) onOpenCircle?.(invite.circleId); return; }
    if (action !== 'join-published-circle' || !invite?.uri) return;
    onJoinInvite?.(invite.uri);
  }, [onJoinInvite, onOpenCircle]);

  return (
    <NearbyScreen
      model={model}
      roomView={roomView}
      onPickRoomSelf={pickRoomSelf}
      onBack={onBack}
      onAction={onAction}
      onAskAction={askAction}
      onShareCard={shareCard}
      onAcceptCard={acceptCard}
      // a tap on a person (the model's `row.tap`): a contact's thread; else how to reach them
      onPersonTap={(tap) => { if (tap?.kind === 'contact') onOpenContact?.(tap); else setNotice(tap?.notice ?? null); }}
      onToggleAllow={toggleAllow}
      onSubmitCard={submitCard}
      onPrefillCard={() => bundle?.nearbyIdentity?.cardPrefill?.() ?? Promise.resolve({})}
      onSay={say}
      onInviteAction={inviteAction}
      level={roomLevel}
      onLevelChange={changeLevel}
      wizard={wizard ? { ...wizard, onPress: wizardPress } : null}
      intro={intro}
      // the intro's close mark: gone at once (it stayed until another tab and back)
      onIntroClose={() => setIntro((i) => nearbyIntroAfter(i, 'close'))}
      onSetQuiet={(v) => screen?.setQuiet?.(v)}
      onSetRadio={(v) => screen?.setRadio?.(v)}
      onHereChoose={hereChoose}
      onIntroAgain={() => setWizard({ step: 1 })}
      onCompose={() => { setNotice(null); setComposing(true); }}
      composing={composing}
      answering={!!answering}
      answeringAsk={answering ? (model?.asks?.find?.((e) => e?.ask?.id === answering)?.ask ?? null) : null}
      notice={notice}
      onSubmitAsk={submitAsk}
      onSubmitAnswer={submitAnswer}
      onCancel={() => { setComposing(false); setAnswering(null); }}
    />
  );
}

// Nearby screen. Renders the model `createNearbyScreen` produces — the same model the
// web renderer draws (invariant 2), so the two cannot drift on what proximity entitles a stranger to.
// Self-contained so vitest can target it without the RN test renderer.
//
// Step E added two things the row list could not say:
//   • a VISIBILITY banner — what the device is actually doing, from the transports rather than from what
//     the screen asked for. The disagreement case ("hidden" but still announcing) outranks the rest.
//   • per-row ACTIONS, already decided on the row by `nearbyActions`. This renderer only labels them.

// `NEARBY_ACTION_LABELS` + `nearbyStateLine` are imported from the basis app above — one definition,
// so web and mobile cannot drift on what a row offers or on when the "still visible" warning fires.
/**
 * What the room self offers, as a switch that copies it into the card as chips the person can remove (a prefill they
 * see, never derived at send); nothing offered yet says where an offer is made. `value` is `{showOffers, tags}` or null.
 * The same piece in the wizard's second step and the card editor (web: `offersPicker` in circleNearby.js).
 */
function NearbyOffersPicker({ spec, value, onChange, styles }) {
  if (!spec?.list) return <Text style={styles.muted} testID="nearby-offers-none">{t(spec?.noneKey ?? 'circle.nearbyScreen.wizard2_no_offers')}</Text>;
  const on = value?.showOffers === true;
  const tags = Array.isArray(value?.tags) ? value.tags : spec.list;
  return (
    <View>
      <Pressable onPress={() => onChange({ showOffers: !on, tags })} accessibilityRole="switch" accessibilityState={{ checked: on }} testID="nearby-offers" style={styles.nearbyAction}>
        <Text style={styles.nearbyActionText}>{(on ? '● ' : '○ ') + t(spec.key, spec.vars)}</Text>
      </Pressable>
      {on ? (
        <View style={styles.nearbyActions}>
          {tags.map((tag) => (
            <Pressable key={tag} accessibilityRole="button" accessibilityLabel={t('circle.mij.driver_remove', { what: tag })} testID={`nearby-offer-chip-${tag}`} style={styles.nearbyAction}
              onPress={() => onChange({ showOffers: true, tags: tags.filter((x) => x !== tag) })}>
              <Text style={styles.nearbyActionText}>{`${tag} ×`}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/**
 * Nearby the first time: the three steps of `nearbyWizardStep` (shared with web), painted; a press goes to the host with
 * what the step's fields hold, and the host runs `nearbyWizardPress`. The fields are view state, kept per step.
 */
function NearbyWizard({ wizard, roomView = null, offers = [], chat = false, onPickRoomSelf = null, onPrefillCard = null, styles }) {
  const theme = useTheme();
  const spec = nearbyWizardStep(wizard.step, { selfView: roomView, offers, chat });
  const [label, setLabel] = useState('');
  const [line, setLine] = useState('');
  const [offerPick, setOfferPick] = useState(null);
  const [chatOn, setChatOn] = useState(spec.chat?.on === true);
  useEffect(() => {
    if (spec.step !== 2 || typeof onPrefillCard !== 'function') return;
    let live = true;
    Promise.resolve(onPrefillCard()).then((got) => {
      if (live && typeof got?.label === 'string' && got.label) setLabel((v) => v || got.label.slice(0, 40));
    }).catch(() => {});
    return () => { live = false; };
  }, [spec.step, onPrefillCard]);
  const nameOf = (c) => (c.nameKey ? t(c.nameKey) : c.name);
  const shown = (c) => (c.labelKey ? t(c.labelKey, c.labelVars) : nameOf(c));
  const selfName = (() => { const c = spec.selves?.find((x) => x.id === spec.selected) ?? spec.selves?.[0]; return c ? nameOf(c) : ''; })();
  const primary = { backgroundColor: theme.color.accentInk, borderColor: theme.color.accentInk };
  const press = (id) => wizard.onPress(id, { label, line, chat: chatOn, ...(offerPick ?? {}) });
  return (
    <View style={[styles.nearbyStreamCard, { padding: 14 }]} testID={`nearby-wizard-step${spec.step}`}>
      <Text style={styles.muted}>{t(spec.head.key, spec.head.vars)}</Text>
      <Text style={styles.ownProfileTitle}>{t(spec.titleKey)}</Text>
      <Text style={styles.nearbyActionText}>{t(spec.textKey)}</Text>
      {spec.step === 1 ? (<>
        <Text style={[styles.ownProfileTitle, { marginTop: 10 }]}>{t(spec.appearAsKey)}</Text>
        {spec.selves.map((c) => (
          <Pressable key={c.id} accessibilityRole="radio" accessibilityState={{ checked: spec.selected === c.id }} testID={`nearby-wizard-self-${c.id}`} style={styles.nearbyAction} onPress={() => onPickRoomSelf?.(c.id)}>
            <Text style={styles.nearbyActionText}>{(spec.selected === c.id ? '● ' : '○ ') + shown(c)}</Text>
          </Pressable>
        ))}
      </>) : null}
      {spec.step === 2 ? (<>
        <Text style={[styles.ownProfileTitle, { marginTop: 10 }]}>{t(spec.nameKey)}</Text>
        <ThemedTextInput style={styles.nearbyInput} value={label} onChangeText={setLabel} maxLength={40} testID="nearby-wizard-name" />
        {spec.nameHintKey ? <Text style={[styles.muted, { marginTop: 4 }]}>{t(spec.nameHintKey)}</Text> : null}
        <Text style={[styles.ownProfileTitle, { marginTop: 8 }]}>{t(spec.lineKey)}</Text>
        <ThemedTextInput style={styles.nearbyInput} value={line} onChangeText={setLine} maxLength={140} placeholder={t(spec.lineExampleKey)} testID="nearby-wizard-line" />
        <NearbyOffersPicker spec={spec.offers} value={offerPick} onChange={setOfferPick} styles={styles} />
      </>) : null}
      {spec.step === 3 ? (<>
        <View style={[styles.nearbyStreamCard, { marginTop: 10 }]} accessibilityRole="text" testID="nearby-wizard-box">
          <Text style={styles.nearbyActionText}>{t(spec.boxKey)}</Text>
        </View>
        <Pressable onPress={() => setChatOn((v) => !v)} accessibilityRole="switch" accessibilityState={{ checked: chatOn }} testID="nearby-wizard-chat" style={styles.nearbyAction}>
          <Text style={styles.nearbyActionText}>{(chatOn ? '● ' : '○ ') + t(spec.chat.key)}</Text>
        </Pressable>
      </>) : null}
      <Text style={[styles.muted, { marginTop: 8 }]}>{t(spec.underKey)}</Text>
      {wizard.notice ? <Text style={styles.nearbyActionText} testID="nearby-wizard-notice">{t(`circle.nearbyScreen.${wizard.notice}`)}</Text> : null}
      <View style={[styles.nearbyActions, { justifyContent: 'flex-end' }]}>
        {spec.buttons.map((b) => {
          const main = b.id === 'yes' || b.id === 'next' || b.id === 'done';
          return (
            <Pressable key={b.id} accessibilityRole="button" testID={`nearby-wizard-${b.id}`} style={[styles.nearbyAction, main ? primary : null]} onPress={() => press(b.id)}>
              <Text style={[styles.nearbyActionText, main ? { color: theme.color.accentContrast, fontWeight: '600' } : null]}>{t(b.key, { name: selfName })}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function NearbyScreen({
  model, roomView = null, onPickRoomSelf = null, onBack, onAction, onAskAction, onCompose, composing, notice, onSubmitAsk,
  answering, answeringAsk = null, onSubmitAnswer, onCancel, onToggleAllow, onPrefillCard, level = null, wizard = null, onLevelChange, onSetQuiet, onSetRadio, onSubmitCard, onSay, onInviteAction,
  onShareCard = null, onAcceptCard = null, onHereChoose = null, onIntroAgain = null, onPersonTap = null, intro = null, onIntroClose = null,
}) {
  const theme = useTheme();
  // the own line in the room (shared nearbyAppearLine): the name, the one question, or under Nobody that none is shown
  const appearText = (said) => (said ? t(said.key, said.name ? { name: said.name.nameKey ? t(said.name.nameKey) : said.name.name } : undefined) : null);
  const insets = useSafeAreaInsets();   // clear the status bar so the header bar is fully tappable
  const styles = useMemo(() => makeStyles(theme, insets), [theme, insets]);
  const rows       = Array.isArray(model?.rows) ? model.rows : [];
  const own        = model?.ownProfile ?? {};
  const headerText = model?.headerLabel ?? '';
  const stateLine  = nearbyStateLine(model?.visibility);   // the one door to the Nearby menu, shared with web
  const asks       = Array.isArray(model?.asks) ? model.asks : [];
  const [draft, setDraft] = useState('');
  const allows     = model?.allows ?? { card: false, chat: false };
  const [cardLabel, setCardLabel] = useState('');
  const [cardLine, setCardLine]   = useState('');
  const [cardOffers, setCardOffers] = useState(null);   // the offers switch and the chips left: `{showOffers, tags}`
  const [chatDraft, setChatDraft] = useState('');
  const invites    = Array.isArray(model?.invites) ? model.invites : [];
  // Cleared whenever the composer opens or closes, so a previous question is never re-sent by accident.
  useEffect(() => { setDraft(''); }, [composing, answering]);
  // The gear menu: which part is open (null closed, 'main', 'self', 'card'); what it holds is `nearbyMenu` (shared with web)
  const [menuView, setMenuView] = useState(null);
  const menu = nearbyMenu({ visibility: model?.visibility, allows, can: { quiet: !!model?.hasRadioControl, radio: !!model?.hasRadioControl } });
  // One allow as a switch, with what OTHERS see while it is off (a setting name does not tell its consequence).
  const allowSwitch = (key, live, offKey) => (
    <View key={`allow-${key}`} testID={`nearby-allows-${key}`}>
      <Pressable onPress={() => onToggleAllow?.(key, !live)} accessibilityRole="switch" accessibilityState={{ checked: !!live }} testID={`nearby-allow-${key}`} style={styles.nearbyAction}>
        <Text style={styles.nearbyActionText}>{`${live ? '☑' : '☐'} ${t(`circle.nearbyScreen.allow_${key}`)}`}</Text>
      </Pressable>
      {offKey ? <Text style={styles.muted} testID={`nearby-allow-off-${key}`}>{t(offKey)}</Text> : null}
    </View>
  );
  // Nearby's two tabs: what each holds and in what order, and which opens first, is `nearbyTabs` (shared with web);
  // a part with nothing in it is not in its list. Which tab is selected is this screen's own state.
  const { tabs, defaultTab, chatOff, askOff } = nearbyTabs(model);
  const [pickedTab, setPickedTab] = useState(null);
  const selectedTab = tabs.some((x) => x.id === pickedTab) ? pickedTab : defaultTab;
  // an answer starts in the composer: move to the tab that holds it (`nearbyTabHolding`, shared), so "Answer" on a
  // question in the Conversation stream does not open its form out of sight. The web answers in a prompt: no tab.
  useEffect(() => {
    if (!answering) return;
    const holding = nearbyTabHolding(model, 'nearby-ask-field');
    if (holding) setPickedTab(holding);
  }, [answering]);   // eslint-disable-line react-hooks/exhaustive-deps
  // What is new on each tab (`nearbyTabNews`, shared with web). The seen-marks are this screen's own state: the open
  // tab is seen up to its latest arrival, so only the other tab counts up.
  const [seenTabs, setSeenTabs] = useState({});
  const seenLatest = nearbyTabNews(model, seenTabs).latest[selectedTab] ?? 0;
  const seenNow = Object.assign({}, seenTabs, { [selectedTab]: seenLatest });
  const tabCounts = nearbyTabNews(model, seenNow).counts;
  useEffect(() => {
    if ((seenTabs[selectedTab] ?? 0) !== seenLatest) setSeenTabs((prev) => Object.assign({}, prev, { [selectedTab]: seenLatest }));
  }, [selectedTab, seenLatest]);   // eslint-disable-line react-hooks/exhaustive-deps
  const tabLabel = (tab) => (tabCounts[tab.id] > 0
    ? t('circle.nearbyScreen.tab_with_new', { label: t(tab.labelKey), count: tabCounts[tab.id] })
    : t(tab.labelKey));
  const stream = nearbyStream(model);
  // Someone's question: in Questions, and as a card in the Conversation stream, boxed and headed with who asked so it
  // never reads as a chat line (only answering it shows you to the asker).
  const askCard = (entry, inStream = false) => (
    <View key={`ask-${entry.ask?.id}`} style={inStream ? styles.nearbyStreamCard : styles.nearbyAsk} testID={inStream ? `nearby-stream-ask-${entry.ask?.id}` : `nearby-ask-${entry.ask?.id}`}>
      {inStream ? <Text style={styles.muted}>{t('circle.nearbyScreen.stream_ask_from', { name: entry.who ?? '' })}</Text> : null}
      <Text style={styles.rowName}>{entry.ask?.text}</Text>
      {entry.resonant && entry.reason ? (
        // Names the SHARED tags only; my unmatched drivers never appear here.
        <Text style={styles.rowMeta}>{t('circle.nearbyScreen.ask_resonant', { reason: entry.reason })}</Text>
      ) : null}
      {/* Shown to me, sent nowhere — the reminder that replying is what reveals me. */}
      <Text style={styles.rowMeta}>{t('circle.nearbyScreen.ask_disclosure')}</Text>
      {typeof entry.ask?.expiresAt === 'number' ? (
        <Text style={styles.rowMeta} testID={`nearby-ask-clock-${inStream ? 'stream-' : ''}${entry.ask?.id}`}>
          {t('circle.nearbyScreen.ask_expires_in', { min: Math.max(1, Math.ceil((entry.ask.expiresAt - Date.now()) / 60_000)) })}
        </Text>
      ) : null}
      {Array.isArray(entry.actions) && entry.actions.some((a) => NEARBY_ASK_LABELS[a]) ? (
        <View style={styles.nearbyActions}>
          {entry.actions.filter((a) => NEARBY_ASK_LABELS[a]).map((action) => (
            <Pressable
              key={action}
              onPress={() => { if (typeof onAskAction === 'function') onAskAction(action, entry.ask); }}
              accessibilityRole="button"
              testID={`nearby-ask-action-${action}-${inStream ? 'stream-' : ''}${entry.ask?.id}`}
              style={styles.nearbyAction}
            >
              <Text style={styles.nearbyActionText}>{t(NEARBY_ASK_LABELS[action])}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
  // A circle offered here: in Questions, and as a card in the Conversation stream, headed with who offers it.
  const inviteCard = (entry, inStream = false) => (
    <View key={`invite-${entry.invite?.circleId}`} style={inStream ? styles.nearbyStreamCard : styles.nearbyAsk} testID={inStream ? `nearby-stream-invite-${entry.invite?.circleId}` : `nearby-invite-${entry.invite?.circleId}`}>
      {inStream ? <Text style={styles.muted}>{t('circle.nearbyScreen.stream_invite_from', { name: entry.who ?? '' })}</Text> : null}
      <Text style={styles.rowName}>{entry.invite?.circleName || entry.invite?.circleId}</Text>
      {/* What the offer says: a real join (the carrier changed, the gate did not), or that this phone is in it */}
      <Text style={styles.rowMeta}>{t(NEARBY_INVITE_NOTES[entry.note] ?? NEARBY_INVITE_NOTES['join-is-a-join'])}</Text>
      <View style={styles.nearbyActions}>
        {(entry.actions ?? []).filter((a) => NEARBY_INVITE_LABELS[a]).map((action) => (
          <Pressable
            key={action}
            onPress={() => onInviteAction?.(action, entry.invite)}
            accessibilityRole="button"
            testID={`nearby-invite-action-${action}-${inStream ? 'stream-' : ''}${entry.invite?.circleId}`}
            style={styles.nearbyAction}
          >
            <Text style={styles.nearbyActionText}>{t(NEARBY_INVITE_LABELS[action])}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
  // One painter per declared part; the root of each carries the part's id as its testID.
  const SECTION_PAINTERS = {
    'nearby-peers': () => (
      <View testID="nearby-peers">
        <View style={styles.list}>
          {rows.map((row) => (
            <Pressable
              key={row.id || row.pseudonym}
              style={styles.row}
              testID={`nearby-row-${row.id || row.pseudonym}`}
              accessibilityRole="button"
              // a tap on the person does something visible at once (the model's `row.tap`); its buttons keep their own act
              onPress={() => { if (row.tap && typeof onPersonTap === 'function') onPersonTap(row.tap); }}
            >
              <Text style={styles.rowName}>{row.pseudonym}</Text>
              {row.sharedSkills.length ? (
                <Text style={styles.rowMeta}>{row.sharedSkills.join(', ')}</Text>
              ) : null}
              {row.proximity ? <Text style={styles.rowMeta}>{row.proximity}</Text> : null}
              {/* Attached to the person, not a separate list — a face and a card are one thing. */}
              {row.card?.line ? <Text style={styles.rowMeta}>{row.card.line}</Text> : null}
              {row.card?.tags?.length ? <Text style={styles.rowMeta}>{row.card.tags.join(', ')}</Text> : null}
              {/* Rule (b): a stranger you can see is still a stranger — say it, rather than letting the
                  absence of an "open" button be the only hint. */}
              {Array.isArray(row.actions) && row.actions.some((a) => NEARBY_ACTION_LABELS[a]) ? (
                <View style={styles.nearbyActions}>
                  {row.actions.filter((a) => NEARBY_ACTION_LABELS[a]).map((action) => (
                    <Pressable
                      key={action}
                      onPress={() => { if (typeof onAction === 'function') onAction(action, row); }}
                      accessibilityRole="button"
                      testID={`nearby-action-${action}-${row.id || row.pseudonym}`}
                      style={styles.nearbyAction}
                    >
                      <Text style={styles.nearbyActionText}>{t(NEARBY_ACTION_LABELS[action])}</Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </Pressable>
          ))}
        </View>
        {/* who shows no name and nothing offered: counted, never listed (`unnamedLine`, the shared model) */}
        {model?.unnamedLine ? <Text style={styles.muted} testID="nearby-unnamed">{model.unnamedLine}</Text> : null}
        {rows.some((row) => row.note === 'nearby-not-member') ? (
          // Rule (b), said ONCE for the room rather than under every stranger: a person you can see is
          // still a stranger.
          <Text style={styles.muted} testID="nearby-note">{t('circle.nearbyScreen.not_member_note')}</Text>
        ) : null}
      </View>
    ),
    'nearby-ask-off': () => {
      // Hidden from the room (`nearbyAskOff`, shared with web): no composer to type a whole question into and then be
      // refused; the hidden line and the same way to become visible as Conversation. The last notice stays in view.
      const act = { unquiet: () => onSetQuiet?.(false), 'radio-on': () => onSetRadio?.('on') }[askOff?.act];
      return (
        <View style={styles.nearbyAsks} testID="nearby-ask-off">
          <Text style={styles.muted}>{t('circle.nearbyScreen.ask_hidden_line')}</Text>
          {act ? (
            <Pressable onPress={act} accessibilityRole="button" testID="nearby-ask-visible" style={styles.nearbyAction}>
              <Text style={styles.nearbyActionText}>{t('circle.nearbyScreen.chat_hidden_action')}</Text>
            </Pressable>
          ) : null}
          {notice ? (
            <Text style={styles.muted} accessibilityRole="text" testID={`nearby-notice-${notice.key}`}>
              {nearbyNoticeText(notice, t)}
            </Text>
          ) : null}
        </View>
      );
    },
    'nearby-ask-field': () => (
      <View style={styles.nearbyAsks} testID="nearby-ask-field">
        {composing || answering ? (
          // Inline, not a modal: the room stays visible while you type. You are about to say something out
          // loud in a place where you can see who is standing there.
          <View style={styles.nearbyComposer} testID="nearby-ask-composer">
            {answering && answeringAsk?.text ? (
              <Text style={styles.rowMeta} testID="nearby-answering-to">{t('circle.nearbyScreen.answering_to', { text: answeringAsk.text })}</Text>
            ) : null}
            <ThemedTextInput
              style={styles.nearbyInput}
              value={draft}
              onChangeText={setDraft}
              maxLength={280}
              placeholder={t(answering ? 'circle.nearbyScreen.answer_placeholder' : 'circle.nearbyScreen.ask_placeholder')}
              testID="nearby-ask-input"
              autoFocus
            />
            <Pressable
              onPress={() => {
                const text = draft.trim();
                if (!text) return;
                if (answering) onSubmitAnswer?.(text); else onSubmitAsk?.(text);
              }}
              accessibilityRole="button"
              testID="nearby-ask-send"
              style={styles.nearbyAction}
            >
              <Text style={styles.nearbyActionText}>{t(answering ? 'circle.nearbyScreen.answer_send' : 'circle.nearbyScreen.ask_send')}</Text>
            </Pressable>
            <Pressable onPress={onCancel} accessibilityRole="button" testID="nearby-ask-cancel" style={styles.nearbyAction}>
              <Text style={styles.nearbyActionText}>{t('circle.confirm.cancel')}</Text>
            </Pressable>
          </View>
        ) : (
          <Btn variant="primary" onPress={onCompose} testID="nearby-ask-compose" label={t('circle.nearbyScreen.ask_compose')} />
        )}
        {notice ? (
          <Text style={styles.muted} accessibilityRole="text" testID={`nearby-notice-${notice.key}`}>
            {nearbyNoticeText(notice, t)}
          </Text>
        ) : null}
      </View>
    ),
    // a card someone here shared, held at the contact door (they were not chosen): the model's line and Accept (web parity)
    'nearby-cards-at-door': () => (
      <View style={styles.nearbyAsks} testID="nearby-cards-at-door">
        {(model?.cardsAtDoor ?? []).map((c) => (
          <View key={`door-${c.from}`} style={styles.nearbyAsk} testID={`nearby-card-at-door-${c.from}`}>
            <Text style={styles.rowName}>{c.line ? t(c.line.key, c.line.vars) : null}</Text>
            {(c.actions ?? []).includes('held-accept') ? (
              <Btn variant="primary" onPress={(ev) => onAcceptCard?.(c.from, ev?.nativeEvent ?? null)} testID={`nearby-accept-card-${c.from}`} label={t('circle.nearbyScreen.held_accept')} />
            ) : null}
          </View>
        ))}
      </View>
    ),
    'nearby-my-asks': () => (
      <View style={styles.nearbyAsks} testID="nearby-my-asks">
        {(model?.myAsks ?? []).map((e) => (
          <View key={`mine-${e.ask?.id}`}>
            <Text style={styles.rowMeta} testID={`nearby-my-ask-${e.ask?.id}`}>
              {/* the model's line (nearbyScreen.js): the question's own words, heard by, the minutes left (web parity) */}
              {e.line ? t(e.line.key, e.line.vars) : null}
            </Text>
            {(e.answers ?? []).map((a) => {
              const who = a.who;   // named by the model (nearbyScreen.js), as the room names its sender (web parity)
              return (
                <View key={`ans-${a.from}`} style={styles.nearbyAsk} testID={`nearby-answer-${e.ask?.id}-${a.from}`}>
                  <Text style={styles.rowName}>{t('circle.nearbyScreen.answer_row', { name: who, text: a.text ?? '' })}</Text>
                  <Btn variant="quiet" onPress={(ev) => onShareCard?.(a.from, ev?.nativeEvent ?? null)} testID={`nearby-share-card-${a.from}`} label={t('circle.nearbyScreen.share_card_with', { name: who })} />
                </View>
              );
            })}
          </View>
        ))}
      </View>
    ),
    'nearby-asks': () => (
      <View style={styles.nearbyAsks} testID="nearby-asks">
        <Text style={styles.ownProfileTitle}>{t('circle.nearbyScreen.asks_title')}</Text>
        {asks.map((entry) => askCard(entry))}
      </View>
    ),
    'nearby-invites': () => (
      <View style={styles.nearbyAsks} testID="nearby-invites">
        <Text style={styles.ownProfileTitle}>{t('circle.nearbyScreen.invites_title')}</Text>
        {invites.map((entry) => inviteCard(entry))}
      </View>
    ),
    'nearby-chat': () => (
        <View style={styles.nearbyAsks} testID="nearby-chat">
          {/* No title: the tab names it. One stream by arrival (`nearbyStream`, shared with web): the chat lines, and a card for each question asked
              here and each circle offered here. */}
          {stream.length === 0 ? (
            <EmptyLine>{t('circle.nearbyScreen.chat_empty')}</EmptyLine>
          ) : stream.map((item) => {
            if (item.kind === 'ask') return askCard(item.entry, true);
            if (item.kind === 'invite') return inviteCard(item.entry, true);
            const m = item.line;
            // who said it and when (shared `nearbyChatLines`), then the words
            return (
              <View key={item.key} testID={`nearby-chat-${m.id}`} style={{ marginTop: 6 }}>
                <Text style={styles.muted} testID={`nearby-chat-who-${m.id}`}>{[m.who, m.when].filter(Boolean).join(' · ')}</Text>
                <Text style={styles.rowMeta}>{m.text}</Text>
              </View>
            );
          })}
          {/* A chat window normally implies history; this one has none, so it says so: one small line right above the
              composer (web: `.circle-nearby__chat-ephemeral`) */}
          <Text style={styles.nearbyEphemeral} testID="nearby-chat-ephemeral">{t('circle.nearbyScreen.chat_ephemeral')}</Text>
          <View style={styles.nearbyComposer}>
            <ThemedTextInput
              style={styles.nearbyInput}
              value={chatDraft}
              onChangeText={setChatDraft}
              maxLength={500}
              placeholder={t('circle.nearbyScreen.chat_placeholder')}
              testID="nearby-chat-input"
            />
            <Pressable
              onPress={() => {
                const text = chatDraft.trim();
                if (!text) return;
                onSay?.(text);
                setChatDraft('');
              }}
              accessibilityRole="button"
              testID="nearby-chat-send"
              style={styles.nearbyAction}
            >
              <Text style={styles.nearbyActionText}>{t('circle.nearbyScreen.chat_send')}</Text>
            </Pressable>
          </View>
        </View>
    ),
    'nearby-chat-off': () => {
      // No stream (`nearbyChatOff`, shared with web): hidden from the room, or not in the chat. One line, and the
      // existing act that ends it — leaving "even stil", the radio back on, or the chat allow (the one under "you here").
      const hidden = chatOff?.reason === 'hidden';
      const act = { join: () => onToggleAllow?.('chat', true), unquiet: () => onSetQuiet?.(false), 'radio-on': () => onSetRadio?.('on') }[chatOff?.act];
      return (
        <View style={styles.nearbyAsks} testID="nearby-chat-off">
          <Text style={styles.muted} testID={hidden ? 'nearby-chat-hidden' : undefined}>{t(hidden ? 'circle.nearbyScreen.chat_hidden_line' : 'circle.nearbyScreen.allow_chat_off')}</Text>
          {act ? (
            <Pressable onPress={act} accessibilityRole="button" testID={hidden ? 'nearby-chat-visible' : 'nearby-chat-join'} style={styles.nearbyAction}>
              <Text style={styles.nearbyActionText}>{t(hidden ? 'circle.nearbyScreen.chat_hidden_action' : 'circle.nearbyScreen.allow_chat')}</Text>
            </Pressable>
          ) : null}
        </View>
      );
    },
  };
  // the first open on this device: the introduction's Nearby words under the title (web: `.circle-nearby__intro`)
  // it goes by its close mark (and when the first-time wizard is done): the host repaints without it (`nearbyIntroAfter`)
  const introNote = intro?.bodyKey ? (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginBottom: 10 }}>
      <Text style={[styles.muted, { flex: 1 }]} accessibilityRole="text" testID="nearby-intro">{t(intro.bodyKey)}</Text>
      {onIntroClose ? (
        <Pressable onPress={onIntroClose} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('circle.window.close')} testID="nearby-intro-close">
          <Text style={styles.muted}>{CLOSE_MARK}</Text>
        </Pressable>
      ) : null}
    </View>
  ) : null;
  if (wizard) {
    // THE FIRST TIME: while the wizard is open it is the page (no state line, no tabs); its last line says where it all opens again
    return (
      <ScrollView style={styles.page} contentContainerStyle={{ paddingBottom: FAB_CLEARANCE }} keyboardShouldPersistTaps="handled" testID="circle-nearby-screen">
        <Text style={styles.title}>{t('circle.nearbyScreen.title')}</Text>
        {introNote}
        <NearbyWizard wizard={wizard} roomView={roomView} offers={own.publishedSkills ?? []} chat={!!allows.chat} onPickRoomSelf={onPickRoomSelf} onPrefillCard={onPrefillCard} styles={styles} />
      </ScrollView>
    );
  }
  return (
    // ONE scroll column for the whole room (the walk of 2026-10-26: the peer list took the full height and the sections
    // below it sat at the bottom edge, unreachable): the peers are sized to their content and everything scrolls together.
    <ScrollView style={styles.page} contentContainerStyle={{ paddingBottom: FAB_CLEARANCE }} keyboardShouldPersistTaps="handled" testID="circle-nearby-screen">
      {/* no "← circles": Nearby is a tab of its own, not a page under Circles */}
      {/* the title alone: Nearby has no gear, the state line below is the door to its menu (`nearbyStateLine`) */}
      <Text style={styles.title}>{t('circle.nearbyScreen.title')}</Text>
      {introNote}
      {/* Always there, and it ends in a word that reads as a door. A degraded state keeps its sentence in view: that one is
          a warning, not an explanation. */}
      <Pressable
        style={[styles.nearbyBanner, stateLine.alert ? styles.nearbyBannerAlert : null]}
        testID={`nearby-visibility-${stateLine.key}`}
        accessibilityRole={stateLine.alert ? 'alert' : 'button'}
        accessibilityLabel={`${t(stateLine.titleKey)}: ${t('circle.nearbyScreen.menu_title')}`}
        onPress={() => setMenuView((v) => (v ? null : 'main'))}
      >
        <View style={styles.nearbyBannerRow}>
          <Text style={[styles.nearbyBannerTitle, { flexShrink: 1 }]}>{t(stateLine.titleKey)}</Text>
          <Text style={styles.nearbyBannerDoor}>{t(stateLine.doorKey)}</Text>
        </View>
        {stateLine.bodyKey ? <Text style={styles.muted}>{t(stateLine.bodyKey)}</Text> : null}
      </Pressable>
      {/* The header line already says "nobody nearby" when the room is empty — the model swaps it
          in at zero peers — so there is no second empty-state line under it. */}
      <Text style={styles.muted}>{headerText}</Text>
      {/* THE NEARBY MENU, behind the state line (`nearbyMenu`, shared with web): how you are here, what you show, the chat, the introduction. */}
      {menuView ? (
        <View style={styles.nearbyAsks} testID="nearby-menu" accessibilityLabel={t(menu.titleKey)}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={styles.ownProfileTitle}>{t(menu.titleKey)}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={t('circle.nearbyScreen.menu_close')} testID="nearby-menu-close" style={styles.nearbyAction} onPress={() => setMenuView(null)}>
              <Text style={styles.nearbyActionText}>×</Text>
            </Pressable>
          </View>
          {menuView !== 'main' ? (
            <Pressable accessibilityRole="button" testID="nearby-menu-back" style={styles.nearbyAction} onPress={() => setMenuView('main')}>
              <Text style={styles.nearbyActionText}>{t('circle.join.wizard.back')}</Text>
            </Pressable>
          ) : null}
          {menuView === 'main' ? (<>
            <Text style={styles.muted}>{t(menu.here.titleKey)}</Text>
            {menu.here.choices.map((c) => (
              <Pressable key={c.id} accessibilityRole="radio" accessibilityState={{ checked: menu.here.selected === c.id }} testID={`nearby-here-${c.id}`} onPress={() => onHereChoose?.(c.id)} style={{ paddingVertical: 6 }}>
                <Text style={styles.nearbyActionText}>{(menu.here.selected === c.id ? '● ' : '○ ') + t(c.labelKey)}</Text>
                <Text style={styles.muted}>{t(c.bodyKey)}</Text>
              </Pressable>
            ))}
            <Text style={styles.muted}>{t(menu.show.titleKey)}</Text>
            {roomView && (roomView.self || roomView.ask) ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }} testID="nearby-menu-self">
                <Text style={styles.ownProfileTitle}>{appearText(nearbyAppearLine(roomView, { level, where: 'menu' }))}</Text>
                <Pressable accessibilityRole="button" testID="nearby-menu-change" style={styles.nearbyAction} onPress={() => setMenuView('self')}>
                  <Text style={styles.nearbyActionText}>{t(menu.show.changeKey)}</Text>
                </Pressable>
              </View>
            ) : null}
            <Pressable accessibilityRole="button" testID="nearby-menu-card" style={styles.nearbyAction} onPress={() => setMenuView('card')}>
              <Text style={styles.nearbyActionText}>{t(menu.show.cardKey)}</Text>
            </Pressable>
            {allowSwitch('chat', menu.chat.on, menu.chat.offKey)}
            {onIntroAgain ? (
              <Pressable accessibilityRole="button" testID="nearby-menu-intro" style={styles.nearbyAction} onPress={() => { setMenuView(null); onIntroAgain(); }}>
                <Text style={styles.nearbyActionText}>{t(menu.introKey)}</Text>
              </Pressable>
            ) : null}
          </>) : null}
          {menuView === 'self' ? (<>
            {/* The room face: the SAME faces a circle offers — name, handle, or nobody. */}
            <View style={styles.nearbyAsks} testID="nearby-face">
              {roomView ? (
                <View testID="nearby-as-self">
                  {roomView.ask ? (
                    <View>
                      <Text style={styles.ownProfileTitle}>{t('circle.nearbyScreen.as_self_pick')}</Text>
                      <View style={styles.nearbyActions}>
                        {roomView.choices.map((c) => (
                          <Pressable key={c.id} accessibilityRole="button" testID={`nearby-as-self-${c.id}`} style={styles.nearbyAction} onPress={() => onPickRoomSelf?.(c.id)}>
                            <Text style={styles.nearbyActionText}>{c.nameKey ? t(c.nameKey) : c.name}</Text>
                          </Pressable>
                        ))}
                      </View>
                    </View>
                  ) : roomView.self ? (
                    <Text style={styles.ownProfileTitle}>{appearText(nearbyAppearLine(roomView, { level, where: 'face' }))}</Text>
                  ) : null}
                  <Text style={styles.muted}>{t('circle.nearbyScreen.as_self_caveat')}</Text>
                </View>
              ) : null}
              <Text style={styles.ownProfileTitle}>{t('circle.nearbyScreen.face_row')}</Text>
              <View style={styles.nearbyActions}>
                {NEARBY_LEVELS.map((v) => (
                  <Pressable
                    key={v}
                    accessibilityRole="button"
                    testID={`nearby-level-${v}`}
                    style={styles.nearbyAction}
                    onPress={() => onLevelChange?.(v)}
                  >
                    <Text style={styles.nearbyActionText}>{(level === v ? '● ' : '○ ') + t(nearbyLevelLabelKey(v))}</Text>
                  </Pressable>
                ))}
              </View>
              <Text style={styles.muted}>{t('circle.nearbyScreen.face_caveat')}</Text>
            </View>
          </>) : null}
          {menuView === 'card' ? (<>
            {/* the card's own switch on top: it gates what is sent, and keeps its stored value */}
            {allowSwitch('card', !!allows.card, allows.card ? null : 'circle.nearbyScreen.allow_card_off')}
            {allows.card ? (
              <View style={styles.nearbyAsks} testID="nearby-card-form">
                <Text style={styles.ownProfileTitle}>{t('circle.nearbyScreen.card_title')}</Text>
                <ThemedTextInput
                  style={styles.nearbyInput}
                  value={cardLabel}
                  onChangeText={setCardLabel}
                  maxLength={40}
                  placeholder={t('circle.nearbyScreen.card_label')}
                  testID="nearby-card-label"
                />
                <ThemedTextInput
                  style={styles.nearbyInput}
                  value={cardLine}
                  onChangeText={setCardLine}
                  maxLength={140}
                  placeholder={t('circle.nearbyScreen.card_line')}
                  testID="nearby-card-line"
                />
                {onPrefillCard ? (
                  <Pressable
                    onPress={async () => {
                      let got = {};
                      try { got = (await onPrefillCard()) ?? {}; } catch { got = {}; }
                      if (typeof got.label === 'string' && got.label) setCardLabel(got.label.slice(0, 40));
                    }}
                    accessibilityRole="button"
                    testID="nearby-card-prefill"
                    style={styles.nearbyAction}
                  >
                    <Text style={styles.nearbyActionText}>{t('circle.nearbyScreen.card_prefill')}</Text>
                  </Pressable>
                ) : null}
                {/* the same offers switch as the wizard's second step: a prefill the person sees, copied in when saved */}
                <NearbyOffersPicker spec={nearbyWizardStep(2, { offers: own.publishedSkills ?? [] }).offers} value={cardOffers} onChange={setCardOffers} styles={styles} />
                {/* The consequence, next to the fields. */}
                <Text style={styles.muted}>{t('circle.nearbyScreen.card_visible_to')}</Text>
                <Pressable
                  onPress={() => {
                    const label = cardLabel.trim();
                    if (!label) return;
                    onSubmitCard?.({ label, line: cardLine.trim(), tags: nearbyCardTags(cardOffers ?? {}) });
                  }}
                  accessibilityRole="button"
                  testID="nearby-card-save"
                  style={styles.nearbyAction}
                >
                  <Text style={styles.nearbyActionText}>{t('circle.nearbyScreen.card_save')}</Text>
                </Pressable>
              </View>
            ) : null}

            <View style={styles.ownProfile}>
              <Text style={styles.ownProfileTitle}>{t('circle.nearbyScreen.own_profile')}</Text>
              <Text style={styles.muted}>
                {Array.isArray(own.publishedSkills) && own.publishedSkills.length
                  ? own.publishedSkills.join(', ')
                  : t('circle.nearbyScreen.own_profile_empty')}
              </Text>
            </View>
          </>) : null}
        </View>
      ) : null}

      {/* The two tabs: Conversation and Questions. */}
      <View style={styles.circleTabs} accessibilityRole="tablist" testID="nearby-tabs">
        {tabs.map((tab) => (
          <Pressable
            key={tab.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab.id === selectedTab }}
            testID={`nearby-tab-${tab.id}`}
            onPress={() => setPickedTab(tab.id)}
            style={[styles.circleTab, tab.id === selectedTab && styles.circleTabActive]}
          >
            <Text style={[styles.circleTabText, tab.id === selectedTab && styles.circleTabTextActive]} numberOfLines={1} testID={`nearby-tab-label-${tab.id}`}>{tabLabel(tab)}</Text>
          </Pressable>
        ))}
      </View>
      {(tabs.find((x) => x.id === selectedTab)?.sections ?? []).map((id) => (
        <React.Fragment key={id}>{SECTION_PAINTERS[id]?.() ?? null}</React.Fragment>
      ))}

    </ScrollView>
  );
}

// Mijn dingen notes-list: the Folio screen
// scoped to the private circle.  Empty state by default; rows fill in
// when callSkill('listFiles') returns mine-and-circle-less items.
function MyThingsScreen({ files = [], onBack }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();   // clear the status bar so the header bar is fully tappable
  const styles = useMemo(() => makeStyles(theme, insets), [theme, insets]);
  return (
    <View style={styles.page} testID="circle-mythings">
      <View style={styles.bar}>
        <Pressable onPress={onBack} accessibilityRole="button" testID="circle-mythings-back">
          <Text style={styles.back}>{circleHeadBack(t).text}</Text>
        </Pressable>
      </View>
      <Text style={styles.title}>{t('circle.folio.my_things_title')}</Text>
      {files.length === 0 ? (
        <Text style={styles.muted}>{t('circle.folio.my_things_empty')}</Text>
      ) : (
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.list}>
          {files.map((file) => (
            <View key={file.id} style={styles.row} testID={`mythings-row-${file.id}`}>
              <Text style={styles.rowName}>{file.name}</Text>
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

/**
 * `insets` — the safe-area insets of the screen this stylesheet is for (`useSafeAreaInsets()`).
 *
 * Every screen in this file is a full-bleed `styles.page` whose FIRST child is a header bar with the
 * `← circles` back button and (on the detail screen) the Chat/Screen toggle. With a flat 12px top pad
 * those controls render level with the system clock: their upper halves are behind the status bar and
 * simply do not receive touches — `← circles` could not be hit at all. So the inset belongs to `page`,
 * the one style all of them share, rather than to each header.
 *
 * Defaults to zero so a caller with no header (the launcher TILE) keeps the exact previous padding.
 */
const makeStyles = (theme, insets = null) => StyleSheet.create({
  // S6.B — chat-triggered screen panel.
  panelBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  panelCard:  { backgroundColor: theme.color.paper, borderTopLeftRadius: 16, borderTopRightRadius: 16, minHeight: '50%', padding: 16 },
  panelHead:  { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  panelTitle: { fontFamily: theme.font.serif, fontSize: 18, fontWeight: '600', color: theme.color.ink },
  panelClose: { fontSize: 16, color: theme.color.inkSoft, paddingHorizontal: 6 },
  page:       { flex: 1, paddingHorizontal: 16, paddingTop: (insets?.top ?? 0) + 12, backgroundColor: theme.color.paper },
  bar:        { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 22 },
  back:       { fontSize: 13, color: theme.color.inkSoft },
  barActions: { flexDirection: 'row', gap: 14, marginLeft: 'auto' },
  availText:  { fontSize: 13, color: theme.color.inkSoft, fontWeight: '600' },
  detailActions:   { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8, marginBottom: 6 },
  // 5.9c — passive Nearby row at the top of the circles list.
  // 5.9d — passive Proof-of-Location row (placeholder; not tappable).
  polRow:          { flexDirection: 'row', gap: 6, alignItems: 'baseline', marginTop: 4, marginBottom: 8, paddingHorizontal: 2 },
  polLabel:        { fontSize: 12, color: theme.color.inkSoft, fontWeight: '600' },
  polValue:        { fontSize: 12, color: theme.color.inkSoft, fontStyle: 'italic' },
  detailAction:    { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, borderWidth: 1, borderColor: theme.color.line, backgroundColor: theme.color.card },
  detailActionText: { fontSize: 12, color: theme.color.inkSoft },
  title:      { fontSize: 24, fontWeight: '600', fontFamily: theme.font.serif, color: theme.color.ink, marginVertical: 10 },
  list:       { gap: 6, paddingBottom: 32 },
  // β.3 — per-kind grouping in the launcher (small-caps muted header,
  // matches the web `.circle-launcher__section-title` look).
  section:        { marginTop: 10, gap: 6 },
  sectionTitle:   { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1.2, color: theme.color.inkSoft, marginBottom: 4, paddingHorizontal: 2 },
  // β.5 — pinned tile gets the accent border + the 📌 indicator in the
  // top-right corner so users see "this floated to the top on purpose".
  tilePinned:        { borderColor: theme.color.accent },
  tilePinIndicator:  { position: 'absolute', top: 4, right: 8, fontSize: 11, opacity: 0.7 },
  tileMeta:   { fontSize: 11, color: theme.color.inkSoft, marginTop: 2 },
  tileRemoved: { opacity: 0.75 },
  tileRemovedMark: { fontSize: 12, color: theme.color.inkSoft, borderWidth: 1, borderColor: theme.color.inkSoft, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2 },
  // pending voorstellen badge (uses a yellow-ish hint to
  // separate it visually from the unread-red).
  tileProposals: {
    minWidth: 22, height: 22, paddingHorizontal: 6, borderRadius: 11,
    backgroundColor: theme.color.amber,
    alignItems: 'center', justifyContent: 'center',
  },
  tileProposalsText: { color: theme.color.white, fontSize: 12, fontWeight: '700' },
  // Launcher shortcut button row (Nearby, Mijn dingen).
  shortcut:     { paddingHorizontal: 12, paddingVertical: 9, borderWidth: 1, borderColor: theme.color.line, borderRadius: 16, backgroundColor: theme.color.card, marginBottom: 6, alignSelf: 'flex-start' },
  shortcutText: { fontSize: 13, color: theme.color.ink },
  bootFailed: { color: theme.color.ink, fontSize: 14, marginVertical: 10, lineHeight: 20 },
  bootRetry: { color: theme.color.accent, fontSize: 15, fontWeight: '600', marginBottom: 10 },
  muted:      { color: theme.color.inkSoft, paddingVertical: 10 },   // grey upright letters (EMPTY_LINE_LOOK: no italics)
  inviteBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  inviteCard: { backgroundColor: theme.color.paper, borderRadius: 14, padding: 20, alignItems: 'center', maxWidth: 320 },
  inviteTitle:{ fontSize: 16, fontWeight: '700', color: theme.color.ink, marginBottom: 12 },
  inviteHint: { fontSize: 13, color: theme.color.inkSoft, marginTop: 10, textAlign: 'center' },
  inviteLink: { fontSize: 11, color: theme.color.inkSoft, marginTop: 6, textAlign: 'center', opacity: 0.8 },
  createRow:  { marginTop: 12, flexDirection: 'row', gap: 8, alignItems: 'center' },
  input:      { flex: 1, padding: 11, borderWidth: 1, borderColor: theme.color.accent, borderRadius: 8, backgroundColor: theme.color.white, fontSize: 14 },
  createBtn:  { width: 42, paddingVertical: 11, borderRadius: 8, backgroundColor: theme.color.accent, alignItems: 'center' },
  createBtnText: { color: theme.color.white, fontSize: 16, fontWeight: '700' },
  // Shared row styles used by NearbyScreen + MyThingsScreen + circle stream.
  row:        { padding: 12, borderWidth: 1, borderColor: theme.color.line, borderRadius: 8, backgroundColor: theme.color.card, marginBottom: 6 },
  rowName:    { fontSize: 14, fontWeight: '600', color: theme.color.ink },
  rowMeta:    { fontSize: 12, color: theme.color.inkSoft, marginTop: 2 },
  // header overflow `⋯` trigger + collapsible menu.
  moreBtn:        { paddingHorizontal: 10, paddingVertical: 4 },
  moreBtnText:    { fontSize: 22, color: theme.color.inkSoft, lineHeight: 24 },
  // The CONVERSATION stream: the message log straight on the screen, no frame around it (a frame took room before
  // any content; web parity with circle-view__chat-card). A 1:1 bot chat keeps its header strip on top.
  chatHead:  { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4, paddingHorizontal: 14, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: theme.color.line },
  chatDot:   { width: 8, height: 8, borderRadius: 4, backgroundColor: theme.color.green },
  chatName:  { fontSize: 12.5, fontWeight: '700', color: theme.color.ink },
  chatScroll:{ flex: 1 },
  chatListPad:{ paddingHorizontal: 2, paddingVertical: 8 },
  // a line in the chat: the bubble, the small face, the one grey line under it, a file in words, the day — all from the
  // shared look (CHAT_LINE_LOOK through partStyles.js, theme tokens only), the one web's --chat-* properties come from
  ...chatLineStyles(theme),
  // Per-answer transparency badge (web parity, site .msg .src) — one small mono line.
  bubbleProvenance: { marginTop: 5, fontFamily: theme.font.mono, fontSize: 10.5, color: theme.color.inkSoft },
  bubbleKind:       { fontSize: 11, fontWeight: '700', color: theme.color.accent },
  bubbleMore:       { marginTop: 4, fontSize: 12, fontWeight: '700', color: theme.color.accent },
  // embeds[] — cross-object "See also" chips on a circle message.
  bubbleEmbeds:     { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  bubbleEmbed:      { borderWidth: 1, borderColor: theme.color.line, backgroundColor: theme.color.card, borderRadius: 999, paddingVertical: 2, paddingHorizontal: 9 },
  bubbleEmbedText:  { fontSize: 12, color: theme.color.ink },
  composer:         { flexDirection: 'row', gap: 8, alignItems: 'center', paddingTop: 8, paddingBottom: 4, borderTopWidth: 1, borderTopColor: theme.color.line, marginTop: 4 },
  // The "+" affordance and its menu — the composer's attach control (web parity: `circle-view__attach`).
  // send and attach: the theme's `box.control`, the same token as the face beside a chat line (Frits 2026-12-27)
  composerAttach:     { width: theme.box.control, height: theme.box.control, borderRadius: theme.radius.pill, borderWidth: 1.5, borderColor: theme.color.inkSoft, alignItems: 'center', justifyContent: 'center' },
  composerAttachText: { fontSize: 22, lineHeight: 24, fontWeight: '600', color: theme.color.ink },
  // A card riding a message — the shared `cardSummary` reading, painted.
  bubbleCard:         { marginTop: 6, borderWidth: 1, borderColor: theme.color.line, borderRadius: theme.radius.md, padding: 8, backgroundColor: theme.color.card },
  bubbleCardTitle:    { fontSize: 14, fontWeight: '600', color: theme.color.ink },
  bubbleCardDetail:   { fontSize: 12, color: theme.color.inkSoft, marginTop: 2 },
  // Bulletin restyle — composer input on the card fill with a soft placeholder (web parity).
  composerInput:    { flex: 1, paddingHorizontal: 14, paddingVertical: 9, borderWidth: 1, borderColor: theme.color.line, borderRadius: 22, backgroundColor: theme.color.card, fontSize: 14, color: theme.color.ink },
  composerSend:     { width: theme.box.control, height: theme.box.control, borderRadius: theme.radius.pill, backgroundColor: theme.color.accent, alignItems: 'center', justifyContent: 'center' },
  composerSendText: { color: theme.color.white, fontSize: 18, fontWeight: '700' },
  // Slash-command auto-suggest list above the composer (web↔mobile parity with the classic dropdown).
  suggest:          { borderWidth: 1, borderColor: theme.color.line, borderRadius: 12, backgroundColor: theme.color.card, paddingVertical: 4, marginBottom: 6 },
  suggestItem:      { flexDirection: 'row', alignItems: 'baseline', gap: 10, paddingVertical: 6, paddingHorizontal: 12 },
  suggestCmd:       { fontFamily: theme.font?.mono ?? undefined, color: theme.color.accent, fontWeight: '600', fontSize: 13 },
  suggestHint:      { color: theme.color.inkSoft, fontSize: 12, flexShrink: 1 },
  // Permission gate — read-only note shown when the circle's chat feature is off.
  composerDisabled: { paddingTop: 12, paddingBottom: 6, marginTop: 4, borderTopWidth: 1, borderTopColor: theme.color.line, color: theme.color.inkSoft, fontSize: 13, fontStyle: 'italic', textAlign: 'center' },
  // per-circle bottom tab bar + tab-coming placeholder.
  circleTabs:        { flexDirection: 'row', borderTopWidth: 1, borderTopColor: theme.color.line, marginTop: 4 },
  circleTab:         { flex: 1, paddingVertical: 12, alignItems: 'center', borderTopWidth: 2, borderTopColor: 'transparent', marginTop: -1 },
  circleTabActive:   { borderTopColor: theme.color.accent },
  circleTabText:     { fontSize: 11, color: theme.color.inkSoft, textTransform: 'uppercase', letterSpacing: 0.8 },
  circleTabTextActive:{ color: theme.color.accentInk, fontWeight: '600' },
  // Chat ↔ Screen header pill.
  viewToggle:          { flexDirection: 'row', borderWidth: 1, borderColor: theme.color.line, borderRadius: 999, overflow: 'hidden', backgroundColor: theme.color.paper, marginLeft: 'auto', marginRight: 8 },
  viewToggleBtn:       { paddingHorizontal: 12, paddingVertical: 5 },
  viewToggleBtnActive: { backgroundColor: theme.color.accent },
  viewToggleText:      { fontSize: 12, color: theme.color.inkSoft },
  viewToggleTextActive:{ color: theme.color.white, fontWeight: '600' },
  placeholder:      { color: theme.color.inkSoft, fontStyle: 'italic', textAlign: 'center', paddingVertical: 24, paddingHorizontal: 12 },
  memberRow:        { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: theme.color.line },
  memberHandle:     { fontSize: 15, color: theme.color.ink, fontWeight: '600' },
  memberName:       { fontSize: 13, color: theme.color.inkSoft, marginTop: 1 },
  memberRoleLine:   { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  memberRole:       { fontSize: 10, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6, color: theme.color.accent },
  // A caretaker holds the circle because nobody else was left to — a state of the circle, not a
  // title someone was given, so it reads softer than the badge beside it.
  memberVia:        { fontSize: 12, color: theme.color.inkSoft, flexShrink: 1 },
  memberViaCaretaker: { fontStyle: 'italic' },
  memberRules:      { fontSize: 12, color: theme.color.inkSoft, marginTop: 1 },
  memberRulesStale: { color: theme.color.accent },
  rulesBanner:        { padding: 10, borderBottomWidth: 1, borderBottomColor: theme.color.line, gap: 8 },
  rulesBannerText:    { fontSize: 13, color: theme.color.inkSoft },
  rulesBannerBtn:     { alignSelf: 'flex-start', borderWidth: 1, borderColor: theme.color.accent, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4 },
  rulesBannerBtnText: { fontSize: 13, color: theme.color.accent, fontWeight: '600' },
  memberYou:        { fontSize: 10, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6, color: theme.color.inkSoft, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: theme.color.card },
  // Per-row action buttons (Ik help / Negeer …) — used by chat bubbles.
  rowActions:     { flexDirection: 'row', gap: 6, marginTop: 8, flexWrap: 'wrap' },
  rowActionBtn:   { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12, borderWidth: 1, borderColor: theme.color.line, backgroundColor: theme.color.paper },
  rowActionText:  { fontSize: 12, color: theme.color.ink },
  // Taken (tasks) tab — compose affordance + one card per task (text + status + chips).
  takenAdd:       { alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 8, borderRadius: theme.radius.md, borderWidth: 1, borderColor: theme.color.line, backgroundColor: theme.color.card, marginBottom: 10 },
  takenAddText:   { fontSize: 13, fontWeight: '600', color: theme.color.ink },
  taskCard:       { padding: 12, borderWidth: 1, borderColor: theme.color.line, borderRadius: theme.radius.md, backgroundColor: theme.color.card, marginBottom: 8 },
  taskText:       { fontSize: 14, color: theme.color.ink },
  taskStatus:     { fontSize: 11, color: theme.color.inkSoft, textTransform: 'uppercase', letterSpacing: 0.6, marginTop: 3 },
  taskChipMandate:{ borderColor: theme.color.accentInk },
  // Consent-card button variants (web parity): primary = filled ink, secondary = ink-outline.
  consentBtnPrimary:     { backgroundColor: theme.color.accent, borderColor: theme.color.accent },
  consentBtnPrimaryText: { color: theme.color.accentContrast, fontWeight: '700' },
  consentBtnSecondary:   { backgroundColor: theme.color.card, borderColor: theme.color.ink },
  // δ.2 — per-message delivery state.  Pending = subtle clock-line,
  // Failed = warning pill (tap-to-retry).  Sent renders nothing.
  deliveryUndeliverable: { marginTop: 4, fontSize: 11, color: theme.color.inkSoft },
  ownProfile: { marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: theme.color.line },
  ownProfileTitle: { fontSize: 13, fontWeight: '600', color: theme.color.ink, marginBottom: 4 },
  // Nearby visibility banner (step E). The alert variant is for the ONE case that matters: the device is
  // announcing itself after being asked not to, so it must not look like the ordinary states.
  nearbyBanner:      { marginTop: 8, marginBottom: 4, padding: 10, borderRadius: 8, backgroundColor: theme.color.paper2, borderWidth: 1, borderColor: theme.color.line },
  nearbyBannerAlert: { borderColor: theme.color.danger, borderWidth: 2 },
  nearbyBannerTitle: { fontSize: 13, fontWeight: '600', color: theme.color.ink, marginBottom: 2 },
  nearbyBannerRow:   { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  // the door reads as the ghost text button ("Change"), not a coloured underlined link
  nearbyBannerDoor:  { fontSize: 13, fontWeight: '700', color: theme.color.inkSoft },
  nearbyEphemeral:   { fontSize: 12, color: theme.color.inkSoft, marginTop: 10, marginBottom: 4 },
  nearbyActions:     { flexDirection: 'row', flexWrap: 'wrap', marginTop: 6 },
  nearbyAsks:        { marginTop: 12, paddingHorizontal: 2 },
  nearbyAsk:         { paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: theme.color.line },
  // a question or an offered circle in the Conversation stream: boxed, with an accent edge, so it is not a chat line
  nearbyStreamCard:  { marginVertical: 8, padding: 10, borderWidth: 1, borderColor: theme.color.line, borderLeftWidth: 3, borderLeftColor: theme.color.accentInk, borderRadius: 8, backgroundColor: theme.color.card },
  nearbyComposer:    { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginTop: 6 },
  nearbyInput:       { flexGrow: 1, minWidth: 160, paddingVertical: 6, paddingHorizontal: 8, borderWidth: 1, borderColor: theme.color.line, borderRadius: 6, color: theme.color.ink, marginRight: 6 },
  nearbyAction:      { paddingVertical: 6, paddingHorizontal: 10, marginRight: 6, marginTop: 4, borderRadius: 6, borderWidth: 1, borderColor: theme.color.line },
  nearbyActionText:  { fontSize: 13, color: theme.color.ink },
  // "ON YOUR LIST" section on CircleDetail.
  onYourList:       { marginTop: theme.space.sm, paddingHorizontal: theme.space.xs, paddingVertical: theme.space.sm },
  onYourListTitle:  { fontSize: theme.type.meta, fontWeight: '600', letterSpacing: 1.0, color: theme.color.inkSoft, textTransform: 'uppercase', marginBottom: theme.space.xs },
  onYourListRow:    { paddingVertical: theme.space.xs, borderBottomWidth: 1, borderBottomColor: theme.color.line },
  onYourListText:   { fontSize: theme.type.small, color: theme.color.ink },
  // β.5 — per-tile context menu (Modal-backed sheet).  Backdrop catches
  // outside-tap to dismiss; sheet hugs the bottom for thumb reach.
});
