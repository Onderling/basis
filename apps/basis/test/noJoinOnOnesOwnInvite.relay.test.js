/**
 * NOBODY COMES BACK IN ON THEIR OWN DEVICE'S INVITE. An admin who left a circle and opens the invite their own device
 * made would admit themselves: the join is signed by its own subject, so it carries no join pair, and no other member
 * ever takes it. Their app said "Joined" all the same. And whoever is out, or is an
 * admin no more, admits nobody else on that invite. Over a real relay, with the app's own factory and join path.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { EventLog } from '../src/eventLog.js';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, pairCircle, bindCircleAddresses, readRoster, until, teardown } from './support/pairRealAgents.js';
import { buildCircleInviteUri, joinCircleFromInvite } from '../src/v2/circleInvite.js';
import { leaveCircleLocally, removeCircleMember } from '../src/v2/circleMembershipHygiene.js';
import { rosterBindingVerifier } from '../src/v2/membershipRail.js';

let nodes = []; let relay = null;
afterEach(async () => { await teardown(...nodes); nodes = []; await relay?.close?.(); relay = null; });

const boot = async (label) => {
  const ref = {};
  const node = await bootRealAgentNode(label, {
    agentOpts: { allowAddressFallback: false, ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: new EventLog({ initial: [], muted: [] }) },
    verifyChatBinding: rosterBindingVerifier((...a) => ref.node.agent.callSkill(...a)),
  });
  ref.node = node; nodes.push(node);
  return node;
};
const has = async (node, circleId, webid) => (await readRoster(node, circleId)).some((m) => m.webid === webid);
const inviteFrom = (node, circleId) => buildCircleInviteUri({ callSkill: (a, o, x) => node.agent.callSkill(a, o, x), circleId, adminPeerAddr: node.pubKey });
const open = (node, invite, persona = null) => joinCircleFromInvite({
  inviteUri: invite.uri, callSkill: (a, o, x) => node.agent.callSkill(a, o, x), sendPeerRedeem: node.sendPeerRedeem, onJoined: node.onJoined,
  handle: 'terug', rulesAccepted: true, persona,
  circleAddressFor: (c) => node.agent.circleAddressFor(c), signCircleLink: (s, d, a) => node.agent.signCircleLink?.(s, d, a) ?? null,
});

/** Ann's circle; Bob is an admin of it, and his own device has made an invite. */
async function twoAdmins() {
  relay = await startJourneyRelay();
  const ann = await boot('ann'); const bob = await boot('bob');
  await connectNodesOverRelay([ann, bob], { relayUrl: relay.url });
  const { groupId } = await pairCircle(ann, bob, { name: 'Start', handle: 'bob' });
  await bindCircleAddresses([ann, bob], groupId);
  expect((await ann.agent.callSkill('pinboard', 'setMemberRole', { groupId, memberWebid: bob.pubKey, role: 'admin' }))?.error ?? null).toBe(null);
  await until(async () => ((await readRoster(bob, groupId)).find((m) => m.webid === bob.pubKey)?.role === 'admin' ? true : null), { timeout: 15_000, step: 200 });
  expect((await bob.agent.callSkill('pinboard', 'rotateMyGroupCode', { groupId }))?.code).toBeTruthy();
  return { ann, bob, groupId, own: await inviteFrom(bob, groupId) };
}
const leave = async ({ ann, bob, groupId }) => {
  expect((await leaveCircleLocally({ agent: bob.agent, circleId: groupId })).ok).toBe(true);
  await until(async () => (!(await has(ann, groupId, bob.pubKey)) ? true : null), { timeout: 15_000, step: 200 });
};
const REFUSED = { reason: 'own-invite', errorKey: 'circle.invite.own_invite' };

