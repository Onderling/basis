/**
 * circleLanes — the peer-router entries for the SIGNED LANES, built once for every shell.
 *
 * Five lanes carry a circle between devices: membership, governance, chat, tasks and keys. Each one
 * is a signed rail plus a catch-up for whoever was offline, and each needs one entry in the inbound
 * router for the fan and two or three for the catch-up. Alongside them ride the personal lanes — the
 * grants a connection was given, the roster seed a freshly enrolled device asks for, and the turns a
 * person's own devices hand each other.
 *
 * All of that was written out TWICE, once in each shell, in the two largest files in the repo, and the
 * two copies say the same thing down to the comments ("web parity", "same wiring as the web shell").
 * That is the duplication invariant 3 forbids, and it had already cost something: the web shell
 * silently had no entry at all for three kinds the mobile shell handles. Nothing failed. Those
 * messages simply arrived and went nowhere.
 *
 * So this is the one place the table is written. A shell passes its agent and its own reactions —
 * what to repaint, where to keep a projection, how to ask a question — and gets back the entries plus
 * the catch-up handles it kicks on connect. It decides nothing: every reaction is injected, and a
 * shell that wants a lane it has no rail for simply gets no entry for it, exactly as before.
 *
 * There is a THIRD caller by design: a headless device on a server is a full member of its owner's
 * circles with no screen at all. It composes this same table with reactions that only store, which is
 * what makes "the always-on device is just another device" true in code rather than in intent.
 *
 * Pure — no DOM, no React, no transport import. Everything platform-shaped arrives as a function.
 */

import { makeGovernanceCatchUp } from './governanceCatchUp.js';
import { liveAddressesOf } from './catchUpTargets.js';
import { missingAddressHooks } from './missingAddresses.js';
import { ownAnnouncementFor } from './circleAddressAnnounce.js';
import { makeCircleReportPeerHandler } from './circleLogReceiver.js';
import { narrowReportStatements } from './reportLane.js';
import { makeMembershipPeerHandler, makeGapAsk, MEMBERSHIP_BROADCAST, MEMBERSHIP_CATCHUP_SUBTYPES } from './membershipRail.js';
import { makeSyncSelection, HOLD_EVERYTHING } from './syncSelection.js';
import { GRANTS_BROADCAST } from './grantsRail.js';
import { makeItemsPeerHandler, ITEMS_BROADCAST, ITEMS_CATCHUP_SUBTYPES } from './itemsRail.js';
import { OWN_DEVICES_SCOPE, isOwnPlaceId } from './grantsManifest.js';
import { makeFrontierReplay, CATCHUP_ASK_FEW } from './frontierReplay.js';
import { makeChatPeerHandler, makePodChatCatchUp, CHAT_STATEMENT_BROADCAST, CHAT_CATCHUP_SUBTYPES } from './chatRail.js';
import { makePodLaneCatchUp, podReadBackLanes } from './podLaneCatchUp.js';
import { ITEMS_LANE } from './itemsManifest.js';
import { KEY_STATEMENT_BROADCAST, KEY_CATCHUP_SUBTYPES, makeKeyPeerHandler } from './keyRail.js';
import { reindexCircle } from './householdRosterPairing.js';
import { leavePairPastTwo } from './pairPastTwo.js';

/** A no-op reaction, so every hook is optional and a missing one is silence rather than a crash. */
const NOOP = () => {};

/**
 * Hand a statement that just LANDED from a member to the person's other devices — the receiving half of the
 * one sibling carry (`siblingCarry.js`). The payload is the lane's own wire shape, so a sibling's rail lands
 * it through the very handler a member's fan reaches. Best-effort: catch-up reconciles what this misses.
 * Exported so a harness that composes its own router can carry through the same function.
 */
export function carryLandedStatement({ carry, subtype, circleId, statement, fromPeerAddr, msgId = null }) {
  if (typeof carry !== 'function' || !statement) return Promise.resolve(null);
  const payload = { subtype, circleId, event: statement, ts: Date.now(), ...(msgId ? { msgId } : {}) };
  return Promise.resolve(carry(payload, { from: fromPeerAddr ?? null })).catch(() => null);
}

/**
 * THE RESTORE'S HOLD, as every catch-up composition wires it (restoreHold.js): a restored device signs nothing in a lane
 * of a circle until that lane's catch-up answered in full, so each lane reports its answer (`answered(rail)` →
 * `{onBatchFrom | onAnswered}`), and a held device asks the pull-all lanes for an answer even when it is empty (`held`).
 * @param {object} agent
 */
