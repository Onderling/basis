/**
 * RE-TEST (2026-09-04, at Frits' request) — "a restored member cannot rejoin their own circle; they fail
 * handle-taken".
 *
 * That claim has been carried on the go-live checklist for weeks and was scoped for a fix. It reasons that
 * "the join path checks the handle before anything recognises the identity is the same person". But the
 * identity it would recognise is STABLE across devices: the chat identity is derived from the profile, not
 * the device, so a restored or enrolled device presents the same webid. (Since 2026-11-06 no name is refused at
 * all: two people may share one.)
 *
 * These drive the ADMIN's own skill, which is where the refusal would come from (a joiner running any
 * build only gets in by this returning a row), and pin the rule either way.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { founder } from './support/founding.js';
import { InternalBus, InternalTransport, DataPart, deriveCircleAddress, signCircleLinkFromSeed, AgentIdentity } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { createNeighbourhoodAgent } from '../src/index.js';
import { joiner } from './support/joiner.js';

let ADMIN = null;   // the founder's member key: a circle's id is minted from its founding (core foundingId.js)
const anna = await joiner();
const ANNA = anna.webid;     // her webid — the same on every device she owns
const other = await joiner();
const OTHER = other.webid;
let G = null;   // minted for the admin's founding
let F = null;
beforeAll(async () => { F = await founder(); ADMIN = F.webid; G = await F.mint(); });

async function callSkill(agent, skillId, args, fromWebid = ADMIN) {
  const def = agent.skills.get(skillId);
  if (!def) throw new Error(`callSkill: no such skill: ${skillId}`);
  return def.handler({ parts: args === undefined ? [] : [DataPart(args)], from: fromWebid, agent, envelope: null });
}

async function buildAdmin() {
  const id = F.identity;   // the founder's key signs its creation
  const bundle = await createNeighbourhoodAgent({
    identity: id, joinPairFor: F.joinPairFor, transport: new InternalTransport(new InternalBus(), id.pubKey),
    offeringMatch: { group: G, localActor: ADMIN, peers: [] },
    members: [{ webid: ADMIN, role: 'admin' }],
  });
  await bundle.offeringMatch.start();
  return bundle;
}

const redeemAs = (bundle, code, who, handle) =>
  callSkill(bundle.agent, 'verifyMembershipCodeForPeer',
    { rulesAccepted: '1', groupId: G, code, ...[anna, other].find((p) => p.webid === who).brings(G), peerDisplay: handle }, ADMIN);

describe('a restored member coming back to a circle they are already in', () => {
  it('is NOT refused as a stranger holding their own handle', async () => {
    const admin = await buildAdmin();
    await callSkill(admin.agent, 'createGroupV2', { groupId: G, name: G, rules: {} });
    const { code } = await callSkill(admin.agent, 'getCurrentMembershipCode', { groupId: G });
    expect(typeof code).toBe('string');

    // Her first device joins as @anna.
    const first = await redeemAs(admin, code, ANNA, 'anna');
    expect(first.error, 'the original join').toBeUndefined();

    // Her replacement device — the phrase re-derives the SAME webid — comes back with the same handle.
    const again = await redeemAs(admin, code, ANNA, 'anna');
    expect(again.error, 'a restored member must not be refused their own handle').toBeUndefined();
    expect(again.redemptionId ?? again.alreadyRedeemed, 'she is admitted, one way or the other').toBeTruthy();

    // …and she is ONE member, not two.
    const roster = await callSkill(admin.agent, 'listGroupMembers', { groupId: G });
    const annas = roster.members.filter((m) => (m.webid ?? m.id) === ANNA);
    expect(annas.length, 'one person, one row').toBe(1);
  });

  it('and a DIFFERENT person with that name gets in too (two people may share a name since 2026-11-06)', async () => {
    const admin = await buildAdmin();
    await callSkill(admin.agent, 'createGroupV2', { groupId: G, name: G, rules: {} });
    const { code } = await callSkill(admin.agent, 'getCurrentMembershipCode', { groupId: G });
    await redeemAs(admin, code, ANNA, 'anna');
    const other = await redeemAs(admin, code, OTHER, 'anna');
    expect(other.error, 'a shared name is not a refusal; the key tells the two apart').toBeUndefined();
  });
});

describe('an admin whose device was just restored lets somebody in on an invite they hold', () => {
  it('the device knows its own person only from its own announcement: it lets them in, it read no demotion', async () => {
    const before = await buildAdmin();
    await callSkill(before.agent, 'createGroupV2', { groupId: G, name: G, rules: {} });
    const { code } = await callSkill(before.agent, 'getCurrentMembershipCode', { groupId: G });
    const codes = await before.itemStore.listOpen({ type: 'membership-code' });
    expect(codes.length).toBeGreaterThan(0);

    const restored = await buildAdmin();   // the same person, none of the circle's record
    await restored.itemStore.ingestItems(codes, { actor: ADMIN, reason: 'restore' });
    const seed = new Uint8Array(32).fill(5);
    const circleAddress = deriveCircleAddress(seed, G);
    const own = await callSkill(restored.agent, 'recordCircleAddressAnnouncement', {
      groupId: G, memberWebid: ADMIN, circleAddress, circleAddressProof: signCircleLinkFromSeed(seed, G, G, circleAddress, ADMIN),
    });
    expect(own.ok).toBe(true);
    const me = (await callSkill(restored.agent, 'listGroupMembers', { groupId: G })).members.find((m) => m.webid === ADMIN);
    expect(me?.role, 'the own row is there, and says no admin: the case proves something').toBe('member');

    const res = await redeemAs(restored, code, ANNA, 'anna');
    expect(res.error).toBeUndefined();
    expect(res.redemptionId).toBeTruthy();
  });
});
