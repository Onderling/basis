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
import { MenuRow, ScreenHeader, TabHead, CircleTabs, EmptyLine } from './Parts.js';
import { tileMenuRows } from '../../../../basis/src/v2/menuWindows.js';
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
import { View, Text, Pressable, ScrollView, BackHandler, Modal, Alert, NativeModules, AppState, Share } from 'react-native';
import { CONTACT_NKN_CHOICES, nknSettingsState, nknSettingsArgs } from '../../../../basis/src/v2/contactNkn.js';
import { useTheme, useSetLookSeed } from './themeContext.js';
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
  // per-circle activity preview + unread badge.
  buildTilePreviews, seenOnLeave, subscribeActiveCircle, subscribeTileChanges,
  // Nearby model + label helpers (the action map + banner rule are SHARED with web — invariant 3).
  buildNearbyModel, NEARBY_ACTION_LABELS, NEARBY_ASK_LABELS, NEARBY_INVITE_LABELS, NEARBY_INVITE_NOTES,
  nearbyStateLine, createNearbyScreen, POINT_SOURCE_LABELS, POINT_STATUS_LABELS, pointStatus,
  createConnectionPoints, adoptExistingRelay, inviteRelayUrl, removingForgetsRelaySetting, takeUpPointByHand, withRiddenCircles, pointCarriesLine, pointRemoveImpactLines,
  // "My things" private notes-list.
  myThingsFromListFiles,
  // α.1d.3 — recipe-editor mutation helpers.
  addRecipe, renameRecipe, removeRecipe, setActiveRecipe,
  addBlock, removeBlock, moveBlock, updateBlock, updateRecipe,
  // the person's own pages (Vandaag): read here, edited only through the screen ops
  getActiveScreen, materializeScreen, forYouRows,
  // the in-app banner over the same rows (the shared driver; this screen only paints it)
  createBannerDriver, notifyPolicyKey,
  // δ.2 — per-message delivery state for optimistic circle chat sends.
  createAppDeliveryMap,
  statingPolicyStore, saveCircleSettings, circleAppsNarrowing,
  // profile-update propagation — the silent "pull-me" entry kind (the roster PULL trigger).
} from '@onderling-app/basis';
// B (circle bot) — v2 free-text→LLM→command surface (shared with web). Deep-imported like the other
// v2 modules (circleChatReceiver etc.) since they're not on the basis barrel.
// S6.A — manifest-driven inline buttons on bot replies (the resurrected inline menu), shared with web.
import { buildManifestsByOrigin } from '../../core/composeManifests.js';
// B4 — leaving a circle prunes it on THIS device (address bindings + the authorize snapshot), and
// de-registers its per-circle address on the transport. Both shared with web; the transport handle
// is the only per-shell part, passed in as `unregister`.
import { leaveCircleLocally } from '../../../../basis/src/v2/circleMembershipHygiene.js';
import { whereLeaveLands } from '../../../../basis/src/v2/leaveLanding.js';   // where a leave lands: the circle list
import { unregisterCircleAddressesOnRelays } from '../../../../basis/src/v2/circleAddressRegistration.js';
import { basisManifest } from '../../../../basis/src/index.js';
// Which ops the DEVICE declares — the gate on the typed door's general case, read from the one contract
// rather than from a list kept beside it.
const basisDeclaresOp = (opId) => basisManifest.operations.some((o) => o.id === opId);

