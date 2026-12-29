/**
 * "Tasks → My things" is one row of a circle's settings, on both shells: the person's own switch for that circle (the
 * member override), saved at once. Switched on there, a task the person takes in the circle shows in its "On your list"
 * block (the claim mirror reads the same override); off, nothing is copied.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { bootRealAgentNode, teardown } from './support/pairRealAgents.js';
import { createMemberOverrideStore } from '../src/v2/circlePolicyStore.js';
import { circleOwnRows, circleOwnPatch } from '../src/v2/circleOwnSettings.js';

const nodes = [];
afterAll(async () => { await teardown(...nodes); });
const until = async (read, ok, ms = 4000) => {
  const end = Date.now() + ms;
  let v = await read();
  while (!ok(v) && Date.now() < end) { await new Promise((r) => setTimeout(r, 50)); v = await read(); }
  return v;
};
const memoryStore = () => { const s = new Map(); return createMemberOverrideStore({ load: async (id) => s.get(id) ?? null, save: async (id, v) => { s.set(id, v); } }); };

describe("a circle's own settings row", () => {
  it('names the switch, reads it from the override, and its patch is the one the claim mirror reads', async () => {
    expect(circleOwnRows({}).map((r) => [r.key, r.labelKey, r.on])).toEqual([['tasksToPersonal', 'circle.override.tasksToPersonal', false]]);
    const store = memoryStore();
    await store.update('c-buurt', circleOwnPatch('tasksToPersonal', true));
    expect(circleOwnRows(await store.get('c-buurt'))[0].on).toBe(true);
    expect(circleOwnRows(await store.get('c-werk'))[0].on).toBe(false);
    expect(() => circleOwnPatch('chatOff', true)).toThrow();
  });

  it('switched on in the row, a task taken in the circle shows in "On your list"; the circle left off shows nothing', async () => {
    const node = await bootRealAgentNode('own'); nodes.push(node);
    const { agent } = node;
    const store = memoryStore();
    agent.useClaimMirror({ getOverride: (id) => store.get(id) });
    await store.update('c-buurt', circleOwnPatch('tasksToPersonal', true));
    for (const circleId of ['c-buurt', 'c-werk']) {
      const text = `klus in ${circleId}`;
      await agent.callSkill('tasks', 'addTask', { circleId, text });
      const row = ((await agent.callSkill('tasks', 'listOpen', { circleId }))?.items ?? []).find((t) => (t.text ?? t.title) === text);
      await agent.callSkill('tasks', 'claimTask', { circleId, id: row?.id });
    }
    const mine = await until(() => agent.onYourList('c-buurt'), (l) => l.length > 0);
    expect(mine.map((e) => e.text)).toEqual(['klus in c-buurt']);
    expect(await agent.onYourList('c-werk')).toEqual([]);
  }, 60_000);
});