export function restoreHoldHooks(agent) {
  // `to`: the own address the answer arrived at (the peer router names it); `asker`: the ask id it answers (ownAsk.js)
  const answered = (rail) => (circleId, fromPeerAddr, to = null, asker = null) => { try { agent?.restoreCatchUpAnswered?.(circleId, rail?.entryKind, fromPeerAddr, to, asker); } catch { /* the hold stays as it was */ } };
  const held = {
    answerEmpty: () => { try { return agent?.restoreHeld?.() === true; } catch { return false; } },
    askerId: () => { try { return agent?.restoreAskId ?? null; } catch { return null; } },
  };
  /**
   * Hand the agent the asker a held act calls (`agent.setRestoreCatchUp`): ask THIS composition's catch-ups for the lanes
   * still held in a circle. `catchUps` is `{membership, gov, key, task, chat}` (any may be null), each named by its rail;
   * each asks the person's own devices first (`catchUpTargets`).
   */
  const askWith = (catchUps, rails) => {
    agent?.setRestoreCatchUp?.(async (circleId, lanes) => {
      // read at the ask, so a composition may hand catch-ups it builds later (getters)
      const byLane = new Map();
      for (const [k, rail] of Object.entries(rails ?? {})) if (rail?.entryKind && catchUps?.[k]) byLane.set(rail.entryKind, catchUps[k]);
      const callSkill = (...a) => agent.callSkill(...a);
      await Promise.allSettled((lanes ?? []).flatMap((lane) => {
        const cu = byLane.get(lane);
        return [cu?.requestCircle?.(circleId, { callSkill })];
      }));
    });
  };
  /**
   * The membership catch-up as a join's and a start's pull use it. Both begin with this lane, so its ask of a circle says
   * that the circle is asked now: a held circle is not asked again for whoever answers it (heldCircleHeard.js).
   */
  const sayingAsked = (cu) => (typeof cu?.requestCircle === 'function' ? {
    ...cu,
    requestCircle: async (circleId, o) => {
      const giveBack = agent?.circleLanesAsked?.(circleId);
      let r = null;
      try { r = await cu.requestCircle(circleId, o); return r; } finally { if (!(r?.requested > 0)) giveBack?.(); }
    },
  } : cu);
  return { answered, held, askWith, sayingAsked };
}

/**
 * Build the lane half of a shell's peer-router table.
 *
 * @param {object} a
 * @param {object} a.agent  the basis agent — its rails (`chatRail`, `itemsRail`, `keyRail`,
 *   `membershipRail`), its ready-made receivers (`grantsPeerHandler`, `grantsCatchUp`, `rosterSeed`,
 *   `contactTurnHandler`, `knownPeersSync`) and `rosterReads`. A rail this agent does not have yields no entry.
 * @param {(addr: string, payload: object, opts?: object) => any} [a.sendToPeer]
 *   how a catch-up asks; defaults to the agent's own send.
 * @param {object|null} [a.govRail]  the governance rail (each shell builds its own today).
 * @param {object|null} [a.eventLog] the device log, for the pod read-back's watermark.
 * @param {Function} [a.resolveRef]  resolve a fanned pod REF to its sealed row (chat and items).
 * @param {Function} [a.podReadSince] · @param {Function} [a.dataMoveFor]  the pod read-back (chat and items).
 * @param {Function} [a.extraGovStatementsFor]  the durable-head serve for the governance catch-up.
 * @param {object} [a.on]  the shell's reactions, all optional:
 *   `govChange(circleId)` · `keyChange(circleId)` · `membershipChange(circleId)` ·
 *   `chatLanded({msgId, circleId, fromPeerAddr, source})` · `chatChange(circleId)` ·
 *   `chatCatchUpOffer({circleId, count, approxBytes, allow})` · `chatRefused({circleId, fromPeerAddr, reason})` ·
 *   `ownDeviceTurn(wire)`.
 * @returns {{ handlers: Object<string, Function>, catchUps: object, chatStatementHandler: object|null, landedCarrier: {governance: Function} }}
 *   `handlers` is spread into the router; `catchUps` holds `{gov, membership, key, task, chat, pod}`
 *   for the connect-time kicks, each null when its rail is absent.
 */
/**
 * WHO A CATCH-UP IS SERVED TO, on every circle lane: a live address on that circle's roster, or another device of this
 * person. The door (the sender check) asks the roster only for what arrives at a circle address; a request can also arrive
 * at the person's or the device's own address, where a stranger may write, so the serve asks for itself. Nobody else gets
 * an answer, not even an empty one. The person's own scope is never served here: it has its own catch-up, between their
 * devices only. An agent that cannot say who is a member serves nobody.
 */
export function serveMembersOnly(agent) {
  return {
    mayServe: async (fromPeerAddr, circleId) => {
      if (circleId === OWN_DEVICES_SCOPE || typeof agent?.mayServeCircle !== 'function') return false;
      const may = (await agent.mayServeCircle(fromPeerAddr, circleId)) === true;
      if (!may) console.info(`[catch-up] not served: the asker is no live address in ${circleId}`);
      return may;
    },
    // an ask-back is answered as the address it arrived at, never as one this device RETIRED: then as the present one
    answerAsFor: (circleId, to) => {
      let retired = true;
      try { retired = agent?.ownAddressRetired?.(circleId, to) === true; } catch { retired = true; }
      if (!retired) return to;
      try { return agent?.circleAddressFor?.(circleId) ?? null; } catch { return null; }
    },
  };
}

