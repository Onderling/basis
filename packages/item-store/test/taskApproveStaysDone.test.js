/**
 * A task approved on one device stays done when an earlier reassignment arrives from a busier device.
 *
 * The task merge goes part by part: each part (who holds it, whether it is done) carries the row clock of the write
 * that changed it, and the newer part wins. Approve writes through `putIfMatch` (the etag-checked write); it must stamp
 * the parts it changes the way `put` does, or the done part keeps its old stamp and an earlier reassignment from a
 * device whose row clock runs ahead reopens the task.
 */
import { describe, it, expect } from 'vitest';
import { CircleItemStore } from '../src/CircleItemStore.js';
import { memoryDataSource } from '../src/memoryDataSource.js';
import { addTasks } from '../src/taskCrud.js';
import { claim, submit, approve, reassign } from '../src/taskLifecycle.js';

const device = () => new CircleItemStore({ dataSource: memoryDataSource(), rootContainer: 'mem://circle/' });
const ANN = 'ann'; const BO = 'bo'; const CAS = 'cas';
const send = async (from, to, id) => to.put(await from.get(id), { origin: true, sync: false });

describe('approve stamps the parts it changes', () => {
  it('a task approved on A stays done after an earlier reassignment from a busier B', async () => {
    const A = device(); const B = device();
    const [task] = await addTasks(A, [{ text: 'standplaats aanvragen' }], { actor: ANN });
    const id = task.id;
    await send(A, B, id);
    await claim(A, id, { actor: BO });
    await submit(A, id, { note: 'klaar' }, { actor: BO });
    await send(A, B, id);
    // B writes other rows of the circle, so its row clock runs ahead of A's
    for (let i = 0; i < 5; i++) await addTasks(B, [{ text: `ander werk ${i}` }], { actor: BO });
    await reassign(B, id, CAS, { actor: ANN });          // made first, on the busier device
    await approve(A, id, {}, { actor: ANN });             // approved afterwards, on A
    await send(B, A, id); await send(A, B, id);
    for (const [name, d] of [['A', A], ['B', B]]) {
      const t = await d.get(id);
      expect({ name, done: !!t.completedAt }).toEqual({ name, done: true });
    }
  });
});
