/**
 * basis v2 — household roster → no-pod sync pairing (OBJ-2).
 *
 * A circle's members are recorded as pinboard `membership-redemption` items; `listGroupRoster` flattens
 * them to `[{addr, role}]`. To make a circle's items sync peer-to-peer with no pod, each device adds
 * every OTHER member's transport address as a household-sync peer (`agent.addCirclePeer`). When both
 * devices do this on circle-open (and after a join), they become mutual sync peers — so subsequent
 * writes fan out across the circle.
 *
 * Shared web + mobile (one source, each shell just passes its `agent`) — the structure invariant.
 *
 * @param {{ agent: object, circleId: string }} a
 * @returns {Promise<number>} how many peers were (re-)added (deduped by the agent).
 */

import { makeSyncSelection } from './syncSelection.js';
import { bindCircleAddressKeys } from './circleAddressKeys.js';
export async function feedHouseholdRoster({ agent, circleId } = {}) {
  if (!agent || typeof agent.addCirclePeer !== 'function' || !circleId) return 0;
  // A kring this device does not hold (sync-policy §11.2): no pairing — it is off the roster here.
  if (typeof agent.getParamValue === 'function' && !makeSyncSelection({ getParamValue: agent.getParamValue }).kringOn(circleId)) return 0;
  // BEFORE pairing: make sure this circle can RECEIVE. The store↔mirror sync used to be wired lazily,
  // on the first wired household op for the circle — which for the inbound half is a race the receiver
  // always loses. Pairing tells the other device it may publish to us; if our listener is not up yet,
  // what it publishes lands nowhere and nothing re-sends it. So listen first, then say you are ready.
  try { await agent.ensureCircleSync?.(circleId); } catch { /* best-effort, like everything else here */ }
  let r;
  try { r = await agent.callSkill('pinboard', 'listGroupRoster', { groupId: circleId }); }
  catch { return 0; }   // not a group / no roster → household sync stays local
  // relay-only deployments expose the address as relay.address; NKN as peer.address; fall back to the
  // household self-address (the pubKey peers route to). Never pair with ourselves.
  const self = agent.peer?.address ?? agent.relay?.address ?? agent.householdSelfAddr ?? null;
  let added = 0;
  const want = new Set();
  const rows = Array.isArray(r?.members) ? r.members : [];
  for (const m of rows) {
    // Per-circle (OBJ-2 Phase 6): pair the member into THIS circle's mirror, not a global roster.
    if (m?.addr && m.addr !== self) { want.add(m.addr); try { agent.addCirclePeer(circleId, m.addr); added += 1; } catch { /* */ } }
  }
  // ── AND UNPAIR WHOEVER THE ROSTER NO LONGER NAMES ───────────────────────────────────────────────
  // This loop used to only ADD. The recipient set could therefore never shrink, so a removed member
  // went on receiving everything the circle published — the removal reached the roster, the keys and
  // the authorize snapshot, and stopped one step short of the list that decides who things are sent
  // to. Nobody noticed because the leak is silent on the sending side and invisible on the receiving
  // one: it just looks like the circle still talking to you.
  //
  // Reconciling here rather than in the removal op is deliberate. A removal happens on ONE admin's
  // device; every OTHER member's device is fanning to that person too, and only a rule each device
  // applies for itself can stop all of them. `listGroupRoster` already honours the circle's exits, so
  // "no longer named" is derived from the circle's own record, on every device, at every circle-open.
  //
  // Guarded on a NON-EMPTY roster, which is the house rule for exactly this hazard (`recordCircleRoster`
  // states it): an empty read is far more likely to be a failed skill call than a circle with nobody in
  // it, and acting on one would unpair a healthy circle. Pairing is re-added on the next open either way.
  if (want.size > 0 && typeof agent.listCirclePeers === 'function' && typeof agent.removeHouseholdPeer === 'function') {
    try {
      for (const addr of await agent.listCirclePeers(circleId)) {
        if (addr && addr !== self && !want.has(addr)) await agent.removeHouseholdPeer(circleId, addr);
      }
    } catch { /* best-effort, like every other step here — a failure must not break pairing */ }
  }
  // OBJ-2 convergence — re-push our current items to all (now-paired) peers. The live publish-on-write
  // only reaches peers subscribed at write-time, and per-peer catch-up fires only on a FRESH pair; so
  // without this re-push, an item added before the OTHER device opened the circle never arrives. Safe
  // (the receiver de-dupes by etag). Fires on every circle-open, both directions → both sides converge.
  try { await agent.resyncHouseholdCircle?.(circleId); } catch { /* best-effort */ }
  // G12 — bind each member's per-circle address to their identity key while we are here. This is the
  // moment both shells already learn a circle's membership, and it is the only moment the two facts are
  // in hand together; without the binding, routing to a per-circle address (G13 step C) throws
  // `No pubKey registered` above the transport and every message holds. Best-effort by design: a
  // roster read that fails must not break pairing, which is what this function is actually for.
  try { await bindCircleAddressKeysFor({ agent, circleId }); } catch { /* best-effort */ }
  // Say how many peers this circle actually paired. Every step above is best-effort and swallows its own
  // errors — correct, because a roster read that fails must not break pairing — but the result was that a
  // circle which paired NOBODY looked exactly like one that paired everybody. Items then simply never
  // fan out, with nothing anywhere saying why (2026-08-03, chasing exactly that).
  if (typeof console !== 'undefined') {
    console.info(`[household-sync] ${circleId}: paired ${added} peer(s) for item fan-out`);
  }
  return added;
}

