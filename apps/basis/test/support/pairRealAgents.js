/**
 * pairRealAgents — wire two REAL basis app agents together in-process over a
 * shared InternalBus and drive the full application-level circle join between
 * them, deterministically, in node.
 *
 * This is the node-level analogue of the browser pairing journey
 * (`test-browser/journeys.spec.js` + `peerHarness.js`): instead of two isolated
 * browser contexts talking over NKN, it boots two `createRealHouseholdAgent()`
 * instances and connects their chat secure-mesh agents with a genuine
 * `InternalTransport` on ONE shared `InternalBus` — the exact wiring pattern
 * `packages/secure-agent/test/sendRouteResolution.test.js` uses. Delivery is
 * in-process microtask-async (no sockets / relay / network), so the full app
 * join runs in seconds and never flakes.
 *
 * It reuses the SAME production op/handler modules the web + mobile shells use —
 * no bespoke re-implementation of the join protocol:
 *   - create + invite   : createGroupState.finalSubmit → pinboard.createGroupV2,
 *                         then v2/circleInvite.buildCircleInviteUri.
 *   - join / redeem      : v2/circleInvite.joinCircleFromInvite →
 *                         joinGroupState.finalSubmit (setMyHandle →
 *                         redeemMembershipCode → sendPeerRedeem fallback →
 *                         recordRemoteRedemption mirror).
 *   - peer bridge        : the real inbound router (handlers/peerRouter) + the
 *                         real group-redeem request/response handlers
 *                         (handlers/groupRedeem) + the circle-address hand-over (v2/circleAddressAnnounce).
 *
 * The ONE test-only seam: the browser shell wires the inbound peer router inside
 * `realAgent.connectPeerTransport({ nknLib, onPeerMessage })`. We don't call that
 * (there is no nknLib in node), so we hand `onPeerMessage` to the factory via its
 * existing `secureAgentOpts` pass-through (a late-binding ref, so the router — which
 * needs the booted agent's callSkill/sendPeerMessage — is attached after boot). That
 * handler goes through the agent's own routed receive (`agent.receiveThrough`), the
 * composition connectPeerTransport builds its receive from: without it the bus skipped
 * the ask-back filter, `speakAsHeard.read` and the rest of the chain, and bus walks were
 * green where the relay showed a bug.
 */
import { contactRowNamed } from '../../src/v2/contactId.js';
import { circleMediaDoors } from '../../src/v2/circleMediaFan.js';
import { AsyncLocalStorage } from 'node:async_hooks';
import { flushPendingSaves } from '@onderling/local-store';

import { InternalBus, InternalTransport } from '@onderling/core';
import {
  sealingPublicKeyFromNetworkKey, makeOpener,
  establishKeyEvent, rotateKeyEvent, readKeyChain, currentGroupKey,
  sealForAudience,
  PodClient, generateKeypair as podGenerateKeypair,
} from '@onderling/pod-client';
import { createPseudoPod, createMemoryBackend } from '@onderling/pseudo-pod';
import { createCircleCacheMedium } from '../../src/v2/circleCacheMedium.js';
import { VaultMemory } from '@onderling/vault';
import { setDeviceDelegation } from '@onderling/agent-registry';
import { makeKeyEventLogSink, recipientWebidsFromRoster } from '@onderling/kring-host/keyEventLogSink';

import { createRealHouseholdAgent } from '../../src/web/realAgent.js';
// G13 step C — the harness must do what the app does at boot, or every send routes to a per-circle
// address nobody bound. See `registerCirclePresence` in circleApp.js / agentBundle.js.
import { registerCircleAddresses } from '../../src/v2/circleAddressRegistration.js';
import { bindCircleAddressKeysFor } from '../../src/v2/householdRosterPairing.js';
import { runKeyAudienceCheck } from '../../src/v2/keyAudienceCheck.js';
import { createCirclePodProducer, createCircleControlAgentRouter, memberStatusReader } from '../../src/v2/circlePodProducer.js';
import { openerForIdentity } from '../../src/v2/sharedCopyOpener.js';
import { createKeyEventStore, openViaKeyEvents } from '../../src/v2/keyEventStore.js';
import { makePeerRouter, NOT_TAKEN } from '../../src/core/handlers/peerRouter.js';
// The contact-thread channel + its own-devices fan — composed here ONLY when a walk asks for it
// (`contactChannel: true`), so every existing node keeps sending contact turns to `received`.
import { createContactThreadChannel } from '../../src/v2/contactThreadChannel.js';
import { createPairRoster, findPairCircle } from '../../src/v2/pairRoster.js';
import { consumeCircleEntry } from '../../src/v2/enrollOffer.js';
import { announceOwnCircleAddress } from '../../src/v2/circleAddressAnnounce.js';
import { makeCircleGroupsIndex, makeCircleMembraneOpts } from '../../src/v2/circleMembrane.js';
import { makeCircleReachable } from '../../src/v2/householdRosterPairing.js';
import { createContactDmStore } from '../../src/v2/contactDmStore.js';
import {
  makeKeyPeerHandler, KEY_STATEMENT_BROADCAST, KEY_CATCHUP_SUBTYPES, projectKeyEventsIntoStore, keyLaneLanded,
} from '../../src/v2/keyRail.js';
import { makeGovernanceCatchUp } from '../../src/v2/governanceCatchUp.js';
import { missingAddressHooks } from '../../src/v2/missingAddresses.js';
import {
  makeHandleGroupRedeemRequest,
  makeSendGroupRedeemRequest,
  makeHandleGroupRedeemResponse,
  lateRedeemSender,
  REDEEM_WAIT_MS,
} from '../../src/core/handlers/groupRedeem.js';
// B2 — the exact per-circle address announcing wiring both shells use.
import {
  makeCircleAddressAnnouncePeerHandler, propagateCircleAddressesAfterJoin, ownAnnouncementFor,
} from '../../src/v2/circleAddressAnnounce.js';
import { EventLog } from '../../src/eventLog.js';
import { makeChatRail, makeChatPeerHandler, makePodChatCatchUp, CHAT_STATEMENT_BROADCAST, CHAT_CATCHUP_SUBTYPES } from '../../src/v2/chatRail.js';
import { createCirclePodCustody } from '../../src/v2/circlePodCustody.js';
import { serveMembersOnly, carryLandedStatement, restoreHoldHooks, pullCircleLanes, membershipLanded, heldLandingsCarryOn, spineCatchUp } from '../../src/v2/circleLanes.js';
import { makeFrontierReplay } from '../../src/v2/frontierReplay.js';
import { makeItemsPeerHandler, ITEMS_BROADCAST, ITEMS_CATCHUP_SUBTYPES } from '../../src/v2/itemsRail.js';
import { makePodLaneCatchUp, podReadBackLanes } from '../../src/v2/podLaneCatchUp.js';
import { ITEMS_LANE } from '../../src/v2/itemsManifest.js';
import { OWN_DEVICES_SCOPE } from '../../src/v2/grantsManifest.js';
import { GRANTS_BROADCAST } from '../../src/v2/grantsRail.js';
import { rosterBindingVerifier, makeMembershipPeerHandler, makeGapAsk, MEMBERSHIP_BROADCAST, MEMBERSHIP_CATCHUP_SUBTYPES } from '../../src/v2/membershipRail.js';
import { makeCircleGovernancePeerHandler, makeCircleReportPeerHandler } from '../../src/v2/circleLogReceiver.js';
import { makeGovernanceRail } from '../../src/v2/governanceAppWiring.js';
import { narrowReportStatements } from '../../src/v2/reportLane.js';
import { applyRulesUpdates } from '../../src/v2/rulesUpdateLane.js';
import { makeCirclePolicyLane, makePolicyHeadStore, membersOfViaSkill } from '../../src/v2/policyUpdateLane.js';
import { createCirclePolicyStore } from '../../src/v2/circlePolicyStore.js';

import {
  initialState as createGroupInitialState,
  chooseKind as createGroupChooseKind,
  finalSubmit as createGroupFinalSubmit,
  loadFounderHandle,
  setStoragePolicy as createGroupSetStorage,
} from '../../src/core/wizards/createGroupState.js';
import { buildCircleInviteUri, joinCircleFromInvite } from '../../src/v2/circleInvite.js';
import { createConnectionPoints, circleRelayUrls, recordJoinedCirclePoints, recordMadeCirclePoints, inviteRelayUrl } from '../../src/v2/connectionPoints.js';

/** Quiet logger so the handler modules don't spam the test output. */
const QUIET = { info() {}, warn() {}, error() {}, debug() {} };

/**
 * Resolve once `pred()` is truthy, polling briefly. Keeps the in-process async
 * (HI handshake + peer-bridge round-trip) deterministic without a fixed sleep.
 * Mirrors the helper in sendRouteResolution.test.js.
 */
export async function until(pred, { timeout = 4000, step = 10 } = {}) {
  const start = Date.now();
  for (;;) {
    const v = await pred();
    if (v) return v;
    if (Date.now() - start >= timeout) return v;
    await new Promise((r) => setTimeout(r, step));
  }
}

/**
 * Boot ONE real app agent with a late-bound inbound peer router. The router is
 * attached AFTER boot (it closes over the agent's callSkill/sendPeerMessage), so
 * the factory receives a ref-indirecting `onPeerMessage` at construction.
 *
 * @returns {Promise<{
 *   agent: object,
 *   pubKey: string,
 *   received: Array<{from: string, payload: object}>,
 *   sendPeerRedeem: Function,
 *   pendingMap: Map<string, object>,
 * }>}
 */
/** Every live node this process booted — the harness default chat-binding resolves through it. */
const LIVE_NODES = new Set();

/**
 * `itemsLane: true` composes a DEVICE LOG into this node and registers the items-lane receiver, so item
 * writes ride the signed lane instead of the legacy unsigned mirror — the production carry on both shells.
 *
 * It is opt-in rather than the harness default ON PURPOSE. A device log also turns on the membership
 * rider and re-roots chat, and wiring those into every node is exactly the change that broke the
 * stolen-device walk's strict-verify equilibrium once before (reverted, three-party-walk session). Tests
 * that need items to CROSS between agents ask for the lane; tests probing verify/eviction equilibrium
 * keep the minimal composition. Same shape as `verifyChatBinding`: the harness offers the production
 * wiring, the test decides it needs it. (Since 2026-09-14 a node that HAS the rail also gets the
 * membership lane's receive half and catch-up pair registered — the same entries the shared lane table
 * makes — so an address-revoke fanned to it lands; two walks had wired that by hand. The full suite
 * stayed green: the equilibrium tests keep the minimal composition, which has no rail.)
 */
