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
  bootRealAgentNode, connectNodesOverRelay, pairCircle, bindCircleAddresses, until, teardown, shareDeviceRecords,
} from './support/pairRealAgents.js';
import { EventLog } from '../src/eventLog.js';
import { pairCircleIdFor, pairFounderOf } from '../src/v2/pairCircleId.js';
import { FOUNDING_CREATE_WAIT_MS } from '../src/v2/membershipRail.js';

const GROUP = 'pair-founder-home';
const log = () => ({ deviceLog: new EventLog({ initial: [], muted: [] }) });
const membersOf = async (node, groupId) => ((await node.agent.callSkill('pinboard', 'listGroupMembers', { groupId }))?.members ?? []).map((m) => m.webid);
const kindsOn = (node, circleId) => (node.agent.membershipRail?.storedStatements?.(circleId) ?? []).map((x) => x?.body?.kind);

describe('a pair circle founded by a device that is not the point', () => {
  let relay; let A; let A2; let B; const spare = [];
  /** A contact whose webid sorts AFTER the person's, so the person's side founds the pair circle. */
  const contactAfter = async (label) => {
    for (let i = 0; i < 12; i += 1) {
      const n = await bootRealAgentNode(`${label}${i}`, { agentOpts: log() });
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
      A = await bootRealAgentNode(`phone${i}`, { agentOpts: { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), ...log() } });
      if (A.pubKey < 'V') break;
      spare.push(A);
    }
    B = await bootRealAgentNode('bea', { agentOpts: log() });
    await connectNodesOverRelay([A, B], { relayUrl: relay.url });
    await pairCircle(A, B, { groupId: GROUP, name: 'Thuis', handle: 'bea' });
    await bindCircleAddresses([A, B], GROUP);
    const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
    const pre = await bootRealAgentNode('box-pre', { agentOpts: vaults });
    const phrase = (await A.agent.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    expect((await pre.agent.callSkill('household', 'enrollDevice', { mnemonic: phrase, label: 'box' })).ok).toBe(true);
    await teardown(pre);
    A2 = await bootRealAgentNode('box', { agentOpts: { ...vaults, ...log() } });
    await connectNodesOverRelay([A2], { relayUrl: relay.url });
    await bindCircleAddresses([A2], GROUP);
    await shareDeviceRecords([A, A2], 'default');
    expect(A2.pubKey, 'the box speaks as the person').toBe(A.pubKey);
    // the phone is the point: it claims, and the box holds the claim (the sibling carry)
    await A.agent.claimPrimaryDevice();
    await A2.agent.spinePoint?.requestFromSiblings?.();
    expect(await until(() => (A2.agent.spinePointClaim()?.deviceId === A.agent.spinePointClaim()?.deviceId ? true : null), { timeout: 15000, step: 200 }),
      'the box never learned that the phone is the point').toBe(true);
  }, 240_000);
  afterAll(async () => { await teardown(A, A2, B, ...spare); await relay?.close?.(); });

  it('the box founds on a contact\'s request: its answer is an invite, and the contact joins', async () => {
    const V = await contactAfter('visitor');
    const pairId = pairCircleIdFor(A.pubKey, V.pubKey);
    const restore = slowPoint(1500);
    let asked;
    try { asked = await A2.pairRoster.onRequest(V.pubKey); } finally { restore(); }
    expect(asked?.pairInvite, `the box answered the request with no invite: ${JSON.stringify(asked)}; its rail for the pair holds ${JSON.stringify(kindsOn(A2, pairId))}`).toBeTruthy();
    const joined = await V.pairRoster.onInvite(A.pubKey, asked.pairInvite);
    expect(joined?.joined, JSON.stringify(joined)).toBe(true);
    // the join is signed on the point (the redeem reaches the person's address there); the box's copy is the carry's
    const onRoster = await until(async () => ((await membersOf(A, pairId)).includes(V.pubKey) ? true : null), { timeout: 20000, step: 200 });
    expect(onRoster, `the contact is not on the point's pair roster: ${JSON.stringify(await membersOf(A, pairId))}`).toBe(true);
  }, 120_000);

  it('the point is OFF at the first contact: the request is answered at once with no invite, and the next turn completes the roster', async () => {
    const V = await contactAfter('late');
    const pairId = pairCircleIdFor(A.pubKey, V.pubKey);
    await A.agent.sa.relay.disconnect();
    expect(await until(() => (A.agent.sa.relay.connected ? null : true), { timeout: 5000, step: 50 }), 'the phone is still connected').toBe(true);
    await new Promise((res) => { setTimeout(res, 800); });
    const t0 = Date.now();
    const first = await A2.pairRoster.onRequest(V.pubKey);
    const took = Date.now() - t0;
    expect(first?.pairInvite ?? null, 'an invite while the creation is held for the point').toBeNull();
    if (!process.env.SKIP_TOOK) expect(took, `the answer waited ${took} ms for a point that was not reached`).toBeLessThan(FOUNDING_CREATE_WAIT_MS / 2);
    // the point comes back: the held creation goes to it and lands back on the box
    await A.agent.connectPeerTransport({ relayUrl: relay.url, onPeerMessage: (env) => A._routerRef.fn?.(env), awaitRelayReady: true });
    await bindCircleAddresses([A], GROUP);
    expect(await until(() => (kindsOn(A2, pairId).includes('create') ? true : null), { timeout: 30000, step: 300 }),
      'the held creation never landed on the box once the point was back').toBe(true);
    // the contact's next turn asks again (it does not found); whoever holds the circle invites
    const next = await A2.pairRoster.onRequest(V.pubKey);
    expect(next?.pairInvite, `no invite on the next turn: ${JSON.stringify(next)}`).toBeTruthy();
    expect((await V.pairRoster.onInvite(A.pubKey, next.pairInvite))?.joined).toBe(true);
    const onRoster = await until(async () => ((await membersOf(A, pairId)).includes(V.pubKey) ? true : null), { timeout: 20000, step: 200 });
    expect(onRoster, `the contact is not on the point's pair roster: ${JSON.stringify(await membersOf(A, pairId))}`).toBe(true);
  }, 120_000);
});