/**
 * WHERE EVERY LANE'S CATCH-UP ASKS, as one composition hands it to each lane (`catchUpTargets`): this person's own other
 * devices first, by DEVICE address (the agent's device map, `ownDevicesIn`; decisions 2027-01-02, "own devices are asked
 * first"); then each other member's PER-CIRCLE address from the derived roster; the global key only when the person allows
 * the address fallback (the same gate the fan's resolver reads). Never this device's own row, never its own address.
 * Exported so a test node that reassembles a device (test/support/pairRealAgents.js) aims the same way.
 * @param {object} agent
 */
export function catchUpAim(agent) {
  return {
    selfWebid: agent?.identity?.chat?.pubKey ?? agent?.pubKey ?? null,
    allowGlobal: () => agent?.addressFallbackOn?.() === true,
    ownDevicesIn: async (cid) => { try { return (await agent?.ownDevicesIn?.(cid)) ?? []; } catch { return []; } },
    ownAddressFor: (cid) => { try { return agent?.circleAddressFor?.(cid) ?? null; } catch { return null; } },
  };
}

/**
 * AN ADDRESS WAS RETIRED: what it decided for others is judged again (`actWithdrawn`, governanceAppWiring.js), so a rules or
 * settings change forged with a lost device's key and applied here before gives way. Only when a retirement, or the
 * statement it ends at, is new here: every other membership change leaves the settings as they are. The first change after
 * a start asks once, for one that landed as the app closed.
 */
function retirementLanded(agent, govChange) {
  const seen = new Map();   // circleId → what was held of its retirements at the last look
  return (circleId) => {
    try {
      const bodies = (agent?.membershipRail?.storedStatements?.(circleId) ?? []).map((s) => s?.body).filter(Boolean);
      const ends = bodies.filter((b) => b.kind === 'address-revoke');
      if (!ends.length) return;
      const held = new Set(bodies.map((b) => b.hash));
      const now = `${ends.length}:${ends.filter((b) => held.has(b.payload?.upTo)).length}`;
      if (seen.get(circleId) === now) return;
      seen.set(circleId, now);
      govChange(circleId);
    } catch { /* the next governance statement judges it */ }
  };
}

/**
 * WHAT EVERY DEVICE DOES WHEN A MEMBERSHIP CHANGE LANDS in a circle (live, by catch-up, or carried by a sibling): the
 * cached roster reads go, and who may speak in the circle is recorded again from the new fold, so a removed member's
 * key is refused at this device's sender check from then on and a joiner's admitted. Before, only the device that
 * made the change re-recorded: a co-member kept admitting a removed key, and only each lane's own ingest check stood
 * in the way. `shellReaction` is a shell's own addition on top; this part is not its choice, which is why it is the
 * default rather than a hook. The lane table uses it, and so does the test harness that composes the lanes itself.
 * @param {object} agent
 * @param {((circleId: string) => void)|null} [shellReaction]
 * @param {{ govChange?: (circleId: string) => void }} [on]  the shell's reaction to a landed governance statement: run when an address was retired
 * @returns {(circleId: string, o?: { shell?: boolean }) => void}  `shell: false` leaves the shell's addition out
 */
/**
 * A statement held for its binding lands later, off the wire (heldBindings.js): the agent runs the same carry-on the
 * membership handler runs for a fresh one. Hands the handler's `carryOn` to the agent and returns the handler.
 * Exported so a harness that composes its own router registers it the same way.
 */
export function heldLandingsCarryOn(agent, handler) {
  try { agent?.setMembershipCarryOn?.(handler?.carryOn); } catch { /* a composition without the hold keeps none */ }
  return handler;
}

export function membershipLanded(agent, shellReaction = null, { govChange = NOOP } = {}) {
  const onRetirement = retirementLanded(agent, govChange);
  return (circleId, { shell = true } = {}) => {
    try { agent?.rosterReads?.invalidate(circleId); } catch { /* a cache that will not clear is not fatal */ }
    try { agent?.rereadCircleSenders?.(circleId)?.catch?.(() => {}); } catch { /* the next park or boot reads it again */ }
    // …and who this person shares a circle with (groupsIndex.js): a member removed elsewhere leaves it now
    reindexCircle({ agent, circleId }).catch(() => { /* the next circle-open or start reads it again */ });
    // …and a pair circle whose roster now names a third person is left (a pair stays a pair)
    leavePairPastTwo(agent, circleId).catch(() => { /* the next move reads it again */ });
    try { if (shell) shellReaction?.(circleId); } catch { /* the shell's reaction never breaks ingest */ }
    onRetirement(circleId);
  };
}