describe('an admin who left opens the invite their own device made', () => {
  it('as the same self: refused in words, and in again on another admin\'s invite', async () => {
    const w = await twoAdmins();
    await leave(w);
    expect(await open(w.bob, w.own)).toMatchObject(REFUSED);
    expect(await has(w.bob, w.groupId, w.bob.pubKey), 'not in on their own device either').toBe(false);
    expect(await open(w.bob, await inviteFrom(w.ann, w.groupId))).toMatchObject({ ok: true });
    await until(async () => ((await has(w.ann, w.groupId, w.bob.pubKey)) ? true : null), { timeout: 15_000, step: 200 });
  }, 120_000);

  it('as a second persona: refused in words, and no row of it anywhere', async () => {
    const w = await twoAdmins();
    const before = (await readRoster(w.ann, w.groupId)).length;
    const persona = (await w.bob.agent.callSkill('agents', 'createProfile', { name: 'Werk' })).id;
    await leave(w);
    expect(await open(w.bob, w.own, persona)).toMatchObject(REFUSED);
    expect((await readRoster(w.bob, w.groupId)).map((m) => m.webid)).toEqual([w.ann.pubKey]);
    expect((await readRoster(w.ann, w.groupId)).length).toBe(before - 1);
  }, 120_000);

  it('a member who is still in and opens it is told nothing is wrong, as before', async () => {
    const w = await twoAdmins();
    expect(await open(w.bob, w.own)).toMatchObject({ ok: true });
    expect(await has(w.ann, w.groupId, w.bob.pubKey)).toBe(true);
  }, 120_000);
});

describe('somebody else opens the invite of someone who is not an admin of the circle any more', () => {
  const stranger = async () => {
    const cas = await boot('cas');
    await connectNodesOverRelay([cas], { relayUrl: relay.url });
    return cas;
  };
  const refusedEverywhere = async (w, cas) => {
    expect(await open(cas, w.own)).toMatchObject({ reason: 'invalid-or-expired-code', errorKey: 'circle.invite.expired_code' });
    for (const n of [w.ann, w.bob, cas]) expect(await has(n, w.groupId, cas.pubKey), `no row of them on ${n.label ?? 'a device'}`).toBe(false);
  };

  it('the admin left: refused as an invite that is no longer valid; the circle\'s own admin still lets them in', async () => {
    const w = await twoAdmins();
    const cas = await stranger();
    await leave(w);
    await refusedEverywhere(w, cas);
    expect(await open(cas, await inviteFrom(w.ann, w.groupId))).toMatchObject({ ok: true });
    await until(async () => ((await has(w.ann, w.groupId, cas.pubKey)) ? true : null), { timeout: 15_000, step: 200 });
  }, 120_000);

  it('the admin was removed, and their device knows it: refused the same', async () => {
    const w = await twoAdmins();
    const cas = await stranger();
    expect((await removeCircleMember({ agent: w.ann.agent, circleId: w.groupId, memberWebid: w.bob.pubKey })).ok).toBe(true);
    expect(await until(async () => (!(await has(w.bob, w.groupId, w.bob.pubKey)) ? true : null), { timeout: 20_000, step: 200 }), 'the removal reached them').toBe(true);
    await refusedEverywhere(w, cas);
  }, 120_000);

  it('the admin is a plain member again: refused the same', async () => {
    const w = await twoAdmins();
    const cas = await stranger();
    expect((await w.ann.agent.callSkill('pinboard', 'setMemberRole', { groupId: w.groupId, memberWebid: w.bob.pubKey, role: 'member' }))?.error ?? null).toBe(null);
    await until(async () => ((await readRoster(w.bob, w.groupId)).find((m) => m.webid === w.bob.pubKey)?.role === 'member' ? true : null), { timeout: 15_000, step: 200 });
    await refusedEverywhere(w, cas);
  }, 120_000);

  it.each([
    ['was removed', async (w) => { expect((await removeCircleMember({ agent: w.ann.agent, circleId: w.groupId, memberWebid: w.bob.pubKey })).ok).toBe(true); }],
    ['left', leave],
  ])('the admin %s and was let in again as a plain member: refused the same', async (_what, goes) => {
    const w = await twoAdmins();
    const cas = await stranger();
    await goes(w);
    expect(await until(async () => (!(await has(w.bob, w.groupId, w.bob.pubKey)) ? true : null), { timeout: 20_000, step: 200 }), 'their own device never took it').toBe(true);
    expect((await w.ann.agent.callSkill('pinboard', 'rotateMyGroupCode', { groupId: w.groupId }))?.code).toBeTruthy();
    expect(await open(w.bob, await inviteFrom(w.ann, w.groupId))).toMatchObject({ ok: true });
    expect(await until(async () => (await readRoster(w.bob, w.groupId)).find((m) => m.webid === w.bob.pubKey)?.role ?? null, { timeout: 20_000, step: 200 }), 'in again, as a plain member').toBe('member');
    await refusedEverywhere(w, cas);
  }, 120_000);
});