export async function bootRealAgentNode(label = 'agent', { cardPointsMayBeLocal = true, redeemTimeoutMs = REDEEM_WAIT_MS, agentOpts = {}, verifyGovernanceBinding = null, verifyChatBinding = null, itemsLane = false, settingsLane = false, contactChannel = false, pairRoster: wantPairRoster = true, podWebId = null, centralPod = null, podMedium = false, membrane = null, joinReask = null } = {}) {
  const routerRef = { fn: null };
  // what the bus hands an envelope to: the agent's own routed receive around this node's router (set after boot)
  const busReceiveRef = { fn: null };
  // A CENTRAL POD (opt-in, `makeCentralPod()`): the shared custody module both shells compose
  // (`createCirclePodCustody`), over ONE pod every node of the walk is handed, with the posture the walk names.
  // The shells hand the same three seams: the send path's data move, the pod write, the pod chat read-back.
  const podCustody = centralPod ? createCirclePodCustody({
    ensureCirclePod: async (cid) => ({ podClient: centralPod.clientFor(label), circleRootUri: `${centralPod.root}circles/${cid}` }),
    policyFor: async () => ({ pod: centralPod.pod ?? 'personal', storagePosture: centralPod.storagePosture ?? 'p0' }),
    sealStrategyFor: async () => null,
  }) : null;
  const podAgentOpts = podCustody ? { pinboardCircleDataMove: podCustody.circleSendDataMove, pinboardPodWrite: podCustody.circlePodWrite } : {};
  // `podMedium`: the circle stores run over the cache medium, as a shell's `provisionCircleMedium` does for a pod circle (a
  // row written through to the pod, never read back by its id); the default household circle stays local
  if (podCustody && podMedium) {
    podAgentOpts.provisionCircleMedium = (cid) => (cid === 'household' ? null : createCircleCacheMedium({
      localBackend: createMemoryBackend(), deviceId: `${label}-${cid}`, resolvePod: () => podCustody.resolveCirclePodCustody(cid),
    }));
  }
  // The device log the lane rides. Handed to the factory below exactly as both shells hand theirs.
  const deviceLog = itemsLane ? new EventLog({ initial: [], muted: [] }) : null;
  const received = [];
  // A sealed circle's log carries key-events + sealed content over the real transport. Key-events are recorded
  // by the PRODUCTION receive handler (`makeHandleGroupKeyEvent`) into the PRODUCTION per-circle key-event log
  // (`createKeyEventStore`) — the exact modules circleApp.js wires. No harness stand-in records the key-event:
  // the real peer-router → real handler → real store is what makes the removed-member scenario pass. (Sealed
  // CONTENT delivery still lands in a plain list here — that is transport/hold-forward, a separate concern.)
  const keyEventStore = createKeyEventStore();
  const sealedContent = [];

  // S4 — a per-node control-agent router over this node's own circle-producer map, wired as the pinboard
  // agent's `controlAgent`. For an UNSEALED (p0) circle the map stays empty → getProducer returns null →
  // the redeem/leave membership hooks no-op (the pre-S4 behaviour the default harness relies on). A SEALED
  // circle (`sealCircleViaProducer`) registers a producer here, so the REAL `removeMember` op routes into
  // the producer's control agent, which fans the rotation key-event through the injected sink.
  const circlePods = new Map();
  // as both shells build it: every join's key change re-asks the member's status (the agent is bound before any join)
  const circleControlAgentRouter = createCircleControlAgentRouter((id) => circlePods.get(id) ?? null, {
    memberStatusOf: memberStatusReader((...a) => agent.callSkill(...a)),
    audienceCheck: (gid, prod) => runKeyAudienceCheck({ circleId: gid, producer: prod, callSkill: (...a) => agent.callSkill(...a) }),
  });

  // The peer → kringen index the shells keep (`circleGroupsIndex`): which circles this device shares with a peer —
  // what the DM seal reads a contact's root-revealed key from, and what the pair roster's route needs.
  const groupsIndex = makeCircleGroupsIndex();
  // The connection points, as both shells keep them: a circle is recorded on the relay it rides (at a join, from the
  // invite; at a create, from the relay this device knows), and the agent scopes a send by that record.
  const points = createConnectionPoints();
  const relayRef = { url: null };   // this node's own relay, set when it connects over one (`connectNodesOverRelay`)
  const agent = await createRealHouseholdAgent({
    circlesForPeer: (addr) => groupsIndex.groupsFor(addr),
    circlePointsFor: (cid) => circleRelayUrls(points.list(), cid),
    // every relay of a test is on this machine: a card's point there is used, as a public one is on a real device
    // (a test of the rule itself boots with `cardPointsMayBeLocal: false`, the default of every shell)
    cardPointsMayBeLocal,
    onCircleMade: ({ circleId }) => recordMadeCirclePoints({ store: points, circleId, saved: relayRef.url }),
    // Test-only seam: a shell's transport reaches the agent through connectPeerTransport; the in-process bus reaches
    // the secure agent without it, by the secureAgentOpts pass-through. It goes through the SAME routed receive
    // (`agent.receiveThrough`, the one connectPeerTransport builds its receive from), so a bus walk takes every step a
    // relay walk takes (test/fitness/busReceiveIsTheShellReceive.test.js). Ref-indirected: the receive and the router
    // are built after boot, with the live callSkill/sendPeerMessage.
    secureAgentOpts: {
      onPeerMessage: (env) => busReceiveRef.fn?.(env),
      // `membrane: { overrideStore, policyStore }` (opt-in): the receive membrane as the shells compose it, over this
      // node's own groups index (the roster feed fills it)
      ...(membrane ? makeCircleMembraneOpts({ overrideStore: membrane.overrideStore, groupsIndex, policyStore: membrane.policyStore ?? null }) : {}),
    },
    // The real per-circle control-agent router (S4) — the same one circleApp.js wires as pinboardControlAgent.
    pinboardControlAgent: circleControlAgentRouter,
    // A fresh, code-minting REAL circle must show only real members — keep demo
    // scaffolding off so rosters carry exactly the creator + real joiners.
    seedDemoData: false,
    // Opt-in (see `itemsLane` above): with a device log the factory builds the items rail + emitter, and
    // the publish valve routes every item write onto the signed lane instead of the unsigned mirror.
    ...(deviceLog ? { deviceLog } : {}),
    // The person's address-fallback setting is OFF by default — as on every real device unless the person chose it. A
    // walk that needs the opt-in path says so (`agentOpts: { allowAddressFallback: true }`); with the harness defaulting it
    // ON, a walk proved the opt-in path and hid every case where the production default does not deliver.
    allowAddressFallback: false,
    // the central pod's send seams (empty without one)
    ...podAgentOpts,
    // as the box composes it: a roster read asked from inside its own run is refused, and the test that caused one fails
    // (test/support/rosterReentryCheck.setup.js): the shared code the phone runs is held to it by every test that boots a node
    rosterReadContext: new AsyncLocalStorage(),
    // Per-test agent options, threaded straight into the production factory. The one this exists
    // for today is `allowAddressFallback: false` — the per-user "rather undeliverable than routed
    // over my one global key" setting. A test that claims to prove per-circle addressing works
    // must be able to turn the escape hatch OFF; with it on, every such test also passes when the
    // addressing is broken, which is the failure mode this whole area keeps producing.
    ...agentOpts,
  });
  busReceiveRef.fn = agent.receiveThrough((env) => routerRef.fn?.(env));

  const pubKey = agent.identity.chat.pubKey;
  agent._circleGroupsIndex = groupsIndex;   // the roster feed fills it (householdRosterPairing), as the shells do
  const callSkill = (app, op, args) => agent.callSkill(app, op, args);
  // The options travel: a lane's `circleId` is what makes its request leave as the circle identity.
  const sendPeer = (addr, payload, opts) => agent.sendPeerMessage(addr, payload, opts);

  const pendingMap = new Map();
  // The circle chat's device log — what the chat rail below lands each verified statement on (the shells' wiring).
  // ONE LOG, as every shell has: where a node has a device log, its receivers (chat, governance, reports) land on that
  // same log (web: circleApp hands one `eventLog` as the agent's deviceLog AND to its receive rails; the phone and the
  // box the same). A separate log here made the agent's own readers of those lanes blind on this harness only.
  const chatEventLog = agentOpts.deviceLog ?? deviceLog ?? new EventLog({ initial: [], muted: [] });
  // The chat RAIL — the exact receive wiring the shells use: a fanned statement verifies (signature +
  // key↔ref binding) and lands as the ONE render entry. The harness's LEGACY pairing records no
  // circleAddress roster rows, so the DEFAULT binding here resolves through the live in-process node
  // registry: it asks the claimed member's OWN agent for its circle key and compares — the same fact a
  // roster row attests, established through the test process's omniscience instead of the announce flow.
  // A test probing binding FAILURE overrides with `verifyChatBinding`; `'production'` leaves the rail its own.
  const rosterBinding = rosterBindingVerifier(callSkill);
  const chatRail = makeChatRail({
    // the restore's hold, as the agent's own lane asks it: a restored node signs no line until its history answered
    mayChain: agent.restoreMayChain ?? null, cannotSpeakIn: agent.cannotSpeakIn ?? null,
    eventLog: chatEventLog,
    circleIdentityFor: agent.circleIdentityFor,
    myRef: agent.identity.chat.pubKey,
    callSkill,
    verifyBinding: verifyChatBinding === 'production' ? null : verifyChatBinding ?? (async (q) => {
      const { author, ref, circleId } = q ?? {};
      // MEMBERSHIP FIRST, from the circle's own record — the same question production's verifier
      // asks. A binding is two facts: this key belongs to this ref, AND this ref belongs to this
      // circle. The in-process shortcut below answers only the first, and it used to answer the
      // whole question, so a REMOVED member — who still holds their per-circle key — kept binding
      // on every content lane. The harness could not show an eviction holding even once the
      // production verifier was fixed to fold the spine; it was answering a different question.
      //
      // The shortcut only ever substituted for a missing ADDRESS row (the legacy pairing records
      // rows without `circleAddress`), never for membership. So membership is checked here and the
      // shortcut keeps the narrow job it was written for. A circle with NO roster rows at all is a
      // composition that never recorded membership: there the roster has nothing to say and the
      // shortcut stands alone, as before.
      let roster = [];
      try {
        const r = await callSkill('pinboard', 'listGroupMembers', { groupId: circleId });
        roster = Array.isArray(r?.members) ? r.members : [];
      } catch { roster = []; }
      if (roster.length && !roster.some((m) => (m?.webid ?? m?.addr ?? m?.ref) === ref)) return false;

      // IN-PROCESS: the test-process omniscience (ask the claimed member's OWN agent for its
      // circle key) — authoritative and constant-time for every node in THIS process, so the legacy
      // pairing tests keep their exact ingest timing (a variable-latency verify reorders a
      // concurrent flush burst — the offline-hold walk pinned that).
      for (const n of LIVE_NODES) {
        if (n.pubKey !== ref) continue;
        try { return (await n.agent.circleIdentityFor(circleId))?.pubKey === author; } catch { return false; }
      }
      // CROSS-PROCESS: the node is not in this process — the derived roster's proven address set is
      // the only fact that exists here, and it is exactly what a real device holds. This is the
      // three-party walk's receive half: three OS processes, one relay, no shared registry.
      try { return await rosterBinding(q); } catch { return false; }
    }),
  });
  // …and what it held goes out as the hold's answers free it, as the agent's own lane does (realAgent: chatRail.signHeld)
  agent.onRestoreAnswer?.(async () => {
    for (const { circleId, statement } of await chatRail.signHeld()) {
      callSkill('pinboard', 'broadcastCircleChatStatement', { groupId: circleId, event: statement, msgId: statement.body.subject, ts: Date.now() }).catch(() => {});
    }
  });
  // ── The contact thread (opt-in) ────────────────────────────────────────────────────────────────
  // Composed the way a shell composes it: the shared channel over the shared DM store, handed the
  // agent's ready-made own-devices fan. A DM is addressed to a PERSON, so on a relay it lands at
  // whichever of that person's devices holds the profile address — the fan is what carries it to
  // the others, and this is the composition that exercises it end to end.
  const contactTurnsSeen = [];       // turns that arrived from one of MY OWN devices
  const contactTurnsRefused = [];    // fanned turns this node refused, with the reason
  const notedPeers = new Set();      // senders the contact channel made a row of (the shells' peer-graph upsert)
  const returned = [];               // hidden contacts a landed turn brought back (the shells' `onReturned`), in order
  // the pair roster (L105), composed as both shells do — the redeem sender is built below, late-bound
  const pairSeams = { sendPeerRedeem: null, pullLanes: null };
  // The post-join step EVERY join runs, as both shells compose it (web `circleOnJoined`, mobile `onCircleJoined`): register
  // this device's per-circle address, bind the others', PULL the circle's lanes, then announce. One function, handed to the
  // pair roster below AND to `joinExistingCircle`'s wizard join. Without it on the wizard join, this device's per-circle
  // address was never on the bus, so the admin's membership fan to it was held unreachable and a co-member never learned a
  // later joiner; the harness's mesh introductions hid that (no shell sends them).
  const onJoined = async ({ circleId, invite = null }) => {
    const r = await makeCircleReachable({
      agent, circleId, invite,
      // the joined circle's point from what the invite carried, as both shells record it
      recordPoints: ({ invite: inv, circleId: cid }) => recordJoinedCirclePoints({ store: points, invite: inv, circleId: cid }),
      // the presence half as the shells run it: this device's per-circle address (and the person address) bound on
      // its transport, so a message to it over the pair roster can land — `bindCircleAddresses`, for this node
      registerCirclePresence: async () => { if (pairSeams.presenceTakes) await new Promise((r) => { setTimeout(r, pairSeams.presenceTakes); }); return pairSeams.bindSelf?.(circleId); },
      pullLanes: (cid) => pairSeams.pullLanes?.(cid),   // every lane, the key's too, as web, phone and box pull them
    });
    // …and ANNOUNCE (the shells' presence step does: prime, then announce) — this device's address with its ceremony
    // commitment, which is what lets the other side fold this person's rotations
    try { await announceOwnCircleAddress({ agent, circleId, logger: QUIET }); } catch { /* the next boot re-announces */ }
    return r;
  };
  const pairRoster = createPairRoster({
    selfWebid: pubKey,
    selfWebidOf: (personaId) => agent.personaWebid?.(personaId) ?? null,   // as the shells compose it
    // a pair circle founded through the point: its invite waits for the creation to land here (as every shell composes it)
    createLanded: (cid) => agent.circleCreateLanded?.(cid) ?? true,
    ownAddresses: () => agent.ownAddresses?.() ?? [],   // every self of this person, as the shells compose it
    callSkill: (app, op, args) => callSkill(app, op, args),
    sendPeerRedeem: lateRedeemSender(() => pairSeams.sendPeerRedeem),   // as the three shells
    circleAddressFor: (cid) => agent.circleAddressFor?.(cid) ?? null,
    signCircleLink: (cid, gid, addr) => agent.signCircleLink?.(cid, gid, addr) ?? null,
    // the post-join step as the shells run it (above): register, bind, PULL the circle's lanes, announce
    onJoined,
    identityOf: (addr) => agent.identityOfAddress?.(addr) ?? addr,
    announceOwn: (cid) => announceOwnCircleAddress({ agent, circleId: cid, logger: QUIET }),
    // the handle this person joins under, as the shells read it (their own whoAmI handle), not the node's label
    myHandle: async () => { try { return (await agent.callSkill('pinboard', 'whoAmI', {}))?.handle ?? null; } catch { return null; } },
    logger: process.env.PAIR_ROSTER_LOUD ? console : QUIET,
  });
  const contactThreadChannel = contactChannel
    ? createContactThreadChannel({
        selfFor: (peerAddr) => agent.contactSelf?.(peerAddr) ?? null,   // as the shells compose it
        sendToPeer: (addr, payload, opts) => (opts ? agent.sendPeerMessage(addr, payload, opts) : agent.sendPeerMessage(addr, payload)),
        itemStore:  createContactDmStore({ dataSource: null, localActor: pubKey }),
        // the shells' peer-graph upsert, recorded: the senders this device would list in Contacten
        notePeer:   (addr) => { notedPeers.add(addr); },
        // a carried turn lands in the thread keyed by identity, as both shells and the box compose it
        identityOf: (addr) => agent.identityOfAddress?.(addr) ?? addr,
        // a hidden contact who writes again comes back (L106), composed as the shells do: the book says who is
        // hidden; the landing unhides the row. Recorded too, so a walk can assert the marker's moment.
        isKept: (id, to) => agent.isKeptContact?.(id, to) ?? false,   // as the shells compose it: receipts only to kept contacts
        isHidden: async (contactId) => contactRowNamed((await agent.callSkill('pinboard', 'listContacts', {}))?.contacts, contactId)?.hidden === true,
        onReturned: async (contactId) => { await agent.callSkill('pinboard', 'setContactHidden', { webid: contactId, hidden: false }); returned.push(contactId); },
        // the first message carries my card; an arriving card goes into the book — as the shells compose it
        myCard: async (personaId = null) => { try { return (await agent.callSkill('pinboard', 'getContactShareQr', personaId ? { persona: personaId } : {}))?.payload ?? null; } catch { return null; } },
        onCard: async ({ card, persona = null }) => { await agent.callSkill('pinboard', 'addContactFromQr', { payload: card, ...(persona ? { persona } : {}) }); },
        sealFor: agent.contactSeal?.sealFor ?? null,   // sealed to the person's current key, as the shells compose it
        openFor: agent.contactSeal?.openFor ?? null,
        authFor: agent.linkedTurnAuth ?? null,          // a turn to a linked bot carries this device's statement, as the shells compose it
        messageRequests: agent.messageRequests ?? null,   // a stranger's first message is a request, as the shells compose it
        offeringAsks: agent.offeringAsks ?? null,   // a question about what I offer is judged behind the door, as the shells compose it
        localActor: pubKey,
        fanToOwnDevices: agent.contactTurnFan,
        // the pair roster (L105), composed as both shells do. A walk of the CARD-ONLY path (the chain pull after a
        // rotation, the profile address) switches it off.
        ...(wantPairRoster ? { pair: pairRoster } : {}),
      })
    : null;
  /** A turn that arrived DIRECTLY (a contact's DM or a bot's reply): store it, which also fans it. */
  const landContactTurn = ({ contactId: named, fromAddr, text, messageId, replyTo, ts, buttons, held, offeringAsk, offeringAnswer }) => {
    // the thread is keyed by IDENTITY (the shells' `identityOf`): a turn over the pair roster arrives from the
    // contact's per-circle address there, and must land in the same thread as one from their profile address
    const contactId = named ?? agent.identityOfAddress?.(fromAddr) ?? fromAddr;
    contactThreadChannel?.persistInbound({ contactId, fromAddr, text, messageId, replyTo, ts, buttons, held, offeringAsk, offeringAnswer })
      ?.catch?.(() => { /* durability is best-effort here, as in the shells */ });
  };

  // The chat lane's catch-up — the same frontier replay the shared lane table builds for both shells
  // (`circleLanes.js`), so a walk can pull a circle's conversation from a member by address the way
  // the enrol/restore consume does (`contentPulls`).
  // the restore's hold hears each lane's answer, as the shells' lane table wires it (circleLanes.restoreHoldHooks)
  const hold = restoreHoldHooks(agent);
  const chatCatchUp = makeFrontierReplay({ rail: chatRail, sendToPeer: sendPeer, subtypes: CHAT_CATCHUP_SUBTYPES, ...hold.held, ...serveMembersOnly(agent), onAnswered: hold.answered(chatRail) });
  // the pod read-back the lane table builds (`circleLanes.catchUps.pod`: chat's rows and the items lane's), on a
  // central-pod node only; the agent reads it when a pod circle opens, as with the shells' lane table
  const podCatchUp = podCustody ? podReadBackLanes([
    makePodChatCatchUp({ rail: chatRail, podReadSince: podCustody.circlePodReadSince, dataMoveFor: podCustody.circleSendDataMove, eventLog: chatEventLog }),
    agent.itemsRail ? makePodLaneCatchUp({ rail: agent.itemsRail, lane: ITEMS_LANE, podReadSince: podCustody.circlePodReadSince, dataMoveFor: podCustody.circleSendDataMove, eventLog: chatEventLog,
      isLaneEntry: (e, circleId) => e?.type === ITEMS_LANE && e.circleId === circleId }) : null,
  ]) : null;
  agent.setPodStatementsReadBack?.(podCatchUp);
  // The membership lane's catch-up pair (registered below when the node has the rail), exposed on the node so a
  // walk can run the pull a fresh joiner makes (`requestCircle`) instead of replaying the admin's spine by hand.
  // a membership change that lands, by fan or catch-up: what every shell's lane table does with it (circleLanes.js)
  const govChangeRef = { current: null };   // the reaction to a landed governance statement, composed below
  const onMembershipLanded = membershipLanded(agent, null, { govChange: (cid) => govChangeRef.current?.(cid) });
  agent.setMembershipReaction?.(onMembershipLanded);
  const membershipCatchUp = agent.membershipRail
    ? makeGovernanceCatchUp({ rail: agent.membershipRail, sendToPeer: sendPeer, subtypes: MEMBERSHIP_CATCHUP_SUBTYPES, onNew: onMembershipLanded, ownAnnouncementFor: (cid) => ownAnnouncementFor({ agent, circleId: cid }), ...missingAddressHooks({ agent, sendToPeer: sendPeer }), ...hold.held, ...serveMembersOnly(agent), onBatchFrom: (cid, from, to, asker) => { agent.spineBatchArrived?.(cid); hold.answered(agent.membershipRail)(cid, from, to, asker); } })
    : null;
  // a circle restored from a file asks a stranger back once: the same registration the shared lane table makes
  agent.setRestoredAskBack?.((circleId, address, asker) => membershipCatchUp?.requestFrom(address, circleId, { asker, withOwnAddress: true }));
  // a new point catches up first — the same registration the shared lane table makes (own devices, then members)
  if (membershipCatchUp) {
    // THE SHARED TABLE'S OWN (circleLanes.js `spineCatchUp`): a point's catch-up asks membership, governance and key, from own devices
    // first; the one-lane ask (`only`, a held circle's key lane) asks the key lane alone. (On the membership lane alone
    // this harness hid a key store that fell behind its lane: keyStoreBehindTheLane.test.js.)
    agent.setSpineCatchUp?.(spineCatchUp(() => ({ membership: membershipCatchUp, gov: govCatchUpRef.current, key: keyCatchUpRef.current }), (...x) => agent.callSkill(...x)));
  }
  // a circle that refused a member's envelope is pulled once when its roster gains a key: the same registration the
  // shared lane table makes, over the catch-ups this harness composes (the refs fill in below)
  const pullLanes = (circleId) => pullCircleLanes(   // …and what a shell asks for each circle at its start
    { membership: hold.sayingAsked(membershipCatchUp), gov: govCatchUpRef.current, key: keyCatchUpRef.current, task: itemsCatchUpRef.current, chat: chatCatchUp },
    circleId, { callSkill: (...x) => agent.callSkill(...x) },
  );
  agent.setCatchUpAfterRefusal?.(pullLanes);
  pairSeams.pullLanes = pullLanes;
  pairSeams.bindSelf = (circleId) => bindCircleAddresses([nodeRef.current], circleId);
  const nodeRef = { current: null };
  const carryToSiblings = typeof agent.siblingCarry?.carry === 'function' ? (p, o) => agent.siblingCarry.carry(p, o) : null;
  const settingsSeams = { current: null };   // the settings lane, when asked for (`settingsLane`)
  const itemsCatchUpRef = { current: null };  // the items lane's catch-up, as composed below
  const govCatchUpRef = { current: null };    // the governance catch-up, as composed below
  const keyCatchUpRef = { current: null };    // the key lane's catch-up, as composed below
  const govRailRef = { current: null };       // the governance rail, as composed below
  // a held ceremony asks this node's catch-ups for the lanes it waits on, as the shells' lane table hands them
  hold.askWith({
    membership: membershipCatchUp,
    get key() { return keyCatchUpRef.current; },
    get gov() { return govCatchUpRef.current; },
    get task() { return itemsCatchUpRef.current; },
    chat: chatCatchUp,
  }, { membership: agent.membershipRail, key: agent.keyRail, get gov() { return govRailRef.current; }, task: agent.itemsRail, chat: chatRail });
  // this device's blob store for circle files, and what its two doors refused (the shells hand the inbound wiring theirs)
  const circleMediaBlobs = (() => { const m = new Map(); return { m, put: async (k, v) => { m.set(k, v); }, get: async (k) => m.get(k) ?? null }; })();
  const circleMediaRefused = [];
  const handlers = {
    // as the shells compose them (inboundWiring → circleMediaDoors): a member's file kept, a member's ask answered
    ...(() => {
      const doors = circleMediaDoors({ blobs: circleMediaBlobs, agent, callSkill: agent.callSkill, refusedAt: () => (why) => circleMediaRefused.push(why) });
      return { 'circle-media-bytes': doors.bytes, 'circle-media-request': doors.request };
    })(),
    // as every shell composes it (`circleLanes.js`): a statement that landed from a member, or passed without being
    // kept, goes on to my other devices by the one sibling carry (a no-op on a one-device person)
    [CHAT_STATEMENT_BROADCAST]: makeChatPeerHandler({
      rail: chatRail,
      // a pod-signal circle fans a ref to its pod row, as the shells' lane table resolves it
      ...(podCustody ? { resolveRef: podCustody.circleResolveRef } : {}),
      onPassed: (circleId, statement, fromPeerAddr) => carryLandedStatement({ carry: carryToSiblings, subtype: CHAT_STATEMENT_BROADCAST, circleId, statement, fromPeerAddr, msgId: statement?.body?.payload?.msgId ?? statement?.body?.subject ?? null }),
      onLanded: (circleId, entry, fromPeerAddr, statement) => carryLandedStatement({ carry: carryToSiblings, subtype: CHAT_STATEMENT_BROADCAST, circleId, statement, fromPeerAddr, msgId: entry?.id ?? null }),
    }),
    [chatCatchUp.subtypes.request]: chatCatchUp.onRequest,
    [chatCatchUp.subtypes.batch]:   chatCatchUp.onBatch,
    [chatCatchUp.subtypes.offer]:   chatCatchUp.onOffer,
    // ADMIN side: verify the joiner's code + reply, then hand over circle addresses (no mesh intros: no shell sends them).
    'group-redeem-request': makeHandleGroupRedeemRequest({
      callSkill, sendPeer, logger: QUIET,
      inviteExchange: agent.inviteExchange ?? null,   // as both shells: the one answer to a proven request
      membershipStatementsOf: (gid) => agent.membershipRail?.storedStatements?.(gid) ?? [],   // as the shells: a repeat's answer
      onAdmitted: (a) => pairRoster.onAdmitted(a),
      // a code bound to one person is theirs from any of their addresses (the canonical chat key), as the shells pass it
      identityOf: (addr) => agent.identityOfAddress?.(addr) ?? addr,
      // The ADMIN half of per-circle addressing (web ≡ mobile ≡ harness): the reply carries OUR proven
      // per-circle address, so the joiner records it instead of knowing us only by our global key.
      circleAddressFor: (gid) => agent.circleAddressFor?.(gid) ?? null,
      sendAsFor: (gid) => agent.circleSelf?.(gid)?.sendAs ?? null,   // the reply speaks as the key the invite names
      signCircleAddress: (gid, addr) => agent.signCircleLink?.(gid, gid, addr) ?? null,
      // B2 (web ≡ mobile ≡ harness): after admitting a member, hand the circle their proven
      // per-circle address and hand them the circle's — the step neither joiner can do for itself.
      propagateCircleAddresses: ({ circleId, newMemberWebid }) =>
        propagateCircleAddressesAfterJoin({ agent, circleId, newMemberWebid, logger: QUIET }),
    }),
    // JOINER side: resolve the pending redeem promise.
    'group-redeem-response': makeHandleGroupRedeemResponse({ pendingMap, logger: QUIET }),
    // B2 receive half — record an announced per-circle address, then refresh the binding + the
    // authorize snapshot from one roster read.
    // as both shells hand it: a proven device address joins the sealed circle's key on the device that owns its root
    'circle-address-announce': makeCircleAddressAnnouncePeerHandler({
      agent, logger: QUIET,
      grantSealedAudience: (circleId, address, ownerWebId = null) => circleControlAgentRouter.grantRecipient({
        groupId: circleId, publicKey: sealingPublicKeyFromNetworkKey(address), ownerWebId,
      }),
    }),
    // Sealed circle — the PRODUCTION receive handler records a fanned key-event into the PRODUCTION per-circle
    // key-event log (the none key-chain carrier), de-duped by version. This is the real app's receive path,
    // dispatched by the real `makePeerRouter` — not a harness stand-in. Folding happens on read (`readSealed`).
    // The KEY LANE (the recorded spine route): a fanned key statement verifies at the agent's rail
    // (signature + chain + rotateKey authority) and the node's key-event store refreshes as the
    // lane's projection — the production shells' exact wiring.
    ...(agent.keyRail ? (() => {
      const refresh = (cid) => keyLaneLanded({ rail: agent.keyRail, store: keyEventStore, router: circleControlAgentRouter })(cid).catch(() => {});
      agent.onOwnKeyStatement?.(refresh);   // as buildCircleLanes does for the shells: a statement written here, too
      const keyCU = makeGovernanceCatchUp({
        rail: agent.keyRail,
        sendToPeer: sendPeer,
        subtypes: KEY_CATCHUP_SUBTYPES,
        onChange: refresh,
        ...hold.held, ...serveMembersOnly(agent),
        onBatchFrom: hold.answered(agent.keyRail),
      });
      keyCatchUpRef.current = keyCU;
      return {
        // …and handed to the person's other devices, as every shell does (circleLanes.js): the relay gives a shared
        // circle address to one socket, so without it only one of them ever holds a key another admin made
        [KEY_STATEMENT_BROADCAST]: makeKeyPeerHandler({ rail: agent.keyRail, onChange: refresh,
          onLanded: (circleId, statement, fromPeerAddr) => carryLandedStatement({ carry: carryToSiblings, subtype: KEY_STATEMENT_BROADCAST, circleId, statement, fromPeerAddr, msgId: `key:${statement?.body?.hash ?? ''}` }) }),
        [keyCU.subtypes.request]: keyCU.onRequest,
        [keyCU.subtypes.batch]:   keyCU.onBatch,
      };
    })() : {}),
    // Sealed content still lands in a plain list (transport/hold-forward — out of scope for the key-event work).
    'sealed-content':  (_from, payload) => { if (payload?.env) sealedContent.push(payload); },
    // Wave C tail A — the REAL governance/report ingest handlers (the exact wiring the shells
    // use): a fanned vote/report lands in THIS node's EventLog, so a headless two-agent run can
    // assert cross-device replication over a genuine transport (not a simulated fan).
    ...(() => {
      // Verify-before-land, exactly as the shells: the rail off THIS node's real per-circle signer +
      // the roster's circleAddress rows for foreign bindings.
      // The key↔ref binding source: the default roster-row lookup, or a test-supplied resolver. This
      // harness's LEGACY-group pairing records no circleAddress on its roster rows (the trail-recorded
      // binding for this path lands with the membership rider) — a repro that fans signed governance
      // supplies the binding explicitly rather than weakening the verify.
      const govRail = makeGovernanceRail({ eventLog: chatEventLog, circleIdentityFor: agent.circleIdentityFor, myRef: '', callSkill, verifyBinding: verifyGovernanceBinding ?? undefined, mayChain: agent.restoreMayChain ?? null });
      govRailRef.current = govRail;
      // THE SETTINGS LANE (opt-in `settingsLane`), composed as the three shells compose it (`makeCirclePolicyLane` over this
      // device's policy store, the roster read through the waist, handed its governance rail at boot): an admin states a
      // settings change through it, every landed governance statement applies it, and the content rails judge by the
      // changes it kept. Over in-memory stores here; a shell's are local storage.
      if (settingsLane) {
        const mem = new Map();
        const io = { getItem: async (k) => mem.get(k) ?? null, setItem: async (k, v) => { mem.set(k, v); } };
        const policies = createCirclePolicyStore({ load: async (id) => (mem.has(`p:${id}`) ? JSON.parse(mem.get(`p:${id}`)) : null), save: async (id, p) => { mem.set(`p:${id}`, JSON.stringify(p)); } });
        const lane = makeCirclePolicyLane({
          emitter: () => agent.emitPolicyUpdate ?? null,
          headStore: makePolicyHeadStore(io),
          readPolicy: (cid) => policies.get(cid),
          writePolicy: (cid, p) => policies.update(cid, p),
          membersOf: membersOfViaSkill(callSkill),
        });
        lane.useRail(govRail);
        settingsSeams.current = { lane, policies, govRail };
      }
      // The rules-update rider's receive half, exactly as the shells: a landed statement may carry
      // a new rules doc — fold it into this node's local rules head (cheap pre-scan; vote churn no-ops).
      // …and with the settings lane, the policy-update rider's (the shells' `govChanged`).
      const onChange = (cid) => {
        applyRulesUpdates({ rail: govRail, callSkill, circleId: cid }).catch(() => {});
        settingsSeams.current?.lane.apply(cid, govRail).catch(() => {});
      };
      govChangeRef.current = onChange;
      // …and the governance CATCH-UP pair the shells compose (circleLanes.js `gov`): a member who joins after a statement
      // was made (an admin's policy update before the invite) asks for it, and this node serves it. Without it a joiner
      // never received a policy signed before it joined (found 2026-11-13 by the phone's '+' walk: lists stayed off).
      // Reports are served only to their readers, as the shells narrow them.
      const govCatchUp = makeGovernanceCatchUp({
        rail: govRail, sendToPeer: sendPeer, onChange, onNew: onMembershipLanded, ...hold.held, ...serveMembersOnly(agent), onBatchFrom: hold.answered(govRail),
        narrowServe: (statements, who) => narrowReportStatements(statements, who, { callSkill: (...a) => agent.callSkill(...a) }),
      });
      govCatchUpRef.current = govCatchUp;
      return {
        'circle-governance-broadcast': makeCircleGovernancePeerHandler({ eventLog: chatEventLog, rail: govRail, onChange, onLanded: (cid) => onMembershipLanded(cid) }),
        [govCatchUp.subtypes.request]: govCatchUp.onRequest,
        [govCatchUp.subtypes.batch]:   govCatchUp.onBatch,
      };
    })(),
    // a report is a signed statement on the same governance rail (this node's log, the same binding source)
    'circle-report-broadcast':     makeCircleReportPeerHandler({ rail: makeGovernanceRail({ eventLog: chatEventLog, circleIdentityFor: agent.circleIdentityFor, myRef: '', callSkill, verifyBinding: verifyGovernanceBinding ?? undefined }) }),
    // The items lane's receive half — the same registration both shells make (`circleApp.js` /
    // `ChatScreen.js`), over the rail the factory built on this node's device log. Its ingest verifies
    // the statement and causally merges the item snapshot into the circle's store head, which is what
    // makes an item written on A appear in B's store.
    ...(agent.itemsRail ? { [ITEMS_BROADCAST]: makeItemsPeerHandler({ rail: agent.itemsRail, ...(podCustody ? { resolveRef: podCustody.circleResolveRef } : {}) }) } : {}),
    // …and its catch-up, as the shells compose it (circleLanes.js `task`): a member who joins after a list, chore or
    // appointment was made pulls it from here. The person's own scope is never served on a circle's catch-up.
    ...(agent.itemsRail ? (() => {
      const cu = makeFrontierReplay({
        rail: agent.itemsRail, sendToPeer: sendPeer, subtypes: ITEMS_CATCHUP_SUBTYPES,
        statementsFor: (circleId) => agent.itemsRail.catchUpStatements(circleId),
        ...hold.held, ...serveMembersOnly(agent),
        onAnswered: hold.answered(agent.itemsRail),
      });
      itemsCatchUpRef.current = cu;
      return {
        [cu.subtypes.request]: cu.onRequest,
        [cu.subtypes.batch]:   cu.onBatch,
        ...(cu.onOffer ? { [cu.subtypes.offer]: cu.onOffer } : {}),
      };
    })() : {}),
    // …and the person's own scope's catch-up between their devices, as the lane table registers it.
    ...(agent.ownStoreSync ? {
      [agent.ownStoreSync.subtypes.request]: agent.ownStoreSync.onRequest,
      [agent.ownStoreSync.subtypes.batch]:   agent.ownStoreSync.onBatch,
      ...(agent.ownStoreSync.onOffer ? { [agent.ownStoreSync.subtypes.offer]: agent.ownStoreSync.onOffer } : {}),
    } : {}),
    // The MEMBERSHIP lane, when this node has a device log (the factory builds the rail off it): the
    // fan's receive half and the catch-up pair, the same registration the shared lane table makes for
    // both shells. Two walks (the replace ceremony, the lost phone) wired this by hand before an
    // address-revoke could reach the member it was fanned to; a node with the rail and no receiver is
    // the "two green tests flanking a dead seam" shape.
    ...(membershipCatchUp ? {
      // the gap ask, as the shells' lanes compose it (L1299)
      [MEMBERSHIP_BROADCAST]: heldLandingsCarryOn(agent, makeMembershipPeerHandler({ rail: agent.membershipRail, onChange: onMembershipLanded, onLanded: (circleId, statement, fromPeerAddr) => carryLandedStatement({ carry: carryToSiblings, subtype: MEMBERSHIP_BROADCAST, circleId, statement, fromPeerAddr, msgId: `mem:${statement?.body?.hash ?? ''}` }), onGap: makeGapAsk({ requestCircle: membershipCatchUp.requestCircle, callSkill: (...a) => agent.callSkill(...a), rail: agent.membershipRail }) })),
      [membershipCatchUp.subtypes.request]: membershipCatchUp.onRequest,
      [membershipCatchUp.subtypes.batch]:   membershipCatchUp.onBatch,
    } : {}),
    // The grants lane (connections belong to the person) — the agent's ready-made receiver + its
    // catch-up pair, the same registration both shells make. A sibling device's grant/revoke lands
    // through the full ingest gate and refolds this node's door.
    ...(agent.grantsPeerHandler ? { [GRANTS_BROADCAST]: agent.grantsPeerHandler } : {}),
    ...(agent.grantsCatchUp ? {
      [agent.grantsCatchUp.subtypes.request]: agent.grantsCatchUp.onRequest,
      [agent.grantsCatchUp.subtypes.batch]:   agent.grantsCatchUp.onBatch,
    } : {}),
    // The person's device map between their own devices — the same registration the shared lane table makes.
    ...(agent.ownDeviceRecordsHandler ? { [agent.ownDeviceRecordsSubtype]: agent.ownDeviceRecordsHandler } : {}),
    ...(agent.ownAddressRetireHandler ? { [agent.ownAddressRetireSubtype]: agent.ownAddressRetireHandler } : {}),
    ...(agent.spineActHandler ? { [agent.spineActSubtype]: agent.spineActHandler } : {}),
    // a test may keep the next root at this device's door (`node.beforeCircleRoot`), as a relay that delivers it late does
    ...(agent.circleRootHandler ? { [agent.circleRootSubtype]: async (...a) => { await nodeRef.current?.beforeCircleRoot?.(); return agent.circleRootHandler(...a); } } : {}),
    ...(agent.spineAckHandler ? { [agent.spineAckSubtype]: agent.spineAckHandler } : {}),
    // The roster seed (pod-less enroll S1) — the same registration both shells make.
    ...(agent.rosterSeed ? {
      [agent.rosterSeed.subtypes.request]: agent.rosterSeed.onRequest,
      [agent.rosterSeed.subtypes.batch]:   agent.rosterSeed.onBatch,
    } : {}),
    // Who the person knows, on every device of theirs (bindings + contact book) — the same entries the
    // shared lane table spreads into both shells.
    ...(agent.knownPeersSync?.handlers ?? {}),
    ...(agent.personKeyChain?.handlers ?? {}),
    ...(agent.personKeySync?.handlers ?? {}),
    ...(agent.profileFactsSync?.handlers ?? {}),
    ...(agent.primaryDevice?.handlers ?? {}),
    ...(agent.spinePoint?.handlers ?? {}),
    // Siblings follow a circle — the join AND the leave (2026-09-21/22), the same entries the lane table spreads.
    ...(agent.circleFollowSync?.handlers ?? {}),
    // A household bot's identity-link statement → a contact row (the lane table's entry, every shell).
    ...(agent.identityLinks?.handlers ?? {}),
    // The contact thread, when a walk asked for it — the same three registrations both shells make:
    // a bot's reply, a person's DM, and a turn one of MY OWN devices carried here. All three land in
    // the durable thread through the channel, which is what makes `contactTurns` a real read of the
    // stored conversation and not a list of what happened to arrive.
    ...(contactChannel ? {
      [contactThreadChannel.subtypes.in]:  contactThreadChannel.replyHandler(landContactTurn),
      [contactThreadChannel.subtypes.out]: contactThreadChannel.messageHandler(landContactTurn),
      [agent.contactTurnBroadcast]: agent.contactTurnHandler(
        async (wire) => { const r = await contactThreadChannel.applyOwnDeviceTurn(wire); if (!r.deduped) contactTurnsSeen.push(r); },
        (reason, fromAddr) => { contactTurnsRefused.push({ reason, fromAddr }); },
      ),
    } : {}),
  };
  const sendPeerRedeem = makeSendGroupRedeemRequest({
    sendPeer,
    pendingMap,
    inviteExchange: agent.inviteExchange ?? null,   // as both shells: the request to the invite's address
    relayPending: () => true,   // the harness's bus stands in for the relay: a route may come (the shells pass relayMayCome)
    joinPairFor: (gid) => agent.joinPairFor?.(gid) ?? null,   // as the shells: what this self brings on the join
    circleAddressFor: agent.circleAddressFor,
    // …and prove it (web ≡ mobile ≡ harness): a fresh per-circle address is signed with its own key.
    signCircleAddress: (gid, addr) => agent.signCircleLink?.(gid, gid, addr) ?? null,
    memberProofFor: (gid, addr) => agent.memberProofFor?.(gid, addr) ?? null,
    circleSelfFor: (gid) => agent.circleSelf?.(gid) ?? null,   // as the three shells: a persona's redeem leaves as it
    profileKind:   () => agent.profileKind?.() ?? 'person',     // as the three shells: a bot's node says so
    podWebId:      () => podWebId,   // as web and mobile hand their pod session's WebID (the box: none)
    // The joiner waits as long as the app does (REDEEM_WAIT_MS). A default of its own (8 s until 2026-12-15) made a
    // join into a larger circle end as admin-unreachable on a loaded machine, a failure the app would not have had.
    // A test about the failure itself passes a short wait; the NKN gate passes a longer one.
    timeoutMs: redeemTimeoutMs,
    logger: QUIET,
    ...(joinReask ? { reask: joinReask } : {}),   // a test about the device's own re-ask passes short waits (joinReask.js)
  });
  pairSeams.sendPeerRedeem = sendPeerRedeem;

  routerRef.fn = makePeerRouter({
    handlers,
    // Everything else (plain chat-message bubbles, etc.) lands here for assertions. Taken only when it is a chat turn
    // (a body), as the phone's chat fallback does: anything else is refused, so a named subtype nobody handles is
    // answered as not understood, the way a shell answers it.
    defaultHandler: (from, payload) => {
      received.push({ from, payload });
      return (typeof payload?.body === 'string' && payload.body) ? undefined : NOT_TAKEN;
    },
    logger: QUIET,
  });

  const node = { agent, pubKey, received, sendPeerRedeem, pendingMap, label, pairRoster, onJoined, points, relayRef,
    circleMediaBlobs, circleMediaRefused,
    // the inbound subtypes this node answers (a fitness test compares them with the lane table the shells compose)
    handlerSubtypes: Object.keys(handlers),
    // this device's presence in a circle: its per-circle address bound on its transport (the shells' `registerCirclePresence`)
    registerPresence: (cid) => pairSeams.bindSelf?.(cid),
    // …and how long a join's own presence step takes here, in ms: seconds on a phone, nothing on a laptop
    joinPresenceTakes: (ms) => { pairSeams.presenceTakes = ms; },
    keyEventStore, sealedContent, circlePods, circleControlAgentRouter, chatEventLog, chatRail, chatCatchUp, pullLanes, podCatchUp, podCustody, membershipCatchUp, deviceLog, contactThreadChannel, contactTurnsSeen, contactTurnsRefused, notedPeers, returned, _routerRef: routerRef,
    // the settings lane (`settingsLane`: {lane, policies, govRail}) and the items catch-up, for a walk that drives them
    settings: settingsSeams.current, itemsCatchUp: itemsCatchUpRef.current, govCatchUp: govCatchUpRef.current, keyCatchUp: keyCatchUpRef.current,
    // the governance rail itself (proposals, votes, rules, reports), for a walk that signs on it
    govRail: govRailRef.current };
  nodeRef.current = node;
  // SIBLINGS FOLLOW A CIRCLE as every shell composes it: a circle another device of the person founded or joined is taken
  // up here by the same per-circle step (registry record, presence, roster seed)
  agent.circleFollowSync?.setConsume((entry) => consumeCircleEntry({
    agent, callSkill: (app, op, args) => agent.callSkill(app, op, args),
    sendPeerMessage: (to, payload, o) => agent.sendPeerMessage(to, payload, o),
    registerCirclePresence: (ids) => bindCircleAddresses([node], ids),
  }, entry));
  // a re-key moved this persona's circle addresses: register them as the shells do
  agent.onCircleRootMoved?.(async ({ circleIds }) => { await bindCircleAddresses([node], circleIds); });
  LIVE_NODES.add(node);
  // Live view of the REAL ingested circle chats (the browser reads the same eventLog for its bubble list).
  Object.defineProperty(node, 'chatEvents', { enumerable: true, get: () => chatEventLog.query({ excludeMuted: true }) });
  // `keyEvents` is a LIVE VIEW of the production store (all circles this node holds), so assertions like
  // `B.keyEvents.some(e => e.version === 2)` reflect exactly what the production receive handler recorded.
  Object.defineProperty(node, 'keyEvents', { enumerable: true, get: () => keyEventStore.all() });
  return node;
}