export function buildCircleLanes({
  agent,
  sendToPeer = null,
  govRail = null,
  eventLog = null,
  resolveRef = null,
  podReadSince = null,
  dataMoveFor = null,
  extraGovStatementsFor = null,
  on = {},
} = {}) {
  if (!agent) throw new Error('buildCircleLanes: an agent is required');
  const send = typeof sendToPeer === 'function'
    ? sendToPeer
    : (addr, payload, opts) => agent.sendPeerMessage?.(addr, payload, opts);
  const {
    govChange = NOOP, keyChange = NOOP, membershipChange = null,
    chatLanded = NOOP, chatChange = NOOP, chatCatchUpOffer = null, chatRefused = null,
    ownDeviceTurn = null,
  } = on;
  // A key statement this device WRITES (a rotation on the key lane) reaches no handler below: the shell's key store hears
  // of it here, or the device that rotated keeps sealing from a key chain without its own new version
  if (keyChange !== NOOP) agent.onOwnKeyStatement?.(keyChange);

  const onMembership = membershipLanded(agent, membershipChange, { govChange });
  agent.setMembershipReaction?.(onMembership);   // for what is stored outside this table (membershipStored.js)

  // ── the catch-ups ────────────────────────────────────────────────────────────────────────────
  const aim = catchUpAim(agent);
  // THE CONTENT LANES ASK A FEW, NOT ALL (the start burst, 2026-11-20): items and chat ask three members per circle (own
  // devices on top, the rest at random) and widen on silence or a gap. The deny-wins lanes below (governance, membership,
  // keys) keep asking everyone: a removal held by one honest member must still arrive.
  const askFew = { askFew: CATCHUP_ASK_FEW };
  const { answered, held, askWith, sayingAsked } = restoreHoldHooks(agent);
  const serve = serveMembersOnly(agent);
  const gov = govRail ? makeGovernanceCatchUp({
    rail: govRail,
    sendToPeer: send,
    ...aim,
    onChange: govChange,
    onNew: onMembership,   // a vote or a settings change can make a removal count that landed before it
    ...held,
    ...serve,
    onBatchFrom: answered(govRail),
    // A report statement is served only to its readers — the circle's admins and the person who filed it
    // (`reportLane.js`, the same rule the report fan applies). The reported member never learns one exists.
    narrowServe: (statements, who) => narrowReportStatements(statements, who, { callSkill: (...a) => agent.callSkill(...a) }),
    // The durable-head serve: a member offline past the lane's audit window still receives the
    // preserved, originally-signed rules-update statement — the final setting never deletes.
    ...(typeof extraGovStatementsFor === 'function' ? { extraStatementsFor: extraGovStatementsFor } : {}),
  }) : null;

  const membership = agent.membershipRail ? makeGovernanceCatchUp({
    rail: agent.membershipRail,
    sendToPeer: send,
    ...aim,
    subtypes: MEMBERSHIP_CATCHUP_SUBTYPES,
    onNew: onMembership,
    ownAnnouncementFor: (circleId) => ownAnnouncementFor({ agent, circleId }),
    ...missingAddressHooks({ agent, sendToPeer: send }),
    ...held,
    ...serve,
    onBatchFrom: (circleId, fromPeerAddr, to, asker) => {
      try { agent.spineBatchArrived?.(circleId); } catch { /* the gate stays as it was */ }
      answered(agent.membershipRail)(circleId, fromPeerAddr, to, asker);
    },
  }) : null;
  // A circle restored from a file asks a stranger it refused back ONCE, for this lane, with an ask id of its own
  agent.setRestoredAskBack?.((circleId, address, asker) => membership?.requestFrom(address, circleId, { asker, withOwnAddress: true }));

  // Pull-all for keys — one small statement per version, so a long-offline or freshly enrolled device
  // converges on the circle's whole key chain rather than a window of it.
  const key = agent.keyRail ? makeGovernanceCatchUp({
    rail: agent.keyRail,
    sendToPeer: send,
    ...aim,
    subtypes: KEY_CATCHUP_SUBTYPES,
    onChange: keyChange,
    ...held,
    ...serve,
    onBatchFrom: answered(agent.keyRail),
  }) : null;

  // Content lanes never pull all of it. Tasks replay from the receiver's frontier, paging as needed,
  // and the serve set includes signed snapshots of live heads whose entries have aged out of the lane.
  const task = agent.itemsRail ? makeFrontierReplay({
    rail: agent.itemsRail,
    sendToPeer: send,
    ...aim,
    subtypes: ITEMS_CATCHUP_SUBTYPES,
    ...askFew,
    statementsFor: (circleId) => agent.itemsRail.catchUpStatements(circleId),
    ...held,
    ...serve,
    onAnswered: answered(agent.itemsRail),
  }) : null;

  // Chat replays the same way, with one rung above it: past the auto-allow ceiling the person is asked
  // the real question, in whatever way this shell asks questions.
  const chat = agent.chatRail ? makeFrontierReplay({
    rail: agent.chatRail,
    sendToPeer: send,
    ...aim,
    subtypes: CHAT_CATCHUP_SUBTYPES,
    ...askFew,
    onChange: chatChange,
    ...held,
    ...serve,
    onAnswered: answered(agent.chatRail),
    ...(typeof chatRefused === 'function' ? { onRefused: chatRefused } : {}),
    ...(typeof chatCatchUpOffer === 'function' ? { onOffer: chatCatchUpOffer } : {}),
  }) : null;

  // A pod-only circle never fans — the shared pod IS the meeting point — and a pod-signal member who was away missed the
  // refs: both read the circle's statements back from the pod (chat's rows and the items lane's), through each lane's
  // rail gate like any other.
  const podReadable = typeof podReadSince === 'function';
  const pod = podReadBackLanes([
    (agent.chatRail && podReadable) ? makePodChatCatchUp({ rail: agent.chatRail, podReadSince, dataMoveFor, eventLog }) : null,
    (agent.itemsRail && podReadable) ? makePodLaneCatchUp({
      rail: agent.itemsRail, lane: ITEMS_LANE, podReadSince, dataMoveFor, eventLog,
      isLaneEntry: (e, circleId) => e?.type === ITEMS_LANE && e.circleId === circleId,
    }) : null,
  ]);

  // THE SIBLING CARRY — the person's other devices as a standing peer of every lane. Composed by the
  // host (basis: `makeSiblingCarry` over the proven own-device set); absent on a composition without
  // one, and then every hook below is a no-op.
  const carry = typeof agent.siblingCarry?.carry === 'function' ? (p, o) => agent.siblingCarry.carry(p, o) : null;
  // THIS DEVICE'S SELECTION (sync-policy §11) — read live from the register; a composition without one holds
  // everything. `holdsFor(silo)` answers the handlers' three-way question: true · false (verify, carry on,
  // keep nothing) · null (the kring is off here: refused on landing, said once per circle).
  const selection = typeof agent.getParamValue === 'function' ? makeSyncSelection({ getParamValue: agent.getParamValue }) : HOLD_EVERYTHING;
  const refusedKringSaid = new Set();
  const refusedCarrySaid = new Set();   // (reason, address) pairs already said — the log names a fact once
  // the person's OWN lanes (their contact book, devices, codes) are not a silo a device declines: always held
  const isOwnLaneId = isOwnPlaceId;
  const holdsFor = (silo) => (circleId) => {
    if (isOwnLaneId(circleId)) return true;
    if (!selection.kringOn(circleId)) {
      if (!refusedKringSaid.has(circleId)) { refusedKringSaid.add(circleId); console.warn(`[sync] this device does not hold kring ${String(circleId).slice(0, 12)}… — what a sibling still carries for it is refused on landing`); }
      return null;
    }
    return selection.siloOn(silo);
  };
  // A kring off pulls nothing: every lane's catch-up skips it, whether the kick walks all circles or asks for one.
  const withKringFilter = (cu) => (cu ? {
    ...cu,
    requestFrom: (addr, circleId) => (selection.kringOn(circleId) ? cu.requestFrom(addr, circleId) : Promise.resolve(undefined)),
    ...(typeof cu.requestCircle === 'function' ? { requestCircle: (circleId, o) => (selection.kringOn(circleId) ? cu.requestCircle(circleId, o) : Promise.resolve({ requested: 0 })) } : {}),
    requestAll: async (o) => {
      const callSkill = o?.callSkill;
      if (typeof callSkill !== 'function') return cu.requestAll(o);
      // the same walk `requestAll` makes, with the off-list removed before any address is asked
      const filtered = async (app, op, args) => {
        const r = await callSkill(app, op, args);
        if (op === 'listMyCircles' && Array.isArray(r?.circles)) return { ...r, circles: r.circles.filter((c) => selection.kringOn(typeof c === 'string' ? c : (c?.groupId ?? c?.id))) };
        return r;
      };
      return cu.requestAll({ ...o, callSkill: filtered });
    },
  } : null);

  // ── the fan receivers ────────────────────────────────────────────────────────────────────────
  const chatStatementHandler = agent.chatRail ? makeChatPeerHandler({
    rail: agent.chatRail,
    holds: holdsFor('chat'),
    // hold nothing, still carry: a verified statement this device does not keep goes on to the siblings
    onPassed: (circleId, statement, fromPeerAddr) =>
      carryLandedStatement({ carry, subtype: CHAT_STATEMENT_BROADCAST, circleId, statement, fromPeerAddr, msgId: statement?.body?.payload?.msgId ?? statement?.body?.subject ?? null }),
    // A pod-signal circle fans a REF to the sealed row rather than the content; it resolves through
    // the same sealed reader and then verifies at the rail like anything else that arrives.
    ...(typeof resolveRef === 'function' ? { resolveRef } : {}),
    // The persisted log IS the record, so a landed signed entry needs no second copy. What is left is
    // the side effect: tell the sender it arrived, and repaint if this circle is on screen.
    onLanded: async (circleId, entry, fromPeerAddr, statement) => {
      try { await chatLanded({ msgId: entry?.id, circleId, fromPeerAddr, source: 'receiver' }); }
      catch { /* a receipt that fails must not un-land the message */ }
      // …and hand it to my other devices (the one sibling carry; a no-op on a one-device person).
      await carryLandedStatement({ carry, subtype: CHAT_STATEMENT_BROADCAST, circleId, statement, fromPeerAddr, msgId: entry?.id ?? null });
    },
  }) : null;

  const keyStatementHandler = agent.keyRail
    ? makeKeyPeerHandler({
      rail: agent.keyRail,
      onChange: keyChange,
      onLanded: (circleId, statement, fromPeerAddr) =>
        carryLandedStatement({ carry, subtype: KEY_STATEMENT_BROADCAST, circleId, statement, fromPeerAddr, msgId: `key:${statement?.body?.hash ?? statement?.body?.subject ?? ''}` }),
    })
    : null;

  // The governance statement handler is built by each shell (it needs the shell's rail and re-render);
  // this is the reaction a shell hands it as `onLanded` (a NEW statement only), so the carry stays one function. And the
  // roster is read again: where a removal needs a vote, the vote can land after the removal and is what makes it count.
  const landedCarrier = {
    governance: (circleId, statement, fromPeerAddr) => {
      onMembership(circleId);
      return carryLandedStatement({ carry, subtype: 'circle-governance-broadcast', circleId, statement, fromPeerAddr, msgId: `gov:${statement?.body?.hash ?? ''}` });
    },
  };

  // A batch (or an offer) for a kring this device does not hold is refused on landing, like a fanned statement.
  const unlessKringOff = (fn) => (typeof fn === 'function' ? (fromAddr, payload, ctx) => (payload?.circleId && !selection.kringOn(payload.circleId) ? undefined : fn(fromAddr, payload, ctx)) : fn);
  const catchUpEntries = (cu) => (cu ? {
    [cu.subtypes.request]: cu.onRequest,
    [cu.subtypes.batch]:   unlessKringOff(cu.onBatch),
    ...(cu.onOffer ? { [cu.subtypes.offer]: unlessKringOff(cu.onOffer) } : {}),
  } : {});

  const handlers = {
    ...(chatStatementHandler ? { [CHAT_STATEMENT_BROADCAST]: chatStatementHandler } : {}),
    ...catchUpEntries(chat),
    // the circle's truth (keys, membership) is not a silo — but a kring this device declines is refused whole
    ...(keyStatementHandler ? { [KEY_STATEMENT_BROADCAST]: unlessKringOff(keyStatementHandler) } : {}),
    ...catchUpEntries(key),
    ...(agent.itemsRail ? { [ITEMS_BROADCAST]: makeItemsPeerHandler({
      rail: agent.itemsRail,
      holds: holdsFor('tasks'),
      // a pod-signal circle fans a REF to the statement's pod row: resolved here, then judged at the rail as any other
      ...(typeof resolveRef === 'function' ? { resolveRef } : {}),
      onPassed: (circleId, statement, fromPeerAddr) =>
        carryLandedStatement({ carry, subtype: ITEMS_BROADCAST, circleId, statement, fromPeerAddr, msgId: `task:${statement?.body?.hash ?? ''}` }),
      onLanded: (circleId, statement, fromPeerAddr) =>
        carryLandedStatement({ carry, subtype: ITEMS_BROADCAST, circleId, statement, fromPeerAddr, msgId: `task:${statement?.body?.hash ?? ''}` }),
    }) } : {}),
    ...catchUpEntries(task),
    // …and the person's own scope, asked of and served to their own devices only
    ...catchUpEntries(agent.ownStoreSync),
    ...(agent.membershipRail ? {
      [MEMBERSHIP_BROADCAST]: unlessKringOff(heldLandingsCarryOn(agent, makeMembershipPeerHandler({
        rail: agent.membershipRail,
        onChange: onMembership,
        onLanded: (circleId, statement, fromPeerAddr) =>
          carryLandedStatement({ carry, subtype: MEMBERSHIP_BROADCAST, circleId, statement, fromPeerAddr, msgId: `mem:${statement?.body?.hash ?? ''}` }),
        // A GAP IN AN AUTHOR'S CHAIN (L1299): the statement's own parent is not here, so ask the circle's members (the
        // author among them) for the lane through the pull-all that exists. Once per missing hash per connect: a gap
        // nobody can fill is not asked again until the next connect's kick.
        ...(membership ? { onGap: makeGapAsk({ requestCircle: membership.requestCircle, callSkill: (...a) => agent.callSkill(...a), rail: agent.membershipRail }) } : {}),
      }))),
    } : {}),
    ...catchUpEntries(membership),
    // a report or its resolution, signed on the governance rail — every shell receives it here, the box included
    ...(govRail ? { 'circle-report-broadcast': makeCircleReportPeerHandler({ rail: govRail, onChange: govChange }) } : {}),
    ...catchUpEntries(gov),
    // The personal lanes. A connection belongs to the PERSON, so a grant or revoke made on one of
    // their devices has to bind at every other device's door; the roster seed answers a freshly
    // enrolled sibling; and a contact-thread turn reaches the person rather than one of their devices.
    ...(agent.grantsPeerHandler ? { [GRANTS_BROADCAST]: agent.grantsPeerHandler } : {}),
    ...catchUpEntries(agent.grantsCatchUp),
    // the person's device map, between their own devices (a self's delegation records): how three devices without a
    // pod find each other when only one of them met each of the others
    ...(agent.ownDeviceRecordsHandler ? { [agent.ownDeviceRecordsSubtype]: agent.ownDeviceRecordsHandler } : {}),
    // …and a sibling's ask to retire its old device-derived address (the migration to one address per persona)
    ...(agent.ownAddressRetireHandler ? { [agent.ownAddressRetireSubtype]: agent.ownAddressRetireHandler } : {}),
    // …and a sibling's spine act for the point to sign (spine statements only from the point)
    ...(agent.spineActHandler ? { [agent.spineActSubtype]: agent.spineActHandler } : {}),
    ...(agent.circleRootHandler ? { [agent.circleRootSubtype]: agent.circleRootHandler } : {}),
    ...(agent.spineAckHandler ? { [agent.spineAckSubtype]: agent.spineAckHandler } : {}),
    ...(agent.rosterSeed ? {
      [agent.rosterSeed.subtypes.request]: agent.rosterSeed.onRequest,
      [agent.rosterSeed.subtypes.batch]:   agent.rosterSeed.onBatch,
    } : {}),
    ...((agent.contactTurnHandler && typeof ownDeviceTurn === 'function')
      ? {
        // A carried turn that is refused says so — once per (reason, address). The gate used to drop it in
        // silence on every shell but the test harness, which is how a message the box had "delivered" to the
        // maker's web app vanished without a line (2026-09-19).
        [agent.contactTurnBroadcast]: agent.contactTurnHandler(ownDeviceTurn, (reason, from) => {
          const key = `${reason}\n${from}`;
          if (refusedCarrySaid.has(key)) return;
          refusedCarrySaid.add(key);
          console.warn(`[own-devices] a contact turn carried from ${String(from).slice(0, 12)}… was refused: ${reason} — it is not on this device's sibling set (its per-circle address in a circle we share)`);
        }),
      }
      : {}),
    // Who the person knows, on every device of theirs: a greeting's binding and a contact-book row
    // land here from a sibling (live, in full for a new device, or as a catch-up answer), and a
    // sibling's request is answered. Entries only — the agent owns the gate and the landing.
    ...(agent.knownPeersSync?.handlers ?? {}),
    // The person key between the person's devices: the rotation ceremony's hand-over lands here from a
    // sibling, and a sibling's request is answered. Entries only — the agent owns the gate and the store.
    ...(agent.personKeySync?.handlers ?? {}),
    // A profile's facts (properties + disclosure) from a device holding the same self: newer facts land, a request is answered.
    ...(agent.profileFactsSync?.handlers ?? {}),
    // Which of the person's devices is primary for direct messages: a sibling's claim lands here, a request is answered.
    ...(agent.primaryDevice?.handlers ?? {}),
    ...(agent.spinePoint?.handlers ?? {}),
    // A circle a sibling founded or joined lands here and this device joins itself (the kring opt-out wins); a
    // sibling's request is answered with the circles this device is in. Entries only — the agent owns the gate.
    ...(agent.circleFollowSync?.handlers ?? {}),
    // A contact pulls my person-key chain after a rotation; a reply lands on the contact book once it verifies.
    ...(agent.personKeyChain?.handlers ?? {}),
    // A household bot says my identity is linked to my row there (`/koppel`), or no longer: the bot becomes (or stops
    // being) a linked contact in my book, which carries to my other devices. Entries only — the agent owns the check.
    ...(agent.identityLinks?.handlers ?? {}),
  };

  agent.setSpineCatchUp?.(spineCatchUp(() => ({ membership, gov, key }), (...a) => agent.callSkill(...a)));

  // opening a pod circle reads its statements back (the agent's `ensureCircleSync`), never its rows
  agent.setPodStatementsReadBack?.(pod);
  const memberLane = withKringFilter(membership);
  const catchUps = { gov: withKringFilter(gov), membership: sayingAsked(memberLane), key: withKringFilter(key), task: withKringFilter(task), chat: withKringFilter(chat), pod };
  // a held act asks these catch-ups for exactly the lanes it still waits on (restoreHold.js)
  askWith({ ...catchUps, membership: memberLane }, { gov: govRail, membership: agent.membershipRail, key: agent.keyRail, task: agent.itemsRail, chat: agent.chatRail });
  // A circle that refused a member's envelope because the key was not on its roster yet is pulled once when the roster
  // gains a key: every lane, since every fan shares that gap (a line, a list item, a vote); catchUpAfterRefusal.js decides when.
  // An address a member retired is not waited for: its refusal pulls from that member's live addresses only, and the
  // window between two such pulls grows while the lanes hold no more than before (`progressOf`).
  registerRefusalPull({ agent, catchUps, rails: () => [govRail, agent.membershipRail, agent.keyRail, agent.itemsRail, agent.chatRail] });

  return {
    handlers,
    catchUps,
    chatStatementHandler,
    keyStatementHandler,
    // the reaction a shell hands its own governance statement handler as `onLanded`
    landedCarrier,
  };
}

