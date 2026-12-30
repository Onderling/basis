/**
 * A circle made in this session admits its first member when the founder runs on the phone's own store: the
 * own-devices store the phone hands in (AsyncStorage, sealed), where the circle's invite code is written at the
 * create and read back when a joiner redeems it. Seen on two phones: the founder answered the redeem with "no code
 * for this circle on this device", though it had minted it, and the joiner went back to Join without a word.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, bindCircleAddresses, teardown } from './support/pairRealAgents.js';
import { buildCircleInviteUri, joinCircleFromInvite } from '../src/v2/circleInvite.js';
import { lazyOwnStore } from '../src/v2/ownDevicesStore.js';

/** AsyncStorage as the phone has it: a key-value store, kept in memory here. */
const memoryAsyncStorage = () => {
  const m = new Map();
  return {
    getItem: async (k) => (m.has(k) ? m.get(k) : null), setItem: async (k, v) => { m.set(k, String(v)); },
    removeItem: async (k) => { m.delete(k); }, getAllKeys: async () => [...m.keys()],
    multiGet: async (ks) => ks.map((k) => [k, m.has(k) ? m.get(k) : null]),
    multiSet: async (kv) => { for (const [k, v] of kv) m.set(k, String(v)); }, multiRemove: async (ks) => { for (const k of ks) m.delete(k); },
  };
};

describe.each(['team', 'household'])('a %s circle made in this session admits its first member (the phone\'s own store)', (kind) => {
  let relay; let founder; let joiner;
  beforeAll(async () => {
    relay = await startJourneyRelay();
    founder = await bootRealAgentNode('sam', { agentOpts: { ownStore: lazyOwnStore({ dbName: 'own-devices', asyncStorage: memoryAsyncStorage() }) } });
    joiner = await bootRealAgentNode('fair');
    await connectNodesOverRelay([founder, joiner], { relayUrl: relay.url });
  }, 120_000);
  afterAll(async () => { await teardown(founder, joiner); await relay?.close?.(); });

  it('the founder holds its own invite code and answers the redeem', async () => {
    const { groupId } = await createCircle(founder, { name: `Team ${kind}`, handle: 'sam', kind });
    await bindCircleAddresses([founder], groupId);
    const invite = await buildCircleInviteUri({ callSkill: (a, o, x) => founder.agent.callSkill(a, o, x), circleId: groupId, adminPeerAddr: founder.pubKey });
    expect(invite?.uri, `no invite: ${JSON.stringify(invite)}`).toBeTruthy();
    const r = await joinCircleFromInvite({ inviteUri: invite.uri, sendPeerRedeem: joiner.sendPeerRedeem, handle: 'fair', rulesAccepted: true,
      callSkill: (a, o, x) => joiner.agent.callSkill(a, o, x),
      circleAddressFor: (cid) => joiner.agent.circleAddressFor(cid), signCircleLink: (s, d, a) => joiner.agent.signCircleLink?.(s, d, a) ?? null,
    });
    expect(r?.error ?? null, `the redeem: ${JSON.stringify(r)}`).toBe(null);
  }, 90_000);
});

