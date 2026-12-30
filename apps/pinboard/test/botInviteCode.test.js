/**
 * An invite FOR A BOT: the admin's single-use code marked `forFunction` (the admin's signed join then says the bot is
 * one). Like a bound code it is never "the circle's current code" a member passes on, minting it closes no other
 * code, and a rotation of the shared code leaves it open.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { founder } from './support/founding.js';
import { AgentIdentity, InternalBus, InternalTransport, DataPart } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { createNeighbourhoodAgent } from '../src/index.js';
import { joiner } from './support/joiner.js';

let ADMIN = null;   // the founder's member key: a circle's id is minted from its founding (core foundingId.js)
const botNode = await joiner();
const BOT = botNode.webid;
let GROUP = null;   // minted for the admin's founding
let F = null;
beforeAll(async () => { F = await founder(); ADMIN = F.webid; GROUP = await F.mint(); });
const RULES = { purpose: 'circle', admins: [ADMIN], houseRules: ['wees aardig'], keyRotationMode: 'peer-distributable' };

async function callSkill(agent, skillId, args, from = ADMIN) {
  return agent.skills.get(skillId).handler({ parts: args === undefined ? [] : [DataPart(args)], from, agent, envelope: null });
}
async function bundle() {
  const id = F.identity;   // the founder's key signs its creation
  const b = await createNeighbourhoodAgent({
    identity: id, joinPairFor: F.joinPairFor, transport: new InternalTransport(new InternalBus(), id.pubKey),
    offeringMatch: { group: GROUP, localActor: ADMIN, peers: [] }, members: [{ webid: ADMIN, role: 'admin' }],
  });
  await b.offeringMatch.start();
  return b;
}

describe('a bot invite code', () => {
  it('single use, never the current code; it closes no code and no rotation closes it', async () => {
    const b = await bundle();
    const shared = (await callSkill(b.agent, 'createGroupV2', { groupId: GROUP, name: 'Thuis', rules: RULES })).code;
    const bot = await callSkill(b.agent, 'rotateMyGroupCode', { groupId: GROUP, forFunction: true, maxRedemptions: 5 });
    expect(bot.code, JSON.stringify(bot)).toBeTruthy();
    expect(bot.maxRedemptions).toBe(1);
    expect((await callSkill(b.agent, 'getCurrentMembershipCode', { groupId: GROUP })).code).toBe(shared);
    await callSkill(b.agent, 'rotateMyGroupCode', { groupId: GROUP });
    const ok = await callSkill(b.agent, 'verifyMembershipCodeForPeer', { groupId: GROUP, code: bot.code, ...botNode.brings(GROUP), rulesAccepted: '1', profileKind: 'function' });
    expect(ok.redemptionId, JSON.stringify(ok)).toBeTruthy();
  });
});

describe('a bot\'s name is its own at the door', () => {
  it('after the bot joined as "Huisbot", a person joining as "huisbot" is refused; as "Jan" they get in', async () => {
    const b = await bundle();
    const shared = (await callSkill(b.agent, 'createGroupV2', { groupId: GROUP, name: 'Thuis', rules: RULES })).code;
    const bot = await callSkill(b.agent, 'rotateMyGroupCode', { groupId: GROUP, forFunction: true });
    const admitted = await callSkill(b.agent, 'verifyMembershipCodeForPeer', { groupId: GROUP, code: bot.code, ...botNode.brings(GROUP), rulesAccepted: '1', profileKind: 'function', peerDisplay: 'Huisbot' });
    expect(admitted.redemptionId, JSON.stringify(admitted)).toBeTruthy();
    const taken = await callSkill(b.agent, 'verifyMembershipCodeForPeer', { groupId: GROUP, code: shared, ...(await joiner()).brings(GROUP), rulesAccepted: '1', peerDisplay: 'huisbot' });
    expect(taken.error, JSON.stringify(taken)).toBe('handle-taken');
    const jan = await callSkill(b.agent, 'verifyMembershipCodeForPeer', { groupId: GROUP, code: shared, ...(await joiner()).brings(GROUP), rulesAccepted: '1', peerDisplay: 'Jan' });
    expect(jan.redemptionId, JSON.stringify(jan)).toBeTruthy();
  });
});