/**
 * The lanes a device pulls for ONE circle right after it joins: its authority (membership, governance, keys) AND its
 * content (the items lane carries every list, chore and appointment; the chat lane the conversation). Without the
 * content lanes a fresh joiner saw the circle empty until its next boot.
 */
export const JOIN_PULL_LANES = Object.freeze(['membership', 'gov', 'key', 'task', 'chat']);

/**
 * A NEW POINT CATCHES UP FIRST: before it signs a circle's spine, it pulls that circle's membership, governance and key
 * statements — from the person's OWN devices first (the previous point most likely holds the newest own statement), then
 * from the circle's members: each lane's own `requestCircle`, whose targets put the own devices first (`catchUpTargets`).
 * The agent opens the circle for signing when a membership batch has landed from any of them.
 * `only: 'key'` asks the key lane alone: a circle held for sealing whose rotation did not reach this device.
 * `asker`, `wantsAnswer`, `onTargets`: the key lane's ask before a rotation counts its answers (keyLaneAsk.js).
 * One function, for every lane table that composes the catch-ups (the agent's `setSpineCatchUp`).
 * @param {() => {membership?: object, gov?: object, key?: object}} lanes  the catch-ups, read at each ask
 * @param {Function} defaultCallSkill
 */
export function spineCatchUp(lanes, defaultCallSkill) {
  return async (circleId, { callSkill = null, only = null, asker = null, wantsAnswer = false, onTargets = null } = {}) => {
    const { membership = null, gov = null, key = null } = lanes() ?? {};
    const lanesFor = (only === 'key' ? [key] : [membership, gov, key]).filter(Boolean);
    const counted = (lane) => (lane === key && asker ? { asker, wantsAnswer } : {});
    let asked = 0;
    for (const lane of lanesFor) { try { asked += (await lane.requestCircle(circleId, { callSkill: callSkill ?? defaultCallSkill, ...counted(lane), ...(lane === key && onTargets ? { onTargets } : {}) }))?.requested ?? 0; } catch { /* next */ } }
    return { asked };
  };
}

