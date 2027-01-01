/**
 * basis v2 — circle app boot (DEFAULT web entry, `index.html`).
 *
 * The v2 circle app is the landing page.  Per v2 §1 + §4 (and the
 * v2-design-is-canon decision), chat IS the circle view.  The classic
 * chat shell (web/main.js + classic.html) was removed 2026-06-29 once
 * the browser suite migrated to v2 and its flows had v2 equivalents.
 * Reuses the same bundled agent factory + shared circle
 * model. Opening a circle sets the active circle (F1) and shows the
 * circle view; the admin's `policy.view` axis chooses whether that lands
 * on CONVERSATION (chat) or the recipe'd Screen (§4).  "+ new circle" creates
 * one via the existing createGroupV2 path and refreshes.
 *
 * ⚠ Needs a browser check: agent boot, live circle data, and create are
 * not unit-verifiable here (renderer/model/scope/content/create logic
 * are covered by tests).
 */

// Buffer polyfill (with base64url) — on-device signing runs in this browser bundle;
// installed for side effects, must precede any code that signs a contribution. See the shim's header.
import { contactParts, contactRowNamed } from '../../src/v2/contactId.js';
import { buildShellSealedDataSource } from '../../src/v2/shellSealedDataSource.js';   // a shell's own store: sealed, never before the key
import { storageName } from '../../src/v2/storageRegister.js';   // every storage name from the one register
import { pinsOf, pinKey, paintablePins, openPin } from '../../src/v2/plusPins.js';
import { usageRows } from '../../src/v2/actionFrequency.js';
import { processRefusalLog, noteKeyFanFailed } from '../../src/v2/refusalLog.js';
import { circleAvailabilityFor, adminStateOf, viewerAdminState } from '../../src/v2/opAvailability.js';
import { isPairCircleId } from '../../src/v2/pairCircleId.js';
import { dayHeader, dateLocaleOf } from '../../src/v2/whenWords.js';
import { startScreenShell } from './screenShell.js';
import { openIdentityLinkSheet } from './identityLinkSheet.js';
import { loadCompanionGrantPicker, companionGrantText, loadCompanionGrantRows, companionRevokeText, pendingRevokeLine } from '../../src/v2/companionGrant.js';
import { isScreenAddress } from '../../src/v2/screenView.js';
import { PERSON_NODE_STORE_OPTS } from '../../src/v2/personNodeStore.js';
import { lazyOwnStore } from '../../src/v2/ownDevicesStore.js';
import { mijScreenBlocks, todayTopBlocks } from '../../src/v2/mijScreen.js';
import { browserDeviceName } from '../../src/v2/deviceName.js';
import '../../src/web/shims/bufferPolyfill.js';

// Dev: mirror the privacy-first structured log (@onderling/logger) to the browser console. Prod fills the
// buffer only; a bug-report door reads it (pending — see the report kind's appender note). PII-safe.
import { configureLog, consoleSink } from '@onderling/logger';
import { flushPendingSaves, notReadableStores, onNotReadableChange } from '@onderling/local-store';
if (import.meta.env?.DEV) configureLog({ sink: consoleSink });

import { createPeek } from '../../src/v2/circlePeek.js';
import { myCircleIds } from '../../src/v2/myCircleIds.js';
import { readTestModel, testModelProviders, testModelSetting } from '../../src/v2/testModel.js';
import { startsWhenFramed } from '../../src/web/ownWindow.js';
import { initLocalisation, t, setLang, detectDeviceLang, currentLang,
  parseInput, mergeManifests, resolveDispatch, runDispatch, scopeReadyDispatch,
  scopePinboardCallSkill, sendKeepingWords, createPodReadBack, createCirclePodProducer, createCircleControlAgentRouter, notePodAgentFor, realPodRouting, circleRootFor, recordedCirclePodUri, ownsCircleRoot, seedCircleRoster, createProducerKeyWait, followRestoreAnswers, isSealedPosture, sealedAnswer, memberStatusReader, runKeyAudienceCheck,
  circleStoreMode,
  isNoticeboardPost,
  NOTICEBOARD_REFRESH_EVENTS,
  responderChoices,
  noticeboardIntentOf,
  memberLabelFor,
  basisManifest, AppRegistry, filterCatalogue } from '../../src/index.js';
// S4 pod foundation — per-circle sealed storage producer. The pod-client + in-memory
// pseudo-pod machinery is web-layer (kept out of the shared src so it stays portable);
// the producer just consumes the injected makePodClient/generateKeypair.
import { PodClient, generateKeypair as podGenerateKeypair, createSealedPodClient, SolidOidcAuth,
  recipientStrategy as podRecipientStrategy,
  sealingPublicKeyFromNetworkKey as podSealingPublicKeyFromNetworkKey } from '@onderling/pod-client';
// #36 pod-sync — the shared factory that builds the register's self-sealed, path-mapped settings pod inner
// (kept in src/ so web ≡ mobile by construction; the shell only composes it, no routing logic — invariant 1).
import { createSettingsPodMedium } from '../../src/v2/settingsPodMedium.js';
import { inviteDeepLink, linkRelayCode, keepRelayCode, withoutRelayCode } from '../../src/v2/inviteDeepLink.js';
import { alphaViewMode, isAlphaTab, ALPHA_FALLBACK_TAB } from '../../src/v2/alphaSurface.js';
import { runPendingForget, markerVaultOver, circleIdsFrom } from '../../src/v2/enrolForgets.js';
import { finishRemoveEverythingAtBoot, cancelRemoveEverything, removalTurns, isRemoveMark, removeClearBegan, removeAnsweredWords, ANSWERED_ELSEWHERE } from '../../src/v2/removeEverythingHere.js';
import { removeBrowserExtras } from './browserRemoval.js';
import { checkPhraseForThisDevice, startDeviceOver, readStartOverMark, cancelStartOver, cancelStartOverAsks, wipeKeyValueStorage, deleteDatabases, restorePhraseWithoutAgent, START_OVER_PENDING_KEY } from '../../src/v2/startOver.js';
import { isBasisStorageKey, isBasisDatabase, BASIS_DB_NAMES } from '../../src/v2/basisStorageNames.js';
import { pickRootKeyStore, openKeyDoorAtBoot } from '../../src/core/agent/ownerRootCustody.js';
import { makeBrowserVault } from '@onderling/secure-agent';
import { DEFAULT_PERSONA, personaOfContact } from '../../src/v2/contactPersona.js';
import { contactAddSheetModel, addContactAs, contactLensModel, changeContactLens, contactThreadSelfFor, onContactAdded } from '../../src/v2/contactLens.js';
import { renderContactLensPanel } from './contactLensPanel.js';
import { deleteContact } from '../../src/v2/contactDelete.js';
import { restoreFinishOutcome, restoreFinishCameFrom, confirmAloneIn, replayFlow, flowWorkingKey } from '../../src/v2/restoreFinishView.js';
import { createHistoryPodMedium } from '../../src/v2/historyMirror.js';
import { createRegistryPodMedium } from '../../src/v2/registryCarrier.js';
import { createPseudoPod } from '@onderling/pseudo-pod';
import { circleVersioningFor, getCircleVersionStore } from '../../src/web/circleVersioning.js';
import { pickWebBackend } from '../../src/web/persistentBackend.js';
import { sealedLocalBackend, sealedNamedBackend, circleStorageName, sealedLocalVault, sealedKeyValue, sealedJsonIo, onShellContentSeal, onStoredValueRefused } from '../../src/v2/localStoreSeal.js';
import { circleOfferingDraftIo } from '../../src/v2/circleOfferingDraft.js';   // every local store seals at rest — one shared call, web ≡ mobile
import { VaultIndexedDB, VaultMemory, VaultLocalStorage } from '@onderling/vault';
// S4 circle OIDC — reuse the existing browser Solid-OIDC wrapper (no rebuild). A signed-in
// session routes a sealed circle to the user's REAL pod; otherwise the in-memory pseudo-pod.
import * as podAuth from '../../src/web/podAuth.js';
import { discoverPodRoot, createPodWriter } from '../../src/web/podStorage.js';
// Phase 5 — the bot in the circle composer (mirrors mobile CircleLauncherScreen, on the shared
// engine). The circle bot stack:
// The catalogue manifests (basis, tasks, household, pinboard, folio, calendar, lists, agents), in dispatch
// order — one list, shared with the mobile shell.
import { catalogueManifests } from '../../src/v2/manifestSources.js';
import { buildCircleLlmProviders } from '../../src/v2/circleLlmProviders.js';
import { circleLlmEnv, circleBotPolicy } from '../../src/v2/circleLlmEnv.js';   // the circle bot's model route from the build variables, one decision for both shells
import { interpretToCommand } from '../../src/v2/interpretCommand.js';
import { DEVELOPER_PARAM_KEY, POD_MEMBER_LISTS_PARAM_KEY } from '../../src/v2/paramsService.js';
import { createRelayPrefStore, localStorageRelayIo, resolveRelayUrl } from '../../src/v2/relayPref.js';
import { flushOnLeave } from '../../src/v2/flushOnLeave.js';
import { followCircleChanges } from '../../src/v2/followCircleChanges.js';
import { createShellReads } from '../../src/v2/burstWindow.js';
import { createProposalCounts } from '../../src/v2/proposalCounts.js';
import {
  normalizeRetentionDays, retentionFromDays, DEFAULT_RETENTION_DAYS, daysToMs,
} from '../../src/v2/retentionPref.js';
import { registerCircleAddressesOnRelays, unregisterCircleAddressesOnRelays } from '../../src/v2/circleAddressRegistration.js';
// removing one member from ONE circle, and leaving one, live in shared code: both end by
// re-recording the boundary-authentication snapshot from a fresh roster read, which is the step that
// makes a removal a security change rather than a list edit. web ≡ mobile by construction.
import { leaveCircleLocally } from '../../src/v2/circleMembershipHygiene.js';
import { whereLeaveLands } from '../../src/v2/leaveLanding.js';   // where a leave lands: the circle list
import { removeMemberDoor, doorNoticeKey, afterRemovalNotice, changeRulesDoor, changeRoleDoor, changeSettingsDoor, readCircleRules, rulesForSave } from '../../src/v2/governanceDoors.js';
// "Never share my global address" (Frits, 2026-07-29) — a per-user PUBLICATION lock, distinct from the
// routing fallback: a global address seen in two contexts collapses two personas into one person.
import { SHARE_NKN_ADDRESS_PARAM_KEY } from '../../src/v2/addressSharing.js';
import {
  createConnectionPoints, adoptExistingRelay, adoptInheritedPoint, adoptPointQuestion, localStorageConnectionPointsIo, recordJoinedCirclePoints,
  // Used at module scope to pick the boot relay; it was never imported, so loading the web shell threw
  // `bootRelayUrl is not defined` before anything rendered — a BLANK PAGE, not a degraded one.
  bootRelayUrl, bootRelayUrls,
  createRelayQuestion, withRiddenCircles,
  inviteRelayUrl, removingForgetsRelaySetting, takeUpPoint, takeUpPointByHand, circleRelayUrls, recordMadeCirclePoints,
} from '../../src/v2/connectionPoints.js';
import { renderConnectionPoints } from './circleConnectionPoints.js';
import { createCirclePodCustody } from '../../src/v2/circlePodCustody.js';
import { createCircleCacheMedium } from '../../src/v2/circleCacheMedium.js';
import { addressesBot } from '../../src/v2/circleDispatch.js';
import { createAssistantEngine } from '../../src/v2/assistantEngine.js';
import { followUpClaim } from '../../src/v2/assistantFollowUp.js';
// Conversation memory — recent circle turns woven into the bot's interpret context.
import { recentCircleTurns } from '../../src/v2/circleMemory.js';
import { createClarifyingDispatch } from '../../src/v2/clarifyingDispatch.js';
// the shared confirm gate at the dispatch waist (web presenter: confirmDialog.js).
import { runConfirmGate } from '../../src/v2/confirmGate.js';
import { renderConfirmDialog } from './confirmDialog.js';
import { renderRelayQuestionDialog } from './relayQuestionDialog.js';
import { relayRefusalSince, saveRelayWithCode } from '../../src/v2/relayCodes.js';   // why a relay refused this device (its tester code)
// …and the confirmation the roster's role control puts in front of a promotion / a step-back, built
// from the op's own declaration + the consequence THIS change carries (shared; mobile builds the same).
import { roleChangeConfirm, removeMemberConfirm, roleChangeNoticeWords, ownSpineOutboxLine, policySaveControlFor } from '../../src/v2/circleRoleControl.js';
import { makeCircleLookup } from '../../src/v2/circleLookup.js';
import { sectionForScreen } from '../../src/v2/pageProjection.js';
import { probeSurface } from '../../src/v2/surfaceProbe.js';
import { makeOpAvailability } from '../../src/v2/opAvailability.js';
// drill-down — selection-context detail screens (agents → agent-detail,
// data-versions → data-version-detail): the shared mapping + fetch seam.
import {
  drilldownForSection, selectionContextFor, fetchScreenItems, itemsFromReply, recordFromReply,
} from '../../src/v2/screenDrilldown.js';
import { createInputHistory } from '../../src/v2/commandSuggest.js';
import { beginFollowUp, beginFormFollowUp, completeMultiFieldFollowUp } from '@onderling/kring-host/followUp';
import { circleReplyText, circleReplySaid } from '../../src/v2/circleReply.js';
import { ceremonyOutcomeText, ceremonyFinished, ceremonyHeldChoices } from '../../src/v2/ceremonyOutcome.js';
import { personasHereRows } from '../../src/v2/personasHere.js';
import { oneToOneBotLabel } from '../../src/v2/botChat.js';
// Telling someone the circle became theirs. The decision (WHO is told, and whether they have signed
// for it yet) is shared; the shell only paints the line and carries the button.
import { caretakerNotice } from '../../src/v2/caretakerNotice.js';
import { scopeCatalogueToApps } from '../../src/v2/circleCatalogueScope.js';
// the default-deny capability gate applied at the user-dispatch waist (dispatchReady).
import { effectiveCapabilities, checkCapability } from '../../src/v2/capabilityGate.js';
import { gateRefusalKey } from '../../src/v2/circleActGate.js';   // a refusal's words, the same for a typed line and a tap
// B · (4c) — the member's capability matrix drives affordance greying/hiding on reply buttons.
import { buildCapabilityMatrix } from '@onderling/app-manifest';
// D / consumer-switch — select the projected PAGE surface (renderWeb) for
// the settings op so the live settings header is manifest-driven (invariant #4).
import { pageForOp, flowForOp } from '../../src/v2/pageProjection.js';
// the interactive list-screen surface (search + category checkboxes + capability-gated rows).
import { renderListBlock } from './listScreen.js';
// record-shaped detail screens (read-only key→value, e.g. agent-detail).
import { renderRecordScreen } from './recordScreen.js';
// personas#1 — the "Mij → persona's" surface (general persona + persona cards + per-circle sharing)
// + its shared read-model; the one "About me" on both shells (the single-persona About-me it replaced is retired).
import { renderMij } from './circleMij.js';
import { saveDriver, removeDriver, matchChoiceTargets, matchUnwrittenNote } from '../../src/v2/driversSection.js';
import { loadMijModel } from '../../src/v2/mijLoader.js';
// feedback-extension P2c — load downloadable extension mappings + the load-time sandbox gate.
import { loadMappings } from '@onderling/pod-routing/mappings';
import { localStorageMappingsStore, WEB_MAPPINGS_DEVICE } from '@onderling/kring-host/mappingsStore';
import { verifyMappings, mappingsToSources } from '../../src/mappings.js';
import { DEFAULT_CIRCLE_ORIGINS } from '../../src/v2/circleSources.js';
import { buildConsentModel, installMapping } from '../../src/v2/extensionInstall.js';
import { createContactSkillRegistry } from '../../src/v2/contactSkillsLive.js';
import { createContactThreadChannel } from '../../src/v2/contactThreadChannel.js';
import { acceptMessageRequest, ignoreMessageRequest, blockFromRequest, messageRequestRows } from '../../src/v2/messageRequestAccept.js';
import { loadOfferingAskRows, answerOfferingAsk, setMayAsk } from '../../src/v2/offeringAskList.js';
import { offeringFieldsOf } from '../../src/v2/offeringAskTurn.js';
import { createPairRoster } from '../../src/v2/pairRoster.js';
import { contactSealChecking, followContactSeal } from '../../src/v2/contactSealMark.js';
import { makeSyncSelection, SYNC_SILOS, SYNC_SILO_PARAM_KEYS, SYNC_KRINGEN_OFF_PARAM_KEY, SYNC_FILE_BYTES_PARAM_KEY, parseKringenOff, serializeKringenOff } from '../../src/v2/syncSelection.js';
import { presendFloorFor } from '../../src/v2/presendFloor.js';
import { loadBookRows, loadContactRoster, sealedContactNameStore } from '../../src/v2/contactsSource.js';
import { nameShown } from '../../src/v2/personLabel.js';
import { rosterRowShown } from '../../src/v2/circleViewAs.js';
import { settleContactAttach } from '../../src/v2/contactAttachOutcome.js';
import { trackContactTurn } from '../../src/v2/contactTurnDelivery.js';
import { createActState, wrapCallSkillWithActState, actStateLine } from '../../src/v2/actState.js';
import { doorOnly, ownActionRows, OWN_RECORD_KEY } from '../../src/ownActions.js';   // the door a turn came through, down to the waist; the record read back
import { recipientSealingKeyResolver } from '../../src/v2/shareRecipients.js';
import { addBotToGraph } from '../../src/v2/addBot.js';
import { createLocalStoragePeerBackend } from '../../src/web/localStoragePeerBackend.js';
import { renderContactsRoster } from './contactsRoster.js';
import { withHelpContact, contactOpenTarget, tileCircles, helpDoorTarget } from '../../src/v2/helpContact.js';
import { renderProfileBasics } from './profileBasics.js';
import { newPersonaArgs } from '../../src/v2/newPersona.js';
import { renderVandaagPlus } from './vandaagPlus.js';
import { sealBoardWrites, boardPostOpener } from '../../src/v2/sealedBoardCall.js';
import { ownModelIn } from '../../src/v2/matchJudge.js';
import { MATCH_JUDGE_PER_DAY_KEY } from '../../src/v2/matchJudgeBudget.js';   // the model's daily match cap (a param)
import { boardResonance } from '../../src/v2/boardResonance.js';
import { renderPersonaPanel } from './personaPanel.js';
import { personaPanelModel, mePanelView } from '../../src/v2/personaPanel.js';
import { meActionsFor } from '../../src/v2/meActionProjection.js';
import { plusDialFor, plusPress, PLUS_MIDDLE_KEY, PLUS_MIDDLE_CHOICES } from '../../src/v2/plusDial.js';
import { addWindowFor } from '../../src/v2/addWindows.js';   // the lists' "+ Add" windows, declared in the manifest
import { createPlusThread, plusThreadId } from '../../src/v2/plusThread.js';
import { heldCardAnswer } from '../../src/v2/connectionYes.js';
import { createPlusDoor, conversationSelf, plusRouteLine } from '../../src/assistant/plusDoor.js';
import { createBotThreads, memoryThreadStore } from '../../src/v2/botThreads.js';
import { plusSuggestionPoolInSlices, plusOp, plusFollowUp, plusEditFor, plusSaveOp, plusRemoveOp, plusShareOp, plusShareTargets, orderedPlusActs, PLUS_ACTS, OWN_USAGE_SCOPE, plusLabel, actRunsAtOnce, plusCircleOp, plusCardCommands, plusDoneLine, plusOwnLists } from '../../src/v2/vandaagPlus.js';
import { circleListsFor } from '../../src/v2/circleGate.js';
import { saveNameCard, nameCardWords, keySnoozeUntil } from '../../src/v2/onboardingStrip.js';
import { saveYourName } from '../../src/v2/yourName.js';   // "Your name" in the person's own editor: one field, both facts
import { typeBackSaid, checkSaid } from '../../src/v2/ownerPhraseWords.js';
import { paintQr } from '../../src/web/paintQr.js';
import { renderPersonaButton } from './personaButton.js';
import { connectedAtRelay } from '../../src/v2/mijWords.js';
import { watchRelayConnected } from '../../src/v2/connectionWatch.js';
import { loadPersonaAvatar, pictureRefOf } from '../../src/v2/personaAvatar.js';
import { parseThemeCache, themeCacheValue } from '../../src/v2/themePref.js';
import { lookNow, lookSettingsFrom, headerColourSeed, lookChoiceModel, DEFAULT_LOOK } from '../../src/v2/looks.js';
import { APPEARANCE_OP, THEME_PARAM_KEY } from '../../src/v2/appearance.js';
import { activeSelves, circlesInSet, contactsInSet, writeAs, switcherModel } from '../../src/v2/personaSet.js';
import { renderPersonaSwitcher } from './personaSwitcher.js';
import { renderCircleAdminPanel } from './circleAdminPanel.js';
import { renderCircleMyData, podIssuerField } from './circleMyData.js';
import { renderSettingsHome, renderCircleSettingsChooser } from './circleSettingsHome.js';
import { settingsGroupFor, settingsGroupForAction, settingsBackFor, SETTINGS_PAGE_CHROME } from '../../src/v2/settingsHome.js';
import { SETTINGS_FOUND_MARK_MS } from '../../src/v2/settingsSearch.js';
import { connectionRows, connectionOpChoices, connectionSectionChoices, connectionSelfChoice, connectionCircles } from '../../src/v2/connections.js';
import { createAppScreenPairing } from '../../src/v2/appScreenPairing.js';
import {
  createDeliverySettingsStore, localStorageDeliveryIo, setDeliverySettingsChangedHook, withDelivery, makeReceiptSender, makeReceiptReceiver, contactReceiptAddresses, rehydrateDeliveryState,
} from '../../src/v2/deliverySettings.js';
import { createFallbackOffer, fallbackOfferStateIo, takeBackFallbackOffer, FALLBACK_OFFER_ACTION } from '../../src/v2/addressFallback.js';
import { followItemDelivery, listNodeItem } from '../../src/v2/itemDelivery.js';
import { repaintItemLines } from './itemDeliveryLine.js';
import { membersStillWithoutAddress } from '../../src/v2/missingAddresses.js';
import { setAddressFallbackReportHook } from '@onderling-app/pinboard';
import { conversationKindsOf, knownConversationKindsOf, showsInConversation } from '../../src/v2/conversationKinds.js';
// key management: reuse the existing restore wizard
// (the slash/page renderers) inside My-data, mounted in a lightweight overlay.
import { renderRestoreFromMnemonicWizard } from '../../src/web/wizards/restoreFromMnemonicWizard.js';
import { renderRecoveryExportWizard, renderRecoveryImportWizard } from '../../src/web/wizards/recoveryFileWizard.js';
// OBJ-2 membership — reuse the classic join wizard renderer in v2 via the same overlay adapter.
import { renderJoinGroupWizard } from '../../src/web/wizards/joinGroupWizard.js';
// web-push subscription orchestration (client half; server delivery is a
// Node-hosted pinboard with VAPID keys). The SW receiver lives at web/sw.js.
import { enableWebPush, disableWebPush, getWebPushState } from '../../src/web/webPushClient.js';
// Objective D / Surface 4 — generic docked side-panel renderer for manifest ops
// that declare `surfaces.page` (first LIVE consumer: the my-data relay-URL editor).
import { openPagePanel } from '../../src/web/pagePanel.js';
import { routeScan, scanOpResultWords, scanSayKey, botAddConfirm } from '../../src/v2/scanRoute.js';   // Me → Scan / `/scan-qr`: the route table of declared targets
import { opFormOrRun } from '../../src/forms/opFormOrRun.js';   // a declared op with part of its args known: the form, or it runs
import { makePickerFetcher, ceremonyChoices } from '../../src/forms/pickerChoices.js';
import { renderForm } from '../../src/web/domForm.js';
// client-side image-attachment encoder (Canvas resize + thumbnail → the
// inbound shape pinboard.postRequest expects).
import { encodeImageFile, attachRefusal } from '../../src/v2/attachmentEncoder.js';
// media — the LIVE sealed-media composition for the active circle: the circle's own
// seal strategy + a (dev-grade, in-memory) bucket + the deny-by-default gate feed
// createMediaEmbed's injected seams. Sealed-only: a p0/p1 circle composes to null and
// the circle composer shows NO attach affordance. Swap point for real infra (S3/R2 +
// Solid verifier) is recorded in circleMediaGateway.js.
import { createCircleMediaComposition, makeDevMediaBucket } from '../../src/v2/circleMediaGateway.js';
import { createFanMediaBucket, circleBoxesOf, FAN_FILE_MAX_BYTES } from '../../src/v2/circleMediaFan.js';
import { viewCircleFile, forgetPostFiles, openCircleCardLine } from '../../src/v2/circleFileView.js';
import { buildSelfMediaComposition, makeResealMediaForCircle, circleCarriesMedia } from '../../src/v2/profileMediaReseal.js';
import { createOpenDecisions } from '../../src/v2/openDecisions.js';
import { bindCircleGovernance, REPORT_NO_READER_KEY, makeGovernanceRail, makeGovernanceBroadcast, openPolicyProposals, proposePolicyChange, policyProposalNote, policyProposalForAdmin, policyChangeText } from '../../src/v2/governanceAppWiring.js';
import { policyMoved } from '../../src/v2/policyChangeWords.js';   // an open circle drawn again when its policy moved
import { GOVERNANCE_OPEN_ACTION } from '../../src/v2/governanceNotices.js';
import { voteFailedLine, enactOutcomeLine } from '../../src/v2/governanceView.js';
// The lane table both shells (and a headless device) build from one place.
import { pullCircleLanes } from '../../src/v2/circleLanes.js';
import { applyRulesUpdates, preservedRulesStatementsFor } from '../../src/v2/rulesUpdateLane.js';
import { saveCircleSettings, statingPolicyStore, makeCirclePolicyLane, sealedPolicyHeadStore, membersOfViaSkill } from '../../src/v2/policyUpdateLane.js';
import { stashEnrollOffer, consumeEnrollOffer, consumeCircleEntry, enrollOfferLink, enrollOfferFromLink, pendingEnrollOffer, restoreFinishApplies, openOfferPersonas, ENROL_PERSONAS_PARAM, ENROL_GENERAL_PARAM, enrolPickState, togglePick, pickerRows, pickPrimary, enrolPickArgs, enrollOfferErrorKey } from '../../src/v2/enrollOffer.js';
import { installWebSignatureEquation } from '../../src/v2/signatureEquations.js';
import { runStartQueue, startQueueSiblings } from '../../src/v2/startQueue.js';
import { createVersionWatch } from '../../src/v2/appVersion.js';
import { storeNoticeView } from '../../src/v2/storeNotice.js';
import { renderUpdateBar } from './updateBar.js';
import { renderHostFrame } from './hostFrameBar.js';
import { hostFrameOf } from '../../src/v2/hostFrame.js';
import { renderPersonCard } from './personCard.js';
import { createPersonClock, webAppState } from '../../src/v2/personClock.js';
import { personWeekOn, switchPersonWeek } from '../../src/v2/personWeekOverview.js';
import { contactCardFromLink, loadShareMyContact, sharedLinkState, sharedLinkWords, withdrawSharedLink } from '../../src/v2/contactCardLink.js';
import { flipCardRoute } from '../../src/v2/cardRoutes.js';
import { contactNknState, contactNknArgs, nknSettingsState, nknSettingsArgs } from '../../src/v2/contactNkn.js';
import { buildContactUnread, totalUnread, sealedContactSeenStore } from '../../src/v2/contactUnread.js';
import { createCircleSeenMarks, circleSeenMarksIo } from '../../src/v2/circleSeenMarks.js';
import { renderShareMyContact } from './shareMyContact.js';
import { backendSnapshotIo } from '../../src/v2/eventLogPersistence.js';
import { buildSubjectLabeler, subjectLabelerFor } from '../../src/v2/governanceView.js';
import { noticeWants } from '../../src/v2/noticeSettings.js';
import { renderGovernancePanel } from './circleGovernancePanel.js';
import { createMediaEmbed, circleFileMessage } from '../../src/core/handlers/mediaEmbed.js';
import { makeCirclePictureResolver } from '../../src/web/pictureResolver.js';   // a sealed picture ref → an object URL, its type from the bytes
// S6.A — manifest-driven inline buttons on bot replies (the resurrected "inline menu").
import { embedButtonsForReply, embedsFromReply } from '../../src/v2/replyEmbeds.js';
// S6.C — per-user preference selecting which projection (inline / screen / minimal) renders.
import { selectSurfaceButtons, createSurfacePrefStore, registerSurfacePrefIo, SURFACE_PREFS, showsBotActionsSetting } from '../../src/v2/surfacePref.js';
// S6.D — is the conversational "chat" projection enriched by an LLM here? (user-loaded LLM + circle permits)
import { resolveChatAi } from '../../src/v2/chatAi.js';
// §4 storage-policy bridge — the circle `pod` axis drives pinboard's authoritative
// four-tier circle storage policy (admin-gated, one-way) instead of going nowhere.
import { pushCircleStoragePolicy } from '../../src/v2/circleStoragePolicy.js';
// Real ACP `sharing` for sealed circles on a real pod — a member redeem grants pod
// read of the circle container (true multi-device). Verified in circlePod2Pod.css.test.js.
import { createCirclePodSharing } from '../../src/v2/circlePodSharing.js';
// Calendar cross-peer fan-out — wrap the dispatch callSkill so a successful
// calendar op fans its invite/RSVP envelopes out over the peer transport.
import { withCalendarOutbound } from '../../src/core/handlers/calendarOutbound.js';
// embeds[] — resolve a cross-object ref to a live title for the "See also" chips.
import { enrichEmbedsWithTitles } from '../../src/v2/embedResolve.js';
// Calendar INBOUND ingest — receive invite/RSVP/cancel envelopes from peers.
import { replyToPost }              from '../../src/v2/replyToPost.js';
// Theme B — the settings chatbot: template-driven guided setup (remote-loadable, bundled fallback).
import { renderGuidedSetup } from './guidedSetupPanel.js';
import { startGuidedSetup, submitGuidedStep, guidedPolicyPatch, loadSettingsTemplate, DEFAULT_SETTINGS_TEMPLATE } from '../../src/v2/guidedSetup.js';
// In-app onboarding (task #13, Phase 1) — the default HELP circle with the Onderling-bot as its sole
// relation:'agent' member, plus the guided onboarding conversation rendered as the bot's chat. All logic
// is shared src/; this shell only provisions through the real create path + posts the driver's bubbles.
import {
  HELP_CIRCLE_ID, helpCircleSpec, helpCircleRoster, onderlingBotMember, provisionHelpCircle,
} from '../../src/v2/helpCircle.js';
import { buildOnboardingTemplate, loadOnboardingTemplate } from '../../src/v2/onboardingTemplate.js';
import { onboardingTurn, answerOnboarding, parseOnboardingAction } from '../../src/v2/onboardingChat.js';
import { createOnboardingFlags, localStorageOnboardingIo, keyCardPending } from '../../src/v2/onboardingFlags.js';
import { renderIntroDeck } from './introDeck.js';
import { renderFirstOpen } from './firstOpen.js';
import { firstOpenThen, addressCarriesAct } from '../../src/v2/firstOpen.js';
// Task #13 Phase 2 — the standing help Q&A: the tag-to-address gate + the deterministic-answer router
// (both pure, shared src/). The web shell only posts the descriptors they return + runs the LLM leg.
import { botIsAddressed, namesAFunctionMember } from '../../src/v2/botAddress.js';
import { stripBotTag } from '../../src/v2/circleDispatch.js';
import { routeHelpMessage, helpTopicChips, resolveHelpTopic, parseHelpAction, helpConsentAction, helpLlmLabelKeys } from '../../src/v2/helpChat.js';
// #38 — the DEDICATED help-answer LLM path: a freeform layer-2 ask is ANSWERED (grounded in the kaartjes),
// not routed through the tool-selection prompt (which maps a help question to no op → null → fallback).
import { answerHelpViaLlm } from '../../src/v2/help/helpLlm.js';
import { helpCardsDeck as helpDeck } from '../../src/v2/help/helpCards.js';   // the site's cards + the app's how-to cards
import { resolveCircleLlm } from '../../src/v2/llmPicker.js';
// Task #13 Phase 2 — the onboarding "Ja, help me" handoff opens the RICH 5-step create wizard.
import { renderCreateGroupWizard } from '../../src/web/wizards/createGroupWizard.js';
// B #64 — apply an authored remote recipe (loaded+validated → active circle policy) via the shared apply-wiring.
import { loadAndApplyRecipe } from '../../src/v2/recipeApply.js';
// B · consent-card — REVIEWED recipe apply: load→review model, then apply-with-opt-outs through the SAME gate.
import { loadRecipeForReview, applyReviewedRecipe } from '../../src/v2/recipeConsent.js';
// S6.C (per-circle) — gate an app's surfaces by the circle's policy.features.
import { isAppSurfaceEnabled } from '../../src/v2/appFeature.js';
import { renderContactThread } from './contactThread.js';
import { contactSendRoute } from '../../src/v2/contactsSource.js';
import { sendA2ATask, PeerGraph, discoverA2A } from '@onderling/core';
import { showConsentCard } from '../../src/web/extensionConsentCard.js';
// (localStoragePolicyIo is already imported below with createCirclePolicyStore)
import { createUserLlmDefaultStore, localStorageUserLlmIo } from '../../src/v2/userLlmDefault.js';
import { createSingleFlight } from '../../src/v2/singleFlight.js';
import { askMatchChoices, askMatchThreadId, createAskMatchSkips, localStorageAskMatchSkipsIo } from '../../src/v2/askMatches.js';
import { applyUserLlmRuntime, validateUserLlmConfig, ownModelClient, ownRouteOf, circleRoutesOf } from '../../src/v2/userLlmRuntime.js';
import { circleAssistantReply, sendOnceLine } from '../../src/assistant/circleWords.js';
import { createRealHouseholdAgent } from '../../src/web/realAgent.js';
import { EventLog } from '../../src/eventLog.js';
// basis's own ops, mounted on the agent's waist at boot. Until this, the v2 web shell was the only
// composition that never built the table at all — which is why every Advanced row for a basis op did
// nothing here (`unknown appOrigin "basis"`), and why `/find` and `/brief` had no web route either.
import { createLocalBuiltins } from '../../src/core/localBuiltins.js';
import { createComposerCommands } from '../../src/v2/composerCommands.js';
import { composerReplyToStream } from '../../src/v2/composerReply.js';
import { attachEntriesFor, attachEntryForType, attachFormOp, attachEntryArgs, attachEntryPinnable } from '../../src/v2/attachEntries.js';
import { readInviteUsage, joinedSince, memberIdsOf } from '../../src/v2/inviteUsage.js';
import { cardForCreatedItem, composerArgs } from '../../src/v2/createdCard.js';
import { computeEmbedButtons } from '../../src/core/embedButtons.js';
import { listsManifest } from '../../../lists/manifest.js';
import { makeListsOps, submitListAdd } from '../../src/v2/listsOps.js';
import { openCircleForWrite } from '../../src/v2/circleWriteOpen.js';   // a write opens its circle; one left is refused
import { rowAuthorFor } from '../../src/v2/rowAuthor.js';
import { runBrief, createBriefCache } from '../../src/brief.js';
import { runFind } from '../../src/find.js';
// δ.2 — per-message delivery state for optimistic circle chat sends.
// Sibling of the EventLog (which stays append-only); read at render
// time by circleView to surface pending/failed icons.
import { createAppDeliveryMap } from '../../src/v2/deliveryState.js';
// Phase 2 — shared circle chat send primitives (optimistic event + best-effort fan-out), web + mobile.
import { circleChatMessageEvent } from '@onderling/kring-host/circleBroadcast';
import { sendCircleLine, appendCircleLine, fanCircleLine } from '../../src/v2/circleLine.js';
import { sendContactLine } from '../../src/v2/passLine.js';
import { circleReplyRows, contactReplyRows } from '../../src/v2/passedReply.js';
import { makeKeyEventLogSink, recipientAddrsFromRoster, recipientWebidsFromRoster } from '@onderling/kring-host/keyEventLogSink';
// "only you" vs "whole circle" — message scope (a data property; the badge renders it).
import { scopeForReply } from '../../src/v2/messageScope.js';
import {
  circleRows, chatRows, mutedActorSet, sendersToPlace,
} from '../../src/v2/circleStream.js';
// The agent-detail activity card's rows — the device log narrowed to one agent (batch-4 trail).
import { agentActivityRows } from '../../src/v2/agentActivity.js';
// The advanced surface's projections (the "default places for any new opId" rule).
import { advancedOpRows } from '../../src/v2/advancedSurface.js';
import { settingsProjection } from '../../src/v2/settingsProjection.js';
import { renderSettingsGroups } from './settingsPanel.js';
// The flows substrate (#63): the one runner + the one projector — the restore-settings
// flow's declaration lives on the params manifest; this shell only paints renderFlow.
import { createFlowRunner, renderFlow } from '@onderling/app-manifest';
import { paramsManifest } from '../../src/v2/paramsManifest.js';
import { CONNECTION_MANIFESTS } from '../../src/v2/connectionManifests.js';
import { householdManifest } from '../../../household/manifest.js';
import { deviceDelegationsOf, ownedNodesOf } from '@onderling/agent-registry';
// profile-update propagation — the silent roster "pull-me" signal (announce on a real roster
// write; receive → re-read the changed rows). No values on the wire, no chat bubble, no wake.
// per-circle ADDRESS announcing: the receive half, and the admin's post-join propagation.
import {
  makeThisDevicePrimary, makePrimaryResultWords, announceOwnCircleAddress,
} from '../../src/v2/circleAddressAnnounce.js';
import { isFeatureEnabled, defaultViewModeFromPolicy, composerGate } from '../../src/v2/circlePolicy.js';
import { buildCircleTabs, DEFAULT_CIRCLE_TAB, featureTabId, featureForTabId, openTabView, tabViewOn } from '../../src/v2/circleTabs.js';
import { circleHeadBack, backToCircle, circleViewHead } from '../../src/v2/circleHead.js';
import { buildTaskRows, taskRowItem } from '../../src/v2/taskRows.js';
// D1 (§5A) — per-circle action-frequency counter behind the quickActions block.
import { createActionFrequencyStore, actionFrequencyIo } from '../../src/v2/actionFrequency.js';
import { makePeerRouter } from '../../src/core/handlers/peerRouter.js';
// No-pod group-key rotation, RECEIVE side: record a fanned key-event into the local per-circle log +
// fold the recorded events into the key chain on a content read (the counterpart to the key-event log sink).
import { createKeyEventStore, circleContentStrategy } from '../../src/v2/keyEventStore.js';
import { KEY_STATEMENT_BROADCAST, keyLaneLanded, selfMayEstablishKey, keyLaneOf, keyRefreshInFlight } from '../../src/v2/keyRail.js';
// OBJ-2 membership — the peer-redeem handshake (joiner ⇄ admin) is shared core; v2 just wires the
// same three factories the classic shells use (groupRedeem.js) into its peer router + join glue.
import { makeSendGroupRedeemRequest, relayMayCome, lateRedeemSender } from '../../src/core/handlers/groupRedeem.js';
// personas#2 — post-join "share to this circle": the same request/ack + orchestrator trio, wired
// into the peer router alongside group-redeem (member ⇄ admin roster-property push).
import { shareDisclosureToCircle, createDisclosureShareMemo, localStorageDisclosureShareIo } from '../../src/core/handlers/personaPropsUpdate.js';
// drivers #5 (b) — flag noticeboard posts that resonate with my private drivers (on-device match).
import { matchModesOf, setMatchMode } from '../../src/v2/matchSteering.js';
import { createMatchDeclines, localStorageMatchDeclinesIo, sayNotForMe } from '../../src/v2/matchDeclines.js';   // the persona's "use for matching" choice per driver in a circle
import { buildCircleInviteUri, joinCircleFromInvite } from '../../src/v2/circleInvite.js';
import { loadCircleStoragePod, circleKeepsSharedPod } from '../../src/v2/circleStoragePolicy.js';
// connectivity — populate the app PeerGraph with the admin's per-transport
// addresses from a decoded invite BEFORE the redeem, so the secure router resolves
// the relay/nkn wire address (`addressesOf`) instead of degrading to the bare pubKey.
import { decodeInvite as decodeInviteForPopulate, populateAdminAddressesFromInvite } from '../../src/core/wizards/joinGroupState.js';
import { feedHouseholdRoster, makeCircleReachable } from '../../src/v2/householdRosterPairing.js';
// γ-next.recipe — receiver + pending-cache substrate for the recipe broadcast.
import { createCircleRecipePendingStoreLocal } from '../../src/v2/circleRecipePendingStorage.js';
// γ-next.policy — receiver + pending-cache substrate for the policy broadcast.
// δ.1 — per-screen materialized-blocks cache (cache-first render + bg refresh).
import { createScreenBlocksCacheLocal } from '../../src/v2/screenBlocksCacheStorage.js';
import { createKeptCircles, keptCirclesStorage, keptCircleRow, keptPictureView, mayKeepPicture } from '../../src/v2/keptPicture.js';   // the kept picture: shown until the live state is caught up (phone parity)
import {
  createCircleRecipeStore, localStorageRecipeIo, localCircleRecipeStore, getActiveRecipe,
  addRecipe, renameRecipe, removeRecipe, setActiveRecipe,
  addBlock, removeBlock, moveBlock, updateBlock, updateRecipe,
} from '../../src/v2/circleRecipe.js';
import { materializeRecipe, materializeBlock } from '../../src/v2/circleRecipeBlocks.js';
// The person's own pages (Vandaag): read here, edited only through the screen ops (no book function is called from
// this shell to change the book).
import { localUserScreenStore, getActiveScreen } from '../../src/v2/userScreens.js';
import { ensureVandaagBook, expandedPage, customiseModel, customiseOp, vandaagLandingKey } from '../../src/v2/vandaag.js';
import { createScreenHead } from '../../src/v2/screenHead.js';
import { watchCircleChanges, knowsNamedCircle } from '../../src/v2/headCircleWatch.js';
import { startTabFor, LAST_TAB_STORAGE_KEY, START_SCREEN_CHOICES } from '../../src/v2/startScreen.js';
import { renderVandaagCustomise, CUSTOMISE_UI_START } from './vandaagCustomise.js';
import { openWindow, paintHeader, paintTabHead, paintTabs, askTextWindow } from './uiParts.js';
import { backText } from '../../src/v2/uiParts.js';   // the one back mark, "‹ <place>", both shells
import { materializeScreen, forYouRows } from '../../src/v2/userScreenBlocks.js';
import { createBannerDriver, notifyPolicyKey } from '../../src/v2/notifyBanner.js';
import { renderCircleView, paintDeliveryChip } from './circleView.js';
import { circleListsOverAgent } from '../../src/v2/circleListsService.js';   // a circle's lists over the agent's circle store
// the app-level cross-circle SHARE op. The {onShare, policy} binder + resource-URI resolver are
// pod-layer, composed at the pod site below; the op logic itself is shared (web≡mobile) in circleShare.js.
import { sealItem, memoryDataSource } from '@onderling/item-store';
import { createContactDmStore } from '../../src/v2/contactDmStore.js';
import { createAttachmentBlobStore, sealedBlobStore } from '../../src/v2/attachmentBlobStore.js';
import {
  outOfCircleShareOffered,
  shareItemAcrossCircles, shareItemToPublishedKey, shareFailureKey, listSharedResolved, revokeItemShare, circleMemberWebids, adminOutboundShares, stopShareWords, memberRevokeWords, revokeAllForMember,
  shareErrorStatusKey, writableStoreOf,
} from '../../src/v2/circleShare.js';
// objective L · Phase 2 — the out-of-circle recipient picker (thin DOM over the SHARED `pickableRecipients`).
import { renderRecipientPicker } from './recipientPicker.js';
import { renderMandatePicker } from './mandatePicker.js';
// The platform-neutral enforcement assembly (web≡mobile — mobile's circlePods.js calls the SAME builder).
import { buildCircleShareEnforcement } from '../../src/v2/circleShareEnforcement.js';
import { renderContainerCard } from './containerCard.js';      // the nested container card (web DOM)
import { buildHouseholdDataSource } from '../../src/household/persist.js';  // portable persistent DataSource (IDB on web) — submodule import so basis's live path no longer loads the retired household skillRegistry/HouseholdAgent via index.js (L3)

// The WEB confirm presenter: mount the dialog, resolve once on accept(true)/cancel(false), then remove
// the overlay (catchUpChooserModal pattern). Accept-exactly-once / cancel-never-executes belong to the
// shared `runConfirmGate`; this is only how the question gets asked on this platform. Module scope
// because both callers need it — the chat/slash dispatch AND the admin panel's row controls, which
// dispatch their ops directly; a second presenter beside it would be a second way to say yes.
function openCircleConfirmDialog(request) {
  return new Promise((resolve) => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    renderConfirmDialog(container, {
      request,
      onResolve: (accepted) => {
        try { container.remove(); } catch { /* already gone */ }
        resolve(accepted);
      },
    });
  });
}

// The composer "+" is projected per circle now (`attachEntriesFor` over everything the circle
// composes, narrowed by what it can actually do), because a task entry belongs to the tasks app and a
// menu built once from the basis manifest can never carry it. `circleAttachMenu` holds the result.

// The lists service over THE CIRCLE'S OWN STORE — `agent.circleStoreFor(circleId)`, the same
// `CircleItemStore` a task, a message and a noticeboard post live in.
//
// It used to build its own IndexedDB DataSource (`basis.circle-lists-state`) and its own store registry, so
// a circle had TWO stores: the one the rail mirrors and the one lists wrote to. The architecture names
// that exactly — "two stores for one circle is a defect, not a design", and "a type that reaches a peer
// some other way is a second implementation of sync". Nothing carried a list to anybody; the feature
// had a private pod path instead. On the shared store it rides the ONE fan-out path with no lane code
// written, and it obeys the circle's own data-move branch (fan-out · pod-signal · pod-only · ref+blob)
// like everything else — which is the rule Frits stated: circle-dependent, not datatype-dependent.
let _circleListsPromise = null;
function getDefaultCircleLists() {
  if (!_circleListsPromise) {
    _circleListsPromise = (async () => {
      // the one composition every shell uses (circleListsService.js): the circle's own store, opened before a share writes
      return circleListsOverAgent(() => circleHouseholdAgent);
    })();
  }
  return _circleListsPromise;
}

// Connectivity Phase 2 (C3 / the G18 fix) — the DURABLE contact-DM store. The
// contact/bot DM path used to be ephemeral (an in-memory Map lost on reload);
// now `contactThreadChannel` persists every turn through the shared `deliver`
// core into this store. One IndexedDB-backed CircleItemStore (a single 'dm'
// bucket, no type registry so a `chat-message` turn stores without a task
// schema), adapted to the `{ addItems, listOpen }` surface `deliver` expects.
// Lazy + memoised; falls back to in-memory when IDB is unavailable (SSR/tests),
// and any build failure resolves to `null` → the channel stays ephemeral (no
// regression). Passed to the channel as a thunk (the channel is built
// synchronously; this store builds async).
let _contactDmStorePromise = null;
function getContactDmStore() {
  if (!_contactDmStorePromise) {
    _contactDmStorePromise = (async () => {
      try {
        let dataSource;
        try { dataSource = await buildShellSealedDataSource({ dbName: storageName('contactDms'), storeName: 'items', kind: 'messages' }); }   // sealed at rest, built once the key is there
        catch { dataSource = null; }
        // The shared wrapper (web ≡ mobile): one constructor for the durable DM home, both shells.
        return createContactDmStore({ dataSource, localActor: LOCAL_ACTOR });
      } catch (err) {
        if (typeof console !== 'undefined') console.warn('[circleApp] contact-DM store unavailable:', err?.message ?? err);
        return null;   // channel falls back to ephemeral
      }
    })();
  }
  return _contactDmStorePromise;
}

// a SEALED, POD-BACKED lists service per circle (opt-in). When a pod session is present AND the circle
// resolves a sealing strategy (a sealed p2/p3 posture with an available group key), the circle's lists persist
// to the user's REAL pod with content sealed at rest under the group key — the keys BE the canonical
// `resourceUriFor` pod URIs (rootPrefix = `<podRoot>/group/`). Absent a session/strategy this returns null and
// The lists service for a circle. ONE service over the circle's own store — the pod-backed variant is
// gone, and its absence is the point: a circle whose data lives on a pod already has that as its
// data-move branch (`pod-only` / `pod-signal`, `circleDataPolicy.js`), and the circle store honours it
// like it does for a task or a message. A lists-private pod path was a second implementation of sync,
// which is what left lists sharing nothing at all in every circle that had no pod.
async function getCircleLists() {
  return getDefaultCircleLists();
}

// the POD-TIER enforcement binder for a circle's cross-circle SHARE, built at the K plug-in
// point (the sealed-pod path above). Returns `{ onShare, policy }` (write-grant + read-gate over ONE
// `resourceUriFor` + mode) when the circle's pod path is ACTIVE — a signed-in real-pod routing, the
// pod-client's ACP `sharing` surface, AND a resolved sealing strategy. Absent any of those it returns
// null and the share op degrades to the in-memory `shared-ref` behaviour (no grant, no seal, no read
// gate) — the memory/IDB default is byte-unchanged.
const _shareEnforcementByCircle = new Map();   // circleId → Promise<{onShare,policy} | null>
async function getCircleShareEnforcement(circleId, policy) {
  if (!circleId) return null;
  const podRoot = circleRealPodRouting?.podRoot;
  if (!podRoot) return null;                                  // not signed in → memory path
  if (!_shareEnforcementByCircle.has(circleId)) {
    _shareEnforcementByCircle.set(circleId, (async () => {
      try {
        const prod     = await ensureCirclePod(circleId, policy);
        const strategy = await getCircleSealStrategy(circleId, policy);
        const sharing  = prod?.podClient?.sharing;             // client.sharing = { grant, list } (resourceUri shape)
        // This device's per-circle sealing identity (already a group-key
        // recipient). Best-effort; absent ⇒ the shared builder skips the canonical hooks.
        let idKey = null;
        try { idKey = prod?.sealingIdentity ? await prod.sealingIdentity.ensure() : null; } catch { idKey = null; }
        // The platform-neutral assembly lives ONCE in shared src (circleShareEnforcement.js) — web≡mobile call
        // the SAME builder. It requires a real ACP `sharing` (grant+list) AND a resolved seal strategy (p2/p3);
        // otherwise it returns null (decline the pod path — the memory/IDB default is byte-unchanged). It also
        // wires the CANONICAL controller (objective L) from the control agent's group-key resource + this
        // device's sealing identity, re-wrapping the group key to the live origin roster on every grant.
        return buildCircleShareEnforcement({
          sharing, strategy, podRoot,
          controlAgent: prod?.controlAgent,
          idKey,
          // Story 1.2 — let a revoke evict EXACTLY the named grantee. An out-of-circle recipient's sealing key
          // is re-derived from their contact's published network key (the same pure map the grant used), so
          // rotating away from one grantee no longer drops the others. Unresolvable ⇒ the enforcement falls
          // back to the conservative roster-only rotation.
          sealingKeyForRecipient: recipientSealingKeyResolver({
            contacts: loadAllContacts,
            deriveSealingKey: podSealingPublicKeyFromNetworkKey,
          }),
        });
      } catch (err) {
        if (typeof console !== 'undefined') console.warn('[circleApp] share enforcement unavailable:', err?.message ?? err);
        return null;
      }
    })().then((enf) => {
      // "none" is not kept: the producer it needs may come with the agent's bind, or a later policy
      if (!enf) _shareEnforcementByCircle.delete(circleId);
      return enf;
    }));
  }
  return _shareEnforcementByCircle.get(circleId);
}

// Read a circle's policy (storagePosture etc.) best-effort — drives the sealed-pod path for that circle.
async function _circlePolicy(circleId) {
  try { return (await policyStore.get(circleId)) ?? {}; } catch { return {}; }
}
// Resolve a circle's lists service using its own policy (shared by the share write + read paths).
async function _circleServiceFor(circleId) {
  return getCircleLists(circleId, await _circlePolicy(circleId));
}

// A circle's member WebIDs (the pinboard roster op): who a circle share is granted to, and who its stop takes it back
// from. null when the roster cannot be read.
async function _circleMemberWebidsOf(circleId) {
  try { return circleMemberWebids(await resolveSkill('listGroupMembers', { groupId: circleId })); } catch { return null; }
}

/**
 * the app-level cross-circle SHARE write op. Shares ONE item from `fromCircleId` into
 * `toCircleId`'s audience: writes the `shared-ref` into the target AND (pod-active source) lands the ACP
 * read-grant (+ seal via the group key) so the target's members can actually resolve it. Recipients default
 * to the TARGET circle's member WebIDs (a circle share → its members); a pod share REFUSES with no recipient.
 */
async function shareItemIntoCircle({ itemId, fromCircleId, toCircleId, by, recipient, recipients } = {}) {
  let who = recipients;
  if ((!Array.isArray(who) || who.length === 0) && !recipient) {
    // Resolve the target circle's member WebIDs (reuses the existing pinboard roster op).
    who = (await _circleMemberWebidsOf(toCircleId)) ?? undefined;
  }
  // resolve each recipient's SEALING PUBLIC KEY from the TARGET circle's roster, so a cross-circle
  // recipient (NOT in the source's group key) can decrypt the re-sealed content. A recipient missing from the
  // target roster resolves to no key ⇒ deny-by-default (dropped from the re-seal; the grant hook still refuses
  // a keyless recipient-seal). Best-effort: a plaintext/unprovisioned source just gets an empty key set.
  const whoList = Array.isArray(who) && who.length ? who : (recipient ? [recipient] : []);
  let recipientKeys = [];
  try {
    recipientKeys = (await Promise.all(whoList.map((w) => recipientSealKeyFor(toCircleId, w)))).filter(Boolean);
  } catch { recipientKeys = []; }
  return shareItemAcrossCircles({
    resolveService: _circleServiceFor,
    enforcementFor: _shareEnforcementFor,
    // the initiator gate reads the SOURCE circle's admin policy (sharePosture + admins).
    policyOf: _circlePolicy,
    // recipient re-seal: the resolved keys + the injected copy-mode re-sealer (pod-client crypto).
    recipientKeys, sealCopy: sealCopyToRecipients,
    // the share's own copy into the source circle asks that circle first, as its receivers will (the agent's gate)
    mayWriteInto: async (c, a) => (await circleHouseholdAgent?.mayWriteInto?.(c, a)) ?? null,
    itemId, fromCircleId, toCircleId, by: by ?? rowAuthorWeb(fromCircleId) ?? undefined,
    recipient, recipients: who,
  });
}

/**
 * objective L — UN-SHARE (revoke) a recipient's canonical access to an item. Only the `canonical` posture
 * has a revocable in-place grant to rotate; other postures return `not-canonical`. There is no dedicated UI
 * trigger for this yet (a "stop sharing" affordance on a shared item is a follow-up); this is the wired,
 * invocable callable path (used by the substrate test + any future member-removal / un-share event). Rotates
 * the item's group key to the remaining origin recipients + ACP-revokes the departing WebID(s).
 */
async function unshareItemFromCircle({ itemId, fromCircleId, toCircleId, recipient, recipients, remainingRecipients, wholeShare = false } = {}) {
  return revokeItemShare({
    resolveService: _circleServiceFor,
    enforcementFor: _shareEnforcementFor,
    policyOf: _circlePolicy,
    membersOf: _circleMemberWebidsOf,
    itemId, fromCircleId, toCircleId, recipient, recipients, remainingRecipients, wholeShare,
  });
}

/**
 * objective L · Phase 2 — SHARE one canonical item OUT to an OUT-OF-CIRCLE contact, identified by their
 * PUBLISHED network key (the `recipientNetworkKey` the recipient picker read straight off the contact row).
 * Thin pass-through to the SHARED `shareItemToPublishedKey` (no share/seal logic here); the composition root
 * supplies the same resolveService / enforcementFor / policyOf trio the circle-share path uses, PLUS the
 * injected copy-seal + network-key derivation the `silent` policy path needs. `toCircleId` is now OPTIONAL (a
 * pure person-share needs none); `includeHistory` (default off) opts the recipient into the pre-grant history.
 * The `shareOutOfCircle` policy axis decides prohibit / notify / silent.
 */
async function shareItemToContact({ itemId, fromCircleId, toCircleId, by, recipient, recipientNetworkKey, verify, includeHistory } = {}) {
  return shareItemToPublishedKey({
    resolveService: _circleServiceFor,
    enforcementFor: _shareEnforcementFor,
    policyOf: _circlePolicy,
    sealCopy: sealCopyToRecipients,
    sealingKeyFromNetworkKey: podSealingPublicKeyFromNetworkKey,
    mayWriteInto: async (c, a) => (await circleHouseholdAgent?.mayWriteInto?.(c, a)) ?? null,
    // NOTICE emitters (routed by the circle's `notifyOutOfCircle` setting): `admins` pings the circle admins,
    // `post` lands a category-tagged noticeboard post. Both best-effort — a notice never fails the share.
    // `notify` (admins) → @onderling/notify-envelope wiring is a follow-up; today it records the event.
    notify: () => { try { console.info?.('[share] out-of-circle'); } catch { /* noop */ } },
    // `post` → write the tagged post to the source circle's noticeboard item store (reuses the existing
    // `type:'post'` machinery). The `category:'permission-log'` tag lets a future logging section filter it out.
    post: async (taggedPost) => {
      try {
        const svc = await _circleServiceFor(taggedPost.fromCircleId);
        const store = await writableStoreOf(svc, taggedPost.fromCircleId);   // a write: the circle opened first
        if (store && typeof store.put === 'function') await store.put(taggedPost, { by: taggedPost.by });
      } catch { /* best-effort */ }
    },
    // SILENT delivery (Frits' call) — push the sealed COPY over the relay directly to the recipient's peer.
    // The recipient's peer address IS their published network key (`recipientNetworkKey`); the peer transport
    // (agent.sendPeerMessage) is the SAME channel the no-pod sync + file-share fan-out ride. Best-effort inside
    // the shared op. Guarded so a boot with no live agent degrades to pointer-only (no throw).
    sendSharedCopy: (to, envelope) =>
      (typeof _peerAgent?.sendPeerMessage === 'function'
        ? _peerAgent.sendPeerMessage(to, envelope)
        : Promise.resolve()),
    itemId, fromCircleId, toCircleId, by: by ?? rowAuthorWeb(fromCircleId) ?? undefined,
    recipient, recipientNetworkKey, verify, includeHistory,
  });
}

// Resolve a circle's {onShare, policy} binder with that circle's own policy; null-safe for enforcementFor.
async function _shareEnforcementFor(circleId) {
  try { return await getCircleShareEnforcement(circleId, await _circlePolicy(circleId)); }
  catch { return null; }
}

/**
 * share-policy — resolve a recipient's SEALING PUBLIC KEY from the TARGET circle's roster (the
 * redemption trail the control agent already holds). NO publish, NO WebID network resolution (per
 * ADVICE-cross-circle-sharing-key-model.md): the circle-scoped key is already local. Two roster sources,
 * both circle-scoped:
 *   1. the circle's control-agent roster (`ensureCirclePod → controlAgent.members()` → {webId, publicKey}) —
 *      the exact keys the circle wraps its group key to, and
 *   2. pinboard `listGroupMembers` ({webid, sealingPublicKey}), the authoritative redemption roster.
 * Returns null when the recipient isn't in the target roster ⇒ deny-by-default: no re-seal, their share is
 * refused (consistent with the existing `share-grant-failed`).
 *
 * @param {string} circleId  the TARGET circle to share INTO
 * @param {string} webId     the recipient's WebID
 * @returns {Promise<string|null>}
 */
async function recipientSealKeyFor(circleId, webId) {
  if (!circleId || !webId) return null;
  // 1. Control-agent roster (in-app, circle-scoped) — the group-key recipient public keys.
  try {
    const prod = await ensureCirclePod(circleId, await _circlePolicy(circleId));
    const members = typeof prod?.controlAgent?.members === 'function' ? prod.controlAgent.members() : [];
    const k = recipientSealKeyFromMembers(members, webId);
    if (k) return k;
  } catch { /* fall through to the pinboard roster */ }
  // 2. pinboard listGroupMembers — the redemption roster carries each joiner's sealingPublicKey.
  try {
    const res = await resolveSkill('listGroupMembers', { groupId: circleId });
    return recipientSealKeyFromMembers(res, webId);
  } catch { return null; }
}

/**
 * an injected COPY re-sealer: `(item, keys) => item with its content fields sealed to `keys``
 * (recipientStrategy, host-blind: needs only public keys). item-store's `sealItem` walks the CONTENT fields
 * (structural keys stay plaintext), the pod-client `recipientStrategy` supplies the crypto — so circleShare
 * stays pod-client-free (the seal is injected from this pod layer).
 */
function sealCopyToRecipients(item, keys) {
  const strat = podRecipientStrategy({ recipients: keys });
  return sealItem(item, (text) => strat.seal(text));
}

/**
 * the READER's own per-text opener for a circle: `recipientStrategy({privateKey}).open` built from
 * this device's per-circle sealing identity. Opens content re-sealed to THIS reader's key (copy mode). Null
 * when no sealing identity is available (plaintext / not provisioned) → the read falls back to the source
 * enforcement's own `open`.
 *
 * @param {string} circleId  the circle the reader is reading shared items INTO (their own key context)
 * @returns {Promise<((text:string)=>string)|null>}
 */
async function circleReaderOpen(circleId) {
  try {
    const prod = await ensureCirclePod(circleId, await _circlePolicy(circleId));
    if (!prod?.sealingIdentity?.ensure) return null;
    const idKey = await prod.sealingIdentity.ensure();
    if (!idKey?.privateKey) return null;
    const strat = podRecipientStrategy({ privateKey: idKey.privateKey });
    return (text) => strat.open(text);
  } catch { return null; }
}

/**
 * the READ path: everything shared INTO `circleId`, resolved deny-by-default. A ref this reader
 * isn't a recipient of resolves to null and is dropped (never surfaced) — no plaintext/ciphertext leak.
 * `recipient` is my WebID on a pod (the grant-check subject); memory path ignores it (no policy).
 */
async function listSharedItems(circleId, { recipient } = {}) {
  // the reader's OWN opener (their per-circle sealing key) so content re-sealed to them (copy mode)
  // decrypts; a non-recipient's opener throws ⇒ resolveSharedRef drops the ref (deny-by-default, no leak).
  const readerOpen = await circleReaderOpen(circleId);
  return listSharedResolved({
    resolveService: _circleServiceFor,
    enforcementFor: _shareEnforcementFor,
    circleId,
    recipient: recipient ?? circleOwnerWebId ?? undefined,
    readerOpen: readerOpen ?? undefined,
  });
}
import { renderCircleScreen } from './circleScreen.js';
import { renderRecipeEditor } from './circleRecipeEditor.js';
// ε.6 — multi-offer catch-up chooser modal (opt-in via
// policy.catchUpChooserMode === 'prompt').
import { computeAdvice, makeTooBusyEvent, advisorShownKey } from '../../src/v2/circleAdvisor.js';
import { mergeOffering, normalizeOffering, offeringsMatchingEnabled } from '@onderling/kring-host/circleOfferings';
import { buildCircleFiles, circleFilesFromListFiles } from '../../src/v2/circleFolio.js';
import { myThingsFromListFiles } from '../../src/v2/folioMyThings.js';
import {
  sharedFilesFromListFiles, FOLIO_SHARE_FILTERS,
} from '../../src/v2/folioSharedFilters.js';
import { createNearbyScreen } from '../../src/v2/nearbyScreen.js';
import { nearbyFirstOpenIntro, nearbyIntroAfter } from '../../src/v2/introDeck.js';
import { ASK_MAX_TEXT } from '../../src/v2/nearbyAsks.js';   // an answer is held to the length an ask is
import { createNearbyIdentity, nearbyRoomSelf, nearbyRoomSelfView, roomSelfFor } from '../../src/v2/nearbyIdentity.js';
import { nearbyFirstUse, nearbyAskedKey } from '../../src/v2/nearbyLevel.js';
import { createNearbyRoomBinding, faceNoticeFor, reachShareNotice, nearbyNoticeText, announceInviteText, announceReachNote } from '../../src/v2/nearbyRoomBinding.js';
import { earlierRoomMessages } from '../../src/v2/nearbyKept.js';
import { subscribeToNetworkChange } from '../../src/web/networkChangeSource.js';
import { renderCircleNearby } from './circleNearby.js';
import { nearbyHereChoose } from '../../src/v2/nearbyMenu.js';
import { nearbyWizardPress } from '../../src/v2/nearbyWizard.js';
import { renderCircleMyThings } from './circleMyThings.js';
import { renderCircleAdvisor } from './circleAdvisor.js';
import { renderOfferingEditor } from './circleOfferingEditor.js';
import { renderCircleFolioBrowser } from './circleFolio.js';
import {
  normalizeRulesDoc,
} from '../../src/v2/circleRules.js';
import { renderRulesEditor } from './circleRulesEditor.js';
// γ.2 — concrete versions adapter (localStorage-backed).  Wired ONCE
// per circle store at construction time; snapshots every save into
// `cc.versions.<storeName>.<circleId>`.  Invisible to the UI in γ.2;
// γ.3 will surface the history.
import { loadCircles, loadRemovedCircles, withLeavingMarks } from '../../src/v2/circleModel.js';
import { circleSourcesFromAgent, makeResolvingCallSkill } from '../../src/v2/circleSources.js';
import { loadCircleItems } from '../../src/v2/circleContent.js';
import { DEFAULT_CIRCLE_RAG_MIN_SCORE } from '../../src/v2/circleRetriever.js';
import { buildCircleEmbedProviders } from '../../src/v2/circleEmbedProviders.js';
import { resolveCircleEmbedder } from '../../src/v2/embedPicker.js';
import { quickCreateCircle } from '../../src/v2/circleCreate.js';
import { setActiveCircle, getActiveCircle, subscribeActiveCircle } from '../../src/v2/activeCircle.js';
import { normalizeCircleMembers, recipientSealKeyFromMembers } from '@onderling/kring-host/circleMembers';
import { buildFindExtras } from '../../src/v2/offeringFit.js';
import { executeBulkDispatch } from '../../src/bulkOps.js';
import { mergeCirclePolicy, mergeMemberOverride, settingsSaveNeedsProposal, policyPatch } from '../../src/v2/circlePolicy.js';
// Phase 4 §9 — the manifest-declared settings controls (transport-mode · relay endpoint · private-DM).
import { settingsControlsFromManifest, transportsStatusLine, TRANSPORT_MODES } from '../../src/v2/circleSettingsControls.js';
// Phase 4 §10 / G17 — the shared composer built-in classifier (circle/transport slash commands
// dispatch as built-ins, not to the bot/LLM).
import { parseCircleBuiltin } from '../../src/v2/circleComposerBuiltins.js';
// agent-add admin approval store.
import { createAgentRequestStore } from '../../src/v2/agentRequest.js';
import { buildTilePreviews, seenOnLeave, subscribeTileChanges } from '../../src/v2/circleTilePreviews.js';
import { createReadMarks } from '../../src/v2/readMarks.js';
import { mergeAvailability } from '../../src/v2/memberAvailability.js';
import { createAvailabilityStore, localStorageAvailabilityIo, podAvailabilityIo, tieredAvailabilityIo } from '../../src/v2/memberAvailability.js';
import { renderCircleAvailability } from './circleAvailability.js';
import {
  onPolicyPostureChange, onCirclePolicyChange,
  createCirclePolicyStore, localStoragePolicyIo, localCirclePolicyStore,
  createMemberOverrideStore, localStorageOverrideIo,
} from '../../src/v2/circlePolicyStore.js';
// β.5 — per-user "pin to top" store + adapter.
import { createCirclePinStore, localStoragePinIo } from '../../src/v2/circlePinStore.js';
import { sealedNknChoiceStore } from '../../src/v2/nknSwitch.js';   // NKN per persona: the person's choices
// SILENT out-of-circle delivery — the per-user "shared with me" store + adapter, and the inbound handler that
// lands relayed sealed copies into it (peer router subtype `shared-copy`).
import { createSharedWithMeStore, localStorageSharedWithMeIo, podSharedWithMeIo, tieredSharedWithMeIo } from '../../src/v2/sharedWithMeStore.js';
import { buildInboundWiring } from '../../src/v2/inboundWiring.js';
// SILENT out-of-circle delivery — the "shared with me" VIEW (web DOM projector) + the shared
// open selector. The nav entry lives on the Mij profile (personal, cross-circle inbox).
import { renderSharedWithMe } from './sharedWithMe.js';
import { renderBlockedList } from './blockedList.js';
import { renderLogReport } from './logReport.js';
import { logReportView } from '../../src/log/logReport.js';
import { buildBlockedList } from '../../src/v2/blockedList.js';
import { buildSharedWithMe, openSharedCopy } from '../../src/v2/sharedWithMe.js';
// SILENT out-of-circle delivery — THIS device's network-derived sealing OPENER (shared web≡mobile). Injects the
// pod-client sealing adapter into the encapsulated identity secret; only the opener closure escapes.
import { openerForIdentity } from '../../src/v2/sharedCopyOpener.js';
import { renderCircleViewAs } from './circleViewAs.js';
// §2 — the MEMBERS-tab card views + their shared reveal projections (member-persona / self-view).
import { renderMemberPersonaCard, renderSelfViewCard } from './circleMemberCard.js';
import { askStateIn, sendOfferingAsk } from '../../src/v2/offeringAskForm.js';
import { memberPersonaView, selfViewSplit } from '../../src/v2/memberCards.js';
import { renderCircleLauncher, launcherIsShowing } from './circleLauncher.js';
import { renderCircleTabBar, hideCircleTabBar } from './circleTabBar.js';
import { armStartLine, landStartLine, leaveStartLine } from './startScreen.js';
import { renderCircleSettings } from './circleSettings.js';
import { circleOwnPatch } from '../../src/v2/circleOwnSettings.js';
import { primeCircleSecurity, announceCircleAddresses, presenceCircleIds } from '../../src/v2/circleSecurityPriming.js';
import { createPresenceRounds } from '../../src/v2/presenceRounds.js';
import { makeGiveUpConsumers } from '../../src/v2/deliveryGiveUp.js';
// The SHARED security-status report — the same function mobile reaches through the builtins table.
import { securityStatus } from '../../src/core/localBuiltins.js';
import { makeCircleMembraneOpts, makeCircleGroupsIndex } from '../../src/v2/circleMembrane.js';

// the key door this tab built at its start (the browser lock): one object, so an opened door stays open in this tab;
// `appLockOn`: whether the person's lock is on (read at the start, changed by the settings switch)
let keyDoor = null;
let appLockOn = false;
// THE OTHER TABS of this browser: a door key opened in one tab lives in that tab only, so "lock now", or the lock
// switched on or off, in one tab tells the others; each drops its door key and reloads (onto the lock screen, or, after
// an off, into an open door). The lock is for
// someone else at the same computer, and a second tab left open would be their way in. No channel: this tab only.
// ONE channel object per tab: a message reaches every OTHER object of the same name, this tab's own included.
let keyDoorTabs = null;
const tabsChannel = () => { try { keyDoorTabs ??= new BroadcastChannel('onderling-key-door'); } catch { /* none */ } return keyDoorTabs; };
function tellOtherTabsLocked() {
  try { tabsChannel()?.postMessage('locked'); } catch { /* this tab only */ }
}
// a removal of everything asked in this tab: the others start again too, so none holds a database open for the clear
function tellOtherTabsRemoving() {
  try { tabsChannel()?.postMessage('removing'); } catch { /* this tab only */ }
}
// the start's ask was answered in this tab (kept, or the clear done): another tab still asking starts again and reads
// the mark as it is now, so it cannot act on the one it read before
function tellOtherTabsRemoveDecided() {
  try { tabsChannel()?.postMessage('remove-decided'); } catch { /* this tab only */ }
}
function listenForOtherTabsLocking() {
  try {
    const c = tabsChannel();
    if (c) c.onmessage = (e) => {
      if (e?.data === 'removing') { window.location.reload(); return; }
      if (e?.data !== 'locked') return;
      try { keyDoor?.lock?.(); } catch { /* reloading anyway */ }
      window.location.reload();
    };
  } catch { /* this tab only */ }
}

// actor label stamped on local chat-message events. Real WebID/
// peer-display wiring lands with peer broadcast.
const LOCAL_ACTOR = 'me';
// who a row this shell writes INTO A CIRCLE names as its maker: the circle's self, never the local 'me' (rowAuthor.js;
// the phone's twin in phoneAppOps). 'me' stays for this device's own stores (a contact thread, its own media).
const rowAuthorWeb = rowAuthorFor({ circleSelf: (circleId) => circleHouseholdAgent?.circleSelf?.(circleId) ?? null });

/* ─────────── basis's own ops → the waist ─────────── */
// The seams only a browser has, handed to the SAME handler table mobile builds in `hostOps.js`. What
// differs between the shells is exactly this list — a DOM file input where mobile has a native picker,
// no camera where mobile has one — and nothing else: same ops, same replies, one implementation.
const _briefCache = createBriefCache();
/** The browser's file picker as the handlers' `openFilePicker` seam: a detached input, one shot. */
function webFilePicker() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.style.display = 'none';
    // `cancel` is not universal, so the promise also settles when focus returns with nothing chosen —
    // otherwise a person who thinks better of it leaves a handler waiting forever.
    const done = (f) => { input.remove(); resolve(f ?? null); };
    input.addEventListener('change', () => done(input.files?.[0] ?? null), { once: true });
    input.addEventListener('cancel', () => done(null), { once: true });
    document.body.appendChild(input);
    input.click();
  });
}

/** The composer's typed door for this circle: what the place offers, then what this device can do.
 *  Rebuilt per call so a rescope (an app toggled off) is reflected without a second cache to keep. */
function circleComposerCommands() {
  return createComposerCommands({ kind: 'circle', catalogue: circleCatalogue ?? undefined, availability: circleAvailabilityNow });
}

/**
 * The composable LISTS on the waist. The behaviour lives in shared `src/v2/listsOps.js`; this hands it
 * the three things only a running shell has — which store, which translator, which circle is open.
 */
function listsOpsForShell() {
  return makeListsOps({
    storeFor: (circleId) => circleHouseholdAgent?.circleStoreFor?.(circleId),
    peekStoreFor: (circleId) => circleHouseholdAgent?.circleStorePeek?.(circleId) ?? null,   // a read op looks, never builds
    // an op that writes into a circle opens it first, so its sync runs (the phone's twin in phoneAppOps)
    openForWrite: (circleId) => openCircleForWrite({ circleId, callSkill: rawCallSkill, exitOf: circleHouseholdAgent?.circleExitOf, ensureCircleSync: circleHouseholdAgent?.ensureCircleSync }),
    t,
    activeCircle: () => getActiveCircle(),
    // a row names its maker by the circle's self, never the local 'me' (rowAuthor.js; the phone's twin in phoneAppOps)
    localActor: rowAuthorWeb,
  });
}

/** Build and mount the table. Called at boot and again whenever the catalogue is rescoped, because
 *  `/help` prints from the catalogue it was built with. */
function mountBasisOpsOnAgent(agent) {
  if (typeof agent?.mountAppOps !== 'function') return;   // an older composition — the agent's own default serves
  agent.mountAppOps('basis', createLocalBuiltins({
    catalogue: circleCatalogue ?? undefined,
    t,
    agent,
    // the person's clock shows them a card (their week) at the top of the app, until they close it
    showPersonCard: (card) => renderPersonCard(document.body, card, { t }),
    callSkill: rawCallSkill,
    localActor: LOCAL_ACTOR,
    eventLog,
    // the person's pages: the screen ops edit this book (kept as versions, logged, undoable)
    screenStore: userScreenStore,
    podAuth,
    openFilePicker: webFilePicker,
    // feedback about the app: the build's feedback contact (the seeded card), its thread opened with the prefill
    openFeedback: ({ webid, draft }) => { showContactThread(webid, { draft }).catch(() => {}); },
    // adding the feedback contact is the person's own tap: the offer says who receives what, and only yes adds it
    confirmFeedbackOffer: async ({ title, line }) => globalThis.confirm(`${title}\n\n${line}`) === true,
    feedbackCard: SEEDED_CONTACT_CARD,
    appVersion: APP_VERSION,
    currentScreen: () => feedbackScreenState(),
    // /send-file resizes a photo the way a circle photo is resized (the one encoder, the one cap).
    encodeImage: encodeImageFile,
    briefRunner: (o) => runBrief({ catalogue: circleCatalogue, callSkill: rawCallSkill, cache: _briefCache, bypassCache: o?.bypassCache }),
    findRunner:  (o) => runFind({ catalogue: circleCatalogue, callSkill: rawCallSkill, query: o?.query }),
    // remove everything from this device: the op marks here and asks the restart (the stop's reload); the start clears
    removeEverythingDevice: { markerVault: markerVaultOver(window.localStorage) },
    connectPeer: async () => {
      if (!_peerAgent) throw new Error('no peer transport on this composition');
      await tryConnectPeerTransport(_peerAgent, _peerRouter, { awaitRelayReady: true });
      return { address: _peerAgent.peer?.address ?? '' };
    },
    // No camera in the browser: `scanQr`'s seam is the PASTE prompt (the declared exception, web-mobile-exceptions:36) —
    // so `/scan-qr` and Me → Scan are one door here too, and what is pasted goes through the route table.
    openQrScanner: () => { const v = (globalThis.prompt?.(t('circle.scan.paste_placeholder')) || '').trim(); if (v) takeScannedText(v); },
  }));
}

// best-effort peer bootstrap. Transport-neutral / local-first: NKN is one transport,
// not a prerequisite. Bring up whichever is available — NKN (CDN) and/or the relay (VITE_CIRCLE_RELAY_URL).
// A configured relay alone is enough for the LAN no-pod two-device path; with NKN too the router picks
// the best route. Doesn't throw if neither is available — the circle view still works locally.
async function tryConnectPeerTransport(agent, peerMessageRouter, { awaitRelayReady = false } = {}) {
  const nknLib =
       (typeof window !== 'undefined' && window.nkn)
    ?? (typeof globalThis !== 'undefined' && globalThis.nkn)
    ?? null;
  if (!nknLib && !CIRCLE_RELAY_URL) {
    console.info('[circleApp] no nkn-sdk and no relay URL — circle chat is local-only this session');
    return;
  }
  if (typeof agent?.connectPeerTransport !== 'function') {
    console.info('[circleApp] agent has no connectPeerTransport — circle chat is local-only');
    return;
  }
  try {
    // T5.2d — rendezvous:true opts in to direct WebRTC upgrades (signalled over nkn/relay).
    // The browser provides globalThis.RTCPeerConnection, so no rtcLib is needed here; the
    // unified router then prefers the direct DataChannel over nkn/relay once it opens.
    await agent.connectPeerTransport({
      nknLib:        nknLib ?? undefined,   // relay-only when the CDN didn't load
      onPeerMessage: peerMessageRouter,
      relayUrl:      CIRCLE_RELAY_URL,
      // …and every other relay my circles ride (2026-09-08), one socket each, beside the primary.
      extraRelayUrls: extraRelayUrlsAtBoot(),
      rendezvous:    true,
      // Only a caller about to send over this relay waits for the socket (the join dial). Boot does not:
      // blocking start-up behind a relay is what the transport's non-blocking connect exists to avoid.
      awaitRelayReady,
    });
    const routes = [nknLib && 'nkn', CIRCLE_RELAY_URL && 'relay'].filter(Boolean).join(' + ');
    console.info(`[circleApp] peer transport connected (${routes}, routed) + rendezvous`);
    registerCirclePresence(agent);   // G13 — fire-and-forget; see the helper for why boot never waits
    // a re-key moved this person's circle addresses: register the new ones (the ceremony waits for it)
    agent.onCircleRootMoved?.(({ circleIds }) => registerCirclePresence(agent, circleIds));
  } catch (err) {
    console.warn('[circleApp] peer connect failed — circle chat is local-only:', err?.message ?? err);
  }
  // The Contacten badge from what this device already holds — a message that landed while the tab was closed.
  refreshContactUnread().then(repaintContactBadge).catch(() => {});
  // the banner: its first reading seeds what is already here; every log append reads again
  ensureBanner().poke();
  eventLog.subscribe(() => { _banner?.poke(); });
}

// G13 — register this device's per-circle addresses on the connected relay, SCOPED to the relay-diversity
// rule (docs/decisions.md): a circle's address goes only to relays that circle rides, so relays that don't
// share a circle can never link two of someone's addresses. Fire-and-forget BY DESIGN, never awaited by
// boot: registering is harmless before the `preferCircleAddress` flip (the A/B-parallel design), the port
// replays aliases on reconnect of the same socket, `applyRelayUrl`'s NEW socket re-runs this via
// tryConnectPeerTransport, and the relay holds messages sent to a not-yet-registered address and drains
// them per registration — so nothing is lost to timing. Same principle as the reachability oracle:
// an enhancement, not a boot dependency.
//
// Called on connect (circlesCache may still be empty then — the post-load call covers it) and again once
// circles are known / change. Idempotent, so calling twice is free.
/**
 * @param {object} [agent]
 * @param {string[]} [extraCircleIds] — circles to register ALONGSIDE `circlesCache`.
 *   A circle joined a moment ago is not in the cache yet (the cache refreshes on the next circles load), and
 *   registering only the cache is what left a new member unreachable until a reload — the roster carried
 *   their per-circle address while the relay had never been told it (found on hardware 2026-07-30, mobile
 *   first; web had the same hole).
 */
// RETURNS THE WHOLE CHAIN (2026-09-19), as mobile's does: prime, register on every relay, announce. Until now the
// call fired and forgot, which was fine at boot and wrong for a circle made on the spot — the pair roster founds
// its circle, "awaits" this, and sends its first turn while the relay has not yet bound the per-circle address;
// the transport, asked to speak as an alias it does not hold, fell back to the primary, and the contact refused
// that first HI as "a member's canonical identity where they sign per-circle" (one refusal in every log; the
// handshake completed on a later retry). A caller that does not care still need not await.
const _presenceRounds = new WeakMap();   // agent → its rounds
function registerCirclePresence(agent = _peerAgent, extraCircleIds = [], opts = {}) {
  if (!agent) return Promise.resolve();
  let rounds = _presenceRounds.get(agent);
  if (!rounds) {
    rounds = createPresenceRounds({
      register: (ids) => registerPresenceRound(agent, ids),
      announce: (circleIds) => announceCircleAddresses({ agent, circleIds }),
    });
    _presenceRounds.set(agent, rounds);
  }
  return rounds(extraCircleIds, opts);
}

/** One registering round: the circles it covered, or null when nothing may be announced from here. */
async function registerPresenceRound(agent, extraCircleIds) {
  // EVERY CIRCLE THE SUBSTRATE HOLDS — the pair circles included (2026-09-21). `circlesCache` is the LAUNCHER's list,
  // and `loadCircles` filters pair circles out of it (hidden tiles, by design). Reading presence from it meant a pair
  // circle's per-circle address was registered on the relay at the join and never again: after a reload the
  // transport did not hold it, a send over the pair route fell back to the primary address, and the contact's
  // door refused that as "a member's canonical identity" — Frits' phone → Wilfred, 2026-09-21, three times, nothing
  // fanned. Mobile (`liveCircleIds`) and the box asked the substrate all along; the union keeps a circle the
  // substrate has not caught up on yet (a just-joined one arrives as `extraCircleIds`).
  // …minus a circle the fold says was left or removed (the shared filter: kept from the cache, it went back onto the relay)
  let mine = null;
  try { mine = await agent?.callSkill?.('pinboard', 'listMyCircles', {}); } catch { mine = null; }
  const circleIds = presenceCircleIds(mine, mine?.circles, circlesCache, extraCircleIds);
  // Decisions 4 + 1 — the per-circle SIGNING identity AND the roster snapshot that authorizes senders,
  // for EVERY circle, before (and independently of) the relay scoping below. One shared primer, called
  // identically by mobile (`agentBundle.js`). Note it asks the SUBSTRATE rather than trusting the ids
  // computed above: those come from `circlesCache`, which is a rendering convenience and is empty on a
  // cold boot — exactly when priming matters most.
  try { await primeCircleSecurity({ agent, circleIds }); }
  catch (err) { console.warn('[circleApp] circle security priming failed:', err?.message ?? err); }
  if (!CIRCLE_RELAY_URL || !agent?.relay?.supportsAliases) return null;
  const points = getConnectionPoints();
  const circlesForPoint = (url) => points.circlesFor(url);
  circlesForPoint.pointsFor = (cid) => points.pointsFor(cid);   // the reverse view the scoper duck-types
  // On EVERY relay this device is on (2026-09-08), each scoped to the circles that ride it — the facade's
  // per-relay port, never the transport itself.
  try {
    await registerCircleAddressesOnRelays({
      relays: agent.relays?.list?.() ?? [],
      circleIds,
      circleAddressFor: (cid) => agent.circleAddressFor?.(cid) ?? null,
      // An address IS a key, so registering it means answering the relay's challenge with the key
      // behind it (Decision 3). Web was not passing this — mobile was — so every per-circle alias was
      // refused here and only here: the invariant-2 half of a change that landed on one shell.
      circleAddressSignerFor: (cid) => agent.circleAddressSignerFor?.(cid) ?? null,
      alsoAddresses: agent.ownAddressBindings?.() ?? [],   // the person address beside the per-circle ones
      // each self on its own sockets: a persona's circle registers on the persona's, beside its own person address
      relaysOf: (cid) => agent.relaysFor?.(cid) ?? null,
      alsoAddressesOf: (cid) => agent.ownAddressBindingsFor?.(cid) ?? [],
      // …and where each circle moved from at the last re-key, on the same relays (a member away through it writes there)
      formerAddressesFor: (cid) => agent.formerCircleAddressesFor?.(cid) ?? [],
      circlesForPoint,
      // The relay this device connects to IS the deployment default — unmapped circles land here alone.
      defaultRelayUrl: CIRCLE_RELAY_URL,
      onError: (err, cid) => console.warn(`[circleApp] circle-address register failed (${cid}):`, err?.message ?? err),
    });
    return circleIds;   // ONLY NOW the announce (presenceRounds.js): before the aliases are bound every member refuses it
  } catch (err) {
    console.warn('[circleApp] circle-address registration failed:', err?.message ?? err);
    return null;
  }
}

// In-app relay setting (Settings → Mij): persist the URL, update the resolved value, and RECONNECT the
// peer transport live so it takes effect without a page reload. Returns `{ ok, effective }` — the URL now
// in use (the setting, or the env fallback when cleared). web≡mobile (mobile mirrors this in hostOps).
/** Save the relay setting (empty = none) without dialling: the half of `applyRelayUrl` a removed point needs too. */
async function saveRelaySetting(url) {
  const saved = await relayPrefStore.set(url);
  // The bare key stays the PRE-BOOT CACHE (the transport connects before the agent boots); the
  // register is the authority (device-params consolidation). Same-value echoes are idempotent.
  circleHouseholdAgent?.callSkill?.('params', 'set-param', { key: 'relay.url', value: saved ?? '' })
    .catch(() => { /* the cache stands */ });
  CIRCLE_RELAY_URL = resolveRelayUrl(saved, CIRCLE_RELAY_ENV);
}

/** What `takeUpPoint` needs from this shell (its relay setting, its set-relay, its points list): one composition for the
 *  points screen's Add and for the point a restore's file or an enrol offer names. */
function pointTakeUp(circleId = null) {
  return {
    circleId, points: getConnectionPoints(), saved: localStorageRelayIo().load(), primaryUrl: _peerAgent?.relay?.url ?? null,
    setRelay: applyRelayUrl,
    addRelay: (u) => _peerAgent?.addRelay?.(u, { awaitReady: true }),
    registerPresence: () => registerCirclePresence(_peerAgent),
  };
}

async function applyRelayUrl(url) {
  await saveRelaySetting(url);
  if (_peerAgent) {
    // the person pressed "Save & connect": wait for the relay's socket (bounded), so the line says what it answered
    const since = Date.now();
    try { await tryConnectPeerTransport(_peerAgent, _peerRouter, { awaitRelayReady: true }); }
    catch (err) { return { ok: false, error: err?.message ?? String(err), effective: CIRCLE_RELAY_URL }; }
    const outcome = _peerAgent.relayConnectOutcome?.() ?? null;
    // …and when the relay turned this device away for its operator's tester code, that reason (never the code)
    const refused = relayRefusalSince(_peerAgent, CIRCLE_RELAY_URL, since);
    if (CIRCLE_RELAY_URL && outcome?.waited) return { ok: true, effective: CIRCLE_RELAY_URL, reached: outcome.ok === true, ...(refused ? { refused } : {}) };
  }
  return { ok: true, effective: CIRCLE_RELAY_URL };
}

// The relay question (there is no default relay): when this device knows none, the first action that needs one —
// an invite, an add-device offer — asks. The shared `createRelayQuestion` decides; the answer goes through the
// relay setting (`applyRelayUrl`), and "Later" holds for this session.
const relayQuestion = createRelayQuestion({
  read: () => ({ saved: localStorageRelayIo().load(), arg: CIRCLE_RELAY_ENV, list: getConnectionPoints().list() }),
});
// Does this device know a relay at all (the question's own predicate)? Read at boot, on a relay change and when a thread or a
// circle opens; true until read, so a composer never warns falsely.
let _relayKnownNow = true;
async function refreshRelayKnown() { try { _relayKnownNow = await relayQuestion.knows(); } catch { /* keep what we knew */ } return _relayKnownNow; }
refreshRelayKnown();

async function askRelayIfNone() {
  if (!(await relayQuestion.check()).ask) return;
  const answer = await new Promise((resolve) => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    renderRelayQuestionDialog(container, {
      t,
      onResolve: (u, code) => { try { container.remove(); } catch { /* already gone */ } resolve(u ? { url: u, code } : null); },
    });
  });
  if (!answer?.url) { relayQuestion.later(); return; }
  // the code typed with it is kept for that address before the setting dials it (the Connection field's same save)
  const r = await saveRelayWithCode({ callSkill: rawCallSkill, apply: applyRelayUrl, url: answer.url, code: answer.code });
  refreshRelayKnown();
  if (!r?.ok) console.warn('[circleApp] the relay was saved but did not connect:', r?.error);
}

/**
 * dial the endpoint an invite names, LIVE and without persisting.
 *
 * Distinct from `applyRelayUrl` above on purpose: that one is the user changing their relay, so it writes
 * the setting. Joining a circle must not silently rewrite a preference the user set — but the redeem does
 * have to reach an admin who may only be on the circle's relay, and until 2026-07-29 nothing connected
 * there until after the join had already succeeded (which it never did). So: connect now, record the
 * point as usual, and leave the stored default alone.
 *
 * Mirrors mobile's `reconnectPeer({ relayUrl })` — same semantics, same non-persistence (invariant #2).
 */
async function dialRelayUrl(url) {
  if (typeof url !== 'string' || !url || !_peerAgent) return { ok: false, error: 'no-transport' };
  if (CIRCLE_RELAY_URL === url) return { ok: true, effective: url };
  // Already on a relay ⇒ this one comes BESIDE it (2026-09-08): a join used to swap the device's relay for
  // the circle's, which put the person on the new relay and off their own. The primary stays.
  if (CIRCLE_RELAY_URL && typeof _peerAgent.addRelay === 'function') {
    const r = await _peerAgent.addRelay(url, { awaitReady: true });
    return r.ok ? { ok: true, effective: url } : { ok: false, error: r.error, effective: CIRCLE_RELAY_URL };
  }
  CIRCLE_RELAY_URL = url;                       // the live resolved value tryConnect… reads
  try {
    await tryConnectPeerTransport(_peerAgent, _peerRouter, { awaitRelayReady: true });
    return { ok: true, effective: CIRCLE_RELAY_URL };
  } catch (err) {
    return { ok: false, error: err?.message ?? String(err), effective: CIRCLE_RELAY_URL };
  }
}

// γ.2 — versions adapters per circle store.  Wired here at construction
// so capture happens ABOVE the (localStorage / pod) tier — γ.3 will
// read these slots for 3-way merge after a remote sync.  Each store
// keys into its own slot prefix to keep histories isolated.

// sealed at rest, the policy and its versions (`localCirclePolicyStore`, the same call the create-group wizard makes)
const policyStore = localCirclePolicyStore();
// THE CIRCLE'S POLICY ON THE GOVERNANCE LANE — an admin's save (and the founder's first write) states it as a signed
// statement; every member, a joiner included, catches it up and applies it here. The local store is this device's
// copy of circle state, no longer a per-device setting that only a settings save ever broadcast.
const circlePolicyLane = makeCirclePolicyLane({
  emitter: () => _peerAgent?.emitPolicyUpdate ?? null,
  headStore: sealedPolicyHeadStore(globalThis.localStorage),   // sealed at rest: it keeps the policy's original statement
  readPolicy: (cid) => policyStore.get(cid),
  // A policy that arrives can change the circle's storage posture — so what was composed from the old one (the seal
  // strategy, the media gateway, both cached per circle, a cached "none" included) is dropped and rebuilt on next use.
  writePolicy: async (cid, policy) => {
    const r = await policyStore.update(cid, policy, { seen: true });   // the circle's policy arrived: known from here on
    circleSealStrategies.delete(cid);
    circleMediaCompositions.delete(cid);
    return r;
  },
  membersOf: membersOfViaSkill((...a) => rawCallSkill?.(...a)),   // the roster the receiver gate counts
});
// α.1c — per-circle recipe book store (multi-recipe per circle, one active).
// localStorage now; pod io can swap in later without touching callers.
const recipeStore = localCircleRecipeStore();   // sealed at rest, the recipe and its versions


// D1 (§5A) — per-circle action-frequency counter (the quickActions row).
// Persists its snapshot on every bump, SEALED (which ops the person uses); the stored snapshot is read once the content
// key exists and merged in (it cannot be opened at module start, before the agent publishes the key).
const actionFrequencyStorage = actionFrequencyIo(globalThis.localStorage);
const actionFrequency = createActionFrequencyStore({}, { onChange: (snap) => { actionFrequencyStorage.save(snap); } });
onShellContentSeal(() => { actionFrequencyStorage.load().then((snap) => actionFrequency.merge(snap)).catch(() => {}); });
// D1 (§5A) — in-memory fallback recipe for a circle with no authored screen:
// just the "Veel-gebruikt" row.  Never persisted.
const DEFAULT_SCREEN_RECIPE = Object.freeze({
  // #16 — the default screen leads with quick-actions, then the noticeboard (the
  // circle noticeboard via pinboard listOpen), so a screen-landing circle still surfaces
  // the open posts even though the noticeboard tab lives in the (hidden) chat view.
  id: '__default__', name: '', blocks: [
    { id: 'qa-default', type: 'quickActions', config: { limit: 4 } },
    { id: 'nb-default', type: 'noticeboard',  config: { limit: 8 } },
  ],
});
// γ-next.recipe — per-circle "incoming recipe" cache.  Receiver writes
// here on every valid circle-recipe-broadcast envelope; the recipe
// editor reads on mount + passes the cached recipe via γ.3's
// `incomingRecipe` opt.  localStorage now; pod-sync swap is the
// same shape as the other stores.
const circleRecipePendingStore = createCircleRecipePendingStoreLocal();
// δ.1 — per-screen materialized-blocks cache.  The Screens view-mode
// reads this on open to render instantly while the fresh materialize
// runs in the background; on result the view swaps + the cache
// re-saves.  Survives reboots so cold-boot users see the previous
// state immediately instead of a Loading… flash.
const screenBlocksCache = createScreenBlocksCacheLocal();
// THE KEPT CIRCLES LIST (keptPicture.js, phone parity): the last caught-up list, sealed; kept here so the web has the
// same picture as the phone. Painting it before the agent is whole is a later step (this boot paints after the read).
const keptCirclesStore = createKeptCircles(keptCirclesStorage(globalThis.localStorage));
// α.3 — per-user screens store.  One book per user (not per-circle); the
// active screen drives the new Screens tab.
const userScreenStore = localUserScreenStore();
const overrideStore = createMemberOverrideStore(localStorageOverrideIo());
// The mute membrane's circle↔person index — fed by every roster read (householdRosterPairing), consumed
// by the receive path (circleEnforcement). One per agent; attached to the agent post-boot below.
const circleGroupsIndex = makeCircleGroupsIndex();
// β.5 — pin store (single keyless map at `basis.circlePinned`).
const pinStore = createCirclePinStore(localStoragePinIo());
// Per-user pod writer — built lazily from the restored Solid session
// (`window.onderlingPodSession`, set once sign-in completes below) and
// memoised. While unsigned the thunk returns null, so every store wired
// through it stays local-only (unchanged behaviour). SHARED by the
// availability pref AND the "shared with me" list (both mirror a per-user
// pod resource under `onderling/<app>/`).
let _perUserPodWriter = null;
const perUserPodWriter = () => {
  if (_perUserPodWriter) return _perUserPodWriter;
  const s = (typeof window !== 'undefined' && window.onderlingPodSession) || null;
  if (!s || typeof s.fetch !== 'function' || typeof s.webid !== 'string') return null;
  try { _perUserPodWriter = createPodWriter(s); } catch { return null; }
  return _perUserPodWriter;
};
// SILENT out-of-circle delivery — per-user "shared with me" store. TIERED
// (Frits' call): localStorage (`basis.sharedWithMe`) is canonical; when a
// signed-in pod writer is present the sealed copies are mirrored to
// `onderling/cc-shared-with-me/received.json` so they SURVIVE + SYNC across the
// user's devices. Received copies land here via the peer router
// `shared-copy` handler (below); openable only with this user's own
// network-derived sealing key. Unsigned → local-only, unchanged.
const sharedWithMeStore = createSharedWithMeStore(
  tieredSharedWithMeIo(
    localStorageSharedWithMeIo(),
    podSharedWithMeIo({ getWriter: perUserPodWriter }),
  ),
);
// Objective D (Surface 3a) — availability is a device-local pref, but its
// value must be readable by other agents. Mirror it to a per-user pod
// resource via the same tiered pattern circle-policy uses.
const availabilityStore = createAvailabilityStore(
  tieredAvailabilityIo(
    localStorageAvailabilityIo(),
    podAvailabilityIo({ getWriter: perUserPodWriter }),
  ),
);
// persisted pending proposals (multi-admin consensus).
// persisted pending agent-add requests. Reuses
// the same {load, save} adapter shape as the proposal store.
const AGENT_REQ_STORE_KEY = storageName('agentRequestQueue');
const agentRequestIo = sealedJsonIo(globalThis.localStorage);   // sealed at rest: pending agent-add requests
const agentRequestStore = createAgentRequestStore({
  io: {
    load: (key) => agentRequestIo.load(key),
    save: async (key, value) => { try { await agentRequestIo.save(key, value); } catch { /* quota / disabled / no content key yet */ } },
  },
  storeKey: AGENT_REQ_STORE_KEY,
});
// Cross-circle Stream reads this firehose; the agent's
// publishEvent appends to it during boot.
// P1 §4 tail — the ONE retention control (Frits): the person sets how long conversations are kept;
// plumbing follows it (never longer) and the audit trail uses it as its DETAIL window, compacting past
// it rather than dropping. Device-local — never fanned.
// #36 — the chat-retention window now lives in the PARAMETER REGISTER (device/user `retention.chatDays`), not a
// bespoke localStorage store. The eventLog boots at the registered DEFAULT; the register's persisted value is
// applied post-boot (after the agent hydrates it) — see where `circleHouseholdAgent` is assigned. Changing it
// routes through the one kind-gated `set-param` op (onSetRetention below).
const eventLog = new EventLog({ initial: [], muted: [], retention: retentionFromDays(DEFAULT_RETENTION_DAYS) });
/** The person's clock (a promise of it, once the agent is up): their own planned rows, while the page is in view. */
let personClock = null;

/**
 * The display-theme preference — read and written by BOTH "My data" and Settings.
 *
 * Module scope because it had two callers in different functions: declared inside `showMyData`, referenced
 * inside `showSettings`, where it resolved to nothing. `themePref: getThemePref()` is evaluated while
 * building the settings model, so the ReferenceError took the whole SETTINGS SCREEN down on web — not just
 * the theme control. The pre-paint hook in index.html reads the same key at boot; 'system' = follow the OS.
 */
function getThemePref() {
  // pre-boot cache of display.theme (its value also carries the painted look and colour: themePref.js parseThemeCache)
  try { return parseThemeCache(localStorage.getItem(storageName('theme'))).pref; } catch { return 'system'; }
}
/** Write the pre-boot cache: the preference, the look painted and the avatar's colour, in the one value. */
function writeThemeCache(part) {
  try {
    // pre-boot cache of display.theme
    const cur = parseThemeCache(localStorage.getItem(storageName('theme')));
    const v = themeCacheValue({ ...cur, ...part });
    // pre-boot cache of display.theme — written through so the pre-paint hook sees the new choice
    if (v == null) localStorage.removeItem(storageName('theme'));
    else localStorage.setItem(storageName('theme'), v);
  } catch { /* best-effort */ }
}

/**
 * Persist + stamp the theme. Deliberately does NOT redraw: every screen that offers this control has its
 * own `rerender` closure, so the redraw belongs at the call site. Hoisting the whole handler (including
 * `rerender()`) is how the first attempt at this fix broke — it captured whichever `rerender` happened to
 * be lexically nearest, which is exactly the confusion these hoists exist to remove.
 */
function setThemePref(v) {
  if (!stampTheme(v)) return false;
  // The register is the AUTHORITY (device-params consolidation); localStorage stays the
  // PRE-PAINT CACHE (index.html's boot hook reads it before any script runs). Same-value
  // echoes from the reconcile are idempotent.
  circleHouseholdAgent?.callSkill?.('params', APPEARANCE_OP, { mode: v })
    .catch(() => { /* the cache stands; the register converges on the next set */ });
  return true;
}
/** Paint light, dark or the system's choice, and keep it for the next load's first paint. Writes no setting. */
function stampTheme(v) {
  if (v !== 'system' && v !== 'light' && v !== 'dark') return false;
  writeThemeCache({ pref: v });
  if (v === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = v;
  return true;
}
/** How the app looks was set by any door (a control, the "+", a command): paint it as the register now holds it. */
function paintAppearance() {
  stampTheme(circleHouseholdAgent?.getParamValue?.(THEME_PARAM_KEY));
  applyLook();
}

/**
 * THE LOOK (src/v2/looks.js): Cool, Neutral or Warm, one step warmer in the evening, and the accent in the colour of
 * the header avatar. theme.css holds every look's values; this only stamps which one (data-look; none = the standard)
 * and the person's two colour forms. Called at boot, when the page comes to the front, when the header's self changes
 * and when a look setting is set — never on a clock while the page is in view.
 */
let _lookColour = null;
function applyLook() {
  const root = document.documentElement;
  const now = lookNow({
    settings: lookSettingsFrom((k) => circleHouseholdAgent?.getParamValue?.(k)),
    seed: headerColourSeed(_selfSet.held, writeAs(_selfSet.on) ?? 'default'),
  });
  if (now.look === DEFAULT_LOOK) delete root.dataset.look;
  else root.dataset.look = now.look;
  _lookColour = now.colour;
  if (now.colour) root.dataset.colour = now.colour.id;
  else delete root.dataset.colour;
  // the next load's first paint is already this look and colour (the pre-paint hook in index.html reads the cache)
  writeThemeCache({ look: now.look, colour: now.colour?.id ?? null });
  return now;
}
/** The introduction's look card: the choice as it stands, and where each pick goes. */
function introLookChoice() {
  return {
    model: () => lookChoiceModel({ ...lookSettingsFrom((k) => circleHouseholdAgent?.getParamValue?.(k)), themePref: getThemePref() }),
    onLook: (id) => setLook({ look: id }),
    onEvening: (on) => setLook({ evening: on === true ? 'on' : 'off' }),
    onMode: (id) => { setThemePref(id); },
  };
}
/** Set one look setting (the look, the evening switch) through the one op, then repaint the look. */
async function setLook(args) {
  try { await circleHouseholdAgent?.callSkill?.('params', APPEARANCE_OP, args); } catch { /* the old value stands */ }
  applyLook();
}

/**
 * Append an application event to the one log.
 *
 * Module scope because it has always had TWO callers in different scopes: the agent boot passes it as
 * `publishEvent`, and the bulk-dispatch path at the top of the file calls it directly. It used to be
 * declared inside the boot, so that second call site referenced an identifier that resolved to nothing —
 * wrapped in `try { … } catch { /* swallow *\/ }`, which turned a ReferenceError into a feature that
 * silently did nothing: bulk-dispatch events were never logged, and nothing said so.
 */
let _eventSeq = 0;
function publishEventToLog(e) {
  if (!e || typeof e !== 'object') return;
  eventLog.append({
    ...e,
    id: e.id ?? `cc-${Date.now()}-${(_eventSeq += 1).toString(36)}`,
    ts: e.ts ?? Date.now(),
  });
}
// Profile-update propagation: the memo — what this device last SAID to each (persona, circle); the diff-gate's
// left-hand side, so open-and-save-unchanged says nothing at all. (The `roster-updated` pull-me — announcer, receive
// half and entry kind — is gone with the persona side wire, 2026-09-22: the release is a `member-props` statement
// now and lands by the membership lane, whose `membershipChange` re-reads the roster.)
const disclosureShareMemo = createDisclosureShareMemo(localStorageDisclosureShareIo());
/** A persona's release said on one circle — ONE composition for every door that says it: Mij's share button, the
 *  pair roster founding a contact's circle, the create wizard founding yours, and the walk's seam. */
function shareCircleRelease(circleId, personaId) {
  return shareDisclosureToCircle({
    callSkill: rawCallSkill,
    // The release is SAID on the circle's membership lane (`member-props`) — no admin in the loop.
    emitMemberProps: (a) => _peerAgent?.emitMemberProps?.(a),
    circleId, personaId,
    // Diff-gate: an unchanged save is a true no-op (nothing said, nothing re-sealed).
    lastShared: disclosureShareMemo,
    // Media props (profilePicture) leave RE-SEALED to this circle: the self-sealed source → a circle-sealed copy.
    resealMediaForCircle: resealPersonaMediaForCircle,
  });
}
// The member-side PULL: a pull-me for the open circle re-reads its roster rows. Silent — the
// MEMBERS rows / member cards just refresh; no bubble, no toast.
const pullRosterForCircle = async ({ circleId }) => {
  if (_circleRender?.circleId !== circleId) return;      // not open → next open loads it anyway
  await _circleRender.refreshRoster?.();
};
// δ.2 — one delivery-state map per agent boot (lifetime matches the
// in-memory EventLog).  showCircle's onSend marks each locally-sent
// msgId 'pending' → 'sent' | 'failed' as broadcastCircleMessage
// resolves; the circle renderer reads it at render time.
const deliveryStateMap = createAppDeliveryMap();   // the substrate map + the 'waiting for a connection' words
// the line under an item written here that has not left (a list row, a task, a post): the same map, followed from the log
let itemDelivery = null;
/** The line for an item, in its own circle (a cross-circle block names it), else the circle on screen. */
const itemDeliveryOf = (item) => itemDelivery?.presentationOf(item?.circleId ?? getActiveCircle?.() ?? null, item?.id) ?? null;
// …and REDRAW when a RECEIPT advances a message. `broadcastFanOut` announces its own transitions
// (`onChange: rerender`), so the receipt was the one writer with nothing to announce it: it arrived, the
// map advanced to `stored`, and the bubble kept saying "maybe received" until an unrelated render
// repainted it. The map has had `subscribe` since δ.2; nobody had used it.
//
// Narrowed to `stored` — the only state a receipt produces — because web's `rerender` REBUILDS the circle
// DOM, composer included, and an input element rebuilt mid-sentence loses what was typed into it. A
// repaint here is not free the way a React tick is, which is why mobile's equivalent can be unconditional
// (it also has an out-of-screen writer for `failed`; web has none).
deliveryStateMap.subscribe((msgId, state) => {
  // Repaint the ONE chip that changed. This used to rebuild the whole circle view, which rebuilds the
  // composer too — an input rebuilt mid-sentence loses what was typed — so it had to be narrowed to
  // `stored` and every other transition was computed and never shown. That is how four messages the
  // relay had given up on kept their optimistic chip while the person watched (2026-08-27, walked).
  //
  // A chip swap touches neither the composer nor the scroll position, so the narrowing is gone and
  // every state paints the moment the ladder reaches it — `failed` and `undeliverable` included, which
  // are the ones worth seeing. A row that is not on screen returns false and nothing happens; the next
  // full render reads the same map.
  try { _circleRender?.paintDelivery?.(msgId, state); } catch { /* no open circle */ }
});
// Delivery honesty (receiver half) — who is ALLOWED to tell us a message arrived. The shared receiver
// resolves the message's circle off the log and only lets someone that circle's ROSTER knows advance it;
// `applyReceipt`'s `isRecipient` seam had existed unpassed in both shells, so any peer able to reach this
// device could advance one of its bubbles to `stored`. The rule is shared; the shell injects its adapters.
const applyIncomingReceipt = makeReceiptReceiver({
  deliveryMap: deliveryStateMap,
  eventLog,
  listCircleMembers: async (circleId) => {
    if (typeof rawCallSkill !== 'function') return [];
    const r = await rawCallSkill('pinboard', 'listGroupMembers', { groupId: circleId });
    return Array.isArray(r?.members) ? r.members : [];
  },
  // A turn to a CONTACT: only that contact may confirm it (canonical address, or any address of the pair circle's
  // roster). Late-bound: the channel and the pair roster land with the agent.
  contactAddressesOf: (msgId) => (circleContactChannel ? contactReceiptAddresses({ channel: circleContactChannel, pair: circlePairRoster })(msgId) : null),
  // Receipt-keyed outbox removal: their app confirmed the message arrived, so the copy still held for
  // THEM is obsolete (a presence flush would resend it). Late-bound — the agent lands after this module
  // evaluates; a receipt arrives much later still.
  removeHeld: (a) => _peerAgent?.removeHeld?.(a),
});

let rootEl = null;
let tabBarEl = null;
let circlesCache = [];
// the circles were read once (the boot's first loadLauncherCircles answered): the live state is caught up (keptPicture.js)
let _circlesKnown = false;
// the circles an admin removed this person from: the launcher's marked, read-only tiles only — no other reader
let removedCirclesCache = [];
/** Both launcher lists, read together: the circles the person is in, and the removed ones kept until closed. */
// Circles left on this device whose leave was handed to the main device to sign (id → { held }): marked on the tile
// until the signed leave lands back and the circle drops out of the list.
const leavingCircles = new Map();
async function loadLauncherCircles() {
  const [mine, removed] = await Promise.all([loadCircles(sources), loadRemovedCircles(sources).catch(() => [])]);
  removedCirclesCache = removed;
  return mine;
}
// CONNECTIONS — the last `listSurfaceGrants` read, kept so the Mij list paints without awaiting.
// A cache, never an authority: the grants live in the agent's durable registry and the door reads
// THAT, so a stale cache can only ever show a stale list, never permit a stale action.
let connectionsCache = [];
async function refreshConnections() {
  try {
    const r = await circleHouseholdAgent?.callSkill?.('household', 'listSurfaceGrants', {});
    connectionsCache = Array.isArray(r?.surfaces) ? r.surfaces : [];
  } catch { /* leave the previous view rather than blanking the list on a transient */ }
  return connectionsCache;
}
/**
 * The manifests a connection's DO menu is derived from — the module-scope ones plus the live
 * agent's own. Same principle as the circle bot's catalogue: the menu IS the manifest, so nothing is
 * declared twice. (The bot composes its list inside `buildCircleBot`; this is the render-time
 * equivalent, and the shared projection withholds the escalation ops from whatever it is given.)
 */
// The menu and the A2A surface read the SAME shared list (src/v2/connectionManifests.js) — and so does
// the mobile shell, which used to list a different set entirely. Pinned by
// connectionSurfaceAgreement.test.js. `circleHouseholdAgent?.manifest` used to be appended here; it IS
// `householdManifest` (realAgent returns it verbatim), so it only ever added a duplicate.
const connectionManifestSources = () => CONNECTION_MANIFESTS;
/** The circles a connection can be granted sight of — the same list the rest of the shell renders. */
const circleListForConnections = () => connectionCircles(circlesCache);   // the launcher's own list (connections.js)
let sources = {};
// The 2-arg RESOLVING waist — named apart from the targeted 3-arg `rawCallSkill` on purpose: the two
// shared the name `callSkill` in most scopes, differing only in arity, and a caller picking the wrong
// one arg-shifted silently. Three separate afternoons went to that.
let resolveSkill = null; // (opId, args) => Promise<object|null>
// Capture the boot URL params ONCE at module load — the Solid-OIDC redirect handler
// (`podAuth.handleRedirect`) strips `?code=…&state=…` on load (it treats `code` as an OIDC auth
// code), which would wipe a boot parameter such as `?addbot` before we read it. Snapshot first.
const _bootSearch = (typeof window !== 'undefined' && window.location) ? window.location.search : '';
// the fragment the app was opened with, before any handler scrubs a link from it (the first open reads it: a link is
// the scan door, already answered)
const _bootHash = (typeof window !== 'undefined' && window.location) ? window.location.hash : '';
// a relay's tester code a link brought (`#relaycode=`) is read from `_bootHash` once and taken out of the address bar
// at once: never in the history, a bookmark or a shared screenshot
scrubRelayCodeFromLocation();
let rawCallSkill = null;     // (appOrigin, opId, args) — for createGroupV2
// THE SHARED ACT STATE (actState.js): every act the person just took paints pending · done · failed through ONE strip,
// whatever screen dispatched it — the waist is wrapped once where `rawCallSkill` is made (below, at agent boot). The
// person's interactions are noted here so background calls through the same waist paint nothing. Mobile: ActStateBar.
const actState = createActState();
for (const ev of ['pointerdown', 'keydown']) document.addEventListener(ev, () => actState.noteInteraction(), { capture: true, passive: true });
let _actStateEl = null;
actState.subscribe((current) => {
  const line = actStateLine(current, { t });
  if (!line) { _actStateEl?.remove(); _actStateEl = null; return; }
  if (!_actStateEl) {
    _actStateEl = document.createElement('div');
    _actStateEl.className = 'cc-act-state';
    _actStateEl.setAttribute('role', 'status');
    _actStateEl.setAttribute('aria-live', 'polite');
    _actStateEl.addEventListener('click', () => actState.dismiss());
    document.body.appendChild(_actStateEl);
  }
  _actStateEl.dataset.state = line.state;
  _actStateEl.textContent = line.text;
});
/**
 * The post-join step every join runs (the wizard's, the pair roster's): register THIS device's per-circle address,
 * bind the other members' addresses, and PULL the circle's pull-all lanes — the `create`, earlier joins, roles,
 * evictions and keys all predate the join and are fanned to nobody after the fact.
 */
function circleOnJoined({ circleId, invite = null }) {
  return makeCircleReachable({
    agent: _peerAgent,
    circleId,
    invite,
    // Rule 1 — the joined circle's connection point(s), from what the invite carried (its pod and/or its relay),
    // recorded FIRST so presence and the pull below aim at the circle's relay. Best-effort: never blocks a join.
    recordPoints: ({ invite: inv, circleId: cid }) => recordJoinedCirclePoints({ store: getConnectionPoints(), invite: inv, circleId: cid }),
    // The new circle is not in `circlesCache` yet: the shared step hands it over (`[circleId]`) and it is unioned in.
    registerCirclePresence: (ids, o) => registerCirclePresence(_peerAgent, ids, o),
    pullLanes: (cid) => pullCircleLanes({ membership: memCatchUpShell, gov: govCatchUpShell, key: keyCatchUpShell, task: itemsCatchUpShell, chat: chatCatchUpShell }, cid, { callSkill: rawCallSkill }),
    // its posture is not known until its policy arrives (the policy lane's write clears the mark)
    markPolicyPending: (cid) => policyStore.markPending(cid),
  });
}
let circlePairRoster = null;     // the pair roster for contacts (L105) — composed with the contact channel
// The restore boot hooks fire DURING boot, before rawCallSkill is bound — the flow panel's first
// act is a waist call, so launching it straight from the hook would race the binding. The hook
// only raises this flag; the boot-completion block (where rawCallSkill is assigned) launches.
let pendingRestoreFlow = false;
let circleIdentityForShell = null;   // the agent's per-circle signer resolver — governance signs circle-scoped
let govShellRail = null;             // the governance rail for the RECEIVE side (verify-on-ingest)
let govCatchUpShell = null;          // pull-all governance catch-up (the offline-device half of reliable)
let memCatchUpShell = null;
let keyCatchUpShell = null;          // pull-all key-lane catch-up (the group-key chain's offline half)          // the membership lane's catch-up (same mechanism, its own subtypes)
let itemsCatchUpShell = null;         // the items lane's catch-up (serves stored entries + signed live heads)
let chatCatchUpShell = null;
let shownCircleRepaint = null;   // the shown circle's repaint (set when one opens): a change that lands later asks for it
let shownCircleId = null;           // the circle on screen (the start queue pulls it first)         // the chat lane's catch-up (windowed frontier replay + the consent rung)
let podCatchUpShell = null;      // pod circles' statement read-back, chat and items (the pod is the meeting point)
let podReadBackShell = null;         // the read-back on opening a circle and on coming back to the front
// The pod-session's AUTHED fetch (set on sign-in) — lets embed-ref resolution
// read the user's OWN private-pod items; null when signed out → resolution falls
// back to a public fetch (only public cross-pod refs resolve; protected → 🔒).
let circleAuthedFetch = null;
let circleOwnerWebId = null;   // signed-in webid — owner of the ACP grants for sealed circles
// S6.4 — the active circle's noticeboard reloader, so a pinboard:attachment-fetched
// event (recipient's full bytes arrived) can refresh whatever board is on screen.
let noticeboardRefreshHook = null;

// ── Phase 5 — circle bot in the circle composer ───────────────────────────────────────────────────
// Mirrors mobile CircleLauncherScreen on the SHARED engine: createCircleDispatch (gate→interpret→
// dispatch) + createClarifyingDispatch (label→id) + makeCircleLookup (live fetch) + the token gate.
// Built once post-agent-boot (buildCircleBot). The bot renders INTO the circle stream via `_circleRender`,
// a small per-circle bridge that showCircle sets each time it opens.
// A root-relative LLM base (e.g. `/llm`, the vite dev-proxy convention in vite.config.js) is same-origin
// and works with `fetch`, but a provider config may validate `llm.baseURL` as an ABSOLUTE url() and
// rejects a bare `/llm`. Resolve a leading-slash base against location.origin so the proxy convention passes
// validation while still hitting the same-origin proxy. Absolute URLs and null pass through untouched.
const absLocalBase = (v) => (typeof v === 'string' && v.startsWith('/') && typeof window !== 'undefined' && window.location)
  ? window.location.origin + v
  : v;
// The circle bot's model route: this shell reads its build variables (each named literally, so Vite inlines it) and
// the shared circleLlmEnv decides the defaults, the fallbacks and the timeout, the same for the phone.
const CIRCLE_LLM = circleLlmEnv({
  LLM_BASEURL: absLocalBase(import.meta.env?.VITE_CIRCLE_LLM_BASEURL ?? null),
  LLM_MODEL: import.meta.env?.VITE_CIRCLE_LLM_MODEL,
  LLM_TIMEOUT_MS: import.meta.env?.VITE_CIRCLE_LLM_TIMEOUT_MS,
  LLM_APIKEY: import.meta.env?.VITE_CIRCLE_LLM_APIKEY,
  LLM_POLICY: import.meta.env?.VITE_CIRCLE_LLM_POLICY,
  LLM_APPS: import.meta.env?.VITE_CIRCLE_LLM_APPS,
  EMBED_BASEURL: import.meta.env?.VITE_CIRCLE_EMBED_BASEURL,
  EMBED_MODEL: import.meta.env?.VITE_CIRCLE_EMBED_MODEL,
  EMBED_APIKEY: import.meta.env?.VITE_CIRCLE_EMBED_APIKEY,
  BOT_NAME: import.meta.env?.VITE_CIRCLE_BOT_NAME,
});
const CIRCLE_LLM_BASEURL   = CIRCLE_LLM.baseUrl;
const CIRCLE_LLM_MODEL     = CIRCLE_LLM.model;
const CIRCLE_LLM_TIMEOUT_MS = CIRCLE_LLM.timeoutMs;
// The build this tab runs — the tag the publish baked in ('' on a dev server). Shown under Mij; compared with the
// site's version.json at boot and on every return to the tab, so a tab left open does not silently run last week.
const APP_VERSION = String(import.meta.env?.VITE_APP_VERSION ?? '');
// Embeddings: the model defaults to the provider's (qwen3-embedding-4b) when unset.
const CIRCLE_EMBED_BASEURL = CIRCLE_LLM.embedBaseUrl;
const CIRCLE_EMBED_MODEL   = CIRCLE_LLM.embedModel;
const CIRCLE_LLM_APIKEY    = CIRCLE_LLM.apiKey;
const CIRCLE_EMBED_APIKEY  = CIRCLE_LLM.embedApiKey;
// T3a — optional relay (ws://|wss://). When set, the agent connects relay ALONGSIDE NKN and the
// RoutingStrategy picks the best route per peer (relay > nkn). Unset → NKN-only (unchanged).
// In-app override: the relay URL set in Settings → Mij wins over the env var, so the relay is
// configurable without a rebuild. localStorage is sync, so resolve it here at module-init — before the
// boot-time tryConnectPeerTransport reads it. Empty setting ⇒ env fallback. `applyRelayUrl` reconnects live.
const CIRCLE_RELAY_ENV     = import.meta.env?.VITE_CIRCLE_RELAY_URL ?? null;
// A contact card's point on the own machine or network is used only when this is set: the journey server's argument
// (its relays are all on this machine), never a build of the app (`cardPointLeftOut`, connectionPoints.js).
const CARD_POINTS_MAY_BE_LOCAL = import.meta.env?.VITE_CARD_POINTS_MAY_BE_LOCAL === '1';
// The contact the app ships with (the alpha's feedback path: Frits himself, as a person in Contacten).
// A build-time card beside the app-native relay; absent ⇒ no seeded contact (seededContact.js).
const SEEDED_CONTACT_CARD  = import.meta.env?.VITE_SEEDED_CONTACT_CARD ?? null;
// The site a hosted build belongs to — two build values; absent ⇒ no line at the top (hostFrame.js).
const HOST_FRAME = hostFrameOf({ returnTo: import.meta.env?.VITE_HOST_RETURN_TO, label: import.meta.env?.VITE_HOST_RETURN_LABEL });
const relayPrefStore       = createRelayPrefStore(localStorageRelayIo());
// The two delivery settings, and the per-message state map they govern the display of.
const deliverySettingsStore = createDeliverySettingsStore(localStorageDeliveryIo());
let   deliverySettingsCache = { sendReceipts: true, allowFallback: false };
// Prime the cache from the store at boot (batch 4). The agent reads the fallback setting LIVE through
// this cache (`allowAddressFallback` below); until now the cache refreshed only when My-data opened or
// a toggle flipped, so a stored `allowFallback: true` did not reach the send path after a reload.
deliverySettingsStore.get().then((s) => { deliverySettingsCache = s; }).catch(() => { /* keep defaults */ });
// Whichever door flipped the setting (the offer's button, the My-data toggle): the cache the agent reads
// follows, and a fallback that just came ON re-drives what was held under the old terms — those holds are
// waiting on us, not on a peer, so nothing else would ever release them.
setDeliverySettingsChangedHook((s) => {
  const cameOn = s.allowFallback && !deliverySettingsCache.allowFallback;
  deliverySettingsCache = s;
  if (cameOn) Promise.resolve(_peerAgent?.retryHeldUnderCurrentTerms?.()).catch(() => { /* holds stay held */ });
});
// Per-message state lives in the SHARED map (δ.2, both shells) — see deliverySettings.js for why there is
// no second store.
const deliveryByMessageId  = { get: (id) => deliveryStateMap.get(id) };

// The fallback OFFER (2026-07-28) — the chat notices when the per-user setting is costing someone
// messages and says so, with the cost, once. DORMANT until per-circle addressing (`preferCircleAddress`)
// is enabled: with the gate off there is no circle address to prefer, so no `blocked` report ever fires.
// Wired now so flipping the gate lights the whole chain rather than leaving a silent stub.
//
// `botBubble` is text-only, so v1 offers in words and points at the toggle; the one-tap accept is polish,
// recorded in DECISIONS-FOR-REVIEW. After showing we arm the cooldown (`decline()`), so the offer repeats
// at most once per cooldown while the problem persists — informative, not nagging.
const fallbackOffer = createFallbackOffer({
  // Its memory across restarts: a declined offer stays declined for its cooldown, not until the next reload.
  io: fallbackOfferStateIo(sealedKeyValue(globalThis.localStorage, { name: 'the fallback offer', overwritable: true })),   // a remembered 'no': lost, the offer is simply made again (L1115)
  // only about members who stay without an address, and gone again when they have one
  stillWithout: membersStillWithoutAddress((...a) => rawCallSkill(...a)),
  onReached: () => { if (takeBackFallbackOffer(eventLog)) _circleRender?.rerender?.(); },
  onOffer: () => {
    // One-tap accept: the button flips the setting IN the bubble. The cooldown still arms on showing
    // (`decline()`), so an ignored offer stays quiet for a week; a tapped one clears the evidence instead.
    _circleRender?.botBubble(
      `${t('circle.nearbyScreen.delivery_fallback_hint')} ${t('circle.nearbyScreen.delivery_fallback_cost')}`,
      { buttons: [{ id: FALLBACK_OFFER_ACTION, action: FALLBACK_OFFER_ACTION, label: t('circle.nearbyScreen.delivery_fallback_enable') }] },
    );
    fallbackOffer.decline();
  },
});
setAddressFallbackReportHook((info) => fallbackOffer.report(info));

/**
 * The one-tap accept. Flips the SAME store the My-data toggle reads (one setting, two doors), clears the
 * offer's evidence, and confirms in the user's own words for the ON state — the same line the settings
 * screen would show, so the bubble and the toggle can never describe the result differently.
 */
async function acceptFallbackOffer() {
  try { deliverySettingsCache = await deliverySettingsStore.set({ allowFallback: true }); }
  catch { /* the confirm below only fires on success */ return; }
  fallbackOffer.accept();
  _circleRender?.botBubble(t('circle.nearbyScreen.delivery_fallback_on'));
}
// Boot relay: the setting if there is one, else a connection point we already hold (web ≡ mobile,
// 2026-07-30). Without this a device is only on a circle's relay WHILE joining it — the join dials the
// endpoint the invite names and deliberately does not persist it — so after a reload it is on no relay,
// registers its per-circle addresses nowhere, and cannot be reached in that circle. The point was recorded
// the whole time. `bootRelayUrl` holds the ordering; an explicit choice always wins.
//
// Read through a THROWAWAY store rather than `getConnectionPoints()`: that accessor seeds itself from
// `CIRCLE_RELAY_URL` (via `adoptExistingRelay`), so calling it here — inside that variable's own
// initialiser — is a temporal-dead-zone crash at module load. The shared store is built later, from the
// same persisted state, and this decision only needs to read.
let   CIRCLE_RELAY_URL      = bootRelayUrl({
  stored: resolveRelayUrl(localStorageRelayIo().load(), CIRCLE_RELAY_ENV),
  list:   (() => {
    try {
      // NOT SEALED on the web, on purpose (ledger L1083): read here, at module load, before the agent exists and so before
      // the content key does — the relay to boot on. The phone seals the same store (connectionPointsRN.js).
      return createConnectionPoints({ initial: localStorageConnectionPointsIo().load(), save: () => {} }).list();
    } catch { return []; }
  })(),
});
let   _peerAgent           = null;   // captured at boot so a relay-setting change can reconnect live
/**
 * The Nearby room's wire binding (asks, answers, cards, chat, invites over `sendPeerMessage`), built once
 * the agent exists and shared by the screen (outbound + its subscriptions) and the peer router (inbound).
 * Web has no local-network transport yet, so the room's peer list is empty here — but an answer or ask
 * that reaches this address still lands, and the day a browser transport lands nothing here changes.
 */
let   _nearbyRoom          = null;
let   _nearbyIdentity      = null;   // what the room is told about me, and what it is weighed against (nearbyIdentity.js)
function ensureNearbyRoom(agent = _peerAgent) {
  if (_nearbyRoom || !agent || typeof agent.sendPeerMessage !== 'function') return _nearbyRoom;
  _nearbyIdentity = createNearbyIdentity({
    callSkill: (app, op, args) => agent.callSkill?.(app, op, args),
    roomSelf: () => nearbyRoomSelfNow().self,
    // the room self's own chat key signs the card it shares (the key that card names)
    signAs: (selfId, roomKey, card) => agent?.nearbyRoomOwnerSign?.(selfId, roomKey, card) ?? null,
    // a card shared in the room is decided at the contact channel's door, as a first turn carrying it is
    door: (m) => (circleContactChannel?.cardAtDoor ? circleContactChannel.cardAtDoor(m) : 'no-door'),
    // Accept on the room screen is the message request's own accept (the one every Contacten row uses)
    acceptRequest: (from, persona) => acceptMessageRequest({ callSkill: rawCallSkill, channel: circleContactChannel, from, ...(persona ? { persona } : {}) }),
  });
  _nearbyRoom = createNearbyRoomBinding({
    sendPeerMessage: (addr, payload, opts) => agent.sendPeerMessage(addr, payload, opts),
    listPeers: () => [],
    // the web has no LAN, so it is never in a room: no room key, and the binding sends nothing as one
    myAddress: () => null,
    // ...and keeps nothing (no visit); the port is the same as the phone's, so the shells do not differ in shape
    keep: {
      line: (x) => circleHouseholdAgent?.nearbyKeeper?.(() => null)?.line(x),
      card: (x) => circleHouseholdAgent?.nearbyKeeper?.(() => null)?.card(x),
    },
    deliveryMap: deliveryStateMap,   // the SAME map chat's receipts advance
    // What the room is told about me — the face and "share how to reach me" (my card) — and what happens to a card
    // that arrives (into the book), decided once (nearbyIdentity.js).
    myFace: () => _nearbyIdentity.myFace(),
    myReachCard: (roomKey) => _nearbyIdentity.myReachCard(roomKey),
    takeCard: (card, m) => _nearbyIdentity.takeReachCard(card, m),
    acceptCard: (contactId) => _nearbyIdentity.acceptReachCard(contactId),
    onError: (err, phase) => console.warn(`[nearby] ${phase}:`, err?.message ?? err),
  });
  // An answer to MY ask stays in the room (the Nearby screen shows it under the ask); it opens no thread.
  // Rung 4, receive side: the card is in the book by now (the binding took it through the one add). The contact is the
  // book row, never the room key the card came from: open the thread with them, which says so.
  _nearbyRoom.subscribeToReach((r) => {
    if (!r?.contactId) return;
    const face = r.name ?? _nearbyRoom.presenceOf?.(r.from)?.label ?? String(r.contactId).slice(0, 8);
    openNearbyContact(r.contactId, face, r.address);
    const th = contactThreads.get(r.contactId);
    if (th) { th.messages.push({ origin: 'bot', text: t('circle.nearbyScreen.reach_received', { name: face }) }); }
    if (_activeContactThread?.contactId === r.contactId) _activeContactThread.rerender();
  });
  return _nearbyRoom;
}
let   _peerRouter          = null;
// Phase 4 §9 — device transport-mode preference (nkn|relay|both). One home since the
// device-params consolidation: the parameter register (realAgent applies it at boot + on a
// live set-param); the classic /transport-mode built-in writes the same param.
function readTransportMode() {
  // The register is the one home since the device-params consolidation (realAgent applies it at
  // boot and on a live set-param); pre-boot reads answer null → the fold's unknown seam.
  const v = circleHouseholdAgent?.getParamValue?.('transport.mode');
  return (v === 'nkn' || v === 'relay' || v === 'both') ? v : null;
}
function applyTransportMode(mode) {
  if (!TRANSPORT_MODES.includes(String(mode))) return { ok: false, error: 'bad_mode' };
  // One home, one application point: the kind-gated write; realAgent's set-param hook applies it
  // to the live transport router. Fire-and-forget — the control re-reads the register.
  circleHouseholdAgent?.callSkill?.('params', 'set-param', { key: 'transport.mode', value: mode })
    .catch(() => { /* the control re-reads the truth */ });
  return { ok: true };
}
// Phase 4 §9 — the current device transport state the settings fold reads (relay availability
// drives the route × capability grey-out). transportKnown is always true here (we can read relay
// + mode), so the private-DM grey-out is a REAL disable, not the missing-data seam.
function currentTransportState() {
  const relayUrl = resolveRelayUrl(localStorageRelayIo().load(), CIRCLE_RELAY_ENV) || '';
  // canWakePush: false — web has no killed-app state to wake; an open tab already receives live.
  // (The wake-nudges toggle greys with its honest why; listed in web-mobile-exceptions.)
  return { mode: readTransportMode(), relayUrl, relayConnected: !!CIRCLE_RELAY_URL, canWakePush: false };
}
// media P-live — the DEPLOYED blob-gate edge URL (e.g. `https://relay.example/blob-gate`).
// EXPLICIT opt-in: only when this is configured do full-size photos go to a real bucket
// behind the edge with roster read-grants (live-peer reads). Unset ⇒ the in-memory dev
// bucket (single-device), so the working sealed-attach path is unchanged until the R2
// bucket + relay blob-gate mount are stood up (infra: Frits' action).
const CIRCLE_MEDIA_EDGE_URL = import.meta.env?.VITE_CIRCLE_MEDIA_EDGE_URL ?? null;
const CIRCLE_BOT_NAME      = CIRCLE_LLM.botName;
const CIRCLE_LLM_POLICY    = CIRCLE_LLM.policy;
// Theme B — the settings-chatbot template. HQ can host an updated (open-source)
// one at this URL; we fall back to the bundled DEFAULT_SETTINGS_TEMPLATE.
const SETTINGS_TEMPLATE_URL = import.meta.env?.VITE_SETTINGS_TEMPLATE_URL ?? null;
let settingsTemplate = DEFAULT_SETTINGS_TEMPLATE;
loadSettingsTemplate({ url: SETTINGS_TEMPLATE_URL }).then((tpl) => { settingsTemplate = tpl; }).catch(() => { /* keep bundled */ });

// In-app onboarding (task #13) — first-run flags + the onboarding conversation template. HQ can host an
// updated (open-source) template at this URL; we fall back to the bundled build for the current language.
const onboardingFlags = createOnboardingFlags(localStorageOnboardingIo());
const ONBOARDING_TEMPLATE_URL = import.meta.env?.VITE_ONBOARDING_TEMPLATE_URL ?? null;
// The onboarding copy must render in the language ACTIVE when the flow starts, not the one
// resolved at import (before the NL locale is applied) — else a Dutch user sees English bubbles.
// So the bundled template is (re)built with `currentLang()` at onboarding start (see
// `maybeStartOnboarding` / `resolveOnboardingTemplate`), mirroring how the kaartjes answers
// localise at call-time. HQ may still host a remote (open-source) copy; it overrides when present.
let remoteOnboardingTemplate = null;
if (ONBOARDING_TEMPLATE_URL) {
  loadOnboardingTemplate({ url: ONBOARDING_TEMPLATE_URL, lang: currentLang() })
    .then((tpl) => { remoteOnboardingTemplate = tpl; })
    .catch(() => { /* fall back to the per-run bundled build */ });
}
// Resolve the template for THIS run: a hosted remote copy if one loaded, else the bundled
// build for the current app language. Called when onboarding starts so the language is live.
function resolveOnboardingTemplate() {
  return remoteOnboardingTemplate ?? buildOnboardingTemplate(currentLang());
}
let circleBot = null;            // createCircleDispatch instance (handle(text, ctx) → {via,cmd})
let circleClarify = null;        // createClarifyingDispatch (for candidate-button picks, later)
let circleCatalogue = null;        // the merged dispatch catalogue (built in buildCircleBot) — feeds the composer slash-suggest
let circleBaseSources = [];      // the merged manifest sources (module-scoped so showSettings can build the settings form + freedom matrix)
let circleManifestsByOrigin = {}; // {appOrigin → manifest}, module-scoped for the list-screen panel's row actions

// D-mig-1b — the declared list-screen surfaces (contacts + noticeboard) are now
// projected FROM the composed manifests: openCircleScreenPanel resolves each
// screen's config (appOrigin / fetch skill / label + category field) via
// `sectionForScreen(circleManifestsByOrigin, screenId)` over renderWeb's
// NavModel.sections[] — no hardcoded screen literal remains.
let circleActiveApps = null;     // S6.C deep — the active circle's policy.apps (null = all); narrows the catalogue
let circleRescopeCatalogue = null; // re-scope the catalogue to circleActiveApps (set in buildCircleBot, called by showCircle)
let circleDispatchReady = null;  // buildCircleBot's dispatchReady({opId,args}) — used to run a completed follow-up
// The ⋯ ids this shell actually wired, captured where the bag is BUILT rather than restated here — a
// second list would drift, and the walk seam's whole value is that it cannot report an affordance the
// person does not have.
let circleWiredMoreIds = null;

/**
 * "May this op happen in THIS circle, for THIS person?" — assembled once, asked by every surface that
 * offers something. Before this each surface applied whichever gates its author knew about, and the
 * composer's attach menu applied none: it offered ops the per-circle catalogue could not resolve, so a
 * tap threw and the person was told the app did not understand them.
 *
 * The pieces were already here and already duplicated — the capability matrix is built from the same
 * two stores in three places. This is the one that surfaces should use.
 */
// `isAdmin`: the viewer's admin state where the caller knows it (the open circle's "+"); left out, an admin-only op is
// judged by its handler alone
async function circleOpAvailability(circleId, { isAdmin } = {}) {
  return circleAvailabilityFor(circleId, { policyStore, overrideStore, sources: circleBaseSources, catalogue: circleCatalogue, manifestsByOrigin: circleManifestsByOrigin, isAdmin });
}

// The attach menu, narrowed to what this circle can actually dispatch. Empty until the circle's
// availability resolves — showing nothing briefly is honest; showing an entry that throws is not.
let circleAttachMenu = [];
// …and that availability itself, kept for the other surfaces that must ask the same thing (one fold) —
// slash-suggest and the ⋯ roster read it; null until it resolves (they then fall back to their own gate).
let circleAvailabilityNow = null;

// ── THE WALK SEAM — a computer-readable GUI (2026-08-27) ─────────────────────────────────────────
// Published beside the existing `window.onderling*` e2e seams, and for the same reason: driving the
// real app beats reproducing it. A two-peer walk used to have two options, and both were bad — click
// DOM selectors (brittle, and it cannot answer "what am I offered?"), or hand-assemble the agent in
// node (which drifts from this shell, and then measures itself; that is exactly what cost a day here).
//
// This is the third option and it adds no logic: `probeSurface` calls the SAME projector the screens
// call and applies the SAME capability gate the buttons apply. So a button missing from the probe is
// missing from the screen — which is what turns "the member card offers nothing" from a harness
// artifact into a finding. Pair it with `onderlingDispatch` and a walk does what a person does: read
// what is offered, then invoke one of those ops through the waist.
if (typeof window !== 'undefined') {
  /** The relays this device is on — the primary and the ones its circles ride (an e2e/debug seam). */
  window.onderlingRelays = () => {
    try {
      return (_peerAgent?.relays?.list?.() ?? []).map((r) => {
        const reg = r.port?.registrations ?? r.transport?.registrations ?? null;
        const short = (a) => String(a).slice(0, 10);
        return { url: r.url, primary: r.primary, connected: r.connected, ...(reg ? { asked: reg.asked.map(short), acked: reg.acked.map(short) } : {}) };
      });
    }
    catch { return []; }
  };
  /** @param {object[]} [items] the rows in front of the walker, if it is looking at a list. */
  window.onderlingSurface = async (items = []) => {
    const circleId = getActiveCircle();
    let capabilityMatrix = [];
    try {
      if (circleId) {
        const pol = (await policyStore.get(circleId)) ?? {};
        const ovr = (await overrideStore.get(circleId)) ?? {};
        capabilityMatrix = buildCapabilityMatrix(circleBaseSources, {
          enabledApps: Array.isArray(pol.apps) && pol.apps.length ? pol.apps : null,
          template: pol.capabilities || {}, optOuts: ovr.capabilityOptOuts || [],
        });
      }
    } catch { /* best-effort, exactly as the inline button path treats it — an ungated read still
                 reports what is DECLARED, and reporting more than the person sees is the one error
                 this seam must never make silently. */ }
    // …and the CONTEXTUAL answer, so the probe reports what a person can actually invoke rather than
    // what the manifests declare. Composing this by hand is what made the probe wrong about the attach
    // menu: it folded two gates of three and could not know the entries would throw.
    const availability = circleId ? await circleOpAvailability(circleId) : null;
    let policy = null;
    try { policy = circleId ? ((await policyStore.get(circleId)) ?? null) : null; } catch { /* ungated */ }
    return probeSurface({
      manifestsByOrigin: circleManifestsByOrigin, capabilityMatrix, items, where: { circleId },
      // The ⋯ roster, reported exactly as `collectMoreActions` computes it: manifest-projected,
      // policy/platform gated, and narrowed to the ids this shell wired a callback for.
      navManifest: basisManifest, policy, wiredActionIds: circleWiredMoreIds, platform: 'web',
      availability,
    });
  };
  /**
   * Read the app's own answer to a question, unrendered. `onderlingDispatch` returns what a TAP
   * produces — a bot reply, shaped for a person — which is the right thing to assert on when the
   * question is "what does someone see", and useless when the question is "what does the roster say".
   * A walk needs both, so both are published rather than one pretending to be the other.
   */
  // `ctx` (optional): the door the call names, as a tap names it (`{door: 'tap'}`): only a person's act passes the
  // circle's own gate at the outer waist (`circleActGate.js`); a door-less call is background work and is not asked
  window.onderlingCall = (appOrigin, opId, args = {}, ctx = undefined) => (
    typeof rawCallSkill === 'function'
      ? Promise.resolve(ctx ? rawCallSkill(appOrigin, opId, args, ctx) : rawCallSkill(appOrigin, opId, args)).catch((e) => ({ error: String(e?.message ?? e) }))
      : Promise.resolve({ error: 'callSkill-not-ready' })
  );
  // A circle's policy as this device holds it — read and patched through the store, since the stored values are sealed
  // at rest and a walk can no longer read localStorage as JSON.
  window.onderlingCirclePolicy = {
    get: (circleId) => policyStore.get(circleId),
    update: (circleId, patch) => policyStore.update(circleId, patch),
    // what a settings save does after it writes: state the policy on the lane, so the circle's members get it
    state: (circleId) => circlePolicyLane.state(circleId),
  };
  // What the "share to this circle" button does, as a seam a walk can drive (the button lives inside a panel).
  window.onderlingShareToCircle =(circleId, personaId = 'default') => shareCircleRelease(circleId, personaId);
  /** Invoke one of the ops the surface offers — the same `{opId, args}` a tap compiles to. */
  window.onderlingDispatch = (opId, args = {}) => (
    typeof circleDispatchReady === 'function'
      ? circleDispatchReady({ opId, args })
      : Promise.resolve({ error: 'dispatch-not-ready' })
  );
}
let circleApplyUserLlm = null;   // (cfg) => {ok,mode}|{ok:false,error} — rebuild the live LLM/embed providers from the member's settings
let circleEmbedButtonTap = null; // S6.A — dispatch an inline embed button {opId,itemId} from a bot reply
// The open circle's composer runner, so an inline button can reach a DEVICE op. A row action like
// "share this here" belongs to basis, and the circle catalogue does not carry basis on purpose — the
// same blind spot that made the "+" render nothing, one surface over.
let _runComposerOpForCircle = null;
let circleSyncFolioNoteEmbedder = null; // 52.25 — re-wire folio /zoek's embedder from the active circle's embed policy
// The circle-policy embedder resolver, published out of the scope that owns `policyFor` / `userDefault` /
// `embedProviders`. The agent-boot block below needs it and cannot see any of those three: it was calling
// them directly, so every folio-embedder sync threw a ReferenceError instead of setting an embedder. Same
// publish-a-module-level-handle pattern as the line above.
let circleResolveRagEmbedder = null;
// The person's OWN model (their settings' route, never the deployment's fallback), or null — the "+" free line reads
// with it when the plain reading misses. Published from the same block, same pattern.
let circleOwnModel = () => null;
// the person's own route, said plainly at the top of the "+" conversation (set with the model, below)
let circleOwnRoute = () => ownRouteOf(null);
// S6.C — per-user surface preference (inline / screen / minimal); hydrated at boot.
// Register-backed (the device-params consolidation): the thunk resolves once the agent boots;
// hydrate() runs post-boot, and set() rides the one kind-gated write.
const circleSurfacePref = createSurfacePrefStore(registerSurfacePrefIo(() => circleHouseholdAgent));
let circleContactSkills = null;  // live contact/bot exposed-skill registry (subscribed to agent.peers)
let circlePeerGraph = null;      // app-owned PeerGraph (contacts roster registry source)
let circleCoreAgent = null;      // the core chat agent (agent.sa.agent), for discoverA2A
// the app's screen pairing (offer → pick one of three codes → grant), one for the session: the form is redrawn often,
// the pending offer and the pick live here, and it is the only way from a pasted offer to the grant
let _screenPairing = null;
const screenPairing = () => (_screenPairing ??= createAppScreenPairing({
  callSkill: (app, op, args) => circleHouseholdAgent.callSkill(app, op, args),
  relays: () => { try { return (circleHouseholdAgent?.relays?.list?.() ?? []).map((r) => r?.url).filter(Boolean); } catch { return []; } },
}));
// the identity-link sheet for a pasted bot link (set where the agent's identity links are wired; null before)
let _openBotLink = null;
let circleHouseholdAgent = null; // OBJ-2 — the real household agent (createRealHouseholdAgent); module-level
                                 // so showSettings (a sibling fn, NOT nested in buildCircleBot) can read its
                                 // no-pod sync hooks (householdSelfAddr / addCirclePeer). Was referenced
                                 // as a free `agent` → ReferenceError that broke web Circle Settings entirely.
let circleContactChannel = null; // contact-thread peer channel (conversational link over sa.peer)
// OBJ-2 membership — peer-redeem correlation (joiner side) + the sender, set when the agent boots.
const circlePendingRedeems = new Map();  // requestId → {resolve,reject,timer}
let circleSendPeerRedeem = null;         // makeSendGroupRedeemRequest(...) bound to this agent
// OBJ-2 S1c-shell — feed the household no-pod sync roster with a circle's MEMBERS
// (people, from the pinboard group roster — never bots). Assigned in the boot fn
// (which owns `agent`); module-level so `showDetail` (open-circle) can call it.
let feedHouseholdRosterForCircle = null;
// a dedicated vault for per-circle sealing identities + the pair each circle's key lists for this device + the
// persisted group-key resource (durability). IndexedDB-backed so a sealed circle's keys
// survive reloads; falls back to in-memory where IndexedDB is unavailable.
// SEALED at rest: it holds two private keys per circle. It is built here rather than in `realAgent`,
// which is why `sealedVault()` never reached it and its rows sat readable — see `sealedLocalVault`.
const circleVault = sealedLocalVault((() => {
  try { return new VaultIndexedDB({ dbName: storageName('circlePodVault') }); }
  catch { return new VaultMemory(); }
})());
const circlePods = new Map();    // circleId → per-circle pod producer (sealing identity + control agent)
let circleRealPodRouting = null; // S4 circle OIDC — set when signed in; routes sealed circles to the real pod
const circleSealStrategies = new Map();   // circleId → resolved {seal,open} content strategy (or null for p0/p1)
// No-pod group-key rotation — the LOCAL per-circle key-event log this device holds: its OWN emitted key-events
// (recorded by the key-event log sink's `recordLocal` below) + every event fanned to it by another member (the
// `group-key-event` receive handler in the peer router). A content read folds these into the key chain, so a
// sealed circle stays readable with NO pod, and a removed member — never sent the rotation event — cannot open
// post-removal content. Shared with mobile by construction (the same store module + handler).
const circleKeyEventStore = createKeyEventStore();
// The history sidecar's per-circle snapshot (the replace ceremony's absorbed group keys), refreshed from
// the agent whenever a circle's seal strategy is (re)built; the strategy reads it lazily.
const circleHistoryKeys = new Map();
async function refreshCircleHistoryKeys(circleId) {
  try {
    const chain = await _peerAgent?.historyKeyChainFor?.(circleId);
    if (Array.isArray(chain)) circleHistoryKeys.set(circleId, chain);
  } catch { /* an empty sidecar changes nothing */ }
}
// The ONE way a key-event enters the store (emit side via the sink's recordLocal, receive side via the
// peer router). Recording also drops the circle's cached seal strategy: a key-event means the key state
// MOVED (typically a rotation), and a stale cached strategy would keep sealing NEW content under the OLD
// version — which a removed member still holds. Backward secrecy must not depend on a cache's lifetime.
function recordCircleKeyEvent(circleId, event) {
  const recorded = circleKeyEventStore.record(circleId, event);
  if (recorded) circleSealStrategies.delete(circleId);
  return recorded;
}
// A NEWER KEY VERSION STORED, by either way into the store (a recorded event, the lane's refresh): the strategy and
// what was COMPOSED from it go (the media gateway keeps the strategy's seal, the share enforcement its lists), so
// nothing kept goes on sealing under the version a removed member or a revoked device holds.
circleKeyEventStore.onNewerVersion((circleId) => { circleSealStrategies.delete(circleId); circleMediaCompositions.delete(circleId); _shareEnforcementByCircle.delete(circleId); });
// routes pinboard membership events (redeem/leave) to the joined circle's producer, so
// a new member's sealing key is wrapped into that circle's group key (multi-member sealing).
// V0: routes to a LIVE producer (circle opened on this device); seeding from prior redemptions
// is a follow-up. Passed to the single pinboard agent as its `controlAgent`.
// every join's key change re-asks whether the member is still in after the admission it follows (memberStatus)
const circleControlAgentRouter = createCircleControlAgentRouter((id) => circlePods.get(id) ?? null, {
  // an admission before the circle was opened builds its producer (a pod circle), or keeps the joiner's pod WebID in
  // this device's pod-agents note for the seed
  policyOf: (gid) => _circlePolicy(gid),
  ensureCirclePod: (gid, policy) => ensureCirclePod(gid, policy),
  notePodAgent: (gid, webId, podAgent) => notePodAgentFor({ vault: circleVault, circleId: gid, webId, podAgent }),
  memberStatusOf: memberStatusReader((...a) => (typeof rawCallSkill === 'function' ? rawCallSkill(...a) : Promise.reject(new Error('not booted')))),
  // after each membership event it handles: one audience round on the key owner's device
  audienceCheck: (gid, prod) => runKeyAudienceCheck({ circleId: gid, producer: prod, callSkill: rawCallSkill }),
});

/**
 * resolve (and cache) a circle's CONTENT seal/open strategy. For a sealed (p2/p3)
 * circle this is the producer's control-agent strategy unwrapped with the local device's
 * own per-circle sealing identity (a recipient of the group key). p0/p1 → null (plaintext).
 */
// One build per circle at a time: a circle opening asks for its producer and its seal strategy from several places at
// once, and each used to build its own — minting its own "version 1" group key (createSingleFlight says more).
const circlePodFlight = createSingleFlight();
const circleStrategyFlight = createSingleFlight();

async function getCircleSealStrategy(circleId, policy) {
  if (circleSealStrategies.has(circleId)) return circleSealStrategies.get(circleId);
  if (policy == null || policy.policyPending === true) return null;   // not known yet: no answer to keep (mobile parity)
  return circleStrategyFlight(circleId, () => buildCircleSealStrategy(circleId, policy));
}

async function buildCircleSealStrategy(circleId, policy) {
  if (circleSealStrategies.has(circleId)) return circleSealStrategies.get(circleId);
  let strat = null;
  try {
    await refreshCircleHistoryKeys(circleId);
    const prod = await ensureCirclePod(circleId, policy);
    // assembled once for every shell (circleContentStrategy): the producer's key pair read now, the key log for a
    // member's device of a circle without a pod, the fold over the stored key events and the history sidecar at
    // open, and the seal hold after an address move
    strat = await circleContentStrategy({
      producer: prod, circleId, posture: policy?.storagePosture,
      listEvents: () => circleKeyEventStore.list(circleId),
      extraChain: () => circleHistoryKeys.get(circleId) ?? null,
      heldAbove: () => (_peerAgent?.sealHeldAbove?.(circleId) ?? null),
      onRefused: () => _peerAgent?.retryHeldRotation?.(circleId),
      // a seal waits for the store's refresh from the lane that runs now (a rotation not yet in the store)
      refreshInFlight: () => keyRefreshInFlight({ store: circleKeyEventStore, circleId }),
    });
  } catch { strat = null; }
  // "none" is the plaintext answer, so it is kept only for a circle that does not seal; a sealed circle without a strategy
  // (no key pair yet, a key not opened yet) asks again next time instead of being written in the clear for good
  if (strat || !isSealedPosture(policy?.storagePosture)) circleSealStrategies.set(circleId, strat);
  return strat;
}

// media — a circle file's sealed bytes are kept in this device's attachment store and fanned once to every member
// (circleMediaFan.js); a member's device keeps them through the `circle-media-bytes` door the inbound wiring builds
// over the same store. Compositions are cached per circle so the session ACL's grants (which refs the local actor may
// re-read through the gate) persist across circle re-opens.
const circleMediaBlobs = sealedBlobStore(createAttachmentBlobStore());   // sealed at rest, like the thread
// the owner-sealed SOURCE of a profile picture stays on this device, in memory, as before: what a circle sees is its
// re-sealed copy, which goes through that circle's composition (and so is fanned)
const selfMediaBucket = makeDevMediaBucket();
const circleMediaCompositions = new Map();   // circleId → Promise<composition|null>
// a policy write that changes the circle's pod or posture: the producer, the strategy, the media composition and the share
// enforcement built from the old one go (mobile parity); the next use builds them from the policy in force
onPolicyPostureChange((circleId) => { circlePods.delete(circleId); circleSealStrategies.delete(circleId); circleMediaCompositions.delete(circleId); _shareEnforcementByCircle.delete(circleId); });
function getCircleMediaComposition(circleId, policy) {
  if (!circleMediaCompositions.has(circleId)) {
    circleMediaCompositions.set(circleId, resolveCircleMediaComposition(circleId, policy).catch(() => null).then((c) => {
      // "none" is not kept (mobile parity): the key pair may come with the agent's bind, or a policy may make it seal
      if (!c) circleMediaCompositions.delete(circleId);
      return c;
    }));
  }
  return circleMediaCompositions.get(circleId);
}

// what a board write is sealed with, and an arriving post opened with: this device's policies, keys and media
const boardSeal = {
  policyOf: (cid) => policyStore.get(cid), strategyFor: getCircleSealStrategy, t,
  mediaFor: async (cid, p) => { const c = await getCircleMediaComposition(cid, p); return c?.mediaGateway ? { mediaGateway: c.mediaGateway, localActor: LOCAL_ACTOR, t } : null; },
};

// media P-live — compose the circle's sealed-media gateway. When a blob-gate edge is
// CONFIGURED (VITE_CIRCLE_MEDIA_EDGE_URL) and this device has a signing identity, go
// REMOTE: resolve the circle roster to each member's SIGNING pubKey (the RAW
// listGroupMembers rows carry `pubKey`, captured on redeem — normalizeCircleMembers
// STRIPS it, so we read the raw rows here) and grant exactly those on the blob-gate
// /grant, so a real peer whose key was captured can fetch the full-size sealed blob.
// Otherwise the in-memory dev bucket (single-device, unchanged). Members with no
// captured signing key are surfaced (`unresolvedMembers`), never silently authorized.
async function resolveCircleMediaComposition(circleId, policy) {
  const getSealStrategy = () => getCircleSealStrategy(circleId, policy);
  const identity = circleCoreAgent?.identity ?? null;
  if (CIRCLE_MEDIA_EDGE_URL && identity?.pubKey && typeof identity.sign === 'function'
      && typeof rawCallSkill === 'function') {
    let rawMembers = [];
    try {
      const res = await rawCallSkill('pinboard', 'listGroupMembers', { groupId: circleId });
      rawMembers = Array.isArray(res?.members) ? res.members : [];
    } catch { rawMembers = []; }
    // The roster IS the MemberMap projection (rows carry webid → signing pubKey); a
    // trivial resolver over it feeds circleMemberActors without a second source.
    const members = { resolveByWebid: async (w) => rawMembers.find((m) => m?.webid === w) ?? null };
    const comp = await createCircleMediaComposition({
      circleId, getSealStrategy, localActor: LOCAL_ACTOR,
      remote: { gateUrl: CIRCLE_MEDIA_EDGE_URL, identity, members, roster: rawMembers, fetch: globalThis.fetch },
    });
    if (comp && comp.unresolvedMembers > 0 && typeof console !== 'undefined') {
      console.info(`[circleApp] media grant: ${comp.unresolvedMembers} member(s) not yet media-reachable `
        + '(no captured signing key) — same root cause as circle fan-out');
    }
    return comp;
  }
  return createCircleMediaComposition({
    circleId, getSealStrategy, localActor: LOCAL_ACTOR,
    bucket: createFanMediaBucket({
      blobs: circleMediaBlobs, circleId,
      fan: ({ key, sealed, to }) => rawCallSkill('pinboard', 'broadcastCircleMedia', { groupId: circleId, key, sealed, ...(to ? { to } : {}) }),
      // a file over the fan's cap goes to the circle's box alone, which gives it while this device is away
      boxes: () => circleBoxesOf({ callSkill: rawCallSkill, circleId, except: [LOCAL_ACTOR] }),
    }),
  });
}

/**
 * How THIS shell reaches its own storage, for the enrol clear. The list of what to forget is
 * `enrolForgets.js`; nothing here decides anything — a shell does composition and paint.
 *
 * The circle ids come from the registry rather than `indexedDB.databases()`, which Firefox does not implement:
 * that route would silently clear nothing on one browser and pass everywhere it is tested.
 */
function webForgetAdapter() {
  return {
    listCircleIds: async () => circleIdsFrom(await rawCallSkill?.('pinboard', 'listMyCircles', {})),
    listKeys: async () => { try { return Object.keys(window.localStorage); } catch { return []; } },
    // A BLOCKED delete is a FAILURE, not a success. `deleteDatabase` fires `onblocked` when another tab still
    // holds a connection, and then simply waits — so resolving there would report the bytes as gone while they
    // sit on disk with nothing left to say so. It rejects instead: `runPendingForget` counts the refusal and
    // leaves the ceremony's note in place, and the next boot (or the next tab-close) finishes the job.
    dropStore: (name) => new Promise((resolve, reject) => {
      let settled = false;
      const done = (fn) => (...a) => { if (!settled) { settled = true; fn(...a); } };
      const ok = done(resolve);
      const no = done(reject);
      try {
        const req = indexedDB.deleteDatabase(name);
        req.onsuccess = () => ok();
        req.onerror = () => no(new Error(`delete refused: ${name}`));
        req.onblocked = () => { /* another connection — give it the bounded wait below, then give up */ };
        setTimeout(() => no(new Error(`delete blocked: ${name}`)), 3000);
      } catch (err) { no(err); }
    }),
    dropKey: (key) => { try { window.localStorage.removeItem(key); } catch { /* quota / disabled */ } },
  };
}

/** a pseudo-pod client for one circle (real per-circle sealed storage, no OIDC/CSS). Objective L:
 * the backend is browser-persistent (IndexedDB, scoped per circle) so the circle's items survive a
 * reload; falls back to in-memory under SSR / tests (no `indexedDB`) — see `pickWebBackend`. */
function makeCirclePodClient(circleId) {
  const deviceId = `circle-${circleId}`;
  const backend  = sealedNamedBackend(circleStorageName.store(circleId), pickWebBackend);
  // versioning: displaced bytes (overwrites · peer-updates · dropped
  // concurrent forks · deletes) land in `versions/` on the SAME backend —
  // the substrate under the my-data restore ops. Best-effort by design
  // (a throwing store never breaks a write).
  const versioning = circleVersioningFor(circleId, deviceId, backend);
  const pseudoPod = createPseudoPod({ backend, mode: 'standalone', deviceId, versioning });
  return new PodClient({ podRoot: `pseudo-pod://${deviceId}/`, auth: { getAuthHeaders: async () => ({}) }, pseudoPod });
}

/**
 * ensure a per-circle pod producer exists (idempotent, keyed by circle id). For a
 * sealed posture (p2/p3) this stands up a real per-circle control agent over the circle's
 * own in-memory pod; p0/p1 get just a sealing identity. Best-effort: never blocks circle
 * load (a missing vault / pod machinery just skips, leaving the plain shared path).
 */
async function ensureCirclePod(circleId, policy) {
  if (!circleId || !circleVault || circlePods.has(circleId)) return circlePods.get(circleId) ?? null;
  // No policy yet: the posture is unknown, so build nothing and keep nothing (mobile parity) — a producer made now would
  // be the default p0 one, kept for the circle for the page's life.
  if (policy == null || policy.policyPending === true) return null;   // not known (a joined circle's policy not arrived)
  return circlePodFlight(circleId, () => buildCirclePod(circleId, policy));
}

async function buildCirclePod(circleId, policy) {
  if (circlePods.has(circleId)) return circlePods.get(circleId) ?? null;
  const storagePosture = policy?.storagePosture ?? 'p0';
  // Circle OIDC: when signed in, route a sealed circle to the user's REAL pod; else the
  // in-memory pseudo-pod (offline / not signed in). Verified end-to-end in circlePodProducer.css.test.js.
  const routing = circleRealPodRouting;
  try {
    // On a REAL pod (signed in), wire a real ACP `sharing` so a member redeem grants
    // them pod read of the circle container — true multi-device. (Pseudo-pod keeps
    // the no-op: no ACL layer.) Verified on two CSS pods in circlePod2Pod.css.test.js.
    const sharing = (routing && circleAuthedFetch && circleOwnerWebId)
      ? createCirclePodSharing({ fetch: circleAuthedFetch, ownerWebId: circleOwnerWebId })
      : undefined;
    // No-pod key distribution: attach a key-event log sink so a membership change (notably a REMOVE →
    // rotation) fans the new versioned key AS a log key-event to the circle's REMAINING members over the
    // SAME peer channel content rides — sealed to them only, so the departed cannot open post-removal
    // content with no shared pod. The pod key resource is still written (defence-in-depth); the log is the
    // source for a no-pod circle. Lazy refs (rawCallSkill / _peerAgent are set at boot; the sink only fires
    // on a later membership change).
    /** This circle's roster, for the key fan's recipient match. */
    const keyFanRoster = async () => {
      if (typeof rawCallSkill !== 'function') return [];
      try {
        const r = await rawCallSkill('pinboard', 'listGroupMembers', { groupId: circleId });
        return Array.isArray(r?.members) ? r.members : [];
      } catch { return []; }
    };
    const keyEventLog = makeKeyEventLogSink({
      groupId: circleId,
      // RECEIVE/READ side (now wired): record this device's OWN emitted key-events into the local per-circle
      // log so its key chain advances (it can seal + open the new version with no pod). Inbound events from
      // other members land in the SAME store via the key lane's statement handler; a content read folds both.
      recordLocal: (event) => recordCircleKeyEvent(circleId, event),
      // THE SIGNED LANE (the recorded spine route): each key-event is appended to the device log as a
      // circle-signed, chained statement, and the STATEMENT is what fans — receivers verify signature,
      // chain and rotateKey authority at their key rail. Fail-closed: no signer → no fan.
      emitStatement: (gid, event) => _peerAgent?.keyEmit?.(gid ?? circleId, event) ?? null,
      statementSubtype: KEY_STATEMENT_BROADCAST,
      onFanFailed: noteKeyFanFailed,   // the fan runs on after the append; a failure is said
      // THE FAN — through the waist, like every other lane, so the statement leaves under this
      // member's per-circle address. A direct peer send is signed with the canonical identity and
      // is refused at every receiver inside a circle.
      fanStatement: (gid, statement, only) => rawCallSkill('pinboard', 'broadcastCircleKeyStatement', {
        groupId: gid ?? circleId, event: statement, msgId: `key:${statement?.body?.hash ?? statement?.body?.subject}`,
        ts: Date.now(), ...(only ? { only } : {}),
      }),
      sendPeer: (addr, payload, opts) => (typeof _peerAgent?.sendPeerMessage === 'function'
        ? _peerAgent.sendPeerMessage(addr, payload, opts)
        : Promise.resolve()),
      // Held (not lost) for an offline member, flushed on reconnect — the same channel content fans over.
      sendOptions: { hold: true, firstSendTimeoutMs: 0, retryDelays: [] },
      resolveRecipientAddrs: async (event) => recipientAddrsFromRoster(
        event, await keyFanRoster(), { deriveSealingKey: podSealingPublicKeyFromNetworkKey },
      ),
      // The same recipients as webids — the key the fan-out core's `only` set matches on.
      resolveRecipientWebids: async (event) => recipientWebidsFromRoster(
        event, await keyFanRoster(), { deriveSealingKey: podSealingPublicKeyFromNetworkKey },
      ),
    });
    // The device's per-circle sealing keypair (the address key's image) — one key family, see the producer.
    let sealingKeyPair = null;
    try { sealingKeyPair = _peerAgent?.circleSealingKeyPairFor?.(circleId) ?? null; } catch { sealingKeyPair = null; }
    // where the circle's pod data lives — one answer for every member (circleRootFor): a central-pod circle's own
    // address, never this member's own pod; with none recorded there is no producer, and the send degrades honestly
    let circleRootUri;
    if (routing) {
      const recorded = await recordedCirclePodUri({ callSkill: rawCallSkill, points: getConnectionPoints(), circleId });
      circleRootUri = circleRootFor({ pod: policy?.pod, recordedPodUri: recorded, ownCircleRoot: routing.circleRootUri(circleId) });
      if (!circleRootUri) { console.warn(`[circleApp] circle ${String(circleId).slice(0, 12)}… is a central-pod circle with no recorded pod address — not using any pod`); return null; }
    }
    const ownsRoot = !routing || ownsCircleRoot({ podRoot: routing.podRoot, circleRootUri });
    const producer = await createCirclePodProducer({
      circleId, storagePosture, vault: circleVault, generateKeypair: podGenerateKeypair, sealingKeyPair,
      sealingKeyPairNow: () => (_peerAgent?.circleSealingKeyPairFor?.(circleId) ?? null),   // after a re-key: the pair of the address this device presents now
      leftKeys: () => (_peerAgent?.sealingKeysLeftIn?.(circleId) ?? []),   // the addresses left here never get the key again
      makePodClient: routing ? routing.makePodClient : makeCirclePodClient,
      circleRootUri,
      // only the pod that holds the circle's root takes access rules from this device: on a central-pod circle a
      // member's own device would try the founder's pod and be refused
      sharing: ownsRoot ? sharing : undefined,
      ownsRoot,
      // only a device whose self may admit in the circle mints its first key (the key rail's own rule)
      mayEstablish: () => selfMayEstablishKey({ callSkill: rawCallSkill, circleId, selfRef: (_peerAgent?.circleSelf?.(circleId)?.webid ?? _peerAgent?.identity?.chat?.pubKey ?? null) }),
      keyLane: keyLaneOf({ circleId, store: circleKeyEventStore, rail: _peerAgent?.keyRail ?? null, mayChain: _peerAgent?.restoreMayChain ?? null, askFirst: _peerAgent?.askKeyLaneFirst ?? null }),
      keyEventLog,
    });
    circlePods.set(circleId, producer);
    return producer;
  } catch (err) {
    // a sealed circle asked for before this page's agent is up: no producer YET (never a stand-in key) — noted, and
    // built when the agent binds (producerKeyWait.drain below)
    if (err?.code === 'NO_SEALING_KEY_PAIR') {
      if (!_peerAgent) { producerKeyWait.note(circleId, policy); return null; }
      // the agent IS bound and still gives no key pair: a fault, said, not a wait nobody drains again
      processRefusalLog().note({ tag: 'key', lane: 'key', check: 'producer', reason: 'no-sealing-key-pair' });
    }
    // the roster or the circle's key history is not here yet (a restored phone): built when the hold answers
    if (err?.code === 'ESTABLISH_NOT_KNOWN') { producerKeyWait.note(circleId, policy); return null; }
    // a key or key copy that is there but cannot be read (the group-key copy): nothing was changed
    if (err?.code === 'key-unreadable') processRefusalLog().note({ tag: 'key', lane: 'key', check: 'producer', reason: `key-unreadable:${err.what ?? 'key'}` });
    if (typeof console !== 'undefined') console.warn('[circleApp] ensureCirclePod failed:', err?.message ?? err);
    return null;
  }
}
/** The sealed circles whose producer waits for this page's agent (their key pairs come with it). */
const producerKeyWait = createProducerKeyWait();
/** Stand up a circle's producer and seed its group-key roster — what opening the circle does, and what the bind re-drives. */
function ensureCirclePodSeeded(circleId, policy) {
  return ensureCirclePod(circleId, policy)
    .then((prod) => {
      if (!prod?.controlAgent) return prod;
      return seedCircleRoster({ callSkill: rawCallSkill, circleId, router: circleControlAgentRouter, deriveSealingKey: podSealingPublicKeyFromNetworkKey })
        // the producer has started and its roster is seeded: one audience round (the key owner's device only), through
        // the router's one-round-per-circle runner, never beside a round a landing started
        .then(() => circleControlAgentRouter.audienceRound(circleId))
        .then(() => prod);
    });
}

/* ─── Connectivity Phase 3 — LIVE shared-pod key custody (MEMBER-SIDE) ─────────────────────────────
 * The custody-resolution + seal-or-refuse write/read/ref logic moved to the SHARED, platform-neutral
 * `src/v2/circlePodCustody.js` (a shell must carry no such logic — invariants 1+2 — and the store path
 * needs to reach it for cache-mode mirroring). This shell supplies the web-woven `ensureCirclePod` +
 * the policy / seal-strategy resolvers; the module resolves {backend, sealed, strategy} per circle and
 * the ONE agent seals→writes / range-queries→opens each circle's shared pod at call time (invariant #6).
 */
const {
  resolveCirclePodCustody, circleSendDataMove, circlePodWrite, circlePodReadSince, circleResolveRef,
} = createCirclePodCustody({
  ensureCirclePod,
  policyFor:        _circlePolicy,
  sealStrategyFor:  getCircleSealStrategy,
});
// per-contact DM thread state: contactId → { name, peerAddr, messages:[{origin,text,buttons?,pending?}] }.
const contactThreads = new Map();
// The matches I skipped under my own asks — this device only (localStorage), never the circle.
const askMatchSkips = createAskMatchSkips(localStorageAskMatchSkipsIo());
// What I said "not for me" to under a match (posts, labels): this device only, sealed, read by the matcher.
const matchDeclines = createMatchDeclines(localStorageMatchDeclinesIo());
let _activeContactThread = null; // { contactId, rerender } — set while a DM thread is on screen
let circlePendingFollowUp = null;// a single-field needsForm awaiting the user's next message (conversational elicitation)
let circlePendingFormFollowUp = null; // a 2+-field needsForm → inline multi-field form (mobile parity); cleared on submit
// The bot asked a free-text QUESTION (an llm-reply containing '?') — route the user's NEXT line back to it
// (no '@assistant' needed) with the prior exchange threaded as conversation, so a bare answer resolves.
let circleAwaitingBotReply = null;   // {question, query} | null
function noteCircleBotTurn(r, query) {
  const reply = r && r.via === 'llm-reply' && typeof r.reply === 'string' ? r.reply.trim() : '';
  circleAwaitingBotReply = reply && /\?/.test(reply) ? { question: reply, query: String(query || '') } : null;
}
let _stopOpenDecisions = null;    // the open circle's read of its open decisions stops following the log when another opens
let _circleRender = null;         // { circleId, botBubble(text, opts?) — opts.buttons/scope/embeds ride payload, fanOut(msgId,text,ts) } — set by showCircle
let _clarifyScope = null;        // scope of the last clarify ask(), so a candidate button taps pick() on it
let _lastCircleListing = null;    // { appOrigin, items } from the most-recent list reply, for bulk "/done all"
const _fileShareInbox = new Map();   // fileId → {name,mime,dataB64,size} of a received peer file, for [Download]
const _chatCatchUpPendingAllows = new Map();   // circleId → allow() of a pending chat-history offer awaiting the user's yes

// Turn an inline base64 file body (from a received file-share) into a real browser download. The sender's `mime` is
// not the blob's type: a blob URL is this page's origin, and a download needs no type, so it is always octet-stream.
function triggerBlobDownloadFromBase64(dataB64, name, _mime) {
  const bin = atob(dataB64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
  const a = document.createElement('a');
  a.href = url; a.download = name || 'file'; a.style.display = 'none';
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
// One bash-style command history for the circle composer, module-level so it survives showCircle re-renders
// (the classic shell keeps a single global history too). Web↔mobile parity via the shared helper.
const circleInputHistory = createInputHistory();

// (circleReplyText is now the shared `src/v2/circleReply.js` — verb-aware Added:/Completed: phrasing.)

// Build the bot once the agent is up (rawCallSkill bound). Stores into the module vars above.
// F-retrieve persistence: one app-level StorageBackend for the circle-bot RAG
// vector index. The retriever scopes it per-circle to
// private/state/search-index/circle-rag/<circleId>/ (never sharing/ — invariant
// #7). Same @onderling/pseudo-pod substrate the circle pods run on. Objective L:
// browser-PERSISTENT (IndexedDB) so embedded vectors survive a reload instead of
// re-embedding; falls back to in-memory under SSR / tests (no `indexedDB`).
const circleSearchVectorStore = sealedLocalBackend(pickWebBackend(storageName('circleRag')), { scope: storageName('circleRag') });

function buildCircleBot(agent) {
  // Merged catalogue (the LLM tool list + dispatch catalogue) — mirrors main.js.
  // The ONE catalogue list, in dispatch order (tasks before household, agents last — the reasons live
  // with the list): `src/v2/manifestSources.js`, which the mobile shell reads too.
  const baseSources = catalogueManifests({ householdManifest: agent.manifest }).map((manifest) => ({ manifest }));
  circleBaseSources = baseSources;   // expose to the module-level showSettings
  let rawCatalogue = mergeManifests(baseSources, { runtime: 'browser' });
  // S6.A — manifests keyed by appOrigin, for computing inline embed buttons on
  // bot replies (computeEmbedButtons looks ops up here by the op's appOrigin).
  const manifestsByOrigin = {};
  for (const s of baseSources) {
    const m = s.manifest; if (!m) continue;
    if (m.app)   manifestsByOrigin[m.app] = m;
    if (m.appId) manifestsByOrigin[m.appId] = m;
  }
  circleManifestsByOrigin = manifestsByOrigin;   // expose to the module-level list-screen panel
  const appRegistry = new AppRegistry();
  appRegistry.syncWithCatalogue(rawCatalogue.appOrigins);
  // Scope to the circle apps (Part D) — drops basis's account/transport INFRA ops (`/me` etc.) that
  // the circle bot can't actually run (they threw `circle.bot.failed` when dispatched, 2026-06-12) and
  // keeps them out of the slash-suggest dropdown. Default scope = the 5 circle apps (DEFAULT_CIRCLE_ORIGINS).
  // Extension-mapping origins (the mapping ids) are added to the allowed scope so their merged ops survive
  // scoping — DEFAULT_CIRCLE_ORIGINS alone would drop them. (V0: treat all accepted mappings as app-scoped;
  // per-circle scope is a later refinement.)
  let mappingOrigins = [];
  const mappingsStore = localStorageMappingsStore(sealedKeyValue(globalThis.localStorage, { name: 'the extension mappings', strict: true }), { prefix: storageName('mappingsWeb') });   // V0 web store, sealed at rest; swap for a pseudo-pod at 3.3c
  // S6.C deep — base scope = the 5 circle apps (+ accepted extension mappings); the
  // active circle's policy.apps narrows it further (intersection), so a circle can
  // compose only the apps it uses. null/empty policy.apps → all (no dead circles).
  const allowedApps = () => {
    const base = [...DEFAULT_CIRCLE_ORIGINS, ...mappingOrigins];
    if (Array.isArray(circleActiveApps) && circleActiveApps.length) {
      const want = new Set(circleActiveApps);
      const scoped = base.filter((a) => want.has(a));
      if (scoped.length) return scoped;
    }
    return mappingOrigins.length ? base : undefined;   // undefined → scopeCatalogueToApps uses DEFAULT_CIRCLE_ORIGINS
  };
  let catalogue = scopeCatalogueToApps(filterCatalogue(rawCatalogue, appRegistry), allowedApps());
  circleCatalogue = catalogue;        // expose to showCircle's composer (slash-suggest)
  mountBasisOpsOnAgent(_peerAgent);   // `/help` prints from the catalogue the table was built with
  const rescopeCatalogue = () => { catalogue = scopeCatalogueToApps(filterCatalogue(rawCatalogue, appRegistry), allowedApps()); circleCatalogue = catalogue; mountBasisOpsOnAgent(_peerAgent); };
  circleRescopeCatalogue = rescopeCatalogue;   // S6.C — showCircle calls this on circle-open to apply policy.apps
  appRegistry.subscribe(rescopeCatalogue);
  // Extension mappings (feedback-extension P2c) — scanned from the V0 localStorage store, verified against the
  // base catalogue (sandbox-by-construction: a mapping referencing an unknown opId is refused), then merged in +
  // re-scoped. Best-effort: extensions never block boot. Callable so an install can refresh the catalogue. Swap the
  // store for a real pseudo-pod when the web pod layer (3.3c) lands — `loadMappings` is store-agnostic.
  async function loadAndMergeMappings() {
    try {
      const { mappings } = await loadMappings({ pseudoPod: mappingsStore, deviceId: WEB_MAPPINGS_DEVICE });
      const { accepted } = verifyMappings(mappings, rawCatalogue);
      const { sources } = mappingsToSources(accepted);
      if (!sources.length) return;
      mappingOrigins = sources.map((s) => s.manifest.app);
      rawCatalogue = mergeManifests([...baseSources, ...sources], { runtime: 'browser' });
      appRegistry.syncWithCatalogue(rawCatalogue.appOrigins);
      rescopeCatalogue();
    } catch { /* extensions are best-effort — a bad store/mapping must not break the circle */ }
  }
  loadAndMergeMappings();

  // Install entry (P2c-3) — open a link/paste → plain consent card → on Add writeMapping + refresh the catalogue.
  // Accepts a Mapping object, a JSON string, or a base64-encoded JSON string (a `?install=` link).
  async function installExtensionFromLink(input) {
    let mapping = input;
    if (typeof input === 'string') {
      const s = input.trim();
      try { mapping = JSON.parse(s.startsWith('{') ? s : atob(s)); } catch { return; }
    }
    if (!mapping || typeof mapping !== 'object') return;
    const result = buildConsentModel(mapping, rawCatalogue);
    showConsentCard(result, {
      onAdd: async () => {
        const r = await installMapping({ store: mappingsStore, deviceId: WEB_MAPPINGS_DEVICE, mapping, catalogue: rawCatalogue });
        if (r.ok) await loadAndMergeMappings();
      },
    });
  }
  if (typeof window !== 'undefined') {
    window.onderlingInstallExtension = installExtensionFromLink;   // manual / programmatic install
    try {
      const enc = new URLSearchParams(window.location.search).get('install');
      if (enc) installExtensionFromLink(enc);                   // ?install=<base64 mapping JSON>
    } catch { /* no install param */ }
  }

  // (feedback-extension) — contact/bot exposed skills, LIVE. A bot discovered
  // via `agent.discoverA2A` lands in `agent.peers` with its skills already as
  // SkillCards; the registry subscribes to that PeerGraph and, per bot, synthesises
  // a contact-thread catalogue + a router that hands a dispatch to the bot over A2A
  // (`sendA2ATask` → await the Task's result). It is kept SEPARATE from the circle
  // catalogue (contact ops are contact-thread-scoped, not app-scoped), so it never
  // pollutes the circle bot's command pool. The contact-thread VIEW that renders a
  // bot's commands in its own DM thread is; this wiring makes the bridge live
  // + drivable now (`window.onderlingContactSkills` for the view + e2e).
  const sendContactTask = async (peerUrl, skillId, args) => {
    const task = sendA2ATask(agent, peerUrl, skillId, args);
    const { parts } = await task.done();
    return { parts };
  };
  // basis's secure-agent doesn't maintain a core PeerGraph (peers are
  // tracked in pinboard membership, not core discovery), so the contacts registry
  // is APP-OWNED: one PeerGraph the roster + the skill registry read, populated
  // as bots/peers are discovered (discoverA2A) or added. The agent stays the
  // transport (sendPeerMessage). (Ideally the secure-agent owns this so gossip/
  // discovery feed it directly — a follow-up; app-owned is correct + sufficient
  // here since basis drives population explicitly.)
  // Persist the roster to localStorage so v2 Contacten survives a reload
  // (it was in-memory and vanished on refresh). PeerGraph reads through the
  // backend, so a fresh graph over the same store rehydrates automatically.
  // sealed at rest (the contacts' peer graph); built here, after the agent, so the content key exists
  circlePeerGraph = new PeerGraph({ storageBackend: createLocalStoragePeerBackend({ storage: sealedKeyValue(globalThis.localStorage, { name: 'the peer graph', strict: true }) }) });
  // the router reads this graph through the agent (`peerGraph` handed at its construction, a getter: built here, later)
  circleCoreAgent = agent.sa?.agent ?? null;   // the core chat agent — discoverA2A's hello/native-upgrade target
  if (typeof window !== 'undefined') {
    window.onderlingCirclePods = circlePods;   // S4 debug / e2e seam
    window.onderlingSealingKit = { generateKeypair: podGenerateKeypair, createSealedPodClient, scopePinboardCallSkill };
  }
  circleContactSkills = createContactSkillRegistry({ peerGraph: circlePeerGraph, sendTask: sendContactTask });
  circleContactSkills.start().catch(() => { /* discovery is best-effort — never blocks the circle */ });
  if (typeof window !== 'undefined') window.onderlingContactSkills = circleContactSkills;

  // the conversational channel (the client end of the bot peer link). The
  // channel sends over agent.sendPeerMessage, which routes through core
  // RoutingStrategy (mdns > rendezvous > relay > nkn), so a DM turn reaches the
  // bot over whichever transport is live. Inbound replies are routed by
  // `channel.replyHandler` registered in the peer router (below).
  // A received file's BYTES go to IndexedDB under the file id (2026-09-03), never into the DM
  // thread's snapshot item. A snapshot store holds one serialised value; a photo inside it is what
  // takes the whole thread down on a device with a per-row read ceiling.
  const circleAttachmentBlobs = sealedBlobStore(createAttachmentBlobStore());   // sealed at rest, like the thread
  // THE PAIR ROSTER (L105): the roster a contact lacks, made automatically on the first exchange from the circle
  // mechanics — the invite rides the turn, the join is the shared path, the founder is the webid that sorts first.
  circlePairRoster = createPairRoster({
    // who I am to a contact: its persona's webid when it is filed under one
    selfWebidOf: (personaId) => agent.personaWebid?.(personaId) ?? null,
    // a pair circle founded through the point: its invite waits for the creation to land here (as every shell composes it)
    createLanded: (cid) => agent.circleCreateLanded?.(cid) ?? true,
    // every self of this person (each persona's key): another of my selves on a pair roster is me, not a third
    ownAddresses: () => agent.ownAddresses?.() ?? [],
    selfWebid: agent.identity?.chat?.pubKey ?? agent.pubKey ?? agent.identity?.pubKey,
    callSkill: (app, op, args) => rawCallSkill ? rawCallSkill(app, op, args) : agent.callSkill(app, op, args),
    sendPeerRedeem: lateRedeemSender(() => circleSendPeerRedeem),
    circleAddressFor: (cid) => agent.circleAddressFor?.(cid) ?? null,
    signCircleLink: (cid, gid, addr) => agent.signCircleLink?.(cid, gid, addr) ?? null,
    onJoined: circleOnJoined,
    announceOwn: (cid) => announceOwnCircleAddress({ agent, circleId: cid }),
    identityOf: (addr) => agent.identityOfAddress?.(addr) ?? addr,
    myHandle: async () => { try { return (await agent.callSkill('pinboard', 'whoAmI', {}))?.handle ?? null; } catch { return null; } },
    relayUrl: () => connectedRelayUrls()?.[0] ?? null,
    activeEndpointUrl: () => connectedRelayUrls(),
    // the lens: the founder says on the new pair circle what this contact's persona discloses (same road as Mij's share)
    shareRelease: (cid, personaId) => shareCircleRelease(cid, personaId),
  });
  circleContactChannel = createContactThreadChannel({
    // a receipt only to someone the person kept (a non-hidden contact, or a contact's other device)
    isKept: (id, to) => agent.isKeptContact?.(id, to) ?? false,
    // a contact filed under a persona talks to THAT persona — sent as it, nothing of the default along
    selfFor: (peerAddr) => agent.contactSelf?.(peerAddr) ?? null,
    blobStore: circleAttachmentBlobs,
    pair: circlePairRoster,
    // whoever writes to me becomes a row in Contacten — a turn the box took and carried here included
    notePeer: (addr) => circlePeerGraph?.upsert?.({ pubKey: addr, lastSeen: Date.now() })?.catch?.(() => {}),
    // a carried turn lands in the thread THIS device keys by identity, whatever address the sibling keyed it by
    identityOf: (addr) => agent.identityOfAddress?.(addr) ?? addr,
    // a hidden contact who writes again comes back (Frits 2026-09-19): the book says who is hidden; a landed turn
    // from one of them — direct, or carried by my own device — unhides the row and marks the thread
    isHidden: contactIsHidden,
    onReturned: contactReturned,
    // the first message to a contact carries MY card, and a card that arrives (naming its sender) goes into the book —
    // so whoever writes to me is a NAMED row, on every device (the book carry), not a key (2026-09-21)
    myCard: async (personaId = null) => { try { return (await rawCallSkill('pinboard', 'getContactShareQr', personaId ? { persona: personaId } : {}))?.payload ?? null; } catch { return null; } },
    onCard: contactCardArrived,
    // the route (a contact with a pair roster) rides as send options — the circle id makes the send leave as
    // this device's per-circle address there, which is the only key the pair roster admits
    sendToPeer: (addr, payload, opts) =>
      (typeof agent.sendPeerMessage === 'function'
        ? (opts ? agent.sendPeerMessage(addr, payload, opts) : agent.sendPeerMessage(addr, payload))
        : Promise.reject(new Error('agent.sendPeerMessage unavailable'))),
    // Phase 2 (C3): route through the shared persisted `deliver` — a contact DM
    // is now DURABLE (persisted + rehydratable), the G18 fix. Thunked so the
    // async-built store doesn't block channel construction; null → ephemeral.
    itemStore:  () => getContactDmStore(),
    // Direct messages sealed to the PERSON's current key (2026-09-16); absent a known key the turn goes as before.
    sealFor: agent.contactSeal?.sealFor ?? null,
    openFor: agent.contactSeal?.openFor ?? null,
    // a turn to a bot my identity is linked to (`/koppel`) carries this device's statement over it
    authFor: agent.linkedTurnAuth ?? null,
    // a first message from someone the person did not choose is a request, decided before anything is kept
    messageRequests: agent.messageRequests ?? null,
    // a question about what the person offers, or an answer to one they asked: judged behind that door, and the way out
    offeringAsks: agent.offeringAsks ?? null,
    // what THIS device keeps of contact turns and of a file's bytes (Mij / My data → sync selection)
    selection: makeSyncSelection({ getParamValue: (k) => agent.getParamValue?.(k) }),
    localActor: LOCAL_ACTOR,
    // A DM is addressed to a PERSON but arrives at ONE device: pass every turn, sent or received, to
    // this person's other devices so the thread reads the same on all of them.
    fanToOwnDevices: agent.contactTurnFan,
  });
  if (typeof window !== 'undefined') {
    window.onderlingContactChannel = circleContactChannel;
    // accept a message request: the shared act (the held card into the book, the held turns onto the thread); the
    // Contacten requests section calls the same function
    window.onderlingAcceptRequest = (from, opts = {}) => acceptMessageRequest({ callSkill: rawCallSkill, channel: circleContactChannel, from, ...opts })
      .then((r) => { if (r?.accepted && r.turns > 0) noteNewContactTurn(from, 'bot'); return r; });   // the held turns are new: the tab and the row say so
    window.onderlingPeers = circlePeerGraph;   // debug / e2e seam (roster + journey-A tests seed/inspect peers)
    // e2e seam: what this device resolves an address to, and which addresses it counts as its own — the two reads
    // that decide whether a peer-graph record is a row in Contacten (a walk's red names the filter, not a guess).
    window.onderlingIdentityOf = (addr) => _peerAgent?.identityOfAddress?.(addr) ?? null;
    window.onderlingOwnAddresses = () => _peerAgent?.ownAddresses?.() ?? [];
    // e2e seam: the secure agent's peer surface, so a walk can record what this device SENDS and as which identity.
    window.onderlingSecureAgent = agent.sa ?? null;
    window.onderlingAddBot = addBotFromInput;  // manual / programmatic add
    try {
      const params = new URLSearchParams(_bootSearch);
      const addbot = params.get('addbot');
      if (addbot) addBotFromInput(addbot);  // ?addbot=<https url | peer address>
      // ?relay=<wss> applies the relay transport; ?join=<onderling-invite:// | full deep-link> auto-runs the
      // circle-join flow — one QR scan on a phone configures the relay AND joins. Relay first so the join
      // can reach the admin; wait for the peer agent to come up before sending the redeem.
      const relayParam = params.get('relay');
      const joinParam  = params.get('join');
      if (relayParam || joinParam) {
        (async () => {
          if (relayParam) {
            // Rule 1 — joining populates the connection-point list. This is the real-world path: one
            // scan configures the endpoint AND joins, so the point arrives with the circle rather than
            // being something anyone had to configure.
            //
            // BESIDE, not INSTEAD (2026-09-08). This used to call `applyRelayUrl`, which rewrites the
            // device's own relay setting — so scanning a friend's invite silently moved you off your own
            // relay and marked theirs as the one in use. The in-app join had already stopped doing that;
            // the scanned link is the same join and now behaves the same way. `dialRelayUrl` adds it
            // alongside when you already have a relay, and adopts it only when you have none.
            //
            // NOTE the honest limit: the endpoint rides the DEEP LINK (`?relay=`), not the invite object
            // itself, so a bare `onderling-invite://` pasted by hand brings no point. Recorded in
            // plans/PLAN-nearby.md — making the invite carry it is a change to the invite payload.
            try { getConnectionPoints().addManually(relayParam); }
            catch { /* the list is a convenience; never block a join on it */ }
            for (let i = 0; i < 40 && !_peerAgent; i++) await new Promise((r) => setTimeout(r, 500));
            // the relay's tester code, when the link brought one: kept for that relay before it is dialled
            await keepRelayCode(rawCallSkill, linkRelayCode(_bootSearch + _bootHash));
            try { await dialRelayUrl(relayParam); } catch { /* relay best-effort */ }
          }
          if (joinParam) {
            let inv = joinParam; try { inv = decodeURIComponent(joinParam); } catch { /* keep raw */ }
            for (let i = 0; i < 40 && !_peerAgent; i++) await new Promise((r) => setTimeout(r, 500));
            showJoinCircle(inv);
          }
        })();
      }
    } catch { /* no boot param */ }
  }

  // Deployment env config = the FALLBACK when the member hasn't set their own endpoint in settings.
  // The embed route defaults to the LLM base (the enclave hosts both /v1/chat/completions +
  // /v1/embeddings) so semantic RAG rides the SAME trust boundary by default; null → semantic inert.
  const ENV_LLM = {
    mode: CIRCLE_LLM_BASEURL ? 'local' : 'off',
    llmBaseUrl: CIRCLE_LLM_BASEURL, llmModel: CIRCLE_LLM_MODEL, llmApiKey: CIRCLE_LLM_APIKEY,
    embedBaseUrl: CIRCLE_EMBED_BASEURL, embedModel: CIRCLE_EMBED_MODEL, embedApiKey: CIRCLE_EMBED_APIKEY,
    timeoutMs: CIRCLE_LLM_TIMEOUT_MS,
  };
  // LIVE provider objects the bot holds by reference — applyUserLlmRuntime mutates them in place so a
  // settings change takes effect without a reload. Seeded from env; the member's saved config overrides.
  const llmProviders = {};
  const embedProviders = {};
  applyUserLlmRuntime({ userCfg: { preset: 'off' }, env: ENV_LLM, llmProviders, embedProviders });
  let userDefault = { mode: ENV_LLM.mode };
  // A browser spec's stand-in model (development builds only, never a released one): the circle bot answers from the
  // spec's script through the real route — prompt, tools, reading the answer. It wins over any saved model setting,
  // and it is set the way a person sets their own local model (preset and endpoint), so the own "+" asks it too
  const testModel = import.meta.env?.DEV ? readTestModel(globalThis) : null;
  const useTestModel = () => {
    if (!testModel) return;
    Object.assign(llmProviders, testModelProviders(testModel));
    userDefault = testModelSetting(testModel);
  };
  useTestModel();
  // Task #13 / #37 — whether the route actually in effect is the confidential preset (Privatemode/TEE).
  // Drives the HONEST help wording: a plain route must NOT be called "de vertrouwelijke assistent".
  let userLlmConfidential = !!ENV_LLM.confidential;
  const userLlmStore = createUserLlmDefaultStore(localStorageUserLlmIo());
  // Exposed to the settings panel (showMyData): rebuild the live providers from the member's config.
  circleApplyUserLlm = (cfg) => {
    const r = applyUserLlmRuntime({ userCfg: cfg, env: ENV_LLM, llmProviders, embedProviders });
    if (r.ok) { userDefault = { ...cfg, mode: r.mode }; userLlmConfidential = !!r.confidential; }
    useTestModel();
    // 52.25 — the embed providers just changed → re-wire folio /zoek's embedder.
    try { circleSyncFolioNoteEmbedder?.(); } catch { /* /zoek stays lexical */ }
    return r;
  };
  // Apply the member's saved endpoint config at boot (falls back to env when unset).
  userLlmStore.get().then((v) => { circleApplyUserLlm(v); }).catch(() => {});
  // Per-turn embedder resolution for the circle RAG retriever: rides the circle's
  // embed policy (embedTool ?? llmTool), reusing the SAME resolution folio /zoek
  // uses (`resolveCircleEmbedder` over the live `embedProviders`). Returns the
  // resolved `EmbeddingClient` OBJECT (the PodSearch-backed retriever normalises
  // it — `{model}` → `{id}`), or `null` when off/unconfigured → the hybrid index
  // degrades to LEXICAL-only with NO embed call (invariant #7 + llmTool gate).
  // eslint-disable-next-line no-func-assign -- published to module scope; see the declaration
  const resolveCircleRagEmbedder = async () => {
    // the route the embedder sends to: on one somebody outside can read, search is by words (the shared rule decides)
    try { return resolveCircleEmbedder({ circlePolicy: await policyFor(), userDefault, providers: embedProviders, route: circleRoutesOf(userDefault, { env: ENV_LLM }).embed }) || null; }
    catch { return null; }
  };
  circleResolveRagEmbedder = resolveCircleRagEmbedder;   // reachable from the agent boot (see declaration)
  circleOwnModel = () => ownModelClient({ userCfg: userDefault, providers: llmProviders });
  circleOwnRoute = () => ownRouteOf(userDefault);
  const policyIo = localStoragePolicyIo(sealedKeyValue(globalThis.localStorage, { name: 'the circle policy' }));
  // the circle's llmTool and the app scope of the bot's tool list, decided by the shared circleBotPolicy (as on the phone)
  async function policyFor() {
    const cid = getActiveCircle();
    if (!cid) return circleBotPolicy(null, CIRCLE_LLM);
    let raw = null;
    try { raw = await policyIo.load(cid); } catch { /* defaults */ }
    return circleBotPolicy(raw, CIRCLE_LLM);
  }

  // Live, app-qualified label→candidate lookup (no preloaded base here — the circle stream isn't an item
  // list; the live fetch + the op's appOrigin do the work, scoped to the active circle).
  const lookup = makeCircleLookup({ getBase: () => [], appCallSkill: rawCallSkill, scopeId: () => getActiveCircle() });

  // Run a fully-resolved {opId,args} against the catalogue, scoped to the active circle, then post a reply.
  /**
   * The locale key to SAY when an op will not run here. Both refusal sites use it, because they are the
   * same fact reached two ways — `resolveDispatch` throws for some and returns a non-ready route for
   * others, and a person does not care which. Falls back to the honest shrug when the circle cannot say.
   */
  async function refusalKeyFor(opId) {
    try {
      const cid = getActiveCircle();
      if (cid) return (await circleOpAvailability(cid)).keyFor(opId) ?? 'circle.bot.unknown';
    } catch { /* fall through */ }
    return 'circle.bot.unknown';
  }

  // `turn`: the turn's (or a tap's) context; only its door goes down to the waist (`doorOnly`)
  async function dispatchReady({ opId, args, appOrigin }, turn) {
    let route;
    try { route = resolveDispatch({ kind: 'slash', opId, args: args || {}, appOrigin, command: '(bot)', body: '' }, catalogue); }
    catch {
      // WHY it could not be dispatched, when the circle can say. `resolveDispatch` throws for an op the
      // catalogue cannot resolve, and this used to answer "I couldn't turn that into an action" for all
      // of them — the app blaming the person for its own configuration. `opAvailability` distinguishes
      // "that isn't switched on in this circle" from "I don't know that word", which are different
      // things to be told and the first is not the person's fault.
      _circleRender?.botBubble(t(await refusalKeyFor(opId)));
      return;
    }
    if (route.kind === 'needsForm') {
      // Conversational elicitation (chat-native, parity with mobile): a single missing field → ask for
      // it in the circle and capture the user's NEXT message (onSend's pending-follow-up branch).
      const pending = beginFollowUp({ dispatch: route, t });
      if (pending) { circlePendingFollowUp = pending; _circleRender?.botBubble(pending.promptText); return; }
      // 2+ missing fields → render an inline multi-field form (mobile's MultiFieldFormBubble parity), on
      // the shared followUp.js. The host owns the pending state; renderCircleView draws the form and
      // onFormSubmit completes the dispatch. rerender() so the form appears immediately.
      const form = beginFormFollowUp({ dispatch: route, t });
      if (form) { circlePendingFormFollowUp = form; _circleRender?.rerender(); return; }
      // Neither single nor multi (e.g. no missing param names) → the simple "needs more info" bubble.
      _circleRender?.botBubble(t('circle.bot.needsInfo'));
      return;
    }
    // confirm gate — an op declaring surfaces.ui.confirm (warn/danger) NEVER executes without an
    // explicit accept. Sits at the dispatch waist, so the row-button path and the chat/slash path are
    // gated uniformly (shared runConfirmGate; the dialog is only the web presenter). Cancel = quiet notice.
    if (route.kind === 'needsConfirm') {
      // Capture the executed op's reply so a caller (e.g. the entrust picker) can
      // surface success/failure — while the confirm gate still runs. `undefined`
      // means the user CANCELLED (or a broken presenter) → the op never ran.
      let gateReply;
      await runConfirmGate({
        route, catalogue, t,
        present: openCircleConfirmDialog,
        onCancelNotice: () => _circleRender?.botBubble(t('circle.confirm.cancelled')),
        execute: async (ready) => { gateReply = await executeResolved(ready); },
      });
      return gateReply;
    }
    if (route.kind !== 'ready') {
      // SAY WHY. `resolveDispatch` does not throw for an op the circle cannot dispatch — it returns a
      // route that is simply not `ready`, and this line answered every one of them with "I couldn't
      // turn that into an action". That is the app blaming the person for its own configuration, and it
      // is what a tap on the attach menu produced. `opAvailability` distinguishes "that app is not
      // switched on in this circle" from "I do not know that word": different facts, different
      // sentences, and only the second is about anything the person did.
      _circleRender?.botBubble(t(await refusalKeyFor(opId)));
      return;
    }
    return await executeResolved(route);

    // The execute tail every accepted route runs (direct 'ready' or confirmed 'needsConfirm' → 'ready').
    async function executeResolved(route) {
      // DEFAULT-DENY capability gate. Every user-initiated dispatch (slash/LLM/gate/
      // button/follow-up) converges here; internal plumbing calls rawCallSkill directly and is untouched.
      // This closes the leak where the SCREEN button was app-gated (isOpAppEnabledForActiveCircle) but the
      // dispatch itself was not — an op could still run when invoked directly.
      const denyCode = await circleCapabilityDeny(route.appOrigin, route.opId, route.args);
      if (denyCode) {
        _circleRender?.botBubble(t(gateRefusalKey(denyCode)));
        return;
      }
      let reply;
      try { reply = await runDispatch(scopeReadyDispatch(route, getActiveCircle()), rawCallSkill, doorOnly(turn)); }
      catch (e) { _circleRender?.botBubble(t('circle.bot.failed', { msg: e?.message ?? String(e) })); return; }
      // The op's verb drives Added:/Completed: phrasing (a bare "✓ X" was identical for add + complete).
      const entry = catalogue?.opsById?.get(route.opId);
      const verb = entry?.op?.verb;
      // S6.A — manifest-driven inline buttons for the item(s) this reply carries
      // (Claim / Mark complete / RSVP …), gated by appliesTo. Ride payload.buttons.
      // B · (4c) — grey/hide inline affordances per the member's effective capability + consequence.
      let capMatrix = [];
      try {
        const cid = getActiveCircle();
        if (cid) {
          const pol = (await policyStore.get(cid)) ?? {};
          const ovr = (await overrideStore.get(cid)) ?? {};
          capMatrix = buildCapabilityMatrix(baseSources, {
            enabledApps: Array.isArray(pol.apps) && pol.apps.length ? pol.apps : null,
            template: pol.capabilities || {}, optOuts: ovr.capabilityOptOuts || [],
          });
        }
      } catch { /* best-effort — no greying on error */ }
      // The one fold (`opAvailability`): composed app · feature · capability — the answer the attach menu asks too.
      let availability = null;
      try { const cid = getActiveCircle(); if (cid) availability = await circleOpAvailability(cid); } catch { availability = null; }
      const inlineButtons = embedButtonsForReply({ reply, appOrigin: entry?.appOrigin, manifestsByOrigin, capabilityMatrix: capMatrix, availability });
      // S6.B — if the dispatched op declares a screen surface (surfaces.ui.screen),
      // prepend an "Open …" button that opens a panel instead of dispatching.
      const screen = entry?.op?.surfaces?.ui?.screen;
      const screenButton = screen
        ? [{ id: `screen:${screen}`, screen, label: t(`circle.screen.open.${screen}`, { defaultValue: t('circle.screen.open_generic') }) }]
        : [];
      // S6.C (per-circle) — gate the dedicated SCREEN surface by the circle's
      // policy.features (the existing tab gate, now also covering the chat "open a
      // screen" affordance): a circle with tasks/calendar OFF offers no task/agenda
      // panel. Inline action buttons stay — they're a contextual response to an op
      // the user explicitly invoked. Core apps (pinboard/household) are ungated.
      const appEnabled = await isOpAppEnabledForActiveCircle(entry?.appOrigin);
      const gatedScreen = appEnabled ? screenButton : [];
      // S6.C (per-user) — the user's preference picks the projection (inline / screen / minimal).
      const buttons = selectSurfaceButtons({ inlineButtons, screenButton: gatedScreen, pref: circleSurfacePref.get() });
      // Scope: a mutating op's reply reaches the whole circle (the action is shared); a
      // read/info reply or an error is private to you. (messageScope.js)
      const scope = scopeForReply({ verb, error: !!reply?.error });
      // embeds[] — the bot reply REFERENCES the item it just acted on (the created
      // task / event), so the bubble shows a "See also" chip linking to it. Title
      // is taken from the reply → no resolution needed.
      const embeds = embedsFromReply(reply, { appOrigin: entry?.appOrigin });
      _circleRender?.botBubble(circleReplyText(reply, { verb, t }), { buttons, scope, embeds, said: circleReplySaid(reply) });
      // Remember the most-recent listing so a bulk "/done all" can fan out over it (classic thread.lastListing).
      if (Array.isArray(reply?.payload?.items)) _lastCircleListing = { appOrigin: entry?.appOrigin, items: reply.payload.items };
      // Classic parity: after a /find reply, enrich with in-circle skill matches + an optional hop
      // prompt. Best-effort — never let it break the dispatch.
      try { await appendFindExtras(reply); } catch { /* enrichment is non-essential */ }
      // Return the op's reply so a caller that dispatched through the waist (e.g.
      // the entrust picker) can surface success/failure. The result is ALSO
      // already surfaced as a circle bubble above — this is an additive channel.
      return reply;
    }
  }

  // After /find returns, append the in-circle SKILL MATCHES for the query (the shared buildFindExtras).
  async function appendFindExtras(reply) {
    const { offeringMatches } = await buildFindExtras({
      query: reply?.payload?.query, circleId: getActiveCircle(), callSkill: resolveSkill,
    });
    if (offeringMatches.length) {
      const lines = offeringMatches.map((m) => `• ${m.label} — ${m.skill}`).join('\n');
      _circleRender?.botBubble(`${t('circle.offeringMatches.title')}\n${lines}`);
    }
  }

  // run a bulk route ("/done all") over the most-recent listing's items; item-changed events fan out
  // cross-thread via the event log. Ported from classic handleBulkRoute.
  async function handleBulkRoute(route) {
    const itemIds = (_lastCircleListing?.items ?? []).map((it) => it.id).filter(Boolean);
    if (!itemIds.length) { _circleRender?.botBubble(t('circle.bulk.noList')); return; }
    try {
      const { message } = await executeBulkDispatch({
        bulk: route, itemIds, callSkill: rawCallSkill,
        emitEvent: (e) => { try { publishEventToLog(e); } catch { /* swallow */ } },
        opLabel: route.opId,
      });
      _circleRender?.botBubble(message);
    } catch (e) { _circleRender?.botBubble(t('circle.bot.failed', { msg: e?.message ?? String(e) })); }
  }
  circleDispatchReady = dispatchReady;   // expose so onSend can run a completed follow-up

  // S6.C (per-circle) — is the op's app turned on for the active circle? Reads the
  // circle's policy.features (the same store the settings + tab gate use).
  async function isOpAppEnabledForActiveCircle(appOrigin) {
    let policy = {};
    try { policy = (await policyStore.get(getActiveCircle())) ?? {}; } catch { /* default policy */ }
    return isAppSurfaceEnabled(appOrigin, policy, isFeatureEnabled);
  }

  // B · the default-deny capability decision for a user-initiated dispatch. Returns a deny code
  // ('app-disabled' | 'capability-denied') or null (allow). App enablement comes from the SAME source
  // the UI uses (isOpAppEnabledForActiveCircle → policy.features); the effective (verb × noun) set is
  // admin-template (policy.capabilities) ∩ member opt-outs (override.capabilityOptOuts).
  async function circleCapabilityDeny(appOrigin, opId, args) {
    const circleId = getActiveCircle();
    if (circleId == null) return null;                          // outside a circle → no per-circle gate
    const origin = appOrigin || catalogue?.opsById?.get(opId)?.appOrigin;
    if (!origin) return null;                                   // unattributable → don't block here
    const op = catalogue?.opsById?.get(opId)?.op;
    const enabled = await isOpAppEnabledForActiveCircle(origin);
    let policy = {}; let override = {};
    try { policy = (await policyStore.get(circleId)) ?? {}; } catch { /* default */ }
    try { override = (await overrideStore.get(circleId)) ?? {}; } catch { /* default */ }
    const eff = effectiveCapabilities(baseSources, {
      apps:         enabled ? [origin] : [],
      capabilities: policy.capabilities,          // the admin freedom template
      optOuts:      override.capabilityOptOuts,   // this member's declined caps
    });
    const r = checkCapability({ op, appOrigin: origin, args }, eff);
    return r.allow ? null : r.code;
  }

  // A tapped bubble button: S6.B screen button (has `screen`) → open the panel;
  // S6.A inline button (has `opId`) → dispatch its op against the item (resolve the
  // gate's `arg` / a picker param / else `id`).
  circleEmbedButtonTap = ({ opId, itemId, screen, action, app }) => {
    // General in-chat bot menus: a button may carry an `action` callback for a NON-circle bot, routed by source.
    if (action) {
      // Objective D — an ambiguous-slash choice: re-issue the chosen app-qualified command (with the
      // original body preserved) through the normal bot dispatch, which now parses to a unique app.
      if (action.startsWith('slash:')) { circleBot?.handle?.(action.slice('slash:'.length), {}); return; }
      // "send once" under an answer that lacked the circle's words → the same question again, with them.
      const once = sendOnceLine(action);
      if (once != null) {
        Promise.resolve(circleBot?.sendOnce?.(once, { id: getActiveCircle() })).then((r) => { if (r) noteCircleBotTurn(r, once); }).catch(() => {});
        return;
      }
      // a disambiguation candidate → re-run the pending command with the chosen target bound.
      if (action.startsWith('clarify:')) { circleClarify?.pick?.(action.slice('clarify:'.length), _clarifyScope || {}); return; }
      // download a received peer file (bytes stashed when the file-share arrived).
      if (action.startsWith('file-dl:')) { const f = _fileShareInbox.get(action.slice('file-dl:'.length)); if (f) triggerBlobDownloadFromBase64(f.dataB64, f.name, f.mime); return; }
      // the chat catch-up's consent: the user said yes to a large history download (the offer bubble).
      if (action === 'chat-catchup-allow') {
        const cid = _circleRender?.circleId;
        const allow = cid ? _chatCatchUpPendingAllows.get(cid) : null;
        if (allow) { _chatCatchUpPendingAllows.delete(cid); Promise.resolve(allow()).catch(() => {}); }
        return;
      }
      return;
    }
    if (screen) { openCircleScreenPanel(screen); return; }
    if (!opId) return;
    // A DEVICE op (the item's "share here") goes through the composer runner, which dispatches on the
    // waist and puts the resulting card in the conversation. Routing it through the bot's dispatch
    // would resolve against a catalogue that has never carried basis.
    const deviceOp = basisManifest.operations.find((o) => o.id === opId);
    if (deviceOp && _runComposerOpForCircle) {
      const deviceArg = (deviceOp.params ?? []).find((p) => p?.required)?.name ?? 'itemId';
      _runComposerOpForCircle(
        opId,
        { ...(itemId != null ? { [deviceArg]: itemId } : {}), ...(app ? { app } : {}) },
        'basis',
      );
      return;
    }
    const op = catalogue?.opsById?.get(opId)?.op;
    const arg = op?.surfaces?.slash?.match?.arg
      ?? (op?.params || []).find((p) => p?.pickerSource)?.name
      ?? 'id';
    dispatchReady({ opId, args: itemId != null ? { [arg]: itemId } : {} });
  };

  circleClarify = createClarifyingDispatch({
    catalogue: () => catalogue,
    lookup,
    dispatchReady,
    // Interactive candidate buttons: tapping `clarify:<id>` re-runs pick() with the choice bound (the scope
    // is captured so the tap hits the right pending command).
    ask: ({ query, candidates }, scope) => {
      _clarifyScope = scope;
      _circleRender?.botBubble(
        t('circle.clarify.which', { query }),
        { buttons: (candidates || []).map((c) => ({ action: `clarify:${c.id}`, label: c.label })) });
    },
    askMissing: async ({ opId, param, query }) => {
      // A non-empty label that matched nothing → "couldn't find X". But a picker command given with NO
      // value (bare `/complete-task`) shouldn't say "couldn't find '' " — list the options to choose from.
      if (query && query.trim()) { _circleRender?.botBubble(t('circle.clarify.notFound', { query })); return; }
      const entry = catalogue?.opsById?.get(opId);
      const listOp = (entry?.op?.params || []).find((p) => p.name === param)?.pickerSource?.listOp;
      let items = [];
      try { if (listOp) items = (await lookup(listOp, '', getActiveCircle(), entry?.appOrigin)) || []; } catch { /* keep empty */ }
      if (items.length) {
        // each option is an inline op-button: dispatch <opId> with the chosen id bound to the picker param.
        _circleRender?.botBubble(t('circle.clarify.whichMissing'),
          { buttons: items.map((c) => ({ opId, itemId: c.id, label: c.label })) });
      } else {
        _circleRender?.botBubble(t('circle.clarify.noneToPick'));
      }
    },
  });

  // The ONE assistant composition (assistantEngine.js, shared with mobile + the Telegram shell): the
  // deterministic gate for the user's locale, retrieval over the active circle's items (a PERSISTENT
  // @onderling/pod-search hybrid index — embed-once via the content-hash cache, restart-safe when a
  // vectorStore is wired; semantic when the circle's embed policy resolves an embedder, else lexical, no
  // embed call), the recent circle turns as memory, and the interpreter over the circle policy + the
  // member's default. This shell injects only its adapters: the policy getter, the live providers, the
  // embedder resolver, loadItems, the IndexedDB-backed vector store (never sharing/ — invariant #7), and
  // the sinks below.
  circleBot = createAssistantEngine({
    catalogue: () => catalogue,
    lang: currentLang(),
    policy: policyFor,
    userDefault: () => userDefault,
    llmProviders,
    interpret: interpretToCommand,
    // On a route somebody outside can read, the circle's words stay here (the engine's rule); read live, per turn.
    route: () => circleRoutesOf(userDefault, { env: ENV_LLM }).llm,
    embedRoute: () => circleRoutesOf(userDefault, { env: ENV_LLM }).embed,
    // Conversation memory — the recent circle turns, so follow-ups resolve against context.
    recentTurns: (o) => recentCircleTurns({
      ...o,
      // what the circle's conversation shows, as the thread does (the phone reads the thread's own rows)
      rows: circleRows({ events: eventLog.query({ excludeMuted: true }), circles: circlesCache, circleId: getActiveCircle() })
        .filter((r) => showsInConversation(r.event, knownConversationKindsOf(getActiveCircle()))),
      limit: 6,
    }),
    embedder: CIRCLE_EMBED_BASEURL ? resolveCircleRagEmbedder : undefined,
    loadItems: (ctx) => loadCircleItems({ callSkill: resolveSkill, circleId: ctx?.circleId ?? getActiveCircle() }),
    minScore: DEFAULT_CIRCLE_RAG_MIN_SCORE,
    vectorStore: circleSearchVectorStore,
    retrieverScope: 'circle-rag',
    // A slash STRING → parse to {opId,args}; the LLM yields {opId,args}. Both flow through the
    // clarifying dispatch (unique → run; ambiguous → ask).
    dispatch: (input, ctx) => {
      let cmd = input;
      if (typeof input === 'string') {
        const parsed = catalogue ? parseInput(input, catalogue) : null;
        // Objective D — a colliding bare slash (`/done`) with no per-host override is AMBIGUOUS: offer the
        // app-qualified choices (`/tasks:done`, `/pinboard:done`) instead of silently firing one app. The
        // qualified forms — and an overridden bare token — parse as normal `slash` and route below.
        if (parsed && parsed.kind === 'ambiguous') {
          const suffix = parsed.body ? ` ${parsed.body}` : '';
          _circleRender?.botBubble(
            t('circle.slash.ambiguous', { command: parsed.command }),
            { buttons: (parsed.choices || []).map((c) => ({
                action: `slash:${c.command}${suffix}`,
                label:  t('circle.slash.ambiguousChoice', { appId: c.appId, command: c.command }),
              })) });
          return undefined;
        }
        // Carry the command's declared owner (appOrigin) so a qualified form routes to the RIGHT app even
        // when the underlying op-id also collides (resolveDispatch reads the hint to pick the prefixed key).
        cmd = parsed && parsed.kind === 'slash' && parsed.opId
          ? { opId: parsed.opId, args: parsed.args || {}, appOrigin: parsed.appOrigin }
          : null;
      }
      if (!cmd || !cmd.opId) { _circleRender?.botBubble(t('circle.bot.unknown')); return undefined; }
      // E2 bulk fan-out ("/done all"): resolveDispatch flags it (the body is a bulk keyword on a mutation op).
      // Run it over the last listing, bypassing the clarifying dispatch (which would treat "all" as a target).
      try {
        const r = resolveDispatch({ kind: 'slash', opId: cmd.opId, args: cmd.args || {}, appOrigin: cmd.appOrigin }, catalogue);
        if (r && r.kind === 'bulk') return handleBulkRoute(r);
      } catch { /* not bulk → normal path */ }
      return circleClarify.run(cmd, ctx);
    },
    // A normal (non-command) message: fan out the ALREADY-appended optimistic bubble (onSend appended it
    // + passed its msgId in ctx) — same as mobile.
    postToCircle: (text, ctx) => { if (ctx?.msgId) _circleRender?.fanOut(ctx.msgId, text, ctx.ts); },
    // Addressed the bot, but the LLM mapped it to no tool → reply instead of going silent.
    // When circle words stayed here, the bubble says so and offers to send them for this one question.
    onNoMatch: (line, _ctx, opts) => {
      const { text, buttons } = circleAssistantReply(opts, { line, route: circleRoutesOf(userDefault, { env: ENV_LLM }).llm, t, fallbackKey: 'circle.bot.unknown' });
      _circleRender?.botBubble(text, buttons ? { buttons } : undefined);
    },
    // Smart chat off / unreachable → plain-language "basic mode" reply (contextual indicator, no badge).
    onLlmUnavailable: () => { _circleRender?.botBubble(t('circle.bot.basic_mode')); },
    botName: CIRCLE_BOT_NAME,
    // Read-then-act: a read the model picks is looked at (gated as every dispatch here, painted nowhere) and handed
    // back to it once, so "haal de melk eraf" acts instead of showing the list.
    peek: createPeek({
      catalogue: () => catalogue,
      deny: (ready) => circleCapabilityDeny(ready.appOrigin, ready.opId, ready.args),
      run: (ready, ctx) => runDispatch(scopeReadyDispatch(ready, getActiveCircle()), rawCallSkill, doorOnly(ctx)),
    }),
    // No collect window here: in a circle composer a person types one line on purpose, and a wait on every bot reply
    // would read as a slow app. The lane still takes the circle's lines one turn at a time.
    collectMs: 0,
    // The pending ask ("which list?") is answered in the lane, so a line typed while the turn that asks is still
    // running answers it, instead of going to the circle or to the model as a new request.
    claim: followUpClaim({
      pending: () => circlePendingFollowUp,
      clear: () => { circlePendingFollowUp = null; },
      dispatchReady: (cmd) => circleDispatchReady?.(cmd),
      catalogue: () => catalogue,
    }),
  });

  // Task #13 Phase 2 (#38) — bind the help layer-2 executor to the SAME consent-gated circle LLM route the
  // command bot uses (resolveCircleLlm over the member's live providers, honouring the circle's llmTool
  // policy). `ready()` reflects whether an LLM is ACTUALLY connected (so the standing Q&A only OFFERS the
  // consent card when there's something to forward to); `answer()` runs the DEDICATED help-answer path
  // (answerHelpViaLlm — a grounded help prompt over the kaartjes, NOT the tool-selection interpret prompt),
  // returning the model's spoken reply or null when it produced nothing (never faked). The deterministic
  // kaartjes layer never touches this.
  circleHelpLlm = {
    ready: async () => {
      try {
        const circlePolicy = await policyFor();
        return resolveCircleLlm({ circlePolicy, userDefault, providers: llmProviders }) != null;
      } catch { return false; }
    },
    // Whether the bound route is confidential (Privatemode/TEE) — read by the honest help wording so a
    // plain route is never mislabelled "vertrouwelijk". Tracks the live provider config (settings changes).
    confidential: () => userLlmConfidential,
    answer: async (query) => {
      const circlePolicy = await policyFor();
      const llm = resolveCircleLlm({ circlePolicy, userDefault, providers: llmProviders });
      if (!llm) return null;
      const ans = await answerHelpViaLlm({ query, lang: currentLang(), client: llm, deck: helpDeck });
      return ans && ans.text ? ans.text : null;
    },
  };
}

// Top-level tab bar (Circles / Stroom / Mij). Shown on the three top-level
// surfaces; hidden inside a circle + its sub-screens.
let _activeTab = null;             // which top-level tab is showing — so a landed turn can repaint the bar's badge
// The screen state for the feedback prefill; the builtin names its kind (feedbackScreenId), never a circle's name.
function feedbackScreenState() {
  return { inCircle: !!getActiveCircle(), screen: _activeTab };
}
let _contactUnread = {};           // the last computed unread map (contactId → {unread, lastTs}); the bar reads its sum
// A screen behind a tab (a settings group, a sub-screen) hides the tab bar: the tab's head is not shown any more, so a
// change it hears waits for the next landing instead of painting the tab over the screen that is open.
// a page under the settings button (its home, a group, the chooser, the log report, Advanced) stands in the frame by
// the shared rule (`SETTINGS_PAGE_CHROME`, the phone's too): the bar shows, no tab is lit, and no gear
let _onSettingsPage = false;
function hideTabBar() {
  if (_onSettingsPage) { _onSettingsPage = false; if (_personaButtonEl) paintPersonaButton(); }
  _vandaagHead?.hide();
  _mijHead?.hide();
  _mijShown += 1;
  _plusOpen = false;   // a screen without the bar has no "+" to keep open
  hideCircleTabBar(tabBarEl);
  leaveStartLine();   // the start's logo goes at once: this screen does not stand on the bar
}

function showSettingsPage() {
  hideTabBar();   // what leaving a tab does: the heads hide, the "+" folds, the start's line goes
  _onSettingsPage = true;
  if (SETTINGS_PAGE_CHROME.tabBar) paintTabBar();
  if (_personaButtonEl) paintPersonaButton();
}

function showTabBar(active) {
  // Every top-level screen passes here; a DM thread is no longer on screen once one does, so a turn arriving for
  // it must not repaint the thread over whatever is showing.
  _activeContactThread = null;
  _onSettingsPage = false;   // a tab again: the gear comes back (paintPersonaButton below)
  if (active !== 'screens') _vandaagHead?.hide();   // Vandaag is not shown: a change waits for the next landing
  _activeTab = active;
  paintTabBar();
  // the last tab used on this device, for the start-screen setting's "last used" (a convenience, not a setting)
  try { window.localStorage.setItem(LAST_TAB_STORAGE_KEY, active); } catch { /* private window: the default stands */ }
  paintPersonaButton();
  if (!_personaButton) refreshPersonaButton();
}

/** The bar as it stands: the active tab, its counts, and the docked "+" (open or closed). */
function paintTabBar() {
  renderCircleTabBar(tabBarEl, {
    active: _onSettingsPage ? SETTINGS_PAGE_CHROME.activeTab : _activeTab, t,
    onScreens: showScreens,
    onCircles: showLauncher,
    onNearby: showNearby,
    onContacts: showContacts,
    badges: { contacten: totalUnread(_contactUnread) },
    plus: { dial: plusDialNow(), open: _plusOpen, onPress: onPlusPress },
  });
  landStartLine(tabBarEl);   // the first time only: the start's line becomes this bar's edge
}

// THE "+", docked in the bar (manifest `plus`, shared plusDial.js): which button sits where, and what a press does, are
// the shared model's; this shell keeps whether it is open and runs the target a press hands back.
let _plusOpen = false;
const plusDialNow = () => plusDialFor(basisManifest, { middle: circleHouseholdAgent?.getParamValue?.(PLUS_MIDDLE_KEY) });
function onPlusPress(pressed) {
  const r = plusPress(_plusOpen, plusDialNow(), pressed);
  _plusOpen = r.open;
  if (tabBarEl?.childElementCount) paintTabBar();
  if (r.run) runPlusTarget(r.run);
}
/** A dial button's declared target: an op through the waist, or the view this shell paints for a nav name. */
function runPlusTarget(button) {
  const target = button?.target;
  if (target?.kind === 'op') { Promise.resolve(rawCallSkill('basis', target.opId, {})).catch(() => {}); return; }
  const views = { plusThread: () => showVandaagPlus(), shareContact: () => showShareMyContact() };
  views[target?.to]?.();
}

/** A "+ Add" window row's declared target (manifest `addWindows`): an op through the waist, or the view this shell
 *  paints for its nav name — the same views the Today card's doors and the "+" open. */
function runAddRow(row) {
  const target = row?.target;
  if (target?.kind === 'op') { Promise.resolve(rawCallSkill('basis', target.opId, {})).catch(() => {}); return; }
  const views = { createCircle: () => createCircle(), joinCircle: () => showJoinCircle(), shareContact: () => showShareMyContact() };
  views[target?.to]?.();
}

// THE PERSONA BUTTON — top-right on every tab: the persona's picture or initials; a tap opens the person's own editor.
// Loaded once (and again after the editor closes); every tab repaints the one element.
let _personaButton = null;          // { name, initials, picture } from the shared loader
let _availabilityNow = null;        // the stored availability: the persona button's ring and the panel's row say it
// …with the connection: the relay fact the connection points list shows (connected at one of this device's relays)
const connectedNow = () => { try { return connectedAtRelay(_peerAgent?.relays?.list?.() ?? []); } catch { return false; } };
// …and the button repaints when that fact changes, not only on the next tab change: after a cold start the first read
// comes before the relay socket opens (the shared `watchRelayConnected`, started once the agent is there)
let _connectedWatchOff = null;
function watchConnectedForButton(agent) {
  try { _connectedWatchOff?.(); } catch { /* already gone */ }
  let first = true;
  _connectedWatchOff = watchRelayConnected(agent, () => {
    if (first) { first = false; return; }
    if (_personaButtonEl) paintPersonaButton();
    _panelRepaint?.();   // an open Me panel's availability row says the same fact (phone parity: its row follows too)
  });
}
let _personaButtonUrl = null;       // the picture, opened with this device's own opener
let _personaButtonEl = null;
// THE SWITCHER'S SET: this device's selves (`personasHere`) and which of them the app shows (the screens book's
// `personaSet`, changed only through `screen-set-personas`). With one self there is nothing to switch.
let _selfSet = { on: ['default'], held: [] };
const profileIdOfCircle = (circleId) => { try { return circleHouseholdAgent?.profileIdOf?.(circleId) ?? 'default'; } catch { return 'default'; } };
/** The circles of the selves ticked in the header (all of them with one self). */
function circlesShown() {
  return _selfSet.held.length > 1 ? circlesInSet(circlesCache ?? [], _selfSet.on, profileIdOfCircle) : (circlesCache ?? []);
}
async function refreshSelfSet() {
  let held = [];
  try { held = (await circleHouseholdAgent?.personasHere?.()) ?? []; } catch { held = []; }
  let book = _screensBook;
  try { book = await userScreenStore.get(); _screensBook = book; } catch { /* the book as held stands */ }
  _selfSet = { held, on: held.length ? activeSelves(book ?? {}, held) : ['default'] };
}
/** The header's person button just below the host's line when that line is in view, else at the top as before. */
function placePersonaButton() {
  if (!_personaButtonEl) return;
  const bar = document.querySelector('.cc-host-frame');
  const below = bar ? Math.max(0, Math.round(bar.getBoundingClientRect().bottom)) : 0;
  _personaButtonEl.style.top = `calc(${below}px + var(--tab-head-box-top))`;
}
function paintPersonaButton() {
  if (!_personaButtonEl) {
    _personaButtonEl = document.createElement('div');
    _personaButtonEl.style.cssText = 'position:fixed;top:var(--tab-head-box-top);right:var(--tab-head-box-right);z-index:50;';   // on the tab head's line (TAB_HEAD_LOOK)
    document.body.appendChild(_personaButtonEl);
    // placed against the APP, not the whole window: a hosted build paints the site's "back to …" line above the app
    // (hostFrameBar.js), and the button sat half over it. Its top follows that line while the line is on screen.
    window.addEventListener('scroll', placePersonaButton, { passive: true });
    window.addEventListener('resize', placePersonaButton, { passive: true });
  }
  placePersonaButton();
  // the persona button opens the persona panel over the tab; the settings button beside it, the settings home
  renderPersonaButton(_personaButtonEl, { avatar: _personaButton, pictureUrl: _personaButtonUrl, colour: _lookColour, availability: _availabilityNow, connected: connectedNow(), t,
    onOpen: () => showPersonaPanel(), onSettings: _onSettingsPage && !SETTINGS_PAGE_CHROME.gear ? undefined : () => showSettingsHome({ from: _activeTab }) });
}
async function refreshPersonaButton() {
  try {
    await refreshSelfSet();
    // the avatar of the one self ticked; with several on (or one self here), the person's own
    const selfId = writeAs(_selfSet.on) ?? 'default';
    const named = _selfSet.held.find((p) => p.id === selfId);
    _personaButton = await loadPersonaAvatar({ callSkill: rawCallSkill, profileId: selfId, name: named?.name ?? null });
    const opener = (await Promise.resolve().then(() => getSelfMediaComposition()).catch(() => null))?.mediaGateway?.opener;
    const resolve = makeCirclePictureResolver(opener);
    _personaButtonUrl = _personaButton.picture && resolve ? (await Promise.resolve(resolve(_personaButton.picture)).catch(() => null)) : null;
  } catch { /* the initials stand */ }
  applyLook();   // the accent is the colour of the self the header shows
  _availabilityNow = await Promise.resolve().then(() => availabilityStore.get()).catch(() => null);
  paintPersonaButton();
}
// the switcher: tick selves (an op on the book: logged, undoable), "alle", or open a self's own editor
function showPersonaSwitcher() {
  // the shared window; after a tick it is painted again with the new model (the old one goes without closing the flow)
  let w = null;
  let repainting = false;
  const paint = () => {
    if (w) { repainting = true; w.close(); repainting = false; }
    const layer = document.createElement('div');
    document.body.appendChild(layer);
    w = renderPersonaSwitcher(layer, {
      model: switcherModel({ book: _screensBook ?? {}, held: _selfSet.held }), t,
      onAct: async ({ opId, args }) => {
        await rawCallSkill('basis', opId, args).catch(() => null);
        await refreshPersonaButton();
        paint();
      },
      onEdit: (id) => { w.close(); openAboutMePanel(id); },
      onClose: () => { layer.remove(); if (!repainting) repaintActiveTab(); },
    });
  };
  paint();
}
/** Repaint whichever top-level tab is showing (after the switcher changed what it shows). */
function repaintActiveTab() {
  const show = { screens: showScreens, circles: showLauncher, contacten: showContacts, nearby: showNearby }[_activeTab];
  if (typeof show === 'function') show(); else showScreens();
}

// WHAT IS NEW IN CONTACTEN (2026-09-21): the seen-marks on this device, the unread map from the channel's durable
// turns, the count on each row and the sum on the tab. Recomputed when the roster paints and when a turn lands.
const contactSeen = sealedContactSeenStore(globalThis.localStorage);   // sealed at rest; a read or a mark before the key waits for it
// …and what each contact's row LAST READ on this device — the left-hand side of the rename marker: a
// contact who renames themselves on the pair roster announces nothing, so the row says what they were until
// the thread is opened.
const contactNames = sealedContactNameStore(globalThis.localStorage);   // sealed at rest; a read before the key waits for it
let _contactTurns = [];
// each contact's pair circle, noted by every roster read: "Nieuw voor jou" files a direct message under that circle's
// persona, as the Contacten switcher does
const _contactPairCircle = new Map();
async function refreshContactUnread() {
  try {
    const turns = await circleContactChannel?.rehydrateAll?.() ?? [];
    _contactTurns = turns;   // …and "Nieuw voor jou" on Vandaag reads the same turns, filed under their contact's persona
    _vandaagHead?.invalidate();
    _banner?.poke();   // a direct message stored: the banner reads again
    if (_selfSet.held.length > 1 && turns.some((x) => x?.contactId && !_contactPairCircle.has(x.contactId))) loadAllContacts().then(() => _vandaagHead?.invalidate()).catch(() => {});
    _contactUnread = buildContactUnread({ turns, seenAt: await contactSeen.read(), readIds: readMarks.ids() });
  } catch { _contactUnread = {}; }
  return _contactUnread;
}
function repaintContactBadge() {
  // on a settings page the bar shows with no tab lit: only its count is painted again (showTabBar would light a tab)
  if (_onSettingsPage) { if (tabBarEl?.childElementCount) paintTabBar(); return; }
  if (_activeTab && tabBarEl?.childElementCount) showTabBar(_activeTab);
}
// A turn from a contact landed and is STORED (the count reads the store): if its thread is not on screen, the row
// and the tab say something is new. Called after the persist on both paths — the direct one paints first and
// persists after, so a count taken at the paint would have missed the turn (measured in the share walk).
function noteNewContactTurn(contactId, origin) {
  if (origin === 'user' || _activeContactThread?.contactId === contactId) return;
  refreshContactUnread().then(() => { repaintContactBadge(); if (rootEl?.querySelector?.('.cc-contacts')) showContacts().catch(() => {}); }).catch(() => {});
}

// Contacten tab: the bot/peer roster. Reads the app PeerGraph via the
// shared `listContacts`; tapping a row opens its 1:1 DM thread; "+ Add a bot"
// discovers/adds a bot into the graph.
async function showContacts() {
  showTabBar('contacten');
  let contacts = [];
  try { contacts = await loadAllContacts(); } catch { contacts = []; }
  // the contacts of the selves ticked in the header (a contact is its pair circle's self)
  if (_selfSet.held.length > 1) contacts = contactsInSet(contacts, _selfSet.on, profileIdOfCircle);
  const unread = await refreshContactUnread();
  showTabBar('contacten');   // the sum may have changed
  // the help bot is a contact: its conversation is the help circle's, so the row is there while that circle is
  contacts = withHelpContact(contacts, { t, available: (circlesCache ?? []).some((c) => c.id === HELP_CIRCLE_ID) });
  // first messages from people not chosen: the requests section at the top (only when there is one)
  let requests = [];
  try { requests = messageRequestRows((await rawCallSkill('pinboard', 'listMessageRequests', {}))?.requests ?? []); } catch { requests = []; }
  // questions circle members put to me about what I offer: under the requests (only when there is one)
  const questions = await loadOfferingAskRows({ callSkill: rawCallSkill, circleNameOf: (id) => (circlesCache ?? []).find((c) => c?.id === id)?.name ?? null });
  renderContactsRoster(rootEl, {
    contacts, unread, t, requests, questions,
    onQuestion: async (id, verdict, text) => { await answerOfferingAsk({ callSkill: rawCallSkill, id, verdict, text }); showContacts().catch(() => {}); },
    onAccept: async (from) => {
      const r = await acceptMessageRequest({ callSkill: rawCallSkill, channel: circleContactChannel, from }).catch(() => null);
      if (r?.accepted && r.turns > 0) noteNewContactTurn(from, 'bot');   // the held turns are new: the tab and the row say so
      showContacts().catch(() => {});
    },
    onIgnore: async (from) => { await ignoreMessageRequest({ callSkill: rawCallSkill, from }).catch(() => null); showContacts().catch(() => {}); },
    onBlock: async (from, name) => { await blockFromRequest({ callSkill: rawCallSkill, from, name }).catch(() => null); showContacts().catch(() => {}); },
    // each row's picture is sealed to ITS pair circle
    resolvePictureFor: (c) => circlePictureResolver(c?.pairCircleId),
    onOpen: (contactId) => {
      const target = contactOpenTarget(contacts.find((c) => c.contactId === contactId) ?? { contactId });
      if (target.kind === 'circle') showDetail(target.circleId); else showContactThread(contactId);
    },
    // the people this device blocks (once a door on My data): at the foot of Contacten
    onBlocked: showBlocked,
    // ONE "+ Add", its window declared in the manifest (`addWindows`): the pasted text goes through the one router as
    // the Contacts add field (a card, an invite, a bot); "Show my own card" opens the share-my-card view
    addWindow: addWindowFor(basisManifest, 'contacts'),
    onAddRow: runAddRow,
    onAddText: ({ text }) => takeScannedText(text, { for: addWindowFor(basisManifest, 'contacts')?.field?.for ?? null }),
  });
}

// S1 #2 — the unified Contacten roster: PeerGraph bots/peers MERGED with the
// pinboard ContactBook (people the user added, with trust/tags). One directory.
const loadPinboardContacts = () => loadBookRows(rawCallSkill);
// Hiding a contact (L106): a mark on the BOOK row, never on the graph — so only the book can answer "is this
// one hidden", and only the book's op changes it. Hiding is Contacten only: the thread, the pair roster, their
// circles, roster rows and member cards are untouched. The mark rides the own-devices carry, so the act on any
// device is the act on all of them.
async function contactIsHidden(contactId) {
  const rows = await loadPinboardContacts();
  return rows.some((r) => r.contactId === contactId && r.hidden === true);
}
async function setContactHidden(contactId, hidden) {
  const res = await rawCallSkill('pinboard', 'setContactHidden', { webid: contactId, hidden: hidden === true });
  if (res?.error) throw new Error(res.error);
  if (_activeContactThread?.contactId === contactId) _activeContactThread.setHidden?.(hidden === true);
  return res;
}
// The contact the person had hidden wrote again: they are back in Contacten (the row unhidden here, carried to
// the other devices), and the thread says why — the one-line marker rides the TURN that brought them back
// (`returned`, painted by the thread renderer), not this call. For the seeded contact (Wilfred) this is only
// ever a REPLY: the box never initiates, so a hidden Wilfred stays hidden until you write.
async function contactReturned(contactId) {
  await setContactHidden(contactId, false);
  if (_activeContactThread?.contactId === contactId) _activeContactThread.rerender();
  else if (rootEl?.querySelector?.('.cc-contacts')) showContacts().catch(() => {});   // Contacten is showing: the row moves out of the fold
}
// A card that arrived with a message, already checked to name its sender: into the book through the one decoder
// (a re-add merges over an existing row and leaves a hidden mark alone), then the row on screen gets its name.
async function contactCardArrived({ contactId, card, persona = null }) {
  // The persona is recorded EXPLICITLY even here, where nobody was asked: a card arriving with a message has
  // no moment to choose in. Writing `default` says "they see your default self", which is true and checkable;
  // leaving it absent would mean "not recorded" and push the question onto every later reader.
  try { await rawCallSkill('pinboard', 'addContactFromQr', { payload: card, persona: persona ?? DEFAULT_PERSONA }); } catch { return; }
  const thread = contactThreads.get(contactId);
  if (thread) {
    try { const row = (await loadAllContacts()).find((c) => c.contactId === contactId); if (row?.name && row.name !== contactId) thread.name = row.name; } catch { /* the next open names it */ }
    if (_activeContactThread?.contactId === contactId) _activeContactThread.rerender();
  }
  if (rootEl?.querySelector?.('.cc-contacts')) showContacts().catch(() => {});
}
// The one Contacten read (shared with mobile): the graph less aliases and my own addresses, the book, merged, and
// every contact with a pair roster here named by what they said on it.
// every read of the roster also notes each contact's pair circle (`_contactPairCircle`, beside the turns above)
const loadAllContacts = () => loadContactRoster({ peerGraph: circlePeerGraph, agent: _peerAgent, callSkill: rawCallSkill, names: contactNames, feedbackCard: SEEDED_CONTACT_CARD })
  .then((rows) => { for (const r of rows ?? []) if (r?.contactId) _contactPairCircle.set(r.contactId, r.pairCircleId ?? null); return rows; });

/**
 * objective L · Phase 2 — open the OUT-OF-CIRCLE recipient picker overlay. Lists the Contacten roster's
 * pickable recipients (the SHARED `pickableRecipients` selector, applied inside `renderRecipientPicker`);
 * selecting one dispatches `shareItemToContact` with the contact's published key as `recipientNetworkKey`,
 * ALONGSIDE the existing share-to-circle path (`/shareitem` → shareItemIntoCircle). A self-contained modal
 * appended to the body so it doesn't disturb the circle render state. Resolves the result note back to the caller.
 */
async function openRecipientPicker({ itemId, fromCircleId, toCircleId, onResult } = {}) {
  const contacts = await loadAllContacts().catch(() => []);
  // Self-contained centered modal (inline styles, like the catch-up overlay) so it needs no CSS file.
  const backdrop = document.createElement('div');
  backdrop.className = 'cc-recipient-overlay';
  backdrop.style.cssText = [
    'position:fixed', 'inset:0', 'z-index:1002', 'display:flex',
    'align-items:center', 'justify-content:center', 'background:rgba(0,0,0,0.4)',
  ].join(';');
  const overlay = document.createElement('div');
  overlay.style.cssText = [
    'background:var(--card)', 'border-radius:12px', 'padding:16px', 'max-width:min(92vw,420px)',
    'max-height:80vh', 'overflow:auto', 'box-shadow:0 6px 24px rgba(0,0,0,0.25)',
    'font-family:system-ui,sans-serif',
  ].join(';');
  backdrop.appendChild(overlay);
  document.body.appendChild(backdrop);
  const close = () => backdrop.remove();
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });   // click-outside closes
  renderRecipientPicker(overlay, {
    contacts, itemId, t,
    onCancel: close,
    onPick: async (r) => {
      const res = await shareItemToContact({
        itemId, fromCircleId, toCircleId,
        recipient: r.id, recipientNetworkKey: r.recipientNetworkKey,
      }).catch((cause) => ({ ok: false, error: cause?.message ?? 'unknown' }));
      close();
      onResult?.(res, r);
    },
  });
}

// Entrust (mandate) — open the task-scoped grant picker overlay. Fills WHO from
// the circle roster (listGroupMembers) and WHAT from MY offerings (getProfileDrivers,
// kind 'offering'); Confirm dispatches the ALREADY-registered `attachTaskGrant` op
// via the tasks appOrigin. The op enforces the creator/admin gate (a non-owner's
// attach is refused); revoke-on-complete is already wired. A self-contained modal
// (same pattern as openRecipientPicker) so it doesn't disturb the circle render.
async function openMandatePicker({ taskId, circleId } = {}) {
  if (!taskId || !circleId || typeof rawCallSkill !== 'function') return;

  // My WebID (the granter / actingAs), the roster (WHO), my offerings (WHAT), and
  // any mandates already on the task (legibility). All best-effort.
  let myWebid = '';
  try { const r = await rawCallSkill('pinboard', 'whoAmI', {}); myWebid = r?.webid ?? r?.webId ?? ''; } catch { /* */ }

  let members = [];
  try {
    const res = await rawCallSkill('pinboard', 'listGroupMembers', { groupId: circleId });
    members = Array.isArray(res?.members) ? res.members : [];
  } catch { members = []; }

  // WHAT — only offerings I hold appear; that IS the attenuation, made visible.
  let offerings = [];
  try {
    // the offerings of the self this device is in this circle (a persona's circle is the persona's)
    const drivers = (await rawCallSkill('agents', 'getProfileDrivers', { id: profileIdOfCircle(circleId) }))?.drivers ?? {};
    offerings = Object.entries(drivers)
      .filter(([, v]) => v && v.kind === 'offering')
      .map(([key, v]) => ({ key, text: v.text || key }));
  } catch { offerings = []; }

  let existingGrants = await loadTaskGrants({ taskId, circleId });

  const backdrop = document.createElement('div');
  backdrop.className = 'cc-mandate-overlay';
  backdrop.style.cssText = [
    'position:fixed', 'inset:0', 'z-index:1002', 'display:flex',
    'align-items:center', 'justify-content:center', 'background:rgba(0,0,0,0.4)',
  ].join(';');
  const overlay = document.createElement('div');
  overlay.style.cssText = [
    'background:var(--card)', 'border-radius:12px', 'padding:16px', 'max-width:min(92vw,420px)',
    'max-height:80vh', 'overflow:auto', 'box-shadow:0 6px 24px rgba(0,0,0,0.25)',
    'font-family:system-ui,sans-serif',
  ].join(';');
  backdrop.appendChild(overlay);
  document.body.appendChild(backdrop);
  const close = () => backdrop.remove();
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });   // click-outside closes

  let busy = false;
  let notice = null;
  const paint = () => renderMandatePicker(overlay, {
    members, offerings, taskId, myWebid, existingGrants, t, busy, notice,
    onCancel: close,
    onConfirm: async ({ taskId: tid, member, grant }) => {
      busy = true; notice = null; paint();
      // Route the mandate through the SAME confirm/gate waist every consequential
      // op uses (attachTaskGrant now declares surfaces.ui.confirm → runConfirmGate
      // shows "weet je het zeker?" + the default-deny capability gate runs) — NO
      // direct callSkill bypass. Hide the picker while the shared confirm dialog
      // (a lower-z-index modal) is up, then reshow with the result. The waist ALSO
      // surfaces the op reply as a circle bubble; here we read it back to keep the
      // picker's own success/failure notice + legibility refresh.
      backdrop.style.display = 'none';
      let reply;
      try {
        reply = typeof circleDispatchReady === 'function'
          ? await circleDispatchReady({ opId: 'attachTaskGrant', args: { taskId: tid, member, grant, circleId }, appOrigin: 'tasks' })
          : undefined;
      } catch (e) { reply = { error: { message: e?.message ?? 'unknown' } }; }
      busy = false;
      backdrop.style.display = 'flex';
      // `undefined` ⇒ cancelled at the confirm gate (the op never ran) — leave the
      // picker open with no notice so the owner can retry or cancel; the gate
      // posted its own quiet "cancelled" bubble.
      if (reply === undefined) { paint(); return; }
      // runDispatch wraps the skill reply: success = `payload.ok`; failure = an
      // elevated `reply.error` OR a bare `payload.error`. Never swallow either.
      const skillReply = reply && typeof reply === 'object' ? reply.payload : null;
      const errMsg = reply?.error?.message
        ?? (skillReply && typeof skillReply === 'object' ? skillReply.error : null);
      if (!errMsg && skillReply && skillReply.ok) {
        // Legibility refreshes from the op's returned grant set (or a re-read).
        existingGrants = Array.isArray(skillReply.grants) ? skillReply.grants : await loadTaskGrants({ taskId: tid, circleId });
        notice = t('circle.mandate.done');
      } else {
        notice = t('circle.mandate.failed', { error: errMsg ?? 'unknown' });
      }
      paint();
    },
  });
  paint();
}

// Best-effort read of a task's issued mandates (`source.taskGrants`) via the
// getTaskSnapshot op — for the picker's legibility list. A miss returns [].
async function loadTaskGrants({ taskId, circleId } = {}) {
  try {
    const snap = await rawCallSkill('tasks', 'getTaskSnapshot', { id: taskId, circleId });
    const grants = snap?.source?.taskGrants ?? snap?.taskGrants ?? snap?.item?.source?.taskGrants ?? null;
    return Array.isArray(grants) ? grants : [];
  } catch { return []; }
}

// WHAT A CONTACT SEES OF YOU (L125, Frits 2026-09-24: "both"). Before a scanned card or a link is added, the sheet
// asks — persona and level, prefilled with the default and your usual level; later, the thread header changes it.
// The logic is `src/v2/contactLens.js`; the pair roster's own id function names the pair circle for both.
function openLensForm(extra) { mountMyDataWizard(renderContactLensPanel, { t, ...extra }); }
// A contact added through the sheet (a pasted card, a shared link, the scan route): the Contacts list, when it is the
// one painted, reads the book again (the shared `onContactAdded`; phone parity: ContactsScreen).
onContactAdded(() => { if (rootEl?.querySelector?.('.cc-contacts')) showContacts().catch(() => {}); });
/** Add a card AFTER the sheet: the chosen lens, or `null` when the person closed it (nothing added). */
async function addContactWithSheet(payload, { linkToken = null } = {}) {
  const model = await contactAddSheetModel({ payload, callSkill: rawCallSkill, cardPointOf: (points, o) => _peerAgent?.cardPointFor?.(points, o) ?? null });
  // not a card this decoder reads: hand it to pinboard as before, which refuses it with its own reason
  if (!model) return rawCallSkill('pinboard', 'addContactFromQr', { payload, persona: DEFAULT_PERSONA });
  const choice = await new Promise((resolve) => openLensForm({
    mode: 'add', model, onSubmit: (c) => resolve(c), onCancel: () => resolve(null),
  }));
  if (!choice) return null;
  const r = await addContactAs({ callSkill: rawCallSkill, payload, ...choice, linkToken, pointsChosen: model.chosen, pairCircleIdOf: circlePairRoster?.pairCircleIdFor, adoptPoint: adoptContactPoint, checkPoint: (points, o) => _peerAgent?.cardPointAnswers?.(points, o) ?? null });
  if (r?.adoptedSay) globalThis.alert?.(r.adoptedSay);
  // the card's point was tried at the add (the shared `addContactAs`): one that did not answer is said, once
  r?.pointChecked?.then((line) => { if (line) globalThis.alert?.(t(line.key, line.params)); });
  return r;
}
/** A device with no relay of its own adopts the point a scanned card brought (the shared `adoptInheritedPoint`), only
 *  with the person's yes to the shared question (`adoptPointQuestion`; phone twin: RelayQuestionModal's adopter). */
async function adoptContactPoint(contact) {
  const r = await adoptInheritedPoint({
    store: getConnectionPoints(), knowsRelay: await refreshRelayKnown(), points: contact?.points ?? [],
    dial: (url) => _peerAgent?.addRelay?.(url, { awaitReady: true }), name: nameShown(contact, t), t,
    cardPointsMayBeLocal: CARD_POINTS_MAY_BE_LOCAL,
    accept: async (q) => { const w = adoptPointQuestion(q); return globalThis.confirm?.(t(w.ask.key, w.ask.params)) === true; },
  });
  if (r.adopted) refreshRelayKnown();
  return r;
}
/** The thread header's "what they see": the row's lens, changed in place, the release said on the pair circle. */
async function openContactLens(contactId, name) {
  let row = null;
  try { row = contactRowNamed((await rawCallSkill('pinboard', 'listContacts', {}))?.contacts, contactId); } catch { row = null; }
  const pairCircleIdOf = circlePairRoster?.pairCircleIdFor;
  const model = await contactLensModel({ callSkill: rawCallSkill, row: row ?? { webid: contactId }, pairCircleIdOf });
  openLensForm({
    mode: 'change', model: { ...model, name: nameShown(name ? { name } : row, t, { ids: [contactId] }) },
    onSubmit: async (choice) => {
      const r = await changeContactLens({ callSkill: rawCallSkill, contactId, ...choice, shareRelease: shareCircleRelease, pairCircleIdOf });
      const personaName = model.personas.find((p) => p.id === choice.persona)?.name ?? choice.persona;
      globalThis.alert?.(r?.error ? t('circle.contacts.lens.failed') : t('circle.contacts.lens.saved', { name: nameShown({ name }, t, { ids: [contactId] }), persona: personaName }));
      if (r?.contactId && r.contactId !== contactId) {   // another persona's contact now: its thread, there, and nothing of it left here
        contactThreads.delete(contactId);
        showContactThread(r.contactId);
      }
    },
  });
}

/** Delete a contact (L114, Frits 2026-09-24): the confirm sheet, then hide + leave the pair circle (`contactDelete.js`). */
async function deleteContactWithConfirm(contactId, name) {
  const who = nameShown({ name }, t, { ids: [contactId] });
  const ok = await openCircleConfirmDialog({
    severity: 'danger',
    title: t('circle.contacts.delete_title', { name: who }),
    message: t('circle.contacts.delete_body', { name: who }),
    acceptLabel: t('circle.contacts.delete_confirm'),
    cancelLabel: t('circle.contacts.lens.cancel'),
    opId: 'deleteContact',
  });
  if (!ok) return;
  const pairCircleId = (await circlePairRoster?.pairCircleIdFor?.(contactId)) ?? null;
  const r = await deleteContact({
    agent: _peerAgent, callSkill: rawCallSkill, contactWebid: contactId, pairCircleId,
    unregister: pairCircleId ? () => unregisterCircleAddressesOnRelays({
      relays: _peerAgent?.relays?.list?.() ?? [], relaysOf: (cid) => _peerAgent?.relaysFor?.(cid) ?? null, circleIds: [pairCircleId],
      circleAddressFor: (cid) => _peerAgent?.circleAddressFor?.(cid) ?? null,
    }) : null,
  });
  globalThis.alert?.(r.ok ? t('circle.contacts.deleted', { name: who }) : t('circle.contacts.lens.failed'));
  if (r.ok) showContacts();
}

// add a bot to the app PeerGraph (an https agent-card URL → discoverA2A;
// else a raw peer address → manual upsert), then re-render the roster.  Reuses
// the shared `addBotToGraph` (web≡mobile).  Best-effort: a bad URL/address shows
// a localised alert, never throws into the UI.
async function addBotFromInput(input) {
  if (!circlePeerGraph) return;
  try {
    const rec = await addBotToGraph({
      input, peerGraph: circlePeerGraph, coreAgent: circleCoreAgent, discover: discoverA2A,
      // C13 fast rung — a onderling-contact:// card routes to pinboard's addContactFromQr (the one decoder);
      // the unified roster merges the ContactBook, so the person appears DM-ready right away.
      // …asking first what they will see of you (L125): the sheet, prefilled; a cancel adds nothing
      addContact: async (payload) => {
        const r = await addContactWithSheet(payload);
        if (r === null) throw Object.assign(new Error('cancelled'), { code: 'cancelled' });
        return r;
      },
    });
    globalThis.alert?.(t('circle.contacts.added', { name: nameShown({ ...rec, name: rec?.name ?? rec?.displayName ?? rec?.url ?? null }, t) }));
  } catch (err) {
    if (err?.code === 'cancelled') return;   // the person closed the sheet — nothing was added, nothing to say
    console.warn('[circleApp] add bot failed:', err?.message ?? err);
    // an invite never reaches here: the router sends it to the join (Contacten's one add field)
    globalThis.alert?.(t('circle.contacts.add_failed'));
  }
  showContacts();
}

// a 1:1 DM thread with a contact-bot. The conversational turn goes over
// the contact-thread channel (sa.peer → mdns/relay/nkn); the async reply lands
// via `onContactReply` (registered in the peer router) and re-renders here.
async function showContactThread(id, { draft = '' } = {}) {
  const contactId = (await circleContactChannel?.contactFor?.(id)) ?? id;   // whose contact, when the opener named only the person
  hideTabBar();

  let row = null;
  try { row = (await loadAllContacts()).find((c) => c.contactId === contactId) ?? null; }
  catch { /* fall back to any cached thread below */ }
  // what the thread is titled: the stamped label, else what this thread last showed — never the key
  const name = nameShown(row ?? { name: contactThreads.get(contactId)?.name ?? null }, t, { ids: [contactId] });
  // …and their face, from the same row Contacten painted — one source, so the thread you opened shows the
  // person you tapped rather than a second guess at who they are.
  const face = row?.face ?? null;
  const resolveFace = circlePictureResolver(row?.pairCircleId);
  const peerAddr = row?.peerAddr ?? contactThreads.get(contactId)?.peerAddr ?? contactParts(contactId).webid;
  if (!contactThreads.has(contactId)) contactThreads.set(contactId, { name, peerAddr, messages: [] });
  const thread = contactThreads.get(contactId);
  // a draft to start the composer with (the feedback door's prefill): it stays in the composer until the person sends
  if (typeof draft === 'string' && draft) thread.draft = draft;
  thread.name = name; thread.peerAddr = peerAddr;
  // where a turn goes: a co-member shown from the peer graph is written to at their circle address (the send gate)
  thread.sendTo = contactSendRoute(row, peerAddr);
  // The pre-send floor this contact declared (its card → the roster row): applied by the channel on
  // every turn, and said in the header so the participant knows before typing.
  const floor = presendFloorFor(row);
  // What a direct message to this contact is sealed to — the agent's own seal resolution, painted in the header.
  // Decided once per open, after the first paint: until then the neutral "checking" line (an empty header is the strong
  // case, so it would claim that early), then the mark the status read gives.
  const sealLabels = (mark) => ({ level: mark.level, nameLabel: t(mark.nameKey), header: mark.header ? { label: t(mark.header.key), explain: t(mark.header.explainKey, { name }) } : null });
  let sealedMark = sealLabels(contactSealChecking());
  // Verbergen / Tonen (L106): every person gets the control — a contact from the book, and a stranger who wrote
  // to me (a peer-graph row; hiding them puts them in the book, hidden). A bot does not: a bot is removed, not
  // hidden. `null` keeps the header without it.
  let hidden = (row && !row.isBot) ? row.hidden === true : null;
  // who you are in this thread (the persona this contact knows): the header's avatar, top right; read once, then painted
  let selfHere = null;
  // NKN FOR THIS PERSON (contactNkn.js): from the agent's one view; a pick goes through household.setNknChoice
  const nknPersona = personaOfContact(row);
  const nknPersonaArg = nknPersona && nknPersona !== 'default' ? { persona: nknPersona } : {};
  let nknHere = null;
  let nknAskClosed = false;
  const loadNknHere = async () => {
    let view = null;
    try { view = await rawCallSkill('household', 'getNknChoices', nknPersonaArg); } catch { view = null; }
    nknHere = contactNknState({ row, contactId, view });
  };
  await loadNknHere();

  // Phase 2 (C3 / the G18 fix): rehydrate the DURABLE thread on open so a reload
  // shows the conversation history (best-effort; ephemeral mode / no history → no-op).
  //
  // ALWAYS, not only when the in-memory thread is empty. One live turn used to suppress the whole
  // rehydrate, so a thread that had just received a message showed that message and hid its history —
  // and a reply you had just SENT to a post opened a thread without it (walked on a phone). Turns
  // carry the message id they were persisted under, so what is already on screen is merged, not
  // duplicated; a turn with no id (an older live push) is kept as it is.
  if (typeof circleContactChannel?.rehydrate === 'function') {
    try {
      const merged = await circleContactChannel.history(contactId, peerAddr);
      if (merged.length) {
        const seen = new Set(merged.map((m) => m.messageId).filter(Boolean));
        const notYetDurable = thread.messages.filter((m) => !m.messageId || !seen.has(m.messageId));
        thread.messages = merged.map((m) => ({
          origin: m.origin, text: m.text, messageId: m.messageId,
          ...(m.buttons ? { buttons: m.buttons } : {}),
          ...(m.replyTo ? { replyTo: m.replyTo } : {}),
          ...(m.file ? { file: m.file } : {}),
          ...(m.returned ? { returned: true } : {}),
          ...(m.held ? { held: m.held } : {}),   // a turn held after a refusal: what it could not keep (heldNote.js)
          ...offeringFieldsOf(m),   // a question about an offering, or its answer: the line above the words
        })).concat(notYetDurable);
      }
    } catch { /* best-effort — a rehydrate failure just shows an empty thread */ }
  }

  // the bot's skills, shown as in-thread quick actions. Tapping one (or
  // typing `/<skill> args`) DISPATCHES it to the bot via the registry
  // (sendA2ATask), distinct from a free-text conversational turn over the channel.
  const skills = circleContactSkills?.skillsFor?.(contactId) ?? [];

  let busy = false; let error = false;

  // Dispatch a named skill to this bot and append its reply.
  async function runSkill(skillId, args = {}) {
    error = false;
    thread.messages.push({ origin: 'user', text: `/${skillId}` });
    busy = true; rerender();
    try {
      const res = await circleContactSkills.callSkill(contactId, skillId, args);
      const text = replyTextFromResult(res);
      if (text) thread.messages.push({ origin: 'bot', text });
    } catch {
      error = true;
    } finally {
      busy = false; rerender();
    }
  }

  await refreshRelayKnown();
  // the "+" in this thread: the contact-scoped entries of the projector, each run as an op addressed to THIS contact
  const contactAttach = attachEntriesFor({ manifestsByOrigin: { basis: basisManifest }, scope: 'contact' });
  const onContactAttach = async (entry) => {
    let r = null;
    try { r = await rawCallSkill(entry.appOrigin ?? 'basis', entry.opId, { peer: peerAddr, contactId }); } catch (err) { r = { error: err?.message ?? String(err) }; }
    // the shared settle step: the sent file joins our side of the thread; a line only when the bubble cannot say it
    const { file, messageId, state, say } = await settleContactAttach(r, { channel: circleContactChannel, contactId, peerAddr, t });
    // the sent file's state goes on the same map every own bubble reads, so its chip paints as a typed turn's does
    if (file) { if (state) deliveryStateMap.set(messageId, state); thread.messages.push({ origin: 'user', text: '', messageId, file }); rerender(); }
    if (say) globalThis.alert?.(say);
  };
  // My own bubbles carry their delivery state off the SAME map the circle bubbles read (receipts land there too);
  // a change repaints that one chip in place, never the composer. Retry re-sends the same turn under the same id.
  const deliveryStateFor = (msgId) => deliveryStateMap.get(msgId);
  const deliveryReasonFor = (msgId) => deliveryStateMap.reasonOf(msgId);
  const onRetryDelivery = (msgId) => {
    const m = thread.messages.find((x) => x.messageId === msgId && x.origin === 'user' && !x.file);
    if (!m) return;   // a file retries through its own op; a turn that is not mine has nothing to retry
    if (thread.sendTo?.blocked) return;
    const { sent } = circleContactChannel.sendTurn({ peerAddr: thread.sendTo?.to ?? thread.peerAddr, threadId: contactId, text: m.text, messageId: msgId, floor });
    trackContactTurn({ messageId: msgId, sent, deliveryMap: deliveryStateMap }).catch(() => {});
  };
  const unsubscribeDelivery = deliveryStateMap.subscribe((msgId, state) => {
    // self-cleaning: once this thread is no longer the one on screen (a tab, another thread), the subscription ends itself
    if (_activeContactThread?.leave !== unsubscribeDelivery) { unsubscribeDelivery(); return; }
    if (!thread.messages.some((x) => x.messageId === msgId)) return;
    paintDeliveryChip(rootEl, msgId, state, { tr: t, onRetryDelivery, reason: deliveryStateMap.reasonOf(msgId), relayGaveUp: deliveryStateMap.relayGaveUpOf(msgId), bubbleClass: 'cc-cthread__bubble', metaClass: 'cc-cthread__meta' });
  });
  const rerender = () => renderContactThread(rootEl, {
    deliveryStateFor, deliveryReasonFor, deliveryRelayGaveUpFor: (msgId) => deliveryStateMap.relayGaveUpOf(msgId), onRetryDelivery,
    cannotWrite: !!thread.sendTo?.blocked,
    attachMenu: contactAttach, onAttachCommand: onContactAttach,
    // Rung 4: the ask-back bar and the share action ride the message list as button rows — the thread
    // renderer already knows buttons; the host decides what they do (onButtonTap below).
    name,
    inputValue: thread.draft ?? '',
    face,
    resolvePicture: resolveFace,
    // the remark on a question that could not go to the list, put away: off the stored turn, then off the screen
    onDismissNote: (m) => {
      circleContactChannel?.dismissNote?.(m.messageId)?.then?.((gone) => { if (gone) { delete m.held; rerender(); } })?.catch?.(() => {});
    },
    messages: (() => {
      const room = ensureNearbyRoom();
      const pending = room?.pendingReachFrom?.(thread.peerAddr);
      const extra = [];
      if (pending) extra.push({ origin: 'bot', text: t('circle.nearbyScreen.reach_ask_back', { name }), buttons: [
        { id: 'reach-back-yes', label: t('circle.nearbyScreen.reach_back_yes') },
        { id: 'reach-back-no', label: t('circle.nearbyScreen.reach_back_no') },
      ] });
      // a Nearby visit this person's card linked: 'earlier, in the room', kept on this device only
      let earlier = [];
      try { earlier = earlierRoomMessages(circleHouseholdAgent?.earlierInTheRoom?.(thread.peerAddr) ?? [], t); } catch { earlier = []; }
      return [...earlier, ...thread.messages, ...extra];
    })(),
    skills, busy, error, t,
    floor: floor ? { label: t('circle.contacts.presend_floor') } : null,
    sealed: sealedMark,
    contactId,
    hidden,
    onToggleHidden: async (next) => {
      try { await setContactHidden(contactId, next); } catch { error = true; rerender(); }
    },
    onOpenLens: () => { openContactLens(contactId, thread.name).catch(() => {}); },
    self: selfHere,
    deletedAt: row?.deletedAt ?? null,
    nkn: nknHere,
    nknAskClosed,
    onSetNkn: async (choice) => {
      const args = contactNknArgs({ contactId, choice, persona: nknPersona });
      if (!args) return;
      try { await rawCallSkill('household', 'setNknChoice', args); } catch { /* the view below says what holds */ }
      await loadNknHere();
      rerender();
    },
    onCloseNknAsk: () => { nknAskClosed = true; rerender(); },
    onOpenPoints: () => showConnectionPoints(),
    // DELETE (L114): hide + leave the pair circle, asked first — the confirm is the undo
    onDelete: hidden === null ? null : () => { deleteContactWithConfirm(contactId, thread.name).catch(() => {}); },
    onBack: showContacts,
    onSkillTap: (sk) => runSkill(sk.id),
    onButtonTap: async (b, _m, ev) => {
      const room = ensureNearbyRoom();
      if (b?.id === 'reach-back-no') { room?.settleReach?.(thread.peerAddr); rerender(); return; }
      if (b?.id === 'reach-back-yes') {
        // the click itself goes down with it: sharing back how to reach me happens only from a press here
        const r = await room?.shareReach?.(thread.peerAddr, { wantBack: false, press: { trigger: 'reach-back-yes', event: ev ?? null } });
        const said = reachShareNotice(r);   // shared, or why not (a refused share is said, never silent)
        if (r?.ok) room?.settleReach?.(thread.peerAddr);
        if (said) thread.messages.push({ origin: r?.ok ? 'user' : 'bot', text: nearbyNoticeText(said, t) });
        rerender();
      }
    },
    onSend: async (text) => {
      thread.draft = '';   // the draft went out with this (or was replaced by what they typed)
      // `/skill args` → dispatch as a skill; otherwise a conversational turn.
      if (text.startsWith('/')) {
        const sp = text.slice(1).indexOf(' ');
        const skillId = sp === -1 ? text.slice(1) : text.slice(1, sp + 1);
        const rest = sp === -1 ? '' : text.slice(sp + 2).trim();
        if (skills.some((s) => s.id === skillId)) { await runSkill(skillId, rest ? { text: rest } : {}); return; }
      }
      // The id the turn is PERSISTED under rides the bubble, so reopening the thread merges the
      // durable copy onto this one instead of showing the message twice.
      // The echo is what LEFT the device: with a floor, the redacted text.
      // The bubble carries the send's state from here on (pending → the verdict; a receipt moves it further):
      // no "versturen…" line under the list and no error line — the chip says it, and a tap on it retries.
      let turn;
      if (thread.sendTo?.blocked) { rerender(); return; }   // the line says why; nothing leaves
      try { turn = circleContactChannel.sendTurn({ peerAddr: thread.sendTo?.to ?? thread.peerAddr, threadId: contactId, text, floor }); }
      catch { error = true; rerender(); return; }   // the turn never got an id: nothing is on screen to carry a state
      thread.messages.push({ origin: 'user', text: turn.text, messageId: turn.messageId });
      rerender();
      await trackContactTurn({ messageId: turn.messageId, sent: turn.sent, deliveryMap: deliveryStateMap });
    },
  });
  _activeContactThread?.leave?.();   // the thread this one replaces stops listening to the map
  _activeContactThread = { contactId, rerender, leave: unsubscribeDelivery, setHidden: (h) => { if (hidden !== null) { hidden = h; rerender(); } } };
  _banner?.recheck();   // a banner for this thread has said its piece (shared driver)
  rerender();
  // who you are here (a person's thread only): read once, then the header paints it, while this thread is still on screen
  if (hidden !== null) {
    contactThreadSelfFor({ callSkill: rawCallSkill, row: row ?? { webid: contactId }, t })
      .then((s) => { selfHere = s; if (_activeContactThread?.contactId === contactId) rerender(); }).catch(() => {});
  }
  // Opening the thread is reading it: the seen-mark moves to now, and the row's count is gone next time.
  readMarks.markContact(contactId, _contactUnread[contactId]?.unreadIds ?? []).catch(() => {});   // …read on every device
  contactSeen.mark(contactId, Date.now()).then(() => { if (_contactUnread[contactId]) _contactUnread[contactId].unread = 0; }).catch(() => {});
  // …and it acknowledges a rename: the "was: …" line under the row clears once you have been in the thread.
  contactNames.seen(contactId, name).catch(() => { /* the marker is a courtesy */ });
  // The seal status is async (it may read shared circles' rosters): painted once it is known, if this thread is still
  // the open one. No resolution here, or a read that failed, is the weaker case: silence means the strong one.
  const paintSeal = (mark) => {
    if (_activeContactThread?.contactId !== contactId) return;   // the participant has moved on
    sealedMark = sealLabels(mark);
    rerender();
  };
  // the shared follower: the read's answer, or the weaker line when it fails or does not land within the register's wait
  followContactSeal({ statusFor: _peerAgent?.contactSeal?.statusFor, peerAddr, contactId, paint: paintSeal });
}

// #13 — pull human-readable text out of a remote-skill result (the channel's
// sendTask resolves to the A2A Task's `{ parts }`; a part is `{ text }` or a
// string). Falls back to a JSON string so nothing is silently dropped.
function replyTextFromResult(res) {
  if (res == null) return '';
  if (typeof res === 'string') return res;
  if (typeof res.text === 'string') return res.text;
  const parts = Array.isArray(res.parts) ? res.parts : null;
  if (parts) {
    const text = parts.map((p) => (typeof p === 'string' ? p : p?.text ?? '')).filter(Boolean).join('\n');
    if (text) return text;
  }
  try { return JSON.stringify(res); } catch { return ''; }
}

// S1 #3 — inbound handler for a bot reply (contact-reply) AND a peer DM
// (contact-msg). Routes by threadId when echoed, else by the sender address (==
// the contactId for a native peer); appends the other party's bubble and
// re-renders if that thread is on screen. For a brand-new thread (someone DMs you
// first), resolves their display name from the merged directory, best-effort.
function onContactReply({ contactId: keyedBy, fromAddr, threadId, text, buttons, messageId, replyTo, ts, file, held, offeringAsk, offeringAnswer }) {
  // The PERSON, when the caller resolved one (Frits 2026-09-03: threads are keyed by identity, so the
  // same peer arriving over a second route joins the thread you already have with them). A bot reply
  // still routes by its echoed threadId; an unresolved sender still falls back to their address.
  const contactId = keyedBy
    ?? ((threadId && contactThreads.has(threadId)) ? threadId : fromAddr);
  const painted = paintContactTurn({ contactId, fromAddr, origin: 'bot', text, buttons, messageId, replyTo, file, ts, held, offeringAsk, offeringAnswer });
  // Phase 2 (C3 / the G18 fix): persist the inbound turn so the thread is durable
  // in BOTH directions (dedup on messageId is shared with sendTurn's outbound). Persisting is also
  // what hands the turn to my OTHER DEVICES, so their thread reads the same as this one.
  // …and the persist decides whether THIS turn brought a hidden contact back: the bubble then carries the marker.
  try {
    circleContactChannel?.persistInbound?.({ contactId, fromAddr, text, buttons, messageId, replyTo, ts, file, held, offeringAsk, offeringAnswer })
      ?.then?.((r) => {
        if (r?.returned && painted) { painted.returned = true; if (_activeContactThread?.contactId === contactId) _activeContactThread.rerender(); }
        if (!r?.deduped) noteNewContactTurn(contactId, 'bot');
      })
      ?.catch?.(() => {});
  } catch { /* best-effort — durability never blocks the live render */ }
}

// A turn one of MY OWN DEVICES carried here (the sender was verified as mine before this runs). The
// channel decides which of its two persist paths a fanned turn takes and tells us which side of the
// conversation it is; this only paints, and only when the turn is genuinely new — a device that
// already holds the turn must not grow a second bubble for it.
async function onOwnDeviceContactTurn(wire) {
  const landed = await circleContactChannel.applyOwnDeviceTurn(wire);
  if (landed.deduped) return;
  paintContactTurn({
    contactId: landed.contactId,
    fromAddr:  landed.fromAddr ?? landed.peerAddr,
    origin:    landed.origin,
    text: landed.text, buttons: landed.buttons, messageId: landed.messageId,
    replyTo: landed.replyTo, file: landed.file, returned: landed.returned, ts: landed.ts,
    held: landed.held, offeringAsk: landed.offeringAsk, offeringAnswer: landed.offeringAnswer,
  });
  noteNewContactTurn(landed.contactId, landed.origin);   // stored already (the channel persisted before answering)
}

// The render half every arriving turn shares: put the bubble in its thread, paint if that thread is
// on screen, and give a thread nobody has named yet a real name when the directory can supply one.
function paintContactTurn({ contactId, fromAddr, origin, text, buttons, messageId, replyTo, file, returned, ts, held, offeringAsk, offeringAnswer }) {
  let thread = contactThreads.get(contactId);
  const isNew = !thread;
  if (isNew) { thread = { name: contactId, peerAddr: fromAddr, messages: [] }; contactThreads.set(contactId, thread); }
  // `file` — a received peer-wire file (photo, document) rides the turn; the thread is its durable home.
  // `returned` — this turn brought a hidden contact back; the renderer paints the marker above it.
  const bubble = { origin, text, buttons, messageId, ...(replyTo ? { replyTo } : {}), ...(file ? { file } : {}), ...(returned ? { returned: true } : {}), ...(held ? { held } : {}), ...offeringFieldsOf({ offeringAsk, offeringAnswer }) };
  thread.messages.push(bubble);
  if (_activeContactThread?.contactId === contactId) {
    _activeContactThread.rerender();
    contactSeen.mark(contactId, Date.now()).catch(() => {});   // read as it arrives
    // …on every device of mine too (marked with when it was SENT, the same everywhere); my own turns are no news
    if (messageId && origin !== 'user') readMarks.markContact(contactId, [{ id: messageId, at: typeof ts === 'number' ? ts : Date.now() }]).catch(() => {});
  }
  // Resolve a friendlier name for an unsolicited inbound thread (fire-and-forget).
  if (isNew) {
    loadAllContacts()
      .then((rows) => {
        const row = rows.find((c) => c.contactId === contactId);
        if (row?.name && row.name !== contactId) {
          thread.name = row.name;
          if (_activeContactThread?.contactId === contactId) _activeContactThread.rerender();
        }
      })
      .catch(() => {});
  }
  return bubble;
}

// The circles' seen-marks (`basis.circleSeenAt`), held by the shared `createCircleSeenMarks`: sealed at rest, loaded when
// the content key arrives, `null` ("not known yet": no unread counts) until then; an open before the load is applied to
// the loaded map, never written over it (ledger L1085). The synchronous readers below read the in-memory copy.
// The circles list repaints where it is showing (no open circle, the circles tab), and is painted at its next visit
// otherwise: one line for every change the list shows (a seen mark, a landed line, a store it cannot read, a name).
function repaintLauncherIfShown() {
  // SHOWING means the list is what the root holds now, not only "circles tab, no circle open": a screen opened from
  // the circles tab (share my contact) paints into the same root (`launcherIsShowing`, the share walk 2026-11-29)
  if (!launcherIsShowing(rootEl, { activeCircle: getActiveCircle(), activeTab: _activeTab })) return;
  try { paintLauncher(); } catch { /* the next visit paints it */ }
}
const circleSeenMarks = createCircleSeenMarks(circleSeenMarksIo(globalThis.localStorage));
const readSeenAt = () => circleSeenMarks.current();
circleSeenMarks.subscribe(() => {
  _vandaagHead?.invalidate();   // Vandaag's "circles with news" counts what is not yet seen
  _mijHead?.invalidate();       // …and Mij's unread reading
  repaintLauncherIfShown();
});
// …and a LINE THAT LANDS while the circles list is on screen (shared rule: subscribeTileChanges, mobile alike): the tile
// shows it and its count at once. `onCircleStored` repaints only an OPEN circle; with the list showing nothing did.
subscribeTileChanges(eventLog, () => {
  repaintLauncherIfShown();
});
onShellContentSeal(() => {
  circleSeenMarks.load().catch(() => {});
  refreshContactUnread().then(repaintContactBadge).catch(() => {});   // the contact marks are known now too
});
// …and on LEAVING a circle too: what happened while you were inside is not news on the launcher (one rule, both shells).
subscribeActiveCircle(seenOnLeave((id) => {
  circleSeenMarks.open(id).catch(() => {});
  readMarks.markCircleFrom({ events: eventLog.query({ excludeMuted: true }), circleId: id, myRefs: unreadMyRefs }).catch(() => {});
}));
// Whose lines are MINE for the unread count: 'me' (local stamps) and every address this person's devices speak as —
// refreshed when the agent is up and on every launcher visit (`ownAddresses`, the one source the Contacts filter reads).
let unreadMyRefs = ['me'];
// WHAT THE PERSON READ ON ANY OF THEIR DEVICES (`readMarks.js`): the one read set the tiles, Vandaag and the contact
// badges test; opening a circle or a conversation adds to it. Refreshed when the agent is up and when a sibling's marks land.
const readMarks = createReadMarks({
  callSkill: (...a) => rawCallSkill(...a),
  onChange: () => { _vandaagHead?.invalidate(); _mijHead?.invalidate(); },
});
function refreshUnreadMyRefs() {
  Promise.resolve(_peerAgent?.ownAddresses?.()).then((a) => {
    if (Array.isArray(a)) unreadMyRefs = ['me', ...a.filter((x) => typeof x === 'string' && x)];
  }).catch(() => { /* the last known set still serves */ });
}

// Chat ↔ Screen pill: per-circle preference persists in
// localStorage so the user lands back in whichever mode they last used
// for that circle.
//
// §4 — when the member has NO saved override for this circle yet, the
// landing surface is the admin's `policy.view` front door
// (defaultViewModeFromPolicy): 'screen' → screen, 'chat'/'cross-stream'
// → chat.  Once the user flips the pill, their choice persists and wins.
const VIEW_MODE_KEY = storageName('circleViewMode');
function readViewMode(id, policy = null) {
  try {
    const raw = window.localStorage.getItem(VIEW_MODE_KEY);
    const map = raw ? JSON.parse(raw) : {};
    const saved = map?.[id];
    // clamped to what the alpha paints: a mode saved before the cut (or a policy front door) opens as chat
    if (saved === 'screen' || saved === 'chat') return alphaViewMode(saved);
    return alphaViewMode(defaultViewModeFromPolicy(policy));
  } catch { return alphaViewMode(defaultViewModeFromPolicy(policy)); }
}
function writeViewMode(id, mode) {
  try {
    const raw = window.localStorage.getItem(VIEW_MODE_KEY);
    const map = raw ? JSON.parse(raw) : {};
    map[id] = mode;
    window.localStorage.setItem(VIEW_MODE_KEY, JSON.stringify(map));
  } catch { /* quota / disabled */ }
}

// β.5 — pinned + muted maps cached at the launcher level so the host
// can re-render without an async round-trip when the user toggles a
// pin/mute from the per-tile menu.  Refreshed in `refreshLauncherPins`
// and `refreshLauncherMutes` (both fire-and-forget on launcher entry).
let launcherPinnedMap = {};
let launcherMutedMap  = {};
// OPBERGEN (Frits 2026-09-24): the person's put-away marks, off the registry records (carried between devices)
let launcherSights    = {};
async function refreshLauncherSights() {
  try { launcherSights = (await _peerAgent?.circleSights?.()) ?? {}; } catch { launcherSights = {}; }
}
/** Put a circle away, or take it out — the agent's one act (registry mark + the carry), then repaint. */
async function onPutAwayCircle(circleId, putAway) {
  try { await _peerAgent?.setCircleSight?.(circleId, putAway); } catch { /* the launcher keeps what it had */ }
  await refreshLauncherSights();
  paintLauncher();
}

async function refreshLauncherPins() {
  try { launcherPinnedMap = await pinStore.get(); }
  catch { launcherPinnedMap = {}; }
}
async function refreshLauncherMutes() {
  const next = {};
  for (const c of circlesCache) {
    try {
      const o = await overrideStore.get(c.id);
      if (o?.chatOff) next[c.id] = true;
    } catch { /* skip */ }
  }
  launcherMutedMap = next;
}

/**
 * A stable fingerprint of the pin + mute state the launcher last drew.
 *
 * Exists so `showLauncher` can tell "the background refresh found something new" from "the background
 * refresh confirmed what is already on screen" — because the second one must NOT rebuild the tiles under
 * the user's finger. Keys sorted, so map insertion order cannot fake a change.
 */
function launcherPinMuteSignature() {
  const keys = (m) => Object.keys(m ?? {}).filter((k) => m[k]).sort().join(',');
  const away = Object.keys(launcherSights ?? {}).filter((k) => launcherSights[k]?.putAway === true).sort().join(',');
  return `${keys(launcherPinnedMap)}|${keys(launcherMutedMap)}|${away}`;
}

// β.5 — paint the launcher tiles (previews + pin/mute/proposal state). PURE render, no async
// re-scheduling — so it's safe to call from the pins/mutes refresh `.then` WITHOUT re-entering
// showLauncher (which would re-schedule that refresh and loop forever; that infinite re-render
// starved the main thread and hung the headless e2e, 2026-06-11).
let _bootFailure = null;   // the agent boot's error, if it died — painted on the launcher
// A save refused because the value it would replace could not be opened (L1115): said on the launcher, once heard.
let _storedRefusal = false;
let _storedRefusalSaid = false;   // said once a session: dismissed, it does not come back
// DATA THIS DEVICE KEEPS BUT CANNOT READ: a store that could not read what it holds keeps it and refuses every save
// over it; the launcher says so (the one shared notice), repainted whenever the register changes.
onNotReadableChange(() => {
  repaintLauncherIfShown();
});

onStoredValueRefused(() => {
  if (_storedRefusal || _storedRefusalSaid) return;
  _storedRefusal = true;
  repaintLauncherIfShown();
});

/**
 * The circles this device is in CHANGED underneath the launcher — an enrol offer consumed, a sibling's circle carried
 * in: re-read the list and, when the launcher is what the person is looking at, repaint it. Without this a freshly
 * enrolled device showed none of its circles until a reload (found 2026-09-24 by the own-devices browser walk).
 */
// The invite that is open now (one at a time), so a membership change can bring its count and newcomers up to date.
let _openInvite = null;
async function refreshOpenInvite() {
  const o = _openInvite;
  if (!o || !o.overlay?.isConnected) { _openInvite = null; return; }
  const { used, max, members } = await readInviteUsage({ callSkill: rawCallSkill, circleId: o.circleId });
  if (o.usedEl && typeof used === 'number' && typeof max === 'number') o.usedEl.textContent = t('circle.invite.uses_left', { used, max });
  o.joinedEl.textContent = joinedSince(o.before, members, t).join(' ');
}

async function circlesChangedUnderneath() {
  refreshOpenInvite().catch(() => { /* the invite keeps what it said */ });
  try { circlesCache = await loadLauncherCircles(); } catch { return; }
  _vandaagHead?.invalidate();   // Vandaag reads over this list: a circle that came or went changes what it shows
  // repaint only the circles list it changes, and only when it is the tab showing (not over Vandaag, Contacten, Mij)
  if (getActiveCircle() == null && _activeTab === 'circles') { try { await refreshLauncherSights(); paintLauncher(); } catch { /* the next visit paints it */ } }
}

// A membership change landed: the open circle's members and the circles list are read again, once per burst (phone alike).
const membershipReads = createShellReads((ids) => {
  for (const circleId of ids) pullRosterForCircle({ circleId }).catch(() => { /* best-effort */ });
  return circlesChangedUnderneath();
});

function paintLauncher() {
  // project the EventLog into per-circle previews; tiles show a
  // chat-style subtitle + unread badge when there's recent activity.
  const previews = buildTilePreviews({
    events:  eventLog.query({ excludeMuted: true }),
    circles: circlesCache,
    seenAt:  readSeenAt(),
    myRefs:  unreadMyRefs,
    // a landed item's subtitle names its kind in words
    t,
    // read on another of my devices: not news here either
    readIds: readMarks.ids(),
  });
  // only a caught-up list becomes the kept picture (phone parity)
  if (mayKeepPicture({ caughtUp: _circlesKnown })) {
    keptCirclesStore.keep(tileCircles(circlesShown()).map((c) => keptCircleRow(c, previews?.[c.id], { pinned: !!launcherPinnedMap?.[c.id] })).filter(Boolean), { caughtUp: _circlesKnown }).catch(() => {});
  }
  // β.5 — per-tile context menu handlers (pin / mute / settings / leave).
  renderCircleLauncher(rootEl, {
    // the circles of the selves ticked in the header; the help circle's door is in Contacten. A circle being left is
    // marked at PAINT time, so a reload that started before the mark was set cannot paint it away
    circles: tileCircles(withLeavingMarks(circlesShown(), leavingCircles)),
    removedCircles: removedCirclesCache,
    previews,
    proposals: launcherProposals,
    pinnedMap: launcherPinnedMap,
    mutedMap:  launcherMutedMap,
    bootFailure: _bootFailure,
    storedRefusal: _storedRefusal,
    storeNotice: storeNoticeView(notReadableStores(), t),
    onDismissStoredRefusal: () => { _storedRefusal = false; _storedRefusalSaid = true; try { paintLauncher(); } catch { /* the next visit */ } },
    onRetryBoot:  () => window.location.reload(),
    onStartOver:  () => openStartOverPage(),
    t,
    onOpenCircle: showDetail,
    // the one "+ Add" and its window (manifest `addWindows`): "Make a circle", "I have an invitation"
    addWindow:    addWindowFor(basisManifest, 'circles'),
    onAddRow:     runAddRow,
    onInvite:     (id) => showCircleInvite(id),
    onPin:        onPinCircle,
    onMute:       onMuteCircle,
    onSettings:   (id) => showSettings(id),
    onLeave:      onLeaveCircle,
    // OPBERGEN — what is out of sight folds away; the kring opt-out is this device's value of the same fact
    sights:       launcherSights,
    kringOn:      (id) => makeSyncSelection({ getParamValue: (k) => _peerAgent?.getParamValue?.(k) }).kringOn(id),
    onPutAway:    onPutAwayCircle,
  });
}

function showLauncher() {
  setActiveCircle(null);
  refreshUnreadMyRefs();
  try { sessionStorage.removeItem(storageName('activeCircle')); } catch { /* ignore */ }
  // β.1 — Stream/Availability/Hop/Nearby/My-things buttons are gone from the launcher; those surfaces
  // are reachable via the Screens + Mij tabs. The `show*` functions stay defined below.
  paintLauncher();
  showTabBar('circles');
  // Refresh proposal counts in the background so the next launcher render shows yellow badges where
  // consensus is waiting. Async so the first paint isn't blocked.
  refreshLauncherProposals();
  // β.5 — pull fresh pin + mute state, then RE-PAINT (not re-enter showLauncher — see paintLauncher)
  // so a just-toggled state shows immediately, without looping.
  //
  // …but ONLY when it would change something. `paintLauncher` wipes the tile DOM (`innerHTML = ''`), and a
  // browser `click` needs mousedown and mouseup on the SAME element — so a tap that straddled this second
  // paint was silently lost, and the user clicked again. That is web's half of the two-taps-to-open bug
  // (mobile's is the reload blanking the list; same shape, different mechanism). Nothing is lost by
  // skipping: the state we just read is the state the first paint already drew.
  const before = launcherPinMuteSignature();
  Promise.all([refreshLauncherPins(), refreshLauncherMutes(), refreshLauncherSights()])
    .then(() => {
      if (getActiveCircle() != null || _activeTab !== 'circles') return;   // the person moved on: paint nothing over it
      if (launcherPinMuteSignature() === before) return;   // nothing changed → do not rebuild under a press
      paintLauncher();
    })
    .catch(() => { /* tolerate */ });
}

// β.5 — toggle pin state + refresh the launcher so the tile reflows
// (pins float to the top of their section).
async function onPinCircle(id) {
  try { launcherPinnedMap = await pinStore.toggle(id); }
  catch { /* keep cache; stale UI is fine */ }
  if (getActiveCircle() == null) showLauncher();
}

// β.5 — toggle the per-circle chatOff override (the mute field already
// exists in DEFAULT_MEMBER_OVERRIDE / mergeMemberOverride).  No new
// substrate added; mute is *exposed* here, not invented.
async function onMuteCircle(id) {
  try {
    const cur = await overrideStore.get(id);
    await overrideStore.update(id, { chatOff: !cur.chatOff });
  } catch { /* tolerate */ }
  await refreshLauncherMutes();
  if (getActiveCircle() == null) showLauncher();
}

// β.5 — Leave circle: confirm, then dispatch `/leave-group` via the
// raw callSkill seam (the pinboard op `leaveGroup` already exists in the
// substrate; the slash-command name maps to that op in the chat shell).
async function onLeaveCircle(id, circle) {
  const name = circle?.name ?? id;
  const ok = (typeof globalThis.confirm === 'function')
    ? globalThis.confirm(t('circle.tile.menu.leave_confirm', { name }))
    : true;
  if (!ok) return;
  // leaving PRUNES this circle on this device: the substrate leave, then unbind every member's
  // per-circle address and drop the circle's authorize snapshot. Until 2026-08-02 leaving pruned
  // nothing, so a circle you had left still held a live list of who may speak to you.
  // the relay a left circle rode stops receiving its registration, and learns nothing else.
  // Passed in as the shell's own step: it needs a transport handle, the one thing that genuinely
  // differs per shell.
  try {
    const left = await leaveCircleLocally({
      agent: _peerAgent, callSkill: rawCallSkill,
      circleId: id,
      unregister: () => unregisterCircleAddressesOnRelays({
        relays: _peerAgent?.relays?.list?.() ?? [], relaysOf: (cid) => _peerAgent?.relaysFor?.(cid) ?? null, circleIds: [id],
        circleAddressFor: (cid) => _peerAgent?.circleAddressFor?.(cid) ?? null,
      }),
    });
    if (left?.forwarded) leavingCircles.set(id, { held: left.held === true });
  } catch (err) {
    console.warn('[circleApp] leaveGroup failed:', err?.message ?? err);
  }
  try { circlesCache = await loadLauncherCircles(); }
  catch { /* keep cache */ }
  // Drop the pin if the circle is gone — the map otherwise keeps a
  // dangling key that the partition would happily filter out anyway,
  // but cleanup keeps storage tidy.
  try {
    const cur = await pinStore.get();
    if (cur[id]) { await pinStore.toggle(id); launcherPinnedMap = await pinStore.get(); }
  } catch { /* tolerate */ }
  // left from inside the circle (its admin panel) too: the open page would show a circle the person is no longer in
  if (whereLeaveLands({ leftCircleId: id, openCircleId: getActiveCircle() }) === 'circles') showLauncher();
}

// per-circle pending-admin-action counts. The
// launcher's voorstellen badge surfaces the SUM of pending proposals
// (multi-admin consensus) + pending agent-add requests:
// both shapes wait for the same admins, so collapsing them into one
// "needs your attention" badge keeps the launcher legible.
let launcherProposals = {};
let launcherGov = null;   // the shell's governance binding, built once for the badge's read
const refreshLauncherProposals = createProposalCounts({
  circleIds: () => circlesCache.map((c) => c.id),
  countFor: async (id) => {
    // the shared read the phone's launcher uses too (its roster, its kept closes): never a fold of the shell's own
    const votes = govShellRail ? await openPolicyProposals(launcherGov ??= shellGovernance(), id).then((r) => r.proposals.length, () => 0) : 0;
    return votes + await Promise.resolve(agentRequestStore.countPending(id)).catch(() => 0);
  },
  onCounts: (counts) => {
    launcherProposals = counts;
    // a background count: repaint the circles list only when it is the tab showing
    if (getActiveCircle() == null && _activeTab === 'circles') showLauncher();
  },
});
refreshLauncherProposals.follow(eventLog);   // a proposal or a vote that lands

// Nearby screen on web. mDNS isn't live in the browser
// (substrate path is mobile-only today), so peers stay [] and the
// screen renders an honest empty state + the user's own published
// skills footer so they can see what others would see.
// Nearby, driven by the shared controller (same brain as mobile — invariant 2).
//
// Web has no discovering transport today, so the surface is EMPTY rather than absent: the controller sees
// no transports, reports `unavailable`, and the screen says so. That is the honest render — an empty room
// and "this device cannot find others" are different facts, and only one of them is true here.
//
// The controller is torn down on leaving. Nothing is being announced on web yet, but wiring close() now
// means the day a browser transport appears, navigating away already stops it.
let nearbyScreen = null;

// ── Connection points (Nearby step I) ───────────────────────────────────────
// Hydrated once and kept: the list is device state, not screen state, so `addFromJoin` from a redeem can
// land whether or not the screen is open.
let connectionPointsStore = null;

function getConnectionPoints() {
  if (connectionPointsStore) return connectionPointsStore;
  const io = localStorageConnectionPointsIo();
  connectionPointsStore = createConnectionPoints({ initial: io.load(), save: (v) => io.save(v) });
  // Non-destructive: the old single-url key still drives what boot connects to, so this seeds the list
  // from it rather than replacing it — and marks it live, because it IS this device's connection.
  try { adoptExistingRelay({ relayUrl: CIRCLE_RELAY_URL, points: connectionPointsStore }); }
  catch { /* best-effort */ }
  return connectionPointsStore;
}

/** The relay urls a circle recorded (pods are not relays). Read live from the shared store. */
function relayUrlsForCircle(circleId) {
  try { return circleRelayUrls(getConnectionPoints().list(), circleId); } catch { return []; }
}
/** Every adopted relay point besides the primary — what boot dials in addition (2026-09-08). */
function extraRelayUrlsAtBoot() {
  try { return bootRelayUrls({ stored: CIRCLE_RELAY_URL, list: getConnectionPoints().list() }).filter((u) => u !== CIRCLE_RELAY_URL); }
  catch { return []; }
}
/** The relays this device is on right now — the primary and the ones its circles ride. */
function connectedRelayUrls() {
  try {
    const live = _peerAgent?.relays?.list?.().map((r) => r.url) ?? [];
    return live.length ? live : (CIRCLE_RELAY_URL ? [CIRCLE_RELAY_URL] : []);
  } catch { return CIRCLE_RELAY_URL ? [CIRCLE_RELAY_URL] : []; }
}

function showConnectionPoints() {
  hideTabBar();
  const store = getConnectionPoints();
  let removing = null;
  let addError = null;
  // NKN on this screen (contactNkn.js `nknSettingsState`): this profile always, my own devices; from the agent's one view
  let nkn = null;
  const loadNkn = async () => {
    let view = null;
    try { view = await rawCallSkill('household', 'getNknChoices', {}); } catch { view = null; }
    nkn = nknSettingsState(view);
  };
  const onSetNkn = async (scope, choice) => {
    const args = nknSettingsArgs({ scope, choice });
    if (!args) return;
    try { await rawCallSkill('household', 'setNknChoice', args); } catch { /* the view below says what holds */ }
    await loadNkn();
    draw();
  };
  loadNkn().then(() => draw()).catch(() => {});

  // each point's circles: the ones recorded at a join AND the ones riding it now (one answer with the recovery file).
  // The "Carries:" line and the remove warning both read THIS list (L1405).
  const shownPoints = () => withRiddenCircles(store.list(), {
    circleIds: (circlesCache ?? []).map((c) => c?.id).filter(Boolean),
    relays: _peerAgent?.relays?.list?.() ?? [], relaysOf: (cid) => _peerAgent?.relaysFor?.(cid) ?? null,
  });
  const draw = () => renderConnectionPoints(rootEl, {
    points: shownPoints(),
    // the "Carries:" line names each circle (pointCarriesLine), from the names this device's circle list holds
    nameOf: (cid) => (circlesCache ?? []).find((c) => c?.id === cid)?.name ?? null,
    t, removing, addError, nkn, onSetNkn,
    // The LIVE list decides what each row says. The store remembers points; only the agent knows which of
    // them have a socket right now, and since 2026-09-08 that is several at once.
    relays: _peerAgent?.relays?.list?.() ?? [],
    agentUp: !!_peerAgent,
    onBack: () => showMyData({ group: 'connection' }),
    onAdopt: (url) => { store.adopt(url); draw(); },
    // Ask before removing: the impact report is the point of this screen.
    onRemove: (url) => { removing = { url, ...store.impactOfRemoving(url, shownPoints()) }; draw(); },
    onCancelRemove: () => { removing = null; draw(); },
    // Removing DISCONNECTS. Leaving the socket open on a point the person just deleted is the list
    // claiming one thing while the transport does another — the disagreement this screen exists to end.
    onConfirmRemove: (url) => {
      store.remove(url); removing = null; draw();
      // the removed point was the saved relay setting: empty it, or the device still "knows" a relay it was told to forget
      const forget = removingForgetsRelaySetting({ url, saved: localStorageRelayIo().load() }) ? saveRelaySetting(null) : null;
      Promise.all([forget, Promise.resolve(_peerAgent?.relays?.remove?.(url))])
        .catch(() => { /* the point is gone either way */ })
        // "nobody can reach you" follows: the agent's one view is read again
        .then(() => loadNkn()).then(() => draw()).catch(() => {});
    },
    onAdd: (url) => { addRelayByHand(url, store, draw).then(() => loadNkn()).then(() => draw()).catch(() => {}); },
  });
  draw();

  /** Record it, then dial it. Both halves are reported: a point that is listed but not connected is a
   *  different (and recoverable) state from one that was never accepted at all. */
  async function addRelayByHand(url, pointsStore, redraw) {
    // the one way a point is taken up by hand (shared: connectionPoints.js `takeUpPointByHand`): listed, then with no
    // relay yet it becomes the relay (saved, dialled as the primary, the circle addresses registered on it), else it is
    // added beside it
    const r = await takeUpPointByHand(url, { ...pointTakeUp(), points: pointsStore }, { onListed: () => { addError = null; redraw(); } });
    addError = r.errorKey;
    redraw();
  }
}

function showNearby() {
  if (!isAlphaTab('nearby')) { showTabBar(ALPHA_FALLBACK_TAB); return; }   // hidden in the alpha (alphaSurface.js)
  // the name the room shows ("Je verschijnt hier als …"): read once per open; a later paint picks it up
  Promise.resolve(rawCallSkill('pinboard', 'getMyProfile', {})).then((p) => {
    _nearbyHandle = p?.entry?.handle ?? null;
    if (nearbyScreen) draw(nearbyScreen.model());   // still open: paint the name
  }).catch(() => {});
  showTabBar('nearby');
  closeNearby();

  // Web has no mesh agent today, so both are null and the controller reports `unavailable` — which is the
  // point: an empty room and "this device cannot find others" are different facts. When a browser transport
  // lands, it is these two lines that change and nothing else.
  const mesh = null;
  // whether the room self chose a level: until it did, the device is never announced (read below, async)
  let roomLevelSet = false;
  // the first open on this device: the introduction's Nearby words under the title, for this open (marked seen at once)
  let firstOpenIntro = null;
  onboardingFlags.isNearbyIntroSeen().then((seen) => {
    firstOpenIntro = nearbyFirstOpenIntro({ seen });
    if (!firstOpenIntro) return;
    onboardingFlags.markNearbyIntroSeen();
    if (nearbyScreen) draw(nearbyScreen.model());
  }).catch(() => {});
  nearbyScreen = createNearbyScreen({
    ...(ensureNearbyRoom()?.screenDeps() ?? {}),
    // an ask is weighed against THE ROOM SELF's drivers (on this device, never sent); the shared-skills line shows its offerings
    getDrivers: () => (_nearbyIdentity ? _nearbyIdentity.getDrivers() : Promise.resolve({})),
    mySkills:   () => _nearbyIdentity?.mySkills() ?? [],
    roomLevel:  () => (_nearbyIdentity ? _nearbyIdentity.level() : Promise.resolve('none')),   // `none` sends no card
    levelChosen: () => roomLevelSet,
    allows:             readNearbyAllows(),   // per device, kept across opens
    control:            mesh?.discoverability ?? null,
    subscribeToPeers:   mesh?.nearbyPeers ? (fn) => mesh.nearbyPeers.subscribe(fn) : null,
    subscribeToNetwork: (fn) => subscribeToNetworkChange(fn),
    t,
    // Only what this host can carry out; `request-join` needs the ask/invite exchange (Nearby F + H).
    supportedActions:   ['invite-to-circle', 'open-shared-circle'],
    // an offer for a circle this browser is in says so and opens it (the view is drawn fresh each time it opens)
    isInCircle: (id) => (circlesCache ?? []).some((c) => c?.id === id),
    onError: (err, phase) => console.warn(`[nearby] ${phase}:`, err?.message ?? err),
  });

  // Composer + last-action notice are view state, not model state — the controller is about the room, not
  // about whether this browser currently has a text box open.
  let composing = false;
  let notice = null;
  let lastAsk = null;
  let roomLevel = null;   // the room self's level, read from its disclosure (re-read when the self changes)
  let wizard = null;      // the first-time wizard while it is open: `{step, notice}` (`nearbyWizardPress` moves it)
  // which self the level is for: null while the room still asks who enters
  const roomSelfId = () => { const s = nearbyRoomSelfNow().self; return s?.asking ? null : (s?.id ?? null); };
  const markAsked = (id) => { try { localStorage.setItem(`${storageName('nearbyAsked')}${id}`, '1'); } catch { /* best-effort */ } };
  const changeLevel = async (v) => {
    const id = roomSelfId();
    const w = await _nearbyIdentity?.setLevel?.(v);
    if (!w?.ok) { notice = { key: 'level_not_set' }; draw(nearbyScreen.model()); return; }
    roomLevel = v;
    roomLevelSet = true;
    nearbyScreen.levelChanged();   // chosen now: announced, unless the person went quiet
    if (id) markAsked(id);   // a chosen level answers the first-time question too
    // "Handle" with no handle set announces nothing and looks identical to "Nobody". The binding
    // reports the label it actually sent, so say so rather than leaving the person to guess.
    const r = await ensureNearbyRoom()?.announceFace?.();
    notice = faceNoticeFor({ choice: v, result: r });
    draw(nearbyScreen.model());
  };
  // one press in the first-time wizard: what it writes is the shared rule (`nearbyWizardPress`), through this host's own acts
  const wizardPress = async (press, input) => {
    const id = roomSelfId();
    const r = await nearbyWizardPress(wizard ?? { step: 1 }, press, input, {
      now: { level: roomLevel, visibility: nearbyScreen.visibility() },
      setLevel: async (l) => { await changeLevel(l); return { ok: roomLevel === l }; },
      setQuiet: (q) => nearbyScreen.setQuiet(q),
      setRadio: (v) => nearbyScreen.setRadio(v),
      markAsked: () => { if (id) markAsked(id); },
      setAllow: (key, value) => { nearbyScreen.setAllow(key, value); writeNearbyAllows(nearbyScreen.model().allows); },
      showCard: (fields) => nearbyScreen.showCard(fields),
      // the card's name names a persona that has none; the room is told the new face (the decision: nearbyIdentity.js)
      nameSelf: async (label) => {
        const r = await _nearbyIdentity?.nameRoomSelf?.(label);
        if (r?.ok) _nearbyHandle = r.name;   // the room's "you appear as" says it on the next paint
        return r;
      },
      announceFace: () => ensureNearbyRoom()?.announceFace?.(),
      // the card reaches the room in its own time; its outcome is the card editor's notice ("shown to 3 of 5")
      cardShown: (r) => { notice = r.ok ? { key: 'card_shown', vars: { sent: r.sent, peers: r.peers } } : { key: r.notice ?? 'ask_expired' }; if (nearbyScreen) draw(nearbyScreen.model()); },
    });
    wizard = r.done ? null : { step: r.step, notice: r.notice ?? null };
    if (r.done) firstOpenIntro = nearbyIntroAfter(firstOpenIntro, 'wizard-done');   // the note explained the wizard: it goes with it
    draw(nearbyScreen.model());
  };
  const readRoomLevel = () => _nearbyIdentity?.levelState?.().then((st) => {
    roomLevel = st.level;
    roomLevelSet = st.set === true;
    nearbyScreen?.levelChanged();
    const id = roomSelfId();
    let asked = true;
    try { asked = id ? !!localStorage.getItem(`${storageName('nearbyAsked')}${id}`) : true; } catch { asked = true; }
    const fu = nearbyFirstUse({ self: id ? { id } : { asking: true }, asked, levelSet: st.set });
    if (fu.mark) markAsked(id);
    if (fu.ask && !wizard) wizard = { step: 1 };   // an open wizard stays open (a self picked in step 1 re-reads the level)
    draw(nearbyScreen.model());
  }).catch(() => {});
  _unsubscribeNearbyHeard = _nearbyRoom?.subscribeToHeard?.(({ msgId, heard }) => {
    if (lastAsk && msgId === lastAsk.id && nearbyScreen) { notice = { key: 'ask_heard', vars: { heard, peers: lastAsk.peers } }; draw(nearbyScreen.model()); }
  }) ?? null;

  const draw = (model) => renderCircleNearby(rootEl, {
    model, t, composing, notice, intro: firstOpenIntro,
    // the intro's close mark: gone at once, this paint (it stayed until another tab and back)
    onIntroClose: () => { firstOpenIntro = nearbyIntroAfter(firstOpenIntro, 'close'); draw(nearbyScreen.model()); },
    // who this device enters the room as — and, when several selves are ticked and none chosen, the one question
    roomSelf: {
      view: nearbyRoomSelfNow().view,
      onPick: (id) => {
        // fail closed: the old self's choice does not carry over — unlisted until the new self's level is read
        roomLevelSet = false;
        nearbyScreen.levelChanged();
        writeNearbySelf(id); _nearbyRoom?.announceFace?.(); draw(nearbyScreen.model());
        _nearbyIdentity?.getDrivers?.().then(() => draw(nearbyScreen.model())).catch(() => {});   // weighed as the new self
        readRoomLevel();   // …and seen at ITS level
      },
    },
    onBack: () => { closeNearby(); showLauncher(); },
    onAction: handleNearbyAction,
    onCompose: () => { composing = true; notice = null; draw(nearbyScreen.model()); },
    onSubmitAsk: async (text) => {
      const r = await nearbyScreen.askRoom({ text });
      composing = false;
      // Name the REAL reach. "Asked 3 of 5 nearby" is true; "sent" implies the whole room heard it. The
      // line then follows the receipts ("heard by 2 of 5").
      lastAsk = r.ok ? { id: r.ask?.id ?? null, peers: r.peers } : null;
      // a refusal the controller can name (hidden from the room) says so; any other says the ask lapsed
      // sent: the screen's own words for the reach, and who it missed and why (`askReachNotice`, both shells)
      notice = r.ok ? r.notice : { key: r.notice ?? 'ask_expired' };
      draw(nearbyScreen.model());
    },
    onAskAction: handleNearbyAskAction,
    // 'deel je kaart' on an answer to my ask: the one way from the room to a contact (the click goes down with it)
    onShareCard: async (from, ev) => {
      const r = await _nearbyRoom?.shareReach?.(from, { wantBack: true, press: { trigger: 'chip', event: ev ?? null } });
      notice = reachShareNotice(r);   // shared, or why not (a refused share is said, never silent)
      draw(nearbyScreen.model());
    },
    // Accept on a card the contact door held: the request's own accept; the thread then opens as for any card taken
    onAcceptCard: async (from, ev) => {
      const r = await _nearbyRoom?.acceptCardAtDoor?.(from, { press: { trigger: 'held-accept', event: ev ?? null } });
      notice = r?.ok || r?.gone ? null : { key: 'card_at_door_failed' };   // a request already gone just leaves
      draw(nearbyScreen.model());
    },
    // a tap on a person (the model's `row.tap`): a contact's thread through the Contacts list's own door; else how to reach them
    onPersonTap: (tap) => {
      if (tap?.kind === 'contact') { showContactThread(tap.contactId); return; }
      notice = tap?.notice ?? null;
      draw(nearbyScreen.model());
    },
    level: roomLevel,
    wizard: wizard ? { ...wizard, onPress: (press, input) => wizardPress(press, input) } : null,
    onLevelChange: changeLevel,
    // the gear menu's "how you are here": one shared rule for what each choice writes (`nearbyHereChoose`); the web
    // carries no quiet or radio switch, so its menu offers Zichtbaar only (the painter reads that from the props)
    onHereChoose: (choice) => nearbyHereChoose(choice, { level: roomLevel, visibility: nearbyScreen.visibility() }, {
      setLevel: async (l) => { await changeLevel(l); return { ok: roomLevel === l }; },
      setQuiet: (q) => nearbyScreen.setQuiet(q),
      setRadio: (r) => nearbyScreen.setRadio(r),
    }).then((r) => { if (!r.ok) { notice = { key: 'level_not_set' }; } draw(nearbyScreen.model()); }),
    // "read the introduction again": the first-time wizard from its first step
    onIntroAgain: () => { wizard = { step: 1 }; draw(nearbyScreen.model()); },
    onToggleAllow: (key, value) => { nearbyScreen.setAllow(key, value); writeNearbyAllows(nearbyScreen.model().allows); notice = null; draw(nearbyScreen.model()); },
    onSubmitCard: async (fields) => {
      const r = await nearbyScreen.showCard(fields);
      // The real reach, like an ask — "shown to 3 of 5" rather than "saved".
      notice = r.ok ? { key: 'card_shown', vars: { sent: r.sent, peers: r.peers } } : { key: r.notice ?? 'ask_expired' };
      draw(nearbyScreen.model());
    },
    onPrefillCard: () => _nearbyIdentity?.cardPrefill?.() ?? Promise.resolve({}),
    onSay: async (text) => {
      const r = await nearbyScreen.say(text);
      if (r?.notice) { notice = { key: r.notice }; draw(nearbyScreen.model()); }   // refused while hidden: say why
    },
    onInviteAction: (action, invite) => {
      // A broadcast invite joins through the SAME path as a scanned QR — that is the point of step H: the
      // carrier changed, the object and the gate did not.
      if (action === 'open-joined-circle') {
        const joined = (circlesCache ?? []).find((c) => c?.id === invite?.circleId);
        if (joined) { closeNearby(); showDetail(joined); }
        return;
      }
      if (action !== 'join-published-circle' || !invite?.uri) return;
      closeNearby();
      showJoinCircle(invite.uri);
    },
  });

  // Answering is what reveals me, so it needs its own handler rather than riding the row actions.
  async function handleNearbyAskAction(action, ask) {
    if (action === 'dismiss-ask') { nearbyScreen.dismissAsk(ask?.id); return; }
    if (action !== 'answer-ask') return;

    // asked in the shared window (its ✕, a click outside, Escape: nothing is sent)
    const text = await askTextWindow({
      title: t('circle.nearbyScreen.action_answer'), placeholder: t('circle.nearbyScreen.answer_placeholder'),
      sendLabel: t('circle.nearbyScreen.answer_send'), maxLength: ASK_MAX_TEXT, t, testId: 'nearby-answer',
    });
    if (!text) return;          // cancelling must not disclose

    const r = await nearbyScreen.answer(ask?.id, text.trim());
    if (!r.ok) { notice = { key: 'ask_expired' }; draw(nearbyScreen.model()); return; }

    // the answer stays in the room: no thread opens (the only way to a contact is a shared card)
    notice = { key: 'answer_sent' };
    draw(nearbyScreen.model());
  }

  nearbyScreen.subscribe(draw);
  nearbyScreen.open();
  // the room self's offerings, read once on open, so the shared-skills line has them before any ask arrives
  _nearbyIdentity?.getDrivers?.().then(() => draw(nearbyScreen.model())).catch(() => {});
  readRoomLevel();
  draw(nearbyScreen.model());
}

/**
 * A card shared in the room made a CONTACT: rung 4, the deliberate exchange. The card is in the book (the one add); the
 * thread with that book row opens, written to at the address the card names.
 */
function openNearbyContact(contactId, label, peerAddr) {
  if (!contactId) return;
  if (!contactThreads.has(contactId)) contactThreads.set(contactId, { name: label, peerAddr: peerAddr ?? contactId, messages: [] });
  closeNearby();
  showContactThread(contactId);
}

// The room face: 'name' (default) · 'handle' · 'none' — per device, like the allows.
// WHO THIS DEVICE ENTERS THE NEARBY ROOM AS: the switcher's set decides (nearbyIdentity.js); with several ticked, the last
// answer here is the default — kept per device, nothing more durable
function readNearbySelf() { try { return localStorage.getItem(storageName('nearbySelf')); } catch { return null; } }
function writeNearbySelf(id) { try { if (typeof id === 'string' && id) localStorage.setItem(storageName('nearbySelf'), id); } catch { /* best-effort */ } }
// the general persona's handle, as the room sees it — read when Nearby opens (showNearby)
let _nearbyHandle = null;
function nearbyRoomSelfNow() {
  const r = nearbyRoomSelf({ active: _selfSet.on, held: _selfSet.held, remembered: readNearbySelf() });
  const view = nearbyRoomSelfView(r, _selfSet.held, { handle: _nearbyHandle });
  return { r, view, self: roomSelfFor(r, _selfSet.held) };
}
// The room's per-device allows (card / chat) — kept across opens, this browser only.
function readNearbyAllows() { try { const raw = localStorage.getItem(storageName('nearbyAllows')); return raw ? JSON.parse(raw) : null; } catch { return null; } }
function writeNearbyAllows(next) {
  if (!next || typeof next !== 'object') return;
  try { localStorage.setItem(storageName('nearbyAllows'), JSON.stringify({ card: next.card === true, chat: next.chat === true })); } catch { /* best-effort */ }
}
let _unsubscribeNearbyHeard = null;
function closeNearby() {
  if (!nearbyScreen) return;
  nearbyScreen.close();
  nearbyScreen = null;
  try { _unsubscribeNearbyHeard?.(); } catch { /* best-effort */ }
  _unsubscribeNearbyHeard = null;
}

// Row actions. Only the two `supportedActions` admits reach here; an unknown id is logged rather than
// silently swallowed, so a new shared action surfaces as a gap instead of a dead button.
function handleNearbyAction(action, row) {
  const peerId = row?.id ?? null;
  if (!peerId) return;

  if (action === 'open-shared-circle') {
    // "Member" came from the ROSTER. Find a circle actually shared with them; never infer one from the
    // fact that we can see each other.
    const shared = (circlesCache ?? []).find((c) =>
      Array.isArray(c?.members) && c.members.some((m) => (m?.pubKey ?? m?.id ?? m) === peerId));
    if (shared) { closeNearby(); showDetail(shared); return; }
    console.warn('[nearby] open-shared-circle: no shared circle for', peerId.slice(0, 12));
    return;
  }

  if (action === 'invite-to-circle') {
    // An invite is per-circle, so the user picks one first. Guessing which circle they meant is not honest.
    closeNearby();
    showLauncher();
    return;
  }

  console.warn('[nearby] unhandled action:', action);
}

// Mijn dingen notes-list (private circle). Files
// come from the Folio listFiles op filtered for mine + circle-less.  The
// active user webid stays null on web today; the substrate falls back to
// "anything without an owner" which matches the V0 single-user state.
async function showMyThings() {
  hideTabBar();
  let files = [];
  const rerender = () => renderCircleMyThings(rootEl, {
    files, t, onBack: showLauncher, backLabel: circleHeadBack(t).text,
  });
  rerender();
  if (resolveSkill) {
    try {
      const res = await resolveSkill('listFiles', {});
      files = myThingsFromListFiles(res, null);
      rerender();
    } catch { /* keep empty */ }
  }
}

// α.3 — Screens tab.  Two sub-modes:
//   - 'picker' (default): list of the user's screens with CRUD affordances
//   - 'view':              render the materialized active screen as blocks
// First-run seed: when the book is empty, auto-create a "Stream" screen
// (circleFilter=null + noticeboard block) so the tab is useful right away.
//
// (mute) honoured: materializeScreen drops muted circles entirely.
let _screensBook = null;
let _screenViewBlocks = null;
let _expandedBlockId = null;   // a block of the page opened whole ("meer"), or null for the page
// δ.1 — monotonically-increasing token for each paint of Vandaag. The async materialize compares its captured token
// against the latest before touching the DOM, so a slow materialize from one page cannot stomp another.
let _showActiveScreenToken = 0;
// VANDAAG'S HEAD (`screenHead.js`): the blocks as last materialized for the landing's key, kept current by the circles'
// item changes (`onCircleChanged`) and the event log's — so a tab landing on a fresh head reads nothing. Made once the
// agent is there; a landing before that reads as it always did.
let _vandaagHead = null;
// what Vandaag read, for the browser spec's counters (landings · materializes · op calls)
const _vandaagReads = { landings: 0, materializes: 0, ops: 0 };
if (typeof window !== 'undefined') window.onderlingVandaagReads = _vandaagReads;
function vandaagHead() {
  if (_vandaagHead || typeof circleHouseholdAgent?.onCircleChanged !== 'function') return _vandaagHead;
  _vandaagHead = createScreenHead({
    materialize: () => materializeVandaag(),
    // a change in a circle the list does not hold yet (joined elsewhere, through an offer, by an op) re-reads the list first
    subscribe: [watchCircleChanges({
      onCircleChanged: (fn) => circleHouseholdAgent.onCircleChanged(fn),
      knows: (cid) => knowsNamedCircle(circlesCache, cid),   // held AND named: a name that lands re-reads the list
      refresh: async () => { circlesCache = await loadLauncherCircles(); repaintLauncherIfShown(); },   // a name that landed paints on the list too
    }), (fn) => eventLog.subscribe(fn),
    // the restore's hold: the retire card comes and goes with the retire, whichever door ran it (phone parity)
    (fn) => circleHouseholdAgent.onRestoreHoldChanged?.(fn)],
  });
  _vandaagHead.onUpdate((blocks) => { if (_activeTab === 'screens' && getActiveCircle() == null) paintVandaagBlocks(blocks); });
  return _vandaagHead;
}
let _vandaagBody = null;
let _vandaagOnMore;
function paintVandaagBlocks(blocks) {
  if (!_vandaagBody || !_vandaagBody.isConnected) return;
  _screenViewBlocks = blocks;
  renderCircleScreen(_vandaagBody, { blocks, t, refreshing: false, onAction: onScreenAction, onMore: _vandaagOnMore, deliveryOf: itemDeliveryOf });
}

async function showScreens() {
  if (!isAlphaTab('screens')) { showTabBar(ALPHA_FALLBACK_TAB); return; }   // hidden in the alpha (alphaSurface.js)
  showTabBar('screens');
  _expandedBlockId = null;
  // First run: the one Vandaag page (the coming week, my tasks, the circles with news), seeded once — shared with mobile
  try { _screensBook = await ensureVandaagBook({ store: userScreenStore, t }); }
  catch { _screensBook = { screens: [], activeId: null }; }
  _showVandaag({ landing: true });
}

// The page change goes through the screen op, as every edit of the person's pages does (kept, logged, undoable)
async function _setActivePage(pageId) {
  await rawCallSkill('basis', 'screen-set-active', { pageId }).catch(() => null);
  _screensBook = await userScreenStore.get();
  _expandedBlockId = null;
  _showVandaag();
}

/**
 * VANDAAG: the active page of the person's own pages, its blocks capped, each with "meer"; the pages as sub-tabs only
 * when there is more than one (no page manager of its own — adding, renaming and removing pages is in "Pas aan").
 */
/** Who "mine" is in a circle: the self this device speaks as there (a persona's circle is the persona's; no circle = the default). */
function mySelfIn(circleId) {
  try { return circleHouseholdAgent?.circleSelf?.(circleId ?? null)?.webid ?? null; } catch { return null; }
}

async function _showVandaag({ landing = false } = {}) {
  const book = _screensBook ?? { screens: [], activeId: null };
  const screen = getActiveScreen(book);
  rootEl.innerHTML = '';
  // the day this page is about, above everything: a day, not a list. It is the tab head's title (the line every tab
  // shares, `paintTabHead`); under that line the pages as tabs or the way back (the page's one header)
  const head = paintTabHead({ title: dayHeader(Date.now(), { locale: dateLocaleOf(t) }) },
    { hooks: { head: 'circle-vandaag__head', title: 'circle-vandaag__day' } });
  if (book.screens.length > 1 && !_expandedBlockId) {
    // the pages are the ordinary tabs under the date (the shared tabs part, as a circle's)
    head.appendChild(paintTabs({
      tabs: book.screens.map((page) => ({ id: page.id, label: page.name || t('circle.screens.untitled') })),
      active: screen?.id ?? null,
      onTab: (id) => { if (id !== screen?.id) _setActivePage(id); },
      hooks: { row: 'circle-vandaag__pages', tab: 'circle-vandaag__page' },
    }));
  }
  if (_expandedBlockId) {
    // a block opened whole: the ordinary back link, named for the place it returns to ("‹ Today")
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'cc-btn cc-btn--ghost circle-vandaag__back';
    back.textContent = backText(t('circle.tab.vandaag'));
    back.addEventListener('click', () => { _expandedBlockId = null; _showVandaag(); });
    head.appendChild(back);
  }
  rootEl.appendChild(head);
  // "Customise this page": a text button at the foot of the page (painted after the blocks), not a subtitle under the
  // date; the "+" is docked in the tab bar (`paintTabBar`)
  const foot = document.createElement('div');
  foot.className = 'circle-vandaag__foot';
  if (!_expandedBlockId) {
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'cc-btn cc-btn--ghost circle-vandaag__customise';
    edit.textContent = t('circle.vandaag.customise');
    edit.addEventListener('click', () => showVandaagCustomise());
    foot.appendChild(edit);
  }
  if (!screen) return;
  const shown = _expandedBlockId ? (expandedPage(screen, _expandedBlockId) ?? screen) : screen;
  const onMore = _expandedBlockId ? undefined : (blockId) => { _expandedBlockId = blockId; _showVandaag(); };

  // δ.1 — cache-first render (the page only; a block opened whole is fetched fresh): paint the last materialized
  // payload at once, then the fresh one when it is in. The token drops a stale result once the person moved on.
  const body = document.createElement('div');
  rootEl.appendChild(body);
  rootEl.appendChild(foot);
  const token = ++_showActiveScreenToken;
  const cacheKey = _expandedBlockId ? null : screen.id;
  let cached = null;
  if (cacheKey) { try { cached = await screenBlocksCache.get(cacheKey); } catch { /* ignore */ } }
  if (token !== _showActiveScreenToken) return;
  if (Array.isArray(cached)) {
    _screenViewBlocks = cached;
    renderCircleScreen(body, { blocks: cached, t, refreshing: true, onAction: onScreenAction, onMore, deliveryOf: itemDeliveryOf });
  } else {
    renderCircleScreen(body, { blocks: null, t });
  }
  _vandaagBody = body;
  _vandaagOnMore = onMore;
  let blocks = [];
  const screenHead = vandaagHead();
  // a landing reads the head; any other paint follows an act of the person's own, which may change what Vandaag shows
  // without a store write (the intro card seen, a page edited), so the head reads again
  if (screenHead && !landing) screenHead.invalidate();
  const key = vandaagLandingKey({ book, circles: circlesShown(), expandedBlockId: _expandedBlockId,
    selves: [...(_selfSet.on ?? []), ...(_selfSet.held ?? []).map((p) => `held:${p?.id ?? p}`)] });
  _vandaagReads.landings += 1;
  try { blocks = (screenHead ? await screenHead.land(key) : await materializeVandaag()) ?? []; }
  catch (err) { console.warn('[vandaag] materializeScreen failed', err); }
  if (token !== _showActiveScreenToken) return;
  // THE KEPT PICTURE STAYS UNTIL CAUGHT UP (keptPicture.js, phone parity): this boot lands Today after the circles were
  // read, so the live read normally replaces it at once; a landing before that keeps the kept day and is not kept
  const view = keptPictureView({ kept: Array.isArray(cached) ? cached : null, live: blocks, caughtUp: _circlesKnown });
  _screenViewBlocks = view.value ?? [];
  renderCircleScreen(body, { blocks: _screenViewBlocks, t, refreshing: view.refreshing, onAction: onScreenAction, onMore, deliveryOf: itemDeliveryOf });
  if (cacheKey && mayKeepPicture({ caughtUp: _circlesKnown })) screenBlocksCache.set(cacheKey, blocks).catch(() => { /* ignore */ });
}

/** Vandaag read from the stores, as the page stands now (the head's one read). */
/**
 * What Today's blocks and "Nieuw voor jou" read on this device: the log, the circles (shown and all), the switcher's
 * set, whose rows are mine, what is read, the direct messages and who they are from, the news window. The banner reads
 * the same (`forYouRows`), so Today and the banner never disagree.
 */
function forYouHostOps() {
  return {
    eventLog, circles: circlesShown(), allCircles: circlesCache ?? [],
    // the switcher's set: own items show when the self that made them is ticked
    ...(_selfSet.held.length > 1 ? { selfSet: _selfSet } : {}),
    myRefs: unreadMyRefs, readIds: readMarks.ids(),
    t, turns: _contactTurns, contactName: (id) => contactThreads.get(id)?.name ?? null,
    notifyWindowDays: circleHouseholdAgent?.getParamValue?.('notify.windowDays'),
    // the person's table per kind (banner · list · off): off is no row either
    notifyPolicyOf: (kind) => circleHouseholdAgent?.getParamValue?.(notifyPolicyKey(kind)),
    // my open questions in the Nearby room: the way back to them from Today
    myAsks: () => _nearbyRoom?.myAsks?.() ?? [],
    // whose circle it is (every persona's rows show, each with its face)
    profileIdOf: profileIdOfCircle, contactCircleOf: (id) => _contactPairCircle.get(id) ?? null,
    // "mine" in each circle is the self this device speaks as there (a persona's circle is the persona's)
    selfIn: mySelfIn,
  };
}

// THE BANNER (the shared driver over the same rows): new, of a banner kind, for a ticked persona, not on screen
let _banner = null;
let _bannerEl = null;
function ensureBanner() {
  _banner ??= createBannerDriver({
    readRows: () => forYouRows(forYouHostOps(), { fold: false }),
    selvesOn: () => (_selfSet.held.length > 1 ? _selfSet.on : null),
    onSource: (o) => (o?.kind === 'thread' ? _activeContactThread?.contactId === o.id : (o?.kind === 'circle' ? getActiveCircle() === o.id : false)),
    policyOf: forYouHostOps().notifyPolicyOf,
    t,
    show: (b) => {
      if (!_bannerEl) {
        _bannerEl = document.createElement('button');
        _bannerEl.type = 'button';
        _bannerEl.className = 'cc-banner';
        _bannerEl.setAttribute('role', 'status');
        document.body.appendChild(_bannerEl);
      }
      _bannerEl.textContent = b.text;
      _bannerEl.dataset.count = String(b.count);
      _bannerEl.hidden = false;
      _bannerEl.onclick = () => {
        _banner?.dismiss();
        const o = b.open;
        if (o?.kind === 'thread') showContactThread(o.id).catch(() => {});
        else if (o?.kind === 'circle') showDetail(o.id);
        else if (o?.kind === 'nearby') showNearby();
        else _showVandaag().catch(() => {});
      };
    },
    hide: () => { if (_bannerEl) _bannerEl.hidden = true; },
  });
  return _banner;
}

async function materializeVandaag() {
  _vandaagReads.materializes += 1;
  const book = _screensBook ?? { screens: [], activeId: null };
  const screen = getActiveScreen(book);
  if (!screen) return [];
  const shown = _expandedBlockId ? (expandedPage(screen, _expandedBlockId) ?? screen) : screen;
  const counted = (...a) => { _vandaagReads.ops += 1; return rawCallSkill(...a); };
  return materializeScreen({
    screen: shown,
    hostOps: {
      // The TARGETED 3-arg waist — materializers call `callSkill('calendar', 'listEvents', …)`.
      callSkill: counted,
      // the log, the circles, the switcher's set, whose rows are mine, what is read: what Today's blocks and
      // "Nieuw voor jou" (and the banner, `forYouHostOps`) read
      ...forYouHostOps(),
      // the circles-with-news block counts what the circle tiles count
      seenAt: readSeenAt(),
      // on top (the shared projection): the declared `todayBlocks` ("Wacht op jou"), then "Nieuw voor jou"
      forYou: true,
      todayTop: todayTopBlocks(),
      // "Wacht op jou": the votes open in each circle (the same fold the settings banner reads), a device offer here,
      // what was shared with the person
      openProposals: (cid) => openPolicyProposals(mijGov ??= shellGovernance(), cid),
      pendingDeviceOffer: () => pendingEnrollOffer(window.localStorage),
      sharedWithMeCount: async () => (await sharedWithMeStore.list()).length,
      // the onboarding strip: every circle (not only the shown ones), and this device's mark for the intro card
      introSeen: () => onboardingFlags.isIntroSeen(), keyPending: () => keyCardPending(onboardingFlags, { wordsHere: () => circleHouseholdAgent?.recoveryWordsHere?.() }),
      // the reach card: does this device know any relay (the relay question's own predicate)
      relayKnown: () => relayQuestion.knows(),
      // the retire card: a restored device whose other devices are not retired yet (the agent's own mark)
      retirePending: () => circleHouseholdAgent?.restoreHoldStatus?.()?.retirePending === true,   // the agent, relay or none
    },
  });
}

// "PAS AAN": the customise sheet over the active page — painted from the shared model, every control a screen op
// "+" on Vandaag: pick an act, fill it in; the save is the act's op through the waist (the shared `plusOp`)
/** Mij's own governance binding for its reads (made once, on first need). */
let mijGov = null;

/**
 * THE circle governance binding of this shell: every screen that decides (settings, members, rules, Decisions, reports,
 * Mij's "wat wacht op jou") binds through here, so they all decide with one set of options (governanceOneBindingPerShell).
 */
function shellGovernance({ myWebid = '' } = {}) {
  return bindCircleGovernance({
    eventLog, callSkill: rawCallSkill, getPolicy: (cid) => policyStore.get(cid),
    actState,   // a person's acts on it (propose, vote, decide, the reports) said on the act strip, in their own words
    agent: _peerAgent,   // an enacted removal is the whole removal (unbind + the authorize snapshot)
    // the self this device is in each circle — a persona's circle is the persona's (governance judges and signs as it)
    myRef: (cid) => mySelfIn(cid) ?? myWebid, genId: () => `gov-${Math.random().toString(36).slice(2, 10)}`, broadcast: govBroadcast,
    removeReported: removeReportedItem,
    circleIdentityFor: circleIdentityForShell,
    spineGate: circleHouseholdAgent?.spineGate ?? null,   // spine acts only from the point
    // an enacted settings change: written here, then stated on the lane so every member's device applies it
    // a decided change is stated first and written only when stated (the settings save's own rule)
    saveSettings: (cid, patch, meta) => saveCircleSettings({ lane: circlePolicyLane, circleId: cid, policy: patch, proposalId: meta?.proposalId ?? null }),
    policyVersionOf: (cid) => circlePolicyLane.headVersion(cid),   // a rules change is stamped with the settings version held
  });
}

/** A bookmark the "+" sheet opened: its circle opens, then that op's form — once the circle's menu has resolved. */
let _pendingPinOpen = null;

/** What each DECLARED Me action (manifest `meActions`) does here — from Me and from the "+" sheet alike. */
function runMeAction(id) {
  if (id === 'share-contact') { showShareMyContact(); return; }
  if (id === 'scan') { Promise.resolve(rawCallSkill('basis', 'scanQr', {})).catch(() => {}); }
}

// the "+" is the person's kept assistant thread: its turns are the bot's own turn entries on THIS shell's log (the
// chat retention class, never carried), one thread per person; composed once, again when the person changes
let _plusThread = null;
let _plusThreadAgent = null;   // the agent it was composed over: a new agent (a sign-in, a restore) composes it again
function plusThreadNow() {
  const id = plusThreadId(circleHouseholdAgent?.identity?.chat?.pubKey ?? null);
  if (!_plusThread || _plusThread.threadId !== id || _plusThreadAgent !== circleHouseholdAgent) {
    _plusThreadAgent = circleHouseholdAgent;
    _plusThread = createPlusThread({ threads: circleHouseholdAgent?.plusThreads?.() ?? createBotThreads({ eventLog, store: memoryThreadStore() }), threadId: id });   // the agent's: a held card obeys its memory
  }
  return _plusThread;
}

function showVandaagPlus({ edit = null } = {}) {
  // THE ASSISTANT PANEL: a floating card over the current tab, the tab bar still visible below it. A touch outside it and
  // Escape leave the way "Klaar" does (`leave`: a form the line opened and nobody saved is settled in the conversation)
  const { wrap, card, close: closeWrap } = _restoreOverlay();
  wrap.classList.add('cc-assistant-backdrop');
  card.classList.add('cc-assistant-panel');
  const onKey = (e) => { if (e.key === 'Escape') leave(); };
  document.addEventListener('keydown', onKey);
  wrap.addEventListener('click', (e) => { if (e.target === wrap) leave(); });
  const close = () => { document.removeEventListener('keydown', onKey); closeWrap(); };
  // the tab the person last chose (Gesprek / Maken: `assistantTabs.js`), remembered on this device
  let tab = (() => { try { return localStorage.getItem(storageName('assistantTab')); } catch { return null; } })();
  // opened on an own row: its act, its words, its id — Save changes it, Remove takes it away
  let actId = edit?.act?.id ?? null;
  let values = edit?.values ?? {};
  const editId = edit?.id ?? null;
  let line = '';
  let error = null;
  let circleCard = null;   // the line reads to an act more than one circle holds: which circle (the card)
  let done = null;         // what an act the line ran in a circle did (its reply line)
  // Vastgezet: what this person pinned, as it can be painted now (a bookmark only while its circle is theirs and shows
  // the op there), each with its words; computed after open (availability is async), then the sheet paints again
  let pinnedView = [];
  const myCircles = () => (circlesCache ?? []).filter((c) => c?.id && !isPairCircleId(c.id));
  const refreshPins = async () => {
    const pins = pinsOf(_screensBook ?? {});
    const ids = [...new Set(pins.filter((p) => p.kind === 'bookmark').map((p) => p.circleId))];
    const avs = Object.fromEntries(await Promise.all(ids.map(async (cid) => [cid, await circleOpAvailability(cid, { isAdmin: await viewerAdminState(cid, { callSkill: rawCallSkill, self: mySelfIn(cid) }) }).catch(() => null)])));
    const entries = attachEntriesFor({ manifestsByOrigin: circleManifestsByOrigin ?? {} });
    pinnedView = paintablePins(pins, { circles: myCircles(), availabilityOf: (cid) => avs[cid] ?? null, ownActIds: PLUS_ACTS.map((x) => x.id) }).map((p) => {
      if (p.kind === 'own') { const a = PLUS_ACTS.find((x) => x.id === p.actId); return { ...p, key: pinKey(p), label: a ? plusLabel(t, a) : p.actId }; }
      const e = entries.find((x) => x.appOrigin === p.appOrigin && x.opId === p.opId);
      return { ...p, key: pinKey(p), label: t('circle.vandaag.pin_bookmark', { name: p.name || t('circle.screens.untitled'), op: t(e?.label ?? p.opId) }) };
    });
    paint();
  };
  const pinOp = async (opId, args) => { await Promise.resolve(rawCallSkill('basis', opId, args)).catch(() => null); _screensBook = await userScreenStore.get(); await refreshPins(); };
  // written as the one self ticked in the header; with several ticked, the sheet asks which
  // an own row is changed as the self that made it (the row says which); something new as the ticked self
  let asSelf = editId ? (edit.asSelf ?? 'default') : writeAs(_selfSet.on);
  const selves = _selfSet.held.filter((p) => _selfSet.on.includes(p.id));
  // a self's key: the general self's chat key, a persona's webid (what its rows are made by)
  const selfKeyOf = (id) => (!id || id === 'default' ? (circleHouseholdAgent?.identity?.chat?.pubKey ?? null) : (_selfSet.held.find((p) => p.id === id)?.webid ?? null));
  // a call AS one self (the waist's actAs): it rides that self's own lane; the default needs no saying. Through the
  // wrapped waist for every self, so a persona's act paints the strip and names its door as the general self's does;
  // `door`: the door the "+" read it through (its own record, ownActions.js), none for what it reads for itself
  const callAs = (id, door) => (app, opId, args) => {
    const actAs = id && id !== 'default' ? (_selfSet.held.find((p) => p.id === id)?.webid ?? null) : null;
    const ctx = actAs || door ? { ...(actAs ? { actAs } : {}), ...(door ? { door } : {}) } : undefined;
    return Promise.resolve(ctx ? rawCallSkill(app, opId, args, ctx) : rawCallSkill(app, opId, args))
      .catch((e) => ({ ok: false, error: e?.message ?? String(e) }));
  };
  // made AS the ticked self
  const call = async (op, door) => callAs(asSelf, door)(op.app, op.opId, op.args);
  // the circles the line is read against (each with what it offers and its lists): the read uses them, and so does the
  // pool of suggestions, computed once at open — a suggestion is a line the "+" reads here
  const plusCircles = () => Promise.all((circlesCache ?? []).filter((c) => c?.id && !isPairCircleId(c.id)).map(async (c) => ({
    // `unnamed`: no name reached this circle yet (its name is the placeholder): the "+" waits for the real one
    // the viewer named: an admin-only act only for an admin, and an unknown role keeps it out (phone twin `plusCircles`)
    id: c.id, name: c.name ?? '', ...(c.unnamed ? { unnamed: true } : {}), manifestsByOrigin: circleManifestsByOrigin ?? {}, availability: await circleOpAvailability(c.id, { isAdmin: await viewerAdminState(c.id, { callSkill: rawCallSkill, self: mySelfIn(c.id) }) }).catch(() => null),
    lists: await circleListsFor((app, op, args = {}) => rawCallSkill(app, op, { ...args, circleId: c.id })).catch(() => []),
  })));
  // the person's OWN lists, of the self ticked in the header (read as that self, so another self's are never read)
  const ownLists = () => plusOwnLists((app, opId, args) => call({ app, opId, args }));
  let suggestionPool = [];
  plusCircles().then((circles) => plusSuggestionPoolInSlices({ circles, lang: currentLang() })).then((pool) => { suggestionPool = pool; }).catch(() => {});
  // a circle's act the line read: as the person, through the waist with the circle named, so the circle's own doors
  // and governance decide (the "+" has no authority the circle's composer lacks); the reply line says what happened
  // `door`: the door the line came through when the "+" ran it at once (`phrase`); none for a pick on the card (a tap)
  const runInCircle = async (command, circleId, door) => {
    const op = plusCircleOp(command, circleId);
    if (!op) { error = t('circle.vandaag.plus_line_unread'); paint(); return { error }; }
    // an own list's op runs as the ticked self (`call`); a circle's as the person
    const r = op.own ? await call(op, door) : await Promise.resolve(door ? rawCallSkill(op.app, op.opId, op.args, { door }) : rawCallSkill(op.app, op.opId, op.args)).catch((e) => ({ ok: false, error: e?.message ?? String(e) }));
    if (r?.ok === false || r?.error) { error = t('circle.vandaag.plus_failed', { error: r.error ?? '' }); done = null; }
    else { error = null; done = plusDoneLine(r, { opId: op.opId, args: op.args, t }); }
    paint();
    return { error, done };
  };
  // the person's own "+" door, composed for this open: their own model as it is set now, these circles; the conversation
  // follows the self the "+" writes as (its thread, its memory, what it reads, its Forget: `selfKeyOf`, `readAs`)
  // EVERY way out of the panel but a save (Klaar, a touch outside, Escape, a bookmark that opens its circle, an act that
  // runs at once): a form the "+" opened from a line still unsaved is refused, nothing is stored, and
  // the conversation says so (the shared door's `settled`; phone twin: VandaagPlusModal closeSheet)
  const leave = () => { if (actId && !editId) plusDoorNow().settled({ asSelf }, { saved: false }).catch(() => null); close(); };
  let _door = null;
  const plusDoorNow = () => {
    if (!_door) {
      const th = plusThreadNow();
      _door = createPlusDoor({ llm: selfKeyOf('default') ? circleOwnModel() : null, threads: th.threads, selfKeyOf, readAs: callAs,
        // what the "+" told this person it can reach, kept on this device's log (`plus-told`): said once, then what changed
        toldLog: eventLog,
        // what no op shows (a proposal declined, a line placed nowhere) in the person's own record (ownActions.js)
        noteOwn: (e) => circleHouseholdAgent?.noteOwnAct?.(e),
        householdManifest: circleHouseholdAgent?.manifest, t, lang: currentLang(),
        circles: plusCircles, contacts: () => loadAllContacts(), ownListsOf: () => ownLists(), runInCircle: (command, circleId, _asSelf, door) => runInCircle(command, circleId, door),
        // who can read the route: on a company's, sensitive text is asked about first (`askSend`)
        ownRoute: () => circleOwnRoute(),
        // help's last line: the route that answers (the header's own line), read when help is asked (last: it holds a brace)
        routeLine: () => plusRouteLine(circleOwnRoute(), { t }),
        // where the reply to a line passed on is read (a quote in the sheet, never kept in the conversation)
        replyRows: { circle: (id) => circleReplyRows(eventLog, id), contact: async (id) => contactReplyRows(await circleContactChannel?.rehydrate?.(id)) } });
    }
    return _door;
  };
  // an own row whose act shares: the contacts it can go to (read once; the sheet paints again when they are in)
  let shareTargets = null;
  if (!editId && conversationSelf(asSelf, selves.length)) {
    plusDoorNow().opening({ asSelf: conversationSelf(asSelf, selves.length) }).then((o) => { opening = o; paint(); }).catch(() => {});
  }
  if (editId && edit?.act?.share) plusShareTargets(edit.act, rawCallSkill).then((list) => { shareTargets = list; paint(); }).catch(() => { shareTargets = []; paint(); });
  // what the "+" says as it opens (the shared door's `opening`: the intro the first time, what is new once); asked once
  let opening = null;
  // the question before sending, while a turn waits for its answer
  let sendCard = null;
  /** What the door answered, on the sheet. */
  const showRead = (r) => {
    // several selves ticked and none picked: the sheet shows the choice (it does already); nothing was read
    if (r?.askSelf) { error = null; paint(); return; }
    if (r?.askSend) { sendCard = r.askSend; done = null; error = null; }
    else if (r?.card) { circleCard = r.card; error = null; }
    else if (r?.actId) { actId = r.actId; values = { ...values, ...(r.values ?? {}) }; error = null; }
    else if (r?.done) { done = r.done; error = null; }
    else error = r?.error ?? t('circle.vandaag.plus_line_unread');
    paint(); readReplies();
  };
  // the replies to lines passed on: read when the sheet opens, after each turn and for another self (phone twin: the sheet's effect)
  let replies = [];
  const readReplies = () => {
    const self = conversationSelf(asSelf, selves.length);
    if (editId || !self) return;
    plusDoorNow().replies({ asSelf: self }).then((r) => { if (r.length || replies.length) { replies = r; paint(); } }).catch(() => {});
  };
  const paint = () => renderVandaagPlus(card, {
    lang: currentLang(),
    t, actId, values, line, error, selves, asSelf, editing: !!editId, shareTargets, circleCard, sendCard, done, opening,
    routeLine: plusRouteLine(circleOwnRoute(), { t }),
    turns: conversationSelf(asSelf, selves.length) ? plusDoorNow().turns({ asSelf: conversationSelf(asSelf, selves.length) }) : [],
    replies,
    onOpenReply: (q) => { leave(); if (q.kind === 'circle') showDetail(q.id); else showContactThread(q.id); },
    // a connected program's card: Yes / No answer it on this device (the one op), then the thread shows how it ended
    onHeldAnswer: async (held, yes) => {
      const c = heldCardAnswer(held, yes);
      const r = await rawCallSkill(c.app, c.op, c.args).catch((e) => ({ ok: false, error: e?.message ?? String(e) }));
      if (r?.ok === false) error = typeof r.error === 'string' ? r.error : (r.error?.message ?? null);
      paint();
    },
    // under the line: on "/" the door's commands (the "/" list), else the lines it reads here (the shared door; phone twin)
    suggestFor: (typed) => plusDoorNow().suggest(typed, { pool: suggestionPool }),
    // forgetting the conversation is the door's own op (`assistant-forget`), as in a private Telegram chat
    onForget: async () => { await plusDoorNow().forget({ asSelf: conversationSelf(asSelf, selves.length) }); paint(); },
    acts: orderedPlusActs(PLUS_ACTS, actionFrequency),
    tab,
    onTab: (id) => { tab = id; try { localStorage.setItem(storageName('assistantTab'), id); } catch { /* the default stands */ } paint(); },
    pinned: pinnedView,
    pinnedActIds: pinsOf(_screensBook ?? {}).filter((p) => p.kind === 'own').map((p) => p.actId),
    onTogglePin: (actId) => {
      const own = { kind: 'own', actId };
      const on = pinsOf(_screensBook ?? {}).some((p) => pinKey(p) === pinKey(own));
      pinOp(on ? 'screen-unpin' : 'screen-pin', on ? { key: pinKey(own) } : own);
    },
    onUnpin: (key) => pinOp('screen-unpin', { key }),
    // an own pin chooses its act here; a BOOKMARK opens its circle with that op's form — never run from the sheet
    onOpenPin: (p) => {
      const r = openPin(p, { circles: myCircles() });
      if (r.error) { error = t(r.error); paint(); return; }
      if (r.kind === 'own') { actId = r.actId; error = null; paint(); return; }
      _pendingPinOpen = r; leave(); showDetail(r.circleId);
    },
    onPickSelf: (id) => { asSelf = id; replies = []; paint(); readReplies(); },
    onPick: (id) => {
      const picked = PLUS_ACTS.find((a) => a.id === id);
      // an act that makes nothing and asks nothing (feedback) runs at once: no empty form in between
      if (actRunsAtOnce(picked)) {
        leave();
        rawCallSkill(picked.appOrigin, picked.opId, { screen: t('circle.vandaag.plus') })
          .then((r) => { if (r?.error) globalThis.alert?.(String(r.error)); }).catch(() => {});
        return;
      }
      actId = id; error = null; paint();
    },
    // the free line: what it understood selects the act and fills the fields (editable), never a circle
    // …and when the plain reading misses, the person's own model reads it (only theirs; none set = no model)
    onRead: async (text) => {
      line = text; circleCard = null; sendCard = null; done = null;
      // the ONE "+" door (shared with the phone): help, then the plain reading, then the person's own model through the
      // assistant engine; the line and what it answered are kept in the thread
      // a slow model is said while the person waits ("even geduld"); its answer replaces it (phone twin: the sheet's onRead)
      const r = await plusDoorNow().read(text, { asSelf, onSlow: () => { done = t('circle.bot.slow'); error = null; paint(); } });
      showRead(r);
    },
    // the answer on the question before sending: the same turn goes on, or nothing is sent (the shared door)
    onSendAnswer: async (answer) => {
      const asked = sendCard; sendCard = null; paint();
      if (asked) showRead(await plusDoorNow().answerSend(asked, answer, { asSelf, onSlow: () => { done = t('circle.bot.slow'); error = null; paint(); } }));
    },
    onCircleRun: async (circleId, how) => {
      const card = circleCard; circleCard = null;
      if (!card) return;
      // the pick on the card: no new line, the run's answer kept (the same shared exchange)
      // what the card carries, in order (the make-a-list card: the list, then the item on it); the first failure stops it
      ({ error = null, done = null } = await plusDoorNow().exchange({ asSelf }, async () => { for (const c of plusCardCommands(card)) { const r = await runInCircle(c, circleId, card?.door); if (r?.error) break; } return { error, done }; }, card, { ...how, to: circleId }) ?? {});   // the yes by the door of the line, as the no is
      paint(); readReplies();
    },
    // the card's no: the line was not done, said in the conversation (as a closed form is)
    onCircleCancel: async () => { const card = circleCard; circleCard = null; error = null; await plusDoorNow().cardRefused({ asSelf }, card); paint(); },
    onSave: async (id, filled) => {
      values = filled;
      const op = editId ? plusSaveOp(id, filled, { id: editId }) : plusOp(id, filled);
      if (op.error) { error = t(op.error); paint(); return; }
      // a form the "+" opened from a line is saved by that line's door (a yes as its no); one opened by its button, a tap
      const r = await call(op, editId ? undefined : plusDoorNow().formDoor({ asSelf }, id));
      if (r?.ok === false) { error = t('circle.vandaag.plus_failed', { error: r.error ?? '' }); paint(); return; }
      // counted on this device: the sheet offers what this person makes most first (My data shows and clears it)
      if (!editId) actionFrequency.bump(OWN_USAGE_SCOPE, id);
      // a form the "+" opened from a line: the conversation says it was saved
      if (!editId) await plusDoorNow().settled({ asSelf }, { saved: true, actId: id }).catch(() => null);
      // a page with no block showing it gets one (an ordinary, undoable page change) — so the person sees what they made
      const follow = editId ? null : plusFollowUp(_screensBook, id);
      if (follow) { await rawCallSkill('basis', follow.opId, follow.args).catch(() => null); _screensBook = await userScreenStore.get(); }
      close(); _showVandaag();
    },
    onRemove: editId ? async (id) => {
      const op = plusRemoveOp(id, { id: editId });
      if (op.error) { error = t(op.error); paint(); return; }
      const r = await call(op);
      if (r?.ok === false) { error = t('circle.vandaag.plus_failed', { error: r.error ?? '' }); paint(); return; }
      close(); _showVandaag();
    } : null,
    onShare: editId ? async (id, contact) => {
      const op = plusShareOp(id, { id: editId, with: contact });
      if (op.error) { error = t(op.error); paint(); return; }
      const r = await call(op);
      if (r?.ok === false) { error = r.error ?? t('circle.vandaag.plus_failed', { error: '' }); paint(); return; }
      close(); _showVandaag();
    } : null,
    onClose: () => leave(),
  });
  paint(); readReplies();
  refreshPins().catch(() => {});
}

function showVandaagCustomise() {
  // the edits run one after another, and closing waits for the last one — so the page never paints a book from
  // before an edit still in flight
  let pending = Promise.resolve();
  // what is open in the window and which list shows: the window's own paint state, kept between paints
  let ui = CUSTOMISE_UI_START;
  const w = openWindow({
    title: t('circle.vandaag.customise_title'),
    className: 'vandaag-customise__window',
    onClose: async () => {
      await pending;
      _screensBook = await userScreenStore.get();
      _showVandaag();
    },
  });
  w.sheet.appendChild(w.foot);
  const paint = () => renderVandaagCustomise(w.body, {
    foot: w.foot,
    model: customiseModel(_screensBook ?? { screens: [], activeId: null }, { circles: circlesCache ?? [] }),
    t,
    ui,
    onUi: (next) => { ui = next; paint(); },
    onAct: (act, args) => {
      pending = pending.then(async () => {
        const { opId, args: opArgs } = customiseOp(act, args ?? {});
        await rawCallSkill('basis', opId, opArgs).catch(() => null);
        _screensBook = await userScreenStore.get();
        paint();
      });
    },
  });
  paint();
}

// what a block on the person's pages asks for: a circle with news opens that circle, as its launcher tile does
function onScreenAction(action) {
  if (action?.kind === 'open-circle' && action.circleId) showDetail(action.circleId);
  // "Wacht op jou": a vote opens that circle's OPEN VOTES, where it is cast in one tap (the decisions view; Frits
  // 2026-11-20), as on the phone; a device offer the devices group; what was shared, its list.
  else if (action?.kind === 'open-votes' && action.circleId) showGovernance(action.circleId);
  else if (settingsGroupForAction(action)) showMyData({ group: settingsGroupForAction(action) });
  else if (action?.kind === 'open-shared-with-me') showSharedWithMe();
  // "Nieuw voor jou": opening a row is reading it (on every device), and it goes to the thing itself
  else if (action?.kind === 'for-you-open' && action.row) {
    const marked = readMarks.markRows([action.row]).catch(() => {});
    if (action.row.open?.kind === 'thread') showContactThread(action.row.open.id).catch(() => {});
    else if (action.row.open?.kind === 'nearby') showNearby();
    else if (action.row.open?.id) showDetail(action.row.open.id);
    else marked.then(() => _showVandaag()).catch(() => {});   // nothing to open (a removal from a circle now gone): it is read, Today again
  }
  else if (action?.kind === 'for-you-read' && Array.isArray(action.rows)) {
    readMarks.markRows(action.rows).then(() => _showVandaag()).catch(() => {});
  }
  // an own row (no circle): the "+" sheet opened on it — change it or take it away
  else if (action?.kind === 'edit-own') { const edit = plusEditFor(action.item, action.noun); if (edit) showVandaagPlus({ edit }); }
  // the onboarding strip's acts: the handle through the profile op, the intro card seen on this device, begin
  else if (action?.kind === 'set-handle') {
    // the typed name is the display name, the handle is made from it; never silent (the walk's card just came back)
    saveNameCard(action.value, { callSkill: rawCallSkill })
      .then((r) => { globalThis.alert?.(nameCardWords(r, t)); if (r.ok) return _showVandaag(); return null; });
  }
  else if (action?.kind === 'intro-seen') { onboardingFlags.markIntroSeen().then(() => _showVandaag()); }
  // "Lees meer": the introduction's seven cards (src/v2/introDeck.js); closed or read through, Today again without the card
  else if (action?.kind === 'intro-more') { onboardingFlags.markIntroSeen().then(() => openIntroDeck()); }
  // the key card: its explicit "Toon" is the only way the words open from Vandaag; "Later" puts it away for a while
  else if (action?.kind === 'key-show') showMnemonicReveal({ fromKeyCard: true });
  else if (action?.kind === 'key-later') { onboardingFlags.snoozeKey(keySnoozeUntil()).then(() => _showVandaag()); }
  // the reach card: the connection points, where a relay is added (the question that asks stays quiet after 'Later')
  else if (action?.kind === 'open-points') showConnectionPoints();
  // the retire card: Retire my other devices again (the one retire screen: the circles, and "I was the only one")
  else if (action?.kind === 'open-retire') showReplaceDeviceFlow({ onClosed: () => { circleSealStrategies.clear(); _showVandaag(); } });
  else if (action?.kind === 'create-circle') openCreateCircleWizard();
  else if (action?.kind === 'join-circle') showJoinCircle();
  // a card's one action that IS an op (a chore done): through the waist, then the page repaints
  else if (action?.kind === 'row-op' && action.op?.app && action.op?.opId) {
    Promise.resolve(rawCallSkill(action.op.app, action.op.opId, action.op.args ?? {})).catch(() => null).then(() => _showVandaag());
  }
}

// (Batch 5) `showStream` is GONE — the cross-circle Stream VIEW retired (α.3 already removed its tab;
// the function sat unreachable since). The LOG is untouched: `allCircleRows`/`projectEntries` remain the
// projectors every surface uses — the Stream was only ever a view over them.

// MIJ'S HEAD (`screenHead.js`): Me's blocks as last read for its key, kept current by the circles' items, the event log
// and the agent registry (a profile's facts are the registry's, no circle's) — a tab landing on a fresh head reads nothing.
let _mijHead = null;
let _mijShown = 0;   // bumped whenever a screen replaces the tab's own: a read that finishes after it paints nothing
let _mijPaint = null;
const _mijReads = { landings: 0, materializes: 0, ops: 0 };
if (typeof window !== 'undefined') window.onderlingMijReads = _mijReads;
// the person's own record, read back (a debug / e2e seam; the same projection My data exports)
if (typeof window !== 'undefined') window.onderlingOwnActions = () => ownActionRows(eventLog);
function mijHead() {
  if (_mijHead || typeof circleHouseholdAgent?.onCircleChanged !== 'function') return _mijHead;
  _mijHead = createScreenHead({ subscribe: [
    (fn) => circleHouseholdAgent.onCircleChanged(fn),
    (fn) => eventLog.subscribe(fn),
    (fn) => circleHouseholdAgent.onRegistryChanged?.(fn) ?? (() => {}),
  ] });
  _mijHead.onUpdate((blocks) => { _mijPaint?.(blocks); });   // only while the persona panel is open
  return _mijHead;
}

// THE ME PANEL (`src/v2/personaPanel.js`): what the persona button opens, over the tab that is showing, in the shared
// window (title = the name, ✕): a tab per persona when the device holds several, then the rows the shared `mePanelView`
// lists (the availability with "Change", "Name and personas" ›, "Which personas the app shows" › with several, "Your
// devices" ›) and "Share my card" as its primary button. The name and the device count come from the declared Me
// blocks, read through Mij's head.
let _panelClose = null;
let _panelRepaint = null;   // the open panel painted again from what it holds (the relay fact changed)
async function showPersonaPanel(selected = null) {
  _panelClose?.();
  await refreshSelfSet();
  // the tab it opens on: the one asked for, else the one persona the switcher shows, else the general self
  const model = personaPanelModel({ held: _selfSet.held, selected: selected ?? writeAs(_selfSet.on) });
  let open = true;
  let blocks = null;
  const view = () => mePanelView({ model, blocks, availability: _availabilityNow, connected: connectedNow(),
    shown: _selfSet.on, actions: meActionsFor(basisManifest), t });
  const layer = document.createElement('div');
  document.body.appendChild(layer);
  const w = renderPersonaPanel(layer, { view: view(), t,
    onRow: (id) => {
      if (id === 'availability') { shut(); showAvailability({ onDone: () => { refreshPersonaButton(); backToTab(); } }); }   // saved, the ring follows
      else if (id === 'name') { shut(); openAboutMePanel(model.selected); }
      else if (id === 'show-as') { shut(); showPersonaSwitcher(); }
      else if (id === 'devices') { shut(); showMyData({ group: settingsGroupForAction({ kind: 'open-my-data' }) }); }
    },
    onTab: (id) => showPersonaPanel(id),
    // the Me actions are DECLARED (manifest `meActions`); this is what each id does here
    onAction: (id) => { shut(); runMeAction(id); },
    onClose: () => { open = false; _mijPaint = null; _panelClose = null; _panelRepaint = null; layer.remove(); },
  });
  function shut() { if (open) w.close(); }
  _panelClose = shut;
  const rerender = () => { if (open) w.repaint(view()); };
  _panelRepaint = rerender;
  const mijSelf = model.mijSelf ? { ...model.mijSelf, deviceId: circleHouseholdAgent?.persona?.(model.mijSelf.id)?.enrolledDevice?.deviceId ?? null } : null;
  _mijPaint = (b) => { blocks = b; rerender(); };
  const counted = (...a) => { _mijReads.ops += 1; return rawCallSkill(...a); };
  const readMij = async () => { _mijReads.materializes += 1; return mijScreenBlocks({ hostOps: {
    callSkill: counted, eventLog, circles: circlesShown(), ...(mijSelf ? { mijSelf } : {}),
    seenAt: readSeenAt(), myRefs: unreadMyRefs, readIds: readMarks.ids(), selfIn: mySelfIn,
    deviceId: circleHouseholdAgent?.myDeviceId?.() ?? null,
    // the browser's own name, for "this device" when the person never named it
    deviceName: browserDeviceName(globalThis.navigator?.userAgent),
  } }); };
  const head = mijHead();
  const key = JSON.stringify({ circles: circlesShown().map((c) => c?.id).filter(Boolean).sort(), selves: [...(_selfSet.on ?? [])].sort(), self: mijSelf?.id ?? null });
  _mijReads.landings += 1;
  blocks = await (head ? head.land(key, readMij) : readMij()).catch((err) => { console.warn('[persona panel] blocks failed', err?.message ?? err); return []; });
  rerender();
}

/** Back to the tab the person was on (a screen opened from the persona panel, the "+" or the settings button). */
function backToTab() { repaintActiveTab(); }

// Share my contact (2026-09-19, Frits: "simply link to the website, including the contact"): the card pinboard makes
// (`getContactShareQr` — webid, key, name, the address I am written to, my relay), painted three ways. The LINK is
// this app's own URL with the card in the fragment; opening it adds the contact (see the boot's `#contact=` hook).
// Every showing mints a NEW link (L806, Frits 2026-11-12): its first opener reaches me directly, anyone after is a
// request; the panel says the link's state and offers to withdraw it (a fresh link is shown after).
// The route ticks (cardRoutes.js) hold while the panel is open; a flip shows the card again with the routes ticked.
async function showShareMyContact(routes = null) {
  hideTabBar();
  const { payload, link, qr, token, available, ticked } = await loadShareMyContact({ callSkill: rawCallSkill, appUrl: `${window.location.origin}${window.location.pathname}`, routes });
  const linkState = token ? sharedLinkWords(await sharedLinkState({ callSkill: rawCallSkill, token }), { t, lang: currentLang() }) : null;
  const onWithdraw = token ? async () => { await withdrawSharedLink({ callSkill: rawCallSkill, token }); await showShareMyContact(ticked); } : null;
  const onFlipRoute = (route) => { showShareMyContact(flipCardRoute(available, ticked, route)); };
  renderShareMyContact(rootEl, { payload, link, qr, linkState, onWithdraw, available, ticked, onFlipRoute, t, onBack: backToTab, backLabel: t('circle.back_to', { place: t(settingsBackFor(_activeTab, basisManifest).labelKey) }) });
}

// SILENT out-of-circle delivery — the "shared with me" inbox (a Mij sub-screen). Reads the
// per-user store (sealed copies peers pushed to this device over the relay) and renders the
// SHARED view projector; back returns to Mij. web ≡ mobile: both platforms surface the SAME
// view over the SAME `buildSharedWithMe`/`openSharedCopy` selector — this is just the web
// adapter (read the store, feed the projector).
//
// OPENING: a sealed copy is opened with THIS device's own network-derived sealing opener —
// `sealingKeyPairFromNetworkKey(myNetworkSecret)` → `makeOpener(privateKey)`, built via the
// shared `openerForIdentity` bridge over the chat agent's identity (`agent.sa.agent.identity`,
// the same one the peer address — hence the recipient network key — is derived from). The
// network secret stays ENCAPSULATED in the identity (only the opener closure escapes). When no
// identity is available the opener is null and `onOpen` stays DENY-SAFE (a row tap is a no-op,
// never ciphertext), exactly as the mobile SharedWithMeScreen degrades.
async function showSharedWithMe() {
  hideTabBar();
  let received = [];
  try { received = await sharedWithMeStore.list(); } catch { received = []; }
  // Project the raw store entries through the SHARED selector (newest-first, row shape) — the
  // SAME projection the mobile SharedWithMeScreen runs internally (web ≡ mobile).
  const entries = buildSharedWithMe(received);
  const opener = openerForIdentity(circleCoreAgent?.identity);   // network-derived; null → deny-safe no-op
  renderSharedWithMe(rootEl, {
    entries, t,
    onBack: backToTab, backLabel: t('circle.back_to', { place: t(settingsBackFor(_activeTab, basisManifest).labelKey) }),
    onOpen: async (entry) => {
      if (typeof opener !== 'function') return;   // deny-safe: no opener → no-op (no leak)
      try { await openSharedCopy(entry, opener); } catch { /* wrong key / not a recipient — deny-safe */ }
    },
  });
}

/**
 * The people this device blocks. Reads the ONE block set (`basis:muted` — the same set the
 * transport refuses on and the stream filters by), names them against the circle roster, and
 * offers the only undo there is.
 */
async function showBlocked() {
  hideTabBar();
  const paint = async (loading) => {
    let peers = [];
    let entries = [];   // the same set with the name and day each block was made under
    let members = [];
    if (!loading) {
      try { const r = await rawCallSkill('basis', 'muted', {}); peers = r?.peers ?? []; entries = r?.entries ?? []; } catch { peers = []; entries = []; }
      // The roster is only here to put NAMES on keys — a screen that fails to load it still shows the
      // list (as keys), because a block you cannot see is worse than one you cannot read.
      try {
        const res = await rawCallSkill('pinboard', 'listGroupMembers', { groupId: getActiveCircle() });
        members = normalizeCircleMembers(res);
      } catch { members = []; }
    }
    renderBlockedList(rootEl, {
      rows: buildBlockedList({ peers, entries, members }),
      t, lang: currentLang(), loading, onBack: showContacts,
      onUnblock: async (key) => {
        try { await rawCallSkill('basis', 'unmute', { peer: key }); } catch { /* re-read tells the truth */ }
        await paint(false);
      },
    });
  };
  await paint(true);
  await paint(false);
}

/** This device's log as the person may copy it (codes + numbers only); nothing is sent from here. */
function showLogReport() {
  showSettingsPage();
  const { text, n } = logReportView({ version: APP_VERSION || null, at: Date.now() });
  renderLogReport(rootEl, { text, n, t, onBack: () => showSettingsHome() });   // its door is at the foot of the settings home
}

// A settings group's screen (from Instellingen, the gear on Mij): the group's declared sections, painted by the one
// painter map; without a group, the settings home.
/**
 * The ADVANCED surface (the "default places for any new opId" rule): every op without a
 * bespoke screen, listed and reachable — no-arg ops run through the waist, arg-taking ops
 * point at their chat form — plus the register's settable values through `set-param`.
 * The op list is the coverage matrix's complement (shared `advancedOpRows`), so a new
 * surface-less opId lands here automatically; nothing can be invisible by omission.
 */
async function showAdvanced() {
  showSettingsPage();
  const ops = advancedOpRows({ manifests: Object.values(circleManifestsByOrigin) });
  let params = [];
  try { params = (await rawCallSkill('params', 'list-user-params', {}))?.params ?? []; } catch { /* register absent → ops only */ }

  rootEl.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.className = 'cc-advanced';
  // the page header (the shared part): back to the settings home on its own line, above the title
  wrap.appendChild(paintHeader({ back: { label: t('circle.settings_home.title'), onBack: () => showSettingsHome() }, title: t('circle.advanced.title') }));

  // ── the settable values ────────────────────────────────────────────────────
  const ph = document.createElement('h3');
  ph.textContent = t('circle.advanced.params_title');
  wrap.appendChild(ph);
  const hint = document.createElement('p');
  hint.className = 'muted';
  hint.textContent = t('circle.advanced.params_hint');
  wrap.appendChild(hint);
  // projected from the register (labels, a control per kind, grouped by scope); a change is the one `set-param` op
  const settings = settingsProjection(params);
  renderSettingsGroups(wrap, {
    projection: settings, t,
    onSet: async (row, input) => {
      const value = settings.valueFor(row, input);
      if (value && typeof value === 'object' && !Array.isArray(value) && value.error) return { errorKey: value.error };
      const r = await rawCallSkill('params', 'set-param', { key: row.key, value }).catch(() => ({ ok: false }));
      return r?.ok ? { ok: true } : { errorKey: 'circle.params.save_failed' };
    },
  });

  // ── the surface-less ops ───────────────────────────────────────────────────
  const oh = document.createElement('h3');
  oh.textContent = t('circle.advanced.ops_title');
  wrap.appendChild(oh);
  if (!ops.length) {
    const empty = document.createElement('p');
    empty.textContent = t('circle.advanced.ops_empty');
    wrap.appendChild(empty);
  }
  // Grouped, not flat. Twenty rows in one column is a place things are put; nobody reads it, which is
  // how ops that had lost their door could sit here and still be unreachable in practice. The shelf is
  // declared on the op (`group`) and projected by `advancedOpRows`, so both shells shelve identically.
  let lastGroup = null;
  for (const o of ops) {
    if (o.group !== lastGroup) {
      lastGroup = o.group;
      const gh = document.createElement('h4');
      gh.className = 'cc-advanced__group';
      gh.dataset.group = o.group;
      gh.textContent = t(`circle.advanced.group.${o.group}`);
      wrap.appendChild(gh);
    }
    const row = document.createElement('div');
    row.className = 'cc-advanced__op';
    row.style.cssText = 'display:flex;gap:.5rem;align-items:baseline;justify-content:space-between;padding:.3rem 0;border-bottom:1px solid var(--line,#eee);';
    const left = document.createElement('div');
    const name = document.createElement('code');
    name.textContent = `${o.app}:${o.op}`;
    left.appendChild(name);
    if (o.description) {
      const d = document.createElement('div');
      d.className = 'muted';
      d.textContent = o.description;
      left.appendChild(d);
    }
    const right = document.createElement('div');
    if (o.runnable) {
      const run = document.createElement('button');
      run.type = 'button';
      run.className = 'cc-btn cc-btn--quiet';
      run.textContent = t('circle.advanced.run');
      run.addEventListener('click', async () => {
        run.disabled = true;
        const r = await rawCallSkill(o.app, o.op, {}).catch(() => null);
        run.textContent = r && r.ok !== false ? t('circle.advanced.ran') : '✗';
        setTimeout(() => { run.disabled = false; run.textContent = t('circle.advanced.run'); }, 1500);
      });
      right.appendChild(run);
    } else {
      // An argument-taking op gets a FORM of its own — the same docked page panel `set-relay` uses,
      // built from the op's params (mobile paints the same form as a sheet). The slash stays a hint.
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'cc-btn cc-btn--quiet';
      open.textContent = t('circle.advanced.open');
      open.addEventListener('click', () => {
        const manifest = circleManifestsByOrigin?.[o.app];
        const declared = manifest?.operations?.find((x) => x.id === o.op) ?? { id: o.op, params: o.params, description: o.description };
        const op = { ...declared, surfaces: { ...(declared.surfaces ?? {}), page: { kind: 'side-panel', title: `${o.app}:${o.op}`, ...(declared.surfaces?.page ?? {}) } } };
        openPagePanel({
          container: ensurePagePanel(), doc: document, op, appOrigin: o.app, callSkill: rawCallSkill,
          onClose: () => {}, onDispatched: () => {}, t,
        });
      });
      right.appendChild(open);
      if (o.slash) {
        const via = document.createElement('span');
        via.className = 'muted';
        via.style.marginLeft = '.5rem';
        via.textContent = t('circle.advanced.via_chat', { slash: o.slash });
        right.appendChild(via);
      }
    }
    row.append(left, right);
    wrap.appendChild(row);
  }
  rootEl.appendChild(wrap);
}

/** The one docked <aside> every page form opens in (the relay panel, an advanced-tab form, …). */
function ensurePagePanel() {
  let panel = document.getElementById('page-panel');
  if (!panel) {
    panel = document.createElement('aside');
    panel.id = 'page-panel';
    panel.className = 'cc-page-panel';
    panel.hidden = true;
    document.body.appendChild(panel);
  }
  return panel;
}

async function showMyData(opts) {
  // a settings group's screen (from the gear on Mij): the same sections and handlers, only that group's, in its order
  const group = typeof opts?.group === 'string' ? settingsGroupFor(basisManifest, opts.group) : null;
  // every section lives in a group now: without one there is nothing to show but the groups themselves
  if (!group) { showSettingsHome(); return; }
  // a ceremony or wizard that closes comes back to the screen it was opened from (a scanned offer is taken once)
  const again = () => showMyData({ ...opts, screenOffer: null, focus: null });
  // the row "Find a setting" opened this screen at: in view and marked while the screen first paints (its late
  // repaints, as the assistant's state arrives, keep it in view for the mark's time)
  const focusUntil = typeof opts?.focus === 'string' ? Date.now() + SETTINGS_FOUND_MARK_MS : 0;
  const focusNow = () => (Date.now() < focusUntil ? opts.focus : null);
  let screenOffer = opts?.screenOffer ?? null;
  const takeScreenOffer = () => { const o = screenOffer; screenOffer = null; return o; };
  try { deliverySettingsCache = await deliverySettingsStore.get(); } catch { /* keep the defaults */ }
  // the selves this device holds now (a persona made since the last refresh): the pairing form asks which one a screen is for
  try { await refreshSelfSet(); } catch { /* the set as held stands */ }
  showSettingsPage();
  let dataLocation = {}; let podStatus = {}; let privacy = []; let metrics = {}; let devices = []; let companions = []; let companionsPending = null;
  // 'How the bot shows actions' only for a person with a bot that acts (a contact bot other than Help)
  let showBotActions = false;
  let weekOverview = undefined;   // the person's own week overview switch (once their clock is up)
  // the actual pod sign-in state (reuses podAuth), + a sign-in button when local-only.
  // Through the waist, like every other affordance: the panel asks the OP, and the op is the only thing
  // that knows podAuth. A screen that reaches the substrate directly is a second implementation of the
  // same capability, and the manifest stops describing what the buttons do.
  // the provider the person named (the field on My data), else the default
  const onSignIn = (issuer = null) => Promise.resolve(rawCallSkill('basis', 'signin', issuer ? { issuer } : {}))
    .catch((e) => globalThis.alert?.(e?.message ?? t('circle.mydata.pod_sign_in_failed')));
  // launch the existing restore wizard in a modal overlay; reveal
  // the recovery phrase via the pinboard `getMnemonicOnce` skill (shown once).
  const onRestore = () => mountMyDataWizard(renderRestoreFromMnemonicWizard);
  // The recovery file: the circle list, sealed to the phrase — save it, or load it after a restore.
  const onExportRecovery = () => mountMyDataWizard(renderRecoveryExportWizard);
  const onImportRecovery = () => mountMyDataWizard(renderRecoveryImportWizard, { onDispatched: () => again() });
  // Add-a-device: the enroll ceremony as its declared flow (the phrase is typed on THIS device).
  const onEnroll = () => showEnrollDeviceFlow();
  const onReceivePersonas = () => showReceivePersonas();
  // Device revocation: the ceremony on THIS (surviving) device — re-opens My-data when it closes
  // so the tombstone shows.
  const onRevokeDevice = (deviceId) => showRevokeDeviceFlow(deviceId, { onClosed: () => again() });
  // The replace ceremony: retire every other device in one act, after a restore.
  const onReplaceDevice = () => showReplaceDeviceFlow({ onClosed: () => { circleSealStrategies.clear(); again(); } });
  const onClaimCompanion = () => showClaimCompanionFlow({ onClosed: () => again() });
  // "Make this device my primary contact address": announce this device's address in every circle with the
  // primary flag — others then deliver here first (sync-policy §12). Said back with the count that took it.
  const onMakePrimary = async () => {
    const r = await makeThisDevicePrimary({ agent: _peerAgent, personas: _selfSet.on }).catch(() => ({ circles: 0, announced: 0, failed: [] }));
    try { const w = makePrimaryResultWords(r); window.alert(t(w.key, w.params)); } catch { /* headless */ }
  };
  const onViewMnemonic = () => showMnemonicReveal();
  const onCheckMnemonic = () => showCheckMnemonic();
  // web-push toggle. State is read from the live PushManager so the screen
  // reflects reality; toggling subscribes/unsubscribes + tells pinboard.
  let notifications = { supported: false, permission: 'default', subscribed: false };
  const onToggleNotifications = async () => {
    const res = notifications.subscribed
      ? await disableWebPush({ callSkill: rawCallSkill })
      : await enableWebPush({ callSkill: rawCallSkill });
    if (!res.ok && res.reason && res.reason !== 'denied') {
      globalThis.alert?.(t(`circle.mydata.notif_err_${res.reason.replace(/-/g, '_')}`, { defaultValue: res.reason }));
    }
    notifications = await getWebPushState();
    rerender();
  };
  // S6.C — surface preference (how the bot shows actions); set updates the store + repaints.
  const onSetSurfacePref = (v) => { circleSurfacePref.set(v).then(rerender).catch(() => {}); };
  // Global app language: persist the choice, switch, and re-render Mij now (other screens pick it up on next
  // open, since every show*() calls t() fresh).
  const onSetAppLang = async (lng) => {
    if (lng !== 'nl' && lng !== 'en') return;
    await setLang(lng);
    // localStorage stays the PRE-BOOT CACHE (i18n initialises before the agent); the register is
    // the authority (device-params consolidation).
    // pre-boot cache of app.lang
    try { localStorage.setItem(storageName('language'), lng); } catch { /* best-effort */ }
    circleHouseholdAgent?.callSkill?.('params', 'set-param', { key: 'app.lang', value: lng })
      .catch(() => { /* the cache stands */ });
    if (group) showMyData({ group: group.id }); else showSettingsHome();
  };
  // Display theme: persist + stamp data-theme live (the pre-paint hook in
  // index.html reads the same key at boot; 'system' = follow the OS).
  // S6.D — is the conversational "chat" projection AI-enriched in THIS circle?
  // (user-loaded LLM + circle policy.llmTool + a configured provider).
  let chatAi = { enriched: false, reason: 'no-provider' };
  let userLlmCfg = {};
  const userLlmStore = createUserLlmDefaultStore(localStorageUserLlmIo());
  (async () => {
    try {
      const pol = await policyStore.get(getActiveCircle());
      userLlmCfg = await userLlmStore.get();
      chatAi = resolveChatAi({
        circleLlmTool: pol?.llmTool ?? CIRCLE_LLM_POLICY,
        userLlmMode: userLlmCfg?.mode,
        hasProvider: !!CIRCLE_LLM_BASEURL || !!userLlmCfg?.llmBaseUrl,
      });
      rerender();
    } catch { /* keep the safe default */ }
  })();
  // Persist the member's assistant endpoint, then rebuild the LIVE providers (no reload). The guard runs
  // both here (inline message) and inside circleApplyUserLlm; returns an error string or null (success).
  const onSaveUserLlm = async (cfg) => {
    const guardErr = validateUserLlmConfig(cfg);
    if (guardErr) return guardErr;
    userLlmCfg = await userLlmStore.set(cfg).catch(() => cfg);
    const r = typeof circleApplyUserLlm === 'function' ? circleApplyUserLlm(userLlmCfg) : { ok: true };
    if (!r || !r.ok) return (r && r.error) || 'could not apply';
    // Providers are swapped live (no reload). Don't rerender the whole panel here — it would wipe the
    // form's "Saved." confirmation; the chatAi status note refreshes on the next open.
    return null;
  };
  // what this person used most, per circle, on this device (the counter behind "Veel gebruikt"); shown and forgettable
  const frequentRows = () => usageRows(actionFrequency.snapshot(), {
    names: { ...Object.fromEntries((circlesCache ?? []).map((c) => [c.id, c.name ?? ''])), [OWN_USAGE_SCOPE]: t('circle.mydata.frequent_own') }, t,
    labelOf: (scope, key) => { if (scope !== OWN_USAGE_SCOPE) return null; const a = PLUS_ACTS.find((x) => x.id === key); return a ? plusLabel(t, a) : key; },
  });
  const rerender = () => renderCircleMyData(rootEl, { screenOffer: takeScreenOffer(), dataLocation, podStatus, privacy, metrics, t, onBack: showSettingsHome,
    only: group.sections.map((sec) => sec.id), groupTitle: t(group.labelKey), focus: focusNow(),
    frequent: frequentRows(), onClearFrequent: () => { actionFrequency.clear(); rerender(); },
    // how many posts the person's own model judges a day for matching (the registered param, set through the waist)
    matchCap: { value: circleHouseholdAgent?.getParamValue?.(MATCH_JUDGE_PER_DAY_KEY), onSet: async (n) => { await rawCallSkill('params', 'set-param', { key: MATCH_JUDGE_PER_DAY_KEY, value: n }); } },
    // the person's own record (ownActions.js): its switch (the registered param, set through the waist), how much is
    // kept, a file to save, the wipe — the agent's own methods, as the history export is
    ownActions: circleHouseholdAgent?.ownActionRows ? {
      on: circleHouseholdAgent.getParamValue?.(OWN_RECORD_KEY) !== false,
      count: circleHouseholdAgent.ownActionRows().length,
      onToggle: async () => {
        const on = circleHouseholdAgent.getParamValue?.(OWN_RECORD_KEY) !== false;
        try { await rawCallSkill('params', 'set-param', { key: OWN_RECORD_KEY, value: !on }); } catch { /* the row re-reads the truth */ }
        rerender();
      },
      onExport: () => {
        const url = URL.createObjectURL(new Blob([circleHouseholdAgent.exportOwnActions()], { type: 'application/json' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = `onderling-handelingen-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(url);
      },
      onWipe: () => circleHouseholdAgent.wipeOwnActions(),
    } : null,
    // the doors a group's sections open, and the week switch
    doors: { points: showConnectionPoints },
    weekOverview,
    // disconnect the pod (the `signout` op, through the waist), then read the state again; a bot's /koppel link, pasted
    onSignOut: () => Promise.resolve(rawCallSkill('basis', 'signout', {})).catch(() => null).then(() => again()),
    onLinkBot: typeof _openBotLink === 'function' ? _openBotLink : null,
    // The person's lock on this browser: host acts onto the key door. The code goes ONLY into the door's own calls
    // below; nothing here logs it, stores it or hands it to the waist (no op), and a failure is reported by code alone.
    appLock: typeof keyDoor?.setLock === 'function' ? {
      on: appLockOn,
      set: async (code) => {
        try { await keyDoor.setLock(code); } catch { return { ok: false, code: 'failed' }; }
        // another open tab holds the door's old shape: it reloads onto the lock screen
        tellOtherTabsLocked();
        appLockOn = true; again(); return { ok: true };
      },
      clear: async (code) => {
        // asked once, and checked on a SECOND door object: a wrong code never touches this tab's open door
        const probe = pickRootKeyStore({ fallbackVault: makeBrowserVault(storageName('vaultOwnerRoot')) });
        if (!(await probe.unlock(code).catch(() => false))) return { ok: false, code: 'wrong' };
        try { await keyDoor.clearLock(); } catch { return { ok: false, code: 'failed' }; }
        // another open tab still holds the locked shape's door key: a seed it wrote now would be sealed under a key the
        // store no longer uses and lost at the next read. It reloads and finds the open door.
        tellOtherTabsLocked();
        appLockOn = false; again(); return { ok: true };
      },
      // the door key leaves this tab's memory, and every other tab's; the reload opens on the lock screen
      lockNow: () => { tellOtherTabsLocked(); keyDoor.lock(); window.location.reload(); },
    } : null,
    onSignIn, podIssuerDefault: podAuth.resolveIssuer()?.url ?? null, podIssuers: podAuth.KNOWN_ISSUERS, onViewMnemonic, onCheckMnemonic, onRestore, onEnroll, onReceivePersonas, onRemoveEverything: async () => { const r = await rawCallSkill('basis', 'remove-everything-here', { confirmed: true }); if (r?.ok) tellOtherTabsRemoving(); return r; }, devicesNeedPhrase: circleHouseholdAgent?.hasRecoverySeal?.() === false, onExportRecovery, onImportRecovery, onReplaceDevice, onClaimCompanion, onMakePrimary, devices, thisDeviceId: circleHouseholdAgent?.myDeviceId?.() ?? null, deviceName: browserDeviceName(globalThis.navigator?.userAgent), onRevokeDevice, notifications, onToggleNotifications,
    // MY AGENTS — the nodes this person owns, and what another agent (their household bot) may do there. The picker's
    // rows come from the node itself and the shared projection; the grant is one op through the waist.
    companions,
    companionsPending,
    onOpenCompanionGrant: (node) => loadCompanionGrantPicker({ callSkill: rawCallSkill, node, t }),
    onGrantCompanion: async (args) => companionGrantText(await rawCallSkill('household', 'grantCompanion', args).catch(() => null), t),
    onLoadCompanionGrants: (node) => loadCompanionGrantRows({ callSkill: rawCallSkill, node, t }),
    onRevokeCompanionGrant: async ({ node, to }) => companionRevokeText(await rawCallSkill('household', 'revokeCompanionGrant', { node, to }).catch(() => null), t),
    // CONNECTIONS — screens that are yours, somewhere else. The rows and the pick menus come from
    // the shared projections (the menu IS the manifest); the shell only paints and dispatches, and
    // every write goes through the waist.
    connections: connectionRows({ surfaces: connectionsCache, circles: circleListForConnections() }),
    onUnpairConnection: async (viewPubKey) => {
      try { await circleHouseholdAgent.callSkill('household', 'revokeSurface', { viewPubKey }); } catch { /* the list re-reads */ }
      await refreshConnections();
      rerender();
    },
    connectionChoices: {
      // The SAME manifests the circle bot composes — one source, so the pick menu and the
      // dispatch catalogue can never disagree about what an op is.
      ops: connectionOpChoices({ manifests: connectionManifestSources() }),
      sections: connectionSectionChoices({ circles: circleListForConnections() }),
      // which self the screen is for (a persona issues its grants as itself): the switcher's set
      self: connectionSelfChoice({ held: _selfSet.held, on: _selfSet.on }),
    },
    // the shared pairing: offer → the code picked from three → the grant (the shell never calls the op)
    screenPairing: circleHouseholdAgent ? screenPairing() : null,
    onPaired: async () => { await refreshConnections(); rerender(); },
    delivery: deliverySettingsCache,
    onSetDelivery: async (patch) => {
      try { deliverySettingsCache = await deliverySettingsStore.set(patch); } catch { /* keep the old view */ }
      rerender();
    },
    // What this device keeps (sync-policy §11) — read live from the register; written through set-param.
    syncSelection: (() => {
      const sel = makeSyncSelection({ getParamValue: (k) => circleHouseholdAgent?.getParamValue?.(k) });
      return {
        silos: Object.fromEntries(SYNC_SILOS.map((silo) => [silo, sel.siloOn(silo)])),
        fileBytes: sel.fileBytes(),
        kringenOff: sel.kringenOff(),
        kringen: circleListForConnections(),
      };
    })(),
    onSetSync: async ({ silo, value, fileBytes, kringId, on } = {}) => {
      const set = (key, v) => circleHouseholdAgent.callSkill('params', 'set-param', { key, value: v });
      try {
        if (silo && SYNC_SILO_PARAM_KEYS[silo]) await set(SYNC_SILO_PARAM_KEYS[silo], value !== false);
        if (fileBytes) await set(SYNC_FILE_BYTES_PARAM_KEY, fileBytes === 'description' ? 'description' : 'full');
        if (kringId) {
          const cur = parseKringenOff(circleHouseholdAgent?.getParamValue?.(SYNC_KRINGEN_OFF_PARAM_KEY));
          if (on === false) cur.add(kringId); else cur.delete(kringId);
          await set(SYNC_KRINGEN_OFF_PARAM_KEY, serializeKringenOff(cur));
        }
      } catch { /* the section re-reads */ }
      rerender();
    },
    shareNknAddress: circleHouseholdAgent?.getParamValue?.(SHARE_NKN_ADDRESS_PARAM_KEY) !== false,
    onSetShareAddress: async (allowed) => {
      try { await circleHouseholdAgent.callSkill('params', 'set-param', { key: SHARE_NKN_ADDRESS_PARAM_KEY, value: allowed !== false }); } catch { /* the row re-reads */ }
      rerender();
    },
    // Message cleanup — the conversation is the RECORD (never expires by policy); this is the user's own
    // explicit deletion, taking effect NOW in the conversation they are looking at. Returns the real count.
    onPurgeMessages: (days) => eventLog.purgeConversation({ olderThanMs: daysToMs(normalizeRetentionDays(days)) }),
    surfacePref: circleSurfacePref.get(), onSetSurfacePref: showBotActions ? onSetSurfacePref : null, appLang: currentLang(), onSetAppLang, themePref: getThemePref(), onSetTheme: (v) => { if (setThemePref(v)) rerender(); }, chatAi, userLlm: userLlmCfg, onSaveUserLlm, validateUserLlm: validateUserLlmConfig,
    // in-app relay setting (no rebuild): the field shows the saved setting; env is the placeholder fallback. Edited
    // inline, as on the phone (the set-relay op's own handler, `applyRelayUrl`)
    relayUrl: resolveRelayUrl(localStorageRelayIo().load(), ''), relayEnvUrl: CIRCLE_RELAY_ENV,
    // a tester code typed beside the address is kept for it first (`saveRelayWithCode`); the field says only THAT one is kept
    onSaveRelay: (url, code) => saveRelayWithCode({ callSkill: rawCallSkill, apply: applyRelayUrl, url, code }),
    relayCodeKept: (url) => !!_peerAgent?.relayCodes?.has(url),
    // The personal history mirror — live health from the agent + the switch through the one
    // kind-gated write (the agent starts/stops the sink LIVE on the flip).
    // where the app opens on this device (a user param; the same write as every setting)
    startScreen: { value: circleHouseholdAgent?.getParamValue?.('home.startScreen') ?? 'vandaag', choices: START_SCREEN_CHOICES },
    onSetStartScreen: async (value) => {
      try { await circleHouseholdAgent.callSkill('params', 'set-param', { key: 'home.startScreen', value }); } catch { /* the row re-reads the truth */ }
      rerender();
    },
    // which button sits on the "+"'s own spot on this device (a user param; the same write as every setting)
    plusMiddle: { value: plusDialNow().middle?.id ?? 'none', choices: PLUS_MIDDLE_CHOICES },
    onSetPlusMiddle: async (value) => {
      try { await circleHouseholdAgent.callSkill('params', 'set-param', { key: PLUS_MIDDLE_KEY, value }); } catch { /* the row re-reads the truth */ }
      rerender();
    },
    historyMirror: {
      enabled: circleHouseholdAgent?.getParamValue?.('history.mirror') === true,
      status:  circleHouseholdAgent?.historyMirrorStatus?.() ?? null,
    },
    onToggleHistoryMirror: async () => {
      const on = circleHouseholdAgent?.getParamValue?.('history.mirror') === true;
      try { await circleHouseholdAgent.callSkill('params', 'set-param', { key: 'history.mirror', value: !on }); } catch { /* the row re-reads the truth */ }
      setTimeout(rerender, 400);   // give the live flip a beat, then show the real state
      rerender();
    },
    // the member lists on the pod: the same one kind-gated write as every setting (the next pod copy reads it)
    podMemberLists: {
      on: circleHouseholdAgent?.getParamValue?.(POD_MEMBER_LISTS_PARAM_KEY) === true,
      onToggle: async (next) => {
        try { await circleHouseholdAgent.callSkill('params', 'set-param', { key: POD_MEMBER_LISTS_PARAM_KEY, value: next === true }); } catch { /* the row re-reads the truth */ }
        rerender();
      },
    },
    onExportHistory: async () => {
      try {
        const json = await circleHouseholdAgent.exportHistoryArchive();
        const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = `onderling-geschiedenis-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(url);
      } catch (err) { console.warn('[history-export]', err?.message ?? err); }
    } });
  getWebPushState().then((s) => { notifications = s; rerender(); }).catch(() => {});
  // the person's own week overview: a row in their own store, switched here
  (async () => {
    const me = (await rawCallSkill('pinboard', 'whoAmI', {}).catch(() => null))?.webid ?? null;
    const clock = await personClock;
    if (!clock || !me) return;
    const toggle = async () => {
      weekOverview = { on: null, onToggle: toggle }; rerender();
      try { await switchPersonWeek(clock.book, me, !personWeekOn(clock.book, me)); } catch (e) { console.warn('[person-clock] switch failed:', e?.message ?? e); }
      weekOverview = { on: personWeekOn(clock.book, me), onToggle: toggle }; rerender();
    };
    weekOverview = { on: personWeekOn(clock.book, me), onToggle: toggle }; rerender();
  })().catch(() => {});
  rerender();
  const [loc, status, priv, met, profProps] = await Promise.all([
    rawCallSkill('pinboard', 'getDataLocation', {}).catch(() => null),
    rawCallSkill('pinboard', 'podSignInStatus', {}).catch(() => null),
    rawCallSkill('pinboard', 'getPrivacyNotice', { lang: currentLang() }).catch(() => null),
    rawCallSkill('pinboard', 'getMetrics', {}).catch(() => null),
    rawCallSkill('agents', 'getProfileProperties', { id: 'default' }).catch(() => null),
  ]);
  showBotActions = showsBotActionsSetting(await loadAllContacts().catch(() => []));
  // The enrolled-devices list (add-a-device bookkeeping): one row per registry delegation,
  // tombstones shown struck — the revoke door acts on the live ones.
  devices = Object.values(deviceDelegationsOf({ properties: profProps?.properties ?? {} }))
    .map((d) => ({ deviceId: d.deviceId, label: d.label ?? null, revoked: d.revoked === true }));
  // the nodes this person claimed (their own list; each node keeps its owner itself)
  companions = Object.values(ownedNodesOf({ properties: profProps?.properties ?? {} }))
    .map((n) => ({ node: n.address, short: n.label || `${n.address.slice(0, 8)}…` }));
  companionsPending = pendingRevokeLine({ properties: profProps?.properties ?? {} }, t);
  dataLocation = loc ?? {};
  podStatus = status ?? {};
  // Prefer the real Solid session over the (aspirational) pinboard op — read through the waist, so the
  // panel and the `whoami` op can never disagree about whether you are signed in.
  const sess = await rawCallSkill('basis', 'whoami', {}).catch(() => null);
  if (sess?.signedIn && sess.webid) {
    podStatus = { signedIn: true, webid: sess.webid };
    if (circleRealPodRouting?.podRoot) dataLocation = { ...dataLocation, podRoot: circleRealPodRouting.podRoot };
  } else if (sess?.signInError) {
    podStatus = { ...podStatus, signedIn: false, signInError: sess.signInError };   // the last sign-in came back failed
  } else if (sess && sess.ok !== false) {
    // not signed in by the session's own answer: a webid it still holds is a sign-in that has EXPIRED (podStatusLine)
    podStatus = { ...podStatus, signedIn: false, webid: sess.webid ?? null };
  }
  privacy = Array.isArray(priv?.sections) ? priv.sections : [];
  metrics = (met?.snapshot && typeof met.snapshot === 'object') ? met.snapshot : {};
  rerender();
}

/** The person's settings behind the gear on Mij: the declared groups, then the door to the circles' own settings. */
// THE HELP DOOR (Settings' Help, the intro's "more"): the Help circle, or the line that says it is not here (shared)
// THE FIRST OPEN (src/v2/firstOpen.js): the three doors on a screen of their own; any door ends it on this device, then
// Today, then what the door asks for: the one scanner (the scanQr op, as Me's "Scan") or the introduction's cards
function showFirstOpen() {
  hideTabBar();
  renderFirstOpen(rootEl, {
    t,
    onDoor: async (door) => {
      await onboardingFlags.markFirstOpenSeen();
      await showScreens();
      const then = firstOpenThen(door);
      if (then === 'scan') Promise.resolve(rawCallSkill('basis', 'scanQr', {})).catch(() => {});
      else if (then === 'intro') { await onboardingFlags.markIntroSeen(); openIntroDeck(); }
    },
  });
}

// THE INTRODUCTION (Today's "Nieuw bij Basis?" → "Lees meer"): the seven cards in the shared overlay; leaving it shows
// Today again (the card is gone: the intro was marked seen before the deck opened)
function openIntroDeck() {
  // every way out (its buttons, a click outside the card) paints Today again: the repaint the flag write sets off is not
  // reliably there in time (the click-outside spec was flaky under a full-suite load, 2026-11-17)
  mountMyDataWizard(({ container, onClose }) => renderIntroDeck({ container, t, onClose, look: introLookChoice() }), { afterClose: () => _showVandaag() });
}

function openHelpDoor() {
  const r = helpDoorTarget(circlesCache);
  if (r.kind === 'circle') { showDetail(r.circleId); return; }
  globalThis.alert?.(t(r.key));
}

// THE SETTINGS BUTTON's screen, from any tab: its back returns to that tab, named by it (`settingsBackFor`). A group's
// back comes here without a `from`: the tab it was opened on is still the one remembered.
let _settingsFrom = null;
async function showSettingsHome({ from } = {}) {
  if (from !== undefined) _settingsFrom = from;
  const back = settingsBackFor(_settingsFrom, basisManifest);
  // Advanced (raw parameter keys) in the Developer band, only behind the developer switch
  let developer = false;
  try { developer = (await circleHouseholdAgent?.callSkill?.('params', 'get-param', { key: DEVELOPER_PARAM_KEY }))?.value === true; } catch { /* off */ }
  showSettingsPage();
  renderSettingsHome(rootEl, {
    t, onBack: () => { const show = { screens: showScreens, circles: showLauncher, contacten: showContacts, nearby: showNearby }[back.tab] ?? showScreens; show(); },
    backPlace: t(back.labelKey),
    onAdvanced: developer ? showAdvanced : undefined,
    onOpenGroup: (id, { focus } = {}) => showMyData({ group: id, focus }),
    onOpenPerCircle: showSettingsCircleChooser,
    // another door at the foot (feedback): its op, through the waist, naming this screen's id (never words)
    onOpenDoor: (d) => {
      // help: the Help circle, where the Onderling bot answers (the intro's "more" opens the same)
      if (d?.target?.kind === 'nav' && d.target.to === 'help') { openHelpDoor(); return; }
      // the introduction's seven cards again (the manifest's settings door; phone twin: setIntroOpen)
      if (d?.target?.kind === 'nav' && d.target.to === 'intro') { openIntroDeck(); return; }
      // "Meld een probleem" beside Feedback geven: this device's log to copy
      if (d?.target?.kind === 'nav' && d.target.to === 'logReport') { showLogReport(); return; }
      if (d?.target?.kind !== 'op') return;
      // the op's own answer when it cannot open (no feedback contact in this build): said, never swallowed
      rawCallSkill('basis', d.target.opId, { screen: 'settingsHome' })
        .then((r) => { if (r?.error) globalThis.alert?.(String(r.error)); }).catch(() => {});
    },
    version: APP_VERSION,
  });
}

/** "Per kring": the person's circles, each opening that circle's own settings screen (a door, never a copy). */
function showSettingsCircleChooser() {
  showSettingsPage();
  renderCircleSettingsChooser(rootEl, {
    t, onBack: showSettingsHome,
    circles: (circlesCache ?? []).map((c) => ({ id: c.id, name: c.name ?? '' })),
    onOpenCircle: (id) => showSettings(id),
  });
}

// mount one of the existing wizard renderers (restore, recovery file, …)
// inside a dismissable modal overlay. The wizard owns its own DOM; we supply the
// container + the shared `rawCallSkill` (the wizards call `callSkill('pinboard', …)`).
function mountMyDataWizard(renderWizard, extraIn = {}) {
  // `afterClose`: what follows EVERY way out (the wizard's own button, a click outside), for a host that repaints behind it
  const { afterClose = null, windowTitle = null, ...extra } = extraIn ?? {};
  // `windowTitle`: the wizard opens in the shared window (its title, ✕, a click outside, Escape), not a card of its own;
  // the wizard then carries no Cancel of its own. The others move to it as each is touched.
  if (windowTitle) {
    const w = openWindow({ title: windowTitle, onClose: () => { if (typeof afterClose === 'function') afterClose(); } });
    try {
      renderWizard({ container: w.body, doc: document, callSkill: rawCallSkill, onClose: w.close, onDispatched: () => {}, setCloseGuard: () => {}, ...extra });
    } catch (err) { w.close(); globalThis.alert?.(err?.message ?? String(err)); }
    return;
  }
  const overlay = document.createElement('div');
  overlay.className = 'cc-mydata-modal';
  const card = document.createElement('div');
  card.className = 'cc-mydata-modal__card';
  overlay.appendChild(card);
  // A wizard with something to lose can refuse a click-outside (the join wizard asks first). Absent a
  // guard this is the same immediate dismissal it always was.
  let closeGuard = null;
  overlay.addEventListener('click', (e) => {
    if (e.target !== overlay) return;
    if (typeof closeGuard === 'function' && closeGuard() !== true) return;
    close();
  });
  document.body.appendChild(overlay);
  function close() { try { overlay.remove(); } catch { /* defensive */ } if (typeof afterClose === 'function') afterClose(); }
  try {
    // Thin adapter: hand the shared renderer this shell's DOM + rawCallSkill; `extra` lets a wizard that
    // needs more (the join wizard wants `args`/`sendPeerRedeem`) get it without a bespoke mount fn.
    renderWizard({
      container: card, doc: document, callSkill: rawCallSkill, onClose: close, onDispatched: () => {},
      setCloseGuard: (fn) => { closeGuard = typeof fn === 'function' ? fn : null; },
      ...extra,
    });
  } catch (err) { close(); globalThis.alert?.(err?.message ?? String(err)); }
}

// OBJ-2 — Join a circle (no pod). Paste an invite (the QR's onderling-invite:// payload) and mount the SHARED
// join wizard through the same overlay adapter; the joiner-side peer-redeem sender carries the no-pod
// handshake. On success we feed the new roster (so items sync) and refresh the launcher. Pure reuse.
/**
 * THE PER-ID PAINTER MAP (web) — the one shell-side piece of the scan route: `routeScan` names a DECLARED target
 * (`SCAN_TARGETS`), this map names who paints it here today (PR 2's generic flow painter shrinks it to one). Every
 * declared id has an entry; an op target asks what the code did not say through the shared form (`opFormOrRun`).
 */
const SCAN_PAINTERS = {
  'add-contact': async (needs) => {
    const added = await addContactWithSheet(needs.payload).catch(() => ({ error: true }));
    if (added === null) return;   // closed the sheet: nothing added
    if (!added?.contact || added?.error) { globalThis.alert?.(t('circle.contacts.add_failed')); return; }
    showContacts();
  },
  joinGroup:         (needs, text) => showJoinCircle(String(text).trim()),   // the whole text: the app's own link carries its relay
  // a screen's connect code: Apparaten opens with the offer in 'connect a screen' (the pick of its code follows there)
  screenPairing:     (needs) => showMyData({ group: settingsGroupForAction({ kind: 'connect-screen' }), screenOffer: needs.offer }),
  // a bot: asked first (its host or address named), nothing fetched before the yes; then the shared add
  addBot:            (needs) => {
    const q = botAddConfirm(needs.input);
    if (globalThis.confirm?.(t(q.key, q.params))) return addBotFromInput(needs.input);
    return undefined;
  },
  'enroll-device':   (needs) => showEnrollDeviceFlow({ needs }),
  'claim-companion': (needs) => showClaimCompanionFlow({ needs }),
  // the code names the address; the circle is the person's pick (none asked with one circle)
  pairCirclePeer:    (needs, _text, target) => runOpFromScan(target, needs),
};

/** A declared op from a scan: what the code did not say is asked in the shared form (or nothing — it runs). */
async function runOpFromScan(target, needs) {
  const fetchChoices = makePickerFetcher((app, op, args) => rawCallSkill(app, op, args), target.app, t);
  const run = async (op) => {
    const r = await Promise.resolve(rawCallSkill(op.app, op.opId, op.args)).catch((e) => ({ ok: false, error: e?.message ?? String(e) }));
    const w = scanOpResultWords(r);
    globalThis.alert?.(t(w.key, w.params));
  };
  const next = await opFormOrRun(target, needs, fetchChoices);
  if (next.error) { const w = scanOpResultWords({ ok: false, outcome: next.error }); globalThis.alert?.(t(w.key, w.params)); return; }
  if (next.run) { await run(next.run); return; }
  const { card, close } = _restoreOverlay();
  card.appendChild(renderForm(next.form, {
    doc: document, t,
    // the choices already read for the decision, else read now
    pickerFetcher: async (decl) => next.choices[next.form.fields.find((f) => f.pickerSource === decl)?.name] ?? fetchChoices(decl),
    onSubmit: async (values) => { close(); await run({ app: target.app, opId: next.form.opId, args: { ...needs, ...values } }); },
    onCancel: () => close(),
  }));
}

/** What `scanQr` hands over on web (the paste prompt): through the route table to its declared target's painter.
 *  `for`: the purpose of the field it came from (`SCAN_PURPOSES`: the Contacts add field). */
async function takeScannedText(text, { for: purpose = null } = {}) {
  const r = routeScan(text, { for: purpose });
  // a code that opens nothing (unreadable, or made for the bot's chat) is said in its own words
  const say = scanSayKey(r);
  if (say) { globalThis.alert?.(t(say)); return; }
  const paint = r.target ? SCAN_PAINTERS[r.target.id] : undefined;
  if (paint === undefined) { globalThis.alert?.(t('scan_qr.scan_unknown')); return; }
  await paint(r.needs, text, r.target);
}

function scrubRelayCodeFromLocation() {
  try {
    const shown = withoutRelayCode(window.location.href);
    if (shown) window.history.replaceState(window.history.state, '', shown);
  } catch { /* no window (a test's import) */ }
}

async function showJoinCircle(inviteArg) {
  let invite = (typeof inviteArg === 'string' && inviteArg.trim())
    ? inviteArg.trim()
    : (globalThis.prompt?.(t('circle.join.paste')) || '').trim();
  if (!invite) return;
  // tolerate a full deep-link (https://…/?join=<invite>&relay=…): pull the invite out of it
  if (/^https?:\/\//i.test(invite)) {
    let relay = null;
    const pastedLink = invite;
    try { const u = new URL(invite); const j = u.searchParams.get('join'); relay = u.searchParams.get('relay'); if (j) invite = j; } catch { /* keep as-is */ }
    // …and the relay the app's own link names, BESIDE this device's own (as the `?join=&relay=` landing and mobile's
    // scan do): a relay-only admin is reachable only there.
    if (relay) {
      try { getConnectionPoints().addManually(relay); } catch { /* the list is a convenience */ }
      await keepRelayCode(rawCallSkill, linkRelayCode(pastedLink));
      try { await dialRelayUrl(relay); } catch { /* best-effort */ }
    }
  }
  // decode once up front to learn the admin's transport addresses and seed the
  // app PeerGraph BEFORE the wizard runs its peer redeem. The router then
  // resolves the relay (pubKey) + nkn native address via `addressesOf` on the
  // redeem send, instead of falling back to the un-routable bare pubKey. Best-effort:
  // a bad/relay-only invite just populates nothing and the join proceeds unchanged.
  try {
    const decoded = {};
    decodeInviteForPopulate(invite, decoded);
    if (decoded.invite) await populateAdminAddressesFromInvite({ peerGraph: circlePeerGraph, invite: decoded.invite });
  } catch { /* population must never block the join */ }
  // The join wizard mounts FROM its declared flow (batch 6): `flows: [{ id: 'joinGroup', … }]` on the
  // pinboard manifest is the admission that this wizard exists, and G-S3 pins that declaration to the
  // state machine (`JOIN_FLOW_STEPS`). An undeclared flow refuses to mount — the reachability rule
  // made live, not a warning someone can scroll past.
  if (!flowForOp(circleBaseSources, 'joinGroupWizard')) {
    console.error('[circle] join wizard has no declared flow (manifest.flows) — refusing to mount');
    return;
  }
  mountMyDataWizard(renderJoinGroupWizard, {
    args: { invite },
    sendPeerRedeem: circleSendPeerRedeem,
    // the merged manifest sources let the wizard build the join-time capability consent
    // model from the invite's embedded freedom template.
    sources: circleBaseSources,
    // #4 — the "continue as an existing self" key choice: the joiner's other circles feed
    // the picker; the per-circle address presenter + its signing-proof seam let a chosen link
    // be PROVEN (Decision B). All from the agent; absent ⇒ the picker just doesn't show.
    circles: circlesCache,
    // `circleHouseholdAgent`, not a bare `agent` — there is no such binding in this scope. The optional
    // chain does not save it: `agent.circleAddressFor?.()` still evaluates `agent` first, so this THREW a
    // ReferenceError whenever someone joined a circle on web. Web's join is the on-ramp, and nothing runs
    // the web shell, so it went unseen.
    circleAddressFor: (cid) => circleHouseholdAgent?.circleAddressFor?.(cid) ?? null,
    signCircleLink: (cid, gid, addr) => circleHouseholdAgent?.signCircleLink?.(cid, gid, addr) ?? null,
    // which persona this device holds a circle as: the join warns before a second persona of the person joins it
    profileIdOf: (cid) => circleHouseholdAgent?.profileIdOf?.(cid) ?? null,
    // be on the circle's endpoint BEFORE the redeem (web ≡ mobile).
    dialEndpoint: (url) => dialRelayUrl(url),
    activeEndpointUrl: () => connectedRelayUrls(),
    // Post-join reachability (G13, web ≡ mobile). Joining puts you on the roster; it does not make you
    // reachable. Two things must follow, and neither used to: register THIS device's per-circle address for
    // the circle, and bind the other members' addresses to their keys from the roster. `onDispatched` below
    // did the second and never the first, so the circle just joined was missing from the relay until the
    // next circles load.
    onJoined: circleOnJoined,
    onDispatched: async (reply) => {
      const gid = reply?.groupId ?? reply?.joinedGroupId ?? null;
      if (gid) { try { await feedHouseholdRosterForCircle?.(gid); } catch { /* best-effort */ } }
      // record the joiner's capability opt-outs into their prefs for this circle, so the
      // gate's effective set (admin-template ∩ user-opt-outs) drops the declined caps from the first
      // dispatch. Opt-out-nothing ⇒ no write (unchanged behaviour).
      if (gid && Array.isArray(reply?.capabilityOptOuts) && reply.capabilityOptOuts.length) {
        try { await overrideStore.update(gid, { capabilityOptOuts: reply.capabilityOptOuts }); }
        catch { /* best-effort — a failed prefs write must not break the join */ }
      }
      // (The joined circle's connection point is recorded in `circleOnJoined`, before presence and the pull.)
      try { circlesCache = await loadLauncherCircles(); registerCirclePresence(); showLauncher(); } catch { /* */ }
    },
  });
}

// OBJ-2 — Invite to THIS circle: read the current membership code (admin-gated) + encode it as a
// onderling-invite:// QR for another device to scan/paste. Shown in the same modal overlay.
async function showCircleInvite(circleId, { forFunction = false } = {}) {
  await askRelayIfNone();   // an invite without a relay gives the person joining none either
  // THE INVITE IS ON SCREEN AT ONCE, saying it is being made: building it below takes a few seconds (the policy, the
  // storage posture, the code), and nothing on screen said so (mobile parity: the same line, the same key)
  const overlay = document.createElement('div');
  overlay.className = 'cc-mydata-modal';
  const card = document.createElement('div');
  card.className = 'cc-mydata-modal__card';
  overlay.appendChild(card);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
  const making = document.createElement('p');
  making.dataset.role = 'invite-pending';
  making.textContent = t('circle.invite.making');
  card.appendChild(making);
  document.body.appendChild(overlay);
  // the admin a joiner redeems with is the circle's OWN self (a persona's circle: the persona) — never the default's
  // address in a persona's circle, which the joiner's trail would record as its confirming admin
  const adminPeerAddr = _peerAgent?.circleSelf?.(circleId)?.webid ?? circleHouseholdAgent?.householdSelfAddr ?? null;
  // embed the circle's freedom template in the invite so the joiner can review its
  // opt-outable capabilities at join (see circleConsent.js). Best-effort: a missing policy just omits it.
  let invitePolicy = {};
  try { invitePolicy = (await policyStore.get(circleId)) ?? {}; } catch { /* default — no template embedded */ }
  // Fold-in phase C — embed the circle's skills-matching charter signal. The board-8 circle-offering
  // record lives ONLY on this (admin) device (localStorage draft, see showSkills), so invite-build is
  // the one moment the joiner-side wizard can learn it pre-join. Best-effort: unreadable ⇒ not embedded.
  let inviteOfferingsMatching = false;
  try {
    const s = await offeringDrafts.load(circleId);
    inviteOfferingsMatching = !!s && offeringsMatchingEnabled(s);
  } catch { inviteOfferingsMatching = false; }
  // NKN+pod circle — read the circle's storage posture so a pod-backed invite says so (J-NP3) and carries
  // its pod as the connection point (rule 1: joining populates the list). Best-effort: a policy read
  // failing yields a plain invite, never a blocked one.
  let inviteStorage = null;
  try { inviteStorage = await loadCircleStoragePod({ callSkill: rawCallSkill, circleId }); }
  catch { inviteStorage = null; }
  const invitePodBacked = circleKeepsSharedPod(inviteStorage);
  // The RELAY endpoint (invite-carries-endpoint decision): the relay THIS circle rides per the
  // connection-points mapping, else the device's live relay. A pasted invite has no deep-link context,
  // so this is how the joiner learns where the circle lives; rule 1 records it on their device at join.
  // A point added by hand counts (shared `inviteRelayUrl`): the device's boot-time relay alone said "no connection point".
  let relayForInvite = null;
  try {
    const points = getConnectionPoints();
    relayForInvite = inviteRelayUrl({
      circleId, pointsFor: (id) => points.pointsFor(id),
      saved: localStorageRelayIo().load(), arg: CIRCLE_RELAY_ENV, list: points.list(),
    });
  } catch { relayForInvite = CIRCLE_RELAY_URL ?? null; }
  let r;
  try {
    r = await buildCircleInviteUri({
      callSkill: rawCallSkill, circleId, adminPeerAddr,
      // the admin persona's NKN address is the agent's answer (under the publication lock); no shell computes it
      inviteNkn: circleHouseholdAgent?.inviteNkn,
      capabilities: invitePolicy.capabilities,
      apps:         invitePolicy.apps,
      offeringsMatching: inviteOfferingsMatching,
      podBacked: invitePodBacked,
      podUrl:    invitePodBacked ? (inviteStorage?.groupPodUri ?? null) : null,
      relayUrl:  relayForInvite,
      ...(forFunction ? { forFunction: true } : {}),
    });
  }
  catch { r = { error: 'failed' }; }
  making.remove();
  if (!overlay.isConnected) return;   // closed while it was being made
  const h = document.createElement('h3');
  h.textContent = t('circle.invite.title');
  card.appendChild(h);
  if (!r || r.error || !r.uri) {
    const p = document.createElement('p');
    p.textContent = r?.error === 'admin-only' ? t('circle.invite.admin_only') : t('circle.invite.no_code');
    card.appendChild(p);
    return;
  }
  // Scannable deep-link: a phone camera opens the hosted app with ?join=<invite> (+ the admin's current
  // relay, so one scan configures transport AND joins). showJoinCircle tolerates the raw invite too (paste).
  const relayForLink = resolveRelayUrl(localStorageRelayIo().load(), CIRCLE_RELAY_ENV);
  // …and that relay's tester code beside it, only for the relay this device uses (never shown: it rides the QR only)
  const deepLink = inviteDeepLink(location, r.uri, relayForLink, relayForLink ? (_peerAgent?.relayCodes?.codeFor(relayForLink) ?? null) : null);   // wherever THIS app is served (a path under a site too)
  const canvas = document.createElement('canvas');
  canvas.width = 220; canvas.height = 220;
  canvas.style.cssText = 'display:block;margin:10px auto;background:#fff;max-width:220px'; // hex-ok: QR scanner contrast
  card.appendChild(canvas);
  void paintQr(canvas, deepLink, { width: 220, ecl: 'L', t });
  const hint = document.createElement('p');
  hint.textContent = t(forFunction ? 'circle.invite.for_bot_hint' : 'circle.invite.hint');
  card.appendChild(hint);
  // made with no connection point: this persona's NKN stays on until the invite ends, and the admin is told so, and
  // whether anyone can join over it (only into a circle that keeps a shared pod)
  if (r.nknKeptOn) {
    const kept = document.createElement('p');
    kept.dataset.role = 'invite-nkn-kept-on';
    kept.textContent = t(r.nknNotice ?? 'circle.invite.nkn_kept_on_no_pod');   // who can join over it (`buildCircleInviteUri`)
    kept.style.cssText = 'font-size:12px;opacity:.8';
    card.appendChild(kept);
  }
  // how many places this invite still has. The admin holding a code is the one person who can
  // act on the number, and until now nothing anywhere said it (web ≡ mobile: same line, same key).
  let used = null;
  if (typeof r.maxRedemptions === 'number' && typeof r.redemptionsUsed === 'number') {
    used = document.createElement('p');
    used.textContent = t('circle.invite.uses_left', { used: r.redemptionsUsed, max: r.maxRedemptions });
    used.style.cssText = 'font-size:12px;opacity:.8';
    card.appendChild(used);
  }
  // …and it keeps up while it is open: on the membership lane's signal (`circlesChangedUnderneath`) the count is re-read
  // and each newcomer named ("Tester B is erbij gekomen.") — the walk's invite said "0 of 6" while someone joined
  const joinedEl = document.createElement('p');
  joinedEl.className = 'cc-invite__joined';
  card.appendChild(joinedEl);
  readInviteUsage({ callSkill: rawCallSkill, circleId }).then(({ members }) => {
    _openInvite = { circleId, overlay, usedEl: used, joinedEl, before: memberIdsOf(members) };
  }).catch(() => {});
  const code = document.createElement('code');
  code.textContent = deepLink;
  code.style.cssText = 'display:block;word-break:break-all;font-size:11px;margin-top:6px;opacity:.7';
  card.appendChild(code);
  // for someone who is not in the room: the link itself, through the browser's share sheet where it has one, else copied
  const send = document.createElement('button');
  send.type = 'button';
  send.className = 'cc-btn cc-btn--primary';
  send.dataset.testid = 'invite-send-link';
  send.textContent = t('circle.invite.send_link');
  send.style.cssText = 'margin-top:10px';
  const sent = document.createElement('p');
  sent.style.cssText = 'font-size:12px;opacity:.8';
  send.addEventListener('click', async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try { await navigator.share({ url: deepLink }); return; } catch { /* dismissed or refused — fall back to copying */ }
    }
    try { await navigator.clipboard.writeText(deepLink); sent.textContent = t('circle.invite.link_copied'); }
    catch { sent.textContent = ''; }
  });
  card.appendChild(send);
  card.appendChild(sent);
  // The door into the Nearby room (PLAN-nearby §5): the same invite, announced to whoever is listed
  // nearby for 15 minutes. Only an admin reaches this line (a non-admin got `admin-only` above).
  const announce = document.createElement('button');
  announce.type = 'button';
  announce.className = 'cc-btn';
  announce.dataset.testid = 'invite-announce-nearby';
  announce.textContent = t('circle.invite.announce_nearby');
  announce.style.cssText = 'margin-top:10px';
  const announced = document.createElement('p');
  announced.style.cssText = 'font-size:12px;opacity:.8';
  announce.addEventListener('click', async () => {
    announce.disabled = true;
    const res = await ensureNearbyRoom()?.announceInvite({ uri: r.uri, circleId, expiresAt: r.expiresAt ?? null })
      ?? { ok: false, reason: 'nobody-nearby' };
    announced.textContent = announceInviteText(res, t) ?? '';   // the reach, or why not (decided once, both shells)
    announce.disabled = false;
  });
  card.appendChild(announce);
  card.appendChild(announced);
  const reachNote = announceReachNote(r, t);   // no relay on the invite: nobody nearby can join it yet (decided once)
  if (reachNote) {
    const note = document.createElement('p');
    note.dataset.testid = 'invite-announce-needs-point';
    note.style.cssText = 'font-size:12px;opacity:.8';
    note.textContent = reachNote;
    card.appendChild(note);
  }
  // A bot's own invite: single-use, and the admin's signed join then says the bot is one (only when it runs as a bot).
  if (!forFunction) {
    const forBot = document.createElement('button');
    forBot.type = 'button';
    forBot.className = 'cc-btn';
    forBot.dataset.testid = 'invite-for-bot';
    forBot.textContent = t('circle.invite.for_bot');
    forBot.style.cssText = 'margin-top:10px;margin-left:8px';
    forBot.addEventListener('click', () => { overlay.remove(); showCircleInvite(circleId, { forFunction: true }); });
    card.appendChild(forBot);
  }
  // the way out — the backdrop closes it too, but nobody should have to know that
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'cc-btn cc-btn--ghost';
  close.dataset.testid = 'invite-close';
  close.textContent = t('common.close');
  close.style.cssText = 'display:block;margin-top:10px';
  close.addEventListener('click', () => overlay.remove());
  card.appendChild(close);
}

// reveal the OWNER-ROOT recovery phrase (host `revealOwnerPhrase`, step 1b) —
// the one phrase that re-derives every profile incl. the default profile's pseudonym. Shown in
// the same modal overlay with a destructive warning. (Was the pinboard `getMnemonicOnce`,
// which revealed the unrelated pinboard sub-agent seed — not the recovery phrase.)
// The op asks for this browser's lock code where one is set; the dialog only paints the question. Once the words are
// on paper the person types them back (`confirmOwnerPhrase`) and this browser stops keeping them.
function mnemonicDialog() {
  const overlay = document.createElement('div');
  overlay.className = 'cc-mydata-modal';
  const card = document.createElement('div');
  card.className = 'cc-mydata-modal__card cc-mydata-mnemonic';
  const h = document.createElement('h3');
  h.textContent = t('circle.mydata.mnemonic_title');
  card.appendChild(h);
  overlay.appendChild(card);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
  document.body.appendChild(overlay);
  const el = (tag, cls, text) => { const x = document.createElement(tag); if (cls) x.className = cls; if (text != null) x.textContent = text; return x; };
  const button = (key, primary = false) => { const b = el('button', `cc-wizard-btn${primary ? ' cc-wizard-btn-primary' : ''}`, t(key)); b.type = 'button'; return b; };
  // everything below the heading goes, for the next step
  const clear = () => { while (card.childNodes.length > 1) card.removeChild(card.lastChild); };
  return { overlay, card, el, button, clear, close: () => { try { overlay.remove(); } catch { /* */ } } };
}

// THE DEVICE'S OWN LOCK, asked while the op wants it: the code goes only into the op, and a wrong one asks again
function askLockCodeThen(d, reveal) {
  return new Promise((resolve) => {
    d.clear();
    d.card.appendChild(d.el('p', null, t('circle.mydata.mnemonic_lock_ask')));
    const field = d.el('input', 'cc-mydata-mnemonic__code');
    field.type = 'password';
    field.autocomplete = 'off';
    field.placeholder = t('circle.lock.field');
    field.dataset.testid = 'mnemonic-lock-code';
    const wrong = d.el('p', 'cc-mydata-mnemonic__wrong');
    const open = d.button('circle.lock.open', true);
    open.dataset.testid = 'mnemonic-lock-open';
    const cancel = d.button('common.close');
    cancel.addEventListener('click', () => { d.close(); resolve(null); });
    const go = async () => {
      const res = await reveal(field.value);
      field.value = '';
      if (res?.error === 'lock-code-wrong' || res?.error === 'lock-code-needed') { wrong.textContent = t('circle.lock.wrong'); return; }
      resolve(res);
    };
    open.addEventListener('click', go);
    field.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    for (const x of [field, wrong, open, cancel]) d.card.appendChild(x);
    field.focus();
  });
}

async function showMnemonicReveal({ fromKeyCard = false } = {}) {
  const reveal = async (lockCode) => {
    try { return await rawCallSkill('household', 'revealOwnerPhrase', lockCode ? { lockCode } : {}); } catch { return null; }
  };
  const d = mnemonicDialog();
  let res = await reveal();
  if (res?.error === 'lock-code-needed') res = await askLockCodeThen(d, reveal);
  if (!d.overlay.isConnected) return;
  d.clear();
  const { card } = d;
  const words = (res && !res.error && (res.mnemonic ?? res.phrase ?? res.words)) || '';
  if (words) {
    card.appendChild(d.el('p', 'cc-mydata-mnemonic__warn', t('circle.mydata.mnemonic_warn')));
    card.appendChild(d.el('pre', 'cc-mydata-mnemonic__words', Array.isArray(words) ? words.join(' ') : String(words)));
    // no lock to ask on this browser: said, with where to set one
    if (res.noLock === true) card.appendChild(d.el('p', 'cc-mydata-mnemonic__nolock', t('circle.mydata.mnemonic_no_lock')));
  } else {
    card.appendChild(d.el('p', null, t('circle.mydata.mnemonic_none')));
  }
  const after = () => { d.close(); if (fromKeyCard) _showVandaag(); };
  if (words) {
    // the words are on paper: typing them back ends the card, and this browser stops keeping them
    const back = d.button('circle.mydata.mnemonic_typeback', true);
    back.dataset.testid = 'mnemonic-written';
    back.addEventListener('click', () => showTypeBack(d, { fromKeyCard }));
    card.appendChild(back);
  }
  if (fromKeyCard && words) {
    // opened from Vandaag's key card: later puts it away for a while
    const later = d.button('circle.mydata.mnemonic_later');
    later.dataset.testid = 'mnemonic-later';
    later.addEventListener('click', () => { onboardingFlags.snoozeKey(keySnoozeUntil()).then(after); });
    card.appendChild(later);
  } else {
    const done = d.button('common.close', !words);
    done.addEventListener('click', after);
    card.appendChild(done);
  }
}

// TYPE THE WORDS BACK, every one: right = `confirmOwnerPhrase` moves this browser off the root (the card ends); the
// words are cleared from the field whatever the answer
function showTypeBack(d, { fromKeyCard = false } = {}) {
  d.clear();
  const { card } = d;
  card.appendChild(d.el('p', null, t('circle.mydata.typeback_body')));
  const field = d.el('textarea', 'cc-mydata-mnemonic__typeback');
  field.rows = 4;
  field.autocomplete = 'off';
  field.spellcheck = false;
  field.placeholder = t('circle.enroll.mnemonic_placeholder');
  field.dataset.testid = 'mnemonic-typeback';
  const said = d.el('p', 'cc-mydata-mnemonic__said');
  const confirm = d.button('circle.mydata.typeback_confirm', true);
  confirm.dataset.testid = 'mnemonic-typeback-confirm';
  const cancel = d.button('common.close');
  cancel.addEventListener('click', () => { d.close(); if (fromKeyCard) _showVandaag(); });
  confirm.addEventListener('click', async () => {
    confirm.disabled = true;
    let r = null;
    try { r = await rawCallSkill('household', 'confirmOwnerPhrase', { mnemonic: field.value }); } catch { r = null; }
    field.value = '';
    confirm.disabled = false;
    const now = typeBackSaid(r);   // shared with the phone (ownerPhraseWords.js)
    if (!now.done) { said.textContent = t(now.key); return; }
    await onboardingFlags.markKeySaved().catch(() => {});
    d.clear();
    card.appendChild(d.el('p', null, t(now.key)));
    if (r.reloadRequired) {
      const go = d.button('circle.enroll.reload', true);
      go.addEventListener('click', () => { try { window.location.reload(); } catch { /* */ } });
      card.appendChild(go);
    } else {
      const done = d.button('common.close', true);
      done.addEventListener('click', () => { d.close(); if (fromKeyCard) _showVandaag(); });
      card.appendChild(done);
    }
  });
  for (const x of [field, said, confirm, cancel]) card.appendChild(x);
  field.focus();
}

// CHECK MY WORDS, on any device: `restoreOwnerPhrase` with `checkOnly` restores nothing and asks nobody; the field is
// cleared after each check
function showCheckMnemonic() {
  const d = mnemonicDialog();
  const { card } = d;
  card.appendChild(d.el('p', null, t('circle.mydata.check_body')));
  const field = d.el('textarea', 'cc-mydata-mnemonic__typeback');
  field.rows = 4;
  field.autocomplete = 'off';
  field.spellcheck = false;
  field.placeholder = t('circle.enroll.mnemonic_placeholder');
  field.dataset.testid = 'mnemonic-check';
  const said = d.el('p', 'cc-mydata-mnemonic__said');
  const check = d.button('circle.mydata.check_submit', true);
  check.dataset.testid = 'mnemonic-check-submit';
  check.addEventListener('click', async () => {
    let r = null;
    try { r = await rawCallSkill('household', 'restoreOwnerPhrase', { mnemonic: field.value, checkOnly: true }); } catch { r = null; }
    field.value = '';
    said.textContent = t(checkSaid(r));
  });
  const done = d.button('common.close');
  done.addEventListener('click', () => d.close());
  for (const x of [field, said, check, done]) card.appendChild(x);
  field.focus();
}

// the composable LISTS panel: a circle's `list` containers + their `list-item` children,
// rendered nested via projectContainer→renderContainerCard. "+ add" creates a contained child (addChildTo);
// row-actions complete/remove. Self-contained (its own per-circle store) — doesn't touch the circle dispatch.
function openListsPanel(circleId) {
  const overlay = document.createElement('div');
  overlay.className = 'cc-screen-panel';
  const card = document.createElement('div');
  card.className = 'cc-screen-panel__card';
  const head = document.createElement('div');
  head.className = 'cc-screen-panel__head';
  const title = document.createElement('h3');
  title.textContent = t('circle.lists.title');
  const close = document.createElement('button');
  close.type = 'button'; close.className = 'cc-screen-panel__close'; close.textContent = '✕';
  close.addEventListener('click', () => { try { overlay.remove(); } catch { /* */ } });
  head.append(title, close); card.appendChild(head);
  const body = document.createElement('div');
  body.className = 'cc-lists-panel';
  card.appendChild(body);
  overlay.appendChild(card);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
  document.body.appendChild(overlay);
  renderListsInto(body, circleId);
}

// A CIRCLE'S LISTS: make a list, add an entry, tick one off (the lists' own ops, through the waist). One body, painted
// by the circle's Lists tab and by the panel the circle's menu opens.
/**
 * A person's tap that the circle refused (its capability set, asked at the outer waist: L1042) is told in the SAME
 * words as a typed line the gate refuses, in the circle's thread. Returns the result unchanged.
 */
function toldTap(r) {
  if (r?.refusal?.layer === 'availability') _circleRender?.botBubble?.(t(gateRefusalKey(r.refusal.code)));
  return r;
}

function renderListsInto(body, circleId) {
  let openListId = null;     // null = the container index; an id = that container's card
  let pendingAddTo = null;   // container node id awaiting an inline add-input
  let pendingHint = null;    // the chosen child type for the pending input (from the picker), or null = default
  let pendingPick = null;    // { node, kinds } — a container awaiting a TYPE choice (the ambiguous-type picker)
  let pendingText = '';      // what the person typed into the add-input, kept when the add was refused
  let pendingLine = null;    // why the last add did not go (the shared act line), shown under the kept text

  const typeLabel = (type) => t(`circle.container.type.${type}`, undefined, type);

  async function draw() {
    // the circle's lists service (one, over the circle's own store); policyStore holds the circle's storagePosture
    let listsPolicy = null;
    try { listsPolicy = (await policyStore.get(circleId)) ?? {}; } catch { /* default posture */ }
    const svc = await getCircleLists(circleId, listsPolicy);
    body.replaceChildren();
    if (openListId) {
      const back = document.createElement('button');
      back.type = 'button'; back.className = 'cc-lists-panel__back'; back.textContent = backText(t('circle.lists.title'));
      back.addEventListener('click', () => { openListId = null; pendingAddTo = null; pendingPick = null; pendingText = ''; pendingLine = null; draw(); });
      body.appendChild(back);
      const tree = await svc.lookTree(circleId, openListId);   // a look: never builds the store (it paints when the circle opens)
      if (tree) {
        body.appendChild(renderContainerCard(tree, {
          t,
          // an entry added here that has not left this device says so, by the entry's own id (shared: followItemDelivery)
          deliveryOf: itemDeliveryOf, itemOf: (node) => listNodeItem(node, circleId),
          onAdd: (node) => {
            // type picker: an AMBIGUOUS container (≥2 accepted types, no default) picks the type FIRST;
            // a container with a default goes straight to the input.
            const { ambiguous, kinds } = svc.addKinds(node.type);
            if (ambiguous) { pendingPick = { node, kinds }; pendingAddTo = null; }
            else { pendingAddTo = node.id; pendingHint = null; pendingPick = null; }
            pendingText = ''; pendingLine = null;
            draw();
          },
          onRowAction: async (op, node) => {
            // THROUGH THE WAIST — the same op the "+" and a typed command dispatch. The panel used to
            // call the service directly, so "screen ≡ chat ≡ +" was a claim rather than a fact: three
            // doors into one feature, only two of which went through the contract.
            // a person's tap: it names its door, so the circle's capability set is asked at the waist (L1042)
            if (op === 'markComplete') toldTap(await rawCallSkill('lists', 'markListItemDone', { circleId, item: node.id }, { door: 'tap' }));
            else if (op === 'removeItem') toldTap(await rawCallSkill('lists', 'removeFromList', { circleId, item: node.id }, { door: 'tap' }));
            draw();
          },
        }));
      }
      if (pendingPick) {
        const pick = document.createElement('div');
        pick.className = 'cc-lists-panel__pick';
        const lbl = document.createElement('span'); lbl.className = 'cc-lists-panel__pick-label'; lbl.textContent = t('circle.lists.pick_type');
        pick.appendChild(lbl);
        for (const k of pendingPick.kinds) {
          const b = document.createElement('button');
          b.type = 'button'; b.className = 'cc-lists-panel__pick-btn'; b.dataset.pickType = k.type; b.textContent = typeLabel(k.type);
          b.addEventListener('click', () => { pendingAddTo = pendingPick.node.id; pendingHint = k.type; pendingPick = null; draw(); });
          pick.appendChild(b);
        }
        body.appendChild(pick);
      }
      if (pendingAddTo) {
        const addForm = document.createElement('form');
        addForm.className = 'cc-lists-panel__add-form';
        const addInput = document.createElement('input');
        addInput.type = 'text'; addInput.className = 'cc-lists-panel__add-input';
        addInput.placeholder = pendingHint ? typeLabel(pendingHint) : t('circle.lists.add_prompt');
        addInput.value = pendingText;
        const addSubmit = document.createElement('button');
        addSubmit.type = 'submit'; addSubmit.className = 'cc-lists-panel__create'; addSubmit.textContent = t('circle.lists.create');
        addForm.append(addInput, addSubmit);
        addForm.addEventListener('submit', async (e) => {
          e.preventDefault();
          // the add through the one op; the typed text goes only when it answered ok (submitListAdd, the phone's too)
          const { result, keepText } = await submitListAdd({ callSkill: rawCallSkill, circleId, target: pendingAddTo, text: addInput.value, hint: pendingHint });
          if (result) toldTap(result);
          pendingText = keepText;
          // a refusal says so in the one act line (an availability refusal is said by toldTap already)
          pendingLine = result && result.ok === false && result.refusal?.layer !== 'availability' ? (actStateLine({ state: 'failed', result }, { t })?.text ?? null) : null;
          if (!keepText) { pendingAddTo = null; pendingHint = null; }
          draw();
        });
        body.appendChild(addForm);
        if (pendingLine) {
          const why = document.createElement('p');
          why.className = 'cc-lists-panel__add-error'; why.setAttribute('role', 'status'); why.textContent = pendingLine;
          body.appendChild(why);
        }
        setTimeout(() => { try { addInput.focus(); } catch { /* */ } }, 0);
      }
      return;
    }
    // ── the container index: lists AND boards, each with a type badge ──────────────────────────────────
    const containers = await svc.lookContainers(circleId);   // a look, as the phone's lists screen reads
    if (!containers.length) {
      const empty = document.createElement('div');
      empty.className = 'cc-lists-panel__empty'; empty.textContent = t('circle.lists.empty');
      body.appendChild(empty);
    }
    for (const c of containers) {
      const row = document.createElement('button');
      row.type = 'button'; row.className = 'cc-lists-panel__list'; row.dataset.listId = c.id; row.dataset.type = c.type;
      const badge = document.createElement('span'); badge.className = 'cc-lists-panel__badge'; badge.textContent = typeLabel(c.type);
      const name = document.createElement('span'); name.textContent = c.text;
      row.append(badge, name);
      row.addEventListener('click', () => { openListId = c.id; draw(); });
      body.appendChild(row);
    }
    // new-container form: a name + two creators (a plain List, or a heterogeneous Board).
    const form = document.createElement('form');
    form.className = 'cc-lists-panel__new';
    const input = document.createElement('input');
    input.type = 'text'; input.className = 'cc-lists-panel__new-input'; input.placeholder = t('circle.lists.new');
    const mkList = document.createElement('button');
    mkList.type = 'submit'; mkList.className = 'cc-lists-panel__create'; mkList.textContent = typeLabel('list');
    const mkBoard = document.createElement('button');
    mkBoard.type = 'button'; mkBoard.className = 'cc-lists-panel__create cc-lists-panel__create--alt'; mkBoard.textContent = typeLabel('board');
    const submit = async (kind) => {
      const v = input.value.trim();
      if (!v) return;
      // A board is a container with no default child; the op takes the kind so both go one way.
      if (kind === 'board') await svc.createBoard(circleId, v);
      else toldTap(await rawCallSkill('lists', 'createList', { circleId, text: v }, { door: 'tap' }));
      input.value = ''; draw();
    };
    form.addEventListener('submit', (e) => { e.preventDefault(); submit('list'); });
    mkBoard.addEventListener('click', () => submit('board'));
    form.append(input, mkList, mkBoard);
    body.appendChild(form);
  }
  draw();
  // a list or entry a member made LANDS here without leaving the tab (the agent's change feed; the phone follows the
  // same one) — not while the person is typing in this view, and no longer once the view is gone
  const typing = () => body.contains(document.activeElement) && /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '');
  const stopFollowing = followCircleChanges({
    onCircleChanged: circleHouseholdAgent?.onCircleChanged, circleId, owner: body,   // one follower per body
    onChange: () => {
      if (!body.isConnected) { stopFollowing(); return; }
      if (!typing() && !pendingPick) draw();
    },
  });
}

// S6.B — open a dedicated screen (tasks / agenda) as a dismissable panel, the
// chat-triggered "overview" projection. Reuses the Screens block materializer +
// renderer (one block, scope:'all'), scoped to the active circle.
/* ── #44 — the restore choices' dialogs ─────────────────────────────────────────────────────
 * Two small overlays over the seams realAgent fires at boot. The shell only paints: the HOLD,
 * the diff and the overwrite action all live in the boot gate (settingsRestoreGate + realAgent).
 */
function _restoreOverlay() {
  const wrap = document.createElement('div');
  wrap.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.35);z-index:9000;display:flex;align-items:center;justify-content:center;';
  const card = document.createElement('div');
  // the theme's card colours (light AND dark) — circle.css `.cc-overlay-card`; never a literal white
  card.className = 'cc-overlay-card';
  wrap.appendChild(card);
  document.body.appendChild(wrap);
  return { wrap, card, close: () => wrap.remove() };
}

// THE RESTART STOP (restartRequired.js): an op's result asked for a restart, so this page is the device's former self and
// the waist refuses every write. Over every other card, no close; its one button reloads the page, which is the web's
// restart (the page cannot be left running as the former self, as the phone cannot). Phone twin:
// RestartRequiredScreen.js; the box exits.
function showRestartStop() {
  if (document.getElementById('cc-restart-stop')) return;
  const { wrap, card } = _restoreOverlay();
  wrap.id = 'cc-restart-stop';
  wrap.style.zIndex = '9500';
  const h = document.createElement('h3');
  h.textContent = t('circle.restart_required.title');
  const p = document.createElement('p');
  p.textContent = t('circle.restart_required.body');
  const go = document.createElement('button');
  go.type = 'button';
  go.className = 'cc-btn cc-btn--primary';
  go.textContent = t('circle.restart_required.reload');
  go.addEventListener('click', () => { try { window.location.reload(); } catch { /* */ } });
  card.append(h, p, go);
}

// PERSONAS ON THIS DEVICE — the restore picker (and any time): the person's personas this device does not run yet,
// ticked, then handed over with the phrase typed here (the one moment the root is in hand). A reload runs them.
async function showReceivePersonas() {
  const { card, close } = _restoreOverlay();
  const answer = await rawCallSkill('household', 'listReceivablePersonas', {}).catch(() => null);
  const listed = answer?.personas ?? [];
  // a device without the recovery seal takes this step even with nothing to tick: the phrase hands it the seal
  const needsSeal = answer?.hasRecoverySeal === false;
  card.innerHTML = '';
  const h = document.createElement('h3');
  h.textContent = t('circle.receive_personas.title');
  card.appendChild(h);
  const done = (key, reload = false, vars = {}) => {
    card.innerHTML = '';
    const p = document.createElement('p');
    p.textContent = t(key, vars);
    card.appendChild(p);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cc-btn cc-btn--primary';
    b.textContent = t(reload ? 'circle.receive_personas.reload' : 'circle.receive_personas.close');
    b.addEventListener('click', () => (reload ? window.location.reload() : close()));
    card.appendChild(b);
  };
  // THE SELVES THIS DEVICE HOLDS, each with its one act (pause a running persona, resume a paused one; the primary none) —
  // the shared rows (personasHere.js); a pause or resume takes effect at the next boot
  const here = await rawCallSkill('household', 'listPersonasHere', {}).catch(() => null);
  const hereRows = personasHereRows(here?.personas ?? []);
  if (hereRows.length) {
    const hh = document.createElement('h4');
    hh.textContent = t('circle.receive_personas.here_title');
    card.appendChild(hh);
    for (const r of hereRows) {
      const row = document.createElement('div');
      row.className = 'cc-personas-here__row';
      row.dataset.personaId = r.id;
      row.style.cssText = 'display:flex;gap:.6rem;align-items:center;justify-content:space-between;margin:.2rem 0;';
      const label = document.createElement('span');
      label.textContent = (r.nameKey ? t(r.nameKey) : r.name) + (r.stateKey ? ` — ${t(r.stateKey)}` : '');
      row.appendChild(label);
      if (r.act) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'cc-btn cc-btn--quiet cc-personas-here__act';
        b.dataset.op = r.act.op;
        b.textContent = t(r.act.labelKey);
        b.addEventListener('click', async () => {
          b.disabled = true;
          const res = await rawCallSkill('household', r.act.op, { personaId: r.id }).catch(() => null);
          // the line says what still holds until the restart, and carries the restart button
          if (res?.ok) done(r.act.op === 'pausePersona' ? 'circle.receive_personas.done_pause_reload' : 'circle.receive_personas.done_resume_reload', true, { name: r.nameKey ? t(r.nameKey) : r.name });
          else done('circle.receive_personas.failed');
        });
        row.appendChild(b);
      }
      // REMOVE — a ceremony: the warning first, then the phrase (the one moment the root is in hand), then the act
      if (r.remove) {
        const rm = document.createElement('button');
        rm.type = 'button';
        rm.className = 'cc-btn cc-btn--quiet cc-personas-here__remove';
        rm.textContent = t(r.remove.labelKey);
        rm.addEventListener('click', () => {
          const name = r.nameKey ? t(r.nameKey) : r.name;
          card.innerHTML = '';
          const warn = document.createElement('p');
          warn.textContent = t(r.remove.warnKey, { name });
          const ph = document.createElement('textarea');
          ph.rows = 3; ph.autocomplete = 'off'; ph.spellcheck = false;
          ph.className = 'cc-personas-here__phrase';
          ph.placeholder = t('circle.receive_personas.phrase_placeholder');
          ph.style.cssText = 'display:block;width:100%;margin:.4rem 0;';
          const go = document.createElement('button');
          go.type = 'button';
          go.className = 'cc-btn cc-btn--primary cc-personas-here__remove-go';
          go.textContent = t('circle.receive_personas.remove_submit');
          go.addEventListener('click', async () => {
            go.disabled = true;
            const res = await rawCallSkill('household', r.remove.op, { mnemonic: ph.value, personaId: r.id }).catch(() => null);
            ph.value = '';
            // re-keyed: every wrapper in memory holds the old key — reload at once, nothing else runs on it
            if (res?.ok && res.rekeyedTo) { window.location.reload(); return; }
            if (res?.rekeyFailed) { done('circle.receive_personas.remove_rekey_failed'); return; }
            if (res?.ok) done('circle.receive_personas.done_remove_reload', true, { name });
            else if (res?.outcome === 'wrong-phrase' || res?.outcome === 'invalid-phrase') done('circle.receive_personas.wrong_phrase');
            else if (res?.error === 'key-holder') done('circle.receive_personas.remove_key_holder');
            else if (res?.error === 'paused') done('circle.receive_personas.remove_paused');
            else done('circle.receive_personas.failed');
          });
          const back = document.createElement('button');
          back.type = 'button';
          back.className = 'cc-btn cc-btn--quiet';
          back.textContent = t('circle.receive_personas.close');
          back.addEventListener('click', () => close());
          card.append(warn, ph, go, back);
        });
        row.appendChild(rm);
      }
      card.appendChild(row);
    }
  }
  if (listed.length === 0 && !needsSeal) {
    const none = document.createElement('p');
    none.textContent = t('circle.receive_personas.none');
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'cc-btn cc-btn--primary';
    closeBtn.textContent = t('circle.receive_personas.close');
    closeBtn.addEventListener('click', () => close());
    card.append(none, closeBtn);
    return;
  }
  const rh = document.createElement('h4');
  rh.textContent = t('circle.receive_personas.receive_title');
  card.appendChild(rh);
  const body = document.createElement('p');
  body.textContent = t(listed.length ? 'circle.receive_personas.body' : 'circle.receive_personas.needs_seal');
  card.appendChild(body);
  const picked = new Set();
  for (const p of listed) {
    const row = document.createElement('label');
    row.style.cssText = 'display:flex;gap:.4rem;align-items:center;margin:.2rem 0;';
    const box = document.createElement('input');
    box.type = 'checkbox';   // sets: form — a persona this device receives
    box.dataset.personaId = p.id;
    box.addEventListener('change', () => { if (box.checked) picked.add(p.id); else picked.delete(p.id); });
    const name = document.createElement('span');
    name.textContent = p.name ?? p.id;
    row.append(box, name);
    card.appendChild(row);
  }
  if (listed.length) {
    const sealOnly = document.createElement('p');
    sealOnly.textContent = t('circle.receive_personas.seal_only');
    card.appendChild(sealOnly);
  }
  const phrase = document.createElement('textarea');
  phrase.rows = 3; phrase.autocomplete = 'off'; phrase.spellcheck = false;
  phrase.placeholder = t('circle.receive_personas.phrase_placeholder');
  phrase.style.cssText = 'display:block;width:100%;margin:.4rem 0;';
  card.appendChild(phrase);
  const go = document.createElement('button');
  go.type = 'button';
  go.className = 'cc-btn cc-btn--primary';
  go.textContent = t('circle.receive_personas.submit');
  go.addEventListener('click', async () => {
    go.disabled = true;
    const r = await rawCallSkill('household', 'receivePersonas', { mnemonic: phrase.value, personas: [...picked] }).catch(() => null);
    phrase.value = '';
    if (r?.ok) done(picked.size ? 'circle.receive_personas.done_reload' : 'circle.receive_personas.done_seal_reload', true);
    else done(r?.outcome === 'wrong-phrase' || r?.outcome === 'invalid-phrase' ? 'circle.receive_personas.wrong_phrase' : 'circle.receive_personas.failed');
  });
  card.appendChild(go);
}

function showEnrollDeviceFlow({ needs = null } = {}) {
  // ADD-A-DEVICE (the enroll ceremony, as its declared flow): the phrase is typed on THIS — the
  // NEW — device. One pause (the secret-kind phrase + an optional device label), then the
  // ceremony op restores the owner root + writes this install's delegation; the reload lets boot
  // finish (derivation cutover · registry record · reopen · re-announce). The runner never
  // persists the phrase; this painter only paints renderFlow's view model.
  const FLOW = householdManifest.flows.find((f) => f.id === 'enroll-device');
  const OPS = new Map(householdManifest.operations.map((o) => [o.id, o]));
  const runner = createFlowRunner({ ops: OPS, callSkill: (opId, args) => rawCallSkill('household', opId, args) });
  const { card, close } = _restoreOverlay();
  let inst = null;

  // The EXISTING-device view: this device's add-device offer (`onderling-enroll://`) as a QR +
  // copyable code. Public by design — relay hint + per-circle addresses, never the phrase.
  const paintOffer = async () => {
    card.innerHTML = '';
    const h = document.createElement('h3');
    h.textContent = t('circle.enroll.offer_title');
    card.appendChild(h);
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'cc-btn cc-btn--quiet';
    back.textContent = t('circle.enroll.offer_back');
    back.addEventListener('click', () => paint());
    await askRelayIfNone();   // the new device finds this one over the relay the offer names
    const built = await rawCallSkill('household', 'buildEnrollOffer', { relayUrl: CIRCLE_RELAY_URL || undefined }).catch(() => null);
    if (!built?.ok || !built.uri) {
      const err = document.createElement('p');
      err.textContent = t(enrollOfferErrorKey(built));
      card.append(err, back);
      return;
    }
    const hint = document.createElement('p');
    hint.textContent = t('circle.enroll.offer_hint');
    card.appendChild(hint);
    const canvas = document.createElement('canvas');
    canvas.width = 220; canvas.height = 220;
    canvas.style.cssText = 'display:block;max-width:220px;margin:8px 0;background:#fff'; // hex-ok: QR scanner contrast
    card.appendChild(canvas);
    void paintQr(canvas, built.uri, { width: 220, ecl: 'M', t });   // the copyable text below stays the fallback
    // The person chooses HOW to share: the QR above, the raw code, or — for anything with a
    // browser at the other end — a clickable LINK wrapping the identical payload.
    const copyRow = (value, label) => {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;gap:.4rem;margin:.4rem 0;align-items:center;';
      if (label) {
        const lab = document.createElement('span');
        lab.textContent = label;
        lab.style.cssText = 'white-space:nowrap;';
        row.appendChild(lab);
      }
      const input = document.createElement('input');
      input.type = 'text';
      input.readOnly = true;
      input.value = value;
      input.style.cssText = 'flex:1;';
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'cc-btn cc-btn--quiet';
      copyBtn.textContent = t('circle.pairedDevices.copy');
      copyBtn.addEventListener('click', () => {
        try { navigator.clipboard?.writeText(value); } catch { /* the input stays selectable */ }
        copyBtn.textContent = t('circle.pairedDevices.copied');
        setTimeout(() => { copyBtn.textContent = t('circle.pairedDevices.copy'); }, 1500);
      });
      row.append(input, copyBtn);
      return row;
    };
    card.appendChild(copyRow(built.uri, t('circle.enroll.offer_code_label')));
    const link = enrollOfferLink(`${window.location.origin}${window.location.pathname}`, built.uri);
    if (link.ok) card.appendChild(copyRow(link.link, t('circle.enroll.offer_link_label')));
    card.appendChild(back);
  };

  const paint = () => {
    const view = renderFlow(FLOW, inst, { ops: OPS });
    card.innerHTML = '';
    const h = document.createElement('h3');
    h.textContent = t('circle.enroll.title');
    card.appendChild(h);

    if (view.status === 'awaiting-input' && view.form) {
      const p = document.createElement('p');
      p.textContent = t('circle.enroll.body');
      card.appendChild(p);
      // The enroll OFFER paste (optional, the NEW-device half of the add-device QR): the
      // transport bootstrap from the person's existing device. Stashed in PLAIN storage — it is
      // public data — and consumed by the first boot after the ceremony's reload.
      const offerInput = document.createElement('input');
      offerInput.type = 'text';
      offerInput.placeholder = t('circle.enroll.offer_paste_label');
      offerInput.style.cssText = 'display:block;width:100%;margin:.4rem 0;';
      offerInput.autocomplete = 'off';
      card.appendChild(offerInput);
      const offerErr = document.createElement('p');
      offerErr.style.cssText = 'color:var(--danger);margin:.2rem 0;display:none;';
      offerErr.textContent = t('circle.enroll.offer_paste_invalid');
      card.appendChild(offerErr);
      const values = {};
      // THE PERSONA PICKER: once an offer and the phrase are both here, the offer's sealed list opens ON THIS DEVICE
      // (nothing leaves it) and the person ticks which selves this device gets — the general persona a row like the rest
      // (ticked by default). The model, the last-self rule and the primary are the shared ones (enrollOffer.js).
      const picker = document.createElement('div');
      picker.style.cssText = 'margin:.6rem 0;';
      let pickState = enrolPickState(values);
      let pickNote = null;
      const paintPicker = () => {
        picker.innerHTML = '';
        const offerUri = offerInput.value.trim() || needs?.offer || '';
        const listed = offerUri && values.mnemonic ? openOfferPersonas(offerUri, values.mnemonic) : [];
        if (listed.length === 0) { delete values[ENROL_PERSONAS_PARAM]; delete values[ENROL_GENERAL_PARAM]; return; }
        const title = document.createElement('p');
        title.textContent = t('circle.enroll.personas_title');
        const hint = document.createElement('p');
        hint.className = 'cc-hint';
        hint.textContent = t('circle.enroll.personas_hint');
        picker.append(title, hint);
        for (const row of pickerRows(listed, pickState)) {
          const label = document.createElement('label');
          label.style.cssText = 'display:flex;gap:.4rem;align-items:center;margin:.2rem 0;';
          const box = document.createElement('input');
          box.type = 'checkbox';   // sets: form — a persona the enrolled device holds
          box.checked = row.checked;
          box.dataset.personaId = row.id;
          box.addEventListener('change', () => {
            const r = togglePick(pickState, row.id);
            pickState = r.state;
            pickNote = r.refused ? t('circle.enroll.last_self') : null;
            paintPicker();
          });
          const name = document.createElement('span');
          name.textContent = row.nameKey ? t(row.nameKey) : row.name;
          label.append(box, name);
          picker.appendChild(label);
        }
        // which self this device will speak as — the first ticked
        const primary = pickPrimary(pickState);
        const speaks = document.createElement('p');
        speaks.className = 'cc-hint';
        speaks.dataset.enrolSpeaksAs = primary ?? '';
        speaks.textContent = t('circle.enroll.speaks_as', { name: primary === 'default' ? t('circle.switcher.you') : (listed.find((p) => p.id === primary)?.name ?? primary) });
        picker.appendChild(speaks);
        if (pickNote) { const note = document.createElement('p'); note.className = 'cc-hint'; note.textContent = pickNote; picker.appendChild(note); }
        Object.assign(values, enrolPickArgs(pickState));
      };
      offerInput.addEventListener('input', paintPicker);
      for (const param of view.form.params) {
        if (param.name === ENROL_PERSONAS_PARAM || param.name === ENROL_GENERAL_PARAM) continue;   // painted by the picker below
        const input = document.createElement(param.kind === 'secret' ? 'textarea' : 'input');
        if (param.kind !== 'secret') input.type = 'text';
        input.placeholder = t(`circle.enroll.${param.name}_placeholder`, { defaultValue: param.name });
        input.style.cssText = 'display:block;width:100%;margin:.4rem 0;';
        if (param.kind === 'secret') { input.rows = 3; input.autocomplete = 'off'; input.spellcheck = false; }
        input.addEventListener('input', () => { values[param.name] = input.value; if (param.name === 'mnemonic') paintPicker(); });
        card.appendChild(input);
      }
      card.appendChild(picker);
      const go = document.createElement('button');
      go.type = 'button';
      go.className = 'cc-btn cc-btn--primary';
      go.textContent = t('circle.enroll.submit');
      go.addEventListener('click', async () => {
        // A pasted code must parse before the ceremony proceeds — a person who pasted one MEANT
        // to use it, and a silent drop would strand the new device unreachable. Empty = fine.
        offerErr.style.display = 'none';
        const pasted = offerInput.value.trim();
        if (pasted) {
          // The pasted offer is the FLOW's `offer` need — its first step keeps it (the declared stashEnrollOffer), one
          // path for the act. A code that does not parse ends there: said, not dropped.
          const at = await runner.start(FLOW, { needs: { offer: pasted } }).catch(() => null);
          if (!at || at.steps?.stash?.outcome === 'bad-offer' || at.awaiting?.step !== 'ceremony') { offerErr.style.display = 'block'; return; }
          inst = at;
        }
        runner.resume(FLOW, inst, { input: values }).then((r) => { inst = r; paint(); }).catch(() => close());
      });
      card.appendChild(go);
      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'cc-btn cc-btn--quiet';
      cancel.textContent = t('circle.confirm.cancel', { defaultValue: 'Annuleren' });
      cancel.style.cssText = 'margin-left:.6rem;';
      cancel.addEventListener('click', () => { runner.cancel(inst); close(); });
      card.appendChild(cancel);
      // The EXISTING-device half: show THIS device's offer as a QR + copyable code — the person
      // adding a new device is standing at this same screen on the device they already have.
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.textContent = t('circle.enroll.offer_toggle');
      toggle.className = 'cc-btn cc-btn--quiet';
      toggle.style.cssText = 'display:block;margin-top:.8rem;';
      toggle.addEventListener('click', () => paintOffer());
      card.appendChild(toggle);
      return;
    }

    // terminal: the ceremony either enrolled (reload finishes the job) or refused the phrase
    const outcome = inst?.steps?.ceremony?.outcome;
    const msg = document.createElement('p');
    if (outcome === 'ok' && inst?.produces?.reloadRequired) {
      msg.textContent = t('circle.enroll.done_reload');
      card.appendChild(msg);
      const go = document.createElement('button');
      go.type = 'button';
      go.className = 'cc-btn cc-btn--primary';
      go.textContent = t('circle.enroll.reload');
      // The clear does NOT hang off this button: the ceremony leaves a `forget-pending` marker in the vault and
      // boot reads it (see the first awaited act of the boot below). A button-shaped clear was reachable only
      // from the UI, and the walk — like any direct caller of the op — went straight past it.
      go.addEventListener('click', () => { try { window.location.reload(); } catch { /* */ } });
      card.appendChild(go);
    } else {
      msg.textContent = outcome === 'invalid-phrase'
        ? t('circle.enroll.invalid_phrase')
        : (inst?.steps?.ceremony?.out?.error ?? t('circle.enroll.failed'));
      card.appendChild(msg);
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'cc-btn cc-btn--primary';
      retry.textContent = t('circle.enroll.retry');
      retry.addEventListener('click', () => { close(); showEnrollDeviceFlow(); });
      card.appendChild(retry);
      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'cc-btn cc-btn--quiet';
      cancel.textContent = t('circle.confirm.cancel', { defaultValue: 'Annuleren' });
      cancel.style.cssText = 'margin-left:.6rem;';
      cancel.addEventListener('click', () => close());
      card.appendChild(cancel);
    }
  };

  runner.start(FLOW, { needs: needs ?? {} }).then((r) => { inst = r; paint(); }).catch(() => close());
}

function showRevokeDeviceFlow(deviceId, { onClosed } = {}) {
  return showCeremonyFlow({ flowId: 'revoke-device', keyPrefix: 'revoke', deviceId, onClosed });
}
/** The replace ceremony: after a restore, retire every other device in one act. */
function showReplaceDeviceFlow({ onClosed } = {}) {
  return showCeremonyFlow({ flowId: 'replace-device', keyPrefix: 'replace', deviceId: null, onClosed });
}
/** Claim a companion node: paste the line it printed; this device signs the claim. */
function showClaimCompanionFlow({ onClosed, needs = null } = {}) {
  return showCeremonyFlow({
    flowId: 'claim-companion', keyPrefix: 'companionClaim', deviceId: null, onClosed, needs,
    inputName: 'claim', placeholderKey: 'circle.companionClaim.placeholder', rows: 2,
  });
}
function showCeremonyFlow({ flowId, keyPrefix, deviceId, onClosed, inputName = 'mnemonic', placeholderKey = 'circle.enroll.mnemonic_placeholder', rows = 3, needs = null, typedBefore = '' } = {}) {
  // THE ONE PAINTER FOR THE DECLARED DEVICE CEREMONIES (mobile twin: CeremonyFlowModal): revoke ONE device (the
  // My-data device row that opened this names it), REPLACE — retire every other device —, or CLAIM a companion. Each
  // runs on THIS device; the typed thing is the proof and the submit tap the person's consent. A pick a step declares
  // offers its choices (`ceremonyChoices`), never filled for them. The fold does the enforcement everywhere.
  const FLOW = householdManifest.flows.find((f) => f.id === flowId);
  const OPS = new Map(householdManifest.operations.map((o) => [o.id, o]));
  const runner = createFlowRunner({ ops: OPS, callSkill: (opId, args) => rawCallSkill('household', opId, args) });
  const given = {};   // the input each step got: after "I was the only one in these" the retire runs again with it
  const { card, close } = _restoreOverlay();
  let inst = null;
  let choices = {};      // a pick's choices (offered, never filled)
  const picked = {};
  let typed = typedBefore;   // what was typed survives a repaint (a pick repaints) and a retry
  const done = () => { close(); try { onClosed?.(); } catch { /* */ } };
  const fetchChoices = makePickerFetcher((app, op, args) => rawCallSkill(app, op, args), 'household', t);
  const step = async (r) => { busy = false; inst = r; choices = await ceremonyChoices(renderFlow(FLOW, inst, { ops: OPS }).form, fetchChoices); paint(); };
  // a run in progress (the retire can take seconds, or minutes while a circle's history answers): the screen says it
  // is working and offers nothing to press until the answer comes (phone twin: CeremonyFlowModal)
  let busy = false;
  const working = () => { busy = true; paint(); };

  const paint = () => {
    const view = renderFlow(FLOW, inst, { ops: OPS });
    card.innerHTML = '';
    const h = document.createElement('h3');
    h.textContent = t(`circle.${keyPrefix}.title`);
    card.appendChild(h);
    if (busy) {
      const w = document.createElement('p'); w.className = 'muted'; w.dataset.flowWorking = '1';
      w.textContent = t(flowWorkingKey(FLOW, inst)); card.appendChild(w);
      return;
    }

    if (view.status === 'awaiting-input' && view.form) {
      const p = document.createElement('p');
      p.textContent = t(`circle.${keyPrefix}.body`);
      card.appendChild(p);
      const input = document.createElement('textarea');
      input.rows = rows; input.autocomplete = 'off'; input.spellcheck = false;
      input.placeholder = t(placeholderKey);
      input.style.cssText = 'display:block;width:100%;margin:.4rem 0;';
      input.value = typed;
      input.addEventListener('input', () => { typed = input.value; });
      card.appendChild(input);
      for (const [name, list] of Object.entries(choices)) {
        const row = document.createElement('div');
        for (const c of list) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = `cc-btn${picked[name] === c.id ? ' cc-btn--primary' : ''}`;
          b.dataset.pick = `${name}:${c.id}`;
          b.textContent = c.label;
          b.addEventListener('click', () => { picked[name] = c.id; paint(); });
          row.appendChild(b);
        }
        card.appendChild(row);
      }
      const go = document.createElement('button');
      go.type = 'button';
      go.className = 'cc-btn cc-btn--primary';
      go.textContent = t(`circle.${keyPrefix}.submit`);
      go.addEventListener('click', () => {
        const fed = { [inputName]: input.value, ...picked, ...(deviceId ? { deviceId } : {}) };
        if (inst?.awaiting?.step) given[inst.awaiting.step] = fed;
        working();
        runner.resume(FLOW, inst, { input: fed })
          .then(step).catch(() => done());
      });
      card.appendChild(go);
      const cancel = document.createElement('button');
      cancel.className = 'cc-btn cc-btn--quiet';
      cancel.type = 'button';
      cancel.textContent = t('circle.confirm.cancel', { defaultValue: 'Annuleren' });
      cancel.style.cssText = 'margin-left:.6rem;';
      cancel.addEventListener('click', () => { runner.cancel(inst); done(); });
      card.appendChild(cancel);
      return;
    }

    const outcome = inst?.steps?.ceremony?.outcome;
    const finished = ceremonyFinished(outcome);   // ok, or partial: it said what is left — no retry
    const msg = document.createElement('p');
    msg.textContent = ceremonyOutcomeText({ keyPrefix, outcome, out: inst?.steps?.ceremony?.out, t });
    card.appendChild(msg);
    // a retire the restore's hold stopped offers what the restore's finish screen offers (one op, one reading): the
    // missing connection point, and the circles the person was alone in (phone twin: CeremonyFlowModal)
    const again = () => { close(); showCeremonyFlow({ flowId, keyPrefix, deviceId, onClosed, inputName, placeholderKey, rows, needs, typedBefore: typed }); };
    const { alone, noPoint } = ceremonyHeldChoices({ outcome, out: inst?.steps?.ceremony?.out, t });
    if (noPoint) {
      const line = document.createElement('p'); line.textContent = t(noPoint.lineKey); card.appendChild(line);
      const b = document.createElement('button'); b.type = 'button'; b.className = 'cc-btn cc-btn--primary';
      b.textContent = t(noPoint.buttonKey);
      b.addEventListener('click', () => { done(); showConnectionPoints(); });
      card.appendChild(b);
    }
    if (alone) {
      const line = document.createElement('p'); line.textContent = t(alone.lineKey, alone.lineParams); card.appendChild(line);
      const b = document.createElement('button'); b.type = 'button'; b.className = 'cc-btn cc-btn--primary';
      b.textContent = t(alone.buttonKey);
      b.addEventListener('click', async () => {
        working();
        await confirmAloneIn((app, op, args) => rawCallSkill(app, op, args), alone.ids);
        replayFlow(runner, FLOW, { needs: needs ?? {}, given }).then(step).catch(() => done());   // the retire again, by itself
      });
      card.appendChild(b);
    }
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cc-btn cc-btn--primary';
    btn.textContent = finished ? t('common.close', { defaultValue: 'Sluiten' }) : t('circle.enroll.retry');
    btn.addEventListener('click', () => {
      if (finished) return done();
      again();
    });
    card.appendChild(btn);
    if (!finished) {
      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'cc-btn cc-btn--quiet';
      cancel.textContent = t('circle.confirm.cancel', { defaultValue: 'Annuleren' });
      cancel.style.cssText = 'margin-left:.6rem;';
      cancel.addEventListener('click', () => done());
      card.appendChild(cancel);
    }
  };

  runner.start(FLOW, { needs: needs ?? {} }).then(step).catch(() => done());
}

function showRestoreFinishFlow() {
  // THE RESTORE, END TO END (the restore-finish flow's painter): after the reload a phrase ceremony
  // asks for, the flow says what came back, offers a recovery file when nothing did, asks whether anyone
  // else could still use the old phone, and runs the replace ceremony for a broken or lost one. This
  // painter paints renderFlow's view model with a bespoke form per pause; every branch ends on a screen
  // that says what happened — quiet for a broken phone, plain for a lost one.
  const FLOW = householdManifest.flows.find((f) => f.id === 'restore-finish');
  const OPS = new Map(householdManifest.operations.map((o) => [o.id, o]));
  const runner = createFlowRunner({ ops: OPS, callSkill: (opId, args) => rawCallSkill('household', opId, args) });
  const { card, close } = _restoreOverlay();
  let inst = null;
  const finish = () => { close(); circleSealStrategies.clear(); };
  // the input each step got (never the file: a replay does not import it again), for the retire after the alone tap
  const given = {};
  // a run in progress: the screen says it is working and offers nothing to press until the answer comes (phone twin:
  // RestoreFinishModal)
  let busy = false;
  const landed = (r) => { busy = false; inst = r; paint(); };
  const submit = (input) => {
    if (inst?.awaiting?.step && inst.awaiting.step !== 'source') given[inst.awaiting.step] = input;
    busy = true; paint();
    return runner.resume(FLOW, inst, { input }).then(landed).catch(() => finish());
  };
  const button = (label, onClick, primary = false) => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = label;
    if (primary) b.className = 'cc-wizard-btn cc-wizard-btn-primary';
    b.style.cssText = 'margin:.4rem .6rem .2rem 0;';
    b.addEventListener('click', onClick);
    return b;
  };
  const para = (text, cls = null) => { const p = document.createElement('p'); if (cls) p.className = cls; p.textContent = text; return p; };

  const paint = () => {
    const view = renderFlow(FLOW, inst, { ops: OPS });
    card.innerHTML = '';
    const h = document.createElement('h3'); h.textContent = t('circle.restore_finish.title'); card.appendChild(h);
    if (busy) { const w = para(t(flowWorkingKey(FLOW, inst)), 'muted'); w.dataset.flowWorking = '1'; card.appendChild(w); return; }
    const status = inst?.steps?.status?.out ?? {};

    if (view.status === 'awaiting-input' && view.form) {
      if (view.form.step === 'source') {
        card.appendChild(para(t('circle.restore_finish.empty_title')));
        card.appendChild(para(t('circle.restore_finish.circles_come_back'), 'muted'));
        const input = document.createElement('input'); input.type = 'file'; input.accept = '.json,application/json';
        input.className = 'cc-wizard-input';
        let fileText = null;
        input.addEventListener('change', () => {
          const f = input.files?.[0]; if (!f) return;
          const reader = new FileReader();
          reader.onload = () => { fileText = String(reader.result ?? ''); };
          reader.readAsText(f);
        });
        card.appendChild(input);
        card.appendChild(button(t('circle.restore_finish.source_file'), () => { if (fileText) submit({ source: 'file', file: fileText }); }, true));
        // the pod the screen names: the shared sign-in, through the flow's own source step (phone twin: RestoreFinishModal)
        // the pod the screen names: its provider chosen here (the same field as My data, empty after a wipe), then the
        // shared sign-in through the flow's own source step (phone twin: RestoreFinishModal)
        const podIssuer = podIssuerField(card, { tr: t, value: '', issuers: podAuth.KNOWN_ISSUERS });
        card.appendChild(button(t('circle.restore_finish.source_pod'), () => { const issuer = podIssuer.value.trim(); if (issuer) submit({ source: 'pod', issuer }); }));
        card.appendChild(button(t('circle.restore_finish.source_later'), () => submit({ source: 'later' })));
        return;
      }
      if (view.form.step === 'intent') {
        card.appendChild(para(t('circle.restore_finish.status_ready')));
        card.appendChild(para(t(restoreFinishCameFrom(inst)), 'muted'));
        card.appendChild(para(t('circle.restore_finish.intent_question')));
        for (const intent of ['broken', 'lost', 'adding']) {
          card.appendChild(button(t(`circle.restore_finish.intent_${intent}`), () => submit({ intent })));
        }
        card.appendChild(para(t('circle.restore_finish.intent_hint'), 'muted'));
        return;
      }
      if (view.form.step === 'retire') {
        card.appendChild(para(t('circle.restore_finish.phrase_body')));
        const input = document.createElement('textarea');
        input.rows = 3; input.autocomplete = 'off'; input.spellcheck = false;
        input.placeholder = t('circle.enroll.mnemonic_placeholder');
        input.style.cssText = 'display:block;width:100%;margin:.4rem 0;';
        card.appendChild(input);
        card.appendChild(button(t('circle.replace.submit'), () => submit({ mnemonic: input.value }), true));
        card.appendChild(button(t('circle.confirm.cancel', { defaultValue: 'Annuleren' }), () => { runner.cancel(inst); finish(); }));
        return;
      }
    }

    // terminal: say what happened, by the branch that was walked (the one shared decision — `restoreFinishView.js`)
    const { messageKey, messageParams, retry, retiredCount, closeAtOnce, alone, noPoint, silentLines } = restoreFinishOutcome(inst, { t });
    if (closeAtOnce) return finish();   // "Not now": no last screen to tap away
    card.appendChild(para(t(messageKey, messageParams ?? undefined)));
    // why the history could not be checked: no connection point on this device; one button opens the connection points
    if (noPoint) {
      card.appendChild(para(t(noPoint.lineKey)));
      card.appendChild(button(t(noPoint.buttonKey), () => { finish(); showConnectionPoints(); }, true));
    }
    if (retiredCount > 0) card.appendChild(para(`${t('circle.restore_finish.done_devices')} ${retiredCount}`, 'muted'));
    for (const l of silentLines) card.appendChild(para(t(l.lineKey, l.lineParams)));
    // the circles the recovery file lists with only this person: the person's word lifts the hold there, then the retire again
    if (alone) {
      card.appendChild(para(t(alone.lineKey, alone.lineParams)));
      card.appendChild(button(t(alone.buttonKey), async () => {
        busy = true; paint();
        await confirmAloneIn((app, op, args) => rawCallSkill(app, op, args), alone.ids);
        replayFlow(runner, FLOW, { given }).then(landed).catch(() => finish());   // the retire again, by itself
      }, true));
    }
    card.appendChild(button(retry ? t('circle.enroll.retry') : t('common.close', { defaultValue: 'Sluiten' }), () => {
      if (!retry) return finish();
      close(); showRestoreFinishFlow();
    }, true));
    if (retry) card.appendChild(button(t('circle.confirm.cancel', { defaultValue: 'Annuleren' }), () => finish()));
  };

  runner.start(FLOW, {}).then((r) => { inst = r; paint(); }).catch(() => finish());
}

function showRestoreSettingsFlow() {
  // THE FLOW PANEL (#63 shell painter): the restore-settings FLOW replaces the two hand-wired
  // #44 dialogs. The declaration lives on the params manifest; the runner executes through the
  // waist; this painter only paints renderFlow's view model. The merge step gets a bespoke form
  // (the per-param mine/theirs table — a registered override, like a bespoke screen beside the
  // generic record view); every other pause paints generically from the declared params.
  const FLOW = paramsManifest.flows.find((f) => f.id === 'restore-settings');
  const OPS = new Map(paramsManifest.operations.map((o) => [o.id, o]));
  const runner = createFlowRunner({ ops: OPS, callSkill: (opId, args) => rawCallSkill('params', opId, args) });
  const { card, close } = _restoreOverlay();
  let inst = null;

  const finish = () => {
    close();
    // The 'phrase' route: the flow ends and the shell launches the existing recovery wizard.
    if (inst?.produces?.choice === 'phrase') {
      try { circleDispatchReady?.({ opId: 'restoreFromMnemonicWizard', args: {} }); } catch { /* wizard unavailable */ }
    }
  };

  const paint = () => {
    const view = renderFlow(FLOW, inst, { ops: OPS });
    card.innerHTML = '';
    const h = document.createElement('h3');
    h.textContent = t(view.labelKey);
    card.appendChild(h);
    // progress — the honest DAG story
    const prog = document.createElement('p');
    prog.className = 'muted';
    prog.textContent = view.progress.filter((p) => p.state !== 'skipped')
      .map((p) => `${p.state === 'done' ? '✓' : p.state === 'current' ? '•' : '·'} ${t(p.labelKey, { defaultValue: p.id })}`)
      .join('   ');
    card.appendChild(prog);

    if (view.status === 'awaiting-input' && view.form) {
      if (view.form.step === 'mismatch') {
        const p = document.createElement('p');
        p.textContent = t('circle.settings_restore.mismatch_body');
        card.appendChild(p);
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;gap:.5rem;flex-wrap:wrap;margin-top:1rem;';
        for (const value of OPS.get('restore-resolve-mismatch').params[0].of) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'cc-btn cc-btn--quiet';
          b.textContent = t(`circle.settings_restore.choice_${value}`);
          b.addEventListener('click', () => {
            if (value === 'overwrite' && !window.confirm(t('circle.settings_restore.overwrite_warning'))) return;
            submit({ choice: value });
          });
          row.appendChild(b);
        }
        card.appendChild(row);
      } else if (view.form.step === 'merge') {
        const p = document.createElement('p');
        p.textContent = t('circle.settings_restore.conflicts_body');
        card.appendChild(p);
        const conflicts = inst?.steps?.probe?.out?.conflicts ?? [];
        const picks = {};
        for (const c of conflicts) {
          picks[c.key] = 'mine';
          const row = document.createElement('div');
          row.style.cssText = 'display:flex;gap:.6rem;align-items:center;justify-content:space-between;padding:.35rem 0;border-bottom:1px solid var(--line,#eee);';
          const label = document.createElement('code');
          label.textContent = c.key;
          const opts = document.createElement('span');
          for (const [side, val] of [['mine', c.mine], ['theirs', c.theirs]]) {
            const l = document.createElement('label');
            l.style.cssText = 'margin-left:.6rem;cursor:pointer;';
            const r = document.createElement('input');
            r.type = 'radio'; r.name = `pick-${c.key}`; r.checked = side === 'mine';
            r.addEventListener('change', () => { picks[c.key] = side; });
            l.append(r, ` ${t(`circle.settings_restore.keep_${side}`)} (${JSON.stringify(val)})`);
            opts.appendChild(l);
          }
          row.append(label, opts);
          card.appendChild(row);
        }
        const go = document.createElement('button');
        go.type = 'button';
        go.className = 'cc-btn cc-btn--primary';
        go.textContent = t('circle.settings_restore.done');
        go.style.cssText = 'margin-top:1rem;';
        go.addEventListener('click', () => submit({ choices: picks }));
        card.appendChild(go);
      } else {
        // generic fallback: one text input per declared param (no bespoke form registered)
        const form = document.createElement('div');
        const values = {};
        for (const param of view.form.params) {
          const input = document.createElement('input');
          input.type = 'text';
          input.placeholder = t(param.labelKey, { defaultValue: param.name });
          input.addEventListener('input', () => { values[param.name] = input.value; });
          form.appendChild(input);
        }
        const go = document.createElement('button');
        go.type = 'button';
        go.className = 'cc-btn cc-btn--primary';
        go.textContent = t('circle.settings_restore.done');
        go.addEventListener('click', () => submit(values));
        form.appendChild(go);
        card.appendChild(form);
      }
      if (view.actions.canCancel) {
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'cc-btn cc-btn--quiet';
        cancel.textContent = t('circle.confirm.cancel', { defaultValue: t('circle.settings_restore.choice_local') });
        cancel.style.cssText = 'margin-top:.6rem;display:block;';
        cancel.addEventListener('click', () => { runner.cancel(inst); close(); });
        card.appendChild(cancel);
      }
    } else {
      finish();
    }
  };

  const submit = (input) => {
    runner.resume(FLOW, inst, { input }).then((r) => { inst = r; paint(); }).catch(() => close());
  };
  runner.start(FLOW, {}).then((r) => { inst = r; paint(); }).catch(() => close());
}

async function openCircleScreenPanel(screenId, { highlightRef, context } = {}) {
  const circleId = getActiveCircle();
  // the panel's FETCH CONTEXT: the host materializes `$circleId` (the
  // active circle — the same key the tasks host supplies its pod-settings
  // page) plus any SELECTION context a drill-down row-pick passed in
  // (screenDrilldown: `$uri` / `$agentId` ← the picked row).
  const screenContext = { circleId, ...(context && typeof context === 'object' ? context : {}) };
  const overlay = document.createElement('div');
  overlay.className = 'cc-screen-panel';
  const card = document.createElement('div');
  card.className = 'cc-screen-panel__card';
  const head = document.createElement('div');
  head.className = 'cc-screen-panel__head';
  const title = document.createElement('h3');
  title.textContent = t(`circle.screen.open.${screenId}`, { defaultValue: t('circle.screen.open_generic') });
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'cc-screen-panel__close';
  close.setAttribute('aria-label', t('common.close'));
  close.textContent = '✕';
  close.addEventListener('click', () => { try { overlay.remove(); } catch { /* */ } });
  head.appendChild(title); head.appendChild(close);
  card.appendChild(head);
  const body = document.createElement('div');
  card.appendChild(body);
  overlay.appendChild(card);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
  document.body.appendChild(overlay);

  renderCircleScreen(body, { blocks: null, t });   // loading

  // D-mig-1b — a declared LIST-SCREEN renders directly (search + category checkboxes + capability-
  // gated row actions) instead of going through the recipe-block path.  Its config is now SOURCED
  // from the projected manifest section (renderWeb's NavModel.sections[]) — not a hardcoded literal.
  const found = sectionForScreen(circleManifestsByOrigin, screenId);
  if (found) {
    const { section, appOrigin } = found;
    const categoryField = section.categoryField;
    const labelField = section.labelField ?? 'label';
    // D-mig-2 — WHICH item fields the text search matches, sourced from the
    // projected section (like categoryField/labelField).  Absent → the
    // consumer defaults to `[labelField]` (label-only search, as before).
    const searchFields = section.searchFields;
    try {
      // fetch through the shared seam: static `dataSource.args` merged
      // with `argsFromContext` `$keys` substituted from the panel's context
      // (`$circleId` host-materialized; `$uri`/`$agentId` selection-derived).
      const res = await fetchScreenItems(section, {
        callSkill: (skillId, args) => rawCallSkill(appOrigin, skillId, args),
        context: screenContext,
      });
      // a record-shaped DETAIL (e.g. agent-detail) renders as a
      // read-only key→value record, not a list.
      if (section.shape === 'record') {
        body.innerHTML = '';
        renderRecordScreen(body, { record: recordFromReply(res), t });
        // The ACTIVITY CARD under an agent's detail: the device log narrowed to this one
        // actor (`agentActivityRows` — a projection, opened deliberately per agent, never
        // a firehose). Rows carry op/authority/outcome — the trail says THAT, never what.
        if (screenId === 'agent-detail' && screenContext?.agentId) {
          const rows = agentActivityRows({ actor: screenContext.agentId, events: eventLog.query() });
          const card = document.createElement('div');
          card.className = 'agent-activity-card';
          const h = document.createElement('h4');
          h.textContent = t('circle.agent_activity.title');
          card.appendChild(h);
          if (!rows.length) {
            const p = document.createElement('p');
            p.className = 'muted';
            p.textContent = t('circle.agent_activity.empty');
            card.appendChild(p);
          } else {
            const ul = document.createElement('ul');
            for (const r of rows) {
              const li = document.createElement('li');
              const when = r.ts ? new Date(r.ts).toLocaleString() : '';
              const via = r.via ? ` · ${t('circle.agent_activity.via', { via: r.via })}` : '';
              li.textContent = `${when} — ${t('circle.agent_activity.row', { op: r.op ?? '?', outcome: r.outcome ?? '' })}${via}`;
              ul.appendChild(li);
            }
            card.appendChild(ul);
          }
          body.appendChild(card);
        }
        return;
      }
      const items = itemsFromReply(res);
      let capabilityMatrix = [];
      try {
        const pol = (await policyStore.get(circleId)) ?? {};
        const ovr = (await overrideStore.get(circleId)) ?? {};
        capabilityMatrix = buildCapabilityMatrix(circleBaseSources, {
          enabledApps: Array.isArray(pol.apps) && pol.apps.length ? pol.apps : null,
          template: pol.capabilities || {}, optOuts: ovr.capabilityOptOuts || [],
        });
      } catch { /* best-effort */ }
      body.innerHTML = '';
      // drill-down — when a sibling DETAIL view needs a selection-derived
      // context key (screenDrilldown), picking a row opens it with that key
      // materialized from the picked row (`$uri` / `$agentId` ← row).
      const drill = drilldownForSection(circleManifestsByOrigin, screenId, { hostKeys: Object.keys(screenContext) });
      // personas#1 — on the agents surface, a PROFILE row (role 'profile') opens
      // the "About me" persona view (properties + per-circle sharing) instead of
      // the generic agent-detail drill-down. Other rows keep the drill-down.
      const isAgents = screenId === 'agents';
      const onRowOpen = (isAgents || drill)
        ? ({ item }) => {
            if (isAgents && item?.role === 'profile') { openAboutMePanel(item?.agentId ?? item?.id); return; }
            if (drill) openCircleScreenPanel(drill.screenId, { context: selectionContextFor(drill, item, screenContext) });
          }
        : undefined;
      renderListBlock(body, {
        block: { items, categoryField, labelField, searchFields, defaultAudience: section.audience, manifestsByOrigin: circleManifestsByOrigin, appOrigin, title: title.textContent },
        t, capabilityMatrix,
        // a shared list says which circle it is shared with: the name from the circles this app holds (ledger L747)
        circleNameOf: (id) => (circlesCache ?? []).find((c) => c?.id === id)?.name ?? null,
        onRowAction: ({ opId, itemId }) => { try { overlay.remove(); } catch { /* */ } circleDispatchReady?.({ opId, args: { id: itemId } }); },
        onRowOpen,
        // a row written here that has not left this device says so (shared: followItemDelivery + the screen model)
        deliveryOf: (item) => itemDelivery?.presentationOf(item?.circleId ?? circleId, item?.id) ?? null,
      });
    } catch { body.textContent = t('circle.screen.empty'); }
    return;
  }

  try {
    const block = { id: `panel-${screenId}`, type: screenId, config: { scope: 'all' } };
    const mat = await materializeBlock({ block, circleId, hostOps: { callSkill: rawCallSkill, eventLog, circles: circlesCache, fetchImpl: circleAuthedFetch || undefined } });
    // highlightRef — when this panel was opened from a "See also" chip, scroll
    // to + flash the referenced item once its block has materialized.
    renderCircleScreen(body, { blocks: [mat], t, highlightRef, deliveryOf: itemDeliveryOf });
  } catch { renderCircleScreen(body, { blocks: [], t }); }
}

// personas#1 — the "Mij → persona's" surface. Opens as a dismissable overlay
// (same chrome as openCircleScreenPanel) over ALL profiles: the general
// (default) persona as the truth layer, every persona card (own / inherit / ∅
// per key), and the per-circle who-sees-what table. Reads go through the
// existing ops (listAgents · getProfileProperties · getProfileDisclosure ·
// getPersonaRelease); edits through setProfileProperty / setProfileDriver /
// setProfileDisclosure / createProfile, then re-render from a fresh read
// (verify the RESULT, not just the dispatch). The view-model + framing live in
// shared code (src/v2/personaView.js — web ≡ mobile); this is a thin shell.
async function openAboutMePanel(personaId) {
  const id = typeof personaId === 'string' ? personaId : String(personaId ?? '');
  // the shared window (uiParts.js): title, ✕, a click outside, Escape and a swipe down close it; no Save at its foot,
  // only the name has its own Save beside it. Closing repaints the persona button (a new picture or name shows at once).
  const card = document.createElement('div');
  card.className = 'cc-persona-editor';
  openWindow({ title: t('circle.mij.title'), body: card, t, onClose: () => refreshPersonaButton() });
  // the person's own basics on top (your name, the place) — Mij's "Edit" leads here; the five cards below
  const basicsEl = document.createElement('div');
  if (id === 'default' || id === '') card.appendChild(basicsEl);
  const body = document.createElement('div');
  card.appendChild(body);
  let profile = {};
  let geocodeResult = null;
  let busy = false;
  let nameError = null;
  let generalPlace = null;   // the shared view model's general.place: under "Your place", how coarsely a circle sees it
  const loadBasics = async () => {
    try { profile = (await rawCallSkill('pinboard', 'getMyProfile', {}).catch(() => null))?.entry ?? {}; } catch { /* keep */ }
    drawBasics();
  };
  const drawBasics = () => renderProfileBasics(basicsEl, {
    profile, place: generalPlace, geocodeResult, busy, nameError, t,
    // "Your name": one field, both facts as typed, no uniqueness question (the shared saveYourName)
    onSaveName: async (value) => {
      busy = true; nameError = null; drawBasics();
      const r = await saveYourName(value, { callSkill: rawCallSkill, profile });
      nameError = r.ok ? null : r.error;
      busy = false; await loadBasics();
    },
    onGeocode: async (query) => {
      try { const r = await rawCallSkill('pinboard', 'geocode', { query }); geocodeResult = r?.error ? null : r; }
      catch { geocodeResult = null; }
      drawBasics();
    },
    onSaveLocation: async () => {
      if (!geocodeResult) return;
      try { await rawCallSkill('pinboard', 'setMyLocation', { cell: geocodeResult.cell, label: geocodeResult.label, source: 'geocode' }); } catch { /* */ }
      geocodeResult = null; await loadBasics();
    },
    onClearLocation: async () => {
      try { await rawCallSkill('pinboard', 'clearMyLocation', {}); } catch { /* */ }
      await loadBasics();
    },
  });
  if (basicsEl.parentNode) { drawBasics(); loadBasics(); }

  // Load → build model → render; re-run after each edit so the surface always
  // reflects the persisted state (not the optimistic tap).
  let mijMatchUnwritten = null;   // the last add's matching choice some circle refused, said until the next save
  const draw = async () => {
    // The SHARED loader (src/v2/mijLoader.js) — same sequence as mobile by
    // construction; runs the phase-D roster-skills migration for the active
    // circle first (marker-guarded, free after the first time).
    // a load that throws is a failed one (`ok: false`: the panel says so), never a panel left on "Loading…"
    const model = await loadMijModel({
      callSkill: rawCallSkill, personaId: id, circles: circlesCache,
      activeCircleId: getActiveCircle(),
    }).catch(() => ({ ok: false }));
    generalPlace = model?.general?.place ?? null;
    if (basicsEl.parentNode) drawBasics();
    // Profile picture (media persona attribute). The Mij editor edits the GENERAL
    // persona — the truth layer — so the picture is sealed to the OWNER'S OWN key
    // (the self-sealed source copy), never to a circle. The per-circle RE-SEAL on
    // disclosure — so the pic opens in EVERY circle it's shared to (Frits: option
    // (a)) — happens at propagation (shareDisclosureToCircle's injected
    // resealMediaForCircle), reusing the shared seal path (profileMediaReseal.js).
    const _selfComp = await getSelfMediaComposition();
    let currentPicture = null;
    try {
      currentPicture = pictureRefOf((await rawCallSkill('agents', 'getProfileProperties', { id: model.defaultId ?? 'default' }))?.properties);
    } catch { /* no picture set */ }
    // Which circles can carry a picture right now (a seal strategy for their media) — Mij does not offer the
    // picture where a share would have to drop it, and says why.
    const carriesMedia = new Map();
    for (const c of model?.circles ?? []) {
      const pol = await policyStore.get(c.circleId).catch(() => null);
      carriesMedia.set(c.circleId, circleCarriesMedia(pol, await getCircleMediaComposition(c.circleId, pol).catch(() => null)));
    }
    renderMij(body, {
      model, t, lang: currentLang(),
      canCarryMedia: (cid) => (carriesMedia.has(cid) ? carriesMedia.get(cid) : null),
      resolvePicture: makeCirclePictureResolver(_selfComp?.mediaGateway?.opener),
      currentPicture,
      onSetPicture: _selfComp ? async (file) => {
        try {
          const embed = await createMediaEmbed({}, {
            file, mediaGateway: _selfComp.mediaGateway, encodeImage: encodeImageFile, localActor: LOCAL_ACTOR, t,
          });
          const src = (embed && embed.ok !== false) ? (embed.snapshot?.source ?? null) : null;
          if (src) await rawCallSkill('agents', 'setProfileProperty', { id: model.defaultId ?? 'default', key: 'profilePicture', value: src });
        } catch { /* upload failed — the picker stays */ }
        await draw();
      } : undefined,
      // Section 1 edits target the GENERAL persona — the truth layer.
      onSetProperty: async (key, value) => {
        try { await rawCallSkill('agents', 'setProfileProperty', { id: model.defaultId ?? 'default', key, value }); } catch { /* */ }
        await draw();
      },
      // The drivers (offerings · interests · goals) on the general persona, through the one shared write path.
      onSaveDriver: async (section, input) => {
        const res = await saveDriver({ callSkill: rawCallSkill, personaId: model.defaultId ?? 'default', section, input, matchTargets: matchChoiceTargets(model) });
        mijMatchUnwritten = matchUnwrittenNote(model, section, res, t);
        await draw();
      },
      matchUnwritten: mijMatchUnwritten,
      onRemoveDriver: async (key) => {
        await removeDriver({ callSkill: rawCallSkill, personaId: model.defaultId ?? 'default', key });
        await draw();
      },
      // a persona's own setting (who may write to it first): through the waist, on THAT persona, then the model again
      onSetPersonaProperty: async (personaId, key, value) => { try { await rawCallSkill('agents', 'setProfileProperty', { id: personaId, key, value }); } catch { /* the model shows what holds */ } await draw(); },
      // a persona row's own write (the "+" ceiling: `row.write` names the op), through the waist
      onPersonaWrite: async (w) => { try { await rawCallSkill(w.app, w.opId, w.args); } catch { /* the model shows what holds */ } await draw(); },
      onCreatePersona: async (name, answers) => {
        try { await rawCallSkill('agents', 'createProfile', newPersonaArgs(name, answers)); } catch { /* */ }
        await draw();
      },
      onToggleDisclosure: async (contextId, key, enabled, forPersonaId) => {
        try { await rawCallSkill('agents', 'setProfileDisclosure', { id: forPersonaId ?? (model.defaultId ?? 'default'), contextId, key, enabled }); } catch { /* */ }
        await draw();
      },
      // the labels stopped with "not for me", and the way back (this device's list)
      stoppedLabels: (await matchDeclines.read()).labels,
      onResumeLabel: async (label) => { await matchDeclines.resumeLabel(label); await draw(); },
      // "use for matching" for one driver in one circle: off · quiet · notify (the shared setMatchMode)
      onSetMatchMode: async (circleId, key, mode, forPersonaId) => {
        await setMatchMode({ callSkill: rawCallSkill, personaId: forPersonaId ?? (model.defaultId ?? 'default'), circleId, key, mode });
        await draw();
      },
      // "people may ask me" about an offering this circle sees (the shared setMayAsk)
      onSetMayAsk: async (circleId, key, on, forPersonaId) => {
        await setMayAsk({ callSkill: rawCallSkill, personaId: forPersonaId ?? (model.defaultId ?? 'default'), circleId, key, on });
        await draw();
      },
      // personas#2 — push a persona's current disclosure for `contextId` up to the circle roster.
      onShareToCircle: (contextId, forPersonaId) => shareCircleRelease(contextId, forPersonaId),
    });
  };
  renderMij(body, { model: null, t, lang: currentLang() });   // while the first load runs: the loading word
  await draw();
}

// Theme B — run the guided-setup chatbot in a modal: render one step, feed the
// answer back through submitGuidedStep, and on done apply the collected policy
// patch via onDone (which pre-fills the settings form — the GUI hand-off).
function openGuidedSetupPanel({ onDone } = {}) {
  const template = settingsTemplate;
  let state = startGuidedSetup(template);
  const overlay = document.createElement('div');
  overlay.className = 'cc-screen-panel';   // reuse the panel overlay chrome
  const card = document.createElement('div');
  card.className = 'cc-screen-panel__card';
  overlay.appendChild(card);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
  document.body.appendChild(overlay);

  const draw = () => renderGuidedSetup(card, {
    template, state, t,
    onAnswer: (answer) => {
      const r = submitGuidedStep(template, state, answer);
      state = r.state;
      if (r.done) {
        try { onDone?.(guidedPolicyPatch(state)); } catch { /* defensive */ }
        try { overlay.remove(); } catch { /* */ }
        return;
      }
      draw();
    },
    onClose: () => { try { overlay.remove(); } catch { /* */ } },
  });
  draw();
}

// full-size image viewer for a noticeboard attachment, in a dismissable overlay.
// returns a painter: called again, it puts the arrived picture in place of the waiting thumbnail (no second overlay)
function showImageModal(src, { pending = false, note: noteKey = null } = {}) {
  const overlay = document.createElement('div');
  overlay.className = 'cc-image-modal';
  const img = document.createElement('img');
  img.className = 'cc-image-modal__img';
  img.alt = t('circle.noticeboard.attach');
  overlay.appendChild(img);
  const note = document.createElement('div');
  note.className = 'cc-image-modal__note';
  note.textContent = t('circle.noticeboard.attach_fetching');
  // the line under the picture: waiting for the bytes, or the viewer's own words (`note`, a t() key: a file from before
  // this version, viewCircleFile)
  const paint = (uri, { pending: waits = false, note: says = null } = {}) => {
    img.src = uri;
    const words = says ? t(says) : (waits ? t('circle.noticeboard.attach_fetching') : null);
    if (words) { note.textContent = words; if (!note.isConnected) overlay.appendChild(note); }
    if (!words && note.isConnected) note.remove();
  };
  paint(src, { pending, note: noteKey });
  overlay.addEventListener('click', () => { try { overlay.remove(); } catch { /* */ } });
  document.body.appendChild(overlay);
  return paint;
}

// availability/quiet-hours/hopping (the former Mij body), now a sub-screen of Mij.
// opened from the persona panel's availability row (it left Verbinding and Vandaag, 2026-11-20): done returns to the tab
async function showAvailability({ onDone = () => showScreens() } = {}) {
  let working = await availabilityStore.get();
  const rerender = () => renderCircleAvailability(rootEl, {
    availability: working,
    t,
    onChange: (patch) => { working = mergeAvailability(working, patch); rerender(); },
    onSave: async () => { await availabilityStore.update(working); _vandaagHead?.invalidate(); onDone(); },
  });
  rerender();
  hideTabBar();
}

// Starting a circle opens the RICH 5-step wizard (identity · governance · rules · offerings · tech →
// review) — the same one the onboarding "Ja, help me" handoff opens.
//
// It used to raise a native `globalThis.prompt()` for the name and create the circle immediately. That was
// a deliberate "quick path", but it meant the wizard we actually built was reachable ONLY through the
// help-bot handoff: anyone pressing "+ new circle" got a bare browser dialog and none of the governance /
// rules / offerings choices, silently defaulting all of them. `quickCreateCircle` stays the PROGRAMMATIC
// create (help-circle provisioning) — it is just no longer the human path.
function createCircle() {
  if (!rawCallSkill) {
    // no chat-shell fallback. Without an agent the bundle
    // hasn't booted yet; surface that as an error and bail.
    globalThis.alert?.(t('circle.create_unavailable'));
    return;
  }
  openCreateCircleWizard();
}

// ── In-app onboarding (task #13, Phase 1) ─────────────────────────────────────────
// Provision the default HELP circle with the Onderling-bot as its sole relation:'agent'
// member, ONCE, through the real create path (createGroupV2 via quickCreateCircle). The
// pure `provisionHelpCircle` orchestrator (shared src/) guards against double-provision;
// this shell only injects the real accessors. Best-effort — a failure is retried on the
// next boot (the marker isn't set until the create succeeds).
async function maybeProvisionHelpCircle() {
  if (typeof rawCallSkill !== 'function') return;   // agent not up yet → skip; retried next boot
  try {
    const spec = helpCircleSpec(t);
    const r = await provisionHelpCircle({
      isProvisioned: () => onboardingFlags.isHelpCircleProvisioned(),
      listCircleIds: () => circlesCache.map((c) => c.id),
      createHelpCircle: (s) => quickCreateCircle({ callSkill: rawCallSkill, name: s.name, id: s.id }),
      // The help circle's membership is a product constant (`helpCircleRoster`) surfaced at
      // render time, so there's no separate roster op to write here — the accessor is a seam
      // kept for parity with the shared provisioner (and a future real member-add / mobile twin).
      addBotMember: () => {},
      markProvisioned: () => onboardingFlags.markHelpCircleProvisioned(),
      spec,
      // The circle's name (spec.name) is now its own title ('Uitleg'/'Help'); the bot keeps its own
      // name ('Onderling', circle.onboarding.help_name) so the roster/1:1-header still reads 'Onderling'.
      bot: onderlingBotMember(t('circle.onboarding.help_name')),
    });
    if (r.provisioned) {
      try { circlesCache = await loadLauncherCircles(); } catch { /* keep current cache */ }
    }
  } catch (err) {
    console.warn('[circleApp] help-circle provisioning failed', err?.message ?? err);
  }
}

// The onboarding conversation's run-state (shared driver), scoped to the help circle. `onboardingPosted`
// guards against re-stacking the intro on a rerender/reopen within a session; the persisted `onboardingDone`
// flag guards across reloads (the help circle + bot stay as a standing chat regardless).
let onboardingRunState = null;
let onboardingPosted = false;
// The template the ACTIVE run walks — resolved (current language) when the flow starts, so the
// answer handler advances the SAME template the intro was built from.
let onboardingTemplate = null;

// Post the driver's bot bubbles into the help circle's circle stream (each a bot message; a choice bubble
// carries its option buttons). Uses the SAME `_circleRender.botBubble` the circle bot uses.
function postOnboardingBubbles(bubbles) {
  for (const b of (Array.isArray(bubbles) ? bubbles : [])) {
    _circleRender?.botBubble(b.text, b.buttons ? { buttons: b.buttons } : undefined);
  }
}

// Kick off the onboarding conversation the first time the help circle is opened (unless it already ran).
async function maybeStartOnboarding(id) {
  if (id !== HELP_CIRCLE_ID || onboardingPosted) return;
  if (await onboardingFlags.isOnboardingDone()) { onboardingPosted = true; return; }
  onboardingPosted = true;
  onboardingTemplate = resolveOnboardingTemplate();   // resolve language NOW, not at import
  onboardingRunState = startGuidedSetup(onboardingTemplate);
  const turn = onboardingTurn(onboardingTemplate, onboardingRunState);
  postOnboardingBubbles(turn.bubbles);
  onboardingRunState = turn.state;
  if (turn.done) {
    if (turn.handoff) openCreateCircleWizard();
    await onboardingFlags.markOnboardingDone();
  }
}

// A tapped onboarding option: echo the pick as a me-bubble, advance the flow, post the next bubbles, and on
// a handoff open the create-circle wizard (marking onboarding done either way).
async function handleOnboardingAnswer(id, value) {
  if (id !== HELP_CIRCLE_ID || !onboardingRunState) return;
  const r = answerOnboarding(onboardingTemplate, onboardingRunState, value);
  if (r.echo) _circleRender?.userBubble(r.echo);
  onboardingRunState = r.state;
  if (r.handoff) {
    await onboardingFlags.markOnboardingDone();
    openCreateCircleWizard();          // handoff → the rich 5-step create wizard
    return;
  }
  postOnboardingBubbles(r.bubbles);
  if (r.done) await onboardingFlags.markOnboardingDone();
}

// Task #13 Phase 2 — the onboarding "Ja, help me" handoff opens the RICH 5-step create-group wizard
// (identity · governance · rules · offerings · tech → review) instead of the bare one-line prompt
// (quickCreateCircle, kept for the launcher's "+ new circle"). Reuses the SAME dismissable overlay
// adapter the backup/restore/join wizards mount through; on submit success it refreshes the launcher.
function openCreateCircleWizard() {
  if (typeof rawCallSkill !== 'function') { globalThis.alert?.(t('circle.create_unavailable')); return; }
  mountMyDataWizard(renderCreateGroupWizard, {
    windowTitle: t('circle.wizard.create.step_identity'),   // "Make a circle", as the button that opens it
    getMyPeerAddr: () => circleHouseholdAgent?.householdSelfAddr ?? null,
    podConnected: !!circleOwnerWebId,   // no pod session → the circle is made a normal one
    // the persona the founder picked says what it discloses in the new circle
    shareFounderRelease: (cid, personaId) => shareCircleRelease(cid, personaId),
    onDispatched: async (reply) => {
      const gid = reply?.groupId ?? null;
      if (gid) { try { await feedHouseholdRosterForCircle?.(gid); } catch { /* best-effort */ } }
      // the founder's first policy (the wizard wrote it locally) goes on the lane, so a joiner catches it up
      // …awaited and flushed: the create is not done until the statement is written (a page closed right after 'Create'
      // lost it, and a joiner then held the sealed circle as plaintext)
      if (gid) { await circlePolicyLane.state(gid).catch(() => {}); await flushPendingSaves().catch(() => {}); }
      try { circlesCache = await loadLauncherCircles(); registerCirclePresence(); showLauncher(); } catch { /* keep current view */ }
    },
  });
}

// ── Standing help Q&A (task #13, Phase 2) ─────────────────────────────────────────────────────────
// Bound in buildCircleBot to the SAME consent-gated circle LLM route (see there). null until the bot is
// built → treated as "no LLM connected" (the honest set-topics fallback, no consent card offered).
let circleHelpLlm = null;
// The miss awaiting a "ja, doorsturen" tap — the exact query to forward when the user consents.
let helpPendingHelpQuery = null;   // { circleId, query }

// Post the deterministic set-topic chips ("of kies zelf") — each resolves to its kaartje answer with
// NO language model. `honest` frames them as the ONLY answerable topics (the no-assistant fallback).
// After a question (`query`): its five likeliest topics, the rest behind "all topics"; without one, every topic.
function postHelpTopicChips(id, { honest = false, query = null } = {}) {
  const chips = helpTopicChips({ lang: currentLang(), query, allLabel: t('circle.help.all_topics') });
  const text = honest ? t('circle.help.no_llm_topics') : t('circle.help.pick_topic');
  _circleRender?.botBubble(text, { buttons: chips });
}

// Answer a posted help message. HIT → the card + its transparency badge (deterministic, on-device,
// nothing leaves). MISS → offer the consent card when an LLM is connected, else the honest set-topics.
async function answerHelpMessage(id, query) {
  const llmReady = circleHelpLlm ? await circleHelpLlm.ready() : false;
  const route = routeHelpMessage(query, { lang: currentLang(), llmReady });
  if (route.kind === 'hit') {
    // provenance.llmUsed === false lights the styled "· direct beantwoord — geen taalmodel gebruikt" badge.
    _circleRender?.botBubble(route.text, { provenance: route.provenance });
    return;
  }
  if (route.kind === 'consent') {
    helpPendingHelpQuery = { circleId: id, query };
    // #37 — name the route HONESTLY: "vertrouwelijke assistent" only when it truly is confidential.
    const { consentKey } = helpLlmLabelKeys({ confidential: circleHelpLlm ? circleHelpLlm.confidential() : false });
    // The dashed-rust consent card (payload.consent) + the primary/secondary button pair.
    _circleRender?.botBubble(t(consentKey), {
      consent: true,
      buttons: [
        { label: t('circle.help.consent_yes'), action: helpConsentAction('yes'), variant: 'primary' },
        { label: t('circle.help.consent_no'),  action: helpConsentAction('no'),  variant: 'secondary' },
      ],
    });
    return;
  }
  // no LLM → honest: only the fixed topics can be answered without an assistant.
  postHelpTopicChips(id, { honest: true, query });
}

// A tapped help button: a topic chip resolves deterministically; a consent choice forwards to the LLM
// ("ja, doorsturen") or offers the set topics to pick from ("nee, ik kies zelf").
async function handleHelpAction(id, help) {
  // "all topics" after the likeliest few: the whole list
  if (help.kind === 'all') { postHelpTopicChips(id); return; }
  if (help.kind === 'topic') {
    const ans = resolveHelpTopic(help.id, { lang: currentLang() });
    if (ans) _circleRender?.botBubble(ans.text, { provenance: ans.provenance });
    return;
  }
  if (help.kind === 'consent') {
    if (help.value === 'no') { postHelpTopicChips(id, { query: helpPendingHelpQuery?.circleId === id ? helpPendingHelpQuery.query : null }); return; }
    if (help.value === 'yes') {
      const pending = helpPendingHelpQuery && helpPendingHelpQuery.circleId === id ? helpPendingHelpQuery.query : null;
      helpPendingHelpQuery = null;
      if (pending != null) await runHelpLlm(id, pending);
    }
  }
}

// Layer-2 execution — REUSE the consent-gated circle LLM route (circleHelpLlm.answer). Posts the
// model's spoken answer with the LLM-provenance badge; a null/failed answer is surfaced HONESTLY
// (never faked) and the user can still pick a set topic.
async function runHelpLlm(id, query) {
  let reply = null;
  try { reply = circleHelpLlm ? await circleHelpLlm.answer(query) : null; }
  catch { _circleRender?.botBubble(t('circle.help.llm_unavailable')); return; }
  if (reply) {
    // #37 — badge the provenance for the ACTUAL route: plain routes get "· via de assistent", not "vertrouwelijke".
    const { badgeKey } = helpLlmLabelKeys({ confidential: circleHelpLlm ? circleHelpLlm.confidential() : false });
    _circleRender?.botBubble(reply, { provenance: t(badgeKey) }); return;
  }
  _circleRender?.botBubble(t('circle.help.llm_no_answer'));
  postHelpTopicChips(id);
}

let _openOverride = {};   // the open circle's member override (my private per-circle choices), read at open

/** A screen inside a circle goes back to the circle, and its back link names it (circleHead.js). */
function circleBackLabel(id) {
  return circleBack(id).text;
}
/** The circle a page returns to, by its name ("Familie"): for the shared page header, which puts "‹" before it. */
function circleBackPlace(id) {
  return circleBack(id).place;
}
function circleBack(id) {
  return backToCircle(circlesCache.find((c) => c.id === id) || removedCirclesCache.find((c) => c.id === id) || { id });
}

async function showDetail(id) {
  await refreshRelayKnown();   // the composer says when a message would wait (no connection point)
  hideTabBar();
  setActiveCircle(id);
  _banner?.recheck();   // a banner for this circle has said its piece (shared driver)
  // OBJ-2 S1c-shell — (re)feed the household sync roster with THIS circle's members
  // so items added here fan out to them. Member-only + deduped; safe to call often.
  feedHouseholdRosterForCircle?.(id)?.catch?.(() => {});
  try { sessionStorage.setItem(storageName('activeCircle'), id); } catch { /* ignore */ }
  // 52.25 — this circle's embed policy may differ from the last → re-resolve
  // folio /zoek's embedder (or null it for an 'off' circle). Best-effort.
  try { circleSyncFolioNoteEmbedder?.(); } catch { /* /zoek stays lexical */ }
  // bump the seenAt marker so the next launcher render clears
  // this circle's unread badge (remembered and applied on load when the marks are not loaded yet)…
  circleSeenMarks.open(id).catch(() => {});
  // …and mark what is in it read on every device of the person
  readMarks.markCircleFrom({ events: eventLog.query({ excludeMuted: true }), circleId: id, myRefs: unreadMyRefs }).catch(() => {});
  const circle = circlesCache.find((c) => c.id === id) || removedCirclesCache.find((c) => c.id === id) || { id };
  // no chat-shell auto-route anymore. Every circle opens the
  // circle view; v2 §1 says chat IS the circle view (CONVERSATION tab).  The
  // CONVERSATION render lands in.
  let detailPolicy = null;
  // read with no record → {} (a plaintext circle, mobile parity); a FAILED read stays null: the posture is not known,
  // and an unknown posture builds no producer and refuses a write (never the plaintext answer)
  try { detailPolicy = (await policyStore.get(id)) ?? {}; }
  catch { /* read failure → not known */ }
  try { _openOverride = (await overrideStore.get(id)) ?? {}; } catch { _openOverride = {}; }
  showCircle(id, circle, detailPolicy);
}

// circle content view. Replaces the action-grid
// CircleDetail as the per-circle landing surface.  Admin actions
// (Settings, Mine, ViewAs, …) move into the header `⋯` overflow menu,
// gated on the Functies axis (same gates the old detail used).
//
// CONVERSATION as chat-style: drop the filter-chip row, render
// rows as chat bubbles, wire an inline composer that publishes a
// chat-message event scoped to this circle.  Inbound peer broadcast
// slash-command parsing land in.
/** The open circle's Tasks tab follows its change feed through ONE follower (`followCircleChanges`' owner). */
const TASKS_TAB_FOLLOWER = {};
/** The open circle follows its policy through ONE listener: opening a circle stops the previous one. */
let _stopFollowingOpenPolicy = null;
/** The circle opened again because its policy moved while open, and the tab it was on. */
let _reopenOnTab = null;
function showCircle(id, circle, policy) {
  shownCircleId = id ?? null;
  // S6.C deep — scope the bot catalogue (tools + slash-suggest) to the apps THIS
  // circle composes (policy.apps); null = all. Re-scopes on every circle-open.
  circleActiveApps = Array.isArray(policy?.apps) ? policy.apps : null;
  try { circleRescopeCatalogue?.(); } catch { /* catalogue stays at the previous scope */ }
  // D / Surface 2 — `more` is the host's callback bag keyed by manifest action
  // id (NOT a roster: `renderCircleView` projects the roster + gates from
  // `manifest.actions`).  The feature gate now lives ONCE in the manifest
  // (`requires`), evaluated by the shared `circleActions` selector against this
  // `policy` — so viewAs/files/rules are wired UNCONDITIONALLY here (no local
  // `isFeatureEnabled` pre-filter); the projection hides them when off.
  const more = {
    invite:   () => showCircleInvite(id),
    settings: () => showSettings(id),
    lists:    () => openListsPanel(id),   // the composable lists/container UI
    contacts: () => openCircleScreenPanel('contacts'),   // the filterable list-screen (GUI entry point)
    viewAs:   () => showViewAs(id),
    advisor:  () => showAdvisor(id),
    skills:   () => showSkills(id),
    files:    () => showFolio(id),
    rules:    () => showRules(id),
    // α.1d — recipe editor (screen-mode page composition).  Available
    // to everyone for V0; admin-gating + multi-admin consensus are
    // follow-up slices.
    recipes:  () => showRecipeEditor(id),
    // group admin (member roster + remove + announcements). The ops are
    // admin-gated server-side; shown to everyone for V0 (a non-admin's action is
    // refused with a notice). Role-gating the menu entry is a follow-up.
    admin:    () => showAdmin(id),
    // Wave C §5 — the governance surface (open decisions + votes + who-decides settings).
    governance: () => showGovernance(id),
  };
  circleWiredMoreIds = Object.keys(more);   // the walk seam reads what was wired, never a copy of it

  // The ATTACH menu, narrowed to what this circle can actually dispatch. It used to be
  // `renderAttachments(basisManifest)` computed once at module load and offered whole — the manifest's
  // structural answer ("this op has an attach surface") with none of the circle's contextual one ("and
  // it is composed here"). Tapping an entry the catalogue could not resolve threw inside
  // `resolveDispatch`, and the person was told "Ik kon daar geen actie van maken": the app saying it
  // did not understand them, when the truth was that the entry should never have been offered.
  //
  // Resolved asynchronously, so the menu is briefly empty rather than briefly wrong.
  circleAttachMenu = [];
  circleAvailabilityNow = null;
  // The menu as it stands NOW: rebuilt when the availability lands and again when the sealed-media path resolves —
  // built once, before media resolved, it left the file entry out of the "+" for good while the composer had the
  // media pipeline all along (no photo could be attached in a circle).
  const circleAttachEntriesNow = () => attachEntriesFor({
    manifestsByOrigin: circleManifestsByOrigin ?? {},
    availability: circleAvailabilityNow,
    mediaWired: !!circleMedia,
  });
  (async () => {
    try {
      // the viewer's role is not known yet (the roster is asked below): an admin-only act waits out of the "+"
      const av = await circleOpAvailability(id, { isAdmin: null });
      circleAvailabilityNow = av;
      // An entry declaring `via: 'media'` is exempt, and that is the same rule read correctly rather
      // than a special case: it never reaches `resolveDispatch` at all, so the catalogue has no say
      // over whether it works. Gating it on the catalogue would hide a working affordance to guard
      // against a failure it cannot have. The manifest declares this; the id is not hardcoded here.
      // Every composed app's entries, not only basis's — a circle that composes tasks offers "+ → Task"
      // by DECLARATION, and the filter (composition · feature · capability · is the path even wired) is
      // the one shared answer both shells and the journey read.
      circleAttachMenu = circleAttachEntriesNow();
      // a BOOKMARK opened from the "+" sheet: this circle, that op's form — the same path a tap on the entry takes here
      if (_pendingPinOpen?.circleId === id) {
        const want = _pendingPinOpen; _pendingPinOpen = null;
        const entry = circleAttachMenu.find((e) => attachEntryPinnable(e) && e.appOrigin === want.appOrigin && e.opId === want.opId);
        if (entry) Promise.resolve().then(() => attachCommandDispatch(entry)).catch(() => {});
      }
    } catch { circleAttachMenu = []; }
    try { rerender(); } catch { /* the circle may have closed */ }
    // …and once the roster says who I am here, the "+" again: an admin gets the admin's acts, a member is sure not to
    try {
      const role = await ensureMyRole();
      if (getActiveCircle() !== id || role === null) return;
      circleAvailabilityNow = await circleOpAvailability(id, { isAdmin: adminStateOf(role) });
      circleAttachMenu = circleAttachEntriesNow();
      rerender();
    } catch { /* the "+" stays as it was */ }
  })();
  // per-circle bottom tabs derived from policy.features.
  const tabs = buildCircleTabs(policy, t);
  // opened again because its policy moved while it was open: back on the tab the person was on, while it is still there
  const reopenTab = _reopenOnTab?.circleId === id ? _reopenOnTab.tab : null;
  _reopenOnTab = null;
  let activeTab = reopenTab && tabViewOn(tabs, reopenTab) ? reopenTab : DEFAULT_CIRCLE_TAB;
  // Chat ↔ Screen pill state, persisted per circle. §4 — the
  // admin's policy.view sets the landing surface until the user overrides.
  let viewMode = readViewMode(id, policy);
  // α.1c — materialized screen blocks (recipe book → blocks).  Null
  // until the async load below resolves.
  let screenBlocks = null;
  let seq = 0;

  // S1 #1 — noticeboard (noticeboard tab). Lazy-loaded when the tab opens. Backed by
  // pinboard's `listOpen`/`postRequest`, but SCOPED to THIS circle: `pinboardCall` injects
  // the circle id as the pinboard scope key on writes and filters list reads to the
  // circle (S4 per-circle restructure — one shared agent, per-circle scope key).
  // scope pinboard ops to this circle AND, for a sealed (p2/p3) circle, transparently
  // seal post bodies at rest / open them on read via the per-circle content strategy.
  // Sealed media (2026-07-11): thread THIS circle's media gateway into the wrapper so a
  // noticeboard image attachment seals + rides the SAME `{type:'media'}` blob pointer as
  // basis's own circle chat images (createCircleMediaComposition → the dev bucket for
  // now). One circle's gateway per wrapper ⇒ per-circle by construction (no cross-seal).
  const getPinboardMedia = async () => {
    const comp = await getCircleMediaComposition(id, policy);
    return (comp && comp.mediaGateway)
      ? { mediaGateway: comp.mediaGateway, localActor: LOCAL_ACTOR, t }
      : null;
  };
  const pinboardCall = scopePinboardCallSkill(
    rawCallSkill, id, (p) => getCircleSealStrategy(id, p ?? policy), getPinboardMedia,
    // the policy as it is at each write (a joined circle's policy lands after the view was built)
    { sealed: (p) => sealedAnswer(p ?? policy), policyNow: () => policyStore.get(id) },
  );
  // Stand up this circle's pod producer (sealing identity + control agent for a sealed
  // posture), then seed its group-key roster with members who joined before it was live.
  // Best-effort + fire-and-forget; never blocks the circle.
  ensureCirclePodSeeded(id, policy)
    .catch(() => { /* best-effort; plain shared path on failure */ });
  // media — resolve this circle's sealed-media composition (async: the seal strategy
  // rides the pod producer). Until it resolves — and for a p0/p1 circle FOREVER (null) —
  // the composer shows no attach affordance: sealed-only, no unsealed upload fallback.
  let circleMedia = null;
  getCircleMediaComposition(id, policy).then((m) => {
    if (!m) return;   // no seal strategy → affordance stays hidden
    circleMedia = m;
    if (circleAvailabilityNow) circleAttachMenu = circleAttachEntriesNow();   // the file entry joins the "+"
    if (getActiveCircle() === id) rerender();
  });

  // media — the attach path: picked file → createMediaEmbed (encode → SEALED upload →
  // canonical media item → {type:'media', ref} pointer) → the embed rides the outgoing
  // circle message payload EXACTLY as the handler emits it; the bubble renders the
  // media-card chip via the shared domAdapter branch. The fan-out carries the pointer +
  // snapshot too (media fan-out slice): kring-host projects the embed through its
  // WIRE whitelist (`mediaForCircleWire` — sender-local fields like `stored` stripped),
  // so PEERS render the same chip — the inline thumb is sealed with the circle key the
  // receiving shell's gateway already composes an opener for.
  async function circleAttachMedia(file) {
    // the tap never does nothing: a circle with no sealed media yet says so (the phone says the same)
    if (!circleMedia) { _circleRender?.botBubble(t('media.no_gateway')); return; }
    // the one shared step both shells run for the "+ → File" entry: seal it, then the line that says it
    const r = await circleFileMessage({
      file, mediaGateway: circleMedia.mediaGateway, encodeImage: encodeImageFile,
      localActor: LOCAL_ACTOR, t,
    });
    if (!r.ok) {
      if (!r.cancelled) _circleRender?.botBubble(r.error);
      return;
    }
    const { embed, text } = r;
    // Local append keeps the FULL embed (incl. `stored`); the fan-out's wire copy is
    // whitelist-projected inside broadcastCircleFanOut.
    const { msgId, ts } = appendCircleLine({ eventLog, circleId: id, text, card: embed });
    rerender();
    broadcastFanOut({ msgId, text, ts, card: embed });
  }
  let noticeboardPosts = [];
  let noticeboardIntent = 'ask';
  let noticeboardBusy = false;
  let noticeboardQuietOffer = null;   // {driverKey, label, word} after a few "not for me" on one label, until answered
  let noticeboardDraft = '';   // what the person typed, kept until the post lands (sendKeepingWords)
  let noticeboardLabelsOn = [];   // the label chips the person tapped on, kept with the words
  // Taken (tasks) tab — the circle's tasks, projected to stream rows via the shared
  // `buildTaskRows`. Loaded from the composed tasks agent's `listOpen` (scoped to THIS
  // circle by the explicit `circleId` arg the tasks resolver reads). Refreshed on open,
  // on tab-switch, after each task op, and after a `/addtask` turn — so a task created
  // any way (button / `/addtask` / bot) appears here.
  let circleTasks = [];
  // G16 — the MEMBERS tab's trail-roster (canonical Member via normalizeCircleMembers).
  // null = not loaded yet → the tab shows its loading state; [] = loaded empty.
  let circleRoster = null;
  const sendersAskedAbout = new Set();   // senders the roster could not place: read once more for each (sendersToPlace)
  let circleUnreachable = new Set();   // members this device has no address for past the re-tell window (their row says so)
  let circleMutedActors = new Set();   // the person-mute view filter's resolved actor refs (see loadRoster)
  let noticeboardPendingAttachment = null;   // { encoded, thumbnail, name } before posting
  let myWebid = null;   // fetched once, best-effort (whoAmI is a pinboard skill, not chat-manifested)
  let myCircleRole = null;   // my role in THIS circle ('admin' | …), for mandate owner-visibility
  // 1:1-bot chat gate — THIS circle's raw roster rows (each carrying `relation`/`webid`),
  // captured best-effort on open by ensureMyRole (same listGroupMembers call). Fed to the
  // shared `oneToOneBotLabel` gate at render time to decide the assistant-header strip.
  // null until resolved → the gate returns null → NO strip (fail-closed).
  let circleMembers = null;

  async function ensureMyWebid() {
    if (myWebid !== null) return myWebid;
    try { const r = await rawCallSkill('pinboard', 'whoAmI', {}); myWebid = r?.webid ?? r?.webId ?? ''; }
    catch { myWebid = ''; }
    return myWebid;
  }

  // Best-effort: my role in this circle (drives the mandate action's admin-visibility,
  // alongside the creator/own-row path). A failure just leaves it null (creator path
  // still works; the handler gate is the real boundary).
  async function ensureMyRole() {
    if (myCircleRole !== null) return myCircleRole;
    await ensureMyWebid();
    // Task #13 — the help circle's membership is a product constant: you + the Onderling-bot
    // (relation:'agent'). Source its roster from the shared `helpCircleRoster` so the 1:1-bot
    // gate (`oneToOneBotLabel`) lights the assistant-header strip — no listGroupMembers round-trip.
    if (id === HELP_CIRCLE_ID) {
      circleMembers = helpCircleRoster({ selfWebid: myWebid || null, botName: t('circle.onboarding.help_name') });
      myCircleRole = 'admin';
      if (getActiveCircle() === id) rerender();
      return myCircleRole;
    }
    try {
      const res = await rawCallSkill('pinboard', 'listGroupMembers', { groupId: id });
      const members = Array.isArray(res?.members) ? res.members : [];
      circleMembers = members;   // 1:1-bot gate reads the raw rows (relation/webid) at render time
      const me = members.find((m) => (m?.webid ?? m?.id) === myWebid);
      myCircleRole = me?.role ?? '';
    } catch { myCircleRole = null; }   // no answer is not 'not an admin': unknown
    if (getActiveCircle() === id) rerender();
    return myCircleRole;
  }
  const shortWebid = (w) => (typeof w === 'string' && w ? (w.split(/[/#]/).filter(Boolean).pop() || w).slice(0, 18) : '');

  // S6.4 — point the global attachment-fetched hook at THIS circle's reloader.
  noticeboardRefreshHook = loadNoticeboard;

  async function loadNoticeboard() {
    try {
      await ensureMyWebid();
      const res = await pinboardCall('pinboard', 'listOpenRequests', {});
      // listOpen (no intent) also returns system items (rules / membership) — keep only
      // real asks/offers so the noticeboard isn't full of bookkeeping (and other circles').
      const items = (Array.isArray(res?.items) ? res.items : []).filter(isNoticeboardPost);
      // who "me" is HERE: the circle's self (a persona's circle is the persona's)
      const meHere = mySelfIn(id) ?? myWebid ?? null;
      const skippedMatches = await askMatchSkips.list();
      noticeboardPosts = items.map((it) => ({
        id:           it.id,
        text:         it.text ?? it.label ?? '',
        // The INTENT, not the item type: a canonical post's `type` is 'post', which is not a badge —
        // both shells printed the raw key `circle.noticeboard.intent.post` for every such row (walked
        // 2026-09-02). The intent field wins; a type is honoured only when it IS one of the intents.
        // The BADGE names an intent; a stored post carries a canonical {type, kind}. One shared
        // translator does the conversion (web ≡ mobile) — reading `kind` straight into the badge is
        // what printed `CIRCLE.NOTICEBOARD.INTENT.BORROW` on both shells.
        type:         noticeboardIntentOf(it),
        postType:     it.postType ?? it.type ?? null,   // the stored type: what the matcher reads (postSide)
        addedBy:      it.addedBy,
        // The roster label, through the same reveal ladder the conversation and the screen-mode
        // noticeboard block use — this tab showed a shortened raw address at every post while the
        // block beside it had been stamping the handle all along. A poster the roster cannot place
        // still falls back to the short form: a stranger is a stranger, not an error.
        addedByLabel: memberLabelFor(it.addedBy, {
          members:  circleRoster ?? [],
          viewerId: myWebid ?? null,
          policy:   policy?.revealPolicy ?? 'pairwise',
        }) ?? shortWebid(it.addedBy),
        mine:         !!(meHere && it.addedBy === meHere),
        // the people who answered my request, each an Accept (the shared projection — web ≡ mobile)
        responders:   responderChoices(it, { viewerId: meHere, members: circleRoster ?? [], policy: policy?.revealPolicy ?? 'pairwise' }),
        // who here offers what I asked — on my own open ask only, from what they released (the shared projection)
        matches:      askMatchChoices(it, { viewerId: meHere, members: circleRoster ?? [], policy: policy?.revealPolicy ?? 'pairwise', skipped: skippedMatches }),
        // carry inline-image metadata (thumbnail travels; full bytes on demand).
        attachments:  Array.isArray(it.attachments) ? it.attachments
                      : (Array.isArray(it.source?.attachments) ? it.source.attachments : []),
        // embeds[] — the canonical cross-object references (a post → a task /
        // event / other post). Top-level OR pinboard-legacy source.embeds.
        embeds:       Array.isArray(it.embeds) ? it.embeds
                      : (Array.isArray(it.source?.embeds) ? it.source.embeds : []),
        // Drivers #5 — carry the matching signal (explicit signature or the author's tags) so the
        // render-time driver match can flag posts that resonate with MY private drivers.
        driverSignature: it.driverSignature ?? it.source?.driverSignature ?? null,
        skillTags:       Array.isArray(it.source?.skillTags) ? it.source.skillTags : (Array.isArray(it.skillTags) ? it.skillTags : []),
        requiredSkills:  Array.isArray(it.requiredSkills) ? it.requiredSkills : [],
      }));
      // Drivers #5 (b) — flag posts that resonate with my drivers (on-device). The existing "respond"
      // action on a flagged post IS the anonymous reach-out (respondToItem → @handle DM). Best-effort.
      try {
        // which posts fit something of the self this device is in this circle, and why (`boardResonance`): its drivers,
        // its "use for matching" choice here, my "not for me" list, and my own model where the judge's rules let it
        noticeboardPosts = await boardResonance({
          posts: noticeboardPosts, callSkill: rawCallSkill, personaId: profileIdOfCircle(id), circleId: id, t,
          getDeclines: () => matchDeclines.read(),
          ownModel: ownModelIn(globalThis.localStorage),
          circlePolicyOf: (cid) => policyStore.get(cid),
        });
      } catch { /* resonance is a nicety; never block the board */ }
    } catch { noticeboardPosts = []; }
    rerender();
    // embeds[] — progressively resolve each embed ref to its live title, then
    // re-render to upgrade the "See also" chips (ref → real title). Best-effort.
    enrichNoticeboardEmbeds();
  }

  // Taken (tasks) tab — load THIS circle's tasks from the composed tasks agent, projected
  // to stream rows via the shared `buildTaskRows` (so the Taken tab's chips + the owner-only
  // entrust action come from the SAME actionsForStreamRow the chat stream uses). The explicit
  // `circleId` scopes the read (basis is multi-pod; the tasks resolver reads `circleId`).
  async function loadTasks() {
    try {
      const res = await rawCallSkill('tasks', 'listOpen', { circleId: id });
      const items = Array.isArray(res?.items) ? res.items : (Array.isArray(res) ? res : []);
      circleTasks = buildTaskRows(items, { circleId: id });
    } catch { circleTasks = []; }
    if (getActiveCircle() === id) rerender();
  }

  // G16 — load THIS circle's trail-roster for the MEMBERS tab. Same op + normaliser
  // the "View as…" screen (showViewAs) uses → one canonical Member, no second shape.
  async function loadRoster() {
    await ensureMyWebid();
    // The RAW rows as well as the normalised ones: the normaliser is the member-list projection and
    // drops the acknowledgement flag, and this is the one reader that needs it.
    let rawRoster = [];
    try {
      const res = await rawCallSkill('pinboard', 'listGroupMembers', { groupId: id });
      rawRoster = Array.isArray(res?.members) ? res.members : [];
      circleRoster = normalizeCircleMembers(res);
    } catch { circleRoster = []; }
    try { circleUnreachable = new Set((await circleHouseholdAgent?.unreachableMembersOf?.(id)) ?? []); } catch { circleUnreachable = new Set(); }
    tellCaretakerIfTheCircleBecameTheirs(rawRoster);
    tellIfIWasRemoved(rawRoster);   // …and the other direction: a circle that is no longer yours
    // The person-mute set, resolved to actor refs against this roster — the chat projection hides these
    // (the sitting's rule: muted messages LAND, the view filters; unmute restores). Loaded with the
    // roster because the key→ref resolution needs it; refreshed by the mute/unmute actions.
    try {
      // ONE block set, read from the act that made it. There used to be two — the secure agent's
      // (`basis:mute`, which refuses a person's envelopes) and pinboard's (a local view filter) — so
      // "blocked" meant two different things depending on which button you had pressed, and neither
      // did what a person means by it. One act now does both halves: the transport refuses them and
      // the view hides them, off the same list.
      const mk = (await rawCallSkill('basis', 'muted', {}))?.peers ?? [];
      circleMutedActors = mutedActorSet(mk, circleRoster);
    } catch { /* keep the previous set — hiding is best-effort, never a crash */ }
    if (getActiveCircle() === id) {
      rerender();
      // Sender labels (batch 4) — the screen's noticeboard block stamps from this roster at
      // materialize time, so blocks built BEFORE the roster landed must be rebuilt once it has.
      loadScreen().catch(() => {});
    }
  }

  // When the last admin walks out, the roster fold appoints a successor. That is DERIVED — every
  // device reaches it alone and offline, with nobody to ask — and so it happened in total silence.
  // This is the line that breaks it, in the circle, at the moment they open it.
  //
  // WHO is told, and whether they have already signed for it, is the shared decision's call
  // (`caretakerNotice`); the shell only paints. The one thing the shell owns is the memory of what
  // it has already said, which here is "once per open" — `loadRoster` also runs on the members tab,
  // after a mute and after a rules-accept, and three identical bubbles in one sitting reads as a
  // bug. It is deliberately NOT a cooldown: until they sign, a later open says it again.
  let caretakerNoticeSaid = false;
  function tellCaretakerIfTheCircleBecameTheirs(rawRoster) {
    if (caretakerNoticeSaid) return;
    // in a persona's circle the caretaker is the persona — the self this device is there
    const notice = caretakerNotice({ members: rawRoster, myRef: mySelfIn(id) ?? myWebid ?? '' });
    if (!notice) return;
    caretakerNoticeSaid = true;
    // `scope: 'self'` — the line is addressed to ONE person; fanning it would announce the handover
    // to the whole circle, which is the member list's job and in its own words.
    _circleRender?.botBubble(t(notice.key), {
      scope: 'self',
      buttons: [{ id: 'caretaker:acknowledge', action: 'caretaker:acknowledge', label: t('circle.caretaker.acknowledge') }],
    });
  }

  // ── "you are no longer in this circle" ──────────────────────────────────────────────────────────
  // Same shape as the caretaker notice next door and for the same reason (never change anything
  // silently), but the failure it closes was worse: an evicted member's circle looked EXACTLY as it
  // had a second before — same roster, same composer, same menu — and they went on typing into it.
  //
  // The statements are read, not skipped, because the roster alone cannot tell a removal from a
  // departure: both look like absence. `readVerifiedBodies` is the same verified membership lane the
  // fold consumes, so this asks the question where the answer actually is. Without the rail (a
  // composition with no device log) the decision module degrades to saying something true but
  // causeless, which is still better than silence — but on this shell we have it, so we use it.
  //
  // NOTHING is taken away here (decided 2026-08-28): their history stays theirs and the circle stays
  // readable. A read-restriction would be a costume — the data is already on their disk and a client
  // that does not hide it is trivial — while the gate that actually binds already held: the key
  // rotated. Honesty is the deliverable, not restriction.
  // Removal is no longer SAID here at all: the evict statement on the log is the notice, and `chatRows`
  // renders it for the person it concerns (membershipNotices.js). The roster reload below still repaints.
  async function tellIfIWasRemoved() { /* projection — nothing to write */ }

  // The act on that notice. Signing is what makes "acknowledged" mean the person SAW it, so it can
  // only ever be a tap — never something the render did on their behalf. The op derives the
  // appointment from this device's own fold (there is no seed to pass); the reload afterwards is
  // what makes the member list say the appointment is acknowledged.
  async function acknowledgeCaretakerNotice() {
    try { await rawCallSkill('pinboard', 'acknowledgeCaretaker', { groupId: id }); }
    catch { /* the reload reflects the real state; an unsigned notice returns on a later open */ }
    await loadRoster();
  }

  // Add a task from the Taken tab. Routes through the SAME dispatch waist every op uses
  // (circleDispatchReady → scope-inject the active circle onto the create), then refreshes
  // the list. A `/addtask` typed in the composer reaches the tasks agent by its own path;
  // both end up in the same list via loadTasks().
  // The tab's button opens the SAME form "+ → Task" opens (`attachEntryForType`): one way to make a task here, not a
  // `prompt()` of its own. Absent entry → the button is not painted (see `onAddTask` below).
  async function addTaskFromTab() {
    const entry = attachEntryForType(circleAttachMenu, 'task');
    if (!entry) return;
    await attachCommandDispatch(entry);
    await loadTasks();
  }

  async function enrichNoticeboardEmbeds() {
    const circleId = getActiveCircle();
    let changed = false;
    await Promise.all(noticeboardPosts.map(async (p) => {
      if (!Array.isArray(p.embeds) || !p.embeds.length) return;
      const enriched = await enrichEmbedsWithTitles({ callSkill: rawCallSkill, embeds: p.embeds, circleId, fetchImpl: circleAuthedFetch || undefined });
      if (enriched.some((e) => e && e.title)) { p.embeds = enriched; changed = true; }
    }));
    if (changed) rerender();
  }

  // encode a picked image into the inbound-attachment shape + hold it pending.
  async function noticeboardAttach(file) {
    try {
      // encoded for the circle's file cap: every member gets a copy (the fan bucket refuses more)
      const encoded = await encodeImageFile(file, { maxBytes: FAN_FILE_MAX_BYTES });
      if (!encoded) return;
      noticeboardPendingAttachment = { encoded, thumbnail: encoded.thumbnail, name: file?.name || '' };
    } catch (err) {
      // a type outside the one list names what is allowed (attachRefusal, the decision both shells call)
      const refusal = attachRefusal(err);
      globalThis.alert?.(t(refusal.key, refusal.vars));
      noticeboardPendingAttachment = null;
    }
    rerender();
  }

  async function noticeboardPost({ intent, text, dueAt, requiredSkills, categoryId }) {
    noticeboardDraft = text;
    noticeboardBusy = true; rerender();
    const pending = noticeboardPendingAttachment;
    const { landed, failureKey } = await sendKeepingWords(() => pinboardCall('pinboard', 'postRequest', {
      intent, text,
      ...(dueAt ? { dueAt } : {}),
      // the labels the person tapped on and their category (the composer's chips, `postLabelArgs`)
      ...(Array.isArray(requiredSkills) && requiredSkills.length ? { requiredSkills } : {}),
      ...(categoryId ? { categoryId } : {}),
      ...(pending ? { attachments: [pending.encoded] } : {}),
    }));
    // consumed when it landed; on a refusal the words and the image stay so the person can post again
    if (landed) { noticeboardDraft = ''; noticeboardLabelsOn = []; noticeboardPendingAttachment = null; }
    else globalThis.alert?.(t(failureKey));
    noticeboardBusy = false;
    await loadNoticeboard();
  }

  // (J4) — a projected attach-menu entry (NOT the file entry) dispatches its op
  // exactly like the matching slash command: {opId} → dispatchReady, which elicits any
  // required params through the SAME form machinery (beginFormFollowUp → buildFormSpec)
  // a typed command uses (e.g. /embed-time → title · when). The FILE entry never
  // reaches here — it routes through the media pipeline (onAttach/onAttachMedia).
  /**
   * A + menu tap. The entry compiles to `{opId, args}` and goes through the WAIST, like every other
   * door — it used to go to the circle bot's dispatch, which resolves against the circle catalogue and
   * therefore could not find a device op at all ("I couldn't turn that into an action", which is the
   * app blaming a person for its own routing). An op that declares required params opens its form
   * first; the form dispatches through the same call.
   */
  async function attachCommandDispatch(entry) {
    if (!entry || !entry.opId) return;
    const required = (Array.isArray(entry.params) ? entry.params : []).filter((p) => p?.required);
    if (required.length > 0) { openAttachEntryForm(entry); return; }
    await runComposerOp(entry.opId, attachEntryArgs(entry), entry.appOrigin);
  }

  /** The op's own form, in the docked page panel — the same one the Advanced drawer opens. */
  function openAttachEntryForm(entry) {
    const origin = entry.appOrigin ?? 'basis';
    const declared = (circleManifestsByOrigin?.[origin]?.operations ?? basisManifest.operations)
      .find((o) => o.id === entry.opId) ?? null;
    // the entry's form (its declared fields, its label as title), not the op's raw params: shared with the phone
    const op = attachFormOp(entry, declared, t);
    openPagePanel({
      container: ensurePagePanel(), doc: document, op, appOrigin: origin,
      // The form dispatches; this is where its reply becomes a card or a note, exactly as a no-arg tap does.
      callSkill: async (app, opId, args) => runComposerOp(opId, attachEntryArgs(entry, args), app),   // a preset's fixed args ride along
      onClose: () => {}, onDispatched: () => {}, t,
      // a field that names a thing already here (the list an entry goes on) is chosen from THIS circle's, not typed
      pickerFetcher: makePickerFetcher((app, op, a = {}) => rawCallSkill(app, op, { ...a, circleId: id }), origin, t),
    });
  }

  /** Run a device op for this conversation and put whatever it answered where it belongs. */
  _runComposerOpForCircle = (opId, args, appOrigin) => runComposerOp(opId, args, appOrigin);
  async function runComposerOp(opId, args, appOrigin = 'basis') {
    const declared = (circleManifestsByOrigin?.[appOrigin]?.operations ?? (appOrigin === 'basis' ? basisManifest.operations : []))
      .find((o) => o.id === opId) ?? null;
    let reply = null;
    // an op that writes into the circle (the + menu's Appointment) is made in the circle it was opened in
    try { reply = await rawCallSkill(appOrigin, opId, composerArgs(declared, args, id)); }
    catch (err) { reply = { ok: false, error: String(err?.message ?? err) }; }
    // A CREATOR answers `{ok, itemId}` — making the thing is its job, and the conversation is not its
    // business. If it declares how its card is read, read it, so the thing appears where it was made.
    const card = await cardForCreatedItem({
      reply, op: declared, appOrigin, callSkill: rawCallSkill, localActor: LOCAL_ACTOR,
    });
    showComposerReply(card ?? reply);
    return reply;
  }

  /**
   * The ONE place a device op's reply lands in the conversation (`composerReplyToStream` decides
   * which of the two it is): a CARD is a message the circle sees — appended and fanned out, the same
   * path a photo takes — and a NOTE is local, for the person who asked.
   */
  function showComposerReply(reply) {
    const out = composerReplyToStream(reply, { t });
    if (!out) return;
    // A note is the bot's local answer to the person who asked — `botBubble` defaults it to scope
    // 'self', which is exactly right: `/whoami` carries a session id and nobody else's business.
    if (out.kind === 'note') { _circleRender?.botBubble(out.text); return; }
    // The card's own row actions — claim the task, RSVP the event, share it on. A card without them is
    // a picture of a thing; with them it is the thing, which is the whole reason a card beats a line of
    // text. The buttons are the manifest's answer (`computeEmbedButtons`), not this shell's.
    let buttons;
    try { buttons = computeEmbedButtons({ manifestsByOrigin: circleManifestsByOrigin ?? {}, embed: out.card }); }
    catch { buttons = undefined; }
    const { msgId, ts } = appendCircleLine({ eventLog, circleId: id, text: out.text, card: out.card,
      buttons: buttons?.length ? buttons : undefined });
    rerender();
    broadcastFanOut({ msgId, text: out.text, ts, card: out.card });
  }

  // Sealed media (2026-07-11): open the full-size image by unsealing the blob through THIS
  // circle's media gateway (`openFullImage` → `openBlob`, gated + decrypted client-side) —
  // the SAME read path basis's own circle images use. Not held here: the sealed thumbnail shows,
  // marked waiting, the poster is asked, and the picture replaces it when it comes
  // (`viewCircleFile`, the one decision web and phone call).
  async function noticeboardViewAttachment({ post, att }) {
    let paint = null;
    await viewCircleFile({ media: circleMedia, att, post, circleId: id, callSkill: pinboardCall,
      show: (uri, st) => { if (paint) paint(uri, st); else paint = showImageModal(uri, st); } });
  }

  async function noticeboardAction({ action, post, responder = null, match = null, word = null, accept = false }) {
    // Opened AFTER the board reload below — the reload repaints the circle view, and a thread opened
    // before it was painted over the instant it appeared (browser story 4 found it).
    let openThreadWith = null;
    try {
      if (action === 'respond') {
        const body = (globalThis.prompt?.(t('circle.noticeboard.respond_prompt')) || '').trim();
        if (!body) return;
        // The reply starts a 1:1 conversation with the poster: it is persisted into their contact
        // thread and that thread opens, so the answer that comes back has a place to land.
        const r = await replyToPost({
          callSkill: pinboardCall, contactChannel: circleContactChannel, itemId: post.id, body,
          notePeer: (addr) => circlePeerGraph?.upsert?.({ pubKey: addr, lastSeen: Date.now() }),
          identityOf: (addr) => _peerAgent?.identityOfAddress?.(addr) ?? addr, persona: profileIdOfCircle(id),
        });
        toldTap(r);
        if (r.ok && r.contactId) openThreadWith = r.contactId;
      } else if (action === 'cancel') {
        const done = await pinboardCall('pinboard', 'cancelRequest', { requestId: post.id }, { door: 'tap' });
        toldTap(done);
        // its files go from this device only (forgetPostFiles, decisions 2026-12-23)
        await forgetPostFiles({ media: circleMedia, post, result: done });
      } else if (action === 'report') {
        // §8 unification — a post report is now a governance report event (propagates +
        // shows in the governance Reports section + act→remove), not the older reportPost item.
        if (!(await reportMayReach(id, 'post', post.id, post.addedBy ?? null))) return;
        const reason = (globalThis.prompt?.(t('circle.governance.report_reason_prompt')) ?? '') || '';
        await fileCircleReport(id, 'post', post.id, (post.text || '').slice(0, 48), reason, post.addedBy ?? null);
      } else if (action === 'markReturned') {
        toldTap(await pinboardCall('pinboard', 'markReturned', { requestId: post.id }, { door: 'tap' }));
      } else if (action === 'askMatch' && match) {
        // the contact thread with the person who offers it: after a question was sent, or where none can be
        const choice = (post.matches ?? []).find((m) => m.webid === match);
        const threadId = askMatchThreadId(choice, { persona: profileIdOfCircle(id), identityOf: (addr) => _peerAgent?.identityOfAddress?.(addr) ?? addr });
        if (threadId) {
          if (!contactThreads.has(threadId)) contactThreads.set(threadId, { name: choice.label, peerAddr: choice.address, messages: [] });
          await showContactThread(threadId);
        }
        return;
      } else if (action === 'skipMatch' && match) {
        await askMatchSkips.add(post.id, match);
      } else if (action === 'notForMe') {
        // this post only, or (with a word) no more matches on that label; after a few it offers the quiet setting
        const modeOf = await matchModesOf({ callSkill: rawCallSkill, personaId: profileIdOfCircle(id), circleId: id });
        noticeboardQuietOffer = (await sayNotForMe({ declines: matchDeclines, post, word, modeOf })).offerQuiet;
      } else if (action === 'quietOffer') {
        const offer = noticeboardQuietOffer;
        noticeboardQuietOffer = null;
        if (accept && offer) await setMatchMode({ callSkill: rawCallSkill, personaId: profileIdOfCircle(id), circleId: id, key: offer.driverKey, mode: 'quiet' });
      } else if (action === 'accept' && responder) {
        toldTap(await pinboardCall('pinboard', 'acceptResponder', { requestId: post.id, responderWebid: responder }, { door: 'tap' }));
      } else if (action === 'mute') {
        // BLOCK this person — both halves, one act: their envelopes are refused at this device's
        // boundary AND their posts stop showing here. Keyed on the WEBID, which is what makes it a
        // block of a PERSON: the transport check resolves an address to its owner's aliases and
        // matches, so a second address of theirs is blocked too, and the view matches the roster row.
        if (post.addedBy) {
          await rawCallSkill('basis', 'mute', { peer: post.addedBy, ...(post.addedByLabel ? { label: post.addedByLabel } : {}) });
          await loadRoster();   // re-resolve the block set → the hide takes effect on the next paint
        }
      } else if (action === 'assign') {
        // S3 #4 — lender assigns a borrower to a lend post.
        const borrowerWebid = (globalThis.prompt?.(t('circle.noticeboard.assign_prompt')) || '').trim();
        if (!borrowerWebid) return;
        toldTap(await pinboardCall('pinboard', 'assignLend', { itemId: post.id, borrowerWebid }, { door: 'tap' }));
      }
    } catch { /* best-effort; the reload reflects the real state */ }
    await loadNoticeboard();
    if (openThreadWith) await showContactThread(openThreadWith);
  }

  // δ.2 — fan-out helper.  Used by both the initial send AND the
  // tap-to-retry path from the 'failed' icon.  Re-uses the SAME
  // msgId on retry so receiver-side dedup suppresses any duplicate
  // delivery (the EventLog already idempotents on id).
  // `media` (optional) — the media-card embed; kring-host whitelists it onto the wire.
  function broadcastFanOut({ msgId, text, ts, card }) {
    // Shared fan-out (Phase 2); onChange = web's rerender. `signStatement` is the chat lane's cutover
    // hook: the already-appended entry is signed in place and the SIGNED statement fans (receivers
    // verify at their rail); without a rail/circle key the legacy plain envelope goes, honestly.
    fanCircleLine({
      rawCallSkill, circleId: id, msgId, text, ts, card, deliveryStateMap, onChange: rerender,
      signStatement: (cid, mid) => _peerAgent?.chatRail?.signEntry?.(cid, mid) ?? null,
    });
  }

  // Whether this circle's view is what shows: the circle stays the active one while a screen of it (Decisions, settings)
  // stands in its place, and a background repaint would draw the conversation over that screen.
  const viewShows = () => getActiveCircle() === id && !!rootEl?.querySelector?.('.circle-view__more');
  // Which decisions are still open here; read again when a decision or the membership moves, repainted when it differs.
  let openDecisionsGov = null;
  const openDecisions = createOpenDecisions({
    governance: () => (openDecisionsGov ??= shellGovernance()), circleId: id,
    onChange: () => { if (viewShows()) rerender(); },
  });

  shownCircleRepaint = () => { if (shownCircleId === id) rerender(); };
  const rerender = () => {
    // the per-circle surface is a CHAT projection: it excludes the log's silent system lane
    // (the silent system lane). The cross-circle Stream tab is the firehose.
    // The conversation shows what this circle chose — its admin setting, else its template's, else the
    // permissive default (`conversationKinds.js`). A filter, never a data change.
    // Decision 3 (2026-07-29) — from the POLICY, which is where a create writes them (web ≡ mobile).
    // The circle record is the fallback; nothing ever wrote these there, which is why every circle used
    // the permissive default regardless of its template.
    const kinds = conversationKindsOf({ policy, circle });
    const rows = withDelivery(
      chatRows({
        events:    eventLog.query({ excludeMuted: true }),
        circles:   circlesCache,
        circleId:  id,
        kinds,
        // Membership + governance notices ("you were removed", "you are now an admin", "X joined", "a
        // decision opened") are RENDERED from the statements on the log by the shared projection; the
        // translator is what lets it phrase them, and `wants` is the person's per-kind setting (decision 4:
        // the circle's default, overridden privately).
        t,
        wants: noticeWants({ policy, override: _openOverride }),
        // The person-mute HIDE filter (mute lands + hides; unmute restores — the sitting's rule).
        excludeActors: circleMutedActors,
        // Sender labels through the reveal ladder (batch 4): the roster is the authority; the
        // projector stamps `senderLabel`/`senderLabelKey`, the renderer only paints. `circleRoster`
        // is null until `loadRoster()` (kicked at open) resolves — rows stay unstamped and the
        // bubbles show no label for that window, never a wire-claimed name.
        members:  circleRoster,
        viewerId: myWebid || null,
        openDecisions: openDecisions.ids(),   // "A decision opened" only while it is open
        policy:   policy?.revealPolicy ?? 'pairwise',
      }),
      deliveryByMessageId,
    );
    // a line from someone this roster cannot place yet (a member this device admitted, a first line ahead of the
    // membership): read the roster once more, which repaints, instead of leaving them "Onbekend lid" until a reopen
    if (Array.isArray(circleRoster)) {
      const unplaced = sendersToPlace(rows, sendersAskedAbout);
      if (unplaced.length) { for (const a of unplaced) sendersAskedAbout.add(a); loadRoster().catch?.(() => {}); }
    }
    renderCircleView(rootEl, {
      noRelay: !_relayKnownNow,
      // a task, an entry or a post written here that has not left this device says so (shared: followItemDelivery)
      itemDeliveryOf: (item) => itemDelivery?.presentationOf(item?.circleId ?? id, item?.id) ?? null,
      taskItemOf: (row) => taskRowItem(row),   // the tasks tab asks the line by the task's own id, not the row's
      circle, rows, t,
      // §8 — report another member's message to the admins (a governance `message` report).
      onReportMessage: async (msgId, row) => {
        const about = typeof row?.actor === 'string' ? row.actor : null;   // the writer: a report is never theirs to read
        if (!(await reportMayReach(id, 'message', msgId, about))) return;
        const reason = (globalThis.prompt?.(t('circle.governance.report_reason_prompt')) ?? '') || '';
        const label = (row?.event?.payload?.text || row?.text || '').slice(0, 48);
        fileCircleReport(id, 'message', msgId, label, reason, about);
      },
      // 1:1-bot chat gate — the assistant-header strip shows ONLY when this circle is
      // you + exactly one participant, and that participant is a bot (relation==='agent').
      // Computed from THIS circle's raw roster (circleMembers, best-effort on open) + my
      // webid via the SHARED helper; null (roster not yet resolved, group, or 1:1-human)
      // → no strip (fail-closed). The localized default rides in as the helper's fallback,
      // used only for a genuine 1:1 bot with no display name.
      botLabel: oneToOneBotLabel({
        members: circleMembers,
        selfWebid: myWebid || null,
        fallbackLabel: t('circle.view.bot_header'),
      }),
      // Mandate ("entrust") — owner-only visibility of the entrust action. myWebid
      // + my role are best-effort (populated async on open); until then the action
      // stays hidden (fail-closed), and a locally-authored task row still offers it
      // via the row's `isOwn` path inside the renderer.
      viewerWebid: myWebid || null,
      // null while the roster has not answered (an admin-only ⋯ entry waits greyed), then known: true or false
      viewerIsAdmin: adminStateOf(myCircleRole),
      // D / Surface 2 — feeds the ⋯ overflow menu's manifest-projected feature gate.
      policy,
      tabs, activeTab,
      viewMode,
      screenBlocks,
      // Taken (tasks) tab — the circle's tasks (stream rows) + the compose affordance.
      // The view only reads these when the taken tab is active.
      tasks: circleTasks,
      // the Lists tab: the circle's lists body, painted into the tab
      listsTab: { render: (el) => renderListsInto(el, id) },
      onYourList: typeof circleHouseholdAgent?.onYourList === 'function' ? () => circleHouseholdAgent.onYourList(id) : null,   // claimed here, on my own list
      ...(attachEntryForType(circleAttachMenu, 'task') ? { onAddTask: addTaskFromTab } : {}),   // only where a task can be made here
      // G16 — the MEMBERS tab's trail-roster + the viewer's own webid (badges "jij").
      // The view only reads these when the members tab is active.
      members: circleRoster,
      unreachable: circleUnreachable,
      resolvePicture: circlePictureResolver(id, policy),
      // the ⋯ roster's op entries ask the one fold (`opAvailability`)
      availability: circleAvailabilityNow,
      // Stale-rules banner: re-accept the circle's CURRENT rules version (the member's own signed
      // rules-accept on the membership spine), then reload the roster so the line updates.
      onAcceptRules: async () => {
        try { await rawCallSkill('pinboard', 'acceptGroupRules', { groupId: id }); } catch { /* voluntary — banner stays */ }
        loadRoster();
      },
      // the circle's realName rule — the members list gates each label with it (never renders raw realName)
      revealPolicy: policy?.revealPolicy ?? 'pairwise',
      selfWebid: myWebid || null,
      // §2 — tap a member row → their persona card; tap your own row → self-view.
      onMemberTap: (m) => {
        if (m && m.id && myWebid && m.id === myWebid) showSelfView(id);
        else showMemberPersona(id, m);
      },
      // S6.A — tap an inline manifest button on a bot reply → dispatch its op.
      // Task #13 — an onboarding option button (help circle) routes to the onboarding driver instead.
      onEmbedButton: (b) => {
        const onboardVal = parseOnboardingAction(b?.action);
        if (onboardVal != null) { handleOnboardingAnswer(id, onboardVal); return; }
        // Task #13 Phase 2 — a help affordance (topic chip / consent choice) routes to the help Q&A.
        const help = parseHelpAction(b?.action);
        if (help) { handleHelpAction(id, help); return; }
        // One-tap fallback accept (the offer bubble's button).
        if (b?.action === FALLBACK_OFFER_ACTION) { acceptFallbackOffer(); return; }
        // The caretaker signing for the appointment nobody made (the notice bubble's button).
        if (b?.action === 'caretaker:acknowledge') { acknowledgeCaretakerNotice(); return; }
        // "A decision opened" leads in: the Decisions screen, the same call the circle menu's entry makes
        if (b?.action === GOVERNANCE_OPEN_ACTION) { showGovernance(id); return; }
        circleEmbedButtonTap?.(b);
      },
      // tap a "See also" embed chip → open the screen where the item lives (S6.B panel).
      onEmbedOpen: ({ screen, ref }) => { if (screen) openCircleScreenPanel(screen, { highlightRef: ref }); },
      // Composer affordances (classic-shell parity): slash-suggest off the merged catalogue + bash history.
      catalogue: circleCatalogue,
      history: circleInputHistory,
      // Permission gate (the shared `composerGate`): chat off, or a circle an admin removed me from ⇒ a read-only note in
      // the composer's place; the removed one offers the close (`dismissRemovedCircle`, then back to the launcher).
      canPost: composerGate(policy, circle).canPost,
      composerNoteKey: composerGate(policy, circle).noteKey,
      onCloseRemoved: composerGate(policy, circle).canClose ? async () => {
        const r = await rawCallSkill('pinboard', 'dismissRemovedCircle', { groupId: id }).catch((err) => ({ ok: false, error: err?.message }));
        if (r?.ok !== true) { console.warn('[circle] closing a removed circle failed:', r?.error ?? r); return; }
        removedCirclesCache = removedCirclesCache.filter((c) => c.id !== id);
        showLauncher();
      } : null,
      // media — the sealed attach affordance + the chip's opener. Both null until the
      // circle's media composition resolves (and forever for p0/p1 — sealed-only).
      onAttachMedia: circleMedia ? circleAttachMedia : null,
      // the card's View opens the file through THIS circle's media (a picture in the lightbox; a PDF, song or text as itself);
      // one this device does not hold is asked of the member who posted the message (openCircleCardLine, as the phone does)
      media: circleMedia ? { opener: circleMedia.mediaGateway.opener, openFull: async (line, { posterRef = null } = {}) => {
        const r = await openCircleCardLine({ media: circleMedia, line, circleId: id, posterRef, callSkill: pinboardCall });
        if (r.error) throw new Error(r.error);
        return r.res;
      } } : null,
      // (J4) — the projected attach menu for the chat composer's "+". The FILE
      // entry (embed-file) uses onAttachMedia above; every other entry dispatches
      // via onAttachCommand → dispatchReady (params gathered by the form machinery).
      attachMenu: circleAttachMenu,
      attachFileOpId: 'embed-file',
      onAttachCommand: attachCommandDispatch,
      // "Pin to +": a bookmark (this circle · the entry's app · its op) in the person's "+" sheet, through the screen op
      onPinEntry: (entry) => { Promise.resolve(rawCallSkill('basis', 'screen-pin', { kind: 'bookmark', circleId: id, appOrigin: entry.appOrigin, opId: entry.opId })).then(() => userScreenStore.get()).then((b) => { _screensBook = b; }).catch(() => {}); },
      // S1 #1 — noticeboard surface for the noticeboard tab (the view only uses it when active).
      noticeboard: {
        posts:    noticeboardPosts,
        intent:   noticeboardIntent,
        busy:     noticeboardBusy,
        onPost:   noticeboardPost,
        draft:    noticeboardDraft,
        onDraft:  (v) => { noticeboardDraft = v; },
        labelsOn: noticeboardLabelsOn,
        onLabels: (v) => { noticeboardLabelsOn = v; },
        onAction: noticeboardAction,
        quietOffer: noticeboardQuietOffer,
        // Ask under a match: a question to that member about what they offer, my ask's own words to start with
        ...(_peerAgent?.offeringAsks?.ask ? {
          onSendAsk: (post, m, text) => sendOfferingAsk({ ask: _peerAgent.offeringAsks.ask, circleId: id, who: m.webid, offering: m.offering, text }),
          askStateOf: (post, m) => askStateIn(offeringAskStates, `${id}|${post.id}|${m.webid}|${m.offering}`, { text: post.text ?? '' }),
        } : {}),
        onIntent: (it) => { noticeboardIntent = it; rerender(); },
        // inline image attachments. The attach affordance is gated on the SAME
        // resolved media composition (`circleMedia` = getCircleMediaComposition(id, policy))
        // the circle composer's own attach uses (see `onAttachMedia` above): a p0/p1 circle
        // has no seal strategy → no media gateway → `circleMedia` stays null → NO 📎 button.
        // This matches the sealed-only refusal in scopePinboardCallSkill (getPinboardMedia resolves
        // the same composition) so a user never attaches an image only to hit the refusal.
        // Text posting stays unconditional. Same hide the circle's own media already does.
        attachment:       noticeboardPendingAttachment,
        onAttach:         circleMedia ? noticeboardAttach : null,
        onClearAttach:    () => { noticeboardPendingAttachment = null; rerender(); },
        onViewAttachment: noticeboardViewAttachment,
        // (J4) — the projected attach menu for the noticeboard composer's "+".
        // File entry → the media pipeline (onAttach); other entries → dispatchReady.
        attachMenu:       circleAttachMenu,
        attachFileOpId:   'embed-file',
        onAttachCommand:  attachCommandDispatch,
      },
      // Multi-field inline form (mobile parity). When a circle dispatch trips needsForm with 2+ missing
      // fields, `circlePendingFormFollowUp` holds the shared `PendingFormFollowUp`; the view renders an
      // inline labelled form. onFormSubmit completes + runs the dispatch, then clears the pending form.
      pendingForm: circlePendingFormFollowUp,
      onFormSubmit: async (values) => {
        const pending = circlePendingFormFollowUp;
        if (!pending) return;
        circlePendingFormFollowUp = null;
        // Echo the user's filled values as a circle bubble (mirrors mobile's form→summary replacement),
        // then complete + dispatch via the same path a typed command takes.
        const summary = (pending.fields || [])
          .map((f) => `${f.label || f.name}: ${values?.[f.name] ?? ''}`)
          .join(' · ');
        if (summary) _circleRender?.userBubble(summary);
        const ready = completeMultiFieldFollowUp({ pending, values });
        if (circleDispatchReady) await circleDispatchReady({ opId: ready.opId, args: ready.args });
        else rerender();
      },
      // δ.2 — read function so the renderer can look up state per row
      // without us having to pass a fresh snapshot through every prop.
      // Locally-sent bubbles read this to decide which icon to render.
      deliveryStateFor: (msgId) => deliveryStateMap.get(msgId),
      deliveryReasonFor: (msgId) => deliveryStateMap.reasonOf(msgId),
      deliveryWaitingFor: (msgId) => deliveryStateMap.waitingOf?.(msgId) ?? null,
      deliveryRelayGaveUpFor: (msgId) => deliveryStateMap.relayGaveUpOf(msgId),
      localActor: LOCAL_ACTOR,
      // δ.2 — retry on the failed icon tap.  Re-fires the SAME msgId
      // (idempotent receiver-side dedup).  Looks up the original text
      // (and any media embed) from the eventLog so we don't have to
      // remember them elsewhere — a retried photo keeps its chip.
      onRetryDelivery: (msgId) => {
        const evt = eventLog.query({ excludeMuted: true })
          .find((e) => e.id === msgId);
        const text = evt?.payload?.text;
        const ts   = evt?.ts ?? Date.now();
        if (typeof text !== 'string' || !text) return;
        broadcastFanOut({ msgId, text, ts, card: evt?.payload?.card });
      },
      onViewMode: (mode) => {
        if (mode !== 'chat' && mode !== 'screen') return;
        viewMode = mode;
        writeViewMode(id, mode);
        rerender();
      },
      onTab: (tapped) => {
        // a tab or one of Items' kinds; Items opens the kind that was open, else its first
        const tabId = openTabView(tabs, tapped, activeTab);
        // a tap on the open tab re-reads it (the board's answers); only a switch counts as a use
        const switched = tabId !== activeTab;
        activeTab = tabId;
        // count the tab use so the quickActions row reflects reality.
        const f = switched ? featureForTabId(tabId) : null;
        if (f) actionFrequency.bump(id, f);
        if (tabId === 'noticeboard') loadNoticeboard();   // lazy-load the circle posts
        if (tabId === 'tasks') loadTasks();            // Taken — lazy-load the circle's tasks
        if (tabId === 'members')  loadRoster();          // G16 — lazy-load the member roster
        rerender();
      },
      // D1 (§5A) — a "Veel-gebruikt" pill tap.  Bump the feature's count,
      // then route it: a feature with a tab switches to it (in chat view);
      // houseRules opens the rules panel; anything else falls back to the
      // members tab if present.
      onScreenAction: (featureKey) => {
        actionFrequency.bump(id, featureKey);
        if (featureKey === 'houseRules') { more.rules?.(); return; }
        const tabId = featureTabId(featureKey);
        if (tabId) {
          activeTab = tabId;
          viewMode = 'chat';
          writeViewMode(id, 'chat');
          if (tabId === 'noticeboard') loadNoticeboard();   // S1
        }
        rerender();
        // Re-materialize so the row's own ordering reflects the new count.
        loadScreen();
      },
      // back to where the head says it goes: the circle list, or Contacten for a contact's conversation (the help bot)
      onBack:   () => {
        if (circleViewHead(circle, t).back.to !== 'contacten') { showLauncher(); return; }
        setActiveCircle(null);
        try { sessionStorage.removeItem(storageName('activeCircle')); } catch { /* ignore */ }
        showContacts().catch(() => {});
      },
      onSend:   async (text) => {
        const line = String(text ?? '').trim();
        if (!line) return;
        // Task #13 Phase 2 — `/help` (or `/hulp`) in a circle with the Onderling-bot surfaces the
        // pickable set-topic chips ("of kies zelf"), so a user can pick a topic without typing. Each
        // chip resolves DETERMINISTICALLY to its kaartje answer (no language model).
        if (/^\/(help|hulp)\s*$/i.test(line)) {
          const hb = (circleMembers || []).find((m) => m && (m.relation === 'agent' || m.isBot === true));
          if (hb) { postHelpTopicChips(id); return; }
        }
        // a slash command opens a declared list-screen (the CHAT entry; the ⋯ menu is the GUI
        // one — peer compilers to the same surface). e.g. "/contacts", "/noticeboard".
        const scr = line.match(/^\/(contacts|noticeboard)\b/i);
        if (scr && sectionForScreen(circleManifestsByOrigin, scr[1].toLowerCase())) { openCircleScreenPanel(scr[1].toLowerCase()); return; }
        // the cross-circle SHARE op, minimal slash surface (rich picker UI deferred; see report).
        //   /shareitem <itemId> [to] <targetCircleId>  — share one item from THIS circle into another's audience
        //   /shared                                    — list what's shared INTO this circle (deny-by-default read)
        // A note bubble to the circle stream (bot actor) reports the result — same _circleRender seam the bot uses.
        const circleNote = (text) => {
          const mid = `circle-${id}-${Date.now()}-${(seq += 1).toString(36)}-bot`;
          eventLog.append(circleChatMessageEvent({ msgId: mid, ts: Date.now(), circleId: id, actor: 'bot', text }));
          rerender();
        };
        // G17 — circle/transport slash commands (`/set-relay`, `/transport-mode`, `/settings`,
        // `/transports`) dispatch as BUILT-INS (the settings/transport handlers) instead of routing to
        // the bot/LLM. Same shared classifier the mobile composer uses (invariants #1/#2).
        const builtin = parseCircleBuiltin(line);
        if (builtin) {
          if (builtin.opId === 'settings') { showSettings(id); return; }
          if (builtin.opId === 'set-relay') {
            const r = await applyRelayUrl(builtin.args?.clear ? '' : String(builtin.args?.url ?? ''));
            circleNote(r?.ok
              ? t('circle.settings.relay_applied', { url: r.effective || '—' })
              : t('circle.settings.relay_failed', { error: r?.error ?? 'unknown' }));
            return;
          }
          if (builtin.opId === 'transport-mode') {
            const mode = builtin.args?.mode;
            const r = applyTransportMode(mode);
            circleNote(r?.ok
              ? t('circle.settings.transport_set', { mode: t(`circle.settings.transportMode_opt.${r.mode}`) })
              : t('circle.settings.transport_bad', { mode: mode ?? '—' }));
            return;
          }
          if (builtin.opId === 'security-status') {
            // The handler has always existed in the shared builtins; web hand-rolls a subset of the table
            // and so had no route to it. It reports what the boundary is ENFORCING — refused senders,
            // and the members still accepted on their canonical key — which is the one number that says
            // whether per-circle signing is actually taking hold. Invisible on the shell we ship first
            // until 2026-08-02.
            try {
              const r = await securityStatus({}, { agent: circleHouseholdAgent, t });
              circleNote(r?.message ?? String(r ?? ''));
            } catch (err) {
              circleNote(String(err?.message ?? err));
            }
            return;
          }
          if (builtin.opId === 'transports') {
            // the mode by its label, never the value 'relay' (shared with mobile)
            circleNote(transportsStatusLine(currentTransportState(), t));
            return;
          }
        }
        // Any OTHER command this device declares — the typed door for basis's own ops, now that they are
        // on the waist. The five above are hand-written because each does more than dispatch an op (opens
        // a screen, persists a relay URL, flips a transport); everything else IS just the op, so it goes
        // through the same `{opId, args} → callSkill` every other surface uses, with the args read by the
        // rule the manifest declared. This is what `lint-typed-commands-reachable`'s list of 24 was about.
        const typed = circleComposerCommands()?.parse(line);
        if (typed && typed.appOrigin === 'basis') {
          // The same runner the + menu taps, so a card typed (`/embed-time --title=… --when=…`) and a
          // card tapped land identically. This used to print `reply.message` and nothing else, which
          // rendered an op that answers with a CARD as silence.
          await runComposerOp(typed.opId, typed.args ?? {});
          return;
        }
        const shareCmd = line.match(/^\/shareitem\s+(\S+)\s+(?:to\s+)?(\S+)\s*$/i);
        if (shareCmd) {
          const [, itemId, toCircleId] = shareCmd;
          const r = await shareItemIntoCircle({ itemId, fromCircleId: id, toCircleId });
          circleNote(r?.ok
            ? t('circle.share.done', { item: itemId, circle: toCircleId })
            : t(shareFailureKey(r), { error: r?.error ?? 'unknown' }));
          return;
        }
        // objective L · Phase 2 — share an item OUT to an out-of-circle PERSON (a contact), ALONGSIDE the
        // share-to-circle path above. Opens the recipient picker (pickable contacts by published key);
        // selecting one grants them the canonical item in place (shareItemToPublishedKey). The pointer lands
        // in <targetCircleId> (the op requires a distinct target circle to hold the shared-ref bookkeeping).
        //   /sharewith <itemId> [to] <targetCircleId>
        const shareWithCmd = line.match(/^\/sharewith\s+(\S+)\s+(?:to\s+)?(\S+)\s*$/i);
        if (shareWithCmd) {
          const [, itemId, toCircleId] = shareWithCmd;
          // Offered only when the circle's policy offers it — the same shared predicate mobile's share
          // screen paints by; the op would refuse anyway, this just says so before opening a picker.
          if (!outOfCircleShareOffered(await _circlePolicy(id))) {
            circleNote(t(shareErrorStatusKey('share-prohibited'), { error: 'share-prohibited' }));
            return;
          }
          await openRecipientPicker({
            itemId, fromCircleId: id, toCircleId,
            onResult: (r, recip) => circleNote(
              !r?.ok
                ? t(shareFailureKey(r, { toPerson: true }), { error: r?.error ?? 'unknown' })
                // via:'copy' — the D2 seal gate re-sealed a COPY (group-key content can't grant in place
                // out-of-circle); tell the user outside-circle sharing differs (a copy, not revocable).
                : t(r?.via === 'copy' ? 'circle.share.to_person_done_copy' : 'circle.share.to_person_done',
                    { item: itemId, name: recip?.name ?? recip?.id ?? '' })),
          });
          return;
        }
        // objective L — REVOKE a recipient's canonical access (only meaningful for a `canonical` circle):
        //   /unshareitem <itemId> <recipientWebId>   — rotate the item's group key + ACP-revoke the recipient
        const unshareCmd = line.match(/^\/unshareitem\s+(\S+)\s+(\S+)\s*$/i);
        if (unshareCmd) {
          const [, itemId, recipient] = unshareCmd;
          const r = await unshareItemFromCircle({ itemId, fromCircleId: id, recipient });
          circleNote(r?.ok
            ? t('circle.share.revoked', { item: itemId, recipient })
            : t('circle.share.revoke_failed', { error: r?.error ?? 'unknown' }));
          return;
        }
        if (/^\/shared\b/i.test(line)) {
          const items = await listSharedItems(id);
          circleNote(items.length
            ? t('circle.share.list', { count: items.length })
              + '\n' + items.map(({ item }) => `• ${item.text ?? item.type ?? item.id}`).join('\n')
            : t('circle.share.empty'));
          return;
        }
        // An answer to the bot's pending ask ("which list?") is not handled here: it goes to the bot below like any line,
        // and the assistant's lane hands it to the ask (`followUpClaim`) when its turn comes — also when the turn that
        // asks was still running as it was typed. So nothing else may take the line first while an ask is pending.
        const answering = circlePendingFollowUp != null;
        // A line naming a bot MEMBER of this circle (a household bot that says it is a function) is that member's:
        // the local assistant stays quiet for it — one line, one answer (shared rule: `namesAFunctionMember`).
        const forAnotherBot = namesAFunctionMember(line, circleMembers);
        // Conversational follow-up: the bot just asked a free-text question. Route THIS line back to it —
        // force-addressed so it's interpreted (the prior Q&A threaded as `history`) — instead of fanning
        // out to the circle. So "which list?" → "shopping" continues the conversation, no @assistant needed.
        if (!answering && circleAwaitingBotReply && !line.startsWith('/') && !forAnotherBot) {
          const prev = circleAwaitingBotReply;
          circleAwaitingBotReply = null;
          const aMsgId = `circle-${id}-${Date.now()}-${(seq += 1).toString(36)}`;
          eventLog.append(circleChatMessageEvent({ msgId: aMsgId, ts: Date.now(), circleId: id, actor: LOCAL_ACTOR, text: line }));
          rerender();
          const addressed = addressesBot(line, CIRCLE_BOT_NAME) ? line : `@${CIRCLE_BOT_NAME} ${line}`;
          const history = [
            { role: 'user', content: prev.query },
            { role: 'assistant', content: prev.question },
          ].filter((m) => m.content);
          if (circleBot) { noteCircleBotTurn(await circleBot.handle(addressed, { id, msgId: aMsgId, ts: Date.now(), history }), line); }
          return;
        }
        // Phase 5 — the circle bot routes the turn (gate → interpret → dispatch), with plain messages
        // fanning out; replies render into the circle stream via _circleRender. 
        // Optimistic local append + best-effort peer fan-out. The msgId is shared so receiver-side dedup
        // suppresses any echo. δ.2 tracks delivery state (pending → sent | failed) for the bubble icon.
        // A plain typed line fans out to the whole circle → scope 'circle'. (A line the bot
        // intercepts as a command posts its OWN scoped reply; the user's words still went out.) Step one of the one
        // send of a circle line (`circleLine.js`, the "+" message takes the same); the bot or the fallback fans it.
        const { msgId, ts } = appendCircleLine({ eventLog, circleId: id, text: line });
        rerender();
        // Task #13 Phase 2 — standing help Q&A. When the Onderling-bot is ADDRESSED in this circle (the
        // 1:1 help circle: always; a group: only when @-tagged, per the shared `botIsAddressed` gate),
        // answer from the deterministic kaartjes engine BEFORE the command bot / fan-out. A miss offers
        // the consent-gated LLM (when one is connected) or the honest set topics.
        const helpBot = (circleMembers || []).find((m) => m && (m.relation === 'agent' || m.isBot === true));
        if (!answering && helpBot && botIsAddressed({ text: line, circleMembers: circleMembers, selfWebid: myWebid || null, botMember: helpBot })) {
          // Strip the @-tag from a GROUP mention before matching; a 1:1 line (no tag) is passed verbatim
          // so a question like "ben jij een bot?" isn't gutted by the tag-stripper's bare-"bot" rule.
          const solo = oneToOneBotLabel({ members: circleMembers, selfWebid: myWebid || null, fallbackLabel: 'bot' }) != null;
          const q = solo ? line : stripBotTag(line, helpBot.name ?? helpBot.displayName ?? helpBot.label ?? '');
          await answerHelpMessage(id, q);
          return;
        }
        if (circleBot) {
          noteCircleBotTurn(await circleBot.handle(line, { id, msgId, ts, ...(forAnotherBot ? { forAnotherBot: true } : {}) }), line);
          // A `/addtask` (or any task-touching) turn ran through the bot — refresh the Taken
          // tab so a newly-created task appears there without a manual reload.
          if (activeTab === 'tasks') loadTasks();
        }
        else { broadcastFanOut({ msgId, text: line, ts }); }   // fallback before the bot is built
      },
      onAction: async (action /*, row */) => {
        // Entrust (mandate) — open the task-scoped grant picker. Owner-only
        // visibility got it here; the `attachTaskGrant` handler is the real gate.
        if (action?.action === 'mandate') {
          const taskId = action.payload?.taskId ?? action.payload?.ref ?? null;
          if (taskId) openMandatePicker({ taskId, circleId: id });
          return;
        }
        // Task lifecycle — claim / done route to the tasks agent through the SAME
        // dispatch waist (scope-injected to the active circle), then refresh the tab.
        if (action?.action === 'claim' || action?.action === 'done') {
          const taskId = action.payload?.taskId ?? action.payload?.ref ?? null;
          if (taskId && action.opId && typeof circleDispatchReady === 'function') {
            try { await circleDispatchReady({ opId: action.opId, args: { id: taskId }, appOrigin: 'tasks' }); }
            catch { /* the reload reflects the real state */ }
            await loadTasks();
          }
          return;
        }
        console.info('[circle] action', action.action, 'on row', action.payload?.rowId);
      },
      more,
    });
  };
  // Phase 5 — bridge the (module-level) circle bot to THIS circle's circle stream, so their
  // replies render here. Reset each time showCircle opens a circle.
  _circleRender = {
    circleId: id,
    botBubble: (text, opts) => {
      const mid = `circle-${id}-${Date.now()}-${(seq += 1).toString(36)}-bot`;
      // S6.A — opts.buttons ride payload.buttons. scope ('self'|'circle') — a bot reply is
      // private unless it represents a shared action; absent → renderer defaults to 'self'.
      eventLog.append(circleChatMessageEvent({ msgId: mid, ts: Date.now(), circleId: id, actor: 'bot', text, buttons: opts?.buttons, scope: opts?.scope ?? (opts?.review ? 'self' : undefined), embeds: opts?.embeds, review: opts?.review, provenance: opts?.provenance, consent: opts?.consent, said: opts?.said ?? undefined }));
      rerender();
    },
    // Local echo of the user's own line. Local-only — NOT fanned out to peers.
    userBubble: (text) => {
      const mid = `circle-${id}-${Date.now()}-${(seq += 1).toString(36)}-me`;
      // Local-only echo — private to you, so default 'self' (no scope set).
      eventLog.append(circleChatMessageEvent({ msgId: mid, ts: Date.now(), circleId: id, actor: LOCAL_ACTOR, text }));
      rerender();
    },
    fanOut: (msgId, text, ts) => broadcastFanOut({ msgId, text, ts: ts ?? Date.now() }),
    // Repaint without appending a bubble — used when module-level circle state changes outside a message
    // (e.g. a multi-field needsForm sets `circlePendingFormFollowUp` and the inline form must appear).
    rerender: () => rerender(),
    // Targeted delivery repaint — the delivery-state subscriber's whole path. Bound here because the
    // container, the translator and the retry handler all live in this scope.
    paintDelivery: (msgId, state) => paintDeliveryChip(rootEl, msgId, state, {
      tr: t,
      reason: deliveryStateMap.reasonOf(msgId),
      waiting: deliveryStateMap.waitingOf?.(msgId) ?? null,
      relayGaveUp: deliveryStateMap.relayGaveUpOf(msgId),
      onRetryDelivery: (retryId) => {
        const evt = eventLog.query({ excludeMuted: true }).find((e) => e.id === retryId);
        const text = evt?.payload?.text;
        if (typeof text !== 'string' || !text) return;
        broadcastFanOut({ msgId: retryId, text, ts: evt?.ts ?? Date.now(), card: evt?.payload?.card });
      },
    }),
    // Re-read this circle's roster rows (the same op + normaliser the MEMBERS tab uses) when the
    // membership lane says a row moved — `membershipChange` on the lane table, below.
    refreshRoster: () => loadRoster(),
  };
  rerender();
  // Mandate — resolve my identity + role in the background so the owner-only
  // "entrust" action can appear (each re-renders on completion). Fail-closed:
  // until they resolve, the action stays hidden.
  ensureMyWebid().then(() => { if (getActiveCircle() === id) rerender(); }).catch(() => {});
  ensureMyRole().catch(() => {});
  // Taken tab — load the circle's tasks in the background so the tab is populated the
  // moment it's opened (a task created via /addtask or the bot also lands here). Fail-soft.
  loadTasks().catch(() => {});
  // …and the OPEN Tasks tab follows the circle's change feed (the Lists tab's way, the phone's too): a task made by the
  // tab's own form, the "+", the bot or a member paints without the tab being left. One follower: opening another
  // circle replaces it, and a circle no longer open stops it.
  const stopFollowingTasks = followCircleChanges({
    onCircleChanged: circleHouseholdAgent?.onCircleChanged, circleId: id, owner: TASKS_TAB_FOLLOWER,
    onChange: () => {
      if (getActiveCircle() !== id) { stopFollowingTasks(); return; }
      if (activeTab === 'tasks') loadTasks().catch(() => {});
    },
  });
  // The circle's settings can change while it is open (an admin's save on another device, a vote decided). Its tabs,
  // gates and "+" are drawn from the policy read on opening, so a change the policy store announces (whichever path
  // wrote it; the change feed fires earlier, when the statement lands) opens it again on the same tab. Only while this
  // circle's view is what shows: on another screen (its settings), the way back opens it from the policy anyway. What the
  // person is doing is kept: the composer's text survives the render (circleView.js), and an open form panel (a task
  // being filled in) holds the redraw until it closes, since its answer lands through this view.
  _stopFollowingOpenPolicy?.();
  let holding = false;
  const redrawIfMoved = async () => {
    if (getActiveCircle() !== id) { stopFollowingPolicy(); return; }
    if (!viewShows()) return;
    const panel = document.getElementById('page-panel');
    if (panel && !panel.hidden) {
      if (holding) return;
      holding = true;
      const watch = new MutationObserver(() => {
        if (!panel.hidden) return;
        watch.disconnect(); holding = false;
        redrawIfMoved().catch(() => {});
      });
      watch.observe(panel, { attributes: true, attributeFilter: ['hidden'] });
      return;
    }
    let now = null;
    try { now = await policyStore.get(id); } catch { return; }   // not readable: the circle stays as drawn
    if (getActiveCircle() !== id || !policyMoved(policy, now)) return;
    stopFollowingPolicy();
    _reopenOnTab = { circleId: id, tab: activeTab };
    showDetail(id).catch(() => {});
  };
  const stopFollowingPolicy = onCirclePolicyChange((cid) => { if (cid === id) redrawIfMoved().catch(() => {}); });
  _stopFollowingOpenPolicy = stopFollowingPolicy;
  // Sender labels (batch 4) — the chat tab needs the roster the moment it paints, not first when
  // the MEMBERS tab is opened. Same lazy loader; it rerenders on completion. Fail-soft.
  loadRoster().catch(() => {});
  _stopOpenDecisions?.();
  _stopOpenDecisions = openDecisions.follow(eventLog);
  openDecisions.refresh().catch(() => {});
  // Task #13 — first time the help circle opens, run the guided onboarding conversation as the
  // Onderling-bot's chat (idempotent via the persisted onboardingDone flag + a per-session guard).
  maybeStartOnboarding(id).catch((err) => console.warn('[circleApp] onboarding start failed', err?.message ?? err));
  // EventLog has no subscribe seam yet; will poll-on-event so
  // inbound peer messages appear without manual re-render.

  // α.1c — load + materialize the active recipe.  Until this resolves,
  // screen-mode shows the empty-state.  Failure (e.g. corrupt store)
  // falls through to the empty-state too.  D1 re-runs this after a
  // quickActions tap so the row's own ordering reflects the new count.
  async function loadScreen() {
    try {
      const book = await recipeStore.get(id);
      // D1 (§5A) — every screen leads with the "Veel-gebruikt" row.  When
      // the admin hasn't authored a recipe yet, fall back to an in-memory
      // default that's just the quickActions block (not persisted, so the
      // admin can still start from a clean recipe in the editor).
      const active = getActiveRecipe(book) ?? DEFAULT_SCREEN_RECIPE;
      const blocks = await materializeRecipe({
        recipe:   active,
        circleId: id,
        // policy + actionFrequency feed the quickActions block. The block
        // materializers call `callSkill(appOrigin, opId, args)` (3-arg), so this
        // MUST be the raw 3-arg dispatch — the 2-arg `resolveSkill` resolver
        // would mis-read the appOrigin as the opId (#16: this also un-breaks the
        // tasks/agenda screen blocks, which had the same latent bug). `pinboardCall`
        // keeps the 3-arg contract and scopes the noticeboard block to THIS circle
        // (non-pinboard ops pass through unchanged).
        hostOps:  {
          callSkill: pinboardCall, eventLog, circles: circlesCache, policy, actionFrequency,
          fetchImpl: circleAuthedFetch || undefined,
          // Sender labels through the reveal ladder (batch 4) — the noticeboard block stamps
          // `senderLabel` from the roster; `revealPolicy` (not `policy`, taken above) gates names.
          members: circleRoster, viewerId: myWebid || null,
          revealPolicy: policy?.revealPolicy ?? 'pairwise',
        },
      });
      screenBlocks = blocks;
      if (getActiveCircle() === id) rerender();
    } catch (err) {
      console.warn('[circleApp] recipe load failed:', err?.message ?? err);
      screenBlocks = [];
      if (getActiveCircle() === id) rerender();
    }
  }
  loadScreen();
}


// Skill editor — draft persists locally per circle (cc.circleSkill.<id>), SEALED at rest (circleOfferingDraft.js);
// "extend the Pinboard skill item" is the later real-persistence path.
const offeringDrafts = circleOfferingDraftIo(globalThis.localStorage);
async function showSkills(id) {
  let skill = normalizeOffering(null);
  try { const s = await offeringDrafts.load(id); if (s) skill = normalizeOffering(s); } catch { /* default */ }
  const rerender = () => renderOfferingEditor(rootEl, {
    skill,
    t,
    onChange: (patch) => { skill = mergeOffering(skill, patch); rerender(); },
    onBack: () => showDetail(id), backLabel: circleBackLabel(id),
    onSave: async () => {
      await offeringDrafts.save(id, skill);
      showDetail(id);
    },
  });
  rerender();
}

// α.1d — recipe editor surface.  Two modes: 'book' (list recipes) and
// 'recipe' (edit one recipe's blocks).  Host owns book + editing-recipe
// id; each mutation persists via recipeStore.update then refreshes the
// in-memory copy + the screen screenBlocks for whatever circle is open.
function showRecipeEditor(circleId) {
  hideTabBar();
  let book = { recipes: [], activeId: null };
  let mode = 'book';
  let editingRecipeId = null;
  // γ-next.recipe — pending incoming recipe (set by peer broadcast).
  // Loaded once on mount; cleared after the resolver applies or
  // discards.  When null the editor renders untouched; when set, γ.3
  // wires the per-block modal automatically.
  let incomingRecipe = null;

  let circlePolicy;   // the circle's policy: the palette offers a feature's block only where that feature is on
  const refresh = async () => {
    try { book = await recipeStore.get(circleId); }
    catch { book = { recipes: [], activeId: null }; }
    try { circlePolicy = (await policyStore.get(circleId)) ?? {}; } catch { circlePolicy = {}; }
    if (mode === 'recipe' && !book.recipes.some((r) => r.id === editingRecipeId)) {
      mode = 'book'; editingRecipeId = null;
    }
    // γ-next.recipe — pull the cached broadcast (if any).  Editor's
    // resolver decides whether anything actually conflicts; if not,
    // applies straight through.
    try { incomingRecipe = await circleRecipePendingStore.get(circleId); }
    catch { incomingRecipe = null; }
    rerender();
  };

  const apply = async (mutator) => {
    try { book = await recipeStore.update(circleId, mutator); }
    catch (err) { console.warn('[recipe] mutation failed:', err?.message ?? err); }
    // γ-next.recipe — fan the fresh local recipe out to peers.  Read
    // the just-updated active recipe back so we send the post-mutation
    // shape.  Fire-and-forget; per-peer errors are logged inside.
    try { broadcastActiveRecipe({ circleId, book }); }
    catch (err) { console.warn('[circle-recipe] broadcast scheduling failed:', err?.message ?? err); }
    rerender();
  };

  const clearPending = () => {
    incomingRecipe = null;
    circleRecipePendingStore.clear(circleId).catch(() => { /* ignore */ });
  };

  const rerender = () => {
    renderRecipeEditor(rootEl, {
      book, mode, editingRecipeId, t, policy: circlePolicy,
      // γ-next.recipe — broadcast cache → editor → γ.3 resolver.  The
      // resolver is opt-in; when `incomingRecipe` is null the editor
      // renders untouched.  Applied / discarded both clear the cache.
      incomingRecipe,
      recipeStore,
      circleId,
      onIncomingApplied: () => clearPending(),
      onIncomingDiscarded: () => clearPending(),
      onBack:         () => showDetail(circleId), backLabel: circleBackLabel(circleId),
      onOpenRecipe:   (rid) => { mode = 'recipe'; editingRecipeId = rid; rerender(); },
      onBackToBook:   () => { mode = 'book'; editingRecipeId = null; rerender(); },
      onAddRecipe:    (name) => apply((cur) => addRecipe(cur, name)),
      onRenameRecipe: (rid, name) => apply((cur) => renameRecipe(cur, rid, name)),
      onRemoveRecipe: (rid) => apply((cur) => removeRecipe(cur, rid)),
      onSetActive:    (rid) => apply((cur) => setActiveRecipe(cur, rid)),
      onAddBlock:     (rid, type) => apply((cur) => updateRecipe(cur, rid, (r) => addBlock(r, type))),
      onRemoveBlock:  (rid, bid) => apply((cur) => updateRecipe(cur, rid, (r) => removeBlock(r, bid))),
      onMoveBlock:    (rid, bid, idx) => apply((cur) => updateRecipe(cur, rid, (r) => moveBlock(r, bid, idx))),
      onUpdateBlock:  (rid, bid, patch) => apply((cur) => updateRecipe(cur, rid, (r) => updateBlock(r, bid, patch))),
    });
  };

  refresh();   // initial load + render
}

/**
 * γ-next.recipe — fan the active recipe out to every other circle
 * member via pinboard's `broadcastCircleRecipe` skill.  Fire-and-forget:
 * per-peer failures land in the result.errors array; we just log.
 * No-op when rawCallSkill isn't bound yet (pre-agent-boot edits).
 */
function broadcastActiveRecipe({ circleId, book }) {
  if (typeof rawCallSkill !== 'function') return;
  const active = book?.recipes?.find?.((r) => r.id === book.activeId);
  if (!active) return;
  const msgId = `circle-recipe-${circleId}-${Date.now()}`;
  const ts    = Date.now();
  rawCallSkill('pinboard', 'broadcastCircleRecipe', {
    groupId: circleId,
    recipe:  active,
    msgId,
    ts,
  }).then((r) => {
    if (r?.error) console.warn('[circle-recipe] fan-out skipped:', r.error);
  }).catch((err) => {
    console.warn('[circle-recipe] fan-out failed:', err?.message ?? err);
  });
}

// Circle-scoped Folio browser — files come from a circle pod's
// listFiles once wired; empty until then (the scope/normalize is tested).
//
// share-toggle row (Shared-by-me / Shared-with-me). Picking
// a toggle re-projects the cached raw `listFiles` result through the
// share-filter substrate; clearing it restores the circle-scoped view.
function showFolio(id) {
  let filter = 'all';
  let shareFilter = null;          // null | 'shared-by-me' | 'shared-with-me'
  let currentPath = '';            // folder being viewed ('' = root)
  let sourceMode = 'index';        // 'index' (in-app) | 'pod' (real pod)
  let needsPod = false;            // pod selected but no pod connected yet
  let lastListResult = null;       // raw `listFiles` result for re-projection
  let files = buildCircleFiles({ files: [], circleId: id });
  // the acting member's capability matrix, gating the file-OPEN
  // row action (get × file) the SAME way the list surface gates its row
  // buttons. Built async (below); empty until then ⇒ 'show' (unchanged).
  let capabilityMatrix = [];

  function project() {
    // Pod source — rows ARE the user's pod; no circle-scoping / share lens.
    if (sourceMode === 'pod') {
      files = Array.isArray(lastListResult?.items) ? lastListResult.items : [];
      return;
    }
    if (shareFilter && lastListResult != null) {
      files = sharedFilesFromListFiles(lastListResult, {
        myId:      null,
        myCircles: circlesCache,
        filter:    shareFilter,
      });
    } else if (lastListResult != null) {
      files = circleFilesFromListFiles(lastListResult, id);
    } else {
      files = buildCircleFiles({ files: [], circleId: id });
    }
  }

  function load() {
    if (!resolveSkill) return;
    const args = sourceMode === 'pod' ? { source: 'pod' } : {};
    resolveSkill('listFiles', args)
      .then((res) => {
        lastListResult = res;
        needsPod = sourceMode === 'pod' && !!res?.needsPod;
        project();
        if (getActiveCircle() === id) rerender();
      })
      .catch(() => { needsPod = sourceMode === 'pod'; if (getActiveCircle() === id) rerender(); });
  }

  // build the member's capability matrix (same inputs the list
  // surface uses at renderListBlock), then re-render so the folio file-OPEN
  // row action greys/hides per the gate. Best-effort: any failure leaves the
  // matrix empty ⇒ 'show' ⇒ behaviour identical to before this slice.
  async function loadCaps() {
    try {
      const pol = (await policyStore.get(id)) ?? {};
      const ovr = (await overrideStore.get(id)) ?? {};
      capabilityMatrix = buildCapabilityMatrix(circleBaseSources, {
        enabledApps: Array.isArray(pol.apps) && pol.apps.length ? pol.apps : null,
        template: pol.capabilities || {}, optOuts: ovr.capabilityOptOuts || [],
      });
    } catch { /* best-effort */ }
    if (getActiveCircle() === id) rerender();
  }

  const rerender = () => renderCircleFolioBrowser(rootEl, {
    files,
    filter,
    shareFilter,
    currentPath,
    sourceMode,
    needsPod,
    t,
    // gate the file-OPEN row action (get × file) for this member.
    capabilityMatrix,
    appOrigin: 'folio',
    // Changing the row set (filter / share toggle) resets folder depth.
    onFilter: (f) => { filter = f; currentPath = ''; rerender(); },
    onShareFilter: (next) => {
      if (next && !FOLIO_SHARE_FILTERS.includes(next)) return;
      shareFilter = next;
      currentPath = '';
      project();
      rerender();
    },
    // switch the file SOURCE: in-app index ↔ the user's real pod.
    onSourceMode: (mode) => {
      if (mode === sourceMode || (mode !== 'index' && mode !== 'pod')) return;
      sourceMode = mode;
      currentPath = '';
      shareFilter = null;            // share lens is index-only
      lastListResult = null;
      needsPod = false;
      files = sourceMode === 'pod' ? [] : buildCircleFiles({ files: [], circleId: id });
      rerender();
      load();
    },
    // descend into / climb out of folders derived from file paths.
    onNavigate: (path) => { currentPath = path; rerender(); },
    onBack: () => showDetail(id), backLabel: circleBackLabel(id),
  });
  rerender();
  load();
  loadCaps();   // resolve the capability matrix, then re-render.
}

// Circle rules document: "preview" shows the Agree/Decline consent screen.
// Threading the consent into the real join flow is the follow-on.
// THE CIRCLE'S RULES: the screen reads the circle's rules head (what the invite carries and a joiner agrees to) and
// saves through the circle's rule for changing them (governanceDoors.js): where any admin may, written at once and
// fanned by the rules-update rider; where the admins or the circle decide together, a proposal opens.
async function showRules(id) {
  const { head, doc: headDoc } = await readCircleRules({ callSkill: rawCallSkill, circleId: id });
  let doc = headDoc;
  let notice = null;
  const rerender = () => renderRulesEditor(rootEl, {
    doc,
    t,
    notice,
    onChange: (patch) => { doc = normalizeRulesDoc({ ...doc, ...patch }); rerender(); },
    onBack: () => showDetail(id), backLabel: circleBackLabel(id),
    onSave: async () => {
      let r;
      try { r = await changeRulesDoor({ governance: shellGovernance(), circleId: id, rules: rulesForSave(head, doc), actorRef: mySelfIn(id) ?? null }); }
      catch { r = { outcome: 'refused' }; }
      if (r.outcome === 'done') { showDetail(id); return; }
      notice = r.outcome === 'proposed' ? t('circle.rules.change_proposed') : t('circle.rules.change_refused');
      rerender();
    },
  });
  rerender();
}

// Advisor cooldown (≤1 card/month) persists per-circle in localStorage.
function showAdvisor(id) {
  const rerender = () => {
    let lastShownAt = null;
    try { const s = localStorage.getItem(advisorShownKey(id)); if (s) lastShownAt = Number(s); } catch { /* ignore */ }
    const advice = computeAdvice({
      events: eventLog.query({ excludeMuted: true }),
      circleId: id,
      lastShownAt,
    });
    renderCircleAdvisor(rootEl, {
      advice,
      t,
      onTooBusy: () => { eventLog.append(makeTooBusyEvent({ circleId: id })); rerender(); },
      onDismiss: () => {
        try { localStorage.setItem(advisorShownKey(id), String(Date.now())); } catch { /* ignore */ }
        rerender();
      },
      onBack: () => showDetail(id), backLabel: circleBackLabel(id),
    });
  };
  rerender();
}

// §2 member-persona — tap a member row in the MEMBERS tab → a card of what THIS
// viewer (me) may see of THAT member. The sees/hides split re-runs the built
// reveal rules (memberPersonaView → splitViewAsAttributes); this only fetches my
// webid + the circle policy and draws the returned split.
// the Ask buttons' states (what is typed, what was said), per circle, member and offering: this page's lifetime
const offeringAskStates = new Map();
async function showMemberPersona(id, member) {
  if (!member) { showDetail(id); return; }
  const policy = (await policyStore.get(id))?.revealPolicy ?? 'pairwise';
  let myWebid = '';
  try { const r = await rawCallSkill('pinboard', 'whoAmI', {}); myWebid = r?.webid ?? r?.webId ?? ''; } catch { /* stranger view */ }
  // circleId is the reveal-state context: the member's per-circle disclosure
  // (Peer.revealState) is derived/keyed under it, then the view-as gate layers on top.
  const split = memberPersonaView({ member, viewerWebid: myWebid || null, policy, circleId: id });
  const _comp = await getCircleMediaComposition(id, policy).catch(() => null);
  const resolvePicture = makeCirclePictureResolver(_comp?.mediaGateway?.opener);
  renderMemberPersonaCard(rootEl, {
    member, split, t, onBack: () => showDetail(id), backLabel: circleBackLabel(id), resolvePicture,
    ...(_peerAgent?.offeringAsks?.ask && member.circleAddress && member.id !== myWebid ? {
      onSendAsk: (o, text) => sendOfferingAsk({ ask: _peerAgent.offeringAsks.ask, circleId: id, who: member.id, offering: o.text, text }),
      askStateOf: (o) => askStateIn(offeringAskStates, `${id}|card|${member.id}|${o.key}`),
      onOpenThread: () => {
        const threadId = askMatchThreadId({ address: member.circleAddress }, { persona: profileIdOfCircle(id), identityOf: (addr) => _peerAgent?.identityOfAddress?.(addr) ?? addr });
        if (threadId) showContactThread(threadId);
      },
    } : {}),
    // §8 — file a report against this member (goes to the circle's admins).
    onReport: async (m) => {
      const ref = m?.webid || m?.id;
      if (!ref) return;
      if (!(await reportMayReach(id, 'member', ref))) return;
      const reason = (typeof window !== 'undefined' && window.prompt) ? (window.prompt(t('circle.governance.report_reason_prompt')) ?? '') : '';
      fileCircleReport(id, 'member', ref, m?.handle || m?.realName || ref, reason).then(() => showDetail(id)).catch(() => {});
    },
  });
}

// One circle's picture opener, bound lazily: the composition is built (and cached per circle) on the first
// face that needs it, not on every render. A roster row's picture is sealed to ITS circle; a contact's to the
// pair circle — so every paint site names the circle, and this is the one way it gets the opener.
function circlePictureResolver(circleId, policy = null) {
  if (typeof circleId !== 'string' || !circleId) return null;
  return async (ref) => {
    // the circle's own policy when the caller has none at hand — its storage posture decides the composition
    const pol = policy ?? await policyStore.get(circleId).catch(() => null);
    const comp = await getCircleMediaComposition(circleId, pol).catch(() => null);
    const open = makeCirclePictureResolver(comp?.mediaGateway?.opener);
    return open ? open(ref) : null;
  };
}

// The profile-picture seal path lives ONCE in the shared module (web ≡ mobile);
// this shell only injects its identity + dev bucket + per-circle composition getter.
// `getSelfMediaComposition` memoises the owner-sealed SOURCE composition (sealed to my
// own key, opened with my self-opener — circle-INDEPENDENT). `resealMediaForCircle` is
// the injected disclosure re-sealer that turns the source into each circle's own copy.
let _selfMediaComp;
function getSelfMediaComposition() {
  if (_selfMediaComp === undefined) {
    _selfMediaComp = buildSelfMediaComposition({
      identity: circleCoreAgent?.identity, bucket: selfMediaBucket, localActor: LOCAL_ACTOR,
    }).catch(() => null);
  }
  return _selfMediaComp;
}
const resealPersonaMediaForCircle = makeResealMediaForCircle({
  getSelfComposition:   getSelfMediaComposition,
  getCircleComposition: getCircleMediaComposition,
  getPolicy:            (circleId) => policyStore.get(circleId),
});

// Wave C tail A — fan a just-appended governance/report event to the circle's members so
// the one log replicates (receivers ingest it into their own EventLog). Best-effort; the
// stable entry id is the msgId so re-delivery dedups. Injected into bindCircleGovernance.
// An open governance panel follows its circle through the agent's change feed (showGovernance), not through this.
// "A decision opened" is RENDERED from the proposal statement on the log (`governanceNotices.js`, through
// `chatRows`) — the appended `gov-notif` nudge that used to live here is retired (2-TER's rule: no write
// whose payload is derivable from an entry already on the log). `type: 'notification'` keeps its real job.
function govBroadcast(channel, circleId, statement, opts) {
  // the one shared fan (governanceAppWiring); `rawCallSkill` is read at call time
  return makeGovernanceBroadcast((...args) => rawCallSkill(...args))(channel, circleId, statement, opts);
}

// Remove a reported post/message when an admin ACTS on it (the §8 report host's `act` calls
// this for non-member targets). Best-effort; a missing op just leaves the item (the report
// still closes actioned). Members route through the governance removeMember class instead.
function removeReportedItem(circleId, targetType, targetRef) {
  return rawCallSkill('pinboard', 'deleteCircleItem', { groupId: circleId, itemId: targetRef })
    .catch(() => rawCallSkill('pinboard', 'cancelRequest', { requestId: targetRef }).catch(() => ({ ok: false })));
}

// The ONE write path for reporting anything (member · post · message) — folds the older
// `reportPost` into the §8 governance report host so every report lands as a propagated
// report event and shows in the governance panel's Reports section (Frits: unify on §8).
async function fileCircleReport(circleId, targetType, targetRef, targetLabel = null, reason = '', about = null) {
  let myWebid = '';
  try { const r = await rawCallSkill('pinboard', 'whoAmI', {}); myWebid = r?.webid ?? r?.webId ?? ''; } catch { /* */ }
  const gov = shellGovernance({ myWebid });
  try { return await gov.reports.file({ circleId, targetType, targetRef, targetLabel, reason, about }); }
  catch { return { ok: false }; }
}
// Before the reason is asked: can anyone but the member reported read it (the shared `reports.reaches`)? If not, say so
// and ask nothing; `file` refuses it too.
async function reportMayReach(circleId, targetType, targetRef, about = null) {
  let r = { ok: true };
  try { r = await shellGovernance({}).reports.reaches({ circleId, targetType, targetRef, about }); } catch { r = { ok: true }; }
  if (r?.ok === false) globalThis.alert?.(t(REPORT_NO_READER_KEY));
  return r?.ok !== false;
}

// Wave C §5 — the governance surface: open decisions (vote / admin override) + the
// admin-only "who decides" decision-class settings. Wired to the shared governance host
// (bindCircleGovernance): events ride the one EventLog, enactment routes to the real ops.
async function showGovernance(id) {
  let myWebid = '';
  try { const r = await rawCallSkill('pinboard', 'whoAmI', {}); myWebid = r?.webid ?? r?.webId ?? ''; } catch { /* */ }
  const gov = shellGovernance({ myWebid });
  rootEl.innerHTML = '';
  const back = document.createElement('button');
  back.type = 'button'; back.className = 'cc-btn cc-btn--quiet cc-governance__back'; back.textContent = circleBackLabel(id);   // back to the circle, named (it said "← ← circles": the button added an arrow to the key's)
  back.addEventListener('click', () => { showDetail(id); });
  rootEl.appendChild(back);
  const host = document.createElement('div');
  rootEl.appendChild(host);

  let govErrorKey = null;   // the line a failed vote leaves on the screen (voteFailedLine), until the next vote
  let govNoticeKey = null;  // what an admin's Enact did (enactOutcomeLine)
  const rerender = async () => {
    let ctx = { policy: {}, members: [] };
    try { ctx = await gov.getContext(id); } catch { /* empty view on read failure */ }
    const me = (ctx.members || []).find((m) => m.ref === myWebid) || null;
    const isAdmin = me?.role === 'admin';
    // Resolve subject refs to member NAMES from the real roster — the governance
    // context carries only {ref, role} (no names), so read handle/displayName from
    // listGroupMembers; unresolved falls back to the raw ref. (web ≡ mobile)
    let roster = [];
    try { roster = (await rawCallSkill('pinboard', 'listGroupMembers', { groupId: id }))?.members ?? []; } catch { /* */ }
    const nameOf = buildSubjectLabeler(roster);
    // a person is named from this roster or 'a member who has left', never the key (subjectLabelerFor, shared)
    const labelForSubject = subjectLabelerFor(roster, t);
    let view = { open: [], closed: [] };
    try { view = await gov.view(id, { labelForSubject }); } catch { /* */ }
    // §8 — the admin's open reports (member↔admin lane).
    let reports = [];
    if (isAdmin) { try { reports = (await gov.reports.list(id)).open; } catch { /* */ } }
    renderGovernancePanel(host, {
      view, t, policy: ctx.policy, isAdmin, reports, errorKey: govErrorKey, noticeKey: govNoticeKey, reportNameOf: nameOf,
      // the admin's Enact (L893): the way vote travels, through the circle's governance handle (governance.resolve is
      // the declared op its statement names); it says what it did, or why it could not
      onEnact: async (proposalId) => {
        let r = null;
        try { r = await gov.tally({ circleId: id, proposalId }); } catch (err) { r = err; }
        const line = enactOutcomeLine(r);
        govErrorKey = line.failed ? line.key : null; govNoticeKey = line.failed ? null : line.key;
        await rerender();
      },
      onDismissReport: async (reportId) => { try { await gov.reports.dismiss({ circleId: id, reportId }); } catch { /* */ } await rerender(); },
      onActReport:     async (reportId) => { try { await gov.reports.act({ circleId: id, reportId }); } catch { /* */ } await rerender(); },
      onVote: async (proposalId, choice) => {
        let vr = null;
        try { vr = await gov.vote({ circleId: id, proposalId, voter: myWebid, choice }); } catch (err) { vr = err; }
        govErrorKey = voteFailedLine(vr); govNoticeKey = null;   // a vote that did not go through says so on the screen
        await rerender();
      },
      onOverride: async (proposalId) => {
        try { await gov.override({ circleId: id, proposalId, actor: { ref: myWebid } }); } catch { /* */ }
        await rerender();
      },
      // who decides an action is a SETTING: it goes through the circle's settings rule (a proposal where the admins or
      // the circle decide settings together) and is stated on the lane, like every other setting
      onSetClass: async (action, cls) => {
        try { await changeSettingsDoor({ governance: gov, circleId: id, patch: { governance: { [action]: cls } }, actorRef: mySelfIn(id) ?? myWebid }); } catch { /* */ }
        await rerender();
      },
      // "review & remove" an equivocator: open a removeMember decision (its class applies).
      onReviewDisputed: async (ref) => {
        try { await gov.propose({ circleId: id, action: 'removeMember', subject: ref, actor: { ref: myWebid } }); } catch { /* */ }
        await rerender();
      },
    });
  };
  // an OPEN panel follows its circle: a proposal or a vote from another device paints live (the agent says a governance
  // statement in its log is a change to the circle; the phone's Decisions screen follows the same one)
  const stopFollowing = followCircleChanges({
    onCircleChanged: circleHouseholdAgent?.onCircleChanged, circleId: id, owner: host,   // one follower per panel
    onChange: () => { if (!host.isConnected) { stopFollowing(); return; } rerender().catch(() => {}); },
  });
  await rerender();
}

// §2 self-view — tap your own row → "how others see me": pick a viewer (a member /
// a stranger / an agent) and feel exactly what you expose. The sees/hides split
// re-runs the same reveal rules over MY attributes (selfViewSplit); the picked
// viewer is host state, re-rendered on each pick (the showViewAs pattern).
async function showSelfView(id) {
  const policy = (await policyStore.get(id))?.revealPolicy ?? 'pairwise';
  let myWebid = '';
  try { const r = await rawCallSkill('pinboard', 'whoAmI', {}); myWebid = r?.webid ?? r?.webId ?? ''; } catch { /* */ }
  let roster = [];
  try { roster = normalizeCircleMembers(await rawCallSkill('pinboard', 'listGroupMembers', { groupId: id })); } catch { /* */ }
  const me = roster.find((m) => m.id === myWebid) ?? { id: myWebid || null, handle: null, realName: null, released: false };
  const others = roster.filter((m) => m.id && m.id !== myWebid);
  let viewer = { kind: 'stranger' };
  const _comp = await getCircleMediaComposition(id, policy).catch(() => null);
  const resolvePicture = makeCirclePictureResolver(_comp?.mediaGateway?.opener);
  const rerender = () => renderSelfViewCard(rootEl, {
    me, members: others, viewer,
    split: selfViewSplit({ me, viewer, policy, circleId: id }),
    t,
    onPickViewer: (v) => { viewer = v; rerender(); },
    onBack: () => showDetail(id), backLabel: circleBackLabel(id),
    resolvePicture,
  });
  rerender();
}

async function showViewAs(id) {
  // F-5.1 — real member directory via the listGroupMembers op (MemberMap);
  // re-running the reveal/openness rules over it is the shared projection.
  let members = [];
  const policy = (await policyStore.get(id))?.revealPolicy ?? 'pairwise';
  let viewer = { kind: 'stranger' };
  const rerender = () => renderCircleViewAs(rootEl, {
    members, policy, viewer, t,
    onPickViewer: (v) => { viewer = v; rerender(); },
    onBack: () => showDetail(id), backLabel: circleBackLabel(id),
  });
  rerender();
  if (resolveSkill) {
    try {
      members = normalizeCircleMembers(await resolveSkill('listGroupMembers', { groupId: id }));
      if (getActiveCircle() === id) rerender();
    } catch { /* keep empty */ }
  }
}

// group admin panel (member roster + role changes + remove + announcements). Reached from
// the circle `⋯` menu. Ops are admin-gated server-side; a refusal surfaces a notice.
async function showAdmin(id) {
  hideTabBar();
  let members = [];
  let muted = [];
  let outboundShares = [];          // objective L — this circle's outbound canonical shares (Stop-sharing rows)
  let outboundCanonical = false;    // circle-level posture gate: only a `canonical` circle can revoke in place
  let busy = false;
  let notice = null;
  let outboxLine = null;            // changes handed to the main device: over a day, or not sent
  let myWebid = '';                 // whose row is mine — the role control is offered to an admin only
  let revealPolicy = 'pairwise';    // the circle's reveal ladder: what names the admin may see (the strict one until read)

  async function load() {
    revealPolicy = (await policyStore.get(id).catch(() => null))?.revealPolicy ?? 'pairwise';
    const [mem, mut, who, outbox] = await Promise.all([
      rawCallSkill('pinboard', 'listGroupMembers', { groupId: id }).catch(() => null),
      rawCallSkill('pinboard', 'listMutedPeers', {}).catch(() => null),
      rawCallSkill('pinboard', 'whoAmI', {}).catch(() => null),
      rawCallSkill('household', 'ownSpineOutbox', {}).catch(() => null),
    ]);
    outboxLine = ownSpineOutboxLine(outbox);
    myWebid = who?.webid ?? who?.webId ?? '';
    members = Array.isArray(mem?.members) ? mem.members : [];
    // the blocked list as named rows (the one projection the Blocked screen reads too): a name, never the key
    muted = buildBlockedList({ peers: Array.isArray(mut?.peers) ? mut.peers : [], entries: mut?.entries ?? [], members });   // reports moved to §8 governance Reports
    // objective L — enumerate what THIS circle has shared OUT (across the known circles) + whether its posture
    // is `canonical` (the only revocable-in-place posture). Both best-effort — a failure just hides the section.
    const out = await adminOutboundShares({
      resolveService: _circleServiceFor, fromCircleId: id, circleIds: circlesCache.map((c) => c.id),
      policy: await _circlePolicy(id).catch(() => null),
      circleNames: Object.fromEntries(circlesCache.filter((c) => c?.name).map((c) => [c.id, c.name])),
    });
    outboundShares = out.shares;
    outboundCanonical = out.revocable;
    rerender();
  }
  const rerender = () => renderCircleAdminPanel(rootEl, {
    members, muted, outboundShares, outboundCanonical, busy, notice, outboxLine, t, lang: currentLang(),
    resolvePicture: circlePictureResolver(id),
    viewerWebid: mySelfIn(id) ?? myWebid,
    revealPolicy,
    onBack: () => showDetail(id),
    // A member's own row offers LEAVING (the shared decision): the same leave the circle's tile menu runs, with its confirm.
    onLeave: () => onLeaveCircle(id, circlesCache.find((c) => c?.id === id) ?? { id }),
    // Make a member an admin, or step an admin back down. The op's `ui.confirm` declaration is what
    // puts a confirmation in front of it (the SAME gate the chat path runs — `runConfirmGate` with the
    // web dialog as presenter), carrying the consequence THIS change has: an ordinary demotion, a
    // handover of the whole circle, or one the fold will not let stand. What that consequence is comes
    // from the shared decision, not from here.
    onSetRole: async (m, control) => {
      const name = rosterRowShown(m, { viewerId: mySelfIn(id) ?? myWebid, policy: revealPolicy, t });   // the ladder, never the raw name
      const request = roleChangeConfirm({ control, name, t });
      await runConfirmGate({
        request,
        present: openCircleConfirmDialog,
        execute: async () => {
          notice = null; busy = true; rerender();
          try {
            // THE DOOR (governanceDoors.js): a role change follows this circle's settings rule; an admin stepping down
            // from their own role goes at once
            const r = await changeRoleDoor({ governance: shellGovernance({ myWebid }), callSkill: rawCallSkill, circleId: id, memberWebid: m.webid, role: control.role, actorRef: mySelfIn(id) ?? myWebid });
            notice = r.outcome === 'done' ? t(roleChangeNoticeWords(r.result, control).key, { name }) : t(doorNoticeKey(r, { proposed: 'circle.admin.role_proposed' }), { name });
          } catch { notice = t('circle.admin.refused'); }
          busy = false; await load();
        },
      });
    },
    // objective L — "Stop sharing": revoke ONE canonical share in place (rotate key + ACP-revoke). Reuses the
    // same revoke path the /unshareitem slash uses (unshareItemFromCircle → revokeItemShare). Since a
    // shared-ref carries no per-recipient list, we drop the pointer + rotate to the remaining origin roster.
    onStopShare: async (s) => {
      if (!s?.itemId) return;
      notice = null; busy = true; rerender();
      const r = await unshareItemFromCircle({ itemId: s.itemId, fromCircleId: id, toCircleId: s.toCircleId, wholeShare: true })
        .catch((cause) => ({ ok: false, error: cause?.message ?? 'unknown' }));
      const w = stopShareWords(r, s);
      notice = t(w.key, w.params);
      busy = false; await load();
    },
    onUnmute: async (key) => {
      try { await rawCallSkill('pinboard', 'unmutePeer', key.startsWith('webid:') ? { peerWebid: key.slice(6) } : { peerStableId: key }); } catch { /* */ }
      // (the circle view re-resolves its hide set at the next circle open — loadRoster does it)
      await load();
    },
    // a confirm first, as making someone an admin has (the op's own `ui.confirm`): a removal is one tap from a list
    onRemove: (m) => runConfirmGate({ request: removeMemberConfirm({ name: rosterRowShown(m, { viewerId: mySelfIn(id) ?? myWebid, policy: revealPolicy, t }), t }), present: openCircleConfirmDialog, execute: async () => {
      notice = null; busy = true; rerender();
      let removed = false; let r = null;
      try {
        // THE DOOR (governanceDoors.js): a removal goes through this circle's rule for removing. Where any admin may,
        // it is done at once (governance enacts the whole removal, `removeCircleMember`, and leaves its trail); where
        // the circle decides together, a proposal opens and nobody is removed yet.
        const name = rosterRowShown(m, { viewerId: mySelfIn(id) ?? myWebid, policy: revealPolicy, t });
        r = await removeMemberDoor({ governance: shellGovernance({ myWebid }), circleId: id, memberWebid: m.webid, actorRef: mySelfIn(id) ?? myWebid });
        removed = r.outcome === 'done';
        notice = t(doorNoticeKey(r, { done: 'circle.admin.removed', proposed: 'circle.admin.remove_proposed' }), { name });
      } catch { notice = t('circle.admin.refused'); }
      // objective L — auto-revoke: on a SUCCESSFUL removal, rotate this circle's outbound canonical shares away
      // from the departing member (reuses revokeAllForMember → revokeItemShare). BEST-EFFORT — a revoke failure
      // must NOT block the removal; surface a count notice instead.
      //
      // `remainingRecipients` is deliberately NOT computed here any more (story 1.6). It used to be "the
      // remaining MEMBERS' sealing keys", which rotated the key away from every unrelated OUT-OF-CIRCLE
      // grantee as collateral. The enforcement now derives the precise base itself — every current key-holder
      // MINUS the departing member — so omitting it is what keeps those grantees' access intact. One audience
      // rule, in the shared enforcement, instead of a roster-only copy here.
      if (removed && m.webid) {
        try {
          const res = await revokeAllForMember({
            resolveService: _circleServiceFor,
            enforcementFor: _shareEnforcementFor,
            policyOf: _circlePolicy,
            fromCircleId: id,
            circleIds: circlesCache.map((c) => c.id),
            recipient: m.webid,
          });
          const w = memberRevokeWords(res);
          notice = afterRemovalNotice(r, notice, w ? t(w.key, w.params) : null);
        } catch { /* best-effort — the removal already succeeded, never block it */ }
      }
      busy = false; await load();
    } }),
    onAnnounce: async (text) => {
      notice = null; busy = true; rerender();
      try {
        const r = await rawCallSkill('pinboard', 'postAnnouncement', { groupId: id, text });
        notice = r?.error ? t('circle.admin.refused') : t('circle.admin.announced');
      } catch { notice = t('circle.admin.refused'); }
      busy = false; rerender();
    },
  });
  rerender();
  load();
}

async function showSettings(id) {
  let working = await policyStore.get(id);
  // the policy as it was when the screen opened: a proposal carries only what changed from it (`policyPatch`)
  let entryPolicy = working;
  // Settings consensus rides GOVERNANCE (the changePolicy action on the log) — the localStorage
  // proposal side-store is retired. One handle serves the pending list, the propose, and (via the
  // wired setPolicy enactor) the apply-on-approval; approvals cross devices because the events fan.
  let myWebid = '';
  try { const r = await rawCallSkill('pinboard', 'whoAmI', {}); myWebid = r?.webid ?? r?.webId ?? ''; } catch { /* */ }
  // The roster, for one question: may THIS viewer's Save count? (an admin's statement is folded, a member's dropped)
  let settingsRoster = [];
  try { const r = await rawCallSkill('pinboard', 'listGroupMembers', { groupId: id }); settingsRoster = Array.isArray(r?.members) ? r.members : []; } catch { /* fail closed: greyed */ }
  const gov = shellGovernance({ myWebid });
  // §4 storage-policy bridge — remember the pod tier at entry so Save only pushes
  // to pinboard when the admin actually changed it; a failed push (admin-only / the
  // one-way downgrade guard / a centralised tier missing its groupPodUri) is
  // surfaced as a note but never blocks the local policy save.
  const baselinePod = working?.pod;
  let storageNote;
  // the ONE decision-table gate, asked of the rule IN FORCE (what the screen opened with), never the edited copy
  const consensusActive = () => settingsSaveNeedsProposal({ inForce: entryPolicy, edited: working, members: settingsRoster });
  // load pending proposals so the banner can surface the count of
  // outstanding "waiting on N admins" approvals on settings entry — folded off the LOG, so a
  // proposal raised on another admin's device shows here too.
  let pending = [];
  try { ({ proposals: pending } = await openPolicyProposals(gov, id)); } catch { /* */ }
  // what this viewer's Save is: an admin's save, or a member's proposal ("Stel voor") the admins decide
  const saveCtl = policySaveControlFor({ members: settingsRoster, myRef: mySelfIn(id) ?? myWebid });
  const asProposal = () => saveCtl.propose === true || consensusActive();
  // the open proposal's state under the fields: "proposed by … · waiting on …" (the shared projection, by the roster's names)
  // an admin answers an open proposal here, under the fields (the same governance vote as the Governance screen)
  const answerFor = () => {
    const a = policyProposalForAdmin({ proposals: pending, roster: settingsRoster, myRef: mySelfIn(id) ?? myWebid });
    if (!a) return null;
    const answer = async (choice) => {
      try { await gov.vote({ circleId: id, proposalId: a.proposalId, choice }); } catch { /* it stays open; the note says so */ }
      try { working = await policyStore.get(id); entryPolicy = working; } catch { /* keep the form */ }
      try { ({ proposals: pending } = await openPolicyProposals(gov, id)); } catch { /* */ }
      refreshLauncherProposals.now(id);
      rerender();
    };
    return { text: t('circle.settings.proposal_from', { who: a.who, what: policyChangeText(a.changes, t) }), onAccept: () => answer('yes'), onDecline: () => answer('no') };
  };
  const pendingNote = () => {
    if (pending.length === 0) return consensusActive() ? t('circle.settings.pending') : undefined;
    const lines = policyProposalNote({ proposals: pending, roster: settingsRoster }).map((l) => t(l.key, l.params));
    return lines.length ? lines.join(' ') : t('circle.settings.pending');
  };
  // B · consent-card — the recipe reviewed in the consent card (cached between review + Agree so the loaded
  // recipe is reused for apply, avoiding a second load/verify round-trip).
  let _reviewedRecipe = null;

  // D / consumer-switch — the settings header is now sourced from the
  // manifest PAGE projection.  renderWeb(basisManifest) projects the
  // `settings` op's `surfaces.page` into pages[]; pageForOp selects it and its
  // labelKey → t() drives the header label (invariant #4 — the manifest is the
  // source of truth for surfaces; no more hardcoded tr('circle.settings.title')).
  const settingsPage = pageForOp(basisManifest, 'settings');

  // the person's own part of the page (circleOwnSettings.js): their override, saved at once by its row
  let ownOverride = null;
  try { ownOverride = (await overrideStore.get(id)) ?? null; } catch { ownOverride = null; }
  const ownOpenFolds = new Set();   // the own part's folds the person opened, kept across the repaint a switch makes
  const rerender = () => renderCircleSettings(rootEl, {
    saveControl: saveCtl,
    ownOverride,
    ownOpenFolds,
    onSetOwn: async (key, on) => {
      try { ownOverride = await overrideStore.update(id, circleOwnPatch(key, on, ownOverride)); _openOverride = ownOverride; } catch { /* the row shows what is held */ }
      rerender();
    },
    policy: working,
    t,
    // Display theme — the SAME per-device preference "Mijn gegevens" shows, surfaced here too because this
    // is where people look for it. `onSetTheme` persists + stamps live and rerenders the app (defined above).
    themePref: getThemePref(),
    onSetTheme: (v) => { if (setThemePref(v)) rerender(); },
    // the projected PAGE surface drives the header label (labelKey via t).
    settingsPage,
    // Phase 4 §9 — the manifest-declared Connection & transport controls + the device transport
    // state the `enabledWhen` fold reads (relay availability greys the private-DM toggle under
    // pod-only). Device-scoped controls dispatch as built-ins via onControl (the settings/relay ops).
    controls: settingsControlsFromManifest(basisManifest),
    transport: currentTransportState(),
    onControl: async (opId, args) => {
      if (opId === 'set-relay') {
        const r = await applyRelayUrl(args?.clear ? '' : String(args?.url ?? ''));
        if (!r?.ok) storageNote = t('circle.mydata.relay_hint');
      } else if (opId === 'transport-mode') {
        applyTransportMode(args?.mode);
      }
      rerender();
    },
    // the merged manifest sources drive the settings form + the per-skill freedom matrix.
    sources: circleBaseSources,
    saveLabel: saveCtl.propose ? t(saveCtl.labelKey) : consensusActive() ? t('circle.settings.send_proposal') : undefined,
    pendingNote: pendingNote() || null, storageNote: storageNote || null,   // each where the layout puts it
    proposalAnswer: answerFor(),
    // OBJ-2 — paired devices (no-pod sync). Only wired when the agent exposes the household
    // sync hooks; add/remove persist + return the updated roster (the panel re-draws itself).
    householdSelfAddr:     circleHouseholdAgent?.householdSelfAddr ?? null,
    householdPeers:        circleHouseholdAgent?.listHouseholdPeers?.(id) ?? [],   // THIS circle's roster
    onAddHouseholdPeer:    typeof circleHouseholdAgent?.pairWithPeer === 'function'
      ? (addr) => circleHouseholdAgent.pairWithPeer(id, addr)        // mutual + per-circle: pair into THIS circle
      : (typeof circleHouseholdAgent?.addCirclePeer === 'function'
        ? (addr) => circleHouseholdAgent.addCirclePeer(id, addr) : undefined),
    onRemoveHouseholdPeer: typeof circleHouseholdAgent?.removeHouseholdPeer === 'function'
      ? (addr) => circleHouseholdAgent.removeHouseholdPeer(id, addr) : undefined,
    onChange: (patch) => { working = mergeCirclePolicy(working, patch); rerender(); },
    // Theme B — the guided-setup chatbot: walk the basics, then pre-fill these
    // fields (the user still reviews + Saves). Template is remote-loadable; bundled fallback.
    onGuidedSetup: () => openGuidedSetupPanel({
      onDone: (patch) => { working = mergeCirclePolicy(working, patch); rerender(); },
    }),
    // B · consent-card — REVIEW an authored recipe BEFORE applying: load + build the review model (what it
    // would enable + the opt-outable caps). Nothing is persisted here; circleSettings shows the consent card.
    // The loaded recipe is cached so Agree reuses it (no double-load, no divergence).
    onReviewRecipe: async (source) => {
      const res = await loadRecipeForReview({
        source, sources: circleBaseSources, policy: working,
        fetch: circleAuthedFetch || (typeof globalThis.fetch === 'function' ? globalThis.fetch : undefined),
      });
      if (!res.ok) return { ok: false, message: t('circle.recipeApply.error') };
      _reviewedRecipe = { source, recipe: res.recipe, model: res.model };
      return { ok: true, model: res.model, recipe: res.recipe };
    },
    // B · consent-card — AGREE: apply the REVIEWED recipe with the user's declined optional caps. All-or-
    // nothing through the SAME store + gate (applyReviewedRecipe → applyRecipeToCircle → policyStore.update);
    // the declined caps become this member's `capabilityOptOuts` via the existing override-store seam, so the
    // gate's effective set = the recipe allowlist MINUS the declined optional caps. No bypass, no fork.
    onApplyRecipe: async (source, { declinedKeys = [], recipe, model } = {}) => {
      const reviewed = (_reviewedRecipe && _reviewedRecipe.source === source) ? _reviewedRecipe : null;
      const useRecipe = recipe ?? reviewed?.recipe;
      const useModel  = model  ?? reviewed?.model;
      if (!useRecipe || !useModel) return t('circle.recipeApply.error');
      const res = await applyReviewedRecipe({
        circleId: id, recipe: useRecipe, model: useModel, declinedKeys,
        // the recipe's settings are stated to the circle, as a settings save is (web and phone alike)
        sources: circleBaseSources, policyStore: statingPolicyStore(policyStore, circlePolicyLane),
        // Record the member's declined optional caps as capabilityOptOuts (the seam the gate honours).
        recordOptOuts: (optOuts) => overrideStore.update(id, { capabilityOptOuts: optOuts }),
      });
      if (!res.ok) return t('circle.recipeApply.error');
      _reviewedRecipe = null;
      // The recipe is now persisted; sync the edit buffer + redraw so the toggles reflect it.
      working = res.policy;
      rerender();
      return t('circle.recipeApply.applied');
    },
    onBack: () => showDetail(id), backPlace: circleBackPlace(id),
    onSave: async () => {
      if (!asProposal()) {
        // Save says what happened (the walk: it said nothing). The policy save is not an op — a local store and the
        // governance lane — so the act strip is told by hand; everything through the waist is told by the wrap.
        // The settings go on the governance lane as a signed statement (every member, and whoever joins later, catches
        // it up) and are written here only when that statement went out: a save the circle never got is not a save.
        const saved = await actState.track({ appOrigin: 'basis', opId: 'circle-settings-save' },
          saveCircleSettings({ lane: circlePolicyLane, circleId: id, policy: working }));
        if (!saved?.ok) { storageNote = t('circle.settings.not_stated'); rerender(); return; }   // stay: try again
        // §4 storage-policy bridge — when the pod tier changed, drive pinboard's
        // authoritative circle storage policy. The skill owns admin-gating + the
        // one-way guard; on failure we keep the local save and show a note.
        if (working?.pod !== baselinePod && typeof rawCallSkill === 'function') {
          const res = await pushCircleStoragePolicy({
            callSkill: rawCallSkill, circleId: id, pod: working.pod, groupPodUri: working.groupPodUri,
          });
          if (!res.ok) {
            const key = `circle.settings.storage_err.${res.error}`;
            const msg = t(key);
            storageNote = (msg && msg !== key) ? msg : t('circle.settings.storage_err.generic');
            rerender();
            return;   // stay on settings so the admin sees why the tier didn't take
          }
        }
        showDetail(id);
        return;
      }
      // A member's change, or an admin's under multi-admin consensus → a GOVERNANCE proposal (changePolicy) on the
      // log: it fans to the admins, they answer it in the governance panel, and on approval the wired setPolicy
      // enactor applies the patch + broadcasts the committed policy. It is signed as this device's self in the circle.
      // only what changed (applied over the policy as it is when an admin accepts it); nothing changed → nothing to propose
      const patch = policyPatch(entryPolicy, working);
      if (Object.keys(patch).length === 0) { showDetail(id); return; }
      // the governance handle tells the act strip (governanceActs.js): it says the proposal was sent and what it changes,
      // as the screen closes on it; not sent → the strip says it failed, and the screen stays
      const sent = await proposePolicyChange(gov, { circleId: id, patch, asMember: saveCtl.propose === true })
        .catch((err) => ({ ok: false, error: String(err?.message ?? err) }));
      if (!sent?.ok) { rerender(); return; }
      try { ({ proposals: pending } = await openPolicyProposals(gov, id)); } catch { /* */ }
      // refresh the launcher's voorstellen badge map so the
      // tile reflects the new pending count on the next launcher visit.
      refreshLauncherProposals.now(id);
      showDetail(id);
    },
  });
  rerender();
}

// ── START THIS DEVICE OVER FROM YOUR PHRASE (L1115) ─────────────────────────────────────────────────────────────
// The second door on the start-failure notice (after "Try again"). The order is the shared one (startOver.js): the
// phrase first and checked IN THIS RUN, the confirm in words, then mark, clear, restore without an agent, unmark; then a
// fresh start of the app. The page always opens on a FRESH load, before the boot opens a single store: a database this
// tab already holds cannot be deleted (no store here closes on `versionchange`), so the door only asks for the page
// (`START_OVER_PAGE_KEY`, a per-tab view choice that clears nothing) and reloads.
const START_OVER_PAGE_KEY = storageName('startOverPage');
const START_OVER_MARK_KEY = `${storageName('vaultOwnerRoot')}${START_OVER_PENDING_KEY}`;
function openStartOverPage() {
  try { window.sessionStorage.setItem(START_OVER_PAGE_KEY, '1'); } catch { /* the page opens on this load only */ }
  window.location.reload();
}

// THE LOCK SCREEN (the browser lock): painted at an open when the person locked their Basis in this browser, before
// the agent exists, so nothing of theirs is behind it. One field, the wrong-code line, and the way out of a forgotten
// code (the start-over page). The shell paints and passes what was typed; `openKeyDoorAtBoot` asks, the door decides.
// "Opening" is painted, and the browser given a frame to show it, BEFORE the slow derivation blocks the page.
function keyDoorLockScreen() {
  const root = document.getElementById('circle-root') ?? document.body;
  const el = (tag, attrs = {}, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); n.append(...kids); return n; };
  const said = el('p', { role: 'alert', class: 'lock-screen__said', 'data-testid': 'lock-said' });
  // autocomplete off (best effort, browsers differ): a code the browser saved and fills in undoes the lock
  const field = el('input', { type: 'password', class: 'lock-screen__field', autocomplete: 'off', 'aria-label': t('circle.lock.field'), 'data-testid': 'lock-field' });
  const open = el('button', { type: 'submit', class: 'cc-btn cc-btn--primary', 'data-testid': 'lock-open' }, t('circle.lock.open'));
  const forgot = el('button', { type: 'button', class: 'cc-btn cc-btn--link', 'data-testid': 'lock-forgot' }, t('circle.lock.forgot'));
  forgot.addEventListener('click', () => openStartOverPage());
  const form = el('form', { class: 'lock-screen__form' }, el('label', {}, t('circle.lock.field'), field), open, said);
  const page = el('section', { class: 'lock-screen', 'data-testid': 'lock-screen' }, el('h2', {}, t('circle.lock.title')), form, forgot);
  let answer = null;
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!answer) return;
    const give = answer; answer = null;
    open.disabled = true; said.textContent = t('circle.lock.opening');
    const typed = field.value;
    requestAnimationFrame(() => setTimeout(() => give(typed), 0));
  });
  root.replaceChildren(page);
  return {
    ask: ({ wrong }) => new Promise((resolve) => {
      answer = resolve; open.disabled = false;
      said.textContent = wrong ? t('circle.lock.wrong') : '';
      if (wrong) field.value = '';
      field.focus();
    }),
    close: () => page.remove(),
  };
}
// The clear takes only what is Basis's by name (basisStorageNames.js): the origin is shared with the public site and the
// toolbox screen pages. A delete another tab blocks fails the start-over with 'blocked' ("close the other tabs").
async function wipeThisBrowser() {
  await wipeKeyValueStorage(window.localStorage, START_OVER_MARK_KEY, { isOurs: isBasisStorageKey });
  try { await wipeKeyValueStorage(window.sessionStorage, START_OVER_MARK_KEY, { isOurs: isBasisStorageKey }); } catch { /* none */ }
  // `canClearThisBrowser` made sure the databases can be listed: a per-circle store is found only through the listing
  const listed = ((await globalThis.indexedDB.databases()) ?? []).map((d) => d?.name).filter(isBasisDatabase);
  await deleteDatabases(globalThis.indexedDB, [...new Set([...listed, ...BASIS_DB_NAMES])]);
}
// Before anything is touched: a browser that cannot list its databases would leave the per-circle stores behind, sealed
// under a key that is gone, so the start-over stops with a word instead.
async function canClearThisBrowser() {
  return typeof globalThis.indexedDB?.databases === 'function' ? { ok: true } : { ok: false, code: 'cannot-list' };
}
// The removal's clear: the start-over's, and what a removal also takes from a browser (the pod sign-in, the service
// workers with their push subscription, the caches: browserRemoval.js).
async function wipeThisBrowserForRemoval() {
  await wipeThisBrowser();
  await removeBrowserExtras({ localStorage: window.localStorage, sessionStorage: window.sessionStorage, serviceWorker: globalThis.navigator?.serviceWorker ?? null, caches: globalThis.caches ?? null });
}
// The one tap at the start before a removal clears (a mark is plain text: one nobody asked for clears nothing alone).
function askRemoveAtStart() {
  const root = document.getElementById('circle-root') ?? document.body;
  return new Promise((resolve) => {
    // another tab answered first: start again here, with the mark as that answer left it, and say so after the reload
    const onOther = (e) => { if (e?.data === 'remove-decided') { rememberRemoveAnsweredElsewhere(ANSWERED_ELSEWHERE); window.location.reload(); } };
    try { tabsChannel()?.addEventListener('message', onOther); } catch { /* this tab only */ }
    const page = document.createElement('section');
    page.className = 'start-over';
    page.dataset.testid = 'remove-at-start';
    const h = document.createElement('h2');
    h.textContent = t('circle.remove_everything.confirm_title');
    const p = document.createElement('p');
    p.textContent = t('circle.remove_everything.at_start');
    const button = (key, cls, yes) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `cc-btn ${cls}`;
      b.dataset.testid = yes ? 'remove-at-start-yes' : 'remove-at-start-no';
      b.textContent = t(key);
      b.addEventListener('click', () => {
        try { tabsChannel()?.removeEventListener('message', onOther); } catch { /* this tab only */ }
        page.remove(); resolve(yes);
      });
      return b;
    };
    page.append(h, p, button('circle.remove_everything.confirm_yes', 'cc-btn--danger', true), button('circle.remove_everything.confirm_no', 'cc-btn--quiet', false));
    root.append(page);
  });
}
// THE START'S ANSWER ANOTHER TAB DECIDED: this tab's "keep it" came after the other's clear began, its "remove" found
// the mark gone (the other kept it, or removed it and was done), or the other's answer reloaded it while it asked. The
// tab then starts as that answer left the device, and says so once: a person who chose one thing is not left to find
// out that the other happened. Kept for the one reload in this tab's session storage (a removal's clear empties it, so
// the boot takes it before anything is cleared).
const REMOVE_ANSWERED_KEY = storageName('removeAnsweredElsewhere');
function rememberRemoveAnsweredElsewhere(code) {
  try { window.sessionStorage.setItem(REMOVE_ANSWERED_KEY, String(code)); } catch { /* not said after the reload */ }
}
function takeRemoveAnsweredElsewhere() {
  try { const code = window.sessionStorage.getItem(REMOVE_ANSWERED_KEY); window.sessionStorage.removeItem(REMOVE_ANSWERED_KEY); return code || null; } catch { return null; }
}
function sayRemoveAnsweredElsewhere(code) {
  const root = document.getElementById('circle-root') ?? document.body;
  const words = removeAnsweredWords(code);
  return new Promise((resolve) => {
    const page = document.createElement('section');
    page.className = 'start-over';
    page.dataset.testid = 'remove-answered-elsewhere';
    const h = document.createElement('h2');
    h.textContent = t('circle.remove_everything.title');
    const p = document.createElement('p');
    p.setAttribute('role', 'status');
    p.textContent = t(words.say);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cc-btn cc-btn--primary';
    b.dataset.testid = 'remove-answered-elsewhere-go-on';
    b.textContent = t(words.button);
    b.addEventListener('click', () => { page.remove(); resolve(); });
    page.append(h, p, b);
    root.append(page);
  });
}
// A removal of everything that did not finish at this start: what to do, in words; the mark stays, so it goes on by itself.
function showRemoveNotFinished(code) {
  const root = document.getElementById('circle-root') ?? document.body;
  const page = document.createElement('section');
  page.className = 'start-over';
  page.dataset.testid = 'remove-not-finished';
  const h = document.createElement('h2');
  h.textContent = t('circle.remove_everything.title');
  const p = document.createElement('p');
  p.setAttribute('role', 'alert');
  p.textContent = t(code === 'blocked' ? 'circle.remove_everything.blocked' : 'circle.remove_everything.retry');
  page.append(h, p);
  root.replaceChildren(page);
}
function showStartOver({ mark = null } = {}) {
  const root = document.getElementById('circle-root') ?? document.body;
  const markerVault = markerVaultOver(window.localStorage);
  const rootKeyStore = () => pickRootKeyStore({ fallbackVault: makeBrowserVault(storageName('vaultOwnerRoot')) });
  const el = (tag, attrs = {}, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (k === 'onclick') n.addEventListener('click', v); else n.setAttribute(k, v); } for (const c of kids) n.append(c); return n; };
  const said = el('p', { role: 'alert', class: 'start-over__said' });
  const box = el('textarea', { rows: '4', class: 'start-over__phrase', 'aria-label': t('circle.start_over.phrase_label'), autocomplete: 'off', spellcheck: 'false' });
  const page = el('section', { class: 'start-over', 'data-testid': 'start-over' },
    el('h2', {}, t('circle.start_over.button')),
    el('p', {}, t(mark ? 'circle.start_over.resumed' : 'circle.start_over.lede')),
    box, said);
  const go = el('button', { type: 'button', class: 'cc-btn cc-btn--primary', 'data-testid': 'start-over-check', onclick: async () => {
    said.textContent = '';
    page.querySelector('.start-over__confirm')?.remove();
    const checked = await checkPhraseForThisDevice(box.value, { rootKeyStore: rootKeyStore(), markerVault, markFingerprint: mark?.fingerprint ?? null });
    if (!checked.ok) { said.textContent = t(`circle.start_over.error_${checked.code === 'other-phrase' ? 'other_phrase' : 'invalid'}`); return; }
    // the confirm in words: what is lost, what comes back, what stays; and, when this device could not name its own
    // root, that it cannot check the phrase is its own. Nothing is cleared before it.
    const confirm = el('div', { class: 'start-over__confirm' },
      el('h3', {}, t('circle.start_over.confirm_title')),
      el('p', {}, t('circle.start_over.confirm_body')),
      ...(checked.known ? [] : [el('p', { class: 'start-over__unknown' }, t('circle.start_over.confirm_unknown'))]),
      el('p', {}, t('circle.start_over.web_stays')),
      el('button', { type: 'button', class: 'cc-btn cc-btn--danger', 'data-testid': 'start-over-yes', onclick: async () => {
        said.textContent = t('circle.start_over.working');
        const r = await startDeviceOver({
          phrase: checked.phrase, fingerprint: checked.fingerprint, markerVault, canClear: canClearThisBrowser, wipe: wipeThisBrowser,
          restore: (p) => restorePhraseWithoutAgent({ mnemonic: p, rootKeyStore: rootKeyStore(), chatVault: makeBrowserVault(storageName('vaultChatId')), markerVault: makeBrowserVault(storageName('vaultOwnerRoot')) }),
        }).catch(() => ({ ok: false, code: 'storage' }));
        if (r.ok) { window.location.reload(); return; }
        said.textContent = t({ blocked: 'circle.start_over.error_blocked', 'cannot-list': 'circle.start_over.error_cannot_list' }[r.code] ?? 'circle.start_over.error_storage');
      } }, t('circle.start_over.confirm_yes')),
      el('button', { type: 'button', class: 'cc-btn cc-btn--quiet', onclick: () => { confirm.remove(); said.textContent = t('circle.start_over.not_confirmed'); } }, t('circle.start_over.confirm_no')));
    page.append(confirm);
  } }, t('circle.start_over.submit'));
  // Cancel. With no start-over under way: back to the app, nothing changed. With one cut short (any mark: a stop inside
  // the clear leaves no sure sign how far it got): say first that this device may already be cleared and may start as a
  // NEW identity; on yes the mark goes and nothing more is cleared. What Cancel asks is `cancelStartOverAsks`'s.
  const back = el('button', { type: 'button', class: 'cc-btn cc-btn--quiet', 'data-testid': 'start-over-cancel', onclick: async () => {
    if (!cancelStartOverAsks(mark)) { window.location.reload(); return; }
    page.querySelector('.start-over__cancel')?.remove();
    page.append(el('div', { class: 'start-over__cancel' },
      el('h3', {}, t('circle.start_over.cancel_cleared_title')),
      el('p', {}, t('circle.start_over.cancel_cleared_body')),
      el('button', { type: 'button', class: 'cc-btn cc-btn--danger', 'data-testid': 'start-over-cancel-yes', onclick: async () => { await cancelStartOver(markerVault).catch(() => {}); window.location.reload(); } }, t('circle.start_over.cancel_cleared_yes')),
      el('button', { type: 'button', class: 'cc-btn cc-btn--quiet', onclick: (e) => e.currentTarget.parentElement.remove() }, t('circle.start_over.cancel_cleared_no'))));
  } }, t('circle.start_over.confirm_no'));
  page.append(go, back);
  root.replaceChildren(page);
}

// Was an enrol offer waiting when this boot started? Read before anything can consume it: a ceremony with an offer
// waiting was an ADD, and the restore-finish flow ("your circles are not here") is not for it.
let offerPendingAtBoot = false;

// App language: a persisted user choice (the Mij toggle) wins over the device locale; localStorage is the pre-boot
// cache of app.lang. Before the boot's first paint — the start-over page (L1115) paints before the rest of the boot too.
async function initAppLocale() {
  let stored = null; try { stored = localStorage.getItem(storageName('language')); } catch { /* no storage */ } // pre-boot cache of app.lang
  await initLocalisation({ lng: (stored === 'nl' || stored === 'en') ? stored : detectDeviceLang() });
}

async function boot() {
  armStartLine();   // the start's logo goes after a while even if no screen says so
  // FIRST OF ALL (L1115): a start-over cut short, or the start-over page asked for, opens its phrase page before anything
  // reads or opens a store. A mark clears nothing by itself: the phrase is asked again.
  try {
    let mark = await readStartOverMark(markerVaultOver(window.localStorage));
    let answeredElsewhere = takeRemoveAnsweredElsewhere();   // before a clear empties this tab's session storage
    // REMOVE EVERYTHING FROM THIS DEVICE, asked in Settings: the clear runs here, before anything opens a store, and the
    // start goes on as a first start. Not finished (another tab holds a database): said, and the next start tries again.
    if (isRemoveMark(mark)) {
      await initAppLocale().catch(() => {}); leaveStartLine();
      const markerVault = markerVaultOver(window.localStorage);
      // every tab of this browser answers in turn (a Web Lock): a "keep it" here cannot take the mark from under a clear
      // another tab began, and a "remove" re-reads after a keep elsewhere
      const exclusive = removalTurns(globalThis.navigator?.locks ?? null);
      // a clear that began and did not finish is not asked again: it goes on
      if (!removeClearBegan(mark) && !(await askRemoveAtStart())) {
        const kept = await cancelRemoveEverything(markerVault, { exclusive });
        // another tab began the clear meanwhile: start again, which finishes it, and say so after the reload
        if (!kept.kept) { rememberRemoveAnsweredElsewhere(kept.code ?? 'clearing'); window.location.reload(); return; }
        tellOtherTabsRemoveDecided();
      } else {
        // the finish reads the mark again (another tab may have kept it meanwhile): nothing asked any more = a start; a
        // re-read that fails is not finished, said
        const gone = await finishRemoveEverythingAtBoot({ mark, markerVault, canClear: canClearThisBrowser, wipe: wipeThisBrowserForRemoval, exclusive });
        if (gone.ran && !gone.ok) { showRemoveNotFinished(gone.code); return; }
        if (gone.ran) tellOtherTabsRemoveDecided();
        if (gone.code === ANSWERED_ELSEWHERE) answeredElsewhere = gone.code;
      }
      mark = null;
    }
    if (answeredElsewhere) { await initAppLocale().catch(() => {}); leaveStartLine(); await sayRemoveAnsweredElsewhere(answeredElsewhere); }
    let asked = false;
    try { asked = window.sessionStorage.getItem(START_OVER_PAGE_KEY) === '1'; window.sessionStorage.removeItem(START_OVER_PAGE_KEY); } catch { /* no page asked */ }
    if (mark || asked) { await initAppLocale().catch(() => {}); leaveStartLine(); showStartOver({ mark }); return; }
  } catch { /* the ordinary boot */ }
  // THE KEY DOOR, next (the browser lock): built ONCE here and asked before anything else starts. A locked door paints
  // the lock screen and the boot waits for the person's secret: no relay socket, no sync, no store opened before it.
  // The same door, open, is the agent's (an opened door's key lives in that one object).
  keyDoor = pickRootKeyStore({ fallbackVault: makeBrowserVault(storageName('vaultOwnerRoot')) });
  try {
    if ((await keyDoor.status()) === 'locked') {
      await initAppLocale().catch(() => {});
      leaveStartLine();
      const screen = keyDoorLockScreen();
      await openKeyDoorAtBoot(keyDoor, { askSecret: screen.ask });
      screen.close();
    }
    appLockOn = (await keyDoor.status()) === 'unlocked' && typeof keyDoor.setLock === 'function';
    listenForOtherTabsLocking();
  } catch (e) { console.warn(`[key door] could not be asked at the start: ${e?.message ?? e}`); }
  // THE SIGNATURE CHECK: WebCrypto's batch behind the one strict rule, after its self-test (the vectors, an honest and a
  // tampered signature); a browser without Ed25519 in WebCrypto keeps tweetnacl. Reads then check ahead in one batch.
  try { const eq = await installWebSignatureEquation(globalThis.crypto?.subtle); console.info(`[security] signature equation: ${eq.ok ? eq.name : `tweetnacl (${eq.reason})`}`); } catch { /* tweetnacl stays */ }
  try { offerPendingAtBoot = !!(await pendingEnrollOffer(window.localStorage)); } catch { offerPendingAtBoot = false; }
  // ── THE FIRST AWAITED ACT: finish a ceremony's clear, if one is owed ──────────────────────────────────
  // The add-a-device ceremony (and the owner-root restore) leaves a `forget-pending` note in the vault, and
  // this is where it is read. It must come before ANY store is touched: the IndexedDB backend opens lazily,
  // so a constructed store is not yet a connection — but a store that has been READ is, and a database with
  // an open connection refuses to be deleted. The marker is removed only when every drop succeeded, so a
  // blocked delete (another tab) simply tries again on the next boot rather than losing the fact silently.
  try {
    const forgot = await runPendingForget({
      markerVault: markerVaultOver(window.localStorage),
      shell: webForgetAdapter(),
    });
    if (forgot.ran) {
      console.info(`[enrol] forgot the throwaway self: ${forgot.stores} store(s), ${forgot.keys} key(s)`
        + `${forgot.failed ? `, ${forgot.failed} refused — the note stays, the next start tries again` : ''}`);
    }
  } catch { /* a clear that cannot run never blocks a boot */ }

  // THE DEVICE LOG IS DURABLE (the content re-root's first slice): hydrate the persisted snapshot before
  // anything appends, then late-bind the debounced save. Without this every reload wiped the log and the
  // legacy chat store quietly stayed the real record — the inverse of the decided hierarchy. Best-effort:
  // a blocked IndexedDB degrades to the old in-memory behaviour, never a broken boot.
  // Hydration happens INSIDE the agent now, at the first moment the content key exists — see the note
  // there. Reading it here, before that, handed back a sealed envelope and started the log empty on
  // every reload. The shell's job is the storage; when to read it is the agent's.
  const deviceLogIo = backendSnapshotIo(sealedLocalBackend(pickWebBackend(storageName('deviceLog')), { scope: storageName('deviceLog') }));
  rootEl = document.getElementById('circle-root');
  tabBarEl = document.getElementById('circle-tabbar');
  // IS THIS TAB THE BUILD THE SITE SERVES? A page never updates itself: on 2026-09-19 a laptop ran the build from
  // before the fix that made the phone's messages visible, while the site served the fix. Checked now and every time
  // the tab regains focus; when the site is ahead, a bar at the top says so with one action. A dev build never nags.
  if (APP_VERSION) {
    const versionUrl = `${window.location.pathname.replace(/[^/]*$/, '')}version.json`;   // beside the app, whatever path it lives under
    const watch = createVersionWatch({
      running: APP_VERSION, versionUrl,
      onUpdate: ({ served }) => renderUpdateBar(document.body, { served, t, onReload: () => window.location.reload() }),
    });
    watch.check().catch(() => {});
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') watch.check().catch(() => {}); });
  }
  // A LEAVING PAGE WRITES WHAT IS WAITING. The stores save behind a short debounce; a reload or a closed tab inside
  // that window lost the change (an appointment added and the tab closed at once — a tester's first move). Hidden is
  // the last moment a page is sure to get on a phone's browser; pagehide covers a reload and a closed tab.
  // The person's copy on their pod too (the history mirror writes every two seconds): one shared act, `flushOnLeave`.
  const leave = () => flushOnLeave({ flushPendingSaves, callSkill: circleHouseholdAgent ? (app, op, args) => circleHouseholdAgent.callSkill(app, op, args) : null });
  window.addEventListener('pagehide', () => { leave().catch(() => {}); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') leave().catch(() => {}); });
  await initAppLocale();
  // A hosted build links back to its site, above everything else (no frame ⇒ nothing).
  renderHostFrame(document.body, { frame: HOST_FRAME, t });
  placePersonaButton();   // the person button below the line just painted (it may already be on screen)
  renderCircleLauncher(rootEl, { loading: true, t });

  // register the web-push service worker (root-scoped /sw.js). Best-effort:
  // it makes `serviceWorker.ready` resolve so the My-data push toggle can read
  // live subscription state; actual subscription happens on user opt-in.
  // DEV: skip on localhost — a cached SW serves a stale bundle across code changes
  // (the recurring "hard-refresh doesn't help" trap); also proactively unregister any
  // already-registered SW so a dev machine self-heals.
  const _isDevHost = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  if (_isDevHost) {
    try { navigator.serviceWorker?.getRegistrations?.().then((rs) => rs.forEach((r) => r.unregister())).catch(() => {}); } catch { /* unsupported */ }
  } else {
    try { navigator.serviceWorker?.register('/sw.js').catch(() => {}); } catch { /* unsupported */ }
  }

  // S6.C — load the per-user surface preference (how the bot shows actions).
  circleSurfacePref.hydrate().catch(() => {});

  // S4 circle OIDC — complete an incoming Solid sign-in redirect / restore a saved session
  // (reuses src/web/podAuth.js). When signed in, sealed circles + pinboard's items route to the
  // user's real pod (the pod root via the canonical discoverPodRoot).
  let podSession = null;
  try {
    podSession = (await podAuth.handleRedirect().catch(() => null)) || podAuth.getCurrentSession?.();
    if (!podSession && podAuth.lastSignInError?.()) console.warn(`[podAuth] the pod sign-in did not complete: ${podAuth.lastSignInError()}`);
    const podRoot = podSession ? await discoverPodRoot(podSession).catch(() => null) : null;
    circleRealPodRouting = realPodRouting(podSession, { PodClient, SolidOidcAuth, podRoot });
    // embed-ref resolution reads the user's own private-pod items with this fetch.
    circleAuthedFetch = (podSession && typeof podSession.fetch === 'function') ? podSession.fetch : null;
    circleOwnerWebId  = podSession?.webid ?? null;
    if (typeof window !== 'undefined') {
      window.onderlingPodSession = podSession ?? null;            // debug / e2e seam
      // The e2e seam goes through the waist too, so what a test drives is what a person drives.
      window.onderlingPodSignIn = (issuer) => rawCallSkill('basis', 'signin', issuer ? { issuer } : {});
    }
  } catch { /* not signed in → pseudo-pod */ }

  try {
    const agent = await createRealHouseholdAgent({
      // the contacts' peer graph, for the router's per-transport addresses: built after the agent (it is sealed with the
      // agent's content key), so handed as a getter; the agent attaches it, no shell does
      peerGraph: () => circlePeerGraph,
      // the key door the boot asked (and, when locked, opened with the person's secret): the agent reads THIS one
      rootKeyStore: keyDoor,
      // the person's NKN choices, sealed at rest: every persona's NKN client runs only while the reader says on
      nknChoices: sealedNknChoiceStore(globalThis.localStorage),
      // the person's one availability record: away matches no offering (the post matcher, on this device)
      availability: () => availabilityStore.get(),
      // the agent's own lines (list and calendar defaults, task confirmations, a paused circle) in the person's language
      t,
      // a circle's appointments are that circle's store's items (read and written with its id); no circle → my own calendar
      ...PERSON_NODE_STORE_OPTS,
      // …which is my OWN store (the own-devices scope): sealed, in IndexedDB, back after a reload
      ownStore: lazyOwnStore({ dbName: storageName('ownDevices'), storeName: 'items' }),
      publishEvent: publishEventToLog,
      // The membership rider: hand the DEVICE LOG so membership statements ride its membership lane
      // (signed, fanned, verified, caught-up) and the roster folds the rail's verified bodies.
      deviceLog: eventLog,
      deviceLogIo,          // the agent hydrates it once the content key exists — see the note there
      // the browser's name, recorded as this device's label when it is enrolled (the person's own device list)
      enrolDeviceName: () => browserDeviceName(globalThis.navigator?.userAgent),
      // The A2A surface: these manifests' ops become kernel skills another agent can invoke, each
      // gated by a CapabilityToken naming exactly that op, with the escalation family refused
      // outright. Same list the connection DO menu is built from — see CONNECTION_MANIFESTS.
      a2aManifests: CONNECTION_MANIFESTS,
      // #44 — the restore choices. The gate held the pod-write (key mismatch): show the coarse
      // three-choice dialog. Or it attached with differing values: show the per-param merge list.
      // Deferred to after boot — the dialogs need the booted surface (and never block it).
      // #63 — both boot findings start the SAME declared flow (its probe re-branches): the
      // hand-wired #44 dialogs are retired; the panel paints renderFlow.
      onSettingsKeyMismatch: () => { pendingRestoreFlow = true; },
      onSettingsConflicts: () => { pendingRestoreFlow = true; },
      // A message the system has GIVEN UP ON must stop looking fine. Web consumed neither report until
      // 2026-08-02, so a dropped or expired message kept its optimistic state forever — on the shell we
      // are shipping first. Same shared rule mobile uses; the shell injects only its map and logger.
      // ADMISSION + delivery, one opts object. The membrane fragment is what makes mute/block BITE —
      // the toggles wrote overrides for months while nothing on the receive path read them. EXTEND this
      // object, never replace it: the give-up consumers ride the same bag.
      secureAgentOpts: {
        ...makeGiveUpConsumers({ deliveryMap: deliveryStateMap }),
        ...makeCircleMembraneOpts({ overrideStore, groupsIndex: circleGroupsIndex, policyStore }),   // + the circle's `agents` policy
      },
      // The per-user address-fallback setting, read LIVE (batch 4) — a function, so a toggle flip
      // reaches the very next send without an agent reboot. The seam inside (`reliableSend`'s
      // `requireAliasCapable` + the fan's address choice) was wired end-to-end; no shell passed the
      // setting in, so "fallback off" was unenforceable and every install behaved as default-on.
      allowAddressFallback: () => deliverySettingsCache.allowFallback === true,
      // The circle → relays map (2026-09-08): a circle-scoped send rides the relays the circle recorded
      // from its invite, and nothing else. The seam existed; no shell handed the map in, so the scope was
      // always empty and every circle rode whatever relay came first.
      circlePointsFor: (cid) => relayUrlsForCircle(cid),
      cardPointsMayBeLocal: CARD_POINTS_MAY_BE_LOCAL,
      // …and a circle MADE here is recorded on the relay it rides, as a joined one is from its invite: without the
      // record the founder's sends to it and to its members named no route (every create passes the agent's seam).
      onCircleMade: ({ circleId }) => recordMadeCirclePoints({ store: getConnectionPoints(), circleId, saved: localStorageRelayIo().load(), arg: CIRCLE_RELAY_ENV }),
      // …and which kringen I share with a PERSON, so a message with no circle (a DM, a receipt) can ride a
      // relay they are actually on. The index is the roster feed's own (`householdRosterPairing` fills it).
      circlesForPeer: (addr) => circleGroupsIndex.groupsFor(addr),
      // Where a scanned add-a-device offer waits out the ceremony reload — handed to the agent too, so a
      // recovery-file import can stash the bootstrap it builds in the SAME place the boot-time consume
      // reads (it retries there on the next launch; the import result also runs it right away).
      enrollOfferStorage: window.localStorage,
      // recovery — resolve a circle's pod version store for the
      // listDataVersions/restoreDataVersion skills (see circleVersioning.js).
      versionStoreFor: getCircleVersionStore,
      // PERSISTENT chat identity (the secure-agent peer address). Without a persistent vault the
      // identity is in-memory and ROTATES on every page reload — so this device's address changes,
      // the circle roster's recorded address goes stale, and peers can no longer reach it (no-pod
      // sync silently dies after a refresh). localStorage-backed, same 'basis.chat-id:' prefix the
      // mobile bundle uses (VaultAsyncStorage) → stable address across reloads, web≡mobile.
      chatVault: new VaultLocalStorage({ prefix: storageName('vaultChatId') }),
      pinboardPersistDb: { dbName: storageName('pinboard'), storeName: 'items' },
      // OBJ-2 S1e (web) — persist the household store in IndexedDB so items survive
      // a reload (mobile already threads its AsyncStorage descriptor). Parity with pinboard.
      householdPersistDb: { dbName: storageName('household'), storeName: 'items' },
      // #36 — persist the PARAMETER REGISTER's settings (retention etc.) in IndexedDB so a set-param survives
      // a reload (cross-app-settings shared.json / devices/<id>.json layout, on this store).
      settingsPersistDb: { dbName: storageName('settings'), storeName: 'settings' },
      // The outbox — held messages + the dead-address verdict — survives a reload (device-local, never the pod).
      outboxPersistDb: { dbName: storageName('outbox'), storeName: 'outbox' },
      // Push subscriptions: their own device-local store (never the pod, never a sibling).
      pinboardPushPersistDb: { dbName: storageName('pushDevice'), storeName: 'subscriptions' },
      // #36 pod-sync — when signed in, hand realAgent the SELF-SEALED settings pod inner so agent/circle
      // params ride the user's OWN pod (not a device-local island): `attachInner` write-throughs the local
      // cache to `<pod>/basis/settings/…`, sealed to this agent's key. Not signed in → null → local-only
      // (honest degrade). Same shape as `provisionCircleMedium`; the seal/path-map live in the shared factory.
      provisionSettingsMedium: async (strategy) => {
        try {
          return await createSettingsPodMedium({
            fetch:   circleAuthedFetch,
            podRoot: circleRealPodRouting?.podRoot ?? null,
            strategy,   // seal-to-self, derived by realAgent from the owner-root identity (cross-device stable)
          });
        } catch { return null; }
      },
      // The owner's REGISTRY survives the device: a persistent local backend, and when signed in
      // a sealed mirror on the user's own pod under an opaque name. Same shape as the settings medium.
      // NOT wrapped here on purpose: realAgent seals the registry itself, because it also owns the pod
      // mirror's strategy and the two must be the same key. Wrapping it again would seal twice.
      registryBackend: pickWebBackend(storageName('agentRegistry')),
      provisionRegistryMedium: async (strategy) => {
        try {
          return await createRegistryPodMedium({
            fetch:   circleAuthedFetch,
            podRoot: circleRealPodRouting?.podRoot ?? null,
            strategy,
          });
        } catch { return null; }
      },
      onRegistryKeyMismatch: () => { pendingRestoreFlow = true; },
      // The personal history mirror's pod backend — same shape as the settings medium: the shell
      // supplies the pod, realAgent supplies the seal-to-self strategy and gates on the
      // `history.mirror` switch (off by default). Not signed in → null → no mirror, honest degrade.
      provisionHistoryMirror: async (strategy) => {
        try {
          return await createHistoryPodMedium({
            fetch:   circleAuthedFetch,
            podRoot: circleRealPodRouting?.podRoot ?? null,
            strategy,
          });
        } catch { return null; }
      },
      pinboardControlAgent: circleControlAgentRouter,   // multi-member sealing on redeem/leave
      // Connectivity Phase 3 — LIVE shared-pod key-custody seams (member-side; keyed by circleId). A
      // shared/hybrid circle WITH a pod + group key now really seals→writes the pod + fans a ref
      // (pod-signal), and catch-up range-queries→opens it; a no-pod circle keeps fan-out-full unchanged.
      pinboardCircleDataMove: circleSendDataMove,
      pinboardPodWrite:       circlePodWrite,
      // Cache-mode mirroring: provision a pod-backed circle's store MEDIUM (a cache-mode PseudoPod that
      // seals→write-throughs to the circle's pod, "pod is truth, local cache is reality"). realAgent calls
      // this once per circle at circle-open, BEFORE the store is built. A no-pod circle → null → the shared
      // local backing, unchanged. Reuses the circle-pod custody (resolveCirclePodCustody) for the sealed pod backend.
      provisionCircleMedium: async (circleId) => {
        try {
          const policy = await _circlePolicy(circleId);
          const mode = circleStoreMode(policy.pod);
          console.info(`[cache-medium] ${circleId}: posture=${JSON.stringify(policy.pod ?? null)} → ${mode}`);   // web ≡ mobile
          if (mode !== 'cache') return null;   // no-pod → shared local backing
          const medium = createCircleCacheMedium({
            localBackend: sealedNamedBackend(circleStorageName.cache(circleId), pickWebBackend),
            deviceId:     `circle-cache-${circleId}`,
            resolvePod:   () => resolveCirclePodCustody(circleId),
          });
          // Restore-robustness: tag the medium with WHERE this circle's wrapped group-key resource
          // lives, so a wiped device re-attaches by an EXPLICIT pointer (survives a routing/scheme change or
          // relocated pod), not only by re-deriving the URI. realAgent upserts it into the circle-membership
          // registry. Best-effort + deterministic — a failure just omits the optional pointer.
          try {
            const custody = await resolveCirclePodCustody(circleId);
            if (custody?.circleRootUri) medium.keyRef = { ref: `${custody.circleRootUri}/.keys/group.json`, posture: policy.storagePosture };
          } catch { /* the pointer is optional — never break the medium */ }
          return medium;
        } catch { return null; }   // any failure → local-only (honest degrade)
      },
      getActiveCircleId: getActiveCircle,            // per-circle store scoping — the active circle scopes chat ops
      // a person's write in a circle asks that circle's capability set at the outer waist (L1042): this shell hands in
      // only its stores; the decision is the agent's (`circleActGate.js`)
      circleCapabilityInputs: async (circleId) => ({
        policy: (await policyStore.get(circleId).catch(() => null)) ?? {},
        override: (await overrideStore.get(circleId).catch(() => null)) ?? {},
      }),
      // household routes through the uniform wired path (dissolved cores over the per-circle
      // CircleItemStore) by default; the legacy registry is retired. No flag: it's unconditional now.
    });
    agent._circleGroupsIndex = circleGroupsIndex;   // the roster feed fills it (householdRosterPairing)
    circleHouseholdAgent = agent;   // OBJ-2 — expose to showSettings (sibling fn) for the paired-devices panel
    // THE POD SESSION IS READY (phone twin: App.js, when its pod writer is ready): the web restores its session BEFORE
    // the agent boots (handleRedirect above), so the boot attached every mirror and this call finds them attached; it
    // is the same moment, said through the same op, so a session that ever comes after the boot still attaches them
    if (podSession) Promise.resolve(agent.callSkill?.('household', 'podSessionReady', {})).catch(() => {});
    // Reconcile the three boot-cached device prefs FROM the register (the authority; the caches
    // only exist because the pre-paint hook, i18n init, and the transport connect all run before
    // this line). Register wins; each apply routes through the pref's own live door, whose
    // write-through then echoes the same value back — idempotent by construction.
    (() => {
      try {
        const th = agent.getParamValue?.(THEME_PARAM_KEY);
        if (th !== getThemePref()) stampTheme(th);
        agent.onAppearanceChanged?.(paintAppearance);
        // a line passed on from the "+" goes out by the sends the two composers use (phone twin: CircleLauncherScreen)
        agent.passLineBy?.({
          circle: async (circleId, text) => {
            sendCircleLine({ eventLog, rawCallSkill, deliveryStateMap, circleId, text, signStatement: (cid, mid) => _peerAgent?.chatRail?.signEntry?.(cid, mid) ?? null });
            return { ok: true, name: (circlesCache ?? []).find((c) => c?.id === circleId)?.name ?? '' };
          },
          contact: async (contactId, text) => sendContactLine({ channel: circleContactChannel, rows: await loadAllContacts(), contactId, text, deliveryMap: deliveryStateMap }),
        });
        const lg = agent.getParamValue?.('app.lang');
        // pre-boot cache of app.lang
        let cachedLang = null; try { cachedLang = localStorage.getItem(storageName('language')); } catch { /* no storage */ }
        if ((lg === 'nl' || lg === 'en') && lg !== cachedLang) {
          // pre-boot cache of app.lang
          try { localStorage.setItem(storageName('language'), lg); } catch { /* best-effort */ }
          setLang(lg).catch(() => {});
        }
        const ru = agent.getParamValue?.('relay.url');
        if (typeof ru === 'string' && ru && ru !== (localStorageRelayIo().load() || '')) {
          applyRelayUrl(ru).catch(() => {});
        }
      } catch { /* the caches stand — the next explicit set converges both */ }
    })();
    // the look follows the person (the register is up now); again whenever the page comes back to the front, so the
    // evening step happens on opening, never under someone's eyes
    applyLook();
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') applyLook(); });
    // #36 — apply the persisted chat-retention (hydrated into the register at agent boot) to the live eventLog,
    // so a value set on another device (via shared.json/pod) — or last session — takes effect on this boot.
    try { eventLog.setRetention(retentionFromDays(agent.getParamValue('retention.chatDays'))); } catch { /* prune failure must not block boot */ }
    // 52.25 — wire folio `/zoek`'s SEMANTIC embedder from the ACTIVE circle's
    // embed policy (embedTool ?? llmTool), reusing the SAME resolution the
    // circle retriever uses (`resolveCircleEmbedder` over the live
    // `embedProviders`). Injects `null` for policy 'off'/unconfigured → `/zoek`
    // stays lexical-only, and NO embed call is ever made (invariant #7: same
    // trust boundary + policy gate as the chat LLM). Re-run on circle switch
    // (showDetail) and on a settings change (circleApplyUserLlm).
    circleSyncFolioNoteEmbedder = async () => {
      if (typeof agent?.setFolioNoteEmbedder !== 'function') return;
      let embedder = null;
      // Through the published resolver — `policyFor`, `userDefault` and `embedProviders` are all in a
      // scope this block cannot see, so calling them here threw rather than resolving an embedder.
      try { embedder = (await circleResolveRagEmbedder?.()) ?? null; } catch { embedder = null; }
      agent.setFolioNoteEmbedder(embedder || null);
    };
    circleSyncFolioNoteEmbedder();
    // OBJ-2 — joiner-side peer-redeem sender (shared factory), correlated by circlePendingRedeems.
    circleSendPeerRedeem = makeSendGroupRedeemRequest({
      sendPeer:        (addr, payload, opts) => agent.sendPeerMessage(addr, payload, opts),
      joinPairFor: (gid) => agent.joinPairFor?.(gid) ?? null,   // what this self brings, signed by it, on the join
      circleSelfFor:   (gid) => agent.circleSelf?.(gid) ?? null,   // WHO joins: the circle's persona (its redeem leaves as it)
      profileKind:     () => agent.profileKind?.() ?? 'person',   // a bot's node says so; the admin decides what it means
      isPeerConnected: () => agent.isPeerReachable?.() ?? (agent.peer?.status === 'connected'),
      pendingMap:      circlePendingRedeems,
      // Identity 5B/C — present this device's per-circle address on the peer redeem path.
      circleAddressFor: (gid) => agent.circleAddressFor?.(gid) ?? null,
      // …and PROVE it: a fresh per-circle address is signed with its own key (source circle == the
      // circle being joined), so the admin records it instead of dropping it as unproven.
      signCircleAddress: (gid, addr) => agent.signCircleLink?.(gid, gid, addr) ?? null,
      memberProofFor: (gid, addr) => agent.memberProofFor?.(gid, addr) ?? null,
      // a pod-backed circle's redeem tells the admitting admin which pod WebID to grant
      podWebId: () => circleOwnerWebId,
      // the request to the invite's address may leave on the person key for this redeem (the send gate's invite exchange)
      inviteExchange: agent.inviteExchange ?? null,
      relayPending: relayMayCome(agent),   // no connection point at all: a join without a route is told at once
    });
    // pinboard's own store is NOT attached to the person's pod: the write-through never reached a pod in this app
    // (no pod routing on the bundle, so the first flush refused a mem:// key and the store's cache went offline), and
    // what it would write is not sealed. It comes back only with a sealed design (scripts/lint-no-pinboard-pod-attach.mjs).
    // Refresh the on-screen noticeboard when a post changed under it (requested attachment bytes landed, an answer
    // to my request was recorded). Subscribed once; the hook points at the active circle's loader.
    for (const ev of NOTICEBOARD_REFRESH_EVENTS) {
      try { agent.onPinboardEvent?.(ev, () => { try { noticeboardRefreshHook?.(); } catch { /* */ } }); } catch { /* */ }
    }
    if (typeof agent?.callSkill === 'function') {
      // Calendar cross-peer fan-out — wrap the bare callSkill so a successful
      // calendar dispatch (schedule/RSVP) fans its invite/RSVP envelopes out
      // over NKN, parity with the classic web shell. Gated on the peer
      // transport being connected; a no-op otherwise.
      if (pendingRestoreFlow) { pendingRestoreFlow = false; setTimeout(() => showRestoreSettingsFlow(), 0); }
      // A phrase ceremony ran on this device and the restore-finish flow has not asked yet: ask once.
      if (restoreFinishApplies({ restorePending: agent.restorePending?.() === true, offerPending: offerPendingAtBoot })) setTimeout(() => showRestoreFinishFlow(), 0);
      // …an add-a-device from an offer is not a restore: drop the note without the flow (the offer brings the circles)
      else if (agent.restorePending?.()) agent.dismissRestorePending?.().catch?.(() => {});
      // an op's result asked for a restart: the stop, over everything (restartRequired.js)
      agent.onRestartRequired?.(() => showRestartStop());
      // basis's ops reach the waist from here on: the drawer's rows, and anything else that dispatches
      // `callSkill('basis', …)`, now land in the table below instead of the agent's bare default.
      // every write to a circle's board is sealed (or refused) here, whichever door it came through
      rawCallSkill = withCalendarOutbound(sealBoardWrites(agent.callSkill, boardSeal), {
        sendPeer: (addr, payload, opts) => agent.sendPeerMessage(addr, payload, opts),
        // transport-NEUTRAL: true if NKN OR relay is up (sendPeerMessage routes
        // over whichever; keying on peer.status alone wrongly skips on relay).
        isPeerConnected: () => agent.isPeerReachable?.() ?? (agent.peer?.status === 'connected'),
        publishEvent: publishEventToLog,
      });
      // …and every act through it paints its state on the one strip (actState.js; the manifests say which ops act)
      rawCallSkill = wrapCallSkillWithActState(rawCallSkill, { store: actState, manifestsByOrigin: () => circleManifestsByOrigin });
      mountBasisOpsOnAgent(agent);
      // THE PERSON'S CLOCK: their own planned rows (their week on Saturday), run while this page is in view — the page's
      // visibility is the app state; a hidden page does not tick
      if (!personClock) {
        personClock = createPersonClock({ agent, log: eventLog, tz: Intl.DateTimeFormat().resolvedOptions().timeZone, AppState: webAppState(document) })
          .then(async (c) => { await c.start(); return c; })
          .catch((e) => { console.warn('[person-clock] not started:', e?.message ?? e); return null; });
      }
      // …and the composable lists, whose service the shell owns per circle.
      try { agent.mountAppOps?.('lists', listsOpsForShell(), listsManifest); } catch { /* older composition */ }
      // Governance rides the RAIL: signed, circle-scoped statements. The shell exposes the agent's
      // per-circle signer resolver to the bind sites, and builds the receive-side rail (same declaration
      // + roster-binding rules) for the peer router's governance ingest below.
      circleIdentityForShell = agent.circleIdentityFor ?? null;
      try {
        const _who = await rawCallSkill('pinboard', 'whoAmI', {});
        govShellRail = makeGovernanceRail({
          eventLog, circleIdentityFor: circleIdentityForShell,
          myRef: _who?.webid ?? _who?.webId ?? '', callSkill: rawCallSkill,
          mayChain: agent.restoreMayChain ?? null,   // the restore's hold (restoreHold.js)
        });
      } catch { govShellRail = null; }
      // the policy lane folds with the same rail — a save brings the lane's head up to date before it counts past it
      circlePolicyLane.useRail(govShellRail);
      // The offline-device half of the reliable tier: on reconnect, pull every circle's governance
      // statements from its reachable members; each passes the rail's full ingest gate.
      // Any governance change (live fan below, or a catch-up batch here) may carry a rules-update
      // statement — fold it into the local rules head, then re-render. Fire-and-forget: the apply
      // pre-scans the lane cheaply and no-ops when nothing rules-shaped landed.
      const govChanged = (cid) => {
        applyRulesUpdates({ rail: govShellRail, callSkill: rawCallSkill, circleId: cid, readPolicy: circlePolicyLane.readPolicy }).catch(() => {});
        circlePolicyLane.apply(cid, govShellRail).catch(() => {});
      };
      // The five lanes' catch-ups are built once, further down, together with the chat lane's —
      // one table for every shell (`buildInboundWiring`). `govChanged` above is this shell's reaction
      // to a landed governance statement, and is handed to that call.
      // Route the auto-resolving callSkill through the calendar-wrapped one too,
      // so button-driven calendar dispatches fan out as well as the bot path.
      // Pass a catalogue GETTER so the resolver skips origins that don't declare the
      // op (no probe-storm) AND honours later rescopes (app toggle / policy.apps).
      // BUGFIX: `catalogue` is a LOCAL of buildCircleBot (defined far below + only after
      // buildCircleBot runs); referencing it here threw ReferenceError on every resolved
      // call, so the catalogue getter crashed → loadCircles silently returned [] → circles
      // never appeared even though createGroupV2 + listMyCircles worked. Use the module-level
      // `circleCatalogue` (null until buildCircleBot sets it; makeResolvingCallSkill tolerates
      // a null catalogue by trying all origins).
      resolveSkill = makeResolvingCallSkill(rawCallSkill, DEFAULT_CIRCLE_ORIGINS, () => circleCatalogue);
      sources = circleSourcesFromAgent({ callSkill: resolveSkill, helpCircleName: () => helpCircleSpec(t).name, unnamedCircleName: () => t('circle.launcher.unnamed'), policyStore });
      // Phase 5 — build the circle composer's bot now that the agent (and its manifest) is up.
      try { buildCircleBot(agent); } catch (err) { console.warn('[circleApp] circle bot setup failed:', err?.message ?? err); }
      // Delivery honesty + repaint for a signed chat statement that lands: a LIVE inbound insert answers the sender
      // with a receipt (policy entirely in `makeReceiptSender`) and repaints the open circle.
      const sendStoredReceipt = makeReceiptSender({
        getSettings: () => deliverySettingsStore.get(),
        sendTo: (to, payload, opts = {}) => (typeof _peerAgent?.sendPeerMessage === 'function'
          ? _peerAgent.sendPeerMessage(to, payload, opts)
          : Promise.reject(new Error('no peer agent'))),
      });
      const onCircleStored = ((sendReceipt) => (info) => {
          try { sendReceipt(info); } catch { /* a failed receipt must not stop the repaint below */ }
          // …and REPAINT, because a message that arrived while the circle is open has to APPEAR.
          //
          // Storing it was never the problem: the envelope arrives, the inbox appends it to the event
          // log, and the log is what the circle renders from — but nothing told the open view to render
          // again, so the message existed and was invisible until some unrelated redraw happened by.
          //
          // This is the same shape as the receipt bug fixed just above ("the one writer with nothing to
          // announce it"), and it is the more serious version: a receipt going stale leaves a bubble
          // saying "maybe received", while this leaves the OTHER PERSON'S MESSAGE off the screen
          // entirely. Measured on 2026-08-03: two paired peers, delivery confirmed in the log
          // (`[circle-chat] received … source=receiver`), and B's chat read empty.
          //
          // Narrowed exactly like the receipt subscription, and for the same reason: web's `rerender`
          // REBUILDS the circle DOM including the composer, and an input rebuilt mid-sentence loses what
          // was typed into it. So repaint only for a LIVE inbound insert (`source === 'receiver'`, not a
          // rehydrate or catch-up backfill, both of which are followed by their own render) and only
          // when the message belongs to the circle actually on screen.
          if (info?.source !== 'receiver') return;
          if (!info?.circleId || info.circleId !== _circleRender?.circleId) return;
          // …and only while that circle IS on screen: `_circleRender` outlives leaving the circle, and repainting it then
          // drew the circle over whatever was showing (Vandaag, the list) the moment a line of it landed (2026-11-20)
          if (getActiveCircle() !== info.circleId) return;
          try { _circleRender?.rerender?.(); } catch { /* no open circle */ }
        })(sendStoredReceipt);
      // The Nearby room confirms what lands with the SAME receipt (nearbyRoomBinding.js).
      try { ensureNearbyRoom(agent)?.setLandedHook(onCircleStored); } catch { /* the room works without receipts */ }
      // …and so does a contact's turn that lands in its thread: the sender's own bubble moves to "their app has it"
      // under the same setting (web ≡ mobile: ChatScreen hands the channel the same sender).
      try { circleContactChannel?.setLandedHook?.(sendStoredReceipt); } catch { /* the thread works without receipts */ }
      // The SIGNED chat receive path (the content re-root): a fanned statement verifies at the agent's
      // chat rail — signature + the roster binding (the eviction gate) — and lands as the ONE render
      // entry (bubble + proof) — the device log is the record — with the delivery receipt and the repaint.
      // THE INBOUND TABLE, built once for every painting shell (`buildInboundWiring`): the lane table (the five signed
      // lanes with their catch-ups, plus the personal ones) and every direct entry with its own check (who may write a
      // calendar event, a shared copy, a recipe; the refusal log). This shell passes only its own reactions: what to
      // repaint, where a projection lives, how it asks the catch-up's consent question, and where a turn lands.
      const { handlers: inboundHandlers, lanes: circleLanes } = buildInboundWiring({
        agent, callSkill: rawCallSkill, publishEvent: publishEventToLog,
        eventLog, govRail: govShellRail, onGovChange: govChanged,
        contactChannel: circleContactChannel, onContactReply,
        pendingRedeems: circlePendingRedeems,
        // a member admitted into a PAIR circle is its co-admin (the pair roster's rule); and an open invite catches up:
        // an admin's own admission is a local write, so the membership lane's signal never fires for it
        onAdmitted: (a) => { refreshOpenInvite().catch(() => {}); return circlePairRoster?.onAdmitted?.(a); },
        // Sealed-circle audience: a proven device address joins the group key's readers when THIS device holds the
        // circle's producer; no-ops otherwise.
        grantSealedAudience: (circleId, address, ownerWebId = null) => circleControlAgentRouter.grantRecipient({
          groupId: circleId, publicKey: podSealingPublicKeyFromNetworkKey(address), ownerWebId,
        }),
        applyIncomingReceipt: (payload, from) => applyIncomingReceipt(payload, from),
        nearbyRoom: ensureNearbyRoom(agent),
        // a recipe broadcast is stashed per circle; the editor pulls it on mount
        recipe: { pendingStore: circleRecipePendingStore, dedup: new Set() },
        // a circle file's sealed bytes a member fanned, kept where this device's own posts keep theirs
        circleMedia: { blobs: circleMediaBlobs },
        calendar: { addMainBubble: (bubble) => {
          const title = bubble?.embed?.snapshot?.title;
          if (title) _circleRender?.botBubble(t('circle.calendar.invited', { title }));
        } },
        // a file, or an answer to one of OUR noticeboard posts, lands in THAT SENDER's contact thread (the DM glue)
        deliverToContactThread: (turn) => onContactReply(turn),
        notePeer: (addr) => circlePeerGraph?.upsert?.({ pubKey: addr, lastSeen: Date.now() })?.catch?.(() => {}),
        sharedWithMeStore,
        // a noticeboard post from another member lands through the items lane; the hook bridges it into pinboard's index
        noticeboardLanded: true,
        openPost: boardPostOpener(boardSeal),   // a sealed post is matched, and named, by its words
        t,   // a match's notification is stored worded
        getMatchDeclines: () => matchDeclines.read(),   // a label I stopped does not notify
        // my own model may judge an arrived post, by the judge's rules (`matchJudge.js`): my saved route, the circle's policy
        ownModel: ownModelIn(globalThis.localStorage),
        circlePolicyOf: (cid) => policyStore.get(cid),
        addressesLearned: () => fallbackOffer.recheck(),   // an offer about members who now have an address goes away
        logger: console,
        lanes: {
        govRail: govShellRail,
        eventLog,
        resolveRef: circleResolveRef,
        podReadSince: circlePodReadSince,
        dataMoveFor: circleSendDataMove,
        // The durable-head serve: a member offline past the lane's audit window still receives the
        // preserved (original, signed) rules-update statement — the final setting never deletes.
        extraGovStatementsFor: async (cid) => [
          ...await preservedRulesStatementsFor({ callSkill: rawCallSkill, circleId: cid }),
          ...await circlePolicyLane.preserved(cid),
        ],
        on: {
          govChange: govChanged,
          keyChange: (cid) => keyLaneLanded({ rail: agent.keyRail, store: circleKeyEventStore, router: circleControlAgentRouter })(cid).catch(() => {}),
          // …and the circles list: a leave made on a device that is not the point is signed there and lands back here
          // seconds after the launcher re-read, so the left circle's tile would stay until a reload
          membershipChange: membershipReads,
          chatLanded: ({ msgId, circleId: cid, fromPeerAddr, source }) => onCircleStored({ msgId, circleId: cid, fromPeerAddr, source }),
          chatChange: (cid) => { if (cid === _circleRender?.circleId) { try { _circleRender?.rerender?.(); } catch { /* the entry landed either way */ } } },
          // Above the auto-allow ceiling the person gets the real question, as a circle bubble here.
          chatCatchUpOffer: ({ circleId: cid, count, approxBytes, allow }) => {
            const mb = approxBytes > 0 ? ` (~${(approxBytes / 1e6).toFixed(1)} MB)` : '';
            _circleRender?.botBubble?.(t('circle.chat.catchup_offer', { count, size: mb }), {
              buttons: [{ action: 'chat-catchup-allow', label: t('circle.chat.catchup_allow') }],
            });
            _chatCatchUpPendingAllows.set(cid, allow);
          },
          ownDeviceTurn: (wire) => onOwnDeviceContactTurn(wire),
        },
        },
      });
      govCatchUpShell     = circleLanes.catchUps.gov;
      memCatchUpShell     = circleLanes.catchUps.membership;
      keyCatchUpShell     = circleLanes.catchUps.key;
      itemsCatchUpShell    = circleLanes.catchUps.task;
      chatCatchUpShell    = circleLanes.catchUps.chat;
      podCatchUpShell = circleLanes.catchUps.pod;
      // the pod read-back also runs when a circle is opened and when the page comes back to the front (no timer)
      if (podCatchUpShell && !podReadBackShell) {
        podReadBackShell = createPodReadBack({
          catchUp: podCatchUpShell,
          listCircleIds: () => myCircleIds(rawCallSkill),
        });
        try {
          globalThis.document?.addEventListener?.('visibilitychange', () => {
            if (globalThis.document?.visibilityState === 'visible') podReadBackShell?.onForeground().catch(() => {});
          });
        } catch { /* no document: nothing to hear */ }
      }
      const sendToPeerForCU = (addr, env) =>
        (typeof agent?.sendPeerMessage === 'function')
          ? agent.sendPeerMessage(addr, env)
          : Promise.reject(new Error('agent.sendPeerMessage unavailable'));

      // A bot's `/koppel` link (the identity link): the sheet it opens, told when the bot's statement lands — the
      // statement itself rides the lane table (`agent.identityLinks`), which makes the bot a contact in the book
      let identityLinkSheet = null;
      const identityLinkViewFor = (link) => agent.identityLinks?.view(link) ?? { bot: { ok: false } };
      // …and the same sheet from a link pasted under Instellingen → Apparaten ("Een bot koppelen"): false = no bot's link
      _openBotLink = agent.identityLinks ? (link) => {
        const view = identityLinkViewFor(String(link ?? '').trim());
        if (!view.bot.ok) return false;
        identityLinkSheet = openIdentityLinkSheet(view);
        return true;
      } : null;
      agent.identityLinks?.onLinked?.((e) => { if (!e?.unlinked) identityLinkSheet?.linked(); });
      const peerMessageRouter = makePeerRouter({
        handlers: {
          // every entry from the ONE inbound table (`buildInboundWiring`, above): the lanes, the room, the contact
          // channel, and each direct entry with its own check. This shell adds no entry of its own.
          ...inboundHandlers,
        },
      });
      _peerAgent = agent; _peerRouter = peerMessageRouter;   // for applyRelayUrl (live relay reconnect)
      watchConnectedForButton(agent);
      // the agent is up, so are its per-circle sealing key pairs: build the producers that waited for them
      const buildWaitingProducers = () => producerKeyWait.drain((id, pol) => {
        // what was derived while the circle had no producer goes, so the next ask builds it on the producer
        circleSealStrategies.delete(id); circleMediaCompositions.delete(id); _shareEnforcementByCircle.delete(id);
        return ensureCirclePodSeeded(id, pol);
      }).catch(() => {});
      buildWaitingProducers();
      // a restored phone: the ones that waited for the circle's key history, and the rotations refused until it answered
      followRestoreAnswers({ onAnswer: agent.onRestoreAnswer, build: buildWaitingProducers, circles: () => circlePods.keys(), router: circleControlAgentRouter });
      refreshUnreadMyRefs();
      readMarks.refresh().catch(() => {});
      // a sibling's marks landed in the own store: re-read the set
      readMarks.follow((fn) => agent.onCircleChanged?.(fn));
      // Rebuild the delivery ladder from the ONE log (the outbox-as-projection): my recent sends seed
      // maybe-received (which also restores the receipt gate's key set — an empty post-restart map was
      // refusing receipts for pre-restart sends), logged receipts advance to stored. The agent's own
      // circle-open re-fan pushes what is still owed.
      try { rehydrateDeliveryState({ eventLog, deliveryMap: deliveryStateMap, localActor: LOCAL_ACTOR }); }
      catch { /* the live ladder still works from here on */ }
      try {
        itemDelivery?.stop();
        itemDelivery = followItemDelivery({ eventLog, deliveryMap: deliveryStateMap });
        // an item's line moved (it waits, its copy went out): the rows on screen marked as that item repaint their line
        // alone, wherever they are (a list, a task, a post); never a full render, which would rebuild the composer
        itemDelivery.subscribe((circleId, itemId) => { repaintItemLines(document, itemId, itemDelivery?.presentationOf(circleId, itemId) ?? null, t); });
      }
      catch { /* an item then shows no line; it still syncs */ }
      tryConnectPeerTransport(agent, peerMessageRouter).catch(() => { /* logged inside */ });

      // OBJ-2 S1c-shell — feed the household no-pod sync roster from a circle's
      // MEMBERS (the pinboard group roster = people with reachable peer addrs), NOT
      // the bot contacts: a bot must never receive household items. `addCirclePeer`
      // dedupes, so repeated calls (re-open, reconnect) are safe; the mirror only
      // fans out once peers are present. Reuses the exact member source the
      // catch-up path uses (`listGroupRoster` → `members[].addr`).
      feedHouseholdRosterForCircle = (circleId) => feedHouseholdRoster({ agent, circleId });

      // Fire after a short delay so the NKN HI handshake settles.
      // 1.5s mirrors web/main.js's existing kick-off timing.
      setTimeout(() => {
        // THE START QUEUE (shared, startQueue.js): the circle on screen first, then my own devices (grants first), then
        // every other circle, one step at a time — every lane's catch-up and every own-device ask, in one order.
        runStartQueue({
          catchUps: { membership: memCatchUpShell, gov: govCatchUpShell, key: keyCatchUpShell, task: itemsCatchUpShell, chat: chatCatchUpShell },
          siblings: startQueueSiblings(agent),
          callSkill: rawCallSkill,
          firstCircle: () => shownCircleId,
          readFirst: (cid) => agent?.readCircleRosterFirst?.(cid),
        }).catch(() => {});
        // AN ARRIVING CONTACT LINK (`…#contact=<payload>` — the clickable form of someone's contact QR): add the
        // contact through the one decoder, scrub the card from the address bar, open Contacten so the new row is
        // the first thing seen. A fragment never reached the server; scrubbing keeps it out of the history too.
        // At boot, and on `hashchange`: a link pasted into an already-open tab changes only the fragment and
        // reloads nothing — without the listener, nothing would happen at all.
        const takeContactFromHash = () => {
          try {
            const fromLink = contactCardFromLink(window.location.hash);
            if (!fromLink.ok) return;
            try { window.history.replaceState(null, '', window.location.pathname + window.location.search); } catch { /* cosmetic */ }
            addContactWithSheet(fromLink.payload, { linkToken: fromLink.token ?? null })   // a shared link's token rides along (L806)
              .then((r) => {
                if (r === null) return;   // closed the sheet: nothing added
                const c = r?.contact;
                if (!c || r?.error) { globalThis.alert?.(t('circle.contacts.add_failed')); return; }
                globalThis.alert?.(t('circle.shareContact.opened_added', { name: c.displayName ?? c.handle ?? c.webid ?? '' }));
                showContacts();
              })
              .catch(() => { globalThis.alert?.(t('circle.contacts.add_failed')); });
          } catch { /* a malformed hash is not an error state */ }
        };
        takeContactFromHash();
        window.addEventListener('hashchange', takeContactFromHash);
        // AN ARRIVING BOT LINK (`…#koppel-bot=` — a household bot's `/koppel`): link this person's Basis identity to their
        // row there. The fragment names the bot (no secret); it leaves the address bar, and the sheet opens.
        const takeBotLinkFromHash = () => {
          try {
            const view = identityLinkViewFor(window.location.hash);
            if (!view.bot.ok) return;
            try { window.history.replaceState(null, '', window.location.pathname + window.location.search); } catch { /* cosmetic */ }
            identityLinkSheet = openIdentityLinkSheet(view);
          } catch { /* a malformed hash is not an error state */ }
        };
        takeBotLinkFromHash();
        window.addEventListener('hashchange', takeBotLinkFromHash);
        // An ARRIVING enroll link (`…#enroll=<payload>` — the clickable form of the QR): stash the
        // offer, scrub it from the address bar, and open the enroll flow so the person lands one
        // step from typing the phrase. Runs before the consume below on purpose: a link opened on
        // an already-enrolled device just re-stashes harmlessly (public data; consume is version-
        // guarded at every write).
        try {
          const fromLink = enrollOfferFromLink(window.location.hash);
          if (fromLink.ok) {
            stashEnrollOffer(window.localStorage, fromLink.uri)
              .then(() => {
                try { window.history.replaceState(null, '', window.location.pathname + window.location.search); } catch { /* cosmetic */ }
                showEnrollDeviceFlow();
              })
              .catch(() => { /* the paste field remains the door */ });
          }
        } catch { /* a malformed hash is not an error state */ }
        // The enroll-offer consume (once per boot, no-op when nothing is stashed): the first boot
        // after an add-device ceremony bootstraps every circle from the scanned offer — the
        // registry membership record, the announce to the sibling, the catch-up pulls. The SAME
        // consume runs after a recovery-file import: the file's peers are stashed as an offer, and
        // the import door calls this rather than waiting for the next launch.
        const enrolDeps = {
          // a circle that arrives without its policy: its posture not known until the policy lands
          markPolicyPending: (cid) => policyStore.markPending(cid),
          agent,
          callSkill: rawCallSkill,
          sendPeerMessage: (to, payload, opts2) => agent.sendPeerMessage(to, payload, opts2),
          storage: window.localStorage,
          registerCirclePresence: (ids) => registerCirclePresence(agent, ids),
          // the point a restore's file or an offer names for a circle: taken up as a point added by hand is (with no
          // relay yet it becomes the relay), and listed as that circle's
          takeUpPoint: (url, circleId) => takeUpPoint(url, pointTakeUp(circleId)),
          // The content lanes' targeted pulls (tasks + chat), aimed at the offer's sibling by
          // address — the requestAll kick below walks the roster, still empty on an enrolling boot.
          contentPulls: (circleId, siblingAddress) => Promise.allSettled([
            itemsCatchUpShell?.requestFrom(siblingAddress, circleId),
            chatCatchUpShell?.requestFrom(siblingAddress, circleId),
          ]),
        };
        // A circle another device of the person founded or joined: the same per-circle step, run when the
        // sibling's carry lands — and asked for on connect, for what happened while this tab was closed.
        agent.circleFollowSync?.setConsume((entry) => consumeCircleEntry(enrolDeps, entry));
        // a circle carried in from a sibling (joined, left, or its put-away mark): the launcher follows, live
        agent.circleFollowSync?.onLanded?.((r) => { membershipReads.now(r?.circleId); });
        agent.circleFollowSync?.requestFromSiblings().catch(() => {});
        agent.bootstrapFromStashedOffer = () => consumeEnrollOffer(enrolDeps).then((r) => {
          if (r?.consumed) console.log('[enroll-offer] bootstrap:', JSON.stringify(r.circles?.map((c) => ({ id: c.circleId, ok: c.ok, steps: c.steps }))));
          if (r?.consumed) circlesChangedUnderneath().catch(() => {});   // the offer's circles, on screen now
          return r;
        }).catch(() => { /* retried on the next boot — the stash only clears on full success */ });
        agent.bootstrapFromStashedOffer();
        // The build's feedback contact is OFFERED at the feedback door, never added here: a boot adds nobody to the book.
        // The pod read-back kick: same reconnect moment, per live circle (the circles list is loaded here).
        (async () => {
          try {
            const ids = await myCircleIds(rawCallSkill);
            await podCatchUpShell?.catchUpAll(ids);
          } catch { /* best-effort — the next reconnect retries */ }
        })();
        // Seed the household roster for the active circle (re-fed on open below).
        feedHouseholdRosterForCircle(getActiveCircle()).catch(() => {});
      }, 1500);
      // the claim mirror ("Tasks → My things"): the agent writes a claimed task's copy into the person's own personal
      // list (claimMirror.js, shared); this shell hands only the circle's switch and its name
      agent.useClaimMirror?.({
        getOverride:       (id) => overrideStore.get(id),
        resolveCircleName: async (id) => circlesCache.find((c) => c.id === id)?.name ?? null,
        onChanged: (id) => { if (id && id === shownCircleId) shownCircleRepaint?.(); },   // the copy landed: "On your list" reads again
      });
    }
  } catch (err) {
    // Said on the launcher too (`bootFailure`): a dead boot must not paint as an empty account.
    _bootFailure = err;
    console.warn('[circleApp] agent boot failed — the launcher says so', err);
  }

  try {
    circlesCache = await loadLauncherCircles();
    _circlesKnown = true;
    registerCirclePresence();   // G13 — the connect-time call may have run before circles were known
  } catch (err) {
    console.warn('[circleApp] loadCircles failed', err);
    circlesCache = [];
  }
  // In-app onboarding (task #13) — provision the default help circle + the Onderling-bot once (idempotent),
  // then refresh the launcher list so its tile appears. Best-effort; a failure never blocks the app.
  await maybeProvisionHelpCircle();
  // WHERE THE APP OPENS — the person's setting on this device (startScreen.js): Vandaag by default, the circles list,
  // or the tab last used. (The landing was the circles list until Vandaag became the home, 2026-10-15.)
  let lastTab = null;
  try { lastTab = window.localStorage.getItem(LAST_TAB_STORAGE_KEY); } catch { /* none */ }
  const start = startTabFor(circleHouseholdAgent?.getParamValue?.('home.startScreen'), lastTab);
  // THE FIRST OPEN on this device: three doors before anything else (src/v2/firstOpen.js); a door chosen, Today
  // A person who ARRIVED BY A LINK (a contact, an invitation, an enrol offer, an install, a bot) answered the scan door
  // by opening it: the first open is over, and the link's own sheet goes on (firstOpen.js addressCarriesAct)
  if (!(await onboardingFlags.isFirstOpenSeen())) {
    if (addressCarriesAct({ hash: _bootHash, search: _bootSearch })) await onboardingFlags.markFirstOpenSeen();
    else { showFirstOpen(); return; }
  }
  if (start === 'screens') showScreens();
  else if (start === 'contacten') showContacts();
  else showLauncher();
}

// A `/scherm` link (or the bot's "Open het scherm" button inside Telegram) opens the web app as a SCREEN for a household
// bot (no account, no person's agent): the screen shell instead of the app.
// Only in a window of its own (ledger L1041): framed by another page, the main app does not start and the page says
// why; a screen address starts (Telegram shows the screen's Web App in a frame; `startsWhenFramed`).
async function refuseFramed() {
  try { await initLocalisation({ lng: detectDeviceLang() }); } catch { /* the key's own text stays */ }
  const p = document.createElement('p');
  p.setAttribute('data-framed', 'refused');
  p.textContent = t('circle.framed_refused');
  document.body.replaceChildren(p);
}
const atScreenAddress = isScreenAddress(window.location.hash, window.location.search);
if (!startsWhenFramed(window, { screen: atScreenAddress })) refuseFramed(); else if (atScreenAddress) startScreenShell(window); else boot();
