/**
 * basis — entry point.
 *
 * v0.1 stage: parser + manifestMerge are landed.  Future phases add
 * router, dispatch, renderer, threadStore, events.  The full anatomy
 * lives in `/DESIGN-basis.md`; phase-by-phase build is in
 * `/Project Files/basis/coding-plan.md`.
 */

export { basisManifest } from '../manifest.js';
export { parseInput, parseSlash }    from './parser.js';
export { mergeManifests }            from './manifestMerge.js';
export { resolveDispatch, scopeReadyDispatch, bindMatchArg } from './router.js';
export { runDispatch, runCompositeDispatch } from './dispatch.js';
// (feedback-extension) — composite-op runner + the sandbox-by
// construction verifier (a fitness-function seed for CI).
export { runCompositeOp, verifyComposite, resolvePath } from './composite.js';
// P2b (feedback-extension) — extension-mapping load-time verify gate.
export { verifyMapping, verifyMappings, mappingToManifest, mappingsToSources } from './mappings.js';
// P2c-3 — extension install: plain consent-card model + install/uninstall.
export { buildConsentModel, installMapping, uninstallMapping } from './v2/extensionInstall.js';
// (feedback-extension) — curation compare (reuses objectDiff) + the before/after curation renderer.
export { compareForCuration, renderCuration } from './v2/curation.js';
// (feedback-extension) — contact/bot exposed skills. The PURE synth+route core …
export {
  skillCardsToManifest, skillCardToOp, contactSkillSources, makeRemoteCallSkill,
  contactManifestApp, REMOTE_SKILL_BINDING, CONTACT_THREAD_SCOPE,
} from './v2/contactSkills.js';
// … and the LIVE wiring (PeerGraph-subscribed registry + the dispatch chain).
export { createContactSkillRegistry, chainContactCallSkill } from './v2/contactSkillsLive.js';
// (feedback-extension) — the client end of a contact/bot peer link (the
// transport-agnostic conversational channel; rides sa.peer → mdns/relay/nkn),
// the Contacten roster source, and adding a bot to the app PeerGraph.
export { createContactThreadChannel, DEFAULT_CONTACT_SUBTYPES } from './v2/contactThreadChannel.js';
// The same turn, on the person's other devices — the fan the contact channel is handed.
export { makeContactTurnFan, makeContactTurnPeerHandler, contactTurnToWire, CONTACT_TURN_BROADCAST } from './v2/contactTurnFan.js';
export { listContacts, peerToContactRow, pinboardContactToRow, mergeContacts } from './v2/contactsSource.js';
// S4 (pinboard dissolution — pod foundation, SAFE offline slice): per-circle sealing
// identity + control-agent composition over the @onderling/pod-client sealing substrate.
export { createCircleControlAgent } from './v2/circleControlAgent.js';
export { addBotToGraph } from './v2/addBot.js';
// The pure, offline help-answer engine (ported onderling.org matcher + cards):
// answerHelp routes a question to a human-written card over two deterministic
// layers, returns null on a miss (where a consent-gated model may step in).
export { answerHelp, helpTopics } from './v2/help/helpAnswer.js';
export { helpDeck } from './v2/help/kaartjes.js';
export { renderReply, formatText }   from './renderer.js';
export { Thread, newThread }         from './thread.js';
export {
  ThreadStore, createDefaultThreadStore,
} from './threadStore.js';
export {
  matchesFilter, normaliseFilter, isWildcardFilter, describeFilter,
} from './filter.js';
export {
  EventRouter, createEventRouter, defaultFormatNotification,
} from './events.js';
export {
  runBulkOp, summariseBulkOp, executeBulkDispatch, isBulkKeyword, BULK_KEYWORDS,
  lastListingItems,
} from './bulkOps.js';
export {
  collectFollowUps, createFollowUpResolver, DEFAULT_CROSS_APP_CHAINS,
} from './followUps.js';
export { buildEmbed, claimEmbed, actionsFor as embedActionsFor } from './embed.js';
export { formatSyncHints, formatLastSync, relativeAgo } from './syncHints.js';
export { AppRegistry, filterCatalogue } from './appRegistry.js';
export {
  openExternalFlow, parseCallbackUrl, resumeInFlightFlows,
  generateSessionId, IN_FLIGHT_STORE_KEY,
} from './externalFlow.js';
export { runBrief, createBriefCache } from './brief.js';
export { QR_URI_PREFIXES, isQrUri }   from './core/qrSchemes.js';
// α.5a (audit #3) — inline-keuze quick-reply pill row helper.
export { normalizeQuickReplies }      from './core/quickReplies.js';
// v2 circle model — re-exported here so basis-mobile can import via
// '@onderling-app/basis' (Metro can't resolve src/v2 subpaths directly).
export { normalizeCircle, mergeCircles, loadCircles, loadRemovedCircles, withLeavingMarks } from './v2/circleModel.js';
export { circleSourcesFromAgent, makeResolvingCallSkill, DEFAULT_CIRCLE_ORIGINS } from './v2/circleSources.js';
export { loadCircleItems, normalizeContentItem }      from './v2/circleContent.js';
export { quickCreateCircle }                          from './v2/circleCreate.js';
export { itemCircleId, isInCircle, scopeItems }       from './v2/circleScope.js';
export { scopePinboardCallSkill, scopedWriteFailureKey, sendKeepingWords, keepForCircle, SCOPED_WRITE_OPS, SCOPED_LIST_OPS, isNoticeboardPost, responderChoices, noticeboardIntentOf, NOTICEBOARD_INTENTS, SYSTEM_PINBOARD_TYPES, NOTICEBOARD_REFRESH_EVENTS } from './v2/circlePinboardScope.js';
export { createCirclePodProducer, createCircleControlAgentRouter, notePodAgentFor, seedCircleRoster, createProducerKeyWait, followRestoreAnswers, SealingKeyPairMissingError, isSealedPosture, sealedAnswer, memberStatusReader } from './v2/circlePodProducer.js';
export { checkKeyAudience, runKeyAudienceCheck } from './v2/keyAudienceCheck.js';
export { createPodReadBack } from './v2/podReadBack.js';
export { realPodRouting, podRootFromWebid, circleRootFor, recordedCirclePodUri, ownsCircleRoot } from './v2/circleRealPod.js';
export { getActiveCircle, setActiveCircle, subscribeActiveCircle } from './v2/activeCircle.js';
export { runStartQueue, startQueueSiblings, START_LANES } from './v2/startQueue.js';
export {
  CIRCLE_FEATURES, CIRCLE_POLICY_ENUMS, SETTINGS_ENUM_AXES, decisionDeadlineDays,
  DEFAULT_CIRCLE_POLICY, normalizeCirclePolicy, mergeCirclePolicy, policyPatch,
  // feature-flag consumption seam.
  isFeatureEnabled, enabledFeatures, composerGate,
  // §4 — admin's policy.view → default Chat/Screen landing surface.
  defaultViewModeFromPolicy,
  DEFAULT_MEMBER_OVERRIDE, normalizeMemberOverride, mergeMemberOverride,
  // split @-mention vs every-message push toggles.
} from './v2/circlePolicy.js';
export {
  createCirclePolicyStore, localStoragePolicyIo,
  createMemberOverrideStore, localStorageOverrideIo,
  podPolicyIo, tieredPolicyIo,
} from './v2/circlePolicyStore.js';
// β.5 — "pin to top" per-user preference (single keyless map of circleId → true).
export { createCirclePinStore, localStoragePinIo } from './v2/circlePinStore.js';
// SILENT out-of-circle delivery — the per-user "shared with me" store + its pure projector/opener, and the
// inbound `shared-copy` peer handler that lands relayed sealed copies into the store (web ≡ mobile).
export { createSharedWithMeStore, localStorageSharedWithMeIo,
  podSharedWithMeIo, tieredSharedWithMeIo } from './v2/sharedWithMeStore.js';