/**
 * THE PULL A REFUSAL STARTS, as every shell hands it to the agent (catchUpAfterRefusal.js `setPull`), over the catch-ups
 * it composed: from every member, or with `members` from those members' live addresses only (a retired address's
 * refusal); `progressOf` reads what the circle's lanes hold, so the window grows while a pull brings nothing. Built here
 * once so a test node that reassembles a device (test/support/pairRealAgents.js) registers the same pull.
 * @param {object} a
 * @param {object} a.agent
 * @param {object} a.catchUps   the lanes' catch-ups by name (`JOIN_PULL_LANES`); read at each pull, so getters may fill late
 * @param {() => Array<object|null>} a.rails  the rails whose stored statements tell that something landed
 * @returns {(circleId: string, o?: {members?: string[]|null}) => Promise<any>} the pull, as registered
 */
export function registerRefusalPull({ agent, catchUps, rails }) {
  const callSkill = (...a) => agent.callSkill(...a);
  const ownAddress = (circleId) => { try { return agent.circleAddressFor?.(circleId) ?? null; } catch { return null; } };
  const pull = (circleId, { members = null } = {}) => (Array.isArray(members)
    ? pullCircleLanesFromMembers(catchUps, circleId, members, { callSkill, ownAddress: ownAddress(circleId) })
    : pullCircleLanes(catchUps, circleId, { callSkill }));
  const progressOf = (circleId) => rails().map((rail) => { try { return rail?.storedStatements?.(circleId)?.length ?? 0; } catch { return 0; } }).join('/');
  agent.setCatchUpAfterRefusal?.(pull, { progressOf });
  return pull;
}

