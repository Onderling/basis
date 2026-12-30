/**
 * AN ANSWER WITH NOTHING NEW CHANGES NOTHING. After a start every member answers a device's catch-up, mostly with what it
 * holds already. Each such answer built the roster again for every statement in it and ran all that follows a membership
 * change: in a circle of 20 a phone was busy for minutes. And every way a statement is stored now says so itself, since
 * a repeated answer no longer makes up for one that did not.
 *
 * @vitest-environment node
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { MEMBERSHIP_CATCHUP_SUBTYPES } from '../src/v2/membershipRail.js';
import { startJourneyRelay } from './support/testRelay.js';
import { bootRealAgentNode, connectNodesOverRelay, createCircle, joinExistingCircle, bindCircleAddresses, teardown, until } from './support/pairRealAgents.js';

let relay = null; let nodes = [];
afterEach(async () => { await teardown(...nodes); nodes = []; await relay?.close?.(); relay = null; });
const person = (name) => bootRealAgentNode(name, { itemsLane: true, agentOpts: { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend() } });
const lane = (node, c) => node.agent.membershipRail.storedStatements(c);
const quiet = (ms = 3000) => new Promise((r) => { setTimeout(r, ms); });

async function threeOfUs() {
  relay = await startJourneyRelay();
  const [ann, bo, cas] = [await person('ann'), await person('bo'), await person('cas')];
  nodes = [ann, bo, cas];
  await connectNodesOverRelay(nodes, { relayUrl: relay.url });
  const { groupId: c } = await createCircle(ann, { name: 'Three', handle: 'ann' });
  await joinExistingCircle(ann, bo, { groupId: c, handle: 'bo' });
  await joinExistingCircle(ann, cas, { groupId: c, handle: 'cas' });
  await bindCircleAddresses(nodes, c);
  expect(await until(() => (lane(bo, c).length >= 4 && lane(bo, c).length === lane(ann, c).length ? true : null), { timeout: 20_000, step: 100 })).toBe(true);
  await quiet();
  return { ann, bo, cas, c };
}

describe('an answer with nothing new', () => {
  it('builds no roster and runs nothing; one with something new still does', async () => {
    const { ann, bo, c } = await threeOfUs();
    const cleared = vi.spyOn(bo.agent.rosterReads, 'invalidate');
    const answer = (statements) => bo.membershipCatchUp.onBatch(ann.agent.circleAddressFor(c), { subtype: MEMBERSHIP_CATCHUP_SUBTYPES.batch, circleId: c, statements });
    const statements = lane(ann, c);
    expect((await answer(statements)).landed, 'the answer is still taken in').toBe(statements.length);
    expect(cleared.mock.calls.filter(([id]) => id === c)).toEqual([]);

    // Ann says something Bo does not hear live: the next answer brings it
    const live = bo._routerRef.fn; bo._routerRef.fn = () => {};
    const before = lane(ann, c).length;
    await ann.agent.callSkill('pinboard', 'removeMember', { groupId: c, memberWebid: nodes[2].pubKey, webid: nodes[2].pubKey });
    expect(await until(() => (lane(ann, c).length > before ? true : null), { timeout: 10_000, step: 50 })).toBe(true);
    bo._routerRef.fn = live; cleared.mockClear();
    await answer(lane(ann, c));
    expect(cleared.mock.calls.filter(([id]) => id === c).length).toBeGreaterThan(0);
    const members = (await bo.agent.callSkill('pinboard', 'listGroupMembers', { groupId: c })).members.map((m) => m.webid);
    expect(members).not.toContain(nodes[2].pubKey);
  }, 120_000);
});

describe('a statement stored outside the fan and the catch-up says so itself', () => {
  it('one this device signs: without the shell\'s own addition', async () => {
    const { ann, c } = await threeOfUs();
    const said = []; ann.agent.setMembershipReaction((id, o) => said.push([id, o?.shell !== false]));
    const before = lane(ann, c).length;
    await ann.agent.callSkill('pinboard', 'removeMember', { groupId: c, memberWebid: nodes[2].pubKey, webid: nodes[2].pubKey });
    expect(await until(() => (lane(ann, c).length > before && said.length ? true : null), { timeout: 10_000, step: 50 })).toBe(true);
    expect(said[0]).toEqual([c, false]);
  }, 120_000);
  it('what a joiner takes in on the way in (the admin\'s join on the reply)', async () => {
    const { ann, c } = await threeOfUs();
    const dee = await person('dee'); nodes.push(dee);
    await connectNodesOverRelay([dee], { relayUrl: relay.url });
    const said = []; dee.agent.setMembershipReaction((id, o) => said.push([id, o?.shell !== false]));
    await joinExistingCircle(ann, dee, { groupId: c, handle: 'dee' });
    expect(await until(() => (said.some(([id, shell]) => id === c && shell) ? true : null), { timeout: 10_000, step: 50 })).toBe(true);
  }, 120_000);
});