/**
 * Bind every member of `circleId` to their per-circle address (G12).
 *
 * Reads `listGroupMembers` rather than `listGroupRoster`: the roster projection carries only
 * `{addr, role}`, while the member rows carry `{pubKey, circleAddress}` — the pair captured together at
 * join, where the joiner PROVED the address. Split out so a caller that only wants the binding (a roster
 * refresh, a post-removal re-bind) does not also re-run household pairing.
 *
 * The rows themselves come back with the counts, so a caller that needs to ASK something of the
 * roster it just caused to be read (does my own row still name the address I derive? — the address
 * announcing trigger) does not read it a second time. Two reads is how two views of one fact drift.
 *
 * @param {object} a
 * @param {object} a.agent      the host agent (needs `callSkill` + `registerPeerAddress`)
 * @param {string} a.circleId
 * @returns {Promise<{bound: number, skipped: number, members: Array<object>}>}
 */
/**
 * Record a roster row in the peer → kringen index under BOTH keys a message can arrive by, or be sent to.
 *
 * The index is keyed by the PERSON (its own header: "webid → circleIds") — and the 2026-09-08 fill fed
 * it the row's routing `addr` instead, which is the member's PER-CIRCLE address once they have proven
 * one. After the signing enforcement that is every member after their first boot. So the index knew
 * each person only by an address that a direct message never uses: a DM is addressed to the global key,
 * `circlesForPeer(globalKey)` found nothing, the send fell back to "my own relay" — and the recipient
 * was on the kring's relay, not mine. It worked exactly when the DM raced ahead of the announce, which
 * is why the 09-08 walk saw five green steps and the 1.2-hour baseline did not (measured 2026-09-13, three
 * runs: two misses, one hit, the hit being the run where the index still held the global key).
 *
 * Both keys, then. The membrane's inbound lookup needs both as well: circle traffic arrives FROM the
 * per-circle address, a DM FROM the global key, and "which kringen am I in with this sender" must answer
 * either. Idempotent, and the index never breaks priming or pairing.
 */
/**
 * THE ONE WRITE OF THE GROUPS INDEX: the circle's members are exactly the rows of a FULL members read
 * (`listGroupMembers`), by every key a row names; who left, leaves. An empty read changes nothing: far likelier a failed
 * read than an empty circle.
 *
 * A circle this person is OUT of (left, or removed by an admin) is taken out instead: the fold still names its members,
 * so each read of it (the exit landing on this device's own lane, a message from a member whose binding the exit forgot,
 * a roster batch) put the circle back, and this person's key chain was served to them again. Whether they are out is
 * asked only when the rows lack their own: that question (`listMyCircles`) folds every circle, and at start every circle
 * is written here. A row of one's own answers it; a joiner whose row has not landed yet is neither left nor removed.
 * @returns {Promise<boolean>} whether the members were written
 */
