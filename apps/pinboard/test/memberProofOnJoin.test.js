/**
 * THE MEMBER'S WORD FOR THEIR ADDRESS, KEPT AT THE JOIN. A joiner vouches for their circle address with their FIRST
 * person key, the one their join pair brings (`memberProof`), in the redeem request; the admin keeps it on the row only
 * when it verifies against that key, for that member and that address. The row is what a re-tell is built from, and a
 * member who missed the join takes the address from a re-tell only with this proof (checked against the person key on
 * the row, whoever carries it). The static member key, which every device of the person holds, vouches for nothing.
 */
import { describe, it, expect } from 'vitest';
import crypto from 'node:crypto';
import {
  AgentIdentity, InternalBus, InternalTransport, DataPart, Bootstrap, deriveCircleAddress, signCircleLinkFromSeed, signMemberProof,
  memberProofMessage, personKeyPubKeyB64, signJoinPair,
} from '@onderling/core';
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
const personKey = (version = 1) => ({ version, seed: new Uint8Array(crypto.randomBytes(32)) });
async function joiner(name) {
  const key = await AgentIdentity.generate(new VaultMemory());
  const seed = Bootstrap.fromMnemonic(Bootstrap.create().mnemonic).deriveAgentSeed(name);
  const address = deriveCircleAddress(seed, GROUP);
  const first = personKey(1);
  const joinPair = signJoinPair(key, { circleId: GROUP, commitment: 'c'.repeat(64), personKey: { version: 1, pubKey: personKeyPubKeyB64(first.seed) } });
  return { key, webid: key.pubKey, address, first, joinPair, proof: signCircleLinkFromSeed(seed, GROUP, GROUP, address, key.pubKey) };
}

describe('the member proof is kept at the join, only when their first person key made it', () => {
  it('the joiner\'s first person key rides onto the row; another key, another version or the member key is dropped, the address still kept', async () => {
    const id = await AgentIdentity.generate(new VaultMemory());
    const b = await createNeighbourhoodAgent({
      identity: id, transport: new InternalTransport(new InternalBus(), id.pubKey),
      offeringMatch: { group: GROUP, localActor: ADMIN, peers: [] }, members: [{ webid: ADMIN, role: 'admin' }],
    });
    await b.offeringMatch.start();
    const { code } = await callSkill(b.agent, 'createGroupV2', { groupId: GROUP, name: 'Thuis', rules: RULES });

    const [bram, eve, cato, dirk] = await Promise.all(['bram', 'eve', 'cato', 'dirk'].map(joiner));
    const redeem = (j, memberProof) => callSkill(b.agent, 'verifyMembershipCodeForPeer', {
      groupId: GROUP, code, requesterWebid: j.webid, rulesAccepted: '1', circleAddress: j.address, circleAddressProof: j.proof, memberProof, joinPair: j.joinPair,
    });
    const own = signMemberProof(bram.first, GROUP, bram.address, bram.webid);
    expect((await redeem(bram, own)).redemptionId).toBeTruthy();
    // a person key that is not the one the pair brings
    expect((await redeem(eve, signMemberProof(personKey(1), GROUP, eve.address, eve.webid))).redemptionId).toBeTruthy();
    // the right seed, saying another version than the pair's
    expect((await redeem(cato, signMemberProof({ ...cato.first, version: 2 }, GROUP, cato.address, cato.webid))).redemptionId).toBeTruthy();
    // the static member key, in the proof's own shape: every device of the person holds it
    const byMemberKey = `1:${Buffer.from(dirk.key.sign(memberProofMessage(GROUP, dirk.address, dirk.webid, 1))).toString('base64url')}`;
    expect((await redeem(dirk, byMemberKey)).redemptionId).toBeTruthy();

    const rows = (await callSkill(b.agent, 'listGroupMembers', { groupId: GROUP }))?.members ?? [];
    const row = (w) => rows.find((m) => m.webid === w) ?? {};
    expect(row(bram.webid).circleAddress).toBe(bram.address);
    expect(row(bram.webid).memberProof, 'the joiner\'s first person key vouched, and it is on their row').toBe(own);
    for (const [j, why] of [[eve, 'another person key'], [cato, 'another version'], [dirk, 'the member key']]) {
      expect(row(j.webid).circleAddress, 'the address itself stands on its own proof').toBe(j.address);
      expect(row(j.webid).memberProof, `a proof by ${why} is not kept`).toBeUndefined();
    }
  }, 30_000);
});