export { buildSharedWithMe, openSharedCopy } from './v2/sharedWithMe.js';
export { makeHandleSharedCopy } from './core/handlers/sharedCopyReceive.js';
// SILENT out-of-circle delivery — the network-derived sealing OPENER bridge (web≡mobile).
export { openerForIdentity, deviceSharedCopyOpener } from './v2/sharedCopyOpener.js';
// N2 — per-option consequence registry (ⓘ "Gevolgen als je dit kiest…").
export {
  CONSEQUENCE_OPTIONS, hasConsequence, consequenceKeyFor, attachConsequences,
} from './v2/optionConsequences.js';
// N3 — role templates (gast / observer / externe-vrijwilliger starter set).
export {
  ROLE_TEMPLATES, ROLE_TEMPLATE_IDS, roleTemplateById, applyRoleTemplates,
} from './v2/roleTemplates.js';
export {
  eventCircleId,
  // circle-scoped stream + chip filters.
  buildCircleStream, CIRCLE_STREAM_KIND_FILTERS,
  projectEntries, allCircleRows, circleRows, chatRows, agentTrailRows, mutedActorSet, sendersToPlace,
  // C15 — per-circle chat projection (excludes the silent system lane).
  buildCircleChat,
  // Who a row is FROM, through the reveal ladder — for surfaces that carry the author on the row
  // (the noticeboard tab) rather than as a stream actor.
  memberLabelFor,
} from './v2/circleStream.js';
export { agentActivityRows } from './v2/agentActivity.js';
export { advancedOpRows } from './v2/advancedSurface.js';
export { settingsProjection, SETTINGS_SCOPE_ORDER } from './v2/settingsProjection.js';
// The params manifest carries the restore-settings FLOW declaration — the mobile shell's
// flow painter reads it (web imports the file directly; same package).
export { paramsManifest } from './v2/paramsManifest.js';
// profile-update propagation (Phase-4 Wave B) — the roster "pull-me" signal substrate:
// the diff comparator, the silent-entry kind, the announce (admin) + receive (member) factories.
// The disclosure diff-gate's comparers, from the registry that owns the release vocabulary. (They used to be
// re-exported through `v2/rosterUpdated.js` — retired with the pull-me, 2026-09-22.)
export { changedReleaseKeys, releaseUnchanged } from '@onderling/agent-registry';
// B2 — per-circle ADDRESS announcing: the proven "here is where I answer in this circle" record,
// the admin's post-join propagation (the only party that can reach both a newcomer and the circle),
// and the receive half that records it AND refreshes who may speak, from one roster read.
export {
  CIRCLE_ADDRESS_ANNOUNCE_KIND, selfWebidOf, announcementsFromRoster, ownAnnouncementFor,
  announceOwnCircleAddress, announceOwnCircleAddressIfChanged, propagateCircleAddressesAfterJoin,
  isValidCircleAddressAnnounceEnvelope, makeCircleAddressAnnouncePeerHandler,
} from './v2/circleAddressAnnounce.js';
// per-circle bottom tabs derived from policy.features (v2 §1).
export { buildCircleTabs, DEFAULT_CIRCLE_TAB, featureActionLabelKey, featureTabId, featureForTabId, itemsTabTarget, itemsKindsRow, openTabView, tabViewOn } from './v2/circleTabs.js';
// δ.2 — per-message delivery state (pending / sent / failed) for the
// optimistic circle chat send.  Sibling of the in-memory EventLog;
// read at bubble render time so users can see fan-out status + retry
// failed sends.
export { createDeliveryStateMap } from '@onderling/kring-host/deliveryState';
// the map a shell makes: the substrate's plus the 'waiting for a connection' words after a while
export { createAppDeliveryMap } from './v2/deliveryState.js';
// Phase 2 — shared circle chat send primitives (optimistic event + best-effort fan-out) for web + mobile.
export { circleChatMessageEvent, broadcastCircleFanOut } from '@onderling/kring-host/circleBroadcast';
// Phase 3 — the shared circle label→candidate lookup (live fetch + base), web + mobile.
export { makeCircleLookup } from './v2/circleLookup.js';
// Shared composer affordances — slash-suggest pool/filter + bash-style input history (web + mobile).
export { buildCommandPool, suggestCommands, createInputHistory } from './v2/commandSuggest.js';
// Conversational follow-up for `needsForm` dispatches — shared so the circle composers elicit a missing
// field the same chat-native way (web + mobile); the mobile core/followUp.js re-exports these.
export { beginFollowUp, beginFormFollowUp, completeFollowUp, completeMultiFieldFollowUp, pickPromptKey } from '@onderling/kring-host/followUp';
// Shared one-line circle bot reply text (web + mobile) — verb-aware Added:/Completed: phrasing.
export { circleReplyText, circleReplySaid } from './v2/circleReply.js';
// 1:1-bot chat gate — the CONVERSATION assistant-header strip shows ONLY in a genuine 1:1-with-a-bot
// chat, hidden on multi-person circles (web ≡ mobile; one shared decision).
export { oneToOneBotLabel } from './v2/botChat.js';
// Part D — scope a circle's catalogue to its apps (drops basis infra ops like /me); web + mobile.
export { scopeCatalogueToApps, circleAppsOn, circleAppsNarrowing, circleCatalogueApps } from './v2/circleCatalogueScope.js';
// E3 — shared record-panel auto-refresh helpers (web EventRouter + mobile post-mutation).
export {
  REFRESHABLE_VERBS, panelMatchesItemRef, itemRefFromReply, collectStalePanels,
} from './panelRefresh.js';
// D1 (§5A) — per-circle action-frequency counter behind the quickActions block.
export { createActionFrequencyStore, actionFrequencyIo } from './v2/actionFrequency.js';
// C9 — the ONE circle data-policy: `policy.pod` is the single vocabulary,
// mapped once to the send-path dataMove branch + the PseudoPod store mode +
// the catch-up strategy, so no consumer re-derives the pod posture itself.
export {
  CIRCLE_DATA_POLICIES, DATA_MOVE_BRANCHES, STORE_MODES, DATA_POLICY_MAP,
  LEGACY_MODE_TO_POLICY, normalizeDataPolicy, resolveCircleDataPolicy,
  circleDataMove, circleStoreMode, circleCatchUpStrategy, circleHasPod,
} from './v2/circleDataPolicy.js';
// α.1a/b — screen "recipe book" model + per-block content materializer
// (v2 §2 RECEPT · SCREEN-WEERGAVE INRICHTEN).
export {
  BLOCK_TYPES, BLOCK_DESCRIPTORS, blockTypesFor, EMPTY_RECIPE_BOOK,
  emptyRecipe, normalizeRecipe, defaultConfigForBlock,
  addBlock, removeBlock, moveBlock, updateBlock,
  normalizeRecipeBook,
  addRecipe, renameRecipe, removeRecipe,
  setActiveRecipe, getActiveRecipe, updateRecipe,
  createCircleRecipeStore, localStorageRecipeIo,
} from './v2/circleRecipe.js';
export {
  materializeBlock, materializeRecipe,
} from './v2/circleRecipeBlocks.js';
// γ.3 — recipe conflict detection + resolution (Phase 9 sync absorption).
export { detectRecipeConflicts, applyResolution } from './v2/recipeConflict.js';
// γ-next.recipe — receiver + pending-cache substrate for the recipe broadcast.
export { makeCircleRecipePeerHandler }              from './v2/circleRecipeReceiver.js';
export { createCircleRecipePendingStore }           from './v2/circleRecipePending.js';
export {
  createCircleRecipePendingStoreLocal,
  localStorageCircleRecipePendingIo,
} from './v2/circleRecipePendingStorage.js';
// α.2a/b — user-owned cross-circle screens (Stream / custom views).
export {
  EMPTY_SCREEN_BOOK, ALL_CIRCLES,
  emptyScreen, normalizeScreen, isAllCircles, effectiveCircleIds,
  addCircleToScreen, removeCircleFromScreen, setAllCircles,
  normalizeScreenBook,
  addScreen, renameScreen, removeScreen, setActiveScreen, getActiveScreen, updateScreen,
  createUserScreenStore, localStorageScreenIo, localUserScreenStore, SCREEN_VERSIONS_KEY,
} from './v2/userScreens.js';
export { materializeScreen, forYouRows } from './v2/userScreenBlocks.js';
export { createBannerDriver, notifyPolicyKey } from './v2/notifyBanner.js';
// δ.1 — per-screen materialized-blocks cache (cache-first render + bg refresh).
export { createScreenBlocksCache } from './v2/screenBlocksCache.js';
export {
  createScreenBlocksCacheLocal,
  localStorageScreenBlocksCacheIo,
} from './v2/screenBlocksCacheStorage.js';
// per-circle activity preview + unread count for launcher tiles.
export { buildTilePreviews, renderSubtitle, bumpSeenAt, countsAsUnread, seenOnLeave, subscribeTileChanges } from './v2/circleTilePreviews.js';
// claim router: mirror claimed tasks into the personal circle
// when the per-circle override has flowThrough.tasksToPersonal.
export { routeClaim, makeAfterClaimHook } from './v2/claimRouter.js';
// reciprocity (chat-off consumer-side): pure helpers + the
// save-for-later message queue.  Compose integration is the follow-up.
export {
  isRecipientUnavailable, buildUnavailableNotice,
  createMessageQueue,
} from './v2/reciprocity.js';
// skill-match source: rank circle members / agents / hop candidates
// against a free-text question. Renderer is `buildOfferingMatches`.
export { tokenize as tokenizeOfferingQuery } from '@onderling/kring-host/findOfferingMatches';
export { findOfferingMatches, buildFindExtras, askFitsOffering } from './v2/offeringFit.js';
// Nearby screen model: intersect local-network peers with my skills.
export {
  buildNearbyModel,
  pickSkillText as pickNearbySkillText,
  pickPeerLabel as pickNearbyPeerLabel,
} from './v2/circleNearby.js';
export { createProximitySession, nearbyActions } from './v2/circleProximity.js';
export { makeNearbySessionAdapter }             from './v2/nearbyDiscoverability.js';
export { createNetworkChangeWatcher }           from './v2/networkChangeWatcher.js';
export { createNearbyScreen, NEARBY_ACTION_LABELS, NEARBY_ASK_LABELS, NEARBY_INVITE_LABELS, NEARBY_INVITE_NOTES, nearbyVisibilityKey, nearbyStateLine }
                                                from './v2/nearbyScreen.js';