/**
 * Connect two booted node agents so their chat secure-mesh agents can reach each
 * other in-process. Registers a genuine `InternalTransport(bus, <chatPubKey>)`
 * into EACH agent's unified router via `sa.addSecureTransport` — the wire address
 * IS the chat pubKey, so `sa.peer.sendTo(peerPubKey, …)` routes over the shared
 * bus with no PeerGraph needed (the peer's transport is registered under that
 * exact address). Mirrors sendRouteResolution.test.js.
 */
export async function connectAgentsOverBus(a, b, { transportName = 'relay' } = {}) {
  // A presence-aware bus so a `disconnect()` is a real "unreachable" signal
  // (membership-based `canReach`) — the offline/reconnect helpers rely on it.
  const bus = new InternalBus({ presenceAware: true });
  const txA = new InternalTransport(bus, a.pubKey);
  const txB = new InternalTransport(bus, b.pubKey);
  await a.agent.sa.addSecureTransport(transportName, txA);
  await b.agent.sa.addSecureTransport(transportName, txB);
  // Stash each node's bus transport so the offline/reconnect helpers can toggle
  // it (a disconnect on the shared bus = that node goes offline).
  a._busTransport = txA;
  b._busTransport = txB;
  return bus;
}

/**
 * Connect two booted node agents over a REAL relay (a running ws relay server) via the
 * browser's OWN `connectPeerTransport` path — so the node gate exercises the real relay
 * transport AND the real `handleInbound → router` receive, not just InternalTransport
 * (where wire-address == pubKey and no receive filtering runs). This closes the harness
 * blind spot that let a transport-specific chat-receive bug pass in-process node tests.
 */