async function indexCircle(agent, circleId, rows, out = undefined) {
  const gidx = agent?._circleGroupsIndex ?? null;
  if (!gidx || !rows.length) return false;
  if (out === undefined ? await outOfCircle(agent, circleId, rows) : out) { gidx.removeCircle?.(circleId); return false; }
  try { gidx.setCircle(circleId, rows.flatMap((m) => [m?.addr, m?.webid, m?.pubKey])); } catch { /* never fatal */ }
  // …its proven bots, by every key their row names (the inbound agent gate asks "is this peer an agent HERE"), and my
  // own address in it (the gate's "which circle is this envelope in": the address of mine it was sent to)
  try { gidx.setAgents?.(circleId, rows.filter((m) => m?.provenKind === 'function').flatMap((m) => [m?.addr, m?.webid, m?.pubKey])); } catch { /* never fatal */ }
  try { gidx.setOwnAddress?.(circleId, agent.circleAddressFor?.(circleId) ?? null); } catch { /* never fatal */ }
  return true;
}

/** Is this person OUT of the circle these rows are of: 'left', 'removed', or null (in it, or not known). */
async function outOfCircle(agent, circleId, rows) {
  const me = agent.circleSelf?.(circleId)?.webid ?? agent.identity?.pubKey ?? agent.peer?.address ?? null;
  if (!rows.length || (me && rows.some((m) => (m?.webid ?? m?.addr) === me))) return null;
  try {
    const mine = await agent.callSkill('pinboard', 'listMyCircles', {});
    if ((mine?.left ?? []).includes(circleId)) return 'left';
    if ((mine?.removed ?? []).some((r) => r?.id === circleId)) return 'removed';
  } catch { /* unread: taken as in it */ }
  return null;
}

/**
 * Re-read a circle's members into the groups index alone: what a member's device does when a membership statement
 * lands (circleLanes `membershipLanded`), so a member removed elsewhere stops "sharing a circle" here at once, not at
 * the next start or circle-open. Not the peer bindings: those follow their own triggers.
 * @returns {Promise<boolean>} whether the index was set
 */
export async function reindexCircle({ agent, circleId } = {}) {
  if (!agent?._circleGroupsIndex || typeof agent?.callSkill !== 'function' || !circleId) return false;
  let res;
  try { res = await agent.callSkill('pinboard', 'listGroupMembers', { groupId: circleId }); } catch { return false; }
  return indexCircle(agent, circleId, Array.isArray(res?.members) ? res.members : []);
}

