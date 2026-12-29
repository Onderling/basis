/**
 * A READ never builds a circle's store. The lists' and the calendar's read ops look (`peekStoreFor`, the agent's
 * `circleStorePeek`): before the circle has opened they read nothing, and only a write builds the store, after its
 * circle has been opened. A read that falls back to the active circle (no circle named) is the case that mattered:
 * the waist opens only a circle the call names.
 */
import { describe, it, expect } from 'vitest';
import { createCircleStores, memoryDataSource } from '@onderling/item-store';
import { createRegistry, registerCanonicalTypes } from '@onderling/item-types';
import { makeListsOps } from '../src/v2/listsOps.js';
import { makeCircleCalendarOps } from '../src/v2/circleCalendarOps.js';

const t = (k, v) => (v ? `${k} ${JSON.stringify(v)}` : k);

function world() {
  const registry = createRegistry();
  registerCanonicalTypes(registry);
  const stores = createCircleStores({ dataSource: memoryDataSource(), registry });
  const built = [];
  const storeFor = (id) => { built.push(id); return stores.getStore(id); };
  const peekStoreFor = (id) => (stores.has(id) ? stores.getStore(id) : null);
  return { stores, built, storeFor, peekStoreFor };
}

describe('a read op looks and never builds the store', () => {
  it('lists: listLists, listEntries, listDone and shopVisit over the active circle build nothing', async () => {
    const w = world();
    const ops = makeListsOps({ storeFor: w.storeFor, peekStoreFor: w.peekStoreFor, t, activeCircle: () => 'c' });
    const lists = await ops.listLists({});
    expect(lists.ok, JSON.stringify(lists)).toBe(true);
    expect(lists.items).toEqual([]);
    await ops.listEntries({ list: 'boodschappen' });
    await ops.listDone({});
    await ops.shopVisit({ shop: 'Lidl' });
    expect(w.built, 'a read built the circle\'s store').toEqual([]);
    expect(w.stores.has('c')).toBe(false);
    // a write builds it, and the read then sees what was written
    expect((await ops.createList({ text: 'boodschappen' }))?.ok).toBe(true);
    expect((await ops.listLists({})).items.map((i) => i.label)).toEqual(['boodschappen']);
  });

  it('calendar: listEvents, briefSummary and searchEvents over the active circle build nothing', async () => {
    const w = world();
    const ops = makeCircleCalendarOps({ storeFor: w.storeFor, peekStoreFor: w.peekStoreFor, activeCircle: () => 'c', t });
    const events = await ops.listEvents({});
    expect(events.error, JSON.stringify(events)).toBeUndefined();
    await ops.briefSummary({});
    await ops.searchEvents({ query: 'tandarts' });
    expect(w.built, 'a read built the circle\'s store').toEqual([]);
    const when = new Date(Date.now() + 86_400_000).toISOString();
    expect((await ops.addEvent({ title: 'tandarts', startsAt: when }))?.ok).toBe(true);
    expect((await ops.searchEvents({ query: 'tandarts' })).items.map((e) => e.title)).toEqual(['tandarts']);
  });
});
