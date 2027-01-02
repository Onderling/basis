/**
 * listOpen's `assignee` filter reads the co-owner set (`assigneesOf`), as listMine and listClaimable do: a task two
 * people hold is listed for the second one too, not only for the first (the store's own filter reads the singular
 * `assignee` mirror). `assignee: null` stays "nobody holds it".
 */
import { describe, it, expect } from 'vitest';
import { CircleItemStore, createTaskStore } from '@onderling/item-store';
import { MemorySource } from '@onderling/core';
import { TASK_CORES } from '../src/skills/index.js';

const ME = 'webid://anne';
function circle() {
  const itemStore = createTaskStore(new CircleItemStore({ dataSource: new MemorySource(), rootContainer: 'pod://co/' }));
  return { itemStore, liveCircle: Object.freeze({ circleId: 'co', archived: false, paused: false }) };
}

describe('listOpen — assignee is membership of the co-owner set', () => {
  it('lists a co-held task for its second holder, and not as unassigned', async () => {
    const c = circle();
    const { task } = await TASK_CORES.addTask(c, { text: 'verhuizen', maxAssignees: 2 }, { from: ME });
    const { task: free } = await TASK_CORES.addTask(c, { text: 'dozen' }, { from: ME });
    await c.itemStore.claim(task.id, { actor: 'webid://karl' });
    await c.itemStore.claim(task.id, { actor: 'webid://maria' });
    const ids = async (a) => (await TASK_CORES.listOpen(c, a, { from: ME })).items.map((t) => t.id);
    expect(await ids({ assignee: 'webid://maria' })).toEqual([task.id]);
    expect(await ids({ assignee: 'webid://karl' })).toEqual([task.id]);
    expect(await ids({ assignee: null })).toEqual([free.id]);
  });
});