export {
  createAsk, isAskLive, evaluateIncomingAsk, askActions, answerAsk,
  ASK_DEFAULT_TTL_MS, ASK_MAX_TTL_MS, ASK_MAX_TEXT,
} from './v2/nearbyAsks.js';
export { createAskChannel, ASK_MESSAGE, ANSWER_MESSAGE, ASK_MAX_TAGS }
                                                from './v2/nearbyAskChannel.js';
export {
  roomAllows, createCard, receiveCard, createChatMessage, receiveChatMessage, createRoomChat,
  CARD_MESSAGE, CHAT_MESSAGE, CARD_MAX_LABEL, CARD_MAX_LINE, CARD_MAX_TAGS, CHAT_MAX_TEXT,
} from './v2/nearbyRoom.js';
export {
  invitePublishAllows, mayPublish, prepareBroadcastInvite, isInviteLive, receiveInvite, inviteActions,
  BROADCAST_INVITE_MAX_TTL_MS, INVITE_MESSAGE,
} from './v2/nearbyInvites.js';
export {
  RETENTION_CHOICES_DAYS, DEFAULT_RETENTION_DAYS, normalizeRetentionDays, retentionFromDays, daysToMs,
} from './v2/retentionPref.js';
export { bindCircleAddressKeys, forgetCircleAddressKeys, circleSigningKeyOf, hasProvenCircleAddress, circleAddressSetOf }
                                                from './v2/circleAddressKeys.js';
