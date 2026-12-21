/**
 * Two people change one task at the same moment. A row-level merge keeps the causally newer row whole, so the other
 * person's change is lost: a renamed title or a moved due date disappears, and a task marked done comes back open when
 * a reassignment made before it arrives after it. The task type declares its field-sets, each with its own clock, and
 * the store stamps a set's clock when a local write changes one of its fields: two changes to different parts of a
 * task are both kept, in either order of arrival. A change to the SAME field still has one winner (a later setting).
 */
import { describe, it, expect } from 'vitest';
import { CircleItemStore } from '../src/CircleItemStore.js';
import { memoryDataSource } from '../src/memoryDataSource.js';
import { addTasks, update } from '../src/taskCrud.js';
import { reassign, markComplete } from '../src/taskLifecycle.js';

const device = () => new CircleItemStore({ dataSource: memoryDataSource(), rootContainer: 'mem://circle/' });
const ANN = 'ann'; const BO = 'bo';

/** Two devices holding the same task, as if it had crossed once already. */
async function twoDevices() {
  const A = device(); const B = device();
  const [task] = await addTasks(A, [{ text: 'standplaats aanvragen', dueAt: '2027-03-01' }], { actor: ANN });
  await B.put(await A.get(task.id), { origin: true, sync: false });
  return { A, B, id: task.id };
}
/** What one device sends the other: the row as it holds it, landed as an inbound write. */
const send = async (from, to, id) => to.put(await from.get(id), { origin: true, sync: false });

describe('two changes to one task, made at the same moment on two devices', () => {
  it('a new title on one and a new due date on the other are both kept, on both devices', async () => {
    const { A, B, id } = await twoDevices();
    await update(A, id, { text: 'standplaats aanvragen bij de gemeente' }, { actor: ANN });
    await update(B, id, { dueAt: '2027-02-15' }, { actor: BO });
    await send(A, B, id); await send(B, A, id);
    for (const [name, d] of [['A', A], ['B', B]]) {
      const t = await d.get(id);
      expect({ name, text: t.text, dueAt: t.dueAt }).toEqual({ name, text: 'standplaats aanvragen bij de gemeente', dueAt: '2027-02-15' });
    }
  });

  it('a task marked done is not reopened by a reassignment made before it that arrives after it', async () => {
    const { A, B, id } = await twoDevices();
    await reassign(B, id, BO, { actor: ANN });          // made first, on B, not yet sent
    await markComplete(A, [{ id }], { actor: ANN });    // then the task is done, on A
    await send(B, A, id);                               // the reassignment arrives late
    await send(A, B, id);
    for (const [name, d] of [['A', A], ['B', B]]) {
      const t = await d.get(id);
      expect({ name, done: !!t.completedAt }).toEqual({ name, done: true });
      expect({ name, holder: t.assignee }).toEqual({ name, holder: BO });
    }
  });

  it('two new titles at once: one wins, the same on both devices (a setting for that comes later)', async () => {
    const { A, B, id } = await twoDevices();
    await update(A, id, { text: 'titel van Ann' }, { actor: ANN });
    await update(B, id, { text: 'titel van Bo' }, { actor: BO });
    await send(A, B, id); await send(B, A, id);
    expect((await A.get(id)).text).toBe((await B.get(id)).text);
  });

  it('a member cannot make one part outlast the rest by stamping it high: a set counts no newer than its row', async () => {
    const { A, B, id } = await twoDevices();
    const forged = { ...(await B.get(id)), text: 'gekaapt', textAt: Number.MAX_SAFE_INTEGER };   // an old row, a far clock
    await update(A, id, { text: 'de echte titel' }, { actor: ANN });                            // a later honest change
    await A.put(forged, { origin: true, sync: false });
    expect((await A.get(id)).text).toBe('de echte titel');
  });

  it('a whole row written again without its clocks still carries a change across (the clock is kept and stamped)', async () => {
    const { A, B, id } = await twoDevices();
    const row = await A.get(id);
    const { textAt, dueSetAt, notesAt, doneAt, ...bare } = row;   // a writer that knows nothing of the clocks
    await A.put({ ...bare, text: 'opnieuw geschreven' }, { sync: false });
    await send(A, B, id);
    expect((await B.get(id)).text).toBe('opnieuw geschreven');
    expect((await A.get(id)).dueSetAt, 'an unchanged part keeps its clock').toBe(row.dueSetAt);
  });
});