export async function connectAgentsOverRelay(a, b, { relayUrl }) {
  for (const n of [a, b]) {
    await n.agent.connectPeerTransport({
      relayUrl,
      onPeerMessage: (env) => n._routerRef.fn?.(env),
    });
  }
}

/**
 * Connect two booted node agents over REAL public NKN (the browser's other transport),
 * via `connectPeerTransport({ nknLib })`. Uses the actual `nkn-sdk` (node-importable).
 * NB: NKN cold-routing can be slow/flaky from a sandbox — a hang here is itself a signal
 * that NKN one-way delivery is the unreliable path (the both-mode failure mode).
 */
export async function connectAgentsOverNkn(a, b) {
  const mod = await import('nkn-sdk');
  const nknLib = mod.default ?? mod;
  for (const n of [a, b]) {
    await n.agent.connectPeerTransport({
      nknLib,
      onPeerMessage: (env) => n._routerRef.fn?.(env),
    });
  }
}

/**
 * Connect N booted node agents over a REAL relay — the N-agent generalisation of
 * `connectAgentsOverRelay`, through each node's own production `connectPeerTransport` path.
 */
export async function connectNodesOverRelay(nodes, { relayUrl }) {
  for (const n of nodes.filter(Boolean)) {
    if (n.relayRef) n.relayRef.url = relayUrl;   // the relay this device knows: what its invites and its made circles name
    await n.agent.connectPeerTransport({
      relayUrl,
      onPeerMessage: (env) => n._routerRef.fn?.(env),
    });
  }
}

