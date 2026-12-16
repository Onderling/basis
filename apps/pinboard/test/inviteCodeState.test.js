/**
 * WHAT BECAME OF ONE INVITE: `getCurrentMembershipCode` with a `code` answers that code's state, so the device that
 * made the invite can end what it kept up for it (an invite made with no connection point keeps the admin's NKN on
 * until the invite ends; a revoke, a rotation or its last use ends it sooner). Admin-only, whatever the circle's mode:
 * a member has no business with the circle's past codes.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { founder } from './support/founding.js';
import { AgentIdentity, InternalBus, InternalTransport, DataPart } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';

import { createNeighbourhoodAgent } from '../src/index.js';
import { joiner } from './support/joiner.js';

let ADMIN = null;   // the founder's member key: a circle's id is minted from its founding (core foundingId.js)
const MEMBER = 'https://id.example/member';
let G = null;   // minted for the admin's founding
let F = null;
beforeAll(async () => { F = await founder(); ADMIN = F.webid; G = await F.mint(); });

async function callSkill(agent, skillId, args, fromWebid = ADMIN) {
  const def = agent.skills.get(skillId);
  if (!def) throw new Error(`callSkill: no such skill: ${skillId}`);
  return def.handler({ parts: args === undefined ? [] : [DataPart(args)], from: fromWebid, agent, envelope: null });
}

async function buildAdmin(extra = {}) {
  const id = F.identity;   // the founder's key signs its creation
  const bundle = await createNeighbourhoodAgent({
    identity: id, joinPairFor: F.joinPairFor, transport: new InternalTransport(new InternalBus(), id.pubKey),
    offeringMatch: { group: G, localActor: ADMIN, peers: [] },
    members: [{ webid: ADMIN, role: 'admin' }, { webid: MEMBER, role: 'member' }],
  });
  await bundle.offeringMatch.start();
  await callSkill(bundle.agent, 'createGroupV2', { groupId: G, name: G, rules: {}, ...extra });
  return bundle;
}

const stateOf = (bundle, code, from = ADMIN) => callSkill(bundle.agent, 'getCurrentMembershipCode', { groupId: G, code }, from);

describe('the state of one invite code', () => {
  it('open, then superseded by a rotation', async () => {
    const bundle = await buildAdmin();
    const first = await callSkill(bundle.agent, 'rotateMyGroupCode', { groupId: G });
    expect(await stateOf(bundle, first.code)).toMatchObject({ code: first.code, state: 'open' });
    await callSkill(bundle.agent, 'rotateMyGroupCode', { groupId: G });
    expect(await stateOf(bundle, first.code)).toMatchObject({ code: first.code, state: 'superseded' });
  });

  it('used, once its redemptions are spent', async () => {
    const bundle = await buildAdmin();
    const rot = await callSkill(bundle.agent, 'rotateMyGroupCode', { groupId: G, maxRedemptions: 1 });
    const r = await callSkill(bundle.agent, 'verifyMembershipCodeForPeer', { rulesAccepted: '1', groupId: G, code: rot.code, ...(await joiner()).brings(G) });
    expect(r?.error ?? null).toBeNull();
    expect(await stateOf(bundle, rot.code)).toMatchObject({ state: 'used' });
  });

  it('expired, past its end', async () => {
    const bundle = await buildAdmin();
    const rot = await callSkill(bundle.agent, 'rotateMyGroupCode', { groupId: G });
    const item = (await bundle.itemStore.listOpen({ type: 'membership-code' })).find((i) => i.source?.code === rot.code);
    await bundle.itemStore.update(item.id, { source: { ...item.source, expiresAt: Date.now() - 24 * 60 * 60 * 1000 } }, { actor: ADMIN });
    expect(await stateOf(bundle, rot.code)).toMatchObject({ state: 'expired' });
  });

  it('a code the circle never issued: no-code', async () => {
    const bundle = await buildAdmin();
    await callSkill(bundle.agent, 'rotateMyGroupCode', { groupId: G });
    expect(await stateOf(bundle, 'not-a-code')).toMatchObject({ error: 'no-code' });
  });

  it('admin-only, also where members may read the current code', async () => {
    const bundle = await buildAdmin({ keyRotationMode: 'peer-distributable' });
    const rot = await callSkill(bundle.agent, 'rotateMyGroupCode', { groupId: G });
    expect((await callSkill(bundle.agent, 'getCurrentMembershipCode', { groupId: G }, MEMBER))?.code, 'the member may read the current code').toBe(rot.code);
    expect(await stateOf(bundle, rot.code, MEMBER)).toMatchObject({ error: 'admin-only' });
  });
});
