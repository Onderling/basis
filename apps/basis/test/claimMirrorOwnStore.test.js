/**
 * A task claimed in a circle whose "Tasks → My things" switch is on gets a copy in the claimer's OWN things: an entry of
 * their personal list in the own store (Frits 2026-12-27, "yes personal list"), never a row in the old tasks circle
 * ('cc-default', which a person's node no longer has). The circle's "On your list" block reads it back from there, the
 * same read on the web and the phone (`agent.onYourList`). With the switch off nothing is copied; a second claim of the
 * same task adds nothing.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { bootRealAgentNode, teardown } from './support/pairRealAgents.js';

const nodes = [];
afterAll(async () => { await teardown(...nodes); });

const until = async (read, ok, ms = 4000) => {
  const end = Date.now() + ms;
  let v = await read();
  while (!ok(v) && Date.now() < end) { await new Promise((r) => setTimeout(r, 50)); v = await read(); }
  return v;
};

async function claimIn(agent, circleId, text) {
  const added = await agent.callSkill('tasks', 'addTask', { circleId, text });
  const id = added?.task?.id ?? added?.id ?? added?.itemId ?? added?.data?.id;
  const open = await agent.callSkill('tasks', 'listOpen', { circleId });
  const row = (open?.items ?? []).find((t) => (t.text ?? t.title) === text);
  const claimed = await agent.callSkill('tasks', 'claimTask', { circleId, id: id ?? row?.id });
  expect(claimed?.ok, JSON.stringify(claimed)).not.toBe(false);
  return id ?? row?.id;
}

describe('the claim mirror writes to the own store', () => {
  it('a claim with the switch on leaves an entry in the personal list, read back per circle, and none under cc-default', async () => {
    const ann = await bootRealAgentNode('ann'); nodes.push(ann);
    const { agent } = ann;
    const switchOn = new Set(['c-buurt']);
    agent.useClaimMirror({
      getOverride: async (cid) => ({ flowThrough: { tasksToPersonal: switchOn.has(cid) } }),
      resolveCircleName: async (cid) => (cid === 'c-buurt' ? 'Buurt' : null),
    });
    await claimIn(agent, 'c-buurt', 'heg knippen');
    const mine = await until(() => agent.onYourList('c-buurt'), (l) => l.length > 0);
    expect(mine.map((e) => e.text)).toEqual(['heg knippen']);
    expect(mine[0]).toMatchObject({ type: 'list-item', originCircleId: 'c-buurt', originCircleName: 'Buurt' });
    expect(mine[0].containedBy?.[0]).toMatch(/^household-moved/);   // the personal list, "My things"
    // nothing in the old tasks circle, and another circle's block stays empty
    const old = await agent.callSkill('tasks', 'listOpen', { circleId: 'cc-default' });
    expect(JSON.stringify(old)).not.toContain('heg knippen');
    expect(await agent.onYourList('c-werk')).toEqual([]);
  }, 60_000);

  it('the switch off copies nothing; a second claim of the same task adds nothing', async () => {
    const bob = await bootRealAgentNode('bob'); nodes.push(bob);
    const { agent } = bob;
    agent.useClaimMirror({ getOverride: async (cid) => ({ flowThrough: { tasksToPersonal: cid === 'c-buurt' } }) });
    await claimIn(agent, 'c-werk', 'rapport schrijven');
    const id = await claimIn(agent, 'c-buurt', 'stoep vegen');
    await until(() => agent.onYourList('c-buurt'), (l) => l.length > 0);
    await agent.callSkill('tasks', 'claimTask', { circleId: 'c-buurt', id });
    await new Promise((r) => setTimeout(r, 300));
    expect((await agent.onYourList('c-buurt')).map((e) => e.text)).toEqual(['stoep vegen']);
    expect(await agent.onYourList('c-werk')).toEqual([]);
  }, 60_000);
});