/**
 * Connect N booted node agents onto ONE shared presence-aware bus (the three-agent generalisation of
 * `connectAgentsOverBus`). Each node's chat transport is registered under its chat pubKey, so any node can
 * `sendPeerMessage(peer.pubKey, …)` to any other; each node's `_busTransport` is stashed for goOffline/goOnline.
 */
export async function connectNodesOverBus(nodes, { transportName = 'relay' } = {}) {
  const bus = new InternalBus({ presenceAware: true });
  for (const n of nodes) {
    const tx = new InternalTransport(bus, n.pubKey);
    await n.agent.sa.addSecureTransport(transportName, tx);
    n._busTransport = tx;
  }
  return bus;
}

/**
 * Take a node OFFLINE by disconnecting its shared-bus transport. It removes the
 * node's `msg:<addr>` listener + its `__peers` entry, so a peer's `canReach`
 * toward it now reports false — the transport-neutral "unreachable" signal the
 * send path's hold-forward rung keys on. (An InternalBus disconnect stands in
 * for a device that drops off the mesh.)
 */
export async function goOffline(node) {
  if (node?._busTransport) await node._busTransport.disconnect();
}

/**
 * Bring a node back ONLINE and emit a PRESENCE signal to `announceTo`: it
 * reconnects the bus transport (re-registering it) and sends a HI to the peer,
 * standing in for an agent re-announcing itself to known peers on reconnect.
 * That inbound HI is the presence signal that flushes anything the peer held
 * for this node. Pass no `announceTo` to reconnect silently (e.g. to then drive
 * the explicit `presenceSignal(addr)` reachability hook instead).
 */
