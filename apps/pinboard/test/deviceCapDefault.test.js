/**
 * A NEW CIRCLE LISTS AT MOST TWELVE DEVICES PER MEMBER, unless its rules say otherwise.
 *
 * The cap itself is old and enforced in the roster fold (`maxDevicesPerMember`, deriveRoster.js): primary first, then
 * trail order, cut at the cap. What was missing is the default: no circle set it, so it was unlimited. Frits: twelve.
 * It is set where a circle is MADE (the rules every invite then carries), so a circle made before keeps its rules as
 * they are until a rules change lands; a creator's own number is kept.
 */

import { describe, it, expect } from 'vitest';
import { AgentIdentity, InternalBus, InternalTransport, DataPart } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';

import { createNeighbourhoodAgent } from '../src/index.js';
import { DEVICES_PER_MEMBER_DEFAULT } from '../src/lib/deriveRoster.js';

const ADMIN = 'https://id.example/admin';
const G = 'circle-device-cap';

async function callSkill(agent, skillId, args, fromWebid = ADMIN) {
  const def = agent.skills.get(skillId);
  if (!def) throw new Error(`callSkill: no such skill: ${skillId}`);
  return def.handler({ parts: args === undefined ? [] : [DataPart(args)], from: fromWebid, agent, envelope: null });
}

async function buildAdmin() {
  const id = await AgentIdentity.generate(new VaultMemory());
  const bundle = await createNeighbourhoodAgent({
    identity: id, transport: new InternalTransport(new InternalBus(), id.pubKey),
    offeringMatch: { group: G, localActor: ADMIN, peers: [] },
    members: [{ webid: ADMIN, role: 'admin' }],
  });
  await bundle.offeringMatch.start();
  return bundle;
}

const rulesOf = async (bundle) => (await bundle.itemStore.listOpen({ type: 'group-rules' }))
  .find((i) => i?.source?.groupId === G)?.source?.rules ?? null;

describe('the per-member device cap defaults to twelve where a circle is made', () => {
  it('the default is twelve', () => {
    expect(DEVICES_PER_MEMBER_DEFAULT).toBe(12);
  });

  it('a circle made without a cap of its own gets twelve in its rules', async () => {
    const bundle = await buildAdmin();
    expect((await callSkill(bundle.agent, 'createGroupV2', { groupId: G, name: G, rules: {} })).groupId).toBe(G);
    expect((await rulesOf(bundle))?.maxDevicesPerMember).toBe(DEVICES_PER_MEMBER_DEFAULT);
  });

  it('a creator\'s own number is kept', async () => {
    const bundle = await buildAdmin();
    await callSkill(bundle.agent, 'createGroupV2', { groupId: G, name: G, rules: { maxDevicesPerMember: 3 } });
    expect((await rulesOf(bundle))?.maxDevicesPerMember).toBe(3);
  });
});