export async function bindCircleAddressKeysFor({ agent, circleId } = {}) {
  if (!agent || typeof agent.callSkill !== 'function' || !circleId) return { bound: 0, skipped: 0, members: [] };
  if (typeof agent.registerPeerAddress !== 'function') return { bound: 0, skipped: 0, members: [] };
  let res;
  try { res = await agent.callSkill('pinboard', 'listGroupMembers', { groupId: circleId }); }
  catch { return { bound: 0, skipped: 0, members: [] }; }
  const members = Array.isArray(res?.members) ? res.members : [];
  // A circle this person LEFT binds nobody: an announcement from a member still on its way when they left asked for this
  // refresh, and put back the addresses and the sender list the leave had just taken off the device.
  const out = await outOfCircle(agent, circleId, members);
  if (out === 'left') {
    try { agent.forgetCircleSenders?.(circleId); } catch { /* best-effort */ }
    await indexCircle(agent, circleId, members, out);
    return { bound: 0, skipped: members.length, members };
  }
  // Decision 1 step 3 — the SAME rows also say who may speak in this circle. Recorded here rather
  // than from a second read, because the sealing binding and the authorize snapshot are two uses of
  // one fact, and a second read is how they come to disagree. Best-effort and never fatal: a device
  // that cannot record the snapshot falls back to accepting the circle's traffic unchecked (and says
  // so, loudly, from `realAgent`), which is the honest degradation — refusing on the strength of not
  // knowing would drop every message in the circle.
  try { await agent.recordCircleSenders?.({ circleId, members }); } catch { /* best-effort */ }
  // …and the THIRD use of the same rows: the peer → kringen index (2026-09-08). It was filled only by
  // `feedHouseholdRoster`, which runs when a kring is OPENED — so on a cold start the index was empty and
  // a direct message could not be routed over a relay the recipient's kring rides until you had visited
  // that kring. This runs for every circle at boot (`primeCircleSecurity`), off a read that already
  // happened, so the map is complete before anyone taps anything.
  await indexCircle(agent, circleId, members, out);
  return {
    ...bindCircleAddressKeys({
      members,
      registerPeerAddress: (address, pubKey, addrOpts) => agent.registerPeerAddress(address, pubKey, addrOpts),
      // Skip my own row — I never seal to myself, and binding it would be a harmless no-op at best.
      selfPubKey: agent.identity?.pubKey ?? agent.peer?.address ?? null,
    }),
    members,
  };
}

/**
 * Make a circle REACHABLE — the two steps that must follow a join, in one place.
 *
 * Joining puts you on the roster. It does not make anyone able to message you, and until 2026-07-30 nothing
 * closed that gap from the join itself:
 *
 *   1. **Register this device's per-circle address** for the circle, or peers dial an address the relay has
 *      never heard of. The roster carries it, so they *will* dial it.
 *   2. **Bind the other members' circle addresses to their keys** from the roster, or sealing to them throws
 *      `No pubKey registered` above the transport and every message holds.
 *
 * Both already existed — and both were reached only from `CircleLauncherScreen` (its circles-load effect and
 * its circle-open effect). So they ran when you browsed to the circle list and not when you joined, which
 * meant a join performed from anywhere else left a member unreachable until the app was relaunched. That is
 * dispatch logic living in a shell (invariant 1); it belongs here, where both shells and the programmatic
 * path can reach it.
 *
 * Best-effort per step, and independent: registering an address is useful even if the roster read fails, and
 * vice versa. Returns what happened so a caller can log it rather than guess.
 *
 * @param {object} a
 * @param {object} a.agent                       host agent (`callSkill` + `registerPeerAddress`)
 * @param {string} a.circleId
 * @param {(circleIds?: string[]) => any} [a.registerCirclePresence]
 *   the host's presence seam (mobile: `bundle.registerCirclePresence`). Called with no arguments so the host
 *   decides the full current circle list — this function knows about one circle, not all of them.
 * @param {(circleId: string) => any} [a.pullLanes]
 *   the host's catch-up seam for the circle's pull-all lanes (membership, governance, keys): a fresh joiner
 *   holds only what was fanned to it AFTER its join — the circle's `create`, earlier joins, roles and
 *   evictions live before that and reach it only by a pull. Runs after the binding, since the pull leaves as
 *   this circle's identity and is answered to the addresses just bound (2026-09-16).
 * @param {object|null} [a.invite]   the decoded invite the join redeemed (`relayUrl`, `podBacked`, `podUrl`)
 * @param {(a: {invite: object, circleId: string}) => {recorded?: string[]}} [a.recordPoints]
 *   the host's connection-points recorder (`recordJoinedCirclePoints` over its store). Runs FIRST: the
 *   circle's relay is where presence registers this device's alias and where the pull below is scoped to.
 *   Recorded by the shells' `onDispatched` until 2026-09-21 — AFTER this step had registered and pulled, so
 *   the pull left with no points for the circle, over a transport that held no alias of ours, signed as the
 *   canonical self, and was refused at the admin (the joiner never got the creator's person key on two
 *   relays). The pair-roster join has no `onDispatched`, so a pair circle never recorded its point at all.
 * @returns {Promise<{points: string[], registered: boolean, bound: number, skipped: number, pulling: Promise<boolean>}>}
 *   settles once presence and the binding are done; `pulling` settles when the pull is answered (true) or failed (false)
 */