export async function goOnline(node, { announceTo = null } = {}) {
  if (node?._busTransport) await node._busTransport.connect();
  if (announceTo && node?._busTransport) {
    try { await node._busTransport.sendHello(announceTo.pubKey, { pubKey: node.pubKey }); }
    catch { /* presence is best-effort; the explicit presenceSignal() hook is the fallback */ }
  }
}

/**
 * Drive the REAL app-level pairing: `admin` creates a circle + produces an invite;
 * `joiner` redeems it over the in-process transport. Returns everything the test
 * needs to assert (the invite URI, the join result, the resolved groupId).
 */
export async function pairCircle(admin, joiner, {
  groupId: given = null,
  setId = null,
  name = 'Peer Circle',
  handle = 'peerbee',
  purpose = 'node pairing test',
} = {}) {
  // an id GIVEN is a circle that exists already: the joiner joins that one
  const { created, groupId } = given ? { created: null, groupId: given } : await createCircle(admin, { setId, name, purpose });
  const { invite, joined } = await joinExistingCircle(admin, joiner, { groupId, handle });
  // Both sides now do exactly what the shells do after a join:
  //   1. bind their per-circle address on the transport (the boot-call half), and
  //   2. bind every OTHER member's `circleAddress → pubKey` in the security layer (the G12 half —
  //      without it a send to a per-circle address throws `No pubKey registered` above the transport).
  // (2) calls the SAME shared function production calls via `feedHouseholdRoster`, so this harness
  // exercises the real path rather than a test-only shortcut.
  await bindCircleAddresses([admin, joiner], groupId);
  await Promise.all([admin, joiner].map((n) => bindCircleAddressKeysFor({ agent: n.agent, circleId: groupId })));
  return { created, invite, joined, groupId };
}

/**
 * Bind each node's per-circle address on its bus/relay transport — the harness half of G13 step C.
 *
 * Production does this at boot and after every join (`registerCirclePresence`); without it a flipped
 * `preferCircleAddress` resolves to an address no transport is listening on, and every cross-peer test
 * fails for a reason that has nothing to do with what it is testing. Doing it HERE (rather than relaxing
 * the assertions) keeps the harness a faithful model of the app: if a send works in these tests, the same
 * registration made it work.
 *
 * Idempotent and best-effort: a node with no alias-capable transport is skipped, which is the same
 * degradation the shells have.
 */
export async function bindCircleAddresses(nodes, ...circleIds) {
  const ids = circleIds.flat().filter(Boolean);
  for (const n of nodes.filter(Boolean)) {
    // Decision 4 — the per-circle SIGNING identity, exactly as both shells install it, and BEFORE
    // the transport check: it is needed to open inbound circle traffic even where no alias is bound.
    await n.agent?.installCircleIdentities?.(ids);
    // Each self on its own sockets, as the shells register (`relaysOf`): a persona's circles go on the persona's
    // relay sockets with its own person address; the rest on the node's one transport, as before.
    const own = new Map();   // persona socket port → circle ids
    const rest = [];
    for (const cid of ids) {
      const rs = n.agent?.relaysFor?.(cid) ?? null;
      if (Array.isArray(rs) && rs.length) for (const r of rs) { if (!own.has(r.port)) own.set(r.port, { url: r.url, ids: [] }); own.get(r.port).ids.push(cid); }
      else rest.push(cid);
    }
    for (const [port, g] of own) {
      if (!port?.supportsAliases) continue;
      await registerCircleAddresses({
        transport: port, relayUrl: g.url, circleIds: g.ids,
        circleAddressFor: (cid) => n.agent?.circleAddressFor?.(cid) ?? null,
        circleAddressSignerFor: (cid) => n.agent?.circleAddressSignerFor?.(cid) ?? null,
        formerAddressesFor: (cid) => n.agent?.formerCircleAddressesFor?.(cid) ?? [],
        alsoAddresses: n.agent?.ownAddressBindingsFor?.(g.ids[0]) ?? [],
      });
    }
    const transport = n._busTransport ?? n.agent?.relay ?? null;
    if (!transport?.supportsAliases) continue;
    await registerCircleAddresses({
      transport,
      relayUrl: 'internal://bus',          // single-transport world: everything rides the one socket
      circleIds: rest,
      circleAddressFor: (cid) => n.agent?.circleAddressFor?.(cid) ?? null,
      circleAddressSignerFor: (cid) => n.agent?.circleAddressSignerFor?.(cid) ?? null,
      formerAddressesFor: (cid) => n.agent?.formerCircleAddressesFor?.(cid) ?? [],
      alsoAddresses: n.agent?.ownAddressBindings?.() ?? [],   // the person address, as the shells register it
    });
    // …and on EVERY other relay socket the node holds, as the shells register (`registerCircleAddressesOnRelays` over
    // `agent.relays.list()`): a circle that rides two connection points has its address bound on both. Binding only the
    // first left the second unable to send as the circle address — hidden while the transport swapped in the main
    // address, which it no longer does.
    for (const r of (n.agent?.relays?.list?.() ?? [])) {
      if (!r?.port || r.port === transport || !r.port.supportsAliases || !rest.length) continue;
      await registerCircleAddresses({
        transport: r.port, relayUrl: r.url, circleIds: rest,
        circleAddressFor: (cid) => n.agent?.circleAddressFor?.(cid) ?? null,
        circleAddressSignerFor: (cid) => n.agent?.circleAddressSignerFor?.(cid) ?? null,
      formerAddressesFor: (cid) => n.agent?.formerCircleAddressesFor?.(cid) ?? [],
        alsoAddresses: n.agent?.ownAddressBindings?.() ?? [],
      });
    }
  }
}