describe('a circle a persona made in this session admits its first member (the phone\'s own store)', () => {
  let relay; let founder; let joiner;
  beforeAll(async () => {
    relay = await startJourneyRelay();
    founder = await bootRealAgentNode('sam', { agentOpts: { ownStore: lazyOwnStore({ dbName: 'own-devices', asyncStorage: memoryAsyncStorage() }) } });
    joiner = await bootRealAgentNode('fair');
    await connectNodesOverRelay([founder, joiner], { relayUrl: relay.url });
  }, 120_000);
  afterAll(async () => { await teardown(founder, joiner); await relay?.close?.(); });

  it('the persona\'s circle: its invite, minted as the launcher mints it, is answered', async () => {
    const persona = (await founder.agent.callSkill('agents', 'createProfile', { name: 'Werk' })).id;
    const { groupId } = await createCircle(founder, { personaId: persona, relayUrl: relay.url, name: 'Team Werk', handle: 'sam', kind: 'team' });
    await bindCircleAddresses([founder], groupId);
    // the launcher: the shell's callSkill (no persona named), the circle's own self as the admin to redeem with
    const invite = await buildCircleInviteUri({ callSkill: (a, o, x) => founder.agent.callSkill(a, o, x), circleId: groupId,
      adminPeerAddr: founder.agent.circleSelf?.(groupId)?.webid ?? founder.pubKey });
    expect(invite?.uri, `no invite: ${JSON.stringify(invite)}`).toBeTruthy();
    const r = await joinCircleFromInvite({ inviteUri: invite.uri, sendPeerRedeem: joiner.sendPeerRedeem, handle: 'fair', rulesAccepted: true,
      callSkill: (a, o, x) => joiner.agent.callSkill(a, o, x),
      circleAddressFor: (cid) => joiner.agent.circleAddressFor(cid), signCircleLink: (s, d, a) => joiner.agent.signCircleLink?.(s, d, a) ?? null,
    });
    expect(r?.error ?? null, `the redeem: ${JSON.stringify(r)}`).toBe(null);
  }, 120_000);
  // THE PHONE'S CREATE: its wizard names no relay (createGroupState sends `relayUrl` only when the state holds one, and
  // the phone never sets it), so the persona's socket on the circle's relay is not opened by the create itself.
  it('the persona\'s circle made as the phone makes it (no relay named at the create): its first member is answered', async () => {
    const persona = (await founder.agent.callSkill('agents', 'createProfile', { name: 'Thuis' })).id;
    const { groupId } = await createCircle(founder, { personaId: persona, name: 'Team Thuis', handle: 'sam', kind: 'team' });
    await bindCircleAddresses([founder], groupId);
    const invite = await buildCircleInviteUri({ callSkill: (a, o, x) => founder.agent.callSkill(a, o, x), circleId: groupId,
      adminPeerAddr: founder.agent.circleSelf?.(groupId)?.webid ?? founder.pubKey });
    expect(invite?.uri, `no invite: ${JSON.stringify(invite)}`).toBeTruthy();
    const r = await joinCircleFromInvite({ inviteUri: invite.uri, sendPeerRedeem: joiner.sendPeerRedeem, handle: 'fair2', rulesAccepted: true,
      callSkill: (a, o, x) => joiner.agent.callSkill(a, o, x),
      circleAddressFor: (cid) => joiner.agent.circleAddressFor(cid), signCircleLink: (s, d, a) => joiner.agent.signCircleLink?.(s, d, a) ?? null,
    });
    expect(r?.error ?? null, `the redeem: ${JSON.stringify(r)}`).toBe(null);
  }, 120_000);
});

// THE PHONE'S CASE (L1663): a persona's circle made while the founder's relay was dialled and not yet answering. The create
// names no relay (the phone's wizard never does), so no socket of the persona's is opened then, and the circle has no
// connection point of its own yet (it rides the relay the device is on). When the connect completes, the persona's
// sockets are reopened from the circles' recorded points — this circle has none, so the persona stayed off the relay,
// and the address its invite names (the circle's self) answered nobody: the joiner waited 30 s and went back to Join.
describe('a persona\'s circle made before the founder\'s relay answered admits its first member', () => {
  let relay; let founder; let joiner;
  beforeAll(async () => {
    relay = await startJourneyRelay();
    founder = await bootRealAgentNode('sam', { agentOpts: { ownStore: lazyOwnStore({ dbName: 'own-devices', asyncStorage: memoryAsyncStorage() }) } });
    joiner = await bootRealAgentNode('fair');
  }, 120_000);
  afterAll(async () => { await teardown(founder, joiner); await relay?.close?.(); });

  it('the relay connects after the create: the persona is on it, and the first redeem is answered', async () => {
    const persona = (await founder.agent.callSkill('agents', 'createProfile', { name: 'Werk' })).id;
    const { groupId } = await createCircle(founder, { personaId: persona, name: 'Team Werk', handle: 'sam', kind: 'team' });
    const invite = await buildCircleInviteUri({ callSkill: (a, o, x) => founder.agent.callSkill(a, o, x), circleId: groupId,
      adminPeerAddr: founder.agent.circleSelf?.(groupId)?.webid ?? founder.pubKey });
    expect(invite?.uri, `no invite: ${JSON.stringify(invite)}`).toBeTruthy();
    await connectNodesOverRelay([founder, joiner], { relayUrl: relay.url });
    await bindCircleAddresses([founder], groupId);
    expect((founder.agent.relaysFor?.(groupId) ?? []).map((r) => r.url), 'the persona has no socket on the relay its circle rides').toContain(relay.url);
    const r = await joinCircleFromInvite({ inviteUri: invite.uri, sendPeerRedeem: joiner.sendPeerRedeem, handle: 'fair', rulesAccepted: true,
      callSkill: (a, o, x) => joiner.agent.callSkill(a, o, x),
      circleAddressFor: (cid) => joiner.agent.circleAddressFor(cid), signCircleLink: (s, d, a) => joiner.agent.signCircleLink?.(s, d, a) ?? null,
    });
    expect(r?.error ?? null, `the redeem: ${JSON.stringify(r)}`).toBe(null);
  }, 120_000);
});