export { useCircleSigningIdentity, installCircleSigningIdentities }
                                                from './v2/circleSigningIdentity.js';
export { createCircleSenderAuthorization, SENDER_REASON }
                                                from './v2/circleSenderAuthorization.js';
export {
  DEFAULT_SHARE_NKN_ADDRESS, normalizeShareNknAddress, shareableAddress,
  SHARE_NKN_ADDRESS_PARAM_KEY,
} from './v2/addressSharing.js';
export { registerCircleAddresses, unregisterCircleAddresses, registerCircleAddressesOnRelays, unregisterCircleAddressesOnRelays }
                                                from './v2/circleAddressRegistration.js';
export {
  createConnectionPoints, pointAddErrorKey, isRelayUrl, POINT_SOURCE, POINT_SOURCE_LABELS, POINT_KIND, POINT_STATUS_LABELS,
  pointStatus, relayUrlsForCircles, contactRelayScope, cardPointLeftOut, cardPointOnAddSheet,
  // The RN launcher consumes these three via this entry — they were MISSING here (Metro interop turns a
  // missing named export into `undefined`, so the points screen crashed only when opened; the
  // basisIndexExports guard in basis-mobile now pins every launcher import against this entry).
  adoptExistingRelay, asyncStorageConnectionPointsIo, localStorageConnectionPointsIo,
  bootRelayUrls,
  recordJoinedCirclePoints,
  withRiddenCircles, pointCarriesLine, pointRemoveImpactLines,
  // the invite's relay and a removed point that was the relay setting (the phone launcher reads both through this entry)
  inviteRelayUrl, removingForgetsRelaySetting,
  takeUpPoint,           // the one way a point is taken up: by hand, and the point a restore or an offer names
  takeUpPointByHand,     // recorded as the person's own, then taken up: the points screen's add
} from './v2/connectionPoints.js';
export {
  createFallbackOffer, fallbackOfferStateIo, takeBackFallbackOffer, FALLBACK_OFFER_ACTION, OFFER_AFTER_PEERS, OFFER_COOLDOWN_MS,
} from './v2/addressFallback.js';
export { membersStillWithoutAddress } from './v2/missingAddresses.js';
// Re-exported THROUGH the composer: a shell imports basis and nothing else from apps/
// (`shellLayering.test.js`), so basis-mobile reaches pinboard's fallback-report hook via here.
export { setAddressFallbackReportHook } from '@onderling-app/pinboard';
export {
  DELIVERY, DELIVERY_ORDER, DELIVERY_LABELS, deliveryStates, isDeliveryState,
  advanceDelivery, deliveryAfterSend, receiptPolicy, shouldSendReceipt,
  receiveReceipt, RECEIPT_MESSAGE,
} from './v2/deliveryState.js';
export {
  deliverySettings, createDeliverySettingsStore, localStorageDeliveryIo, asyncStorageDeliveryIo,
  setDeliverySettingsChangedHook,
  deliveryLabelFor, withDelivery, makeReceiptSender, applyReceipt, makeReceiptReceiver,
  DELIVERY_PRESENTATION, deliveryPresentation,
} from './v2/deliverySettings.js';
export {
  defaultConversationKinds, availableConversationKinds, TEMPLATE_CONVERSATION_KINDS,
  resolveConversationKinds, setConversationKind, conversationKindsOf,
  // The kind a chat line IS — named once so a surface that has to recognise one (e.g. a shell deciding
  // whether an inbound entry should refresh its conversation) cannot hardcode a second copy of the string.
  CHAT_KIND,
} from './v2/conversationKinds.js';
// The MEMBERSHIP lane's entry kind — what a statement about who is in a circle lands as on the device log. Named
// once, so a shell that refreshes its members view on one cannot hardcode a second copy of the string.
export { MEMBERSHIP_LANE } from './v2/membershipManifest.js';
export { makeSharedCirclePeerScope } from './v2/sharedCirclePeerScope.js';
// agent-add admin approval: proposal-like flow for
// joining an LLM agent to a circle whose `agents` axis is admin-approval.
export {
  shouldGateAgentJoin, buildAgentRequest,
  approveAgentRequest, rejectAgentRequest, pendingAgentApprovers,
  createAgentRequestStore,
} from './v2/agentRequest.js';
// pod-migration warning on policy change (red callout).
export { classifyPodChange, renderPodMigrationCopy } from './v2/podMigrationWarning.js';
// per-attribute view-as split ("WHAT SARA SEES DOESN'T").
export {
  isVisibleTo, splitViewAsAttributes, viewAsCounts, OPENNESS_LEVELS,
} from './v2/viewAsAttributes.js';
// Stream per-row actions + pinned compose.
export { actionsForStreamRow, buildStreamComposeContext } from './v2/streamActions.js';
// Taken (tasks) tab — task-store item → stream-row projection (shared web≡mobile).
export { buildTaskRows, taskItemToStreamRow, taskStatusOf, taskStatusShown, taskRowItem } from './v2/taskRows.js';
// the /transports line both shells paint (the mode by its label, never the value 'relay')
export { transportsStatusLine } from './v2/circleSettingsControls.js';
// holiday-mode extension shortcuts + outgoing auto-reply.
export {
  extendHolidayDays, setHolidayUntil, buildHolidayAutoReply,
} from './v2/holidayShortcuts.js';
// Folio "My things" notes-list (private circle).
export {
  itemOwner, isMyPrivateItem, buildMyThings, myThingsFromListFiles,
} from './v2/folioMyThings.js';
// Folio "Shared by me / Shared with me" filters.
export {
  FOLIO_SHARE_FILTERS, isSharedByMe, isSharedWithMe,
  buildSharedFiles, sharedFilesFromListFiles,
} from './v2/folioSharedFilters.js';
export { VIEWER_KINDS, viewAsDirectory } from './v2/circleViewAs.js';
// MEMBERS tab → member-persona card + self-view (thin projections over the C7 reveal-state +
// amount presets `handle → profile → full`).
export {
  personaAttributes, memberPersonaView, selfViewSplit,
  personaPresetKeys, revealPresetLabelKey, PERSONA_TIER_KEYS, REVEAL_PRESETS,
  revealPresetWords, viewerChipLabel,
} from './v2/memberCards.js';
export { normalizeCircleMembers, circleMemberCount } from '@onderling/kring-host/circleMembers';
// 5.9d — Proof-of-Location placeholder seam (real attestation deferred).
export { getCirclePolStatus, formatPolStatus, formatAttestedAt } from './v2/circlePol.js';
export {
  COMPLAINT_TYPES, ADVISOR_DEFAULTS, makeTooBusyEvent, computeAdvice, advisorShownKey,
} from './v2/circleAdvisor.js';
export {
  OFFERING_AXES, DEFAULT_OFFERING, normalizeOffering, mergeOffering,
  MATCH_SOURCES, buildOfferingMatches,
} from '@onderling/kring-host/circleOfferings';
export { normalizeFolioFile, buildCircleFiles, circleFilesFromListFiles, folioFileOpenTreatment } from './v2/circleFolio.js';
// N5 — Drive tree (folder nav + rich rows).  Re-exported from folio's
// browser-safe barrel so web + mobile share one import path (folio/browser
// carries no node deps; realAgent already pulls it into both bundles).
export {
  folioLevel, breadcrumbs, parentPath, rowPath, rowName,
  formatFileSize, fileKind, glyphForFile, FILE_KIND_GLYPH,
} from '@onderling-app/folio/browser';
export {
  RULES_FIELDS, RULES_QUESTIONS, DEFAULT_RULES_DOC,
  normalizeRulesDoc, buildRulesDoc, isRulesComplete, isRulesEmpty,
} from './v2/circleRules.js';
export {
  DEFAULT_AVAILABILITY, normalizeAvailability, mergeAvailability, isPushSuppressed,
  createAvailabilityStore, localStorageAvailabilityIo,
  // Objective D — publish the pref to the shared substrate so other agents read it.
  podAvailabilityIo, tieredAvailabilityIo,
} from './v2/memberAvailability.js';
export { THEME, THEME_DARK, tagColors, AVATAR_TINTS, circleTint } from './v2/theme.js';
export {
  THEME_PREFS, DEFAULT_THEME_PREF, THEME_PREF_KEY,
  normalizeThemePref, resolveThemeName, createThemePrefStore, asyncStorageThemePrefIo,
} from './v2/themePref.js';
export {
  LOOK_IDS, DEFAULT_LOOK, LOOKS, PERSON_COLOURS, LOOK_PARAM_KEY, LOOK_EVENING_PARAM_KEY, EVENING_FROM_PARAM_KEY,
  EVENING_UNTIL_PARAM_KEY, normalizeLook, personColour, isEvening, lookAt, palette, lookChoiceModel, lookNow,
  lookSettingsFrom, headerColourSeed,
} from './v2/looks.js';
export { APPEARANCE_OP, THEME_PARAM_KEY } from './v2/appearance.js';
// the start: the logo, then its line becomes the tab bar's edge (both shells paint it from this)
export { START_LINE_AGENT_WAIT_MS, START_LINE_MS, START_LINE_TAPS_FROM, START_LINE_WAIT_MS, START_LOGO_PHONE_DISC, createStartLanding, startLinePlays, startLogo, startLineFrames, startLineTracks, whenAgentMayBoot, yieldToUi, createStartMove } from './v2/startLine.js';
export { buildMijViewModel, coarsenessLine } from './v2/personaView.js';
export { loadMijModel } from './v2/mijLoader.js';
export { offeringKeyFor } from './v2/offeringKey.js';
export { runFind } from './find.js';
export { EventLog, createEventLog, RETENTION_MS, RETENTION_DEFAULTS, makeAgentTrailEntry } from './eventLog.js';
export { attachTestBuildLogMirror, TEST_BUILD_LOG_PREFIX } from './log/testBuildMirror.js';
export { logReportView } from './log/logReport.js';
export { bootMark, startStallWatch } from './log/bootTimeline.js';
export {
  buildFormSpec, pickStrategy, validateAndCoerce,
} from './forms/buildFormSpec.js';
export { parseRelativeDate } from './forms/parseDate.js';
export { IndexedDBStore, attachPersistence } from './storage/local.js';
export { PodSyncStore }                      from './storage/podSync.js';
export {
  initLocalisation, t, setLang, currentLang,
  detectDeviceLang, isInitialised,
} from './localisation.js';
// Shared locale blocks (`circle.*`, `consequence.*`, `role.*`) — both shells merge these so they can't drift.
export { sharedCircleLocale, sharedConsequenceLocale, sharedRoleLocale, sharedHostLocale, sharedNounLocale, sharedLocale, mergeShared } from './locales/index.js';
export { fieldAfterLoad } from './v2/fieldAfterLoad.js';
export { yourNameOf, saveYourName } from './v2/yourName.js';   // "Your name": the one name field (the person's own editor)
export { itemKindChip } from './v2/embedChips.js';

// an admin's settings save: stated to the circle, written here only when that went out (web and phone)
export { statingPolicyStore, saveCircleSettings } from './v2/policyUpdateLane.js';
export { qrFit, QR_DENSE_VERSION } from './v2/qrFit.js';   // will a camera read this code: both shells' QR painters ask it
