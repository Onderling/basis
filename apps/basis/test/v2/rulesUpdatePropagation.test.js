/**
 * Rules-update propagation — the rules DOC rides the peer governance lane (V1 closing wave row 2,
 * the #80 tail), walked over the real harness:
 *
 *   editGroupRules on the admin → the store write + the signed `rules-update` statement on the
 *   governance lane → the circle-governance fan → the member's rail ingest (signature + declared
 *   kind + the set-aware roster binding) → the APPLY (receiver-verified ADMIN authority, highest
 *   version wins) → the member's local `group-rules` head → their OWN stale banner lights,
 *   pod-free. This closes the window the acceptance journey pinned honestly ("B's own
 *   current-version is still v1 there — the doc hasn't synced").
 *
 * Receivers are the harness's own production registrations (the governance handler carries the
 * apply hook, exactly as both shells do). Assertions read what a PERSON reads: the member rows'
 * current-rules version (the stale-banner input, stamped only from the device's own local doc)
 * and the rules text the getGroupRules surface renders — `getGroupRules`' raw item is reshaped to
 * display text on this composition, so the raw store is deliberately not poked.
 *
 * The enforceability posture, asserted as such: the writer-side admin check binds only where a
 * real roster backs the store (in this harness every node is admin of its OWN store), so the gate
 * that matters is the RECEIVER's — a member-authored update, however delivered, never applies on
 * anyone else's device.
 */
import { describe, it, expect, afterAll, onTestFinished } from 'vitest';
import { signSpine, InternalTransport } from '@onderling/core';
import {
  bootRealAgentNode, connectNodesOverBus, createCircle, joinExistingCircle, bindCircleAddresses,
  goOffline, goOnline, until, teardown,
} from '../support/pairRealAgents.js';
import { bindCircleAddressKeysFor } from '../../src/v2/householdRosterPairing.js';
import { makeMembershipPeerHandler, MEMBERSHIP_BROADCAST } from '../../src/v2/membershipRail.js';
import { makeGovernanceRail } from '../../src/v2/governanceAppWiring.js';
import { makeGovernanceCatchUp } from '../../src/v2/governanceCatchUp.js';
import { applyRulesUpdates, preservedRulesStatementsFor } from '../../src/v2/rulesUpdateLane.js';
import { EventLog } from '../../src/eventLog.js';
import { buildCircleInviteUri, joinCircleFromInvite } from '../../src/v2/circleInvite.js';

let CIRCLE;
const SEND = { hold: true, firstSendTimeoutMs: 4000, retryDelays: [] };

/** The per-test membership receiver (the three-party-walk rule: riders are an explicit per-test
 *  act, never a harness default): fanned join/accept statements feed the node's own rail ingest —
 *  without it the fold admits nobody and the roster falls back to the display list, unstamped. */
function wireMembershipReceiver(node) {
  const handler = makeMembershipPeerHandler({ rail: node.agent.membershipRail });
  const inner = node._routerRef.fn;
  node._routerRef.fn = (env) => {
    if (env?.payload?.subtype === MEMBERSHIP_BROADCAST) { handler(env?.from, env.payload); return undefined; }
    return inner?.(env);
  };
}

const members = async (n) => (await n.agent.callSkill('pinboard', 'listGroupMembers', { groupId: CIRCLE }))?.members ?? [];
/** The circle's CURRENT rules version as THIS device knows it — stamped on every roster row from
 *  the device's own local `group-rules` head (deriveRoster), which is exactly what the stale
 *  banner reads. 0 = the device holds no local doc. */
const currentVersionOn = async (n) => {
  const rows = await members(n);
  const v = rows.map((m) => m?.rulesCurrentVersion).find((x) => x != null);
  return v != null ? Number.parseInt(v, 10) : 0;
};
/** The rules TEXT the getGroupRules surface renders on this composition (the display reshape). */
const rulesTextOn = async (n) => String((await n.agent.callSkill('pinboard', 'getGroupRules', { groupId: CIRCLE }))?.rules ?? '');

