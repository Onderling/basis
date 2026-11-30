/**
 * THE MAKING SIGNS ITS RULES v1 ON THE GOVERNANCE LANE (Fable's ruling 2026-12-01, L1313 (2)). A circle whose rules never
 * changed had NO signed rules statement anywhere: a founder who lost the row, a device that FOLLOWED the circle (enrol,
 * seed) and every restored device had no road back to the name and the rules. Now:
 *   1. createGroupV2 emits the v1 doc as a `rules-update` statement (the existing kind, the existing rider) and keeps the
 *      statement in its own head row, so the durable-head serve can hand it out;
 *   2. a device with NO rules row lands that v1 with its name (`recordGroupRulesUpdate`, unchanged rule: above "none");
 *   3. ONE SOURCE: the invite's mirrored copy is the doc shown before the join; when the signed v1 of the SAME version
 *      arrives, the signed one wins (it replaces an unsigned head; a signed head is never replaced by an equal version).
 */
import { describe, it, expect } from 'vitest';
import { AgentIdentity, InternalBus, InternalTransport, DataPart } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { createNeighbourhoodAgent } from '../src/index.js';

const ME = 'https://me.example/profile/card#me';
const STATEMENT = (v, name) => ({ body: { kind: 'rules-update', hash: `h-${v}-${name}`, payload: { version: v, rules: { name } } }, sig: 'sig' });

async function boot({ rulesUpdateEmit = undefined } = {}) {
  const id = await AgentIdentity.generate(new VaultMemory());
  const tx = new InternalTransport(new InternalBus(), id.pubKey);
  const bundle = await createNeighbourhoodAgent({
    identity: id, transport: tx,
    offeringMatch: { group: 'oosterpoort', localActor: ME, peers: [] },
    members: [{ webid: ME }],
    ...(rulesUpdateEmit ? { rulesUpdateEmit } : {}),
  });
  await bundle.offeringMatch.start();
  return bundle.agent;
}
async function callSkill(agent, skillId, args, from = ME) {
  const def = agent.skills.get(skillId);
  if (!def) throw new Error(`callSkill: no such skill: ${skillId}`);
  return def.handler({ parts: args === undefined ? [] : [DataPart(args)], from, agent, envelope: null });
}
const nameOn = async (agent, gid) => (await callSkill(agent, 'listMyCircles', {}))?.names?.[gid] ?? null;
const headStatement = async (agent, gid) => (await callSkill(agent, 'getGroupRulesUpdateStatement', { groupId: gid }))?.statement ?? null;

describe('the rules v1 is signed at the making', () => {
  it('createGroupV2 emits v1 with the name and keeps the statement in its head row', async () => {
    const emitted = [];
    const agent = await boot({ rulesUpdateEmit: async (a) => { emitted.push(a); return STATEMENT(a.version, a.rules?.name); } });
    const r = await callSkill(agent, 'createGroupV2', { groupId: 'g1', name: 'Laat', rules: { purpose: 'x' } });
    expect(r?.error ?? null).toBeNull();
    expect(emitted).toHaveLength(1);
    expect(emitted[0]).toMatchObject({ groupId: 'g1', version: 1, rules: { name: 'Laat' } });
    expect((await headStatement(agent, 'g1'))?.body?.payload?.version, 'the head row carries the signed v1').toBe(1);
  });

  it('a device with NO rules row lands the signed v1 with its name', async () => {
    const agent = await boot();
    await callSkill(agent, 'recordRemoteRedemption', { groupId: 'g2', code: 'C', confirmedBy: 'a' });
    expect(await nameOn(agent, 'g2')).toBeNull();
    const r = await callSkill(agent, 'recordGroupRulesUpdate', { groupId: 'g2', rules: { name: 'Laat' }, version: 1, statement: STATEMENT(1, 'Laat') });
    expect(r?.applied).toBe(true);
    expect(await nameOn(agent, 'g2')).toBe('Laat');
  });

  it('ONE SOURCE: the invite\'s unsigned v1 is replaced by the signed v1 of the same version; a signed head is never replaced by an equal version', async () => {
    const agent = await boot();
    await callSkill(agent, 'recordRemoteRedemption', { groupId: 'g3', code: 'C', confirmedBy: 'a', rules: { purpose: 'from the invite', version: 1 }, name: 'Uit de uitnodiging' });
    expect(await nameOn(agent, 'g3')).toBe('Uit de uitnodiging');
    const signed = await callSkill(agent, 'recordGroupRulesUpdate', { groupId: 'g3', rules: { name: 'Laat', purpose: 'signed' }, version: 1, statement: STATEMENT(1, 'Laat') });
    expect(signed?.applied, 'the signed v1 wins over the unsigned copy of the same version').toBe(true);
    expect(await nameOn(agent, 'g3')).toBe('Laat');
    const again = await callSkill(agent, 'recordGroupRulesUpdate', { groupId: 'g3', rules: { name: 'Anders' }, version: 1, statement: STATEMENT(1, 'Anders') });
    expect(again?.applied, 'an equal version never replaces a signed head').toBe(false);
    expect(await nameOn(agent, 'g3')).toBe('Laat');
  });
});