// the capability gate + the affordance matrix (web≡mobile, shared core).
import { buildCapabilityMatrix, renderMobile } from '@onderling/app-manifest';
// S6.D — is the conversational "chat" projection LLM-enriched here? (user LLM + circle permits)
import { resolveChatAi } from '../../../../basis/src/v2/chatAi.js';
import { nameShown } from '../../../../basis/src/v2/personLabel.js';
// Phase 4 §9/§10 — the settings-surface transport state (relayPref) + the shared composer built-in classifier (G17).
import { resolveRelayUrl, asyncStorageRelayIo } from '../../../../basis/src/v2/relayPref.js';
// The SHARED security-status report — the SAME handler web reaches (circleApp.js). Mobile's circle composer
// classified `/security-status` (it's in CIRCLE_BUILTIN_COMMANDS) but had no branch, so it fell through to the
// bot path — a web≡mobile drift (#18). This restores parity.
import { securityStatus } from '../../../../basis/src/core/localBuiltins.js';
// Task #13 — the onboarding + standing help-bot flow, all logic shared with web (circleApp.js). The mobile
// shell wires the SAME thin seams: provision the help circle, drive onboarding as the bot's chat, and run
// the standing Q&A router with the honest (#37) route-conditional wording.
import {
  HELP_CIRCLE_ID, helpCircleSpec, onderlingBotMember, provisionHelpCircle,
} from '../../../../basis/src/v2/helpCircle.js';
import { createOnboardingFlags, asyncStorageOnboardingIo, keyCardPending } from '../../../../basis/src/v2/onboardingFlags.js';
import { isAlphaTab } from '../../../../basis/src/v2/alphaSurface.js';
import { circleHeadBack, backToCircle, circleViewHead } from '../../../../basis/src/v2/circleHead.js';
import { backText, CLOSE_MARK } from '../../../../basis/src/v2/uiParts.js';
import { tabPageTop } from './partStyles.js';   // the tab page's top: the persona button's line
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
import { attachEntriesFor } from '../../../../basis/src/v2/attachEntries.js';
import { readInviteUsage, joinedSince, memberIdsOf } from '../../../../basis/src/v2/inviteUsage.js';
import { mountPhoneAppOps } from '../../core/phoneAppOps.js';
import { openFilePicker as openMobileFilePicker } from '../../core/filePicker.js';
import QrWithNote from './QrWithNote.js';
import { buildCircleInviteUri } from '../../../../basis/src/v2/circleInvite.js';
import { feedHouseholdRoster } from '../../../../basis/src/v2/householdRosterPairing.js';
// Conversation memory — recent circle turns woven into the bot's interpret context.
import { onShellContentSeal, sealedKeyValue } from '../../../../basis/src/v2/localStoreSeal.js';   // every local store seals at rest — one shared call, web ≡ mobile
import { buildCircleEmbedProviders } from '../../../../basis/src/v2/circleEmbedProviders.js';
// Sealed media (2026-07-11): the per-circle media composition is SHARED src/ (platform-neutral,
// no DOM). Mobile reuses it verbatim — same seal path as web's pinboard noticeboard — so a noticeboard
// image seals per-circle instead of being refused. Do NOT reimplement sealing in the shell.
import { circleMediaBucket, getCircleMediaComposition, circlePictureResolver } from '../../core/circleMedia.js';
import { buildSelfMediaComposition, makeResealMediaForCircle } from '../../../../basis/src/v2/profileMediaReseal.js';
import { openMediaFilePicker, encodePickedImage } from '../../core/mediaPicker.js';
import { resolveSealedThumbUri } from '../../core/mijHost.js';
import { NO_PERSONA_INITIALS, loadPersonaAvatar } from '../../../../basis/src/v2/personaAvatar.js';
import { headerColourSeed } from '../../../../basis/src/v2/looks.js';
import { activeSelves, circlesInSet, contactsInSet, writeAs, switcherModel } from '../../../../basis/src/v2/personaSet.js';
import PersonaSwitcherModal from './PersonaSwitcherModal.js';
import { getCirclePodFetch, getCircleActorWebId, getCirclePodWebId, setCircleContactsSource, outboundSharesForAdmin, revokeOutboundForMember, unshareItemFromCircle } from '../../core/circlePods.js';
import { buildCircleLlmProviders } from '../../../../basis/src/v2/circleLlmProviders.js';
// the shared confirm gate at the dispatch waist (mobile presenter: Alert.alert, destructive style).
import { createUserLlmDefaultStore, asyncStorageUserLlmIo } from '../../../../basis/src/v2/userLlmDefault.js';
import { validateUserLlmConfig, ownModelOf, ownRouteOf } from '../../../../basis/src/v2/userLlmRuntime.js';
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
// generic screen drill-down (row → detail with selection context),
// the mobile twin of web's openCircleScreenPanel wiring.  The drill/selection/
// fetch logic is SHARED (src/v2/screenDrilldown.js) — the portable core module
// only binds renderMobile + the {circleId, ...selection} host-context shape.
import CircleAvailabilityScreen from './CircleAvailabilityScreen.js';
import CircleViewAsScreen from './CircleViewAsScreen.js';
import CircleAdvisorScreen from './CircleAdvisorScreen.js';
import CircleOfferingEditorScreen from './CircleOfferingEditorScreen.js';
import CircleFolioScreen from './CircleFolioScreen.js';
import CircleRulesScreen from './CircleRulesScreen.js';
import { changeRulesDoor, readCircleRules, rulesForSave } from '../../../../basis/src/v2/governanceDoors.js';
import CircleRulesConsentScreen from './CircleRulesConsentScreen.js';
import CircleTabBar, { PlusDialButtons } from './CircleTabBar.js';
import { landStartLine, startScreenBare, startScreenReady } from '../../rn/StartLineCover.js';
import { plusDialFor, plusPress, PLUS_MIDDLE_KEY } from '../../../../basis/src/v2/plusDial.js';
import CircleScreenView from './CircleScreenView.js';
import PersonaButton from './PersonaButton.js';
import { watchRelayConnected } from '../../../../basis/src/v2/connectionWatch.js';
import CircleRecipeEditorScreen from './CircleRecipeEditorScreen.js';
import VandaagCustomiseModal from './VandaagCustomiseModal.js';
import VandaagPlusModal from './VandaagPlusModal.js';
import { createPlusThread, plusThreadId } from '../../../../basis/src/v2/plusThread.js';
import { heldCardAnswer } from '../../../../basis/src/v2/connectionYes.js';   // a connected program's card (web twin)
import { createPlusDoor, plusRouteLine, plusCardDoor } from '../../../../basis/src/assistant/plusDoor.js';
import { doorOnly } from '../../../../basis/src/ownActions.js';   // the door a call is made by, a model's with its offered set (web twin)
import { createBotThreads, memoryThreadStore } from '../../../../basis/src/v2/botThreads.js';
import { plusSuggestionPoolInSlices, plusOp, plusFollowUp, plusEditFor, plusSaveOp, plusRemoveOp, plusShareOp, plusShareTargets, orderedPlusActs, PLUS_ACTS, OWN_USAGE_SCOPE, plusLabel, plusCircleOp, plusCardCommands, plusDoneLine, plusOwnLists } from '../../../../basis/src/v2/vandaagPlus.js';
import { sendCircleLine } from '../../../../basis/src/v2/circleLine.js';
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
import IntroDeckModal from './IntroDeckModal.js';   // the introduction's seven cards (web twin: web/v2/introDeck.js)
import { firstOpenThen } from '../../../../basis/src/v2/firstOpen.js';   // the first open's doors (web twin: showFirstOpen)
import CircleGovernanceScreen from './CircleGovernanceScreen.js';   // Wave C §5 — governance surface (web≡mobile)
import { createProposalCounts } from '../../../../basis/src/v2/proposalCounts.js';
import { bindCircleGovernance, REPORT_NO_READER_KEY, openPolicyProposals, proposePolicyChange, makeGovernanceBroadcast } from '../../../../basis/src/v2/governanceAppWiring.js';   // §8 reports + settings-consensus governance
import { onCirclePolicyChange } from '../../../../basis/src/v2/circlePolicyStore.js';   // the open circle follows its policy
import SharedWithMeScreen from './SharedWithMeScreen.js';   // SILENT out-of-circle delivery — personal "shared with me" inbox (web≡mobile)
import { launcherListPaint } from './launcherListPaint.js';
import { bootFailureNotice, storedValueRefusedNotice } from '../../../../basis/src/v2/bootFailure.js';
import { storeNoticeView } from '../../../../basis/src/v2/storeNotice.js';
import { DEVELOPER_PARAM_KEY } from '../../../../basis/src/v2/paramsService.js';
import ThemedTextInput from './ThemedTextInput.js';   // every text input's colours come from the theme (lint-themed-inputs)
import { makeStyles } from './circleLauncherStyles.js';
import { CIRCLE_LLM_BASEURL, CIRCLE_LLM_POLICY } from './circleLlmEnv.js';
import PersonaEditor from './PersonaEditor.js';
import { actionFrequency } from './circleActionFrequency.js';
import CircleDetail from './CircleDetailScreen.js';

