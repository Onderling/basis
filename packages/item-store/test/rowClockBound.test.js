/**
 * A ROW CLOCK FROM THE FAR FUTURE IS REFUSED AT INGEST.
 *
 * The circle's merge orders a row's content by its Lamport clock, and a store advances its own counter to the highest
 * clock it has seen. One member who sends a row with a clock near the top of the number range (or past the safe integers)
 * lifts every reader's counter where +1 no longer counts: the forger then wins every tie and an honest later change
 * never crosses. So a store takes in no row whose clock is not a safe integer, or is further ahead of its own counter
 * than ROW_CLOCK_LEAD_MAX; the counter does not move for it. A device far behind (new, or just restarted, its counter
 * rebuilt lazily) still takes in an honest circle's rows: the bound is wide on purpose.
 */
import { describe, it, expect } from 'vitest';
import { CircleItemStore, ROW_CLOCK_TOO_FAR, ROW_CLOCK_LEAD_MAX } from '../src/CircleItemStore.js';
import { memoryDataSource } from '../src/memoryDataSource.js';
import { addTasks, update } from '../src/taskCrud.js';

const device = () => new CircleItemStore({ dataSource: memoryDataSource(), rootContainer: 'mem://circle/' });
const ANN = 'ann'; const BO = 'bo';
const send = async (from, to, id) => to.put(await from.get(id), { origin: true, sync: false });

async function twoDevices() {
  const A = device(); const B = device();
  const [task] = await addTasks(A, [{ text: 'standplaats aanvragen' }], { actor: ANN });
  await send(A, B, task.id);
  return { A, B, id: task.id };
}

describe('a far-future row clock is refused at ingest', () => {
  for (const far of [Number.MAX_SAFE_INTEGER, 1e300]) {
    it(`a row with clock ${far} is refused, and a later honest change still crosses`, async () => {
      const { A, B, id } = await twoDevices();
      const forged = { ...(await B.get(id)), text: 'gekaapt', clock: far, textAt: far, updatedBy: 'zed' };
      for (const d of [A, B]) {
        await expect(d.put(forged, { origin: true, sync: false })).rejects.toMatchObject({ code: ROW_CLOCK_TOO_FAR });
        expect((await d.get(id)).text).toBe('standplaats aanvragen');
      }
      const bo = await update(B, id, { text: 'titel van Bo' }, { actor: BO });
      await send(B, A, id);
      expect((await A.get(id)).text).toBe('titel van Bo');
      const ann = await update(A, id, { text: 'titel van Ann, later' }, { actor: ANN });
      expect(ann.clock).toBeGreaterThan(bo.clock);
      expect(ann.clock).toBeLessThan(100);   // the counter never jumped
      await send(A, B, id);
      expect((await B.get(id)).text).toBe('titel van Ann, later');
    });
  }

  it('a clock that is no integer is refused too', async () => {
    const { A, id } = await twoDevices();
    for (const clock of [1.5, -1, '7', Infinity]) {
      await expect(A.put({ ...(await A.get(id)), text: 'x', clock }, { origin: true, sync: false })).rejects.toMatchObject({ code: ROW_CLOCK_TOO_FAR });
    }
  });

  it('a device far behind still takes in an honest row: the bound is wide', async () => {
    const { A, id } = await twoDevices();
    const fresh = device();
    const row = { ...(await A.get(id)), clock: ROW_CLOCK_LEAD_MAX };
    await fresh.put(row, { origin: true, sync: false });
    expect((await fresh.get(id)).clock).toBe(ROW_CLOCK_LEAD_MAX);
    await expect(fresh.put({ ...row, clock: 2 * ROW_CLOCK_LEAD_MAX + 1 }, { origin: true, sync: false })).rejects.toMatchObject({ code: ROW_CLOCK_TOO_FAR });
  });

  it('a store just opened over what it held takes in a row far above where its counter starts', async () => {
    const source = memoryDataSource();
    const open = () => new CircleItemStore({ dataSource: source, rootContainer: 'mem://circle/' });
    const first = open();
    const [task] = await addTasks(first, [{ text: 'standplaats aanvragen' }], { actor: ANN });
    const row = await first.get(task.id);
    for (let k = 1; k <= 4; k += 1) await first.put({ ...row, clock: k * ROW_CLOCK_LEAD_MAX }, { origin: true, sync: false });   // a long life, in steps
    const [other] = await addTasks(first, [{ text: 'tweede' }], { actor: ANN });
    const later = { ...(await first.get(other.id)), text: 'tweede, later', clock: 4 * ROW_CLOCK_LEAD_MAX + 10 };
    const reopened = open();   // a restart: the counter starts at nothing and is rebuilt as items are read
    await reopened.put(later, { origin: true, sync: false });
    expect((await reopened.get(other.id)).text).toBe('tweede, later');
  });
});
