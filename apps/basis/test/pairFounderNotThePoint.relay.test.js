/**
 * A PAIR CIRCLE FOUNDED BY A DEVICE THAT IS NOT THE POINT. The pair roster's founder is the webid that sorts first, so
 * for a person with two devices it is a coin flip whether the device that receives a contact's first word founds. When
 * that device is not the point (the primary-device claim), it does not sign the circle's creation itself: it hands the
 * act to the point, and the creation lands on it a moment later. Its invite was asked for BEFORE that landing, refused
 * as admin-only, and nothing asked again — so the contact, who only sent a request, never joined (the feedback path's
 * red: a maker's box founding the pair with a tester while the maker's tab held the point).
 *
 * The contract: the founding side's answer to a request is an invite the contact can redeem, whichever of the person's
 * devices founded; and when the point cannot be reached at all, the request is answered at once (no invite yet) and
 * the roster completes on the next turn.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { startJourneyRelay } from './support/testRelay.js';
import {
  bootRealAgentNode, connectNodesOverRelay, pairCircle, bindCircleAddresses, until, teardown, shareDeviceRecords, addCardOf,
} from './support/pairRealAgents.js';
import { EventLog } from '../src/eventLog.js';
import { pairFounderOf, isPairCircleId } from '../src/v2/pairCircleId.js';
import { decodeInvite } from '../src/core/wizards/joinGroupState.js';
import { FOUNDING_CREATE_WAIT_MS, MEMBERSHIP_BROADCAST } from '../src/v2/membershipRail.js';

let GROUP;
const log = () => ({ deviceLog: new EventLog({ initial: [], muted: [] }) });
const membersOf = async (node, groupId) => ((await node.agent.callSkill('pinboard', 'listGroupMembers', { groupId }))?.members ?? []).map((m) => m.webid);
const textsIn = async (node, contactId) => ((await node.contactThreadChannel.rehydrate(contactId)) ?? []).map((t) => t.text);
/** The pair circle an invite names (its id is the founder's mint: nobody sums it beforehand). */
const circleOfInvite = (uri) => { const st = {}; decodeInvite(uri, st); return st.invite?.groupId ?? null; };
/** The pair circles a node holds. */
const pairsOn = async (node) => ((await node.agent.callSkill('pinboard', 'listMyCircles', {}))?.circles ?? []).map((c) => (typeof c === 'string' ? c : c?.groupId)).filter(isPairCircleId);
const kindsOn = (node, circleId) => (node.agent.membershipRail?.storedStatements?.(circleId) ?? []).map((x) => x?.body?.kind);