/**
 * The pair circle `node` holds with `contactWebid`, found as the app finds it (`findPairCircle`: a held `pair-` circle
 * whose members are the two of them); waits until there is one. `self`: the self the contact knows (a persona's chat
 * key; the node's own by default). The id is minted by its founder's create, so no one can sum it beforehand.
 */
export async function pairCircleWith(node, contactWebid, { self = node.pubKey, timeout = 30000 } = {}) {
  const callSkill = (app, op, args) => node.agent.callSkill(app, op, args);
  const id = await until(() => findPairCircle({ callSkill, contactWebid, self }), { timeout, step: 300 });
  if (!id) throw new Error(`pairCircleWith: ${node.label ?? 'the node'} holds no pair circle with ${String(contactWebid).slice(0, 12)}`);
  return id;
}

/**
 * Create a circle via the real create-wizard op path (createGroupState.finalSubmit → pinboard.createGroupV2).
 * The single-admin creator step, split out so ONE circle can then take MULTIPLE joiners (the sealed-circle
 * three-member case) instead of `pairCircle` minting a fresh circle per pair.
 *
 * The id is MINTED by the create, as the app's create mints it (the agent's createGroupV2 seam), for `personaId` when
 * given, and returned as `groupId`; `setId` hands it to a variable of the test's own. Only a circle that exists has an id.
 */
export async function createCircle(admin, { setId = null, personaId = null, relayUrl = null, name = 'Peer Circle', purpose = 'node pairing test', handle = null, kind = 'household', storage = null, groupPodUri = null, inviteMaxRedemptions = null } = {}) {
  const adminCallSkill = (app, op, args) => admin.agent.callSkill(app, op, args);
  // the kind, picked as the wizard's first step asks it (a new circle has none until someone picks one)
  let state = createGroupChooseKind(createGroupInitialState(), kind, null);
  if (typeof personaId === 'string' && personaId) state.persona = personaId;
  if (typeof relayUrl === 'string' && relayUrl) state.relayUrl = relayUrl;   // the persona's socket, dialled when bound
  state.name = name;
  state.purpose = purpose;
  // how many people one invite may admit, as the wizard's ceiling field sets it (the kind's template fills it otherwise)
  if (Number.isInteger(inviteMaxRedemptions) && inviteMaxRedemptions >= 1) state.inviteMaxRedemptions = inviteMaxRedemptions;
  // the storage radio (a pod choice: 'shared' is the one shared circle pod), as the wizard's storage step sets it
  if (typeof storage === 'string' && storage) state = createGroupSetStorage(state, storage);
  // …and the pod address the person types beside a shared choice (the wizard's pod field)
  if (typeof groupPodUri === 'string' && groupPodUri) state.groupPodUri = groupPodUri;
  // the founder's handle, as both shells' create wizard asks it when the profile has none (loadFounderHandle): a walk
  // that names its founder gets a founder the members see by name, not "Unknown"
  if (typeof handle === 'string' && handle) {
    state = { ...state, ...(await loadFounderHandle({ callSkill: adminCallSkill })), handle };
  }
  const { result: created, state: outState, named } = await createGroupFinalSubmit({ state, callSkill: adminCallSkill });
  if (!created) throw new Error(`createGroupV2 failed: ${outState?.submitError ?? 'unknown'}`);
  const groupId = created.groupId;
  setId?.(groupId);
  await named;
  // the founder's presence in the new circle, as both shells register it once the launcher reloads after a create
  // (web: the create wizard's onDispatched → registerCirclePresence; mobile: the launcher's load). Without it the
  // founder's per-circle address is not on the bus and its membership fan cannot leave as the circle.
  await admin.registerPresence?.(groupId);
  // the wizard's final state too: a phone founder persists its policy from it (the create modal's persistPolicy)
  return { created, groupId, state: outState };
}

/**
 * Join an EXISTING circle: the admin mints a fresh invite for the current code, the joiner redeems it over the
 * in-process transport (the real join wizard op path → group-redeem peer bridge → membership trail). Callable
 * repeatedly against one circle to admit several members.
 */
export async function joinExistingCircle(admin, joiner, { groupId, handle = 'peerbee', forFunction = false, podUrl = null } = {}) {
  const adminCallSkill = (app, op, args) => admin.agent.callSkill(app, op, args);
  const joinerCallSkill = (app, op, args) => joiner.agent.callSkill(app, op, args);

  // the circle's own self as the admin to redeem with, as the shells name it
  // the relay the invite names, as the shells choose it: the circle's recorded point, else the relay the admin knows
  const relayUrl = admin.points ? inviteRelayUrl({ circleId: groupId, pointsFor: (id) => admin.points.pointsFor(id), saved: admin.relayRef?.url ?? null, list: admin.points.list() }) : null;
  const invite = await buildCircleInviteUri({ callSkill: adminCallSkill, circleId: groupId, ...(relayUrl ? { relayUrl } : {}), adminPeerAddr: admin.agent.circleSelf?.(groupId)?.webid ?? admin.pubKey, ...(forFunction ? { forFunction: true } : {}), ...(podUrl ? { podBacked: true, podUrl } : {}) });
  if (invite?.error) throw new Error(`buildCircleInviteUri failed: ${invite.error}`);

  const joined = await joinCircleFromInvite({
    inviteUri: invite.uri,
    callSkill: joinerCallSkill,
    sendPeerRedeem: joiner.sendPeerRedeem,
    handle,
    rulesAccepted: true,   // task #80 — the harness join IS "the person ticked the rules"
    // The two seams the shells pass (write-on-join records the registry membership {handle,
    // address} through the first; the link proof rides the second). Without them the harness
    // joiner silently skipped the registry record the restore/enroll paths read.
    circleAddressFor: (cid) => joiner.agent.circleAddressFor?.(cid) ?? null,
    signCircleLink: (src, dst, addr) => joiner.agent.signCircleLink?.(src, dst, addr) ?? null,
    // the host's post-join step, as both shells hand it to the wizard (register, bind, pull, announce)
    onJoined: joiner.onJoined,
  });
  return { invite, joined, groupId };
}

// ── Sealed circle (posture p2) — a group key + rotations carried in the log, no pod ─────────────────────────
//
// The default harness circle is UNSEALED (no group key). These helpers boot a SEALED circle over the SAME real
// agents + transport: a member's stable sealing PUBLIC key is derived from its published network key
// (`sealingPublicKeyFromNetworkKey`), and its sealing PRIVATE key stays encapsulated behind an opener closure
// (`openerForIdentity` → AgentIdentity.sharedCopyOpener) — the exact app seam, no secret ever surfaced. Key
// establishment/rotation ride the log as key-events fanned over `sendPeerMessage` (real hold-forward when a peer
// is offline); content is sealed by the seal resolver under the current version and fanned the same way. This is
// the none key-rotation mechanism end-to-end, with the harness standing in only for the pinboard skill that would
// emit/record the events (as it already stands in for the browser's connectPeerTransport wiring).

/** A member's stable sealing PUBLIC key — derived from its published network key (deterministic, no trail dependency). */
export function memberSealingPubKey(node, groupId) {
  // ONE sealing key family: the ed2curve image of the member's per-circle ADDRESS key — what production
  // wraps to (`recipientAddrsFromRoster` derives it from the roster's circleAddress) and, since 2026-09-04,
  // what the producer opens with. A harness on the chat identity measured itself.
  return sealingPublicKeyFromNetworkKey(node.agent.circleAddressFor(groupId));
}

/** A member's sealing OPENER for one circle: `(sealedText) => plaintext` bound to its per-circle sealing
 *  PRIVATE key (the address key's image), which never escapes the closure. */
export function memberOpener(node, groupId) {
  return makeOpener(node.agent.circleSealingKeyPairFor(groupId).privateKey);
}

// Hold-forward on: a key-event/content send to an offline member is HELD (not lost), then flushed on reconnect.
const SEALED_SEND = { hold: true, firstSendTimeoutMs: 0, retryDelays: [] };
/** A member's address IN the circle, as the shells fan circle traffic (to the member's per-circle address, scoped to the
 *  circle): never their person key, which a circle refuses for in-circle traffic. Falls back to the person key only for a
 *  node that has no per-circle address for the circle at all. */
const memberCircleAddress = (n, groupId) => n.agent.circleAddressFor?.(groupId) ?? n.pubKey;

/** Emit a key-event THROUGH THE LANE (sign + chain + append on the emitter's device log), refresh the
 *  emitter's store from the lane projection, and fan the STATEMENT to each recipient node over the real
 *  transport (offline recipients are held). The receivers verify at their own key rail — production shape. */
async function emitAndFanKeyEvent(from, toNodes, groupId, event) {
  const statement = await from.agent.keyEmit(groupId, event);
  if (!statement) throw new Error('emitAndFanKeyEvent: the key lane refused to sign (no circle signer?)');
  await projectKeyEventsIntoStore({ rail: from.agent.keyRail, store: from.keyEventStore, circleId: groupId });
  await Promise.all(toNodes.map((n) =>
    from.agent.sendPeerMessage(memberCircleAddress(n, groupId), { subtype: KEY_STATEMENT_BROADCAST, circleId: groupId, event: statement }, { ...SEALED_SEND, circleId: groupId })));
  return statement;
}

/**
 * Boot a sealed circle: the admin ESTABLISHES version-1 group key sealed to every member's sealing key and fans
 * that key-event to the members over the log/transport. The admin keeps its own copy in its key-event log.
 */
export async function bootSealedCircle({ admin, members = [], groupId }) {
  const recipients = [memberSealingPubKey(admin, groupId), ...members.map((n) => memberSealingPubKey(n, groupId))];
  const { event } = establishKeyEvent({ groupId, recipients });
  await emitAndFanKeyEvent(admin, members, groupId, event);
  return { groupId, recipients };
}

/**
 * The admin seals `text` under the CURRENT group-key version (folded from its own key-event log) via the seal
 * resolver, then fans the sealed envelope to `members`. Returns the tagged envelope (also recorded on receipt).
 */
export async function postSealed({ admin, members = [], groupId, text }) {
  const chain = readKeyChain(admin.keyEventStore.list(groupId), { groupId, opener: memberOpener(admin, groupId) });
  const groupKey = currentGroupKey(chain);
  if (!groupKey) throw new Error('postSealed: the admin holds no current group key to seal with');
  const env = sealForAudience(text, { groupKey }, { audience: 'circle' });
  await Promise.all(members.map((n) =>
    admin.agent.sendPeerMessage(memberCircleAddress(n, groupId), { type: 'sealed-content', subtype: 'sealed-content', groupId, env }, { ...SEALED_SEND, circleId: groupId })));
  return env;
}