// Sealed media: the per-circle composition (ONE dev bucket per app session, the compositions cached per circle) lives
// in src/core/circleMedia.js, so the Node phone reaches the same one; `getCircleMediaComposition` and
// `circlePictureResolver` are imported from there.

// Wrap a top-level surface (Circles / Stroom / Mij) with the bottom tab bar.
// A page under the settings button (its home, a group, the circle chooser, the log report, Advanced) stands in the frame
// by the shared rule (web's too): the bar shows, no tab is lit (Settings is on none), and no gear
const settingsPageBar = (openSettings) => ({ active: SETTINGS_PAGE_CHROME.activeTab, onSettings: SETTINGS_PAGE_CHROME.gear ? openSettings : null });

/** The persona button before the persona is read: the shared no-persona mark, as the web paints it (personaAvatar.js). */
const NO_AVATAR = Object.freeze({ initials: NO_PERSONA_INITIALS });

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
      {/* both stand from the first frame, before the agent has read the persona (the phone's first screen comes before
          the agent): the button's disc is empty until then, so nothing pops into the header a second after the start */}
      <PersonaButton avatar={avatar ?? NO_AVATAR} availability={avatar?.availability ?? null} connected={!!avatar?.connected} onPress={onAvatar} />
      {typeof onSettings === 'function' ? <SettingsButton onPress={onSettings} /> : null}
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
          enabledApps: circleAppsNarrowing(selectedPolicy),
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
      // the first read through the agent, kept or failed: the screen has what it will show, the start's line may land;
      // a read without the agent (it boots after the landing, App.js) shows what stands until the agent is up: land on it
      if (resolveSkill) startScreenReady(); else startScreenBare();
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

  const onLeaveCircle = useCallback((cid, circle) => {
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
            // left from inside the circle (its admin panel) too: the open page would show a circle the person is no longer in
            if (whereLeaveLands({ leftCircleId: cid, openCircleId: selected?.id ?? null }) === 'circles') closeCircle();
          },
        },
      ],
    );
  }, [bundle, pinStore, load, selected]);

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
                  {/* made with no connection point: this persona's NKN stays on until the invite ends, and whether anyone can join over it (web twin: invite-nkn-kept-on) */}
                  {inviteFor.nknKeptOn ? (
                    <Text style={styles.inviteHint} testID="invite-nkn-kept-on">{t(inviteFor.nknNotice ?? 'circle.invite.nkn_kept_on_no_pod')}</Text>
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
    const r = await Promise.resolve(op.own ? plusAsSelf(asSelf, door)(op.app, op.opId, op.args) : (doorOnly(door) ? bundle?.callSkill?.(op.app, op.opId, op.args, doorOnly(door)) : bundle?.callSkill?.(op.app, op.opId, op.args))).catch((e) => ({ ok: false, error: e?.message ?? String(e) }));
    if (r?.ok === false || r?.error) return { error: t('circle.vandaag.plus_failed', { error: r.error ?? '' }) };
    refreshScreensBook();
    return { done: plusDoneLine(r, { opId: op.opId, args: op.args, t }) };
  };
  // a call AS the self ticked in the "+" (the waist's actAs): it rides that self's own lane; the default needs no saying.
  // Through the wrapped waist for every self (a persona's act paints the strip and names its door as the general self's
  // does); `door`: the door the "+" read it through (its own record, ownActions.js) — web twin: circleApp `callAs`
  const plusAsSelf = (asSelf, door = undefined) => {
    const actAs = asSelf && asSelf !== 'default' ? (heldSelves.find((p) => p.id === asSelf)?.webid ?? null) : null;
    const ctx = actAs || doorOnly(door) ? { ...(actAs ? { actAs } : {}), ...(doorOnly(door) ?? {}) } : undefined;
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
            for (const c of plusCardCommands(card)) { last = await plusRunInCircle(c, circleId, asSelf, plusCardDoor(card)); if (last?.error) break; }   // the yes by the line's door, as the no (web twin)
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
        {/* clear the status bar: the page starts on the persona button's line (`tabPageTop`) */}
        <View style={{ flex: 1, padding: 16, paddingTop: tabPageTop(insets?.top), backgroundColor: theme.color.paper }}>
          {/* the day this page is about, above everything: a day, not a list. It is the tab head's title (the line every
              tab shares, web twin: paintTabHead); the pages or the way back hang under that line */}
          <TabHead title={dayHeader(Date.now(), { locale: dateLocaleOf(t) })} testID="vandaag-head" titleTestID="vandaag-day">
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
          </TabHead>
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
            // tapped before the agent is up (the phone draws this screen first, the staged start): said, never a dead tap;
            // a boot that failed will not come up, so that is said instead of "still starting"
            if (!bundle?.callSkill) {
              const failed = bootFailureNotice(bootFailure ?? bootError);
              Alert.alert('', failed ? t(failed.key, failed.params) : t('circle.launcher.still_starting'));
              return;
            }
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
        onLeave={() => onLeaveCircle(selected.id, selected)}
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
        selfIn={(cid) => { try { return bundle?.agent?.circleSelf?.(cid ?? null)?.webid ?? null; } catch { return null; } }}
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
      <View style={[styles.page, { paddingTop: tabPageTop(insets?.top) }]} testID="circle-launcher">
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
      <ScrollView style={[styles.page, { paddingTop: tabPageTop(insets?.top) }]} contentContainerStyle={{ paddingBottom: FAB_CLEARANCE }} keyboardShouldPersistTaps="handled" testID="circle-nearby-screen">
        <TabHead title={t('circle.nearbyScreen.title')} testID="nearby-head" />
        {introNote}
        <NearbyWizard wizard={wizard} roomView={roomView} offers={own.publishedSkills ?? []} chat={!!allows.chat} onPickRoomSelf={onPickRoomSelf} onPrefillCard={onPrefillCard} styles={styles} />
      </ScrollView>
    );
  }
  return (
    // ONE scroll column for the whole room (the walk of 2026-10-26: the peer list took the full height and the sections
    // below it sat at the bottom edge, unreachable): the peers are sized to their content and everything scrolls together.
    <ScrollView style={[styles.page, { paddingTop: tabPageTop(insets?.top) }]} contentContainerStyle={{ paddingBottom: FAB_CLEARANCE }} keyboardShouldPersistTaps="handled" testID="circle-nearby-screen">
      {/* no "← circles": Nearby is a tab of its own, not a page under Circles */}
      {/* the tab head, the title alone: Nearby has no gear, the state line below is the door to its menu (`nearbyStateLine`) */}
      <TabHead title={t('circle.nearbyScreen.title')} testID="nearby-head" />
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
