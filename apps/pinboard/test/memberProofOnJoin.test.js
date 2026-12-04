/**
 * THE MEMBER'S OWN KEY OVER THEIR ADDRESS, KEPT AT THE JOIN. A joiner signs their circle address with their own key
 * (`memberProof`) in the redeem request; the admin keeps it on the row only when it verifies for that member and that
 * address. The row is what a re-tell is built from, and a member who missed the join takes the address from a re-tell
 * only with this proof (checked against the member's key, whoever carries it).
 */
import { describe, it, expect } from 'vitest';
import { AgentIdentity, InternalBus, InternalTransport, DataPart, Bootstrap, deriveCircleAddress, signCircleLinkFromSeed, signMemberProof } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { createNeighbourhoodAgent } from '../src/index.js';

const ADMIN = 'https://id.example/admin';
const GROUP = 'household:00aa11bb22cc33dd';
const RULES = { purpose: 'circle', admins: [ADMIN], houseRules: ['wees aardig'] };

async function callSkill(agent, skillId, args, from = ADMIN) {
  const def = agent.skills.get(skillId);
  if (!def) throw new Error(`no such skill: ${skillId}`);
  return def.handler({ parts: args === undefined ? [] : [DataPart(args)], from, agent, envelope: null });
}
async function joiner(name) {
  const key = await AgentIdentity.generate(new VaultMemory());
  const seed = Bootstrap.fromMnemonic(Bootstrap.create().mnemonic).deriveAgentSeed(name);
  const address = deriveCircleAddress(seed, GROUP);
  return { key, webid: key.pubKey, address, proof: signCircleLinkFromSeed(seed, GROUP, GROUP, address, key.pubKey) };
}

describe('the member proof is kept at the join, only when it is theirs', () => {
  it('a joiner\'s own signature rides onto the row; one by another key is dropped, the address still kept', async () => {
    const id = await AgentIdentity.generate(new VaultMemory());
    const b = await createNeighbourhoodAgent({
      identity: id, transport: new InternalTransport(new InternalBus(), id.pubKey),
      offeringMatch: { group: GROUP, localActor: ADMIN, peers: [] }, members: [{ webid: ADMIN, role: 'admin' }],
    });
    await b.offeringMatch.start();
    const { code } = await callSkill(b.agent, 'createGroupV2', { groupId: GROUP, name: 'Thuis', rules: RULES });

    const bram = await joiner('bram');
    const eve = await joiner('eve');
    const other = await AgentIdentity.generate(new VaultMemory());
    const redeem = (j, memberProof) => callSkill(b.agent, 'verifyMembershipCodeForPeer', {
      groupId: GROUP, code, requesterWebid: j.webid, rulesAccepted: '1', circleAddress: j.address, circleAddressProof: j.proof, memberProof,
    });
    const rb = await redeem(bram, signMemberProof(bram.key, GROUP, bram.address, bram.webid));
    expect(rb.redemptionId, JSON.stringify(rb)).toBeTruthy();
    expect((await redeem(eve, signMemberProof(other, GROUP, eve.address, eve.webid))).redemptionId).toBeTruthy();

    const rows = (await callSkill(b.agent, 'listGroupMembers', { groupId: GROUP }))?.members ?? [];
    const row = (w) => rows.find((m) => m.webid === w) ?? {};
    expect(row(bram.webid).circleAddress).toBe(bram.address);
    expect(row(bram.webid).memberProof, 'the joiner\'s own signature is on their row').toBe(signMemberProof(bram.key, GROUP, bram.address, bram.webid));
    expect(row(eve.webid).circleAddress, 'the address itself stands on its own proof').toBe(eve.address);
    expect(row(eve.webid).memberProof, 'a signature by another key is not kept').toBeUndefined();
  }, 30_000);
});