export async function makeCircleReachable({ agent, circleId, invite = null, recordPoints = null, registerCirclePresence, pullLanes, markPolicyPending = null } = {}) {
  // This join pulls every lane below, and says so now: on a restored device whose history is still awaited, the circle's
  // first messages would ask the same members the same lanes, seconds before the pull does (heldCircleHeard.js).
  let giveBack = null;
  if (typeof pullLanes === 'function') { try { giveBack = agent?.circleLanesAsked?.(circleId) ?? null; } catch { giveBack = null; } }
  // a JOINED circle's posture is not known until its policy arrives: marked first, before anything can write in it
  if (typeof markPolicyPending === 'function' && circleId) { try { await markPolicyPending(circleId); } catch { /* the mark is best-effort */ } }
  let points = [];
  if (invite && typeof recordPoints === 'function') {
    try { points = (await recordPoints({ invite, circleId }))?.recorded ?? []; }
    catch (err) { if (typeof console !== 'undefined') console.warn(`[circle] joined ${circleId} but could not record its connection point: ${err?.message ?? err}`); }
  }
  let registered = false;
  let announced = Promise.resolve();
  if (typeof registerCirclePresence === 'function') {
    // the JOINED circle is handed over: the substrate's list may not hold it yet, and a shell that registered only
    // that list left the new circle's address off the relay until a restart (every shell unions what it is given)
    // Waited for until the address is on the relay, not until every member has been told it: that fan waits for each member
    // and held a phone's join sheet on "connecting" for 12 s of 14. A host that does not say when is waited for whole.
    try {
      await new Promise((resolve, reject) => {
        announced = Promise.resolve().then(() => registerCirclePresence(circleId ? [circleId] : [], { onRegistered: resolve }));
        announced.then(resolve, reject);
      });
      registered = true;
    }
    catch (err) {
      // Best-effort, but NOT silent (review, 2026-07-30). A join that succeeds while registration fails
      // leaves the member on the roster at an address their own device never announced — reachable by
      // nobody until the next circles load, with nothing anywhere saying so. Failing the join would be
      // worse (the membership is real), so the join stands and the failure is stated instead.
      if (typeof console !== 'undefined') {
        console.warn(
          `[circle] joined ${circleId} but could not register this device's address — others may not `
          + `reach you until the app is reopened: ${err?.message ?? err}`,
        );
      }
    }
  }
  let bound = { bound: 0, skipped: 0 };
  try { bound = await bindCircleAddressKeysFor({ agent, circleId }); }
  catch { /* a roster read that fails must not undo the registration above */ }
  // The pull is STARTED here and not awaited: it is answered by the circle's other members, who may be offline for hours
  // (the relay holds the request), and an open circle repaints when the answer lands (the browser walk
  // walk-late-pull-repaint). Awaited, it held the join wizard on "connecting" for a minute on a phone. The presence
  // register and the binding above stay awaited: a join that closes before its address is on the relay is unreachable.
  // It leaves after the announce, as ever: a member who does not know this address yet refuses the request.
  const pulling = typeof pullLanes === 'function'
    ? announced.catch(() => {}).then(() => pullLanes(circleId)).then((lanes) => {
      // nobody could be asked (or the host does not say): whoever is heard may make the circle be asked again
      if (!(Array.isArray(lanes) && lanes.some((l) => l?.value?.requested > 0))) giveBack?.();
      return true;
    }, (err) => {
      giveBack?.();
      if (typeof console !== 'undefined') console.warn(`[circle] joined ${circleId} but could not pull its lanes — the roster fills in at the next reconnect: ${err?.message ?? err}`);
      return false;
    })
    : Promise.resolve(false);
  return { points, registered, bound: bound.bound ?? 0, skipped: bound.skipped ?? 0, pulling };
}