/**
 * Pull `JOIN_PULL_LANES` for one circle from the LIVE ADDRESSES OF THE NAMED MEMBERS only, never this device's own
 * address. `{asked}`: how many requests went out (0: those members show no live address here).
 */
export async function pullCircleLanesFromMembers(catchUps, circleId, members, { callSkill, ownAddress = null } = {}) {
  let rows = [];
  try { rows = (await callSkill('pinboard', 'listGroupMembers', { groupId: circleId }))?.members ?? []; } catch { return { asked: 0 }; }
  const named = new Set(Array.isArray(members) ? members : []);
  const addresses = [...new Set((Array.isArray(rows) ? rows : []).filter((m) => named.has(m?.webid)).flatMap(liveAddressesOf))].filter((a) => a !== ownAddress);
  let asked = 0;
  for (const k of JOIN_PULL_LANES) {
    for (const address of addresses) {
      try { if (typeof catchUps?.[k]?.requestFrom === 'function') { await catchUps[k].requestFrom(address, circleId); asked += 1; } } catch { /* the next lane */ }
    }
  }
  return { asked };
}

/** Pull `JOIN_PULL_LANES` for one circle from the members this device knows; a missing or failing lane stops none. */
export function pullCircleLanes(catchUps, circleId, { callSkill } = {}) {
  return Promise.allSettled(JOIN_PULL_LANES.map(async (k) => catchUps?.[k]?.requestCircle?.(circleId, { callSkill })));
}