describe('a pair circle founded by a device that is not the point', () => {
  let relay; let A; let A2; let B; const spare = [];
  /** A contact whose webid sorts AFTER the person's, so the person's side founds the pair circle. */
  const contactAfter = async (label, opts = {}) => {
    for (let i = 0; i < 12; i += 1) {
      const n = await bootRealAgentNode(`${label}${i}`, { ...opts, agentOpts: log() });
      if (pairFounderOf(A.pubKey, n.pubKey) === A.pubKey) { await connectNodesOverRelay([n], { relayUrl: relay.url }); return n; }
      spare.push(n);
    }
    throw new Error('no contact key sorted after the person in twelve tries');
  };
  /** The point answers a hand-over a moment later, as over a real network (in-process it is near-instant). */
  const slowPoint = (ms) => {
    const router = A._routerRef.fn;
    A._routerRef.fn = (env) => (env?.payload?.subtype === A.agent.spineActSubtype
      ? new Promise((res) => { setTimeout(() => res(router?.(env)), ms); })
      : router?.(env));
    return () => { A._routerRef.fn = router; };
  };

  beforeAll(async () => {
    relay = await startJourneyRelay();
    // a person key that sorts early enough for a contact key to sort after it in a few tries
    for (let i = 0; i < 12; i += 1) {
      A = await bootRealAgentNode(`phone${i}`, { contactChannel: true, agentOpts: { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), ...log() } });
      if (A.pubKey < 'V') break;
      spare.push(A);
    }
    B = await bootRealAgentNode('bea', { agentOpts: log() });
    await connectNodesOverRelay([A, B], { relayUrl: relay.url });
    await pairCircle(A, B, { setId: (id) => { GROUP = id; }, name: 'Thuis', handle: 'bea' });
    await bindCircleAddresses([A, B], GROUP);
    const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
    const pre = await bootRealAgentNode('box-pre', { agentOpts: vaults });
    const phrase = (await A.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    expect((await pre.agent.callSkill('household', 'enrollDevice', { mnemonic: phrase, label: 'box' })).ok).toBe(true);
    await teardown(pre);
    A2 = await bootRealAgentNode('box', { contactChannel: true, agentOpts: { ...vaults, ...log() } });
    await connectNodesOverRelay([A2], { relayUrl: relay.url });
    await bindCircleAddresses([A2], GROUP);
    await shareDeviceRecords([A, A2], 'default');
    expect(A2.pubKey, 'the box speaks as the person').toBe(A.pubKey);
    // the phone is the point: it claims, and the box holds the claim (the sibling carry)
    await A.agent.claimPrimaryDevice();
    await A2.agent.spinePoint?.requestFromSiblings?.();
    expect(await until(() => (A2.agent.spinePointClaim()?.deviceId === A.agent.spinePointClaim()?.deviceId ? true : null), { timeout: 15000, step: 200 }),
      'the box never learned that the phone is the point').toBe(true);
    // the person takes anyone's first word (the feedback persona's policy), on both devices
    expect(await A.agent.setFirstMessages('open')).toBe('open');
    expect(await A2.agent.setFirstMessages('open')).toBe('open');
  }, 240_000);
  afterAll(async () => { await teardown(A, A2, B, ...spare); await relay?.close?.(); });

  it('the box founds on a contact\'s request: its answer is an invite, and the contact joins', async () => {
    const V = await contactAfter('visitor');
    const restore = slowPoint(1500);
    let asked;
    try { asked = await A2.pairRoster.onRequest(V.pubKey); } finally { restore(); }
    expect(asked?.pairInvite, `the box answered the request with no invite: ${JSON.stringify(asked)}`).toBeTruthy();
    const pairId = circleOfInvite(asked.pairInvite);
    const joined = await V.pairRoster.onInvite(A.pubKey, asked.pairInvite);
    expect(joined?.joined, JSON.stringify(joined)).toBe(true);
    // the join is signed on the point (the redeem reaches the person's address there); the box's copy is the carry's
    const onRoster = await until(async () => ((await membersOf(A, pairId)).includes(V.pubKey) ? true : null), { timeout: 20000, step: 200 });
    expect(onRoster, `the contact is not on the point's pair roster: ${JSON.stringify(await membersOf(A, pairId))}`).toBe(true);
    // …and the box, the person's other device, has the contact within seconds (the point signed the join)
    const t1 = Date.now();
    const onBox = await until(async () => ((await membersOf(A2, pairId)).includes(V.pubKey) ? true : null), { timeout: 20000, step: 200 });
    expect(onBox, `the contact is not on the box's pair roster after ${Date.now() - t1} ms: ${JSON.stringify(await membersOf(A2, pairId))}; the box's rail ${JSON.stringify(kindsOn(A2, pairId))}`).toBe(true);
  }, 120_000);


  it('the point is OFF at the first contact: the turn shows at once, the request gives up at the bound with no invite, and the next turn completes the roster', async () => {
    const V = await contactAfter('late', { contactChannel: true });
    await addCardOf(V, A2);
    const pairsBefore = new Set(await pairsOn(A2));   // the box's new pair circle is the one this contact's request founds
    // what the request path answered, and when (the channel runs it beside the turn, never before it)
    const answers = [];
    const onRequest = A2.pairRoster.onRequest.bind(A2.pairRoster);
    A2.pairRoster.onRequest = async (...a) => { const t = Date.now(); const r = await onRequest(...a); answers.push({ invite: !!r?.pairInvite, ms: Date.now() - t }); return r; };
    await A.agent.sa.relay.disconnect();
    expect(await until(() => (A.agent.sa.relay.connected ? null : true), { timeout: 5000, step: 50 }), 'the phone is still connected').toBe(true);
    await new Promise((res) => { setTimeout(res, 800); });
    const t0 = Date.now();
    await V.contactThreadChannel.sendTurn({ peerAddr: A.pubKey, threadId: A.pubKey, text: 'hoi, eerste bericht', messageId: 'late-1' }).sent;
    // (i) the contact's turn is stored and shown on the box WITHOUT waiting for the bound
    const shown = await until(async () => ((await textsIn(A2, V.pubKey)).includes('hoi, eerste bericht') ? true : null), { timeout: FOUNDING_CREATE_WAIT_MS / 2, step: 100 });
    expect(shown, 'the turn is not in the box\'s thread before the bound').toBe(true);
    expect(Date.now() - t0, 'the turn waited for the bound').toBeLessThan(FOUNDING_CREATE_WAIT_MS / 2);
    // (ii) the request path gives up at the bound, with no invite
    expect(await until(() => (answers.length ? true : null), { timeout: FOUNDING_CREATE_WAIT_MS + 10000, step: 200 }), 'the request was never answered').toBe(true);
    expect(answers[0].invite, 'an invite while the creation is held for the point').toBe(false);
    expect(answers[0].ms, `the request path gave up after ${answers[0].ms} ms`).toBeGreaterThanOrEqual(FOUNDING_CREATE_WAIT_MS - 500);
    expect(answers[0].ms).toBeLessThan(FOUNDING_CREATE_WAIT_MS + 5000);
    // the point comes back: the held creation goes to it and lands back on the box
    await A.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => A._routerRef.fn?.(env), awaitRelayReady: true });
    await bindCircleAddresses([A], GROUP);
    const pairId = await until(async () => (await pairsOn(A2)).find((c) => !pairsBefore.has(c)) ?? null, { timeout: 30000, step: 300 });
    expect(pairId, 'the box founded no pair circle for the contact').toBeTruthy();
    expect(await until(() => (kindsOn(A2, pairId).includes('create') ? true : null), { timeout: 30000, step: 300 }),
      'the held creation never landed on the box once the point was back').toBe(true);
    // (iii) the contact's next turn asks again (it does not found); whichever of the person's devices takes it holds the
    // circle now and invites (the phone, back on the relay, may take it), and the contact joins
    await V.contactThreadChannel.sendTurn({ peerAddr: A.pubKey, threadId: A.pubKey, text: 'ben je er nu?', messageId: 'late-2' }).sent;
    const joined = await until(async () => ((await membersOf(V, pairId)).includes(V.pubKey) ? true : null), { timeout: 30000, step: 300 });
    expect(joined, `the contact never joined on the next turn: answers ${JSON.stringify(answers)}`).toBe(true);
  }, 180_000);

  it('a statement signed on the point reaches the person\'s other device within seconds while the member fan cannot be delivered', async () => {
    const V = await contactAfter('slow');
    const asked = await A2.pairRoster.onRequest(V.pubKey);
    expect(asked?.pairInvite, JSON.stringify(asked)).toBeTruthy();
    const pairId = circleOfInvite(asked.pairInvite);
    // the member fan cannot be delivered: every membership statement of this circle the phone sends to anyone but its
    // own other device is held back half a minute (a brand-new member whose address is not reachable yet)
    const boxAddr = A2.agent.ownDeviceAddress?.('default');
    const peer = A.agent.sa.peer;
    const send = peer.sendTo.bind(peer);
    peer.sendTo = async (to, env, o) => {
      const p = env?.payload ?? env;
      if (to !== boxAddr && p?.subtype === MEMBERSHIP_BROADCAST && p?.circleId === pairId) await new Promise((res) => { setTimeout(res, 30000); });
      return send(to, env, o);
    };
    try {
      expect((await V.pairRoster.onInvite(A.pubKey, asked.pairInvite))?.joined).toBe(true);
      expect(await until(async () => ((await membersOf(A, pairId)).includes(V.pubKey) ? true : null), { timeout: 20000, step: 200 }),
        'the point never signed the join').toBe(true);
      const t1 = Date.now();
      const onBox = await until(async () => ((await membersOf(A2, pairId)).includes(V.pubKey) ? true : null), { timeout: 10000, step: 200 });
      expect(onBox, `the box has not got the join ${Date.now() - t1} ms after the point signed it (the carry waited for the member fan): ${JSON.stringify(await membersOf(A2, pairId))}`).toBe(true);
    } finally { peer.sendTo = send; }
  }, 120_000);
});
