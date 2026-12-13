/**
 * basis — portable real-Agent factory.
 *
 * Lifted from `src/web/realAgent.js` in so both the web entry
 * (`src/web/realAgent.js` → thin re-export) and the basis-mobile
 * bundle (`@onderling-app/basis/core-realAgent`) share one source.
 *
 * Topology (composes four real app agents on a shared InternalBus):
 *   - hostAgent   — household skills + calendar
 *   - chatAgent   — user-facing surface (via @onderling/secure-agent)
 *   - tasksCircle   — real tasks-v0 Circle agent
 *   - pinboardAgent  — real Pinboard NeighbourhoodAgent
 *   - folio       — Folio's ops, registered on the host agent (no agent of its own)
 *
 * Portability rules (per Project Files/conventions/node-portability):
 *   - NO direct browser DOM globals (window / location / document)
 *   - Browser-globals consumed via `typeof globalThis.X !== 'undefined'`
 *     guards so Node + RN runtimes degrade cleanly
 *   - `nknLib` is INJECTED by the caller (web injects the browser
 *     nkn-sdk; RN injects the RN-compatible build)
 *
 * Web-specific wiring (OIDC, window/location, DOM mounts) lives in
 * the wrapper at `src/web/realAgent.js` + `web/main.js`.
 */

import { storageName } from '../../v2/storageRegister.js';   // every storage name from the one register
import { withAnswers, RSVP_TYPE, rosterAnswerRule, ownAgendaAnswerRule } from '../../v2/rsvpItems.js';
import { THREAD_LANGS } from '../../v2/threadLangs.js';
import { keepCardRoutes } from '../../v2/cardRoutes.js';   // the routes a shared card keeps
import { TRANSPORT_MODES } from '../../v2/circleSettingsControls.js';
import {
  Agent, AgentIdentity, Bootstrap, InternalBus, InternalTransport, DataPart, Parts, TokenRegistry, CapabilityToken, WIRE_VERSION,
  PolicyEngine, anyRevoked, TrustRegistry, deriveCircleAddress, circleAddressSigner, signCircleLinkFromSeed,
  circleIdentity, signDeviceDelegation, deviceDelegationPubKey, deriveDeviceSeed, wireDeviceId,
  signDeviceRevocation, verifyDeviceRevocation, signDeviceStatement, STATEMENT_DOMAINS,
  deriveVaultAtRestKeyFrom, ownCircleAddressAnnouncement, CIRCLE_ADDRESS_ANNOUNCE_KIND,
  deriveCircleSeed, deriveCircleRoot, ceremonyCommitment, verifyCeremonyReveal, ceremonyRevealFacts, b64decode, authorityPubKeyB64Of, ownerRootFingerprint, signCeremonyReveal, b64encode, derivePersonKeySeed, derivePersonLinkKeySeed, personKeyPubKeyB64, loadPersonKey, storePersonKey, PERSON_KEY_KIND, personKeyFacts, signWithPersonKey, firstDeviceIdFor, signPersonKeyLink, sealToPersonKey, openFromPersonKey } from '@onderling/core';
import { readKeyChain, foldKeyEvents, rotateKeyEvent } from '@onderling/pod-client';   // the replace ceremony re-reads and re-keys the group-key chain
import { keyEventsFromRail, KEY_STATEMENT_BROADCAST } from '../../v2/keyRail.js';
import { replyLine } from '../../v2/replyLine.js';
import { landingEntryFor, assignedEntryFor, landingIdOf, markLandingRemoved } from '../../v2/itemLanding.js';
import { nextReadMarks, readMarksIdOf, NOTIFY_WINDOW_KEY } from '../../v2/readMarks.js';
import { parseCompanionClaim } from '../../v2/companionClaim.js';
import { deviceSharedCopyOpener } from '../../v2/sharedCopyOpener.js';
import {
  useCircleSigningIdentity, installCircleSigningIdentities,
} from '../../v2/circleSigningIdentity.js';
import { createCircleSenderAuthorization, SENDER_REASON } from '../../v2/circleSenderAuthorization.js';
import { createCircleAddressIndex, decidePeerSend, sendDecisionFields, personAllowedBy, createInviteExchange, exchangeKindOf, createHeldSends, HELD_SEND_RECHECK_MS, wireRefusedSend } from '../../v2/peerSendGate.js';
import { createNotUnderstood, isNotUnderstood } from '../../v2/notUnderstood.js';
import { log as structuredLog } from '@onderling/logger';
import { createRosterReadCache, isRosterRead } from '../../v2/rosterReadCache.js';
import { shareableAddress, SHARE_NKN_ADDRESS_PARAM_KEY } from '../../v2/addressSharing.js';
import { contactRelayScope, cardPointOnAddSheet, isRelayUrl, riddenRelayUrls } from '../../v2/connectionPoints.js';
import { createParamsService, basisParamRegistry } from '../../v2/paramsService.js';   // #36 — settable params surface
import { settingsSealStrategyForIdentity, sealStrategyForRecipients } from '../../v2/sharedCopyOpener.js'; // seal-to-self for settings + recipient-widened seal for view lanes
import { contentSealStrategy } from '../../v2/contentAtRest.js';   // the device's content-at-rest key — a person's own words on their own disk
import { KeyUnreadable, KeyMissing } from './keyUnreadable.js';   // a key that is there but will not read: the boot stops, nothing is minted (L1115)
import { createSealingBackend } from '@onderling/pseudo-pod';            // the seal above a blind local store
import { reportNotReadable } from '@onderling/local-store';   // the one register the not-readable notice reads
import { setShellContentSeal, onShellContentSeal } from '../../v2/localStoreSeal.js';        // hand the content key to the shell's own stores; NKN looks again when it arrives
import { followNknPersonas, nknClientFor } from '../../v2/nknFollow.js';
import { isNknOnForPersona, nknChoiceFrom, nknChoicesView } from '../../v2/nknSwitch.js';   // the one reader, asked by the invite path   // NKN per persona, on while the person has it on
import { wireEventLogPersistence } from '../../v2/eventLogPersistence.js';   // the device log hydrates HERE, where the key is
import {
  createHistoryMirror, hydrateHistory, exportHistoryArchive, restoreCheckFor,
  HISTORY_MIRROR_PARAM_KEY, HISTORY_RECENCY_DAYS_KEY, HISTORY_RECENCY_MAX_KEY,
} from '../../v2/historyMirror.js'; // the personal history store: sealed follower sink + instant-restore hydrate + archive export
import {
  probeSettingsMediumDetailed, isProbeSafeToAttach,
  computeSettingsConflicts, SETTINGS_SHARED_PROBE_PATH,
} from '../../v2/settingsRestoreGate.js'; // #36/#44 — probe-before-flush (no cross-key clobber) + the restore choices
import { MEMBERSHIP_LANE } from '../../v2/membershipManifest.js';
import { forkedActJudge } from '../../v2/forkedKeyActs.js';
import { GOVERNANCE_LANE } from '../../v2/governanceManifest.js';
import { makeMembershipRail, makeMembershipEmitter, MEMBERSHIP_CATCHUP_SUBTYPES, MEMBERSHIP_BROADCAST, MEMBERSHIP_RAIL_KINDS, COMPACT_SUPERSEDED_PROPS, addressBindsOnRow, whenCreateStored, railHoldsCreate } from '../../v2/membershipRail.js';
import { makeLateRecipientRetell } from '../../v2/membershipLateRecipient.js'; // the membership rider — statements ride the device log
import { makeItemsRail, makeItemsEmitter, routeItemsMirror, ITEMS_CATCHUP_SUBTYPES, OWN_ITEMS_CATCHUP_SUBTYPES, ITEMS_BROADCAST } from '../../v2/itemsRail.js';
import { makeFrontierReplay } from '../../v2/frontierReplay.js'; // the content re-root — item snapshots ride the device log
import { healRestoreList } from '../../v2/restoreListHeal.js'; // a circle missed on the restore list is written at the next boot
import { makeChatRail, makeChatEmitter, owedChatStatements, awaitingChatRecipients, ON_ITS_WAY, CHAT_CATCHUP_SUBTYPES, CHAT_STATEMENT_BROADCAST } from '../../v2/chatRail.js'; // the content re-root — chat messages ride the device log as signed render entries
import { GOV_CATCHUP_BATCH } from '../../v2/governanceCatchUp.js'; // the governance catch-up's reply subtype (the rate-limit exemption set)

/** The person's own device map carried between their devices (a self's delegation records). */
const OWN_DEVICE_RECORDS_SUBTYPE = 'own-device-records';

/** The CATCH-UP REPLY subtypes — the legitimate reconnect bursts the rate limiter must not eat
 *  (one replay serve is up to 1000 items against a burst-30 bucket). Replies only: requests and
 *  every other envelope stay bucketed, and each exempted reply still faces its rail's full
 *  verify-on-ingest gate. */
// The tiers a door may give the people it admits, by role. Never `private`: that is the owner's own, self only.
// A door's person reaches the member's ops at every role below admin (what a coordinator or an observer may do with
// a chore is the tasks app's role rule, read at the op); the admin reaches the admin's.
const DOOR_TIER_FOR_ROLE = Object.freeze({ coordinator: 'authenticated', member: 'authenticated', observer: 'authenticated', admin: 'trusted' });

const CATCHUP_REPLY_SUBTYPES = new Set([
  GOV_CATCHUP_BATCH,
  MEMBERSHIP_CATCHUP_SUBTYPES.batch,
  GRANTS_CATCHUP_SUBTYPES.batch,
  ITEMS_CATCHUP_SUBTYPES.batch,
  ITEMS_CATCHUP_SUBTYPES.offer,
  OWN_ITEMS_CATCHUP_SUBTYPES.batch,
  OWN_ITEMS_CATCHUP_SUBTYPES.offer,
  CHAT_CATCHUP_SUBTYPES.batch,
  CHAT_CATCHUP_SUBTYPES.offer,
  KEY_CATCHUP_SUBTYPES.batch,
]);
import { createSurfaceGrants, compileReadFilter, ownGrantsAllowList } from '../../v2/surfaceGrants.js';   // pair-a-view standing grants (the surface role) + the section→lane-filter compiler
// The grants LANE (V1 closing wave row 1): grant/revoke statements ride the device log between the
// owner's own devices; the registry above is a projection of this lane.
import {
  makeGrantsRail, makeGrantsFan, makeGrantsCatchUp, makeGrantsPeerHandler,
  deviceSetBindingVerifier, siblingDevices, OWN_DEVICES_SCOPE, GRANTS_CATCHUP_SUBTYPES,
} from '../../v2/grantsRail.js';
// A direct message is addressed to a PERSON but arrives at ONE device: the contact card carries the
// profile address, which every device derives from the same seed, and a relay maps one address to one
// socket. This carries a landed turn to the person's other devices so the thread reads the same on all
// of them — the grants lane's fan, pointed at conversation instead of authority.
import { makeContactTurnFan, makeContactTurnPeerHandler, CONTACT_TURN_BROADCAST } from '../../v2/contactTurnFan.js';
import { makeSiblingCarry } from '../../v2/siblingCarry.js';
import { createPersonKeySync, routePersonKeySync, PERSON_KEY_CARRY, PERSON_KEY_SELF_REVEAL } from '../../v2/personKeySync.js';
import { circleSendRoute } from '../../v2/circleSendRoute.js';
import { runWireShapeCheck } from '../../v2/wireRegister.js';   // the shape check under test, at the one wire call
import { createPrimaryDeviceChoice, SPINE_POINT_VAULT_KEY, SPINE_POINT_SUBTYPES } from '../../v2/primaryDevice.js';
import { pairRouteFor, findPairCircle } from '../../v2/pairRoster.js';
import { createPersonKeyChain } from '../../v2/personKeyChain.js';
import { createProfileFactsSync, routeProfileFactsBySender } from '../../v2/profileFactsSync.js';
import { createKnownPeersSync, routeKnownPeersBySender } from '../../v2/knownPeersSync.js';
import { backfillContactPersonas } from '../../v2/contactPersona.js';   // contacts from before the lens get `default`, where provable
import { bookRowsOf } from '../../v2/contactsSource.js';   // a listContacts reply's rows, whole
import { KEEP_DAYS_KEY, roomRetentionMs, makeRoomKeeper, earlierInTheRoom } from '../../v2/nearbyKept.js';
import { recordOwnAction, ownRetentionMs, OWN_RECORD_KEY, OWN_KEEP_WEEKS_KEY, ownActionRows, ownActionsExport, OWN_ACTION_KIND, noteOwnOutcome } from '../../ownActions.js';   // the person's own acts, at the outer waist
import { createRestartState, restartRefusal, asksRestart } from '../../v2/restartRequired.js';   // after a reloadRequired result the waist refuses writes until a new start
import { circleActRefusal, writeIntoRefusal, gateRefusalKey } from '../../v2/circleActGate.js';   // a person's write in a circle asks that circle's capability set, at the outer waist
import { keptPolicyChangesOf, requestKeptPolicyChanges } from '../../v2/keptPolicyChanges.js';   // a write into another circle judged as its receivers judge it
import { createCircleFollowSync } from '../../v2/circleFollowSync.js';
import { makeSyncSelection } from '../../v2/syncSelection.js';
import { leaveCircleLocally } from '../../v2/circleMembershipHygiene.js';
import { unregisterCircleAddressesOnRelays } from '../../v2/circleAddressRegistration.js';
import { isLaneCarriedItem, emitMemberProps, memberPropsPerCircle, signHeldJoins, creationStatement } from '@onderling/circles';
// The rules-update rider: a rules-doc edit fans a signed statement on the governance lane so the
// new doc + version reach every member peer-to-peer (pod-free — V1 closing wave row 2).
import { makeGovernanceRail, bindCircleGovernance, makeGovernanceBroadcast } from '../../v2/governanceAppWiring.js';
import { makeRulesUpdateEmitter } from '../../v2/rulesUpdateLane.js';
// …and the circle POLICY, the same way: a signed statement on the governance lane, caught up by joiners.
import { makePolicyUpdateEmitter, denyWinsMerge, POLICY_UPDATE_KIND } from '../../v2/policyUpdateLane.js';
import { normalizeCirclePolicy, decisionClassFor } from '../../v2/circlePolicy.js';
import { chainOfBodies, judgePolicyChain, membershipGateFor, proposalsOn } from '../../v2/governanceReceiverGate.js';   // the governed gate's host half
import { processRefusalLog } from '../../v2/refusalLog.js';   // every refusal says why
import { onEarlierCircleLink, frontier, signMemberProof, signJoinPair, verifyJoinPair, foundingGivesId, circleIdOfFounding, newFoundingNonce } from '@onderling/core';
import { derivePersonaNknSeed, nknAddressOfSeed, signNknCardProof, signNknKeyProof } from '@onderling/core';   // the persona's NKN address on its card
// a link proof made before the member was named in it says so in the device log (no circle id, no address)
onEarlierCircleLink(() => processRefusalLog().note({ tag: 'identity', lane: 'circle-link', check: 'link-proof', reason: 'earlier-link-proof' }));
import { makeKeyRail, makeKeyEmitter, KEY_CATCHUP_SUBTYPES } from '../../v2/keyRail.js';   // the group-key lane — sealed key events as signed spine statements
// The add-a-device offer (`onderling-enroll://`): the transport bootstrap the existing device
// shows as a QR and the freshly enrolled device consumes after its ceremony (#54 tail).
import { encodeEnrollOffer, sealOfferPersonas } from '../../v2/enrollOffer.js';
// The roster seed (pod-less enroll S1): a sibling serves its membership trail rows, device-set
// verified, so a trail-less enrolled device can project rosters and fold statements.
import {
  ROSTER_SEED_SUBTYPES, buildRosterSeedRequest, makeRosterSeedServer, makeRosterSeedReceiver,
} from '../../v2/rosterSeed.js';
import { SURFACE_NUDGE_SUBTYPE } from '../../v2/surfaceNudge.js'; // the reading half's contentless re-pull signal
import { CONNECTION_GRANT_SUBTYPE } from '../../v2/connectionPairing.js';
import { COMPANION_GRANT_OUTCOMES } from '../../v2/companionGrant.js';   // the words a grant to a node's agent ends on   // pairing: how the grant reaches the view that asked for it
import { paramsManifest } from '../../v2/paramsManifest.js';   // #36 — the params op contract (gates the waist branch)
import { VaultMemory, VaultLocalStorage, VaultEncrypted, migrateVaultToEncrypted, resealVault, dropUnopenable, seedFromString, seedToString, createKeyHolder } from '@onderling/vault';
import { wireSkill } from '@onderling/sdk';
import { createSecureMeshAgent, samePoint } from '@onderling/secure-agent';
import { createBrowserMultiCircleTasksAgent } from '@onderling-app/tasks/browser';
import { createBrowserPinboardAgent } from '@onderling-app/pinboard/browser';
import { assertPinboardHostBindings } from './pinboardHostBindings.js';
import { createRegistrySelfProfile } from '../../v2/selfProfileOverRegistry.js';
import { PINBOARD_OP_ALIAS } from '../../v2/pinboardOpAliases.js';
import { createBrowserFolioAgent } from '@onderling-app/folio/browser';
// agents — the read-only "your agents" surface (2026-07-09). buildAgentSkills
// derives the two defineSkill-shaped handlers (listAgents / viewAgent) from
// the agents manifest via wireSkill; registerAgentBundle both registers THIS
// device in the registry resource and returns the live registry handle.
import { buildAgentSkills } from '@onderling-app/agents/wireSkills';
// Canonical Member projectors — the chat-shell `listGroupMembers` item is a
// PROJECTION of the ONE Member (kring-host), not a hand-reshape.
import { memberFrom, memberToChatItem } from '@onderling/kring-host/circleMembers';
// install — the curated-catalogue SOURCE. commons-governance G1: when a
// bootstrap endorser root is configured (opts.commonsRoot), the default source
// is the REAL endorsement-backed catalogue (createCatalogueSource over signed,
// cardHash-bound recommendations); otherwise the local stub keeps the surface
// exercisable. Both satisfy the same { list, get } contract, so wireSkills /
// installCores are unchanged. Overridable via opts.agentsCatalogue.
import { createStubCatalogue } from '@onderling-app/agents/defaultCatalogue';
import {
  registerAgentBundle,
  createAgentRegistry,
  createEndorsementResource,
  createCatalogueSource,
  createCommunitySubscriptions,
  createProfile as registryCreateProfile,
  setOwn, removeOwn,
  isReservedPropertyKey,
  setDisclosure as setDisclosurePolicy, forgetDisclosureKey,
  releasedValues as releaseFromPolicy,
  createDriver, isDriverValue,
  driversFromProperties,
  effectiveDrivers,
  setCircleMembership as registrySetCircleMembership,
  removeCircleMembership as registryRemoveCircleMembership,
  circleMembershipsOf, chosenHandleOf,
  deviceDelegationOf, deviceDelegationsOf, profileHasOtherDevices, setDeviceDelegation as registrySetDeviceDelegation,
  ownedNodesOf, setOwnedNode, addPendingRevokes, clearPendingRevoke, pendingRevokesOf,
  isRequestable,
  effectiveProperties,
  profileFactsOf, withProfileFacts, factsDiffer, nextFactsAt, stampChangedFacts,
  firstMessagesOf, FIRST_MESSAGE_POLICIES, FIRST_MESSAGES_KEY, CIRCLE_MEMBERS_KEY, circleMembersMayWriteOf,
  PLUS_CEILING_KEY, isPlusCeiling, plusCeilingFor,
} from '@onderling/agent-registry';
// REQUESTABLE BRIDGE (host-wiring seam J6) — the recipient's per-circle task
// surface (`createTaskStore`) + the convergence handler (`requestableSkillHandler`)
// that mints a `request` task instead of executing an offering. Wired below onto the
// live host agent as the `requestOffering` peer-facing dispatcher op.
import { createTaskStore, requestableSkillHandler, memoryDataSource, createGenericAtomHandlers } from '@onderling/item-store';
import { matchProfileDrivers } from '@onderling/agent-registry';
import { isAwayNow } from '../../v2/memberAvailability.js';

/**
 * Pick the right vault for the runtime.  Used here only for the
 * HOST agent (in-process app skills; no cross-peer); the CHAT
 * agent's vault is selected by createSecureAgent's picker via the
 * identityVaultPrefix opt.
 */
const _memoryFallbacks = [];
/** The vault prefixes that fell back to MEMORY in this process (a host without durable storage for them). */
export function memoryVaultFallbacks() { return _memoryFallbacks.slice(); }

function makeBrowserVault(prefix, { durabilityMatters = false } = {}) {
  if (typeof globalThis.localStorage !== 'undefined') {
    try { return new VaultLocalStorage({ prefix }); } catch { /* defensive */ }
  }
  // A memory vault is a fine default for something reconstructible. It is NOT fine for an identity root,
  // and the difference was silent until 2026-07-30: React Native has no `localStorage`, so the owner root
  // landed here, was regenerated on every launch, and took every per-circle address with it — plus the
  // 24-word recovery phrase, which derives from the same root and therefore recovered nothing. Say so.
  if (durabilityMatters && typeof console !== 'undefined') {
    console.warn(
      `[realAgent] no durable storage for "${prefix}" — falling back to MEMORY. Anything derived from it `
      + '(per-circle addresses, the recovery phrase) is regenerated on the next launch. A host that has '
      + 'durable storage must pass its own vault.',
    );
  }
  _memoryFallbacks.push(prefix);
  return new VaultMemory();
}

/**
 * v0.7.P3a — try to restore an existing identity; generate fresh if
 * the vault is empty.  Either way returns a usable AgentIdentity.
 * (Host-only helper; createSecureAgent handles this for the chat side.)
 */
async function restoreOrGenerate(vault) {
  // generate ONLY when the vault says nothing is stored: a key that is there but will not read (a wrong at-rest key, a
  // storage error) stops the boot, never a new host key over the one issuer's (L1115)
  let held;
  try { held = await vault.has('agent-privkey'); } catch (err) { throw new KeyUnreadable('host-key', err); }
  if (!held) return AgentIdentity.generate(vault);
  try { return await AgentIdentity.restore(vault); } catch (err) { throw new KeyUnreadable('host-key', err); }
}

/**
 * An in-process agent's key must never be the owner root's or the chat identity's. Until 2026-10-23 the restore
 * wizard wrote the phrase's own bytes — the root secret — as the pinboard agent's seed; a device restored that way
 * carries it still. Such a vault gets a fresh seed before its agent starts (its stableId re-derives from the new
 * seed). Counts into `healed`; the caller says it once, with no key in the line. A vault checked once is marked, so
 * a relaunch reads one small value instead of deriving its key a second time.
 *
 * The mark is sound ONLY because nothing writes a root- or chat-derived seed into an in-process agent's vault any
 * more: the one path that did (pinboard's phrase restore) is deleted. A new path that writes such a seed must clear
 * this mark — or the check will not run again on a marked vault.
 */
const IN_PROCESS_KEY_CHECKED = 'in-process-key-checked';
async function giveFreshSeedIfShared(vault, forbiddenPubKeys, healed) {
  try {
    if ((await vault.get(IN_PROCESS_KEY_CHECKED)) === '1') return;
    // An empty vault is about to get a freshly generated key, which is never the root's or the chat's.
    const existing = (await vault.has('agent-privkey')) ? await AgentIdentity.restore(vault) : null;
    if (existing && forbiddenPubKeys.has(existing.pubKey)) {
      await vault.delete?.('agent-stable-id');
      await AgentIdentity.generate(vault);
      healed.n += 1;
    }
    await vault.set(IN_PROCESS_KEY_CHECKED, '1');
  } catch { /* an unreadable vault is restoreOrGenerate's case, not this one */ }
}

import { restoreOwnerRoot, handPersonasInto, personaWireAt, newDeviceId, DEVICE_DELEGATION_VAULT_KEY, RESTORE_PENDING_KEY, RESTORE_KEY_CHECK } from './ownerRootRestore.js';
import { createPersonaRuntime } from './personaRuntime.js';
import { personaVault, PERSONA_SLOT_KEYS, HELD_PERSONAS_VAULT_KEY, PAUSED_PERSONAS_VAULT_KEY, RECOVERY_SEAL_VAULT_KEY, RECOVERY_SEAL_LABEL } from './personaVault.js';
import { circleIdsFrom } from '../../v2/enrolForgets.js';
import { createRegistryCarrier, registryPodName, sealRecoveryFile, openRecoveryFile } from '../../v2/registryCarrier.js';
import { podSpaceName, withinPodSpace } from '../../v2/podSpace.js'; // several people or personas on one pod: each its own space // the registry survives the device
import { rosterSnapshot, bodyWithRosters, bodyWithRiddenRelays, rostersOf, bootstrapOfferFromRosters, aloneCirclesOf, aloneAsAdminOf, foundingsOf } from '../../v2/recoveryBootstrap.js';
import { stashEnrollOffer, pendingEnrollOffer, offerWithPersonaCircles, sealOfferDevices, offeredDevicesFor, parseEnrollOffer, openOfferEpochs } from '../../v2/enrollOffer.js';
import { parsePairUri } from '../qrSchemes.js';   // the pairing code's one reader (the declared pairCirclePeer op)
import { bindCircleAddressKeysFor } from '../../v2/householdRosterPairing.js';
import { createCatchUpAfterRefusal } from '../../v2/catchUpAfterRefusal.js';
import { createSpeakAsHeard } from '../../v2/speakAsHeard.js';
import { createSealHold, highestKeyVersion, highestVersionHeldBy } from '../../v2/sealHold.js';   // no seal between an address move and the rotation past the old address
import { makeParkedRejudge } from '../../v2/parkedRejudge.js';
import { sealingPublicKeyFromNetworkKey, sealingKeyPairFromNetworkKey } from '@onderling/pod-client';
import { ensureOwnerRoot, pickRootKeyStore, readCustodyMode, cutoverToDelegation } from './ownerRootCustody.js';
import { makeAgentTrailEntry, EventLog } from '../../eventLog.js';
import { createRestoreHold, HISTORY_LOADING, isHandedFounding, saysCreationAgain } from '../../v2/restoreHold.js';
import { createRestoreEpochSeek, RESTORE_EPOCH_SEEK_AGAIN_MS } from '../../v2/restoreEpochSeek.js';
import { createHeldCircleAsk } from '../../v2/heldCircleHeard.js';   // a held circle asks again when someone in it is heard
import { GOVERNANCE_KIND } from '../../v2/governanceLog.js';
import { KEY_LANE } from '../../v2/keyManifest.js';
import { ITEMS_LANE } from '../../v2/itemsManifest.js';
import { CHAT_LANE } from '../../v2/chatManifest.js';   // a restored device signs nothing it would chain from nothing
import { nearbyLevelWrites, NEARBY_CONTEXT } from '../../v2/nearbyLevel.js';
import { parseDateInput as parseCalendarDate } from '@onderling-app/calendar';
// Imported by RELATIVE path (not the `@onderling-app/household` package name)
// because basis doesn't carry household as a workspace dep yet (the
// dissolve is in progress).  Mirrors basis-mobile/composeManifests.js,
// which relative-imports the sibling app sources for the same reason.
//
// L3 — basis no longer depends on the legacy household skill registry
// (`skillRegistry.js` → `HOUSEHOLD_SKILL_REGISTRY`) or the legacy `HouseholdAgent`.
// Household ops route through the dissolved pure cores (`v2/householdApp.js`) on a
// dedicated in-process agent via `wireSkill` (see below). We import ONLY the store +
// the no-pod cross-device sync substrate from their submodules — NOT `index.js`, which
// re-exports the retired `HOUSEHOLD_SKILL_REGISTRY` / `HouseholdAgent`. The `InMemoryStore`
// (`HouseholdStore`) survives here solely as the no-pod sync mirror's substrate backing;
// the live item data lives in the per-circle `CircleItemStore` (householdService).
import { InMemoryStore as HouseholdStore } from '../../household/InMemoryStore.js';
import { buildHouseholdSubstrateStack }    from '../../household/substrateStack.js';
import { wireHouseholdSubstrateMirror }    from '../../household/substrateMirror.js';
import { buildHouseholdDataSource, besidePersistDb } from '../../household/persist.js';
import { memberShown }                     from '../../v2/personLabel.js';
import { householdManifest }               from '../../../../household/manifest.js';
import { basisManifest }                   from '../../../manifest.js';                  // basis's own op contract — the gate on the waist branch below
import { createLocalBuiltins }             from '../localBuiltins.js';                   // basis's own handlers: the table every shell has been dispatching around
import { mergeManifests }                  from '../../manifestMerge.js';
import { sharedCopyIdFor, sharedFieldsOf, withSharedMark } from '../../v2/sharedAppointment.js';
import { personaOfContact, DEFAULT_PERSONA } from '../../v2/contactPersona.js';
import { reachCardMessage } from '../../v2/nearbyRoomBinding.js';   // what the room self's key signs when it shares its card
import { isPairCircleId } from '../../v2/pairCircleId.js';
import { rowAuthorFor } from '../../v2/rowAuthor.js';
import { isDirectPayload } from '../../v2/directDoors.js';   // a block refuses direct contact, never a circle's   // an own appointment shared with a contact
import { composeExtensions }               from '../../v2/extensionCatalogue.js';   // the extensions a node runs with, checked + their types registered                // the catalogue `/help` prints from
import { listsManifest }                   from '../../../../lists/manifest.js';         // the composable lists' contract — the default table below serves it
import { ownStoreAsSelf, OwnViewRefused } from '../../v2/ownStoreAsSelf.js';   // a person's own lists as one self: default-deny
import { makeListsOps }                    from '../../v2/listsOps.js';
import { makeTasksOps, TASKS_IN_CIRCLE_OPS } from '../../v2/tasksOps.js';   // the bot's chores over the circle's store
import { linkOfferMessage, encodeLinkOffer, linkedBotsOf, LINK_OPS, LINKED_COMPANION_OP, IDENTITY_LINK_REVOKE_SUBTYPE } from '../../v2/identityLink.js';   // the identity link's offer, turns and revokes
import { createIdentityLinks }        from '../../v2/identityLinkView.js';   // the bot's statement → a contact row
import { makeCircleCalendarOps }           from '../../v2/circleCalendarOps.js';
import { createOwnDevicesStore }           from '../../v2/ownDevicesStore.js';                   // a person's own appointments, when the shell hands no store
import { makeCircleLists }                 from '@onderling/kring-host/circleLists';             // a person's own Agenda in their own store
import { calendarManifest }                from '../../../../calendar/manifest.js';                  // a household bot's calendar, over the circle's store
import { matchEntry, choicesOf }           from '../../v2/entryRef.js';
import { refuse, firstRefusal, refusalText } from '../../v2/refusal.js';                   // the one refusal shape, the one order
import { botDoorChecks } from '../../v2/botRungs.js';
import { opDeclared, allManifests } from '../../v2/manifestSources.js';                                            // the bot door's checks, declared once
import { assignAllowed, assignPolicyFrom, mayNamePeople, isSelfWord, ASSIGN_POLICY_KEY, NAMES_KEY, PASSED_KEY, PASSED_DAYS_KEY, passedPolicyFrom, passedDaysFrom, CANCEL_KEY, cancelPolicyFrom, ROLES_KEY, rolesPresetFrom } from '../../v2/botSettings.js';   // who may give a chore to whom, who sees names
import { buildStandardRolePolicy } from '@onderling-app/tasks';                              // the one role rule for chores                           // an entry by its id or a person's words
import { createSecureMeshEnvelopeAdapter } from '../sync/secureMeshEnvelopeAdapter.js';
import { isGenericOpId, decodeGenericOpId, isPeopleWritten, circleArg } from '@onderling/app-manifest';
import { makeSharedCirclePeerScope }        from '../../v2/sharedCirclePeerScope.js';
import { makeIsKnownPeer, rosterRowNaming } from '../../v2/knownPeer.js';
import { parseUntrustedJson } from '@onderling/core';
import { createTimeSlice } from '@onderling/core';
import { createInProcessSenderAuthorizer } from '@onderling/core';
import { seedDemoHousehold, sweepDemoSeedOnce } from './demoHouseholdSeed.js';
import { readLaneRetirements } from './laneRetirements.js';


/**
 * Boot two in-process Agents on a shared InternalBus:
 *   - `host` owns the household skills
 *   - `chat` is basis's invoking identity
 *
 * Returns the same shape as `createMockHouseholdAgent`:
 *   { manifest, callSkill, reset, state }
 *
 * @returns {Promise<{
 *   manifest: object,
 *   callSkill: (appOrigin: string, opId: string, args: object) => Promise<*>,
 *   reset: () => void,
 *   state: () => Array<object>,
 *   meta: { hostAddress: string, chatAddress: string, transport: 'internal' },
 * }>}
 */
export async function createRealHouseholdAgent(opts = {}) {
  // A circle CHANGED here — this node's own write, or a member's that landed — told to whoever listens
  // (`agent.onCircleChanged`): every shell hears it by construction, so a screen can keep its projection current
  // instead of reading again on every landing. Fed by the same two places as the composition hooks below.
  const circleChangedListeners = new Set();
  const circleChanged = (circleId, origin) => {
    if (typeof circleId !== 'string' || !circleId) return;
    for (const fn of circleChangedListeners) { try { fn(circleId, { origin }); } catch { /* a listener never breaks a write */ } }
  };
  // A DECISION IS A CHANGE TO ITS CIRCLE: a proposal or a vote is a statement on the circle's governance lane, which each
  // shell builds over this device log, so the log is where it is seen. Without this an open Decisions screen never heard a
  // vote from another device until it was left and opened again.
  try {
    opts.deviceLog?.subscribe?.((e) => {
      if (e?.type === GOVERNANCE_LANE && typeof e.circleId === 'string' && e.circleId) circleChanged(e.circleId, 'landed');
    });
  } catch { /* a log without subscribers: the screens re-read on open, as before */ }
  // Durable storage for every vault this agent makes for itself, when the host has some (the phone hands its
  // AsyncStorage this way); otherwise the runtime's own (localStorage), and memory only as the last resort.
  const pickVault = (prefix, o) => (typeof opts.vaultFor === 'function' ? opts.vaultFor(prefix) : null) ?? makeBrowserVault(prefix, o);

  // The agent's own words go through the shell's translator — resolved ONCE here (every shell hands `opts.t`; a bare
  // composition without one gets the keys, never English).
  const agentT = typeof opts.t === 'function' ? opts.t : (k) => k;
  /**
   * The translator for ONE call: the language the call carries (`ctx.lang` — a door hands the person's `/taal`), else the
   * bot's own. Per call, never a shared "current language": two people's turns may be in flight at once.
   */
  // only a language the shell speaks (the thread's `/taal` enum): anything else is the bot's own, and caches nothing new
  const callLang = (lang) => (typeof lang === 'string' && THREAD_LANGS.includes(lang) ? lang : null);
  const translatorFor = (lang) => (callLang(lang) && typeof opts.t === 'function' ? (k, p) => opts.t(k, p, callLang(lang)) : agentT);
  /** One op table per language (built on first use), so an app's own replies are worded in the call's language. */
  const perLang = (cache, lang, build) => {
    const key = callLang(lang) ?? '';
    if (!cache.has(key)) cache.set(key, build(translatorFor(key || null)));
    return cache.get(key);
  };
  /** The user's address-fallback setting, read LIVE (the host hands a getter) — every send asks, and so
   *  does the re-drive of messages that were held under the previous answer. OFF unless the person chose it: a
   *  composition that hands nothing (the box) must not reach members at their global key, which lets a relay link
   *  their circles — so only an explicit true turns it on. */
  const addressFallbackOn = () => (typeof opts.allowAddressFallback === 'function'
    ? opts.allowAddressFallback() === true
    : opts.allowAddressFallback === true);
  // Part G household — REAL `apps/household` store.  `chores`-as-an-array is
  // gone; all household state now lives in this `ItemStore`-backed store
  // (shopping/errand/repair/schedule items + tasks + contacts).
  //
  // OBJ-2 S1e — restart-survival: when the shell passes `householdPersistDb`
  // (web → `{ dbName: 'basis.household' }` IndexedDB; mobile →
  // `{ dbName, asyncStorage }` AsyncStorage; node → `{ path }`), back the
  // store with a persistent `CachingDataSource` so items survive a reload.
  // Default (undefined) → in-memory `MemorySource`, unchanged.  The actual
  // shell threading of `householdPersistDb` is a follow-up; realAgent just
  // accepts + wires it here.
  // (BUILT BELOW, once the content-at-rest key exists — see `contentSeal`. It has to be sealed from its
  // first write, and the key lives behind the identity vault, which this point in the boot is too early
  // for. `getCircleScope` below closes over it and only runs at op time, long after.)
  let householdDataSource;
  // Per-circle store registry (no-pod scoping). One shared DataSource; each circle gets an ItemStore
  // rooted at mem://household/circles/<id>/ so its list is its OWN. The legacy bucket ('household' /
  // no active circle) keeps the bare root, so the pre-partition pile stays reachable as a default.
  const householdStores = new Map();   // circleId → HouseholdStore
  function getCircleScope(circleId) {
    const id = (typeof circleId === 'string' && circleId) ? circleId : 'household';
    let store = householdStores.get(id);
    if (!store) {
      const rootContainer = id === 'household' ? 'mem://household/' : `mem://household/circles/${id}/`;
      store = new HouseholdStore({ dataSource: householdDataSource, rootContainer });
      householdStores.set(id, store);
    }
    return store;
  }
  // The active circle (shell-supplied) scopes a household call when the chat args don't carry one
  // (read verbs like listOpen aren't auto-scoped by the dispatch). circleId in args still wins.
  const getActiveHouseholdCircleId = typeof opts.getActiveCircleId === 'function' ? opts.getActiveCircleId : () => null;
  // The circle a call means when it names none: a household bot's own circle (its id is derived from the bot's key once
  // the identity is up, below), else the legacy bucket.
  let homeCircleId = 'household';
  function resolveCircleId(args) {
    return (circleArg(args) ?? getActiveHouseholdCircleId()) || homeCircleId;
  }
  // cluster L · L3 — household is now the UNIFORM wired path by DEFAULT (the legacy agent is retired).
  // Household ops route to the dissolved pure cores (`v2/householdApp.js`) over the per-circle
  // CircleItemStore, via `wireSkill` on a dedicated in-process household agent (built below). Same
  // DataSource (persistent if a persistDb was passed; in-memory no-pod otherwise). `opts.householdViaCircleStore`
  // is accepted but no longer gates anything — the wired path is unconditional (there is no legacy fallback).
  const householdApp = await import('../../v2/householdApp.js');   // pure cores for the wireSkill registration below
  const { wireStoreMirror, wireCircleStoreInbound } = await import('@onderling/item-store');
  const circleSyncWired = new Set();   // circleIds whose store↔mirror sync (publish + inbound) is wired (once each)
  // Cache-mode mirroring: a pod-backed circle's store runs over a per-circle cache-mode MEDIUM (write-through
  // to the pod). The platform provisions it (`opts.provisionCircleMedium`, web-woven) at circle-open, keyed
  // here; `dataSourceFor` hands it to the store at build time. Absent injection → the shared local backing.
  const circleMedia = new Map();          // circleId → cache-mode PseudoPod medium (DataSource-shaped)
  let householdService;   // built with `householdDataSource` below, for the same reason
  // The items lane (the content re-root) — ASSIGNED where the device log is handed over, further down; declared
  // here because `ensureCircleSync` (whose eager boot call runs first) closes over them for the per-type valve.
  let itemsRail = null;
  let itemsEmit = null;
  let ownStoreSync = null;   // the own scope's catch-up between the person's devices (built with the items lane)
  // The personal history mirror's state — assigned at the end of boot (the sync block); declared
  // here so the params dispatch (a live switch flip) can kick the reconciler.
  let historyMirror = null;
  // this device has hydrated the person's history from the mirror once (the host vault, sealed): the restore's own mark
  const HISTORY_HYDRATED_KEY = 'history-hydrated';
  const RESTORE_HOLD_KEY = 'restore-hold';   // {restoreAt, lifted}: the restore's hold, per restore (restoreHold.js)
  // the circles the last recovery file listed with only this person in them (aloneCirclesOf): what the retire's finish
  // screen proposes when nobody can answer for them, and the only circles the person's word may lift
  const RESTORE_ALONE_KEY = 'restore-alone-offer';
  // ...and of those, the ones the file names this person ADMIN of: the alone answer says their creation again there
  const RESTORE_ALONE_ADMIN_KEY = 'restore-alone-admin';
  // the facts of the creations this person founded, as the last recovery file carried them (`foundingsOf`)
  const RESTORE_FOUNDINGS_KEY = 'restore-foundings';
  // how long a held ceremony waits for the catch-up answers it asked for: the window a new point gives its catch-up
  const RESTORE_ANSWER_WAIT_MS = Number(opts.restoreAnswerWaitMs) || 15_000;   // a test that knows nobody answers may shorten it
  let historyMirrorOp = Promise.resolve();
  let historyMirrorSync = null;
  /** viewPubKey → { mirror, readsKey } — the per-view "edition" lanes (remote surface reads). */
  const viewLaneMirrors = new Map();
  const agentBootAt = Date.now();   // a refused token's log line says how long after boot it came (L196)
  let viewLanesSync = null;   // late-bound; surfaceGrants' change hook calls it before it exists
  // The chat lane (same handover point).
  let chatRail = null;
  let chatEmit = null;
  // The wired household ops (dissolved cores on the host). Everything else on the 'household'
  // app-origin (calendar_* passthrough, getChoreSnapshot, resolveContact, help, registerName)
  // routes to `hostAgent`; `household_briefSummary` is derived from the wired store (see callSkill).
  const HOUSEHOLD_WIRED_OPS = new Set([
    'addItem', 'markComplete', 'removeItem', 'listOpenItems',
  ]);
  // v0.7.7 — optional event publisher.  When supplied, mutation
  // skills publish item-changed events via this callback so the
  // chat-shell EventRouter routes them to matching threads.
  // Unblocks J8's "household alerts" real-event demo.
  const publishEvent = typeof opts.publishEvent === 'function'
    ? opts.publishEvent
    : () => {};

  // Opt-in demo scaffolding. OFF by default: a freshly created REAL circle must
  // show only real members (the creator + actual joiners) and no phantom tasks.
  // When explicitly enabled (demo deploy / journey fixtures), the factory seeds
  // the three named demo members (Anne/Karl/Maria) into the default tasks + pinboard
  // circles, the matching demo contacts, and the starter demo tasks/posts. Nothing
  // here fabricates peers into the `_sync` hint — that reads real state regardless.
  const seedDemoData = opts.seedDemoData === true;

  const bus = new InternalBus();

  // claim-router hook holder. Hosts call agent.setAfterClaimHook(fn)
  // post-construction (the hook typically needs agent.callSkill itself, so it
  // can't be passed in opts).  Default to a no-op.
  const claimRouterRef = { hook: typeof opts.afterClaimHook === 'function' ? opts.afterClaimHook : null };

  // Owner root — the one recovery secret for this account (step 1; other
  // sub-agents still generate independent random seeds until step 2 migrates
  // them onto the root). The default profile (= the chat identity below, which
  // the feedback no-login pseudonym uses) derives from it.
  // Custody: the SEED lives behind the platform key door; the phrase is never
  // persisted. The old vault survives only as the legacy migration source —
  // an install from before the cutover has its cleartext phrase adopted (and
  // removed) on the first boot through here. See ownerRootCustody.js.
  const ownerRootVault = opts.ownerRootVault ?? pickVault(storageName('vaultOwnerRoot'), { durabilityMatters: true });
  const rootKeyStore   = opts.rootKeyStore ?? pickRootKeyStore({ fallbackVault: ownerRootVault });
  // THE CUSTODY FORK (the non-resident root): a CUT-OVER device's key door holds its DELEGATION
  // seed and `ownerRoot` is NULL for the whole boot — the root exists only inside ceremonies,
  // reconstructed from the typed phrase. A pre-cutover install keeps today's root custody until
  // its next ceremony migrates it (the self-enroll migration).
  const custody = await readCustodyMode(ownerRootVault);
  // A phrase ceremony ran on this device and has not been finished (the restore-finish flow). Read once
  // at boot; the flow's first step clears it, so the shell asks exactly once.
  let restorePendingAtBoot = false;
  try { restorePendingAtBoot = !!(await ownerRootVault.get(RESTORE_PENDING_KEY)); } catch { restorePendingAtBoot = false; }
  let ownerRoot = null;
  let custodySeed = null;            // delegation mode: the key door's (delegation) seed
  if (custody.mode === 'delegation') {
    custodySeed = await rootKeyStore.getSeed();
    if (!(custodySeed instanceof Uint8Array) || custodySeed.length !== 32) {
      // A marker without a seed is a broken install — surface it, never mint a fresh identity
      // over it (that is how a person's circles silently become someone else's).
      // (data without its key: a reinstall can bring Android's copy of the data back, never the KeyStore keys)
      throw new KeyMissing('delegation-seed');
    }
  } else {
    ownerRoot = await ensureOwnerRoot({ rootKeyStore, legacyVault: ownerRootVault });
  }

  // Vault-at-rest: every vault holding KEY MATERIAL or capability tokens reads and writes
  // SEALED under a key derived from the owner root (never persisted — re-derived each boot).
  // The one-time migration seals a pre-cutover install's plaintext in place; the sentinel is
  // bound to this root's fingerprint, so restoring a DIFFERENT phrase starts those vaults
  // clean rather than leaving the previous person's sealed entries around undecryptable.
  // The trust-level vaults are sealed too (2026-11-25): who is trusted at which tier is metadata about people, and
  // both are read after the key; the key holder below keeps them readable across a ceremony's reseal.
  const atRestKey = ownerRoot ? ownerRoot.deriveVaultAtRestKey() : deriveVaultAtRestKeyFrom(custodySeed);
  const rootFingerprint = ownerRoot ? ownerRoot.fingerprint() : (custody.fingerprint ?? 'delegation');
  // Every sealed backing is RECORDED: the self-enroll migration (a root-custody device's ceremony
  // cutting over to delegation custody) must reseal them ALL old-key→new-key — missing one would
  // strand its entries under a key the next boot no longer derives.
  const sealedBackings = [];
  // THE ONE KEY HOLDER every sealed vault reads at each call. A ceremony that reseals the backings switches it inside
  // `rotate`, so a vault opened at boot (a trust registry, the grants) keeps working after the reseal in the same session,
  // and no read or write crosses the switch. Nothing inside a rotation may read a sealed vault (it would wait on itself).
  const atRestHolder = createKeyHolder(atRestKey);
  // The chat vault's backing, named here (it is sealed further down) because the first start after a phrase restore
  // proves the key in force on it before any vault drops a thing.
  const chatVaultBacking = opts.chatVault ?? pickVault(storageName('vaultChatId'));
  // THE PROOF BEFORE A DROP. The sentinel binds to the root's fingerprint, never to the at-rest key, so a passing
  // migration says nothing about the key. The restore sealed its KEY CHECK (`RESTORE_KEY_CHECK`) into the chat vault
  // under its own key: it opens under the key in force only when that key is the restore's. Absent or unopenable: no
  // proof, nothing is dropped, and the start says the key could not be read, as it would without this.
  let restoreKeyProof = null;
  const restoreKeyProven = () => {
    restoreKeyProof ??= (async () => {
      try { return (await new VaultEncrypted({ backing: chatVaultBacking, key: atRestHolder.current() }).get(RESTORE_KEY_CHECK)) != null; }
      catch { return false; }   // sealed under another key
    })();
    return restoreKeyProof;
  };
  // The first start after a restore PROVES the key before ANY drop: the migration below starts a vault clean when its
  // sentinel names another root, so with another person's phrase pending a key nothing proved (a damaged key door)
  // wiped every vault before the proof was asked. The old self is forgotten only after the new root has proved itself.
  const proveRestoreKeyFirst = async () => {
    if (!restorePendingAtBoot) return;
    let proven = false;
    try { proven = await restoreKeyProven(); } catch (err) { throw new KeyUnreadable('vault-sentinel', err); }
    if (!proven) throw new KeyUnreadable('vault-sentinel', new Error('the key in force opens nothing the restore wrote'));
  };
  const sealedVault = async (backing) => {
    await proveRestoreKeyFirst();
    // the sentinel's read is the boot's first read of a sealed vault: a storage error there is the same "could not read"
    // as a key's, said with the same words (L1115), never the generic failure
    try { await migrateVaultToEncrypted({ backing, key: atRestHolder.current(), fingerprint: rootFingerprint }); }
    catch (err) { throw new KeyUnreadable('vault-sentinel', err); }
    // the first start after a phrase restore: the same person's phrase keeps the sentinel (same root), but the restore
    // enrolled a new device id and so a new at-rest key; what the previous key sealed opens no more and goes now, before
    // anything reads it (another person's phrase resets the whole vault above, for the same reason). A restore starts
    // this device clean, whoever's phrase: the unsealed content goes by the forget note the restore also leaves.
    if (restorePendingAtBoot) {
      // proven above, before the migration
      try { await dropUnopenable({ backing, key: atRestHolder.current() }); }
      catch (err) { throw new KeyUnreadable('vault-sentinel', err); }
    }
    sealedBackings.push(backing);
    return new VaultEncrypted({ backing, key: atRestHolder });
  };

  // The settings-restore CONTEXT — retained past the boot block so the restore-settings FLOW's ops
  // (restore-probe / restore-merge / restore-resolve-mismatch) can act post-boot on the same medium
  // the gate probed. `conflicts` holds the probe's captured per-param diff WITH the pod values
  // (capture-then-flush: they survive the local-wins attach so "use theirs" stays honorable).
  const settingsRestoreCtx = { medium: null, attached: false, conflicts: [] };

  // Host agent — in-process app skills (household, tasks-v0, pinboard,
  // folio, calendar).  No cross-peer; vault picks the standard browser
  // localStorage path.  Built manually because it's a pure backend.
  const hostVault = await sealedVault(opts.hostVault ?? pickVault(storageName('vaultHostId')));
  // THE RESTORE'S HOLD (restoreHold.js): the first start after a phrase restore marks it, keyed by the restore's own
  // time (the key check it sealed); a device restored before the mark existed, or whose hold lifted, is not held. While
  // held, nothing is signed as an address the registry dates before the restore, until the history read answered.
  const restoreHoldMark = await (async () => {
    let mark = null;
    try { const raw = await hostVault.get(RESTORE_HOLD_KEY); mark = raw ? JSON.parse(raw) : null; } catch { mark = null; }
    if (restorePendingAtBoot) {
      let restoreAt = null;
      try {
        const raw = await new VaultEncrypted({ backing: chatVaultBacking, key: atRestHolder.current() }).get(RESTORE_KEY_CHECK);
        restoreAt = raw ? (JSON.parse(raw)?.at ?? null) : null;
      } catch { restoreAt = null; }
      if (restoreAt && mark?.restoreAt !== restoreAt) {
        mark = { restoreAt, lifted: null };
        try { await hostVault.set(RESTORE_HOLD_KEY, JSON.stringify(mark)); } catch { /* held for this start at least */ }
      }
    }
    return mark;
  })();
  const restoreHoldFounded = new Set(Array.isArray(restoreHoldMark?.founded) ? restoreHoldMark.founded : []);
  const restoreHoldAlone = new Set(Array.isArray(restoreHoldMark?.alone) ? restoreHoldMark.alone : []);
  // what the mark holds besides its start copy, kept live so a write after a lift never writes the lift away
  let restoreHoldLifted = restoreHoldMark?.lifted ?? null;
  // A RETIRE THE HOLD STOPPED (replaceDevice answered history-loading): Today says the retire is unfinished, also after a
  // restart, until a retire goes through. Kept in the hold's own mark (one record, no store of its own).
  let restoreRetirePending = restoreHoldMark?.retirePending === true;
  const restoreHoldMarkNow = () => ({ ...(restoreHoldMark ?? {}), founded: [...restoreHoldFounded], alone: [...restoreHoldAlone], lifted: restoreHoldLifted, retirePending: restoreRetirePending });
  // who hears the hold change (a retire left unfinished or finished, the hold lifted): Today's head, whichever door acted
  const restoreHoldListeners = new Set();
  const restoreHoldChanged = () => { for (const fn of restoreHoldListeners) { try { fn(); } catch { /* one listener never stops another */ } } };
  const markRetirePending = async (pending) => {
    if (!restoreHoldMark || restoreRetirePending === (pending === true)) return;   // a device not restored has no retire to finish
    restoreRetirePending = pending === true;
    try { await hostVault.set(RESTORE_HOLD_KEY, JSON.stringify(restoreHoldMarkNow())); } catch { /* said for this start at least */ }
    restoreHoldChanged();
  };
  const restoreHold = createRestoreHold({
    held: !!restoreHoldMark && !restoreHoldMark.lifted,
    // A circle on the registry may have history; one that is not has none to fork. The membership's date cannot tell a
    // circle joined since the restore from an old one: every facet written restamps it (setCircleMembership), and a
    // restore writes facets. So every registry circle is held, the safe side. A circle FOUNDED here meanwhile is the one
    // exception the hold knows itself: its creation passed this same check (not on the registry yet), so its address has
    // no earlier history; the hold remembers it, here in its own mark, so a restart does not hold the founder again.
    hadHistory: async (circleId) => {
      try { return !!(await readSelfCircleMemberships())?.[circleId]; } catch { return true; }
    },
    // A POD COPY CAN BE SHORT OR OLD: after the read, a circle with someone else who can answer (the person's own other
    // device, or another row on its roster) waits the answer window for their catch-up before this device signs there.
    // Not readable yet (early in the start, the roster unread) → waits: the safe side. Every own device with an address
    // counts, the lost phone too (its row stays until the retire): the hold cannot tell it from a live tablet, so a
    // restore nearly always waits ONE window, and what it held is tried again by itself when the window ends.
    settleMs: RESTORE_ANSWER_WAIT_MS,
    // the window starts at the later of the read and the first transport that answered: a read before any connect
    // does not spend it with nobody able to answer (connectPeerTransport calls `connected()`)
    connected: false,
    hasOthers: async (circleId) => {
      if ((await deviceSiblingRowsOf(circlePersonas.get(circleId) ?? primaryId)).some((d) => d?.address)) return true;
      const rows = (await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members;
      if (!Array.isArray(rows)) throw new Error('the roster is not readable');
      const me = circleSelf(circleId)?.webid ?? null;
      return rows.some((r) => { const id = r?.webid ?? r?.addr ?? null; return id && id !== me; });
    },
    founded: Array.isArray(restoreHoldMark?.founded) ? restoreHoldMark.founded : [],
    onFounded: (circleId) => {
      restoreHoldFounded.add(circleId);
      Promise.resolve(hostVault.set(RESTORE_HOLD_KEY, JSON.stringify(restoreHoldMarkNow()))).catch(() => { /* held as founded for this start at least */ });
    },
    alone: [...restoreHoldAlone],
    onAlone: (circleId) => {
      restoreHoldAlone.add(circleId);
      Promise.resolve(hostVault.set(RESTORE_HOLD_KEY, JSON.stringify(restoreHoldMarkNow()))).catch(() => { /* lifted for this start at least */ });
    },
  });
  restoreHold.onLift(async (by) => {
    restoreHoldLifted = { by, at: new Date().toISOString() };
    try { await hostVault.set(RESTORE_HOLD_KEY, JSON.stringify(restoreHoldMarkNow())); } catch { /* lifted for this start */ }
    restoreHoldChanged();
  });
  // a circle's creation on the membership lane is a founding (restoreHold.js); every other statement is only checked
  const mayChain = (circleId, lane, { kind } = {}) => restoreHold.mayChain(circleId, lane, { founding: lane === MEMBERSHIP_LANE && kind === 'create' });
  const restoreAskId = `ask-${b64encode(globalThis.crypto.getRandomValues(new Uint8Array(9)))}`;   // this start's ask id (ownAsk.js)
  // The shells' lane table hands the asker (circleLanes.restoreHoldHooks): a held ceremony asks exactly the lanes it waits on.
  const restoreCatchUpRef = { current: null };
  let hydrateAgainNow = () => {};   // set where the history read lives (historyMirrorSync's hydrate)
  /**
   * A HELD CEREMONY WAITS FOR ITS ANSWERS: the circles of `circleIds` still held in the lanes it signs in (membership for
   * the revokes, the key lane for the rotations) are asked now, and the ceremony waits the catch-up's window for them.
   * Returns the circles still held after that: none → it may sign; any → it signs nothing and says why.
   * With the owner `root` (a ceremony: the phrase is in hand), circles nobody answered are asked again from the later
   * epochs of the circle root (restoreEpochSeek.js): a recovery file older than a re-key names a retired epoch.
   */
  const awaitRestoreAnswers = async (circleIds, lanes, { root = null } = {}) => {
    const held = await restoreHold.heldOf(circleIds, lanes);
    if (!held.length) return held;
    hydrateAgainNow();   // the person acts now: the pod is read again now, not at the end of a growing back-off
    for (const c of held) askHeldCircle(c, lanes);
    const left = await restoreHold.whenAnswered(circleIds, lanes, RESTORE_ANSWER_WAIT_MS);
    // nobody answered: the recovery file may name an epoch the members have retired (restoreEpochSeek.js)
    if (!left.length || !root || !(await seekMembersEpoch(left, root))) return left;
    for (const c of left) askHeldCircle(c, lanes);
    return restoreHold.whenAnswered(circleIds, lanes, RESTORE_ANSWER_WAIT_MS);
  };
  // set beside the re-key, where the persona's move lives: true when a later epoch answered and was kept
  let seekMembersEpoch = async () => false;
  /** Ask one held circle's history for `lanes`: the person's own other devices first (they share the person's row, so a
   *  member walk never asks them), then the members. Never waits. */
  async function askHeldCircle(c, lanes) {
    let own = [];
    try { own = (await deviceSiblingRowsOf(circlePersonas.get(c) ?? primaryId)).map((d) => d.address).filter(Boolean); } catch { own = []; }
    Promise.resolve(restoreCatchUpRef.current?.(c, lanes, { own })).catch(() => {});
  }
  // …and again when someone in a held circle is heard (heldCircleHeard.js): a member who was offline at the start
  const heldCircleAsk = createHeldCircleAsk({
    held: () => restoreHold.status().held === true,
    heldOf: (ids, lanes) => restoreHold.heldOf(ids, lanes),
    lanes: () => [MEMBERSHIP_LANE, GOVERNANCE_KIND, KEY_LANE, ITEMS_LANE, CHAT_LANE],
    ask: (c, lanes) => askHeldCircle(c, lanes),
  });
  // The household and folio agents are gone — their ops are the host's, and the host key is the one issuer. An install
  // from before still holds the private keys they kept at rest; nothing owns those now, so they are forgotten here, at
  // every boot (an emptied prefix lists nothing, so after the first boot this does nothing).
  for (const prefix of ['cc-household-agent-id:', 'cc-folio-id:']) {
    try {
      const retired = pickVault(prefix);
      for (const key of await retired.list()) await retired.delete(key);
    } catch (e) { console.warn(`[realAgent] could not forget the retired keys under ${prefix}:`, e?.message ?? e); }
  }
  // The keys no in-process agent may hold: the owner root's (here) and the chat identity's (added once it exists).
  const notInProcessKeys = new Set(ownerRoot ? [b64encode(ownerRoot.derivedPubKey())] : []);
  const inProcessHealed  = { n: 0 };
  await giveFreshSeedIfShared(hostVault, notInProcessKeys, inProcessHealed);
  const hostId    = await restoreOrGenerate(hostVault);
  const hostTransport = new InternalTransport(bus, hostId.pubKey);
  const hostAgent = new Agent({ identity: hostId, transport: hostTransport });

  // Chat agent — the user-facing surface.  Built via @onderling/secure-agent
  // factory so every safety primitive (identity persistence, SecurityLayer,
  // mute/block, helloGate, signed WebID claim, audit log, …) is wired
  // by default rather than re-assembled per app.
  //
  // - bus: shared with hostAgent so chatAgent.invoke(hostAgent.address)
  //        works in-process via InternalBus
  // - vault: opt.chatVault wins (tests inject VaultMemory); otherwise
  //   picker chooses VaultLocalStorage by prefix 'basis.chat-id:'
  // - auditLog: persistent under 'cc-audit'; autoLogs identity.rotate /
  //   mute / claim.sign / caps.issue / peer.connect
  // - muteListVaultKey: persistent peer mute across reloads
  // - nknLib: not passed here — caller (web main.js / RN bundle)
  //   wires sa.peer.connect() once its runtime nkn-sdk is available
  // - onPeerMessage: not passed here — main.js wires it when connecting
  //
  // SECURITY: any opt below this comment that is RESET / DISABLED needs
  // a `// SECURITY: opted out — <reason>` comment per
  // Project Files/conventions/architectural-layering.md.
  // Default-profile chat identity: derive from the owner root. Build the vault
  // ourselves (respecting an injected opts.chatVault) so we can pre-seed it, then
  // hand it to the factory — whose restoreOrGenerate then RESTORES this seed.
  // Only seed when no READABLE identity exists: an existing install keeps its current
  // identity on this boot (a clean cutover re-keys via a wipe + re-onboard, never
  // silently here). An entry that exists but cannot be read (a plaintext write that
  // slipped past the sealed layer) is unrecoverable either way — re-deriving from the
  // root is the one repair that keeps the person reachable at their roster addresses.
  const chatVault = await sealedVault(chatVaultBacking);   // its backing is named above, by the restore's key proof
  // THE SEAL HOLD (sealHold.js): from an address move in a circle until a newer key version is stored, nothing is sealed there
  const sealHold = createSealHold({ vault: chatVault });
  await sealHold.load();
  // A NEXT CIRCLE ROOT BEING TAKEN (the hand-over from the device that re-keyed): until this device has switched, a key
  // statement signed by the NEW address cannot be bound here and would be refused for good ("unverifiable key-ref
  // binding": seen, the rotation that follows the hand-over arrived 5 ms before the switch). So the key lane's ingest
  // waits for a take in flight. Resolved the moment the switch is done or given up, never later.
  const circleRootTake = { current: Promise.resolve() };

  // ── CONTENT at rest ────────────────────────────────────────────────────────────────────────────
  // Key material was already sealed here; a person's own words were not. Their lists, messages and
  // search index reached IndexedDB, AsyncStorage and disk in the clear. The content key rides INSIDE
  // the sealed chat vault: exactly as durable as the identity (lose one and the other is gone anyway),
  // and resealed by the custody ceremony along with every other sealed backing — so the key rotates
  // while not one item byte is rewritten. See `v2/contentAtRest.js` for why it is not the vault key.
  // UNCONDITIONAL. There is no opt-out and no setting: content on this device is sealed, for everyone
  // (Frits, 2026-09-10 — *"it is just encrypted for everyone"*). An earlier version of this carried a
  // per-device toggle, defaulting to sealed; it is gone, because a switch nobody should ever flip is a
  // branch that has to stay correct forever in exchange for nothing.
  const contentSeal = await contentSealStrategy(chatVault);
  // The shells build their own stores (a circle's items, the search index, the device-log snapshot) and
  // cannot reach into this boot for the key, so it is published for them here. Deliberately NOT read back
  // by this agent: a test process boots several agents, and a shared holder would hand the second one's
  // key to the first one's stores. See `v2/localStoreSeal.js`.
  setShellContentSeal(contentSeal);

  // ── THE DEVICE LOG HYDRATES HERE, and it has to be here ────────────────────────────────────────
  //
  // Both shells used to hydrate it themselves, as the first thing they did. That was correct until the
  // snapshot became sealed, and then it was silently wrong: the read happened BEFORE this key existed,
  // so the backend handed back the raw envelope, `JSON.parse` threw, and `wireEventLogPersistence`
  // caught it and started empty — which is the right thing for a corrupt snapshot and the wrong thing
  // for one that is merely locked. The WRITE, later, was sealed. Sealed on the way out, unreadable on
  // the way back: every reload came up with no history at all, behind one console warning.
  //
  // So it moves in here, to the first moment the key exists — and still before anything appends (the
  // first `deviceLog.append` is several hundred lines below). One place, both shells, by construction:
  // a shell now hands over the storage and this decides when to read it.
  if (opts.deviceLog && opts.deviceLogIo) {
    try {
      const { hydrated } = await wireEventLogPersistence({ eventLog: opts.deviceLog, io: opts.deviceLogIo, onNotReadable: reportNotReadable });
      if (hydrated && typeof console !== 'undefined') console.info(`[device-log] hydrated ${hydrated} persisted entries`);
    } catch (err) {
      if (typeof console !== 'undefined') console.warn('[device-log] persistence wiring failed — in-memory this session:', err?.message ?? err);
    }
  }
  // Now the stores that hold content can be built, sealed from their first write.
  householdDataSource = opts.householdPersistDb
    ? await buildHouseholdDataSource({ ...opts.householdPersistDb, kind: 'lists' }, { strategy: contentSeal })
    : undefined;
  // THE EXTENSIONS this node runs with: their nouns join the stores' registry (checked: under their origin, no shadow,
  // their words their own); their free atoms run over the same circle stores. Refused ones bring nothing.
  const storeRegistry = householdApp.householdRegistry();
  const { installed: installedExtensions } = composeExtensions(opts.extensions, { registry: storeRegistry, firstParty: allManifests() });
  householdService = householdApp.createHouseholdService({
    registry: storeRegistry,
    dataSource: householdDataSource,
    dataSourceFor: (id) => circleMedia.get(id) ?? null,
    // what a write is made for, when a planned row made it (`opts.writeOrigin`: the host's runner's ambient origin)
    ...(typeof opts.writeOrigin === 'function' ? { originOf: opts.writeOrigin } : {}),
    // who made a NEW row written here (`madeBy`): the very ref the items lane signs this circle's statements with, from
    // the rail's own function (one source, so the maker's device and every receiver agree); none before the rail exists
    makerFor: (circleId) => itemsRail?.selfRefFor?.(circleId) ?? null,
  });
  // THE HISTORY KEYS (the replace ceremony's re-wrap, held locally): group-key versions this person is
  // entitled to that were wrapped to a RETIRED device's derivable sealing key. The ceremony unwraps them
  // with the old device's re-derived key and keeps the raw keys here, sealed at rest under this device's
  // own key, so sealed history opens on the replacement with nobody else online. Keys wrapped only to a
  // retired device's random vault key are not recoverable this way — an admin re-grant is the route.
  const historyKeysVault = await sealedVault(opts.historyKeysVault ?? pickVault(storageName('vaultHistoryKeys')));
  // the STRICT read: nothing stored is an empty chain; a chain that is there but will not read (a decrypt failure, not
  // JSON, not a list) throws, so nothing is written over it (L1115): the history keys are not re-derivable
  const readHistoryChain = async (circleId) => {
    let raw;
    try { raw = await historyKeysVault.get(`chain:${circleId}`); } catch (err) { throw new KeyUnreadable('history-keys', err); }
    if (raw == null || raw === '') return [];
    let chain;
    try { chain = JSON.parse(raw); } catch (err) { throw new KeyUnreadable('history-keys', err); }
    if (!Array.isArray(chain)) throw new KeyUnreadable('history-keys');
    return chain;
  };
  // the readers' view: what opens, else nothing (a reader never writes)
  const historyKeyChainFor = async (circleId) => { try { return await readHistoryChain(circleId); } catch { return []; } };
  const absorbHistoryKeys = async (circleId, chain) => {
    if (!Array.isArray(chain) || !chain.length) return 0;
    const cur = await readHistoryChain(circleId);   // throws on an unreadable chain: the merge is not written over it
    const byVersion = new Map(cur.map((k) => [k.version, k]));
    let added = 0;
    for (const k of chain) { if (!byVersion.has(k.version)) { byVersion.set(k.version, k); added += 1; } }
    if (added) await historyKeysVault.set(`chain:${circleId}`, JSON.stringify([...byVersion.values()].sort((a, b) => b.version - a.version)));
    return added;
  };
  // THE PERSONA RUNTIME (personaRuntime.js): the keys this device runs for the default persona — its profile seed, the
  // device seed its per-circle keys derive from, its delegation record, its per-circle identities, the authority its
  // commitments name, and its person key's starting point. Named once there; the agent reads it. Only 'default' runs.
  // THE PRIMARY: the self this device speaks as — its first held self, which the custody marker names ('default', the
  // general persona, whenever the device holds it; a device the person left it off names the first persona it was
  // handed). The two never substitute for each other: 'default' means the person's general persona, never "this device".
  // A marker naming a self this device does not hold is a broken install — refused, never a fallback to anything.
  const primaryId = custody.mode === 'delegation' ? custody.profileId : 'default';
  if (primaryId !== 'default') {
    let held = [];
    try { const list = JSON.parse((await chatVault.get(HELD_PERSONAS_VAULT_KEY)) ?? '[]'); held = Array.isArray(list) ? list : []; } catch { held = []; }
    if (!held.includes(primaryId)) throw new Error(`the custody marker names "${primaryId}", which this device does not hold — restore with the recovery phrase`);
  }
  // THE PERSONAS PAUSED HERE (a device entry): read once at boot — a paused persona does not run on this boot, in either
  // custody mode; pausing or resuming takes effect at the next one.
  const readIdList = async (key) => { try { const l = JSON.parse((await chatVault.get(key)) ?? '[]'); return Array.isArray(l) ? l.filter((x) => typeof x === 'string') : []; } catch { return []; } };
  const pausedAtBoot = new Set(await readIdList(PAUSED_PERSONAS_VAULT_KEY));
  const personas = new Map([[primaryId, await createPersonaRuntime({ profileId: primaryId, ownerRoot, custody, custodySeed, chatVault })]]);
  // …and the marker must AGREE with the door: the door's seed is the primary's delegation, so its public key is the one
  // the primary's handed record names. A marker rewritten at rest to name another held self would otherwise run that
  // self while every phrase check silently failed — a broken install, refused like an unheld one.
  if (custodySeed) {
    const handedPub = personas.get(primaryId)?.enrolledDevice?.record?.pubKey ?? null;
    if (handedPub && handedPub !== deviceDelegationPubKey(custodySeed)) {
      throw new Error(`the custody marker names "${primaryId}", but the key door holds another self's delegation — restore with the recovery phrase`);
    }
  }
  /** A persona's chat key and person key, registered as identities of ours that the persona owns (the secure agent then
   *  signs a send as it, on its own sockets). Idempotent; late-bound to the secure agent (`secureAgentRef`). */
  // A SELF'S DEVICE ADDRESS IS AN IDENTITY OF OURS FROM THE START — registered with the security layer as soon as the self
  // runs, before any transport: a sibling that greets that address first must be answered AS it (signed by the device
  // key), or it binds the address to another key for good. No transport is needed for this half.
  const registerDeviceIdentity = async (rt) => {
    const sa2 = secureAgentRef.current;
    if (!sa2 || !rt?.chatId || !rt.enrolledDevice || !rt.deviceDerivationSeed) return;
    try {
      const identity = await AgentIdentity.fromSeed(rt.deviceDerivationSeed, new VaultMemory());
      if (identity.pubKey === deviceDelegationPubKey(rt.deviceDerivationSeed)) sa2.registerSelfIdentity?.(identity.pubKey, identity, { owner: rt.chatId.pubKey });
    } catch (err) { console.warn(`[device-address] could not register a device identity: ${err?.message ?? err}`); }
  };
  const registerPersonaIdentities = async (personaId, rt) => {
    const sa2 = secureAgentRef.current;
    if (!sa2 || !rt?.chatId) return;
    const owner = rt.chatId.pubKey;
    try {
      sa2.registerSelfIdentity?.(owner, rt.chatId, { owner });
      if (!rt.personIdentity && rt.personKey?.seed) rt.personIdentity = await AgentIdentity.fromSeed(rt.personKey.seed, new VaultMemory());
      if (rt.personIdentity) sa2.registerSelfIdentity?.(rt.personIdentity.pubKey, rt.personIdentity, { owner });
    } catch (err) { console.warn(`[persona] ${personaId} could not register its identities: ${err?.message ?? err}`); }
    await registerDeviceIdentity(rt);
  };
  const persona = personas.get(primaryId);   // the primary's runtime: "this device speaks as"
  // A persona's NKN seed, from its secret root under the NKN label (@onderling/core personaNkn.js): the address its NKN
  // client opens at and its card carries. None while the persona has no root yet.
  const personaNknSeed = (rt) => (rt?.circleRoot?.seed instanceof Uint8Array ? derivePersonaNknSeed(rt.circleRoot.seed) : null);
  persona.personKey = persona.initialPersonKey;   // the persona's CURRENT person key — a rotation replaces it
  /** The current person key as a circle learns it: `{ version, pubKey }`, or null. */
  const currentPersonKey = () => (persona.personKey ? { version: persona.personKey.version, pubKey: persona.personKeyPubOf(persona.personKey) } : null);
  /** The same, with the link key's public half — what a CARD and a chain reply carry, so a contact can pin it and verify rotations. */
  const personKeyForContacts = () => (persona.personKey ? { ...currentPersonKey(), ...(persona.personKey.linkKeyPub ? { linkKeyPub: persona.personKey.linkKeyPub } : {}) } : null);
  // THE PERSON KEY ON THE WIRE (binding-levels §10.5 step 4): an identity the secure agent can sign envelopes with
  // (`sendAs`), registered as OURS at the security layer and as an address on the relays. It is what a device
  // speaks as when nothing else of it is known to the other end — the enrolling device's first requests to its
  // sibling, the sibling's parcel back — and what the sender authorizer admits live as our own current key. The
  // static profile key stops being spoken and stops being admitted; a rotation swaps this identity out.
  persona.personIdentity = persona.personKey ? await AgentIdentity.fromSeed(persona.personKey.seed, new VaultMemory()) : null;
  const personAddress = () => persona.personIdentity?.pubKey ?? null;
  /** The relay proof for the person address: the same challenge-signing contract as a per-circle alias. */
  const personAddressSigner = () => (persona.personKey ? (message) => signWithPersonKey(persona.personKey.seed, new TextEncoder().encode(message)) : null);
  /** `[{ address, sign }]` — what a shell hands its relay alias registration beside the per-circle addresses. */
  /** A self's DEVICE ADDRESS binding — its delegation key on this device, signed by its device seed: where the person's
   *  other devices reach this one. Registered beside the person address, on that self's sockets only. */
  const deviceBindingOf = (rt) => {
    if (!rt?.enrolledDevice || !rt.deviceDerivationSeed) return null;
    try {
      const seed = rt.deviceDerivationSeed;
      return { address: deviceDelegationPubKey(seed), sign: (message) => signWithPersonKey(seed, new TextEncoder().encode(message)) };
    } catch { return null; }
  };
  const ownAddressBindings = () => [
    ...(personAddress() ? [{ address: personAddress(), sign: personAddressSigner() }] : []),
    ...[deviceBindingOf(persona)].filter(Boolean),
  ];
  const secureAgentRef = { current: null };   // late-bound: the secure agent is created further down this scope
  const isKnownPeerRef = { current: null };
  // the contact door's "known": the same sources WITHOUT circle members (whether a member may write first is the
  // persona's own setting, over its own circles: `messageRequests.isMember`)
  const isKnownDirectRef = { current: null };   // the wire gate's "do I know this caller" (makeIsKnownPeer), bound once its sources exist
  const registerPersonIdentity = () => {
    const sa2 = secureAgentRef.current;
    if (!sa2 || !persona.personIdentity) return;
    try { sa2.registerSelfIdentity?.(persona.personIdentity.pubKey, persona.personIdentity, { owner: persona.chatId?.pubKey ?? null }); } catch { /* the send path falls back to canonical and says so */ }
  };
  /** The relay sockets that are the person's own: one held only for a contact whose card named it (`contactOnly`, the
   *  secure agent's mark) gets the chat key its message needs and no other address of this person. */
  const ownRelaySockets = (list) => (Array.isArray(list) ? list : []).filter((rl) => rl?.contactOnly !== true);
  const registerPersonAddressOnRelays = async () => {
    const sa2 = secureAgentRef.current;
    const sign = personAddressSigner();
    if (!sa2 || !sign) return;
    let list = [];
    try { list = ownRelaySockets(sa2.relays?.list?.() ?? []); } catch { list = []; }
    const primary = primaryDeviceRef.current?.isMine() === true;
    for (const rl of list) {
      try { await rl.port?.addAddress?.(personAddress(), { sign, primary }); } catch (err) { console.warn(`[person-key] relay did not take the person address: ${err?.message ?? err}`); }
    }
  };
  /** A new version arrived (a ceremony here, or a hand-over): keep it, and speak as it from now on. */
  const adoptPersonKey = async (k) => {
    const old = personAddress();
    persona.personKey = k;
    persona.personIdentity = await AgentIdentity.fromSeed(k.seed, new VaultMemory());
    if (old && old !== persona.personIdentity.pubKey) { try { secureAgentRef.current?.forgetSelfIdentity?.(old); } catch { /* best-effort */ } }
    registerPersonIdentity();
    await registerPersonAddressOnRelays();
  };

  // The device-wide half stays the default persona's: its delegation (the grants lane's signer), its custody.
  const { deviceDerivationSeed, enrolledDevice, authorityPubKeyB64 } = persona;
  // A CIRCLE BELONGS TO THE PERSONA IT WAS JOINED AS: the registry records it under one profile, and from then on its
  // per-circle keys — address, signing identity, sealing keys, commitment, link proofs — are that persona's. Unrecorded
  // circles (and every circle while only the default runs) are the default's, as before.
  const circlePersonas = new Map();   // circleId → profileId (non-default only)
  let onPersonaStarted = null;   // set once the own store exists: a persona that starts writes its device-map row
  let peerConnected = false;   // the transport is up (connectPeerTransport ran): a persona circle mapped later dials at once
  // every persona's NKN client following the person's choices; made at connect (`bringNkn`), looked at again when the
  // content key arrives (the choices are sealed) and when a persona starts
  let nknFollow = null;
  onShellContentSeal(() => { nknFollow?.refresh().catch(() => {}); });
  // AN INVITE THAT ENDS SOONER ENDS ITS NKN CHOICE: an invite made with no connection point keeps its persona's NKN on
  // until the invite's end; a rotation supersedes its code and its last use spends it. At each look of the follower the
  // code's state is asked through the waist (`pinboard.getCurrentMembershipCode` with `code`, admin-only); not open, or
  // a code the circle never issued, and the choice goes. One prune at a time, shared by every persona's look.
  let invitePrune = null;
  const endEndedInvites = async () => {
    const store = opts.nknChoices;
    if (typeof store?.read !== 'function' || typeof store?.removeInvite !== 'function') return;
    const all = await store.read().catch(() => null);
    for (const [pid, entry] of Object.entries(all ?? {})) {
      for (const [inviteId, c] of Object.entries(entry?.invites ?? {})) {
        if (typeof c?.circleId !== 'string' || !c.circleId) continue;   // no circle to ask: its own end ends it
        let r = null;
        try { r = await callSkill('pinboard', 'getCurrentMembershipCode', { groupId: c.circleId, code: inviteId }); } catch { r = null; }
        const ended = (typeof r?.state === 'string' && r.state !== 'open') || r?.error === 'no-code';
        if (ended) await store.removeInvite(pid, inviteId).catch(() => { /* the next look tries again */ });
      }
    }
  };
  const readNknChoices = async () => {
    if (typeof opts.nknChoices?.read !== 'function') return {};
    if (!invitePrune) invitePrune = endEndedInvites().catch(() => {}).finally(() => { invitePrune = null; });
    await invitePrune;
    return opts.nknChoices.read();
  };
  // the relay's answer at the last connect (`relayConnectOutcome`): what a settings line may say "Connected via" from
  let relayOutcome = null;
  const personaOf = (circleId) => personas.get(circlePersonas.get(circleId)) ?? persona;
  // the root this device derives a circle's per-circle keys from: the persona's circle root
  const circleSeedFor = (circleId) => personaOf(circleId).circleSeed;
  const circleIdentityFor = (circleId) => personaOf(circleId).circleIdentityFor(circleId);
  const circleAddressFor = (circleId) => personaOf(circleId).circleAddressFor(circleId);
  // The address this persona's previous root gives the circle (personaRuntime.js: one previous root, kept to the next
  // re-key), when it is not the current one: listened at and spoken from only to hand a member over, never signed as.
  const formerCircleAddressFor = (circleId) => {
    const p = personaOf(circleId);
    let a = null;
    try { a = p.previousCircleAddressFor?.(circleId) ?? null; } catch { a = null; }
    return a && a !== p.circleAddressFor(circleId) ? a : null;
  };
  const circleSealingKeyPairFor = (circleId) => personaOf(circleId).circleSealingKeyPairFor(circleId);
  // THE FOUNDER'S NONCE (core foundingId.js): a self that FOUNDED a circle committed to its phrase from the creation's nonce,
  // because the id is made from that commitment. Every device of the founder reads it where it is said: the creation on
  // the circle's lane, the one whose facts give the id (a second creation cannot), signed in the founder's pair. Until
  // the creation lands here, the mint holds it (`pendingFoundings`). Null for a circle this self joined.
  const pendingFoundings = new Map();   // circleId → { founder, nonce }
  const foundingNoncesRead = new Map(); // circleId|founder → nonce, once read (the facts never change)
  const foundingNonceOf = (circleId, founder) => {
    if (typeof circleId !== 'string' || !circleId || typeof founder !== 'string' || !founder) return null;
    const pending = pendingFoundings.get(circleId);
    if (pending?.founder === founder) return pending.nonce;
    const memo = `${circleId}|${founder}`;
    if (foundingNoncesRead.has(memo)) return foundingNoncesRead.get(memo);
    let bodies = [];
    try { bodies = typeof membershipRead?.landed === 'function' ? (membershipRead.landed(circleId) ?? []) : []; } catch { bodies = []; }
    for (const b of bodies) {
      if (b?.kind !== 'create' || b.author !== founder) continue;
      const pair = verifyJoinPair(b.payload?.joinPair, { circleId, memberWebid: founder });
      if (typeof pair?.nonce !== 'string') continue;
      if (!foundingGivesId(circleId, { founder, commitment: pair.commitment, personKey: pair.personKey, nonce: pair.nonce })) continue;
      foundingNoncesRead.set(memo, pair.nonce);
      return pair.nonce;
    }
    return null;
  };
  /** The member ref a persona runtime signs as (its chat key): the default's is `chatId`. */
  const selfRefOfRuntime = (rt) => ((rt === persona ? chatId : rt?.chatId)?.pubKey ?? null);
  /** This device's self in a circle: the creation's nonce where it founded it, else null. */
  const ownCeremonyNonceFor = (circleId) => foundingNonceOf(circleId, selfRefOfRuntime(personaOf(circleId)));
  const ceremonyCommitmentFor = (circleId) => personaOf(circleId).ceremonyCommitmentFor(circleId, ownCeremonyNonceFor(circleId));
  // Which persona an identity of ours belongs to, for the secure agent's routing: its chat key (the default's too, said
  // explicitly — once a second persona exists, an owner-less registration is refused there).
  const ownerFor = (circleId) => personaOf(circleId).chatId?.pubKey ?? null;
  // WHOSE registry record a circle's membership is: its persona's. A write under another profile would move the circle
  // (a membership write re-binds it), so every writer that names a circle asks here.
  const profileIdOf = (circleId) => circlePersonas.get(circleId) ?? 'default';

  // A caller's own `policyEngine` opts, pulled out BEFORE the spread so its `isRevoked` can be
  // unioned into this factory's rather than replacing it (see the composition below). `false` is
  // honoured as "no gate at all"; `true` carries no options to merge.
  const callerPolicyEngine = opts.secureAgentOpts?.policyEngine;
  const callerPolicyEngineOpts = callerPolicyEngine === false
    ? false
    : ((callerPolicyEngine && typeof callerPolicyEngine === 'object') ? callerPolicyEngine : null);
  const callerIsRevoked = (callerPolicyEngineOpts && callerPolicyEngineOpts.isRevoked) || null;

  // THE PRIMARY DEVICE (sync-policy §12, the DM half): read lazily — the choice store is composed further down.
  const primaryDeviceRef = { current: null };
  const pointOfRef = { current: null };   // persona id → its point record (bound below, where the records are made)
  const resendSpineOutboxRef = { current: null };
  const closeSpineAfterMoveRef = { current: null };
  const askSpineCatchUpRef = { current: null };
  const sa = await createSecureMeshAgent({
    bus,
    // Other agents' kernel task requests over the relay (a connected screen calling the door's ops): only where the
    // composition asks — a household bot. A person's agent takes none until its door allows only lane-active tokens.
    ...(opts.acceptPeerSkillCalls ? { acceptPeerSkillCalls: opts.acceptPeerSkillCalls } : {}),
    vault:               persona.vault,   // the persona's chat seed lives in its slot (personaVault.js)
    primaryDevice:       () => primaryDeviceRef.current?.isMine() === true,
    identityVaultPrefix: storageName('vaultChatId'),   // no effect when `vault` is supplied; documents the prefix
    muteListVaultKey:    'cc-mute',
    auditLog:            { vaultKey: 'cc-audit' },
    // T5.3b — the unified secure-mesh factory is now the single entry for the
    // chat agent (web + mobile). With no `transports`, it is behaviourally
    // identical to createSecureAgent; the value is the shared seam: the RN
    // bundle injects platform transports here (mdns/ble) so the unified router
    // ranks them alongside nkn/relay/rendezvous. Web injects none.
    transports:          opts.meshTransports,      // RN passes { mdns, ble }; web omits
    onTransportError:    opts.onTransportError,     // optional per-transport inject hook
    // The outbox (held messages + the dead-address verdict) on a DEVICE-LOCAL store, so neither resets
    // on every launch. Same builder as the settings store; never the pod — a held message is this
    // device's promise to try again, not the person's data.
    // a stored outbox / inbound record this build cannot read: kept, nothing saved over it, said through the one notice
    onStoreNotReadable: reportNotReadable,
    holdStore:    opts.outboxPersistDb ? await buildHouseholdDataSource({ ...opts.outboxPersistDb, kind: 'messages' }, { strategy: contentSeal }) : undefined,
    holdStoreUri: 'mem://basis/outbox.json',
    // What this device has already TAKEN (a repeat lands once, also after a restart): beside the outbox on the same
    // device-local medium, in a store of its OWN — on a phone one store is one storage row, and the outbox and this
    // record each stay small only apart. Never the pod: it is this device's memory of its own inbox.
    seenInboundStore: opts.outboxPersistDb ? await buildHouseholdDataSource({ ...besidePersistDb(opts.outboxPersistDb, 'seen-inbound'), kind: 'messages' }, { strategy: contentSeal }) : undefined,
    seenInboundUri:   'mem://basis/seen-inbound.json',
    // onPeerMessage + nknLib supplied later via setPeerWiring().
    // Pass-through for extra factory opts (tests + future ops):
    // identityResolver, capabilityIssuer, policyEngine, groupManager,
    // a2aTls, rateLimit, usePerfectFwdSec, webidClaim, helloGate, …
    //
    // (`rateLimit` IS enabled — see the block further down, where it is configured with the catch-up
    // exemption that made turning it on safe. A comment here used to say the opposite, kept from the
    // period when it was off; it outlived the change by three weeks and put a finished item back on a
    // go-live brief, which is a good argument for deleting a stale comment rather than leaving it.)
    //
    // Flooding is defended in a second place too, at the layer that can afford to be strict: the nearby
    // room's per-author ask budget (`createAskBudget`, nearbyRoom.js), which protects the expensive half —
    // matching, which can call a language model.
    //
    // The INBOUND GATE on the externally reachable agent (2026-08-19). This agent is the one peers can
    // actually reach; the host agent that holds the skill registry runs on an InternalTransport and no
    // external peer can address it. Until now this agent had no PolicyEngine at all, so it was safe only
    // because it registers no skills — safe by emptiness, not by policy. Anything that later exposes an op
    // here would have been reachable with no verification, so the gate is composed FIRST and separately
    // from exposing anything through it.
    //
    // `trustRegistry` is required by the substrate for a policy engine (unknown peers resolve to the
    // lowest tier, which is what fail-closed means here). `isRevoked` is a late-bound thunk because the
    // issuer-side token registry is built further down this same factory — the thunk only runs at
    // inbound-verify time, long after boot (the same late-binding shape the surface preference uses).
    // Peer tiers get their OWN vault, not the chat vault. Sharing it entangles them with custody: a
    // device-revocation ceremony rotates that vault's secret, and every previously written trust entry
    // becomes undecryptable — safe (an unreadable tier falls closed to the lowest) but lossy, and it
    // surfaced as a decryption error the moment a walk did a ceremony and a grant in one account.
    // Mirrors the host gate, which already keeps `basis.host-trust:` separate.
    // SEALED like the key vaults: who is trusted at which tier is metadata about people, and it is read after the key
    trustRegistry: { vault: await sealedVault(opts.peerTrustVault ?? pickVault(storageName('vaultPeerTrust'))) },
    // RATE LIMIT ON (the R1 go-live line, 2026-08-21) — the flood defence at the receive boundary,
    // WITH the catch-up exemption that made turning it on safe: a reconnect replay legitimately
    // serves up to 1000 items in one burst, which the chat-pace buckets would silently discard
    // (the reason this sat OFF since 2026-07-30). The exemption passes exactly the DEDICATED
    // catch-up REPLY subtypes — signed statements that still face their rails' full verify gates —
    // while requests and ordinary traffic stay bucketed. Named residuals, on purpose: the
    // noticeboard replay re-sends plain 'circle-post' envelopes (NOT exempt — a long backlog may
    // throttle, and the hi-water design re-pulls on the next reconnect), and an exempt-subtype
    // flood degrades to a verify-CPU cost instead of a bucket drop. Tests override via
    // secureAgentOpts (spread below wins).
    rateLimit: {
      // Tuned ABOVE chat pace on purpose: the other legitimate burst — a hold-forward FLUSH of
      // envelopes held while this device was offline — carries ordinary subtypes and cannot be
      // subtype-exempted, so the buckets must absorb it. 120/20 per peer rides out a realistic
      // flush; the global cap holds several peers reconnecting at once without letting a botnet
      // of quiet senders flood in aggregate.
      perPeer: { burst: 120, refillPerSec: 20 },
      global:  { burst: 600, refillPerSec: 100 },
      exempt: (env) => CATCHUP_REPLY_SUBTYPES.has(env?.payload?.subtype),
    },
    // THE SENDER OUTBOX is a PROJECTION, not a second store. basis deliberately passes NO `holdStore`:
    // the content a held envelope carries is ALREADY on the device log (the optimistic local append
    // happens before the fan holds anything), so persisting the queue here would write a duplicate copy
    // beside the one record — the drift this repo keeps undoing. What survives a restart instead:
    // received `stored` receipts ride the log as silent entries, and at circle open the still-owed
    // statements (own, recent, unreceipted) re-fan over the signed lane — receiver-side dedup makes
    // that idempotent. The `holdStore` port itself stays in the substrate for consumers that have no
    // log (a companion node, a headless agent).
    ...(opts.secureAgentOpts ?? {}),
    // THE revocation gate for the externally reachable agent — composed LAST, after the caller
    // spread, because it must not be overridable. THREE lists, all of them consulted:
    // `agentsTokenRegistry` holds the ops-side grants; `surfaceGrants` holds the CONNECTION grants
    // (revoking a connection marks it only there); a caller may add its own. While a bespoke door
    // consulted surfaceGrants directly that was fine; once acting moved to A2A this engine became
    // the only thing standing between a revoked connection and the waist — and it was consulting
    // the wrong list. Caught by the revocation-durability walk during the migration, which is what
    // that walk is for.
    //
    // This used to be TWO half-answers that fought: an `isRevoked` here (which any caller passing
    // `secureAgentOpts.policyEngine` replaced wholesale) and a second, wider union pushed in
    // afterwards. The push-in silently clobbered the constructor's check the day this agent gained
    // an engine, and unpairing left the connection working over A2A. The engine now takes one
    // resolver, once, and this is the only site that composes it.
    //
    // All three are late-bound thunks: every source is built further down this same factory, and
    // the check only runs at inbound-verify time. `surfaceGrants.isRevoked` is ASYNC (it awaits the
    // grants lane's fold — fail-closed until the first fold lands), so it must be AWAITED:
    // Boolean(promise) is true for every token. A source that throws denies (deny-wins).
    ...(callerPolicyEngineOpts === false ? { policyEngine: false } : {
      policyEngine: {
        ...(callerPolicyEngineOpts ?? {}),
        isRevoked: anyRevoked([
          async (tokenId) => Boolean(await agentsTokenRegistry?.isRevoked(tokenId)),
          async (tokenId) => Boolean(await surfaceGrants?.isRevoked(tokenId)),
          // …and every persona's own grants lane (each self issues and revokes its grants on its own)
          async (tokenId) => {
            for (const set of grantSets.values()) { if (set.grants !== surfaceGrants && await set.grants.isRevoked(tokenId)) return true; }
            return false;
          },
          async (tokenId) => (typeof callerIsRevoked === 'function' ? Boolean(await callerIsRevoked(tokenId)) : false),
        ]),
        // A token issued by THIS agent's own key is honoured only while its id is ACTIVE on the grants lane, for the
        // same subject — statements count there only from this person's enrolled, unrevoked devices — so a token
        // signed off the record with this key (a revoked device keeps it) is refused, whatever it says it is. Before
        // the agent's own key is set, nothing is allowed (the gate cannot tell).
        // …and a token a PERSONA of this device issued: honoured only while it is active on THAT persona's lane.
        // A wire caller with no trust row: known (own devices, shared circles, the contact book — by key) keeps the
        // registry default; anyone else is a stranger and reaches only what is public. Bound below, where its sources
        // exist; until then every unrecorded caller is a stranger.
        isKnown: (key) => (isKnownPeerRef.current ? isKnownPeerRef.current(key) : false),
        isAllowed: async (token) => {
          const set = typeof token?.issuer === 'string' ? grantSetOfIssuer(token.issuer) : null;
          if (set && set.grants !== surfaceGrants) {
            await set.ready;
            const entry = set.grants.activeEntryOf?.(token.id) ?? null;
            return Boolean(entry && entry.viewPubKey === token.subject);
          }
          return ownGrantsAllowList(() => secureAgentRef.current?.agent?.identity?.pubKey ?? null, () => surfaceGrants)(token);
        },
        // a refused token, told to the shell's log (`opts.onTokenDenied`): the op, the reason, whether the grants lane had
        // folded yet, how long since boot — never the token, the key or the args. A screen's "Token has been revoked" was
        // otherwise seen only on the screen (L196).
        ...(typeof opts.onTokenDenied === 'function' ? {
          onDenied: ({ code, reason, skillId }) => opts.onTokenDenied({
            op: skillId ?? null, reason: `${code}:${reason}`,
            grantsFolded: typeof surfaceGrants?.isReady === 'function' ? surfaceGrants.isReady() : null,
            msSinceBoot: Date.now() - agentBootAt,
          }),
        } : {}),
      },
    }),
  });
  secureAgentRef.current = sa;
  // THE ROUTER'S ONE VIEW OF PEER ADDRESSES (decision 2026-12-04): which wire address a peer has on each transport (the
  // relay by its key, NKN by its own address), read by the send path (`addressesOf`) and filled by it (`upsert`). The
  // shell's peer graph is handed LATE (`opts.peerGraph`, a getter: the graph is sealed with this agent's content key, so
  // the shell builds it after the agent); every shell hands it, and no shell attaches one itself. Without a graph the
  // view knows nothing and a send goes to the bare key, as before.
  const shellPeerGraph = () => {
    try { return typeof opts.peerGraph === 'function' ? (opts.peerGraph() ?? null) : (opts.peerGraph ?? null); } catch { return null; }
  };
  // A KEPT CONTACT'S NKN ADDRESS GOES FIRST: the one their card named and proved (the contact row's `nknAddr`), then
  // whatever the shell's graph learned.
  const contactNknAddr = async (id) => {
    try { const a = (await keptContactOf(id))?.row?.nknAddr; return typeof a === 'string' && a ? a : null; } catch { return null; }
  };
  sa.attachPeerGraph?.(Object.freeze({
    get: async (id) => (await shellPeerGraph()?.get?.(id)) ?? null,
    addressesOf: async (id) => {
      const learned = (await shellPeerGraph()?.addressesOf?.(id)) ?? {};
      const nkn = await contactNknAddr(id);
      return nkn ? { ...learned, nkn } : learned;
    },
    upsert: async (rec) => (await shellPeerGraph()?.upsert?.(rec)) ?? null,
  }));
  // THE AGENT'S STOP is the secure agent's shutdown (the phone's agentBundle dispose and the box call it; the web shell
  // never stops its agent, the page's end does): the NKN followers stop FIRST, so
  // no timer, content key or moved root opens a client on a stopped agent afterwards.
  let agentStopped = false;
  const saShutdown = sa.shutdown;
  sa.shutdown = async () => {
    agentStopped = true;
    const f = nknFollow;
    nknFollow = null;
    if (f) await f.stop().catch(() => {});
    return saShutdown();
  };
  registerPersonIdentity();   // the person key speaks on the wire from here (relays take its address when they connect)
  const chatAgent = sa.agent;
  const chatId    = chatAgent.identity;
  notInProcessKeys.add(chatId.pubKey);
  // the persona's chat identity (its webid): the secure agent loaded it from the persona's slot
  persona.chatId = chatId;
  // …and every running self's device address is one of our identities from here, before any transport (after the
  // primary's chat identity is set: a device identity is registered under its self)
  for (const rt of personas.values()) await registerDeviceIdentity(rt);
  // THE RECOVERY SEAL — what the recovery file and the registry's pod mirror are sealed to: derived from the root where
  // it is resident, else the one a phrase ceremony left on this device. Never a persona's key, so a device opens them
  // whichever personas it holds. A device with neither (enrolled before the seal existed) has none until its next
  // phrase ceremony: its registry stays local and its export refuses.
  const recoverySealSeed = await (async () => {
    try {
      return ownerRoot ? ownerRoot.deriveAgentSeed(RECOVERY_SEAL_LABEL)
        : await persona.vault.get(RECOVERY_SEAL_VAULT_KEY).then((s) => (s ? seedFromString(s) : null));
    } catch (err) { console.warn(`[recovery-seal] not loaded: ${err?.message ?? err}`); return null; }
  })();
  const recoverySealIdentity = await (async () => {
    try { return recoverySealSeed ? await AgentIdentity.fromSeed(recoverySealSeed, new VaultMemory()) : null; }
    catch (err) { console.warn(`[recovery-seal] not loaded: ${err?.message ?? err}`); return null; }
  })();
  // The settings seal strategy over that identity, built once: each build re-ran the identity's ed2curve conversion.
  let recoverySealStrategyBuilt = false;
  let recoverySealStrategyValue = null;
  const recoverySealStrategy = () => {
    if (!recoverySealStrategyBuilt) {
      recoverySealStrategyValue = settingsSealStrategyForIdentity(recoverySealIdentity);
      recoverySealStrategyBuilt = true;
    }
    return recoverySealStrategyValue;
  };
  // THE PERSON'S OWN SPACE ON A POD, from the same identity everything there is sealed to: the settings and history
  // mirrors write under it, so another person or persona with its own keys on the same pod has a space of its own.
  const ownPodSpace = recoverySealIdentity ? podSpaceName(recoverySealIdentity) : null;
  // A household bot's circle id is its own, derived from its key (`tasksCircleId` is then a function of it). Its rows
  // from before (under the bare `household` id) move there ONCE, beneath the store: item ids unchanged, nothing fanned;
  // a second boot finds the circle holding rows and moves nothing.
  const botHouseholdId = typeof opts.tasksCircleId === 'function' ? opts.tasksCircleId(chatId.pubKey) : null;
  let householdCircleMove = null;
  if (botHouseholdId) {
    homeCircleId = botHouseholdId;
    const rows = await householdService.stores.rename('household', botHouseholdId);
    // rows still under `household` once the circle holds rows (an older version wrote there again): never merged
    // over the circle's own; counted, so the box says so
    const leftover = rows ? 0 : await householdService.stores.count('household');
    if (rows || leftover) householdCircleMove = { from: 'household', to: botHouseholdId, rows, ...(leftover ? { leftover } : {}) };
  }
  // A token this agent mints (a screen's grant) is checked at its own door, which wants the issuer at `trusted` in
  // this registry — the kernel's documented enablement step. On every agent now that the door ALLOWS only surface
  // tokens active on the grants lane (`isAllowed` below): a token signed off the record with this key — a revoked
  // device keeps it — is refused there. A composition can still opt out (`trustOwnGrants: false`).
  if (opts.trustOwnGrants !== false) {
    try { await sa.trust?.setTier?.(chatId.pubKey, 'trusted'); } catch (err) { console.warn(`[realAgent] own issuer tier not set: ${err?.message ?? err}`); }
  }

  // The agent-activity trail — the record of an AGENT acting on this device (one-log step E).
  // The kernel's dispatch membrane (`runGatedSkill`) reports every gate-passed skill exercise
  // through the `trailSink` port with a whitelisted shape (who · which op · what authority ·
  // outcome — never args or content); here the app decides what that means: the OWNER's own
  // surfaces are NOT an agent acting (every GUI/chat op arrives in-process as the chat or host
  // identity, and a bot-audit surface must not become self-surveillance), so those callers are
  // skipped and everything else lands on the device log as an `agent-action` entry. Read back
  // with `agentTrailRows({actor})` — the agent-detail activity card.
  if (opts.deviceLog) {
    const ownIds = new Set([chatId?.pubKey, hostId?.pubKey].filter(Boolean));
    // ...and every persona of the owner: a local call made AS one (`actAs`) is the owner's own surface too. Read live —
    // a persona created after boot is one of the owner's from that moment.
    const isOwn = (actor) => ownIds.has(actor) || [...personas.values()].some((p) => p?.chatId?.pubKey === actor);
    const trailSink = ({ actor, op, via, outcome }) => {
      if (!actor || isOwn(actor)) return;
      const entry = makeAgentTrailEntry({ actor, op, via, outcome });
      if (entry) opts.deviceLog.append(entry);
    };
    hostAgent.trailSink = trailSink;
    chatAgent.trailSink = trailSink;
  }

  // Parameter register (#36) — the settable params surface, reached through the waist (the `params`
  // app-origin branch in callSkill below). Device/agent params persist to this agent's local settings homes
  // (`householdDataSource` keyed by the real per-install `deviceId`); circle scope is wired when a circle
  // param lands (degrades safely until then). Hydrate the synced values at boot; boot-safe if none exist yet.
  // A DEDICATED settings store for the register (per cross-app-settings, settings ≠ item data). PERSISTENT via
  // `opts.settingsPersistDb` (the shell passes an IndexedDB/AsyncStorage descriptor → a `CachingDataSource`
  // that survives across sessions, the same persist path the household store uses); or inject a ready
  // `opts.settingsDataSource` (a pod-backed store, or a SHARED one across a user's devices in a journey);
  // else in-memory (tests / transient).
  const settingsDataSource = opts.settingsDataSource
    ?? (opts.settingsPersistDb ? await buildHouseholdDataSource({ ...opts.settingsPersistDb, kind: 'settings' }, { strategy: contentSeal }) : memoryDataSource());
  // Pod-sync the settings store. The settings `CachingDataSource` starts LOCAL; when the shell can reach the
  // signed-in pod it hands a pod-backed inner (a self-sealed pod DataSource over the settings container) via
  // `opts.provisionSettingsMedium` — EXACT mirror of `opts.provisionCircleMedium` for circle stores. `attachInner`
  // swaps it in and auto-flushes the pre-attach local writes (Phase-34), so agent/circle params ride the same
  // pod the rest of a user's data does — settings stop being a device-local island. Attached BEFORE hydrate so
  // the boot read falls through to the pod (settings paths are deterministic → read-through needs no catch-up).
  // Absent/no-pod/failure → stays local (honest degrade), never a broken boot.
  // the settings mirror's attach: at boot, and again when the pod session becomes ready later (`podSessionReady`)
  const attachSettingsMedium = async () => {
    if (typeof opts.provisionSettingsMedium !== 'function' || typeof settingsDataSource?.attachInner !== 'function') return false;
    if (settingsRestoreCtx.attached) return false;
    try {
      // Sealed to the person's RECOVERY SEAL (derived from the root, handed at every phrase ceremony), so it is
      // identical on every device of the user whichever personas it holds → settings sealed here open on the user's
      // other devices. The shell supplies the pod (fetch/podRoot); realAgent supplies the key. No key material
      // escapes — only the `{seal, open}` closures. No seal on this device yet → no pod sync, stays local.
      const strategy = recoverySealStrategy();
      const medium   = strategy ? withinPodSpace(await opts.provisionSettingsMedium(strategy), ownPodSpace) : null;
      settingsRestoreCtx.medium = medium;
      if (medium) {
        // RESTORATION GATE (finding 3): attachInner BULK-FLUSHES local settings to the pod, so a device whose
        // key cannot OPEN the pod's owner-sealed blobs (a fresh install signed in WITHOUT the recovery phrase)
        // would silently overwrite them. Probe read-only first; only attach+flush when we own the key
        // (openable) or the pod is fresh (missing). Gate the write on being able to open — never a silent write.
        const { status: probe, value: podBlob } = await probeSettingsMediumDetailed(medium);
        if (isProbeSafeToAttach(probe)) {
          // CAPTURE-THEN-FLUSH (the per-param merge list, #44): the attach's flush is local-wins,
          // so the pod's values from the user's OTHER device would silently lose. The probe already
          // opened the pod blob — diff it against this device's copy FIRST; the captured `theirs`
          // values survive the flush in memory, so "keep theirs" stays honorable after it.
          let conflicts = [];
          try {
            const localBlob = await settingsDataSource.read(SETTINGS_SHARED_PROBE_PATH);
            conflicts = computeSettingsConflicts(localBlob, podBlob);
          } catch { /* no local blob → no conflicts */ }
          await settingsDataSource.attachInner(medium);
          settingsRestoreCtx.attached = true;
          settingsRestoreCtx.conflicts = conflicts;
          if (conflicts.length) {
            // keepTheirs routes through the ONE kind-gated write (`set-param`), so the adopted value
            // flushes to the pod like any other settings change. Invoked from the shell after boot.
            const keepTheirs = (key) => {
              const c = conflicts.find((x) => x.key === key);
              return c ? callSkill('params', 'set-param', { key, value: c.theirs }) : Promise.resolve({ ok: false, error: 'unknown-key' });
            };
            try { opts.onSettingsConflicts?.({ conflicts, keepTheirs }); } catch { /* a shell hook must not break boot */ }
          }
        } else if (probe === 'undecryptable') {
          // The pod's settings are sealed under a DIFFERENT key — HOLD: stay local, overwrite nothing. Surface
          // the coarse choice to the shell (#44): recover with the phrase (the existing restore wizard; the
          // reboot re-probes with the right key) / stay local (default — do nothing) / OVERWRITE, the one
          // explicit destructive act, handed over as an action so a shell cannot reimplement the flush.
          const overwrite = async () => { await settingsDataSource.attachInner(medium); return { ok: true }; };
          try { opts.onSettingsKeyMismatch?.({ overwrite }); } catch { /* a shell hook must not break boot */ }
          if (typeof console !== 'undefined') console.warn('[settings-medium] pod settings are sealed under a different key — staying local; recover with your phrase to sync (nothing overwritten).');
        } else {
          // transport — could not reach the pod to verify. Stay local THIS session WITHOUT declaring a key
          // mismatch (never accuse on a network hiccup); the next sign-in retries the probe.
          if (typeof console !== 'undefined') console.warn('[settings-medium] could not verify pod settings (transport) — staying local this session.');
        }
      }
    } catch (err) { if (typeof console !== 'undefined') console.warn('[settings-medium] provision failed — local only', err?.message ?? err); }
    return settingsRestoreCtx.attached === true;
  };
  await attachSettingsMedium();
  const paramsService = createParamsService({
    register:   basisParamRegistry(),
    dataSource: settingsDataSource,
    deviceId:   chatId?.deviceId ?? null,
  });
  try { await paramsService.hydrate(); } catch { /* settings absent → registered defaults stand */ }

  /* ─── Decision 1 step 3 — the roster authorize, installed here for BOTH shells ────────────────
   * The kernel verifies an inbound envelope against the key it carries and then asks this whether
   * that key may speak at the address the envelope was sent to. Installed at agent construction
   * rather than by a shell, so `web ≡ mobile` holds by construction: a shell cannot forget it,
   * because a shell never touches it. The snapshot it answers from is fed by
   * `bindCircleAddressKeysFor`, which is the one place the app already learns a circle's roster.
   *
   * Both diagnostics below are deliberately loud. "Nobody vouched for this key" and "I have never
   * seen this circle's roster" are the two ways this check can be weaker than it looks, and neither
   * announces itself any other way.
   */
  // A circle that refused a member's envelope (the key not on its roster yet) is pulled once when its roster next gains
  // a key (catchUpAfterRefusal.js): the refused envelope is not kept, the line comes back by the lanes' own catch-up.
  const refusalCatchUp = createCatchUpAfterRefusal();
  // which of my circle addresses each member admits — a member is spoken to from the newest it has written to (speakAsHeard.js)
  const speakAsHeard = createSpeakAsHeard();
  const circleSenders = createCircleSenderAuthorization({
    // every self's current person key — the default's and each persona's — is admitted live as our own
    ownKeysLive: () => [personAddress(), ...[...personas].filter(([pid]) => pid !== 'default').map(([, rt]) => rt?.personIdentity?.pubKey)].filter(Boolean),
    onUnknownRoster: ({ ownAddress }) => console.warn(
      `[realAgent] no roster recorded for own circle address ${String(ownAddress).slice(0, 12)}… — `
      + 'traffic to it is REFUSED until this circle\'s membership has been read (a read is under way).',
    ),
    // …naming the address it came FROM and the one it was sent TO: a refusal that names only the key sent a
    // diagnosis the wrong way twice (2026-09-19).
    onRefused: ({ circleId, senderKey, from, ownAddress, pattern, answering, reason }) => (reason === SENDER_REASON.STRANGER && refusalCatchUp.refused(circleId), console.warn(
      (reason === SENDER_REASON.CANONICAL_REFUSED
        ? `[realAgent] refused a validly-signed envelope in ${circleId ?? 'a circle'}: the key `
          + `${String(senderKey).slice(0, 12)}… is a MEMBER's canonical identity, and that member has `
          + 'proved a per-circle address — inside a circle only the per-circle key may speak.'
        : `[realAgent] refused a validly-signed envelope in ${circleId ?? 'a circle'}: the key `
          + `${String(senderKey).slice(0, 12)}… is not on its roster.`)
      + ` (${pattern ?? 'a message'}${answering ? ' answering ours' : ''} from ${String(from ?? '?').slice(0, 12)}… to ${String(ownAddress ?? '?').slice(0, 12)}…)`,
    )),
    // The transition, said out loud (B6). These members are still accepted on their canonical key
    // because refusing them would make them undeliverable rather than pseudonymous — a shrinking
    // set, not an open door, and the only way to know which it is in practice is to print it.
    onAdmitted: ({ circleId, senderKey, ownAddress }) => {
      speakAsHeard.heard(circleId, senderKey, ownAddress);
      // A member that writes to an address this device moved off is handed over at once, not only when this device
      // next has something for it: after a restart nothing may be on its way to it (what was held died with the run)
      let current = null;
      try { current = circleAddressFor(circleId); } catch { current = null; }
      if (current && ownAddress && ownAddress !== current && speakAsHeard.reintroduceDue(circleId, senderKey, current)) {
        introduceCurrentAgain(circleId, senderKey, current).catch(() => {});
      }
    },
    onCanonicalOnlyMembers: ({ circleId, count, of }) => console.warn(
      `[realAgent] ${count} of ${of} member(s) of ${circleId ?? 'a circle'} have no PROVEN per-circle `
      + 'address, so their canonical identity key is still accepted there — linkable across circles. '
      + 'They leave this set on their own, the first time their device announces an address.',
    ),
  });
  sa.setSenderAuthorizer?.(circleSenders.authorizeSender);
  // THE SEND GATE's knowledge: a member's per-circle address → its circle, from the same roster reads the sender check
  // records (`recordCircleSenders`) and dropped by the same leave (`forgetCircleSenders`), so it is never fresher or
  // staler than who may speak. `peerSend` asks it once per send (peerSendGate.js).
  const circleAddressIndex = createCircleAddressIndex();
  const forgetCircleRoster = (cid) => { circleAddressIndex.forget(cid); refusalCatchUp.forget(cid); speakAsHeard.forget(cid); return circleSenders.forgetCircleSenders(cid); };
  /**
   * THE ONE WIRE CALL: every peer message this agent sends leaves through here (a fitness test holds that no other
   * `sa.peer.sendTo(` exists in the app). It writes the send's ONE decision record (`@onderling/logger`, codes only):
   * what the gate decided, each candidate transport by kind with why it is (not) eligible and whether it reaches, the
   * one chosen, and the outcome. Every emulator or phone failure then names its branch without a new instrument.
   */
  async function wireSend(to, payload, sendOpts = {}, decision = null) {
    // UNDER TEST ONLY: the wire register's shape check (wireRegister.js; installed by the test setup, never by a shell)
    runWireShapeCheck(payload);
    // the route the send TOOK, reported by the send itself; the candidates are explained only when nothing took it (a
    // recomputed route beside a delivered send could name a branch the send did not take)
    let taken = null;
    const explain = async () => { try { return await sa.peer.explainRoute?.(to, sendOpts?.scope ?? null) ?? null; } catch { return null; } };
    let result;
    try {
      result = await sa.peer.sendTo(to, payload, { ...sendOpts, onRouteTaken: (kind) => { taken = kind; } });
    } catch (err) {
      try { structuredLog.warn('agent', 'send.decision', { ...sendDecisionFields(decision, await explain(), null, taken), outcome: 'threw' }); } catch { /* the log never breaks a send */ }
      throw err;
    }
    try { structuredLog.info('agent', 'send.decision', sendDecisionFields(decision, taken ? null : await explain(), result ?? {}, taken)); } catch { /* the log never breaks a send */ }
    return result;
  }
  // A circle's traffic PARKED as stale (its roster not read, or a sender not on the roster read): read that roster
  // again, then judge the parked envelopes once more. The secure agent re-judges on its own at its time limit too.
  // …and an envelope to one of our circle addresses from a member address whose KEY is not bound here yet ('unbound-sender')
  // waits for the other half of a roster read: binding the members' addresses to their keys (`bindCircleAddressKeysFor`,
  // which records the senders from the same rows). One trigger for both reasons; the re-judge runs the full check.
  // The park's one re-judge is spent when the roster GAINS a key (parkedRejudge.js), not straight after this read.
  const parkedRejudge = makeParkedRejudge({
    refresh: (circleId, info) => (info?.reason === 'unbound-sender' ? rebindCircleKeys(circleId) : rereadCircleRoster(circleId)),
    rejudge: (circleId) => sa.rejudgeParked?.(circleId),
  });
  sa.onParked?.((circleId, info) => parkedRejudge.onParked(circleId, info));
  // what happened to parked input, in the log a person can hand over (codes only: never an address, an id or a circle)
  sa.onParkEvent?.(({ kind, reason, cause } = {}) => {
    try { structuredLog[kind === 'admit' || kind === 'park' ? 'info' : 'warn']('agent', `park.${kind}`, { reason, ...(cause ? { cause } : {}) }); } catch { /* never breaks receive */ }
  });
  // one bind per circle in flight: a burst of parks shares it (the parks are re-judged after it either way)
  const rebindsInFlight = new Map();
  function rebindCircleKeys(circleId) {
    if (!apiComposed) return rereadCircleRoster(circleId);   // before the surface exists, the queued sender read is all there is
    if (rebindsInFlight.has(circleId)) return rebindsInFlight.get(circleId);
    const p = bindCircleAddressKeysFor({ agent: api, circleId }).catch(() => null)
      .finally(() => rebindsInFlight.delete(circleId));
    rebindsInFlight.set(circleId, p);
    return p;
  }
  // A CIRCLE identity of ours, installed: the authorizer learns the address is that circle's BEFORE any roster is read
  // (so traffic to it is refused until the roster is, never let in unchecked), and the identity is registered with
  // its self as owner. The one path every circle install takes.
  const registerCircleSelf = (address, identity, meta) => {
    try { circleSenders.noteCircleAddress(meta?.circleId, address); } catch { /* the registration below still holds */ }
    const ok = sa.registerSelfIdentity(address, identity, { owner: ownerFor(meta?.circleId) });
    // ...and the circle's roster is read, wherever the install came from (a create, a join, a restore, the boot), IN
    // TURN: one read at a time, never all circles at once; until it is, traffic sealed to this address is held (parked),
    // never let in unchecked, and a held message moves its circle first (rereadCircleRoster)
    if (ok && meta?.circleId) scheduleRosterRead(meta.circleId);
    return ok;
  };
  // The roster read needs this agent's surface (`api`, composed at the end of this scope): installs before then are
  // queued and read the moment it exists.
  let apiComposed = false;
  const rostersToRead = new Set();
  // A park asks for a read that STARTS after it (a read already under way may predate what the park needs, e.g. a
  // reload's first read before its store was back): one read queued behind the one in flight, shared by every park
  // that comes meanwhile. No time window: a burst of parks costs at most two reads.
  const queuedRosterReads = new Map();   // circleId -> the read queued behind the one in flight
  function rereadCircleRoster(circleId) {
    if (typeof circleId !== 'string' || !circleId) return Promise.resolve();
    takeOffTheLine(circleId);   // read now: it no longer waits its turn
    const inFlight = senderRosterReads.get(circleId);
    if (!inFlight) return readCircleRoster(circleId);
    if (!queuedRosterReads.has(circleId)) {
      queuedRosterReads.set(circleId, inFlight.then(() => { queuedRosterReads.delete(circleId); return readCircleRoster(circleId); }));
    }
    return queuedRosterReads.get(circleId);
  }
  // THE ROSTER READ LINE (fast start): every circle-identity install schedules its circle's read here, and the line
  // reads them ONE AT A TIME, giving the thread back between reads, instead of all at once at a start (each read is the
  // circle's full proved fold). A park reads its circle at once and takes it off the line; a shell moves the circle on
  // screen to the front (`readCircleRosterFirst`). The decision of 2026-11-10 stands: every install reads its roster,
  // in turn. `opts.rosterReadLineGate(circleId)` is a TEST seam on the line only (a walk holds one circle back).
  const rosterReadLine = [];
  let rosterLineRunning = false;
  function takeOffTheLine(circleId) {
    const i = rosterReadLine.indexOf(circleId);
    if (i >= 0) rosterReadLine.splice(i, 1);
  }
  /** The circle on screen: its read goes to the front of the line (it is read next, or now if the line is idle). */
  function readCircleRosterFirst(circleId) {
    if (typeof circleId !== 'string' || !circleId || !rosterReadLine.includes(circleId)) return;
    takeOffTheLine(circleId);
    rosterReadLine.unshift(circleId);
    runRosterLine();
  }
  function scheduleRosterRead(circleId) {
    if (typeof circleId !== 'string' || !circleId) return;
    if (!rosterReadLine.includes(circleId)) rosterReadLine.push(circleId);
    runRosterLine();
  }
  function runRosterLine() {
    if (rosterLineRunning || !apiComposed) return;
    rosterLineRunning = true;
    const slice = createTimeSlice();
    (async () => {
      while (rosterReadLine.length) {
        await slice();
        const circleId = rosterReadLine[0];
        if (typeof opts.rosterReadLineGate === 'function') { try { await opts.rosterReadLineGate(circleId); } catch { /* the gate never stops the line */ } }
        if (rosterReadLine[0] !== circleId) continue;   // a park read it meanwhile, or the order changed
        rosterReadLine.shift();
        try { await readCircleRoster(circleId); } catch { /* still unread: a park reads it again */ }
      }
    })().finally(() => { rosterLineRunning = false; if (rosterReadLine.length) runRosterLine(); });
  }
  const senderRosterReads = new Map();   // circleId -> the sender-check roster read under way
  const readCircleRoster = (circleId) => {
    if (!apiComposed) { rostersToRead.add(circleId); return Promise.resolve(); }
    // ONLY the sender check's half of a roster read: the members, recorded as who may speak. Not the peer bindings or
    // the routing index `bindCircleAddressKeysFor` also writes (those follow their own triggers; moving them to every
    // install changed which address a circle act is placed at)
    const read = Promise.resolve()
      .then(() => api.callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))
      .then((res) => api.recordCircleSenders?.({ circleId, members: Array.isArray(res?.members) ? res.members : [] }))
      .catch(() => { /* still stale: the parked traffic is dropped at its re-judge */ })
      .finally(() => { if (senderRosterReads.get(circleId) === read) senderRosterReads.delete(circleId); });
    senderRosterReads.set(circleId, read);
    return read;
  };
  // Say the wire-facing fact out loud, once, on both shells: the in-process app agents each print a
  // "NO ROSTER AUTHORIZER" warning (they face no wire), and without this line a reader cannot tell
  // whether the one agent that DOES face the wire is guarded. It is — and this is the line that proves
  // it on a device, not only in a fitness test.
  console.info(`[security] roster authorizer on the peer agent ${String(chatId?.pubKey ?? '').slice(0, 12)}…: ${sa.senderAuthorizerInstalled === true ? 'INSTALLED' : 'MISSING'}`);

  /* ─── OBJ-2 (S1a/S1c) — household no-pod peer item-sync ─────────────────────
   * Wire the in-process household store into the substrate mirror over the REAL
   * cross-peer wire (the secure-mesh chat agent), so an item added on one device
   * fans out to the circle's other devices with NO pod. The mirror is
   * transport-agnostic; we hand it the secure-mesh envelope adapter (publish →
   * sa.peer.sendTo; receive → handleInbound, registered in the inbound router by
   * connectPeerTransport below). Peers are app-owned (the chat agent keeps no
   * core PeerGraph) — the shell feeds the roster via `addCirclePeer` as the
   * circle's members become known (publish early-returns while the roster is
   * empty, so this is inert until peers are added). Publish-on-write hooks in the
   * skills (S1d) + persistence (S1e) follow; the mirror is exposed on `ctx` now
   * so S1d only needs to add the publish calls.
   */
  const householdCircleId = opts.householdCircleId ?? 'household';
  const householdEnvelopeAdapter = createSecureMeshEnvelopeAdapter({
    // Durable circle content (tasks, noticeboard/noticeboard items — every item-sync
    // envelope this mirror fans) rides with the hold-forward delivery guarantee:
    // a member who is briefly offline has the envelope HELD locally and delivered
    // on their next presence signal, instead of silently lost. One well-placed
    // default here covers every durable item fan (publishEnvelope is the single
    // choke), rather than opting in per write. The online path is unchanged
    // (a reachable peer is delivered immediately, held:false); receivers already
    // de-dupe by etag/_v so a late-flushed copy is idempotent.
    sendPeerMessage: (to, payload) => peerSend(to, payload, { guarantee: 'hold-forward' }),
    selfAddress:     chatId.pubKey,
  });
  // inbound peer messages the router refuses, by reason (`inboundRefusals()`)
  const inboundRefused = {};
  /** Is every one of these addresses a member of that circle (its folded roster) or one of my own devices? */
  async function pairRequestAllowed(circleId, addrs) {
    const want = addrs.filter((a) => typeof a === 'string' && a);
    if (!want.length) return false;
    const mine = new Set(await ownAddresses().catch(() => []));
    const rows = (await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }).catch(() => null))?.members ?? [];
    const members = new Set(rows.flatMap((m) => [m?.webid, m?.addr, m?.address, m?.peerAddr]).filter(Boolean));
    return want.every((a) => mine.has(a) || members.has(a));
  }
  const circleSubstrate = buildHouseholdSubstrateStack({
    transport: householdEnvelopeAdapter,
    deviceId:  chatId.pubKey,
  });
  const householdVault = sa.identity?.vault ?? sa.vault ?? null;
  const circlePeersKey = (circleId) => `cc-household-peers:${circleId || 'household'}`;

  // Per-circle MIRROR factory (OBJ-2 Phase 6). Each circle's store gets its OWN mirror — scopeId =
  // circleId, uriPrefix /household/circles/<id>/items/ — sharing the one transport-level substrate
  // (notifyEnvelope/pseudoPod). A write to circle A's store fans out under A's scope; an inbound
  // A-envelope routes to A's store; a device only in B never receives it. Lazy (first use) + its peer
  // roster restored from the vault per circle. S1d publish-on-write hook is wired here, per store.
  const circleMirrors = new Map();   // circleId → mirror
  async function ensureCircleMirror(circleId) {
    const id = (typeof circleId === 'string' && circleId) ? circleId : 'household';
    let mirror = circleMirrors.get(id);
    if (!mirror) {
      const store = getCircleScope(id);
      mirror = await wireHouseholdSubstrateMirror({
        itemStore:      store.substrate,
        notifyEnvelope: circleSubstrate.notifyEnvelope,
        pseudoPod:      circleSubstrate.pseudoPod,
        circleId:       id,
        selfPubKey:     chatId.pubKey,
      });
      circleMirrors.set(id, mirror);
      // Restore this circle's persisted manual pairings (best-effort).
      try {
        const raw   = await householdVault?.get?.(circlePeersKey(id));
        const saved = raw ? JSON.parse(raw) : [];
        for (const p of (Array.isArray(saved) ? saved : [])) {
          if (typeof p === 'string' && p && p !== chatId.pubKey) await mirror.addPeer(p);
        }
      } catch { /* no saved peers / unreadable — start empty */ }
    }
    return mirror;
  }
  // Bridge a circle's ONE CircleItemStore (the live wired data — tasks + all its other items, since
  // one-store-per-circle collapsed them, G-C1) to its peer mirror, BIDIRECTIONALLY, ONCE per circle
  // (guard with the Set; inbound `subscribe` accumulates):
  //   PUBLISH — local writes fan out to the circle's other devices (`wireStoreMirror` → publish-on-write).
  //   INBOUND — peer envelopes ingest back into THIS circle store (`wireCircleStoreInbound`, id-preserving,
  //             no echo). Best-effort (the op still runs locally). This is the SINGLE fan-out path for the
  //   circle: tasks ride it too now (tasks-v0's own substrate mirror is skipped when the store is injected).
  // The restart's re-fan state (`reFanOwedChat`, below) lives HERE, above this function: the household circle is wired
  // eagerly at boot, and its wiring asks for the re-fan; declared below that call, the read threw "before
  // initialization", the household's wiring was caught as "NOT wired", and its re-fan never ran (2026-08-20 to 2026-11-20).
  const reFannedCircles = new Set();
  // (circleId) → the re-tell learns, from the log, what a restart still owes across it; bound with the membership rail
  // further down — a circle opened before that is kept in `pending` and seeded when it binds
  const seedWaitingRef = { current: null, pending: new Set() };
  async function ensureCircleSync(circleId) {
    const id = (typeof circleId === 'string' && circleId) ? circleId : 'household';
    if (circleSyncWired.has(id)) return;
    // Provision the pod-cache MEDIUM FIRST — BEFORE the getStore below builds+caches this circle's store, so a
    // pod-backed circle's store runs over the cache-mode medium (write-through to the pod). Idempotent; a
    // no-pod circle (or a failure) → null → the shared local backing (honest degrade), never a broken op.
    if (!circleMedia.has(id) && typeof opts.provisionCircleMedium === 'function') {
      try { const m = await opts.provisionCircleMedium(id); if (m) circleMedia.set(id, m); }
      catch (err) { if (typeof console !== 'undefined') console.warn(`[cache-medium] ${id}: provision failed — local only`, err?.message ?? err); }
    }
    // Catch up on pod items this device has never seen — a fresh device DISCOVERS the circle's pod contents
    // (read-through alone only opens items whose ids it already knows). Best-effort, once per circle at open.
    const _cacheMedium = circleMedia.get(id);
    if (_cacheMedium && typeof _cacheMedium.catchUp === 'function') {
      try { await _cacheMedium.catchUp(); } catch { /* best-effort — reads still fall through per-key */ }
    }
    // Restore-robustness: a pod-backed medium tags itself with WHERE its group-key resource lives
    // (`keyRef` = pod-URI pointer + posture). Record that pointer into this device's membership registry, so
    // a wiped device re-attaches by an explicit reference (survives a routing/scheme change), not only by
    // re-deriving the URI. Best-effort merge onto the existing record; a no-record circle is a no-op.
    if (_cacheMedium?.keyRef) {
      try { await upsertCircleKeyRef(id, _cacheMedium.keyRef); }
      catch { /* the pointer is optional restore-data — never block circle-open */ }
    }
    try {
      // getStore builds+caches this circle's store (over the cache medium if pod-backed) — do it either way.
      const circleStore = householdService.stores.getStore(id);
      // THE HEAD THIS CIRCLE ALREADY OWES ITSELF. `storeFor` peeks and never builds, so a task
      // statement that arrived before this circle was opened PARKED on the log — that is deliberate
      // (a store built without its pod medium would be worse). What was missing is the other half:
      // the store is a PROJECTION, so opening one must rebuild it from the lane rather than start
      // empty beside a log that already holds the answer.
      //
      // Without this a task created in the moments after someone joined was lost to them for good:
      // verified, chained, stored on their rail, and never applied — and catch-up could not heal it,
      // because catch-up fetches what the rail LACKS and the rail had it (F-016, deterministic).
      // Idempotent by construction: a re-applied snapshot re-merges to the same result.
      if (itemsRail?.rebuildHead) {
        try { await itemsRail.rebuildHead(id); } catch { /* best-effort — never block opening a circle */ }
      }
      // Compose the peer seam BY POSTURE — avoid the double-carry. A POD-BACKED circle (a cache medium was
      // provisioned) carries content THROUGH THE POD (write-through on send + catch-up on open), so it must
      // NOT also full-body peer-fan the same items. A no-pod circle has the peer mirror as its ONLY carry, so
      // it wires as before. (A reactive pod-signal REF-fan for the store — immediate delivery without waiting
      // for the next catch-up — is a later refinement; today a pod-backed circle converges on open.)
      if (_cacheMedium) {
        circleSyncWired.add(id);
        if (typeof console !== 'undefined') console.info(`[circle-sync] ${id}: pod-carried (peer mirror skipped — no double-carry)`);
        reFanOwedChat(id);   // chat statements ride the peer fan whatever the store's pod posture
      } else {
        await ensureCircleMirror(id);   // the peer ROSTER object (list/persist/clear + the legacy inbound door) — no publish carry
        // The publish valve: every circle-content write rides the SIGNED lane (the content re-root); the
        // unsigned mirror carry is deleted. The valve is built per publish call so it sees the task
        // emitter even though this wiring can run at boot, before the rails are handed the device log;
        // on a device-log composition a pre-emitter write REFUSES loudly instead of silently not-fanning.
        // …and the composition hears what this node wrote (`opts.onCircleWrite(circleId, item | null, removedId?)`:
        // the box's change feed — its event rows, its screens' nudge)
        const wrote = (item, removedId) => { try { opts.onCircleWrite?.(id, item ?? null, removedId); } catch { /* a listener never breaks a write */ } circleChanged(id, 'own'); };
        wireStoreMirror(circleStore, {
          publishItem:        (item)          => { const r = routeItemsMirror({ circleId: id, emitter: itemsEmit, requireSigned: !!opts.deviceLog }).publishItem(item); wrote(item); return r; },
          publishItemRemoved: (rid, removed)  => { const r = routeItemsMirror({ circleId: id, emitter: itemsEmit, requireSigned: !!opts.deviceLog }).publishItemRemoved(rid, removed); wrote(null, rid); return r; },
        });
        reFanOwedChat(id);   // what a restart still owes this circle goes out again (idempotent)
        // The UNSIGNED inbound door only exists for the mirror-carry composition (no device log — the
        // legacy shape). A device-log composition publishes every type as a SIGNED lane statement and
        // receives through the rail's verify gate, so leaving this door open there would re-admit
        // unsigned writes beside the gate the lanes enforce.
        if (!opts.deviceLog) {
          wireCircleStoreInbound({
            notifyEnvelope: circleSubstrate.notifyEnvelope,
            store:          circleStore,
            prefix:         `/household/circles/${id}/items/`,
          });
        }
        circleSyncWired.add(id);
        if (typeof console !== 'undefined') {
          console.info(`[circle-sync] ${id}: ${opts.deviceLog ? 'lane-carried (signed; unsigned inbound door closed)' : 'store<->mirror wired'}`);
        }
      }
    } catch (err) {
      // Best-effort by design — the op must still run locally — but silence here means "items never
      // sync" and looked identical to "items sync fine" (2026-08-03). Say which one it was.
      if (typeof console !== 'undefined') {
        console.warn(`[circle-sync] ${id}: store<->mirror NOT wired — items will not fan out`, err?.message ?? err);
      }
    }
  }
  // Legacy bucket's mirror (back-compat default for un-scoped peer ops + the seed/demo path).
  const circleMirror = await ensureCircleMirror('household');
  // Wire the default 'household' circle's store↔mirror sync eagerly at boot so an inbound peer envelope
  // that arrives BEFORE the first local household op still ingests into the wired store.
  await ensureCircleSync('household');

  async function persistCirclePeers(circleId) {
    const m = circleMirrors.get(circleId || 'household');
    try { await householdVault?.set?.(circlePeersKey(circleId), JSON.stringify(m?.listPeers?.() ?? [])); }
    catch { /* best-effort — pairing still works in-memory this session */ }
  }
  // OBJ-2 hygiene — forget a circle's sync peers when you LEAVE it: drop its persisted roster + clear the
  // live mirror's peers, so a left/dead circle stops HI-pinging offline peers on every boot (the stale-peer
  // noise). Best-effort; the local items stay (leave keeps your data, just stops the peer fan-out).
  async function clearCirclePeers(circleId) {
    const id = (typeof circleId === 'string' && circleId) ? circleId : null;
    if (!id) return;
    try { await householdVault?.set?.(circlePeersKey(id), '[]'); } catch { /* */ }
    const m = circleMirrors.get(id);
    if (m) { try { for (const p of (m.listPeers?.() ?? [])) m.removePeer(p); } catch { /* */ } }
  }
  // OBJ-2 catch-up — the mirror fans out NEW writes only, so a freshly-paired peer never sees the
  // EXISTING list. When a GENUINELY new peer is added we re-publish that circle's current open items
  // (etag-deduped by the receiver), so both sides converge. Per-circle.
  async function republishCircleItemsToNewPeer(circleId) {
    const id = circleId || 'household';
    let items = [];
    try { items = await householdApp.listOpen(householdService.stores.getStore(id), {}); } catch { return; }
    // A catch-up republish rides the SIGNED lane only (the unsigned mirror carry is deleted). Without an
    // emitter there is nothing safe to republish over: on a device-log composition that is a loud skip
    // (the emitter is handed over after boot; the catch-up recurs on the next pairing), and on a
    // composition without a device log there is simply no peer carry. The check is hoisted ABOVE the
    // loop deliberately: the per-item `try` swallows errors (best-effort), so a throw inside it would
    // be silent.
    if (!itemsEmit) {
      if (opts.deviceLog) {
        console.warn(
          `[circle-sync] ${id}: skipping catch-up republish — a signed lane is required and no emitter `
          + 'is wired yet.',
        );
      }
      return;
    }
    for (const it of (Array.isArray(items) ? items : [])) {
      // Every head republishes as a signed lane snapshot (the receiver's rail verifies + causally
      // merges — idempotent) — except a roster row, which travels by its own proof-keeping carriers
      // and would otherwise overwrite the peer's proven addresses with this device's view of them — and the rules head,
      // which its own lane carries past an admin check (the emitter refuses both too).
      if (isLaneCarriedItem(it)) continue;
      try { if (it) itemsEmit.snapshot(id, it); } catch { /* best-effort */ }
    }
  }
  // The owed RE-FAN — the durable outbox as a projection (no second store): at the first open of a
  // circle each boot, re-fan my own recent chat statements that have no logged receipt. A restart
  // therefore cannot silently break the hold promise: what was still owed goes out again, receivers'
  // rails dedup what they already have, and receipt-keyed removal stops the copies that arrive.
  // (Its state, `reFannedCircles` and `seedWaitingRef`, is declared above `ensureCircleSync`.)
  function reFanOwedChat(circleId) {
    if (!opts.deviceLog || reFannedCircles.has(circleId)) return;
    // A circle is wired at boot BEFORE this factory has built its chat rail and composed its API (further down): a send
    // made then waits on a roster read that is not served until the API exists. Such an early open waits in `pending`
    // and runs once both are there — until 2026-11-20 it returned here, marked done, and the restart's re-fan never ran
    if (!chatRail || !apiComposed) { seedWaitingRef.pending.add(circleId); return; }
    reFannedCircles.add(circleId);
    // …and a line some members got while others had no address yet: the re-tell is seeded from the log
    try { seedWaitingRef.current?.(circleId); } catch { /* best-effort: the member's own catch-up remains */ }
    try {
      for (const owed of owedChatStatements({ eventLog: opts.deviceLog, circleId, myRef: circleSelfRef(circleId) })) {
        callSkill('pinboard', 'broadcastCircleChatStatement', {
          groupId: circleId, event: owed.statement, msgId: owed.msgId, ts: owed.ts,
        }).catch(() => { /* best-effort — the next boot, or the member's own catch-up, retries */ });
      }
    } catch { /* the projection is best-effort; live sends are unaffected */ }
  }

  function isNewCirclePeer(circleId, pubKey) {
    if (!pubKey) return false;
    try { return !(circleMirrors.get(circleId || 'household')?.listPeers?.() ?? []).includes(pubKey); } catch { return true; }
  }

  // `_sync` reply hint — REAL connectivity state, never a fabricated demo roster.
  // Reads this device's live household no-pod peer roster (the mirror the shell
  // feeds as a circle's members become known). Empty until real peers pair, so the
  // renderer shows the honest "saved locally; awaiting peer sync" (formatSyncHints'
  // 0-peer branch) instead of inventing offline peers. Shape stays the
  // `decentralized` SyncHints envelope the renderer + calendar already consume.
  // (Kept named `simulateSync` — the param registerCalendarSkills + the callSkill
  // adapters expect — but the value is now real, not simulated.)
  function simulateSync() {
    let peers = [];
    try { peers = circleMirror?.listPeers?.() ?? []; } catch { peers = []; }
    return { style: 'decentralized', peers, pending: [], unreachable: [] };
  }

  /* ─────────── L3 — household via the uniform route + wireSkill (the DEFAULT, legacy retired) ───────────
   * The dissolved-onto-CircleItemStore cores in `v2/householdApp.js` are registered on the HOST agent via
   * `wireSkill(core, householdOp, { storeFor })` — the same manifest-op-derives-the-handler mechanism tasks-v0
   * uses — and the `'household'` branch of callSkill routes through `chatAgent.invoke(hostAgent.address, opId,
   * parts)`, so household ops take the in-process fast path and the host's gate like every host skill. No agent
   * of their own: one key, one gate (an app is a manifest + cores registered on the host).
   *
   *   • storeFor — the per-circle CircleItemStore: `householdService.stores.getStore(circleId)`.
   *     circleId is injected into the DataPart args at invoke time (below), so it resolves identically here.
   *   • `by` — the acting member.  The cores read `ctx.by`; the invoke context carries the caller as
   *     `ctx.from` (= chatId.pubKey in-process), so `withBy` threads it through.
   *   • listOpen/listTasks cores return a BARE ARRAY of items; `listWrap` boxes them in `{ items }` so
   *     invoke always yields a clean DataPart (an array would be mis-read as a Part[]).
   *   • listOpen's manifest `type` param is REQUIRED, but the dissolved app (like the legacy one) supports
   *     listOpen WITHOUT a type = "all open items across every list-type". We wire that op with a `type`-
   *     optional CLONE of the manifest op so `wireSkill`'s validation permits the no-type call; the core
   *     (householdApp.listOpen) reads the whole store when `type` is absent.  The shared manifest is
   *     untouched (addItem's `type` stays required; the standalone household app is unaffected). */
  {
    const hhOp = (id) => {
      const found = householdManifest.operations.find((o) => o.id === id);
      if (!found) throw new Error(`realAgent L3: no household manifest op "${id}"`);
      return found;
    };
    // listOpen supports the no-type ("all open") call the legacy path allowed — clone the op with the
    // `type` param made OPTIONAL so wireSkill's required-param validation doesn't reject it.
    const typeOptional = (op) => ({
      ...op,
      params: (op.params ?? []).map((p) => (p.name === 'type' ? { ...p, required: false } : p)),
    });
    const storeFor = (ctx) =>
      householdService.stores.getStore(resolveCircleId(ctx.parts?.[0]?.data ?? {}));
    // Thread the acting member (`by`) from the invoke context into the pure core's ctx.
    const withBy   = (coreFn) => (store, a, ctx) => coreFn(store, a, { ...ctx, by: ctx.from ?? chatId?.pubKey });
    // Box the bare-array list cores so invoke returns a DataPart, not an array-mistaken-for-Parts.
    const listWrap = (coreFn) => async (store, a, ctx) => ({ items: await coreFn(store, a, ctx) });
    const wire     = (id, coreFn, op = hhOp(id)) => hostAgent.register(id, wireSkill(coreFn, op, { storeFor }), { visibility: op.visibility });

    wire('addItem',      withBy(householdApp.addItem));
    wire('markComplete', withBy(householdApp.markComplete));
    wire('removeItem',   withBy(householdApp.removeItem));  // removal is gated + attributed like the other writes
    wire('listOpenItems', listWrap(householdApp.listOpen), typeOptional(hhOp('listOpenItems')));
  }

  /* ─────────── agents — the read-only "your agents" surface (2026-07-09) ───────────
   * The `apps/agents` manifest (listAgents /agents + viewAgent detail) reads the canonical
   * `@onderling/agent-registry` pod resource.  The registry is anchored on THE USER'S OWN
   * pseudo-pod: the shared substrate stack already built above for household
   * (`circleSubstrate.pseudoPod`), whose URI authority is the CHAT identity's pubKey —
   * i.e. this user's device pod, not a per-circle pod.  Mirrors the sibling bring-up
   * pattern (pinboard-mobile bootstrapBundle / tasks-v0 Circle.js): `registerAgentBundle`
   * registers THIS device (the chat agent) in the resource — so the roster is non-empty
   * out of the box — and returns the live registry handle the read skills query.
   * Best-effort: a register failure falls back to a bare `createAgentRegistry` over the
   * same pod (empty roster) so the skills always register and boot never breaks.
   * The wireSkill-derived handlers live on `hostAgent` (same home as the other in-process
   * host skills); the 'agents' branch of callSkill routes through `chatAgent.invoke`. */
  let agentsTokenRegistry = null;   // issuer-side revocation list (exposed on the handle; null = degraded)
  // The READ side of the circle-membership registry, exposed OUT of the block below (where agentsRegistry
  // is scoped) so the restore-and-open boot loop can enumerate this device's circles. Default → none, so a
  // degraded/bare registry simply re-opens nothing rather than throwing at boot.
  // the profile-facts carry (below): which profiles are landing a sibling's facts right now (written, not re-told), and
  // the hook the registry's write seam calls when a profile's facts changed here (late-bound: the carry is built later)
  const factsLanding = new Set();
  let profileFactsChanged = null;
  let readSelfCircleMemberships = async () => ({});
  let readAllSelvesCircleMemberships = async () => ({});
  // Siblings follow a circle (composed below, once the sibling set is known): the registry setter — the one seam
  // every "I am in this circle now" passes (the join wizard, the create hook, the enrol consume) — fans a NEW
  // membership to the person's other devices through it.
  let circleFollowSync = null;
  // The registry handle, bridged OUT of the agents block for the host-skill ceremonies
  // (revokeDevice's tombstone write) — same outer-let idiom as its neighbours.
  let agentsRegistryRef = null;
  // ONE WRITE AT A TIME PER PROFILE. A profile is written whole (lookup, change, register), so two writers of one profile
  // at once lose one of them: a join's circle record went missing when a rename's write landed in between (the two-
  // devices walk, 2026-10-26). Every read-modify-write of a profile takes its turn here; each reads what the one before
  // it wrote. A failed write does not stop the next.
  const profileTurns = new Map();
  const profileTurn = (profileId, fn) => {
    const key = typeof profileId === 'string' ? profileId : '';
    const prev = profileTurns.get(key) ?? Promise.resolve();
    const run = prev.catch(() => {}).then(fn);
    const settled = run.catch(() => {});
    profileTurns.set(key, settled);
    settled.then(() => { if (profileTurns.get(key) === settled) profileTurns.delete(key); });
    return run;
  };
  /** Whether THIS node runs a function profile (a household bot), from its own profile record — one read, every use. */
  const myProfileKind = async () => ((await agentsRegistryRef?.lookup?.('default').catch?.(() => null))?.kind === 'function' ? 'function' : 'person');
  // Patch the wrapped-key POINTER into an EXISTING circle-membership record. Set inside the block; a
  // no-op until then. Returns false when there is no record to attach to (the key facet needs a prior
  // {handle,address} join write) — so it is safe to call at every circle-open, best-effort.
  let upsertCircleKeyRef = async () => false;
  // THE CARRIER: the registry rides its OWN pseudo-pod — a persistent local backend the shell
  // passes (`opts.registryBackend`; memory when absent, as before), and when signed in a cache-mode
  // mirror to the owner's pod, sealed to the recovery seal under an opaque name (`opts.provisionRegistryMedium`, the
  // settings medium's sibling). `attach()` runs the probe gate BEFORE the self-registration below, which
  // is a write: a fresh install must never overwrite the owner's pod copy with a one-device list.
  let registryCarrierStatus = () => ({ mode: 'local', probe: null });
  // THE MIRROR ATTACHES WHEN THE POD SESSION IS READY, not only at boot: a sign-in in place (the phone) or a session that
  // becomes ready after a cold start calls `podSessionReady` (the sign-in op does), which provisions and attaches it
  let attachRegistryLater = async () => ({ mode: 'local', probe: null });
  // the circle snapshots the pod's registry copy carried at its last pull or merge (landed after the circles reopen)
  let registryPodSnapshots = () => null;
  const registryPseudoPod = await (async () => {
    try {
      const strategy = typeof opts.provisionRegistryMedium === 'function' ? recoverySealStrategy() : null;
      const medium   = strategy ? await opts.provisionRegistryMedium(strategy) : null;
      if (strategy && !medium && typeof console !== 'undefined') console.info('[registry-carrier] no pod session at this start: the registry stays local until a sign-in attaches its pod mirror');
      const carrier  = createRegistryCarrier({
        // Sealed at rest: the registry holds who this device belongs to — the person's curated
        // properties, their circle memberships, their device names — and it held all of it in the clear.
        // The pod MIRROR was already sealed (`provisionRegistryMedium`); the LOCAL copy was not, so the
        // copy on the disk in the room was the readable one. Same content key as every other local store.
        backend: opts.registryBackend
          ? createSealingBackend({ backend: opts.registryBackend, getStrategy: () => contentSeal })
          : null,
        deviceId: chatId.pubKey,
        medium, name: medium ? registryPodName(recoverySealIdentity) : null,
        onKeyMismatch: () => opts.onRegistryKeyMismatch?.(),
        warn: (m) => { if (typeof console !== 'undefined') console.warn(m); },
        // THE CIRCLES' OWN ROWS and the point each rides ride the pod copy (one path with the recovery file,
        // recoveryBodyOf): the rules rows always, the member list only when the person's `pod.carriesMemberLists` says so
        // (off by default)
        decorateUpload: async (body) => (await recoveryBodyOf(body, { carriesMembers: () => paramsService.register.valueOf('pod.carriesMemberLists') === true })).body,
      });
      registryPodSnapshots = () => carrier.podSnapshots();
      // THE POD COPY FOLLOWS A CIRCLE'S RULES AND ROSTER, not only a registry write: its snapshot (the rules rows, and the
      // member list when the person lets the pod carry it) is built at upload, so a statement on the governance lane (a
      // rules change: the making's v1, an edit, one that landed) or on the membership lane asks for another upload
      // (`touch`, debounced; nothing while no pod is attached). A rename then survives a restore.
      // NOT WHILE THE RESTORE'S HOLD IS ON: its catch-up lands every statement of every circle while this device is still
      // learning what they hold, so it waits, and the lift asks for one upload. (A registry write in the hold still goes
      // up, as it always did; the upload keeps the pod's snapshot for whatever this device has less of, mergeSnapshots.)
      const touchUnlessHeld = () => { if (restoreHold.status().held !== true) carrier.touch().catch(() => { /* the next registry write carries it */ }); };
      try {
        opts.deviceLog?.subscribe?.((e) => {
          const rules = e?.type === GOVERNANCE_LANE;
          const roster = e?.type === MEMBERSHIP_LANE && paramsService.register.valueOf('pod.carriesMemberLists') === true;
          if (rules || roster) touchUnlessHeld();
        });
      } catch { /* a log without subscribers: the snapshot goes up with the next registry write, as before */ }
      restoreHold.onLift(() => { touchUnlessHeld(); });
      await carrier.attach();
      registryCarrierStatus = carrier.status;
      attachRegistryLater = async () => {
        if (carrier.status().mode === 'cache' || !strategy) return carrier.status();
        const later = await opts.provisionRegistryMedium(strategy);
        return later ? carrier.attachMedium(later, registryPodName(recoverySealIdentity)) : carrier.status();
      };
      return carrier.pseudoPod;
    } catch (err) {
      if (typeof console !== 'undefined') console.warn('[registry-carrier] unavailable — registry stays on the local substrate', err?.message ?? err);
      return circleSubstrate.pseudoPod;
    }
  })();
  {
    const agentsRegistry =
      (await registerAgentBundle({
        pseudoPod:   registryPseudoPod,
        podDeviceId: chatId.pubKey,
        agent:       chatAgent,
        opts: { capabilities: ['basis'], name: opts.agentsSelfName ?? 'basis (this device)' },
      }))
      ?? createAgentRegistry({ pseudoPod: registryPseudoPod, deviceId: chatId.pubKey, onNotReadable: reportNotReadable });

    // THE FACTS' WRITE SEAM: every writer of a profile's curated properties or disclosure ends in `register` (the
    // property, driver, disclosure and Nearby ops, a persona's creation…). A change of the FACTS is stamped here
    // (`factsAt`) and told to the devices holding that self (`profileFactsSync`), so a person's devices keep them the
    // same without a pod. A landing from a sibling writes through the same seam, unstamped and untold.
    {
      const rawRegister = agentsRegistry.register.bind(agentsRegistry);
      agentsRegistry.register = async (entry) => {
        if (!entry?.agentId || factsLanding.has(entry.agentId)) return rawRegister(entry);
        let before = null;
        try { before = await agentsRegistry.lookup(entry.agentId); } catch { before = null; }
        if (!factsDiffer(before ?? {}, entry)) return rawRegister(entry);
        // stamped PER KEY: the facts that changed here take this time, the rest keep theirs (profileFacts.js)
        const at = nextFactsAt(profileFactsOf(before ?? {}).factsAt, Date.now());
        const out = await rawRegister(withProfileFacts(entry, { ...profileFactsOf(entry), factsAt: at, keyTimes: stampChangedFacts(before ?? {}, entry, at) }));
        try { profileFactsChanged?.(entry.agentId); } catch { /* the siblings ask on connect */ }
        return out;
      };
    }

    // Expose the default profile's circle-membership map outward (see the outer `let`): the restore-and-open
    // boot loop reads it to re-open the circles this device belongs to. Own map of the default profile —
    // that is where write-on-join records {handle,address} (id:'default').
    // On a device WITHOUT the general persona there is no such map here: a pod-synced registry may show its row, but its
    // circles are not this device's to reopen, retire or offer.
    readSelfCircleMemberships = async () => (!personas.has('default') ? {} : circleMembershipsOf((await agentsRegistry.lookup('default')) ?? {}));
    // every SELF's circles — the default's record and each persona's (a circle is on exactly one, its persona's). Only
    // for what is the PERSON's over all their selves (put away / brought back); the ceremonies and the restore heal
    // read the default's alone above, so nothing of the default is ever said in a persona's circle.
    readAllSelvesCircleMemberships = async () => {
      const out = { ...(await readSelfCircleMemberships()) };
      for (const pid of personas.keys()) {
        if (pid === 'default') continue;
        try { Object.assign(out, circleMembershipsOf((await agentsRegistry.lookup(pid)) ?? {})); } catch { /* that persona's record unreadable — its circles absent */ }
      }
      return out;
    };
    agentsRegistryRef = agentsRegistry;


    // Patch the wrapped-key POINTER into the default profile's membership record for a circle — a
    // FACET MERGE (the pure setter keeps handle/address). No-op if there is no record yet (nothing to
    // attach to) or the ref is absent. Only touches the OWN record; never carries a secret — `keyRef` is a
    // pod-URI pointer + posture, and every key still re-derives from the recovery phrase.
    upsertCircleKeyRef = async (circleId, keyRef) => profileTurn('default', async () => {
      if (!circleId || !keyRef?.ref) return false;
      const cur = personas.has('default') ? await agentsRegistry.lookup('default') : null;
      if (!cur || !circleMembershipsOf(cur)[circleId]) return false;
      await agentsRegistry.register({ ...cur, properties: registrySetCircleMembership(cur.properties ?? {}, circleId, { key: keyRef }) });
      return true;
    });

    /* control ops — LIVE token binding (2026-07-09). hostAgent (the skills' home)
     * is the ISSUER: `issueCapabilityToken` signs with its identity and needs no other
     * machinery.  Neither agent composes a TOKEN REGISTRY in this factory (hostAgent is
     * built bare at the top; the chat agent gets a gate but no issuer-side list), so
     * the issuer-side revocation list is built HERE: a real vault-backed `TokenRegistry`
     * (BotAgentRegistry precedent — issue → store; revoke flips `isRevoked`, the truth
     * any enforcement gate consults).  It reaches the chat agent's PolicyEngine by being
     * PUBLISHED as `agentsTokenRegistry`, which that engine's constructed resolver reads —
     * this block does not (and cannot) push a check into an engine.  Best-effort: any
     * failure falls back to registry-only (`tokenBacked: false`, the pre-binding
     * behaviour) — never breaks boot. */
    let agentsTokens = null;
    try {
      const tokenVault = await sealedVault(opts.agentsTokenVault ?? pickVault(storageName('vaultAgentTokens')));
      const tokenRegistry = new TokenRegistry(tokenVault);
      // THE SELF THAT ISSUES A TOKEN (a persona issues its grants as itself): the one named, else this device's only self;
      // with more than one and none named, none — never a silent default to the general persona.
      const resolveSelf = (self = null) => {
        if (self && !personas.has(self)) return { error: 'no-such-persona' };
        const selfId = self ?? (personas.size === 1 ? [...personas.keys()][0] : null);
        return selfId ? { selfId } : { error: 'self-required' };
      };
      agentsTokens = {
        // asked BEFORE an act that will issue (an install with grants), so it refuses before it changes anything
        resolveSelf,
        issue: async ({ subject, skill, expiresIn, constraints, self = null }) => {
          const resolved = resolveSelf(self);
          if (resolved.error) return { error: resolved.error };
          const { selfId } = resolved;
          const rt = selfId === 'default' ? null : personas.get(selfId);
          if (rt) await grantSetFor(selfId)?.ready;   // its issuer trusted at this door, as the general persona's is
          const token = rt
            ? await CapabilityToken.issue(rt.chatId, { agentId: rt.chatId.pubKey, subject, skill, expiresIn, constraints })
            : await hostAgent.issueCapabilityToken({ subject, skill, expiresIn, constraints });
          await tokenRegistry.store(token);
          // Registry mirror expects an ISO string (resource.js nulls non-strings);
          // token.expiresAt is unix-ms.
          return { id: token.id, expiresAt: new Date(token.expiresAt).toISOString() };
        },
        revoke: (tokenId) => tokenRegistry.revoke(tokenId),
      };
      // `agentsTokenRegistry` IS this registry, and the chat agent's engine was already constructed
      // with a resolver that reads it (together with `surfaceGrants` and any caller-supplied list).
      // Publishing it here is therefore the whole wiring: there is no second place that pushes a
      // revocation check into an engine, and there can't be — the engine has no setter.
      agentsTokenRegistry = tokenRegistry;
    } catch { agentsTokens = null; agentsTokenRegistry = null; }

    // recovery: the platform's circle-version-store resolver (web:
    // circleVersioning.getCircleVersionStore; mobile: its RN twin) rides in
    // via opts — the recovery cores stay platform-blind (doorgeefluik).
    // Absent → listDataVersions/restoreDataVersion answer the honest
    // `no-version-store` miss.
    const versionStoreFor = typeof opts.versionStoreFor === 'function' ? opts.versionStoreFor : null;
    // install: the curated-catalogue SOURCE. A caller may inject a source via
    // opts.agentsCatalogue (wins). Otherwise, commons-governance: when curator
    // root pubKey(s) are configured, the default source is the REAL
    // endorsement-backed catalogue. G2 makes it a WEB OF TRUST — opts.commonsRoots
    // is an ARRAY of curator roots; the source WALKS the endorsement graph
    // (transitive, bounded depth) from all of them, verifies each signed
    // recommend (Ed25519 + cardHash-binding), and returns a list ranked by
    // trust-path proximity. opts.commonsRoot (single pubKey) stays a valid alias
    // → the G1 single-root special case. opts.agentsCardResolver resolves an
    // endorsed agent's Agent Card by pubKey (default injected/hermetic; the real
    // A2A well-known fetch is createWellKnownCardResolver, wired once its
    // subject→URL discovery is pinned). With no roots configured the local stub
    // keeps the install surface exercisable; the power-user override (install a
    // pasted card) works regardless of the source.
    const commonsRoots = Array.isArray(opts.commonsRoots)
      ? opts.commonsRoots.filter((r) => typeof r === 'string' && r.length > 0)
      : (typeof opts.commonsRoot === 'string' && opts.commonsRoot.length > 0 ? [opts.commonsRoot] : []);
    // commons-governance G3 — FEDERATION: the user's subscribed COMMUNITIES
    // (circles) contribute their admins as extra curator roots. `opts.communities`
    // maps a subscribed circleId → { admins, list } (the circle's admin pubKeys +
    // its admin-gated community catalogue's endorsement list); joining a community =
    // trusting its curation. Subscriptions union with the pinned `commonsRoots`
    // above; the walk (G2) still applies within each community's admin roots. The
    // community catalogue resource itself is an ordinary pod resource that CAN be
    // hosted on the community's companion node (R1-R3) — a deployment choice, not
    // wired here. With no communities configured this is inert (commonsRoots-only).
    const communitySubs = (opts.communities && typeof opts.communities === 'object')
      ? createCommunitySubscriptions({
          resolveCommunity: (id) => opts.communities[id] ?? null,
          resolveEndorsements: opts.communityCuratorEndorsements,   // optional transitive-WoT fallback
          initial: Array.isArray(opts.subscribedCommunities) ? opts.subscribedCommunities : Object.keys(opts.communities),
        })
      : null;
    let agentsCatalogue;
    if (opts.agentsCatalogue) {
      agentsCatalogue = opts.agentsCatalogue;
    } else if (communitySubs) {
      // Subscribed-community roots (live thunk) unioned with any pinned
      // commonsRoots; per-endorser records come from the subscriptions (their
      // community catalogues) plus the same shared endorsement resource pool.
      const endorsements = createEndorsementResource({ pseudoPod: circleSubstrate.pseudoPod, deviceId: chatId.pubKey });
      agentsCatalogue = createCatalogueSource({
        roots: async () => [...new Set([...commonsRoots, ...(await communitySubs.roots())])],
        resolveEndorsements: async (pk) => {
          const fromCommunities = await communitySubs.resolveEndorsements(pk);
          const pool = await endorsements.list();
          return [...fromCommunities, ...pool.filter((e) => e && e.endorser === pk)];
        },
        resolveCard: opts.agentsCardResolver ?? null,
        maxDepth:    opts.commonsMaxDepth,
      });
    } else if (commonsRoots.length > 0) {
      // Back-compat single-pool seam: each root's endorsements are read from the
      // shared-readable endorsement resource. (The general per-curator seam is
      // resolveEndorsements(pubKey); wired here as the pool the walk groups by
      // endorser so G1's single resource keeps working.)
      const endorsements = createEndorsementResource({
        pseudoPod: circleSubstrate.pseudoPod,
        deviceId:  chatId.pubKey,
      });
      agentsCatalogue = createCatalogueSource({
        endorsementResource: endorsements,
        roots:               commonsRoots,
        resolveCard:         opts.agentsCardResolver ?? null,
        maxDepth:            opts.commonsMaxDepth,
      });
    } else {
      agentsCatalogue = createStubCatalogue();
    }
    // 2.4b — owner-only CONTROL ops require 'trusted' (only the seeded in-process chat identity
    // clears it); reads (list/view) stay 'authenticated'. Chat-scoped: the shared wireSkills.js
    // `visibilityFor` + the standalone agents app are untouched.
    const TRUSTED_AGENT_OPS = new Set(['createProfile', 'grantAgent', 'revokeAgent', 'revokeGrant', 'purgeAgent', 'installAgent', 'restoreDataVersion']);
    // identity step 4 — the createProfile collaborator: derive a new profile from THIS user's owner
    // root + register it. Owner-root-backed (kept out of the dependency-free cores).
    // EVERY PERSONA THE REGISTRY HOLDS RUNS (root custody: each derives from the resident root). One device internal id,
    // shown per persona as its own wire id. A delegated device runs only the personas a ceremony handed it (later).
    // the personas this device was HANDED at its ceremony (a delegated device runs these, and no other)
    let heldPersonas = [];
    try { const list = JSON.parse((await persona.vault.get(HELD_PERSONAS_VAULT_KEY)) ?? '[]'); heldPersonas = Array.isArray(list) ? list : []; } catch { heldPersonas = []; }
    const runPersona = async (id) => {
      if (id === 'default' || personas.has(id)) return personas.get(id) ?? null;
      if (pausedAtBoot.has(id)) return null;   // paused on this device: it does not run here until resumed
      if (!ownerRoot && !heldPersonas.includes(id)) return null;   // not derivable here, and not handed
      try {
        const rt = await createPersonaRuntime({ profileId: id, ownerRoot, chatVault, internalDeviceId: persona.internalDeviceId });
        personas.set(id, rt);
        // its identities are OURS from the moment it runs — a contact's turn sent as it (no circle bound yet) must sign
        // as it, never fall back to the default's canonical identity
        await registerPersonaIdentities(id, rt);
        try { onPersonaStarted?.(id); } catch { /* the device map row is written at the next boot */ }
        nknFollow?.refresh().catch(() => {});   // its NKN follows the reader too
        return rt;
      } catch (err) { console.warn(`[persona] ${id} could not start: ${err?.message ?? err}`); return null; }
    };
    // a delegated device: the personas it holds start now (their circles bind as their memberships are written)
    // (its circles bind where every self's circles reopen at boot — `reopenMemberCircles`)
    if (!ownerRoot) {
      for (const id of heldPersonas) {
        const rt = await runPersona(id);
        if (!rt?.chatId?.pubKey) continue;
        // ITS REGISTRY ENTRY self-heals as the default's does: a device enrolled with a persona has no record of it until
        // a pod or a sibling brings one — but its circles are recorded on it (and reopened from it) from the first consume.
        // The entry is the same shape createProfile writes; its pubKey is the persona's own; its device record is the one
        // the ceremony pre-signed by the persona's authority.
        try {
          let cur = await agentsRegistry.lookup(id);
          if (!cur) {
            cur = { agentId: id, pubKey: rt.chatId.pubKey, agentUri: `profile:${id}`, role: 'profile', name: null,
              ...(custody.fingerprint ? { ownerFingerprint: custody.fingerprint } : {}), properties: {} };
            await agentsRegistry.register(cur);
          }
          const rec = rt.enrolledDevice?.record ?? null;
          if (rec && rt.enrolledDevice?.deviceId && !deviceDelegationOf(cur, rt.enrolledDevice.deviceId)) {
            await agentsRegistry.register({ ...cur, properties: registrySetDeviceDelegation(cur.properties ?? {}, rt.enrolledDevice.deviceId, rec) });
          }
        } catch (err) { console.warn(`[persona] ${id}: its registry entry is deferred: ${err?.message ?? err}`); }
      }
    }
    if (ownerRoot) {
      try {
        for (const entry of (await agentsRegistry.list?.()) ?? []) {
          if (entry?.role === 'profile' && typeof entry.agentId === 'string' && /^p-[0-9a-f]{12}$/.test(entry.agentId)) {
            if (!(await runPersona(entry.agentId))) continue;
            // the circles it was joined as are its own (their keys and traffic)
            for (const circleId of Object.keys(circleMembershipsOf(entry))) circlePersonas.set(circleId, entry.agentId);
          }
        }
      } catch (err) { console.warn(`[persona] the registry's personas could not be read: ${err?.message ?? err}`); }
    }
    const agentsProfiles = {
      // Creating a NAMED profile derives its key from the root — under delegation custody that is
      // a CEREMONY act (the phrase must be typed), so the door refuses honestly instead of a raw
      // "ownerRoot required" throw. The ceremony-side profile creation lands with the profiles arc.
      create: async ({ profileId, name, properties }) => {
        if (!ownerRoot) return { ok: false, reason: 'ceremony-required' };
        const made = await registryCreateProfile({ registry: agentsRegistry, ownerRoot, profileId, name, properties });
        // the persona RUNS from here: its own chat identity, device id, delegation and per-circle keys (personaRuntime.js)
        await runPersona(made.profileId);
        return made;
      },
      // Property layer — set/read a coarse property on a profile (curate once, reuse across apps). setProperty
      // merges (setOwn) then re-registers the FULL existing entry (register replaces), preserving key/role/grants.
      setProperty: async ({ profileId, key, value }) => {
        // the registry's own keys (device records, circle memberships, owned nodes, its markers) are never a person's to set
        if (isReservedPropertyKey(key)) return { ok: false, reason: 'reserved-key' };
        const cur = await agentsRegistry.lookup(profileId);
        if (!cur) throw new Error(`setProperty: no such profile ${profileId}`);
        await agentsRegistry.register({ ...cur, properties: setOwn(cur.properties ?? {}, key, value) });
        return { ok: true };
      },
      getProperties: async ({ profileId }) => (await agentsRegistry.lookup(profileId))?.properties ?? {},
      // How far the person's own "+" goes for a persona (`_plus.ceiling`): a reserved key, so it has its own writer;
      // the read resolves it as any property (own, else the general persona's), 3 when nothing is said
      setPlusCeiling: async ({ profileId, ceiling }) => {
        if (!isPlusCeiling(ceiling)) return { ok: false, reason: 'invalid-ceiling' };
        const cur = await agentsRegistry.lookup(profileId);
        if (!cur) return { ok: false, reason: 'no-such-profile' };
        await agentsRegistry.register({ ...cur, properties: setOwn(cur.properties ?? {}, PLUS_CEILING_KEY, ceiling) });
        return { ok: true };
      },
      plusCeilingOf: async ({ profileId }) => {
        const [self, dflt] = await Promise.all([agentsRegistry.lookup(profileId), profileId === 'default' ? null : agentsRegistry.lookup('default')]);
        const byId = { ...(self ? { [profileId]: self } : {}), ...(dflt ? { default: dflt } : {}) };
        return plusCeilingFor((id) => byId[id] ?? null, profileId, { defaultProfileId: 'default' });
      },
      // Drivers (#3) — set an OWN personal driver property: build+validate the { kind, text, tags[] } value
      // (createDriver throws on an empty driver → the core reports invalid-driver), then store it like any
      // property (setOwn merge + re-register the full entry). getDrivers filters the map to driver values.
      setDriver: async ({ profileId, key, kind, text, tags, categoryId }) => {
        if (isReservedPropertyKey(key)) return { ok: false, reason: 'reserved-key' };
        const cur = await agentsRegistry.lookup(profileId);
        if (!cur) throw new Error(`setDriver: no such profile ${profileId}`);
        const driver = createDriver({ kind, text, tags, categoryId });
        await agentsRegistry.register({ ...cur, properties: setOwn(cur.properties ?? {}, key, driver) });
        return { ok: true };
      },
      // …and taken off again: only a key whose OWN value is a driver — a coarse property, an inherit pointer or a
      // reserved record never goes this way. Its release in every circle goes with it, in the same write: a released
      // key with nothing under it would come back the day a driver of that key does.
      removeDriver: async ({ profileId, key }) => {
        if (isReservedPropertyKey(key)) return { ok: false, reason: 'reserved-key' };
        const cur = await agentsRegistry.lookup(profileId);
        if (!cur) throw new Error(`removeDriver: no such profile ${profileId}`);
        const entry = cur.properties?.[key];
        if (!(entry?.mode === 'own' && isDriverValue(entry.value))) return { ok: false, reason: 'not-a-driver' };
        await agentsRegistry.register({
          ...cur,
          properties: removeOwn(cur.properties ?? {}, key),
          ...(cur.disclosure ? { disclosure: forgetDisclosureKey(cur.disclosure, key) } : {}),
        });
        return { ok: true };
      },
      // Drivers are stored like every property — mode-wrapped (`{ mode: 'own', value }`, or an inherit
      // pointer) — and `driversFromProperties` reads VALUES. Handing it the raw map returned `{}` for every
      // profile that had drivers (the walk's "written and cannot be read back by its own owner"). Resolve
      // the effective values first, which also honours a named profile inheriting from the default one.
      getDrivers: async ({ profileId }) => {
        const entries = await agentsRegistry.list();
        const byId = new Map();
        for (const e of entries ?? []) { for (const k of [e?.agentId, e?.pubKey, e?.webid]) if (k) byId.set(k, e); }
        const self = byId.get(profileId) ?? null;
        if (!self) return {};
        const getProfile = (id) => byId.get(id) ?? null;
        // what it inherits and what is its own — a persona that said no to the general offerings does not take them
        return effectiveDrivers(getProfile, self.agentId, { defaultProfileId: 'default' });
      },
      // Circle membership (registry restore-data) — carry a per-circle { handle, address, … } record on the
      // profile so a restored device knows its circles + the handle it used. Merge via the pure setter (keeps
      // the other circles' records), then re-register the FULL entry (preserves key/role/grants/disclosure).
      setCircleMembership: async ({ profileId, circleId, handle, address, proof, relays, key, sight, chosenName }) => {
        const cur = await agentsRegistry.lookup(profileId);
        if (!cur) throw new Error(`setCircleMembership: no such profile ${profileId}`);
        const wasIn = !!circleMembershipsOf(cur)[circleId];
        const record = { handle, address };
        if (proof != null) record.proof = proof;
        if (Array.isArray(relays)) record.relays = relays;
        if (key != null) record.key = key;
        if (sight != null) record.sight = sight;   // the circle PUT AWAY (opbergen) — a field picked here, or it is dropped
        if (chosenName != null) record.chosenName = chosenName;   // the name for this circle only: a dated mark, the newer wins
        await agentsRegistry.register({ ...cur, properties: registrySetCircleMembership(cur.properties ?? {}, circleId, record) });
        // the circle is now this persona's: its keys and its traffic follow (the default is the map's absence)
        if (profileId === 'default') circlePersonas.delete(circleId); else circlePersonas.set(circleId, profileId);
        // …and the persona is on that circle's relay on its own socket: a circle can become the persona's AFTER the
        // connect (its record lands later than the boot), and the connect's reopen did not see it then
        if (peerConnected && circlePersonas.get(circleId) === profileId) reopenPersonaSockets({ only: circleId }).catch(() => { /* said inside */ });
        // A circle this device was not in a moment ago: its siblings hear it now (L109 — every device of the person
        // is in every circle of the person). After the write, so the carry reads the record it just made; best-effort.
        // A persona's circle too: it reaches the devices holding that persona only (the follow's `siblings(circleId)`).
        if (!wasIn) circleFollowSync?.fanJoined(circleId).catch(() => { /* the sibling asks on connect */ });
        // A name chosen for this circle, set or cleared, reaches the person's other devices as sight's mark does (the
        // entry carries it, the newer wins there), and is a roster statement like any other: said there now (a clear
        // brings the persona's names back to that circle). The default's circles: the writer that says its names.
        else if (chosenName != null) circleFollowSync?.fanSight?.(circleId).catch?.(() => { /* the sibling asks on connect */ });
        if (chosenName != null && profileId === DEFAULT_PERSONA) {
          tellMyRostersWhatISay().catch((err) => console.warn(`[member-props] the name for ${String(circleId).slice(0, 12)}… was not said yet: ${err?.message ?? err}`));
        }
        return { ok: true };
      },
      // A circle LEFT comes off the profile (2026-09-22): with the record still there a restored device re-opened a
      // circle the person had left, and the boot's reopen re-opened its store on every device.
      removeCircleMembership: async ({ profileId, circleId }) => {
        const cur = await agentsRegistry.lookup(profileId);
        if (!cur) return { ok: true, removed: false };
        if (!circleMembershipsOf(cur)[circleId]) return { ok: true, removed: false };
        await agentsRegistry.register({ ...cur, properties: registryRemoveCircleMembership(cur.properties ?? {}, circleId) });
        if (circlePersonas.get(circleId) === profileId) circlePersonas.delete(circleId);
        return { ok: true, removed: true };
      },
      // Personas — the PERSISTED per-context disclosure policy ("what this persona shares in circle X").
      // Merge via the pure disclosure setter, then re-register the FULL entry (preserves properties/key/grants).
      setDisclosure: async ({ profileId, contextId, key, enabled, rung, matchable, requestable }) => {
        const cur = await agentsRegistry.lookup(profileId);
        if (!cur) throw new Error(`setDisclosure: no such profile ${profileId}`);
        // Forward only the axes actually supplied (three independent axes);
        // the pure setter merges per-axis so one doesn't clobber the others.
        const patch = {};
        if (enabled !== undefined) patch.enabled = enabled;
        if (rung !== undefined) patch.rung = rung;
        if (matchable !== undefined) patch.matchable = matchable;
        if (requestable !== undefined) patch.requestable = requestable;
        await agentsRegistry.register({ ...cur, disclosure: setDisclosurePolicy(cur.disclosure ?? { perContext: {} }, contextId, key, patch) });
        return { ok: true };
      },
      getDisclosure: async ({ profileId }) => (await agentsRegistry.lookup(profileId))?.disclosure ?? { perContext: {} },
      // Personas — what a persona actually RELEASES in a context: its disclosure policy over its effective
      // (own + inherited-from-default) properties. Pre-loads self + default so releasedValues' SYNC getProfile
      // works; returns the coarse {key:value} that would be shared when joining/acting as this persona there.
      releaseFor: async ({ profileId, contextId, keys = [], defaultProfileId = 'default' }) => {
        const [self, dflt] = await Promise.all([agentsRegistry.lookup(profileId), agentsRegistry.lookup(defaultProfileId)]);
        const byId = { [profileId]: self, [defaultProfileId]: dflt };
        // Absent/empty keys means "release everything I disclosed HERE" — the documented persona-release
        // semantics (see getPersonaRelease's doc). Default to the keys this persona has a disclosure entry
        // for in THIS context; `releasedValues` still re-checks `enabled` per key + fail-closed-coarsens, so
        // this leaks nothing extra. Without it, the no-keys callers — the reveal-at-join carry
        // (`joinGroupState.js`) and the "About me" roster push (`personaPropsUpdate.js`) — released {} and a
        // user's picked reveal never reached the roster (#24).
        const named = (Array.isArray(keys) ? keys : []).filter(Boolean);
        const requested = named.length ? named : Object.keys(self?.disclosure?.perContext?.[contextId] ?? {});
        const request = { items: requested.map((k) => ({ key: k })) };
        return releaseFromPolicy({ getProfile: (id) => byId[id] ?? null, profileId, defaultProfileId }, request, self?.disclosure ?? { perContext: {} }, contextId);
      },
    };
    // each writer of a profile takes that profile's turn (see `profileTurn`)
    for (const m of ['setProperty', 'setDriver', 'setCircleMembership', 'removeCircleMembership', 'setDisclosure']) {
      const raw = agentsProfiles[m];
      if (typeof raw === 'function') agentsProfiles[m] = (args) => profileTurn(args?.profileId, () => raw(args));
    }
    for (const { id, handler, visibility } of buildAgentSkills({ registry: agentsRegistry, tokens: agentsTokens, versionStoreFor, catalogue: agentsCatalogue, profiles: agentsProfiles })) {
      hostAgent.register(id, handler, { visibility: TRUSTED_AGENT_OPS.has(id) ? 'trusted' : visibility });
    }
    // Property layer — REGISTER the default profile (the pseudonym) ONCE so a coarse property curated at consent
    // (setProfileProperty) has a profile to land on → cross-app reuse works for the no-login participant too.
    // Guarded on lookup so a later boot never re-registers (which would wipe accumulated properties). Best-effort.
    // Only on a device that holds the general persona: one that does not has nothing of it to register (its primary's
    // row self-heals under its own id, with the held personas).
    try {
      if (personas.has('default') && !(await agentsRegistry.lookup('default'))) {
        if (ownerRoot) {
          await agentsProfiles.create({ profileId: 'default', name: 'default' });
        } else {
          // Delegation custody: no resident root to derive from — but the default profile's
          // pubKey IS the persisted chat identity, so the entry registers directly (same shape
          // createProfile produces; ownerFingerprint from the custody marker's captured tag).
          await agentsRegistry.register({
            agentId: 'default', pubKey: chatId.pubKey, agentUri: 'profile:default',
            role: 'profile', name: 'default',
            ...(custody.fingerprint ? { ownerFingerprint: custody.fingerprint } : {}),
            properties: {},
          });
        }
      }
    } catch { /* degraded (no registry) — the on-consent persist simply stays best-effort */ }

    // The enrollment's REGISTRY RECORD self-heals at boot (idempotent, AFTER the default profile is
    // ensured): an enrolled device whose delegation is not yet on the owner's registry mints +
    // root-signs it now — the root is resident under current custody, so the ceremony itself never
    // had to write a registry it could not yet see (pre-reload it was still the old install's).
    // Best-effort: a failed write retries on the next boot; circles never DEPEND on the record
    // (every address still proves itself at the roster).
    if (enrolledDevice && primaryId === 'default') {
      try {
        const cur = await agentsRegistry.lookup('default');
        if (cur && !deviceDelegationOf(cur, enrolledDevice.deviceId)) {
          // The ceremony PRE-SIGNED the record into the blob (the one moment the root existed);
          // a root-custody install without one (the pre-cutover interim) mints it here instead.
          let record = enrolledDevice.record ?? null;
          if (!record && ownerRoot) {
            record = signDeviceDelegation(ownerRoot.deriveProfileAuthority('default'), {
              profileId: 'default',
              deviceId:  enrolledDevice.deviceId,
              pubKey:    deviceDelegationPubKey(deviceDerivationSeed),
            });
            if (enrolledDevice.label) record = { ...record, label: enrolledDevice.label };
          }
          if (record) {
            await agentsRegistry.register({
              ...cur,
              properties: registrySetDeviceDelegation(cur.properties ?? {}, enrolledDevice.deviceId, record),
            });
          }
        }
      } catch (err) { console.warn('[enroll] delegation registry record deferred:', err?.message ?? err); }
    }

    /* ─── REQUESTABLE BRIDGE — the HOST-WIRING seam #1 (NOTE-skills-vs-capabilities
     * volleys 2–4 · journey J6) ─────────────────────────────────────────────────
     * A peer (A) invokes a local member's REQUESTABLE offering (a skill-kind driver
     * marked `requestable` in a circle's disclosure policy). The invocation does NOT
     * execute the offering — it MINTS a `request` task in that circle ("A asks: …")
     * that the recipient (B) then handles through the ordinary task lifecycle. That
     * is the convergence: "a request to a human IS a task."
     *
     * Wired as a PEER-FACING dispatcher op — same direct-register pattern as
     * `resolveContact`; `from` is the A2A caller (requester A). It is NOT
     * on `manifest.js` (this is an agent-to-agent op, not a local chat/web surface —
     * exactly like resolveContact), so it carries NO coverage-snapshot entry.
     *
     * ARCHITECTURAL CHOICE — resolve the circle context at INVOCATION time inside the
     * handler, NOT by pre-projecting one skill per offering onto the AgentCard. A
     * member is in N circles with DIFFERENT requestable policies AND a different task
     * store per circle, and invariant #6 is one-agent — so the single dispatcher takes
     * `{ contextId, key }` and resolves the right policy + per-circle store per call.
     * Pre-projecting N per-offering handlers would fan the one agent out per circle.
     *
     * DISCOVERY/ADVERTISEMENT stays a SEPARATE seam: `offeringsToSkillDefinitions`
     * (@onderling/item-store) is the offering→AgentCard projector (NOTE volley 3) —
     * deliberately NOT built in this pass. */
    hostAgent.register('requestOffering', async ({ parts, from }) => {
      try {
        const args      = parts?.[0]?.data ?? {};
        const contextId = String(args.contextId ?? '').trim();
        const key       = String(args.key ?? '').trim();
        if (!contextId || !key) return [DataPart({ ok: false, error: 'contextId-and-key-required' })];

        // Persona for this context. No explicit persona↔circle binding exists in this
        // factory yet, so default to the 'default' profile (the no-login pseudonym) —
        // the same profile the rest of this block treats as this device's identity.
        const profileId = 'default';
        const self      = await agentsRegistry.lookup(profileId);

        // THE GUARD — a non-requestable offering mints NOTHING.
        if (!isRequestable(self?.disclosure ?? { perContext: {} }, contextId, key)) {
          return [DataPart({ ok: false, error: 'not-requestable' })];
        }

        // Find the offering — a skill-kind driver on the persona. Registry `properties`
        // are stored in the own/inherit envelope ({ mode, value }); resolve to EFFECTIVE
        // (unwrapped) values before `driversFromProperties` reads the driver shapes.
        const props  = effectiveProperties((id) => (id === profileId ? self : null), profileId, { defaultProfileId: 'default' });
        const driver = driversFromProperties(props)[key];
        if (!driver) return [DataPart({ ok: false, error: 'no-such-offering' })];
        const offering = { key, ...driver };   // stamp the key for source-provenance legibility

        // The recipient's task surface for THAT circle — the per-circle CircleItemStore
        // (the established accessor, as the household wired path uses). `recipient` is this
        // device's local household member webid — the same local webid the seed / calendar
        // host ops use, so the minted task's `forMember` is legible alongside them.
        const recipient = 'webid:local-demo-user';
        const taskStore = createTaskStore(householdService.stores.getStore(contextId), {});

        const res = await requestableSkillHandler({ taskStore, offering, recipient, contextId })({
          from,
          requestText: typeof args.requestText === 'string' ? args.requestText : undefined,
        });
        return [DataPart(res)];   // { created:true, taskId, status:'pending', task }
      } catch (e) {
        return [DataPart({ ok: false, error: e?.message ?? 'request-failed' })];
      }
    }, { visibility: 'authenticated' });
  }

  // v0.5 — snapshot factory for the J7 embed primitive. Consumed by
  // basis's /embed built-in.  Reads a real household item by id (or
  // id-prefix / keyword) from the store and shapes it as an ItemSnapshot.
  hostAgent.register('getChoreSnapshot', async ({ parts }) => {
    const id = String(parts?.[0]?.data?.choreId ?? '').trim();
    const open = await householdApp.listOpen(householdService.stores.getStore(homeCircleId), {});
    const target = open.find((it) => it.id === id)
      ?? (id.length >= 4 ? open.find((it) => it.id.startsWith(id.toUpperCase())) : null)
      ?? open.find((it) => it.text.toLowerCase().includes(id.toLowerCase()));
    if (!target) {
      return [DataPart({ ok: false, error: `No item with id "${id}".` })];
    }
    return [DataPart({
      id:    target.id,
      type:  target.type,
      state: 'open',
      title: target.text,
      fields: {
        state:       'open',
        assigned_to: target.claimedBy ?? target.assignee ?? 'unassigned',
      },
    })];
  });

  // v0.7.6 — resolveContact convention.  Returns webid + display
  // name when the query matches a known household member.
  hostAgent.register('resolveContact', async ({ parts }) => {
    const query = String(parts?.[0]?.data?.query ?? '').toLowerCase();
    // Demo-only contact directory (Anne/Karl/Maria). Empty in a real install so
    // resolveContact answers an honest "no contact matches" until real members
    // exist; the named contacts return only under the opt-in seedDemoData flag.
    const members = seedDemoData ? [
      { displayName: 'Anne',  webid: 'webid:anne',  handle: 'anne'  },
      { displayName: 'Karl',  webid: 'webid:karl',  handle: 'karl'  },
      { displayName: 'Maria', webid: 'webid:maria', handle: 'maria' },
    ] : [];
    const exact = members.find((m) => m.handle === query || m.displayName.toLowerCase() === query);
    if (exact) return [DataPart({ ...exact, confidence: 'exact' })];
    const fuzzy = members.find((m) => m.displayName.toLowerCase().includes(query) && query.length >= 2);
    if (fuzzy) return [DataPart({ ...fuzzy, confidence: 'fuzzy' })];
    return [DataPart({ ok: false, error: `No contact matches "${query}"` })];
  });

  /* ─── Identity: owner-root reveal + restore (step 1b) ────────────────────────
   * The ONE recovery phrase that re-derives every profile — including the feedback
   * no-login pseudonym (the default-profile chat identity). Host skills so they can
   * close over the owner root (created above); reached via callSkill('household', …).
   * Deliberately NOT the pinboard `getMnemonicOnce` (that reveals the unrelated pinboard
   * sub-agent seed) and NOT the shared `restoreFromMnemonic` (legacy direct-seed).
   */
  hostAgent.register('revealOwnerPhrase', async () => {
    // Re-revealable under ROOT custody. A cut-over device does not hold the phrase's seed —
    // that is the point: a stolen unlocked device cannot exfiltrate it.
    if (!ownerRoot) return [DataPart({ ok: false, error: 'phrase-not-stored' })];
    try { return [DataPart({ shown: false, mnemonic: ownerRoot.toMnemonic() })]; }
    catch (e) { return [DataPart({ ok: false, error: e?.message ?? 'reveal-failed' })]; }
  }, { visibility: 'private' });   // 2.4b — the master recovery phrase: owner-only

  // THE NKN SWITCHES (decision 2026-12-03, "NKN per persona"): one view for every screen (nknSwitch.js `nknChoicesView`),
  // over the sealed choices the shell hands; a flip is stored and the persona's client follows it at once.
  // the persona asked for: absent = the primary; one this device does not hold = null (refused, never another self)
  const nknPersonaOf = (p) => (p === undefined || p === null || p === '' ? primaryId : (typeof p === 'string' && personas.has(p) ? p : null));
  // THE BOX RUNS NO NKN (its shell hands no choices): both ops say so in plain words rather than show a switch
  const runsNoNkn = () => typeof opts.nknChoices?.read !== 'function';
  const runsNoNknLine = () => (typeof opts.t === 'function' ? opts.t('circle.nkn.runs_none') : 'circle.nkn.runs_none');
  const hasConnectionPointFor = (pid) => {
    const rt = personas.get(pid);
    try { if ((sa.relays?.list?.(pid === primaryId ? undefined : { identity: rt?.chatId?.pubKey }) ?? []).length) return true; } catch { /* none listed */ }
    return pid === primaryId && !!sa.relay?.url;
  };
  const nknViewOf = async (pid) => {
    const choices = typeof opts.nknChoices?.read === 'function' ? await opts.nknChoices.read().catch(() => null) : null;
    return nknChoicesView({ personaId: pid, choices, hasConnectionPoint: hasConnectionPointFor(pid) });
  };
  hostAgent.register('getNknChoices', async ({ parts }) => {
    const a = parts?.[0]?.data ?? {};
    if (runsNoNkn()) return [DataPart({ known: false, runsNkn: false, line: runsNoNknLine() })];
    const pid = nknPersonaOf(a.persona);
    if (!pid) return [DataPart({ ok: false, error: 'persona-not-held-here' })];
    return [DataPart({ runsNkn: true, ...(await nknViewOf(pid)) })];
  }, { visibility: 'private' });
  hostAgent.register('setNknChoice', async ({ parts }) => {
    const a = parts?.[0]?.data ?? {};
    const store = opts.nknChoices;
    if (runsNoNkn() || typeof store?.setContact !== 'function') return [DataPart({ ok: false, error: 'runs-no-nkn', line: runsNoNknLine() })];
    const pid = nknPersonaOf(a.persona);
    if (!pid) return [DataPart({ ok: false, error: 'persona-not-held-here' })];
    const period = a.period === 'off' ? null : a.period;
    try {
      if (a.scope === 'contact') {
        if (typeof a.contactId !== 'string' || !a.contactId) return [DataPart({ ok: false, error: 'contact-needed' })];
        // only a contact this device holds: switching one on is a decision about a person in the book, not any key typed;
        // switching off always goes (a contact removed since keeps no choice behind)
        if (period !== null && !(await keptContactOf(a.contactId))) return [DataPart({ ok: false, error: 'not-a-contact-here' })];
        await store.setContact(pid, a.contactId, period);
      } else if (a.scope === 'ownDevices') await store.setOwnDevices(pid, period);
      else if (a.scope === 'persona') {
        if (period !== null && period !== 'always') return [DataPart({ ok: false, error: 'persona-is-always-or-off' })];
        await store.setPersona(pid, period === 'always');
      } else return [DataPart({ ok: false, error: 'unknown-scope' })];
    } catch (e) { return [DataPart({ ok: false, error: e?.message ?? 'not-stored' })]; }
    nknFollow?.refresh().catch(() => {});   // the client follows the new choice now, never awaited: a tap does not wait for an NKN start
    return [DataPart({ ok: true, ...(await nknViewOf(pid)) })];
  }, { visibility: 'private' });

  /* ─── Remote surfaces: pair-a-view grants ─────────────────────────────────
   * A paired view (a browser tab, a companion node's client) holds a standing SURFACE role —
   * one capability token per op the owner picked, issued by the PROFILE's canonical identity
   * (every device derives the same one, so the token verifies at every device's door).
   * Acting arrives over A2A — `agent.invoke(owner, 'app.opId', …)` presenting the token, gated by
   * `PolicyEngine.checkInbound` and dispatched to the op `renderA2A` registered. A bespoke door used
   * to sit here doing the same verification a second time; it is gone (2026-08-19). Reading rides
   * the sealed history mirror, not these skills.
   *
   * A connection is a property of the PERSON (decided 2026-08-19): every grant/revoke is a signed
   * statement on the device log's GRANTS LANE, the registry is a fold of that lane, and statements
   * fan live to the owner's other devices — so revoking here kills every token the view still
   * holds, on THIS device by the fold and on the siblings by the fan (catch-up as the floor).
   * Durability is the log's own (no snapshot file); a composition without a device log runs the
   * lane over an ephemeral in-process log — the honest memory-only degrade, one code path.
   */
  // The lane's signer: the device-derivation identity — the delegation key on an enrolled device
  // (per-device, revocable), the profile key itself on an unenrolled first device (the floor).
  const grantsSignerPromise = (async () => {
    // The device delegation key, always: minted at enrolment or at first boot. There is no profile-key
    // fallback any more (the floor, 2026-09-16) — a device without a delegation signs nothing on this lane.
    try {
      if (enrolledDevice && deviceDerivationSeed) {
        const id = await AgentIdentity.fromSeed(deviceDerivationSeed, new VaultMemory());
        return { identity: id, ref: chatId.pubKey };
      }
    } catch { /* falls through to the refusal below */ }
    console.warn('[realAgent] no device delegation — the grants lane has no signer on this device');
    return { identity: null, ref: chatId.pubKey };
  })();
  // ONE device-set verifier instance — the trust base shared by every "my own devices" consumer
  // (the grants lane, and the roster seed below). A second instance would be a second place for
  // the rule to drift.
  const deviceSetVerifier = deviceSetBindingVerifier({
    selfPubKey: chatId.pubKey,
    // siblings bind by the AUTHORITY that signed their records — the root's fingerprint stays on this device (it seals
    // the vaults) and never meets a record
    authorityFingerprint: authorityPubKeyB64 ? ownerRootFingerprint(authorityPubKeyB64) : null,
    // The registry supplies the deny-wins tombstone + the no-record fallback. Late-bound via the
    // outer ref (null until the agents block runs) and best-effort: a degraded registry means the
    // carried record alone binds.
    lookupDelegations: async () => deviceDelegationsOf(await agentsRegistryRef?.lookup('default')),
    // The grants-floor marker (L30's closer): the first device-revoke ceremony closes the shared
    // profile-key floor — from then on only delegation-signed statements count on this lane.
    // A sibling that proved a root-signed delegation this registry does not hold is written down —
    // the row My data lists, and the one the revoke door acts on. Not a trust decision (the record
    // bound above on its own signature); the registry is just where this device keeps what it knows
    // of the person's devices.
    learnDelegation: async (rec) => {
      const cur = await agentsRegistryRef?.lookup?.('default');
      if (!cur || deviceDelegationOf(cur, rec.deviceId)) return;
      await agentsRegistryRef.register({ ...cur, properties: registrySetDeviceDelegation(cur.properties ?? {}, rec.deviceId, rec) });
      carryDeviceMap('default').catch(() => { /* the next record learned carries again */ });
      welcomeNewDevice(rec).catch(() => { /* its connect-time catch-up asks again */ });
      // THE POINT, when a second device arrives: the EXISTING device claims it unless a claim exists — never the newcomer
      // (it is still waiting for its first map), so the person's spine has one signer from the moment there are two.
      // …per persona: the existing device claims the point of every persona it holds the root of and that has no claim
      for (const [pid, rt] of personas) {
        const rec = pointOfRef.current?.(pid);
        if (!rec || !rt?.circleRoot || awaitingDeviceMap.has(pid) || rec.current?.()) continue;
        Promise.resolve(rec.claim?.()).catch(() => { /* the tap on Mij still claims */ });
      }
    },
  });
  // THE DEVICE KIT OF A SELF — what this device signs with, carries, and knows a sibling by, as the default or as one
  // of its personas: that self's device delegation key, the record its authority signed, and the verifier of that
  // self's device set. A persona's devices are known to each other only as that persona (a sibling of the default is
  // not one of Werk's, and nothing a persona's siblings exchange names the default).
  const personaKits = new Map();
  const deviceKitOf = (pid) => {
    // the general persona's kit is this device's own only where it holds it — never the primary standing in for it
    if (!pid || pid === 'default') return personas.has('default') ? { signer: grantsSignerPromise, record: enrolledDevice?.record ?? null, verify: deviceSetVerifier, selfPubKey: chatId.pubKey, sendAs: personAddress() } : null;
    const rt = personas.get(pid);
    if (!rt?.chatId?.pubKey) return null;
    let kit = personaKits.get(pid);
    if (!kit) {
      kit = {
        signer: (async () => {
          try { if (rt.enrolledDevice && rt.deviceDerivationSeed) return { identity: await AgentIdentity.fromSeed(rt.deviceDerivationSeed, new VaultMemory()), ref: rt.chatId.pubKey }; } catch { /* below */ }
          return { identity: null, ref: rt.chatId.pubKey };
        })(),
        record: rt.enrolledDevice?.record ?? null,
        verify: deviceSetBindingVerifier({
          selfPubKey: rt.chatId.pubKey,
          authorityFingerprint: rt.authorityPubKeyB64 ? ownerRootFingerprint(rt.authorityPubKeyB64) : null,
          lookupDelegations: async () => deviceDelegationsOf(await agentsRegistryRef?.lookup(pid)),
          learnDelegation: async (rec) => {
            const cur = await agentsRegistryRef?.lookup?.(pid);
            if (!cur || deviceDelegationOf(cur, rec.deviceId)) return;
            await agentsRegistryRef.register({ ...cur, properties: registrySetDeviceDelegation(cur.properties ?? {}, rec.deviceId, rec) });
            carryDeviceMap(pid).catch(() => { /* the next record learned carries again */ });
            welcomeNewDevice(rec).catch(() => { /* its connect-time catch-up asks again */ });
          },
        }),
        selfPubKey: rt.chatId.pubKey,
      };
      personaKits.set(pid, kit);
    }
    return { ...kit, sendAs: rt.personIdentity?.pubKey ?? null };
  };
  /** The device kit of a circle's self on this device — or null when that self is a persona this device does not run (a
   *  circle the person's registry files under a persona, bound here or not). Never the default's kit standing in. */
  const deviceKitFor = async (circleId) => {
    const bound = circlePersonas.get(circleId);
    if (bound) return deviceKitOf(bound);
    try {
      for (const entry of (await agentsRegistryRef?.list?.()) ?? []) {
        const pid = entry?.agentId;
        if (typeof pid === 'string' && /^p-[0-9a-f]{12}$/.test(pid) && Object.prototype.hasOwnProperty.call(circleMembershipsOf(entry), circleId)) {
          return deviceKitOf(pid);   // null unless this device runs it
        }
      }
    } catch { return null; }   // an unreadable registry cannot say whose circle it is: no kit
    return deviceKitOf('default');
  };
  // the log every self's grants lane rides (one device log, a lane per self)
  const grantsLog = opts.deviceLog ?? new EventLog({ initial: [], muted: [] });
  const grantsRail = makeGrantsRail({
    mayChain,   // the restore's hold (restoreHold.js)
    eventLog: grantsLog,
    signerFor: () => grantsSignerPromise,
    verifyBinding: deviceSetVerifier,
  });
  // MY OTHER DEVICES, resolved once and shared by everything that speaks to them — the grants lane
  // and the contact-thread fan today. Two lookups would be two places for "who am I, elsewhere" to
  // drift apart, and they must answer the same set or a revoke and a message would disagree about
  // which devices are mine.
  // The GENERAL persona's siblings: none on a device that does not hold it — never backed by the primary (this device's
  // first held self speaks for the device, it does not stand in for the general persona).
  // an address this device answers at (any self's, any circle's) is never one of its siblings
  const isOwnAddress = (addr) => Boolean(sa.agent.security?.selfIdentityFor?.(addr));
  /**
   * WHICH OF MY SELVES an own address belongs to (a persona id; this device's primary when it is the general self's, or
   * not mine, or unsaid): the identity that answers on the address (the secure agent's own lookup), matched to the
   * persona whose chat identity it is.
   */
  const personaOwning = (addr) => {
    if (typeof addr !== 'string' || !addr) return null;
    let key = addr;
    try { key = sa.agent.security?.selfIdentityFor?.(addr)?.pubKey ?? addr; } catch { key = addr; }
    for (const [pid, rt] of personas) if (rt?.chatId?.pubKey === key || rt?.chatId?.pubKey === addr) return pid;
    return null;
  };
  /**
   * The same, for any address of mine a turn can arrive on: a persona's chat identity, or one of my PER-CIRCLE
   * addresses (a member asking at my circle address, the Ask door), which names the persona that circle belongs to.
   */
  /** The roster row of a member of one of persona `pid`'s circles that any of `keys` names (the pair circles left out); null. */
  const coMemberRowOf = async (pid, keys) => {
    const general = (id) => id === primaryId || id === profileIdOf(null);   // the general persona, as profileIdOf names it
    const ids = ((await callSkill('pinboard', 'listMyCircles', {}))?.circles ?? [])
      .map((c) => (typeof c === 'string' ? c : (c?.groupId ?? c?.id))).filter((cid) => typeof cid === 'string' && cid)
      .filter((cid) => !isPairCircleId(cid))
      .filter((cid) => { const owner = profileIdOf(cid); return owner === pid || (general(owner) && general(pid)); });
    for (const cid of ids) {
      let rows = [];
      try { rows = (await callSkill('pinboard', 'listGroupMembers', { groupId: cid }))?.members ?? []; } catch { rows = []; }
      const row = rosterRowNaming(rows, keys);
      if (row) return row;
    }
    return null;
  };
  const personaOwningAny = async (addr) => {
    const direct = personaOwning(addr);
    if (direct || typeof addr !== 'string' || !addr) return direct;
    let ids = [];
    try { ids = ((await callSkill('pinboard', 'listMyCircles', {}))?.circles ?? []).map((c) => (typeof c === 'string' ? c : (c?.groupId ?? c?.id))).filter(Boolean); } catch { ids = []; }
    for (const cid of ids) {
      let mine = null;
      try { mine = circleAddressFor(cid); } catch { mine = null; }
      if (mine && mine === addr) return profileIdOf(cid);
    }
    return null;
  };
  /** Filing what cannot be placed under the primary (a held request still has a self to live in). */
  const personaOfOwnAddress = async (addr) => (await personaOwningAny(addr)) ?? primaryId;
  const rosterSiblingRowsOfDefault = async () => (!personas.has('default') ? [] : siblingDevices({
    callSkill: (...a) => callSkill(...a),   // lazy — the waist is composed later in this scope
    selfPubKey: chatId.pubKey,
    circleAddressFor,
    isOwnAddress,
    // Both sources of "my circles", as the enrol offer reads them: the registry's memberships (what a
    // restore brings back) and the item store's (what a join or a create wrote here).
    circleIds: async () => {
      const ids = new Set(Object.keys(await readSelfCircleMemberships().catch(() => ({}))));
      try {
        for (const c of ((await callSkill('pinboard', 'listMyCircles', {}))?.circles ?? [])) {
          const id = typeof c === 'string' ? c : (c?.groupId ?? c?.id);
          if (typeof id === 'string' && id) ids.add(id);
        }
      } catch { /* the registry's list alone still serves */ }
      return [...ids].filter((id) => id && id !== 'household' && id !== tasksPrimaryCircleId);
    },
  }));
  // MY OTHER DEVICES ARE FOUND IN THE REGISTRY'S DEVICE MAP, AND REACHED AT THEIR DEVICE ADDRESS — never through a circle.
  // A device's device address under a self is its delegation key there (root-signed by that self's authority, one per
  // (self, device)); the own lanes, the grants lane and the sibling carry travel device address to device address, and
  // a device address is on no roster. Live records only — a revoked device is not a sibling — each bound by the self's
  // own device-set verifier (the persona's authority, the tombstones).
  // Memoised per self until the registry changes (a record learned, a tombstone): every send to an own device asks, and
  // each answer verifies every record's signature.
  // Bounded in time as well: a backend whose change signal misses a write still answers fresh within the window.
  const DEVICE_ROWS_MEMO_MS = 2000;
  const deviceRowsMemo = new Map();   // pid → { at, promise }
  try {
    agentsRegistryRef?.onChanged?.(() => {
      deviceRowsMemo.clear();
      // the device map moved: an act that waited for a point this device could not place yet may go now
      Promise.resolve(resendSpineOutboxRef.current?.()).catch(() => {});
    });
  } catch { /* the time bound still holds */ }
  const deviceSiblingRowsOf = async (pid) => {
    const hit = deviceRowsMemo.get(pid);
    if (hit && Date.now() - hit.at < DEVICE_ROWS_MEMO_MS) return hit.promise;
    const promise = deviceSiblingRowsOfNow(pid);
    deviceRowsMemo.set(pid, { at: Date.now(), promise });
    promise.catch(() => deviceRowsMemo.delete(pid));
    return promise;
  };
  // THE DEVICES THE PERSON RETIRED ON A CIRCLE'S LANE (late-bound below, beside the ceremonies' tombstone write): read
  // once per run, null when no circle lists a retired address
  let laneRetiredCheck = async () => null;
  const deviceSiblingRowsOfNow = async (pid) => {
    const self = personas.get(pid);
    const kit = deviceKitOf(pid);
    if (!self?.chatId?.pubKey || !kit) return [];
    const ownId = self.enrolledDevice?.deviceId ?? null;
    let entry = null;
    try { entry = await agentsRegistryRef?.lookup?.(pid); } catch { entry = null; }
    const rows = [];
    let retiredCheck;   // read at the first live sibling, then once for the whole run
    for (const rec of Object.values(deviceDelegationsOf(entry ?? {}))) {
      if (!rec || rec.deviceId === ownId || typeof rec.pubKey !== 'string' || !rec.pubKey) continue;
      // a TOMBSTONED device is unpinned: its address is no key of ours to seal to any more (deny wins)
      if (rec.revoked === true) {
        try { if (sa.agent?.security?.getPeerKey?.(rec.pubKey) === rec.pubKey) sa.agent?.security?.unregisterPeer?.(rec.pubKey); } catch { /* not pinned */ }
        continue;
      }
      let bound = false;
      try { bound = await kit.verify({ author: rec.pubKey, ref: self.chatId.pubKey, payload: { delegation: rec } }); } catch { bound = false; }
      if (!bound) continue;
      // an old registry copy (a restore served one) can bring back a device the person retired: their own signed retire
      // on a circle's lane says otherwise, and wins
      if (retiredCheck === undefined) { try { retiredCheck = await laneRetiredCheck(pid); } catch { retiredCheck = null; } }
      let retiredOnALane = false;
      try { retiredOnALane = retiredCheck ? await retiredCheck(rec) : false; } catch { retiredOnALane = false; }
      if (retiredOnALane) continue;
      // A sibling's device address IS its delegation key, which the verified record names: it is pinned as its own key,
      // so the first send to it needs no HI round trip (a first-contact wait of seconds per direction otherwise). Fed only
      // from these verified, live, authority-bound rows; a tombstoned record never reaches this line.
      try { if (!sa.agent?.security?.getPeerKey?.(rec.pubKey)) sa.agent?.security?.registerPeer?.(rec.pubKey, rec.pubKey); } catch { /* the HI still works */ }
      rows.push({ address: rec.pubKey, deviceId: rec.deviceId });
    }
    return rows;
  };
  // THE DEVICE MAP TRAVELS BETWEEN THE PERSON'S OWN DEVICES. Without a pod mirror a device learns a sibling's record
  // only from that sibling (the enrol's roster seed); with three devices, two of them never meet. So a device that
  // learns a new record of a self hands it to that self's other devices, and hands the newcomer every record it holds —
  // device address to device address, sealed, never on a circle. Each receiver keeps a record only when its own
  // device-set verifier binds it (that self's authority, no tombstone).
  // Through the ONE sibling carry, on the self's own lane: the whole live map (a handful of records) to every device of
  // that self — the newcomer gets everything, the others what they lacked.
  const carryDeviceMap = async (pid) => {
    let entry = null;
    try { entry = await agentsRegistryRef?.lookup?.(pid); } catch { entry = null; }
    // live records, and the tombstones that carry the authority's signed revocation (a receiver verifies it)
    const records = Object.values(deviceDelegationsOf(entry ?? {})).filter((r) => r && (r.revoked !== true || r.revocation));
    if (!records.length) return;
    await siblingCarry.carry({ subtype: OWN_DEVICE_RECORDS_SUBTYPE, circleId: ownLaneOf(pid), profileId: pid, records });
  };
  // A DEVICE OF MINE JUST APPEARED (its record learned): it knows nobody yet — hand it everyone this device knows (the
  // bindings) and the own-devices rows (the contact book among them), at its device address. Late-bound: both syncs are
  // composed further down this scope.
  const welcomeNewDevice = async (rec) => {
    const address = rec?.pubKey;
    if (typeof address !== 'string' || !address || rec?.revoked === true) return;
    try { await knownPeersSync?.pushTo?.(address); } catch { /* its catch-up asks */ }
    try { await ownStoreSync?.pushTo?.(address); } catch { /* its catch-up asks */ }
  };
  /** The receiver (the shells register it under OWN_DEVICE_RECORDS_SUBTYPE): records of a self I hold, from one of that
   *  self's devices, each kept only if this device's own verifier binds it. */
  // The selves this device learned a sibling for from its enrol offer and has had no map from yet: until a live sibling's
  // map arrives, no other device may introduce itself (it might be one the map tombstones).
  const awaitingDeviceMap = new Set();
  /** The offering device's records, verified at the ceremony and carried in this device's own stash: each learned
   *  through its self's verifier (which keeps it, welcomes it and carries this device's map to it). */
  const learnOfferedDevices = async (records = []) => {
    let learned = 0;
    for (const rec of Array.isArray(records) ? records : []) {
      const pid = typeof rec?.profileId === 'string' ? rec.profileId : null;
      const self = pid ? personas.get(pid) : null;
      const kit = pid ? deviceKitOf(pid) : null;
      if (!self?.chatId?.pubKey || !kit || rec.revoked === true) continue;
      awaitingDeviceMap.add(pid);
      try { if (await kit.verify({ author: rec.pubKey, ref: self.chatId.pubKey, payload: { delegation: rec } })) learned += 1; }
      catch { /* not bound: not kept */ }
    }
    return { learned };
  };
  const ownDeviceRecordsHandler = async (fromAddr, payload) => {
    if (payload?.subtype !== OWN_DEVICE_RECORDS_SUBTYPE) return;
    const pid = typeof payload.profileId === 'string' ? payload.profileId : null;
    const self = pid ? personas.get(pid) : null;
    const kit = pid ? deviceKitOf(pid) : null;
    if (!self?.chatId?.pubKey || !kit) return;
    const records = Array.isArray(payload.records) ? payload.records.slice(0, 64) : [];
    if (!(await deviceSiblingRowsOf(pid)).some((d) => d.address === fromAddr)) {
      // A DEVICE INTRODUCING ITSELF (a new device, at its first boot, to the one its offer was shown on): only its OWN
      // record, signed by the self's authority, and only through the verifier's deny-wins (a device tombstoned here is
      // refused). A device still waiting for its first map takes no introduction — it cannot know yet who was revoked.
      if (awaitingDeviceMap.has(pid)) return;
      const own = records.find((r) => r && r.pubKey === fromAddr && r.revoked !== true);
      if (!own) return;
      const { revoked: _r, revocation: _v, ...claim } = own;   // eslint-disable-line no-unused-vars
      try { await kit.verify({ author: claim.pubKey, ref: self.chatId.pubKey, payload: { delegation: claim } }); } catch { /* not bound */ }
      return;   // its record learned → the learn step answers it with this device's whole map (tombstones included)
    }
    awaitingDeviceMap.delete(pid);   // a map from a live sibling: what was revoked is known here now
    const authority = self.authorityPubKeyB64 ?? self.enrolledDevice?.record?.by ?? null;
    for (const rec of records) {
      if (!rec || typeof rec.pubKey !== 'string' || typeof rec.deviceId !== 'string') continue;
      if (rec.revoked === true) {
        // A TOMBSTONE WINS, WHATEVER ARRIVED FIRST — kept only with the authority's signed revocation of that device
        const rv = rec.revocation;
        if (!authority || !rv || rv.deviceId !== rec.deviceId || rv.profileId !== pid || !verifyDeviceRevocation(rv, authority)) continue;
        try {
          const cur = await agentsRegistryRef?.lookup?.(pid);
          if (!cur) continue;
          const held = deviceDelegationOf(cur, rec.deviceId);
          if (held?.revoked === true && held.revocation) continue;
          await agentsRegistryRef.register({ ...cur, properties: registrySetDeviceDelegation(cur.properties ?? {}, rec.deviceId, held ? { revoked: true, revocation: rv } : rec) });
        } catch { /* the next carry brings it again */ }
        continue;
      }
      // a live record: learned only if absent and not tombstoned here (the verifier's deny-wins); a `revoked` flag without
      // a signed revocation never travels this way
      const { revoked: _r, revocation: _v, ...claim } = rec;   // eslint-disable-line no-unused-vars
      try { await kit.verify({ author: claim.pubKey, ref: self.chatId.pubKey, payload: { delegation: claim } }); } catch { /* not bound: not kept */ }
    }
  };
  const ownDeviceSiblingRows = async () => (personas.has('default') ? deviceSiblingRowsOf('default') : []);
  const ownDeviceSiblings = async () => (await ownDeviceSiblingRows()).map((d) => d.address);
  /** This device's device address under a self (its delegation key there), or null. */
  const deviceAddressOf = (pid) => {
    const self = personas.get(pid);
    if (!self?.enrolledDevice || !self.deviceDerivationSeed) return null;
    try { return deviceDelegationPubKey(self.deviceDerivationSeed); } catch { return null; }
  };
  /** Each persona this device runs, on a socket of its own at every relay point of the circles it holds here. Best-effort
   *  per socket (one relay down must not cost the others); the boot does not wait for the sockets to open. */
  const reopenPersonaSockets = async ({ only = null } = {}) => {
    const wanted = new Map();   // `${url}@${personaKey}` → { url, identity }
    for (const [cid, pid] of circlePersonas) {
      if (only && cid !== only) continue;
      const rt = personas.get(pid);
      if (!rt?.chatId?.pubKey) continue;
      let points = [];
      try { points = opts.circlePointsFor?.(cid) ?? []; } catch { points = []; }
      for (const url of points) {
        if (isRelayUrl(url)) wanted.set(`${url}@${rt.chatId.pubKey}`, { url, identity: rt.chatId });
      }
    }
    for (const { url, identity } of wanted.values()) {
      try { await sa.relays.add(url, { identity }); }
      catch (err) { console.warn(`[persona] could not reopen its socket on ${url}: ${err?.message ?? err}`); }
    }
  };
  /** Every self's device address on this device: registered as an identity of ours and on that self's own relay
   *  sockets (never another self's: a socket holding two selves' addresses would link them at the relay). */
  const registerDeviceAddresses = async () => {
    for (const [pid, self] of personas) {
      const address = deviceAddressOf(pid);
      if (!address || !self?.chatId?.pubKey) continue;
      try {
        const identity = await AgentIdentity.fromSeed(self.deviceDerivationSeed, new VaultMemory());
        if (identity.pubKey !== address) continue;
        sa.registerSelfIdentity?.(address, identity, { owner: self.chatId.pubKey });
      } catch { continue; }
      const sign = (message) => signWithPersonKey(self.deviceDerivationSeed, new TextEncoder().encode(message));
      let sockets = [];
      try { sockets = pid === 'default' ? ownRelaySockets(sa.relays?.list?.() ?? []) : (sa.relays?.list?.({ identity: self.chatId.pubKey }) ?? []); } catch { sockets = []; }
      for (const rl of sockets) {
        try { await rl.port?.addAddress?.(address, { sign, primary: false }); } catch (err) { console.warn(`[device-address] a relay did not take ${pid}'s device address: ${err?.message ?? err}`); }
      }
    }
  };
  // EVERY ADDRESS THIS PERSON'S DEVICES SPEAK AS — the person-key address (shared by all my devices), the static
  // profile key, this device's per-circle addresses, my siblings' per-circle addresses. What a roster reads to
  // keep me out of my own Contacten: each of these reaches the peer graph as "someone greeted/reached", and none
  // resolves to a roster member (2026-09-19: the maker's own person address was a nameless row on their laptop).
  const ownAddresses = async () => {
    const out = new Set([personAddress(), chatId.pubKey].filter(Boolean));
    // ...and every persona's: its chat key and its person address are this person's own too
    for (const [pid, rt] of personas) {
      if (pid === 'default') continue;
      for (const a of [rt?.chatId?.pubKey, rt?.personIdentity?.pubKey]) if (a) out.add(a);
    }
    let rows = [];
    try { rows = await rosterSiblingRowsOfDefault(); } catch { rows = []; }
    for (const d of rows) { if (d?.address) out.add(d.address); if (d?.circleId) { const mine = circleAddressFor(d.circleId); if (mine) out.add(mine); } }
    // …and every device address of the person's: this device's under each self, and its siblings'
    for (const pid of personas.keys()) {
      const mine = deviceAddressOf(pid);
      if (mine) out.add(mine);
      try { for (const d of await deviceSiblingRowsOf(pid)) out.add(d.address); } catch { /* the rest still serve */ }
    }
    try {
      for (const c of ((await callSkill('pinboard', 'listMyCircles', {}))?.circles ?? [])) {
        const id = typeof c === 'string' ? c : (c?.groupId ?? c?.id);
        const mine = id ? circleAddressFor(id) : null;
        if (mine) out.add(mine);
      }
    } catch { /* the person and sibling addresses alone still serve */ }
    return [...out];
  };
  // A DEVICE SPEAKS TO ITS SIBLING IN THE CIRCLE THEY SHARE — as this device's own address there, to
  // the sibling's. Never as the profile key: every device of the person holds it, a revoked one too,
  // and on a relay the profile address is whichever device registered it last, so a greeting answered
  // to it can land on the wrong device while the send waits out its timeout and is held (both found by
  // the revoke walk, 2026-09-14). The circle comes from the sibling table; a caller that knows it
  // already — a seed reply to a device not yet on any roster — names it in the payload.
  const sendToSibling = async (to, payload, o = {}, asSelf = null) => {
    // an OWN lane names no circle; its self is the lane's. A lane that IS one self's (a persona's person-key hand-over)
    // names that self (`asSelf`); a circle's carry is the circle's self's.
    const ownSelf = asSelf ?? (typeof payload?.circleId === 'string' ? selfOfOwnLane(payload.circleId) : null);
    const cidOfPayload = typeof payload?.circleId === 'string' && !ownSelf ? payload.circleId : null;
    const self = ownSelf ?? (cidOfPayload ? (circlePersonas.get(cidOfPayload) ?? 'default') : 'default');
    // A SIBLING AT ITS DEVICE ADDRESS (the registry's device map): sent as this device's own device address under the
    // same self — no circle in between, so nothing of it rides a circle address.
    let atDevice = false;
    try { atDevice = (await deviceSiblingRowsOf(self)).some((d) => d.address === to); } catch { atDevice = false; }
    if (atDevice) {
      const from = deviceAddressOf(self);
      if (!from) throw new Error(`no device address of mine under ${self}`);
      // the relay refuses a frame from an address its socket has not registered (it tells only its log): registered
      // before the send, whatever the boot order — as the person address is
      await registerDeviceAddresses().catch(() => {});
      const { circleId: _c, ...rest } = o;   // eslint-disable-line no-unused-vars
      return wireSend(to, payload, { ...rest, sendAs: from }, { kind: 'sibling', circleId: null, reason: 'device-map', allowedBy: 'own-device' });
    }
    // Nothing else: a device not in this self's device map is no sibling of it yet (the device-map carry, or the enrol
    // offer's introduction, makes it one). There is no circle path — every full device of the self presents the same
    // address in a circle, so "as my address there, to its address there" would be a send to myself.
    throw new Error(`not a device of mine: ${String(to).slice(0, 12)}…`);
  };
  const grantsFan = makeGrantsFan({
    siblings: ownDeviceSiblings,
    sendToPeer: (to, payload, o) => sendToSibling(to, payload, o),
  });
  const surfaceGrants = createSurfaceGrants({
    identity: chatId,
    agentId: chatId.pubKey,
    // A read-grant change (grant with sections / re-grant / revoke — local or arrived from a
    // sibling device) reconciles the view lanes.
    onReadGrantChange: () => { viewLanesSync?.(); },
    rail: grantsRail,
    fan: grantsFan,
    // Carried on every statement so a sibling verifies the chain without the owner's registry.
    delegationRecord: enrolledDevice?.record ?? null,
  });
  // The fan's receive half, ready-made (the shells register it under GRANTS_BROADCAST): a landed
  // statement refolds the projection, so a sibling's revoke binds at THIS door live.
  const defaultGrantsPeerHandler = makeGrantsPeerHandler({
    rail: grantsRail,
    onChange: () => surfaceGrants.recompute(),
  });
  // The catch-up pair (shells register its handlers + kick requestFromSiblings on connect); a
  // landed batch refolds the projection, which is what makes an offline revoke bind before serving.
  const defaultGrantsCatchUp = makeGrantsCatchUp({
    rail: grantsRail,
    sendToPeer: (to, payload, o) => sendToSibling(to, payload, o),
    siblings: ownDeviceSiblings,
    selfPubKey: chatId.pubKey,
    onChange: () => surfaceGrants.recompute(),
  });
  // Kick the first fold; the door refuses until it lands (`isRevoked` fails closed), so a boot
  // cannot race it.
  const surfaceGrantsReady = surfaceGrants.hydrate().catch(() => false);
  // ONE GRANT ISSUER PER SELF. A grant names its issuer, so a grant a persona makes must be issued by that persona — a
  // grant for Werk issued by the general persona would let whoever holds it link Werk to the person's general self.
  // Each persona this device runs gets the same set the general persona has: its own issuer (its chat identity), its own
  // lane (its own-devices scope, signed by its device key, bound by its device set), its siblings' fan and catch-up.
  // Made on first use; the general persona's is the set above.
  const grantSets = new Map([['default', { grants: surfaceGrants, peerHandler: defaultGrantsPeerHandler, catchUp: defaultGrantsCatchUp, ready: surfaceGrantsReady }]]);
  const grantSetFor = (pid) => {
    const key = !pid || pid === 'default' ? 'default' : pid;
    if (grantSets.has(key)) return grantSets.get(key);
    const rt = personas.get(key);
    const kit = rt?.chatId ? deviceKitOf(key) : null;
    if (!rt?.chatId || !kit) return null;
    const scope = ownLaneOf(key);
    const rail = makeGrantsRail({ eventLog: grantsLog, signerFor: () => kit.signer, verifyBinding: kit.verify });
    const sendAsSelf = (to, payload, o) => sendToSibling(to, payload, o, key);
    const siblings = () => personaSiblings(key);
    const grants = createSurfaceGrants({
      identity: rt.chatId, agentId: rt.chatId.pubKey,
      onReadGrantChange: () => { viewLanesSync?.(); },
      rail, scope,
      fan: makeGrantsFan({ siblings, sendToPeer: sendAsSelf, scope }),
      delegationRecord: rt.enrolledDevice?.record ?? null,
    });
    // its tokens are checked at this agent's door, which wants their issuer `trusted` — as the general persona's are
    const trusted = opts.trustOwnGrants !== false
      ? Promise.resolve(sa.trust?.setTier?.(rt.chatId.pubKey, 'trusted')).catch((err) => { console.warn(`[realAgent] ${key}'s issuer tier not set: ${err?.message ?? err}`); })
      : Promise.resolve();
    const set = {
      grants,
      peerHandler: makeGrantsPeerHandler({ rail, scope, onChange: () => grants.recompute() }),
      catchUp: makeGrantsCatchUp({ rail, sendToPeer: sendAsSelf, siblings, selfPubKey: rt.chatId.pubKey, onChange: () => grants.recompute(), scope }),
      ready: Promise.all([trusted, grants.hydrate()]).then(() => true, () => false),
    };
    grantSets.set(key, set);
    return set;
  };
  /** The grant sets of every self this device runs (made as they are asked for). */
  const allGrantSets = () => [...new Set(['default', ...personas.keys()])].map((pid) => grantSetFor(pid)).filter(Boolean);
  /** The self a token was issued by (its issuer is that self's chat key), or null when no self here issued it. */
  const grantSetOfIssuer = (issuer) => {
    for (const pid of personas.keys()) {
      const rt = personas.get(pid);
      if (rt?.chatId?.pubKey && rt.chatId.pubKey === issuer) return grantSetFor(pid);
    }
    return null;
  };
  // What the shells register (by construction, through `circleLanes`): ONE receiver and ONE catch-up, routed to the
  // self whose lane a statement or a request names.
  const grantsPeerHandler = async (from, payload) => {
    const own = selfOfOwnLane(payload?.scope ?? OWN_DEVICES_SCOPE);
    const set = own === 'default' || (own && personas.has(own)) ? grantSetFor(own) : null;
    return set ? set.peerHandler(from, payload) : undefined;
  };
  const catchUpSetFor = (payload) => {
    const own = selfOfOwnLane(payload?.circleId ?? null);
    return own === 'default' || (own && personas.has(own)) ? grantSetFor(own) : null;
  };
  const grantsCatchUp = {
    subtypes: defaultGrantsCatchUp.subtypes,
    onRequest: async (from, payload) => catchUpSetFor(payload)?.catchUp.onRequest(from, payload),
    onBatch: async (from, payload) => catchUpSetFor(payload)?.catchUp.onBatch(from, payload),
    async requestFromSiblings() {
      let requested = 0;
      for (const set of allGrantSets()) { try { requested += (await set.catchUp.requestFromSiblings())?.requested ?? 0; } catch { /* the next self */ } }
      return { requested };
    },
  };
  // THE CONTACT-THREAD FAN: the same sibling set, carrying conversation. `contactTurnFan` is what a
  // shell hands to `createContactThreadChannel`, so every turn in either direction is offered to the
  // person's other devices at the one place all of them pass. `contactTurnHandler(applyTurn)` is the
  // receive half: the shell says what to do with a landed turn, this side says who may send one.
  // …PER SELF: a turn with a contact filed under a persona goes to THAT persona's devices only, as it — never the general
  // persona's (an incoming turn from a persona's contact reached them before); the general persona's as it always did.
  const turnFans = new Map();   // personaId (or '' for the general persona) → its fan
  const turnFanFor = (pid) => {
    const key = pid ?? '';
    if (!turnFans.has(key)) {
      turnFans.set(key, makeContactTurnFan({
        siblings: pid ? () => personaSiblings(pid) : ownDeviceSiblings,
        sendToPeer: (to, payload, o) => sendToSibling(to, payload, o, pid ?? null),
      }));
    }
    return turnFans.get(key);
  };
  const contactRowFor = async (contactId) => (await rawContacts()).find((c) => c?.webid === contactId || c?.id === contactId) ?? null;
  const contactTurnFan = async (turn) => {
    const pid = selfOfContactRow(await contactRowFor(turn?.contactId));
    // a persona this device does not run has no devices of it to tell from here
    if (pid && !personas.has(pid)) return { attempted: 0, outcomes: [] };
    return turnFanFor(pid)(turn);
  };
  // THE ONE SIBLING CARRY (L100): my other devices as a standing peer of every circle lane. The emitters hand it every
  // statement this device WRITES (together with the member fan, never instead of it); the lane table hands it every
  // statement that LANDS here from a member. Same sibling set, same send, as the two fans above.
  const personaSiblings = async (pid) => (await deviceSiblingRowsOf(pid)).map((d) => d.address);
  /** The siblings a payload is carried to: its circle's self's devices (a persona's own), else the default's set — an own
   *  lane's to that lane's self's devices. */
  const siblingsFor = async (payload) => {
    const cid = typeof payload?.circleId === 'string' ? payload.circleId : null;
    const own = cid ? selfOfOwnLane(cid) : null;
    if (own) return own === 'default' ? ownDeviceSiblings() : personaSiblings(own);
    const pid = cid ? circlePersonas.get(cid) : null;
    return pid ? personaSiblings(pid) : ownDeviceSiblings();
  };
  const siblingCarry = makeSiblingCarry({
    siblings: siblingsFor,
    sendToPeer: (to, payload, o) => sendToSibling(to, payload, o),
  });
  /** My own write reaches my other devices by the one carry TOGETHER with the member fan, never instead of it and never
   *  behind it: a fan to a member who cannot be reached yet (a brand-new one) once held a person's own other device a
   *  minute behind the statement its point had signed. Returns the fan's own promise. */
  const fanWithOwnCarry = (payload, fanning) => {
    siblingCarry.carry(payload).catch(() => {});
    return fanning;
  };
  // THE PERSON'S OWN STORE (the own-devices scope): ONE per node — what the shell hands in (sealed on its medium),
  // else in memory — read by the calendar's own appointments and a host's planned work. It rides the items lane
  // between the person's OWN devices only: signed by this device's delegation key, verified by the device-set
  // binding, sealed in flight to the person's seal-to-self key (the one every enrolled device derives — the at-rest
  // key is per device and would not open on a sibling). A device that cannot sign (not enrolled) keeps it local.
  // It holds only rows of the person (or the host itself); rows a host keeps FOR OTHERS belong in a scope that never
  // fans — a household bot has no siblings, so today its one store is harmless.
  let ownStoreNow = null;
  let ownStoreMade = null;
  let ownLaneWired = false;
  // ONE LANE PER SELF. The one store holds the person's own rows; each rides the lane of the self that wrote it (its
  // `createdBy` — a row nobody of a persona wrote is the default's), carried AS that self to that self's siblings only,
  // so nothing of one persona's own scope ever travels over another's addresses. Sealed in flight to the recovery seal
  // (every device of the person holds it, whichever personas it runs).
  const ownLaneOf = (selfId) => (!selfId || selfId === 'default' ? OWN_DEVICES_SCOPE : `${OWN_DEVICES_SCOPE}:${selfId}`);
  const selfOfOwnLane = (scope) => {
    if (scope === OWN_DEVICES_SCOPE) return 'default';
    const prefix = `${OWN_DEVICES_SCOPE}:`;
    return typeof scope === 'string' && scope.startsWith(prefix) && /^p-[0-9a-f]{12}$/.test(scope.slice(prefix.length)) ? scope.slice(prefix.length) : null;
  };
  const isOwnLane = (scope) => selfOfOwnLane(scope) !== null;
  const selfOfOwnItem = (item) => {
    const by = item?.createdBy ?? null;
    for (const [pid, rt] of personas) if (pid !== 'default' && by && rt?.chatId?.pubKey === by) return pid;
    return 'default';
  };
  /**
   * The selves an own READ is for: the set the CALL names (`ctx.selves`: Today's blocks, a local call, read every ticked
   * self), kept to the selves this device holds, else the one self the call is made as. Never a set in the ARGS: args
   * come from a model's pick, a typed line or a door, and are not followed; a door's call is its person's only. Own rows
   * of any other self are not there for it.
   */
  const ownSelvesOf = (ctx) => {
    const local = !(typeof ctx?.caller === 'string' && ctx.caller);
    const named = local && Array.isArray(ctx?.selves) ? ctx.selves.filter((id) => typeof id === 'string' && personas.has(id)) : [];
    return new Set(named.length ? named : [selfOfOwnItem({ createdBy: actorOf(ctx) })]);
  };
  /** The own lanes this device rides: its default's and each persona's it runs. */
  const ownLanes = () => [...personas.keys()].map(ownLaneOf);
  // every persona running at boot has its grant set from the start: its lane folded and its issuer trusted before a
  // token arrives (after `ownLaneOf`, which the set's lane is named by)
  for (const pid of personas.keys()) if (pid !== 'default') grantSetFor(pid);
  const ownSeal = recoverySealStrategy();
  function wireOwnLane() {
    if (ownLaneWired || !ownStoreNow || !itemsEmit) return;
    ownLaneWired = true;
    const valves = new Map();
    const valveFor = (lane) => valves.get(lane) ?? valves.set(lane, routeItemsMirror({ circleId: lane, emitter: itemsEmit })).get(lane);
    // …and the composition hears what this node wrote there, as it hears a circle's writes (`opts.onCircleWrite`)
    const wrote = (item, removedId) => { circleChanged(OWN_DEVICES_SCOPE, 'own'); try { opts.onCircleWrite?.(OWN_DEVICES_SCOPE, item ?? null, removedId); } catch { /* a listener never breaks a write */ } };
    wireStoreMirror(ownStoreNow, {
      publishItem:        (item)         => { const r = valveFor(ownLaneOf(selfOfOwnItem(item))).publishItem(item); wrote(item); return r; },
      // a removal whose item is not known here (no `createdBy` to read) rides the default's lane, as an item no persona wrote
      publishItemRemoved: (rid, removed) => { const r = valveFor(ownLaneOf(selfOfOwnItem(removed))).publishItemRemoved(rid, removed); wrote(null, rid); return r; },
    });
    // what landed for it before it was open (parked on the log) is applied now
    for (const lane of ownLanes()) Promise.resolve(itemsRail?.rebuildHead?.(lane)).catch(() => {});
  }
  const getOwnStore = () => (ownStoreMade ??= (async () => {
    ownStoreNow = await (typeof opts.ownStore === 'function' ? opts.ownStore() : createOwnDevicesStore());
    wireOwnLane();
    return ownStoreNow;
  })());
  // THE PERSON KEY between my devices: the rotation ceremony hands the new version to the survivors over the
  // same sibling set and send; a landed one is stored monotonically and takes effect at once.
  // WHICH DEVICE OTHERS' DIRECT MESSAGES LAND ON (sync-policy §12): the choice, kept sealed and carried to the
  // siblings; when "is it me" flips, every relay socket re-registers the profile and person addresses with the flag.
  const primaryDevice = createPrimaryDeviceChoice({
    vault: chatVault,
    myDeviceId: enrolledDevice?.deviceId ?? custody.deviceId ?? null,
    siblings: ownDeviceSiblings,
    sendToPeer: (to, payload, o) => sendToSibling(to, payload, o),
    onChanged: (mine) => {
      Promise.resolve(secureAgentRef.current?.relays?.setPrimaryDevice?.(mine)).catch(() => {});
      registerPersonAddressOnRelays().catch(() => {});
      console.info(`[primary-device] this device is ${mine ? 'now' : 'no longer'} the primary contact address`);
    },
  });
  // THE POINT: the device the primary-device claim names — the one that signs this person's spine statements. No claim
  // yet → every device is its own point (a lone device; the existing device claims when a second one arrives).
  const SPINE_ACT_SUBTYPE = 'own-spine-act';
  // THE OWN-SPINE OUTBOX: at least once until signed. Every act this device hands the point is kept (under an act id of
  // its own — never in any signed statement) until the point ACKS it, and re-sent on reconnect and when the point moves;
  // the point dedupes by act id, so a re-send after a lost ack never signs twice.
  const SPINE_ACK_SUBTYPE = 'own-spine-ack';
  const SPINE_OUTBOX_KEY = 'spine-outbox';
  // ONE window for both sides, biased to DELIVERY: a phone point can be off overnight or for a trip. The point remembers an
  // act id this long (in its vault, so a restart does not forget), and the forwarder re-sends this long, measured from its
  // own clock. A double sign after a forgotten id is the cheaper failure: the acts settle the same applied twice, on one key
  // and one head, so no fork. Past the window the act is dropped and the person is told it was not sent; past a day of
  // waiting the screen already says it waits.
  const SPINE_ACT_WINDOW_MS = 7 * 24 * 3600_000;
  const SPINE_ACT_OVERDUE_MS = 24 * 3600_000;
  const SPINE_UNSENT_KEY = 'spine-outbox-unsent';
  const SPINE_SEEN_KEY = 'spine-seen';
  const SPINE_GATE_KEY = 'spine-gate';
  const spineUnsent = new Map();   // actId → { lane, circleId, at, droppedAt }
  // A NEW POINT CATCHES UP FIRST. A device the point MOVED to may not yet hold the last statement the previous point
  // signed — on the same key — and a statement off that stale head would fork the person's chain. So each circle is
  // CLOSED for spine signing until a membership batch has landed from any source (own devices are asked first); the
  // acts meanwhile wait, as acts already do. A time-out opens a circle only when nobody exists to fork against: no other
  // member and no other live device of this self.
  const SPINE_CATCHUP_RELEASE_MS = 15_000;
  const spineMovedAt = new Map();    // persona id → when its point last moved HERE (absent: it never did — its circles are open)
  const spineCaughtUp = new Set();   // circles caught up since that move
  const spineClosed = new Map();     // circleId → the release timer, for a circle asked and not yet caught up
  const spineParked = new Map();     // actId → { fromAddr, payload } — a sibling's act that arrived while its circle was closed
  const spineCatchUpRef = { current: null };
  // per circle, and lazily: a circle this device did not list at the move closes on its first spine act
  const pidOf = (circleId) => (typeof circleId === 'string' ? (circlePersonas.get(circleId) ?? primaryId) : primaryId);
  const spineOpen = (circleId) => typeof circleId !== 'string' || !spineMovedAt.get(pidOf(circleId)) || spineCaughtUp.has(circleId);
  const spineOutbox = new Map();   // actId → { lane, act, at, ackedHash? }
  let spineOutboxLoaded = false;
  const loadSpineOutbox = async () => {
    if (spineOutboxLoaded) return;
    spineOutboxLoaded = true;
    try { const raw = await chatVault.get(SPINE_OUTBOX_KEY); for (const [k, v] of Object.entries(raw ? JSON.parse(raw) : {})) spineOutbox.set(k, v); } catch { /* an empty outbox */ }
    try { const raw = await chatVault.get(SPINE_UNSENT_KEY); for (const [k, v] of Object.entries(raw ? JSON.parse(raw) : {})) spineUnsent.set(k, v); } catch { /* none */ }
    // a restart mid-catch-up keeps the circles closed that were not caught up yet (their queued acts still wait)
    try {
      const g = JSON.parse((await chatVault.get(SPINE_GATE_KEY)) ?? 'null');
      if (g && g.movedAt && typeof g.movedAt === 'object') {
        for (const [pid, at] of Object.entries(g.movedAt)) if (Number.isFinite(at) && at > (spineMovedAt.get(pid) ?? 0)) spineMovedAt.set(pid, at);
        for (const c of Array.isArray(g.caughtUp) ? g.caughtUp : []) spineCaughtUp.add(c);
      }
    } catch { /* none */ }
  };
  const saveSpineGate = async () => {
    try { await chatVault.set(SPINE_GATE_KEY, JSON.stringify({ movedAt: Object.fromEntries(spineMovedAt), caughtUp: [...spineCaughtUp] })); } catch { /* kept in memory */ }
  };
  const saveSpineOutbox = async () => {
    try { await chatVault.set(SPINE_OUTBOX_KEY, JSON.stringify(Object.fromEntries(spineOutbox))); } catch { /* kept in memory */ }
    try { await chatVault.set(SPINE_UNSENT_KEY, JSON.stringify(Object.fromEntries(spineUnsent))); } catch { /* kept in memory */ }
  };
  /** Past the window an act is dropped from the outbox and kept, for one more window, as NOT SENT — what the screen says. */
  const expireSpineOutbox = (now) => {
    let changed = false;
    for (const [actId, e] of [...spineOutbox]) {
      if (now - (e.at ?? 0) <= SPINE_ACT_WINDOW_MS) continue;
      spineOutbox.delete(actId);
      changed = true;
      if (e.ackedHash) continue;   // signed by the point: it was sent, only never seen here — nothing to tell
      spineUnsent.set(actId, { lane: e.lane, circleId: e.act?.circleId ?? null, at: e.at ?? 0, droppedAt: now });
    }
    for (const [actId, u] of [...spineUnsent]) if (now - (u.droppedAt ?? 0) > SPINE_ACT_WINDOW_MS) { spineUnsent.delete(actId); changed = true; }
    return changed;
  };
  // A CLAIM NAMES THE POINT: from then on this device never signs a spine act itself, even when it cannot place the
  // point yet (a claim learned before the device map) — the act waits in the outbox and goes once the point is placeable.
  const sendSpineAct = async (lane, act) => {
    await loadSpineOutbox();
    const actId = `act-${Date.now().toString(36)}-${b64encode(globalThis.crypto.getRandomValues(new Uint8Array(9)))}`;
    spineOutbox.set(actId, { lane, act, at: Date.now() });
    await saveSpineOutbox();
    const to = await pointDeviceAddress(act?.circleId);
    if (!to) return { forwarded: true, held: true, actId };   // the map or the claim's move sends it
    try {
      const sent = await sendToSibling(to, { subtype: SPINE_ACT_SUBTYPE, lane, act, actId }, { guarantee: 'hold-forward' }, pidOf(act?.circleId));
      return { forwarded: true, held: sent?.held === true, actId };
    } catch { return { forwarded: true, held: true, actId }; }   // kept: the next reconnect sends it
  };
  /** The point's OWN act while its circle is closed: kept in the outbox (as `local`) and signed when the circle opens. */
  const queueOwnSpineAct = async (lane, act) => {
    await loadSpineOutbox();
    const actId = `own-${Date.now().toString(36)}-${b64encode(globalThis.crypto.getRandomValues(new Uint8Array(9)))}`;
    spineOutbox.set(actId, { lane, act, at: Date.now(), local: true });
    await saveSpineOutbox();
    askSpineCatchUpRef.current?.(act?.circleId);
    return { forwarded: true, held: true, waitingCatchUp: true, actId };
  };
  /** An act's statement hash is on this device's own membership rail (it arrived by the carry or the fan). */
  const ownRailHolds = (hash, circleId) => {
    try { return !!hash && typeof circleId === 'string' && (membershipRail?.storedStatements?.(circleId) ?? []).some((x) => x?.body?.hash === hash); } catch { return false; }
  };
  const resendSpineOutbox = async ({ now = Date.now() } = {}) => {
    await loadSpineOutbox();
    if (expireSpineOutbox(now)) await saveSpineOutbox();
    if (!spineOutbox.size) return { resent: 0 };
    let resent = 0;
    // per act, to the point of ITS circle's persona: where this device is that point, its own act waits for the circle to
    // catch up (from before a restart, too)
    for (const [actId, e] of [...spineOutbox]) {
      const c = e.act?.circleId;
      if (e.ackedHash) { if (ownRailHolds(e.ackedHash, c)) spineOutbox.delete(actId); continue; }   // signed: waits only to be seen
      if (isPointDevice(c)) { askSpineCatchUpRef.current?.(c); continue; }
      const to = await pointDeviceAddress(c);
      if (!to) continue;
      try { await sendToSibling(to, { subtype: SPINE_ACT_SUBTYPE, lane: e.lane, act: e.act, actId }, { guarantee: 'hold-forward' }, pidOf(c)); resent += 1; } catch { /* next time */ }
    }
    await saveSpineOutbox();
    return { resent };
  };
  resendSpineOutboxRef.current = () => resendSpineOutbox();
  /** What this device handed the point and has not yet seen signed on its own rail, and what it gave up on — for the
   *  screen's pending line. */
  const spineOutboxWaiting = async ({ now = Date.now() } = {}) => {
    await loadSpineOutbox();
    if (expireSpineOutbox(now)) await saveSpineOutbox();
    const waiting = [...spineOutbox].filter(([, e]) => !(e.ackedHash && ownRailHolds(e.ackedHash, e.act?.circleId))).map(([actId, e]) => ({
      actId, lane: e.lane, circleId: e.act?.circleId ?? null, at: e.at ?? 0, acked: !!e.ackedHash,
      overDay: now - (e.at ?? 0) > SPINE_ACT_OVERDUE_MS,
    }));
    const unsent = [...spineUnsent].map(([actId, u]) => ({ actId, ...u }));
    return { waiting, unsent };
  };
  const spineAckHandler = async (fromAddr, payload) => {
    if (payload?.subtype !== SPINE_ACK_SUBTYPE || typeof payload.actId !== 'string') return;
    await loadSpineOutbox();
    const e = spineOutbox.get(payload.actId);
    if (!e) return;
    // only a device of the act's own persona answers for it
    if (!(await deviceSiblingRowsOf(pidOf(e.act?.circleId))).some((d) => d.address === fromAddr)) return;
    if (typeof payload.hash === 'string' && payload.hash && !ownRailHolds(payload.hash, e.act?.circleId)) spineOutbox.set(payload.actId, { ...e, ackedHash: payload.hash });
    else spineOutbox.delete(payload.actId);
    await saveSpineOutbox();
  };
  // the point's seen-set: an act id signed inside the window is acked again, never signed again — kept in the vault
  const seenSpineActs = new Map();   // actId → { at, hash }
  let seenSpineLoaded = false;
  const loadSeenSpineActs = async () => {
    if (seenSpineLoaded) return;
    seenSpineLoaded = true;
    try { const raw = await chatVault.get(SPINE_SEEN_KEY); for (const [k, v] of Object.entries(raw ? JSON.parse(raw) : {})) seenSpineActs.set(k, v); } catch { /* none */ }
  };
  const saveSeenSpineActs = async () => { try { await chatVault.set(SPINE_SEEN_KEY, JSON.stringify(Object.fromEntries(seenSpineActs))); } catch { /* kept in memory */ } };
  const ackSpineAct = async (to, actId, hash = null, pid = primaryId) => {
    if (typeof actId !== 'string') return;
    try { await sendToSibling(to, { subtype: SPINE_ACK_SUBTYPE, actId, ...(hash ? { hash } : {}) }, { guarantee: 'hold-forward' }, pid); } catch { /* the forwarder re-sends; the seen-set acks again */ }
  };
  /** THE POINT IS PER PERSONA: the device that signs a circle's spine statements is the point of the persona the circle
   *  belongs to — a record on that persona's own lane, naming one of that persona's devices. */
  const deviceIdIn = (pid) => personas.get(pid)?.enrolledDevice?.deviceId ?? (pid === primaryId ? (enrolledDevice?.deviceId ?? custody.deviceId ?? null) : null);
  const isPointDevice = (circleId) => { const pid = pidOf(circleId); const c = pointOfRef.current?.(pid)?.current?.(); return !c || c.deviceId === deviceIdIn(pid); };
  const signsHere = (circleId) => isPointDevice(circleId);
  const pointDeviceAddress = async (circleId) => {
    const pid = pidOf(circleId);
    const c = pointOfRef.current?.(pid)?.current?.();
    if (!c) return null;
    try { return (await deviceSiblingRowsOf(pid)).find((d) => d.deviceId === c.deviceId)?.address ?? null; } catch { return null; }
  };
  /** The point signs a sibling's spine act: from a live device of this person only, a declared membership kind only, as
   *  the circle's own self, on this device's own head. */
  /** A WRITE INTO ANOTHER CIRCLE than the one a door asked (an appointment's copy into a pair circle, a share's copy
   *  into its source circle) asks that circle as its receivers will: its kept settings changes on this device, its
   *  settings through the shell's reader (`writeIntoRefusal`). Null = the write may go, else the door's refusal. */
  const mayWriteInto = async (circleId, { type, act = 'add' } = {}) => {
    const kept = keptPolicyChangesOf(opts.deviceLog, circleId);
    if (kept === undefined) requestKeptPolicyChanges(opts.deviceLog, circleId);
    return writeIntoRefusal({ circleId, type, act, manifests: allManifests(), inputs: opts.circleCapabilityInputs ?? null, kept });
  };
  const spineActHandler = async (fromAddr, payload) => {
    if (payload?.subtype !== SPINE_ACT_SUBTYPE) return;
    const actId = typeof payload.actId === 'string' ? payload.actId : null;
    // the act's circle names its persona: this device answers only as THAT persona's point, to that persona's devices
    const actCircle = payload.act?.circleId;
    const actPid = pidOf(actCircle);
    const fromOwnDevice = async () => (await deviceSiblingRowsOf(actPid)).some((d) => d.address === fromAddr);
    if (actId) {
      const now = Date.now();
      await loadSeenSpineActs();
      for (const [k, v] of seenSpineActs) if (now - v.at > SPINE_ACT_WINDOW_MS) seenSpineActs.delete(k);
      const seen = seenSpineActs.get(actId);
      if (seen) { if (isPointDevice(actCircle)) await ackSpineAct(fromAddr, actId, seen.hash, actPid); return; }   // signed already: ack again
    }
    // this point has not caught up in that circle yet: the act waits, unacked (the forwarder keeps it), and is signed on open
    if (isPointDevice(actCircle) && !spineOpen(actCircle)) {
      spineParked.set(actId ?? `parked-${spineParked.size}-${Date.now()}`, { fromAddr, payload });
      askSpineCatchUpRef.current?.(payload.act?.circleId);
      return;
    }
    const done = async (hash = null) => {
      if (!actId) return;
      seenSpineActs.set(actId, { at: Date.now(), hash });
      await saveSeenSpineActs();
      await ackSpineAct(fromAddr, actId, hash, actPid);
    };
    if (payload.lane === 'governance') {
      if (!isPointDevice(actCircle) || !(await fromOwnDevice())) return;
      try { await governanceActOnPoint(payload.act ?? {}); await done(); } catch { /* the act said 'forwarded'; the fold shows what is */ }
      return;
    }
    if (payload.lane === 'key') {
      if (!isPointDevice(actCircle) || !(await fromOwnDevice())) return;
      try { await keyActOnPoint(payload.act ?? {}); await done(); } catch { /* the act said 'forwarded'; the roster shows what is */ }
      return;
    }
    if (payload.lane !== 'membership') return;
    if (!isPointDevice(actCircle) || typeof localMembershipEmitRef.current !== 'function') return;
    if (!(await fromOwnDevice())) return;
    const act = payload.act ?? {};
    if (typeof act.circleId !== 'string' || !MEMBERSHIP_RAIL_KINDS.includes(act.kind)) return;
    // IDENTITY COMES FROM THE POINT: an act naming any other self (actor, by, voter, authorRef) is refused whole — a
    // device of the person may ask the point to act AS the person, never as anyone else
    const me = circleSelfRef(act.circleId);
    const named = [act.actor, act.payload?.by, act.payload?.voter, act.payload?.authorRef].filter((x) => x !== undefined && x !== null);
    if (named.some((x) => x !== me)) return;
    // A FOUNDING HANDED BY ONE OF THE PERSON'S OWN DEVICES (checked above), for a circle this device's own lane holds
    // nothing of: the restore's hold lets it through, also when the sibling's carry already put the circle on the registry
    if (isHandedFounding(act, membershipRail?.storedStatements?.(act.circleId))) restoreHold.foundedBySibling(act.circleId);
    // as the circle's own SELF — never an actor the forwarding device named
    try {
      const res = await localMembershipEmitRef.current({ kind: act.kind, circleId: act.circleId, subject: act.subject, payload: act.payload, actor: circleSelfRef(act.circleId) });
      // NOTHING SIGNED (the restore's hold kept it): no ack, so the sibling keeps the act in its outbox and its screen says
      // it waits; this point tries it again when the hold answers
      if (!res) { spineHeldByRestore.set(actId ?? `held-${spineHeldByRestore.size}-${Date.now()}`, { fromAddr, payload }); return; }
      await done(res?.body?.hash ?? res?.statement?.body?.hash ?? null);   // the emit returns the signed statement itself
    } catch { /* the sibling's act is retried by nothing: it said 'forwarded' — the next act shows the roster as it is */ }
  };
  // a sibling's act the restore's hold kept unsigned on this point: tried again whenever the hold answers or lifts
  const spineHeldByRestore = new Map();   // actId → { fromAddr, payload }
  restoreHold.onAnswer(async () => {
    for (const [actId, p] of [...spineHeldByRestore]) {
      spineHeldByRestore.delete(actId);
      await spineActHandler(p.fromAddr, p.payload).catch(() => {});
    }
  });
  const localMembershipEmitRef = { current: null };
  // THE KEY LANE FROM THE POINT TOO: a circle's group key is produced, wrapped and its key event signed only on the point.
  // Another device of the person hands the point the ACT — add or remove a member — and never key material: the point
  // generates and wraps from its own state, and takes a recipient's sealing key from ITS OWN roster.
  const forwardKeyAct = async (act) => sendSpineAct('key', act);
  const pointGatedControlAgent = (ctl) => {
    if (!ctl || typeof ctl !== 'object') return ctl;
    return new Proxy(ctl, {
      get(target, prop) {
        if (prop === 'addMember') {
          return async (a = {}) => (signsHere(a.groupId)
            ? (spineOpen(a.groupId) ? target.addMember(a) : queueOwnSpineAct('key', { op: 'add', circleId: a.groupId, webId: a.webId, role: a.role ?? null }))
            : forwardKeyAct({ op: 'add', circleId: a.groupId, webId: a.webId, role: a.role ?? null }));
        }
        if (prop === 'removeMember') {
          return async (a = {}) => (signsHere(a.groupId)
            ? (spineOpen(a.groupId) ? target.removeMember(a) : queueOwnSpineAct('key', { op: 'remove', circleId: a.groupId, webId: a.webId, policy: a.policy ?? null, force: a.force === true }))
            : forwardKeyAct({ op: 'remove', circleId: a.groupId, webId: a.webId, policy: a.policy ?? null, force: a.force === true }));
        }
        const v = target[prop];
        return typeof v === 'function' ? v.bind(target) : v;
      },
    });
  };
  /** The gate the shells hand their governance binding: not the point → the act goes to the point. */
  const spineGate = {
    // the point signs here only once it has caught up in that circle; until then its act waits like a sibling's
    isPoint: (circleId) => signsHere(circleId) && spineOpen(circleId),
    forward: async (act) => {
      if (signsHere(act?.circleId)) return queueOwnSpineAct('governance', act);
      return sendSpineAct('governance', act);
    },
  };
  /** The point's own governance binding (no gate: it IS the point) — what it runs a sibling's governance act through. */
  let pointGovernance = null;
  const governanceActOnPoint = async (act) => {
    const circleId = typeof act?.circleId === 'string' ? act.circleId : null;
    const event = act?.event;
    if (!circleId || !event || typeof event !== 'object' || (act.channel !== 'governance' && act.channel !== 'report')) return;
    // identity from the point: an event naming any other self is refused whole
    const me = circleSelfRef(circleId);
    if ([event.by, event.voter, event.actor].some((x) => x !== undefined && x !== null && x !== me)) return;
    if (!pointGovernance) {
      pointGovernance = bindCircleGovernance({
        eventLog: opts.deviceLog ?? new EventLog({ initial: [], muted: [] }),
        // no policy here, on purpose: the point only APPENDS a forwarded event (governance or report); appending reads
        // no policy (the rail signs it; a report's readers come from the roster's admins). The policy is read where the
        // act is DECIDED — the governance model on the device the person acted on — before it is handed over.
        callSkill: (...a) => callSkill(...a), getPolicy: async () => ({}), myRef: circleSelfRef,
        genId: () => `gov-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        broadcast: makeGovernanceBroadcast((...a) => callSkill(...a)), circleIdentityFor,
        mayChain,   // the restore's hold (restoreHold.js): a forwarded vote is chained only from the real head
      });
    }
    if (act.channel === 'governance') await pointGovernance.appendGovernanceEvent(circleId, event);
    else await pointGovernance.appendReportEvent(circleId, event);
  };
  /** Rotate a circle's group key past the given sealing keys, as its admin, from THIS device's own producer state: the
   *  next version goes to the survivors (this device included), never to a retired key. Null when there is nothing to
   *  do (not an admin, no keys yet, or another admin already rotated past them). */
  const rotateCircleExcluding = async (circleId, gone) => {
    const roster = await callSkill('pinboard', 'listGroupMembers', { groupId: circleId });
    const me = (Array.isArray(roster?.members) ? roster.members : []).find((m) => (m.webid ?? m.addr ?? m.ref) === chatId.pubKey);
    if (me?.role !== 'admin' || typeof keyEmitRef.current !== 'function') return null;
    const events = await keyEventsFromRail(keyRail, circleId);
    const fold = foldKeyEvents(events, { groupId: circleId });
    if (!fold?.recipients?.length) return null;
    // ALREADY DONE? Another admin may have rotated this circle between our read and now — minting a second version off
    // the same parent would only create the honest concurrency the fold has to resolve afterwards.
    if (!fold.recipients.some((r) => gone.has(r))) return null;
    const mine = sealingPublicKeyFromNetworkKey(circleAddressFor(circleId));
    const recipients = fold.recipients.filter((r) => !gone.has(r));
    if (!gone.has(mine) && !recipients.includes(mine)) recipients.push(mine);
    const { event, groupKey } = rotateKeyEvent({ groupId: circleId, priorEvents: events, recipients });
    const statement = await keyEmitRef.current(circleId, event);
    if (!statement) return null;
    // the new version is kept beside the old ones; a chain that will not read is not written over, said in the log (L1115)
    try { await absorbHistoryKeys(circleId, [{ version: event.version, groupKey }]); }
    catch (err) { console.warn(`[keys] ${String(circleId).slice(0, 12)}: the new key version was not kept locally; the stored history keys could not be read (${err?.what ?? err?.message ?? err})`); }
    await callSkill('pinboard', 'broadcastCircleKeyStatement', {
      groupId: circleId, event: statement, msgId: `key:${statement?.body?.hash ?? statement?.body?.subject}`, ts: Date.now(),
    }).catch(() => {});
    return { circleId, version: event.version };
  };
  const keyEmitRef = { current: null };
  /** Tell a circle's remembered statements to a member who arrived after the fan (bound with the membership rail below). */
  const tellLateRecipientsRef = { current: null };
  // remember a content-lane fan against the addresses known now, with its lane's own retell (bound with the rail below)
  const rememberFanRef = { current: null };
  const LATE_TOLD_FANS = new Set(['broadcastCircleItems', 'broadcastCircleChatStatement']);
  /** The members of a circle a fan had no address for, past the re-tell window (bound with the membership rail below). */
  const unreachableMembersRef = { current: null };
  // A LINE THAT WAITS FOR A MEMBER WITHOUT AN ADDRESS: msgId → { refs: the member refs it still waits for, of }, the RAM mirror
  // of the log's `on-its-way` entries (awaitingChatRecipients); bound with the membership rail below
  const waitingByMsg = new Map();
  const chatFanEndedRef = { current: null };   // (circleId, msgId, fanResult) → writes who still waits
  /** The point runs a sibling's KEY act: a current member only (its own roster fold), never a key the act brought. */
  const rotatesAwaitingRoot = [];   // rotations past this point's own address, until it takes the next root
  /** Rotate a circle's key past addresses of this person's that are gone, as the point: through the circle's key PRODUCER
   *  when this device holds one (its own current address granted first, then each old one banned — the rotation goes to
   *  the members and this address), otherwise on the key lane from this device's own state. */
  const rotatePastOwnOld = async (circleId, oldAddresses) => {
    const ctl = opts.pinboardControlAgent;
    const viaProducer = await ctl?.grantRecipient?.({ groupId: circleId, publicKey: sealingPublicKeyFromNetworkKey(circleAddressFor(circleId)), ownDevice: true }).catch(() => null);
    if (viaProducer) {
      for (const a of oldAddresses) await ctl.revokeRecipient?.({ groupId: circleId, publicKey: sealingPublicKeyFromNetworkKey(a), policy: 'ban' }).catch(() => null);
      return { circleId, producer: true };
    }
    return rotateCircleExcluding(circleId, new Set(oldAddresses.map((a) => sealingPublicKeyFromNetworkKey(a))));
  };
  const keyActOnPoint = async (act) => {
    const ctl = opts.pinboardControlAgent;
    if (!ctl || typeof act?.circleId !== 'string') return;
    if (['publicKey', 'sealingKey', 'groupKey', 'wrap', 'seed'].some((k) => k in act)) return;   // no key material, ever
    const rows = await callSkill('pinboard', 'listGroupMembers', { groupId: act.circleId }).then((r) => r?.members ?? []).catch(() => []);
    if (act.op === 'grant-self') {
      // the point wraps the current key to the address IT presents — no key travels in the act
      await ctl.grantRecipient?.({ groupId: act.circleId, publicKey: sealingPublicKeyFromNetworkKey(circleAddressFor(act.circleId)), ownDevice: true });
      return;
    }
    if (act.op === 'add' || act.op === 'remove') {
      if (typeof act.webId !== 'string') return;
      const row = rows.find((m) => m?.webid === act.webId) ?? null;
      if (act.op === 'add') {
        if (!row?.circleAddress) return;   // not a current member of this circle here: nothing to grant
        await ctl.addMember({ webId: act.webId, publicKey: sealingPublicKeyFromNetworkKey(row.circleAddress), role: act.role ?? row.role ?? 'member', groupId: act.circleId });
      } else {
        await ctl.removeMember({ webId: act.webId, groupId: act.circleId, ...(act.policy ? { policy: act.policy } : {}), ...(act.force ? { force: true } : {}) });
      }
      return;
    }
    if (act.op === 'rotate') {
      // past OLD addresses of this person's only — each on this point's own row for them, none the persona's current one
      const exclude = Array.isArray(act.exclude) ? act.exclude.filter((x) => typeof x === 'string') : [];
      // past the address this point PRESENTS: a re-key elsewhere, whose next root has not reached this point yet — it
      // waits for the hand-over (parked here, and not acked, so the forwarder keeps it too)
      if (exclude.includes(circleAddressFor(act.circleId))) {
        rotatesAwaitingRoot.push(act);
        throw new Error('waits-for-the-next-circle-root');
      }
      const mine = rows.find((m) => m?.webid === circleSelfRef(act.circleId));
      const listed = new Set([mine?.circleAddress, ...(mine?.circleAddresses ?? []), ...((mine?.retiredAddresses ?? []).map((x) => x?.address)),
        // …and the ones this device itself left there (its own record, sealHold.js): a second introduction records the new
        // address as the primary and the left one can drop off the row before this act, waiting behind a catch-up, runs
        ...sealHold.leftIn(act.circleId)].filter(Boolean));
      const ok = exclude.filter((a) => a !== circleAddressFor(act.circleId) && listed.has(a));
      if (!ok.length) { console.warn(`[keys] ${String(act.circleId).slice(0, 12)}: a rotation past ${exclude.length} address(es) not on this person's row here was not done`); return; }
      await rotatePastOwnOld(act.circleId, ok);
      return;
    }
    if (act.op === 'ban') {
      // an OLD address of this person's — on this point's own row for them — and never the persona's current one
      if (typeof act.address !== 'string' || act.address === circleAddressFor(act.circleId)) return;
      const mine = rows.find((m) => m?.webid === circleSelfRef(act.circleId));
      const listed = new Set([mine?.circleAddress, ...(mine?.circleAddresses ?? []), ...((mine?.retiredAddresses ?? []).map((x) => x?.address))].filter(Boolean));
      if (!listed.has(act.address)) { console.warn(`[keys] ${String(act.circleId).slice(0, 12)}: a ban of an address not on this person's row here was not done`); return; }
      // the ban rotates the key: the address this point presents is a recipient first, so the rotation never leaves it out.
      // A grant that fails stops the ban here (unacked, so the forwarder re-sends it): a rotation without the point is worse.
      try {
        await ctl.grantRecipient?.({ groupId: act.circleId, publicKey: sealingPublicKeyFromNetworkKey(circleAddressFor(act.circleId)), ownDevice: true });
      } catch (e) {
        console.warn(`[keys] ${String(act.circleId).slice(0, 12)}: the grant of this point's own address failed; the ban waits (${e?.message ?? e})`);
        throw new Error('ban-waits-for-the-own-grant');
      }
      await ctl.revokeRecipient?.({ groupId: act.circleId, publicKey: sealingPublicKeyFromNetworkKey(act.address), policy: 'ban' });
    }
  };
  /** A membership act this person's chain already carries (same kind, subject and payload) — it landed. */
  const landedOnOwnRail = (act) => {
    try {
      const mine = circleAddressFor(act.circleId);
      const want = JSON.stringify(act.payload ?? null);
      return !!mine && (membershipRail?.storedStatements?.(act.circleId) ?? []).some((x) => x?.body?.author === mine
        && x.body.kind === act.kind && x.body.subject === act.subject && JSON.stringify(x.body.payload ?? null) === want);
    } catch { return false; }
  };
  /** A circle caught up (or nobody is there to fork against): sign what waited, in the order it waited. */
  const openSpine = async (circleId) => {
    if (spineOpen(circleId)) return;
    clearTimeout(spineClosed.get(circleId));
    spineClosed.delete(circleId);
    spineCaughtUp.add(circleId);
    await saveSpineGate();
    await loadSpineOutbox();
    // What waited HERE is signed. What this device handed the PREVIOUS point without ever seeing an ack is not: it may have
    // been signed and then superseded, and signing it again now would quietly undo the later change. One that is on this
    // device's rail as signed is dropped; the rest can now never be signed by anyone (this device is the point), so they
    // leave the outbox at once and the person is told they may not have come through.
    // membership acts first (stable otherwise): a key act checks this person's row, and the membership acts that waited
    // (a re-key's retirement of the old address) are what that row holds — signed after it, the rotation past the old
    // address found it on no row and was not done
    for (const [actId, e] of [...spineOutbox].sort(([, x], [, y]) => (x.lane === 'membership' ? 0 : 1) - (y.lane === 'membership' ? 0 : 1))) {
      if (e.ackedHash || e.act?.circleId !== circleId) continue;
      if (!e.local) {
        spineOutbox.delete(actId);
        if (!(e.lane === 'membership' && landedOnOwnRail(e.act))) {
          spineUnsent.set(actId, { lane: e.lane, circleId, at: e.at ?? 0, droppedAt: Date.now(), maybe: true });
        }
        continue;
      }
      try {
        if (e.lane === 'membership') await localMembershipEmitRef.current?.(e.act);
        else if (e.lane === 'governance') await governanceActOnPoint(e.act);
        else if (e.lane === 'key') await keyActOnPoint(e.act);
        spineOutbox.delete(actId);
      } catch { /* kept: the next open signs it */ }
    }
    await saveSpineOutbox();
    for (const [actId, p] of [...spineParked]) {
      if (p.payload?.act?.circleId !== circleId) continue;
      spineParked.delete(actId);
      await spineActHandler(p.fromAddr, p.payload).catch(() => {});
    }
  };
  /** A membership batch landed for a circle: this point now holds what that source holds there. */
  // (closeSpineAfterMove is bound below; the point record above reaches it through this ref)
  const spineBatchArrived = (circleId) => { if (!spineOpen(circleId)) openSpine(circleId).catch(() => {}); };
  const armSpineRelease = (circleId) => {
    const timer = setTimeout(() => { releaseSpineIfAlone(circleId).catch(() => {}); }, SPINE_CATCHUP_RELEASE_MS);
    timer?.unref?.();
    spineClosed.set(circleId, timer);
  };
  /** The time-out opens a circle only when nobody exists to fork against; otherwise the held requests answer later. */
  const releaseSpineIfAlone = async (circleId) => {
    if (spineOpen(circleId)) return;
    const me = circleSelfRef(circleId);
    let others = 1;
    try { others = ((await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? []).filter((m) => m && (m.webid ?? m.addr) !== me).length; } catch { others = 1; }
    let siblings = 1;
    try { siblings = (await deviceSiblingRowsOf(circlePersonas.get(circleId) ?? primaryId)).length; } catch { siblings = 1; }
    if (others === 0 && siblings === 0) await openSpine(circleId);
  };
  /** Ask one circle's catch-up (own devices first) and arm its release check — once per closed circle. */
  const askSpineCatchUp = async (circleId) => {
    if (typeof circleId !== 'string' || !circleId || spineOpen(circleId) || spineClosed.has(circleId)) return;
    armSpineRelease(circleId);
    let own = [];
    try { own = (await deviceSiblingRowsOf(circlePersonas.get(circleId) ?? primaryId)).map((d) => d.address); } catch { own = []; }
    Promise.resolve(spineCatchUpRef.current?.(circleId, { own })).catch(() => {});
  };
  askSpineCatchUpRef.current = (circleId) => { askSpineCatchUp(circleId).catch(() => {}); };
  /** This device just BECAME a persona's point (its claim moved here from another device): that persona's circles close
   *  until caught up — another persona's are untouched. */
  const closeSpineAfterMove = async (pid = primaryId) => {
    spineMovedAt.set(pid, Date.now());
    let circles = [];
    try { circles = (await callSkill('pinboard', 'listMyCircles', {}))?.circles ?? []; } catch { circles = []; }
    const ids = circles.map((c) => (typeof c === 'string' ? c : (c?.groupId ?? c?.id))).filter((c) => typeof c === 'string' && c && pidOf(c) === pid);
    for (const c of ids) spineCaughtUp.delete(c);
    for (const c of [...spineCaughtUp]) if (pidOf(c) === pid) spineCaughtUp.delete(c);
    await saveSpineGate();
    for (const c of ids) await askSpineCatchUp(c);
    console.info(`[spine-point] this device is now the point: catching up in ${spineClosed.size} circle(s) before it signs`);
  };
  closeSpineAfterMoveRef.current = closeSpineAfterMove;
  /** Ask again in every circle still closed (on connect: a member that was away answers now). */
  const spineCatchUpAgain = async () => {
    let asked = 0;
    for (const circleId of [...spineClosed.keys()]) {
      let own = [];
      try { own = (await deviceSiblingRowsOf(circlePersonas.get(circleId) ?? primaryId)).map((d) => d.address); } catch { own = []; }
      try { await spineCatchUpRef.current?.(circleId, { own }); asked += 1; } catch { /* next connect */ }
    }
    return { asked };
  };
  closeSpineAfterMoveRef.again = spineCatchUpAgain;
  primaryDeviceRef.current = primaryDevice;
  // THE POINT, PER PERSONA (the same shape and carry as the primary-device record): who signs a persona's spine
  // statements. Each persona's record lives in that persona's vault and travels on that persona's own lane, naming one of
  // that persona's devices — never across personas. The enrol claims it on the existing device; the person's "main
  // device" tap sets it for the persona it is made under (and the DM primary, as before).
  const spinePoints = new Map();   // persona id → its point record
  const pointOf = (pid) => {
    if (spinePoints.has(pid)) return spinePoints.get(pid);
    if (!personas.has(pid)) return null;
    const rec = createPrimaryDeviceChoice({
      vault: pid === primaryId ? chatVault : (personas.get(pid)?.vault ?? chatVault),
      myDeviceId: deviceIdIn(pid),
      siblings: async () => (await deviceSiblingRowsOf(pid)).map((d) => d.address),
      sendToPeer: (to, payload, o) => sendToSibling(to, payload, o, pid),
      vaultKey: SPINE_POINT_VAULT_KEY,
      subtypes: SPINE_POINT_SUBTYPES,
      // the point moved HERE from another device: that persona's circles catch up before signing
      onChanged: (mine, prev) => {
        // returned, so a claim here waits for it: the circles are closed before the claimer (a re-key) signs anything
        if (mine && prev?.deviceId && prev.deviceId !== deviceIdIn(pid)) return Promise.resolve(closeSpineAfterMoveRef.current?.(pid)).catch(() => {});
        return undefined;
      },
      // the point moved, wherever to: what waits for it goes to the device it now names
      onMoved: () => { Promise.resolve(resendSpineOutboxRef.current?.()).catch(() => {}); },
    });
    spinePoints.set(pid, rec);
    Promise.resolve(rec.load?.()).catch(() => {});
    return rec;
  };
  pointOfRef.current = pointOf;
  for (const pid of personas.keys()) pointOf(pid);
  /** A carry or request goes to the record of the persona whose device sent it — one wire pair, never across personas. */
  const pidOfSibling = async (fromAddr) => {
    for (const pid of personas.keys()) {
      try { if ((await deviceSiblingRowsOf(pid)).some((d) => d.address === fromAddr)) return pid; } catch { /* next */ }
    }
    return null;
  };
  const spinePointHandlers = Object.fromEntries(Object.values(SPINE_POINT_SUBTYPES).map((st) => [st, async (fromAddr, payload) => {
    const pid = await pidOfSibling(fromAddr);
    if (pid) await pointOf(pid)?.handlers?.[st]?.(fromAddr, payload);
  }]));
  /** The person's point surface: the primary persona's record, the routed handlers, and a pull for every persona. */
  const spinePoint = {
    load: () => Promise.all([...spinePoints.values()].map((r) => r.load?.())),
    current: () => pointOf(primaryId)?.current?.() ?? null,
    claim: (pid = primaryId) => pointOf(pid)?.claim?.() ?? Promise.resolve({ ok: false, reason: 'no-such-persona' }),
    requestFromSiblings: async () => {
      let attempted = 0;
      for (const rec of spinePoints.values()) { try { attempted += (await rec.requestFromSiblings?.())?.attempted ?? 0; } catch { /* next */ } }
      return { attempted };
    },
    handlers: spinePointHandlers,
    of: (pid) => pointOf(pid)?.current?.() ?? null,
  };
  await primaryDevice.load();
  const primaryKeySync = createPersonKeySync({
    siblings: ownDeviceSiblings,
    sendToPeer: (to, payload, o) => sendToSibling(to, payload, o),
    current: () => persona.personKey,
    store: async (k) => {
      const landed = await storePersonKey(persona.vault, k);
      if (landed) await adoptPersonKey((await loadPersonKey(persona.vault)) ?? k);   // the merged entry: chain + older seeds
      return landed;
    },
    selfPubKey: chatId.pubKey,
    // My own commitment per circle, from the root's PUBLIC key every device of mine holds — no roster read.
    ownCommitmentFor: (circleId) => persona.ceremonyCommitmentFor(circleId, foundingNonceOf(circleId, chatId.pubKey)),
    ownNonceFor: (circleId) => foundingNonceOf(circleId, chatId.pubKey),
    ownAuthorityPubKey: () => authorityPubKeyB64 ?? null,
    onLanded: ({ version }) => console.info(`[person-key] version ${version} arrived from one of my devices`),
    onRefused: (reason, from) => console.warn(`[person-key] refused a hand-over from ${String(from).slice(0, 12)}… (${reason})`),
  });
  // EVERY OTHER SELF THIS DEVICE HOLDS has its own person key, siblings and commitment — and its own hand-over, made
  // on first need (a persona can be created in this session). Its key lands in ITS vault and becomes ITS identity; a
  // carry for it is admitted only under its own root (the router binds the subject by that, never by the claim).
  const personaKeySyncs = new Map();   // personaId → its sync
  /** A persona's new person key: kept in ITS vault (monotonic), then its identity — the old one forgotten. */
  const adoptPersonaKey = async (pid, rt, k) => {
    const landed = await storePersonKey(rt.vault, k);
    if (landed) {
      const now = (await loadPersonKey(rt.vault)) ?? k;   // the merged entry: chain + older seeds
      const old = rt.personIdentity?.pubKey ?? null;
      rt.personKey = now;
      rt.personIdentity = await AgentIdentity.fromSeed(now.seed, new VaultMemory());
      if (old && old !== rt.personIdentity.pubKey) { try { secureAgentRef.current?.forgetSelfIdentity?.(old); } catch { /* best-effort */ } }
      await registerPersonaIdentities(pid, rt);
    }
    return landed;
  };
  const personaKeySyncFor = (pid, rt) => {
    if (personaKeySyncs.has(pid)) return personaKeySyncs.get(pid);
    if (!rt?.chatId?.pubKey || !rt.vault) return null;
    const sync = createPersonKeySync({
      siblings: () => personaSiblings(pid),
      // reached in a circle of THIS persona's, as it — never through the general persona's circles
      sendToPeer: (to, payload, o) => sendToSibling(to, payload, o, pid),
      current: () => rt.personKey ?? null,
      store: (k) => adoptPersonaKey(pid, rt, k),
      selfPubKey: rt.chatId.pubKey,
      ownCommitmentFor: (circleId) => rt.ceremonyCommitmentFor(circleId, foundingNonceOf(circleId, rt.chatId.pubKey)),
      ownNonceFor: (circleId) => foundingNonceOf(circleId, rt.chatId.pubKey),
      ownAuthorityPubKey: () => rt.authorityPubKeyB64 ?? null,
      onLanded: ({ version }) => console.info(`[person-key] a persona's version ${version} arrived from one of its devices`),
      onRefused: (reason, from) => console.warn(`[person-key] refused a persona's hand-over from ${String(from).slice(0, 12)}… (${reason})`),
    });
    personaKeySyncs.set(pid, sync);
    return sync;
  };
  const personKeySync = routePersonKeySync({
    instanceFor: (subject) => {
      if (subject === chatId.pubKey) return primaryKeySync;
      for (const [pid, rt] of personas) if (pid !== primaryId && rt?.chatId?.pubKey === subject) return personaKeySyncFor(pid, rt);
      return null;
    },
    all: () => [primaryKeySync, ...[...personas].filter(([pid]) => pid !== primaryId).map(([pid, rt]) => personaKeySyncFor(pid, rt)).filter(Boolean)],
    onRefused: (reason, from) => console.warn(`[person-key] refused a hand-over from ${String(from).slice(0, 12)}… (${reason})`),
  });
  /** My chain, for a contact's pull: the current key and the links that vouch for it from any earlier version. */
  const personKeyChainOf = () => (persona.personKey ? { current: personKeyForContacts(), links: Array.isArray(persona.personKey.links) ? persona.personKey.links : [] } : null);
  /** My seed for a version — the current one, or one I rotated away from (a message sealed before the rotation). */
  const personSeedFor = (version) => (persona.personKey?.version === version ? persona.personKey.seed : (persona.personKey?.previous ?? []).find((p) => p.version === version)?.seed ?? null);
  const contactRecords = async () => {
    try { return bookRowsOf(await callSkill('pinboard', 'listContacts', {})); } catch { return []; }
  };
  /**
   * WHAT THIS DEVICE WHISPERS on a LAN connection (the mDNS transport's whisper): one entry per secret it shares with
   * someone. Own devices first: per running persona, its circle root at the current epoch (the same on every full
   * device of it; a re-key moves the epoch and the secret), proving THIS device's device address and accepting only a
   * live device in the persona's device map (a tombstoned one still holds the old root and is refused here). Then
   * contacts: the Diffie–Hellman of the persona's chat key and the contact's address (both sides hold both keys),
   * proving the persona's chat key and accepting only that contact's address. Nothing new is stored or shared; the
   * transport derives each secret from the material under its label and binds nothing without the proof and this rule.
   */
  const lanWhisperSecrets = async ({ lanSelf = null } = {}) => {
    // IN A ROOM only the room self whispers: another persona's secret there would be proven on the connection that
    // speaks this self's room key, linking the two. At rest (no persona face shown) every persona's secrets.
    const only = lanSelf == null ? null : (personas.has(lanSelf) ? lanSelf : primaryId);
    const out = [];
    for (const [pid, rt] of personas) {
      if (only && pid !== only) continue;
      const dev = deviceAddressOf(pid);
      if (!rt?.circleRoot?.seed || !dev || !rt.deviceDerivationSeed) continue;
      let devId = null;
      try { devId = await AgentIdentity.fromSeed(rt.deviceDerivationSeed, new VaultMemory()); } catch { devId = null; }
      if (!devId || devId.pubKey !== dev) continue;
      out.push({
        material: rt.circleRoot.seed, label: `lan-whisper-sibling:${rt.circleRoot.epoch}`, address: dev,
        sign: (message) => devId.sign(message),
        accept: async (address) => address !== dev && (await deviceSiblingRowsOf(pid)).some((d) => d.address === address),
      });
    }
    for (const c of await contactRecords()) {
      const addr = typeof c?.peerAddr === 'string' && c.peerAddr ? c.peerAddr : (typeof c?.pubKey === 'string' ? c.pubKey : null);
      if (!addr) continue;
      const pid = personas.has(c?.persona) ? c.persona : primaryId;
      if (only && pid !== only) continue;
      const me = personas.get(pid)?.chatId;
      if (!me?.pubKey || me.pubKey === addr) continue;
      let material = null;
      try { material = me.deriveSessionKey(addr); } catch { material = null; }
      if (!material) continue;
      out.push({
        material, label: 'lan-whisper-contact', address: me.pubKey,
        sign: (message) => me.sign(message),
        accept: async (address) => address === addr,
      });
    }
    return out;
  };
  /**
   * The PERSON an address names: an address this device has bound to an identity (a per-circle or mesh alias) resolves
   * through the same read the roster uses; a mesh address that only the contact record knows resolves through it;
   * anything else is taken as the webid itself. A direct message may go to any of these, and the seal is to the person.
   */
  const webidFor = async (addr) => {
    if (typeof addr !== 'string' || !addr) return addr;
    try { const id = sa.resolver?.pubKeyForAddr?.(addr); if (id && id !== addr) return id; } catch { /* below */ }
    return (await contactRecords()).find((c) => c?.peerAddr === addr)?.webid ?? addr;
  };
  isKnownPeerRef.current = makeIsKnownPeer({
    isSelf: isOwnAddress,
    ownDeviceAddresses: async () => (await Promise.all([...personas.keys()].map((pid) => deviceSiblingRowsOf(pid).catch(() => []))))
      .flat().map((d) => d?.address).filter(Boolean),
    myCircleIds: async () => ((await callSkill('pinboard', 'listMyCircles', {}))?.circles ?? [])
      .map((c) => (typeof c === 'string' ? c : (c?.groupId ?? c?.id))).filter((id) => typeof id === 'string' && id),
    rosterOf: async (circleId) => (await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? [],
    contacts: contactRecords,
  });
  isKnownDirectRef.current = makeIsKnownPeer({
    isSelf: isOwnAddress,
    ownDeviceAddresses: async () => (await Promise.all([...personas.keys()].map((pid) => deviceSiblingRowsOf(pid).catch(() => []))))
      .flat().map((d) => d?.address).filter(Boolean),
    // a PAIR circle is the two-member circle a contact relation makes: whoever is on its roster is a contact (by any of
    // their per-circle addresses there), so a turn over the pair route is known. Ordinary circles are not here.
    myCircleIds: async () => ((await callSkill('pinboard', 'listMyCircles', {}))?.circles ?? [])
      .map((c) => (typeof c === 'string' ? c : (c?.groupId ?? c?.id))).filter((cid) => typeof cid === 'string' && isPairCircleId(cid)),
    rosterOf: async (circleId) => (await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? [],
    contacts: contactRecords,
  });
  /** A contact's row in the contact book, by their webid or by an address of theirs. */
  const contactRecordOf = async (addr) => {
    const webid = await webidFor(addr);
    return (await contactRecords()).find((c) => c?.webid === webid) ?? null;
  };
  /**
   * A CONTACT's current person key: from a circle we share (their row's root-revealed key — a close contact is a
   * two-member circle, and any shared circle serves), else from the contact book (the card, or a pulled chain).
   * Asked by any address of theirs; answered for the person.
   */
  const contactPersonKeyOf = async (addr) => {
    const webid = await webidFor(addr);
    let best = null;
    for (const circleId of (opts.circlesForPeer?.(webid) ?? [])) {
      try {
        const row = ((await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? []).find((m) => m?.webid === webid);
        if (row?.personKey && (!best || row.personKey.version > best.version)) best = { version: row.personKey.version, pubKey: row.personKey.pubKey };
      } catch { /* next circle */ }
    }
    if (best) return best;
    const rec = await contactRecordOf(webid);
    return rec?.personKey && Number.isInteger(rec.personKey.version) ? { version: rec.personKey.version, pubKey: rec.personKey.pubKey } : null;
  };
  const personKeyChain = createPersonKeyChain({
    chain: personKeyChainOf,
    isContact: async (addr) => !!(await contactRecordOf(addr)) || (opts.circlesForPeer?.(await webidFor(addr)) ?? []).length > 0,
    known: contactPersonKeyOf,
    adopt: async (addr, current, links) => (await callSkill('pinboard', 'setContactPersonKey', { webid: await webidFor(addr), personKey: current, links }))?.personKey ?? null,
    sendToPeer: (to, payload, o) => peerSend(to, payload, { guarantee: 'hold-forward', ...o }),
    onRefused: ({ reason, from }) => console.info(`[person-key-chain] refused ${reason} from ${String(from).slice(0, 12)}…`),
  });
  const sealedWarned = new Set();
  /** The direct-message seal: to the contact's current person key, from mine — or null (unsealed, as before) when either is unknown. */
  /** The one resolution the seal uses: the contact's current key, when I hold a person key of my own to seal from. */
  const sealTargetFor = async (peerAddr) => (persona.personKey ? await contactPersonKeyOf(peerAddr) : null);
  const contactSeal = {
    /** What a direct message to this contact is sealed to — what the thread header says. */
    statusFor: async (peerAddr) => {
      const to = await sealTargetFor(peerAddr);
      return to ? { sealed: 'person', to } : { sealed: 'device' };
    },
    sealFor: async (peerAddr, content) => {
      // to a contact filed under a PERSONA: sealed FROM that persona's person key (never the default's)
      const self = await contactSelf(peerAddr).catch(() => null);
      const pk = self?.personaId ? personas.get(self.personaId)?.personKey : null;
      if (self?.personaId) {
        const to = pk ? await contactPersonKeyOf(peerAddr) : null;
        if (!to || !pk) return null;
        const { sealed, nonce } = await sealToPersonKey(pk.seed, to.pubKey, content);
        return { to, from: { version: pk.version, pubKey: personKeyPubKeyB64(pk.seed) }, sealed, nonce };
      }
      const to = await sealTargetFor(peerAddr);
      if (!to) {
        if (persona.personKey && !sealedWarned.has(peerAddr)) { sealedWarned.add(peerAddr); console.info(`[contact-seal] no person key on record for ${String(peerAddr).slice(0, 12)}… — this thread stays sealed to the device only until their card or a shared circle brings one`); }
        return null;
      }
      const { sealed, nonce } = await sealToPersonKey(persona.personKey.seed, to.pubKey, content);
      return { to, from: currentPersonKey(), sealed, nonce };
    },
    openFor: async (s, fromAddr) => {
      // sealed to one of my PERSONAS' person keys: that persona's seed opens it
      for (const [pid, rt] of personas) {
        if (pid === 'default' || !rt?.personKey?.seed) continue;
        if (s?.to?.pubKey && personKeyPubKeyB64(rt.personKey.seed) === s.to.pubKey) return openFromPersonKey(rt.personKey.seed, s?.from?.pubKey, s);
      }
      const seed = personSeedFor(s?.to?.version);
      if (!seed) { console.warn(`[contact-seal] a message sealed to person-key version ${s?.to?.version} — this device holds no such version`); return null; }
      const content = await openFromPersonKey(seed, s?.from?.pubKey, s);
      if (content && fromAddr && Number.isInteger(s?.from?.version)) {
        // sealed FROM a version newer than the one on record: pull their chain, so the next message seals to it
        const known = await contactPersonKeyOf(fromAddr);
        if (known && s.from.version > known.version) personKeyChain.requestFrom(fromAddr, known.version).catch(() => {});
      }
      return content;
    },
  };
  // The receive half, per self: the sender's sibling set says WHOSE device fanned it, and the turn lands only in a contact
  // filed under that same self — a persona's sibling naming another self's contact, or a contact not here, is refused
  // (a fanned turn never creates a contact: the row comes by the known-peers lane).
  const contactTurnHandler = (applyTurn, onRefused = null) => {
    const refuse = (reason, from) => { try { onRefused?.(reason, from); } catch { /* observability never throws */ } };
    const landAs = (pid) => async (wire, ctx) => {
      const row = await contactRowFor(wire?.contactId);
      // the general persona's turns land as they always did (the thread is the general persona's book); one naming a
      // contact filed under a persona is another self's — refused
      if (!pid) {
        if (row && selfOfContactRow(row)) { refuse('another-self', ctx?.fromAddr); return; }
        return applyTurn(wire, ctx);
      }
      // a persona's turn lands only in a contact filed under that persona — never conjured, never another self's
      if (!row) { refuse('no-such-contact', ctx?.fromAddr); return; }
      if (selfOfContactRow(row) !== pid) { refuse('another-self', ctx?.fromAddr); return; }
      return applyTurn(wire, ctx);
    };
    const handlerFor = (pid) => makeContactTurnPeerHandler({
      siblings: pid ? () => personaSiblings(pid) : ownDeviceSiblings,
      selfPubKey: pid ? (personas.get(pid)?.chatId?.pubKey ?? chatId.pubKey) : chatId.pubKey,
      applyTurn: landAs(pid), onRefused,
    });
    return async (fromAddr, payload) => {
      if (((await ownDeviceSiblings().catch(() => [])) ?? []).includes(fromAddr)) return handlerFor(null)(fromAddr, payload);
      for (const pid of [...personas.keys()].filter((p) => p !== primaryId && p !== 'default')) {
        if (((await personaSiblings(pid).catch(() => [])) ?? []).includes(fromAddr)) return handlerFor(pid)(fromAddr, payload);
      }
      refuse('not-a-sibling', fromAddr);
    };
  };
  // WHO I KNOW, on every device of mine: the security layer's bindings and the contact book ride the
  // same sibling set. A greeting binds a key on the ONE device it landed on, and a card scanned on the
  // phone is a contact on the phone — this carries both to the person's other devices, live, to a
  // newly announced sibling in full, and on request. The contact book is read and written RAW here
  // (the pinboard agent directly, not the waist), because the waist's add is what fans a row out and a
  // landed row must not fan back.
  const pinboardAgentRef = { current: null };   // late-bound: the pinboard agent is created further down this scope
  // WHO this device's own pinboard call is: in a persona's circle (the args name it), the persona — `actAs` at the core's
  // in-process membrane, so the skill's `from` and the trail's actor are it. Anything else: the default, as before.
  const pinboardActAs = (args) => {
    // a call that names WHICH persona it is for (a card) is made as that persona
    if (typeof args?.persona === 'string' && args.persona !== 'default') {
      const w = personas.get(args.persona)?.chatId?.pubKey ?? null;
      if (w) return { actAs: w };
    }
    const c = circleArg(args);
    if (typeof c !== 'string' || !c) return {};
    let as = null;
    try { as = circleSelf(c).sendAs ?? null; } catch { as = null; }   // (circleSelf is bound further down; early boot reads none)
    return as ? { actAs: as } : {};
  };
  const rawPinboard = async (opId, args = {}) => {
    const result = await chatAgent.invoke(pinboardAgentRef.current.address, opId, [DataPart(args)], pinboardActAs(args));
    return (Array.isArray(result) ? result[0] : null)?.data ?? null;
  };
  const rawContacts = async () => (await rawPinboard('listContacts', {}))?.contacts ?? [];
  // A LINE FROM A CONTACT'S NKN ADDRESS IS THAT CONTACT: the address their card named and proved with its key (the row's
  // `nknAddr`) is bound to that key, proven, so what arrives from it is taken as theirs. Bound at connect and after a
  // card is taken (the binding lives in memory); a hidden contact is not bound.
  const bindContactNknAddresses = async () => {
    let rows = [];
    try { rows = await rawContacts(); } catch { return; }
    for (const c of rows) {
      const key = c?.pubKey || c?.webid;
      if (c?.hidden || typeof c?.nknAddr !== 'string' || !c.nknAddr || typeof key !== 'string' || !key) continue;
      // a bind never moves an address bound to another key: the first proven owner keeps it (both card proofs make a
      // second claim unlikely; this keeps one that slips through from re-pointing a contact's line)
      let bound = null;
      try { bound = sa.resolver?.pubKeyForAddr?.(c.nknAddr) ?? null; } catch { bound = null; }
      if (bound && bound !== key) { console.warn('[realAgent] a contact card names an NKN address already bound to another key: not moved'); continue; }
      try { sa.registerPeerAddress?.(c.nknAddr, key, { proven: true }); } catch { /* the next bind tries again */ }
    }
  };
  // Merge every persona's `listMyCircles` into the default's — one list for the person (see the waist's pinboard branch).
  const withPersonaCircles = async (reply, parts) => {
    const idOf = (c) => (typeof c === 'string' ? c : (c?.groupId ?? c?.id ?? null));
    const seen = new Set(reply.circles.map(idOf).filter(Boolean));
    const circles = [...reply.circles];
    const left = Array.isArray(reply.left) ? [...reply.left] : reply.left;
    // …with the NAMES and the REMOVED tiles too: the default's reply names only its own circles, so a persona's circle
    // merged without its name read as its id on every tile and header (found by the phone's personas walk).
    const names = { ...((reply.names && typeof reply.names === 'object') ? reply.names : {}) };
    const removed = Array.isArray(reply.removed) ? [...reply.removed] : reply.removed;
    for (const [pid, rt] of personas) {
      if (pid === 'default' || !rt?.chatId?.pubKey) continue;
      let theirs = null;
      try { theirs = (await chatAgent.invoke(pinboardAgentRef.current.address, 'listMyCircles', parts, { actAs: rt.chatId.pubKey }))?.[0]?.data ?? null; } catch { theirs = null; }
      for (const c of theirs?.circles ?? []) { const id = idOf(c); if (id && !seen.has(id)) { seen.add(id); circles.push(c); } }
      for (const [id, name] of Object.entries(theirs?.names ?? {})) if (!(id in names) && typeof name === 'string' && name) names[id] = name;
      if (Array.isArray(left) && Array.isArray(theirs?.left)) for (const l of theirs.left) if (!left.includes(l)) left.push(l);
      if (Array.isArray(removed) && Array.isArray(theirs?.removed)) for (const r of theirs.removed) if (r?.id && !removed.some((x) => x?.id === r.id)) removed.push(r);
    }
    return { ...reply, circles, names, ...(left !== undefined ? { left } : {}), ...(removed !== undefined ? { removed } : {}) };
  };
  // WHO GREETED THIS DEVICE survives a reload. The security layer's bindings — "this key is Bea",
  // established by her greeting — lived in memory only, so a reload (every web session) or a restart
  // (every deploy of a box) forgot every contact, and their next message was refused as a stranger's,
  // silently: a sender greets once per session of ITS own, so nothing on their side sends the greeting
  // again. Walked 2026-09-14 (the revoke story: the reloaded web app refused the person who had been
  // writing to it all along). The snapshot is public keys, kept in the sealed chat vault like every
  // other fact about who this device knows; restored establish-never-replace, so a proof-verified
  // roster row is still the last word on any address it covers.
  const PEER_BINDINGS_VAULT_KEY = 'peer-bindings';
  let peerBindingsSaveTimer = null;
  // Frozen once this session's vaults have been resealed under the key the NEXT boot will hold (the
  // revoke ceremony's self-enrolment): this wrapper still writes under the old key, and a write after
  // the reseal would replace the carried-over snapshot with one the next boot cannot open. The ceremony
  // writes the snapshot once, just before it reseals; nothing learned in the minutes before the reload
  // is worth that. (CI, 2026-09-14: the person's binding arrived late, was saved late, and was gone.)
  let peerBindingsFrozen = false;
  const writePeerBindings = async () => {
    try { await chatVault.set(PEER_BINDINGS_VAULT_KEY, JSON.stringify(sa.agent.security?.peerBindings?.() ?? [])); }
    catch (err) { if (typeof console !== 'undefined') console.warn('[security] could not keep the peer bindings:', err?.message ?? err); }
  };
  const savePeerBindings = () => {
    if (peerBindingsSaveTimer || peerBindingsFrozen) return;
    peerBindingsSaveTimer = setTimeout(async () => {
      peerBindingsSaveTimer = null;
      if (!peerBindingsFrozen) await writePeerBindings();
    }, 250);
  };
  const freezePeerBindings = async () => {
    if (peerBindingsSaveTimer) { clearTimeout(peerBindingsSaveTimer); peerBindingsSaveTimer = null; }
    await writePeerBindings();
    peerBindingsFrozen = true;
  };
  // the cutover's reseal is over and the process goes on: save again, and save what was learned meanwhile
  const thawPeerBindings = () => { peerBindingsFrozen = false; savePeerBindings(); };
  try {
    const raw = await chatVault.get(PEER_BINDINGS_VAULT_KEY);
    const kept = raw ? JSON.parse(typeof raw === 'string' ? raw : String(raw)) : [];
    for (const b of Array.isArray(kept) ? kept : []) {
      if (typeof b?.address === 'string' && typeof b?.pubKey === 'string') sa.agent.security?.learnPeerKey?.(b.address, b.pubKey);
    }
  } catch { /* nothing kept, or unreadable — greetings establish afresh */ }
  // WHAT I SAY ABOUT MYSELF — the one `member-props` writer (the note `NOTE-member-props-on-the-membership-lane.md`):
  // one statement per circle named, only what differs from what the fold already holds for me there (`row.said`),
  // a failing circle named and retried on the next save. `sayOnRosters` is the shells' seam too (About me's "share
  // to this circle" says the persona release through it, step two 2026-09-22); `tellMyRostersWhatISay` is the
  // after-write hook's call for the name fields, over every circle I am in (pair circles included).
  // Each circle hears it from the self it knows there: a persona's circle from the persona, never the default.
  const sayOnRosters = async ({ circleIds = [], props = {} } = {}) => {
    if (typeof membershipEmit !== 'function') return { error: 'no-membership-rail', emitted: [], unchanged: [], failed: [] };
    const bySelf = new Map();
    for (const cid of Array.isArray(circleIds) ? circleIds : []) {
      const me = circleSelf(cid).webid ?? chatId.pubKey;
      if (!bySelf.has(me)) bySelf.set(me, []);
      bySelf.get(me).push(cid);
    }
    const out = { ok: true, emitted: [], unchanged: [], failed: [] };
    for (const [from, ids] of bySelf) {
      const r = await emitMemberProps(
        { emitSpine: membershipEmit, myRowIn: async (cid) => (await rawPinboard('listGroupMembers', { groupId: cid }))?.members ?? [] },   // the FOLDED row: my previous member-props counts
        { from, circleIds: ids, props },
      );
      if (r?.error) return { ...r, emitted: out.emitted, unchanged: out.unchanged, failed: [...out.failed, ...ids] };
      out.emitted.push(...r.emitted); out.unchanged.push(...r.unchanged); out.failed.push(...r.failed);
    }
    return out;
  };
  // what I said about myself while the restore's hold was on was not signed (the rail answered nothing): said again now
  restoreHold.onAnswer((a) => {
    if (a?.all || a?.lane === membershipRail?.entryKind) tellMyRostersWhatISay().catch(() => {});
    if (a?.all || a?.alone || a?.lane === membershipRail?.entryKind) signMyHeldJoins(a?.circleId ?? null).catch(() => {});
  });
  // THE NEWCOMERS THIS DEVICE ADMITTED WHILE HELD: the redeem answered and granted the key, but the hold kept the join
  // unsigned, and the roster is the fold over signed joins. Each is signed now, once, from its redemption row.
  async function signMyHeldJoins(onlyCircle) {
    if (typeof membershipEmit !== 'function' || !membershipRail) return;
    let items = [];
    try {
      const all = await callSkill('pinboard', 'listOpenRequests', { type: 'membership-redemption' });
      items = Array.isArray(all?.items) ? all.items : (Array.isArray(all) ? all : []);
    } catch { items = []; }
    const circles = onlyCircle ? [onlyCircle] : [...new Set(items.map((it) => it?.source?.groupId).filter((c) => typeof c === 'string' && c))];
    for (const circleId of circles) {
      const { signed } = await signHeldJoins({
        rows: async () => items,
        laneBodies: () => (membershipRail.storedStatements(circleId) ?? []).map((x) => x?.body).filter(Boolean),
        emitSpine: membershipEmit,
      }, { circleId, selfRef: circleSelfRef(circleId) });
      if (signed.length) console.info(`[restore-hold] ${circleId.slice(0, 12)}: signed ${signed.length} join(s) the hold kept back`);
    }
  }
  async function tellMyRostersWhatISay() {
    if (typeof membershipEmit !== 'function') return { error: 'no-membership-rail' };
    const me = (await rawPinboard('getMyProfile', {}))?.entry ?? {};
    // the DEFAULT's names over the DEFAULT's circles: `listMyCircles` answers for its caller, and this call is the
    // default's — a persona's circle is never on it, so never hears them (pinned over a relay: its names are its own)
    const circles = ((await rawPinboard('listMyCircles', {}))?.circles ?? [])
      .map((c) => (typeof c === 'string' ? c : (c?.groupId ?? c?.id))).filter(Boolean);
    // Names only. The PICTURE does not ride here: it is the persona's `profilePicture` attribute and travels
    // in the per-circle RELEASE (`shareDisclosureToCircle` → `personaProperties`), re-sealed for each circle.
    // Putting it here too would be a second road for one thing — which is what happened on 2026-09-23 and was
    // taken out again.
    // ONE PERSONA NAME EVERYWHERE, ANOTHER ONLY BY CHOICE (Frits 2026-11-30): a circle with a name chosen for it (the
    // join fold's mask, on that circle's registry record) hears that name and none of the persona's names
    let entry = null;
    try { entry = (await agentsRegistryRef?.lookup?.(DEFAULT_PERSONA)) ?? null; } catch { entry = null; }
    const groups = memberPropsPerCircle({
      circleIds: circles, props: { handle: me.handle, displayName: me.displayName }, chosenHandleOf: (cid) => chosenHandleOf(entry, cid),
    });
    const out = { ok: true, emitted: [], unchanged: [], failed: [] };
    for (const g of groups) {
      const r = await sayOnRosters(g);
      if (r?.error) return { ...r, emitted: [...out.emitted, ...(r.emitted ?? [])], unchanged: out.unchanged, failed: [...out.failed, ...(r.failed ?? [])] };
      out.emitted.push(...r.emitted); out.unchanged.push(...r.unchanged); out.failed.push(...r.failed);
    }
    return out;
  }
  // WHOSE CONTACT A ROW IS: the self it is filed under (`persona` on the row; none or the general persona's id = the
  // general persona). A self's book — its rows and the key bindings of their addresses — rides only that self's lane.
  const selfOfContactRow = (c) => (typeof c?.persona === 'string' && c.persona && c.persona !== primaryId && c.persona !== 'default' ? c.persona : null);
  const knownPeersSyncs = new Map();   // personaId → that persona's sync
  const makeKnownPeersSync = (pid) => {
    const rt = pid ? personas.get(pid) : null;
    if (pid && !rt?.chatId?.pubKey) return null;
    const mine = (c) => (selfOfContactRow(c) ?? null) === (pid ?? null);
    return createKnownPeersSync({
      siblings: pid ? () => personaSiblings(pid) : ownDeviceSiblings,
      selfPubKey: pid ? rt.chatId.pubKey : chatId.pubKey,
      // reached in a circle of THIS self's, as it (a persona's book never travels through the general persona's circles)
      sendToPeer: (to, payload, o) => sendToSibling(to, payload, o, pid ?? null),
      snapshot: async () => {
        // a self's bindings: its own contacts' keys; the general persona's also every binding no other self's contact
        // owns (greetings of strangers, siblings) — never a persona's contacts' keys. The contact ROWS ride the own lane.
        const all = await rawContacts();
        const ownAddrs = new Set(all.filter(mine).map((c) => c?.webid).filter(Boolean));
        const others = new Set(all.filter((c) => !mine(c)).map((c) => c?.webid).filter(Boolean));
        const bindings = sa.agent.security?.peerBindings?.() ?? [];
        const peers = pid ? bindings.filter((b) => ownAddrs.has(b?.address)) : bindings.filter((b) => !others.has(b?.address));
        return { peers };
      },
      learnPeerKey: (address, pubKey) => sa.agent.security.learnPeerKey(address, pubKey),
      onLanded: () => savePeerBindings(),
    });
  };
  const personaKnownPeers = (pid) => {
    if (!knownPeersSyncs.has(pid)) { const s = makeKnownPeersSync(pid); if (s) knownPeersSyncs.set(pid, s); }
    return knownPeersSyncs.get(pid) ?? null;
  };
  const generalKnownPeers = makeKnownPeersSync(null);
  const knownPeersSync = routeKnownPeersBySender({
    general: generalKnownPeers,
    others: () => [...personas.keys()].filter((pid) => pid !== primaryId && pid !== 'default').map(personaKnownPeers).filter(Boolean),
    onRefused: (reason, from) => console.warn(`[known-peers] refused a landing from ${String(from).slice(0, 12)}… (${reason})`),
  });
  // A PROFILE'S FACTS, between the devices holding that self (profileFactsSync.js): per self, its siblings, sent as it.
  const profileFactsSyncs = new Map();
  // who hears that a self's facts landed from a sibling (a host's walk log: when, and for which self, never what)
  const factsLandedListeners = new Set();
  const profileFactsFor = (pid) => {
    if (!pid || !personas.has(pid)) return null;
    if (profileFactsSyncs.has(pid)) return profileFactsSyncs.get(pid);
    const general = pid === 'default';
    const s = createProfileFactsSync({
      siblings: general ? ownDeviceSiblings : () => personaSiblings(pid),
      sendToPeer: (to, payload, o) => sendToSibling(to, payload, o, general ? null : pid),
      current: async () => { const e = await agentsRegistryRef?.lookup?.(pid); return e ? profileFactsOf(e) : null; },
      store: (facts) => profileTurn(pid, async () => {
        const cur = await agentsRegistryRef?.lookup?.(pid);
        if (!cur) return false;
        factsLanding.add(pid);
        try { await agentsRegistryRef.register(withProfileFacts(cur, facts)); } finally { factsLanding.delete(pid); }
        return true;
      }),
      onRefused: (reason, from) => console.warn(`[profile-facts] refused a landing from ${String(from).slice(0, 12)}… (${reason})`),
      onLanded: (r) => { for (const fn of factsLandedListeners) { try { fn({ persona: pid, general: pid === primaryId, factsAt: r?.factsAt ?? null }); } catch { /* a listener never breaks a landing */ } } },
    });
    profileFactsSyncs.set(pid, s);
    return s;
  };
  const profileFactsSync = routeProfileFactsBySender({
    all: () => [...personas.keys()].map(profileFactsFor).filter(Boolean),
    forSelf: profileFactsFor,
    onRefused: (reason, from) => console.warn(`[profile-facts] refused ${String(from).slice(0, 12)}… (${reason})`),
  });
  profileFactsChanged = (pid) => { profileFactsSync.fanFor(pid).catch(() => {}); };
  /** Hear that a self's facts landed from a sibling (`{ persona, general, factsAt }`); returns the unsubscribe. */
  profileFactsSync.onLanded = (fn) => { if (typeof fn !== 'function') return () => {}; factsLandedListeners.add(fn); return () => factsLandedListeners.delete(fn); };
  // THE CIRCLES THIS DEVICE IS IN, each as the entry a sibling joins from — the enrol offer's circle shape
  // (`{id, handle, address, relays}`, the address THIS device's per-circle one). Built once, for the add-a-device
  // offer and for the follow carry alike: the registry's records first, then whatever the substrate holds
  // beyond them (a pair circle made a moment ago); the same exclusions the boot's reopen makes.
  async function myCircleEntries() {
    const memberships = await readSelfCircleMemberships().catch(() => ({}));
    const ids = Object.keys(memberships);
    try {
      const r = await rawPinboard('listMyCircles', {});
      for (const c of (Array.isArray(r?.circles) ? r.circles : [])) {
        const id = typeof c === 'string' ? c : (c?.groupId ?? c?.id);
        if (typeof id === 'string' && id && !ids.includes(id)) ids.push(id);
      }
    } catch { /* the registry set alone still serves */ }
    const onRelays = (() => { try { return (sa.relays?.list?.() ?? []).map((r) => r?.url).filter((u) => typeof u === 'string' && u); } catch { return []; } })();
    const out = [];
    for (const id of ids) {
      if (!id || id === 'household' || id === tasksPrimaryCircleId) continue;   // same exclusions as reopen
      const address = circleAddressFor(id);
      if (!address) continue;
      const rec = memberships[id] ?? null;
      out.push({
        id, handle: rec?.handle ?? null, address, relays: Array.isArray(rec?.relays) && rec.relays.length ? [...rec.relays] : onRelays,
        // the circle PUT AWAY (opbergen): the person's mark rides the entry, so a sibling takes the newer one
        ...(rec?.sight ? { sight: { putAway: rec.sight.putAway, at: rec.sight.at } } : {}),
        // …and the name chosen for this circle only (a clear is a mark too), so a sibling never says the persona's there
        ...(rec?.chosenName ? { chosenName: { handle: rec.chosenName.handle, at: rec.chosenName.at } } : {}),
      });
    }
    return out;
  }
  // ...and the FOLLOW's entries: the general persona's circles in the clear, then each persona's this device runs, NAMING
  // the persona — a sibling holding it rejoins as it (the enrol consume's persona step), one that does not refuses. The
  // follow tells a persona's circle only to the devices holding that persona (`siblings(circleId)`), as that persona.
  async function myFollowEntries() {
    const out = (await myCircleEntries()).filter(({ id }) => !circlePersonas.has(id));
    const onRelays = (() => { try { return (sa.relays?.list?.() ?? []).map((r) => r?.url).filter((u) => typeof u === 'string' && u); } catch { return []; } })();
    for (const [pid, rt] of personas) {
      if (pid === 'default') continue;
      let entry = null;
      try { entry = (await agentsRegistryRef?.lookup?.(pid)) ?? null; } catch { entry = null; }
      for (const [id, rec] of Object.entries(circleMembershipsOf(entry ?? {}))) {
        const address = rt?.circleAddressFor?.(id) ?? null;
        if (!address) continue;
        out.push({
          id, handle: rec?.handle ?? null, address, persona: pid,
          relays: Array.isArray(rec?.relays) && rec.relays.length ? [...rec.relays] : onRelays,
          ...(rec?.sight ? { sight: { putAway: rec.sight.putAway, at: rec.sight.at } } : {}),
          ...(rec?.chosenName ? { chosenName: { handle: rec.chosenName.handle, at: rec.chosenName.at } } : {}),
        });
      }
    }
    return out;
  }
  // Every device of the person, as any of their selves (a persona's sibling speaks at the persona's addresses).
  const allOwnSiblings = async () => {
    const out = new Set(await ownDeviceSiblings().catch(() => []));
    for (const pid of personas.keys()) {
      if (pid === 'default') continue;
      for (const a of (await personaSiblings(pid).catch(() => []))) out.add(a);
    }
    return [...out];
  };
  // Which self a follow send to a sibling travels as: the persona an entry names, else the persona whose device `to` is.
  const followSendSelf = async (to, payload) => {
    const named = payload?.circle?.persona ?? (typeof payload?.circle?.id === 'string' ? circlePersonas.get(payload.circle.id) : null);
    if (named) return named;
    for (const pid of personas.keys()) {
      if (pid === 'default') continue;
      if ((await personaSiblings(pid).catch(() => [])).includes(to)) return pid;
    }
    return null;
  };
  // SIBLINGS FOLLOW A CIRCLE (L109 option A): a circle founded or joined on any device of the person reaches the
  // others as a carry, and each joins itself by the enrol consume's per-circle step — the shells hand that step in
  // (`setConsume`, composed beside their `bootstrapFromStashedOffer`), the lane table spreads the handlers, the
  // connect kick asks the siblings what this device lacks. A kring the person switched off here is not joined.
  let circleFollowConsume = null;
  const followSelection = makeSyncSelection({ getParamValue: (key) => paramsService.register.valueOf(key) });
  // THE LEAVE FOLLOWS (2026-09-22): a sibling's `device-circle-left` lands — or this device's fold takes its own self out
  // (an admin's `evict`) — → this device's own local leave (no statement: the fold already has one), the members' keys unbound, the authorize
  // snapshot dropped, the per-circle address off every relay, the registry record off. Composed here, not in the
  // shells: every part of it is the agent's (the relays included), so web ≡ mobile ≡ box by construction.
  const leaveFollowed = async (circleId) => {
    const r = await leaveCircleLocally({
      // the two hooks the hygiene needs, from the closure (the handle below exposes the same two)
      agent: { forgetPeerAddress: (address) => sa.forgetPeerAddress?.(address) ?? false, forgetCircleSenders: (cid) => forgetCircleRoster(cid) },
      callSkill: (app, op, args) => callSkill(app, op, args), circleId, followed: true,
      unregister: () => unregisterCircleAddressesOnRelays({
        relays: sa.relays?.list?.() ?? [], relaysOf: (cid) => relaysFor(cid), circleIds: [circleId], circleAddressFor: (cid) => circleAddressFor(cid),
      }),
    });
    return { ok: r?.ok === true, ...r };
  };
  circleFollowSync = createCircleFollowSync({
    // per circle: a persona's circle is told only to the devices holding that persona (no person-level lane)
    siblings: (circleId) => (circleId ? siblingsFor({ circleId }) : allOwnSiblings()),
    sendToPeer: async (to, payload, o) => sendToSibling(to, payload, o, await followSendSelf(to, payload)),
    myEntries: myFollowEntries,
    myLeft: async () => { try { return (await rawPinboard('listMyCircles', {}))?.left ?? []; } catch { return []; } },
    isIn: async (circleId) => (await myFollowEntries()).some((e) => e.id === circleId),
    kringOn: (circleId) => followSelection.kringOn(circleId),
    consume: (entry) => (typeof circleFollowConsume === 'function'
      ? circleFollowConsume(entry)
      : Promise.resolve({ circleId: entry.id, ok: false, steps: [], error: 'no-consume' })),   // a composition without the step joins nothing
    leave: leaveFollowed,
    // the leave itself rides the carry: this device's own signed `leave` for the circle, and a sibling's ingested here
    leaveStatementOf: (circleId) => {
      const me = circleSelfRef(circleId);
      const mine = (membershipRail?.storedStatements?.(circleId) ?? []).filter((st) => st?.body?.kind === 'leave' && st?.body?.subject === me);
      return mine.length ? mine[mine.length - 1] : null;
    },
    ingestLeave: (circleId, statement) => membershipRail?.ingest?.(circleId, statement),
    // the fold's word, not the landing's: out only when my last word there is an exit the fold granted and I am off its roster
    outByFold: async (circleId) => {
      const r = await rawPinboard('listMyCircles', {});
      return (r?.left ?? []).includes(circleId) || (r?.removed ?? []).some((x) => x?.id === circleId);
    },
    // PUT AWAY (opbergen): the mark lives on the circle's registry record (restore carries it); a sibling's newer lands
    sightOf: async (circleId) => (await readAllSelvesCircleMemberships().catch(() => ({})))?.[circleId]?.sight ?? null,
    setSight: (circleId, sight) => callSkill('agents', 'setProfileCircleMembership', { id: profileIdOf(circleId), circleId, sight }),
    chosenNameOf: async (circleId) => (await readAllSelvesCircleMemberships().catch(() => ({})))?.[circleId]?.chosenName ?? null,
    setChosenName: (circleId, chosenName) => callSkill('agents', 'setProfileCircleMembership', { id: profileIdOf(circleId), circleId, chosenName }),
    onLanded: (r) => console.info(`[circle-follow] ${r.steps.includes('left') ? (r.ok ? 'left' : 'could not leave') : (r.ok ? 'joined' : 'could not join')} ${String(r.circleId).slice(0, 12)}… after a sibling (${r.steps.join(' ')})`),
  });
  circleFollowSync.setConsume = (fn) => { circleFollowConsume = typeof fn === 'function' ? fn : null; };
  // LIVE, the key half: a greeting that passed the hello gate just bound a key here. The core agent
  // says so (`peer`) for the initial HI and for the ack alike, so both directions of first contact
  // reach the siblings — and the vault.
  sa.agent.on?.('peer', ({ address }) => {
    const pubKey = sa.agent.security?.getPeerKey?.(address);
    if (typeof address === 'string' && address && pubKey) knownPeersSync.fanPeer({ address, pubKey }).catch(() => {});
    savePeerBindings();
  });
  // A REFUSED envelope says so, once per sender and reason. The security layer refuses silently
  // toward the sender by design (an attacker learns nothing), and until now silently toward US too:
  // the wire transports re-emit their `security-error` on the agent and nothing listened, so a
  // person whose greeting reached one device and whose message reached another simply saw nothing
  // arrive. Counted per reason, so a diagnostic can read it; warned once per pair, so a log stays
  // readable under a storm.
  // A WIRE REFUSAL, either side, said in the log once per peer and side per start (the core agent emits it once); the
  // words a person reads are on that peer's contact row (`contactRowMeta`) and on the refused send's bubble.
  sa.agent.on?.('wire-refused', ({ address, side, wire }) => {
    try { structuredLog.warn('agent', 'wire.refused', { side, wire, peer: typeof address === 'string' ? address.slice(0, 12) : '?' }); } catch { /* the log never breaks */ }
  });
  // what each peer could not receive and what this device answered it could not (notUnderstood.js), per start
  const notUnderstood = createNotUnderstood();
  // the wire this device speaks (the kernel layer's stamp), for the not-understood answer and the comparison with a peer's
  const ourWire = () => (Number.isInteger(sa.agent?.security?.wire) ? sa.agent.security.wire : WIRE_VERSION);
  const refusedInbound = new Map();
  const refusedInboundWarned = new Set();
  sa.agent.on?.('security-error', (err, raw) => {
    const code = err?.code ?? 'SECURITY_ERROR';
    refusedInbound.set(code, (refusedInbound.get(code) ?? 0) + 1);
    const from = typeof raw?._from === 'string' ? raw._from : '?';
    const key = `${code}:${from}`;
    if (refusedInboundWarned.has(key)) return;
    refusedInboundWarned.add(key);
    if (typeof console !== 'undefined') {
      console.warn(`[security] refused an inbound envelope from ${from.slice(0, 12)}… (${code}) — ${String(err?.message ?? err).slice(0, 160)}`);
    }
  });


  // THE ROSTER SEED (pod-less enroll S1): a freshly enrolled sibling asks THIS device for a
  // circle's membership-redemption trail rows — the head its roster projection folds statements
  // onto. Both halves verify through the ONE device-set verifier above; the shells register the
  // two subtypes and `consumeEnrollOffer` sends the request.
  const rosterSeed = {
    subtypes: ROSTER_SEED_SUBTYPES,
    // as the circle's self: a persona's circle is asked of that persona's devices, with its device key and record
    buildRequest: async (circleId, replyTo) => {
      const kit = await deviceKitFor(circleId);
      return kit ? buildRosterSeedRequest({ signer: kit.signer, delegationRecord: kit.record, circleId, replyTo }) : null;
    },
    onRequest: makeRosterSeedServer({
      callSkill: (...a) => callSkill(...a),   // lazy — the waist is composed later in this scope
      signerPromise: grantsSignerPromise,
      delegationRecord: enrolledDevice?.record ?? null,
      verifyDeviceSet: deviceSetVerifier,
      selfPubKey: chatId.pubKey,
      // The ONE own-device message that speaks as the person: the requester has no roster yet, so its
      // sender gate admits nothing but the person's own keys until this parcel lands — and the parcel is
      // what it verifies by, root-signed delegation and all. "As the person" is the current PERSON KEY
      // (2026-09-16), never the static profile key. Everything after it speaks per-circle.
      // …a persona's circle answered as that persona's person key (`forCircle` names it), never the default's
      sendToPeer: async (to, payload, o = undefined) => {
        const as = o && 'sendAs' in o ? o.sendAs : personAddress();
        if (as && as === personAddress()) await registerPersonAddressOnRelays();   // the relay must hold the person address before it speaks
        return peerSend(to, payload, { guarantee: 'hold-forward', ...(as ? { sendAs: as } : {}) });
      },
      forCircle: async (cid) => { const k = await deviceKitFor(cid); return k ? { signer: k.signer, delegationRecord: k.record, verifyDeviceSet: k.verify, selfPubKey: k.selfPubKey, sendAs: k.sendAs } : null; },
      // The introduce-back (see the serve): the fresh sibling can only bind statements THIS
      // device signs once it holds this device's per-circle address as a proven fact.
      ownAnnouncement: (cid) => ownCircleAddressAnnouncement({
        circleId: cid,
        memberWebid: circleSelfRef(cid),   // the circle's self: in a persona's circle, the persona
        circleAddressFor,
        signCircleAddress: (cid2, address, member) => signCircleLinkFromSeed(circleSeedFor(cid2), cid2, cid2, address, member ?? circleSelfRef(cid2)),
        memberProofFor: (c, address) => memberProofFor(c, address),
      }),
    }),
    onBatch: makeRosterSeedReceiver({
      callSkill: (...a) => callSkill(...a),
      verifyDeviceSet: deviceSetVerifier,
      selfPubKey: chatId.pubKey,
      forCircle: async (cid) => { const k = await deviceKitFor(cid); return k ? { verifyDeviceSet: k.verify, selfPubKey: k.selfPubKey } : null; },
      // `api` is this agent's surface, composed further down this scope; the handler only runs once it is.
      refreshBindings: (cid) => bindCircleAddressKeysFor({ agent: api, circleId: cid }),
    }),
  };

  hostAgent.register('grantSurface', async ({ parts }) => {
    const d = parts?.[0]?.data ?? {};
    const viewPubKey = typeof d.viewPubKey === 'string' ? d.viewPubKey.trim() : '';
    const ops = Array.isArray(d.ops) ? d.ops.filter((o) => typeof o === 'string' && o.length > 0) : [];
    if (!viewPubKey || ops.length === 0) {
      return [DataPart({ ok: false, error: 'viewPubKey-and-ops-required' })];
    }
    // THE SELF THAT ISSUES IT: the one the act names (the persona the person acts as on Mij, the circle's or the
    // contact's self). A device holding one self issues as it; holding more, a grant naming none is refused — never a
    // silent default, which would issue as the general persona and let the holder link a persona to it.
    const named = typeof d.persona === 'string' && d.persona ? d.persona : null;
    if (named && !personas.has(named)) return [DataPart({ ok: false, error: 'no-such-persona' })];
    const selfId = named ?? (personas.size === 1 ? [...personas.keys()][0] : null);
    if (!selfId) return [DataPart({ ok: false, error: 'self-required' })];
    const grantSet = grantSetFor(selfId);
    if (!grantSet) return [DataPart({ ok: false, error: 'self-cannot-grant' })];
    try {
      await grantSet.ready;
      const expiresIn = (typeof d.expiresInDays === 'number' && d.expiresInDays > 0)
        ? d.expiresInDays * 24 * 60 * 60 * 1000 : undefined;
      const r = await grantSet.grants.grant({
        viewPubKey, ops,
        // `reads` — the sections this view may SEE ({circles, kinds, device}); compiles to its
        // own sealed mirror lane (the "edition"). Omitted → acting only, no lane.
        reads: d.reads ?? null,
        label: typeof d.label === 'string' && d.label.trim() ? d.label.trim() : null,
        ...(expiresIn ? { expiresIn } : {}),
        // the person the screen acts as, when this agent answers for several (a household bot); else its own
        ...(typeof d.actingAs === 'string' && d.actingAs ? { actingAs: d.actingAs } : {}),
        // a toolbox's page: the toolbox its useTool is for (L1049)
        ...(typeof d.toolbox === 'string' && d.toolbox ? { toolbox: d.toolbox } : {}),
      });
      // The lane reconciler runs on the grant hook; surface its honest state: a read grant with
      // the mirror OFF (or no backend) yields no lane until the mirror runs.
      const laneActive = !!r.reads && paramsService.register.valueOf(HISTORY_MIRROR_PARAM_KEY) === true
        && typeof opts.provisionHistoryMirror === 'function' && !!opts.deviceLog;

      // PAIRING: when the grant answers an offer (`nonce`), deliver it to the view — which is
      // reachable at its own pubkey, because that is the address it registered when it made the
      // offer. Best-effort and non-fatal: the grant EXISTS either way (it is in the registry and
      // the door will honour it), so a delivery failure must not read as "pairing failed" when
      // what actually happened is "the tokens have not arrived yet".
      // The delivery STATE, not a boolean. `sendTo` with hold-forward does NOT throw for an
      // unreachable peer — it HOLDS and answers `{held:true}` — so treating "did not throw" as
      // "delivered" reports success for a message the view has never seen. A probe caught exactly
      // that: the owner said delivered:true while the view received nothing. This reads the send's
      // own answer instead, and uses the delivery vocabulary the app already has rather than
      // inventing a second one (`deliveryState.js`: `sent` is the weakest claim there is).
      let delivery = null;
      if (typeof d.nonce === 'string' && d.nonce) {
        try {
          // delivered AS the issuing self (a persona's on its own sockets), so the view learns that self's key only
          const sendAs = selfId === 'default' ? null : (personas.get(selfId)?.chatId?.pubKey ?? null);
          const res = await (opts.deliverConnectionGrant
            ?? ((to, payload) => peerSend(to, payload, { guarantee: 'hold-forward', ...(sendAs ? { sendAs } : {}) })))(
            viewPubKey,
            { subtype: CONNECTION_GRANT_SUBTYPE, nonce: d.nonce, tokens: r.tokens, label: r.label },
          );
          // An injected channel (tests, a shell) that answers nothing has still HANDED IT OVER —
          // which is `sent`, the honest weakest claim, never `delivered`.
          delivery = res?.held === true ? 'held'
            : res?.delivered === true ? 'sent'
              : res === undefined ? 'sent' : (res?.reason ?? 'sent');
        } catch { delivery = 'failed'; }
      }
      // `delivered` is kept as a convenience for the shells, and it is TRUE only for the state that
      // means the view can actually have it — a held grant is not a delivered one.
      return [DataPart({
        ok: true, ...r, laneActive, persona: selfId,
        ...(delivery === null ? {} : { delivery, delivered: delivery === 'sent' }),
      })];
    } catch (e) { return [DataPart({ ok: false, error: e?.message ?? 'grant-failed' })]; }
  }, { visibility: 'private' });   // hands out standing acting authority: owner-only

  hostAgent.register('revokeSurface', async ({ parts }) => {
    const viewPubKey = String(parts?.[0]?.data?.viewPubKey ?? '').trim();
    if (!viewPubKey) return [DataPart({ ok: false, error: 'viewPubKey-required' })];
    // revoked on the lane of the self that issued it (each self's grants are its own)
    let revoked = false;
    for (const set of allGrantSets()) {
      await set.ready;
      if (set.grants.list().some((s) => s.viewPubKey === viewPubKey)) revoked = (await set.grants.revoke(viewPubKey)) || revoked;
    }
    return [DataPart({ ok: true, revoked })];
  }, { visibility: 'private' });

  // Every self's grants, each row naming the self that issued it (Mij shows a grant under its persona).
  hostAgent.register('listSurfaceGrants', async () => {
    const surfaces = [];
    for (const pid of new Set(['default', ...personas.keys()])) {
      const set = grantSetFor(pid);
      if (!set) continue;
      await set.ready;
      for (const s of set.grants.list()) surfaces.push({ ...s, persona: pid });
    }
    return [DataPart({ ok: true, surfaces })];
  }, { visibility: 'private' });

  hostAgent.register('buildEnrollOffer', async ({ parts }) => {
    // The add-a-device OFFER (`onderling-enroll://`) this EXISTING device shows: relay hint +
    // per-circle {id, handle, this device's own per-circle address} — the transport bootstrap the
    // freshly enrolled device consumes after its phrase ceremony. Public by design: no secret and
    // no phrase ride here; holding the offer lets you ask nothing (enrolling IS the phrase).
    const relayUrl = typeof parts?.[0]?.data?.relayUrl === 'string' && parts[0].data.relayUrl ? parts[0].data.relayUrl : null;
    try {
      // the general persona's circles in the clear (never one a persona is joined as: that would tie the persona to the
      // person) — none on a device that does not hold it: whatever circles it is in are its personas'
      const circles = !personas.has('default') ? [] : (await myCircleEntries()).filter(({ id }) => !circlePersonas.has(id)).map(({ id, handle, address, chosenName }) => ({ id, handle, address, ...(chosenName ? { chosenName } : {}) }));
      // the person's personas, SEALED to the phrase (only the device it is typed into can read them, and pick) — each with
      // its circles, so a device given a persona rejoins them as it; with the root resident only (a delegated device runs
      // no persona to offer)
      let personasSealed = null;
      let personaCircles = 0;
      if (ownerRoot) {
        const list = [];
        for (const [pid, rt] of personas) {
          if (pid === 'default') continue;
          let entry = null;
          try { entry = (await agentsRegistryRef?.lookup?.(pid)) ?? null; } catch { entry = null; }
          const name = entry?.name ?? null;
          const pc = [];
          for (const [cid, rec] of Object.entries(circleMembershipsOf(entry ?? {}))) {
            const address = rt?.circleAddressFor?.(cid) ?? null;
            if (address) pc.push({ id: cid, handle: rec?.handle ?? null, address, ...(rec?.chosenName ? { chosenName: rec.chosenName } : {}) });
          }
          personaCircles += pc.length;
          list.push({ id: pid, ...(name ? { name } : {}), circles: pc });
        }
        personasSealed = sealOfferPersonas(ownerRoot, list);
      }
      if (circles.length === 0 && personaCircles === 0) return [DataPart({ ok: false, error: 'no-circles' })];
      // THIS DEVICE, sealed to the phrase (its delegation record per self it runs): the new device shares every circle
      // address with it, so nothing else introduces the two. A device without the recovery seal cannot seal it — it
      // says so instead of showing an offer whose new device could never meet it.
      if (!recoverySealSeed) return [DataPart({ ok: false, error: 'no-recovery-seal' })];
      const ownRecords = {};
      for (const [pid, rt] of personas) if (rt?.enrolledDevice?.record?.pubKey) ownRecords[pid] = rt.enrolledDevice.record;
      const epochs = {};
      for (const [pid, rt] of personas) if (Number.isInteger(rt?.circleRoot?.epoch)) epochs[pid] = rt.circleRoot.epoch;
      const devicesSealed = sealOfferDevices(recoverySealSeed, ownRecords, epochs);
      const uri = encodeEnrollOffer({ relays: relayUrl ? [relayUrl] : [], circles, personasSealed, devicesSealed });
      return [DataPart({ ok: true, uri, circles: circles.length })];
    } catch (e) { return [DataPart({ ok: false, error: e?.message ?? 'offer-failed' })]; }
  }, { visibility: 'private' });   // enumerates the person's circles: owner-only

  // A ceremony that hands this install a NEW identity (enrolling as someone's device, restoring a phrase)
  // leaves the identity it ran under behind at the reload — but that identity's own row in the member map
  // persists with the cache, and the circle fan's no-trail path reads the map. Measured on the first
  // personal box (2026-09-18): the runner had booted once unenrolled, as a throwaway profile, and after
  // the enrolment kept greeting that former self in every circle — three failed deliveries a boot, an
  // address nobody holds. The row is retired here, at the moment the ceremony succeeds and the running
  // identity is known to be the one going away. Best-effort: the map is a display cache, not a record.
  const retireCurrentSelfRow = async () => {
    const bundle = pinboardAgentRef.current?.bundle;
    const members = bundle?.members;
    if (!members || typeof members.removeMember !== 'function') return;
    try {
      await members.removeMember(chatId.pubKey);
      // Both ceremonies end in a reload or a process exit; the cache's debounced save would not make it.
      await bundle.flushLocal?.();
    } catch { /* a stale row is noise, not a failure of the ceremony */ }
  };

  hostAgent.register('enrollDevice', async ({ parts }) => {
    // The ENROLLMENT CEREMONY (add-a-device): the phrase is typed on THIS — the NEW — device,
    // never on one that already has authority. Restore the owner root (the same one
    // implementation both restore doors use) AND write this install's delegation blob, sealed to
    // the restored root. After the reload, boot does the rest by existing machinery: the
    // derivation cutover (per-circle keys from the delegation seed), the registry record
    // self-heal, reopenMemberCircles, and the per-circle boot re-announce that lands this
    // device's addresses in every roster's set. The phrase itself is never persisted.
    const mnemonic = String(parts?.[0]?.data?.mnemonic ?? '').trim();
    // The device's name in the person's OWN device list: the one they typed, else the model this shell reads (the
    // phone's, the browser's) — so their other devices say "Galaxy A33" instead of "another device". It rides the
    // device's delegation, which only the person's own devices read (the own-device sibling carry): a model name among
    // one person's own devices is not a disclosure to anyone else.
    const typed = typeof parts?.[0]?.data?.label === 'string' ? parts[0].data.label.trim() : '';
    let label = typed;
    if (!label && typeof opts.enrolDeviceName === 'function') { try { label = String(opts.enrolDeviceName() ?? '').trim().slice(0, 64); } catch { label = ''; } }
    // the personas the person PICKED for this device (ids from the offer's sealed list) — none: the default only
    const pickedPersonas = (Array.isArray(parts?.[0]?.data?.personas) ? parts[0].data.personas : []).filter((id) => typeof id === 'string' && /^p-[0-9a-f]{12}$/.test(id));
    // the general persona too, unless the person left it off this device (then the first picked is its primary)
    const withDefault = parts?.[0]?.data?.withDefault !== false;
    try {
      // The THROWAWAY self's circle ids, read while its registry is still this device's. The clear that
      // follows on the next boot is named after them, and by then there is no agent to ask.
      let throwawayCircleIds = [];
      try { throwawayCircleIds = circleIdsFrom(await rawPinboard('listMyCircles', {})); }
      catch { /* a registry that cannot be read leaves the named stores to the list's own constants */ }
      // each persona's CURRENT circle-root epoch, from the offer's sealed part (after a re-key it is not 0)
      let epochs = {};
      try { const pendingOffer = opts.enrollOfferStorage ? await pendingEnrollOffer(opts.enrollOfferStorage) : null; epochs = pendingOffer ? openOfferEpochs(pendingOffer, mnemonic) : {}; } catch { epochs = {}; }
      const r = await restoreOwnerRoot({
        mnemonic, rootKeyStore, chatVault: chatVaultBacking, markerVault: ownerRootVault,
        enrollDevice: { ...(label ? { label } : {}) }, throwawayCircleIds, personas: pickedPersonas, withDefault, epochs,
      });
      if (!r.ok) {
        if (r.code === 'no-persona') return [DataPart({ ok: false, outcome: 'no-persona', error: 'no-persona' })];
        const outcome = (r.code === 'invalid' || r.code === 'empty') ? 'invalid-phrase' : 'error';
        return [DataPart({ ok: false, outcome, error: r.detail ?? r.code })];
      }
      await retireCurrentSelfRow();
      // The picked personas' circles, opened now that the phrase is in hand, go into this device's own stashed offer —
      // each tagged with its persona, so the boot's consume rejoins it AS that persona.
      // …and the device the offer was shown on, opened and verified now (the phrase derives each persona's authority):
      // this device shares every circle address with it, so its first boot introduces itself to it at its device address.
      if (opts.enrollOfferStorage) {
        try {
          const pending = await pendingEnrollOffer(opts.enrollOfferStorage);
          if (pending) {
            const widened = pickedPersonas.length ? offerWithPersonaCircles(pending, mnemonic, pickedPersonas) : null;
            const held = [...(withDefault ? ['default'] : []), ...pickedPersonas];
            const introduce = offeredDevicesFor(pending, mnemonic, held);
            if (widened || introduce.length) {
              const parsed = widened ? parseEnrollOffer(widened) : pending;   // the pending offer comes parsed
              if (parsed?.ok) {
                await stashEnrollOffer(opts.enrollOfferStorage, encodeEnrollOffer({
                  relays: parsed.relays, circles: parsed.circles, personasSealed: parsed.personasSealed, devicesSealed: parsed.devicesSealed, introduce,
                }), { keepIntroduce: true });
              }
            }
          }
        } catch (err) { console.warn(`[enrol] the offer's circles and device were not added to the bootstrap: ${err?.message ?? err}`); }
      }
      // …and the shell clears what the THROWAWAY self wrote before it reloads. This install was nobody's until
      // now — it booted unenrolled, with an identity and content of its own — and the ceremony has just replaced
      // the content key those bytes were sealed under. The box has swept them since 2026-09-14; `clearContent`
      // is how web and mobile are told to do the same, on the success path only. The list is
      // `src/v2/enrolForgets.js`; each shell hands only its own storage adapter.
      // No `clearContent` flag: the ceremony has left a `forget-pending` note in the vault and every shell
      // reads it as the first awaited act of its next boot. A flag on this return was reachable only by a
      // caller that paints the flow — the walk, and any direct caller of this op, went straight past it.
      return [DataPart({ ok: true, reloadRequired: true, deviceId: r.deviceId })];
    } catch (e) { return [DataPart({ ok: false, outcome: 'error', error: e?.message ?? 'enroll-failed' })]; }
  }, { visibility: 'private' });   // overwrites the owner root + enrolls: owner-only

  /* ─── The ceremony primitives shared by revokeDevice and replaceDevice ───────────────────────
   * `verifyOwnerPhrase` — the typed phrase is THIS owner's (root custody compares fingerprints; delegation
   * custody re-derives this device's delegation seed). `retireAddresses` — per circle, the self-subject
   * `address-revoke` with the ROOT REVEAL (core ceremonyCommitment.js), fanned to every member, plus the
   * producer-side key rotation when this device holds the circle's producer. `tombstoneDevice` — the
   * registry record flipped (or minted already revoked) and the grants floor closed. */
  let selfEnrolledThisSession = false;   // the revoke ceremony migrated this root-custody device; a reload is pending
  const verifyOwnerPhrase = (mnemonic) => {
    let root;
    try { root = Bootstrap.fromMnemonic(String(mnemonic ?? '').trim()); }
    catch { return { ok: false, outcome: 'invalid-phrase' }; }
    if (ownerRoot) {
      if (root.fingerprint() !== ownerRoot.fingerprint()) return { ok: false, outcome: 'wrong-phrase' };
    } else {
      const rederived = deriveDeviceSeed(root.deriveAgentSeed(custody.profileId), custody.deviceId);
      const held = custodySeed;
      const same = held instanceof Uint8Array && rederived.length === held.length && rederived.every((v, i) => v === held[i]);
      if (!same) return { ok: false, outcome: 'wrong-phrase' };
    }
    return { ok: true, root };
  };
  // THE MIGRATION TO ONE ADDRESS PER PERSONA. A membership from before the switch lists each device's DEVICE-derived
  // address. A device retires only ITS OWN old address — the device holding the root signs the reveal for it; a sibling's
  // old address goes only at that sibling's REQUEST over the own lane, which it makes once it holds the circle root and
  // its persona address is on its row. A device without the root (enrolled before the circle root) never asks: it still
  // speaks only on its device address, which stays until a phrase ceremony hands it the root.
  const OWN_ADDRESS_RETIRE_SUBTYPE = 'own-address-retire';
  /** In `circleId`, this device's old device-derived address when the row still lists it beside the persona's, else null. */
  const oldOwnAddressIn = async (circleId) => {
    const self = personas.get(profileIdOf(circleId));
    if (!self?.circleRoot || !(self.deviceDerivationSeed instanceof Uint8Array)) return null;   // no root: nothing to leave
    const persona = self.circleAddressFor(circleId);
    const old = deriveCircleAddress(self.deviceDerivationSeed, circleId);
    if (old === persona) return null;
    let row = null;
    try {
      const res = await callSkill('pinboard', 'listGroupMembers', { groupId: circleId });
      row = (res?.members ?? []).find((m) => m?.webid === circleSelfRef(circleId)) ?? null;
    } catch { row = null; }
    const onRow = new Set([row?.circleAddress, ...(row?.circleAddresses ?? [])].filter(Boolean));
    // only once the persona's address is on the row: the member is never left without an address there
    return onRow.has(persona) && onRow.has(old) ? old : null;
  };
  /**
   * This device's own old address, in each circle: retired here when the root is resident (the authority's reveal), else
   * asked of the self's devices that hold it (the request names no address — the root device derives it from this
   * device's own record).
   * @param {string[]} circleIds
   * @returns {Promise<{retired: number, asked: number}>}
   */
  const retireDeviceCircleAddresses = async (circleIds = []) => {
    let retired = 0; let asked = 0;
    for (const circleId of Array.isArray(circleIds) ? circleIds : []) {
      const old = await oldOwnAddressIn(circleId);
      if (!old) continue;
      if (ownerRoot) {
        retired += (await retireAddresses({ root: ownerRoot, circleIds: [circleId], addressFor: () => old })).length;
        continue;
      }
      const pid = profileIdOf(circleId);
      for (const d of await deviceSiblingRowsOf(pid).catch(() => [])) {
        try { await sendToSibling(d.address, { subtype: OWN_ADDRESS_RETIRE_SUBTYPE, profileId: pid, circleId }, {}, pid); asked += 1; } catch { /* the next boot asks again */ }
      }
    }
    return { retired, asked };
  };
  /** A sibling asks this ROOT device to retire ITS old device-derived address in a circle: derived here from its own
   *  record (never taken from the request), retired only if the row still lists it beside the persona's. */
  const ownAddressRetireHandler = async (fromAddr, payload) => {
    if (payload?.subtype !== OWN_ADDRESS_RETIRE_SUBTYPE || !ownerRoot) return;
    const pid = typeof payload.profileId === 'string' ? payload.profileId : null;
    const circleId = typeof payload.circleId === 'string' ? payload.circleId : null;
    if (!pid || !circleId || profileIdOf(circleId) !== pid || !personas.has(pid)) return;
    if (!(await deviceSiblingRowsOf(pid)).some((d) => d.address === fromAddr)) return;   // a live device of that self only
    let rec = null;
    try { rec = Object.values(deviceDelegationsOf((await agentsRegistryRef?.lookup?.(pid)) ?? {})).find((r) => r?.pubKey === fromAddr && r.revoked !== true) ?? null; } catch { rec = null; }
    if (!rec?.deviceId) return;
    const old = deriveCircleAddress(deriveDeviceSeed(ownerRoot.deriveAgentSeed(pid), rec.deviceId), circleId);
    let row = null;
    try {
      const res = await callSkill('pinboard', 'listGroupMembers', { groupId: circleId });
      row = (res?.members ?? []).find((m) => m?.webid === circleSelfRef(circleId)) ?? null;
    } catch { row = null; }
    const onRow = new Set([row?.circleAddress, ...(row?.circleAddresses ?? [])].filter(Boolean));
    if (!onRow.has(old) || !onRow.has(personas.get(pid).circleAddressFor(circleId))) return;
    await retireAddresses({ root: ownerRoot, circleIds: [circleId], addressFor: () => old }).catch(() => []);
  };
  const retireAddresses = async ({ root, addressFor, circleIds, includeOwn = false, upToFor = null }) => {
    const revokedIn = [];
    for (const circleId of circleIds) {
      if (typeof membershipEmit !== 'function') break;
      const address = addressFor(circleId);
      // Never retire the address this device presents — except at the one moment it is leaving it
      // (the self-enrol migration, which has already introduced the address it moves to).
      if (!address || (!includeOwn && address === circleAddressFor(circleId))) continue;
      // as the circle's own self: its persona's authority reveals, its persona's ref says it (the default's, by default)
      const me = circleSelfRef(circleId);
      // WHERE THE ADDRESS STOPPED (a re-key of the persona's own address): the hash of its last statement in its author
      // chain, covered by the reveal — it then binds exactly that chain up to it, in any arrival order, and nothing after
      const upTo = typeof upToFor === 'function' ? (upToFor(circleId) ?? null) : null;
      const payloadFacts = upTo ? { upTo } : {};
      const reveal = signCeremonyReveal(root.deriveProfileAuthority(profileIdOf(circleId)), {
        circleId, kind: 'address-revoke', subject: address, authorRef: me, facts: ceremonyRevealFacts({ kind: 'address-revoke', payload: payloadFacts }),
      });
      const stmt = await membershipEmit({
        kind: 'address-revoke', circleId, subject: address,
        payload: { by: me, reveal, ...payloadFacts }, actor: me,
      }).catch(() => null);
      if (stmt) revokedIn.push({ circleId, address });
      // its retirement has left (the fan is awaited): no member is spoken to from it again (speakAsHeard.js)
      if (stmt) speakAsHeard.retired(circleId, address);
      try {
        // the ban is a key-lane statement on the shared circle key: only the point writes it (handed the ADDRESS — public,
        // on the person's own row — never a key)
        if (signsHere(circleId) && !spineOpen(circleId)) await queueOwnSpineAct('key', { op: 'ban', circleId, address });
        else if (signsHere(circleId)) await opts.pinboardControlAgent?.revokeRecipient?.({ groupId: circleId, publicKey: sealingPublicKeyFromNetworkKey(address), policy: 'ban' });
        else await forwardKeyAct({ op: 'ban', circleId, address });
      } catch { /* sealing degrades gracefully — the statement above is the transport island-ing */ }
    }
    return revokedIn;
  };
  const bounded = (p, ms = 3000) => Promise.race([p, new Promise((res) => { setTimeout(res, ms); })]);
  const tombstoneDevices = async ({ root, deviceIds }) => {
    const known = {};
    try {
      const cur = await bounded(agentsRegistryRef?.lookup?.('default'));
      if (!cur) return known;
      let props = cur.properties ?? {};
      for (const deviceId of deviceIds) {
        const rec = deviceDelegationOf(cur, deviceId);
        known[deviceId] = !!rec;
        if (!rec) {
          const revokedSeed = deriveDeviceSeed(root.deriveAgentSeed('default'), deviceId);
          const minted = signDeviceDelegation(root.deriveProfileAuthority('default'), { profileId: 'default', deviceId, pubKey: deviceDelegationPubKey(revokedSeed) });
          props = registrySetDeviceDelegation(props, deviceId, { ...minted, revoked: true, revocation: signDeviceRevocation(root.deriveProfileAuthority('default'), { profileId: 'default', deviceId }) });
        } else if (rec.revoked !== true) {
          props = registrySetDeviceDelegation(props, deviceId, { revoked: true, revocation: signDeviceRevocation(root.deriveProfileAuthority('default'), { profileId: 'default', deviceId }) });
        }
      }
      if (props !== (cur.properties ?? {})) await bounded(agentsRegistryRef.register({ ...cur, properties: props }));
    } catch { /* tombstones are best-effort bookkeeping — the statements are the enforcement */ }
    return known;
  };
  // A RETIRED DEVICE STAYS RETIRED WHEN AN OLD REGISTRY COPY BRINGS IT BACK. The registry copy is the person's own
  // bookkeeping and a pod host can serve an older one (a restore takes it in whole); a circle's membership lane holds the
  // person's own signed `address-revoke`, folded into their row as `retiredAddresses`. A device holding the phrase derives
  // each delegated device's circle address (as the ceremonies do); one the person retired in any of their circles is
  // retired here as well: its tombstone is written back (signed by their authority, which no merge undoes), so every
  // reader of the device map counts it out. The general persona's devices, as the ceremonies retire.
  laneRetiredCheck = async (pid) => {
    if (pid !== primaryId || !ownerRoot) return null;
    const retiredIn = await readLaneRetirements({
      circleIds: async () => Object.keys(await readSelfCircleMemberships()),
      ownRowOf: async (circleId) => ((await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? [])
        .find((m) => m?.webid === circleSelfRef(circleId)) ?? null,
    });
    if (!retiredIn) return null;   // nothing retired on any lane: no address is derived
    const agentSeed = ownerRoot.deriveAgentSeed(pid);
    return async (rec) => {
      if (typeof rec?.deviceId !== 'string' || !rec.deviceId || rec.revoked === true) return false;
      const seed = deriveDeviceSeed(agentSeed, rec.deviceId);
      if (!retiredIn((circleId) => deriveCircleAddress(seed, circleId))) return false;
      console.info('[device-map] a device the person retired on a circle came back with an old registry copy: retired again');
      await tombstoneDevices({ root: ownerRoot, deviceIds: [rec.deviceId] });
      return true;
    };
  };

  /**
   * A FOUNDER ALONE IN THEIR CIRCLE, RESTORED WITHOUT A POD, got its lane back from nobody: no creation, so no founder,
   * and they came back a plain member of their own circle (the Samsung, 2026-12-08). On their alone answer the creation is
   * said again, from this device's address now, ONLY where the file names them admin and the lane holds no creation (a
   * pod or a member that gave the lane back brought the original, and nothing is said). The founder gate takes it as it
   * takes a new circle's (no admissions here), and every later joiner folds the same. Was the answer false (someone holds
   * the original lane), the same person's creation adds no one: the founder set is that person either way.
   */
  const resayCreationIfLost = async (circleId) => {
    try {
      if (typeof membershipEmit !== 'function' || typeof membershipRead !== 'function') return;
      const raw = await hostVault.get(RESTORE_ALONE_ADMIN_KEY);
      const { bodies } = await membershipRead(circleId);
      if (!saysCreationAgain(circleId, { aloneAdmin: raw ? JSON.parse(raw) : [], laneStatements: bodies ?? [] })) return;
      const from = circleSelfRef(circleId);
      const a = { groupId: circleId };
      try {
        a.circleAddress = circleAddressFor(circleId);
        const proof = signCircleLinkFromSeed(circleSeedFor(circleId), circleId, circleId, a.circleAddress, from);
        if (proof) a.circleAddressProof = proof;
      } catch { /* unproven: the row keeps the address the trail has */ }
      try { const h = (await rawPinboard('whoAmI', {}))?.handle; if (typeof h === 'string' && h.trim()) a.peerDisplay = h.trim(); } catch { /* nameless */ }
      // THE SAME CREATION: the facts the file kept (the nonce, the first person key), so it still gives the circle's id;
      // the person key now may be a later version, and a fresh nonce would make another id
      let founding = null;
      try { const raw = await hostVault.get(RESTORE_FOUNDINGS_KEY); founding = (raw ? JSON.parse(raw) : {})?.[circleId] ?? null; } catch { founding = null; }
      if (founding?.founder === from) pendingFoundings.set(circleId, { founder: from, nonce: founding.nonce });
      const pairFor = founding?.founder === from
        ? (cid) => { const p = personaOf(cid); const id = p === persona ? chatId : p.chatId; return id ? signJoinPair(id, { circleId: cid, commitment: ceremonyCommitmentFor(cid), personKey: founding.personKey, nonce: founding.nonce }) : null; }
        : joinPairFor;
      await membershipEmit(creationStatement(pairFor, a, from));
      console.info(`[restore] the creation of ${circleId} said again: alone, the file names this person admin, the lane held none`);
    } catch (err) { console.warn(`[restore] the creation of ${circleId} was not said again: ${err?.message ?? err}`); }
  };
  /** The circles the last recovery file listed with only this person (RESTORE_ALONE_KEY); none when unreadable. */
  const restoreAloneOffer = async () => {
    try { const raw = await hostVault.get(RESTORE_ALONE_KEY); const v = raw ? JSON.parse(raw) : []; return Array.isArray(v) ? v.filter((c) => typeof c === 'string' && c) : []; }
    catch { return []; }
  };
  /**
   * THE PERSON SAYS THEY WERE ALONE IN THESE CIRCLES (the retire's finish screen, one tap): nobody can ever answer the
   * restore's hold for a circle with no pod and no other member, so the person's word lifts it there, for exactly the
   * circle named (one per call: the screen calls it for each circle it proposed, a slash names one). Each must be one the recovery file listed with only this person AND still held (a member who answered
   * meanwhile freed it already, and that answer is the better one); any other is refused with its reason.
   */
  hostAgent.register('confirmAloneInCircles', async ({ parts }) => {
    const one = parts?.[0]?.data?.circleId;
    const asked = typeof one === 'string' && one ? [one] : [];
    if (!asked.length) return [DataPart({ ok: false, error: 'circleId-required' })];
    const offered = new Set(await restoreAloneOffer());
    const lanes = [membershipRail?.entryKind, keyRail?.entryKind].filter(Boolean);
    const lifted = [];
    const refused = [];
    for (const circleId of asked) {
      if (!offered.has(circleId)) { refused.push({ circleId, reason: 'not-on-the-file-list' }); continue; }
      if (!(await restoreHold.heldOf([circleId], lanes)).length) { refused.push({ circleId, reason: 'not-held' }); continue; }
      if (restoreHold.answerAlone(circleId)) lifted.push(circleId);
      else refused.push({ circleId, reason: 'not-held' });
    }
    for (const circleId of lifted) await resayCreationIfLost(circleId);
    return [DataPart({ ok: lifted.length > 0, lifted, refused })];
  }, { visibility: 'private' });
  hostAgent.register('replaceDevice', async ({ parts }) => {
    // THE REPLACE CEREMONY (one ceremony for both restore intents): this — the NEW — device, restored
    // with the phrase and holding the registry again, retires every other device the registry lists,
    // plus the first device (its id derives from the root, so it needs no record), in every circle it belongs to. Before
    // each retirement it unwraps the group-key chain with the retired device's re-derived sealing key and
    // keeps the raw keys in the history sidecar, so sealed history opens here with nobody else online.
    // Where this device is an admin, the circle's group key is then rotated to the survivors (this device
    // included) through the key lane, so a walked-away phone cannot read what comes next. The wizard's
    // question (broken or stolen) decides what the screen says, never what this ceremony does.
    const check = verifyOwnerPhrase(parts?.[0]?.data?.mnemonic);
    // every refusal says so in the log (codes and counts only: no phrase, no address): the screen's line alone left a
    // failed retire with nothing to read (seen 2026-12-03 on a restored phone)
    if (!check.ok) { console.info(`[replace-device] refused: ${check.outcome}`); return [DataPart({ ok: false, outcome: check.outcome, error: check.outcome })]; }
    // every step below is the GENERAL persona's (its devices, retired in its circles): a device without it does none
    if (!personas.has('default')) { console.info('[replace-device] refused: no-general-persona'); return [DataPart({ ok: false, outcome: 'no-general-persona', error: 'no-general-persona' })]; }
    const { root } = check;
    const profileSeed = root.deriveAgentSeed('default');
    const myDeviceId = enrolledDevice?.deviceId ?? custody.deviceId ?? null;
    try {
      // The retired derivation roots: every other device on the registry, and the profile seed itself when
      // this device does not derive from it (the unenrolled first device's addresses).
      const retired = [];
      try {
        const cur = await bounded(agentsRegistryRef?.lookup?.('default'));
        for (const [deviceId, rec] of Object.entries(deviceDelegationsOf(cur))) {
          if (deviceId === myDeviceId || rec?.revoked === true) continue;
          retired.push({ deviceId, seed: deriveDeviceSeed(profileSeed, deviceId) });
        }
      } catch { /* no registry → only the profile address can be retired */ }
      // The FIRST device (its id derives from the root — identity/deviceDelegation.js): retired by derivation even
      // when this device never saw its registry record, exactly as its profile-derived address used to be.
      // its WIRE id: the first device shows (and derives its seed from) the persona-keyed id of its root-derived one
      const firstId = wireDeviceId(profileSeed, firstDeviceIdFor(root));
      if (myDeviceId !== firstId && !retired.some((r) => r.deviceId === firstId)) {
        retired.push({ deviceId: firstId, seed: deriveDeviceSeed(profileSeed, firstId) });
      }

      const circleIds = Object.keys(await readSelfCircleMemberships().catch(() => ({})))
        .concat(Array.isArray(parts?.[0]?.data?.circleIds) ? parts[0].data.circleIds : []);
      const circles = [...new Set(circleIds)];
      // THE RESTORE'S HOLD: a retire chains every revoke (and every rotation) from the retired and the own addresses'
      // heads, which this device holds only once its history answered. Not half done: while held, nothing is signed
      // and the ceremony says why; it is run again once the history is here (restoreHold.js).
      // What does not chain goes at once: the registry tombstones, signed by the profile authority, are no circle
      // statement, cannot fork, and a merge never undoes them, so the person's own devices and helpers refuse the old
      // devices from now (the own-devices grants, an enrol offer). The circles still count them until the revokes land.
      const signedLanes = [membershipRail?.entryKind, keyRail?.entryKind].filter(Boolean);
      if ((await restoreHold.heldOf(circles, signedLanes)).length) {
        const tombstoned = await tombstoneDevices({ root, deviceIds: retired.map((r) => r.deviceId).filter(Boolean) });
        const still = await awaitRestoreAnswers(circles, signedLanes, { root });
        if (still.length) {
          console.info(`[replace-device] refused: ${HISTORY_LOADING} (${still.length} circle(s) whose history did not answer)`);
          // the held circles by name, for the finish screen's own line (the one name read: listMyCircles' names)
          let names = {};
          try { names = (await callSkill('pinboard', 'listMyCircles', {}))?.names ?? {}; } catch { names = {}; }
          const heldCircles = still.map((id) => ({ id, name: typeof names[id] === 'string' && names[id] ? names[id] : null }));
          // of those, the ones the recovery file lists with only this person: the screen proposes them (one tap lifts them)
          const offered = new Set(await restoreAloneOffer());
          const aloneCircles = heldCircles.filter((c) => offered.has(c.id));
          // no connection point on this device (none set yet after the restore): the others cannot reach it, so the screen
          // says why
          const noConnectionPoint = !hasConnectionPointFor(primaryId);
          await markRetirePending(true);   // Today says so until a retire goes through
          return [DataPart({ ok: false, outcome: HISTORY_LOADING, error: HISTORY_LOADING, held: still.length, heldCircles, aloneCircles, noConnectionPoint, tombstoned: Object.keys(tombstoned) })];
        }
      }
      let historyKeys = 0;
      // 1. absorb: what the retired devices could open with a DERIVABLE key, this device now holds. Two
      //    key families derive from the phrase: a device's per-circle address key, and the profile's chat
      //    identity (one per person). A group key wrapped only to an old device's random per-circle vault
      //    key is not derivable — that one needs an admin's re-grant.
      for (const { seed } of retired) {
        for (const circleId of circles) {
          try {
            const events = await keyEventsFromRail(keyRail, circleId);
            if (!events.length) continue;
            const openers = [];
            try { openers.push((await circleIdentity(seed, circleId, new VaultMemory())).sharedCopyOpener(deviceSharedCopyOpener)); } catch { /* no address key */ }
            try { openers.push((await AgentIdentity.fromSeed(profileSeed, new VaultMemory())).sharedCopyOpener(deviceSharedCopyOpener)); } catch { /* no profile key */ }
            for (const opener of openers) {
              historyKeys += await absorbHistoryKeys(circleId, readKeyChain(events, { groupId: circleId, opener }));
            }
          } catch { /* a circle with no chain, or a key this seed never held — nothing to absorb */ }
        }
      }
      // 2. rotate where this device is an admin — BEFORE the retirement: a statement's binding is re-read
      //    against the roster, so the chain the old address established must be folded while that address
      //    still binds. The next version goes to the survivors, this device included, never to a retired key.
      const rotated = [];
      const retiredSealingFor = (circleId) => new Set(retired.map(({ seed }) => sealingPublicKeyFromNetworkKey(deriveCircleAddress(seed, circleId))));
      for (const circleId of circles) {
        try {
          // the rotation is a key-lane statement on the shared circle key: only the point writes it — handed the ADDRESSES
          // to drop (public, on the person's own row), never a key
          if (!signsHere(circleId)) {
            const f = await forwardKeyAct({ op: 'rotate', circleId, exclude: retired.map(({ seed }) => deriveCircleAddress(seed, circleId)) });
            if (f) rotated.push({ circleId, forwarded: true });
            continue;
          }
          const done = await rotateCircleExcluding(circleId, retiredSealingFor(circleId));
          if (done) rotated.push(done);
        } catch { /* rotation is best-effort per circle — the retirement statements are the enforcement */ }
      }
      // 3. retire: the root-revealed address-revoke, per circle, per retired root
      const retiredAddresses = [];
      for (const { seed } of retired) {
        retiredAddresses.push(...await retireAddresses({ root, circleIds: circles, addressFor: (cid) => deriveCircleAddress(seed, cid) }));
      }
      // 4. tombstone the registry records
      const known = await tombstoneDevices({ root, deviceIds: retired.map((r) => r.deviceId).filter(Boolean) });
      // 5. RE-KEY — every other device is gone (the point among them: this device claims it), full ones included, and those held the persona's circle root: the persona
      //    moves to the next epoch (the tombstones above are written first, so the hand-over reaches no retired device)
      //    EVERY persona this device holds the root of: a replace retires every other device, so a lost device of a second
      //    persona would otherwise keep acting as it in all its circles. Each persona re-keys in its own circles and claims
      //    its own point; its next root goes only to its own live devices (none: they are all retired here).
      let held = circles;
      try {
        const mine = ((await callSkill('pinboard', 'listMyCircles', {}))?.circles ?? []).map((c) => (typeof c === 'string' ? c : (c?.groupId ?? c?.id)));
        held = [...new Set([...circles, ...mine].filter((c) => typeof c === 'string' && c))];
      } catch { /* the general persona's circles at least */ }
      const rekeys = {};
      for (const [pid, rt] of personas) {
        if (!rt?.circleRoot) continue;
        // every OTHER device under this persona is tombstoned FIRST (the general persona's are above): the hand-over that
        // follows goes to this persona's live devices, and a retired one must not be among them
        if (pid !== 'default') {
          try {
            const entry = await bounded(agentsRegistryRef?.lookup?.(pid));
            if (entry) {
              const mine = deviceIdIn(pid);
              let props = entry.properties ?? {};
              for (const [devId, rec] of Object.entries(deviceDelegationsOf(entry))) {
                if (devId === mine || rec?.revoked === true) continue;
                props = registrySetDeviceDelegation(props, devId, { revoked: true, revocation: signDeviceRevocation(root.deriveProfileAuthority(pid), { profileId: pid, deviceId: devId }) });
              }
              if (props !== (entry.properties ?? {})) { await bounded(agentsRegistryRef.register({ ...entry, properties: props })); deviceRowsMemo.clear(); }
            }
          } catch (err) { console.warn(`[ceremony] a persona's other devices were not tombstoned before its re-key: ${err?.message ?? err}`); }
        }
        rekeys[pid] = await rekeyPersona({ root, pid, circleIds: held.filter((c) => pidOf(c) === pid), claimPoint: true })
          .catch((err) => ({ ok: false, reason: err?.message ?? 'rekey-failed' }));
      }
      const rekey = rekeys[primaryId] ?? null;
      const personaRekeys = Object.fromEntries(Object.entries(rekeys).filter(([pid]) => pid !== primaryId));
      await markRetirePending(false);
      return [DataPart({
        ok: true, outcome: 'ok',
        retiredDevices: retired.map((r) => r.deviceId).filter(Boolean),
        firstDeviceRetired: retired.some((r) => r.deviceId === firstId),
        retiredIn: retiredAddresses, circles: retiredAddresses.length, historyKeys, rotated, known,
        ...(rekey ? { rekey } : {}),
        ...(Object.keys(personaRekeys).length ? { personaRekeys } : {}),
      })];
    } catch (e) { console.warn(`[replace-device] refused: error: ${e?.message ?? e}`); return [DataPart({ ok: false, outcome: 'error', error: e?.message ?? 'replace-failed' })]; }
  }, { visibility: 'private' });   // retires every other device of this person: owner-only, phrase-proven

  // THE FULL-DEVICE RE-KEY. Every full device of a persona holds its circle root and presents its address, so a revoked
  // full device could still sign and open as the person: retiring the device's own derived addresses does not touch it.
  // The ceremony — root in hand — moves the persona to the next epoch: it introduces the new address in every circle
  // while the old one still binds, switches this device to the new root, rotates the group key past the old address,
  // and retires it. Spine acts like any other: on a point that has not caught up they wait; on a device that is not the
  // point they go to it. If the revoked device IS the point, the point moves here first.
  const circleRootMovedListeners = new Set();
  // a persona's NKN seed follows its circle root: a moved root reopens its client at the new address (the card follows)
  // never awaited: a re-key does not wait for an NKN start (the follower reopens on its own)
  circleRootMovedListeners.add(() => { nknFollow?.refresh().catch(() => {}); });
  // THE HAND-OVER of the next circle root to the person's SURVIVING full devices: sent only to the device addresses live
  // on the device map at that moment (the revoked device's tombstone is written before the re-key starts, so it is not
  // among them), over the own-devices lane, held for a device that is away. Each carries, per circle, the root's own
  // reveal for the new address there — a survivor takes the root only when one verifies against its own self's commitment.
  const CIRCLE_ROOT_SUBTYPE = 'own-circle-root';
  const handOverCircleRoot = async ({ root, profileId, epoch, seed, circleIds }) => {
    const proofs = [];
    for (const c of circleIds) {
      try {
        proofs.push({ circleId: c, reveal: signCeremonyReveal(root.deriveProfileAuthority(profileId), {
          circleId: c, kind: CIRCLE_ROOT_SUBTYPE, subject: deriveCircleAddress(seed, c), authorRef: circleSelfRef(c), facts: String(epoch),
        }) });
      } catch { /* that circle cannot vouch; another may */ }
    }
    if (!proofs.length) return { handed: 0 };
    deviceRowsMemo.clear();
    let live = [];
    try { live = (await deviceSiblingRowsOf(profileId)).map((d) => d.address).filter(Boolean); } catch { live = []; }
    let handed = 0;
    for (const to of live) {
      try {
        await sendToSibling(to, { subtype: CIRCLE_ROOT_SUBTYPE, profileId, epoch, seed: b64encode(seed), proofs }, { guarantee: 'hold-forward' }, profileId);
        handed += 1;
      } catch { /* held or lost: that device keeps the old root and is refused at it until a phrase ceremony */ }
    }
    return { handed, to: live.length };
  };
  /** A SURVIVOR takes the next circle root: from a live device of this self, an epoch above its own, and only when the
   *  root's reveal for the new address verifies against this self's ceremony commitment (derived here from the persona's
   *  authority — only the phrase can sign a reveal that verifies). */
  /** A persona's circle root moves: each of its circles is held for sealing at the key version this device's key lane
   *  shows now, the one the address it leaves holds, and the hold is taken back when the move did not happen
   *  (sealHold.js). A circle with no key chain here has nothing to hold. */
  const moveCircleRootHeld = async (pid, known, move) => {
    // EVERY circle of the persona moves with its root (the switch drops every per-circle address), not only the ones
    // the caller names: a circle whose introduction threw, or one a hand-over carried no proof for, moves all the same
    let all = [];
    try { all = circleIdsFrom(await callSkill('pinboard', 'listMyCircles', {})).filter((c) => pidOf(c) === pid); }
    catch (err) { console.warn(`[keys] the circles of ${pid} could not be listed for the seal hold: ${err?.message ?? err}`); }
    const entries = [];
    for (const c of new Set([...all, ...(Array.isArray(known) ? known : [])])) {
      if (!keyRail) break;   // no key lane on this device: it holds no chain to seal under
      // the hold's number is the version the address being LEFT holds, not the highest stored: a surviving device can
      // store the rotation (wrapped to the new address only) before it switches, and held at that it would never seal
      try {
        const leaving = circleAddressFor(c);
        const events = await keyEventsFromRail(keyRail, c);
        const version = highestVersionHeldBy(events, leaving ? sealingPublicKeyFromNetworkKey(leaving) : null);
        // a chain is stored and no version of it names the address being left: no hold can be set, and that is said
        if (!version && events.length) console.warn(`[keys] ${String(c).slice(0, 12)}: no stored key version names the address this device leaves; the circle is NOT held for sealing`);
        entries.push({ circleId: c, version, left: leaving ?? null });
      }
      catch (err) { console.warn(`[keys] ${String(c).slice(0, 12)}: the seal hold at the address move was not set: ${err?.message ?? err}`); }
    }
    return sealHold.heldMove(entries, move);
  };
  /** A circle held for sealing, with nothing newer stored yet, asks its key lane from own devices, then members. */
  const askHeldKeyLane = async (circleId) => {
    const above = sealHold.heldAbove(circleId);
    if (above === null || !keyRail || typeof spineCatchUpRef.current !== 'function') return false;
    if (highestKeyVersion(await keyEventsFromRail(keyRail, circleId)) > above) return false;
    let own = [];
    try { own = (await deviceSiblingRowsOf(pidOf(circleId))).map((d) => d.address).filter(Boolean); } catch { own = []; }
    await spineCatchUpRef.current(circleId, { own, only: 'key' });
    return true;
  };
  /** The rotate act past addresses this device left in a circle, by where this device stands: the point's own act when
   *  it is not the point (the forwarder keeps and re-sends it), queued behind the catch-up when its circle is closed,
   *  otherwise run here. Null when there was nothing to do. */
  const rotatePastLeft = async (c, exclude) => {
    if (!signsHere(c)) return (await forwardKeyAct({ op: 'rotate', circleId: c, exclude })) ? { circleId: c, forwarded: true } : null;
    if (!spineOpen(c)) { await queueOwnSpineAct('key', { op: 'rotate', circleId: c, exclude }); return { circleId: c, waiting: true }; }
    return rotatePastOwnOld(c, exclude);
  };
  // A HELD CIRCLE WHOSE ROTATION DID NOT COME (sealHold.js): the hold refuses every seal until a newer key version is
  // stored, and the rotation that brings it can be missing: the circle's introduction threw at the re-key (it is not in
  // the rotate loop, yet its address moved with the root), or the rotation itself failed. So the same rotate act is
  // tried again, when a seal was refused by the hold and at this agent's start. One try per circle at a time; a rotate
  // act that already waits in the outbox is not doubled.
  const heldRotationTries = new Map();   // circleId → the try in flight
  // A HELD CIRCLE'S KEY LANE IS ASKED AGAIN: a key statement the new address signed can reach a surviving device before
  // it switched root (its roster does not carry the new address yet) and is refused, and a refused statement is not
  // kept. So the circle's lanes are asked once more, from this person's own devices first (the one that re-keyed holds
  // them) and then the members, by the ask a point's catch-up makes: after a root switch, and before a device that
  // does not sign here asks the point for another rotation.
  const heldPulled = new Set();   // circles whose lanes were pulled for a hold since this agent started
  const pullHeldCircle = async (circleId) => {
    const asked = await askHeldKeyLane(circleId).catch(() => false);
    if (asked) heldPulled.add(circleId);
    return asked;
  };
  /**
   * THE INTRODUCTION TRIED AGAIN, before the rotation is: a circle whose introduction threw at the re-key moved with the
   * root all the same, so its members do not know the address the rotation would be signed from. Asked of this device's
   * own row: the address it presents is not on it, and one it left is not retired there (a left address that was retired
   * was introduced past, by whichever device re-keyed). A bare row counts: a founder's own names no address at first. Live announce only: a lane statement is signed by the new
   * address, which no member admits yet. It throws when nothing went out, so the caller does not rotate either.
   * NOT DONE HERE: the left address is not retired (that takes the phrase, which a later try does not have).
   */
  const introduceLeftAgain = async (circleId, leftHere) => {
    const here = circleAddressFor(circleId);
    const rows = (await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? [];
    const live = (m) => [m?.circleAddress, ...(m?.circleAddresses ?? [])].filter(Boolean);
    const mine = rows.find((m) => m?.webid === circleSelfRef(circleId));
    const retired = new Set((mine?.retiredAddresses ?? []).map((x) => x?.address));
    const from = leftHere.filter((a) => !retired.has(a)).at(-1);
    if (!mine || !from || live(mine).includes(here)) return false;
    const ann = currentAddressAnnouncement(circleId);
    if (!ann) throw new Error('the address presented here could not be proven');
    installCircleSigningIdentities({
      circleIds: [circleId], circleAddressFor, circleIdentityFor, registerSelfIdentity: registerCircleSelf,
      onFailed: (cid) => console.warn(`[ceremony] no per-circle signing identity for ${cid} at the second introduction`),
    });
    // every member admits the left address and no other, whether or not it wrote to this device since the start
    speakAsHeard.moved(circleId, from);
    for (const m of rows) { if (m !== mine) for (const a of live(m)) speakAsHeard.heard(circleId, a, from); }
    const said = await callSkill('pinboard', 'broadcastCircleAddresses', { groupId: circleId, announcements: [ann] });
    if (said?.error) throw new Error(`the next address was not announced: ${said.error}`);
    await callSkill('pinboard', 'recordCircleAddressAnnouncement', {
      groupId: circleId, memberWebid: ann.memberWebid, circleAddress: ann.circleAddress, circleAddressProof: ann.circleAddressProof,
      primary: true,
    });
    const epoch = personas.get(pidOf(circleId))?.circleRoot?.epoch;
    await Promise.all([...circleRootMovedListeners].map(async (fn) => { try { await fn({ epoch, circleIds: [circleId] }); } catch { /* a shell's re-registration is best-effort */ } }));
    return true;
  };
  const retryHeldRotation = (circleId) => {
    if (typeof circleId !== 'string' || !circleId) return Promise.resolve({ tried: false, reason: 'no-circle' });
    if (heldRotationTries.has(circleId)) return heldRotationTries.get(circleId);
    const run = (async () => {
      const above = sealHold.heldAbove(circleId);
      if (above === null || !keyRail) return { tried: false, reason: 'not-held' };
      if (highestKeyVersion(await keyEventsFromRail(keyRail, circleId)) > above) return { tried: false, reason: 'rotated' };
      const here = circleAddressFor(circleId);
      const exclude = sealHold.leftIn(circleId).filter((a) => a !== here);
      if (!exclude.length) return { tried: false, reason: 'no-left-address' };
      // a device that does not sign here first asks for what it may have missed; the point is asked to rotate only
      // when a pull was already made and the circle is still held
      if (!signsHere(circleId) && !heldPulled.has(circleId) && await pullHeldCircle(circleId)) return { tried: false, reason: 'pulled' };
      await loadSpineOutbox();
      if ([...spineOutbox.values()].some((e) => e.lane === 'key' && e.act?.op === 'rotate' && e.act?.circleId === circleId && !e.ackedHash)) {
        Promise.resolve(resendSpineOutboxRef.current?.()).catch(() => {});   // it waits already: nudged, not doubled
        return { tried: false, reason: 'waits-in-the-outbox' };
      }
      await introduceLeftAgain(circleId, exclude);
      return { tried: true, done: await rotatePastLeft(circleId, exclude) };
    })().catch((err) => {
      console.warn(`[keys] ${String(circleId).slice(0, 12)}: the rotation past the left address was tried again and failed: ${err?.message ?? err}`);
      return { tried: true, error: err?.message ?? String(err) };
    }).finally(() => { heldRotationTries.delete(circleId); });
    heldRotationTries.set(circleId, run);
    return run;
  };
  /** Every circle with a hold record: its rotation is tried again where none is stored yet (this agent's start). */
  const retryHeldRotations = async () => {
    const out = [];
    for (const c of sealHold.circles()) out.push({ circleId: c, ...(await retryHeldRotation(c)) });
    return out;
  };
  const takeCircleRoot = async (fromAddr, payload, switched) => {
    if (payload?.subtype !== CIRCLE_ROOT_SUBTYPE) return;
    const pid = typeof payload.profileId === 'string' ? payload.profileId : null;
    const rt = pid ? personas.get(pid) : null;
    if (!rt?.circleRoot || typeof rt.switchCircleRoot !== 'function') return;
    if (!Number.isInteger(payload.epoch) || payload.epoch <= rt.circleRoot.epoch) return;
    if (!(await deviceSiblingRowsOf(pid)).some((d) => d.address === fromAddr)) return;
    let seed = null;
    try { seed = b64decode(payload.seed); } catch { seed = null; }
    if (!(seed instanceof Uint8Array) || seed.length !== 32) return;
    let vouched = false;
    const moved = [];
    for (const pr of Array.isArray(payload.proofs) ? payload.proofs : []) {
      if (typeof pr?.circleId !== 'string' || (circlePersonas.get(pr.circleId) ?? primaryId) !== pid) continue;
      const me = circleSelfRef(pr.circleId);
      // the commitment this device derives for its own self (the persona's authority, which it holds) — not a roster row,
      // which may not carry one for this device's own self
      const commitment = ceremonyCommitmentFor(pr.circleId);
      if (commitment && verifyCeremonyReveal(pr.reveal, {
        circleId: pr.circleId, kind: CIRCLE_ROOT_SUBTYPE, subject: deriveCircleAddress(seed, pr.circleId), authorRef: me,
        commitment, facts: String(payload.epoch), nonce: ownCeremonyNonceFor(pr.circleId),
      })) { vouched = true; moved.push(pr.circleId); }
    }
    if (!vouched) { console.warn(`[circle-root] a next root from ${String(fromAddr).slice(0, 8)}… was not vouched for by any circle here — kept the current one`); return; }
    // held before the move: this device seals nothing in the persona's circles until the rotation reaches it
    if (!(await moveCircleRootHeld(pid, moved, () => rt.switchCircleRoot({ epoch: payload.epoch, seed })))) return;
    try {
      installCircleSigningIdentities({
        circleIds: moved, circleAddressFor, circleIdentityFor,
        registerSelfIdentity: registerCircleSelf,
        onFailed: (cid) => console.warn(`[circle-root] no per-circle signing identity for ${cid} after the hand-over`),
      });
    } catch { /* the next boot installs them */ }
    switched();   // this device presents the new address: what waited for the take (the key lane's ingest) goes on
    await Promise.all([...circleRootMovedListeners].map(async (fn) => { try { await fn({ epoch: payload.epoch, circleIds: moved }); } catch { /* best-effort */ } }));
    // WHAT THE NEW ADDRESS SIGNED MAY HAVE BEEN REFUSED HERE BEFORE THE SWITCH: a re-key run on a device that was not
    // caught up says the next address by the live announce only, so this device's roster did not carry it, and a refused
    // key statement is not kept. A circle still held asks its key lane again, from this person's own devices first
    // (the one that re-keyed holds it), by the one-lane form of the ask a point's catch-up makes. Every held circle
    // of the persona, the set the hold covers, not only the ones the hand-over carried a proof for.
    for (const c of sealHold.circles().filter((x) => pidOf(x) === pid)) { pullHeldCircle(c).catch(() => {}); }
    // the rotations that waited for this root run now (the point presents the new address, so the old one is past)
    for (const act of rotatesAwaitingRoot.splice(0)) { try { await keyActOnPoint(act); } catch { /* the forwarder re-sends */ } }
    console.info(`[circle-root] took the next circle root (epoch ${payload.epoch}) for ${moved.length} circle(s)`);
  };
  /** The hand-over of a next circle root, taken: while it is in flight the key lane's ingest waits (`circleRootTake`),
   *  from the moment the message is here until this device has switched, or gave the take up. */
  const circleRootHandler = async (fromAddr, payload) => {
    if (payload?.subtype !== CIRCLE_ROOT_SUBTYPE) return;
    let open = () => {};
    const gate = new Promise((res) => { open = res; });
    const earlier = circleRootTake.current;
    circleRootTake.current = Promise.all([earlier, gate]).then(() => {});
    try { await takeCircleRoot(fromAddr, payload, open); } finally { open(); }
  };
  /** The last statement an address signed on this device's membership lane (its author chain's tip), or null. */
  const authorChainTip = (circleId, address) => {
    try {
      const mine = (membershipRail?.storedStatements?.(circleId) ?? []).map((x) => x?.body).filter((b) => b?.author === address && typeof b.hash === 'string');
      if (!mine.length) return null;
      const named = new Set(mine.map((b) => b.parentHash).filter(Boolean));
      const tips = mine.filter((b) => !named.has(b.hash));
      return tips.length === 1 ? tips[0].hash : null;   // a forked chain has no single place it stopped
    } catch { return null; }
  };
  const CIRCLE_ROOT_EPOCH_BOUND = 16;
  /** The highest circle-root epoch this self's rows show in these circles (live or retired), or -1. */
  const highestEpochOnRows = async (profileSeed, circles) => {
    let hi = -1;
    for (const c of circles) {
      let row = null;
      try { row = ((await callSkill('pinboard', 'listGroupMembers', { groupId: c }))?.members ?? []).find((m) => (m.webid ?? m.addr ?? m.ref) === circleSelfRef(c)) ?? null; } catch { row = null; }
      const seen = new Set([row?.circleAddress, ...(row?.circleAddresses ?? []), ...(row?.retiredAddresses ?? []).map((r) => r?.address)].filter(Boolean));
      if (!seen.size) continue;
      for (let e = CIRCLE_ROOT_EPOCH_BOUND; e > hi; e -= 1) {
        if (seen.has(deriveCircleAddress(deriveCircleRoot(profileSeed, e), c))) { hi = e; break; }
      }
    }
    return hi;
  };
  /** The epochs this self's own rows show live in these circles, a row's primary first (the file's rosters carry that
   *  one; a device that came back announces its own address on the row, so the members' can stand behind it). */
  const liveEpochsOnRows = async (profileSeed, circles) => {
    const out = new Set();
    for (const c of circles) {
      let row = null;
      try { row = ((await callSkill('pinboard', 'listGroupMembers', { groupId: c }))?.members ?? []).find((m) => (m.webid ?? m.addr ?? m.ref) === circleSelfRef(c)) ?? null; } catch { row = null; }
      for (const address of new Set([row?.circleAddress, ...(row?.circleAddresses ?? [])].filter(Boolean))) {
        for (let e = 0; e <= CIRCLE_ROOT_EPOCH_BOUND; e += 1) {
          if (deriveCircleAddress(deriveCircleRoot(profileSeed, e), c) === address) { out.add(e); break; }
        }
      }
    }
    return [...out];
  };
  /** A RESTORED DEVICE FINDS THE EPOCH ITS MEMBERS HOLD (restoreEpochSeek.js). Only in a ceremony: the later epochs'
   *  roots derive from the phrase, which a restored device does not keep. Per persona, the held circles that have another
   *  member are asked from each later epoch in turn; the device speaks and listens there while it asks. */
  const epochSeeking = new Map();   // pid → the running seek, one at a time
  const epochSeekExhaustedAt = new Map();   // pid → when a seek last found no epoch (RESTORE_EPOCH_SEEK_AGAIN_MS)
  seekMembersEpoch = async (heldCircles, root) => {
    if (restoreHold.status().held !== true || typeof root?.deriveAgentSeed !== 'function') return false;
    const byPersona = new Map();
    for (const c of heldCircles) {
      let rows = null;
      try { rows = (await callSkill('pinboard', 'listGroupMembers', { groupId: c }))?.members; } catch { rows = null; }
      const me = circleSelfRef(c);
      if (!Array.isArray(rows) || !rows.some((r) => { const id = r?.webid ?? r?.addr ?? r?.ref ?? null; return id && id !== me; })) continue;
      const pid = pidOf(c);
      byPersona.set(pid, [...(byPersona.get(pid) ?? []), c]);
    }
    let kept = false;
    for (const [pid, circles] of byPersona) {
      const rt = personas.get(pid);
      if (!rt?.circleRoot || typeof rt.switchCircleRoot !== 'function') continue;
      if (!epochSeeking.has(pid) && Date.now() - (epochSeekExhaustedAt.get(pid) ?? -Infinity) < RESTORE_EPOCH_SEEK_AGAIN_MS) continue;
      const profileSeed = root.deriveAgentSeed(pid);
      const mine = new Set(circles);
      // the move is persona-wide: every circle of the persona speaks from the new epoch, a lifted one too (alone, founded)
      let all = [];
      try { all = circleIdsFrom(await callSkill('pinboard', 'listMyCircles', {})).filter((c) => pidOf(c) === pid); } catch { all = []; }
      const moved = [...new Set([...all, ...circles])];
      if (!epochSeeking.has(pid)) {
        const seek = createRestoreEpochSeek({
          moveTo: async (epoch) => {
            // a seek keeps no previous root: this device spoke from neither (the restore's hold), so nothing to hand over
            await rt.switchCircleRoot({ epoch, seed: deriveCircleRoot(profileSeed, epoch), back: epoch < rt.circleRoot.epoch, seek: true });
            try {
              installCircleSigningIdentities({
                circleIds: moved, circleAddressFor, circleIdentityFor,
                registerSelfIdentity: registerCircleSelf,
                onFailed: (cid) => console.warn(`[restore-epoch] no per-circle signing identity for ${cid} at epoch ${epoch}`),
              });
            } catch (err) { console.warn(`[restore-epoch] the per-circle identities were not installed: ${err?.message ?? err}`); }
            await Promise.all([...circleRootMovedListeners].map(async (fn) => { try { await fn({ epoch, circleIds: moved }); } catch { /* a shell's re-registration is best-effort */ } }));
          },
          answeredAt: () => new Promise((resolve) => {
            let done = false;
            let t = null;
            const off = restoreHold.onAnswer((a) => { if (a?.circleId && a?.lane && mine.has(a.circleId)) finish(true); });
            function finish(v) { if (done) return; done = true; off(); clearTimeout(t); resolve(v); }
            t = setTimeout(() => finish(false), RESTORE_ANSWER_WAIT_MS);
            for (const c of mine) askHeldCircle(c, [MEMBERSHIP_LANE, GOVERNANCE_KIND, KEY_LANE, ITEMS_LANE, CHAT_LANE]);
          }),
        });
        const first = await liveEpochsOnRows(profileSeed, circles);
        // asked again after that read: another ceremony may have started this persona's seek meanwhile
        if (!epochSeeking.has(pid)) {
          epochSeeking.set(pid, seek.seek(rt.circleRoot.epoch, { first })
            .then(async (r) => { if (r.found !== null) await rt.keepCircleRoot(); return r; })
            .finally(() => epochSeeking.delete(pid)));
        }
      }
      const { found, tried } = await epochSeeking.get(pid);
      if (found !== null) { kept = true; epochSeekExhaustedAt.delete(pid); } else if (tried.length) epochSeekExhaustedAt.set(pid, Date.now());
    }
    return kept;
  };
  const rekeyPersona = async ({ root, pid = primaryId, circleIds, revokedDeviceId = null, claimPoint = false }) => {
    const rt = personas.get(pid);
    if (!rt?.circleRoot || typeof rt.switchCircleRoot !== 'function') return { ok: false, reason: 'no-circle-root' };
    // A REVOKED POINT signs nothing of the re-key: the point moves here first (and catches up before it signs, as any).
    // Otherwise the point stays where it is — it holds the circle's key producer — and is handed the next root below.
    if (claimPoint || (revokedDeviceId && pointOf(pid)?.current?.()?.deviceId === revokedDeviceId)) {
      try { await pointOf(pid)?.claim?.(); } catch { /* the acts below still wait for a reachable point */ }
    }
    const profileSeed = root.deriveAgentSeed(pid);
    // EVERY CIRCLE THE ROOT MOVES, not only the ones the caller names: the switch below takes them all along
    let mineHere = [];
    try { mineHere = circleIdsFrom(await callSkill('pinboard', 'listMyCircles', {})); }
    catch (err) { console.warn(`[ceremony] the circles of ${pid} could not be listed for the re-key: ${err?.message ?? err}`); }
    const circles = [...new Set([...circleIds, ...mineHere])].filter((c) => typeof c === 'string' && c && pidOf(c) === pid);
    // ABOVE EVERY EPOCH EVER USED, not only above this device's own: a restored or long-away device may hold an older one,
    // and moving to an epoch a lost device already holds would re-key to a root it has. The phrase is in hand, so each
    // circle's row (live and retired addresses) is matched against the epochs up to the bound.
    const epoch = Math.max(rt.circleRoot.epoch, await highestEpochOnRows(profileSeed, circles)) + 1;
    const seed = deriveCircleRoot(profileSeed, epoch);
    const before = Object.fromEntries(circles.map((c) => [c, circleAddressFor(c)]));
    // 1. INTRODUCE the next address while the old one still binds — the same announcement a new device's needs
    const introduced = [];
    for (const c of circles) {
      try {
        const ann = ownCircleAddressAnnouncement({
          circleId: c, memberWebid: circleSelfRef(c),
          // the persona's ONE address moves: the new one is where members deliver from now on
          primary: true,
          circleAddressFor: (cid) => deriveCircleAddress(seed, cid),
          signCircleAddress: (cid, address, member) => signCircleLinkFromSeed(seed, cid, cid, address, member ?? circleSelfRef(cid)),
          memberProofFor: (c2, address) => memberProofFor(c2, address),
        });
        if (!ann) continue;
        await callSkill('pinboard', 'broadcastCircleAddresses', { groupId: c, announcements: [ann] });
        await callSkill('pinboard', 'recordCircleAddressAnnouncement', {
          groupId: c, memberWebid: ann.memberWebid, circleAddress: ann.circleAddress, circleAddressProof: ann.circleAddressProof,
          ...(ann.primary ? { primary: true } : {}),
        });
        // …and ON THE LANE, said by the address being left while it still binds (membership.address): the live
        // announce above is the fast path; a member that missed it (away, or its door not ready for the sender yet)
        // learns the next address from the membership catch-up, before or after this address's retirement folds.
        // ONLY WHERE THIS DEVICE SIGNS NOW (the point, caught up): the retirement below names where the old address
        // stopped (`upTo`, bound by the reveal) from this device's own lane. A statement handed to the point, or queued,
        // lands after that cut, so the point would hold its own statement past its own retirement. A re-key run on a
        // device that is not the point, or not caught up, says the next address by the announce only (still open).
        const said = signsHere(c) && spineOpen(c) ? await membershipEmit({
          kind: 'address', circleId: c, subject: ann.memberWebid,
          payload: { address: ann.circleAddress, proof: ann.circleAddressProof, primary: true }, actor: ann.memberWebid,
        }).catch((err) => { console.warn(`[ceremony] the next address was not said on the lane in ${c}: ${err?.message ?? err}`); return null; }) : null;
        if (!said) console.warn(`[ceremony] the next address in ${c} rides the live announce only`);
        introduced.push(c);
      } catch (err) { console.warn(`[ceremony] the next address was not introduced in ${c}: ${err?.message ?? err}`); }
    }
    // 2. SWITCH — this device moves to the next root before it signs anything more: what it signs from here on (the
    //    rotation past the old address, the retirement) is signed by the NEW address, which no member will ever retire.
    //    Signed by the old one, a member whose membership lane folds the retirement before its key lane verifies the
    //    rotation refuses the rotation as coming from a retired address (found by the re-key walk). The per-circle
    //    signing identities are re-installed here; the shells register the new addresses on the relays.
    //    What the old address could open is kept first (the history sidecar), so the person still reads the past.
    for (const c of circles) {
      try {
        const events = await keyEventsFromRail(keyRail, c);
        if (!events.length) continue;
        const opener = (await circleIdentityFor(c)).sharedCopyOpener(deviceSharedCopyOpener);
        await absorbHistoryKeys(c, readKeyChain(events, { groupId: c, opener }));
      } catch { /* a circle with no chain here — nothing to keep */ }
    }
    // held before the move: nothing is sealed in the persona's circles until the rotation past the old address is stored
    await moveCircleRootHeld(pid, circles, () => rt.switchCircleRoot({ epoch, seed }));
    // a member that has not admitted the new address yet is spoken to from the one this device just left (speakAsHeard.js)
    for (const c of circles) { if (before[c]) speakAsHeard.moved(c, before[c]); }
    try {
      installCircleSigningIdentities({
        circleIds: circles, circleAddressFor, circleIdentityFor,
        registerSelfIdentity: registerCircleSelf,
        onFailed: (cid) => console.warn(`[ceremony] no per-circle signing identity for ${cid} after the re-key`),
      });
    } catch (err) { console.warn(`[ceremony] the new per-circle identities were not installed: ${err?.message ?? err}`); }
    await Promise.all([...circleRootMovedListeners].map(async (fn) => { try { await fn({ epoch, circleIds: circles }); } catch { /* a shell's re-registration is best-effort */ } }));
    // THE SECOND TRY of an introduction that threw, from the address just left: the last moment for it, because the
    // retirement below takes that address from every member (a later try has none they admit)
    for (const c of circles) {
      if (introduced.includes(c) || !before[c]) continue;
      // nothing to say (its own row carries the new address by now: announced meanwhile) counts as introduced too
      try { await introduceLeftAgain(c, [before[c]]); introduced.push(c); }
      catch (err) { console.warn(`[ceremony] the next address was not introduced in ${c} at the second try either: ${err?.message ?? err}`); }
    }
    // 3. ROTATE past the old address, signed by the new one: the next version goes to the members and the address this
    //    device presents now (the new one), never to the old. On the key lane, as the point rotates for any act — a
    //    circle this point has not caught up in waits; on a device that is not the point, the point holds the next
    //    root first (handed over now), takes the new address as its own, and is asked to rotate.
    const rotated = [];
    let handOver = null;
    if (circles.some((c) => !signsHere(c))) handOver = await handOverCircleRoot({ root, profileId: pid, epoch, seed, circleIds: circles }).catch(() => ({ handed: 0 }));
    for (const c of introduced) {
      try {
        const done = await rotatePastLeft(c, [before[c]]);
        if (done) rotated.push(done);
      } catch (err) { console.warn(`[ceremony] the key did not rotate past the old address in ${c}: ${err?.message ?? err}`); }
    }
    // 4. RETIRE the old address (root-revealed — the reveal is the authority, whichever key signs), in
    //    EVERY circle, also one whose introduction failed twice: the revoked device holds that address too, and an
    //    address it can speak from is worse than a member that has to learn this person's new one
    const retired = await retireAddresses({ root, circleIds: circles, addressFor: (c) => before[c] ?? null, upToFor: (c) => authorChainTip(c, before[c]) });
    // 5. HAND the next root, with a proof for every circle it moved, to the surviving full devices (the revoked one's tombstone is already written)
    if (!handOver) handOver = await handOverCircleRoot({ root, profileId: pid, epoch, seed, circleIds: circles }).catch(() => ({ handed: 0 }));
    return { ok: true, epoch, introduced: introduced.length, rotated, retired: retired.length, handOver };
  };

  hostAgent.register('revokeDevice', async ({ parts }) => {
    // The DEVICE-REVOCATION CEREMONY ("evict my device" — the eviction machinery pointed inward):
    // runs on a SURVIVING device with the phrase as the extra proof (the loss-takeover rule). Three
    // acts: (1) verify the phrase IS this owner's (a valid phrase for someone else refuses);
    // (2) tombstone the device's delegation on the registry ({revoked:true} — the durable subject);
    // (3) per circle, emit + fan the self-subject `address-revoke` statement for the device's
    // deterministically re-derived per-circle address — the fold then retires it on every member's
    // device: sender authorization refuses it, delivery stops trying it, statement bindings stop
    // accepting it. The revoked device becomes an island; enforcement lives at the OTHER ends.
    // Group-key rotation & per-device sealing ride the custody refinement (a recorded open call).
    const mnemonic = String(parts?.[0]?.data?.mnemonic ?? '').trim();
    const namedId = String(parts?.[0]?.data?.deviceId ?? '').trim();
    if (!namedId) return [DataPart({ ok: false, outcome: 'error', error: 'deviceId-required' })];
    let root;
    try { root = Bootstrap.fromMnemonic(mnemonic); }
    catch { return [DataPart({ ok: false, outcome: 'invalid-phrase', error: 'invalid-phrase' })]; }
    if (ownerRoot) {
      if (root.fingerprint() !== ownerRoot.fingerprint()) {
        return [DataPart({ ok: false, outcome: 'wrong-phrase', error: 'wrong-phrase' })];
      }
    } else {
      // Delegation custody: no resident root to compare — the typed phrase must REPRODUCE this
      // very device's delegation seed (deterministic derivation), which only the owner's phrase can.
      const rederived = deriveDeviceSeed(root.deriveAgentSeed(custody.profileId), custody.deviceId);
      const held = custodySeed;
      const same = held instanceof Uint8Array && rederived.length === held.length
        && rederived.every((v, i) => v === held[i]);
      if (!same) return [DataPart({ ok: false, outcome: 'wrong-phrase', error: 'wrong-phrase' })];
    }
    // THE RESTORE'S HOLD, as for the replace ceremony: its revokes chain from heads this device holds only once its
    // history answered; while held it signs none of them and says why, never a revoke half done (restoreHold.js)
    {
      const named = Array.isArray(parts?.[0]?.data?.circleIds) ? parts[0].data.circleIds : [];
      const mine = Object.keys(await readSelfCircleMemberships().catch(() => ({})));
      const still = await awaitRestoreAnswers([...new Set([...mine, ...named])], [membershipRail?.entryKind, keyRail?.entryKind].filter(Boolean), { root });
      if (still.length) return [DataPart({ ok: false, outcome: HISTORY_LOADING, error: HISTORY_LOADING, held: still.length, noConnectionPoint: !hasConnectionPointFor(primaryId) })];
    }
    try {
      // The ceremony is DERIVATION-BASED — the registry record is bookkeeping, never a
      // prerequisite (this device may simply not have seen the enrollment's record: registries
      // are local until a pod syncs them, and the loss-takeover case is exactly a device that
      // wasn't there). Present → flip the tombstone; absent → mint the full root-signed record
      // already revoked, so the registry ends self-contained either way. `known` tells the shell
      // which case it was (the typo-feedback the UI wants), without blocking the act.
      // THE DEVICE AS THIS DEVICE KNOWS IT: the id may be its wire id under any self (a device that shares only Werk with
      // it knows it by its Werk wire id). The private device map names its internal id; the default's wire id of it
      // derives from that, and is what the default's part of the ceremony acts on.
      let deviceId = namedId;
      let linkedInternalId = null;
      try {
        const rows = (await (await getOwnStore()).list?.()) ?? [];
        linkedInternalId = rows.find((it) => it?.type === 'device-link' && it.wireId === namedId)?.internalId ?? null;
        if (linkedInternalId) deviceId = wireDeviceId(root.deriveAgentSeed('default'), linkedInternalId);
      } catch { /* no map: the id is taken as the default's, as before */ }
      const revokedSeed = deriveDeviceSeed(root.deriveAgentSeed('default'), deviceId);
      let known = false;
      // Best-effort bookkeeping behind a hard timeout: the STATEMENTS below are the enforcement,
      // and a registry whose sync stalls must never stall the ceremony with it.
      const bounded = (p, ms = 3000) => Promise.race([p, new Promise((res) => { setTimeout(res, ms); })]);
      // THE GENERAL PERSONA'S PART. Its TOMBSTONE needs only the phrase and its row: minted or flipped from any device that
      // reads the row (a synced registry brings it). Its person key and its circles need a device that HOLDS it — a device
      // without it leaves those undone and says so (its personas' parts, below, still run as each persona).
      const holdsGeneral = personas.has('default');
      let generalRowTombstoned = false;   // the general persona's row was read here and tombstoned (any device can)
      let alreadyRevoked = false;         // a ceremony for this device ran before: its re-key is done, not redone
      try {
        const cur = await bounded(agentsRegistryRef?.lookup?.('default'));
        if (cur) {
          generalRowTombstoned = true;
          const rec = deviceDelegationOf(cur, deviceId);
          known = !!rec;
          alreadyRevoked = rec?.revoked === true;
          let props = cur.properties ?? {};
          if (!rec) {
            const minted = signDeviceDelegation(root.deriveProfileAuthority('default'), {
              profileId: 'default', deviceId, pubKey: deviceDelegationPubKey(revokedSeed),
            });
            props = registrySetDeviceDelegation(props, deviceId, { ...minted, revoked: true, revocation: signDeviceRevocation(root.deriveProfileAuthority('default'), { profileId: 'default', deviceId }) });
          } else if (rec.revoked !== true) {
            props = registrySetDeviceDelegation(props, deviceId, { revoked: true, revocation: signDeviceRevocation(root.deriveProfileAuthority('default'), { profileId: 'default', deviceId }) });
          }
          // THE FLOOR CLOSES with the first revoke ceremony (Frits' v1 ruling — L30's closer):
          // the ceremony proved the phrase and (below) self-enrolls this device into delegation
          // custody, so every legitimate device now signs with a revocable delegation key — the
          // shared profile-key signature, the one thing the stolen device still holds, stops
          // counting on the grants lane from here on. Closed is forever.
          if (props !== (cur.properties ?? {})) {
            await bounded(agentsRegistryRef.register({ ...cur, properties: props }));
          }
        }
      } catch { /* tombstone is best-effort bookkeeping — the statements below are the enforcement */ }
      const circleIds = new Set(!holdsGeneral ? [] : [
        ...Object.keys(await readSelfCircleMemberships().catch(() => ({}))),
        ...(Array.isArray(parts?.[0]?.data?.circleIds) ? parts[0].data.circleIds : []),
      ]);
      // THE PERSON KEY ROTATES (binding-levels §10.5): the revoked device holds the CURRENT person key, so the
      // ceremony — the one moment the root is in hand — derives the next version, keeps it, announces it to every
      // circle ROOT-REVEALED (the only way a person-key statement binds; a device cannot mint one), and hands the
      // seed to the surviving devices over the sibling carry. BEFORE any address is retired: a survivor's gate
      // admits the hand-over only from a sibling address it still holds, and this device's own address may be
      // retired by the self-enrol migration below in the same breath (found 2026-09-16: the hand-over arrived
      // after the retire and was refused as "not a sibling"). The revoked device is kept out EXPLICITLY instead —
      // its addresses derive deterministically from the seed the ceremony is revoking.
      let personKeyVersion = null;
      if (holdsGeneral) try {
        const nextVersion = (persona.personKey?.version ?? 0) + 1;
        const profileSeedNow = root.deriveAgentSeed('default');
        const generalAuthority = root.deriveProfileAuthority('default');
        const nextSeed = derivePersonKeySeed(profileSeedNow, nextVersion);
        const pubKey = personKeyPubKeyB64(nextSeed);
        // The link key: derived here, used once, dropped — its public half is what every device of mine keeps.
        const linkSeed = derivePersonLinkKeySeed(profileSeedNow);
        const linkKeyPub = personKeyPubKeyB64(linkSeed);
        // The hand-over's reveals, one per circle: the root's word that THIS seed is version n of THIS person —
        // what a survivor verifies against its own commitment (personKeySync.js). Kept beside the key so a
        // sibling that asks later gets the same proof.
        const reveals = {};
        for (const circleId of circleIds) {
          reveals[circleId] = signCeremonyReveal(generalAuthority, {
            circleId, kind: PERSON_KEY_CARRY, subject: chatId.pubKey, authorRef: chatId.pubKey,
            facts: personKeyFacts({ version: nextVersion, pubKey }),
          });
        }
        // The chain link: the LINK KEY vouches that n+1 follows n — what a contact who knew n verifies to learn n+1
        // without the root. Never signed with the seed being retired: the revoked device holds that seed and would
        // vouch for a key of its own (the hole of 2026-09-16). Older seeds are kept, so a message sealed to n still opens.
        const link = persona.personKey ? signPersonKeyLink(linkSeed, { version: nextVersion, pubKey, prevVersion: persona.personKey.version }) : null;
        // The seed being retired rides along explicitly: a root-custody device derived v1 at boot and never stored it.
        const previous = persona.personKey ? [...(persona.personKey.previous ?? []), { version: persona.personKey.version, seed: persona.personKey.seed }] : [];
        // …and the reveal that names no circle: a sibling takes the key from it when the general persona is in none
        const selfReveal = signCeremonyReveal(generalAuthority, {
          circleId: chatId.pubKey, kind: PERSON_KEY_SELF_REVEAL, subject: chatId.pubKey, authorRef: chatId.pubKey,
          facts: personKeyFacts({ version: nextVersion, pubKey }),
        });
        if (await storePersonKey(persona.vault, { version: nextVersion, seed: nextSeed, reveals, links: link ? [link] : [], previous, linkKeyPub, selfReveal })) {
          await adoptPersonKey((await loadPersonKey(persona.vault)) ?? { version: nextVersion, seed: nextSeed, reveals, linkKeyPub, selfReveal });
        }
        personKeyVersion = nextVersion;
        if (typeof membershipEmit === 'function') {
          for (const circleId of circleIds) {
            try {
              const reveal = signCeremonyReveal(generalAuthority, {
                circleId, kind: PERSON_KEY_KIND, subject: chatId.pubKey, authorRef: chatId.pubKey,
                facts: personKeyFacts({ version: nextVersion, pubKey }),
              });
              await membershipEmit({ kind: PERSON_KEY_KIND, circleId, subject: chatId.pubKey, payload: { version: nextVersion, pubKey, reveal }, actor: chatId.pubKey });
            } catch (err) { console.warn(`[ceremony] person key v${nextVersion} not announced in ${circleId}: ${err?.message ?? err}`); }
          }
        }
        // The hand-over to the survivors — the revoked device's addresses excluded by derivation (see above).
        await primaryKeySync.carryCurrent({ exclude: [...circleIds].map((cid) => deriveCircleAddress(revokedSeed, cid)) });
      } catch (err) { console.warn(`[ceremony] the person key did not rotate: ${err?.message ?? err}`); }
      const revokedIn = await retireAddresses({ root, circleIds: [...circleIds], addressFor: (cid) => deriveCircleAddress(revokedSeed, cid) });
      // …and the persona's own address, which a FULL device held through the circle root: the re-key
      const rekey = holdsGeneral && !alreadyRevoked ? await rekeyPersona({ root, circleIds: [...circleIds], revokedDeviceId: deviceId }).catch((err) => ({ ok: false, reason: err?.message ?? 'rekey-failed' })) : null;
      // EVERY PERSONA THE DEVICE HELD loses it too. Each persona knows the device by its own wire id (its seed over the
      // device's internal id — unlinkable by design); the internal id is on the person's private device map (a
      // `device-link` row in the own-devices scope, each device writes its own), so the ceremony — root in hand — derives
      // each persona's wire id for it, tombstones it on that persona's record (minted already revoked when absent, as the
      // default's is), and retires its addresses in that persona's circles as that persona.
      const revokedUnder = holdsGeneral || generalRowTombstoned ? { default: deviceId } : {};
      const personaKeyVersions = {};   // personaId → the person-key version it rotated to here
      const personaRekeys = {};        // personaId → its re-key here (the lost device held it live)
      const personaKeysUndone = [];    // personas the lost device held that this device could not rotate (another holds them)
      const personaKeysAlone = [];     // personas only the lost device held: its key lived there alone, nothing to rotate
      try {
        const internalId = linkedInternalId;
        const entries = internalId ? ((await bounded(agentsRegistryRef?.list?.())) ?? []) : [];
        for (const entry of entries) {
          const pid = entry?.agentId;
          if (typeof pid !== 'string' || !pid.startsWith('p-')) continue;
          const pSeed = root.deriveAgentSeed(pid);
          // THE PERSONA'S ROW IS THE TRUTH of which of its ids for this device are live: walk the generations on it — 0, 1,
          // 2 … up to the first ABSENT record — and tombstone every one not yet a tombstone (a device-map row that never
          // reached this device must not leave a live id behind). Generation 0 is minted already revoked when absent, as
          // before; the device-map row is a hint for nothing here.
          let pWire = personaWireAt(pSeed, internalId, 0);
          // did the lost device HOLD this persona — a live record for it on the persona's row? (a record minted here,
          // already revoked, is not holding it: its key never lived there, so nothing of it needs to rotate)
          let heldLive = false;
          try {
            let props = entry.properties ?? {};
            for (let gen = 0; gen < 64; gen++) {
              const wireAt = personaWireAt(pSeed, internalId, gen);
              const rec = deviceDelegationOf({ ...entry, properties: props }, wireAt);
              if (!rec && gen > 0) break;   // the first absent generation ends the walk
              const seedAt = deriveDeviceSeed(pSeed, wireAt);
              if (!rec) {
                const minted = signDeviceDelegation(root.deriveProfileAuthority(pid), { profileId: pid, deviceId: wireAt, pubKey: deviceDelegationPubKey(seedAt) });
                props = registrySetDeviceDelegation(props, wireAt, { ...minted, revoked: true, revocation: signDeviceRevocation(root.deriveProfileAuthority(pid), { profileId: pid, deviceId: wireAt }) });
              } else if (rec.revoked !== true) {
                heldLive = true;
                props = registrySetDeviceDelegation(props, wireAt, { revoked: true, revocation: signDeviceRevocation(root.deriveProfileAuthority(pid), { profileId: pid, deviceId: wireAt }) });
              }
              pWire = wireAt;   // the last one the device had under this persona — the one its circles know
            }
            if (props !== (entry.properties ?? {})) await bounded(agentsRegistryRef.register({ ...entry, properties: props }));
          } catch (err) { console.warn(`[ceremony] the device's record under a persona was not tombstoned: ${err?.message ?? err}`); }
          const pDeviceSeed = deriveDeviceSeed(pSeed, pWire);
          revokedUnder[pid] = pWire;
          const pCircles = Object.keys(circleMembershipsOf(entry));
          if (pCircles.length) {
            revokedIn.push(...await retireAddresses({ root, circleIds: pCircles, addressFor: (cid) => deriveCircleAddress(pDeviceSeed, cid) }));
          }
          // THE PERSONA'S PERSON KEY ROTATES TOO, when the lost device held it live — and only here when THIS device runs
          // the persona (it adopts the new key and hands it on). Otherwise it is said: no surviving device holds it (its
          // key lived on the lost device alone — nothing to rotate), or another device does (this one can neither adopt
          // nor hand over: partial, the persona named).
          if (heldLive) {
            const rt = personas.get(pid);
            const liveElsewhere = Object.values(deviceDelegationsOf((await bounded(agentsRegistryRef?.lookup?.(pid))) ?? entry)).some((d) => d && d.revoked !== true);
            if (!rt?.chatId?.pubKey || !rt.vault) {
              if (liveElsewhere) personaKeysUndone.push(pid); else personaKeysAlone.push(pid);
            } else {
              try {
                const self = rt.chatId.pubKey;
                const nextVersion = (rt.personKey?.version ?? 0) + 1;
                const nextSeed = derivePersonKeySeed(pSeed, nextVersion);
                const pubKey = personKeyPubKeyB64(nextSeed);
                const linkSeed = derivePersonLinkKeySeed(pSeed);
                const linkKeyPub = personKeyPubKeyB64(linkSeed);
                const authority = root.deriveProfileAuthority(pid);
                const reveals = {};
                for (const circleId of pCircles) {
                  reveals[circleId] = signCeremonyReveal(authority, { circleId, kind: PERSON_KEY_CARRY, subject: self, authorRef: self, facts: personKeyFacts({ version: nextVersion, pubKey }) });
                }
                const link = rt.personKey ? signPersonKeyLink(linkSeed, { version: nextVersion, pubKey, prevVersion: rt.personKey.version }) : null;
                const previous = rt.personKey ? [...(rt.personKey.previous ?? []), { version: rt.personKey.version, seed: rt.personKey.seed }] : [];
                const selfReveal = signCeremonyReveal(authority, { circleId: self, kind: PERSON_KEY_SELF_REVEAL, subject: self, authorRef: self, facts: personKeyFacts({ version: nextVersion, pubKey }) });
                await adoptPersonaKey(pid, rt, { version: nextVersion, seed: nextSeed, reveals, links: link ? [link] : [], previous, linkKeyPub, selfReveal });
                personaKeyVersions[pid] = nextVersion;
                // announced in THIS persona's circles only, root-revealed by the persona's own authority
                if (typeof membershipEmit === 'function') {
                  for (const circleId of pCircles) {
                    try {
                      const reveal = signCeremonyReveal(authority, { circleId, kind: PERSON_KEY_KIND, subject: self, authorRef: self, facts: personKeyFacts({ version: nextVersion, pubKey }) });
                      await membershipEmit({ kind: PERSON_KEY_KIND, circleId, subject: self, payload: { version: nextVersion, pubKey, reveal }, actor: self });
                    } catch (err) { console.warn(`[ceremony] a persona's person key v${nextVersion} not announced in ${circleId}: ${err?.message ?? err}`); }
                  }
                }
                // …and handed to the persona's surviving devices, never the revoked device's addresses under it
                await personaKeySyncFor(pid, rt)?.carryCurrent({ exclude: pCircles.map((cid) => deriveCircleAddress(pDeviceSeed, cid)) });
              } catch (err) {
                personaKeysUndone.push(pid);
                console.warn(`[ceremony] a persona's person key did not rotate: ${err?.message ?? err}`);
              }
            }
          }
          // …and THE PERSONA RE-KEYS when the lost device held it live and this device holds its circle root: the same
          // window as the general persona's (a full device of this persona), closed the same way — its next root goes only
          // to this persona's own live devices (its tombstone above is already written)
          if (heldLive && personas.get(pid)?.circleRoot) {
            personaRekeys[pid] = await rekeyPersona({ root, pid, circleIds: pCircles, revokedDeviceId: pWire })
              .catch((err) => ({ ok: false, reason: err?.message ?? 'rekey-failed' }));
          }
        }
        if (!internalId && entries.length === 0) console.info('[ceremony] no device-link row for this device — its personas (if any) are not known to this device yet');
      } catch (err) { console.warn(`[ceremony] the device's personas were not all retired: ${err?.message ?? err}`); }
      // THE SELF-ENROLL MIGRATION (the per-ceremony custody cutover): a ROOT-custody device that
      // just proved the phrase migrates itself — reseal EVERY sealed vault from the root-derived
      // key to its own delegation-derived one, write the delegation blob (pre-signed record
      // included), and flip the key door + marker. Every sealed vault reads the one key holder the
      // reseal switches, so the running agent goes on under the new key; it asks for a restart only
      // when the cutover introduced addresses (see the reply below). The next boot is a delegation boot.
      let migrated = false;
      const introduced = [];
      // Once per session: the migration leaves this running agent waiting for its reload (the vaults
      // are resealed, the addresses introduced and retired); a second ceremony before that reload
      // must not migrate it again onto yet another device id.
      if (ownerRoot && !selfEnrolledThisSession) {
        try {
          // a fresh device id is a CSPRNG internal id shown as its persona-keyed wire id (never Math.random: two
          // devices with one id would derive one key set)
          const selfDeviceId = enrolledDevice?.deviceId ?? wireDeviceId(root.deriveAgentSeed('default'), newDeviceId());
          const selfSeed = enrolledDevice
            ? deviceDerivationSeed
            : deriveDeviceSeed(root.deriveAgentSeed('default'), selfDeviceId);
          const newKey = deriveVaultAtRestKeyFrom(selfSeed);
          // The last snapshot of who this device knows, written under the key the reseal below will
          // carry over — and no write after it (see `freezePeerBindings`).
          await freezePeerBindings();
          await atRestHolder.rotate(async (oldKey) => {
            for (const backing of sealedBackings) {
              await resealVault({ backing, oldKey, newKey });
            }
            return newKey;
          });
          const selfRecord = signDeviceDelegation(root.deriveProfileAuthority('default'), {
            profileId: 'default', deviceId: selfDeviceId, pubKey: deviceDelegationPubKey(selfSeed),
          });
          await personaVault(new VaultEncrypted({ backing: chatVaultBacking, key: newKey }), 'default').set(
            DEVICE_DELEGATION_VAULT_KEY,
            JSON.stringify({ seed: seedToString(selfSeed), deviceId: selfDeviceId, record: selfRecord }),
          );
          migrated = await cutoverToDelegation({
            rootKeyStore, markerVault: ownerRootVault,
            delegationSeed: selfSeed, deviceId: selfDeviceId, fingerprint: ownerRoot.fingerprint(),
          });
          // INTRODUCE THE ADDRESSES THIS DEVICE WILL HAVE — now, while it still speaks as the ones it
          // has. A migrated device presents a fresh address per circle, and the next boot's re-announce
          // arrives signed by a key no member's roster holds: authorized nowhere, refused everywhere,
          // and the first device is a stranger in its own circles from the reload on (walked
          // 2026-09-14). So the ceremony fans each new address, with its own proof, from the address
          // every roster still authorizes — the same introduction a sibling makes for a device that
          // enrols — and records it here so the next boot finds its row current. Then the address
          // this device is leaving behind is retired, with the root it holds this once: nothing will
          // hold that key after the cutover, and a row that keeps naming it is a fan held for nobody.
          if (migrated && !enrolledDevice) {
            const rowsBefore = {};
            for (const cid of circleIds) {
              try {
                const ann = ownCircleAddressAnnouncement({
                  circleId: cid, memberWebid: chatId.pubKey,
                  circleAddressFor: (c) => deriveCircleAddress(selfSeed, c),
                  signCircleAddress: (c, address, member) => signCircleLinkFromSeed(selfSeed, c, c, address, member ?? chatId.pubKey),
                  memberProofFor: (c2, address) => signMemberProof(chatId, c2, address, chatId.pubKey),   // the default self, the member here
                });
                if (!ann) continue;
                await callSkill('pinboard', 'broadcastCircleAddresses', { groupId: cid, announcements: [ann] });
                await callSkill('pinboard', 'recordCircleAddressAnnouncement', {
                  groupId: cid, memberWebid: ann.memberWebid, circleAddress: ann.circleAddress, circleAddressProof: ann.circleAddressProof,
                });
                rowsBefore[cid] = circleAddressFor(cid);
                introduced.push({ circleId: cid, address: ann.circleAddress });
              } catch (err) { console.warn(`[custody] could not introduce this device's new address for ${cid}:`, err?.message ?? err); }
            }
            const leaving = Object.entries(rowsBefore);
            if (leaving.length) {
              const retired = await retireAddresses({
                root, circleIds: leaving.map(([cid]) => cid),
                addressFor: (cid) => rowsBefore[cid] ?? null,
                // The address this device presents is exactly the one being retired here.
                includeOwn: true,
              });
              revokedIn.push(...retired.map((r) => ({ ...r, migrating: true })));
            }
          }
          if (migrated) selfEnrolledThisSession = true;
          // The snapshot was frozen before the reseal so no debounced save could land mid-rotation. When the process goes
          // on (no address introduced, no restart asked) it thaws: every sealed vault now writes under the key the reseal
          // switched to (the one key holder), so a peer met later in this start is kept. The freeze was first made when
          // a write after the reseal still went under the old key (2026-09-14); the key holder ended that (2026-11-25).
          if (migrated && introduced.length === 0) thawPeerBindings();
        } catch (err) { console.warn('[custody] self-enroll migration deferred:', err?.message ?? err); }
      }
      // Every node the person owns (a companion) hears of it too — the root's own tombstone, so the revoked device
      // stops managing it; the person revokes once. Best-effort per node: one that is away hears it next time.
      const nodesTold = await tellOwnedNodesRevoked(root, deviceId);
      // …and every household bot the person's identity is linked to (the same tombstone): from then on that device's
      // turns there are a stranger's. Sent held-forward: a bot that is away hears it when it is back.
      const botsTold = await tellLinkedBotsRevoked(root, deviceId);
      return [DataPart({
        ok: true, deviceId, known, revokedIn, revokedUnder, circles: revokedIn.length, nodesTold, botsTold,
        ...(rekey ? { rekey } : {}),
        ...(Object.keys(personaRekeys).length ? { personaRekeys } : {}),
        // a device without the general persona did only its personas' parts — the lost device most likely held the
        // general persona too, and that part has to be done on a device that holds it (it is a member of those circles)
        // partial: the general persona's circles (not held here), and any persona another device holds that this one
        // could not rotate — each named, so the person knows which to finish from the device that holds it
        ...((!holdsGeneral || personaKeysUndone.length) ? { outcome: 'partial', undone: [...(holdsGeneral ? [] : ['general-circles']), ...personaKeysUndone.map((pid) => `persona-key:${pid}`)] } : {}),
        ...(personKeyVersion ? { personKeyVersion } : {}),
        ...(Object.keys(personaKeyVersions).length ? { personaKeyVersions } : {}),
        ...(personaKeysAlone.length ? { personaKeysAlone } : {}),
        ...(personaKeysUndone.length ? { personaKeysUndone } : {}),
        // a restart only when the cutover INTRODUCED addresses (an old device): that process is a former self from here
        // (restartRequired.js). A device enrolled from its first boot moves nothing, so the person goes on in this start;
        // only the root stays in this process's memory until its next start.
        ...(migrated ? { migrated: true, introduced, ...(introduced.length ? { reloadRequired: true } : {}) } : {}),
      })];
    } catch (e) { return [DataPart({ ok: false, outcome: 'error', error: e?.message ?? 'revoke-failed' })]; }
  }, { visibility: 'private' });   // retires a device's keys everywhere: owner-only, phrase-proven

  /* ─── The nodes a person OWNS (a companion): claimed with the code the node printed ─────────────────
   * A node is managed by a statement signed with a DEVICE's delegation key, its root-signed delegation alongside
   * (`signDeviceStatement`): the node checks the chain to the owner root it recorded at the claim, so every device of
   * the person manages it and a revoked one does not. The profile key, which every device holds, is not used. */
  const invokeNode = async (node, op, data) => {
    const peer = secureAgentRef.current?.peer;
    if (typeof peer?.invoke !== 'function') return null;
    try {
      const res = await Promise.race([
        peer.invoke(node, op, [DataPart(data)]),
        new Promise((r) => { setTimeout(() => r(null), 15_000); }),
      ]);
      // a node that answers is THERE: whatever it is still owed (a revoke that did not reach it) goes now
      if (res && op !== 'grants.revoke') queueMicrotask(() => { retryPendingRevokes(node).catch(() => {}); });
      return res ? (Parts.data(res) ?? null) : null;
    } catch { return null; }
  };
  /** A statement by THIS DEVICE for a party outside the person's devices (its delegation key; the delegation beside it). */
  // A persona's statements are signed by ITS delegation (its own device key under its own authority) — never this device's
  // general one: a bot linked to a persona knows the persona's root, and nothing of the person's general self.
  const personaSigners = new Map();   // personaId → its device identity
  const personaSignerFor = async (pid) => {
    const rt = personas.get(pid);
    if (!rt?.enrolledDevice?.record || !rt.deviceDerivationSeed) return null;
    if (!personaSigners.has(pid)) personaSigners.set(pid, await AgentIdentity.fromSeed(rt.deviceDerivationSeed, new VaultMemory()));
    return { identity: personaSigners.get(pid), delegation: rt.enrolledDevice.record };
  };
  const deviceStatementFor = async (domain, node, op, args = {}, { pid = null } = {}) => {
    if (pid) {
      const p = await personaSignerFor(pid);
      if (!p) return null;
      return signDeviceStatement({ domain, node, op, args, delegation: p.delegation, sign: (m) => p.identity.sign(m) });
    }
    const signer = await grantsSignerPromise;
    const delegation = enrolledDevice?.record ?? null;
    if (!signer?.identity || !delegation) return null;
    return signDeviceStatement({ domain, node, op, args, delegation, sign: (m) => signer.identity.sign(m) });
  };
  /** The persona a bot (or any contact) at `address` is filed under, when this device runs it; null for the general persona. */
  const selfOfContactAt = async (address) => {
    try {
      const row = (await rawContacts()).find((c) => c?.webid === address || c?.peerAddr === address) ?? null;
      const pid = selfOfContactRow(row);
      return pid && personas.has(pid) ? pid : null;
    } catch { return null; }
  };
  /** A management call to a node this person owns, signed by this device. Null when this device cannot sign. */
  const signedForNode = async (node, op, args = {}) => {
    const auth = await deviceStatementFor(STATEMENT_DOMAINS.COMPANION_MANAGE, node, op, args);
    return auth ? { ...args, auth } : null;
  };
  /** Is this address a household bot the person's identity is linked to (`/koppel`) — a contact row marked so? */
  /** Typing `/start <code>` to a bot: the admission by its card's code. */
  const ADMISSION_TURN = /^\/start(?:@\S+)?\s+\S+$/;
  /** Whether a contact's card says it is a bot (display only — the admission still has to be the person's own act). */
  const claimsBot = async (address) => {
    if (typeof address !== 'string' || !address) return false;
    try { return (await rawContacts()).some((c) => c?.bot === true && (c.webid === address || c.peerAddr === address) && !c.hidden); } catch { return false; }
  };
  const isLinkedBot = async (address) => {
    if (typeof address !== 'string' || !address) return false;
    try { return linkedBotsOf(await rawContacts()).includes(address); } catch { return false; }
  };
  /**
   * A household bot's identity-link offer, made by THIS DEVICE (`/koppel`): a statement by its delegation key for that bot
   * (op `link`, the chat identity as its argument; the root-signed delegation beside it), and the chat key's signature
   * over the same nonce — ONLY that message (domain-separated by `linkOfferMessage`, built here, never handed in). The
   * bot records the ROOT the delegation chains to. Null when this device has no delegation to sign with.
   */
  const signLinkOffer = async ({ botAddress } = {}) => {
    if (typeof botAddress !== 'string' || !botAddress) return null;
    // the self the bot is filed under links: a persona's chat key and ITS delegation, else the general persona's
    const pid = await selfOfContactAt(botAddress);
    const me = pid ? personas.get(pid).chatId : chatId;
    const statement = await deviceStatementFor(STATEMENT_DOMAINS.IDENTITY_LINK, botAddress, LINK_OPS.LINK, { w: me.pubKey }, { pid });
    if (!statement) return null;
    const webidSig = b64encode(me.sign(linkOfferMessage({ k: me.pubKey, b: botAddress, n: statement.nonce })));
    return encodeLinkOffer({ statement, webid: me.pubKey, webidSig });
  };
  // The bot's statement becomes a contact row, through the waist (so it carries to the person's other devices).
  const identityLinks = createIdentityLinks({
    signOffer: signLinkOffer,
    // every root a self of this device's delegation names — the general persona's and each held persona's
    selfRoots: () => [enrolledDevice?.record?.by, ...[...personas.values()].map((rt) => rt?.enrolledDevice?.record?.by)].filter(Boolean),
    callSkill: (app, op, args) => callSkill(app, op, args),
  });
  /** Every linked bot hears a device's revocation — the root's own tombstone, which the bot verifies itself. */
  async function tellLinkedBotsRevoked(root, deviceId) {
    let bots = [];
    try { bots = linkedBotsOf(await rawContacts()); } catch { bots = []; }
    if (!bots.length) return 0;
    const revocation = signDeviceRevocation(root.deriveProfileAuthority('default'), { profileId: 'default', deviceId });
    const sent = await Promise.all(bots.map((bot) => Promise.resolve()
      .then(() => peerSend(bot, { subtype: IDENTITY_LINK_REVOKE_SUBTYPE, revocation }, { guarantee: 'hold-forward' }))
      .then(() => true, () => false)));
    return sent.filter(Boolean).length;
  }
  async function tellOwnedNodesRevoked(root, deviceId) {
    let nodes = [];
    try { nodes = Object.keys(ownedNodesOf(await agentsRegistryRef?.lookup?.('default'))); } catch { nodes = []; }
    if (!nodes.length) return 0;
    const revocation = signDeviceRevocation(root.deriveProfileAuthority('default'), { profileId: 'default', deviceId });
    const told = await Promise.all(nodes.map((node) => invokeNode(node, 'manage.revokeDevice', { revocation })));
    return told.filter((r) => r?.ok === true).length;
  }
  // The enroll-device flow's first step: an add-device offer handed in (Me → Scan, a link, a paste) is kept on this
  // device for the ceremony that follows. No offer → 'no-offer' (the phrase-only path), an unreadable one → 'bad-offer'.
  // OBJ-2 mutual pairing — add the peer AND ask it to add us back (a __pairReq carrying our address + the circle), so
  // a single scan makes the no-pod sync bidirectional. No echo → no loop. ONE body: the bundle's `pairWithPeer` and the
  // declared `pairCirclePeer` op (Me → Scan read a pairing code; the circle picked from `listMyCircles`) both run it.
  async function pairCirclePeer(circleId, pubKey) {
    if (pubKey === undefined) { pubKey = circleId; circleId = resolveCircleId({}); }
    const id = (typeof circleId === 'string' && circleId) ? circleId : 'household';
    const mirror = await ensureCircleMirror(id);
    const fresh = isNewCirclePeer(id, pubKey);
    await mirror.addPeer(pubKey); await persistCirclePeers(id);
    // the person scanned this key's pairing code: its ONE request may leave on the person key (the gate's invite exchange)
    const release = inviteExchange.expectPairing(pubKey);
    try { await peerSend(pubKey, { __pairReq: { addr: chatId.pubKey, circleId: id } }); } catch { /* best-effort */ }
    finally { release(); }
    if (fresh) republishCircleItemsToNewPeer(id).catch(() => {});
    return mirror.listPeers?.() ?? [];
  }
  hostAgent.register('pairCirclePeer', async ({ parts }) => {
    const d = parts?.[0]?.data ?? {};
    const addr = parsePairUri(String(d.addr ?? '').trim())?.addr ?? null;
    if (!addr || typeof d.circle !== 'string' || !d.circle) return [DataPart({ ok: false, outcome: 'bad-code' })];
    // only into a circle of mine: any other string would make a mirror (and fan its items) for a circle I am not in
    const mine = ((await callSkill('pinboard', 'listMyCircles', {}).catch(() => null))?.circles ?? []).map((c) => (typeof c === 'string' ? c : c?.groupId));
    if (!mine.includes(d.circle)) return [DataPart({ ok: false, outcome: 'not-my-circle' })];
    try { await pairCirclePeer(d.circle, addr); return [DataPart({ ok: true, outcome: 'paired', circle: d.circle })]; }
    catch (err) { return [DataPart({ ok: false, outcome: 'failed', error: err?.message ?? String(err) })]; }
  });

  // JOINING AS A PERSONA (the bind before the redeem): the circle is the persona's from here — its keys and its "me" —
  // the persona's chat key and person key are identities of ours that it owns, and it is on the circle's relay on a
  // socket of its own. `personaId` null/'default' gives the circle back to the default (a join that did not happen).
  // ONE SELF PER CIRCLE ON A DEVICE: the self this device is a member of a circle as, from the registry's membership
  // records of every self this device holds — the ones running AND the paused ones (a paused persona does not run, but
  // its circles are still its own here) — null when it is in the circle as none of them.
  const circleHeldBy = async (circleId) => {
    for (const pid of new Set([...personas.keys(), ...pausedAtBoot])) {
      try { if (circleMembershipsOf((await agentsRegistryRef?.lookup?.(pid)) ?? {})[circleId]) return pid; } catch { /* that self unreadable: not held by it */ }
    }
    return null;
  };
  const bindCirclePersona = async ({ circleId, personaId = null, relayUrl = null } = {}) => {
    if (typeof circleId !== 'string' || !circleId) return { ok: false, reason: 'circleId-required' };
    // A circle this device is already in as ANOTHER self is refused: rebinding it would orphan that membership (still on
    // the co-members' rosters, while this device could no longer speak, read or be reached as it there).
    const held = await circleHeldBy(circleId);
    const target = personaId && personaId !== 'default' ? personaId : 'default';
    if (held && held !== target) return { ok: false, reason: 'already-in-as', personaId: held };
    if (target === 'default') { circlePersonas.delete(circleId); return { ok: true, address: circleAddressFor(circleId) }; }
    const rt = personas.get(personaId);
    if (!rt?.chatId) return { ok: false, reason: 'no-such-persona' };
    circlePersonas.set(circleId, personaId);
    await registerPersonaIdentities(personaId, rt);
    if (typeof relayUrl === 'string' && relayUrl) {
      try { await sa.relays.add(relayUrl, { identity: rt.chatId, awaitReady: true }); }
      catch (err) { console.warn(`[persona] ${personaId} could not dial ${relayUrl}: ${err?.message ?? err}`); }
    }
    return { ok: true, address: circleAddressFor(circleId) };
  };
  /** WHO this device is in a circle: the circle's persona's webid, the address it sends AS (null for the default), its person key. */
  /** The ref this device signs as in a circle: its persona there, else the default — what every lane names as author. */
  const circleSelfRef = (circleId) => circleSelf(circleId).webid ?? chatId.pubKey;
  // the circle's self signs an address of its own as the MEMBER (its chat key, the row's member key; every device of the
  // person holds it): only the circle link message for this circle's self, never a string a caller chooses
  const memberProofFor = (circleId, address) => {
    const p = personaOf(circleId);
    const id = p === persona ? chatId : p.chatId;
    if (!id || typeof id.sign !== 'function' || typeof address !== 'string' || !address) return null;
    return signMemberProof(id, circleId, address, circleSelfRef(circleId));
  };
  /** WHAT THE CIRCLE'S SELF BRINGS when it joins or makes the circle: whose phrase may speak for it, and its person key,
   *  signed by its member key (core joinPair.js). Null where this device cannot say both. */
  const joinPairFor = (circleId) => {
    const p = personaOf(circleId);
    const id = p === persona ? chatId : p.chatId;
    if (!id) return null;
    // the founder's pair carries the creation's nonce (inside the signature): the id is made from it, and every device
    // reads its founding commitment back from it
    const nonce = foundingNonceOf(circleId, id.pubKey);
    return signJoinPair(id, { circleId, commitment: ceremonyCommitmentFor(circleId), personKey: circleSelf(circleId).personKey, ...(nonce ? { nonce } : {}) });
  };
  /**
   * MINT A CIRCLE'S ID from the facts of its creation (core foundingId.js), for the self that will found it: that
   * persona's member key, its founding commitment (from a fresh nonce), its person key, the nonce. The nonce is held
   * until the creation says it (the founder's pair carries it); a creation under this id from another self founds
   * nothing of these facts. `prefix`: what the circle is for (`pair-`).
   * @returns {{ok: true, circleId: string}|{ok: false, reason: string}}
   */
  const mintCircleId = ({ personaId = null, prefix = '' } = {}) => {
    const p = personaId && personaId !== primaryId ? personas.get(personaId) : persona;
    if (!p) return { ok: false, reason: 'no-such-persona' };
    const founder = selfRefOfRuntime(p);
    const authority = p.authorityPubKeyB64 ?? null;
    const personKey = p.personKey ? { version: p.personKey.version, pubKey: p.personKeyPubOf(p.personKey) } : null;
    if (!founder || !authority || !personKey) return { ok: false, reason: !authority ? 'no-authority' : 'no-person-key' };
    const nonce = newFoundingNonce();
    const circleId = circleIdOfFounding({ founder, commitment: ceremonyCommitment(authority, { nonce }), personKey, nonce }, { prefix });
    pendingFoundings.set(circleId, { founder, nonce });
    return { ok: true, circleId };
  };
  /**
   * WHO I AM TO A CONTACT: the persona its book row is filed under, when this device runs it —
   * `{ webid, sendAs }` (the persona's chat key); null for the default (and for a persona this device does not hold).
   */
  const contactSelf = async (peerAddr) => {
    if (typeof peerAddr !== 'string' || !peerAddr) return null;
    let row = null;
    try {
      const rows = (await rawPinboard('listContacts', {}))?.contacts ?? [];
      row = rows.find((c) => c?.webid === peerAddr || c?.pubKey === peerAddr || c?.peerAddr === peerAddr || c?.personKey?.pubKey === peerAddr) ?? null;
    } catch { row = null; }
    const pid = row?.persona;
    if (!pid || pid === 'default') return null;
    const rt = personas.get(pid);
    const me = rt?.chatId?.pubKey ?? null;
    return me ? { webid: me, sendAs: me, personaId: pid } : null;
  };
  /** The relay sockets a circle's self speaks on: a persona's own (null for the default — the shells' default list). */
  const relaysFor = (circleId) => {
    const as = circleSelf(circleId).sendAs;
    return as ? (sa.relays?.list?.({ identity: as }) ?? []) : null;
  };
  /** The person address a circle's self registers beside its circle addresses: a persona's own person key. */
  const ownAddressBindingsFor = (circleId) => {
    const p = personaOf(circleId);
    if (p === persona) return ownAddressBindings();
    const id = p.personIdentity; const seed = p.personKey?.seed;
    return [
      ...(id?.pubKey && seed ? [{ address: id.pubKey, sign: (message) => signWithPersonKey(seed, new TextEncoder().encode(message)) }] : []),
      ...[deviceBindingOf(p)].filter(Boolean),
    ];
  };
  const circleSelf = (circleId) => {
    const p = personaOf(circleId);
    const isDefault = p === persona;
    const pk = p.personKey ? { version: p.personKey.version, pubKey: p.personKeyPubOf(p.personKey) } : null;
    return { webid: (isDefault ? chatId : p.chatId)?.pubKey ?? null, sendAs: isDefault ? null : (p.chatId?.pubKey ?? null), personKey: pk };
  };
  // who a row this device writes names as its maker, per circle (rowAuthor.js): the circle's self, never the local 'me'
  const rowAuthor = rowAuthorFor({ circleSelf });
  hostAgent.register('bindCirclePersona', async ({ parts }) => {
    const d = parts?.[0]?.data ?? {};
    return [DataPart(await bindCirclePersona({ circleId: d.circleId, personaId: d.personaId ?? null, relayUrl: d.relayUrl ?? null }))];
  });

  hostAgent.register('stashEnrollOffer', async ({ parts }) => {
    const offer = parts?.[0]?.data?.offer;
    if (typeof offer !== 'string' || !offer.trim()) return [DataPart({ ok: true, outcome: 'no-offer' })];
    if (!opts.enrollOfferStorage) return [DataPart({ ok: false, outcome: 'bad-offer', error: 'no-storage' })];
    try {
      const r = await stashEnrollOffer(opts.enrollOfferStorage, offer.trim());
      return [DataPart(r?.ok ? { ok: true, outcome: 'stashed' } : { ok: false, outcome: 'bad-offer' })];
    } catch (err) { return [DataPart({ ok: false, outcome: 'bad-offer', error: err?.message ?? String(err) })]; }
  });

  hostAgent.register('claimCompanion', async ({ parts }) => {
    const claim = parseCompanionClaim(parts?.[0]?.data?.claim);
    if (!claim) return [DataPart({ ok: false, outcome: 'bad-claim' })];
    const data = await signedForNode(claim.node, 'manage.claimOwner', { code: claim.code });
    if (!data) return [DataPart({ ok: false, outcome: 'no-device-key' })];
    const res = await invokeNode(claim.node, 'manage.claimOwner', data);
    if (!res) return [DataPart({ ok: false, outcome: 'unreachable' })];
    if (res.ok !== true) {
      const outcome = ['already-owned', 'invalid-code', 'stale', 'unsigned'].includes(res.error) ? res.error : 'unsigned';
      return [DataPart({ ok: false, outcome })];
    }
    // the person's own list of the nodes they own: every device manages them, and each hears of a revoked device
    try {
      const cur = await agentsRegistryRef?.lookup?.('default');
      if (cur) {
        await agentsRegistryRef.register({
          ...cur, properties: setOwnedNode(cur.properties ?? {}, { address: claim.node, claimedAt: new Date().toISOString() }),
        });
      }
    } catch (err) { console.warn('[claimCompanion] the node is yours, but this device could not write it down:', err?.message ?? err); }
    return [DataPart({ ok: true, outcome: 'ok', node: claim.node })];
  }, { visibility: 'private' });   // makes this person a node's owner: owner-only

  /* ─── What a node the person owns lets ANOTHER agent do there (a household bot putting agenda files) ──────────────
   * Granted by FAMILY, never by op: the node names its families and maps each to its ops itself; it mints one token per
   * op to the agent's key and delivers them over the relay. Both ops sign a statement with THIS device's delegation key
   * — only for a node the person's own list says they own — and are never delegable (renderA2A's withhold list). */
  const ownedNode = async (node) => {
    if (typeof node !== 'string' || !node) return false;
    try { return Object.prototype.hasOwnProperty.call(ownedNodesOf(await agentsRegistryRef?.lookup?.('default')), node); } catch { return false; }
  };
  /** Ask a node the person owns `op`, signed by this device: `{res}` or `{outcome}` naming why it was not asked/answered. */
  const askOwnedNode = async (node, op, args) => {
    if (!(await ownedNode(node))) return { outcome: 'not-owned' };
    const data = await signedForNode(node, op, args);
    if (!data) return { outcome: 'no-device-key' };
    const res = await invokeNode(node, op, data);
    return res ? { res } : { outcome: 'unreachable' };
  };
  hostAgent.register('companionGrantChoices', async ({ parts }) => {
    const { node } = parts?.[0]?.data ?? {};
    const { res, outcome } = await askOwnedNode(node, 'grants.families', {});
    if (!res) return [DataPart({ ok: false, outcome })];
    if (res.ok !== true || !Array.isArray(res.families)) return [DataPart({ ok: false, outcome: res.error === 'stale' ? 'stale' : 'forbidden' })];
    return [DataPart({ ok: true, outcome: 'ok', families: res.families.filter((f) => typeof f === 'string') })];
  }, { visibility: 'private' });   // signs for the person's node: owner-only
  hostAgent.register('grantCompanion', async ({ parts }) => {
    const { node, to, families } = parts?.[0]?.data ?? {};
    if (typeof to !== 'string' || !to || !Array.isArray(families) || families.length === 0) return [DataPart({ ok: false, outcome: 'bad-args' })];
    // A household bot the person's identity is linked to is handed the companion FIRST, in the same act: the node's own
    // card, through the bot's one linked-app call, with this device's statement over exactly that card. The bot takes it
    // only from the person linked as its ADMIN (its door's gate decides, as for a typed line), and keeps a grant only from
    // a companion it holds as a contact — so the card goes before the tokens, and a refusal stops here.
    if (await isLinkedBot(to)) {
      const { res: asked, outcome: away } = await askOwnedNode(node, 'node.card', {});
      if (!asked) return [DataPart({ ok: false, outcome: away })];
      if (asked.ok !== true || typeof asked.card !== 'string') return [DataPart({ ok: false, outcome: asked.error === 'stale' ? 'stale' : 'forbidden' })];
      const auth = await deviceStatementFor(STATEMENT_DOMAINS.IDENTITY_LINK, to, LINK_OPS.COMPANION, { card: asked.card });
      if (!auth) return [DataPart({ ok: false, outcome: 'no-device-key' })];
      const handed = await invokeNode(to, LINKED_COMPANION_OP, { card: asked.card, auth });
      if (!handed) return [DataPart({ ok: false, outcome: 'bot-unreachable' })];
      if (handed.ok !== true) {
        const why = { 'not-admin': 'not-bot-admin', stale: 'stale' }[handed.error] ?? 'bot-refused';
        return [DataPart({ ok: false, outcome: why })];
      }
    }
    const { res, outcome } = await askOwnedNode(node, 'grants.mint', { to, families });
    if (!res) return [DataPart({ ok: false, outcome })];
    if (res.ok !== true) {
      return [DataPart({ ok: false, outcome: COMPANION_GRANT_OUTCOMES.includes(res.error) ? res.error : 'forbidden' })];
    }
    return [DataPart({ ok: true, outcome: 'ok', ops: res.ops ?? [], delivery: res.delivery ?? null })];
  }, { visibility: 'private' });   // hands another agent standing authority on the person's node: owner-only
  hostAgent.register('ownSpineOutbox', async () => {
    const { waiting, unsent } = await spineOutboxWaiting();
    const open = waiting.filter((w) => !w.acked);
    return [DataPart({ ok: true, waiting: open.length, overDay: open.filter((w) => w.overDay).length,
      unsent: unsent.filter((u) => !u.maybe).length, maybeLost: unsent.filter((u) => u.maybe).length })];
  }, { visibility: 'private' });   // this device's own pending changes: owner-only
  hostAgent.register('companionGrantList', async ({ parts }) => {
    const { node } = parts?.[0]?.data ?? {};
    const { res, outcome } = await askOwnedNode(node, 'grants.list', {});
    if (!res) return [DataPart({ ok: false, outcome })];
    if (res.ok !== true || !Array.isArray(res.grants)) return [DataPart({ ok: false, outcome: COMPANION_GRANT_OUTCOMES.includes(res.error) ? res.error : 'forbidden' })];
    const grants = res.grants.filter((g) => typeof g?.to === 'string').map((g) => ({ to: g.to, families: Array.isArray(g.families) ? g.families.filter((f) => typeof f === 'string') : [] }));
    return [DataPart({ ok: true, outcome: 'ok', grants })];
  }, { visibility: 'private' });   // signs for the person's node: owner-only
  /* Revokes OWED to a node (a contact deleted while the node was away): kept on the node's record in the person's own
   * registry (sealed, carried, restored with it), told at the next connect and whenever the node answers again. */
  const ownProfile = async () => { try { return await agentsRegistryRef?.lookup?.('default'); } catch { return null; } };
  const writeOwnProperties = (fn) => profileTurn('default', async () => {
    const cur = await ownProfile();
    if (!cur || !agentsRegistryRef?.register) return false;
    await agentsRegistryRef.register({ ...cur, properties: fn(cur.properties ?? {}) });
    return true;
  });
  let retrying = null;
  /** Tell the nodes what they are owed (one node, or all); a node that answers clears its debt. */
  function retryPendingRevokes(onlyNode = null) {
    if (retrying) return retrying.then(() => (onlyNode ? null : retryPendingRevokes()));
    retrying = (async () => {
      const owed = pendingRevokesOf(await ownProfile()).filter((p) => !onlyNode || p.node === onlyNode);
      for (const { node, key } of owed) {
        const { res } = await askOwnedNode(node, 'grants.revoke', { to: key });
        // told (or nothing to tell: a key the node does not take) — no longer owed; away, a clock off: kept
        if (res?.ok === true || res?.error === 'bad-target') await writeOwnProperties((p) => clearPendingRevoke(p, node, key));
      }
    })().finally(() => { retrying = null; });
    return retrying;
  }
  hostAgent.register('revokeCompanionGrant', async ({ parts }) => {
    const { node, to } = parts?.[0]?.data ?? {};
    if (typeof to !== 'string' || !to) return [DataPart({ ok: false, outcome: 'bad-args' })];
    if (node == null) {
      // every node the person owns (a contact deleted): OWED first, on the person's record, then told in the
      // background — the delete never waits on a node, and one that is away is told when it is back
      const nodes = Object.keys(ownedNodesOf(await ownProfile()));
      if (nodes.length) await writeOwnProperties((p) => addPendingRevokes(p, [to]));
      if (nodes.length) retryPendingRevokes().catch(() => {});
      return [DataPart({ ok: true, outcome: 'pending', pending: nodes.length })];
    }
    // one node, from its row on My data: the person is looking at it, so the answer is waited for
    const { res, outcome } = await askOwnedNode(node, 'grants.revoke', { to });
    if (!res) return [DataPart({ ok: false, outcome })];
    if (res.ok !== true) return [DataPart({ ok: false, outcome: COMPANION_GRANT_OUTCOMES.includes(res.error) ? res.error : 'forbidden' })];
    return [DataPart({ ok: true, outcome: 'ok', revoked: Number(res.revoked) || 0, dropped: Number(res.dropped) || 0 })];
  }, { visibility: 'private' });   // ends another agent's authority on the person's node: owner-only

  /* ─── The RECOVERY FILE: the pod-less carrier of the circle list ─────────────────────
   * Export seals the registry exactly as the pod mirror does (the recovery seal, derived from the root),
   * so the phrase is the only secret; import opens it with this device's key and upserts every entry
   * through the registry handle, then runs the boot re-open loop. A file sealed by someone else's
   * phrase refuses as `not-your-file`; anything that is not a recovery file as `unreadable-file`. */
  /** Every SELF's circles in a registry body: the general persona's and each persona's (one reading for the file,
   *  the pod's snapshot and the landing). */
  function selfCircleIdsOf(body) {
    return [...new Set((body?.agents ?? [])
      .filter((a) => a?.agentId === 'default' || /^p-[0-9a-f]{12}$/.test(String(a?.agentId ?? '')))
      .flatMap((a) => Object.keys(circleMembershipsOf(a))))];
  }

  /**
   * EACH CIRCLE'S OWN ROWS, as the recovery file and the pod's registry copy carry them (one function, one shape:
   * rosterSnapshot): the circle's rules rows always, its roster (trail rows, members, this device's own announcement)
   * where `carriesMembers(circleId)` says so.
   * @returns {Promise<{circleIds: string[], rosters: object, carried: object}>}
   */
  /** The connection points a circle rides NOW (a point added by hand after the join included): its self's relay sockets. */
  function riddenRelaysFor(circleId) {
    try { return riddenRelayUrls(circleId, { relays: sa.relays?.list?.() ?? [], relaysOf: relaysFor }); } catch { return []; }
  }
  /**
   * THE BODY THE RECOVERY FILE AND THE POD'S REGISTRY COPY CARRY (one wrapper, so a restore from either names the same):
   * each circle's own rows (circleSnapshotsOf) and, on each circle's record, the point it rides now.
   */
  async function recoveryBodyOf(body, opts) {
    const snapshots = await circleSnapshotsOf(body, opts);
    return { ...snapshots, body: bodyWithRosters({ body: bodyWithRiddenRelays({ body, riddenFor: riddenRelaysFor }), rosters: snapshots.rosters }) };
  }
  async function circleSnapshotsOf(body, { carriesMembers = () => true } = {}) {
    // every SELF's circles: the default's and each persona's (a restored device that is handed a persona later finds
    // that persona's circles' rosters in the same file — read here as that persona, through the waist)
    const circleIds = selfCircleIdsOf(body);
    // THE MEMBER LIST, per circle (Frits, 2026-09-13: "why not back up the roster itself?"): the file
    // carries each ticked circle's roster — the trail rows and the member rows, the same a sibling
    // would serve as a seed — for every circle the person ticked; all of them unless the caller says
    // otherwise (`rosters`: the ticked circle ids). Without it a restored device gets the circle's
    // name and nobody to reach (`recoveryBootstrap.js`). The device's own registry is not changed —
    // the choice belongs to the file being written.
    const rosters = {};
    const carried = {};
    // the circles' RULES rows (a circle's name is their text): for EVERY circle in the file, ticked for its roster or not
    let allRules = [];
    try {
      const got = await callSkill('pinboard', 'listOpenRequests', { type: 'group-rules' });
      allRules = Array.isArray(got?.items) ? got.items : (Array.isArray(got) ? got : []);
    } catch { allRules = []; }
    const rulesOf = (circleId) => allRules.filter((it) => it?.source?.groupId === circleId);
    for (const circleId of circleIds) {
      if (!carriesMembers(circleId)) {
        carried[circleId] = null;
        const named = rosterSnapshot({ rows: [], members: [], rules: rulesOf(circleId) });
        if (named) rosters[circleId] = named;
        continue;
      }
      let rows = [];
      let members = [];
      try {
        const all = await callSkill('pinboard', 'listOpenRequests', { type: 'membership-redemption' });
        const items = Array.isArray(all?.items) ? all.items : (Array.isArray(all) ? all : []);
        rows = items.filter((it) => it?.source?.groupId === circleId);
      } catch { rows = []; }
      try { members = (await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? []; } catch { members = []; }
      const snap = rosterSnapshot({
        rows, members, rules: rulesOf(circleId),
        // This device's proven address in the circle — the same announcement the seed serve introduces
        // itself back with (`rosterSeed`), minted while this device still holds the key.
        ownAnnouncement: ownCircleAddressAnnouncement({
          // the circle's OWN self: in a persona's circle the persona — never the default's webid there
          circleId, memberWebid: circleSelfRef(circleId), circleAddressFor,
          signCircleAddress: (cid2, address, member) => signCircleLinkFromSeed(circleSeedFor(cid2), cid2, cid2, address, member ?? circleSelfRef(cid2)),
          memberProofFor: (c, address) => memberProofFor(c, address),
        }),
      });
      rosters[circleId] = snap;
      carried[circleId] = snap ? snap.members.filter((m) => m.webid !== circleSelfRef(circleId)).length : null;
    }
    return { circleIds, rosters, carried };
  }

  hostAgent.register('exportRecoveryFile', async ({ parts }) => {
    try {
      const strategy = recoverySealStrategy();
      if (!strategy) return [DataPart({ ok: false, error: 'no-recovery-seal' })];
      if (!agentsRegistryRef?.reload) return [DataPart({ ok: false, error: 'no-registry' })];
      const { body } = await agentsRegistryRef.reload();
      // THE MEMBER LIST, per circle (Frits, 2026-09-13: "why not back up the roster itself?"): every ticked circle's
      // roster; all of them unless the caller says otherwise (`rosters`: the ticked circle ids). The rules rows go for
      // every circle. One snapshot function for the file and the pod's registry copy (circleSnapshotsOf).
      const ticked = Array.isArray(parts?.[0]?.data?.rosters) ? new Set(parts[0].data.rosters) : null;
      const { circleIds, carried, body: carriedBody } = await recoveryBodyOf(body, { carriesMembers: (id) => !ticked || ticked.has(id) });
      const file = sealRecoveryFile({ strategy, body: carriedBody });
      return [DataPart({ ok: true, file, circles: circleIds.length, rosters: carried })];
    } catch (e) { return [DataPart({ ok: false, error: e?.message ?? 'export-failed' })]; }
  }, { visibility: 'private' });   // the sealed circle list: owner-only

  /** The circles a recovery file would carry — what the export door lists with its per-circle choice. */
  hostAgent.register('listRecoveryCircles', async () => {
    try {
      const memberships = await readSelfCircleMemberships().catch(() => ({}));
      // a circle's NAME from the one name read (listMyCircles' `names`: circleNamesFromRules), never its key: the
      // circles list holds bare ids, and reading a name off them named every circle by its key on the file screen
      let names = {};
      try { names = (await callSkill('pinboard', 'listMyCircles', {}))?.names ?? {}; } catch { names = {}; }
      const nameOf = new Map(Object.entries(names && typeof names === 'object' ? names : {}));
      const circles = Object.keys(memberships)
        .filter((id) => id && id !== tasksPrimaryCircleId && id !== 'household')
        .map((id) => ({ id, name: nameOf.get(id) ?? null }));
      return [DataPart({ ok: true, circles })];
    } catch (e) { return [DataPart({ ok: false, error: e?.message ?? 'list-failed' })]; }
  }, { visibility: 'private' });

  /**
   * LAND EACH CIRCLE'S OWN ROWS (a recovery file's, or the pod registry copy's after a pull or a merge): through the
   * roster seed's own ingest, the device's own call (id-preserved, first-write-wins for trail rows; rules rows fold by
   * version), and the owner's own proven address through the announce's door. One landing for the file and the pod.
   * @returns {Promise<number>} how many circles' rows landed
   */
  async function landCircleSnapshots(snapshots) {
    let landed = 0;
    // only a circle the person is IN lands (the registry, as it now stands, holds its membership): a snapshot is never
    // the way a left circle comes back
    // every SELF's circles (the general persona's and each persona's), as the export reads them
    let memberOf = new Set();
    try {
      const { body } = await agentsRegistryRef.reload();
      memberOf = new Set(selfCircleIdsOf(body));
    } catch { memberOf = new Set(Object.keys(await readSelfCircleMemberships().catch(() => ({})))); }
    for (const [circleId, snap] of Object.entries(snapshots ?? {})) {
      if (!memberOf.has(circleId)) continue;
      try {
        const r = await callSkill('pinboard', 'recordRosterSeed', { groupId: circleId, rows: snap.rows, members: snap.members, ...(Array.isArray(snap.rules) ? { rules: snap.rules } : {}) });
        // a circle whose own rows landed CHANGED here: said through the one signal every shell hears (agent.onCircleChanged;
        // a launcher re-reads its list for a circle it does not hold yet), so a pod or file restore paints in place
        if (r && !r.error) { landed += 1; circleChanged(circleId, 'landed'); }
        // The owner's own proven address from before the wipe — through the announce's receive door,
        // proof re-verified, so what the owner said with it binds on this device too.
        if (snap?.own) {
          await callSkill('pinboard', 'recordCircleAddressAnnouncement', {
            groupId: circleId, memberWebid: snap.own.memberWebid, circleAddress: snap.own.circleAddress,
            circleAddressProof: snap.own.circleAddressProof,
          });
        }
      } catch (err) { if (typeof console !== 'undefined') console.warn(`[restore] ${String(circleId).slice(0, 12)}…: the file's roster did not land: ${err?.message ?? err}`); }
    }
    return landed;
  }

  const importRecoveryFileText = async (file) => {
    if (!String(file ?? '').trim()) return { ok: false, error: 'unreadable-file' };
    const strategy = recoverySealStrategy();
    if (!strategy) return { ok: false, error: 'no-recovery-seal' };
    if (!agentsRegistryRef?.register) return { ok: false, error: 'no-registry' };
    let body;
    try { body = openRecoveryFile({ strategy, file: String(file) }); }
    catch (e) { return { ok: false, error: e?.code ?? 'unreadable-file' }; }
    try {
      let agents = 0;
      for (const entry of (Array.isArray(body?.agents) ? body.agents : [])) {
        if (!entry?.agentId) continue;
        await agentsRegistryRef.register(entry);
        agents += 1;
      }
      const { reopened } = await reopenMemberCircles();
      // THE ROSTERS the file carried land through the seed's own ingest (id-preserved, first-write-wins),
      // so the circles have members before anything is asked of anyone.
      const landed = await landCircleSnapshots(rostersOf(body));
      // the circles this file lists with only this person: the retire's finish screen proposes them if they stay held
      try {
        const selfRefs = [chatId.pubKey, ...[...personas.values()].map((p) => p?.chatId?.pubKey)];
        await hostVault.set(RESTORE_ALONE_KEY, JSON.stringify(aloneCirclesOf(body, selfRefs)));
        await hostVault.set(RESTORE_ALONE_ADMIN_KEY, JSON.stringify(aloneAsAdminOf(body, selfRefs)));
        await hostVault.set(RESTORE_FOUNDINGS_KEY, JSON.stringify(foundingsOf(body, selfRefs)));
      } catch { /* nothing proposed: the hold waits for an answer, as before */ }
      // THE BOOTSTRAP: the members the file named become an enrol offer — the same artefact the
      // add-a-device path consumes (announce this device's fresh address to every member, pull every
      // lane from them; the roster itself is already here, so no seed is asked). Stashed where the
      // shell's boot-time consume looks, when the shell handed that storage in, so it also retries on
      // the next launch; returned as well, so the shell can consume it NOW rather than after a relaunch.
      let bootstrap = null;
      try {
        const entry = body.agents.find((a) => a?.agentId === 'default') ?? null;
        const made = bootstrapOfferFromRosters({ body, selfPubKey: chatId.pubKey, memberships: circleMembershipsOf(entry ?? {}) });
        if (made) {
          let stashed = false;
          if (opts.enrollOfferStorage) {
            try { stashed = (await stashEnrollOffer(opts.enrollOfferStorage, made.offer)).ok === true; } catch { stashed = false; }
          }
          bootstrap = { ...made, rosters: landed, stashed };
          // Consume it NOW, through the shell's own consume (it attaches `bootstrapFromStashedOffer`
          // at connect, with its presence registration and content pulls): a restored device should
          // hear its circles again on this launch, not the next. After the reply, so the door paints
          // the circles that came back while the announce and the pulls go out.
          if (stashed) setTimeout(() => { try { selfAgent?.bootstrapFromStashedOffer?.(); } catch { /* retried at the next boot from the stash */ } }, 0);
        }
      } catch { bootstrap = null; }
      return { ok: true, agents, circles: reopened, bootstrap };
    } catch (e) { return { ok: false, error: e?.message ?? 'import-failed' }; }
  };
  hostAgent.register('importRecoveryFile', async ({ parts }) => [DataPart(await importRecoveryFileText(parts?.[0]?.data?.file))],
    { visibility: 'private' });   // writes the registry: owner-only

  /* ─── The RESTORE-FINISH flow's ops: what came back, where from, and what the person wants ──────
   * Declared as the `restore-finish` flow on the household manifest; the shells paint its pauses. */
  hostAgent.register('restoreStatus', async () => {
    // Asked once: clear the note the ceremony left, whatever happens next (My data has the doors).
    try { await ownerRootVault.delete?.(RESTORE_PENDING_KEY); } catch { /* best-effort */ }
    restorePendingAtBoot = false;
    const memberships = await readSelfCircleMemberships().catch(() => ({}));
    const circles = Object.keys(memberships).filter((id) => id && id !== tasksPrimaryCircleId && id !== 'household');
    const myDeviceId = enrolledDevice?.deviceId ?? custody.deviceId ?? null;
    let otherDevices = [];
    try {
      const cur = await agentsRegistryRef?.lookup?.('default');
      otherDevices = Object.entries(deviceDelegationsOf(cur))
        .filter(([id, rec]) => id !== myDeviceId && rec?.revoked !== true)
        .map(([id, rec]) => ({ deviceId: id, label: rec?.label ?? null }));
    } catch { otherDevices = []; }
    const carrier = registryCarrierStatus();
    return [DataPart({
      ok: true, outcome: circles.length ? 'ready' : 'empty',
      circles: circles.length, circleIds: circles, otherDevices, otherDeviceCount: otherDevices.length,
      carrier: carrier?.mode === 'cache' ? 'pod' : 'local', probe: carrier?.probe ?? null,
    })];
  }, { visibility: 'private' });

  // THE POD SESSION IS READY (a sign-in in place, a session restored after a cold boot): the ONE door for every mirror
  // that is pod-backed "when you are signed in" and was attached only at boot. The registry (its probe gate as at boot,
  // a pod copy this device has not read merged in), the settings (the same gate, then the register read again from the
  // pod), and the history mirror (its own sync, kicked as a switch change kicks it). Each is a no-op once attached.
  // THE DOOR TRIES AGAIN while the pod could not be reached (a start offline with the session held: the probe answers
  // `transport` and the registry stays local). Nothing else calls the door when the network returns, so the door keeps
  // its own retry, doubling from `pod.sessionRetryMs` up to a cap, until the registry attaches; then it stops.
  const POD_DOOR_RETRY_CAP_MS = 5 * 60_000;
  const podDoorRetry = { timer: null, delay: 0 };
  const podDoorRetryLater = () => {
    if (podDoorRetry.timer) return;
    const first = Number(opts.podSessionRetryMs ?? paramsService.register.valueOf('pod.sessionRetryMs')) || 15_000;
    podDoorRetry.delay = podDoorRetry.delay ? Math.min(podDoorRetry.delay * 2, POD_DOOR_RETRY_CAP_MS) : first;
    podDoorRetry.timer = setTimeout(() => {
      podDoorRetry.timer = null;
      openPodSessionDoor().catch(() => {});
    }, podDoorRetry.delay);
    podDoorRetry.timer?.unref?.();
  };
  hostAgent.register('podSessionReady', async () => openPodSessionDoor(), { visibility: 'private' });
  // THE MIRROR WRITES WHAT IT HOLDS NOW (the shells, when the app goes to the background): no mirror running is no error
  hostAgent.register('flushHistoryMirror', async () => {
    if (!historyMirror) return [DataPart({ ok: true, flushed: false })];
    try { await historyMirror.flush(); return [DataPart({ ok: true, flushed: true })]; }
    catch (e) { return [DataPart({ ok: false, error: e?.message ?? 'flush-failed' })]; }
  }, { visibility: 'private' });
  async function openPodSessionDoor() {
    try {
      let settings = false;
      try { settings = await attachSettingsMedium(); if (settings) await paramsService.hydrate(); } catch { settings = false; }
      try { await historyMirrorSync?.(); } catch { /* the history mirror retries at its next kick */ }
      const st = await attachRegistryLater();
      // circles the pod brought in open now, in this start (as the boot's re-open loop does for a boot-time pull)
      let reopened = [];
      if (st?.merged || st?.pulled) {
        // each circle's own rows from the pod copy (its rules: a one-member circle is then listed and named), then open
        try { await landCircleSnapshots(registryPodSnapshots()); } catch { /* the rows land at the next pull */ }
        try { reopened = (await reopenMemberCircles())?.reopened ?? []; } catch { reopened = []; }
      }
      if (st?.mode !== 'cache' && st?.probe === 'transport') podDoorRetryLater();
      else podDoorRetry.delay = 0;
      return [DataPart({ ok: true, settings, reopened, mode: st?.mode ?? 'local', probe: st?.probe ?? null, merged: Boolean(st?.merged), pulled: Boolean(st?.pulled) })];
    } catch (e) { return [DataPart({ ok: false, error: e?.message ?? 'attach-failed' })]; }
  }

  hostAgent.register('restoreSource', async ({ parts }) => {
    const source = String(parts?.[0]?.data?.source ?? '');
    if (source === 'later') return [DataPart({ ok: true, outcome: 'later', source })];
    // FROM THE POD (the screen names it): the shared sign-in op runs; on the phone it completes in place and its
    // pod-session door brings the circle list in; on the web it navigates away and the boot after it pulls the list
    if (source === 'pod') {
      // WHICH POD: the person chooses it on the screen (the same picker as My data); after a wipe nothing is known, so
      // nothing is guessed (the default provider is not this person's pod)
      const issuer = String(parts?.[0]?.data?.issuer ?? '').trim();
      if (!issuer) return [DataPart({ ok: false, outcome: 'issuer-required', error: 'issuer-required', source })];
      let signed = null;
      try { signed = await callSkill('basis', 'signin', { issuer }); } catch (e) { signed = { ok: false, error: e?.message ?? String(e) }; }
      if (signed?.ok === false) return [DataPart({ ok: false, outcome: 'pod-failed', error: signed.error ?? 'signin-failed', source })];
      if (signed?.opening) return [DataPart({ ok: true, outcome: 'pod-opening', source })];
      const circleIds = Object.keys(await readSelfCircleMemberships().catch(() => ({})))
        .filter((id) => id && id !== tasksPrimaryCircleId && id !== 'household');
      if (!circleIds.length) return [DataPart({ ok: false, outcome: 'pod-empty', error: 'pod-empty', source })];
      return [DataPart({ ok: true, outcome: 'ok', source, circles: circleIds.length, circleIds })];
    }
    if (source !== 'file') return [DataPart({ ok: false, outcome: 'error', error: 'source-required' })];
    const r = await importRecoveryFileText(parts?.[0]?.data?.file);
    if (!r.ok) return [DataPart({ ok: false, outcome: r.error, error: r.error, source })];
    return [DataPart({ ok: true, outcome: 'ok', source, agents: r.agents, circles: r.circles.length, circleIds: r.circles })];
  }, { visibility: 'private' });

  hostAgent.register('restoreIntent', async ({ parts }) => {
    // The question: could anyone else still use the old device? Recorded on the plain marker vault so the
    // done-screen (and a later look) can say which answer was given; it decides copy, never custody.
    const intent = String(parts?.[0]?.data?.intent ?? '');
    if (!['broken', 'lost', 'adding'].includes(intent)) return [DataPart({ ok: false, outcome: 'error', error: 'intent-required' })];
    try { await ownerRootVault.set('restore-intent', JSON.stringify({ intent, at: new Date().toISOString() })); } catch { /* best-effort */ }
    return [DataPart({ ok: true, outcome: intent, intent })];
  }, { visibility: 'private' });

  // WHICH PERSONAS THIS DEVICE MAY STILL RECEIVE — the person's personas (the registry, as a restore brought it back)
  // that this device does not run; the picker's list after a restore. Names only, from the person's own registry.
  // PAUSE / RESUME A PERSONA ON THIS DEVICE — local and reversible, no phrase: the device entry `paused-personas` (read at
  // boot by `runPersona`, so the next boot runs it or not). Nothing reaches the registry or any peer; its keys and data
  // stay sealed where they are. The primary (the self this device speaks as) cannot be paused, nor a self not held here.
  const heldHere = async (pid) => {
    if (personas.has(pid)) return true;
    if (!ownerRoot) return (await readIdList(HELD_PERSONAS_VAULT_KEY)).includes(pid);
    try { const e = await agentsRegistryRef?.lookup?.(pid); return e?.role === 'profile'; } catch { return false; }
  };
  const setPaused = async (pid, on) => {
    if (typeof pid !== 'string' || !/^p-[0-9a-f]{12}$/.test(pid)) return pid === primaryId ? { ok: false, error: 'primary' } : { ok: false, error: 'not-held' };
    if (pid === primaryId) return { ok: false, error: 'primary' };
    if (!(await heldHere(pid))) return { ok: false, error: 'not-held' };
    const cur = new Set(await readIdList(PAUSED_PERSONAS_VAULT_KEY));
    if (on) cur.add(pid); else cur.delete(pid);
    await chatVault.set(PAUSED_PERSONAS_VAULT_KEY, JSON.stringify([...cur]));
    if (opts.deviceLog) {
      const entry = makeAgentTrailEntry({ actor: chatId?.pubKey ?? 'owner', op: on ? 'pause-persona' : 'resume-persona', kind: 'settings-change', target: { kind: 'persona', ref: pid }, via: 'owner', outcome: 'ok' });
      if (entry) opts.deviceLog.append(entry);
    }
    // the name rides back, so a typed `/pauze Werk` is answered in the screen's own words
    let name = null;
    try { name = (await agentsRegistryRef?.lookup?.(pid))?.name ?? null; } catch { /* nameless */ }
    // NOT reloadRequired: a pause or a resume changes what the NEXT start runs; this process is still the same selves
    // until then and loses nothing written in it, so the restart stop does not stand (restartRequired.js)
    return { ok: true, paused: on, takesEffectNextStart: true, personaId: pid, name };
  };
  hostAgent.register('pausePersona', async ({ parts }) => {
    return [DataPart(await setPaused(parts?.[0]?.data?.personaId, true))];
  }, { visibility: 'private' });
  hostAgent.register('resumePersona', async ({ parts }) => [DataPart(await setPaused(parts?.[0]?.data?.personaId, false))], { visibility: 'private' });
  // WHAT THE PERSON READ, ON ALL THEIR DEVICES: one read-marks row per self and group in the own-devices store, carried
  // to that self's siblings by the own lane (the row's `createdBy` is the self, which picks the lane). A circle's self
  // is the persona the circle belongs to; a contact's is the one the caller names (the default otherwise).
  hostAgent.register('markRead', async ({ parts }) => {
    const { group, read, selfId: asked } = parts?.[0]?.data ?? {};
    if (typeof group !== 'string' || !group || !Array.isArray(read)) return [DataPart({ ok: false, error: 'group and read required' })];
    const selfId = typeof asked === 'string' && asked ? asked : profileIdOf(group);
    const store = await getOwnStore();
    const id = readMarksIdOf(selfId, group);
    const next = nextReadMarks((await store.get?.(id)) ?? null, { selfId, group, add: read, windowDays: paramsService.register.valueOf(NOTIFY_WINDOW_KEY) });
    if (!next) return [DataPart({ ok: true, changed: false })];
    const by = (selfId !== 'default' ? personas.get(selfId)?.chatId?.pubKey : null) ?? undefined;
    await store.put(next, by ? { by } : {});
    return [DataPart({ ok: true, changed: true, count: next.read.length })];
  }, { visibility: 'private' });
  hostAgent.register('listReadMarks', async () => {
    const store = await getOwnStore();
    const rows = ((await store.list?.()) ?? []).filter((r) => r?.type === 'read-marks');
    return [DataPart({ ok: true, rows })];
  }, { visibility: 'private' });
  // REMOVE A PERSONA FROM THIS DEVICE — a ceremony with the phrase (the same proof the revoke asks), scoped to ONE
  // persona: (1) this device's delegation under THAT persona tombstoned — every other self's records untouched; (2) its
  // addresses in that persona's circles retired, as that persona; (3) its row on the private device map removed; (4) then
  // wiped here: its three slots, its circles' local content, its place in the held and paused lists. Not undoable here.
  // Refused: a root-custody device (the root derives every persona — nothing to tombstone), the primary (the key-holder:
  // its seed is this device's at-rest key), a paused persona (it must speak to retire its addresses — resume it first).
  hostAgent.register('removePersonaHere', async ({ parts }) => {
    const proof = verifyOwnerPhrase(String(parts?.[0]?.data?.mnemonic ?? ''));
    if (!proof.ok) return [DataPart({ ok: false, outcome: proof.outcome, error: proof.outcome })];
    const pid = parts?.[0]?.data?.personaId;
    if (ownerRoot) return [DataPart({ ok: false, error: 'root-custody' })];
    const isKeyHolder = pid === primaryId;
    if (!isKeyHolder && (typeof pid !== 'string' || !/^p-[0-9a-f]{12}$/.test(pid) || !(await heldHere(pid)))) return [DataPart({ ok: false, error: 'not-held' })];
    const pausedNow = await readIdList(PAUSED_PERSONAS_VAULT_KEY);
    if (pausedNow.includes(pid)) return [DataPart({ ok: false, error: 'paused' })];
    const rt = personas.get(pid);
    const wire = rt?.enrolledDevice?.deviceId ?? null;
    if (!rt || !wire) return [DataPart({ ok: false, error: 'not-running' })];
    const { root } = proof;
    // THE KEY-HOLDER: the primary's delegation seed is this device's at-rest key. It is removed only after the device is
    // RE-KEYED under the next held self it runs (not paused): every sealed backing resealed under that self's
    // delegation-derived key, then the key door and the custody marker moved to it (a failed move reseals back). The last
    // self is refused — removing it is retiring the device (the revoke ceremony). Every write after the re-key goes
    // through the NEW key (the running wrappers still hold the old one).
    // THE KEY-HOLDER: the primary's delegation seed is this device's at-rest key. It can go only if another self this
    // device RUNS (not paused) can take the keys — else `last-self` (removing the last self is retiring the device: the
    // revoke ceremony). Everything that writes through the live wrappers runs FIRST (2a's steps below); the re-key is the
    // LAST act, with no write after the cutover (every wrapper in memory still holds the old key).
    let next = null;
    if (isKeyHolder) {
      next = [...personas.keys()].find((id) => id !== pid && !pausedNow.includes(id)) ?? null;
      const nrt = next ? personas.get(next) : null;
      if (!next || !(nrt?.deviceDerivationSeed instanceof Uint8Array) || !nrt?.enrolledDevice?.deviceId) return [DataPart({ ok: false, error: 'last-self' })];
    }
    const pSeed = root.deriveAgentSeed(pid);
    const pDeviceSeed = deriveDeviceSeed(pSeed, wire);
    // 1 — the tombstone, under this persona alone. It is the GATE: nothing after it runs unless it is READ BACK revoked —
    // a device wiped while its delegation is still live on the row (and its device-map row gone) is the worst outcome.
    const strict = (p, ms = 5000) => Promise.race([p, new Promise((_, rej) => { setTimeout(() => rej(new Error('timeout')), ms); })]);
    let entry = null;
    try { entry = await strict(agentsRegistryRef?.lookup?.(pid)); } catch { entry = null; }
    // a ceremony needs the row it tombstones (a persona's row here may be missing or stale — never mint over nothing)
    if (!entry) return [DataPart({ ok: false, error: 'no-record' })];
    try {
      const rec = deviceDelegationOf(entry, wire);
      let props = entry.properties ?? {};
      if (!rec) {
        const minted = signDeviceDelegation(root.deriveProfileAuthority(pid), { profileId: pid, deviceId: wire, pubKey: deviceDelegationPubKey(pDeviceSeed) });
        props = registrySetDeviceDelegation(props, wire, { ...minted, revoked: true, revocation: signDeviceRevocation(root.deriveProfileAuthority(pid), { profileId: pid, deviceId: wire }) });
      } else if (rec.revoked !== true) props = registrySetDeviceDelegation(props, wire, { revoked: true, revocation: signDeviceRevocation(root.deriveProfileAuthority(pid), { profileId: pid, deviceId: wire }) });
      if (props !== (entry.properties ?? {})) await strict(agentsRegistryRef.register({ ...entry, properties: props }));
      const back = await strict(agentsRegistryRef.lookup(pid));
      if (deviceDelegationOf(back, wire)?.revoked !== true) throw new Error('the tombstone did not read back');
    } catch (err) {
      console.warn(`[remove-persona] the tombstone was not written — nothing else was done: ${err?.message ?? err}`);
      return [DataPart({ ok: false, error: 'storage' })];
    }
    // 2 — its addresses in its circles, retired as it (this device is leaving them: its own address included)
    const circleIds = Object.keys(circleMembershipsOf(entry ?? {}));
    const retiredIn = circleIds.length ? await retireAddresses({ root, circleIds, includeOwn: true, addressFor: (cid) => deriveCircleAddress(pDeviceSeed, cid) }) : [];
    // 3 — its row on the private device map (rides its own lane to its other devices)
    try { const st = await getOwnStore(); await st.delete(`device-link:${wire}`); } catch (err) { console.warn(`[remove-persona] the device-map row stays: ${err?.message ?? err}`); }
    // 4 — wiped here: its circles' local content, its slots, its place in the lists
    for (const cid of circleIds) { try { await selfAgent?.forgetCircleContent?.(cid); } catch { /* best-effort */ } }
    const slots = personaVault(chatVault, pid);
    for (const k of PERSONA_SLOT_KEYS) { try { await slots.delete(k); } catch { /* gone already */ } }
    await chatVault.set(HELD_PERSONAS_VAULT_KEY, JSON.stringify((await readIdList(HELD_PERSONAS_VAULT_KEY)).filter((x) => x !== pid)));
    await chatVault.set(PAUSED_PERSONAS_VAULT_KEY, JSON.stringify((await readIdList(PAUSED_PERSONAS_VAULT_KEY)).filter((x) => x !== pid)));
    if (opts.deviceLog) {
      const e = makeAgentTrailEntry({ actor: chatId?.pubKey ?? 'owner', op: 'remove-persona', kind: 'settings-change', target: { kind: 'persona', ref: pid }, via: 'owner', outcome: 'ok' });
      if (e) opts.deviceLog.append(e);
    }
    // 5 — THE RE-KEY, LAST (the key-holder only): every sealed backing resealed under the next self's delegation-derived
    // key, then the key door + marker moved to it. Nothing is written after the cutover. A failed move reseals back and
    // says `storage`: the old primary is already gone here, so the next start asks for the recovery phrase.
    if (isKeyHolder) {
      const nrt = personas.get(next);
      const nextSeed = nrt.deviceDerivationSeed;
      const newKey = deriveVaultAtRestKeyFrom(nextSeed);
      const resealed = [];
      try {
        await freezePeerBindings();
        // one rotation: the reseal and the key door move together; a failure reseals back and keeps the key in force
        await atRestHolder.rotate(async (oldKey) => {
          try {
        for (const backing of sealedBackings) { await resealVault({ backing, oldKey, newKey }); resealed.push(backing); }
        const moved = await cutoverToDelegation({ rootKeyStore, markerVault: ownerRootVault, delegationSeed: nextSeed, deviceId: nrt.enrolledDevice.deviceId, profileId: next, fingerprint: custody.fingerprint ?? undefined });
        if (!moved) throw new Error('the key door did not take the next self\'s seed');
            return newKey;
          } catch (err) {
            for (const backing of resealed) { try { await resealVault({ backing, oldKey: newKey, newKey: oldKey }); } catch { /* the phrase restores */ } }
            throw err;
          }
        });
      } catch (err) {
        console.warn(`[remove-persona] the re-key failed — the next start asks for the recovery phrase: ${err?.message ?? err}`);
        return [DataPart({ ok: false, error: 'storage', rekeyFailed: true })];
      }
      await rt?.forgetPeerKeys?.();   // the removed self's remembered peer keys, zeroed before the reload
      return [DataPart({ ok: true, personaId: pid, deviceId: wire, retiredIn, reloadRequired: true, rekeyedTo: next })];
    }
    await rt?.forgetPeerKeys?.();   // the removed self's remembered peer keys, zeroed before the reload
    return [DataPart({ ok: true, personaId: pid, deviceId: wire, retiredIn, reloadRequired: true })];
  }, { visibility: 'private' });
  // WHAT THE NEARBY ROOM SEES OF A SELF — its level, on THAT self's disclosure under the reserved context `nearby`: the
  // one writer (the general disclosure op refuses the context). The person's, not the device's: it rides the registry.
  hostAgent.register('setNearbyLevel', async ({ parts }) => {
    const d = parts?.[0]?.data ?? {};
    const pid = typeof d.personaId === 'string' && d.personaId ? d.personaId : primaryId;
    const writes = nearbyLevelWrites(d.level);
    if (!writes) return [DataPart({ ok: false, error: 'unknown-level' })];
    if (!personas.has(pid)) return [DataPart({ ok: false, error: 'not-held' })];
    try {
      const cur = await agentsRegistryRef?.lookup?.(pid);
      if (!cur) return [DataPart({ ok: false, error: 'no-record' })];
      let disclosure = cur.disclosure ?? { perContext: {} };
      for (const w of writes) disclosure = setDisclosurePolicy(disclosure, NEARBY_CONTEXT, w.key, { enabled: w.enabled, ...(w.rung ? { rung: w.rung } : {}) });
      await agentsRegistryRef.register({ ...cur, disclosure });
      return [DataPart({ ok: true, personaId: pid, level: d.level })];
    } catch (e) { return [DataPart({ ok: false, error: e?.message ?? 'set-failed' })]; }
  }, { visibility: 'private' });
  // THE PERSONAS ON THIS DEVICE, as the "Persona's op dit apparaat" screen lists them: every self it holds — running or
  // paused — with whether it is the primary (which cannot be paused).
  hostAgent.register('listPersonasHere', async () => {
    try {
      const paused = new Set(await readIdList(PAUSED_PERSONAS_VAULT_KEY));
      const ids = new Set([...personas.keys()]);
      if (!ownerRoot) for (const id of await readIdList(HELD_PERSONAS_VAULT_KEY)) ids.add(id);
      else for (const e of (await agentsRegistryRef?.list?.()) ?? []) if (e?.role === 'profile' && /^p-[0-9a-f]{12}$/.test(String(e.agentId))) ids.add(e.agentId);
      const out = [];
      for (const id of ids) {
        let name = null;
        try { name = (await agentsRegistryRef?.lookup?.(id))?.name ?? null; } catch { /* nameless */ }
        // removable here: held and running, not paused, on a delegated device (root custody derives every persona — there is
        // nothing of this device to tombstone)
        // (the primary too, since it can be re-keyed away: when another self it runs, not paused, can take the keys)
        const nextHolder = [...personas.keys()].some((o) => o !== id && !paused.has(o));
        const removable = !ownerRoot && personas.has(id) && !paused.has(id) && (id !== primaryId || nextHolder);
        out.push({ id, name, primary: id === primaryId, paused: paused.has(id), running: personas.has(id), removable });
      }
      return [DataPart({ ok: true, personas: out })];
    } catch (e) { return [DataPart({ ok: false, error: e?.message ?? 'list-failed' })]; }
  }, { visibility: 'private' });
  hostAgent.register('listReceivablePersonas', async () => {
    try {
      const out = [];
      for (const entry of (await agentsRegistryRef?.list?.()) ?? []) {
        const id = entry?.agentId;
        if (entry?.role !== 'profile' || typeof id !== 'string' || !/^p-[0-9a-f]{12}$/.test(id) || personas.has(id)) continue;
        if (pausedAtBoot.has(id) || (await readIdList(PAUSED_PERSONAS_VAULT_KEY)).includes(id)) continue;   // held here, only paused
        out.push({ id, name: entry.name ?? null });
      }
      // …and whether this device holds the recovery seal: one enrolled before the seal existed takes this step with
      // nothing ticked to receive only the seal
      return [DataPart({ ok: true, personas: out, hasRecoverySeal: !!recoverySealIdentity })];
    } catch (e) { return [DataPart({ ok: false, error: e?.message ?? 'list-failed' })]; }
  }, { visibility: 'private' });
  // THESE PERSONAS HERE TOO — the picker's act after a restore (or any time): the phrase typed again is the one moment
  // the root is in hand, and the picked personas are handed into this device's slots (`handPersonasInto`, the same
  // hand-over as the enrol ceremony). A reload runs them. Nothing picked hands over only the recovery seal (every phrase
  // ceremony leaves it), which is how a device enrolled before the seal existed gets it.
  hostAgent.register('receivePersonas', async ({ parts }) => {
    const proof = verifyOwnerPhrase(String(parts?.[0]?.data?.mnemonic ?? ''));
    if (!proof.ok) return [DataPart({ ok: false, outcome: proof.outcome, error: proof.outcome })];
    const picked = (Array.isArray(parts?.[0]?.data?.personas) ? parts[0].data.personas : []).filter((id) => typeof id === 'string' && /^p-[0-9a-f]{12}$/.test(id));
    try {
      const held = await handPersonasInto({
        root: proof.root, chatVault: chatVaultBacking, atRestKey: atRestHolder.current(), internalId: persona.internalDeviceId,
        label: persona.enrolledDevice?.label ?? null, personas: picked,
        // a persona removed here before is handed under its next generation: the old id's record is a tombstone
        isTombstoned: async (pid, wire) => { try { return deviceDelegationOf(await agentsRegistryRef?.lookup?.(pid), wire)?.revoked === true; } catch { return false; } },
      });
      // ...and each received persona REJOINS its circles at the next boot, as a restored device rejoins the default's:
      // the members it knows (the rosters the recovery file landed here) become a bootstrap offer — announce this
      // device's fresh address in each circle AS the persona, pull the lanes — the same offer the boot consumes.
      let bootstrap = null;
      if (picked.length > 0) try {
        // ONE bootstrap per received self (its own webid excluded from its circles' targets), merged into one offer with
        // each circle tagged with its persona — the consume binds each to its own before it says anything there
        const entries = [];
        const relays = [];
        for (const pid of picked) {
          const entry = await agentsRegistryRef?.lookup?.(pid);
          const own = circleMembershipsOf(entry ?? {});
          const webid = (await AgentIdentity.fromSeed(proof.root.deriveAgentSeed(pid), new VaultMemory())).pubKey;
          const rosters = {};
          for (const cid of Object.keys(own)) {
            const members = ((await rawPinboard('listGroupMembers', { groupId: cid }))?.members ?? []).filter((m) => m?.webid && m.webid !== webid);
            rosters[cid] = { rows: [], members };
          }
          const one = bootstrapOfferFromRosters({ body: bodyWithRosters({ body: {}, rosters }), selfPubKey: webid, memberships: own, persona: pid });
          if (!one) continue;
          entries.push(...one.entries);
          for (const url of one.relays) if (!relays.includes(url)) relays.push(url);
        }
        const made = entries.length ? { offer: encodeEnrollOffer({ relays, circles: entries }), circles: entries.length } : null;
        if (made) {
          let stashed = false;
          if (opts.enrollOfferStorage) { try { stashed = (await stashEnrollOffer(opts.enrollOfferStorage, made.offer)).ok === true; } catch { stashed = false; } }
          bootstrap = { ...made, stashed };
        }
      } catch { bootstrap = null; }
      // NOT reloadRequired: like a pause, a receive changes what the NEXT start runs (the persona's slots, the stashed
      // bootstrap); this process stays the default self at the same addresses, so nothing written after is lost and
      // the restart stop does not stand (receiveTakesEffectNextStart.test.js). The screens still say to start again.
      return [DataPart({ ok: true, held, takesEffectNextStart: true, ...(bootstrap ? { bootstrap } : {}) })];
    } catch (e) { return [DataPart({ ok: false, error: e?.message ?? 'hand-over-failed' })]; }
  }, { visibility: 'private' });
  hostAgent.register('restoreOwnerPhrase', async ({ parts }) => {
    const mnemonic = String(parts?.[0]?.data?.mnemonic ?? '').trim();
    let root;
    try { root = Bootstrap.fromMnemonic(mnemonic); }
    catch { return [DataPart({ ok: false, error: 'invalid-phrase' })]; }
    // THE PHRASE THIS DEVICE ALREADY IS changes nothing: it derives the authority this device speaks as, so a restore
    // would only forget the running self (the phone walk: the person's circle and name were gone). Said, not done.
    let alreadyYou = false;
    try { alreadyYou = Boolean(persona.authorityPubKeyB64) && authorityPubKeyB64Of(root.deriveProfileAuthority(primaryId)) === persona.authorityPubKeyB64; }
    catch { alreadyYou = false; }
    if (alreadyYou) return [DataPart({ ok: true, alreadyYou: true })];
    // a CHECK (the wizard, before its confirm step) restores nothing: it only says whether this phrase is already you
    if (parts?.[0]?.data?.checkOnly === true) return [DataPart({ ok: true, alreadyYou: false, checked: true })];
    try {
      // ONE implementation, shared with the first-run door (`ownerRootRestore.js`) — which used to have
      // its own, and restored nothing. The live chatAgent keeps its current identity until an app RELOAD
      // re-boots realAgent, which then finds this seed + owner root.
      const r = await restoreOwnerRoot({ mnemonic: root.toMnemonic(), rootKeyStore, chatVault: chatVaultBacking, markerVault: ownerRootVault });
      if (!r.ok) return [DataPart({ ok: false, error: r.detail ?? r.code })];
      await retireCurrentSelfRow();
      return [DataPart({ ok: true, reloadRequired: true })];
    } catch (e) { return [DataPart({ ok: false, error: e?.message ?? 'restore-failed' })]; }
  }, { visibility: 'private' });   // 2.4b — overwrites the owner root: owner-only


  /* folio's web-only handlers used to live here (~125 lines of mock-
   * real handlers registered on hostAgent). of the
   * integration-plan-2026-05-23 moved them into a dedicated browser
   * agent — see the `createBrowserFolioAgent` boot block below the
   * tasks/pinboard blocks, and the 'folio' branch in `callSkill`.
   *
   * shareFolder now issues a REAL PodCapabilityToken via
   * autoShare.mintShareToken; the other skills retained their
   * placeholder reply shapes (real bytes/pod-IO is deferred to slice
   * 5 + the mobile pivot).
   */

  // The host gate's trust registry — the door sets the tier of the people it admits here (setDoorCaller).
  let hostTrustRegistry = null;
  // The tasks bundle the host carries (composed below): its revocations and its record of what it issued are part of
  // this engine's answer. Until it is composed it answers nothing, so a token naming it is refused, never waved on.
  let tasksOnHost = null;
  /* Identity step 2.4a/2.4b — attach a PolicyEngine to hostAgent so scoped access is ENFORCED
   * (the gate was structurally absent: hostAgent.policyEngine was null, so taskExchange/A2ATransport
   * skipped it for host traffic). The owner-only CONTROL + secret-material skills (the phrase, the root,
   * enrolment, device retirement, recovery, surface grants) are 'private': SELF only, never granted — a
   * household bot's admin at 'trusted' reaches none of them. hostAgent is IN-PROCESS ONLY (InternalTransport;
   * no external peer can reach it), so the sole caller is the chat agent — the owner — named SELF below.
   * Reads stay 'authenticated'. Revocation feeds from the issuer-side agentsTokenRegistry. NO GATE, NO HOST: a
   * failure here (its sealed trust vault will not read, a tier will not write) stops the boot like the other sealed
   * vaults do. It used to be caught and warned, which left the gate absent, and the 'private' ops are what it guards. */
  {
    // Vault-backed TrustRegistry: unknown peers → 'authenticated'; the owner's chat identity → 'private' (self).
    hostTrustRegistry = new TrustRegistry(await sealedVault(opts.hostTrustVault ?? pickVault(storageName('vaultHostTrust'))));   // sealed: trust levels are metadata about people
    hostAgent.policyEngine = new PolicyEngine({
      trustRegistry: hostTrustRegistry,
      skillRegistry: hostAgent.skills,
      agentPubKey:   hostId.pubKey,
      // the owner's chat agent IS self here (two keys, one person): the only identity besides the host's own that
      // may reach a 'private' skill. Fixed at construction — nothing can be added to self later.
      selfIds:       [chatId.pubKey],
      // Deny wins across every source of the host's revocation truth: the agents app's issued tokens, every loaded
      // circle's task grants and bot bindings, and the grants lane (a revoke made on a sibling device).
      isRevoked:     anyRevoked([
        async (tokenId) => Boolean(await agentsTokenRegistry?.isRevoked(tokenId)),
        async (tokenId) => Boolean(await tasksOnHost?.isRevoked(tokenId)),
        async (tokenId) => Boolean(await surfaceGrants.isRevoked(tokenId)),
      ]),
      // …and a token presented here must be ON RECORD: one the agents app issued and holds, or one a loaded circle's
      // task grants or bot bindings list. A token signed by this key but on no record — minted off the record, or
      // naming a circle that is not loaded — is refused (`INVALID_TOKEN: not active`).
      isAllowed:     async (token) => Boolean(await agentsTokenRegistry?.holds?.(token?.id)) || Boolean(tasksOnHost?.isOnRecord(token)),
    });
    // The host's own key signs every token this engine verifies: it is `private` (self), or every token it issues would
    // die at its own door as signed by an issuer that is "not trusted".
    await hostTrustRegistry.setTier(hostId.pubKey, 'private');
    // The in-process chat caller is the owner's device — it is self, so it clears the 'private' host ops.
    await hostTrustRegistry.setTier(chatId.pubKey, 'private');
  }

  await Promise.all([
    hostAgent.start(),
    chatAgent.start(),
  ]);

  // hello-exchange so each agent knows the other.  InternalBus
  // delivers synchronously enough that one hello is sufficient.
  // The five in-process agents are ADOPTED, not greeted: a sealed hello between two agents in one process proves
  // nothing (this code holds both objects), and it cost a phone ~0.9 s of boot. Each side learns the other's key from
  // the objects themselves (SecurityLayer.adoptInProcessPeer — refused unless both are on this bus); the gate and the
  // fast path run as after a hello, and these keys are never handed to the person's other devices.
  const adoptInProcess = (peer) => {
    const theirs = chatAgent.security.adoptInProcessPeer(chatAgent.transport, peer.transport, peer.identity);
    const ours   = peer.security.adoptInProcessPeer(peer.transport, chatAgent.transport, chatId);
    if (theirs === 'refused' || ours === 'refused') throw new Error('realAgent: an in-process agent could not be adopted');
    // …and the peer's layer hears ONLY what its bus adopted: a closed roster, read live, fail-closed (it faces no wire)
    peer.security.setSenderAuthorizer(createInProcessSenderAuthorizer(peer.security));
  };
  adoptInProcess(hostAgent);

  // The household's demo items are DEMO data (ledger L1069): written only when a demo boot asks (`seedDemoData`;
  // `seedHousehold: false` still opts a demo fixture out). A real start writes none — and removes, once per device,
  // the copies earlier starts left behind (only the demo author's items with a demo text; `demoHouseholdSeed.js`).
  {
    const homeStore = householdService.stores.getStore(homeCircleId);
    if (seedDemoData) {
      if (opts.seedHousehold !== false) await seedDemoHousehold(homeStore, householdApp.addItem);
    } else {
      await sweepDemoSeedOnce({ store: homeStore, markerVault: ownerRootVault });
    }
  }

  /* ─── the tasks engine, carried by the host ───────────────────────────────────────────────────
   *
   * The tasks-v0 skills (addTask, claimTask, completeTask, listOpen, listMine, …) register on the HOST agent: one
   * agent per person, so the host key signs every task grant and bot token and the host engine judges every call.
   * The tasks key this device held before is retired: read ONCE, before it is forgotten, so a bot binding it signed
   * can be checked and re-signed by the host (`BotAgentRegistry.restoreAll`); then its prefix is emptied. An emptied
   * prefix holds no key, so later boots re-sign nothing — the forgetting is the one-shot marker.
   */
  const retiredTasksVault = opts.tasksIdentityVault ?? pickVault(storageName('vaultTasksId'));
  let retiredBotIssuer = null;
  try {
    // an EMPTY prefix holds no key to read: not sealed, so not written (its sentinel was set and removed again at every
    // start, two writes for nothing; the start-writes count on the phone)
    const retiredKeys = await retiredTasksVault.list();
    const sealed = retiredKeys.length ? await sealedVault(retiredTasksVault) : null;
    if (sealed && await sealed.has('agent-privkey')) retiredBotIssuer = (await AgentIdentity.restore(sealed)).pubKey;
  } catch (e) { console.warn('[realAgent] the retired tasks key could not be read — its bot bindings will be dropped, not re-signed:', e?.message ?? e); }
  // the task grants' durable store: the host's, one record per circle inside it
  const hostGrantsVault = await sealedVault(opts.hostGrantsVault ?? pickVault(storageName('vaultHostGrants')));
  // Register the chatAgent's pubKey as the local member ("admin")
  // AND keep the legacy webid:* members for demo cross-actor tests.
  // Real tasks-v0 skills use `from` (caller) to look up the actor's
  // role; without the chatAgent's pubKey in the member list, every
  // call from basis would be treated as a stranger + denied
  // by RolePolicy.
  // WHICH CIRCLE the tasks engine runs in when the shell names none. An engine is verbs over the circle's ONE store,
  // not a store of its own: on the bot (`tasksCircleId`, the box) its tasks are the household circle's, so a task
  // on a list (Klusjes) is the engine's to list, claim and complete. The painting shells keep their own default.
  const tasksDefaultCircleId = botHouseholdId ?? ((typeof opts.tasksCircleId === 'string' && opts.tasksCircleId) ? opts.tasksCircleId : 'cc-default');
  const tasksCircle = await createBrowserMultiCircleTasksAgent({
    bus,
    agent: hostAgent,
    retiredBotIssuer,
    // the host that may vouch for a door's person (`actor`): its caller here is the owner's chat agent
    hostKey: chatId.pubKey,
    identityVault: hostGrantsVault,
    // THE ONE MEMBERSHIP ANSWER for the tasks app's authority gates: this circle's folded roster,
    // read through the waist. The tasks bundle composes its own member list locally (with this
    // device as admin of its primary circle), so a gate reading that list let any member grant
    // themselves a task-scoped authority. Asking the host instead means the answer is the circle's,
    // not the device's.
    circleRoleOf: async (circleId, webid) => {
      if (!circleId || !webid) return null;
      try {
        const r = await callSkill('pinboard', 'listGroupMembers', { groupId: circleId });
        const rows = Array.isArray(r?.members) ? r.members : [];
        return rows.find((m) => (m?.webid ?? m?.pubKey) === webid)?.role ?? null;
      } catch { return null; }
    },
    primaryCircleConfig: opts.tasksCircleConfig ?? {
      circleId:  tasksDefaultCircleId,
      name:    'Onderling tasks',
      kind:    'household',
      members: [
        // chatAgent's pubKey is what tasks-v0 sees as `from`; bind
        // it to the local-demo-user webid + admin role. This is the
        // only real member of a fresh circle — the creator.
        { webid: chatId.pubKey, role: 'admin' },
        // Demo-only aliases (Anne/Karl/Maria) — gated behind the opt-in
        // seedDemoData flag (OFF by default) so a fresh REAL circle's roster
        // holds only real members. With the flag on they let the demo +
        // journey fixtures that mention these webids resolve to circle members.
        ...(seedDemoData ? [
          { webid: 'webid:anne',  displayName: 'Anne',  role: 'coordinator' },
          { webid: 'webid:karl',  displayName: 'Karl',  role: 'member'      },
          { webid: 'webid:maria', displayName: 'Maria', role: 'member'      },
        ] : []),
      ],
    },
    // Mirrors `opts.pinboardPersistDb` below.  Browser passes
    // `{dbName:'cc-tasks-state', storeName:'items'}` (IDB); mobile
    // gets `{dbName:'basis.tasks', asyncStorage}` (AsyncStorage)
    // synthesised by basis-mobile/agentBundle.js.  Without it,
    // the tasks cache stays Map-only and every reload re-seeds the
    // 4 demo tasks (the data-loss bug behind the
    // `basis.firstBootSeeded.v1` workaround in App.js).
    persistDb: opts.tasksPersistDb,
    contentSeal,                       // its list is content too — sealed on the way to disk
    label: 'TasksCircle(cc)',
    // One-store-per-circle (G-C1) — hand every tasks circle its household
    // CircleItemStore instead of tasks-v0 constructing a second one. Tasks then
    // live in the ONE per-circle store and sync over the ONE household mirror
    // (ensureCircleSync); tasks-v0 skips its own substrate mirror.
    circleStoreFor: (id) => householdService.stores.getStore(id),
    // Cross-device task-grant revocation, composed HERE because this is where both halves meet:
    // every revoke's token ids become a signed statement on the GRANTS LANE (fanned between the
    // owner's devices, surviving restart + restore), and the tasks engine ALSO consults the
    // lane's fold — so completing a task on this device kills its grants at the other devices'
    // doors too, not only at this one.
    onTaskGrantsRevoked: async ({ taskId, tokens }) => {
      const ok = await surfaceGrants.revokeTokens((tokens ?? []).map((t) => t?.id), { reason: 'task-grant' })
        .catch(() => false);
      if (!ok) console.warn(`[realAgent] task ${taskId}: grant revoke did not reach the grants lane — it binds on this device; siblings learn it at catch-up/TTL`);
    },
    isRevokedAlso: async (tokenId) => Boolean(await surfaceGrants.isRevoked(tokenId)),
    // Unbinding a bot is the same story: its token id goes onto the lane too.
    onBotTokenRevoked: async ({ chatId, tokens }) => {
      const ok = await surfaceGrants.revokeTokens((tokens ?? []).map((t) => t?.id), { reason: 'bot-token' })
        .catch(() => false);
      if (!ok) console.warn(`[realAgent] bot ${chatId}: token revoke did not reach the grants lane — it binds on this device; siblings learn it at catch-up/TTL`);
    },
  });
  tasksOnHost = tasksCircle;
  // the retired tasks key is forgotten now that every binding it signed was checked and re-signed or dropped
  try { for (const key of await retiredTasksVault.list()) await retiredTasksVault.delete(key); }
  catch (e) { console.warn('[realAgent] could not forget the retired tasks key:', e?.message ?? e); }

  // The primary tasks circle's single store needs its store<->mirror sync wired
  // so unscoped task ops (which don't carry a circleId, so the per-op wiring at
  // dispatch is skipped) still fan out. Idempotent with the dispatch-time wire.
  const tasksPrimaryCircleId = opts.tasksCircleConfig?.circleId ?? tasksDefaultCircleId;
  await ensureCircleSync(tasksPrimaryCircleId);

  // Registry restore-and-open — the READ side of the circle-membership registry, the consumer that
  // was missing (the writer records {handle,address} per circle on the default profile at join, but
  // NOTHING read it back, so circles only opened on a user action). Every boot — crucially the
  // post-restore reload, where the recovery phrase re-derived IDENTITY but left the circle side inert
  // ("the phrase brought back who I am, but every circle was gone") — enumerate the circles this device
  // belongs to and re-open each: ensureCircleSync wires the store + provisions the pod cache medium
  // (which re-derives the seal strategy and catches the pod up, so a wiped device DECRYPTS pre-wipe
  // content it can re-fetch from the pod), and the per-circle SIGNING identity is re-installed so this
  // device can open what was sent to its per-circle address. Nothing here carries a secret: the registry
  // holds only pointers (handle/address), and every key re-derives from the recovery phrase. Best-effort
  // per circle and idempotent — a circle whose pod is unreachable degrades locally, never blocking boot
  // or the other circles. (The already-eager 'household' and tasks-primary circles are skipped.)
  // The circles one self holds on this device (`actorKey` a persona's chat key or the default's; null = every self this
  // device runs), from the membership registry. Never through pinboard: pinboard answers its own circle list from the
  // store this feeds, and would be asking itself.
  async function circleIdsOnDevice(actorKey = null) {
    const ofSelf = async (pid) => (pid === 'default'
      ? Object.keys(await readSelfCircleMemberships())
      : Object.keys(circleMembershipsOf((await agentsRegistryRef?.lookup?.(pid)) ?? {})));
    const pidOf = (key) => [...personas].find(([pid, rt]) => pid !== 'default' && rt?.chatId?.pubKey && rt.chatId.pubKey === key)?.[0] ?? 'default';
    const out = new Set();
    for (const pid of (actorKey ? [pidOf(actorKey)] : [...personas.keys()])) {
      try { for (const c of await ofSelf(pid)) if (c) out.add(c); } catch { /* that self's list is unreadable now: the others stand */ }
    }
    return [...out];
  }
  async function reopenMemberCircles() {
    const reopened = [];
    let memberCircleIds = [];
    try {
      // the default's circles, and those of every persona this device RUNS (a persona it does not hold stays closed here)
      const ids = new Set(Object.keys(await readSelfCircleMemberships()));
      for (const [pid] of personas) {
        if (pid === 'default') continue;
        try { for (const cid of Object.keys(circleMembershipsOf((await agentsRegistryRef?.lookup?.(pid)) ?? {}))) { ids.add(cid); circlePersonas.set(cid, pid); } } catch { /* next */ }
      }
      memberCircleIds = [...ids]
        .filter((id) => id && id !== tasksPrimaryCircleId && id !== 'household');
    } catch (err) {
      if (typeof console !== 'undefined') console.warn('[restore-open] membership enumeration failed — no circles auto-reopened', err?.message ?? err);
      return { reopened };
    }
    for (const id of memberCircleIds) {
      try { await ensureCircleSync(id); reopened.push(id); }
      catch (err) {
        if (typeof console !== 'undefined') console.warn(`[restore-open] ${id}: re-open failed — circle stays dark until re-navigated`, err?.message ?? err);
      }
    }
    if (memberCircleIds.length) {
      // Re-install the per-circle signing identities in one derive-only call (memoised) — the same wire
      // the shells drive via the exposed installCircleIdentities, run here for the restored set. Done for
      // the whole enumerated set (derive-only, cheap) even if a circle's store re-open degraded.
      try {
        installCircleSigningIdentities({
          circleIds: memberCircleIds,
          circleAddressFor,
          circleIdentityFor,
          registerSelfIdentity: registerCircleSelf,
          onFailed: (cid) => console.warn(`[restore-open] no per-circle signing identity for ${cid} — messages `
            + 'sealed to its per-circle address cannot be opened until it derives.'),
        });
      } catch (err) {
        if (typeof console !== 'undefined') console.warn('[restore-open] signing-identity install failed', err?.message ?? err);
      }
    }
    return { reopened };
  }
  // a boot that pulled or merged the pod's registry copy lands each circle's own rows it carried (one path with the file)
  try { await landCircleSnapshots(registryPodSnapshots()); } catch { /* the rows land at the next pull */ }
  await reopenMemberCircles();

  // Pre-seed the demo circle with 4 starter tasks — the demo + journey
  // fixtures expect /mytasks to show these out of the box.  DEMO-ONLY: a real
  // circle gets no phantom tasks, so this is gated behind the opt-in
  // seedDemoData flag (OFF by default).  seedTasks:false is still honoured as
  // an independent clean-slate opt-out (e.g. persistence tests).
  //
  // Perf #1 (2026-05-30): also skip seeding when the circle already
  // has tasks (warm-boot after persisted storage).  One cheap listOpen
  // probe avoids 4 sequential addTask round-trips that were blocking
  // every boot on mobile.  Fail-open: if the probe errors, seed anyway.
  if (seedDemoData && opts.seedTasks !== false) {
    let alreadySeeded = false;
    try {
      const probe  = await chatAgent.invoke(tasksCircle.address, 'listOpen', [DataPart({})]);
      const data   = Array.isArray(probe) ? probe[0]?.data : null;
      const items  = Array.isArray(data?.items) ? data.items : [];
      alreadySeeded = items.length > 0;
    } catch { /* fall through — seed anyway */ }
    if (!alreadySeeded) {
      const SEED_TASKS = [
        { text: "Set up Anne's bedroom", requiredSkill: 'household' },
        { text: 'Fix the leaky tap',     requiredSkill: 'plumbing'  },
        { text: 'Order groceries',       assignee: 'webid:anne'     },
        { text: 'Take out the bins',     assignee: 'webid:karl'     },
      ];
      for (const seed of SEED_TASKS) {
        try {
          await chatAgent.invoke(tasksCircle.address, 'addTask', [DataPart(seed)]);
        } catch (err) {
          if (typeof console !== 'undefined') {
            console.warn('[realAgent] seed task failed:', err.message ?? err);
          }
        }
      }
    }
  }

  // 2026-05-24 — track circles provisioned via /circle-new at runtime.
  // The tasks-v0 agent runs in single-circle topology (one CircleState
  // wired at boot); provisionMyCircle persists a config to the
  // dataSource but doesn't instantiate a CircleState the dashboard
  // can see.  Until multi-circle topology lands as a separate slice
  // (ish), the /circles adapter appends these "pending"
  // entries so the user gets visible feedback on /circle-new.
  const provisionedCircles = new Map();   // circleId → {name, kind, provisionedAt}

  /* ─── pinboard real agent (integration plan 2026-05-23) ──
   *
   * Replaces the previous mock-pinboard handlers (~85 lines: listFeed,
   * postRequest, searchPosts, pinboard_briefSummary, getPinboardProfile,
   * revealPeer) with the actual Pinboard NeighbourhoodAgent composed
   * in-process.  Boots 110 real pinboard skills; ~6 surface via chat
   * ops today, the rest reachable via agent.callSkill('pinboard', …).
   *
   * Separate identity vault prefix (`basis.pinboard-id:`) so pinboard's per-
   * circle identity is isolated from chat + tasks (decision #2).
   * IndexedDBPersist via opts.persistDb keeps the local cache alive
   * across page reloads.
   */
  const pinboardIdentityVault = await sealedVault(opts.pinboardIdentityVault
    ?? pickVault(storageName('vaultPinboardId')));
  await giveFreshSeedIfShared(pinboardIdentityVault, notInProcessKeys, inProcessHealed);
  // THE MEMBERSHIP RIDER: when the shell hands the DEVICE LOG (`opts.deviceLog`), membership statements
  // ride its membership lane — signed with the per-circle key, fanned via broadcastCircleMembership,
  // verified on ingest, pull-all caught-up — and the roster folds the rail's VERIFIED bodies
  // authoritatively. Absent → the store-based spine path stands (legacy compositions/tests).
  let membershipRail = null;
  // circleId → { held }: the creations this device handed to the point, most recent few (nothing persists: a restart
  // forgets them, and `circleCreateLanded` then reads the rail alone)
  const createsHandedOver = Object.assign(new Map(), {
    prune() { while (this.size > 32) this.delete(this.keys().next().value); },
  });
  /** A circle this device just founded can be acted on as its admin: its creation is on this device's rail — at once
   *  when it signed it here, after a wait when it handed it to the point, false at once when the hand-over said held.
   *  A creation this device did NOT hand over and does not hold is UNKNOWN (a restart, a path not foreseen): true, so
   *  the invite is tried as before and at worst refused — never silently not sent. */
  const circleCreateLanded = async (circleId) => {
    if (typeof circleId !== 'string' || !circleId || !membershipRail) return true;
    if (railHoldsCreate(membershipRail, circleId)) return true;
    const handed = createsHandedOver.get(circleId);
    if (!handed) return true;
    if (handed.held) return false;
    return whenCreateStored({ eventLog: opts.deviceLog, rail: membershipRail, circleId });
  };
  let membershipEmit;
  let membershipRead;
  if (opts.deviceLog) {
    membershipRail = makeMembershipRail({
      mayChain,   // the restore's hold (restoreHold.js)
      eventLog: opts.deviceLog,
      circleIdentityFor,
      ownCeremonyCommitmentFor: ceremonyCommitmentFor,
      ownCeremonyNonceFor,   // …and the creation's nonce where this self founded the circle (core foundingId.js)
      myRef: circleSelfRef,   // in a persona's circle, the persona — beside its per-circle key
      callSkill: (...a) => callSkill(...a),   // lazy — the waist is composed later in this scope
    });
    // A membership statement that LANDS (fan or catch-up) changes the roster without a write through the
    // waist — clear that circle's roster-read window so the next read sees it (rosterReadCache.js).
    // …and one this device APPENDS (a join, a revoke) is a roster change too, before any fan.
    for (const fn of ['ingest', 'append', 'appendOne']) {
      if (!membershipRail || typeof membershipRail[fn] !== 'function') continue;
      const raw = membershipRail[fn].bind(membershipRail);
      membershipRail[fn] = async (...a) => {
        const cid = typeof a[0] === 'string' ? a[0] : (a[0]?.circleId ?? null);   // (circleId, …) on all three
        // a departure landing here: the admins as they were BEFORE it (did it empty them? — see retellDeparture)
        const adminsBefore = fn === 'ingest' && cid && isDeparture(a[1]) ? await adminsOf(cid).catch(() => null) : null;
        const r = await raw(...a);
        if (cid) rosterReads.invalidate(cid); else rosterReads.invalidateAll();
        if (fn === 'ingest' && r?.ok && !r.existed) {
          retellDeparture(cid, a[1], adminsBefore);
          tellLateRecipients(cid);
          // An exit naming THIS DEVICE'S OWN SELF landed (an admin's evict; a sibling's leave when the lane brings it):
          // `foldedOut` asks the fold whether it holds — landing proves a signature, not authority — and if so the local
          // leave runs in the same tick: the circle's address off the relays, its authorize snapshot and member keys
          // dropped, instead of on the next boot's list of "my circles".
          const k = a[1]?.body?.kind;
          if (cid && (k === 'leave' || k === 'evict') && a[1]?.body?.subject === circleSelfRef(cid)) {
            circleFollowSync?.foldedOut?.(cid)?.catch?.(() => { /* the next fold landing tries again */ });
          }
          // A MEMBER RETIRED ONE OF ITS ADDRESSES (a re-key, a lost device): only the key's owner writes the key file, and
          // after a lost device no announce follows, so no other key call would start the owner's audience round. The
          // round starts here; it runs only on the device that owns the circle's root and bans only what its own grant
          // notes tie to that member (keyAudienceCheck.js). Not awaited: the ingest answers its sender now.
          if (cid && k === 'address-revoke') {
            Promise.resolve(opts.pinboardControlAgent?.audienceRound?.(cid)).catch(() => { /* the next round tries again */ });
          }
        }
        return r;
      };
    }
    // A DEPARTURE IS TOLD ONCE BY THE ONE WHO LEAVES — and a copy to one member can be lost (a hold that never meets
    // the recipient's presence, a send into a reconnect): that member then keeps the departed on their roster, and keeps
    // fanning to them, for good (L128, seen on CI). So an ADMIN who lands someone else's leave or evict tells the circle
    // again: the same signed statement, the same message id (every rail dedupes it), the fold untouched. Once per
    // statement — on its first landing here — and only by admins, so a circle hears it at most once more per admin.
    // One case the admins cannot cover: the LAST admin leaving. The fold then appoints a caretaker, but only where the
    // leave landed — a caretaker whose copy was lost never learns it is admin, and the members who landed it are not
    // admins. So ANY member who lands a departure that EMPTIED the admin set (every admin before it is gone after) tells
    // it again too: a local, exact condition, for a rare event, bounded by the circle's size and deduped by the id.
    function isDeparture(statement) {
      const kind = statement?.body?.kind;
      const author = statement?.body?.payload?.authorRef ?? null;
      return (kind === 'leave' || kind === 'evict') && Boolean(author) && author !== chatId.pubKey;
    }
    async function adminsOf(circleId) {
      const rows = (await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? [];
      return rows.filter((m) => m?.role === 'admin' && m?.webid).map((m) => m.webid);
    }
    // A STATEMENT THIS DEVICE FANNED REACHES A MEMBER WHOSE ADDRESS LANDED LATER (membershipLateRecipient.js): the fan
    // records whom each statement reached; a landed statement that grows the roster tells the remembered ones again.
    const lateRecipients = makeLateRecipientRetell({
      // the window is the param's; a walk may shorten it to see the "not reachable yet" line without waiting minutes
      ...(Number.isFinite(opts.lateRecipientWindowMs) ? { windowMs: opts.lateRecipientWindowMs } : {}),
      // a line whose recipient still waits for an address is kept while the log says so, not for a window
      keep: (_circleId, msgId) => (waitingByMsg.get(msgId)?.refs?.size ?? 0) > 0,
      retell: (circleId, statement, { only = null } = {}) => callSkill('pinboard', 'broadcastCircleMembership', {
        groupId: circleId, event: statement, msgId: `mem:${statement.body.hash}`, ts: Date.now(), ...(only ? { only } : {}),
      }).then((r) => { console.info(`[membership-fan] ${statement.body.kind} ${String(statement.body.hash).slice(0, 8)} in ${String(circleId).slice(0, 8)}: retold to a member who arrived after the fan — sent ${r?.sent ?? 0}/${r?.attempted ?? 0}`); return r; }),
    });
    // the current members' circle addresses on this device's roster (never this device's own)
    async function rosterRowsOf(circleId) {
      return (await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }).catch(() => null))?.members ?? [];
    }
    function addressesOfRow(m, circleId = null) {
      const mine = circleId ? circleAddressFor(circleId) : null;
      return (Array.isArray(m?.circleAddresses) ? m.circleAddresses : [m?.circleAddress]).filter((x) => x && x !== mine);
    }
    async function rosterAddressesOf(circleId) {
      const mine = circleAddressFor(circleId);
      return (await rosterRowsOf(circleId)).flatMap((m) => addressesOfRow(m)).filter((x) => x !== mine);
    }
    function tellLateRecipients(circleId) {
      if (!circleId) return;
      const waitsHere = [...waitingByMsg.values()].some((w) => w.circleId === circleId);
      if (!lateRecipients.holds(circleId) && !waitsHere) return;
      rosterRowsOf(circleId).then((rows) => {
        if (waitsHere) dropDepartedFromWaits(circleId, rows);
        const byAddress = new Map();
        for (const m of rows) for (const a of addressesOfRow(m, circleId)) if (m?.webid) byAddress.set(a, m.webid);
        return lateRecipients.rosterAddresses(circleId, [...byAddress.keys()], { webidsOf: (fresh) => fresh.map((a) => byAddress.get(a)) });
      })
        .catch(() => { /* best-effort: the catch-up remains */ });
    }
    tellLateRecipientsRef.current = (circleId) => tellLateRecipients(circleId);
    // THE CONTENT LANES TOO: with the address-fallback setting off, a member whose circle address this device does not
    // hold yet is reached nowhere — not held — so an item or a chat line fanned in that moment never reached them (the
    // household bot writing in a circle it had just joined). Each is remembered like a membership statement and told
    // again, by its own lane's broadcast as the circle, when that member's address lands; never at the global key.
    rememberFanRef.current = (circleId, statement, retell, meta = null) => rosterAddressesOf(circleId)
      .then((known) => lateRecipients.fanned(circleId, statement, known, retell, meta))
      .catch(() => { /* remembering is best-effort: the member's own catch-up remains */ });
    // A LINE SOME MEMBERS GOT WHILE OTHERS HAD NO ADDRESS YET: the fan says, on the log, whom the line
    // still waits for — a silent `delivery-state` entry per change, never a store. The re-tell (a fan of the whole
    // circle again, deduped by every receiver) writes the next one; an empty `waiting` ends it. One receipt from
    // someone else ends nothing here. A restart reads it back (`seedWaitingRef`), so the late member is not lost with
    // the process.
    chatFanEndedRef.current = (circleId, msgId, out) => {
      const outcomes = Array.isArray(out?.outcomes) ? out.outcomes : null;
      if (!outcomes) return;
      // a re-tell goes to the late members ALONE (`only`), so its outcomes name only them: who still waits is the earlier
      // set, plus whom this fan found without an address, minus whom it now sent to; `of` is the first fan's
      const sentTo = new Set(outcomes.filter((o) => o?.webid && (o.outcome === 'written' || String(o.outcome ?? '').startsWith('held'))).map((o) => o.webid));
      const noAddress = outcomes.filter((o) => o?.outcome === 'no-address' && o?.webid).map((o) => o.webid);
      const prev = waitingByMsg.get(msgId) ?? null;
      if (!noAddress.length && !prev) return;
      const waiting = [...new Set([...(prev?.refs ?? []), ...noAddress])].filter((w) => !sentTo.has(w));
      if (prev && prev.refs.size === waiting.length && waiting.every((w) => prev.refs.has(w))) return;   // nothing changed: no new entry
      const of = prev?.of ?? outcomes.length;
      writeWait(circleId, msgId, waiting, of);
    };
    function writeWait(circleId, msgId, waiting, of) {
      opts.deviceLog?.appendSilentEntry?.({ circleId, kind: 'delivery-state', payload: { msgId, state: ON_ITS_WAY, waiting, reached: Math.max(0, of - waiting.length), of } });
      if (waiting.length) { waitingByMsg.set(msgId, { circleId, refs: new Set(waiting), of }); lateRecipients.noAddress(circleId, waiting); }
      else waitingByMsg.delete(msgId);
    }
    // A MEMBER A LINE WAITS FOR WHO LEFT (or was removed) will never be reached: off the wait, so the bubble stops saying
    // the rest follows. Read against the roster the tell reads anyway.
    function dropDepartedFromWaits(circleId, rows) {
      const onRoster = new Set(rows.map((m) => m?.webid).filter(Boolean));
      for (const [msgId, w] of [...waitingByMsg]) {
        if (w.circleId !== circleId) continue;
        const still = [...w.refs].filter((r) => onRoster.has(r));
        if (still.length !== w.refs.size) writeWait(circleId, msgId, still, w.of);
      }
    }
    seedWaitingRef.current = (circleId) => {
      const owed = awaitingChatRecipients({ eventLog: opts.deviceLog, circleId, myRef: circleSelfRef(circleId) });
      for (const o of owed) {
        waitingByMsg.set(o.msgId, { circleId, refs: new Set(o.waiting), of: o.of });
        // remembered as reached by NOBODY, without a roster read here: the next tell (any roster change, an address
        // landing) finds every address new and tells the line to the circle once — every receiver dedupes it — and
        // that fan writes who still waits
        // …and the re-tell goes to the members this line still WAITS for, never to the others whose address is merely new
        // to this fresh memory (they hold it already): one whole-circle fan per waiting line at a start would be the burst
        // the narrowing removed
        lateRecipients.fanned(circleId, o.statement, [], async (cid, st, { only = null } = {}) => {
          const waits = waitingByMsg.get(o.msgId)?.refs ?? new Set();
          const to = (only ?? [...waits]).filter((w) => waits.has(w));
          if (!to.length) return { sent: 0, attempted: 0, outcomes: [] };
          return callSkill('pinboard', 'broadcastCircleChatStatement', { groupId: cid, event: st, msgId: o.msgId, ts: Date.now(), only: to });
        }, { msgId: o.msgId });
        lateRecipients.noAddress(circleId, o.waiting);
      }
    };
    // NOT REACHABLE YET (Frits, 2026-11-02): a current member the fan had no address for, still without one after the
    // re-tell window, is said on their row — and said once in this device's log (the box has no row to paint)
    const saidUnreachable = new Set();
    unreachableMembersRef.current = async (circleId) => {
      const rows = (await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }).catch(() => null))?.members ?? [];
      const out = lateRecipients.unreachable(circleId, rows.map((m) => ({
        webid: m?.webid, addresses: (Array.isArray(m?.circleAddresses) ? m.circleAddresses : [m?.circleAddress]).filter(Boolean),
      })));
      for (const w of out) {
        const key = `${circleId}|${w}`;
        if (saidUnreachable.has(key)) continue;
        saidUnreachable.add(key);
        console.info(`[membership-fan] a member of ${String(circleId).slice(0, 8)} (…${String(w).slice(-6)}) has no address here yet — they get the circle's changes once they or another member are online`);
      }
      return out;
    };
    function retellDeparture(circleId, statement, adminsBefore = null) {
      if (!circleId || !isDeparture(statement) || !membershipEmit) return;
      const kind = statement.body.kind;
      (async () => {
        const rows = (await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? [];
        const amAdmin = rows.find((m) => m?.webid === chatId.pubKey)?.role === 'admin';
        const present = new Set(rows.map((m) => m?.webid));
        const emptied = Array.isArray(adminsBefore) && adminsBefore.length > 0 && adminsBefore.every((a) => !present.has(a));
        if (!amAdmin && !emptied) return;
        const r = await callSkill('pinboard', 'broadcastCircleMembership', {
          groupId: circleId, event: statement, msgId: `mem:${statement.body.hash}`, ts: Date.now(),
        });
        console.info(`[membership-fan] retold a ${kind} in ${String(circleId).slice(0, 8)} ${amAdmin ? 'as its admin' : 'as the departure emptied its admins'}: sent ${r?.sent ?? 0}/${r?.attempted ?? 0}`);
      })().catch(() => { /* best-effort: the departed's own copy and catch-up remain */ });
    }
    const localMembershipEmit = makeMembershipEmitter({
      rail: membershipRail,
      myRef: circleSelfRef,   // in a persona's circle, the persona — beside its per-circle key
      fan: (circleId, statement) => fanWithOwnCarry({ subtype: MEMBERSHIP_BROADCAST, circleId, event: statement, msgId: `mem:${statement.body.hash}`, ts: Date.now() }, rosterAddressesOf(circleId).then((known) => {
        // remembered against the addresses known NOW, before the send: a member with no address yet can hold the fan in
        // a fallback for seconds, and the address that lands meanwhile must still find this statement
        lateRecipients.fanned(circleId, statement, known);
        return callSkill('pinboard', 'broadcastCircleMembership', {
          groupId: circleId, event: statement, msgId: `mem:${statement.body.hash}`, ts: Date.now(),
        });
      }).then((r) => {
        // WHERE EACH COPY WENT, for every statement (membership statements are rare): delivered, held (counted as sent —
        // queued for the recipient's next presence, which may not come), or not at all. A member who never learns of a
        // statement is then delivery, not the fold — the line says which (a leave once reached the admin and never
        // the bystander while a hold counted as sent). Short suffixes only: an operator reads this log.
        const noAddress = (r?.outcomes ?? []).filter((o) => o?.outcome === 'no-address').map((o) => o.webid);
        lateRecipients.noAddress(circleId, noAddress);
        // …and once the window has passed, this device looks again: a member still without an address is said in its log
        // (every shell; the box has no row to paint) and on their row when a shell reads the roster
        if (noAddress.length) {
          const later = setTimeout(() => { unreachableMembersRef.current?.(circleId)?.catch?.(() => {}); }, lateRecipients.windowMs + 1_000);
          later?.unref?.();
        }
        const kind = statement?.body?.kind;
        const tail = (x) => String(x ?? '').slice(-6);
        const where = (r?.outcomes ?? []).map((o) => `…${tail(o.addr)}:${o.outcome}`).join(' ');
        console.info(`[membership-fan] ${kind} ${String(statement?.body?.hash ?? '').slice(0, 8)} in ${String(circleId).slice(0, 8)}: sent ${r?.sent ?? 0}/${r?.attempted ?? 0}${r?.error ? ` (${r.error})` : ''}${where ? ` — ${where}` : ''}${(r?.errors ?? []).length ? ` — ${JSON.stringify(r.errors).slice(0, 200)}` : ''}`);
        return r;
      }).catch((err) => { console.info(`[membership-fan] ${statement?.body?.kind} ${String(statement?.body?.hash ?? '').slice(0, 8)} in ${String(circleId).slice(0, 8)}: the fan threw — ${String(err?.message ?? err).slice(0, 120)}`); })),
    });
    // SPINE STATEMENTS ONLY FROM THE POINT (Frits, 2026-10-31): every full device of a person signs a circle's statements
    // with the same circle key, and two of them signing the spine at once would fork it. So a device that is not the
    // point hands the ACT (kind, subject, payload) to the point over the own lane — held for it while it sleeps — and
    // the point builds the statement on its own head and signs it. The point is the primary-device claim; with no claim
    // yet, this device signs as before (a lone device, or the moment before the claim is made).
    localMembershipEmitRef.current = localMembershipEmit;
    membershipEmit = async (actIn = {}) => {
      // STAMPED BY CONSTRUCTION (Opus, reviewing the membership gate): every removal and role change carries the settings
      // version this device has seen, whichever path wrote it (the governance enact, the box bot's /revoke, the circle
      // screen's op, a slash or AI call); an unstamped one would be re-judged by a LATER rule and could undo itself
      const act = (actIn?.kind === 'evict' || actIn?.kind === 'role') && typeof actIn.circleId === 'string'
        && !Number.isFinite(Number.parseInt(actIn.payload?.policyVersion, 10))
        ? Object.assign({}, actIn, { payload: Object.assign({}, actIn.payload ?? {}, { policyVersion: policyVersionSeen(actIn.circleId) }) })
        : actIn;
      // the point that has not caught up in this circle queues its own act — a ceremony's too: its authority is the root
      // reveal it carries (bound to circle, subject and kind), which keeps; the statement is signed with the circle key on open
      // a circle FOUNDED here: its creation starts a chain nothing came before, so there is nothing to catch up on — it is
      // open from this statement on (found by the box-as-primary walk: a pair circle founded right after the point moved
      // here had its creation held, so the box was not its founder and its invite was refused 'admin-only')
      // — only the creation of a circle this device founds NOW: its lane holds nothing for that circle yet (a statement
      // merely claiming kind 'create' on an existing circle is held like any other)
      const foundsNow = act?.kind === 'create' && typeof act.circleId === 'string'
        && !(membershipRail?.storedStatements?.(act.circleId) ?? []).length;
      if (foundsNow && !spineOpen(act.circleId)) {
        spineCaughtUp.add(act.circleId);
        Promise.resolve(saveSpineGate()).catch(() => {});
      }
      if (act?.circleId && isPointDevice(act.circleId) && !spineOpen(act.circleId)) { const { signer: _s, ...kept } = act; return queueOwnSpineAct('membership', kept); }   // eslint-disable-line no-unused-vars
      if (!act?.circleId || signsHere(act.circleId)) return localMembershipEmit(act);
      const { signer: _signer, ...plain } = act;   // eslint-disable-line no-unused-vars
      // `held`: the point is not online — the act waits for it (the screen says so). A creation founded HERE NOW says so:
      // the point may be under the restore's hold, and this device's "I am in this circle now" can reach it first and
      // put the circle on its registry, which the hold would read as history (the point checks its own lane too)
      const handed = await sendSpineAct('membership', foundsNow ? { ...plain, founding: true } : plain);
      // a CREATION handed over: this device is no admin there until it lands back here — remembered for the one caller
      // that must wait for it (`circleCreateLanded`: a pair circle founded here, whose invite is asked right after)
      if (act?.kind === 'create') { createsHandedOver.set(act.circleId, { held: handed?.held === true }); createsHandedOver.prune(); }
      return handed;
    };
    membershipRead = (circleId) => membershipRail.readVerifiedBodies(circleId);
    // THE GOVERNED GATE's host half (the circle's "who decides" for removals and role changes, judged on THIS device):
    // the circle's settings are the chain of settings statements on its governance lane (judgePolicyChain), so the
    // gate needs no policy store. First the cheap answer: no settings statement on the lane ever asked a vote for a
    // removal or a role change (a superset check, any author) → no gate, the roster folds once as before; memoised by
    // the lane's length. Otherwise a builder the roster read calls with its first-pass rows (the members a tally counts).
    const gateNeedMemo = new Map();   // circleId → { n, needed }
    // NO CYCLE (found walking it, 2026-11-13): a content lane checks its statements' key↔member bindings against the
    // membership FOLD (rosterBindingVerifier), and this gate is asked FROM INSIDE that fold. So the gate never reads
    // the governance lane through the roster: the cheap check uses the signature alone (`checkSigned`, no binding),
    // and the builder binds against the FIRST-PASS rows it is handed (the same set-aware rule, `addressBindsOnRow`).
    const signedRail = () => (gateRailMemo ??= makeGovernanceRail({
      mayChain,   // the restore's hold (restoreHold.js)
      eventLog: opts.deviceLog ?? new EventLog({ initial: [], muted: [] }),
      circleIdentityFor, myRef: circleSelfRef, callSkill: (...a) => callSkill(...a),
    }));
    let gateRailMemo = null;
    const asksVote = (p) => {
      const pol = normalizeCirclePolicy(p ?? {});
      return decisionClassFor(pol, 'removeMember') !== 'any-admin' || decisionClassFor(pol, 'changeRole') !== 'any-admin';
    };
    membershipRead.governedGateFor = async (circleId) => {
      const rail = signedRail();
      let stored = [];
      try { stored = rail.storedStatements(circleId) ?? []; } catch { return null; }
      if (!stored.length) return null;
      const memo = gateNeedMemo.get(circleId);
      if (memo && memo.n === stored.length && memo.needed === false) return null;
      // the cheap answer, on signatures alone (a superset: any author): did any settings statement ever ask a vote?
      const needed = stored.some((st) => st?.body?.kind === POLICY_UPDATE_KIND && rail.checkSigned(circleId, st) && asksVote(st.body.payload?.policy));
      gateNeedMemo.set(circleId, { n: stored.length, needed });
      if (!needed) return null;
      return async (firstPass) => {
        const rows = (Array.isArray(firstPass) ? firstPass : []).filter((r) => typeof r?.webid === 'string' && r.webid);
        const members = rows.map((r) => ({ ref: r.webid, role: r.role === 'admin' ? 'admin' : 'member', ...(r.adminVia ? { via: r.adminVia } : {}) }));
        const admins = new Set(members.filter((m) => m.role === 'admin').map((m) => m.ref));
        // the governance read for the gate, bound against the first-pass rows: never the roster (no re-entry)
        const bound = makeGovernanceRail({
          mayChain,   // the restore's hold (restoreHold.js)
          eventLog: opts.deviceLog ?? new EventLog({ initial: [], muted: [] }),
          circleIdentityFor, myRef: circleSelfRef, callSkill: (...a) => callSkill(...a),
          verifyBinding: async ({ author, ref, atSeq = null }) => rows.some((m) => m.webid === ref && addressBindsOnRow(m, author, atSeq)),
          adminsOf: () => admins,   // a report's close is admitted from these rows too: the roster is being read right now
          // (no circleId: this rail is bound for this one circle's read)
        });
        let bodies = [];
        try { ({ bodies = [] } = await bound.readVerifiedBodies(circleId)); } catch { bodies = []; }
        const proposals = await proposalsOn({ rail: bound, circleId, policy: normalizeCirclePolicy({}), members });
        const chain = judgePolicyChain({ bodies: bodies.filter((b) => b?.kind === POLICY_UPDATE_KIND && admins.has(b.author)), members, proposals, merge: denyWinsMerge });
        // the membership lane's own bodies (raw author keys): an author's earlier removals sit in their chain before the
        // tip their later settings change named
        let spine = [];
        try { spine = (membershipRail?.storedStatements?.(circleId) ?? []).map((x) => x?.body).filter(Boolean); } catch { spine = []; }
        const gate = membershipGateFor({ chain, currentPolicy: chain.policyAt(chain.head), members, proposals, chainOf: chainOfBodies(spine) });
        // every refusal says why (L857): a removal or a role change the circle's rule did not allow
        return (s, ctx) => { const ok = gate(s, ctx); if (!ok) processRefusalLog().note({ tag: 'gate', lane: 'membership', check: s?.kind === 'role' ? 'role' : 'removal', reason: 'not allowed by the circle rule' }); return ok; };
      };
    };
    // the ceremony retirements alone — what the spineless roster folds (they bind by the root's reveal, no recursion)
    membershipRead.ceremony = (circleId) => membershipRail.readVerifiedBodies(circleId, { kinds: ['address-revoke'] });
    // the statements this lane took in, each checked as it landed, its author as the member it names: what the plain
    // trail reads whose phrase may speak for a member from (no binding is asked again here, so no recursion)
    membershipRead.landed = (circleId) => (membershipRail.storedStatements(circleId) ?? [])
      .filter((st) => st?.body && st.tombstone !== true && typeof st.body.payload?.authorRef === 'string')
      .map(({ body }) => ({ ...body, author: body.payload.authorRef, authorKey: body.author }));
    // a forked key's acts on others are judged by causal place (forkedKeyActs.js); the roster read applies it
    membershipRead.forkedActJudge = forkedActJudge;
    // The fold's compaction verdict comes back the same road the statements went out on (L121): pinboard hands
    // `rosterFold.superseded` to this and the rail drops those entries. A property on the reader, so nothing
    // between here and the fold has to learn a new name.
    // PAUSED (COMPACT_SUPERSEDED_PROPS): a late joiner cannot accept a tombstone and would fold a different roster
    membershipRead.compact = async (circleId, hashes) => {
      if (!COMPACT_SUPERSEDED_PROPS) return 0;
      try { return membershipRail.compact(circleId, hashes); } catch { return 0; }
    };
    // …and a statement that travelled with the act that caused it (the admin's join on a redeem reply) lands the same road
    // a fanned one does: the rail's full ingest gate (verify + declared kind + key↔ref binding), never a direct write.
    membershipRead.ingest = async (circleId, statement) => { try { return await membershipRail.ingest(circleId, statement); } catch { return { ok: false }; } };
    // THE CONTENT RE-ROOT (tasks first): each task write ALSO rides the device log's items lane as a signed
    // full-item snapshot, fanned via broadcastCircleItems; receivers verify at their rail and causally merge
    // the head. The store's publish hook routes task types here instead of the legacy mirror (the per-type
    // valve in ensureCircleSync below). `storeFor` peeks — it never BUILDS a store, so an inbound statement
    // for a circle this device hasn't opened parks on the log instead of caching a store without its
    // pod medium; the head converges when the circle opens and catch-up runs.
    itemsRail = makeItemsRail({
      mayChain,   // the restore's hold (restoreHold.js)
      eventLog: opts.deviceLog,
      circleIdentityFor,
      myRef: circleSelfRef,   // in a persona's circle, the persona — beside its per-circle key
      callSkill: (...a) => callSkill(...a),
      storeFor: (circleId) => (isOwnLane(circleId) ? ownStoreNow : (householdService.stores.has(circleId) ? householdService.stores.getStore(circleId) : null)),
      // the circle's switches bind on arrival: each statement judged by the settings at its place (`contentJudge.js`),
      // against the same manifests the sender's gate reads
      judge: { manifests: () => allManifests() },
      // whose item it is binds on arrival too: each type's declared `changedBy` ('author' | 'circle'; none = 'author'),
      // read from the same registry the circle stores validate against
      changedByOf: (type) => storeRegistry.schema?.(type)?.changedBy,
      // the person's own scope: between their own devices only (see the own store above)
      // …one lane per self this device holds: each signed, carried and verified as that self's devices
      own: {
        isOwn: isOwnLane,
        signer: (scope) => deviceKitOf(selfOfOwnLane(scope))?.signer ?? null,
        verifyBinding: (a) => { const kit = deviceKitOf(selfOfOwnLane(a?.circleId)); return kit ? kit.verify(a) : false; },
        seal: () => ownSeal,
        delegation: (scope) => deviceKitOf(selfOfOwnLane(scope))?.record ?? null,
        belongs: (scope, item) => ownLaneOf(selfOfOwnItem(item)) === scope,
      },
      // A landed snapshot that is a noticeboard post goes to the shell's bridge (the notification and the driver match);
      // the post itself is already where pinboard reads it: the circle's store.
      // ONE seam for what landed: the noticeboard's index, and the composition's change feed (`opts.onItemLanded`)
      onItemApplied: async (circleId, item, landing = {}) => {
        // the landing on this device's log: what makes a row someone else wrote news, by when it ARRIVED (a late
        // arrival by catch-up counts); a reference only, the words stay in the store. Only a FRESH row is news: an edit
        // or a claim of a row this device already held is not (yet)
        if (opts.deviceLog) {
          try {
            // a task given to me by someone else is its own news (an edit that is); a new task that arrives already
            // given to me is that, not a second plain landing
            const assigned = assignedEntryFor({ circleId, item, previous: landing?.previous ?? null, self: circleSelfRef(circleId), authorRef: landing?.authorRef ?? null });
            // the row's own maker decides (never who served the snapshot: a server's catch-up, a sibling device)
            const entry = assigned ?? landingEntryFor({ circleId, item, fresh: landing?.fresh !== false, self: circleSelfRef(circleId) });
            // once per row (per assignment): a re-application (a rebuild from the log) is not a second arrival
            if (entry && !opts.deviceLog.query().some((e) => e.id === entry.id)) opts.deviceLog.append(entry);
          } catch { /* a news mark never fails the merge */ }
        }
        try { await opts.onItemLanded?.(circleId, item); } catch { /* a listener never fails the merge */ }
        circleChanged(circleId, 'landed');
        return typeof _noticeboardLanded === 'function' ? _noticeboardLanded(circleId, item, landing) : undefined;
      },
      // a row removed from the store leaves the news: its landing is marked, never re-counted
      onItemRemoved: (circleId, itemId) => {
        try { opts.deviceLog?.compactEntries?.([landingIdOf(circleId, itemId)], markLandingRemoved); } catch { /* best-effort */ }
      },
    });
    itemsEmit = makeItemsEmitter({
      rail: itemsRail,
      // Best-effort, but REPORTING: the fan's own contract is {sent, attempted, errors} and swallowing
      // it made a lost statement invisible (a claim fanned right after its task never reached the peer,
      // and nothing said so — 2026-08-20). Under-delivery and rejection both warn; catch-up reconciles
      // either way, but now the log says WHEN it will have to.
      // the person's own scope has no members to fan to: it reaches their other devices by the one carry, only
      fan: (circleId, statement) => (isOwnLane(circleId)
        ? siblingCarry.carry({ subtype: ITEMS_BROADCAST, circleId, event: statement, msgId: `task:${statement.body.hash}`, ts: Date.now() }).catch(() => {})
        : fanWithOwnCarry({ subtype: ITEMS_BROADCAST, circleId, event: statement, msgId: `task:${statement.body.hash}`, ts: Date.now() }, callSkill('pinboard', 'broadcastCircleItems', {
        groupId: circleId, event: statement, msgId: `task:${statement.body.hash}`, ts: Date.now(),
      }).then((r) => {
        if (r?.error || (r?.errors?.length ?? 0) > 0 || (r?.sent ?? 0) < (r?.attempted ?? 0)) {
          console.warn(`[items-lane] fan under-delivered for ${circleId} ${statement.body.kind}`
            + ` hash=${statement.body.hash.slice(0, 8)}: sent=${r?.sent ?? 0}/${r?.attempted ?? 0}`
            + (r?.error ? ` error=${r.error}` : '')
            + ((r?.errors?.length ?? 0) > 0 ? ` errors=${JSON.stringify(r.errors).slice(0, 200)}` : ''));
        }
        return r;
      }, (err) => {
        console.warn(`[items-lane] fan REJECTED for ${circleId} ${statement.body.kind}`
          + ` hash=${statement.body.hash.slice(0, 8)}:`, err?.message ?? err);
      }))),
    });
    wireOwnLane();   // an own store opened before the lane existed joins it now
    // THE OWN SCOPE'S CATCH-UP: what a sibling wrote while this device was off, asked of the person's own devices and
    // served to them only (a stranger asking gets nothing, sealed or not). The shells kick it on connect.
    {
      const replay = makeFrontierReplay({
        rail: itemsRail,
        sendToPeer: (to, payload, o) => sendToSibling(to, payload, o),
        subtypes: OWN_ITEMS_CATCHUP_SUBTYPES,
        statementsFor: (circleId) => itemsRail.catchUpStatements(circleId),
        // each own lane to that lane's self's devices only
        mayServe: async (fromPeerAddr, circleId) => isOwnLane(circleId) && (await siblingsFor({ circleId })).includes(fromPeerAddr),
      });
      ownStoreSync = {
        ...replay,
        async requestFromSiblings() {
          let requested = 0;
          for (const lane of ownLanes()) {
            for (const addr of await siblingsFor({ circleId: lane }).catch(() => [])) {
              try { await replay.requestFrom(addr, lane); requested += 1; } catch { /* the next connect asks again */ }
            }
          }
          return { requested };
        },
        /** A NEW DEVICE of mine at `address`: hand it every own lane it is a sibling on (served as to an empty
         *  frontier, through the same serve gate a request passes). The moment a new sibling exists, as for the bindings. */
        async pushTo(address) {
          let served = 0;
          for (const lane of ownLanes()) {
            if (!(await siblingsFor({ circleId: lane }).catch(() => [])).includes(address)) continue;
            await replay.onRequest(address, { subtype: OWN_ITEMS_CATCHUP_SUBTYPES.request, circleId: lane, frontier: [] });
            served += 1;
          }
          return { served };
        },
      };
    }
    // The chat lane: each sent message appends its SIGNED render entry to the device log (non-silent —
    // the entry IS the bubble) and fans the statement; receivers verify at their rail, where the roster
    // binding doubles as the eviction gate. The shells' send sites call chatEmit instead of the
    // append-then-fan pair; msgId stays the join key inside the signed payload.
    chatRail = makeChatRail({
      mayChain,   // the restore's hold (restoreHold.js)
      eventLog: opts.deviceLog,
      circleIdentityFor,
      myRef: circleSelfRef,   // in a persona's circle, the persona — beside its per-circle key
      callSkill: (...a) => callSkill(...a),
    });
    const fanChatStatement = (circleId, statement) => fanWithOwnCarry(
      { subtype: CHAT_STATEMENT_BROADCAST, circleId, event: statement, msgId: statement.body.subject, ts: Date.now() },
      callSkill('pinboard', 'broadcastCircleChatStatement', {
        groupId: circleId, event: statement, msgId: statement.body.subject, ts: Date.now(),
      }).catch(() => { /* fan is best-effort — catch-up reconciles */ }),
    );
    chatEmit = makeChatEmitter({ rail: chatRail, fan: fanChatStatement });
    // WHAT THE RESTORE'S HOLD KEPT goes out as answers free it: the lines written meanwhile, signed from the real heads
    restoreHold.onAnswer(async () => {
      for (const { circleId, statement } of await chatRail.signHeld()) fanChatStatement(circleId, statement);
    });
  }
  // THE KEY LANE (the recorded spine route for key rotations, implemented 2026-08-22): the
  // control agent's key-event sink hands every establish/rotation to `keyEmit`, which signs it
  // with the circle key, chains it per author, and appends it to the device log; the SINK then
  // fans the statement to the event's recipients. Receivers verify signature + chain + the
  // rotateKey authority (L4 decision-class, default any-admin) at their own key rail before
  // anything reaches their fold — and a forked rotator's statements are DISCOUNTED (L3). Without
  // a device log the append lands on an ephemeral log — same honest degrade as the riders below.
  const keyRail = makeKeyRail({
    mayChain,   // the restore's hold (restoreHold.js)
    eventLog: opts.deviceLog ?? new EventLog({ initial: [], muted: [] }),
    circleIdentityFor,
    myRef: circleSelfRef,   // in a persona's circle, the persona — beside its per-circle key
    callSkill: (...a) => callSkill(...a),   // lazy — the waist is composed later in this scope
  });
  // a key statement that arrives while a next circle root is being taken is judged after the switch (circleRootTake)
  if (typeof keyRail?.ingest === 'function') { const ingestNow = keyRail.ingest.bind(keyRail); keyRail.ingest = async (...a) => { await circleRootTake.current; return ingestNow(...a); }; }
  // Every key statement this device writes — the shells' sinks and the revoke ceremony all emit through
  // here — also reaches its other devices by the one carry, whichever caller fans it to the members.
  const keyEmitBare = makeKeyEmitter({ rail: keyRail });
  // …and reaches this device's OWN key store: a shell refreshes its store when a key statement ARRIVES, and one written
  // here (a rotation on the key lane, as a re-key that waited for its catch-up runs) arrives from nobody
  const ownKeyStatementListeners = new Set();
  const keyEmit = keyEmitBare ? async (circleId, event) => {
    const statement = await keyEmitBare(circleId, event);
    if (statement) for (const fn of [...ownKeyStatementListeners]) { try { await fn(circleId); } catch { /* a shell's refresh is its own */ } }
    if (statement) siblingCarry.carry({ subtype: KEY_STATEMENT_BROADCAST, circleId, event: statement, msgId: `key:${statement?.body?.hash ?? statement?.body?.subject}`, ts: Date.now() }).catch(() => {});
    return statement;
  } : null;
  keyEmitRef.current = keyEmit;
  // THE RULES-UPDATE RIDER: `editGroupRules` also fans the new doc + version as a signed statement
  // on the governance lane (this rail instance shares the device log with the shells' receive-side
  // rail — same lane, same declaration, the multi-instance shape governance already has). Without
  // a device log the append lands on an ephemeral log — the live fan still carries the statement
  // (receivers verify at their OWN rail); only local restart durability degrades, like the other
  // riders.
  // ONE governance rail for this composition's riders (rules, policy) and the restore's check: the same lane and
  // declaration, so one instance (the shells' receive-side rail is another over the same log, as before).
  const governanceRail = makeGovernanceRail({
    mayChain,   // the restore's hold (restoreHold.js)
    eventLog: opts.deviceLog ?? new EventLog({ initial: [], muted: [] }),
    circleIdentityFor,
    myRef: circleSelfRef,   // in a persona's circle, the persona — beside its per-circle key
    callSkill: (...a) => callSkill(...a),   // lazy — the waist is composed later in this scope
  });
  // THE SETTINGS VERSION THIS DEVICE HAS SEEN for a circle: the highest signature-checked settings statement on its
  // governance lane. What a removal, a role change or a rules change is stamped with when its caller passed none.
  function policyVersionSeen(circleId) {
    let max = 0;
    try {
      for (const st of governanceRail?.storedStatements?.(circleId) ?? []) {
        if (st?.body?.kind === POLICY_UPDATE_KIND && governanceRail.checkSigned(circleId, st)) max = Math.max(max, Number.parseInt(st.body.payload?.version, 10) || 0);
      }
    } catch { /* nothing seen */ }
    return max;
  }
  const rulesUpdateEmit = makeRulesUpdateEmitter({
    rail: governanceRail,
    fan: (circleId, statement) => fanWithOwnCarry(
      { subtype: 'circle-governance-broadcast', circleId, event: statement, msgId: `rules:${statement.body.hash}`, ts: Date.now() },
      callSkill('pinboard', 'broadcastCircleGovernance', {
        groupId: circleId, event: statement, msgId: `rules:${statement.body.hash}`, ts: Date.now(),
      }).catch(() => { /* fan is best-effort — catch-up reconciles */ }),
    ),
  });
  // THE POLICY-UPDATE RIDER — the same rail and fan as the rules one, a different kind. The shells call it (as
  // `emitPolicyUpdate`) when an admin saves the circle's policy and when the create wizard writes the first one.
  const policyUpdateEmit = makePolicyUpdateEmitter({
    rail: governanceRail,
    fan: (circleId, statement) => fanWithOwnCarry(
      { subtype: 'circle-governance-broadcast', circleId, event: statement, msgId: `policy:${statement.body.hash}`, ts: Date.now() },
      callSkill('pinboard', 'broadcastCircleGovernance', {
        groupId: circleId, event: statement, msgId: `policy:${statement.body.hash}`, ts: Date.now(),
      }).catch(() => { /* fan is best-effort — catch-up reconciles */ }),
    ),
    // where my membership chain in the circle stood (the line the receivers judge my earlier removals and role changes by)
    membershipUpToFor: (circleId) => authorChainTip(circleId, circleAddressFor(circleId)),
    // where the content lanes stood on this device (the line the receivers judge content by: contentLine.js). A lane this
    // device cannot read gives no line (null), and the emitter then fails the change rather than state an empty one.
    contentUpToFor: (circleId) => {
      if (typeof itemsRail?.storedStatements !== 'function' || typeof chatRail?.storedStatements !== 'function') return null;
      return {
        items: frontier(itemsRail.storedStatements(circleId).map((s) => s.body)),
        chat: frontier(chatRail.storedStatements(circleId).map((s) => s.body)),
      };
    },
  });
  /**
   * THE circle-scoped send — every piece of circle traffic leaves through it: the chat/noticeboard fan
   * (pinboard's `reliableSend`) AND the shells' `sendPeerMessage` (delivery receipts, replies). With a
   * `circleId` the envelope is signed as the circle identity and routed over the circle's own points;
   * without one it is an ordinary hold-forward send. A second sender that did not know about circles
   * is how the receipt left as the canonical identity and was refused on arrival (2026-08-29).
   */
  /**
   * The relays a contact is reachable on, or null (the decision itself lives in `contactRelayScope`).
   *
   * `requireAliasCapable` is deliberately NOT set: this addresses a PERSON by their own address, not a
   * per-circle alias, so the unlinkability the circle path protects is not in play — and leaving it off
   * keeps NKN eligible, which is what an unscoped send could always use.
   */
  const contactScope = (to, contactPoints = []) => contactRelayScope({
    to,
    circlesForPeer:  (addr) => opts.circlesForPeer?.(addr) ?? [],
    circlePointsFor: (cid) => opts.circlePointsFor?.(cid) ?? [],
    contactPoints,
    // a card's point on the own machine or network is used only when this device rides it as its own already
    ridden: (() => { try { return ownRelaySockets(sa.relays?.list?.() ?? []).map((r) => r?.url).filter(Boolean); } catch { return []; } })(),
    same: samePoint,
    cardPointsMayBeLocal: opts.cardPointsMayBeLocal === true,
  });
  /** The points the person's own card named, kept on their contact — by any address of theirs. */
  const contactPointsFor = async (to) => {
    try {
      const c = (await rawContacts()).find((x) => x && (x.webid === to || x.pubKey === to || x.peerAddr === to));
      return Array.isArray(c?.points) ? c.points : [];
    } catch { return []; }
  };

  /** Speak as the PERSON key of the circle's self (the general persona's, or the persona the circle belongs to) — never
   *  its chat key, never a circle address: one path for an own-device first request and for a circle member reached
   *  at their global key under the person's fallback. A self without a person key does not speak (`no-person-key`). */
  async function speakAsPerson(targetAddress, payload, opts, decision = { kind: 'as-person', circleId: null, reason: 'as-person' }) {
    const { asPerson, circleId: forCircle, ...rest } = opts;   // eslint-disable-line no-unused-vars
    const cid = typeof forCircle === 'string' && forCircle ? forCircle : (typeof payload?.circleId === 'string' && payload.circleId ? payload.circleId : null);
    const self = cid ? personaOf(cid) : persona;
    const noKey = { held: false, delivered: false, msgId: payload?.msgId ?? payload?.id ?? null, reason: 'no-person-key' };
    if (self !== persona) {
      // a persona's person address goes on the PERSONA's own sockets only — a socket holding two selves' addresses
      // would link them at the relay — signed by the persona's person key, right before its first send
      const [binding] = ownAddressBindingsFor(cid);
      if (!binding) return noKey;
      for (const rl of relaysFor(cid) ?? []) {
        try { await rl.port?.addAddress?.(binding.address, { sign: binding.sign, primary: false }); } catch (err) { console.warn(`[person-key] a persona's relay socket did not take its person address: ${err?.message ?? err}`); }
      }
      return sendCircleScoped(targetAddress, payload, { ...rest, sendAs: binding.address }, decision);
    }
    const pa = personAddress();
    if (!pa) return noKey;
    // The relay refuses a frame from an address this socket has not registered — and tells only the relay's
    // log, the sender still sees "delivered". So the person address is (re)registered right before the first
    // person-speaking send, whatever a shell's boot order (found on the runner's enrol walk, 2026-09-16).
    await registerPersonAddressOnRelays();
    return sendCircleScoped(targetAddress, payload, { ...rest, sendAs: pa }, decision);
  }
  /** The proven announcement of the address this device presents in a circle now, as the primary. */
  function currentAddressAnnouncement(circleId) {
    return ownCircleAddressAnnouncement({
      circleId, memberWebid: circleSelfRef(circleId), primary: true, circleAddressFor,
      signCircleAddress: (cid2, address, member) => signCircleLinkFromSeed(circleSeedFor(cid2), cid2, cid2, address, member ?? circleSelfRef(cid2)),
      memberProofFor: (c, address) => memberProofFor(c, address),
    });
  }
  /** The current address of a circle, introduced again to one member (sent through `sendCircleScoped`, so from the older
   *  address that member admits): the hand-over of speakAsHeard.js. Best-effort. */
  async function introduceCurrentAgain(circleId, to, current, decision = null) {
    try {
      const ann = currentAddressAnnouncement(circleId);
      if (ann) {
        await sendCircleScoped(to, {
          subtype: CIRCLE_ADDRESS_ANNOUNCE_KIND, circleId, announcements: [ann], msgId: `reintro:${current}:${to}:${Date.now()}`,
        }, { circleId }, decision);
      }
    } catch (err) { console.warn(`[circle-address] could not introduce my current address again: ${err?.message ?? err}`); }
  }

  async function sendCircleScoped(to, envelope, sendOpts = {}, decision = null) {
    // Circle-scoped routing (2026-07-29): map the circle to its CONNECTION POINTS and hand those down.
    // The app owns points; the transport layer owns transports; neither learns the other's vocabulary.
    // `requireAliasCapable` is the user's address-fallback setting inverted — with the fallback OFF we
    // would rather be undeliverable than route a circle over a transport that cannot carry per-circle
    // addressing, because that silently strips member-level unlinkability. With it ON, an NKN circle
    // works on terms the user accepted. → plans/NOTE-circle-scoped-routing.md
    const { circleId, asPerson = false, ...rest } = sendOpts;
    if (circleId == null) {
      // No circle — a direct message, a receipt, a redeem. Until 2026-09-08 that meant "whatever relay this
      // device happens to be on", which was fine when there was only one. With several, a DM to someone I
      // know from a kring on ANOTHER relay went out over mine, where they are not registered.
      //
      // What I do know is which kringen I share with them, and a kring names its relays. They are in those
      // kringen, so their device dialled those relays — so that is where they are. An explicit scope from
      // the caller always wins (the join's redeem names the relay its invite carried), and when we share no
      // kring with a recorded relay there is nothing to narrow to and the send stays exactly as it was.
      const scope = rest.scope ?? contactScope(to, await contactPointsFor(to));
      // "Contact reveals, so contact is minimised": the fewest points that reach them. A relay this
      // device is already on wins; only when it is on NONE of the person's points does it come beside
      // the first one the card named — dialling a relay registers this device there, which is the
      // one disclosure a card the person handed out asks for. It is held for that contact only (`forContact`): no other
      // message travels over it and no other address of the person is registered there.
      if (scope?.points?.length) {
        const on = (() => { try { return sa.relays.list().map((r) => r.url); } catch { return []; } })();
        if (!scope.points.some((u) => on.some((o) => samePoint(o, u)))) {
          try { await sa.relays.add(scope.points[0], { awaitReady: true, forContact: true }); }
          catch (err) { if (typeof console !== 'undefined') console.warn(`[realAgent] could not come beside ${scope.points[0]} for a contact: ${err?.message ?? err}`); }
        }
      }
      return wireSend(to, envelope, { guarantee: 'hold-forward', ...rest, ...(scope ? { scope } : {}) }, decision);
    }
    const points = opts.circlePointsFor?.(circleId) ?? [];
    const fallbackOn = addressFallbackOn();
    // A circle member reached at their GLOBAL key (only ever with the person's fallback on): person to person — as my
    // PERSON key, the circle's self's — never as my circle address to their global key, a mix that is neither and that
    // the circle refuses. With the fallback off nothing goes: the mix never leaves either way.
    const route = circleSendRoute({ asPerson, fallbackOn });
    if (route === 'refuse') return { held: false, delivered: false, reason: 'no-eligible-route' };
    if (route === 'person') return speakAsPerson(to, envelope, { guarantee: 'hold-forward', ...rest, circleId }, decision);
    // Decision 4 — sign this circle's traffic as this circle's identity, not as the person.
    // `sendAs` is an ADDRESS of ours; the key behind it never leaves the SecurityLayer, and the
    // transport layer below never learns that a circle was involved. Installing here as well as at
    // boot is deliberate: the send path must not depend on a boot step having happened first.
    const current = await useCircleSigningIdentity({
      circleId, circleAddressFor, circleIdentityFor,
      registerSelfIdentity: registerCircleSelf,
    });
    // …from the address THIS member admits: after a re-key, the newest of mine it has written to, while I hold its key
    const sendAs = speakAsHeard.speakAs(circleId, to, current, (addr) => Boolean(sa.agent.security?.selfIdentityFor?.(addr)));
    // …and while it is spoken to from an older one, the current address is introduced to it again from there (its first
    // introduction may have reached it before its door admitted the address that carried it, and was dropped)
    if (sendAs && current && sendAs !== current && speakAsHeard.reintroduceDue(circleId, to, current)) {
      await introduceCurrentAgain(circleId, to, current, decision);
    }
    return wireSend(to, envelope, {
      guarantee: 'hold-forward',
      ...rest,
      scope: { points, requireAliasCapable: !fallbackOn },
      ...(sendAs ? { sendAs } : {}),
    }, decision);
  }
  // the invite exchange's two person-key sends, registered by the redeem code only (groupRedeem.js), read by the gate
  const inviteExchange = createInviteExchange();
  /**
   * THE SEND GATE — the one point every app-level peer send goes through (`sendPeerMessage`, the household mirror's
   * fan, the roster seed, the connection grant, the surface nudge, the pairing request, the linked-bot revocation, the
   * person-key chain). It decides by what this device KNOWS (peerSendGate.js): one of my own devices → as a sibling;
   * a member's per-circle address in one of my circles → that circle's scope, whether or not the caller said so; a
   * caller's circle that disagrees with the roster → refused; otherwise the circle the caller named, or the person path
   * unchanged. Below it, `wireSend` is the only wire call and writes the decision record.
   */
  async function peerSend(to, payload, sendOpts = {}, { heldSince = null, settle = null } = {}) {
    const o = sendOpts ?? {};
    // A PEER REFUSED FOR ITS WIRE (protocol/wire.js: our receive gate refused its envelopes, or it answered ours with a
    // refusal frame) gets nothing at all, of any kind, until an envelope with an accepted wire arrives from it.
    const wireStop = wireRefusedSend(sa.agent?.wireRefusal?.(to) ?? null);
    if (wireStop) {
      const refused = { held: false, delivered: false, msgId: payload?.msgId ?? payload?.id ?? null, ...wireStop };
      try { structuredLog.warn('agent', 'send.decision', { reason: wireStop.reason, outcome: 'refused' }); } catch { /* the log never breaks a send */ }
      return refused;
    }
    // A BLOCKED ADDRESS gets no DIRECT contact from this device (Frits 2026-11-12: a block is about direct contact; the
    // secure agent enforces nothing): a direct payload (directDoors.js) to it is refused with the reason, nothing on the
    // wire. Circle traffic goes on regardless, so every member's device folds the same.
    if (isDirectPayload(payload)) {
      let blocked = false;
      try { blocked = (await sa.mute?.covers?.(to)) === true; } catch { blocked = false; }
      if (blocked) return { held: false, delivered: false, msgId: payload?.msgId ?? payload?.id ?? null, refused: 'blocked', reason: 'blocked' };
    }
    // ONE OF MY OWN DEVICES (the registry's device map) is reached at its device address, as this device's own: never in
    // a circle, whose address it shares with this device. A caller that names who speaks keeps that choice.
    if (!(typeof o.sendAs === 'string' && o.sendAs)) {
      const cid = typeof o.circleId === 'string' && o.circleId ? o.circleId : (typeof payload?.circleId === 'string' ? payload.circleId : null);
      const self = (cid && (circlePersonas.get(cid) ?? selfOfOwnLane(cid))) || 'default';
      let mine = false;
      try { mine = (await deviceSiblingRowsOf(self)).some((d) => d.address === to); } catch { mine = false; }
      if (mine) {
        const { asPerson: _p, ...rest } = o;   // eslint-disable-line no-unused-vars
        return sendToSibling(to, payload, rest, self);
      }
    }
    const decision = decidePeerSend({ to, opts: o, circleOf: (a) => circleAddressIndex.lookup(a) });
    if (decision.refuse) {
      const refused = { held: false, delivered: false, msgId: payload?.msgId ?? payload?.id ?? null, reason: decision.reason };
      try { structuredLog.warn('agent', 'send.decision', sendDecisionFields(decision, null, refused)); } catch { /* the log never breaks a send */ }
      return refused;
    }
    // `asPerson`: speak as the current PERSON key of the circle's self (an enrolling device's first requests). A self
    // without a person key does not speak at all (`no-person-key`): never its chat key.
    if (decision.kind === 'as-person') return speakAsPerson(to, payload, o, decision);
    // THE PERSON KEY'S ALLOWLIST (peerSendGate.js): which entry lets this send leave on the person key, from what this
    // device holds about `to`. None ('none') → HELD as 'unknown-address': nothing on the wire, the caller told it waits,
    // and it goes once this device learns who `to` is (a contact lands, a roster read binds it), within its lifetime.
    const sent = decision.kind === 'person' ? { ...decision, ...(await personSendFacts(to, payload).then(personAllowedBy, () => ({ allowedBy: 'none' }))) } : decision;
    if (sent.allowedBy === 'none') return holdUnknownAddress(to, payload, o, sent, heldSince, settle);
    return sendCircleScoped(to, payload, decision.circleId ? { ...o, circleId: decision.circleId } : o, sent);
  }
  const heldSends = createHeldSends({
    onEnded: (e, why) => {
      try { structuredLog.warn('agent', 'send.held-ended', { reason: 'unknown-address', why }); } catch { /* never breaks a send */ }
      // the send that waited says how it ended: it did not go (the caller's bubble turns not-sent, with the reason)
      try { e?.settle?.({ held: false, delivered: false, reason: 'unknown-address', ended: why }); } catch { /* a report never breaks the hold */ }
    },
  });
  // THE RETRY of the held sends: one one-shot timer, re-armed after each pass only while something is still held (a
  // retry of pending work, not a clock: the host's one clock is its tick, and the agent core has none)
  let heldRecheck = null;
  function armHeldRetry() {
    if (heldRecheck || heldSends.size === 0) return;
    heldRecheck = setTimeout(() => {
      heldRecheck = null;
      redriveHeldSends().catch(() => {}).finally(armHeldRetry);
    }, HELD_SEND_RECHECK_MS);
    heldRecheck.unref?.();
  }
  function holdUnknownAddress(to, payload, o, decision, heldSince = null, settle = null) {
    // the FIRST hold makes the promise of how this send ends (`later`): sent once a re-judge finds a reason, or not sent
    // at its lifetime's end; a re-judge that holds it again keeps the same one
    let later = null;
    let finish = settle;
    if (typeof finish !== 'function') later = new Promise((resolve) => { finish = resolve; });
    heldSends.hold({ to, payload, opts: o, since: heldSince, settle: finish });
    const held = { held: true, delivered: false, msgId: payload?.msgId ?? payload?.id ?? null, reason: 'unknown-address', ...(later ? { later } : {}) };
    // one record per send, at its FIRST hold (a re-judge that still finds no reason is not a new send)
    if (heldSince == null) { try { structuredLog.info('agent', 'send.decision', sendDecisionFields(decision, null, held)); } catch { /* the log never breaks a send */ } }
    armHeldRetry();
    return held;
  }
  /** Judge every held send again by sending it through the gate once more (one place decides, and an invite exchange's
   *  single use is spent only by a send): what now has a reason goes; the rest is held again with its FIRST time. */
  let redriving = null;
  function redriveHeldSends() {
    if (redriving) return redriving;
    redriving = (async () => {
      for (const e of heldSends.take()) {
        let r;
        try { r = await peerSend(e.to, e.payload, e.opts ?? {}, { heldSince: e.since, settle: e.settle }); }
        catch (err) { r = { held: false, delivered: false, error: err?.message ?? String(err) }; }
        // sent now (or refused for another reason): the waiting send's promise gets that answer; held again keeps it open
        if (r?.held !== true) { try { e.settle?.(r); } catch { /* a report never breaks the re-drive */ } }
      }
    })().finally(() => { redriving = null; });
    return redriving;
  }
  /** What this device holds about a person-path address: an open invite exchange, a kept contact, the fallback setting. */
  async function personSendFacts(to, payload = null) {
    // the exchange is asked for the side THIS payload is, never another side's registration
    const inviteExchangeSide = inviteExchange.take(to, { kind: exchangeKindOf(payload) });
    // a view this self granted (its grant set names the view's key): the grant is the fact
    let granted = null;
    if (!inviteExchangeSide) {
      for (const set of allGrantSets()) {
        try { await set.ready; if (set.grants.list().some((g) => g.viewPubKey === to)) { granted = 'view'; break; } } catch { /* next */ }
      }
    }
    const kept = (inviteExchangeSide || granted) ? null : await keptContactOf(to);
    return { inviteExchange: inviteExchangeSide, granted, contact: kept?.row ?? null, viaDevice: kept?.via === 'device', addressFallback: addressFallbackOn() };
  }
  /**
   * A contact the person KEPT, for `address`: a non-hidden book row naming it (`via: 'card'`), or, through the device-local
   * identity link (the address → its person's canonical key, as the redeem handler resolves a sender), a non-hidden row for
   * that person: a contact's OTHER device (`via: 'device'`). A hidden row never matches; a deleted row is a hidden one (a
   * delete is a hide that also left the pair circle), and one that came back is unhidden and kept again. Null otherwise.
   * The ONE answer to "did the person choose this address" for the send gate and the delivery receipt alike.
   */
  async function keptContactOf(address) {
    if (typeof address !== 'string' || !address) return null;
    let rows = [];
    try { rows = await rawContacts(); } catch { return null; }
    const names = (c, a) => c && !c.hidden && (c.webid === a || c.peerAddr === a || c.pubKey === a || c.personKey?.pubKey === a);
    const direct = rows.find((c) => names(c, address));
    if (direct) return { row: direct, via: 'card' };
    let id = address;
    // ONLY a link the person PROVED (the circle-link signature): an address merely bound for sealing (a legacy roster row
    // without proof) is not "my contact's other device"
    try { id = sa.resolver?.provenPubKeyForAddr?.(address) || address; } catch { id = address; }
    if (id === address) return null;
    const viaId = rows.find((c) => names(c, id));
    return viaId ? { row: viaId, via: 'device' } : null;
  }
  // "A POST MATCHES WHAT I OFFER" — judged here, on this device, against the drivers of kind 'offering' of the self this
  // device is in that circle (a persona's circle is the persona's; no circle = the default), by the one driver matcher.
  // A local closure the pinboard agent calls: reachable by no op and no wire, so no value leaves the device. Away (the
  // person's one availability record, `opts.availability`) matches nothing.
  const matchesMine = async (circleId, post) => {
    try {
      if (typeof opts.availability === 'function' && isAwayNow(await opts.availability())) return false;
      const pid = circleId ? profileIdOf(circleId) : 'default';
      const drivers = (await callSkill('agents', 'getProfileDrivers', { id: pid }))?.drivers ?? {};
      const offerings = Object.fromEntries(Object.entries(drivers).filter(([, d]) => d?.kind === 'offering'));
      return (await matchProfileDrivers({ properties: offerings, item: post })).length > 0;
    } catch { return false; }
  };
  const pinboardAgent = await createBrowserPinboardAgent({ ...assertPinboardHostBindings({
    matchesMine,
    bus,
    identityVault: pinboardIdentityVault,
    // Circle-scoped spine signing (principle 5): each membership statement is signed with the PER-CIRCLE
    // identity (derived from the profile seed — same on every device of the user, never persisted), and
    // carries the member's ref (webid == the chat pubKey in the basis binding) as the signed authorRef the
    // roster projection verifies. One global key across circles would re-link memberships; this doesn't.
    // In a persona's circle both are the persona's: its per-circle key (`circleIdentityFor` routes through `personaOf`)
    // and its webid as the ref the roster verifies.
    circleSignerFor: async (circleId) => ({ identity: await circleIdentityFor(circleId), ref: circleSelf(circleId).webid ?? chatId.pubKey }),
    // The person's OWN profile (handle, display name, availability, place) is the persona record of the caller's self:
    // the general persona's for this device's own webid, a persona's for that persona's webid, nothing for anyone else.
    // the contact book's home: the own-devices store, a row written as the self it is filed under
    contactStore: () => getOwnStore(),
    contactSelfFor: (persona) => {
      if (!persona || persona === 'default' || persona === primaryId) return { id: 'default', writer: chatId.pubKey };
      const w = personas.get(persona)?.chatId?.pubKey;
      return w ? { id: persona, writer: w } : null;
    },
    selfProfile: createRegistrySelfProfile({
      registry: () => agentsRegistryRef,
      turn: profileTurn,
      profileIdOf: (webid) => {
        if (typeof webid !== 'string' || !webid) return null;
        if (webid === chatId.pubKey) return primaryId;
        for (const [id, rt] of personas) if (rt?.chatId?.pubKey === webid) return id;
        return null;
      },
    }),
    // ...and pinboard's local/foreign line in that circle is the persona (its `localActorIn`) — the host's own calls
    // about it arrive AS the persona (`pinboardActAs`).
    selfWebidFor: (circleId) => circleSelf(circleId).webid,
    // The default card and this device's own requests name the CHAT identity — the address people reach. This
    // agent's own key stays in-process: it is on no card and in no request.
    selfCard: () => ({ pubKey: chatId.pubKey, stableId: chatId.stableId }),
    // A POST lives in its circle's own store — the one the circle syncs — written as the self this device is there.
    // Pinboard keeps in its own pile only what is not a post (until each of those has a home too).
    hostCircles: {
      // a write opens the circle (its sync wired first, as any write's); a read takes it only if it is open already
      storeFor: async (circleId, { write = false } = {}) => {
        if (write) { await ensureCircleSync(circleId); return householdService.stores.getStore(circleId); }
        return householdService.stores.has(circleId) ? householdService.stores.getStore(circleId) : null;
      },
      circlesOf: (actorKey) => circleIdsOnDevice(actorKey),
      openCircles: () => householdService.stores.ids(),
      // ...and the circles that hold rows here before anything opens them (a restart: boot opens what the registry lists),
      // read without opening them
      heldCircles: () => householdService.stores.heldIds(),
      peekFor: (circleId) => householdService.stores.peek(circleId),
      // THE TRAIL IS A DEVICE'S VIEW — it records its siblings' proven addresses and never its own — so a medium every
      // member writes can never hold it: "the circle's own store" for the trail means the circle's root on THIS device's
      // backing, even when the circle itself runs on a pod. The rules head likewise (the version this device applied).
      localStoreFor: (circleId) => householdService.stores.localStore(circleId),
      writerIn: (circleId) => circleSelf(circleId).webid ?? chatId.pubKey,
      // the admin's own rows (a circle's invite code): the person's own-devices store, written as the circle's self
      ownStore: getOwnStore,
    },
    membershipEmit,
    membershipRead,
    // closing a circle one was removed from forgets its content on this device (the same forget a bot's removal runs)
    forgetCircleContent: (circleId) => selfAgent?.forgetCircleContent?.(circleId),
    // The person key this device announces on a join or create (`{ version, pubKey }`, or null).
    joinPairFor,
    // stamped by construction too (a chat edit of the rules names no settings version): the version this device has seen
    rulesUpdateEmit: (u = {}) => rulesUpdateEmit(Number.isFinite(Number.parseInt(u.policyVersion, 10)) ? u : Object.assign({}, u, { policyVersion: policyVersionSeen(u.groupId) })),
    // One block set for the whole device. Blocking is a decision about a PERSON, so it cannot live
    // per-app: the boundary refuses their envelopes, and this app's ingest filter reads the same set
    // so anything that arrived by another road is dropped too. Keys line up because in basis' binding
    // a member's actor/webid IS their chat pubKey — the address the set is keyed on.
    mutedSet: sa.mute,
    // Bind chatAgent's pubKey as the local actor so real pinboard
    // skills' `from` lookups resolve back to 'me' (admin role).
    localActor: chatId.pubKey,
    group:      opts.pinboardGroup ?? 'cc-default-circle',
    members:    opts.pinboardMembers ?? [
      { webid: chatId.pubKey,     role: 'admin'       },
      // Demo-only phantom members — gated behind seedDemoData (OFF by default)
      // so a fresh REAL circle's roster shows only the creator + actual joiners.
      ...(seedDemoData ? [
        { webid: 'webid:anne',      displayName: 'Anne',  role: 'coordinator' },
        { webid: 'webid:karl',      displayName: 'Karl',  role: 'member'      },
        { webid: 'webid:maria',     displayName: 'Maria', role: 'member'      },
      ] : []),
    ],
    persistDb:  opts.pinboardPersistDb,   // browser IDB; opt-in via caller
    // Push subscriptions on their own medium: sealed, device-local, never in the pinboard store (which can reach a
    // pod) and never carried to a sibling — a subscription lets its holder wake this device.
    pushStore:  opts.pinboardPushPersistDb ? await buildHouseholdDataSource({ ...opts.pinboardPushPersistDb, kind: 'settings' }, { strategy: contentSeal }).catch(() => null) : null,
    contentSeal,                       // its posts are content too — sealed on the way to disk
    // S4 — per-circle control-agent router: redeem→addMember / leave→removeMember route
    // to the joined circle's sealed-pod producer (multi-member sealing). Opt-in; absent
    // → membership hooks no-op (the pre-S4 behaviour).
    controlAgent: pointGatedControlAgent(opts.pinboardControlAgent),
    // Route circle chat fan-out through the SAME reliable choke durable circle content uses:
    // `sa.peer.sendTo(..., {guarantee:'hold-forward'})`. This is what gives a circle chat
    // failover (`_sendWithFailover`) + offline hold-forward — the reliability the bus-local
    // `chat.send` transport (pinboard's own in-process agent) never had. The pinboard skill builds a
    // conforming `circle-chat-message` envelope and calls this per recipient; a briefly-offline
    // member has the message HELD and flushed on reconnect, exactly like a task/noticeboard fan.
    // through the send gate like every other send: the fan names its circle, and the gate holds that against the roster
    reliableSend: (to, envelope, sendOpts = {}) => peerSend(to, envelope, sendOpts),
    // Connectivity Phase 3 — LIVE shared-pod key-custody seams (host-injected by circleApp over each
    // circle's per-circle StorageBackend + its live group-key {seal,open}). All keyed by circleId so the
    // ONE pinboard agent resolves each circle's member-side custody per call (invariant #6):
    //   • circleDataMove(circleId)          → the send-path data-move branch (policy.pod).
    //   • podWrite(circleId, envelope)      → seal+write a chat statement row, return its opaque pod ref
    //     (the pod-signal fan / pod-only carry). The READ side lives with the shells now (the pod chat
    //     catch-up range-reads + verifies at the rail) — pinboard no longer reads the chat pod.
    // Absent (opt not supplied) → fan-out-full, unchanged.
    circleDataMove: opts.pinboardCircleDataMove,
    podWrite:       opts.pinboardPodWrite,
    // The per-user address-fallback setting reaches the FAN too, not only `reliableSend` below.
    // The two enforce different halves of the same choice: the fan decides WHICH address a member
    // is reached at, `reliableSend` decides which transports may carry it. Until now only the
    // second was wired, so "fallback off" narrowed the transport while the fan still chose the
    // member's one global key — the setting was half-applied, in the half that leaks. Absent →
    // The ONE answer, live: the person's setting as this agent reads it (OFF unless they chose it) — never the raw
    // option, which a composition that hands nothing (the box) would leave to a lower layer's own default.
    allowAddressFallback: addressFallbackOn,
    label:      'PinboardAgent(cc)',
  }) });
  pinboardAgentRef.current = pinboardAgent;   // the raw contact-book reads above may run from here on
  adoptInProcess(pinboardAgent.bundle.agent);

  // Contacts made before the persona field existed record NONE. Write `default` onto them once — only where the
  // pair circle's own persona binding PROVES it (`backfillContactPersonas`): a row whose pair circle is bound to another
  // persona is reported and left alone. `personaAt: 0`, so any real choice made on any device outranks it; RAW, so a
  // backfilled row does not fan (every device backfills its own, from the same proof). Best-effort, after boot.
  const heldForBackfill = new Set(((await rawPinboard('listMyCircles', {}).catch(() => null))?.circles ?? [])
    .map((c) => (typeof c === 'string' ? c : (c?.groupId ?? c?.id))));
  backfillContactPersonas({
    rows: await rawContacts().catch(() => []),
    personaOfCircle: (circleId) => (heldForBackfill.has(circleId) ? profileIdOf(circleId) : null),
    setPersona: (webid, persona) => rawPinboard('setContactPersona', { webid, persona, personaAt: 0 }),
  }).then((r) => { if (r.mismatched && typeof console !== 'undefined') console.warn(`[contact-persona] ${r.mismatched} contact row(s) not provably the default persona's — left unrecorded`); })
    .catch(() => {});

  // Pre-seed the local actor's pinboard handle + displayName so
  // /pinboard-profile has something to show (real getMyProfile returns
  // {entry: null} until the user first sets these).  Opts out with
  // seedPinboardProfile:false.
  if (opts.seedPinboardProfile !== false) {
    try {
      if (opts.pinboardHandle) {
        await chatAgent.invoke(pinboardAgent.address, 'setMyHandle', [DataPart({ handle: opts.pinboardHandle })]);
      }
      if (opts.pinboardDisplayName) {
        await chatAgent.invoke(pinboardAgent.address, 'setMyDisplayName', [DataPart({ displayName: opts.pinboardDisplayName })]);
      }
    } catch (err) {
      if (typeof console !== 'undefined') {
        console.warn('[realAgent] seed pinboard profile failed:', err.message ?? err);
      }
    }
  }

  // Pre-seed 3 demo posts so /feed has content out of the box.  DEMO-ONLY
  // (the posts name the demo members) — a real circle starts with an empty
  // feed, so this is gated behind the opt-in seedDemoData flag (OFF by
  // default).  seedPinboardPosts:false remains an independent opt-out.
  //
  // Perf #1 (2026-05-30): skip when pinboard already has open posts
  // (warm-boot after persisted storage).  One listOpen probe avoids 3
  // sequential postRequest round-trips that were blocking every boot.
  if (seedDemoData && opts.seedPinboardPosts !== false) {
    let alreadySeeded = false;
    try {
      const probe = await chatAgent.invoke(pinboardAgent.address, 'listOpenRequests', [DataPart({})]);
      const data  = Array.isArray(probe) ? probe[0]?.data : null;
      const items = Array.isArray(data?.items) ? data.items : [];
      alreadySeeded = items.length > 0;
    } catch { /* fall through — seed anyway */ }
    if (!alreadySeeded) {
      const SEED_POSTS = [
        { kind: 'ask',   text: 'Anne needs help moving a couch' },
        { kind: 'offer', text: 'Karl offers tomato seedlings'   },
        { kind: 'ask',   text: 'Maria looking for a bike pump'  },
      ];
      for (const seed of SEED_POSTS) {
        try {
          await chatAgent.invoke(pinboardAgent.address, 'postRequest', [DataPart(seed)]);
        } catch (err) {
          if (typeof console !== 'undefined') {
            console.warn('[realAgent] seed pinboard post failed:', err.message ?? err);
          }
        }
      }
    }
  }

  /* ─── folio web-only agent (integration plan 2026-05-23) ──
   *
   * Replaces the previous in-host folio handlers (~125 lines: readNote
   * / shareFolder / listFiles / searchFiles / getFileSnapshot /
   * verifyPodState / deleteFromPod / downloadFile / saveToMyPod /
   * folio_briefSummary / folioStatus) with a dedicated folio agent
   * composed in-process.  shareFolder now issues a REAL
   * PodCapabilityToken via autoShare.mintShareToken; the other skills
   * preserve their mock-era reply shapes (real pod-IO + Blob bytes
   * stay deferred per the slice-4 scope reduction).
   *
   * Folio's ops register on the HOST agent (no agent or key of its own):
   * shareFolder's tokens are signed by the host key, the one issuer.
   * podRoot is reserved — when basis lands real pod-attached
   * folio writes (mobile), pass `opts.folioPodRoot` so
   * shareFolder tokens carry the real pod URI.
   */
  if (inProcessHealed.n > 0) {
    console.warn(`[realAgent] ${inProcessHealed.n} in-process agent(s) held the owner-root key or the chat key — each was given a fresh seed`);
  }
  const folioAgent = await createBrowserFolioAgent({
    agent:         hostAgent,
    podRoot:       opts.folioPodRoot,
    seedFiles:     opts.folioSeedFiles,   // pass [] for clean-slate fixtures
    label:         'FolioAgent(cc)',
    // 52.25 — the `/zoek` semantic embedder. Absent ⇒ lexical-only (the
    // default; llmTool:'off' / no Ollama). The circle shell wires the
    // policy-resolved embedder post-boot via `setFolioNoteEmbedder`, so no
    // embed call is ever made unless the circle's embed policy permits.
    noteEmbedder:  opts.folioNoteEmbedder,
  });

  /**
   * basis's CallSkill shape: `(appOrigin, opId, args) → payload`.
   *
   * Routing targets:
   *   - 'household'  → hostAgent (chores, members, calendar skills)
   *   - 'tasks'      → tasksCircle.address (the REAL tasks circle agent
   *                    via slice-1 integration; 110 skills).  Part G
   *                    (2026-06-17): the app-origin is now `'tasks'`
   *                    (was `'tasks-v0'`) — the merged manifest's
   *                    `.app` is `'tasks'`, and the catalogue keys ops
   *                    by `m.app`.  The directory / npm package
   *                    (`@onderling-app/tasks`) keep their names.
   *   - 'pinboard'      → pinboardAgent.address (slice-2b NeighbourhoodAgent)
   *   - 'folio'      → hostAgent.address (folio's ops are host skills)
   *
   * Some opIds are renamed across the boundary (the chat surface
   * uses `myInbox` historically; the real tasks circle exposes
   * `listMyInbox`).  These SEMANTIC aliases are product decisions
   * (NOT drift); adapt here so the chat-shell renderer stays stable.
   */
  const TASKS_OP_ALIAS = {
    myInbox:  'listMyInbox',                  // basis → real tasks circle
    // listMine on real tasks-v0 filters by t.assignee === from (only
    // tasks ALREADY assigned to me).  The chat-shell semantic of
    // /mytasks is broader — "everything actionable in my circle".  Map
    // to listOpen so the chat user sees what they expect.
    listMine: 'listOpen',
    // F1 circle content (5.3) — `loadCircleItems` reads a circle's
    // tasks via the unique source op `getMyTasks` (no app defines it,
    // so `makeResolvingCallSkill` probes past pinboard/household and lands
    // here).  Map to listOpen scoped to the resolved circle (= circle).
    getMyTasks: 'listOpen',
    // briefSummary / searchTasks: tasks-v0 doesn't expose these as
    // own skills today; basis derives them from listOpen below.
  };

  /**
   * Map real tasks-v0 status → chat-shell `state` field.
   *
   * Real status values (from item-store dag.js effectiveStatus):
   *   ready / blocked / claimed / submitted / rejected / complete
   * Chat-shell expects (mock-era):
   *   open / claimed / done
   *
   * 'rejected' goes back to 'claimed' (assignee can retry).
   * 'blocked' surfaces as 'open' for the chat-shell (UI gates the
   * action by openDeps.length).
   */
  function _statusToChatState(status, task) {
    if (task?.completedAt || status === 'complete') return 'done';
    if (status === 'submitted') return 'submitted';
    if (status === 'rejected')  return 'claimed';
    if (status === 'claimed' || task?.assignee) return 'claimed';
    return 'open';   // ready / blocked / undefined
  }

  /**
   * Pinboard opId aliases — chat-shell vocabulary → real skill name.
   *   /feed       → listOpen     (no `listFeed` in real pinboard)
   *   /pinboard-profile → getMyProfile
   *
   * F1 circle content (5.3d) — `loadCircleItems` reads a circle's
   * pinboard posts via the source ops `getBulletin` / `getFeed`.  Pinboard
   * has neither as a real skill; both are aspirational names in
   * `circleContent.DEFAULT_SOURCES`.  `makeResolvingCallSkill` probes
   * pinboard first (`DEFAULT_CIRCLE_ORIGINS`), so aliasing `getBulletin`
   * here lands the call on the real `listOpen` per-circle reader.
   * `getFeed` stays un-aliased so the resolver falls through every
   * origin → null → no duplicate items (otherwise both source ops
   * would resolve to the same store and each post would appear
   * twice).  Same alias pattern tasks-v0 uses for
   * `getMyTasks → listOpen` above.
   */
  // The alias table lives in `pinboardOpAliases.js` — the circle scope reads the same one.

  /**
   * 2026-05-24 — list the circles this user has peer-confirmed
   * memberships in (their own `membership-redemption` items).
   * Used by the cross-instance /post fan-out to decide WHICH
   * rosters to address when the caller didn't pin an explicit
   * group.  Dedupes + skips empty.
   */
  // ── G7: live presence, scoped to what a caller already knows ────────────────
  //
  // `reachable-peers` answers "which peers can this device reach directly?" with a SIGNED list — which is a
  // contact graph, not neutral routing metadata. The skill is `authenticated`, so before it is enabled the
  // host must say what each CALLER may learn; `registerReachablePeersSkill` discloses nothing without a
  // scope (deny-by-default, see packages/core/src/skills/reachablePeers.js).
  //
  // basis's answer: **you learn only about peers you already share a circle with.** A co-member already
  // holds that roster, so telling them "I can reach Bram" adds a reachability fact rather than an identity.
  // Everyone else learns nothing, and a withheld peer is ABSENT rather than marked, so a stranger cannot
  // tell whether this device has peers at all.
  //
  // Enabled AFTER the roster seams below exist, and idempotent — `enableReachabilityOracle` returns early
  // if the skill is already registered.
  function _enableReachabilityOracle() {
    try {
      chatAgent.enableReachabilityOracle({
        peerScope: makeSharedCirclePeerScope({
          // the circles of the self the caller addressed — a persona's co-member asks at the persona's address
          myCircleIds: ({ to } = {}) => _listMyKnownCircles(personaAtAddress(to)),
          rosterOf: async (circleId) => {
            const reply = await chatAgent.invoke(
              pinboardAgent.address, 'listGroupRoster', [DataPart({ groupId: circleId })], pinboardActAs({ groupId: circleId }),
            );
            return reply?.[0]?.data?.members ?? [];
          },
        }),
      });
    } catch (err) {
      // Presence is an enhancement, never a boot dependency: a device that cannot answer "who can I reach"
      // still sends and receives. Log rather than fail the agent.
      console.info('[realAgent] reachability oracle not enabled:', err?.message ?? err);
    }
  }

  /** The shell's announcement for a post that LANDED in a circle store from another member (see noticeboardCarry.js). */
  let _noticeboardLanded = null;

  /** The circles ONE self is in — the default's, or (`asSelf`, a persona's chat key) that persona's. Never the union:
   *  its callers (the circle-less noticeboard fan, the reachability scope) must not cross selves. */
  /**
   * The persona (its chat key) that answers at `address` on this device — its chat key, its person key, or its address
   * in one of its circles — or null for the general persona's (and anything not ours). Never a guess across selves.
   */
  function personaAtAddress(address) {
    if (typeof address !== 'string' || !address) return null;
    const own = sa.agent.security?.ownAddressFor?.(address) ?? address;
    for (const [pid, rt] of personas) {
      if (pid === 'default' || !rt?.chatId?.pubKey) continue;
      if (own === rt.chatId.pubKey || own === rt.personIdentity?.pubKey) return rt.chatId.pubKey;
      for (const [cid, p] of circlePersonas) if (p === pid && circleAddressFor(cid) === own) return rt.chatId.pubKey;
    }
    return null;
  }

  async function _listMyKnownCircles(asSelf = null) {
    try {
      const result = await chatAgent.invoke(
        pinboardAgent.address, 'listMyCircles', [DataPart({})], asSelf ? { actAs: asSelf } : {},
      );
      const circles = result?.[0]?.data?.circles ?? [];
      return Array.isArray(circles) ? circles : [];
    } catch {
      return [];
    }
  }

  /**
   * F1 5.3d — read the post's first `kind:'group'` target groupId
   * off the substrate item.  Pinboard persists per-call targets under
   * `source.targets[]`; basis's circle-scope filter
   * (`circleScope.itemCircleId`) reads top-level `item.groupId`.
   * The listOpen-reply adapter uses this to bridge the two.
   */
  function _groupIdFromTargets(item) {
    const ts = item?.source?.targets;
    if (!Array.isArray(ts)) return undefined;
    const groupTarget = ts.find((t) => t?.kind === 'group' && typeof t.groupId === 'string');
    return groupTarget?.groupId;
  }

  /** Slugify a name → safe circleId for provisionMyCircle. */
  function _slugifyCircleId(name) {
    const slug = String(name ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 30) || 'circle';
    return /^[a-z0-9]/.test(slug) ? slug : `c-${slug}`;
  }

  // A READ FROM INSIDE ITS OWN RUN is refused where the host can say which run a call is inside (`opts.rosterReadContext`:
  // an AsyncLocalStorage on node — the box, every test boot); the phone and the web have no async context, and the same
  // shared code runs there with every path the tests reach already proved not to re-enter (rosterReadCache.js).
  const rosterReads = createRosterReadCache({
    context: opts.rosterReadContext ?? null,
    onReentry: (key) => console.error(`[realAgent] refused a roster read asked from inside its own run (${key}): a check reached from the roster read reads the roster again`),
  });
  /* ─────────── basis's own ops on the waist (the `basis` appOrigin branch below) ─────────── */
  // `selfAgent` is this factory's own return value, assigned just before it is returned. The default
  // table needs the agent it runs on — `whoami` reads the identity, `transports` the relay, `muted` the
  // sender authorization — and that object does not exist until the end, so the table is built on FIRST
  // USE rather than here. A shell that mounts its own table never builds the default at all.
  let selfAgent = null;
  let mountedBasisOps = null;
  let defaultBasisOps = null;
  // Other LOCAL apps a shell mounts — a feature whose handlers hold the shell's own per-circle state
  // (its store, its seal strategy) and so cannot be an agent's skills. `lists` is the first: the
  // composable-lists service lived behind its own panel because nothing declared it.
  const mountedLocalApps = new Map();   // appOrigin → { manifest, ops }
  // …and the default for lists, on the same two levels as basis's: EVERY composition can run the lists ops its
  // catalogue offers, and a painting shell upgrades the table with the circle it has open. Without it a composition
  // that paints nothing — the box — offered `listLists` to its model and answered `unknown appOrigin "lists"`
  // (seen on the tablet, 2026-09-28). The circle a call means when it names none is the one household ops mean
  // here too (`resolveCircleId`), so a list and a shopping item made through the same door land in the same store.
  const defaultListsByLang = new Map();
  const defaultLocalApp = (appOrigin, lang = null) => {
    if (appOrigin !== 'lists') return null;
    return perLang(defaultListsByLang, lang, (tLang) => ({
      manifest: listsManifest,
      ops: makeListsOps({
        storeFor: (circleId) => householdService.stores.getStore(circleId),
        // No localisation on a bare agent: a key IS the message (the basis default table's rule); a call's language wins.
        t: tLang,
        activeCircle: () => resolveCircleId({}),
        // the row's maker per circle (rowAuthor.js): the door person or the circle's self, never the local 'me'
        localActor: rowAuthor,
        // a household bot: a chore ticked by its words is the chore's own `completeTask`, as the person (the gate)
        ...(opts.tasksCircleId ? { completeChore: ({ circleId, entry, ctx }) => callSkill('tasks', 'completeTask', { id: entry.id, circleId }, ctx) } : {}),
        // a household bot: what is done or has passed follows the household's setting
        ...(opts.tasksCircleId ? { passed: () => ({
          mode: passedPolicyFrom(paramsService.register.valueOf(PASSED_KEY)),
          days: passedDaysFrom(paramsService.register.valueOf(PASSED_DAYS_KEY)),
        }) } : {}),
      }),
    }));
  };
  const basisOps = () => mountedBasisOps ?? (defaultBasisOps ??= createLocalBuiltins({
    catalogue: mergeManifests([{ manifest: basisManifest }]),
    // No localisation on a bare agent: a key IS the message, and a key is at least true. A shell that
    // mounts its own table brings the real resolver with it.
    t: agentT,
    agent: selfAgent,
  }));

  /**
   * A person at a door is a CALLER: before a door's call runs, the host gate checks their tier against the op's
   * visibility — the same check a peer meets (`checkCaller`). A host skill is judged by its own visibility (the
   * owner's own skills are `private`: self only, whatever tier anyone holds); any other op a door reaches is an
   * ordinary one (`authenticated`: an admitted member). A stranger (no record) is `public`. Fails closed: no gate,
   * no door call.
   * @param {string} opId  the op the call reaches, qualified with its app (`tasks.listOpen`); a bare id counts only
   *   when one app declares it (two: ambiguous, refused)
   * @returns {Promise<string|null>} the refusal's code, or null when the caller may go on
   */
  // The door's checks at the waist — tier · the door's map · the role — declared once (`botRungs.js`), asked in order,
  // deny-wins; each no is a refusal `{layer, code}` (`refusal.js`).
  const doorRefusal = async (opId, caller, visibility) => {
    const engine = hostAgent.policyEngine;
    if (!engine || typeof engine.checkCaller !== 'function') return refuse('tier', 'no-gate');
    const checks = botDoorChecks({
      checkCaller: (q) => engine.checkCaller(q),
      opLevel: typeof opts.doorOpLevel === 'function' ? opts.doorOpLevel : null,
      // what a role reaches follows the bot's one roles preset (`assistant.roles`), the same the menus read
      roleAllows: typeof opts.doorRoleAllows === 'function' ? (role, op) => opts.doorRoleAllows(role, op, rolesPresetFrom(paramsService.register.valueOf(ROLES_KEY))) : null,
      roleOf: (c) => doorRoles.get(c) ?? null,
      // a door reaches declared ops only (an admin at a door is a person at a door, not the owner)
      isDeclared: (q) => opDeclared(q),
    });
    return firstRefusal(checks, { opId, caller, visibility });
  };
  const doorRoles = new Map();   // callerId → the role the door gave them (setDoorCaller)

  /**
   * A person's OWN lists: the lists ops over their own store, as ONE self. Whose a list is: the self it was made AS (the
   * waist's `actAs`, checked; none = the general self), the same rule as an own appointment or note, so it rides that
   * self's own lane to that self's devices only. And only that self's lists are read: the store is seen through the
   * self the call is made as (`ownStoreAsSelf`), so a list made as one persona is never read or shown with another ticked.
   * The own Agenda is the calendar's, not a list here. What is done stays shown, marked, until the person takes it off.
   */
  async function ownListsCall(opId, args, ctx) {
    if (!listsManifest.operations.some((o) => o.id === opId)) return { ok: false, error: 'unknown-op', app: 'lists', op: opId };
    const asSelf = actorOf(ctx);
    // the own store as that self: its rows only, the own Agenda left out (the calendar's); default-deny (`ownStoreAsSelf`)
    const self = selfOfOwnItem({ createdBy: asSelf });
    const view = ownStoreAsSelf(await getOwnStore(), (row) => selfOfOwnItem(row) === self && row.defaultChild !== 'calendar-event');
    const ops = makeListsOps({
      storeFor: () => view,
      t: translatorFor(callLang(ctx?.lang) || null),
      activeCircle: () => OWN_DEVICES_SCOPE,
      // the maker is the self the call is made as, else 'me': the one rule every writer reads (rowAuthor.js, own scope)
      localActor: rowAuthor,
      // a read shows what is done too, marked (the thread answers with done and not done); taking it off is the person's
      passed: () => ({ mode: 'keep', days: 0 }),
    });
    const handler = ops[opId];
    if (typeof handler !== 'function') return { ok: false, error: 'not-mounted', app: 'lists', op: opId };
    const { person: _unvouched, personRole: _unvouchedRole, ...ctxClean } = ctx ?? {};
    let res;
    try { res = await handler(args ?? {}, ctxClean); }
    catch (err) { if (err instanceof OwnViewRefused) return { ok: false, code: err.code, error: err.message }; throw err; }
    // saved on this device, as an own appointment's reply says: the own store reaches the person's other devices only
    const reads = ['listLists', 'listEntries', 'listDone'];
    return res?.ok && !reads.includes(opId) && !res._sync ? { ...res, _sync: { style: 'decentralized', peers: [], pending: [], unreachable: [] } } : res;
  }
  const circleCalendarByLang = new Map();   // the calendar over a circle's store, one per call language, made on first use
  // A person's OWN appointments (of no circle): the same ops over their own-devices store, under an own Agenda — made
  // on first use (the shell hands the store; on web and mobile it is durable, so they come back after a restart).
  let ownCalendarStore = null;
  let ownCalendarReady = null;
  let circleTasks = null;      // the bot's chores over the circle store, made on first use
  /**
   * A door call's circle and actor. The circle door (`ctx.doorCircleId`, host-set) gates a circle-scoped caller id and
   * acts as the member's own ref (`ctx.doorActor`, host-set), so the chores and appointments they touch carry their ref
   * in the circle's own data; every other door acts as its caller.
   */
  const doorCircleOf = (ctx) => (typeof ctx?.doorCircleId === 'string' && ctx.doorCircleId ? ctx.doorCircleId : null);
  // who acts: a door's person; else a local call made AS one of this device's selves (`actAs`, checked at the waist)
  const actorOf = (ctx) => (doorCircleOf(ctx) && typeof ctx?.doorActor === 'string' && ctx.doorActor ? ctx.doorActor
    : (typeof ctx?.caller === 'string' && ctx.caller ? ctx.caller : (typeof ctx?.actAs === 'string' && ctx.actAs ? ctx.actAs : null)));
  /** A circle's people as the chore rules read them: its folded roster, by ref, with their handle and role. */
  async function circlePeople(circleId) {
    const r = await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }).catch(() => null);
    return (Array.isArray(r?.members) ? r.members : []).filter((m) => m?.webid).map((m) => ({ webid: m.webid, displayName: m.handle ?? m.displayName ?? null, role: m.role ?? null, channel: 'circle' }));
  }

  /** The household's book: every contact the bot keeps (its people, by the door they came in through). */
  const contactsBook = () => callSkill('pinboard', 'listContacts', {}).then((r) => (Array.isArray(r) ? r : (r?.contacts ?? r?.items ?? []))).catch(() => []);

  /**
   * The people a door's person may name, and whether they may: in a circle the bot joined, its roster (whose handles are
   * every member's to see); else the household's book, under its names ceiling (`assistant.names`) — naming someone is
   * seeing them. With their roles, for the chore rules that also ask who may give a chore to whom. The ONE read every
   * "who" in a door's call is resolved through (a chore's person, an appointment's people, whose chores are asked for).
   * @param {string|null} caller  the person asking (null: the bot's owner)
   * @param {string|null} [inCircle]
   */
  async function peopleBook(caller, inCircle = null) {
    const people = inCircle ? await circlePeople(inCircle) : await contactsBook();
    const known = people.filter((c) => c && !c.hidden && c.webid && c.channel);
    const roles = Object.fromEntries(known.filter((c) => c.role).map((c) => [c.webid, c.role]));
    const policy = buildStandardRolePolicy(roles);
    const callerRole = caller ? (roles[caller] ?? null) : null;
    const roleMayAssign = caller ? policy.canReassign(caller) : true;
    const mayName = inCircle ? true : mayNamePeople({ setting: paramsService.register.valueOf(NAMES_KEY), callerId: caller, callerRole, roleMayAssign });
    return { known, roles, policy, roleMayAssign, mayName };
  }

  /**
   * One person, by the words a door's person used for them: "mij" (themself), their name, or — for someone without one —
   * the id the bot shows for them (`/users`), exactly. Who the bot knows is never listed on a miss: a directory is not
   * implied by anyone's own disclosure.
   * @returns {{ok: true, id: string|null, name: string|null, self: boolean} | {ok: false, reason: 'names-hidden'|'unknown'}}
   */
  function personIn(book, words, caller) {
    const w = String(words ?? '').trim();
    if (isSelfWord(w)) return { ok: true, id: caller ?? null, name: null, self: true };
    if (!book.mayName) return { ok: false, reason: 'names-hidden' };
    const byId = book.known.filter((c) => c.webid === w);
    const hit = byId.length ? byId : book.known.filter((c) => String(c.displayName ?? '').trim().toLowerCase() === w.toLowerCase());
    if (hit.length !== 1) return { ok: false, reason: 'unknown' };
    return { ok: true, id: hit[0].webid, name: hit[0].displayName ?? null, self: Boolean(caller) && hit[0].webid === caller };
  }

  /**
   * How a door's person sees the people of a chore or an appointment: id → `{you: true}` (themself), `{name}` (one the
   * household's names setting lets them see), or `{someone: true}` — never the id. In a circle the bot joined, the
   * household's book and its names setting are not the circle's: nobody is named but the reader — the household's
   * names never reach a circle, whoever is in both.
   */
  async function readerNamer(caller, inCircle = null) {
    const known = inCircle ? [] : (await contactsBook()).filter((c) => c && !c.hidden && c.webid);
    const roles = Object.fromEntries(known.filter((c) => c.role).map((c) => [c.webid, c.role]));
    const mayName = !inCircle && mayNamePeople({ setting: paramsService.register.valueOf(NAMES_KEY), callerId: caller, callerRole: roles[caller] ?? null, roleMayAssign: buildStandardRolePolicy(roles).canReassign(caller) });
    return (id) => {
      if (caller && id === caller) return { you: true };
      const name = mayName ? (known.find((c) => c.webid === id)?.displayName ?? null) : null;
      return name ? { name } : { someone: true };
    };
  }

  /**
   * A chores read for a door's person: each chore's holder, named when the household's names setting lets this person
   * see names ("ramen — Ann"), else only that it is taken; an open chore says nobody has it yet. The ids stay off the
   * entry the person (and their model) reads.
   */
  async function withChoreHolders(items, caller, inCircle = null, tr = agentT) {
    if (!items.some((i) => Array.isArray(i?.holders))) return items;
    const nameOf = await readerNamer(caller, inCircle);
    return items.map((i) => {
      if (!Array.isArray(i?.holders)) return i;
      const { holders, ...base } = i;
      // the chore's state stays (a screen offers "I'll do it" on an open one, "Done" on a held one), and whether it is
      // the reader's own — never anyone's id
      const rest = { ...base, state: holders.length ? 'claimed' : 'open', ...(holders.includes(caller) ? { yours: true } : {}) };
      if (!holders.length) return { ...rest, label: tr('circle.lists.chore_open', { text: i.label }) };
      const names = holders.map(nameOf).filter((p) => !p.someone).map((p) => (p.you ? tr('circle.lists.chore_you') : p.name));
      return { ...rest, label: names.length ? tr('circle.lists.chore_held', { text: i.label, who: names.join(', ') }) : tr('circle.lists.chore_taken', { text: i.label }) };
    });
  }

  /** What of a chore a door's person reads: its words, its day, its state — never a person's id (`heldBy` says who). */
  const CHORE_READ_FIELDS = Object.freeze(['id', 'type', 'text', 'title', 'label', 'dueAt', 'state', 'status', 'openDeps', 'blockedBy', 'createdAt', 'containedBy']);
  const holdersOfTask = (it) => [...new Set([...(Array.isArray(it?.assignees) ? it.assignees : []), it?.assignee].filter(Boolean))];

  /** The chores' read (open · mine) for a door's person: each row with who holds it as they may see them, and whether it is theirs. */
  async function choresForReader(items, caller, inCircle = null) {
    const nameOf = await readerNamer(caller, inCircle);
    return items.map((it) => {
      const holders = holdersOfTask(it);
      const row = Object.fromEntries(CHORE_READ_FIELDS.filter((f) => it?.[f] !== undefined).map((f) => [f, it[f]]));
      return { ...row, heldBy: holders.map(nameOf), ...(caller && holders.includes(caller) ? { yours: true } : {}) };
    });
  }

  /**
   * The agenda's read for a door's person: who comes to each appointment as they may see them — the people it names and
   * whoever said they come, never one who said they do not — or, for one that names nobody, everyone (the household's
   * agenda is shared). The ids it was handed stay here.
   */
  async function eventsForReader(items, caller, inCircle = null) {
    const nameOf = await readerNamer(caller, inCircle);
    return items.map(({ attendees, rsvp, ...e }) => {
      const named = Array.isArray(attendees) ? attendees.filter((a) => typeof a === 'string' && a) : [];
      if (!named.length) return { ...e, everyone: true };
      const answered = rsvp && typeof rsvp === 'object' ? rsvp : {};
      const coming = Object.entries(answered).filter(([, r]) => r === 'accepted' || r === 'tentative').map(([who]) => who);
      return { ...e, comes: [...new Set([...named, ...coming])].filter((who) => answered[who] !== 'declined').map(nameOf) };
    });
  }

  /**
   * Words that name people ("Henk", "mij en Yvonne", "iedereen") → the household's people, under the names setting, as
   * the chore's who is read. `{ok, ids}` — no ids for "iedereen"/"everyone" — or the refusal a person reads.
   */
  async function peopleNamed(words, ctx) {
    const tr = translatorFor(ctx?.lang);
    const caller = actorOf(ctx);
    const parts = String(words ?? '').split(/\s*(?:,|&|\ben\b|\band\b)\s*/i).map((w) => w.trim()).filter(Boolean);
    const EVERYONE = /^(iedereen|allemaal|alle(n)?|everyone|everybody|all)$/i;
    if (!parts.length || parts.every((w) => EVERYONE.test(w))) return { ok: true, ids: [] };
    const book = await peopleBook(caller);
    const ids = [];
    for (const w of parts.filter((x) => !EVERYONE.test(x))) {
      const p = personIn(book, w, caller);
      if (p.ok && p.self) { if (caller) ids.push(caller); continue; }
      if (!p.ok && p.reason === 'names-hidden') return { ok: false, error: tr('circle.tasks.names_hidden'), refusal: refuse('door-settings', 'setting:names') };
      if (!p.ok) return { ok: false, error: tr('circle.tasks.no_such_person', { name: w }) };
      ids.push(p.id);
    }
    return { ok: true, ids: [...new Set(ids)] };
  }

  /**
   * The person a chore is GIVEN to, by the words a door's person said ("mij", "Bob", the id `/users` shows): resolved
   * through the one people read (`peopleBook` + `personIn`), then the chore rules — who may give a chore to whom, and
   * whether the one who gets it is someone their own role lets hold one (an observer looks, and holds no chore). Every
   * way a chore gets its who goes through here: an add that names a person, a chore given to someone.
   * `{ok: true, who, whoName}` — `who` the person's id, `whoName` their name — or the refusal a person reads; a word that
   * names nobody is refused, never kept as a holder.
   * `mayGive: false` — an op whose own door gate already decided who may give a chore (reassigning is the admin's, or
   * every member's under the flat roles): the add's rule of who may name whom is not asked again.
   */
  async function choreHolderFor(assignee, ctx, { mayGive = true, circleId = null } = {}) {
    const tr = translatorFor(ctx?.lang);
    const caller = actorOf(ctx);
    // in a circle: its roster is who may be named, and assigning follows the standard role table (no household setting)
    const inCircle = doorCircleOf(ctx);
    // Whether this person may SEE the others' names is the household's ceiling (`assistant.names`); naming someone
    // is seeing them, so where names are hidden a chore is given by name only by those who may see them.
    const book = await peopleBook(caller, inCircle);
    const { roles, policy, roleMayAssign } = book;
    const p = personIn(book, assignee, caller);
    if (!p.ok && p.reason === 'names-hidden') return { ok: false, error: tr('circle.tasks.names_hidden'), refusal: refuse('door-settings', 'setting:names') };
    if (!p.ok) return { ok: false, error: tr('circle.tasks.no_such_person', { name: String(assignee).trim() }) };
    // "mij": the asker, else this device's self in that circle (rowAuthor.js) — never the local 'me' on a row in a circle
    const who = p.self ? (caller ?? rowAuthor(inCircle ?? resolveCircleId({ circleId }))) : p.id;
    if (!who) return { ok: false, code: 'no-self', error: tr('circle.lists.no_self') };
    const whoName = p.self ? null : p.name;
    const allowed = !mayGive || assignAllowed({
      policy: inCircle ? 'roles' : paramsService.register.valueOf(ASSIGN_POLICY_KEY),
      roleMayAssign, callerId: caller, assigneeId: who,
    });
    if (!allowed) {
      // under `roles` the op's own rule said no (the tasks app's reassign rule); otherwise the household's setting did
      const byRole = inCircle || assignPolicyFrom(paramsService.register.valueOf(ASSIGN_POLICY_KEY)) === 'roles';
      return { ok: false, error: tr('circle.tasks.assign_refused'), refusal: byRole ? refuse('op-rule', 'cannot-reassign') : refuse('door-settings', 'setting:assign') };
    }
    if (!p.self && roles[who] !== undefined && !policy.canClaim(who)) {
      return { ok: false, error: tr('circle.tasks.assignee_cannot', { name: whoName ?? String(assignee).trim() }), refusal: refuse('op-rule', 'assignee-cannot-claim') };
    }
    return { ok: true, who, whoName, self: !!p.self };
  }

  /**
   * The add of a chore with its person and its day (see the lists branch of `callSkill`) — or a line already there made
   * one (`makeChore`). A who or a when said on a line that is not a chore yet makes it one, in place: the same item.
   */
  async function addChoreFor(args, ctx, opId = 'addToList') {
    const tr = translatorFor(ctx?.lang);
    const { assignee, due, ...rest } = args;
    const caller = actorOf(ctx);
    let who = null;
    let whoName = null;
    let whoSelf = false;
    if (typeof assignee === 'string' && assignee.trim()) {
      const given = await choreHolderFor(assignee, ctx, { circleId: rest.circleId ?? null });
      if (!given.ok) return given;
      ({ who, whoName } = given);
      whoSelf = given.self;
    }
    let made = await callSkill('lists', opId, rest, ctx);
    if (!made?.ok || !made.itemId) return made;
    // the add found or made a line, not a chore: the who or when makes it one (a chore already there is left as it is)
    if (made.kind !== 'task' || (made.duplicate && opId === 'addToList')) {
      const chore = await callSkill('lists', 'makeChore', { item: made.itemId, ...(rest.circleId ? { circleId: rest.circleId } : {}) }, ctx);
      if (!chore?.ok) return chore;
      if (chore.already && made.duplicate) return made;
      made = { ...made, kind: 'task', ...(opId === 'makeChore' ? { message: chore.message } : {}) };
    }
    const circleId = resolveCircleId(rest);
    if (typeof due === 'string' && due.trim()) {
      // the household's local day or time, as an appointment's `when` is read (a bare date is that day, not UTC)
      const iso = parseCalendarDate(due.trim());
      if (iso) {
        const store = householdService.stores.getStore(circleId);
        const item = await store.get(made.itemId);
        if (item) await store.put({ ...item, dueAt: iso }, { by: caller ?? rowAuthor(circleId) ?? undefined });
      }
    }
    if (who) {
      // the claim path, the host vouching for the person the chore is for
      const claimed = await callSkill('tasks', 'claimTask', { id: made.itemId, actor: who, ...(rest.circleId ? { circleId: rest.circleId } : {}) });
      if (claimed?.ok === false) return claimed;
    }
    // The chore, who holds it and its day — the reply names the one who got it only where names may be seen; to
    // someone else it says it was given. One line, worded where every reply is (`replyLine`).
    const dueAt = typeof due === 'string' && due.trim() ? (parseCalendarDate(due.trim()) ?? null) : null;
    const holder = !who ? null : (whoSelf || who === caller) ? 'self' : (whoName ? 'named' : 'given');
    const chore = { title: made.entry ?? rest.text ?? null, holder, ...(holder === 'named' ? { name: whoName } : {}), ...(dueAt ? { dueAt } : {}) };
    if (!chore.title) return made;
    const done = { ...made, chore };
    return { ...done, message: replyLine(done, { opId, t: tr }) ?? made.message };
  }

  const TASK_BY_ID_OPS = new Set(['claimTask', 'completeTask', 'reassignTask', 'removeTask', 'editTask', 'unclaimTask']);
  /** The reads a door's person sees people in: the chores' open and own reads, and the agenda. */
  const READER_READS = new Set(['tasks.listOpen', 'tasks.listMine', 'calendar.listEvents']);
  // Set by the outer waist when an op's result says `reloadRequired`; this process then writes nothing (restartRequired.js).
  const restartState = createRestartState();
  const callSkillOnce = async (appOrigin, opId, args, ctx = {}) => {
    // this call's words: the language it carries (a door's `/taal`), else the bot's own
    const tr = translatorFor(ctx?.lang);
    // A local call made AS one of this device's selves (the kernel's `actAs`, at the waist): only a self this device runs,
    // and never with a door's person (a door names who acts itself). What it makes carries that self as its maker.
    // THIS is the check that binds: the kernel's invoke `actAs` refuses only a call that would leave the process — it does
    // not ask whether the identity is one held here.
    if (typeof ctx?.actAs === 'string' && ctx.actAs) {
      const own = ctx.actAs === chatId?.pubKey || [...personas.values()].some((p) => p?.chatId?.pubKey === ctx.actAs);
      if (!own || (typeof ctx?.caller === 'string' && ctx.caller)) return { ok: false, code: 'not-a-self-here', error: 'not-a-self-here' };
    }
    // A door's call carries its person: check them first, and let tasks record who asked (the host vouches).
    if (typeof ctx?.caller === 'string' && ctx.caller) {
      // the op the call reaches — its app and its op: household's `listOpen` is not the chores', whatever a menu shows
      const refusal = await doorRefusal(`${appOrigin}.${opId}`, ctx.caller);
      if (refusal) return { ok: false, error: refusalText(refusal, typeof opts.t === 'function' ? opts.t : null), refusal };
      // ...and runs in the door's circle: a circle named in the args (a typed `--circleId=`, a model's pick, a
      // screen's data) is not followed — the person's role and the token do not look at the circle, so it is pinned
      // here, for every door alike. The bot's own calls (no caller) still name any circle.
      // The circle door is the one door with a circle of its own: the host composes it per joined circle and says
      // which (`ctx.doorCircleId`, never from a person's words) — its person's call lands there, never the household.
      const { circleId: _circle, groupId: _group, ...pinned } = args ?? {};
      args = typeof ctx.doorCircleId === 'string' && ctx.doorCircleId ? { ...pinned, circleId: ctx.doorCircleId } : pinned;
      if (appOrigin === 'tasks' || appOrigin === 'calendar') args = { ...args, actor: actorOf(ctx) };
    }
    // "wat moet Bob doen": someone's own chores, by the name the person asking uses — found among the people they may
    // name (naming someone is seeing them), on every shell; "mij", or no name, is their own.
    if (appOrigin === 'tasks' && opId === 'listMine' && typeof args?.who === 'string' && args.who.trim()) {
      const { who, ...rest } = args;
      const reader = actorOf(ctx);
      const inCircle = doorCircleOf(ctx);
      const p = personIn(await peopleBook(reader, inCircle), who, reader);
      if (!p.ok && p.reason === 'names-hidden') return { ok: false, error: tr('circle.tasks.names_hidden_read'), refusal: refuse('door-settings', 'setting:names') };
      if (!p.ok) return { ok: false, error: tr('circle.tasks.no_such_person', { name: who.trim() }) };
      if (p.self || !p.id) args = rest;
      else {
        // the read itself, as the host (the door's gate ran above), for the one named; then put through the reader's eyes
        const { caller: _caller, ...asHost } = ctx ?? {};
        const r = await callSkill('tasks', 'listMine', { ...rest, actor: p.id }, asHost);
        if (!Array.isArray(r?.items)) return r;
        const theirs = r.items.filter((it) => holdersOfTask(it).includes(p.id));
        return { ...r, items: reader ? await choresForReader(theirs, reader, inCircle) : theirs, whose: p.name ?? who.trim() };
      }
    }
    // The people reads, for a door's person: who holds a chore and who comes to an appointment, as the household's names
    // setting lets them see — `{you}` · `{name}` · `{someone}` — never anyone's id.
    if (typeof ctx?.caller === 'string' && ctx.caller && READER_READS.has(`${appOrigin}.${opId}`)) {
      const reader = actorOf(ctx);
      const inCircle = doorCircleOf(ctx);
      const { caller: _caller, ...asHost } = ctx;
      const r = await callSkill(appOrigin, opId, args, asHost);
      if (!Array.isArray(r?.items)) return r;
      return { ...r, items: appOrigin === 'calendar' ? await eventsForReader(r.items, reader, inCircle) : await choresForReader(r.items, reader, inCircle) };
    }
    // A household bot's chores are named in a person's words ("ik doe het vuilnis"): an op on ONE task takes the words
    // for its id — the task by id, else by its words (`matchEntry`) among the circle's open tasks; words that name no
    // task are said so in the household's words, not the store's.
    // A chore that says who and when (a household bot): "nieuwe taak voor Bert: X (maandag)". The add on a list whose
    // entries are chores takes an `assignee` (me, or a person the bot knows by name) and a `due` day; WHO may be named
    // is the bot's setting (`assistant.assignPolicy`), decided here — the model only passes the words on.
    // An appointment that NAMES people ("tandarts voor Henk"): the names become the household's people, as a chore's who
    // is read — so its reminder goes to them (and its maker), never everyone. "iedereen" names nobody: the shared agenda.
    if (appOrigin === 'calendar' && opId === 'addEvent' && opts.tasksCircleId && typeof args?.attendees === 'string' && args.attendees.trim()) {
      const named = await peopleNamed(args.attendees, ctx);
      if (!named.ok) return named;
      const { attendees, ...rest } = args;
      return callSkill('calendar', 'addEvent', named.ids.length ? { ...rest, attendees: named.ids } : rest, ctx);
    }
    if (appOrigin === 'lists' && (opId === 'addToList' || opId === 'makeChore') && opts.tasksCircleId && (args?.assignee || args?.due)) {
      return addChoreFor(args ?? {}, ctx, opId);
    }
    let namedTask = null;   // the task's words, when the door named it by them
    if (appOrigin === 'tasks' && opts.tasksCircleId && TASK_BY_ID_OPS.has(opId) && typeof args?.id === 'string' && args.id.trim()) {
      const store = householdService?.stores?.getStore?.(resolveCircleId(args ?? {}));
      if (store && typeof store.listByType === 'function') {
        const open = ((await store.listByType('task')) ?? []).filter((it) => !it?.completedAt);
        const words = (it) => it?.text ?? it?.title;
        // the words look first among the chores the op is about — claim: those nobody holds; complete: those the
        // person holds — so "de ramen" is one chore where the open ones hold two; nothing there: all the open ones
        const heldBy = (it) => [...(Array.isArray(it?.assignees) ? it.assignees : []), it?.assignee].filter(Boolean);
        const who = actorOf(ctx);
        const narrow = opId === 'claimTask' ? open.filter((it) => heldBy(it).length === 0)
          : (opId === 'completeTask' && who ? open.filter((it) => heldBy(it).includes(who)) : null);
        const first = narrow ? matchEntry(narrow, args.id, words) : null;
        const { entry: task, among } = (first?.entry || first?.among?.length) ? first : matchEntry(open, args.id, words);
        // `code: 'not-found'` when the words name nothing (a rule that may fall back to the model reads it); two that
        // match ask which, and that is an answer
        if (!task) return among.length ? { ok: false, error: tr('circle.lists.which_one', { options: choicesOf(among, words) }) } : { ok: false, code: 'not-found', error: tr('circle.tasks.no_such_task', { item: args.id }) };
        args = { ...args, id: task.id };
        namedTask = words(task) || null;
      }
    }
    // A chore given to someone by the words a person said ("geef de ramen aan Bob") goes to the person those words name,
    // read as an add's who is read — never the word itself as its holder. No one named: the chore is given up. The
    // reply says who got it as the asker may see them (`readerNamer`: themself, a name, or only that it was given).
    let givenTo = null;
    if (appOrigin === 'tasks' && opId === 'reassignTask' && opts.tasksCircleId && typeof args?.newAssignee === 'string' && args.newAssignee.trim()) {
      const given = await choreHolderFor(args.newAssignee, ctx, { mayGive: false, circleId: args?.circleId ?? null });
      if (!given.ok) return given;
      args = { ...args, newAssignee: given.who };
      const caller = actorOf(ctx);
      const seen = (given.self || (caller && given.who === caller)) ? { you: true } : (await readerNamer(caller, doorCircleOf(ctx)))(given.who);
      givenTo = seen.you ? { holder: 'self' } : seen.name ? { holder: 'named', name: seen.name } : { holder: 'given' };
    }
    // §1b 1d — generic-capability dispatch. A synthetic op-id (`__generic__:app:atom:noun`)
    // carries a manifest-DECLARED noun that has no bespoke op-id; decode it at the waist and
    // route to the app's capability entry ("declare a noun → get CRUD free"). ADDITIVE: a
    // normal (non-generic) opId isn't matched here and flows to the branches below unchanged.
    if (isGenericOpId(opId)) {
      const g = decodeGenericOpId(opId);
      // household is the only app with a capability entry today; `by`/`circleId` are sourced
      // exactly like the bespoke household path below (chatId.pubKey actor · resolved circle).
      if (g?.app === 'household' && householdService) {
        const capCircle = resolveCircleId(args);
        const capInCircle = !!capCircle && capCircle !== OWN_DEVICES_SCOPE;
        const capCtx = {
          circleId: capCircle,
          // made by the PERSON at the door (as chores and appointments are, `actorOf`), never by the device: a note on a
          // household bot was "made by the bot" for everyone, and whose it was could not be judged.
          // With no door person: in a circle, that circle's self (rowAuthor.js), and no self there is a refusal below,
          // never the general key; the general key only in the person's own scope.
          by:       actorOf(ctx) ?? (capInCircle ? rowAuthor(capCircle) : chatId?.pubKey),
        };
        if (capInCircle && !capCtx.by) return { ok: false, code: 'no-self', error: translatorFor(ctx?.lang)('circle.lists.no_self') };
        // A person's OWN item (no circle): the own scope named as the circle reaches their own store — carried to their
        // other devices, never to a circle's members — through the same generic atoms; never a household circle store
        // named after the scope.
        // A persona's own LANE is a carry, not a place: naming it as a circle is refused (it would make a household store
        // of that name). And the own scope is the person's on THIS device only — a door's call never reaches it: the waist
        // strips a door caller's circle above (a circle door pins its own), and this says so again where it matters.
        // An own note made here carries the DEFAULT's `by`, so it rides the default's lane; a note made on a Werk page
        // riding Werk's lane waits for the persona picker.
        if (typeof args?.circleId === 'string' && args.circleId.startsWith(`${OWN_DEVICES_SCOPE}:`)) {
          return { ok: false, code: 'own-lane-not-a-circle', error: 'own-lane-not-a-circle' };
        }
        const isDoorCall = typeof ctx?.caller === 'string' && ctx.caller;
        // the own store AS the selves the call is for (`ownSelvesOf`): that noun's rows they made, nothing else (default-deny)
        const ownSelves = ownSelvesOf(ctx);
        const ownCap = args?.circleId === OWN_DEVICES_SCOPE && !isDoorCall
          ? createGenericAtomHandlers(ownStoreAsSelf(await getOwnStore(), (row) => row?.type === g.noun && ownSelves.has(selfOfOwnItem(row))))
          : null;
        // the own store answers the atoms a noun DECLARES, as a circle does (one contract; the generic handlers alone
        // would answer any atom for any noun)
        if (ownCap && !(householdManifest.nouns?.[g.noun]?.atoms ?? []).includes(g.atom)) {
          return { ok: false, code: 'unimplemented', atom: g.atom, noun: g.noun };
        }
        // a write IN a circle rides its signed lane: wire the circle's publish valve first, as every op in a circle does
        // (without it the write stayed on this device unless another op had happened to open the circle)
        if (!ownCap && capCtx.circleId) await ensureCircleSync(capCtx.circleId);
        const cap = (atom, noun, a) => (ownCap ? ownCap[atom](noun, a, { by: capCtx.by }) : householdService.callCapability(atom, noun, a, capCtx));
        // A noun PEOPLE write (`writtenBy: 'people'`): an item may be named by its words, and changing or removing one is
        // the maker's or an admin's — anyone else is refused, and nothing changes.
        if (isPeopleWritten(householdManifest, g.noun) && ['get', 'update', 'remove'].includes(g.atom)) {
          const listed = await cap('list', g.noun, {});
          const items = (listed?.result?.items ?? listed?.items ?? []).filter((i) => i && i.type === g.noun);
          const ref = String(args?.id ?? '').trim();
          const wordsOf = (i) => String(i.body ?? i.text ?? i.title ?? '');
          let item = items.find((i) => i.id === ref) ?? null;
          if (!item && ref) {
            const { entry, among } = matchEntry(items, ref, wordsOf);
            if (!entry && among?.length) return { ok: false, error: tr('circle.lists.which_one', { options: choicesOf(among, wordsOf) }) };
            item = entry ?? null;
          }
          if (!item) return { ok: false, code: 'not-found', error: tr('circle.notes.not_there', { item: ref ? ` (${ref})` : '' }) };
          if (g.atom !== 'get' && item.createdBy !== capCtx.by && doorRoles.get(actorOf(ctx)) !== 'admin') {
            return { ok: false, code: 'forbidden', error: tr('circle.notes.not_yours', { text: wordsOf(item) }) };
          }
          args = { ...(args ?? {}), id: item.id, _words: wordsOf(item) };
        }
        const done = await cap(g.atom, g.noun, args ?? {});
        // A people-written noun answers in words a door can say: what was written or taken away, and the list as a list.
        if (isPeopleWritten(householdManifest, g.noun) && done?.ok !== false) {
          const inner = done?.result ?? done;
          const words = (i) => String(i?.body ?? i?.text ?? i?.title ?? '');
          // the generic answer stays whole (`via`, `atom`, `result`); the words ride beside it
          if (g.atom === 'add') return { ...done, itemId: inner?.item?.id ?? null, entry: words(inner?.item), message: tr('circle.notes.added', { text: words(inner?.item) }) };
          if (g.atom === 'remove') return { ...done, entry: args?._words ?? '', message: tr('circle.notes.removed', { text: args?._words ?? '' }) };
          if (g.atom === 'list') {
            const items = (inner?.items ?? []).filter((i) => i && i.type === g.noun && words(i).trim());
            // each row keeps its moments and its maker, so a view across circles can order it and say whose it is
            return { ...done, title: tr('circle.notes.title'), items: items.map((i) => ({ id: i.id, label: words(i), text: words(i), type: g.noun,
              ...(i.createdAt ? { createdAt: i.createdAt } : {}), ...(i.updatedAt ? { updatedAt: i.updatedAt } : {}), ...(i.createdBy ? { createdBy: i.createdBy } : {}) })) };
          }
        }
        return done;
      }
      // An INSTALLED extension's noun: its free atoms over the circle's one store, read from its own declaration (the
      // noun is under its origin, checked at compose). A circle's only — a person's own scope takes no extension type yet.
      const ext = installedExtensions.get(g?.app);
      if (ext && householdService && g.noun.startsWith(`${g.app}.`) && (ext.nouns?.[g.noun]?.atoms ?? []).includes(g.atom)) {
        if (args?.circleId === OWN_DEVICES_SCOPE || (typeof args?.circleId === 'string' && args.circleId.startsWith(`${OWN_DEVICES_SCOPE}:`))) {
          return { ok: false, code: 'extension-not-in-own-scope', error: 'extension-not-in-own-scope' };
        }
        const capCtx = { circleId: resolveCircleId(args), by: actorOf(ctx) ?? chatId?.pubKey };
        await ensureCircleSync(capCtx.circleId);   // its writes ride the circle's signed lane like any other type's
        try { return await householdService.callCapability(g.atom, g.noun, args ?? {}, capCtx, { manifest: ext }); }
        catch (err) { return { ok: false, error: String(err?.message ?? err) }; }
      }
      // An app with no generic handler → a structured error, mirroring how callSkill
      // surfaces skill errors (never throw for this boundary case).
      return { ok: false, error: 'generic-capability-unavailable' };
    }
    if (appOrigin === 'params') {
      // #36 — the register's read/write surface, routed to paramsService. The `paramsManifest` is the CONTRACT
      // that gates it: only its declared ops (set-param / get-param / list-user-params) dispatch; `set-param`
      // is the ONE kind-gated write (refuses kind:internal + unknown). circleId carried for circle-scoped
      // params (persistence wired when a circle param lands).
      if (!paramsManifest.operations.some((o) => o.id === opId)) return { ok: false, error: 'unknown-op', app: 'params', op: opId };
      // ── The settings-restore ops (#44's choices as DECLARED ops — the restore-settings flow's steps). ──
      if (opId === 'restore-probe') {
        const ctx = settingsRestoreCtx;
        if (!ctx.medium) return { ok: true, outcome: 'no-medium' };
        const { status, value: podBlob } = await probeSettingsMediumDetailed(ctx.medium);
        if (status === 'undecryptable') return { ok: true, outcome: 'undecryptable' };
        if (status === 'transport') return { ok: true, outcome: 'transport' };
        // openable | missing → safe. When the boot already attached, ITS capture is the honest diff —
        // post-attach the hydrate cycle has reconciled the blob, so a recompute would read the
        // already-adopted values and claim 'clean' (the hydrate-adoption bug this flow now repairs:
        // the register holds the POD's value before the user chose, so BOTH merge choices below are
        // real writes). A fresh attach (the boot held) computes the diff first, then attaches.
        if (!ctx.attached) {
          let conflicts = [];
          try {
            let localBlob = await settingsDataSource.read(SETTINGS_SHARED_PROBE_PATH);
            if (typeof localBlob === 'string') { try { localBlob = JSON.parse(localBlob); } catch { localBlob = null; } }
            let pod = podBlob;
            if (typeof pod === 'string') { try { pod = JSON.parse(pod); } catch { pod = null; } }
            conflicts = computeSettingsConflicts(localBlob, pod);
          } catch { /* no local blob → no conflicts */ }
          await settingsDataSource.attachInner(ctx.medium);
          ctx.attached = true;
          ctx.conflicts = conflicts;
        }
        return ctx.conflicts.length
          ? { ok: true, outcome: 'conflicts', conflicts: ctx.conflicts }
          : { ok: true, outcome: 'clean' };
      }
      if (opId === 'restore-merge') {
        const choices = args?.choices && typeof args.choices === 'object' ? args.choices : null;
        if (!choices) return { ok: false, outcome: 'error', error: 'choices-required' };
        // BOTH choices are real writes (the hydrate-adoption fix): by merge time the live register
        // already holds the POD's value — hydrate adopted it before the user chose — so 'mine' must
        // write the local value BACK, not merely do nothing. Found by this migration, 2026-08-13.
        const applied = [];
        for (const [key, decision] of Object.entries(choices)) {
          const c = settingsRestoreCtx.conflicts.find((x) => x.key === key);
          if (!c) continue;
          const value = decision === 'theirs' ? c.theirs : decision === 'mine' ? c.mine : undefined;
          if (value === undefined) continue;
          const r = await paramsService.callSkill('set-param', { key, value }, { circleId: null });
          if (r?.ok !== false) applied.push(key);
        }
        settingsRestoreCtx.conflicts = settingsRestoreCtx.conflicts.filter((c) => !applied.includes(c.key));
        return { ok: true, applied };
      }
      if (opId === 'restore-resolve-mismatch') {
        const choice = args?.choice;
        if (choice === 'local') return { ok: true, choice };   // the default: stay held, write nothing
        if (choice === 'phrase') return { ok: true, choice };  // the shell routes to the recovery wizard
        if (choice === 'overwrite') {
          if (!settingsRestoreCtx.medium) return { ok: false, outcome: 'error', error: 'no-medium' };
          await settingsDataSource.attachInner(settingsRestoreCtx.medium);
          settingsRestoreCtx.attached = true;
          return { ok: true, choice };
        }
        return { ok: false, outcome: 'error', error: 'unknown-choice' };
      }
      const paramsResult = await paramsService.callSkill(opId, args ?? {}, { circleId: resolveCircleId(args) });
      // A successful set-param is a SETTINGS-CHANGE on the trail (the whitelisted shape: the param
      // KEY as the target pointer, never its value). Owner-attributed — recording is not display;
      // the card only ever shows a trail whose actor the viewer explicitly opened.
      if (opId === 'set-param' && paramsResult?.ok !== false && opts.deviceLog) {
        const entry = makeAgentTrailEntry({
          actor: chatId?.pubKey ?? 'owner', op: 'set-param', kind: 'settings-change',
          target: { kind: 'param', ref: typeof args?.key === 'string' ? args.key : null },
          via: 'owner', outcome: 'ok',
        });
        if (entry) opts.deviceLog.append(entry);
      }
      // The history-mirror switch flips LIVE: reconcile the running sink with the new value now,
      // not on the next boot (on = start following + hydrate a fresh log; off = final flush + stop).
      if (opId === 'set-param' && paramsResult?.ok !== false && args?.key === HISTORY_MIRROR_PARAM_KEY) {
        historyMirrorSync?.();
        viewLanesSync?.();   // view lanes ride the same switch: off stops them, on resumes granted ones
      }
      // The transport mode applies LIVE too — the register is the one home, this hook the one
      // application point (shells and builtins just set-param).
      // the kept Nearby conversations' window applies LIVE (a shortened one drops at once)
      // the person's own acts: their window applies LIVE too (a shortened one drops at once)
      if (opId === 'set-param' && paramsResult?.ok !== false && args?.key === OWN_KEEP_WEEKS_KEY) {
        try { opts.deviceLog?.setRetention?.({ own: ownRetentionMs(args.value) }); } catch { /* the register still holds the value */ }
      }
      if (opId === 'set-param' && paramsResult?.ok !== false && args?.key === KEEP_DAYS_KEY) {
        try { opts.deviceLog?.setRetention?.({ room: roomRetentionMs(args.value) }); } catch { /* the register still holds the value */ }
      }
      if (opId === 'set-param' && paramsResult?.ok !== false && args?.key === 'transport.mode'
          && TRANSPORT_MODES.includes(args?.value)) {
        try { sa.setTransportMode?.(args.value); } catch { /* the register still holds the value */ }
      }
      return paramsResult;
    }
    if (appOrigin === 'household') {
      const circleId = resolveCircleId(args);
      // The DISSOLVED cores route through the uniform invoke to the wireSkill-wrapped pure cores on the
      // dedicated household agent (S1 InternalTransport fast-path + the callSkill security gate). circleId
      // is injected into the DataPart args so the wired `storeFor` resolves the per-circle CircleItemStore.
      if (HOUSEHOLD_WIRED_OPS.has(opId)) {
        // Wire this circle's CircleItemStore ↔ its peer mirror (publish + inbound), once per circle.
        await ensureCircleSync(circleId);
        const parts = await chatAgent.invoke(hostAgent.address, opId, [DataPart({ ...(args ?? {}), circleId })]);
        const data  = Array.isArray(parts) ? parts[0]?.data : null;
        return adaptWiredHouseholdReply(opId, data, args, tr);
      }
      // /brief contributor — derived from the wired store (the dissolved app has no briefSummary core).
      if (opId === 'household_briefSummary') return householdBriefSummary(circleId, tr);
      // Everything else on the 'household' app-origin (calendar_* passthrough, getChoreSnapshot,
      // resolveContact, help, registerName) is a hostAgent skill — route it there unchanged.
      const parts = [DataPart(args ?? {})];
      const result = await chatAgent.invoke(hostAgent.address, opId, parts);
      const first = Array.isArray(result) ? result[0] : null;
      return first?.data ?? null;
    }
    if (appOrigin === 'tasks') {
      // Derived ops (not in the real circle agent): build the reply
      // from listMine + a small shape adapter.
      if (opId === 'briefSummary' || opId === 'tasks_briefSummary') {
        const list = await callSkill('tasks', 'listMine', args?.actor ? { actor: args.actor } : {});
        const items = (list?.items ?? []).filter((t) => t.state === 'open');
        if (items.length === 0) return { ok: true };   // empty → /brief skips
        return {
          items:   items.map((t) => ({ id: t.id, label: t.text ?? t.title })),
          message: tr('circle.tasks.brief', { count: items.length }),
        };
      }
      if (opId === 'searchTasks') {
        const q = String(args?.query ?? '').toLowerCase();
        if (!q) return { items: [] };
        const list = await callSkill('tasks', 'listMine', args?.actor ? { actor: args.actor } : {});
        const hits = (list?.items ?? []).filter((t) =>
          String(t.text ?? t.title ?? '').toLowerCase().includes(q),
        );
        return {
          items: hits.map((t) => ({ id: t.id, label: t.text ?? t.title, type: 'task' })),
        };
      }
      // A household bot (`opts.tasksInCircle`): the chores are the task noun's verbs over the circle's ONE store, beside
      // the lists and the calendar — not the separate tasks agent, its op aliases and arg shims. The bot's key is the
      // authority (the door's role gate ran first); the person a call is for is who the chore records.
      if (opts.tasksInCircle && TASKS_IN_CIRCLE_OPS.includes(opId)) {
        const ops = (circleTasks ??= makeTasksOps({
          storeFor: (circleId) => householdService.stores.getStore(circleId),
          activeCircle: () => resolveCircleId({}),
          hostActor: chatId.pubKey,
          rolePolicy: buildStandardRolePolicy({ [chatId.pubKey]: 'admin' }),
        }));
        await ensureCircleSync(resolveCircleId(args ?? {}));
        const data = await ops[opId](args ?? {});
        return adaptTasksReply(opId, data, { actor: args?.actor ?? null, named: namedTask, givenTo, args: args ?? {}, tr });
      }
      const realOpId = TASKS_OP_ALIAS[opId] ?? opId;
      // Per-op arg normalisation between the chat-shell vocabulary
      // and tasks-v0's real skill arg names.  NB the rejectTask
      // `reason→note` rewrite + the submitTask note-default were REMOVED
      // in the Part G dissolve (2026-06-17): the manifest now declares
      // the real `note` param directly, so no shell-side vocab bridge.
      let realArgs = args ?? {};
      if (realOpId === 'provisionMyCircle' && !realArgs.circleId && realArgs.name) {
        // /circle-new sends a human name; real skill demands a slug.
        realArgs = { ...realArgs, circleId: _slugifyCircleId(realArgs.name) };
      }
      // Pass through any reject note so the adapter can append it
      // to the chat-shell reply message.
      const noteHint = (realOpId === 'rejectTask') ? realArgs.note : undefined;
      if (realOpId === 'issueInvite') {
        // Chat-shell flag `ttl-hours` → real arg `ttlMs`.  Default 24h
        // when omitted.
        const hours = Number.isFinite(Number(realArgs['ttl-hours']))
          ? Number(realArgs['ttl-hours']) : 24;
        realArgs = { ...realArgs, ttlMs: hours * 60 * 60 * 1000 };
      }
      // (B3) — circle admin skills require circleId; auto-inject
      // from the configured circle so the user doesn't have to type it.
      const CIRCLE_AUTO_INJECT = new Set([
        'getCircleConfig', 'pauseCircle', 'unpauseCircle',
        'archiveCircle',   'unarchiveCircle', 'issueInvite',
        'listAwaitingApproval', 'getMyCircles',
        'suggestSchedule', 'acceptSchedule',
        'getMyAvailability', 'setMyAvailability', 'setAvailabilityOptIn',
        'getCircleAvailability', 'listCircleMembers',
      ]);
      // 2026-05-24 — listCircleMembers is a derived op (no real skill);
      // dispatch to getCircleConfig + the adapter unpacks members[].
      if (realOpId === 'listCircleMembers') {
        realArgs = { ...realArgs, _derivedFromGetCircleConfig: true };
        // Swap to the real skill name; adapter inspects opId (not
        // realOpId) so it still hits the listCircleMembers branch.
        const parts = [DataPart({ circleId: realArgs.circleId })];
        const result = await chatAgent.invoke(tasksCircle.address, 'getCircleConfig', parts);
        const first = Array.isArray(result) ? result[0] : null;
        return adaptTasksReply('listCircleMembers', first?.data ?? null);
      }
      if (CIRCLE_AUTO_INJECT.has(realOpId) && !realArgs.circleId) {
        const circleId = opts.tasksCircleConfig?.circleId ?? tasksDefaultCircleId;
        realArgs = { ...realArgs, circleId };
      }
      if (realOpId === 'archiveCircle' && realArgs.confirm !== true) {
        // two-step confirm.
        return { ok: false, error: tr('circle.tasks.state.archive_confirm') };
      }
      if (realOpId === 'suggestSchedule' && realArgs['lookahead-days']) {
        realArgs = {
          ...realArgs,
          lookaheadDays: Number(realArgs['lookahead-days']),
        };
      }
      if (realOpId === 'acceptSchedule' && realArgs.slotKey) {
        // decode "taskId|slotStart|slotEnd" packed into row id.
        const parts = String(realArgs.slotKey).split('|');
        if (parts.length === 3) {
          realArgs = {
            ...realArgs,
            taskId:    parts[0],
            slotStart: Number(parts[1]),
            slotEnd:   Number(parts[2]),
          };
        }
      }
      if (realOpId === 'setMyAvailability' && realArgs.cellKey) {
        // decode "week|day|half|state" packed into the cell id.
        // day: 0-6 (Mon-Sun); half: 'AM'|'PM'; state cycles
        // unknown → open → tight → unavailable → unknown.
        const parts = String(realArgs.cellKey).split('|');
        if (parts.length === 4) {
          realArgs = {
            ...realArgs,
            week:  parts[0],
            day:   Number(parts[1]),
            half:  parts[2],
            state: parts[3],
          };
        }
      }
      if (realOpId === 'setAvailabilityOptIn' && typeof realArgs.on === 'string') {
        // Chat-shell enum 'on'/'off' → real arg {optedIn: boolean}.
        realArgs = {
          ...realArgs,
          optedIn: realArgs.on.toLowerCase() === 'on',
        };
      }
      if (realOpId === 'redeemInvite' && typeof realArgs.invite === 'string') {
        // User pastes either a QR URL (`onderling-invite://<base64url>`) or
        // raw JSON.  Decode the URL form back to the invite object that
        // the real skill expects.  Pass JSON through unchanged.
        let inv = realArgs.invite.trim();
        const PREFIX = 'onderling-invite://';
        if (inv.startsWith(PREFIX)) {
          try {
            const b64 = inv.slice(PREFIX.length);
            const padded = b64.replace(/-/g, '+').replace(/_/g, '/')
                              + '=='.slice(0, (4 - b64.length % 4) % 4);
            const json = typeof globalThis.atob === 'function'
              ? globalThis.atob(padded) : padded;
            realArgs = { ...realArgs, invite: parseUntrustedJson(json) };
          } catch (err) {
            return { ok: false, error: tr('circle.tasks.invite.bad_url', { error: err.message ?? String(err) }) };
          }
        } else if (inv.startsWith('{')) {
          try {
            realArgs = { ...realArgs, invite: parseUntrustedJson(inv) };
          } catch (err) {
            return { ok: false, error: tr('circle.tasks.invite.bad_json', { error: err.message ?? String(err) }) };
          }
        }
      }
      // F1 multi-circle (5.3) — when the dispatch carries a circle scope
      // (circleId injected by scopeReadyDispatch, or an explicit circle),
      // make sure that circle's circle exists before routing.  Unscoped
      // calls leave circleId unset → resolver falls back to the primary
      // circle (legacy single-circle behaviour).  ensureCircle is idempotent.
      if (typeof realArgs.circleId === 'string' && realArgs.circleId) {
        // ORDER IS LOAD-BEARING: sync FIRST, then the tasks circle.
        //
        // `ensureCircleSync` provisions this circle's pod-cache MEDIUM, and the store is bound to
        // its data source AT BUILD TIME (`dataSourceFor`). `ensureCircle` builds that store through
        // the injected `circleStoreFor`. Run the other way round — as this did — and a pod-backed
        // circle whose first touch is a task op gets a store on the LOCAL backing, permanently: the
        // medium is then provisioned and used for nothing, so writes never reach the pod and the
        // peer mirror is skipped as "pod-carried". Content goes nowhere (F-007).
        //
        // One-store-per-circle (G-C1): this circle's tasks live in the SAME CircleItemStore as its
        // other items, so the household store<->mirror sync is the single fan-out path — no separate
        // tasks mirror. Both calls are idempotent per circle.
        await ensureCircleSync(realArgs.circleId);
        await tasksCircle.ensureCircle(realArgs.circleId);
      }
      const parts = [DataPart(realArgs)];
      const result = await chatAgent.invoke(tasksCircle.address, realOpId, parts);
      const first = Array.isArray(result) ? result[0] : null;
      const data  = first?.data ?? null;
      if (data && noteHint) data.noteHint = noteHint;
      const adapted = adaptTasksReply(opId, data, { actor: realArgs?.actor ?? args?.actor ?? null, named: namedTask, givenTo, args: realArgs ?? args ?? {} });
      // On a household bot "wat moet ik nog doen" is MINE: the open chores this person claimed (the chat-shell reading of
      // `listMine` — everything open — stays for the painting shells, which show every chore on their own screen).
      const mineOf = opts.tasksCircleId && opId === 'listMine' ? (args?.actor ?? null) : null;
      if (mineOf && Array.isArray(adapted?.items)) {
        const holds = (it) => [...(Array.isArray(it?.assignees) ? it.assignees : []), it?.assignee].filter(Boolean).includes(mineOf);
        return { ...adapted, items: adapted.items.filter(holds) };
      }
      return adapted;
    }
    if (appOrigin === 'pinboard') {
      // Derived: briefSummary builds a summary from listOpen since
      // pinboard doesn't expose its own briefSummary skill.
      if (opId === 'briefSummary' || opId === 'pinboard_briefSummary') {
        const list = await callSkill('pinboard', 'listFeed', {});
        const items = list?.items ?? [];
        if (items.length === 0) return { ok: true };   // empty → /brief skips
        return {
          items:   items.slice(0, 3).map((p) => ({ id: p.id, label: p.text ?? p.label })),
          message: tr('circle.noticeboard.brief', { count: items.length }),
        };
      }
      // Derived: searchPosts (no dedicated skill in pinboard today).
      if (opId === 'searchPosts') {
        const q = String(args?.query ?? '').toLowerCase();
        if (!q) return { items: [] };
        const list = await callSkill('pinboard', 'listFeed', {});
        const hits = (list?.items ?? []).filter((p) =>
          String(p.text ?? p.label ?? '').toLowerCase().includes(q),
        );
        return {
          items: hits.map((p) => ({ id: p.id, label: p.text ?? p.label, type: 'post' })),
        };
      }
      const realOpId = PINBOARD_OP_ALIAS[opId] ?? opId;
      // Arg normalisation between chat-shell vocabulary + real pinboard.
      let realArgs = args ?? {};
      // Part G dissolve (2026-06-17) — the markReturned itemId→requestId
      // bridge was REMOVED: the merged manifest declares the real param
      // `requestId` directly (the `/lend-return` gate binds `arg:
      // 'requestId'`), so the chat-shell already sends `requestId` —
      // no shell-side rename needed.
      if (realOpId === 'setHolidayMode') {
        // Chat-shell sends {on: 'on'|'off'} (enum from /holiday-mode
        // <on|off>); real skill takes {on: boolean}.
        if (typeof realArgs.on === 'string') {
          realArgs = { ...realArgs, on: realArgs.on.toLowerCase() === 'on' };
        }
      }
      // Chat-shell trust enums use English ('known' / 'trusted');
      // pinboard's underlying skill persists Dutch ('bekend' / 'vertrouwd').
      // Translate at the boundary so the chat surface stays EN-first.
      const TRUST_EN_TO_NL = { known: 'bekend', trusted: 'vertrouwd' };
      if (realOpId === 'listContacts') {
        // Chat-shell flag `min-trust` → real arg `minTrust`.
        if (realArgs['min-trust'] && !realArgs.minTrust) {
          realArgs = {
            ...realArgs,
            minTrust: TRUST_EN_TO_NL[realArgs['min-trust']] ?? realArgs['min-trust'],
          };
        }
      }
      if (realOpId === 'setContactTrust') {
        if (realArgs.level === 'none') {
          // Chat-shell uses 'none' to clear; real skill takes null.
          realArgs = { ...realArgs, level: null };
        } else if (TRUST_EN_TO_NL[realArgs.level]) {
          realArgs = { ...realArgs, level: TRUST_EN_TO_NL[realArgs.level] };
        }
      }
      if (realOpId === 'getContactShareQr' && realArgs.trust) {
        // Chat-shell flag `trust` → real arg `trustOffer` + EN→NL.
        realArgs = {
          ...realArgs,
          trustOffer: TRUST_EN_TO_NL[realArgs.trust] ?? realArgs.trust,
        };
      }
      if (realOpId === 'getContactShareQr') {
        // 2026-05-27 — inject the chat-shell's current NKN peer
        // address into the card so the scanner can DM straight back
        // (no pod lookup needed).  The pinboard substrate has no NKN
        // identity of its own; only the chat-layer secure-agent does.
        // …gated by the user's publication lock: a contact card is the single most travelled copy of
        // this address, so "never share my global address" has to hold here first. Off ⇒ the card simply
        // carries no peerAddr and the scanner reaches them by the other rungs.
        // WHICHEVER address this device can actually be reached at — the RELAY's first (2026-09-18). It
        // was the mesh address first, "because it survives a change of relay"; but the card carries the
        // relay(s) below, so a change of relay is covered by that field, and the alpha's one default
        // transport is the relay: a card naming the mesh sent a tester's first message down the one road
        // that had been unreachable from the sharer's own browser all morning (`peerAddr=d9b44acc…` on
        // Frits' card, the day NKN's public network would not connect). The mesh address goes on the card
        // only when it is the only address this device has — and until 2026-09-09 a relay-only device
        // (every headless one, a browser with the mesh off) put NO address on the card at all, naming a
        // person the scanner had no way to write to. The publication lock below still governs both:
        // "never share my global address" is a decision about the address, not about the transport.
        // The LIVE register value (device scope) — a flip in my-data binds here immediately.
        // opts stays as a test override; no shell passes it.
        const shareLock = opts.shareNknAddress ?? (() => paramsService.register.valueOf(SHARE_NKN_ADDRESS_PARAM_KEY) !== false);
        const myPeerAddr = shareableAddress(sa?.relay?.address ?? sa?.peer?.address ?? null, shareLock);
        // A PERSONA's card: its own chat address (its socket's), its own person key and chain, the relays IT is on — and the
        // card is asked AS it (`pinboardActAs`), so nothing of the default rides along.
        const cardPersona = typeof realArgs.persona === 'string' && realArgs.persona !== 'default' ? personas.get(realArgs.persona) : null;
        if (realArgs.persona && realArgs.persona !== 'default' && !cardPersona?.chatId) return { error: 'no-such-persona' };
        if (cardPersona) {
          const pk = cardPersona.personKey;
          realArgs = {
            ...realArgs,
            ...(myPeerAddr ? { peerAddr: cardPersona.chatId.pubKey } : {}),
            ...(pk ? { personKey: { version: pk.version, pubKey: personKeyPubKeyB64(pk.seed), ...(pk.linkKeyPub ? { linkKeyPub: pk.linkKeyPub } : {}) }, personKeyLinks: Array.isArray(pk.links) ? pk.links : [] } : {}),
          };
        } else {
          if (myPeerAddr) realArgs = { ...realArgs, peerAddr: myPeerAddr };
          // My current person key and its chain ride the card — the Hi between persons (2026-09-16).
          if (persona.personKey) realArgs = { ...realArgs, personKey: personKeyForContacts(), personKeyLinks: Array.isArray(persona.personKey.links) ? persona.personKey.links : [] };
        }
        // WHERE I CAN BE FOUND (Frits, 2026-09-11): the primary relay by default; every extra relay this
        // device is on only when the person named it (`extraRelays`, off by default — relay diversity is
        // an unlinkability strategy, and a card listing every relay hands its holder a linkage across
        // them). Never mDNS. An extra relay this device is NOT on is not put on the card: a card must
        // not name a place the person cannot be reached. Under the same publication lock as the address.
        if (myPeerAddr) {
          const on = (() => { try { return sa.relays.list(cardPersona ? { identity: cardPersona.chatId.pubKey } : undefined).map((r) => r.url).filter(Boolean); } catch { return []; } })();
          const primary = cardPersona ? (on[0] ?? null) : (sa.relay?.url ?? on[0] ?? null);
          const wanted = String(realArgs.extraRelays ?? realArgs['extra-relays'] ?? '').split(',').map((u) => u.trim()).filter(Boolean);
          const relays = [];
          if (primary) relays.push(primary);
          for (const u of wanted) if (on.includes(u) && !relays.includes(u)) relays.push(u);
          if (relays.length) realArgs = { ...realArgs, relays };
        }
        // THE PERSONA'S OWN NKN ADDRESS (personaNkn.js), from its secret root under the NKN label, never from a public key,
        // with the card key's proof of it and the NKN key's proof of the card key: a reader takes it only when both verify. Under the same publication lock,
        // and whether or not this device is on a relay: it is an address of its own.
        {
          const rt = cardPersona ?? persona;
          const cardKey = cardPersona ? cardPersona.chatId : chatId;
          const nknSeed = personaNknSeed(rt);
          if (nknSeed && cardKey && typeof cardKey.sign === 'function') {
            try {
              const nknAddr = shareableAddress(nknAddressOfSeed(nknSeed), shareLock);
              if (nknAddr) realArgs = { ...realArgs, nknAddr, nknProof: signNknCardProof(cardKey, nknAddr), nknKeyProof: signNknKeyProof(nknSeed, cardKey.pubKey) };
            } catch { /* a card without its NKN address: the other routes stand */ }
          }
        }
        // a FUNCTION profile (a household bot) says so on its card — for display and the add-flow's words only; what a
        // person's app signs to is decided by their own admission, never by this claim
        if (!cardPersona) { try { if ((await myProfileKind()) === 'function') realArgs = { ...realArgs, bot: true }; } catch { /* a person's card */ } }
        // THE ROUTES THE PERSON TICKED when sharing (cardRoutes.js): the ones left off go; at least one of the card's stays
        {
          const kept = keepCardRoutes(realArgs, realArgs.routes);
          if (kept.error) return { error: kept.error };
          realArgs = kept.args;
          delete realArgs.routes;
        }
        if (typeof console !== 'undefined') {
          console.log('[realAgent] getContactShareQr inject peerAddr=' + (myPeerAddr ? myPeerAddr.slice(0,16)+'…' : 'NONE'));
        }
      }
      // F1 5.3d — per-circle posts.  Pinboard's browser bundle in
      // basis runs single-group (`cc-default-circle`); the
      // substrate's `postRequest` falls back to that bundle groupId
      // when `args.targets` is empty, so a per-call `groupId` (from
      // `scopeReadyDispatch`) would otherwise be silently dropped.
      // Pre-build `targets` here so the post lands tagged with the
      // ACTIVE circle's id, and `listOpen` / `keepForCircle` (via
      // `getBulletin` alias) can separate circle A from circle B
      // without a substrate multi-group rewrite.
      if (realOpId === 'postRequest'
          && typeof realArgs.groupId === 'string'
          && realArgs.groupId
          && !Array.isArray(realArgs.targets)) {
        realArgs = {
          ...realArgs,
          targets: [{ kind: 'group', groupId: realArgs.groupId }],
        };
      }
      // circle/group skills. Several require groupId; the
      // chat-shell knows which circle this agent is in (single-circle
      // mode), so auto-inject when missing.
      const REQUIRES_GROUP_ID = new Set([
        'getGroupRules', 'leaveGroup',
        'editGroupRules', 'removeMember',
      ]);
      if (REQUIRES_GROUP_ID.has(realOpId) && !realArgs.groupId) {
        realArgs = {
          ...realArgs,
          groupId: opts.pinboardGroup ?? 'cc-default-circle',
        };
      }
      // Identity 5B/C — present THIS device's per-circle ADDRESS
      // (deriveCircleAddress) on the direct redeem/create path so the substrate
      // records it into the roster (the roster-recording wire). ONE seam for
      // BOTH platforms (invariant #1): the join/create wizards dispatch through
      // here, so neither web nor mobile threads it. Derived from the resolved
      // groupId off the default profile seed; additive — an explicit caller value
      // wins, an op without a groupId is untouched. NOT verifyMembershipCodeForPeer:
      // there the JOINER's address is forwarded by the peer bridge, not the admin's.
      const PRESENTS_CIRCLE_ADDRESS = new Set(['redeemMembershipCode', 'createGroupV2']);
      if (PRESENTS_CIRCLE_ADDRESS.has(realOpId)
          && typeof realArgs.groupId === 'string' && realArgs.groupId
          && !realArgs.circleAddress) {
        try {
          realArgs = { ...realArgs, circleAddress: circleAddressFor(realArgs.groupId) };
        } catch { /* address derivation is additive — never block the redeem/create */ }
      }
      // A founder proves their address in the creation statement, as a joiner proves theirs on the trail.
      if (realOpId === 'createGroupV2' && typeof realArgs.circleAddress === 'string' && realArgs.circleAddress && !realArgs.circleAddressProof) {
        try {
          const proof = signCircleLinkFromSeed(circleSeedFor(realArgs.groupId), realArgs.groupId, realArgs.groupId, realArgs.circleAddress, circleSelfRef(realArgs.groupId));
          if (proof) realArgs = { ...realArgs, circleAddressProof: proof };
        } catch { /* unproven: the founder's row shows no address, as before the statement carried it */ }
      }
      // …and says their handle there, as a joiner does with the handle they join under: the founder never joins,
      // so without it the founder is nameless on every other member's roster.
      if (realOpId === 'createGroupV2' && !realArgs.peerDisplay) {
        try {
          const h = (await rawPinboard('whoAmI', {}))?.handle;
          if (typeof h === 'string' && h.trim()) realArgs = { ...realArgs, peerDisplay: h.trim() };
        } catch { /* a nameless founder, as before */ }
      }
      // A FUNCTION PROFILE that FOUNDS says so in its own signed creation statement: the founder is the circle's
      // root authority, so the claim grants nothing it could not take. A person's create carries nothing.
      if (realOpId === 'createGroupV2' && realArgs.profileKind == null) {
        try { if ((await myProfileKind()) === 'function') realArgs = { ...realArgs, profileKind: 'function' }; } catch { /* a person's circle */ }
      }
      if (realOpId === 'leaveGroup' && realArgs.confirm !== true) {
        // style two-step confirm. Short-circuit before invoke.
        return { ok: false, error: tr('circle.groups.leave_confirm') };
      }
      // Synthesize a `/groups` op locally — there's no listMyGroups
      // skill in single-circle mode; we render what we know.  After
      // invoke for member count.
      if (realOpId === 'getCurrentGroup') {
        const membersResult = await chatAgent.invoke(
          pinboardAgent.address, 'listGroupMembers',
          [DataPart({ groupId: opts.pinboardGroup ?? 'cc-default-circle' })],
        );
        const members = membersResult?.[0]?.data?.members ?? [];
        return {
          title:       tr('circle.groups.current_title'),
          groupId:     opts.pinboardGroup ?? 'cc-default-circle',
          memberCount: members.length,
          mode:        tr('circle.groups.single_mode'),
          note:        tr('circle.groups.current_note'),
        };
      }
      let rawReply = null;   // the pinboard reply before shaping — the own-devices fan below reads the contact row
      const runPinboard = async () => {
        const parts = [DataPart(realArgs)];
        const result = await chatAgent.invoke(pinboardAgent.address, realOpId, parts, pinboardActAs(realArgs));
        const first  = Array.isArray(result) ? result[0] : null;
        let reply    = first?.data ?? null;
        // THE DEVICE'S CIRCLES are every self's: pinboard answers `listMyCircles` for its caller, so the person's list (the
        // launcher, the circle switcher, every shell) is the default's answer merged with each persona's — a circle
        // founded or joined as a persona stays in the person's list. (Internal reads that must stay the default's —
        // what the default's names are told to — ask pinboard directly, not through here.)
        if (realOpId === 'listMyCircles' && reply && Array.isArray(reply.circles)) reply = await withPersonaCircles(reply, parts);
        rawReply = reply;
        return adaptPinboardReply(opId, reply, realArgs, tr);
      };
      // The three roster reads share one answer per circle for a short window (every lane asks at boot,
      // the verifier per statement — see rosterReadCache.js); any other pinboard op may have changed a
      // roster and clears it.
      if (isRosterRead(realOpId)) return rosterReads.read(realOpId, realArgs, runPinboard);
      // A CONTENT FAN (an item, a chat line) is remembered against the addresses known now, before it goes — every shell's
      // send passes here (the web composer's fan-out, the box's bot, the lanes' emitters) — and told again, by the same op
      // as the circle, when a member it could not reach yet has an address (`tellLateRecipients` below)
      if (LATE_TOLD_FANS.has(realOpId) && typeof realArgs?.groupId === 'string' && realArgs?.event?.body?.hash) {
        await rememberFanRef.current?.(realArgs.groupId, realArgs.event, (cid, st, { only = null } = {}) => callSkill('pinboard', realOpId, { ...realArgs, groupId: cid, event: st, ts: Date.now(), ...(only ? { only } : {}) }),
          realOpId === 'broadcastCircleChatStatement' && typeof realArgs.msgId === 'string' ? { msgId: realArgs.msgId } : null);
      }
      const out = await runPinboard();
      // a chat line's fan that left members without an address — or a re-tell that reached them — is said on the log
      if (realOpId === 'broadcastCircleChatStatement' && typeof realArgs?.groupId === 'string' && typeof realArgs?.msgId === 'string') {
        try { chatFanEndedRef.current?.(realArgs.groupId, realArgs.msgId, out); } catch { /* the fan itself stands */ }
      }
      rosterReads.afterWrite(realOpId);
      // a write that may have grown a roster (an address announced, a seed recorded): a statement this device fanned
      // before that member's address was known is told to them now (only circles with one remembered — cheap otherwise)
      if (!isRosterRead(realOpId) && typeof realArgs?.groupId === 'string') tellLateRecipientsRef.current?.(realArgs.groupId);
      // A contact added, hidden or re-filed HERE reaches the person's other devices as its own-store row on the self's
      // own-devices lane (lib/ContactBook.js): no carry of its own here.
      // WHAT I SAY ABOUT MYSELF goes to every roster I am on (2026-09-21): a handle or display name set under Mij
      // is a `member-props` statement on the membership lane of every circle — pair circles included, which is how
      // a contact learns it — one per circle, only where the row differs (the diff gate), a failing circle retried
      // on the next save. The one road; the admin-mediated persona-props wire and the card-on-a-message update
      // road are retired by it. Best-effort and after success; the local row is already written.
      if ((realOpId === 'setMyHandle' || realOpId === 'setMyDisplayName') && !rawReply?.error) {
        tellMyRostersWhatISay()
          .then((r) => console.info(`[member-props] ${r?.error ? r.error : `told ${r.emitted.length} circle(s)${r.unchanged.length ? `, ${r.unchanged.length} unchanged` : ''}${r.failed.length ? `, FAILED in ${r.failed.map((c) => String(c).slice(0, 12)).join(' ')}` : ''}`}`))
          .catch((err) => console.warn(`[member-props] not every roster was told: ${err?.message ?? err}`));
      }
      // LEAVING a circle takes it off the profile (a restore must not re-open it) and tells the person's other devices
      // (2026-09-22): each still in it leaves too. A leave that FOLLOWS a sibling's tells nobody — the sibling did.
      if (realOpId === 'leaveGroup' && !out?.error && typeof realArgs.groupId === 'string' && realArgs.groupId) {
        const circleId = realArgs.groupId;
        // off the record of the self that was in it — a persona's circle off the persona's, or a restore re-opens it
        try { await callSkill('agents', 'removeProfileCircleMembership', { id: profileIdOf(circleId), circleId }); }
        catch (err) { if (typeof console !== 'undefined') console.warn(`[restore-data] the left circle ${String(circleId).slice(0, 12)}… is still on the restore list: ${err?.message ?? err}`); }
        if (realArgs.followed !== true) circleFollowSync?.fanLeft(circleId).catch(() => { /* the sibling asks on connect */ });
      }
      // MAKING a circle puts you in it, so it belongs in the list a restore reads back.
      //
      // Joining wrote this record (the join wizard, after the redeem) and creating never did, so the
      // person who STARTED a circle was the one person who could not get it back: their recovery file
      // carried nothing, their pod registry carried nothing, and a restored device re-opened nothing —
      // measured 2026-09-10, creator 0 circles, joiner 1, from the same paired circle. That is the
      // first thing anyone does with this product, and the site promises the opposite in the present
      // tense.
      //
      // Written HERE rather than in the create wizard because this is the one seam every creation
      // passes — both shells, the quick-create, and the help circle — and the address the record needs
      // was derived a few lines above for exactly this op. Best-effort and AFTER success: a failure
      // costs the restore list, never the circle that was just made.
      if (realOpId === 'createGroupV2' && !out?.error) {
        const circleId = out?.groupId ?? realArgs.groupId;
        const address = realArgs.circleAddress ?? null;
        // THE MADE CIRCLE'S CONNECTION POINT: the host records the circle on the relay it rides, as a join records its
        // own (`recordMadeCirclePoints` over the host's points store). Here for the same reason as the record below:
        // every creation passes this seam. Not awaited (a phone's store is asynchronous); a failure costs the scope of
        // the founder's sends, never the circle.
        if (circleId && typeof opts.onCircleMade === 'function') {
          Promise.resolve().then(() => opts.onCircleMade({ circleId }))
            .catch((err) => { if (typeof console !== 'undefined') console.warn(`[points] the made circle ${String(circleId).slice(0, 12)}… is on no connection point yet: ${err?.message ?? err}`); });
        }
        if (circleId && address) {
          // No handle: a founder has none yet (they never redeemed an invite), and restore does not
          // need one — the circle id and this device's address are what re-open a circle. A handle
          // the person chooses later merges into the same record through the ordinary setter.
          //
          // NOT awaited: the create answers first. Inside the create's wait, an agents store that did not
          // answer held "Creating circle…" for minutes over a circle that already existed (walk, 2026-10-09).
          // A write that fails here is not lost — `healRestoreList` puts the circle on the list at the next boot.
          Promise.resolve().then(() => callSkill('agents', 'setProfileCircleMembership', { id: profileIdOf(circleId), circleId, address }))
            .catch((err) => {
              if (typeof console !== 'undefined') console.warn(`[restore-data] the created circle ${String(circleId).slice(0, 12)}… is not in the restore list yet (the next boot retries): ${err?.message ?? err}`);
            });
        }
      }
      return out;
    }
    if (appOrigin === 'folio') {
      // Folio's web-only skills already return chat-shell-shaped
      // replies (no adapter layer needed today).  The one alias is
      // briefSummary → folio_briefSummary so the chat-shell's generic
      // /brief op reaches folio's named briefSummary skill.
      const realOpId = (opId === 'briefSummary') ? 'folio_briefSummary' : opId;
      const parts = [DataPart(args ?? {})];
      const result = await chatAgent.invoke(hostAgent.address, realOpId, parts);
      const first  = Array.isArray(result) ? result[0] : null;
      return first?.data ?? null;
    }
    // A household bot (`opts.calendarInCircle`): the calendar's verbs over the circle's ONE store — events are the
    // Agenda's children — not the per-agent in-memory CalendarStore below, which a person's node keeps.
    // A household bot's appointment is cancelled by the one who added it, or the admin — unless the admin keeps that
    // to themselves (`assistant.cancelPolicy`). The op's rule and the door's setting refuse in the one shape.
    if (appOrigin === 'calendar' && (opId === 'cancelEvent' || opId === 'updateEvent') && opts.calendarInCircle && typeof ctx?.caller === 'string' && ctx.caller
        && doorRoles.get(ctx.caller) !== 'admin'
        // under the `flat` roles preset, members and coordinators cancel anyone's appointment, as the admin does
        && !(rolesPresetFrom(paramsService.register.valueOf(ROLES_KEY)) === 'flat' && ['member', 'coordinator'].includes(doorRoles.get(ctx.caller)))) {
      // (in a circle the standard rule only: the one who added it, or the circle's admin — no household setting)
      if (!doorCircleOf(ctx) && cancelPolicyFrom(paramsService.register.valueOf(CANCEL_KEY)) === 'admin') {
        return { ok: false, error: tr('circle.calendar.cancel_admin_only'), refusal: refuse('door-settings', 'setting:cancel') };
      }
      const snap = await callSkill('calendar', 'getEventSnapshot', { id: args?.id, ...(args?.circleId ? { circleId: args.circleId } : {}) });
      if (snap?.ok && snap.event && snap.event.createdBy !== actorOf(ctx)) {
        return { ok: false, error: tr('circle.calendar.not_yours', { title: snap.event.title ?? '' }), refusal: refuse('op-rule', 'not-yours') };
      }
    }
    /** The calendar over a circle's store (the pair circle's here), made once. */
    const circleCalendarOps = () => perLang(circleCalendarByLang, ctx?.lang, (tLang) => makeCircleCalendarOps({
      storeFor: (circleId) => householdService.stores.getStore(circleId),
      activeCircle: () => resolveCircleId({}),
      t: tLang,
      // the row's maker, per circle (rowAuthor.js): a PAIR circle is written as its self only (the lens the contact
      // knows, as `writeSharedCopy` writes the copy; a name the call passes must BE that self); an ORDINARY circle as the
      // actor the call names (a door person), else the circle's self. Never the local 'me' in a circle's store: a
      // receiver reads that as nobody. No self here → null → `no-self`, never the general key.
      localActor: rowAuthor,
      // AN ANSWER is signed by the answering self's circle identity, and in an ordinary circle it is from that self's
      // roster id (never the 'me' placeholder no roster names) — or from the door person the call names (a function
      // profile's `telegram:…`). Which answers stand is the roster's rule (rsvpItems.js `rosterAnswerRule`): this
      // node's own circle identity vouches for door people only when this node is composed as a household's bot.
      answererFor: (circleId, named) => {
        if (isPairCircleId(circleId)) { const self = circleSelf(circleId)?.webid ?? null; return self && (!named || named === self) ? self : null; }
        return named ?? circleSelf(circleId)?.webid ?? null;
      },
      signerFor: (circleId) => circleIdentityFor(circleId),
      encode: b64encode,
      answerRuleFor: async (circleId) => {
        const rows = ((await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }).catch(() => null))?.members) ?? [];
        // the node composed as a household's bot (its calendar in the circle — the function profile that hosts door
        // people) vouches for its door people's answers with its own circle identity; a person's node vouches for no one
        const hostsDoors = opts.calendarInCircle === true;
        const mine = (await circleIdentityFor(circleId).catch(() => null))?.pubKey ?? null;
        const self = circleSelf(circleId)?.webid ?? null;
        return rosterAnswerRule({ rows, verify: AgentIdentity.verify, vouchers: hostsDoors && mine ? [mine] : [], own: mine && self ? { address: mine, selves: [self] } : null });
      },
    }));
    /** Write (or update) the copy of an own appointment in one pair circle, as `self` there. */
    const writeSharedCopy = async (ev, pairCircleId) => {
      const copyId = sharedCopyIdFor(ev.id, pairCircleId);
      const self = circleSelf(pairCircleId)?.webid ?? chatId?.pubKey;
      await ensureCircleSync(pairCircleId);
      const store = householdService.stores.getStore(pairCircleId);
      const existing = await store.get(copyId).catch(() => null);
      // the pair circle's own switches, asked here as its members' devices will ask them (the door asked only the op's)
      const refusal = await mayWriteInto(pairCircleId, { type: 'calendar-event', act: existing ? 'change' : 'add' });
      if (refusal) return { ok: false, code: refusal.code, error: tr(gateRefusalKey(refusal.code)), refusal };
      const fields = sharedFieldsOf(ev);
      if (existing) {
        await store.put({ ...existing, ...fields, ...(fields.state ? {} : { state: existing.state === 'cancelled' ? 'scheduled' : existing.state }) }, { by: self });
      } else if (fields.state !== 'cancelled') {
        const r = await circleCalendarOps().addEvent({ circleId: pairCircleId, id: copyId, title: fields.title, when: fields.startsAt, ...(fields.endsAt ? { until: fields.endsAt } : {}), actor: self });
        if (r?.ok === false) return r;
      }
      return { ok: true, copyId };
    };
    /** A contact's pair circle as the share uses it: the self they are filed under (their persona, never the general
     *  self by default) and the pair circle of the two — present only when that circle is one of mine. ONE answer for
     *  the share and the sheet's pick: the pair circle is a LOOKUP among the circles held (`findPairCircle`), never an
     *  id summed from the two. `{ selfWebid, pairCircleId }`, or `{ code }` for why not. */
    const contactPairCircle = async (row, mine) => {
      const persona = personaOfContact(row) ?? DEFAULT_PERSONA;
      const selfWebid = personas.get(persona)?.chatId?.pubKey ?? (persona === DEFAULT_PERSONA ? chatId?.pubKey : null);
      if (!selfWebid) return { code: 'no-self' };
      const pairCircleId = await findPairCircle({ callSkill, contactWebid: row.webid ?? row.pubKey, self: selfWebid, mine, row });
      return pairCircleId ? { selfWebid, pairCircleId } : { code: 'no-pair-circle' };
    };
    const myCircleIds = async () => ((await callSkill('pinboard', 'listMyCircles', {}).catch(() => null))?.circles ?? []).map((c) => (typeof c === 'string' ? c : c?.groupId));
    /** Whom an own appointment can be shared with: exactly the contacts `shareOwnEvent` accepts (the sheet's pick). */
    const shareTargets = async () => {
      const contacts = (await callSkill('pinboard', 'listContacts', {}).catch(() => null))?.contacts ?? [];
      const mine = await myCircleIds();
      const paired = await Promise.all(contacts.map(async (c) => (c?.webid && !c.hidden ? (await contactPairCircle(c, mine)).pairCircleId : null)));
      const items = contacts.filter((c, i) => paired[i])
        .map((c) => ({ id: c.webid, label: c.displayName ?? c.handle ?? c.webid }));
      return { ok: true, items };
    };
    const shareOwnEvent = async (a) => {
      await ownCalendarReady;
      const ev = await ownCalendarStore.get(String(a?.id ?? '')).catch(() => null);
      if (!ev || ev.type !== 'calendar-event') return { ok: false, code: 'not-found', error: tr('circle.calendar.no_event') };
      const contacts = (await callSkill('pinboard', 'listContacts', {}).catch(() => null))?.contacts ?? [];
      const row = contacts.find((c) => c?.webid === a?.with || c?.pubKey === a?.with);
      if (!row) return { ok: false, code: 'no-contact', error: tr('circle.calendar.share_no_contact') };
      // the self this contact knows and the pair circle of the two — the one answer the sheet's pick uses too
      const pc = await contactPairCircle(row, await myCircleIds());
      if (pc.code === 'no-self') return { ok: false, code: 'no-self', error: tr('circle.calendar.share_no_contact') };
      if (pc.code) return { ok: false, code: 'no-pair-circle', error: tr('circle.calendar.share_no_pair', { name: row.displayName ?? row.handle ?? '' }) };
      const { pairCircleId } = pc;
      const w = await writeSharedCopy(ev, pairCircleId);
      if (w?.ok === false) return w;
      await ownCalendarStore.put(withSharedMark(ev, pairCircleId, w.copyId), { by: 'me' });
      return { ok: true, itemId: ev.id, copyId: w.copyId, message: tr('circle.calendar.shared_with', { title: ev.title ?? '', name: row.displayName ?? row.handle ?? '' }) };
    };
    /** An own appointment that was shared and just changed: its copies follow (a cancel goes as a cancel). */
    const reshareOwnEvent = async (ref) => {
      if (!ref) return;
      // by its id only: words could name another appointment with the same title, and re-share the wrong one
      const ev = await ownCalendarStore.get(String(ref)).catch(() => null);
      for (const m of (Array.isArray(ev?.shared) ? ev.shared : [])) {
        if (typeof m?.pairCircleId === 'string') await writeSharedCopy(ev, m.pairCircleId);
      }
    };
    // A person's node (`opts.personalCalendar`, web and mobile): a call without a circle is their OWN appointment — an
    // item in their own-devices store, under an own Agenda, served by the same ops as a circle's.
    // A composition with neither option (a test, a tool) is a person's node with an in-memory own store.
    const personNode = opts.personalCalendar || !opts.calendarInCircle;
    // …and the own calendar is the person's on THIS device only: a door's call never reaches it (it would have read,
    // changed and cancelled the person's own appointments) — it falls to the circle's calendar below, as a door's note
    // falls to the circle's notes
    const calendarDoorCall = typeof ctx?.caller === 'string' && !!ctx.caller;
    // (the own scope named as the circle is the same own agenda — the person's "+" names it for every own entry alike)
    if (appOrigin === 'calendar' && personNode && (!args?.circleId || args.circleId === OWN_DEVICES_SCOPE) && !calendarDoorCall) {
      ownCalendarReady ??= (async () => {
        ownCalendarStore = await getOwnStore();
        const lists = makeCircleLists({ storeFor: () => ownCalendarStore, manifests: [calendarManifest] });
        const containers = await lists.listContainers(OWN_DEVICES_SCOPE);
        if (!containers.some((c) => c.defaultChild === 'calendar-event')) {
          await lists.createList(OWN_DEVICES_SCOPE, tr('circle.lists.template.schedule'), 'me', { defaultChild: 'calendar-event' });
        }
      })();
      await ownCalendarReady;
      // the own agenda AS the selves the call is for (`ownSelvesOf`): their appointments only, default-deny
      // (`ownStoreAsSelf`); the own Agenda itself is every self's container. Made per call: the set differs per call.
      const selves = ownSelvesOf(ctx);
      // …and the answers to them: an answer someone I invited sent me is kept here as the appointment's maker
      const agendaView = ownStoreAsSelf(ownCalendarStore, (row) => row?.defaultChild === 'calendar-event'
        || ((row?.type === 'calendar-event' || row?.type === RSVP_TYPE) && selves.has(selfOfOwnItem(row))));
      const ops = makeCircleCalendarOps({
        storeFor: () => agendaView,
        activeCircle: () => OWN_DEVICES_SCOPE,
        t: translatorFor(callLang(ctx?.lang) || null),
        localActor: 'me',
        // an answer I received counts here only when one of my selves kept it (rsvpItems.js `ownAgendaAnswerRule`)
        answerRuleFor: async () => ownAgendaAnswerRule((writer) => writer === 'me' || writer === chatId?.pubKey
          || [...personas.values()].some((rt) => rt?.chatId?.pubKey === writer)),
      });
      // SHARED WITH A CONTACT: a minimal copy in the pair circle of the self the contact is filed under, carried by its
      // lane; the link stays on this side (the source's `shared` mark), so a move or a cancel here re-shares it
      if (opId === 'shareEvent') return shareOwnEvent(args ?? {});
      if (opId === 'shareTargets') return shareTargets();
      const handler = ops[opId];
      if (!handler) return { ok: false, error: 'unknown-op', app: 'calendar', op: opId };
      // written AS the self the call is made as (the waist's `actAs`, checked above), as an own note is: it rides that
      // self's own lane and its row names that self as the maker; a call made as nobody in particular stays the general
      // 'me'. The MAKER comes only from the checked context: on the ops that write the appointment itself, an `actor` a
      // caller names in the args is dropped, or a local call could make an own appointment as any string the membrane
      // never checked. An answer or a cancel keeps it: there it names who answered (the peer an RSVP came from).
      const writesMaker = opId === 'addEvent' || opId === 'updateEvent';
      const { actor: _named, ...rest } = args ?? {};
      const asSelf = actorOf(ctx);
      const res = await handler(writesMaker ? (asSelf ? { ...rest, actor: asSelf } : rest) : (args ?? {}));
      if (res?.ok !== false && (opId === 'updateEvent' || opId === 'cancelEvent')) {
        // the appointment the op resolved (it may have been named by its words)
        try { await reshareOwnEvent(res?.itemId ?? args?.id); } catch (err) { console.warn('[calendar] re-share failed:', err?.message ?? err); }
      }
      // where it was saved, as every write's reply says it: on this device, no peer to wait for (the own store
      // reaches the person's other devices, never a circle's members) — the renderer's "saved locally"
      const writes = ['addEvent', 'updateEvent', 'cancelEvent', 'rsvpAccept', 'rsvpDecline', 'rsvpTentative'];
      return res?.ok && writes.includes(opId) && !res._sync ? { ...res, _sync: { style: 'decentralized', peers: [], pending: [], unreachable: [] } } : res;
    }
    // A person's node (`opts.personalCalendar`, web and mobile): a call naming a circle reads and writes that circle's
    // store; a call without one (and no own store handed in) stays on the person's own calendar below.
    if (appOrigin === 'calendar') {
      const ops = circleCalendarOps();
      const handler = ops[opId];
      if (!handler) return { ok: false, error: 'unknown-op', app: 'calendar', op: opId };
      // a write IN a circle rides its signed lane: wire the circle's publish valve first, as every op in a circle does
      // (an answer to a shared appointment stayed on the answering device until something else opened that circle)
      if (typeof args?.circleId === 'string' && args.circleId) await ensureCircleSync(args.circleId);
      return handler(args ?? {});
    }
    if (appOrigin === 'agents') {
      // The read-only "your agents" skills live on hostAgent (wireSkill-wrapped
      // pure cores over the user's own agent-registry — see the registration
      // block above).  Routing lives HERE in the shared agent (invariant #1) so
      // web + mobile both reach it through the bare `agent.callSkill`.  The
      // thin reply adapter below is presentation-only (same licence as the
      // pinboard adapter): the cores return the registry vocabulary
      // ({agents:[…]} / {agent}), the chat-shell renderer expects
      // {items:[{id,label,…}]} for shape:'list' and a flat record payload for
      // shape:'record'.
      const parts  = await chatAgent.invoke(hostAgent.address, opId, [DataPart(args ?? {})]);
      const data   = Array.isArray(parts) ? parts[0]?.data : null;
      if (opId === 'listAgents') {
        const agents = Array.isArray(data?.agents) ? data.agents : [];
        return { items: agents.map((a) => ({ ...a, id: a.agentId, label: a.name ?? a.agentId })) };
      }
      if (opId === 'viewAgent') {
        // A miss surfaces as a soft failure (message, not a false record).
        return data?.agent ?? { ok: false, error: tr('circle.op.no_agent', { agent: String(args?.agentId ?? '') }) };
      }
      return data;
    }
    if (appOrigin === 'basis') {
      // basis's OWN ops on the waist, which is where every surface has always assumed they were.
      //
      // They are not agent skills and cannot be: they end in a file picker, a camera, a side panel, a
      // pod login — the device's own affordances, which no peer may invoke and no headless agent has.
      // So they lived in a `createLocalBuiltins` table that each shell mounted for itself, and the
      // shells that did not mount one simply could not reach them. The Advanced drawer dispatches a
      // tapped row with `callSkill(row.app, row.op)` on both platforms; for all 23 basis rows that
      // call landed here and threw `unknown appOrigin "basis"`, while the form said "✓ Submitted".
      //
      // Two levels, so the promise holds everywhere and is honest where a seam is missing:
      //   · EVERY composition gets the default table below — the handlers whose only dependency is
      //     this agent (whoami · muted · transports · security-status · debug-dump · audit-tail …).
      //   · a shell UPGRADES it with `mountAppOps('basis', table)`, passing the seams only it has (its
      //     file picker, its scanner, its panels, its localisation). Same ops, richer seams.
      // An op whose seam is absent answers "not available" in its own words — the handlers were
      // written to degrade that way — rather than throwing at the boundary.
      if (!basisManifest.operations.some((o) => o.id === opId)) {
        return { ok: false, error: 'unknown-op', app: 'basis', op: opId };
      }
      const handler = basisOps()[opId];
      if (typeof handler !== 'function') {
        // Declared, and no handler on this composition. A structured refusal, never a throw: the
        // caller is a surface painting a row, and a throw there is an app that looks broken.
        return { ok: false, error: 'not-mounted', app: 'basis', op: opId };
      }
      return handler(args ?? {});
    }
    // A PERSON'S OWN LISTS (the "+" thread): the own scope named as the circle is their own store, beside their own agenda,
    // never a household store named after the scope; a persona's own LANE is a carry, not a place, and a door never
    // reaches it (the own scope is the person's on THIS device only).
    if (appOrigin === 'lists' && typeof args?.circleId === 'string' && (args.circleId === OWN_DEVICES_SCOPE || args.circleId.startsWith(`${OWN_DEVICES_SCOPE}:`))) {
      if (args.circleId !== OWN_DEVICES_SCOPE) return { ok: false, code: 'own-lane-not-a-circle', error: 'own-lane-not-a-circle' };
      if (typeof ctx?.caller === 'string' && ctx.caller) return { ok: false, code: 'own-scope-not-at-a-door', error: 'own-scope-not-at-a-door' };
      return ownListsCall(opId, args, ctx);
    }
    // A local app a shell mounted (see `mountAppOps`), else its default table (lists). Same contract as the `basis` branch above: the
    // app's own manifest gates which ops exist, an absent handler is a structured refusal, never a throw.
    const local = mountedLocalApps.get(appOrigin) ?? defaultLocalApp(appOrigin, ctx?.lang);
    if (local) {
      if (!local.manifest?.operations?.some((o) => o.id === opId)) {
        return { ok: false, error: 'unknown-op', app: appOrigin, op: opId };
      }
      const handler = local.ops?.[opId];
      if (typeof handler !== 'function') return { ok: false, error: 'not-mounted', app: appOrigin, op: opId };
      // An op that acts IN a circle gets that circle's sync wired first — the same line the household and
      // tasks branches run, for the same reason: the publish valve is wired at open, and a write to a
      // store whose valve was never wired stays local with nothing saying so. Until now this depended on
      // some OTHER op having opened the circle first, which is true in a running shell and false in a
      // journey, and "true by accident of ordering" is how a fan-out path quietly stops being one.
      const inCircle = typeof args?.circleId === 'string' && args.circleId ? args.circleId : null;
      if (inCircle) await ensureCircleSync(inCircle);
      // the person asking rides along (a handler that acts as them — a chore's tick — passes it on); a door's person
      // as the internal id the tasks record (`actorOf`), in the context and never the args: no model's words can set it
      const doorPerson = typeof ctx?.caller === 'string' && ctx.caller ? actorOf(ctx) : null;
      const { person: _unvouched, ...ctxOwn } = ctx ?? {};
      // …with their role, asked only by an op that needs it (the trash: an admin sees all of it) and from the same roster
      const personRole = doorPerson ? async () => (await peopleBook(doorPerson, doorCircleOf(ctx))).roles[doorPerson] ?? null : undefined;
      const { personRole: _unvouchedRole, ...ctxClean } = ctxOwn;
      const result = await handler(args ?? {}, doorPerson ? { ...ctxClean, person: doorPerson, personRole } : ctxClean);
      // A door's read of a chores list says who holds each chore — as far as the names setting lets the asker see names
      if (appOrigin === 'lists' && opId === 'listEntries' && typeof ctx?.caller === 'string' && ctx.caller && Array.isArray(result?.items)) {
        return { ...result, items: await withChoreHolders(result.items, actorOf(ctx), doorCircleOf(ctx), tr) };
      }
      // …and a door's read of what was done — or of what is in the trash — says who did it the same way: `{you}` ·
      // `{name}` · `{someone}`, never an id (the field is dropped for any other caller)
      const personField = appOrigin === 'lists' ? ({ listDone: 'doneBy', restoreEntry: 'removedBy' })[opId] : null;
      if (personField && Array.isArray(result?.items)) {
        const reader = typeof ctx?.caller === 'string' && ctx.caller ? actorOf(ctx) : null;
        const nameOf = reader ? await readerNamer(reader, doorCircleOf(ctx)) : null;
        return { ...result, items: result.items.map(({ [personField]: who, ...row }) => (who && nameOf ? { ...row, by: nameOf(who) } : row)) };
      }
      return result;
    }
    throw new Error(`realAgent: unknown appOrigin "${appOrigin}"`);
  };
  // an invite's code changed state (a rotation supersedes it, a redeem may spend it): the NKN follower looks again, and
  // its look ends the NKN kept on for an invite that ended (`endEndedInvites`)
  const INVITE_ENDING_OPS = new Set(['rotateMyGroupCode', 'verifyMembershipCodeForPeer', 'redeemMembershipCode']);
  // a card was taken (a contact added from it, or a message request accepted with it): its NKN address is bound
  const CARD_TAKING_OPS = new Set(['addContactFromQr', 'acceptMessageRequest']);
  const callSkill = async (appOrigin, opId, args, ctx = {}) => {
    const result = await callSkillOnce(appOrigin, opId, args, ctx);
    if (appOrigin === 'pinboard' && INVITE_ENDING_OPS.has(opId) && !result?.error) nknFollow?.refresh().catch(() => {});
    if (appOrigin === 'pinboard' && CARD_TAKING_OPS.has(opId) && !result?.error) await bindContactNknAddresses();
    return result;
  };

  /* ─────────── L3 household — wired-core → chat-shell reply adapter ─────────── */
  // The dissolved cores (`v2/householdApp.js`) return thin values: list ops → `{items:[…]}`
  // (bare store items); addItem/addTask → the stored item; markComplete/claim/reassign →
  // `{ok, item}` (or `{ok:false, error}`); removeItem → `{ok, removed}`. basis's renderer
  // expects the chat-shell shapes the legacy path produced:
  //   - LIST   → { items: [{id, label, text, type, state}], _sync }
  //   - ACTION → { ok, message, text, itemId, _sync }  (or {ok:false, error})
  // This adapter re-shapes the wired-core outputs so /add · /list · /done · /task · /claim
  // round-trip through the existing chat-shell renderer exactly as before.

  /** Adapt a wired household-core reply (list OR mutation) to the chat-shell shape. */
  function adaptWiredHouseholdReply(opId, data, args, tr = agentT) {
    if (opId === 'listOpenItems') {
      const items = Array.isArray(data?.items) ? data.items : [];
      // v0.6 — annotate every-other row with a synthetic `_lastSync` so the per-row
      // 'stale Xh ago' badge has something to render (demo parity).
      const now = Date.now();
      return {
        items: items.map((it, i) => ({
          id:    it.id,
          label: it.text,
          text:  it.text,
          type:  it.type,
          state: 'open',
          ...(it.assignee ? { claimedBy: it.assignee } : {}),
          ...(i % 2 === 0 ? { _lastSync: now - 3 * 3_600_000 } : {}),   // 3h ago
        })),
        _sync: simulateSync(),
      };
    }
    return adaptWiredHouseholdAction(opId, data, args, tr);
  }

  /** Adapt a wired mutation-core reply → `{ ok, message, text, itemId, _sync }` (or `{ ok:false, error }`). */
  function adaptWiredHouseholdAction(opId, data, args, tr = agentT) {
    const publish = (itemId, message) => {
      if (!itemId) return;
      publishEvent({
        app:     'household',
        type:    'item-changed',
        actor:   'webid:local-demo-user',
        itemRef: { app: 'household', id: itemId },
        payload: { message },
      });
    };

    // Resolving ops (find-by-match): a miss surfaces as a soft failure so the user sees a message,
    // not a false "✓".  On MORE THAN ONE open match the core returns `{ambiguous:[…]}` and acts on none
    // — reproduce the legacy chat-shell disambiguation prompt (identical text/shape) so the user picks by
    // id-prefix rather than the tool silently completing the wrong item.
    if (opId === 'markComplete' || opId === 'removeItem') {
      const match = String(args?.match ?? '');
      if (Array.isArray(data?.ambiguous)) {
        const lines = data.ambiguous.map((it) => `- [${String(it.id ?? '').slice(0, 8)}] ${it.text}`);
        return { ok: false, error: tr('circle.household.ambiguous', { match, options: lines.join('\n') }) };
      }
      if (!data || data.ok === false) {
        return { ok: false, error: tr('circle.household.not_found_item', { match }) };
      }
      const item   = data.item ?? null;
      const text   = item?.text ?? '';
      const itemId = item?.id ?? data.removed ?? undefined;
      let message;
      switch (opId) {
        case 'markComplete': message = tr('circle.household.completed', { text }); break;
        default:             message = tr('circle.household.removed', { text }); break;
      }
      publish(itemId, message);
      return { ok: true, message, ...(text ? { text } : {}), ...(itemId ? { itemId } : {}), _sync: simulateSync() };
    }

    // addItem — `data` is the stored item.
    const item    = data ?? {};
    const text    = item.text ?? '';
    const message = tr('circle.household.added_to', { list: item.type, text });
    publish(item.id, message);
    return { ok: true, message, ...(text ? { text } : {}), ...(item.id ? { itemId: item.id } : {}), _sync: simulateSync() };
  }

  /** /brief contributor — derive household's slot from the wired store's open items. */
  async function householdBriefSummary(circleId, tr = agentT) {
    let open = [];
    try { open = await householdApp.listOpen(householdService.stores.getStore(circleId), {}); }
    catch { open = []; }
    if (!open.length) return { ok: true };   // empty → /brief skips the section
    const items = open.slice(0, 5).map((it) => ({ id: it.id, label: it.text }));
    return { items, message: tr('circle.household.brief', { count: open.length }) };
  }

  /**
   * Bridge real tasks-v0 reply shapes → basis's chat-shell
   * expectations.  Real skills return rich shapes
   * (e.g. `{task: {id, text, ...}}`); basis's renderer expects
   * the mock-era shapes (`{ok, message, itemId, _sync}`).
   *
   * Adapters keep the chat-shell stable while we run with real
   * tasks-v0 underneath.  Eventually the chat-shell renderer
   * absorbs the richer shape natively + these adapters fall away.
   */
  /**
   * @param {string} opId
   * @param {object|null} data  the tasks skill's answer
   * @param {{actor?: string|null, named?: string|null}} [who]  the person the call was for, and the task's words when
   *        the door named it by its words (the reply names the task FOUND, never the words it was asked by)
   */
  /** The chore actions whose bare `{ok}` the door words itself (see `adaptTasksReply`). */
  const WORDED_BY_DOOR = Object.freeze({ reassignTask: 'reassigned', removeTask: 'removed', editTask: 'edited' });
  function adaptTasksReply(opId, data, { actor = null, named = null, givenTo = null, args = {}, tr = agentT } = {}) {
    if (data == null) return null;
    // In the person's words: every shell hands the agent its translator; a call's language (a door's `/taal`) wins.
    // (B8) — DAG hard-dep blocking surface. Real skill returns
    // {error: 'has-open-dependencies', openDeps: [...]} when the user
    // tries to complete a task whose subtasks aren't done.  Translate
    // to a clear chat-shell message + structured payload the UI can
    // render the dep IDs from.
    if ((opId === 'completeTask' || opId === 'approveTask')
        && data?.error === 'has-open-dependencies') {
      const deps = Array.isArray(data.openDeps) ? data.openDeps : [];
      return {
        ok:    false,
        error: tr('circle.tasks.blocked', { count: deps.length, deps: `${deps.slice(0, 3).join(', ')}${deps.length > 3 ? '…' : ''}` }),
        openDeps: deps,
      };
    }
    // Skill returned an error envelope — pass through unchanged.
    if (data.ok === false) return data;

    // Real task skills variously return {task: ...} (addTask /
    // submitTask) OR {result: ...} (claimTask / completeTask) — the
    // field name differs by skill.  Normalise to a task variable.
    const task = data.task ?? data.result ?? null;
    // A claim that LOST comes back as its result (`{error: 'already-claimed', current}`) — never a "✓": someone else has
    // the task, or this person had it already.
    if (task && typeof task.error === 'string' && task.error) {
      const cur = task.current ?? {};
      const title = cur.text || cur.title || named || '';
      if (task.error === 'already-claimed') {
        const holders = [...(Array.isArray(cur.assignees) ? cur.assignees : []), cur.assignee].filter(Boolean);
        const yours = Boolean(actor && holders.includes(actor));
        // In the person's words: every shell hands the agent its translator; a bare agent (a test) keeps the English.
        if (typeof opts.t !== 'function') return { ok: false, error: yours ? `You had already claimed: ${title}` : `Already claimed: ${title}` };
        return { ok: false, error: tr(yours ? 'circle.tasks.already_yours' : 'circle.tasks.already_claimed', { title }) };
      }
      return { ok: false, error: task.error };
    }

    // addTask: {task} → {ok, message, itemId, _sync}
    if (opId === 'addTask' && task) {
      return {
        ok:      true,
        message: tr('circle.tasks.reply.added', { title: task.text ?? task.title ?? task.id }),
        itemId:  task.id,
        // S6.A — carry the mock-era `state` + `type` the manifest's appliesTo gates
        // on (the real circle uses `status`), so inline buttons compute on the reply.
        task:    { ...task, type: 'task', state: _statusToChatState(task.status, task) },
        _sync:   simulateSync(),
      };
    }
    // claimTask / completeTask / submitTask / approveTask / rejectTask:
    // shape adapter — emit the chat-shell ok/message envelope.
    const verbMap = {
      claimTask:   'Claimed',
      completeTask:'Completed',
      submitTask:  'Submitted',
      approveTask: 'Approved',
      rejectTask:  'Rejected',
      // editTask returns {task}; chat-shell needs
      // the ok/message envelope to render the confirmation bubble.
      editTask:    'Edited',
    };
    // Moving, removing or editing a chore can come back as a bare `{ok}` — and a bare ok is painted as "✓", which tells a
    // person neither what happened nor to what. Say it, with the chore's words the door read before the call (an edit:
    // the new words).
    // an edit sent as it stood changes nothing: said, with the chore's words — not an error, and never a bare "✓"
    if (opId === 'editTask' && data?.error === 'no fields to update') {
      const title = named || args?.id || '';
      const message = typeof opts.t === 'function' ? opts.t('circle.tasks.reply.unchanged', { title, note: '' }) : `Nothing changed: ${title}`;
      return { ok: true, unchanged: true, message, ...(args?.id ? { itemId: args.id } : {}), _sync: simulateSync() };
    }
    if (WORDED_BY_DOOR[opId] && !(verbMap[opId] && task) && data && !data.error && data.ok !== false) {
      const title = (opId === 'editTask' && (args?.text || args?.title)) || task?.text || task?.title || named || args?.id || '';
      const key = WORDED_BY_DOOR[opId];
      const message = typeof opts.t === 'function' ? opts.t(`circle.tasks.reply.${key}`, { title, note: '' }) : `✓ ${key}: ${title}`;
      // the chore's words, and who it went to: the door words the line (`replyLine`). A household bot read the person
      // from the words (`givenTo`: as the asker may see them); elsewhere the words as they were said.
      const to = opId !== 'reassignTask' ? {}
        : givenTo ? { chore: { title, ...givenTo, ...(task?.dueAt ? { dueAt: task.dueAt } : {}) } }
          : (typeof args?.newAssignee === 'string' && args.newAssignee.trim() ? { to: args.newAssignee.trim() } : {});
      return { ok: true, message, title, ...to, ...(task ? { task: { ...task, type: 'task', state: _statusToChatState(task.status, task) } } : {}), ...(args?.id ? { itemId: args.id } : {}), _sync: simulateSync() };
    }
    if (verbMap[opId] && task) {
      const title = task.text || task.title || named || task.id;
      // Reject path: surface the audit-log note in the message so
      // the chat-shell + user see WHY the task was rejected.
      const noteSuffix = (opId === 'rejectTask' && data.noteHint)
        ? ` — ${data.noteHint}` : '';
      // claim router: when the override has
      // flowThrough.tasksToPersonal, mirror the claimed task into the
      // personal circle so it shows up in "Mijn dingen".  Fire-and-forget;
      // the chat-shell envelope returns immediately.  Default hook is a
      // no-op so existing tests keep their behaviour.
      if (opId === 'claimTask' && typeof claimRouterRef.hook === 'function') {
        // the call's own args (handed in: this adapter is not inside the call's scope)
        const circleId = circleArg(args);
        if (circleId) {
          Promise.resolve(claimRouterRef.hook({ task, circleId, args }))
            .catch((err) => publishEvent?.({
              app: 'basis', type: 'claim-router-error',
              payload: { circleId, taskId: task.id, error: err?.message ?? String(err) },
            }));
        }
      }
      // In the person's words: every shell hands the agent its translator; a bare agent (a test) keeps the English.
      const message = typeof opts.t === 'function'
        ? opts.t(`circle.tasks.reply.${verbMap[opId].toLowerCase()}`, { title, note: noteSuffix })
        : `✓ ${verbMap[opId]}: ${title}${noteSuffix}`;
      return {
        ok:      true,
        message,
        itemId:  task.id,
        // S6.A — enrich with mock-era state/type so the post-action reply also
        // carries the right inline buttons (e.g. a claimed task → Mark complete).
        task:    { ...task, type: 'task', state: _statusToChatState(task.status, task) },
        _sync:   simulateSync(),
      };
    }
    // Task-less base — a circle with no tasks circle yet.  bundleResolver
    // returns null, so the read-only list skills answer {error:'circleId
    // required'}.  For a LIST op that's not a failure: there's simply
    // nothing to list.  Normalise to an empty result so loadCircleItems /
    // /mytasks render "no tasks" instead of an error bubble.  (Write ops
    // like addTask keep the error — you can't add to a circle that isn't there.)
    if ((opId === 'listMine' || opId === 'listOpen' || opId === 'listMyInbox'
         || opId === 'myInbox' || opId === 'getMyTasks' || opId === 'listClaimable')
        && data?.error === 'circleId required') {
      return { items: [], _sync: simulateSync() };
    }
    // listMine / listOpen: real returns {items: [...]} of task records.
    // Real items carry `status` (ready/claimed/submitted/rejected/
    // complete/blocked) but the chat-shell renderer + most tests
    // expect a mock-era `state` field (open/claimed/done).  Add the
    // mapped `state` alongside the original status. (B8): also
    // surface a `blockedBy` label when the task has openDeps so the
    // user sees the gate without clicking [Mark complete] first.
    if ((opId === 'listMine' || opId === 'listOpen' || opId === 'listMyInbox'
         || opId === 'myInbox' || opId === 'getMyTasks')
        && Array.isArray(data.items)) {
      return {
        ...data,
        items: data.items.map((t) => {
          const openDeps = Array.isArray(t.openDeps) ? t.openDeps : [];
          const baseRow = { ...t, state: _statusToChatState(t.status, t) };
          if (openDeps.length > 0) {
            baseRow.blockedBy = openDeps;
            baseRow.label = tr('circle.tasks.blocked_label', { title: t.text ?? t.title ?? t.id, count: openDeps.length });
          }
          return baseRow;
        }),
        _sync: simulateSync(),
      };
    }
    // getTaskSnapshot: real returns {task: {...}} → flatten to embed-card shape
    if (opId === 'getTaskSnapshot' && data.task) {
      const t = data.task;
      return {
        id:    t.id,
        type:  'task',
        state: t.state ?? 'open',
        title: t.text ?? t.title ?? t.id,
        fields: { state: t.state ?? 'open', assignee: t.assignee ?? 'unassigned' },
      };
    }
    // issueInvite: real returns {invite: {...JWT-shaped token...}} →
    // record-shape reply with a `qr` URI the chat-shell renders as
    // an actual scannable QR canvas (see classifyFieldKind + the
    // 'qr' branch in domAdapter.renderRecordPanel).  Inviter can
    // [Copy] the URL fallback or have the invitee scan the QR.
    if (opId === 'issueInvite' && data.invite) {
      const inv = data.invite;
      const json = typeof inv === 'string' ? inv : JSON.stringify(inv);
      // Browser-safe base64url encode (no Buffer dep).
      const b64url = typeof globalThis.btoa === 'function'
        ? globalThis.btoa(json)
            .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
        : json;
      const qrUri = `onderling-invite://${b64url}`;
      const expires = inv?.expiresAt
        ? new Date(inv.expiresAt).toISOString()
        : tr('circle.tasks.invite.no_expiry');
      return {
        title:    tr('circle.tasks.invite.title'),
        role:     inv?.role ?? 'member',
        expires,
        invite:   qrUri,   // classified as kind:'qr' by classifyFieldKind
        message:  tr('circle.tasks.invite.minted'),
      };
    }
    // redeemInvite: real returns {groupProof, members, ...} → friendly text.
    if (opId === 'redeemInvite' && (data.groupProof || data.members)) {
      const memberCount = Array.isArray(data.members) ? data.members.length : '?';
      return {
        ok: true,
        message: tr('circle.tasks.invite.joined', { members: memberCount }),
        circle:   data,
        _sync:  simulateSync(),
      };
    }
    // (B7) — getMyAvailability: {enabled, optedIn, week,
    //   grid: {0: {AM, PM}, 1: {AM, PM}, ...}} → record reply with a
    // 'grid' field the chat-shell renders as a 7×2 clickable table.
    if (opId === 'getMyAvailability') {
      if (data.enabled === false) {
        return {
          title:   tr('circle.availability.title'),
          status:  'disabled-for-circle',
          message: tr('circle.tasks.availability.disabled'),
        };
      }
      const week = data.week ?? tr('circle.tasks.availability.this_week');
      // 2026-05-24 — pad with a default blank 7×2 grid so the renderer
      // always has a structural grid to draw.  Real cells overlay
      // 'unknown' defaults; empty `data.grid` no longer renders as
      // the unreadable JSON `{}`.
      const blankGrid = {};
      for (let d = 0; d < 7; d++) {
        blankGrid[d] = { AM: 'unknown', PM: 'unknown' };
      }
      const merged = { ...blankGrid };
      for (const [day, halves] of Object.entries(data.grid ?? {})) {
        merged[day] = { ...blankGrid[day], ...halves };
      }
      return {
        title:   tr('circle.tasks.availability.title_week', { week }),
        optedIn: !!data.optedIn,
        week,
        // classifyFieldKind detects {0-6: {AM, PM}} shape as 'grid' →
        // renderGridField in domAdapter draws clickable cells.
        grid:    merged,
        message: data.optedIn
          ? tr('circle.tasks.availability.cycle_hint')
          : tr('circle.tasks.availability.not_opted_in'),
      };
    }
    // setMyAvailability: {ok, week, day, half, state} → text.
    if (opId === 'setMyAvailability' && data.ok) {
      const STATE_GLYPH = { open: '🟢', tight: '🟡', unavailable: '🔴', unknown: '⚪' };
      const dayName = Number.isInteger(data.day) && data.day >= 0 && data.day <= 6 ? tr(`circle.tasks.availability.day.${data.day}`) : '?';
      const half = data.half === 'AM' || data.half === 'PM' ? tr(`circle.tasks.availability.half.${data.half}`) : data.half;
      const state = STATE_GLYPH[data.state] ? tr(`circle.tasks.availability.state.${data.state}`) : data.state;
      return {
        ok: true,
        message: `${STATE_GLYPH[data.state] ?? '⚪'} ${dayName} ${half}: ${state}`,
        _sync: simulateSync(),
      };
    }
    // setAvailabilityOptIn: {ok, optedIn} → friendly text.
    if (opId === 'setAvailabilityOptIn' && data.ok) {
      return {
        ok: true,
        message: data.optedIn
          ? tr('circle.tasks.availability.opted_in')
          : tr('circle.tasks.availability.opted_out'),
        _sync: simulateSync(),
      };
    }
    // (B6) — suggestSchedule: {lookaheadDays, suggestions: [
    //   {taskId, slots: [{start, end, reasons: [...]}], ...}
    // ]} → chat-shell list with each row = ONE clickable slot
    // (top 3 per task).  Row label inlines date/time + reason chips.
    // slotKey packs (taskId|start|end) into the row id so the [Pick]
    // button dispatches all three to acceptSchedule.
    if (opId === 'suggestSchedule' && Array.isArray(data.suggestions)) {
      if (data.suggestions.length === 0) {
        return {
          items:   [],
          message: tr('circle.tasks.schedule.none'),
        };
      }
      const items = [];
      for (const s of data.suggestions) {
        const slots = Array.isArray(s.slots) ? s.slots.slice(0, 3) : [];
        for (let i = 0; i < slots.length; i++) {
          const slot = slots[i];
          const start = new Date(slot.start);
          const end   = new Date(slot.end);
          const fmt   = (d) => `${d.toLocaleDateString(undefined, { weekday: 'short' })} ${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
          const reasonChips = (slot.reasons ?? []).map((r) => `[${r}]`).join(' ');
          const taskLabel = s.taskText ?? s.title ?? s.taskId;
          items.push({
            id:        `${s.taskId}|${slot.start}|${slot.end}`,
            type:      'schedule-slot',
            label:     `#${i + 1} ${taskLabel}: ${fmt(start)} – ${fmt(end).split(' ')[1]} ${reasonChips}`,
            taskId:    s.taskId,
            slotStart: slot.start,
            slotEnd:   slot.end,
            reasons:   slot.reasons ?? [],
          });
        }
      }
      return {
        items,
        message: tr('circle.tasks.schedule.found', { count: data.suggestions.length, days: data.lookaheadDays }),
        _sync:   simulateSync(),
      };
    }
    // acceptSchedule: {ok, task} → friendly text.
    if (opId === 'acceptSchedule' && data?.task) {
      const t = data.task;
      const when = Number.isFinite(t.scheduledAt)
        ? new Date(t.scheduledAt).toLocaleString()
        : tr('circle.tasks.schedule.no_time');
      return {
        ok:      true,
        message: tr('circle.tasks.schedule.scheduled', { title: t.text ?? t.title ?? t.id, when }),
        task:    t,
        _sync:   simulateSync(),
      };
    }
    // (B5) — getMyCircles: {circles: [{circleId, name, kind, counts}]}
    // → chat-shell list with circle-shape rows.  Each row's label
    // surfaces counters inline so the user sees the dashboard at a
    // glance without expanding rows.
    if (opId === 'getMyCircles' && Array.isArray(data.circles)) {
      // 2026-05-24 — fold in provisionedCircles (pending entries from
      // /circle-new since boot) so the user sees feedback even though
      // the dashboard's circlesProvider doesn't auto-pick them up.
      const knownIds = new Set(data.circles.map((c) => c.circleId));
      const pendingItems = [];
      for (const [circleId, info] of provisionedCircles.entries()) {
        if (knownIds.has(circleId)) continue;   // active now (after reload)
        pendingItems.push({
          id:    circleId,
          type:  'circle',
          label: tr('circle.tasks.circles.pending_row', { name: info.name, kind: info.kind }),
          circleId,
          name:  info.name,
          kind:  info.kind,
          pending: true,
          counts: { open: 0, overdue: 0, mine: 0, awaitingApproval: 0 },
        });
      }
      if (data.circles.length === 0 && pendingItems.length === 0) {
        return {
          items:   [],
          message: tr('circle.tasks.circles.none'),
        };
      }
      let totalOpen = 0, totalOverdue = 0, totalMine = 0, totalApproval = 0;
      const items = data.circles.map((c) => {
        const cnt = c.counts ?? {};
        totalOpen     += cnt.open ?? 0;
        totalOverdue  += cnt.overdue ?? 0;
        totalMine     += cnt.mine ?? 0;
        totalApproval += cnt.awaitingApproval ?? 0;
        const stats = [
          tr('circle.tasks.circles.stat_open', { n: cnt.open ?? 0 }),
          cnt.overdue ? tr('circle.tasks.circles.stat_overdue', { n: cnt.overdue }) : null,
          cnt.mine    ? tr('circle.tasks.circles.stat_mine', { n: cnt.mine }) : null,
          cnt.awaitingApproval ? tr('circle.tasks.circles.stat_awaiting', { n: cnt.awaitingApproval }) : null,
        ].filter(Boolean).join(' · ');
        return {
          id:    c.circleId,
          type:  'circle',
          label: `${c.name} (${c.kind}) — ${stats}`,
          circleId: c.circleId,
          name:   c.name,
          kind:   c.kind,
          counts: cnt,
        };
      });
      const allItems = [...items, ...pendingItems];
      const pendingSuffix = pendingItems.length > 0
        ? ` + ${tr('circle.tasks.circles.pending', { n: pendingItems.length })}` : '';
      return {
        items: allItems,
        message: tr('circle.tasks.circles.summary', {
          n: data.circles.length, pending: pendingSuffix,
          open: totalOpen, overdue: totalOverdue, mine: totalMine, awaiting: totalApproval,
        }),
        _sync: simulateSync(),
      };
    }
    // (B3) — getCircleConfig: {circle: {...}} or {circle: null} →
    // record reply with members + paused/archived state.
    if (opId === 'getCircleConfig') {
      const circle = data.circle;
      if (!circle) {
        return {
          title:   tr('circle.tasks.config.title'),
          status:  'not-found',
          message: tr('circle.tasks.config.not_found'),
        };
      }
      // 2026-05-24 — DON'T inline members[] here.  The record renderer
      // JSON-stringifies arrays of objects (unreadable).  Use the
      // separate /circle-members list reply (see listCircleMembers below).
      return {
        title:       tr('circle.tasks.config.title'),
        circleId:      circle.circleId,
        name:        circle.name ?? circle.circleId,
        kind:        circle.kind ?? 'household',
        memberCount: Array.isArray(circle.members) ? circle.members.length : 0,
        paused:      !!circle.paused,
        archived:    !!circle.archived,
        hint:        tr('circle.tasks.config.members_hint'),
      };
    }
    // 2026-05-24 — listCircleMembers (derived from getCircleConfig): list
    // reply with one row per member, role surfaced inline.
    if (opId === 'listCircleMembers') {
      const circle = data?.circle;
      if (!circle || !Array.isArray(circle.members)) {
        return { items: [], message: tr('circle.tasks.config.members_none') };
      }
      return {
        items: circle.members.map((m) => ({
          id:    m.webid,
          type:  'member',
          webid: m.webid,
          label: `${memberShown(m, tr)} (${m.role ?? 'member'})`,   // their name or handle, else "someone" — never the key
          role:  m.role ?? 'member',
        })),
        message: tr('circle.tasks.config.members_count', { count: circle.members.length, circle: circle.name ?? circle.circleId }),
        _sync: simulateSync(),
      };
    }
    // pauseCircle / unpauseCircle / archiveCircle / unarchiveCircle:
    // real returns {ok, paused?, archived?} → friendly text reply.
    if (opId === 'pauseCircle' && data.ok) {
      return {
        ok: true,
        message: data.paused
          ? tr('circle.tasks.state.paused')
          : tr('circle.tasks.state.not_paused'),
        _sync: simulateSync(),
      };
    }
    if (opId === 'unpauseCircle' && data.ok) {
      return {
        ok: true,
        message: data.paused
          ? tr('circle.tasks.state.still_paused')
          : tr('circle.tasks.state.resumed'),
        _sync: simulateSync(),
      };
    }
    if (opId === 'archiveCircle' && data.ok) {
      return {
        ok: true,
        message: data.archived
          ? tr('circle.tasks.state.archived')
          : tr('circle.tasks.state.not_archived'),
        _sync: simulateSync(),
      };
    }
    if (opId === 'unarchiveCircle' && data.ok) {
      return {
        ok: true,
        message: data.archived
          ? tr('circle.tasks.state.still_archived')
          : tr('circle.tasks.state.unarchived'),
        _sync: simulateSync(),
      };
    }
    // provisionMyCircle: real returns {circle: {...}} (or similar) →
    // adapt to mock-era {ok, message, circleId}.  2026-05-24: also
    // track newly-provisioned circles in provisionedCircles so /circles
    // shows them as pending entries (substrate doesn't auto-bind
    // a CircleState; needs reload + multi-circle topology).
    if (opId === 'provisionMyCircle') {
      const circleId = data.circleId ?? data.circle?.circleId ?? data.id ?? null;
      if (circleId && !provisionedCircles.has(circleId)) {
        provisionedCircles.set(circleId, {
          name: data.circle?.name ?? data.name ?? circleId,
          kind: data.circle?.kind ?? data.kind ?? 'household',
          provisionedAt: Date.now(),
        });
      }
      return {
        ok:      true,
        message: tr('circle.tasks.state.provisioned', { circle: circleId ?? '?' }),
        circleId,
        circle:    data.circle ?? data,
        _sync:   simulateSync(),
      };
    }
    // Default: pass through.
    return data;
  }

  /**
   * Bridge real pinboard reply shapes → basis's chat-shell
   * expectations.  Mock-era shapes the chat renderer was built
   * against:
   *   postRequest     → {ok, message, itemId, _sync}
   *   listFeed/Open   → {items: [{id, label, state, ...}], _sync}
   *   getMyProfile    → {title, handle, displayName, circle, ...}
   */
  function adaptPinboardReply(opId, data, args, tr = agentT) {
    if (data == null) return null;
    if (data.ok === false || data.error)  {
      // Pass through error envelopes; basis dispatch handles them.
      return data.ok === false ? data : { ok: false, error: data.error };
    }

    // postRequest: {requestId, claims} → {ok, message, itemId, _sync}
    if (opId === 'postRequest' && data.requestId) {
      const text = args?.text ?? tr('circle.noticeboard.untitled');
      return {
        ok:      true,
        message: tr('circle.noticeboard.posted_text', { text }),
        itemId:  data.requestId,
        request: data,                       // preserve full shape
        _sync:   simulateSync(),
      };
    }
    // listFeed / listOpenRequests / listMyRequests / getBulletin: items[] of
    // {id, text, ...} → add a `label` alias on each row + add _sync
    // envelope so the chat shell's renderer picks up the standard
    // chat shapes.
    if ((opId === 'listFeed' || opId === 'listOpenRequests' || opId === 'listMyRequests'
         || opId === 'getBulletin')
        && Array.isArray(data.items)) {
      return {
        ...data,
        items: data.items.map((p) => ({
          ...p,
          label: p.text ?? p.label ?? p.id,
          // chat-shell appliesTo gate matches on
          // `item.type`.  Pinboard posts are 'post' in the chat-shell
          // vocabulary (mockManifests respondToItem + markReturned
          // both gate `type: 'post'`).  Substrate item.type carries
          // the canonical 'request'|'offer'|'report' taxonomy, so we
          // map them all to chat-shell 'post' here.
          type:  'post',
          // Chat-shell convention: `state: open|done`.  Pinboard posts
          // are "open" while addedBy is set + not closed; "done"
          // when there's a `closedAt`.
          state: p.closedAt ? 'done' : 'open',
          // F1 5.3d — surface the post's target groupId at the top
          // level so `circleScope.itemCircleId` (which reads
          // `item.groupId`, not `item.source.targets[]`) can match
          // the active circle.  Posts created in basis carry
          // `source.targets: [{kind:'group', groupId: '<circleId>'}]`
          // (set in the postRequest adapter above when a circle is
          // active).  Pre-existing posts without targets keep
          // `groupId: undefined`, which `keepForCircle` treats as
          // "no hint, trust upstream" — so unscoped reads still see
          // them.
          groupId: p.groupId ?? _groupIdFromTargets(p),
        })),
        _sync: simulateSync(),
      };
    }
    // getMyProfile: real returns {entry: {handle, displayName, ...}|null}
    // → adapt to {title, handle, displayName, circle}.
    if (opId === 'getPinboardProfile') {
      const e = data.entry ?? {};
      return {
        title:       tr('circle.noticeboard.profile_title'),
        handle:      e.handle ?? null,
        displayName: e.displayName ?? null,
        circle:       opts.pinboardGroup ?? 'cc-default-circle',
      };
    }
    // setHolidayMode: real returns {holidayMode: bool} → friendly text.
    if (opId === 'setHolidayMode' && typeof data.holidayMode === 'boolean') {
      return {
        ok: true,
        message: data.holidayMode
          ? tr('circle.holiday.on')
          : tr('circle.holiday.off'),
        holidayMode: data.holidayMode,
      };
    }
    // getHolidayMode: real returns {holidayMode: bool} → record reply.
    if (opId === 'getHolidayMode' && typeof data.holidayMode === 'boolean') {
      return {
        title:       tr('circle.availability.holiday'),
        holidayMode: data.holidayMode,
        status:      data.holidayMode ? 'on' : 'off',
      };
    }
    // listContacts: real returns {contacts: [...]} → chat-shell {items: [...]}.
    // Each contact carries {webid, displayName?, handle?, trustLevel?, tags?, ...};
    // surface displayName || handle || webid as the label.  Pinboard
    // persists trustLevel in Dutch ('bekend'/'vertrouwd'); we translate
    // to EN for the chat surface.
    const TRUST_NL_TO_EN = { bekend: 'known', vertrouwd: 'trusted' };
    if (opId === 'listContacts' && Array.isArray(data.contacts)) {
      return {
        // The book's own rows, under the name both shells' Contacten roster reads (`pinboardContactToRow` was
        // written for this shape: displayName, the Dutch trust words). Until 2026-09-18 only the chat-shell
        // `items` below were returned, so a person added from a card — the seeded contact included — was in
        // the book and on no screen: the roster read `contacts`, found nothing, and said "No contacts yet".
        contacts: data.contacts,
        items: data.contacts.map((c) => ({
          id:          c.webid,
          type:        'contact',
          webid:       c.webid,
          label:       c.displayName ?? c.handle ?? c.webid,
          handle:      c.handle ?? null,
          trustLevel:  c.trustLevel ? (TRUST_NL_TO_EN[c.trustLevel] ?? c.trustLevel) : null,
          tags:        c.tags ?? [],
          // 2026-05-27 — surface the contact's NKN peer address (set
          // by addContactFromQr from the scanned card) so the [DM]
          // button can target the right NKN destination instead of
          // the contact's stableId/webid.  ListItemRow forwards this
          // to buttonSpecials.startDm.
          peerAddr:    c.peerAddr ?? null,
          personKey:   c.personKey ?? null,   // what a direct message to them is sealed to
          pairCircleId: c.pairCircleId ?? null,   // the pair roster, once it exists (the row says "verbonden")
        })),
        _sync: simulateSync(),
      };
    }
    // addContact / setContactTrust / setContactTags: real returns
    // {contact} → friendly text reply.
    if ((opId === 'addContact' || opId === 'setContactTrust' || opId === 'setContactTags')
        && data.contact) {
      const c = data.contact;
      const who = c.displayName ?? c.handle ?? c.webid;
      const trustEn = c.trustLevel
        ? (TRUST_NL_TO_EN[c.trustLevel] ?? c.trustLevel) : null;
      // the trust level in the person's words (the book stores the Dutch codes `bekend` / `vertrouwd`)
      const trustSaid = c.trustLevel && TRUST_NL_TO_EN[c.trustLevel] ? tr(`circle.contacts.trust.${c.trustLevel}`) : (c.trustLevel ?? null);
      const msg = opId === 'addContact'
        ? tr('circle.contacts.added_named', { name: who })
        : opId === 'setContactTrust'
          ? tr('circle.contacts.trust_updated', { name: who, level: trustSaid ?? tr('circle.contacts.trust_cleared') })
          : `✓ Tags updated for ${who}: ${(c.tags ?? []).join(', ') || '(none)'}`;
      return {
        ok: true, message: msg, contact: { ...c, trustLevel: trustEn }, _sync: simulateSync(),
      };
    }
    // getContactShareQr: real returns {payload: 'onderling-contact://...'}
    // → record reply with the URL spelt out (user can paste into any
    // QR generator).  Canvas-rendered QR image is a follow-up.
    if (opId === 'getContactShareQr' && data.payload) {
      return {
        title:    tr('circle.contacts.share_title'),
        trust:    args?.trustOffer ?? args?.trust ?? 'bekend',
        payload:  data.payload,
        // Where the card says this person can be found — surfaced so the person sees what they hand out.
        ...(Array.isArray(data.relays) ? { relays: data.relays } : {}),
        message:  tr('circle.contacts.share_hint'),
      };
    }
    // listGroupMembers: {groupId, members: []} → chat-shell list.
    // Each member carries webid/handle/displayName/role from MemberMap.
    if (opId === 'listGroupMembers' && Array.isArray(data.members)) {
      return {
        // Preserve the RAW roster alongside the chat projection so programmatic
        // consumers (the admin panel roster, the mandate WIE picker) read the
        // full-fidelity `members` (webid/role/displayName/sealingPublicKey/…),
        // while the chat-shell list renderer reads the projected `items`. Dropping
        // `members` here silently emptied every non-chat roster consumer even
        // after the trail-derived roster (B1) started returning members.
        groupId: data.groupId,
        members: data.members,
        // The chat-shell item (shape 2) is now a PROJECTION of the ONE canonical
        // Member (kring-host), not a hand-reshape: `memberToChatItem(memberFrom(row))`.
        // Identity 5B/C — the recorded per-circle address rides through
        // `memberToChatItem` (additive; absent for pre-substrate members).
        items: data.members.map((m) => memberToChatItem(memberFrom(m))),
        _sync: simulateSync(),
      };
    }
    // getGroupRules: real returns {rules: <rules-item> | null}
    // where the item carries the structured rules under
    // source.rules (an object with rulesText + accessPolicy +
    // leavePolicy + conflictPolicy + tags etc, as written by C1).
    if (opId === 'getGroupRules') {
      if (!data || data.error) {
        return {
          title:   tr('circle.rules.title'),
          status:  'no-rules-set',
          message: tr('circle.rules.none'),
        };
      }
      const item = data.rules ?? data.item ?? data;
      // 2026-05-24 fix — when the circle was created without freeform
      // rulesText (user left the textarea blank in C1), the structured
      // rules object exists but has no `rulesText` field.  Synthesize
      // a human-readable summary from the structured fields instead of
      // emitting "shape unknown".
      const rulesObj = item?.source?.rules ?? null;
      let rulesText = rulesObj?.rulesText
        ?? item?.source?.text
        ?? item?.text
        ?? null;
      if (!rulesText && rulesObj) {
        const parts = [];
        // THE AGREEMENTS FIRST, and the rest of the question set that `circleRules.js` actually
        // defines. This summary used to list the POLICY fields only — access, leave, conflict — and
        // silently dropped `agreements`, `admission`, `leaving` and `responsibility`. The agreements
        // are the part a person reads, and the part a joiner is asked to ACCEPT, so a rules document
        // that answers without them answers with the machinery and not the meaning (F-014).
        const field = (name, value) => `${tr(`circle.rules.field.${name}`)}: ${value}`;
        if (rulesObj.purpose)        parts.push(field('purpose', rulesObj.purpose));
        if (rulesObj.agreements)     parts.push(field('agreements', rulesObj.agreements));
        if (rulesObj.admission)      parts.push(field('admission', rulesObj.admission));
        if (rulesObj.leaving)        parts.push(field('leaving', rulesObj.leaving));
        if (rulesObj.responsibility) parts.push(field('responsibility', rulesObj.responsibility));
        if (rulesObj.conflict)       parts.push(field('conflict', rulesObj.conflict));
        if (rulesObj.accessPolicy)   parts.push(field('access', rulesObj.accessPolicy));
        if (rulesObj.leavePolicy)    parts.push(field('leave_policy', rulesObj.leavePolicy));
        if (rulesObj.conflictPolicy) parts.push(field('conflict_policy', rulesObj.conflictPolicy));
        if (Array.isArray(rulesObj.tags) && rulesObj.tags.length) {
          parts.push(field('tags', rulesObj.tags.join(', ')));
        }
        rulesText = parts.length > 0
          ? parts.join('\n')
          : tr('circle.rules.defaults_apply');
      }
      if (!rulesText) {
        rulesText = tr('circle.rules.none_set');
      }
      return {
        title:   tr('circle.rules.title'),
        groupId: item?.source?.groupId ?? args?.groupId ?? '(unknown)',
        rules:   rulesText,
        addedAt: item?.addedAt ? new Date(item.addedAt).toISOString() : null,
        // The STRUCTURED document alongside the rendered text — additive, so every consumer reading
        // `rules` keeps working, and anything that needs a field rather than a paragraph (a joiner
        // being asked to accept, a screen showing one section) can reach it without re-parsing prose.
        ...(rulesObj ? { doc: rulesObj, version: item?.source?.version ?? rulesObj.version ?? null } : {}),
      };
    }
    // leaveGroup: real returns {ok} or {error}. Confirm-gated
    // above; when invoked for real, friendly text.
    if (opId === 'leaveGroup' && data.ok) {
      // Forget the left circle's no-pod sync peers (stops stale-peer boot HI-pings).
      clearCirclePeers(circleArg(args)).catch(() => {});
      return {
        ok: true,
        message: tr('circle.groups.left'),
        _sync: simulateSync(),
      };
    }
    // Default: pass through.
    return data;
  }

  // 5.8 — host-injected `LlmClient` providers, surfaced as-is.  Downstream
  // consumers pair the per-circle policy with `selectLlmClient(policy, agent.
  // llmProviders)`; the realAgent itself doesn't call .invoke() — it just
  // makes the seam available.  Defaults to `{}` so callers can read
  // `agent.llmProviders.local` without a null guard.
  const llmProviders = (opts.llmProviders && typeof opts.llmProviders === 'object')
    ? opts.llmProviders
    : {};

  // G7 — turn on live presence now that `_listMyKnownCircles` + the roster invoke exist. Idempotent.
  _enableReachabilityOracle();

  // The personal history mirror (the sealed follower sink) — param-gated, ON by default (runs only with a pod session). When the
  // person has turned `history.mirror` on AND the shell can reach a backend (`opts.provisionHistoryMirror`,
  // the settings-medium pattern), the device log mirrors outward as sealed batches plus a snapshot head.
  // Sealed to the SAME seal-to-self strategy settings use — identical across the user's enrolled devices,
  // re-derived by the phrase ceremony. `historyMirrorSync` reconciles the running state with the switch:
  // the boot kicks it once, and a LIVE set-param of the switch kicks it again (the callSkill params branch),
  // so flipping it on starts following immediately — no reboot. Serialized; failures never touch boot.
  // THE RESTORE'S READ OF ITS HISTORY, and what it answered (read / empty / failed). Read, the tail landed too, lifts the
  // restore's hold (a statement is chained from the real heads only once every head is here); empty lifts it; failed
  // keeps it, and the read is tried again on a growing interval (`hydrateRetryLater`), so a pod that comes back
  // lifts the hold in the same start.
  const hydrateFrom = async (source) => {
    const r = await hydrateHistory({
      source,
      eventLog:     opts.deviceLog,
      recencyDays:  Number(paramsService.register.valueOf(HISTORY_RECENCY_DAYS_KEY)) || 30,
      maxPerCircle: Number(paramsService.register.valueOf(HISTORY_RECENCY_MAX_KEY)) || 500,
      // THE RESTORE IS AN ARRIVAL: every signed lane's statements are checked before they land.
      admit: restoreCheckFor([membershipRail, itemsRail, chatRail, keyRail, grantsRail, governanceRail]),
    });
    if (typeof console !== 'undefined') console.info(`[history-restore] ${r.answer}: recent window live: ${r.recent} entries (tail follows)`);
    if (r.answer === 'read') {
      try { await r.tailDone; } catch { /* logged inside */ }
    }
    // Marked only when the pod gave something back: a read of nothing (a pod not listed yet, a history written
    // later by another device) is tried again at the next start. The phone's founder restore read 0 once and
    // was then never tried again.
    if (r.hydratedIds.size > 0) {
      try { await hostVault.set(HISTORY_HYDRATED_KEY, JSON.stringify({ at: new Date().toISOString(), recent: r.recent })); }
      catch { /* the next start hydrates again: idempotent */ }
    }
    restoreHold.answer(r.answer);
    return r;
  };
  const hydrateRetry = { timer: null, delay: 0, source: null };
  hydrateAgainNow = () => {
    const source = hydrateRetry.source;
    if (!source || !restoreHold.status().held) return;
    if (hydrateRetry.timer) { clearTimeout(hydrateRetry.timer); hydrateRetry.timer = null; }
    hydrateFrom(source).then((r) => { if (r.answer === 'failed') hydrateRetryLater(source); }, () => hydrateRetryLater(source));
  };
  const hydrateRetryLater = (source) => {
    hydrateRetry.source = source;
    if (hydrateRetry.timer || !restoreHold.status().held) return;
    const first = Number(opts.podSessionRetryMs ?? paramsService.register.valueOf('pod.sessionRetryMs')) || 15_000;
    hydrateRetry.delay = hydrateRetry.delay ? Math.min(hydrateRetry.delay * 2, POD_DOOR_RETRY_CAP_MS) : first;
    hydrateRetry.timer = setTimeout(() => {
      hydrateRetry.timer = null;
      hydrateFrom(source).then((r) => { if (r.answer === 'failed') hydrateRetryLater(source); }, () => hydrateRetryLater(source));
    }, hydrateRetry.delay);
    hydrateRetry.timer?.unref?.();
  };
  historyMirrorSync = () => {
    if (typeof opts.provisionHistoryMirror !== 'function' || !opts.deviceLog) return Promise.resolve();
    historyMirrorOp = historyMirrorOp.then(async () => {
      const want = paramsService.register.valueOf(HISTORY_MIRROR_PARAM_KEY) === true;
      if (!want) {
        if (historyMirror) {
          const m = historyMirror;
          historyMirror = null;
          await m.stop();   // one final flush — nothing buffered is lost by turning it off
          if (typeof console !== 'undefined') console.info('[history-mirror] stopped (switch off)');
        }
        return;
      }
      if (historyMirror) return;   // already following
      try {
        const strategy = recoverySealStrategy();
        const source = strategy ? withinPodSpace(await opts.provisionHistoryMirror(strategy), ownPodSpace) : null;
        if (!source) return;
        // INSTANT RESTORE (the ladder): hydrate the mirror back FIRST (recent window per circle, then the
        // tail in background), so a device that signed in with the phrase opens its conversations live.
        // ONCE PER DEVICE, by this device's own mark, not by an empty log: anything the person did before
        // the pod door opened (a relay address set, a language picked) wrote an entry, and "only into an
        // empty log" then skipped the whole restore, silently. Idempotent by entry id, so a lived-in log
        // loses nothing; the mark is set only after a hydrate that ran, so a failed one is tried again.
        let skip = null;
        let hydratedBefore = false;
        try { hydratedBefore = (await hostVault.get(HISTORY_HYDRATED_KEY)) != null; } catch { hydratedBefore = false; }
        if (hydratedBefore) restoreHold.answer('read');   // an earlier start of this restore read it
        else {
          const r = await hydrateFrom(source);
          skip = r.hydratedIds;
          // the restore's hold hears the answer; a failed read is read again, so the hold lifts without a restart
          if (r.answer === 'failed') hydrateRetryLater(source);
        }
        // The SINK: this device's own lane (what restore hydrated stays out of it — it already
        // lives in the lane it came from).
        const m = createHistoryMirror({
          eventLog: opts.deviceLog,
          source,
          laneId: custody.deviceId ?? enrolledDevice?.deviceId ?? 'root',
          skip,
          // The snapshot head: the registry rows (circles, key refs, delegations — structure the log
          // does not derive). Settings ride their own pod-sync; the head does not duplicate them.
          snapshot: async () => ({ registry: (await agentsRegistryRef?.list?.()) ?? [] }),
        });
        await m.start();
        historyMirror = m;
        if (typeof console !== 'undefined') console.info('[history-mirror] following the device log (sealed)');
      } catch (err) {
        if (typeof console !== 'undefined') console.warn('[history-mirror] not started:', err?.message ?? err);
      }
    }).catch(() => { /* serialized chain must never wedge */ });
    return historyMirrorOp;
  };

  // The VIEW LANES (remote surface reads — "the addressed editions"): one partial, sealed lane
  // per view holding a read grant. The lane's filter is the grant's sections; its seal is the
  // owner's strategy WIDENED to that view's key (`sealStrategyForRecipients`), so the view opens
  // its own lane and nothing else — the seal is the gate, on any host. Runs on the same
  // serialized chain as the main mirror and under the same switch: mirror off → all view lanes
  // stop (a read grant then waits, recorded but inert, until the mirror runs again). Revoking a
  // view stops WRITING its lane — every batch after the revoke simply never exists for it, the
  // subscription-stopped semantics the sitting ratified.
  viewLanesSync = () => {
    if (typeof opts.provisionHistoryMirror !== 'function' || !opts.deviceLog) return Promise.resolve();
    historyMirrorOp = historyMirrorOp.then(async () => {
      const mirrorOn = paramsService.register.valueOf(HISTORY_MIRROR_PARAM_KEY) === true;
      const wanted = mirrorOn ? surfaceGrants.readGrants() : [];
      const wantedBy = new Map(wanted.map((w) => [w.viewPubKey, w]));
      // Stop lanes whose grant is gone, or whose sections changed (a re-grant rewires the filter).
      for (const [key, running] of [...viewLaneMirrors]) {
        const w = wantedBy.get(key);
        if (w && JSON.stringify(w.reads) === running.readsKey) continue;
        viewLaneMirrors.delete(key);
        await running.mirror.stop();
      }
      // Start lanes for grants not yet running. Backfill is the sink's own: a fresh lane mirrors
      // every live entry passing the filter — the grant-time backfill, no extra machinery.
      for (const w of wanted) {
        if (viewLaneMirrors.has(w.viewPubKey)) continue;
        try {
          const strategy = sealStrategyForRecipients(chatId, [w.viewPubKey]);
          // NOT in the owner's space: the connection pulls this lane from the pod by its path and cannot compute that space
          const source = strategy ? await opts.provisionHistoryMirror(strategy) : null;
          if (!source) continue;
          const mirror = createHistoryMirror({
            eventLog: opts.deviceLog,
            source,
            laneId: w.laneId,
            filter: compileReadFilter(w.reads),
            // The CONTENTLESS re-pull nudge, per durable flush: lane id only, best-effort over
            // the reliable peer choke (hold-forward — an offline view gets it on reconnect).
            // Tests inject `opts.surfaceNudge`; production sends to the view's own address.
            onFlush: ({ laneId }) => {
              try {
                const send = opts.surfaceNudge
                  ?? ((viewPubKey, lane) => peerSend(viewPubKey, { subtype: SURFACE_NUDGE_SUBTYPE, laneId: lane }, { guarantee: 'hold-forward' }));
                Promise.resolve(send(w.viewPubKey, laneId)).catch(() => { /* the lane is the truth; the nudge is best-effort */ });
              } catch { /* best-effort */ }
            },
          });
          await mirror.start();
          viewLaneMirrors.set(w.viewPubKey, { mirror, readsKey: JSON.stringify(w.reads) });
        } catch (err) {
          if (typeof console !== 'undefined') console.warn('[view-lane] not started:', err?.message ?? err);
        }
      }
    }).catch(() => { /* serialized chain must never wedge */ });
    return historyMirrorOp;
  };
  historyMirrorSync();
  viewLanesSync();

  // The persisted TRANSPORT MODE is applied at boot from the register (device scope). Before the
  // consolidation the mode lived in three write-only homes and nothing read any of them back — a
  // restart silently reset every device. Applied ONLY when it differs from the declared default:
  // the register cannot distinguish "never chosen" from "chose the default", and force-applying
  // the default would narrow a router that the relay-connect path deliberately widens to 'both'
  // (the mode is advisory against that upgrade; an explicit set-param always applies live).
  try {
    const bootMode = paramsService.register.valueOf('transport.mode');
    if (TRANSPORT_MODES.includes(bootMode)
        && bootMode !== paramsService.register.defaultOf?.('transport.mode')) {
      sa.setTransportMode?.(bootMode);
    }
  } catch { /* the default stands */ }

  // the kept Nearby conversations' window, as the person set it
  try { opts.deviceLog?.setRetention?.({ room: roomRetentionMs(paramsService.register.valueOf(KEEP_DAYS_KEY)) }); } catch { /* the default stands */ }
  try { opts.deviceLog?.setRetention?.({ own: ownRetentionMs(paramsService.register.valueOf(OWN_KEEP_WEEKS_KEY)) }); } catch { /* the default stands */ }

  // THE A2A SURFACE — the declared ops, projected onto the agent peers can reach (2026-08-19).
  //
  // An agent could already invoke another agent's skill over A2A, with capability tokens and revocation,
  // and this app already does it in-process. What was missing was narrow: no manifest op was ever
  // REGISTERED as a kernel skill, so that path could not reach the waist. `renderA2A` is the projection
  // that closes it — the same declaration that becomes chat tools and slash commands becomes the ops
  // another agent may call, gated by the engine composed above.
  //
  // Registration is per-op (`app.opId`), so a CapabilityToken for one op cannot name another — the
  // existing token scoping does the work, with nothing new invented. Ops that must never be delegated
  // are `policy: 'never'` and refuse before a token is even read: a UI that simply did not offer them
  // was a convention, and a different client would have asked anyway.
  //
  // Inert without `a2aManifests` — the SHELLS own manifest composition, so they pass the list they
  // already build. Nothing is exposed to a peer until one does.
  if (Array.isArray(opts.a2aManifests) && opts.a2aManifests.length) {
    try {
      const { renderA2A } = await import('@onderling/app-manifest');
      const skills = renderA2A(opts.a2aManifests, { callSkill });
      for (const def of skills) chatAgent.skills.register(def.id, def.handler, def);
      console.info(`[a2a] ${skills.length} declared ops exposed to peers (token-gated)`);
    } catch (e) {
      // Never break boot over a surface nobody has asked for yet — but say so, because a silently
      // missing A2A surface looks exactly like a working one from the outside.
      console.warn('[a2a] surface NOT exposed:', e?.message ?? e);
    }
  }

  const api = {
    // The in-process agents' PUBLIC keys, read-only — for checks that none of them is the root's or the chat's.
    // Each agent's CURRENT identity key (an identity can be swapped in place while its bus address stays).
    inProcessPubKeys: () => {
      const keyOf = (a) => a?.identity?.pubKey ?? a?.bundle?.agent?.identity?.pubKey ?? a?.agent?.identity?.pubKey ?? a?.address ?? null;
      return { host: keyOf(hostAgent), tasks: keyOf(tasksCircle), pinboard: keyOf(pinboardAgent) };
    },
    // Each in-process layer's sender authorization, read-only — for the check that none accepts by absence.
    inProcessAuthorization: () => {
      const layerOf = (a) => a?.security ?? a?.bundle?.agent?.security ?? a?.agent?.security ?? null;
      const stat = (a) => { const l = layerOf(a); return l ? { installed: l.hasSenderAuthorizer, byAbsence: l.senderAuthorizationsByAbsence, refused: l.refusedUnauthorizedSenders } : null; };
      return { host: stat(hostAgent), tasks: stat(tasksCircle?.agent), pinboard: stat(pinboardAgent?.bundle?.agent) };
    },
    // Each in-process agent's own key, read-only — for the check that none of them is ever on the wire or on a card.
    inProcessAddresses: () => ({
      host: hostAgent?.address ?? null, tasks: tasksCircle?.agent?.address ?? null,
      pinboard: pinboardAgent?.bundle?.agent?.identity?.pubKey ?? pinboardAgent?.address ?? null,
    }),
    // The skill ids each in-process agent registers, read-only — for the check that one op has one owner.
    inProcessSkillIds: () => {
      const idsOf = (a) => (a?.skills?.all?.() ?? []).map((d) => d.id).sort();
      // tasks registers on the host (one agent per person): the host's ids are tasks' too
      return {
        host: idsOf(hostAgent), pinboard: idsOf(pinboardAgent?.bundle?.agent),
      };
    },
    // Part G — the REAL household app manifest (item/task vocab) is now the
    // catalogue source of truth for the household surface.  (The mock manifest
    // + createMockHouseholdAgent stay in mockAgent.js as a test fixture.)
    manifest: householdManifest,
    // THE OUTER WAIST: what the shells and the doors reach. The person's own acts are recorded HERE, once per act
    // (`recordOwnAction`: the owner's writes, and the reads a door says they asked for), never at the inner `callSkill`,
    // which this agent also calls for itself many times over. The record follows the person's switch.
    callSkill: async (appOrigin, opId, args, ctx = {}) => {
      const record = (result, threw, error = null) => recordOwnAction({
        deviceLog: opts.deviceLog, enabled: paramsService.register.valueOf(OWN_RECORD_KEY) !== false,
        app: appOrigin, op: opId, args, ctx, result, threw, error, manifests: allManifests(),
      });
      // after a restart-required result nothing writes as the former self, whichever surface asks (restartRequired.js)
      const stopped = restartRefusal(restartState, allManifests(), appOrigin, opId);
      if (stopped) { record(stopped, false); return stopped; }
      // a person's act that writes in a circle asks that circle's capability set HERE, where no tap can walk around it
      // (L1042; the shell hands in only its stores, `circleCapabilityInputs`); refused, it is recorded as refused
      const refusal = await circleActRefusal({
        app: appOrigin, op: opId, args, ctx, manifests: allManifests(),
        activeCircle: getActiveHouseholdCircleId, inputs: opts.circleCapabilityInputs ?? null,
      });
      if (refusal) { const refused = { ok: false, code: refusal.code, error: refusal.code, refusal }; record(refused, false); return refused; }
      let result;
      try { result = await callSkill(appOrigin, opId, args, ctx); } catch (err) { record(null, true, err); throw err; }
      record(result, false);
      // this process is now the device's former self: the shells stop (restartRequired.js)
      if (asksRestart(result)) restartState.set(`${appOrigin}.${opId}`);
      return result;
    },
    /** Has an op's result asked for a restart in this process? (restartRequired.js) A screen mounted later asks this. */
    restartRequired: () => restartState.required,
    /**
     * THE INVITE'S NKN ADDRESS (decision 2026-12-03): the NKN address of the persona that admins `circleId`, from its own
     * seed, asked by the shared invite code (no shell computes it). An invite made with no connection point keeps NKN on
     * for that persona until the invite ends (`until`, the code's own end; one with none is held a week) and says so
     * (`keptOn`, the admin is told). The address rides only while the reader says on, and never past the publication lock.
     * @returns {Promise<{nknAddr: string|null, keptOn: boolean}>}
     */
    inviteNkn: async ({ circleId, inviteId, until = null, noConnectionPoint = false } = {}) => {
      const pid = circlePersonas.get(circleId) ?? primaryId;
      const lock = opts.shareNknAddress ?? (() => paramsService.register.valueOf(SHARE_NKN_ADDRESS_PARAM_KEY) !== false);
      let addr = null;
      try { const seed = personaNknSeed(personaOf(circleId)); addr = seed ? shareableAddress(nknAddressOfSeed(seed), lock) : null; } catch { addr = null; }
      if (!addr) return { nknAddr: null, keptOn: false };
      const store = opts.nknChoices;
      let keptOn = false;
      if (noConnectionPoint && typeof store?.setInvite === 'function' && typeof inviteId === 'string' && inviteId) {
        const end = Number.isFinite(until) ? until : nknChoiceFrom('week').until;
        if (end > Date.now()) {
          try { await store.setInvite(pid, inviteId, end, circleId); keptOn = true; } catch { keptOn = false; }
          // not awaited: nothing a person does waits on NKN (a real start takes minutes); the choice is stored, the
          // reader below says on, and the client comes up in its own time
          if (keptOn) nknFollow?.refresh().catch(() => {});
        }
      }
      let choices = null;
      try { choices = typeof store?.read === 'function' ? await store.read() : null; } catch { choices = null; }
      return { nknAddr: isNknOnForPersona({ personaId: pid, choices }).on ? addr : null, keptOn };
    },
    /** The shell's stop: `fn` is called once when a restart is required (at once if it already is). Returns an unsubscribe. */
    onRestartRequired: (fn) => restartState.on(fn),
    // The person's own record, for My data (ownActions.js): the rows, one file to save, and the wipe (this kind only).
    ownActionRows: () => ownActionRows(opts.deviceLog),
    exportOwnActions: () => ownActionsExport(ownActionRows(opts.deviceLog)),
    wipeOwnActions: () => (typeof opts.deviceLog?.dropKind === 'function' ? opts.deviceLog.dropKind(OWN_ACTION_KIND) : 0),
    // What no op shows, noted in the person's own record by the door that knows it (the "+": a proposal declined, a
    // line placed nowhere; ownActions.js `noteOwnOutcome`), under the same switch as the acts the waist records.
    noteOwnAct: (e = {}) => noteOwnOutcome({
      ...e, deviceLog: opts.deviceLog, enabled: paramsService.register.valueOf(OWN_RECORD_KEY) !== false,
    }),
    // #36 — a consumer's read of a registered param's LIVE value (sync, from the hydrated register), e.g. the
    // retention window. Reads only; writes go through callSkill('params','set-param',…).
    getParamValue: (key) => paramsService.register.valueOf(key),
    /** The history mirror's live status for the my-data surface (null = not running on this boot; `needsPhrase` = this
     *  device has no recovery seal yet, so it cannot run until a phrase step hands it one). */
    historyMirrorStatus: () => historyMirror?.status?.() ?? (recoverySealIdentity ? null : { needsPhrase: true }),
    /** Does this device hold the person's recovery seal? Without it, nothing sealed to the person syncs from here: the
     *  backups stay local and its own lanes carry nothing — My data says how to get it (the phrase, once). */
    hasRecoverySeal: () => Boolean(recoverySealIdentity),
    /** One-shot sealed export of the whole live device log — "mirror to a file", the same sink and
     *  the same seal; `archiveSource` + `hydrateHistory` open it again on any future install. */
    exportHistoryArchive: async () => {
      if (!opts.deviceLog) throw new Error('no device log on this composition');
      const strategy = recoverySealStrategy();
      if (!strategy) throw new Error('no-recovery-seal');
      return exportHistoryArchive({
        eventLog: opts.deviceLog,
        strategy,
        snapshot: async () => ({ registry: (await agentsRegistryRef?.list?.()) ?? [] }),
      });
    },
    /** The live grants-lane entry a surface token belongs to, or null (an allow-list answer; see `surfaceGrants`). */
    surfaceTokenEntry: async (tokenId) => { await surfaceGrantsReady; return surfaceGrants.activeEntryOf(tokenId); },
    /** Resolves once the durable surface registry has loaded (grants are refused until then). */
    surfaceGrantsReady: () => surfaceGrantsReady,
    /** The circle's VERIFIED membership statement bodies (the Decisions view counts the joins since a proposal from them). */
    membershipBodies: async (circleId) => { try { return (await membershipRail?.readVerifiedBodies?.(circleId))?.bodies ?? []; } catch { return []; } },
    llmProviders,
    // host-injected claim router; called after every successful
    // claimTask.  Hosts wire `makeAfterClaimHook` here once the agent +
    // override store are both available.
    setAfterClaimHook(fn) { claimRouterRef.hook = typeof fn === 'function' ? fn : null; },
    // L3 — reset/state operate on the wired per-circle CircleItemStore (the live household data).
    // `reset()` wipes every open item + reseeds the demo items on a demo boot; `state()` returns the current open items.
    async reset() {
      const store = householdService.stores.getStore(homeCircleId);
      const open = await householdApp.listOpen(store, {});
      for (const it of open) {
        try { await store.delete(it.id); } catch { /* defensive */ }
      }
      if (seedDemoData && opts.seedHousehold !== false) await seedDemoHousehold(store, householdApp.addItem);
    },
    async state() {
      try { return await householdApp.listOpen(householdService.stores.getStore(homeCircleId), {}); }
      catch { return []; }
    },
    meta: {
      hostAddress: hostAgent.address,
      chatAddress: chatAgent.address,
      transport:   'internal',
    },
    // agents — the ISSUER-side TokenRegistry backing grantAgent/revokeAgent/
    // revokeGrant (issue → store; revoke → isRevoked flips true).  null when the
    // token wiring fell back to registry-only mode.  Tests + admin surfaces
    // consult `isRevoked(tokenId)` here.
    agentsTokenRegistry,
    // v0.7. — caller wires the pod-writer on sign-in / clears on
    // sign-out so calendar's .ics feed writes-through to the user's
    // pod under <pod>/onderling/calendar/feed.ics.
    // N5 — caller wires the folio Drive's real-pod source on sign-in
    // (a PodClient + container) / clears on sign-out.  Lights up the
    // "My pod" toggle in the circle Folio browser.  Pass null to detach.
    setFolioPodSource: (src) => folioAgent.setPodSource?.(src) ?? null,
    // 52.25 — wire the `/zoek` semantic embedder from the ACTIVE circle's
    // embed policy (embedTool ?? llmTool). The circle shell resolves the
    // embedder (`resolveCircleEmbedder`) and calls this on circle switch /
    // settings change; pass null (policy 'off' / unconfigured) to revert
    // `/zoek` to lexical-only. Rebuilds the note index on the next `/zoek`
    // when the embedder identity changes.
    setFolioNoteEmbedder: (e) => folioAgent.setNoteEmbedder?.(e) ?? null,
    // S6.4 — subscribe to events the inner pinboard agent emits (e.g.
    // 'pinboard:attachment-fetched' when a recipient's requested attachment bytes
    // arrive over the 1:1 channel). The pinboard agent extends core.Emitter
    // (on/off). Returns an unsubscribe fn; a no-op when pinboard isn't composed.
    onPinboardEvent: (event, handler) => {
      const a = pinboardAgent?.bundle?.agent;
      if (!a || typeof a.on !== 'function' || typeof handler !== 'function') return () => {};
      a.on(event, handler);
      return () => { try { a.off?.(event, handler); } catch { /* defensive */ } };
    },
    // Expose identity info for /me + /pod-status.  pubKeys are stable
    // across refreshes because identity is persisted to VaultLocalStorage.
    identity: {
      host: { pubKey: hostId.pubKey, stableId: hostId.stableId },
      chat: { pubKey: chatId.pubKey, stableId: chatId.stableId },
    },
    /** A household bot's identity-link offer, made by this device (`/koppel`) — `{offer, nonce, root}`, or null. */
    signLinkOffer,
    /**
     * The proof a turn to a household bot the person's identity is linked to carries: THIS device's statement over
     * exactly that turn (its words, its message id) — the bot accepts it as the person only by it. Null for anyone else
     * (a statement names this device's root and id, which no other contact is shown). The contact channel's `authFor`.
     * @param {string} peerAddr
     * @param {{text: string, messageId: string}} turn
     */
    linkedTurnAuth: async (peerAddr, { text, messageId } = {}) => {
      // signed as the self the bot is filed under — a persona's delegation for a persona's bot, never the general one
      const pid = await selfOfContactAt(peerAddr);
      const statement = () => deviceStatementFor(STATEMENT_DOMAINS.IDENTITY_LINK, peerAddr, LINK_OPS.TURN, { text, messageId }, { pid });
      // an agent this person admitted themselves WITH (linked, or admitted by its card's code): every turn is signed
      if (await isLinkedBot(peerAddr)) return statement();
      // the admission itself: the person typed `/start <code>` to a contact whose card says it is a bot — their own act,
      // the one turn to a not-yet-admitted contact that carries a statement; this device then waits for the bot's word
      if (ADMISSION_TURN.test(String(text ?? '').trim()) && await claimsBot(peerAddr)) {
        identityLinks.expectAdmission(peerAddr);
        return statement();
      }
      return null;
    },
    /** The person's identity links: the offer's view, the bot's statement → a contact row (every shell spreads `handlers`). */
    identityLinks,
    /** Whether this install is an ENROLLED device (a delegation under the owner root) — read by a
     *  headless operator command that must refuse to enrol an install twice. */
    // ENROLLED means "by a ceremony" — the delegation the first device mints for itself at first boot (2026-09-16) does
    // not make it an enrolled device: the runner's `--enrol` and the add-a-device flows still apply to it.
    isEnrolledDevice: () => !!enrolledDevice && enrolledDevice.selfMinted !== true,

    /** Whether this device knows a wire key (own devices, shared circles, contacts) — the wire gate's question, asked
     *  by a door too (a function profile's inbox lets a known peer past its stranger budgets). */
    isKnownPeer: (key) => (isKnownPeerRef.current ? isKnownPeerRef.current(key) : false),
    /**
     * The contact channel's DOOR (Frits 2026-11-12): a first message from someone this person did not choose is held as
     * a message request. `policy()` is the persona's own (`firstMessages` on its profile record: 'request', or 'open' =
     * anyone may write within the stranger budgets; absent, a function profile's is open and a person's is request: the
     * persona IS the policy, a bot is one whose door is open); `isKnown(key)` is the wire gate's known (own devices,
     * circle co-members, contacts); `hold(turn)` keeps the turn on the sender's request (pinboard, the own-devices
     * store). The shells hand it to `createContactThreadChannel` as it is.
     */
    // did the person KEEP this address (a non-hidden contact, or a contact's other device through the identity link)?
    // The delivery receipt asks it before answering anyone (the contact channel's `isKept`).
    isKeptContact: async (address) => !!(await keptContactOf(address)),
    // is this address a member of THAT circle, on this device's own roster? (a circle's broadcast to my person address
    // is not authorized by the wire; the receiver asks this). Fails closed: a circle I am not in has no roster here.
    isMemberOf: async (circleId, address) => {
      if (typeof circleId !== 'string' || !circleId || typeof address !== 'string' || !address) return false;
      let rows = [];
      try { rows = (await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? []; } catch { rows = []; }
      return !!rosterRowNaming(rows, [address, (() => { try { return sa.resolver?.pubKeyForAddr?.(address) ?? null; } catch { return null; } })()].filter(Boolean));
    },
    // is this address one of this person's own devices (this one, or a sibling on any self's device list)?
    isOwnDevice: async (address) => {
      if (typeof address !== 'string' || !address) return false;
      try { if (isOwnAddress(address)) return true; } catch { /* below */ }
      const rows = (await Promise.all([...personas.keys()].map((pid) => deviceSiblingRowsOf(pid).catch(() => [])))).flat();
      return rows.some((d) => d?.address === address);
    },
    messageRequests: Object.freeze({
      // BLOCKED (Frits 2026-11-12: a block is about direct contact): on the block list by this address or any address the
      // resolver binds to the same person. Asked FIRST by the direct doors and by a direct send; never by circle traffic.
      isBlocked: async (addr) => { try { return typeof addr === 'string' && !!addr && (await sa.mute?.covers?.(addr)) === true; } catch { return false; } },
      // `to`: the address the turn arrived on, which names the persona it is for (the self whose identity answers there)
      // FAIL CLOSED: an address that names none of my personas by its own identity (or none) is 'request', never the
      // primary's policy, so a device whose primary is open does not let on a turn it cannot place
      policy: async (to = null) => {
        const pid = await personaOwningAny(to);
        if (!pid) return 'request';
        try { return firstMessagesOf(await agentsRegistryRef?.lookup?.(pid)); } catch { return 'request'; }
      },
      isKnown: (key) => (isKnownDirectRef.current ? isKnownDirectRef.current(key) : false),
      // A MEMBER OF ONE OF THIS PERSONA'S CIRCLES (the address the turn arrived on names the persona), seen on this
      // device's own roster, and the persona lets its circle members write first. Fails closed: no persona, no.
      isMember: async ({ contactId = null, fromAddr = null, to = null } = {}) => {
        const pid = await personaOwningAny(to);
        if (!pid) return false;
        try { if (!circleMembersMayWriteOf(await agentsRegistryRef?.lookup?.(pid))) return false; } catch { return false; }
        return !!(await coMemberRowOf(pid, [fromAddr, contactId]));
      },
      // THE SAME MEMBER, WHATEVER THE SWITCH SAYS: a member of one of this persona's circles who may NOT write first (the
      // person switched it off after they wrote, never having answered): the door holds their turn as a request without a
      // card, showing the name they have in the circle (Fable's ruling, 2026-11-14). Null for anyone else.
      coMember: async ({ contactId = null, fromAddr = null, to = null } = {}) => {
        const pid = await personaOwningAny(to);
        if (!pid) return null;
        const row = await coMemberRowOf(pid, [fromAddr, contactId]);
        if (!row) return null;
        const name = [row.displayName, row.name, row.handle].find((v) => typeof v === 'string' && v.trim()) ?? null;
        return { name: name ? name.trim() : null };
      },
      // a hold the door's first call refused, written through the refusal log (the door then holds it anyway)
      refusal: (reason) => processRefusalLog().note({ tag: 'door', lane: 'contact', check: 'message-request', reason }),
      // A SHARED LINK'S FIRST OPENER (L806): a turn carrying a link's token, addressed to the persona that minted it, uses
      // the link (a first-wins claim between my devices); a later turn of the same opener is let on while the link's
      // use names them. Fails closed: no persona, no.
      useLink: async ({ token, by, to = null, card = null } = {}) => {
        const pid = await personaOwningAny(to);
        if (!pid) return { ok: false, reason: 'no-persona' };
        const general = pid === primaryId || pid === profileIdOf(null);
        return (await callSkill('pinboard', 'useSharedCard', { token, by, ...(card ? { card } : {}), ...(general ? {} : { persona: pid }) })) ?? { ok: false, reason: 'no-answer' };
      },
      letOnByLink: async ({ by, to = null } = {}) => {
        const pid = await personaOwningAny(to);
        if (!pid || typeof by !== 'string' || !by) return false;
        const general = pid === primaryId || pid === profileIdOf(null);
        const links = (await callSkill('pinboard', 'listSharedCards', general ? {} : { persona: pid }))?.links ?? [];
        return links.some((l) => l?.usedBy === by);
      },
      // THE OPENER'S SIDE: the token a contact row kept (it came from a shared link), for the first turn to them, and its
      // clearing once that turn left
      linkTokenFor: async (peerAddr) => (await keptContactOf(peerAddr))?.row?.linkToken ?? null,
      linkTokenSent: async (peerAddr) => {
        const webid = (await keptContactOf(peerAddr))?.row?.webid ?? null;
        if (webid) await callSkill('pinboard', 'clearContactLinkToken', { webid });
      },
      // filed under the persona the turn was written to (its `to`), never another
      hold: async ({ to = null, ...turn } = {}) => {
        const pid = await personaOfOwnAddress(to);
        const args = (pid === primaryId || pid === profileIdOf(null)) ? turn : { ...turn, persona: pid };
        return (await callSkill('pinboard', 'holdMessageRequest', args)) ?? { held: false, reason: 'no-answer' };
      },
    }),
    // Cross-peer state (delegates to sa.peer).  Same surface main.js
    // already consumes: peer.address / peer.status / peer.error.
    peer: sa.peer,

    // A1 (2026-05-23) — second cross-peer transport: WebSocket relay.
    // Symmetric to .peer; main.js + the /set-relay slash use these.
    relay: sa.relay,
    // Every relay this device is on — the primary plus the relays its circles ride (2026-09-08). The host
    // registers per-circle addresses on each, scoped, through `registerCircleAddressesOnRelays`.
    relays: sa.relays,
    /**
     * A contact card's point as the add-contact screen names it, before the contact is added (`cardPointOnAddSheet`):
     * read against the relays this device rides as its own and the same boot option the send reads, so the screen and
     * the first message cannot disagree about which point is used.
     */
    cardPointFor(points) {
      let ridden = [];
      try { ridden = ownRelaySockets(sa.relays?.list?.() ?? []).map((r) => r?.url).filter(Boolean); } catch { ridden = []; }
      return cardPointOnAddSheet({ points, ridden, same: samePoint, cardPointsMayBeLocal: opts.cardPointsMayBeLocal === true });
    },
    /**
     * Whether the card's point answers, tried right AFTER the contact is added (the add is the approval): this device
     * comes beside it the way the first message would, held for that contact only, so a dead address shows before the
     * first message and a live one is already open for it. A point this device rides is only read; one left out as
     * local is not dialled. `answers`: true, false, or null when nothing was tried.
     * @returns {Promise<{point: object|null, answers: boolean|null}>}
     */
    async cardPointAnswers(points) {
      const point = api.cardPointFor(points);
      if (!point || point.state === 'local') return { point, answers: null };
      try { return { point, answers: (await sa.relays.add(point.url, { awaitReady: true, forContact: true }))?.connected === true }; }
      catch { return { point, answers: false }; }
    },
    /**
     * Be on ONE MORE relay — the one an invite names, or one a circle recorded. The primary stays what it
     * is: a join used to swap the device's relay for the circle's, so the person was then on the new one
     * and off their own. `awaitReady` for a caller about to send over it (the join's redeem).
     */
    async addRelay(url, { awaitReady = true } = {}) {
      if (typeof url !== 'string' || !url) return { ok: false, error: 'no-url' };
      try {
        const entry = await sa.relays.add(url, { awaitReady });
        return { ok: true, url, connected: entry.connected === true, primary: entry.primary === true };
      } catch (err) {
        return { ok: false, url, error: err?.message ?? String(err) };
      }
    },

    // T5.2d — secure-mesh seams (the unified secure-mesh factory's surface).
    // Lets a shell inject a RUNTIME-built transport (e.g. basis-mobile's
    // mDNS, which needs the agent's identity so it can't go through the
    // construction-time `meshTransports` opt) — security-wrapped + on the
    // unified router — and drive WebRTC rendezvous. connectPeerTransport below
    // calls enableSecureRendezvous for the common case; these stay exposed for
    // the Nearby/mDNS path + diagnostics.
    addSecureTransport:     sa.addSecureTransport,
    /** The roster-read window at the pinboard waist; a shell that lands a membership statement outside the waist clears it here. */
    rosterReads,
    removeSecureTransport:  sa.removeSecureTransport,
    enableSecureRendezvous: sa.enableSecureRendezvous,
    upgradeToRendezvous:    sa.upgradeToRendezvous,
    isRendezvousActive:     sa.isRendezvousActive,

    // OBJ-2 (S1c) — household no-pod sync roster. Fed two ways: the circle-membership
    // feed (listGroupRoster) AND the in-app "paired devices" screen. Both land here;
    // add/remove persist the manual pairings (see HOUSEHOLD_PEERS_KEY) so they survive a
    // reload. Inert until peers are added. Returns the resulting roster for the UI.
    // OBJ-2 Phase 6 — peer ops are PER-CIRCLE. `(circleId, pubKey)`; a legacy 1-arg `(pubKey)` call
    // scopes to the active circle (the paired-devices screen pairs the open circle). Each circle's
    // mirror has its own roster — pairing circle A never fans A's items to a B-only device.
    addCirclePeer:    async (circleId, pubKey) => {
      if (pubKey === undefined) { pubKey = circleId; circleId = resolveCircleId({}); }
      const id = (typeof circleId === 'string' && circleId) ? circleId : 'household';
      const mirror = await ensureCircleMirror(id);
      const fresh = isNewCirclePeer(id, pubKey);
      await mirror.addPeer(pubKey); await persistCirclePeers(id);
      if (fresh) republishCircleItemsToNewPeer(id).catch(() => {});
      return mirror.listPeers?.() ?? [];
    },
    /** This circle's current fan-out recipients — what `feedHouseholdRoster` reconciles against. */
    listCirclePeers: async (circleId) => {
      const id = (typeof circleId === 'string' && circleId) ? circleId : 'household';
      const mirror = await ensureCircleMirror(id);
      return mirror.listPeers?.() ?? [];
    },
    removeHouseholdPeer: async (circleId, pubKey) => {
      if (pubKey === undefined) { pubKey = circleId; circleId = resolveCircleId({}); }
      const id = (typeof circleId === 'string' && circleId) ? circleId : 'household';
      const mirror = await ensureCircleMirror(id);
      mirror.removePeer(pubKey); await persistCirclePeers(id);
      return mirror.listPeers?.() ?? [];
    },
    // OBJ-2 mutual pairing — add the peer AND ask it to add us back (a __pairReq carrying our address +
    // the circle), so a single scan makes the no-pod sync bidirectional. No echo → no loop.
    pairWithPeer:        (circleId, pubKey) => pairCirclePeer(circleId, pubKey),
    listHouseholdPeers:  (circleId) => circleMirrors.get((typeof circleId === 'string' && circleId) ? circleId : 'household')?.listPeers?.() ?? [],
    // This device's shareable household address (the pubKey peers route to — matches
    // relay.address; the OTHER device pastes this into its "paired devices" screen).
    householdSelfAddr:   chatId.pubKey,
    // OBJ-2 — re-push THIS circle's current open items to ALL its peers. Called on circle-open
    // (feedHouseholdRoster) so a late-subscribing / already-paired peer still converges: the
    // live publish-on-write only reaches peers subscribed AT THAT MOMENT, and catch-up fires
    // only on a FRESH pair — so without this, items added before the other side opened the
    // circle never arrive. The receiver de-dupes by etag/_v (idempotent), so re-push is safe.
    resyncHouseholdCircle: async (circleId) => { try { await republishCircleItemsToNewPeer(circleId); } catch { /* best-effort */ } },
    /**
     * Pull this circle's pod contents again — what "opening the circle" does, on demand.
     *
     * A pod-backed circle carries content THROUGH THE POD and skips the peer fan, and its catch-up
     * ran exactly once: inside `ensureCircleSync`, behind a guard that returns early ever after. So
     * a device that opened a circle and stayed open never saw another member's writes at all — not
     * "no reactive delivery", which is the documented trade, but no delivery until the process
     * restarted. Anything that refreshes a circle (pull-to-refresh, re-entering the screen, a
     * journey asserting the other member can read it back) needs this.
     *
     * No-op for a circle with no pod medium: there the peer mirror is the carry and it is live.
     */
    catchUpCircle: async (circleId) => {
      const id = (typeof circleId === 'string' && circleId) ? circleId : 'household';
      const medium = circleMedia.get(id);
      if (!medium || typeof medium.catchUp !== 'function') return false;
      try { await medium.catchUp(); return true; } catch { return false; }
    },
    // Sync seam (mirror + inbound handler) — used by S1d skill hooks + tests.
    householdSync: {
      mirror:        circleMirror,
      handleInbound: householdEnvelopeAdapter.handleInbound,
      circleId:      householdCircleId,
      selfAddr:      chatId.pubKey,
    },
    // Wire a circle's store↔mirror sync (publish AND inbound) WITHOUT waiting for a wired op.
    //
    // It was only ever wired lazily, on the first `addTask`/`listTasks`/… for that circle. For the
    // PUBLISH half that is fine — you cannot publish a write you have not made. For the INBOUND half it
    // is a race the receiver always loses: a peer's item arrives before this device has opened the tab
    // that would wire the listener, so it lands nowhere and nothing re-sends it.
    //
    // Measured 2026-08-03: A adds a task, B has the circle open, B's Taken tab reads empty — because B
    // wires its inbound only when the tab opens, which is AFTER A published. The pairing was fine
    // (`[circle-sync] paired 1 peer(s)`); there was simply nobody listening yet.
    //
    // Idempotent (guarded by `circleSyncWired`), so circle-open can call it every time.
    ensureCircleSync,

    // Registry restore-and-open: re-open every circle this device belongs to, straight from the
    // circle-membership registry (the READ side of write-on-join). Run once at boot; also exposed so a
    // shell can re-run it after a late registry import/restore without a full reload. Returns
    // `{ reopened: [circleId] }`. Idempotent + best-effort per circle.
    reopenMemberCircles,
    registryCarrierStatus: () => registryCarrierStatus(),
    /**
     * PUT A CIRCLE AWAY, or take it out (opbergen, Frits 2026-09-24): the person's mark on the circle's registry
     * record, carried to their other devices. Out of sight on every device; wakes nobody (the rule the notification
     * gate reads when there is one). A person-level fact — never a circle statement.
     */
    setCircleSight: async (circleId, putAway) => {
      const sight = { putAway: putAway === true, at: Date.now() };
      const r = await callSkill('agents', 'setProfileCircleMembership', { id: profileIdOf(circleId), circleId, sight });
      if (r?.ok) circleFollowSync?.fanSight?.(circleId).catch?.(() => {});
      return r?.ok ? { ok: true, sight } : { ok: false, reason: r?.reason ?? 'not-recorded' };
    },
    /** `{ [circleId]: { putAway, at } }` — the marks this device holds. */
    circleSights: async () => {
      const m = await readAllSelvesCircleMemberships().catch(() => ({}));   // every self's circles: a persona's put away too
      return Object.fromEntries(Object.entries(m ?? {}).filter(([, r]) => r?.sight).map(([id, r]) => [id, { ...r.sight }]));
    },   // where the registry rides: local / cache, and the probe outcome

    // Transport-NEUTRAL reachability — true when ANY peer transport can carry a
    // message (NKN `.peer` OR the WebSocket `.relay`; sendPeerMessage already
    // picks whichever is up via the core RoutingStrategy). Callers that gate a
    // fan-out MUST use this, NOT `peer.status` alone — keying on `.peer` is an
    // NKN-only check that wrongly skips when relay is up but NKN is down.
    // (The whole peer layer is transport-agnostic; the `nkn`-flavoured naming
    // around it is a known cleanup — see REMAINING-WORK / the transport-naming note.)
    isPeerReachable: () => sa.peer?.status === 'connected' || sa.relay?.status === 'connected',

    get transportMode() { return sa.transportMode; },
    setTransportMode:    sa.setTransportMode,

    // The slash handlers persist the relay URL here (key: basis.relay-url).
    // The transport MODE moved to the parameter register (device scope) —
    // boot applies it and the set-param hook applies a live flip.
    vault: sa.identity?.vault ?? sa.vault ?? null,

    /**
     * Connect the cross-peer transport(s). Transport-neutral / local-first: NKN is ONE transport,
     * not a prerequisite — bring up whichever is configured (`nknLib` and/or `relayUrl`). Passing only
     * `relayUrl` is the LAN no-pod path (two devices over a relay, no public-NKN dependency); passing
     * only `nknLib` is the original NKN path; both → the unified router picks the best route per peer.
     * Caller (web main.js / circleApp / RN bundle) injects its runtime's nkn-sdk when available.
     */
    /**
     * The relay's answer at the last connect: `{ url, ok, waited, status, error?, at }`, or null before any. `ok` is
     * true only when the relay's socket was open once the connect returned; a connect that did not wait says
     * `waited: false`. A line that says "Connected via" reads this, never the call's return.
     */
    relayConnectOutcome: () => (relayOutcome ? { ...relayOutcome } : null),
    async connectPeerTransport({ nknLib, onPeerMessage, relayUrl, extraRelayUrls = [], rendezvous = false, rtcLib = null, awaitRelayReady = false }) {
      if (!nknLib && !relayUrl) {
        throw new Error('connectPeerTransport: provide nknLib and/or relayUrl (nothing to connect)');
      }
      // OBJ-2 (S1a) — consume household substrate-sync envelopes off the inbound
      // peer-message stream BEFORE the shell router. handleInbound returns true
      // (consumed) only for tagged household-item envelopes; everything else
      // (DMs, circle-posts, calendar invites) falls through to the shell's
      // onPeerMessage unchanged.
      //
      // The secure-mesh receive path delivers a SINGLE `{ from, payload, ts }` env
      // (createSecureAgent makeReceiveHandler → onPeerMessageFn({from,payload,ts})),
      // and the shell router (makePeerRouter) also takes that env object. handleInbound,
      // though, wants `(fromAddress, payload)` positionally — so extract them from the
      // env. (The earlier `(addr, payload)` form passed the whole env as the address +
      // undefined payload, so household sync never matched over the real wire — a latent
      // bug surfaced by the Layer-3 relay test; the shell router was unaffected as it
      // reads the env object regardless.)
      const routedOnPeerMessage = (env) => {
        // OBJ-2 mutual pairing — the other device added us as a peer and asks us to add it back, so the
        // sync is bidirectional from one scan. Add + persist (no echo → no loop), then consume.
        const pr = env?.payload?.__pairReq;
        if (pr && typeof pr.addr === 'string' && pr.addr && pr.addr !== chatId.pubKey) {
          const cid = (typeof pr.circleId === 'string' && pr.circleId) ? pr.circleId : 'household';
          // Honoured only from a member of that circle (by the roster the membership rail folds) or one of my own
          // devices — the sender AND the address it asks to add. A stranger's request would otherwise grow the
          // circle's persisted peer list on its say-so, and make this device re-fan every open item to every member
          // as often as it liked. Refused: counted, nothing added, nothing sent.
          pairRequestAllowed(cid, [pr.addr, env?.from])
            .then((ok) => {
              if (!ok) { inboundRefused['pair-request-stranger'] = (inboundRefused['pair-request-stranger'] ?? 0) + 1; return null; }
              const fresh = isNewCirclePeer(cid, pr.addr);
              return ensureCircleMirror(cid)
                .then((m) => m.addPeer(pr.addr))
                .then(() => persistCirclePeers(cid))
                .then(() => { if (fresh) return republishCircleItemsToNewPeer(cid); });   // backfill, per-circle
            })
            .catch(() => {});
          return undefined;   // taken: the request is answered (or counted) by the chain above
        }
        // THE OLD ITEM-ENVELOPE WIRE IS CUT INBOUND (2026-10-07). An envelope tagged `__ntfyEnv` used to reach
        // notify-envelope, which writes its payload into this agent's local pseudo-pod at whatever `ref` it names
        // before anything checks it — the pod that holds this agent's endorsements (the catalogue's trust). Any
        // address that could say hello on the relay could rewrite them. Nothing current sends the shape (items ride
        // the signed items lane), so it stops here, counted, and writes nothing. The adapter and the mirror stay in
        // the tree (kept mechanisms); the wire to them is what is cut.
        if (env?.payload && typeof env.payload === 'object' && Object.prototype.hasOwnProperty.call(env.payload, '__ntfyEnv')) {
          inboundRefused['old-envelope'] = (inboundRefused['old-envelope'] ?? 0) + 1;
          return { refused: true };
        }
        // A PEER'S ANSWER that it could not receive a subtype of ours (notUnderstood.js): kept per peer (the words on its
        // row), logged once, never answered and never handed to the shell router (so it can never be "unknown" itself).
        if (isNotUnderstood(env?.payload)) {
          const kind = notUnderstood.noteAnswer(env?.from, env.payload, ourWire());
          // an older build: kept for its row; the SAME wire: two current builds disagree, a gap in one of our shells
          if (kind) {
            try { structuredLog.warn('agent', kind === 'older' ? 'peer.not-understood' : 'peer.not-understood.same-wire', { of: env.payload.of, wire: env.payload.wire ?? null, peer: String(env?.from ?? '?').slice(0, 12) }); } catch { /* the log never breaks */ }
          }
          return undefined;
        }
        // a frame naming a circle this restored device is still held in: that circle's history is asked again
        // (heldCircleHeard.js; once per quiet window, to the members and own devices, never to the sender)
        {
          const named = env?.payload?.circleId ?? env?.payload?.groupId ?? null;
          if (typeof named === 'string' && named) heldCircleAsk.heard(named).catch(() => {});
        }
        const verdict = onPeerMessage?.(env);
        // …and a NAMED subtype the shell router did not take: answered ONCE per peer and subtype per start, through the
        // send gate (a blocked peer gets nothing; the answer is direct contact). Only a verified sender reaches here.
        Promise.resolve(verdict).then((v) => {
          const answer = notUnderstood.answerFor(env?.from, v?.notUnderstood, ourWire());
          if (answer) return peerSend(env.from, answer);
          return null;
        }).catch(() => {});
        return verdict;
      };
      // THE RELAY NEVER WAITS ON NKN (2026-09-18). This used to `await` NKN first and dial the relay after
      // — so an unreachable NKN network (its fallback chain is minutes long, then it throws) meant the relay,
      // the alpha's one default transport, was never dialled at all, while the settings panel said
      // "connected". With a relay configured it comes up FIRST, and NKN is brought up beside it without
      // being waited for: its outcome is a log line and, when it does connect, a wider route set. Without a
      // relay, NKN is awaited.
      //
      // NKN RUNS ONLY WHILE THE PERSON HAS IT ON (decision 2026-12-03, "NKN per persona"): every persona's client
      // follows the one reader over the person's choices (`opts.nknChoices`, the sealed store the shell hands). The
      // primary persona's client is the router's slot, every other persona's its own (`nknClientFor`). A start that
      // fails is said and tried again by the follower after a growing wait (nknFollow.js); the relay never waits on it.
      let nknUp = false;
      const routerModeFollows = () => {
        if (sa.relay?.status !== 'connected') return;
        try { sa.setTransportMode(nknUp ? 'both' : 'relay'); } catch { /* the mode stays */ }
      };
      const bringNkn = async () => {
        if (!nknLib || agentStopped) return;
        const previous = nknFollow;
        nknFollow = null;
        if (previous) await previous.stop().catch(() => {});
        if (agentStopped) return;   // stopped while the old followers closed
        nknFollow = followNknPersonas({
          personas: () => [...personas.entries()].filter(([, rt]) => rt?.chatId?.pubKey),
          versionOf: (rt) => rt?.circleRoot?.epoch ?? null,   // a re-key moves the seed: the client reopens at the new address
          read: readNknChoices,   // an invite that ended sooner loses its choice first
          clientFor: (pid, rt) => {
            const c = nknClientFor({ sa, pid, primaryId, rt, seedOf: personaNknSeed, nknLib, onPeerMessage: routedOnPeerMessage });
            const said = (what) => (err) => {
              if (typeof console !== 'undefined') console.warn(`[realAgent] nkn ${what} failed for a persona${relayUrl ? ' (the relay carries on)' : ''}:`, err?.message ?? err);
              throw err;
            };
            // any persona's client up is a transport up: the restore's settle window runs from the later of the pod
            // read and the first transport up (this, or the relay's)
            if (pid !== primaryId) return { start: async () => { await c.start().catch(said('start')); restoreHold.connected(); }, stop: () => c.stop().catch(said('stop')) };
            return {
              start: async () => { await c.start().catch(said('start')); nknUp = true; restoreHold.connected(); routerModeFollows(); },
              stop: async () => { nknUp = false; routerModeFollows(); await c.stop().catch(said('stop')); },
            };
          },
          // a period's end is looked at again; the timer never keeps a process alive on its own
          setTimer: (fn, ms) => { const t = setTimeout(fn, ms); try { t?.unref?.(); } catch { /* a browser timer */ } return t; },
        });
        await nknFollow.refresh();
        if (!relayUrl && !nknUp && typeof console !== 'undefined') {
          console.warn('[realAgent] no connection point and NKN is off for this persona: nobody can reach this device until one is set or NKN is switched on');
        }
      };
      // T3a (unification / OBJ-1) — when a relay is configured, bring it up. With NKN also up the
      // secure-agent's RoutingStrategy (T2) picks the BEST route per peer (relay > nkn by priority);
      // relay-ONLY pins transportMode to 'relay' so sends route over it. Best-effort: a relay failure
      // never blocks NKN — but if relay is the ONLY transport, its failure means no cross-peer wire.
      const bringRelay = async () => {
        if (!relayUrl) return;
        try {
          // `awaitRelayReady` — for callers who send on the next line (a join dialling the endpoint its
          // invite names). Boot leaves it off: blocking start-up behind a relay is what the transport's
          // non-blocking connect exists to avoid.
          await sa.relay.connect({ relayUrl, onPeerMessage: routedOnPeerMessage, awaitReady: awaitRelayReady });
          sa.setTransportMode(nknUp ? 'both' : 'relay');
          // WHAT THE RELAY ANSWERED, not that the call returned: the wait for the socket gives up quietly, so a
          // closed port (or an adb reverse with nothing behind it) came back here and was said as "connected".
          // A connect that did not wait is "not yet", never connected.
          const answered = sa.relay?.socketOpen === true;
          relayOutcome = { url: relayUrl, ok: answered, waited: !!awaitRelayReady, status: sa.relay?.status ?? null, at: Date.now() };
          const sayConnected = () => { restoreHold.connected(); if (typeof console !== 'undefined') console.info(`[realAgent] relay connected — routing across {${nknUp ? 'nkn, relay' : 'relay'}}`); };
          if (answered) sayConnected();
          else {
            if (typeof console !== 'undefined') console.warn(`[realAgent] relay ${relayUrl} dialled, ${awaitRelayReady ? 'NOT reached' : 'not answered yet'} (status ${sa.relay?.status ?? 'unknown'})`);
            // A connect that did not wait (the boot) learns the answer when it comes: told by the socket's own open, the
            // line and the outcome follow it, so "connected" is said when it is true and not before
            const watchFor = relayOutcome;
            sa.relay?.onSocketOpen?.(() => {
              if (relayOutcome !== watchFor) return;   // a newer connect owns the outcome
              relayOutcome = { ...watchFor, ok: true, status: sa.relay?.status ?? null, at: Date.now() };
              sayConnected();
            });
          }
          // The relays my circles ride, beside the primary (2026-09-08). Best-effort each: one relay that is
          // down must not cost the others. Boot does not wait for their sockets (same reason as above).
          for (const url of (Array.isArray(extraRelayUrls) ? extraRelayUrls : [])) {
            if (!url || url === relayUrl) continue;
            try { await sa.relays.add(url); }
            catch (err) { if (typeof console !== 'undefined') console.warn(`[realAgent] extra relay ${url} failed:`, err?.message ?? err); }
          }
        } catch (err) {
          relayOutcome = { url: relayUrl, ok: false, waited: !!awaitRelayReady, status: 'failed', error: err?.message ?? String(err), at: Date.now() };
          if (typeof console !== 'undefined') console.warn(`[realAgent] relay connect failed${nknLib ? ' (continuing on NKN)' : ' (no cross-peer wire — relay was the only transport)'}:`, err?.message ?? err);
        }
      };
      if (relayUrl) {
        await bringRelay();
        // NKN beside it, unawaited: when it connects later the router widens to both routes.
        bringNkn().catch(() => { /* said above; the router widens to both when the slot opens (routerModeFollows) */ });
      } else {
        await bringNkn();
      }
      // T5.2d — opt in to direct WebRTC rendezvous, signalled over whichever transport just
      // came up (peer/relay). Web needs no rtcLib (RendezvousTransport uses globalThis
      // .RTCPeerConnection); RN injects react-native-webrtc via `rtcLib`. Best-effort: when the
      // rtcLib is missing the agent keeps routing over nkn/relay/mdns — rendezvous just stays off.
      if (rendezvous) {
        try {
          await sa.enableSecureRendezvous({ rtcLib });
          if (typeof console !== 'undefined') console.info('[realAgent] rendezvous enabled — direct WebRTC upgrade available');
        } catch (err) {
          if (typeof console !== 'undefined') console.warn('[realAgent] rendezvous enable failed (continuing without direct WebRTC):', err?.message ?? err);
        }
      }
      // EVERY PERSONA BACK ON ITS CIRCLES' RELAYS, each on a socket of its own (never the general persona's). The join
      // opens that socket (`bindCirclePersona`); without this a restart left every persona circle without one: its lines
      // waited and nothing addressed to it arrived. The points are the shell's record of which relay each circle rides.
      peerConnected = true;
      await bindContactNknAddresses();
      await reopenPersonaSockets().catch((err) => { console.warn(`[persona] sockets not reopened at connect: ${err?.message ?? err}`); });
      // revokes owed to a node the person owns (a contact deleted while it was away): told now that this device is on
      retryPendingRevokes().catch(() => {});
      // every self's device address on its own relay sockets, so the person's other devices can reach this one
      await registerDeviceAddresses().catch((err) => { console.warn(`[device-address] not registered at connect: ${err?.message ?? err}`); });
      // what this device handed the point and is still waiting on goes again (the point dedupes)
      Promise.resolve(resendSpineOutboxRef.current?.()).catch(() => {});
      // a circle this point has not caught up in asks again: a member that was away answers now
      Promise.resolve(closeSpineAfterMoveRef.again?.()).catch(() => {});
      return sa.peer;
    },
    /** Tell the person's nodes the revokes they are still owed (the connect and a node's answer do this themselves). */
    retryPendingCompanionRevokes: () => retryPendingRevokes(),

    /**
     * Fire-and-forget cross-peer send.  Auto-HI on first contact,
     * SecurityLayer sign+encrypt — both handled inside the factory.
     * S1 mute-block: throws when targetAddress is muted.
     *
     * `opts` is forwarded to the secure send path. Pass
     * `{ guarantee: 'hold-forward' }` (or `{ hold: true }`) to opt in to the
     * delivery guarantee: a send to an unreachable peer is parked locally and
     * flushed on the peer's next presence signal instead of being lost/errored
     * (returns a `{ held: true, ... }` result rather than throwing).
     */
    async sendPeerMessage(targetAddress, payload, opts = {}) {
      // the send gate decides (siblings, a member's circle address, a caller's circle, the person path): see `peerSend`
      return peerSend(targetAddress, payload, opts);
    },
    /**
     * A Nearby room identity for `selfId` (a profile id; one this device does not run = its primary self), derived
     * for one entry over `namespace` ('nearby:<nonce>'), and the self's chat key that owns it at the secure agent.
     * Kept nowhere: the room key controller registers it and forgets it on leave.
     */
    nearbyRoomIdentityFor: (selfId, namespace) => (personas.get(selfId) ?? persona).roomIdentityFor(namespace),
    nearbyRoomOwnerOf: (selfId) => (personas.get(selfId) ?? persona).chatId?.pubKey ?? null,
    // the room self's chat key (the key its contact card names) signs the card it shares in the room together with the
    // room key it shares it from. The message is built HERE, under the reach's own domain (nearbyRoomBinding.js
    // `reachCardMessage`): that key vouches for other things too, so no caller can have it sign a string of its choosing.
    // A self this device does not run signs nothing.
    nearbyRoomOwnerSign: (selfId, roomKey, card) => {
      const self = personas.get(selfId) ?? (selfId === DEFAULT_PERSONA ? persona : null);
      if (!self?.chatId?.sign || typeof roomKey !== 'string' || !roomKey || roomKey.includes('\n')) return null;
      if (typeof card !== 'string' || !card.startsWith('onderling-contact://') || card.includes('\n')) return null;
      return b64encode(self.chatId.sign(reachCardMessage(roomKey, card)));
    },
    // the invite exchange's registrations, for the code that checked the ask (the redeem code, groupRedeem.js; the
    // bot's identity link and its screens, botIdentityLink.js / botScreens.js); the gate alone reads them
    inviteExchange: Object.freeze({
      expectFromInviter: (address) => inviteExchange.expectFromInviter(address),
      answerProvenRequest: (address) => inviteExchange.answerProvenRequest(address),
      refuseParsedRequest: (address) => inviteExchange.refuseParsedRequest(address),
      expectLinkAnswer: (address) => inviteExchange.expectLinkAnswer(address),
      expectScreenRefusal: (address) => inviteExchange.expectScreenRefusal(address),
    }),
    /** The Nearby room's `keep` port for the current visit (nearbyKept.js), over this device's log; null without one. */
    nearbyKeeper: (visitId) => (opts.deviceLog ? makeRoomKeeper({
      eventLog: opts.deviceLog, visitId,
      keepDays: () => paramsService.register.valueOf(KEEP_DAYS_KEY),
    }) : null),
    /** 'Earlier, in the room' for a contact: the kept visits their card linked to their address. */
    earlierInTheRoom: (address) => (opts.deviceLog ? earlierInTheRoom(opts.deviceLog.query(), address) : []),
    /** What this device whispers on a LAN connection: own devices, then contacts (see lanWhisperSecrets). */
    lanWhisperSecrets: (o) => lanWhisperSecrets(o),
    /** The current person key's wire address (b64 pubKey), or null. */
    personAddress,
    /** `[{ address, sign }]` for a shell's relay alias registration: the person address beside the per-circle ones. */
    ownAddressBindings,
    // each self on its own sockets: the shells' circle-address registration asks per circle (`relaysOf` / `alsoAddressesOf`)
    relaysFor,
    ownAddressBindingsFor,
    // who this device is to a contact (its persona) — the contact channel's `selfFor` and the pair roster's `selfWebidOf`
    contactSelf,
    personaWebid: (personaId) => personas.get(personaId)?.chatId?.pubKey ?? null,
    // whose registry record a circle's membership is (its persona's, else 'default') — the rejoin records it there
    profileIdOf,
    /** Every address this person's devices speak as — what keeps me out of my own Contacten. */
    ownAddresses,
    /** A self's device records as this device's registry holds them (`{[wireId]: record}`, a tombstone `revoked: true`). Read-only. */
    deviceRecordsOf: async (selfId) => { try { return deviceDelegationsOf(await agentsRegistryRef?.lookup?.(selfId)); } catch { return {}; } },
    /** The agents registry itself (its own helpers write the machine keys — device records, memberships), as `ownStore()` hands the own store. */
    agentsRegistry: () => agentsRegistryRef ?? null,
    /** The own lanes this device serves and carries — one per self it RUNS (a paused or removed persona's is absent). Read-only. */
    servedOwnLanes: () => ownLanes(),
    /** The devices a self's own traffic is carried to — its siblings (the general persona's for 'default'). Read-only. */
    siblingDevicesOf: async (selfId = 'default') => (selfId === 'default' ? ownDeviceSiblings() : personaSiblings(selfId)),

    /**
     * Presence hook for the delivery guarantee — call when a peer becomes
     * reachable again (a reachability / peer-joined event) to flush any
     * messages held for them. Inbound traffic from the peer flushes
     * automatically; this is the explicit trigger for reachability events.
     */
    presenceSignal(targetAddress) {
      return sa.presenceSignal(targetAddress);
    },

    /** Diagnostics: how many messages are currently held for a peer. */
    heldFor(targetAddress) {
      return sa.heldFor(targetAddress);
    },
    /**
     * The address-fallback setting changed under held messages. A message held because its circle had no
     * route it MAY use is waiting on us, not on the peer — no presence signal will release it. Re-stamp
     * every hold with the terms as they are NOW (the same live read each send makes) and re-send.
     */
    /** The shell registers what happens when another member's post LANDS in a circle store (see noticeboardCarry.js). */
    setNoticeboardLandedHook(fn) { _noticeboardLanded = typeof fn === 'function' ? fn : null; },
    retryHeldUnderCurrentTerms() {
      const requireAliasCapable = !addressFallbackOn();
      return sa.flushHeld?.({
        rescope: (o) => (o?.scope ? { ...o, scope: { ...o.scope, requireAliasCapable } } : o),
      }) ?? Promise.resolve({ flushed: 0 });
    },
    /** Receipt-keyed hold removal (per peer + msgId) — the receipt receiver's outbox hook. */
    removeHeld(a) {
      return sa.removeHeld?.(a) ?? 0;
    },


    /** Diagnostic for /security-status (proxies through the factory). */
    securityStatus() { return sa.securityStatus(); },

    /**
     * Direct access to the underlying secure-agent.  Lets new
     * basis commands (mute, audit-tail, claim, …) tap every
     * primitive the factory wires without re-exposing each one.
     */
    sa,
    /** Read one resource of this agent's local substrate pod (diagnostics: what a peer could have written there). */
    readLocalPod: (uri) => circleSubstrate.pseudoPod.read(uri),
    /** Inbound peer messages the router refused, by reason (never silent). */
    inboundRefusals: () => ({ ...inboundRefused }),
    // Diagnostic (step 2.4a) — the enforcement gate on the host skills' agent. Non-null proves
    // the PolicyEngine attached (vs the try/catch having silently swallowed it).
    hostPolicyEngine: hostAgent.policyEngine ?? null,
    /**
     * A door admitted a person with a role: set their tier in the host gate. member → `authenticated`, admin →
     * `trusted`. Nothing else: the owner's level (`private`) is self only and cannot be given from a door.
     */
    /**
     * The host gate's answer for a door's person on an op the door answers itself (its own ops: a person's thread
     * settings, the bot admin's app list): a refusal code, or null. `visibility` is the op's declared level.
     */
    doorRefusal: (opId, caller, visibility) => doorRefusal(opId, caller, visibility),
    /**
     * Expose skill definitions to peers (from `renderA2A`) after boot: a door that answers as a PERSON builds them over
     * its own call, which exists only once the door does. Token-gated like the boot-time ones. It never REPLACES a
     * skill (the registry is last-write-wins): an id already registered — a kernel skill, an op withheld with
     * `policy: 'never'` — throws, before any of the defs is registered.
     * @param {Array<{id: string, handler: Function}>} defs
     * @returns {number} how many were registered
     */
    exposeToPeers: (defs) => {
      const list = (Array.isArray(defs) ? defs : []).filter((def) => def?.id && typeof def.handler === 'function');
      const taken = list.filter((def) => chatAgent.skills.has(def.id)).map((def) => def.id);
      if (taken.length) throw new Error(`exposeToPeers: already registered, not replaced: ${taken.join(', ')}`);
      for (const def of list) chatAgent.skills.register(def.id, def.handler, def);
      return list.length;
    },
    /**
     * Let go of ONE circle's content on this device: its store's rows (beneath the store, so no member hears of a
     * removal) and every entry of it on the device log. For a device that left, or was removed from, a circle and keeps
     * nothing of it — a household bot (a person's device keeps its history: leaving says "your local data stays").
     * The household itself is never forgotten here.
     * @param {string} circleId
     * @returns {Promise<{ok: boolean, rows?: number, entries?: number, reason?: string}>}
     */
    forgetCircleContent: async (circleId) => {
      if (typeof circleId !== 'string' || !circleId || circleId === 'household' || circleId === homeCircleId) return { ok: false, reason: 'not-a-joined-circle' };
      let rows = await householdService.stores.forget(circleId);
      // …and the legacy per-circle bucket the peer mirror kept, if it ever held this circle
      if (householdDataSource) {
        const legacy = (await householdDataSource.list(`mem://household/circles/${circleId}/`).catch(() => [])) ?? [];
        for (const k of legacy) await householdDataSource.delete(k);
        rows += legacy.length;
      }
      householdStores.delete(circleId);
      circleSyncWired.delete(circleId);
      const entries = opts.deviceLog?.forgetCircle?.(circleId) ?? 0;
      return { ok: true, rows, entries };
    },
    /**
     * Every item of the household's store, as stored (the export writes its public fields from these). The household,
     * by name: a circle the bot joined is never in its export, whatever circle a shell calls active.
     */
    /** A household bot's circle id (derived from its key), and what its first boot of this version moved there. */
    householdCircleId: botHouseholdId,
    householdCircleMove,
    householdItems: async () => (await householdService.stores.getStore(homeCircleId).list()) ?? [],
    /** A household bot's reminders read the household's chores and appointments, whole (dates, who comes) — never a joined circle's. */
    /**
     * The circle stores this node holds, each under its circle id: what its planned-work book reads beside its own
     * store. The home circle and every circle it is a member of.
     */
    heldCircleStores: async () => {
      const ids = new Set(homeCircleId && homeCircleId !== 'household' ? [homeCircleId] : []);
      try {
        for (const c of ((await callSkill('pinboard', 'listMyCircles', {}))?.circles ?? [])) {
          const id = typeof c === 'string' ? c : (c?.groupId ?? c?.id);
          if (typeof id === 'string' && id && id !== 'household') ids.add(id);
        }
      } catch { /* the home circle alone still serves */ }
      return [...ids].map((id) => ({ scope: id, store: householdService.stores.getStore(id) }));
    },
    reminderSources: async () => {
      const store = householdService.stores.getStore(homeCircleId);
      const [chores, raw, answers] = await Promise.all([store.listByType('task'), store.listByType('calendar-event'), store.listByType(RSVP_TYPE).catch(() => [])]);
      // who comes is read from the answers, which are their own items (never a field on the event)
      const events = withAnswers(raw ?? [], answers ?? []);
      // …and the rows of every installed extension's SCHEDULED noun (its declared moment is its reminder anchor)
      const manifests = [...installedExtensions.values()];
      const scheduled = manifests.flatMap((m) => Object.entries(m?.nouns ?? {}).filter(([, n]) => n?.presents?.order === 'asc' && n?.presents?.moment).map(([noun]) => noun));
      const others = (await Promise.all(scheduled.map((noun) => store.listByType(noun).catch(() => [])))).flat();
      return { chores: chores ?? [], events: events ?? [], others, manifests };
    },
    /**
     * Whose profile this node runs: a PERSON's (their devices keep their inbox; nothing answers it) or a FUNCTION's
     * (a household bot on its own node — its inbox is the bot's, and the assistant answers it). Read from the
     * profile record, never from a flag or from "not enrolled".
     */
    profileKind: () => myProfileKind(),
    /**
     * Name this node's profile a function's (once, at the bot's install: the bot IS its own profile, this node its
     * device). Refused when the profile has another device: a profile with a phone and a laptop behind it is a
     * person's, and their inbox must never start answering (the VPS box, enrolled as Frits' device).
     */
    /** Set who may write to this persona first ('request' | 'open', `FIRST_MESSAGE_POLICIES`): its profile record. */
    setFirstMessages: async (policy, { persona = null } = {}) => {
      if (!FIRST_MESSAGE_POLICIES.includes(policy)) throw new Error(`setFirstMessages: policy must be one of ${FIRST_MESSAGE_POLICIES.join(', ')}`);
      const pid = persona && personas.has(persona) ? persona : primaryId;
      if (persona && pid !== persona) throw new Error(`setFirstMessages: no persona ${persona} on this device`);
      // the profile's own property, written as any property is: a fact, carried to the person's other devices
      const r = await callSkill('agents', 'setProfileProperty', { id: pid, key: FIRST_MESSAGES_KEY, value: policy });
      if (r && r.ok === false) throw new Error(`setFirstMessages: ${r.reason ?? 'refused'}`);
      return firstMessagesOf(await agentsRegistryRef?.lookup?.(pid));
    },
    /** Set whether this persona's circle members may write to it first (`circleMembersMayWrite`, its profile record). */
    setCircleMembersMayWrite: async (on, { persona = null } = {}) => {
      if (typeof on !== 'boolean') throw new Error('setCircleMembersMayWrite: on must be true or false');
      const pid = persona && personas.has(persona) ? persona : primaryId;
      if (persona && pid !== persona) throw new Error(`setCircleMembersMayWrite: no persona ${persona} on this device`);
      const r = await callSkill('agents', 'setProfileProperty', { id: pid, key: CIRCLE_MEMBERS_KEY, value: on });
      if (r && r.ok === false) throw new Error(`setCircleMembersMayWrite: ${r.reason ?? 'refused'}`);
      return circleMembersMayWriteOf(await agentsRegistryRef?.lookup?.(pid));
    },
    markFunctionProfile: async () => {
      if (!agentsRegistryRef || typeof agentsRegistryRef.updateKind !== 'function') throw new Error('markFunctionProfile: no profile registry');
      const cur = await agentsRegistryRef.lookup('default');
      if (profileHasOtherDevices(cur ?? {}, enrolledDevice?.deviceId ?? null)) throw new Error('markFunctionProfile: this profile has other devices — it is a person\'s, not a function\'s');
      await agentsRegistryRef.updateKind('default', 'function');
    },
    /** A door dropped a person (revoked): the gate treats them as a stranger from now on. */
    clearDoorCaller: async (callerId) => {
      doorRoles.delete(callerId);
      if (!hostTrustRegistry) throw new Error('clearDoorCaller: the host gate is not attached');
      if (typeof callerId !== 'string' || !callerId) throw new Error('clearDoorCaller: a caller id is required');
      await hostTrustRegistry.setTier(callerId, 'public');
    },
    setDoorCaller: async (callerId, role) => {
      const tier = DOOR_TIER_FOR_ROLE[role];
      if (!tier) throw new Error(`setDoorCaller: a door gives only ${Object.keys(DOOR_TIER_FOR_ROLE).join(' or ')} (got "${role}")`);
      if (!hostTrustRegistry) throw new Error('setDoorCaller: the host gate is not attached');
      if (typeof callerId !== 'string' || !callerId) throw new Error('setDoorCaller: a caller id is required');
      await hostTrustRegistry.setTier(callerId, tier);
      doorRoles.set(callerId, role);
    },
    // Who may retire this device's addresses: the persona's authority, at a ceremony (core ceremonyCommitment.js).
    ceremonyCommitmentFor,
    // a circle's id from the facts of its creation, for the self that will found it (core foundingId.js)
    mintCircleId,
    /** The persona runtime this device runs for a persona id (personaRuntime.js) — 'default' only today. */
    persona: (id = 'default') => personas.get(id) ?? null,
    /** The selves this device runs, for the header switcher: the default first, then each held persona — `{ id, name,
     *  webid }`, the name from its registry entry (the default's: the person's own name, or null). */
    personasHere: async () => {
      const out = [];
      for (const [id, rt] of personas) {
        let name = null;
        try { name = (await agentsRegistryRef?.lookup?.(id))?.name ?? null; } catch { /* nameless */ }
        out.push({ id, name, webid: rt?.chatId?.pubKey ?? null });
      }
      return out.sort((a, b) => (a.id === 'default' ? -1 : b.id === 'default' ? 1 : 0));
    },
    /** WHO this device is in a circle (its persona): `{ webid, sendAs, personKey }` — the redeem and pinboard's "me" read it. */
    circleSelf,
    circleSealingKeyPairFor,   // this device's per-circle sealing keypair (the address key's ed2curve image)
    /** The key version the address this device LEFT held in a circle (null: it never moved there). The shells' strategy
     *  wrapper seals nothing while the key store shows nothing newer (sealHold.js). */
    sealHeldAbove: (circleId) => sealHold.heldAbove(circleId),
    /** A seal was refused by the hold in this circle: its rotation past the left address is tried again when none is stored. */
    retryHeldRotation,
    retryHeldRotations,   // the same for every held circle: run once at this agent's start
    historyKeyChainFor,   // group-key versions absorbed at a replace ceremony (the history sidecar)
    restorePending: () => restorePendingAtBoot,   // a phrase ceremony ran here and the restore-finish flow has not asked yet
    /** The ceremony was an ADD (an offer is being consumed), not a restore: drop the note without the flow. */
    dismissRestorePending: async () => {
      try { await ownerRootVault.delete?.(RESTORE_PENDING_KEY); } catch { /* best-effort — the next boot asks again */ }
      restorePendingAtBoot = false;
    },
    // Step 5B/C — the per-circle ADDRESS this device presents in a circle (unlinkable-by-default),
    // derived from the default profile seed. The substrate the roster-recording wire consumes.
    circleAddressFor,
    // The address IS a public key, so registering it on a relay means answering a challenge with the
    // matching private key. This is that signer — it stays beside circleAddressFor because the two are
    // one fact: an address you cannot prove is an address you cannot register.
    circleAddressSignerFor: (circleId) => circleAddressSigner(circleSeedFor(circleId), circleId),
    // the circle's self signs an address of its own as the member (`memberProof`): the link message only
    memberProofFor: (circleId, address) => memberProofFor(circleId, address),
    joinPairFor: (circleId) => joinPairFor(circleId),
    // Decision 4 — the per-circle SIGNING identity behind that address, and the one call a shell
    // makes to switch it on. `installCircleIdentities(ids)` must run for every circle this device is
    // in: without it this device cannot OPEN what was sent to its per-circle address, and a shell
    // that forgets it looks exactly like a shell whose relay is down. Both shells call it beside
    // their existing per-circle address registration.
    circleIdentityFor,
    /** The current members of a circle this device has no address for, past the re-tell window: the shells say so on
     *  their row ("not reachable yet"); empty when everyone is reachable. */
    unreachableMembersOf: async (circleId) => (await unreachableMembersRef.current?.(circleId)) ?? [],
    // The membership rider's rail (null without opts.deviceLog) — the shells register the fan receiver +
    // the catch-up pair over THIS instance so both ends verify with the same declaration + binding rules.
    membershipRail,
    // The grants lane (connections belong to the person): the shells register the ready-made fan
    // receiver (`grantsPeerHandler` under GRANTS_BROADCAST) + the catch-up pair, and kick
    // `grantsCatchUp.requestFromSiblings()` on connect so a revoke made elsewhere binds at this
    // door before a stale view is served.
    grantsRail,
    grantsPeerHandler,
    grantsCatchUp,
    // the person's device map between their own devices (register under `ownDeviceRecordsSubtype`)
    ownDeviceRecordsHandler,
    /** The enrol offer's device(s), learned at this device's first boot (`consumeEnrollOffer`). */
    learnOfferedDevices,
    /** The migration to one address per persona: this device's own old address — retired here (root), else asked. */
    retireDeviceCircleAddresses,
    ownAddressRetireHandler,
    /** A share's copy into its source circle asks that circle first, as its receivers will (both shells hand it to the
     *  share functions, which the shells call directly). */
    mayWriteInto,
    spineActHandler,
    spineAckHandler,
    spineAckSubtype: SPINE_ACK_SUBTYPE,
    /** Re-send every act still waiting for the point's ack (the shells' connect, a point change). */
    resendSpineOutbox,
    spineOutboxWaiting,
    spineBatchArrived,
    /** THE RESTORE'S HOLD (restoreHold.js): a lane's catch-up answered in full for a circle (circleLanes.js reports it),
     *  and whether this device still holds; `restoreHoldStatus` says what is held and what answered, and `retirePending`:
     *  a retire the hold stopped that no retire has finished since (Today's set-up strip says so). */
    restoreCatchUpAnswered: (circleId, lane) => restoreHold.answerCircle(circleId, lane),
    // this start's ask id: a held device's catch-up asks carry it, and no device answers its own (ownAsk.js) — a restored
    // device holds the person's old per-circle address again, so an ask to it could come back to itself, empty
    restoreAskId,
    restoreHeld: () => restoreHold.status().held,
    restoreHoldStatus: () => ({ ...restoreHold.status(), retirePending: restoreRetirePending }),
    /** The hold's check, for a rail a shell builds itself (its governance rail): pass it as the rail's `mayChain`. */
    restoreMayChain: mayChain,
    /** A held act asks its circles' history for the lanes it signs in and waits the window; the circles still held. */
    restoreAwaitAnswers: (circleIds, lanes) => awaitRestoreAnswers(circleIds, lanes),
    // the restore's hold as a lane asks it, and its answers (restoreHold.js): for a chat lane composed beside the agent's,
    // as a test harness does, so it holds and then signs what it held exactly as the agent's own lane does
    restoreMayChain: mayChain,
    onRestoreAnswer: (fn) => restoreHold.onAnswer(fn),
    setRestoreCatchUp: (fn) => { restoreCatchUpRef.current = typeof fn === 'function' ? fn : null; },
    setSpineCatchUp: (fn) => { spineCatchUpRef.current = typeof fn === 'function' ? fn : null; },
    /** The one-circle pull of every lane, handed by the shared lane table: run once after a circle that refused a
     *  member's envelope gains a key on its roster (catchUpAfterRefusal.js). */
    setCatchUpAfterRefusal: (fn) => refusalCatchUp.setPull(fn),
    spineClosedCircles: () => [...spineClosed.keys()],
    spineCatchUpAgain,
    circleRootSubtype: CIRCLE_ROOT_SUBTYPE,
    circleRootHandler,
    /** The gate a shell hands its governance binding (`bindCircleGovernance({ spineGate })`). */
    spineGate,
    spineActSubtype: SPINE_ACT_SUBTYPE,
    ownAddressRetireSubtype: OWN_ADDRESS_RETIRE_SUBTYPE,
    /** Send to one of this device's own siblings at its device address (the registry's device map). */
    sendToOwnDevice: (to, payload, o = {}) => sendToSibling(to, payload, o),
    /** This device's own device address under a self (its delegation key there), or null. */
    ownDeviceAddress: (pid = 'default') => deviceAddressOf(pid),
    /** The device addresses of this device's siblings under a self (the registry's live device map). */
    ownDeviceAddressesOf: async (pid = 'default') => (await deviceSiblingRowsOf(pid)).map((d) => d.address),
    ownDeviceRecordsSubtype: OWN_DEVICE_RECORDS_SUBTYPE,
    // The contact-thread fan (a DM reaches the person, not one of their devices): the shells hand
    // `contactTurnFan` to the contact channel and register `contactTurnHandler(applyTurn)` under
    // CONTACT_TURN_BROADCAST.
    contactTurnFan,
    contactTurnHandler,
    contactTurnBroadcast: CONTACT_TURN_BROADCAST,
    // Who this device knows, carried to the person's other devices (bindings + contact book): the
    // shells spread `handlers` into the router and kick `requestFromSiblings` on connect; the
    // announce landing calls `pushTo` for a device of mine that just appeared.
    knownPeersSync,
    // a profile's facts (properties + disclosure) kept the same on the devices holding that self, without a pod
    profileFactsSync,
    // Siblings follow a circle: the lane table spreads `handlers`; the shells `setConsume(entry => consumeCircleEntry(deps, entry))`
    // beside their enrol consume and kick `requestFromSiblings` on connect; the registry setter fans a new membership.
    circleFollowSync,
    /** Say something about myself on the rosters named: `{ circleIds, props }` → `{ emitted, unchanged, failed }` (the `member-props` writer). */
    emitMemberProps: sayOnRosters,
    /** The person's address-fallback setting, read live — the lanes' catch-ups aim at the global key only when it is on. */
    addressFallbackOn,
    /** The current person key `{ version, pubKey }` (rotating, per profile), or null on an enrolled device from before person keys. */
    personKey: currentPersonKey,
    // The person key between my devices: the lane table spreads its handlers; the shells kick its request on connect.
    /** The primary-device choice (sync-policy §12): `isMine()`, `claim()`, `requestFromSiblings()`, `handlers`. */
    primaryDevice,
    /** This device's own id among the person's devices (the delegation it holds), or null before one exists. */
    myDeviceId: () => enrolledDevice?.deviceId ?? custody.deviceId ?? null,
    /** Where a message to a contact goes once their pair roster exists (`pairRoster.js`): `{ to, circleId, personKey }` or null. */
    pairRouteFor: (contactWebid) => pairRouteFor({ callSkill: (a, o, g) => callSkill(a, o, g), selfWebid: chatId.pubKey, contactWebid }),
    /** "Make this my main device": where direct messages land AND the point that signs the spine — the point only on a
     *  device that holds the persona's circle root (one without it signs with its own key and cannot be the point). */
    claimPrimaryDevice: async ({ personas: under = null } = {}) => {
      const primary = await primaryDevice.claim();
      // the point of each persona the tap is made under (the selves the person has on) — the primary persona when none
      // is named; a persona without its circle root here cannot be the point
      const pids = (Array.isArray(under) && under.length ? under : [primaryId]).filter((pid) => personas.has(pid));
      const points = {};
      for (const pid of pids) points[pid] = personas.get(pid)?.circleRoot ? await spinePoint.claim(pid) : { ok: false, reason: 'no-circle-root' };
      const point = points[pids[0]] ?? { ok: false, reason: 'no-circle-root' };
      return { ...primary, point, points };
    },
    spinePoint,
    /** The point claim (`{deviceId, at}`) or null — the device that signs this person's spine statements. */
    spinePointClaim: () => spinePoint.current?.() ?? null,
    circleCreateLanded,
    personKeySync,
    /** My person-key chain `{ current, links }` — what a contact pulls after a rotation. */
    personKeyChain,
    personKeyChainOf,
    /** The direct-message seal to the person (`sealFor` / `openFor`) — the shells hand it to the contact channel. */
    contactSeal,
    /** A contact's current person key: a shared circle's row, else the contact book. */
    contactPersonKeyOf,
    // The one sibling carry (L100): the lane table (`buildCircleLanes`) hands it every landed statement.
    siblingCarry,
    /** The person's own store (the own-devices scope), one per node: built on first ask from what the shell handed in. */
    ownStore: getOwnStore,
    /** Its catch-up between the person's devices: `requestFromSiblings()` on connect; `onRequest`/`onBatch`/`onOffer` + `subtypes` for the router. */
    ownStoreSync,
    /** Inbound envelopes the security layer refused, per reason — the diagnostic read of the warning above. */
    refusedInboundByReason: () => Object.fromEntries(refusedInbound),
    // The roster seed (pod-less enroll S1): the shells register `onRequest`/`onBatch` under its
    // subtypes; `consumeEnrollOffer` sends `buildRequest` to the sibling.
    rosterSeed,
    // The items lane's rail (same contract): the shells register circle-items-broadcast + its catch-up pair
    // over this instance; its ingest also causally merges the snapshot into the circle's store head.
    itemsRail,
    // The chat lane's rail + emitter: the shells register circle-chat-statement + the windowed catch-up
    // over the rail, and their SEND sites call chatEmit (append-signed-render-entry + fan) instead of
    // the legacy append-then-fan pair.
    chatRail,
    chatEmit,
    // The KEY lane's rail + emitter: the sink hands every establish/rotation to keyEmit (sign +
    // chain + append) and fans the statement; the shells register circle-key-statement + the
    // catch-up pair over the rail, and refresh their key-event store as the lane's projection.
    keyRail,
    keyEmit,
    /** `fn(circleId)` after every key statement THIS device writes (it reaches no receive handler here); → unsubscribe. */
    onOwnKeyStatement: (fn) => { if (typeof fn !== 'function') return () => {}; ownKeyStatementListeners.add(fn); return () => ownKeyStatementListeners.delete(fn); },
    /** State the circle's policy on the governance lane: `{groupId, policy, version}` → the signed statement or null. */
    emitPolicyUpdate: policyUpdateEmit,
    registerSelfIdentity: (address, identity) => sa.registerSelfIdentity?.(address, identity) ?? false,
    forgetSelfIdentity:   (address) => sa.forgetSelfIdentity?.(address) ?? false,
    /** A persona's circle root moved (a re-key): the host registers the new per-circle addresses on its relays. */
    onCircleRootMoved: (fn) => { if (typeof fn !== 'function') return () => {}; circleRootMovedListeners.add(fn); return () => circleRootMovedListeners.delete(fn); },
    installCircleIdentities: async (circleIds) => {
      const out = await installCircleSigningIdentities({
        circleIds,
        circleAddressFor,
        circleIdentityFor,
        registerSelfIdentity: registerCircleSelf,
        onFailed: (cid) => console.warn(`[realAgent] no per-circle signing identity for ${cid} — this `
          + 'device signs that circle as its global identity, and messages sealed to its per-circle '
          + 'address cannot be opened.'),
      });
      // …and the address the previous root gives each circle, after a restart too: a member who was away through the
      // re-key knows only that one. Its key opens what is sealed to it and signs the envelope of a hand-over from it
      // (speakAsHeard.js); every statement is still signed by the current per-circle identity.
      for (const cid of Array.isArray(circleIds) ? circleIds : []) {
        const former = formerCircleAddressFor(cid);
        if (!former) continue;
        try {
          const identity = await personaOf(cid).previousCircleIdentityFor(cid);
          if (identity && registerCircleSelf(former, identity, { circleId: cid })) speakAsHeard.moved(cid, former);
        } catch (err) { console.warn(`[realAgent] the previous address of ${cid} is not listened at: ${err?.message ?? err}`); }
      }
      return out;
    },
    /** The previous root's address of a circle with its signer (`[]` without one): the shells register it on the relays
     *  that circle rides, beside the current (`registerCircleAddresses`' `formerAddressesFor`). */
    formerCircleAddressesFor: (circleId) => {
      const address = formerCircleAddressFor(circleId);
      const sign = address ? (personaOf(circleId).previousCircleAddressSignerFor?.(circleId) ?? null) : null;
      return address && sign ? [{ address, sign }] : [];
    },
    // G12 — bind a member's PER-CIRCLE address to their identity key, so this device can seal to it.
    // Without this, routing to a per-circle address (G13 step C) throws `No pubKey registered` above the
    // transport and every message holds. The shells call it with the circle roster, which already carries
    // `{pubKey, circleAddress}` per member. → `src/v2/circleAddressKeys.js` for the reasoning.
    registerPeerAddress: (address, pubKey, addrOpts) =>
      sa.registerPeerAddress?.(address, pubKey, addrOpts) ?? false,
    forgetPeerAddress:   (address) => sa.forgetPeerAddress?.(address) ?? false,
    /**
     * WHO is at this address — the person's canonical identity key, or the address itself when this
     * device has never been told they are the same peer.
     *
     * The linkage already exists and deliberately lives ONE layer down, device-local (`sa.resolver`,
     * "the one place that LINKS a person's per-circle addresses back to one person"): per-circle
     * unlinkability means that fact is nobody else's to see, so it is never derived on the wire or from
     * a shareable MemberMap. This is only the pass-through that lets a surface ask.
     *
     * Surfaces that name a PERSON — a DM thread, a contact row — key on this rather than on the address
     * a message happened to arrive at. Decided by Frits 2026-09-03: threads are keyed by identity, and
     * someone who is one person in the data does not get to appear as several. A genuinely separate
     * persona is a separate webid, not a second address for the same one.
     *
     * @param {string} address
     * @returns {string} the canonical identity key, or `address` unchanged
     */
    /**
     * Does one side refuse this peer's wire in this start (`{side: 'we-refused'|'they-refused', wire}`), or null. The
     * contact row reads it for its words; the send gate reads the same mark (`peerSend`).
     * @param {string} address
     */
    /**
     * The subtypes this peer answered it could not receive, in this start (its build is older): the words on its row.
     * @param {string} address
     * @returns {string[]}
     */
    notUnderstoodBy: (address) => (typeof address === 'string' && address ? notUnderstood.toldBy(address) : []),
    wireRefusal: (address) => {
      if (typeof address !== 'string' || !address) return null;
      try { return sa.agent?.wireRefusal?.(address) ?? null; } catch { return null; }
    },
    identityOfAddress: (address) => {
      if (typeof address !== 'string' || !address) return address;
      try { return sa.resolver?.pubKeyForAddr?.(address) || address; }
      catch { return address; }
    },
    /**
     * An answer to a request arrived (a DM threaded under the request's id): `fromAddr` is the envelope's VERIFIED
     * sender, as the transport handed it to the shell. Pinboard records who answered on this device's copy — the
     * webid the circle's roster binds that address to, and only on a request this device posted. Every shell's chat
     * door calls it; best-effort (an answer to anything else is dropped there and logged).
     */
    noteAnswer: async (fromAddr, requestId) => {
      if (typeof fromAddr !== 'string' || !fromAddr || typeof requestId !== 'string' || !requestId) return { recorded: false, reason: 'no-ids' };
      try { return (await rawPinboard('recordResponse', { requestId, senderAddress: fromAddr })) ?? { recorded: false }; }
      catch { return { recorded: false, reason: 'unavailable' }; }
    },
    // Decision 1 step 3 — feed the roster authorize. Called from `bindCircleAddressKeysFor`, i.e.
    // from the same read of the same rows that binds each member's address to their key: the two
    // facts are one fact, and reading them twice is how the two drift. Returns how many distinct
    // keys may now speak in the circle, so a caller can tell "recorded" from "the read came back
    // empty and I recorded nothing".
    async recordCircleSenders({ circleId, members } = {}) {
      const ownAddress = circleAddressFor(circleId);
      if (!ownAddress) return 0;
      let selfCircleKey = null;
      try { selfCircleKey = (await circleIdentityFor(circleId))?.pubKey ?? null; } catch { /* derive-only */ }
      // the send gate's index learns the same rows (members' circle addresses only, never my own row)
      try { circleAddressIndex.recordRoster(circleId, members, { selfWebid: chatId.pubKey }); } catch { /* the gate then sends as before */ }
      if (heldSends.size) redriveHeldSends().catch(() => {});   // a roster read may name an address a send waits on
      const keysBefore = circleSenders.snapshotFor(ownAddress)?.keys ?? [];
      const recorded = circleSenders.recordCircleRoster({
        circleId,
        ownAddress,
        members,
        // Our per-circle signing key. The static profile key is NOT admitted any more (2026-09-16): no own-device
        // lane speaks as it, and the one that had to — the enrolling device's first requests — speaks as the
        // person key now, which the authorizer admits live (`ownKeysLive`), rotation and all.
        selfKeys: [selfCircleKey].filter(Boolean),
        // …and our WEBID, because a founder's own row can carry a pubKey that is neither of those:
        // `deriveRoster` gives a founder no keys, so the row comes from the display cache and brings
        // this device's pinboard identity with it. Without this the row reads as a stranger's.
        selfWebid: chatId.pubKey,
        // …and under the addresses this device moved off by a re-key and still holds: a member that has not taken the
        // move yet asks us there (speakAsHeard.js), and an address with no roster drops what it hears
        alsoAt: speakAsHeard.movedOff(circleId).filter((a) => Boolean(sa.agent.security?.selfIdentityFor?.(a))),
      });
      // THE ROSTER GAINED A KEY (a member's address learned, by an announce or a seed): what this circle parked is judged
      // now, its one re-judge spent on the fuller roster (parkedRejudge.js)…
      if (parkedRejudge.afterRecord(circleId, keysBefore, circleSenders.snapshotFor(ownAddress)?.keys ?? [])) {
        // …and what this circle refused and DROPPED before the key landed comes back by one pull of its lanes
        refusalCatchUp.rosterGained(circleId);
      }
      return recorded;
    },
    /** Drop a circle's authorize snapshot — the circle was left. */
    forgetCircleSenders: (circleId) => forgetCircleRoster(circleId),
    /**
     * THE circle's store — one per circle, the `CircleItemStore` every typed item lives in and the one
     * the rail mirrors. Exposed because a composition that needs items (the lists service, and any
     * feature after it) must be handed THIS store rather than building one: "two stores for one circle
     * is a defect, not a design", and a second store is how a feature comes to reach no peer at all.
     */
    circleStoreFor: (circleId) => householdService.stores.getStore(circleId),
    /** The circle a shell has on screen: its roster is read next (the start queue calls it first). */
    readCircleRosterFirst: (circleId) => readCircleRosterFirst(circleId),
    /** A membership change landed in `circleId`: record again who may speak there (the sender check's half of a roster
     *  read, now; never the peer bindings). On EVERY device, not only the one that made the change. */
    rereadCircleSenders: (circleId) => rereadCircleRoster(circleId),
    /** Diagnostics for `/security-status`: how strong this device's membership check actually is. */
    circleSenderAuthorization: () => ({
      installed:               !!sa.senderAuthorizerInstalled,
      circles:                 circleSenders.circleAddressCount,
      unknownRosterRefusals:   circleSenders.unknownRosterRefusals,
      refusedStrangers:        circleSenders.refusedStrangers,
      // B6 — the two halves of "is per-circle signing enforced here, and how far is it done?"
      refusedCanonicalSigners: circleSenders.refusedCanonicalSigners,
      canonicalOnlyMembers:    circleSenders.canonicalOnlyMembers,
    }),
    // Decision B (SENSITIVE) — sign the cross-circle link challenge with the SOURCE circle's
    // key (seed-derived, no vault) so a "continue as an existing self" claim is PROVABLE. The
    // join wizard passes this on the redeem seam; the admin verifies it before recording.
    // …and it names the member: the circle's own self in the circle being joined or announced (the persona there), so a
    // copy of this proof cannot be used by anyone else (link proof v2, L917).
    signCircleLink: (circleId, groupId, address, memberRef = null) => signCircleLinkFromSeed(circleSeedFor(circleId), circleId, groupId, address, memberRef ?? circleSelfRef(groupId)),
    /**
     * Mount an app's LOCAL ops on this agent's waist — today `basis`, whose handlers end in the
     * device's own affordances (a picker, a camera, a panel, a pod login) and so cannot be agent
     * skills. A shell calls this after boot with its seam-rich `createLocalBuiltins` table; until it
     * does, the default table above serves the ops that need nothing but the agent.
     *
     * Deliberately a REPLACE, not a merge: a half-mounted table is the shape that produces "some rows
     * work", which is harder to see than none working.
     *
     * @param {string} appOrigin  'basis' (the only local app today)
     * @param {Record<string, Function>} ops  opId → handler, e.g. `createLocalBuiltins({…})`
     */
    /**
     * Hear that a circle changed here: `fn(circleId, { origin: 'own' | 'landed' })` after this node's own write and after
     * a member's write landed (the own-devices scope included). Names the circle only — a listener reads what it needs.
     * @returns {() => void} the unsubscribe
     */
    onCircleChanged: (fn) => {
      if (typeof fn !== 'function') return () => {};
      circleChangedListeners.add(fn);
      return () => { circleChangedListeners.delete(fn); };
    },
    /**
     * Hear that the agent registry changed — a profile's facts, a persona, a device (its own writes, and a sibling's facts
     * landing through them). `fn()`; returns the unsubscribe. Mij's head listens: those facts are no circle's items.
     */
    /**
     * Hear that the restore's hold changed: a retire it stopped (unfinished), a retire that went through, the hold lifted.
     * `fn()`; returns the unsubscribe. Today's head listens: the retire card is no circle's item and no log entry.
     */
    onRestoreHoldChanged: (fn) => {
      if (typeof fn !== 'function') return () => {};
      restoreHoldListeners.add(fn);
      return () => { restoreHoldListeners.delete(fn); };
    },
    onRegistryChanged: (fn) => {
      if (typeof fn !== 'function' || typeof agentsRegistryRef?.onChanged !== 'function') return () => {};
      return agentsRegistryRef.onChanged(fn);
    },
    mountAppOps: (appOrigin, ops, manifest = null) => {
      if (appOrigin === 'basis') {
        mountedBasisOps = ops && typeof ops === 'object' ? ops : null;
        return;
      }
      // Any other local app must bring its MANIFEST, because that is what says which ops exist —
      // basis's is known here, another app's is not, and a table with no contract behind it is exactly
      // the "feature only its own screen can open" this mechanism exists to end.
      if (!manifest?.operations) throw new Error(`mountAppOps: "${appOrigin}" needs its manifest`);
      if (ops && typeof ops === 'object') mountedLocalApps.set(appOrigin, { manifest, ops });
      else mountedLocalApps.delete(appOrigin);
    },
  };
  // (Run HERE, at the END of boot: from its old place it raced boot — it reads pinboard's circle list and writes through the
  // waist, and a heal that got there before either existed read nothing or wrote nothing, silently.)
  // Every circle this device is in belongs on the restore list. A create writes its record after answering; one
  // that did not land (an agents store that was down) is written here, at the next boot. Not awaited: boot does
  // not wait on it, and each write is bounded.
  healRestoreList({
    circleIds: async () => circleIdsFrom(await rawPinboard('listMyCircles', {}))
      .filter((id) => id && id !== 'household' && id !== tasksPrimaryCircleId),
    memberships: () => readSelfCircleMemberships(),
    addressFor: circleAddressFor,
    write: (circleId, address) => callSkill('agents', 'setProfileCircleMembership', { id: profileIdOf(circleId), circleId, address }),
    log: (msg) => { if (typeof console !== 'undefined') console.warn(msg); },
  }).catch(() => { /* the next boot tries again */ });
  // ...and each persona's, over ITS circles (pinboard asked AS it), ITS record and ITS address — written under its own
  // profile, which also gives the circle back its binding when the record was what had gone missing.
  for (const [pid, rt] of personas) {
    if (pid === 'default' || !rt?.chatId?.pubKey) continue;
    healRestoreList({
      circleIds: async () => circleIdsFrom((await chatAgent.invoke(pinboardAgentRef.current.address, 'listMyCircles', [DataPart({})], { actAs: rt.chatId.pubKey }))?.[0]?.data ?? null),
      memberships: async () => circleMembershipsOf((await agentsRegistryRef?.lookup?.(pid)) ?? {}),
      addressFor: (circleId) => rt.circleAddressFor(circleId),
      write: (circleId, address) => callSkill('agents', 'setProfileCircleMembership', { id: pid, circleId, address }),
      log: (msg) => { if (typeof console !== 'undefined') console.warn(msg); },
    }).catch(() => { /* the next boot tries again */ });
  }
  // THIS DEVICE ON THE PERSON'S PRIVATE DEVICE MAP: its default wire id and its internal id, as a `device-link` row in
  // the own-devices scope (sealed, carried between the person's own devices only). The revoke ceremony on another
  // device reads it to retire this one under every persona it holds. Written once; best-effort (the next boot retries).
  // ONE ROW PER SELF this device holds — that self's wire id of it, written AS that self, so it rides that self's own lane
  // to that self's devices: a device that shares only Werk with this one still finds it, by the id it knows it by.
  {
    const writeDeviceLink = (pid) => {
      const rt = personas.get(pid);
      const myWire = rt?.enrolledDevice?.deviceId ?? null;
      const myInternal = persona.internalDeviceId ?? null;
      const by = pid === 'default' ? chatId.pubKey : rt?.chatId?.pubKey;
      if (!myWire || !myInternal || !by) return;
      getOwnStore().then(async (st) => {
        const have = ((await st.list?.()) ?? []).some((it) => it?.type === 'device-link' && it.wireId === myWire && it.internalId === myInternal);
        if (!have) await st.put({ type: 'device-link', id: `device-link:${myWire}`, wireId: myWire, internalId: myInternal }, { by });
      }).catch((err) => console.warn(`[device-map] this device is not on the private device map yet (the next boot retries): ${err?.message ?? err}`));
    };
    for (const pid of personas.keys()) writeDeviceLink(pid);
    onPersonaStarted = writeDeviceLink;   // …and a persona that starts later (created here, or handed) writes its own
  }
  apiComposed = true;
  for (const cid of rostersToRead) scheduleRosterRead(cid);
  rostersToRead.clear();
  // the circles opened before the chat rail and the API existed: what a restart still owes them goes out now
  { const early = [...seedWaitingRef.pending]; seedWaitingRef.pending.clear(); for (const cid of early) reFanOwedChat(cid); }
  runRosterLine();
  // a circle still held for sealing from before this start (a re-key whose rotation never came): its rotation is tried again
  if (sealHold.circles().length) Promise.resolve().then(() => retryHeldRotations()).catch(() => {});
  selfAgent = api;
  return api;
}