describe('rules-update propagation — the doc travels the governance lane, pod-free', () => {
  let A; let B; let C; let bus;
  afterAll(async () => { await teardown(A, B, C); });

  /** This device answers no ask for the governance lane: what a member holds who joined while nobody could answer it. */
  const answersNoGovernance = (node) => {
    const live = node._routerRef.fn;
    node._routerRef.fn = (env) => (env?.payload?.subtype === 'circle-governance-catchup-request' ? undefined : live(env));
    return () => { node._routerRef.fn = live; };
  };
  /** This device was not told what the founder sent at the making: it joined too long after it to be told again. */
  const wasNotToldAgain = (node) => {
    const live = node._routerRef.fn;
    node._routerRef.fn = (env) => (env?.payload?.subtype === 'circle-governance-broadcast' ? undefined : live(env));
    return () => { node._routerRef.fn = live; };
  };

  it('an admin edit reaches the member live: their local head advances and their OWN stale banner lights', async () => {
    [A, B] = await Promise.all([
      bootRealAgentNode('A', { itemsLane: true }),
      bootRealAgentNode('B', { itemsLane: true }),
    ]);
    bus = await connectNodesOverBus([A, B]);
    for (const n of [A, B]) wireMembershipReceiver(n);
    await createCircle(A, { setId: (id) => { CIRCLE = id; }, name: 'Rules propagation' });
    const okJoin = await joinExistingCircle(A, B, { groupId: CIRCLE, handle: 'bee' });
    expect(okJoin.joined?.ok, JSON.stringify(okJoin.joined)).toBe(true);
    await bindCircleAddresses([A, B], CIRCLE);
    await Promise.all([A, B].map((n) => bindCircleAddressKeysFor({ agent: n.agent, circleId: CIRCLE })));

    // B holds the doc the invite carried (v1) and, since the admin's signed join rides back on the redeem reply, folds it
    // at once — so B starts on v1. Anything past v1 can only have come over the PEER LANE, which keeps the arrival
    // below unambiguous.
    expect(await currentVersionOn(B), 'B folds the admin\'s join at once: the version its invite carried').toBe(1);


    // The admin raises the rules to v2. The doc + version now RIDE THE FAN — no pod anywhere.
    const edited = await A.agent.callSkill('pinboard', 'editGroupRules', {
      groupId: CIRCLE, rules: { name: 'v2: be kind, now with feeling', purpose: 'v2: be kind, now with feeling', agreements: 'be kind', version: 1 },
    });
    expect(edited.version).toBe(2);

    const arrived = await until(async () => ((await currentVersionOn(B)) === 2 ? true : null), { timeout: 15000, step: 100 });
    expect(arrived, 'the v2 doc never reached B over the peer lane').toBe(true);
    expect(await rulesTextOn(B), 'the arrived doc is the admin\'s v2 CONTENT').toContain('v2: be kind, now with feeling');

    // B's OWN stale banner lights ON B's DEVICE — the exact line the member card paints: B
    // accepted v1 at join; the arrived doc says current is v2.
    const { normalizeCircleMembers } = await import('@onderling/kring-host/circleMembers');
    const painted = normalizeCircleMembers({ members: await members(B) });
    const bSelf = painted.find((m) => m.id === B.pubKey);
    expect(bSelf?.rules, 'B sees its own acceptance as stale against the arrived v2')
      .toEqual({ accepted: '1', current: '2', stale: true });
  }, 90_000);

  it('an offline member reconciles: the missed statement lands through the same gate and applies', async () => {
    await goOffline(B);
    const edited = await A.agent.callSkill('pinboard', 'editGroupRules', {
      groupId: CIRCLE, rules: { name: 'v3: quiet hours after ten', purpose: 'v3: quiet hours after ten', agreements: 'be kind', version: 2 },
    });
    expect(edited.version).toBe(3);
    expect(await currentVersionOn(B), 'B is offline — still on v2').toBe(2);

    // B returns. The missed statement is re-delivered over the real wire — the shape a governance
    // catch-up batch takes — and passes the SAME ingest + apply gate as the live fan.
    await goOnline(B, { announceTo: A });
    const stmt = A.deviceLog.query({})
      .filter((e) => e?.type === 'governance' && e.circleId === CIRCLE && e.payload?.body?.kind === 'rules-update')
      .map((e) => e.payload)
      .find((s) => s.body.payload?.version === 3);
    expect(stmt, 'the v3 statement is on A\'s lane').toBeTruthy();
    await A.agent.sendPeerMessage(B.agent.circleAddressFor(CIRCLE), {
      subtype: 'circle-governance-broadcast', circleId: CIRCLE, event: stmt,
    }, SEND);

    const caughtUp = await until(async () => ((await currentVersionOn(B)) === 3 ? true : null), { timeout: 15000, step: 100 });
    expect(caughtUp, 'the reconnecting member never converged on v3').toBe(true);
    expect(await rulesTextOn(B)).toContain('v3: quiet hours after ten');
  }, 60_000);

  it('a NON-ADMIN cannot move anyone else\'s rules: member-authored updates are refused at apply', async () => {
    // The trustless half first: B signs a bare `rules-update` with its OWN per-circle key — a
    // VALID member binding (the rail admits the statement) — claiming version 9. The apply must
    // refuse on AUTHORITY: B's roster role is member, and only an admin-authored update lands.
    const bIdentity = await B.agent.circleIdentityFor(CIRCLE);
    const forged = signSpine(bIdentity, {
      kind: 'rules-update', circleId: CIRCLE, subject: 'rules-v9',
      payload: { authorRef: B.pubKey, rules: { name: 'hostile takeover', purpose: 'hostile takeover' }, version: 9 },
    });
    await B.agent.sendPeerMessage(A.agent.circleAddressFor(CIRCLE), {
      subtype: 'circle-governance-broadcast', circleId: CIRCLE, event: forged,
    }, SEND);
    await new Promise((r) => setTimeout(r, 800));   // let the ingest + apply settle
    expect(await currentVersionOn(A), 'a member-authored update must never apply').toBe(3);
    expect(await rulesTextOn(A)).not.toContain('hostile takeover');

    // And the op itself now refuses (Frits, 2026-08-23 — local ops DO gate). This used to succeed:
    // the posture was "its own device, its own harm", since a different app version could write its
    // local store anyway. Both halves of that are still true — which is why the forgery above is the
    // test that MATTERS, and why it stays first. What changed is that a member is no longer told a
    // version landed when the circle will never take it; the op reads the circle's folded roster and
    // says so at the door.
    const localEdit = await B.agent.callSkill('pinboard', 'editGroupRules', {
      groupId: CIRCLE, rules: { name: 'my house my rules', purpose: 'my house my rules', version: 3 },
    });
    expect(localEdit.error, 'a member\'s rules edit is refused at the op').toBe('admin-only');
    await new Promise((r) => setTimeout(r, 800));
    expect(await currentVersionOn(A), 'and nothing reached the admin either').toBe(3);
    expect(await rulesTextOn(A)).toContain('v3: quiet hours after ten');
  }, 60_000);

  it('the final setting is never deletable: a member offline past the lane\'s audit window still converges from the preserved head', async () => {
    // The writer's head preserves the ORIGINAL signed statement (never re-signed).
    const aCall = (app, op, args) => A.agent.callSkill(app, op, args);
    const preserved = await aCall('pinboard', 'getGroupRulesUpdateStatement', { groupId: CIRCLE });
    expect(preserved?.statement?.body?.kind, 'the admin\'s head carries the signed statement').toBe('rules-update');
    expect(preserved.statement.body.payload?.version).toBe(3);

    // C joins the circle NOW (a device with no doc — the shape of a member returning from a wipe
    // or a fresh enrollment long after the change).
    C = await bootRealAgentNode('C', { itemsLane: true });
    const tx = new InternalTransport(bus, C.pubKey);   // join C onto the SAME bus
    await C.agent.sa.addSecureTransport('relay', tx);
    C._busTransport = tx;
    wireMembershipReceiver(C);
    // neither member answers C's one ask for the governance lane at the join: the lane has aged out
    for (const n of [A, B]) onTestFinished(answersNoGovernance(n));
    onTestFinished(wasNotToldAgain(C));
    const okJoin = await joinExistingCircle(A, C, { groupId: CIRCLE, handle: 'cee' });
    expect(okJoin.joined?.ok, JSON.stringify(okJoin.joined)).toBe(true);
    await bindCircleAddresses([A, C], CIRCLE);
    await Promise.all([A, C].map((n) => bindCircleAddressKeysFor({ agent: n.agent, circleId: CIRCLE })));
    // C's join statement was fanned before C bound its per-circle address (the known
    // send-into-the-void window; production closes it on the next presence re-fan) — hand-carry
    // the membership lane through C's PRODUCTION ingest gate, as the reconnect flush would.
    for (const stmt of A.agent.membershipRail.storedStatements(CIRCLE)) {
      await C.agent.membershipRail.ingest(CIRCLE, stmt);
    }
    // Since the invite carries the circle's current rules doc (L55, 2026-08-29), a joiner is never a
    // "device with no doc" any more — C lands holding the doc the invite embedded, at that doc's own
    // version. What C still lacks is the SIGNED rules-update STATEMENT (the governance-lane fact behind
    // the head), which is exactly what the aged-out serve below must deliver. So the premise shifts
    // from "0 → 3" to "the invite's version → 3", and the convergence assertion keeps its meaning.
    const atJoin = await currentVersionOn(C);
    expect(atJoin, 'the joiner holds the doc the invite carried').toBeGreaterThan(0);
    expect(atJoin, 'but not yet the head the admin has moved to').toBeLessThan(3);

    // THE AGED-OUT WORLD: A serves catch-up from an EMPTY lane (every governance entry compacted
    // away) — the ONLY thing left is the durable head's preserved statement, via the serve hook
    // both shells wire.
    const emptyRail = makeGovernanceRail({
      eventLog: new EventLog({ initial: [] }),
      circleIdentityFor: A.agent.circleIdentityFor, myRef: A.pubKey, callSkill: aCall,
    });
    let served = null;
    const cuA = makeGovernanceCatchUp({ mayServe: () => true,
      rail: emptyRail,
      sendToPeer: (addr, payload) => { served = payload; },
      extraStatementsFor: (cid) => preservedRulesStatementsFor({ callSkill: aCall, circleId: cid }),
    });
    await cuA.onRequest('addr:C', { subtype: cuA.subtypes.request, circleId: CIRCLE });
    expect(served, 'nothing served from the aged-out lane').toBeTruthy();
    expect(served.statements.map((s) => s.body.kind)).toEqual(['rules-update']);

    // C receives the batch through the production gate: rail ingest (signature + declared kind +
    // the set-aware roster binding — the ORIGINAL admin signature verifies) + the apply.
    const cCall = (app, op, args) => C.agent.callSkill(app, op, args);
    const railC = makeGovernanceRail({
      eventLog: C.chatEventLog, circleIdentityFor: C.agent.circleIdentityFor, myRef: '', callSkill: cCall,
    });
    const cuC = makeGovernanceCatchUp({ mayServe: () => true,
      rail: railC,
      sendToPeer: () => {},
      onChange: (cid) => applyRulesUpdates({ rail: railC, callSkill: cCall, circleId: cid }).catch(() => {}),
    });
    await cuC.onBatch('addr:A', served);

    const converged = await until(async () => ((await currentVersionOn(C)) === 3 ? true : null), { timeout: 15000, step: 100 });
    expect(converged, 'the returning member never converged from the preserved head').toBe(true);
    expect(await rulesTextOn(C)).toContain('v3: quiet hours after ten');

    // …and C's own mirror preserves the statement in turn: ANY member can serve the head onward.
    const onC = await cCall('pinboard', 'getGroupRulesUpdateStatement', { groupId: CIRCLE });
    expect(onC?.statement?.body?.hash).toBe(preserved.statement.body.hash);
  }, 90_000);

  it('THE MAKING SIGNS v1 (L1313): a member holding only the invite\'s copy gets the founder\'s signed v1 by the catch-up, and the signed one wins', async () => {
    let CIRCLE2;
    await createCircle(A, { setId: (id) => { CIRCLE2 = id; }, name: 'Laat' });
    onTestFinished(answersNoGovernance(A));
    onTestFinished(wasNotToldAgain(B));
    const okJoin = await joinExistingCircle(A, B, { groupId: CIRCLE2, handle: 'bee' });
    expect(okJoin.joined?.ok, JSON.stringify(okJoin.joined)).toBe(true);
    await bindCircleAddresses([A, B], CIRCLE2);
    await Promise.all([A, B].map((n) => bindCircleAddressKeysFor({ agent: n.agent, circleId: CIRCLE2 })));
    const aCall = (app, op, args) => A.agent.callSkill(app, op, args);
    const bCall = (app, op, args) => B.agent.callSkill(app, op, args);
    // the founder's head carries its signed v1 from the making
    const onA = await aCall('pinboard', 'getGroupRulesUpdateStatement', { groupId: CIRCLE2 });
    expect(Number.parseInt(onA?.statement?.body?.payload?.version, 10), 'the making signed its v1').toBe(1);
    expect((await bCall('pinboard', 'getGroupRulesUpdateStatement', { groupId: CIRCLE2 }))?.statement ?? null, 'B starts on the invite\'s unsigned copy').toBeNull();
    // A serves the governance catch-up (its durable head), B takes the batch through the production gate + the apply
    let served = null;
    const cuA = makeGovernanceCatchUp({ mayServe: () => true,
      rail: makeGovernanceRail({ eventLog: new EventLog({ initial: [] }), circleIdentityFor: A.agent.circleIdentityFor, myRef: A.pubKey, callSkill: aCall }),
      sendToPeer: (addr, payload) => { served = payload; },
      extraStatementsFor: (cid) => preservedRulesStatementsFor({ callSkill: aCall, circleId: cid }),
    });
    await cuA.onRequest('addr:B', { subtype: cuA.subtypes.request, circleId: CIRCLE2 });
    expect(served?.statements?.map((st) => st.body.kind)).toEqual(['rules-update']);
    const railB = makeGovernanceRail({ eventLog: B.chatEventLog, circleIdentityFor: B.agent.circleIdentityFor, myRef: '', callSkill: bCall });
    const cuB = makeGovernanceCatchUp({ mayServe: () => true, rail: railB, sendToPeer: () => {}, onChange: (cid) => applyRulesUpdates({ rail: railB, callSkill: bCall, circleId: cid }).catch(() => {}) });
    await cuB.onBatch('addr:A', served);
    const signed = await until(async () => ((await bCall('pinboard', 'getGroupRulesUpdateStatement', { groupId: CIRCLE2 }))?.statement ?? null), { timeout: 15000, step: 100 });
    expect(signed?.body?.hash, 'B\'s head is now the founder\'s signed v1 (one source: the signed one wins)').toBe(onA.statement.body.hash);
    expect((await bCall('pinboard', 'listMyCircles', {}))?.names?.[CIRCLE2], 'and it names the circle').toBe('Laat');
  }, 90_000);

  it('THE REPAIR (L1313): a device of the circle with NO rules row at all gets the name and rules back from a peer\'s signed head', async () => {
    let CIRCLE3;
    await createCircle(A, { setId: (id) => { CIRCLE3 = id; }, name: 'Laat' });
    onTestFinished(answersNoGovernance(A));
    const aCall = (app, op, args) => A.agent.callSkill(app, op, args);
    // D holds the circle with NO rules row: it joins with the founder's real invite, its rules and name taken out (the
    // shape of a device that followed the circle or was rebuilt by a seed: in the circle, no rules row)
    const D = await bootRealAgentNode('D', { itemsLane: true });
    const tx = new InternalTransport(bus, D.pubKey);
    await D.agent.sa.addSecureTransport('relay', tx);
    D._busTransport = tx;
    wireMembershipReceiver(D);
    wasNotToldAgain(D);
    const built = await buildCircleInviteUri({ callSkill: aCall, circleId: CIRCLE3, adminPeerAddr: A.agent.circleSelf?.(CIRCLE3)?.webid ?? A.pubKey });
    const raw = String(built.uri).replace(/^onderling-invite:[/]*/i, '');
    const invite = JSON.parse(Buffer.from(raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    delete invite.rules; delete invite.name;
    const dCall = (app, op, args) => D.agent.callSkill(app, op, args);
    const joined = await joinCircleFromInvite({
      inviteUri: invite, callSkill: dCall, sendPeerRedeem: D.sendPeerRedeem, handle: 'dee', rulesAccepted: true,
      circleAddressFor: (cid) => D.agent.circleAddressFor?.(cid) ?? null,
      signCircleLink: (src, dst, addr) => D.agent.signCircleLink?.(src, dst, addr) ?? null,
      onJoined: D.onJoined,
    });
    expect(joined?.ok ?? !joined?.error, JSON.stringify(joined)).toBeTruthy();
    await bindCircleAddresses([A, D], CIRCLE3);
    await Promise.all([A, D].map((n) => bindCircleAddressKeysFor({ agent: n.agent, circleId: CIRCLE3 })));
    const namesOnD = async () => (await dCall('pinboard', 'listMyCircles', {}))?.names ?? {};
    expect((await namesOnD())[CIRCLE3] ?? null, 'D starts with no rules row: no name').toBeNull();
    // A serves its governance catch-up from its HEAD (the durable-head serve); D takes it through the production gate
    let served = null;
    const cuA = makeGovernanceCatchUp({ mayServe: () => true,
      rail: makeGovernanceRail({ eventLog: new EventLog({ initial: [] }), circleIdentityFor: A.agent.circleIdentityFor, myRef: A.pubKey, callSkill: aCall }),
      sendToPeer: (addr, payload) => { served = payload; },
      extraStatementsFor: (cid) => preservedRulesStatementsFor({ callSkill: aCall, circleId: cid }),
    });
    await cuA.onRequest('addr:D', { subtype: cuA.subtypes.request, circleId: CIRCLE3 });
    const railD = makeGovernanceRail({ eventLog: D.chatEventLog, circleIdentityFor: D.agent.circleIdentityFor, myRef: '', callSkill: dCall });
    const cuD = makeGovernanceCatchUp({ mayServe: () => true, rail: railD, sendToPeer: () => {}, onChange: (cid) => applyRulesUpdates({ rail: railD, callSkill: dCall, circleId: cid }).catch(() => {}) });
    await cuD.onBatch('addr:A', served ?? { subtype: cuD.subtypes.batch, circleId: CIRCLE3, statements: [] });
    const named = await until(async () => ((await namesOnD())[CIRCLE3] === 'Laat' ? true : null), { timeout: 15000, step: 100 });
    expect(named, `D never got the name back: ${JSON.stringify(await namesOnD())}; served ${JSON.stringify(served?.statements?.map((st) => st?.body?.kind) ?? null)}`).toBe(true);
    await teardown(D);
  }, 90_000);
});
