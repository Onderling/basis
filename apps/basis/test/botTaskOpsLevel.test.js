/**
 * L2251 — the household bot's task ops do what the tasks hints say, because they ARE the tasks engine's verbs
 * (`TASK_CORES`, `EDIT_TASK_CORE` from `@onderling-app/tasks`) over the bot's own view of the circle's one store.
 *
 * Each block names the op and what it used to miss on a bot: listOpen read only assignee and text; addTask and
 * editTask had no paused/archived check; addTask dropped claimLease, claimConfirmation and definitionOfDone; editTask
 * patched only text, notes, dueAt and visibility.
 */
import { describe, it, expect } from 'vitest';
import { MemorySource } from '@onderling/core';
import { CircleItemStore } from '@onderling/item-store';
import { buildStandardRolePolicy } from '@onderling-app/tasks';
import { makeTasksOps } from '../src/v2/tasksOps.js';

const HOST = 'HOST-KEY';
function ops({ live = {} } = {}) {
  const stores = new Map();
  const storeFor = (id) => {
    if (!stores.has(id)) stores.set(id, new CircleItemStore({ dataSource: new MemorySource(), rootContainer: `pod://${id}/` }));
    return stores.get(id);
  };
  const state = { household: { circleId: 'household', paused: false, archived: false, ...live } };
  const tasks = makeTasksOps({
    storeFor, activeCircle: () => 'household', hostActor: HOST,
    rolePolicy: buildStandardRolePolicy({ [HOST]: 'admin' }),
    liveCircleOf: (id) => state[id] ?? null,
  });
  return { tasks, store: storeFor('household'), state };
}

describe('addTask on a household bot', () => {
  it('keeps claimLease, claimConfirmation and definitionOfDone', async () => {
    const { tasks } = ops();
    const { task } = await tasks.addTask({ text: 'ramen', claimLease: 3600000, claimConfirmation: 'explicit', definitionOfDone: 'streeploos' });
    expect(task).toMatchObject({ claimLease: 3600000, claimConfirmation: 'explicit', definitionOfDone: 'streeploos' });
  });

  it('is refused while the circle is paused or archived, and adds nothing', async () => {
    const paused = ops({ live: { paused: true } });
    expect(await paused.tasks.addTask({ text: 'ramen' })).toEqual({ error: 'circle-paused' });
    expect(await paused.store.listByType('task')).toEqual([]);
    const archived = ops({ live: { archived: true } });
    expect(await archived.tasks.addTask({ text: 'ramen' })).toEqual({ error: 'circle-archived' });
  });
});

describe('editTask on a household bot', () => {
  it('patches the fields the engine patches: definitionOfDone, requiredSkills, dependencies, estimateMinutes', async () => {
    const { tasks } = ops();
    const { task: first } = await tasks.addTask({ text: 'verf kopen' });
    const { task } = await tasks.addTask({ text: 'schilderen' });
    const edited = await tasks.editTask({ id: task.id, definitionOfDone: 'twee lagen', requiredSkills: ['verven'], dependencies: [first.id], estimateMinutes: 90 });
    expect(edited.task).toMatchObject({ definitionOfDone: 'twee lagen', requiredSkills: ['verven'], dependencies: [first.id], estimateMinutes: 90 });
  });

  it('is refused while the circle is paused or archived', async () => {
    const { tasks, state } = ops();
    const { task } = await tasks.addTask({ text: 'ramen' });
    state.household = { ...state.household, paused: true };
    expect(await tasks.editTask({ id: task.id, text: 'ramen lappen' })).toEqual({ error: 'circle-paused' });
    state.household = { ...state.household, paused: false, archived: true };
    expect(await tasks.editTask({ id: task.id, text: 'ramen lappen' })).toEqual({ error: 'circle-archived' });
  });
});

describe('listOpen on a household bot', () => {
  it('filters by status and requiredSkill', async () => {
    const { tasks } = ops();
    const { task: a } = await tasks.addTask({ text: 'verf kopen' });
    const { task: b } = await tasks.addTask({ text: 'schilderen' });
    await tasks.editTask({ id: b.id, dependencies: [a.id], requiredSkills: ['verven'] });
    expect((await tasks.listOpen({ status: 'waiting' })).items.map((t) => t.id)).toEqual([b.id]);
    expect((await tasks.listOpen({ requiredSkill: 'verven' })).items.map((t) => t.id)).toEqual([b.id]);
  });

  it('with a type lists that kind of item of the circle instead', async () => {
    const { tasks, store } = ops();
    await store.put({ type: 'list-item', text: 'melk' });
    await tasks.addTask({ text: 'vuilnis' });
    expect((await tasks.listOpen({ type: 'list-item' })).items.map((t) => t.text)).toEqual(['melk']);
  });

  it('assignee finds a co-owner, not only the first holder', async () => {
    const { tasks } = ops();
    const { task } = await tasks.addTask({ text: 'verhuizen', maxAssignees: 2 });
    await tasks.claimTask({ id: task.id, actor: 'telegram:7' });
    await tasks.claimTask({ id: task.id, actor: 'telegram:9' });
    expect((await tasks.listOpen({ assignee: 'telegram:9' })).items.map((t) => t.id)).toEqual([task.id]);
  });
});