/**
 * Wait until `node` holds a group key it can OPEN with the address it presents now (its key log folds to a version
 * sealed to that address). After a re-key the rotation can reach a device later than its own address moves: the point
 * catches up first and then rotates, or another device is the point and rotates for it. Resolves with the versions it
 * held, or null when the wait ran out.
 */
export async function untilHoldsCurrentKey(node, groupId, { timeout = 20000 } = {}) {
  return until(() => {
    try {
      const chain = readKeyChain(node.keyEventStore.list(groupId), { groupId, opener: memberOpener(node, groupId) });
      return currentGroupKey(chain) ? chain.map((c) => c.version) : null;
    } catch { return null; }
  }, { timeout, step: 200 });
}

// ── Sealed circle via the REAL producer + control agent (drives the LIVE removeMember op) ───────────────────
//
// `bootSealedCircle`/`removeAndRotate` above stand in for the control agent (they call the key-event builders
// directly). The helpers below instead stand up the REAL per-circle producer + control agent — the same
// `createCirclePodProducer` the web shell builds — wired with the same `makeKeyEventLogSink`. A membership
// change then flows through the production path: the admin's pinboard `removeMember` op → the control-agent
// router → the producer's control agent → `emitKeyEvent` → the sink → the fan. No harness stand-in on the
// remove path; the sink records the admin's own copy + fans the rotation to the remaining members over the bus.

/**
 * ONE pod a whole walk shares — the central pod of a central-pod circle (an in-memory backend every node's client
 * reads and writes). `pod` is the posture the custody resolves (`personal` = the pod-only data move), so a walk can
 * measure "one shared pod, nothing fanned" before a posture names it.
 */
export function makeCentralPod({ pod = 'personal', storagePosture = 'p0' } = {}) {
  const backend = createMemoryBackend();
  const root = 'pseudo-pod://central/';
  const clients = new Map();
  const clientFor = (who) => {
    if (!clients.has(who)) {
      const pseudoPod = createPseudoPod({ backend, mode: 'standalone', deviceId: 'central' });
      clients.set(who, new PodClient({ podRoot: root, auth: { getAuthHeaders: async () => ({}) }, pseudoPod }));
    }
    return clients.get(who);
  };
  return { backend, root, pod, storagePosture, clientFor };
}

/** A node-shaped in-memory pod client (createPseudoPod + PodClient), the node analogue of the web host's
 *  `makeCirclePodClient` — an ephemeral per-circle pseudo-pod, no OIDC/CSS. */
function makeNodePodClient(circleId) {
  const deviceId = `circle-${circleId}`;
  const pseudoPod = createPseudoPod({ backend: createMemoryBackend(), mode: 'standalone', deviceId });
  return new PodClient({ podRoot: `pseudo-pod://${deviceId}/`, auth: { getAuthHeaders: async () => ({}) }, pseudoPod });
}

/**
 * Seal a circle through the REAL producer: build a per-circle control agent (over an in-memory pseudo-pod)
 * wired with a `makeKeyEventLogSink` that records the admin's own key-events + fans each to the member
 * nodes, register it in the admin's control-agent router, then seed the group key to the admin + each
 * member using their NETWORK-derived sealing key (the family the harness openers use). After this, the
 * admin + every member hold the establishing key-event, and the REAL `removeMember` op will rotate from it.
 */
export async function sealCircleViaProducer({ admin, members = [], groupId }) {
  const memberNodes = members;
  // The sink: the control agent hands us each versioned key-event; we record the admin's own copy (so the
  // admin's chain advances for sealing NEW content) and fan it to exactly the member nodes whose sealing
  // key is among the event's recipients (a removed member is absent from a rotation → not fanned).
  const keyEventLog = makeKeyEventLogSink({
    groupId,
    recordLocal: (event) => { admin.keyEventStore.record(groupId, event); },
    // THE SIGNED LANE (the production shells' wiring): the sink hands each key-event to the
    // admin's key rail — signed, chained, appended — and fans the STATEMENT; receivers verify
    // signature + chain + rotateKey authority at their own rail.
    emitStatement: (gid, event) => admin.agent.keyEmit?.(gid ?? groupId, event) ?? null,
    statementSubtype: KEY_STATEMENT_BROADCAST,
    sendPeer: (addr, payload, opts) => admin.agent.sendPeerMessage(addr, payload, opts),
    sendOptions: SEALED_SEND,
    // who an event is for, by the shells' own match over the roster (any address a member stands on), then the node
    resolveRecipientAddrs: async (event) => {
      const rows = (await admin.agent.callSkill('pinboard', 'listGroupMembers', { groupId }))?.members ?? [];
      const to = new Set(recipientWebidsFromRoster(event, rows, { deriveSealingKey: sealingPublicKeyFromNetworkKey }));
      return memberNodes.filter((n) => to.has(n.pubKey)).map((n) => n.pubKey);
    },
  });

  const producer = await createCirclePodProducer({
    circleId: groupId, storagePosture: 'p2', vault: new VaultMemory(),
    generateKeypair: podGenerateKeypair, makePodClient: makeNodePodClient,
    // the admin's own per-circle sealing key pair, as both shells hand it (the agent's derivation)
    sealingKeyPair: admin.agent.circleSealingKeyPairFor(groupId),
    sealingKeyPairNow: () => admin.agent.circleSealingKeyPairFor(groupId),   // read at use: after a re-key, the new address's pair
    keyEventLog,
  });
  admin.circlePods.set(groupId, producer);

  // Seed the group key to the admin + each member under their network-derived sealing key, via the router
  // (the same addMember path a redeem drives). Each grant re-wraps the SAME v1 key to one more recipient +
  // emits a key-event through the sink (recorded locally; fanned to the members who are recipients so far).
  await admin.circleControlAgentRouter.addMember({ webId: admin.pubKey, publicKey: memberSealingPubKey(admin, groupId), role: 'admin', groupId });
  for (const n of memberNodes) {
    await admin.circleControlAgentRouter.addMember({ webId: n.pubKey, publicKey: memberSealingPubKey(n, groupId), role: 'member', groupId });
  }
  return producer;
}

/**
 * Remove a member + rotate: the admin mints the NEXT-version key sealed to the REMAINING recipients only (the
 * departed omitted → backward secrecy) and fans that rotation key-event to `keep` alone. Returns the new event.
 */
export async function removeAndRotate({ admin, keep = [], groupId }) {
  const recipients = [memberSealingPubKey(admin, groupId), ...keep.map((n) => memberSealingPubKey(n, groupId))];
  const { event } = rotateKeyEvent({ groupId, priorEvents: admin.keyEventStore.list(groupId), recipients });
  await emitAndFanKeyEvent(admin, keep, groupId, event);   // the removed member is NOT among the recipients of this fan
  return { event };
}

/** A member reads a sealed envelope across the versions it holds: the PRODUCTION none reader folds its
 *  per-circle key-event log (`keyEventStore`) into the key chain and opens by authenticated trial. */
export function readSealed(node, env, groupId) {
  return openViaKeyEvents(env, { events: node.keyEventStore.list(groupId), groupId, opener: memberOpener(node, groupId) });
}

/** Read a circle roster via the real listGroupMembers op. */
export async function readRoster(node, groupId) {
  const res = await node.agent.callSkill('pinboard', 'listGroupMembers', { groupId });
  return Array.isArray(res?.members) ? res.members : [];
}

/** Best-effort shutdown of the underlying secure-mesh agents. */
/**
 * Put each device's delegation record into the other devices' registries, under a self — what the registry mirror on
 * the person's pod does (or the enrol offer's roster seed, pod-less). The person's devices find each other in that
 * device map and reach each other at their device addresses; a harness that enrols without either has to stand in.
 * @param {object[]} nodes  devices of one person (booted)
 * @param {string} [profileId='default']  the self whose device map is shared
 */
export async function shareDeviceRecords(nodes, profileId = 'default') {
  const recs = nodes.map((n) => n.agent.persona(profileId)?.enrolledDevice ?? null);
  for (const [i, node] of nodes.entries()) {
    const registry = node.agent.agentsRegistry();
    for (const [j, dev] of recs.entries()) {
      if (i === j || !dev?.record || !dev.deviceId) continue;
      const entry = await registry.lookup(profileId);
      if (!entry) continue;
      await registry.register({ ...entry, properties: setDeviceDelegation(entry.properties ?? {}, dev.deviceId, dev.record) });
    }
  }
}

export async function teardown(...nodes) {
  for (const n of nodes) { try { LIVE_NODES.delete(n); } catch { /* */ } }

  // what every shell does when it goes away (the box on stop, web on pagehide, mobile on background): the saves still
  // waiting on their debounce are made now — else a node booted next on the same disk can miss the last write
  try { await flushPendingSaves(); } catch { /* defensive */ }
  for (const n of nodes) {
    try { await n?.agent?.sa?.shutdown?.(); } catch { /* defensive */ }
  }
}

/**
 * Send one circle chat over the SIGNED path — the exact production shape: append the signed render entry
 * on the sender's own log (`chatRail.appendMessage`), then fan the STATEMENT through the real pinboard core
 * (`broadcastCircleChatStatement` → transport / pod routing per the circle's policy). The drop-in
 * replacement for the deleted plain-envelope `broadcastCircleMessage` in every journey test.
 *
 * NOT the whole production send: it skips the carry to the sender's OWN other devices (that lives in the agent's
 * `chatEmit`). A test whose receiver is one of the sender's own devices — an enrolled box, a second phone — sends with
 * `node.agent.chatEmit(circleId, { msgId, ts, text })`, or the line never reaches it (2026-11-05).
 */
export async function sendCircleChat(node, { groupId, msgId, text, ts = Date.now(), card } = {}) {
  const res = await node.chatRail.appendMessage(groupId, { msgId, ts, text, actor: node.pubKey, card });
  if (!res) return { error: 'no-circle-signer' };
  return node.agent.callSkill('pinboard', 'broadcastCircleChatStatement', { groupId, event: res.statement, msgId, ts });
}


/**
 * A test's own message to a circle MEMBER, sent the way the product sends circle traffic: to the member's per-circle
 * address in that circle, the circle named, so the send gate scopes it to the circle (never the person key to a
 * member who is not a contact). For warm-ups and test chats inside a paired circle.
 */
export async function sendInCircle(from, to, circleId, payload, opts = {}) {
  const address = to.agent.circleAddressFor(circleId);
  return from.agent.sendPeerMessage(address, payload, { ...opts, circleId });
}


/**
 * The person on `node` adds `other`'s card through the real door (the card `other` shares, `addContactFromQr`), as a
 * person does before writing someone directly: the person key speaks to a contact it kept. `payload` overrides the
 * card (a card read from a box's stdout).
 */
export async function addCardOf(node, other, { payload = null } = {}) {
  const card = payload ?? (await other.agent.callSkill('pinboard', 'getContactShareQr', {}))?.payload;
  const r = await node.agent.callSkill('pinboard', 'addContactFromQr', { payload: card });
  if (r?.error) throw new Error(`addCardOf: ${r.error}`);
  return r;
}
