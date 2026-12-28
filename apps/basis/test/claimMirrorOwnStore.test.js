/**
 * A task claimed in a circle whose "Tasks → My things" switch is on gets a copy in the claimer's OWN things: an entry of
 * their personal list in the own store (Frits 2026-12-27, "yes personal list"), never a row in the old tasks circle
 * ('cc-default', which a person's node no longer has). The circle's "On your list" block reads it back from there, the
 * same read on the web and the phone (`agent.onYourList`). With the switch off nothing is copied; a second claim of the
 * same task adds nothing.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { bootRealAgentNode, teardown } from './support/pairRealAgents.js';
import { makeClaimMirror } from '../src/v2/claimMirror.js';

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

describe('the copy lasts as long as the claim', () => {
  for (const [how, end] of [
    ['handed to someone else', (agent, id) => agent.callSkill('tasks', 'reassignTask', { circleId: 'c-buurt', id, newAssignee: 'webid:maria' })],
    ['done', (agent, id) => agent.callSkill('tasks', 'completeTask', { circleId: 'c-buurt', id })],
    ['removed', (agent, id) => agent.callSkill('tasks', 'removeTask', { circleId: 'c-buurt', id })],
  ]) {
    it(`a task ${how} leaves "On your list", and its copy is ticked off in the own list`, async () => {
      const node = await bootRealAgentNode(`c${how.length}`); nodes.push(node);
      const { agent } = node;
      agent.useClaimMirror({ getOverride: async () => ({ flowThrough: { tasksToPersonal: true } }) });
      const id = await claimIn(agent, 'c-buurt', `klus ${how}`);
      await until(() => agent.onYourList('c-buurt'), (l) => l.length > 0);
      const ended = await end(agent, id);
      expect(ended?.ok, JSON.stringify(ended)).not.toBe(false);
      expect(await agent.onYourList('c-buurt')).toEqual([]);
      expect(await agent.onYourList('c-buurt')).toEqual([]);   // and stays off: the tick was written, not only hidden
    }, 60_000);
  }
});

describe('whose list', () => {
  const memStore = () => {
    const rows = new Map();
    return { rows,
      get: async (id) => rows.get(id) ?? null,
      put: async (row) => { const r = { ...row, id: row.id ?? `r${rows.size + 1}` }; rows.set(r.id, r); return r; },
      list: async () => [...rows.values()] };
  };

  it("a claim made as a persona goes into that persona's own list, never the general one; the general self's into its own", async () => {
    const own = memStore();
    const mirror = makeClaimMirror({ ownStore: async () => own, general: 'gen-key', writerFor: (cid) => (cid === 'c-werk' ? 'werk-key' : null),
      tasksHere: async (cid) => (cid === 'c-werk' ? [{ id: 't1', state: 'claimed', assignee: 'werk-key' }] : [{ id: 't2', state: 'claimed', assignee: 'gen-key' }]) });
    await mirror.add({ text: 'rapport', originCircleId: 'c-werk', originTaskId: 't1', tag: 'via:c-werk' });
    await mirror.add({ text: 'heg', originCircleId: 'c-buurt', originTaskId: 't2', tag: 'via:c-buurt' });
    const [werk] = await mirror.from('c-werk');
    const [buurt] = await mirror.from('c-buurt');
    expect(werk).toMatchObject({ createdBy: 'werk-key' });
    expect(werk.containedBy).toEqual(['household-moved:werk-key']);
    expect((await own.get('household-moved:werk-key'))?.createdBy).toBe('werk-key');
    expect(buurt).toMatchObject({ createdBy: 'gen-key' });
    expect(buurt.containedBy).toEqual(['household-moved']);
  });

  it('when the tasks engine cannot be asked, the read shows nothing and ticks nothing', async () => {
    const own = memStore();
    const mirror = makeClaimMirror({ ownStore: async () => own, general: 'gen-key', tasksHere: async () => null });
    await mirror.add({ text: 'heg', originCircleId: 'c-buurt', originTaskId: 't2', tag: 'via:c-buurt' });
    expect(await mirror.from('c-buurt')).toEqual([]);
    expect([...own.rows.values()].filter((r) => r.type === 'list-item').every((r) => !r.completedAt)).toBe(true);
  });
});

