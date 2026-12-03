/**
 * "+ ADD" ON AN ENTRY ADDS UNDER THAT ENTRY. A list's entry accepts entries of its own (sub-items), and both shells
 * offer "+ add" on every row that accepts one: the tap names the row's id as where to add. The add looked only among
 * the circle's top-level lists, so it failed with "No list called <raw id> here." and the typed text was lost (seen on
 * two phones, 2026-11-27).
 */
import { describe, it, expect } from 'vitest';
import { createCircleStores, memoryDataSource } from '@onderling/item-store';
import { createRegistry, registerCanonicalTypes } from '@onderling/item-types';
import { makeListsOps, submitListAdd } from '../src/v2/listsOps.js';

const t = (k, p) => (p ? `${k} ${JSON.stringify(p)}` : k);
const C = 'c1';

function fresh() {
  const registry = createRegistry();
  registerCanonicalTypes(registry);
  const stores = createCircleStores({ dataSource: memoryDataSource(), registry });
  const ops = makeListsOps({ storeFor: (cid) => stores.getStore(cid), t, activeCircle: () => C, localActor: 'me' });
  return { ops, store: stores.getStore(C) };
}

describe('"+ add" on an entry', () => {
  it('adds the text UNDER that entry, as the tap names it (its id)', async () => {
    const { ops, store } = fresh();
    const list = await ops.createList({ circleId: C, text: 'Klusjes' });
    const row = await ops.addToList({ circleId: C, list: list.itemId, text: 'Schuur opruimen' });
    expect(row.ok, JSON.stringify(row)).toBe(true);
    const under = await ops.addToList({ circleId: C, list: row.itemId, text: 'Fietsen eruit' }, { door: 'tap' });
    expect(under.ok, JSON.stringify(under)).toBe(true);
    expect(under.list, 'the reply names the entry it went under, never its id').toBe('Schuur opruimen');
    const child = await store.get(under.itemId);
    expect(child?.text).toBe('Fietsen eruit');
    expect(child?.containedBy, 'the new entry hangs under the tapped entry').toContain(row.itemId);
  });

  it('a refusal never shows a raw id: under a ticked-off entry it names that entry', async () => {
    const { ops } = fresh();
    const list = await ops.createList({ circleId: C, text: 'Klusjes' });
    const row = await ops.addToList({ circleId: C, list: list.itemId, text: 'Schuur opruimen' });
    await ops.markListItemDone({ circleId: C, item: row.itemId });
    const r = await ops.addToList({ circleId: C, list: row.itemId, text: 'Fietsen eruit' }, { door: 'tap' });
    expect(r.ok).toBe(false);
    expect(r.error, 'the raw id reached the person').not.toContain(row.itemId);
    expect(r.error).toContain('Schuur opruimen');
  });

  it('the list screen\'s add keeps the typed text on a refusal and clears it only on ok', async () => {
    const { ops } = fresh();
    const list = await ops.createList({ circleId: C, text: 'Klusjes' });
    const callSkill = (app, op, args, ctx) => ops[op](args, ctx);
    const ok = await submitListAdd({ callSkill, circleId: C, target: list.itemId, text: '  Ramen lappen ' });
    expect(ok.result?.ok).toBe(true);
    expect(ok.keepText).toBe('');
    const refused = await submitListAdd({ callSkill, circleId: C, target: 'Nergens', text: 'Dakgoot' });
    expect(refused.result?.ok).toBe(false);
    expect(refused.keepText, 'the refusal took the typed text with it').toBe('Dakgoot');
    const threw = await submitListAdd({ callSkill: () => { throw new Error('socket hang up at relay.test'); }, circleId: C, target: list.itemId, text: 'Tuin' });
    expect(threw.keepText).toBe('Tuin');
    expect(threw.result, 'a thrown error reached the screen as text').toEqual({ ok: false, code: 'threw' });
  });

  it('a list named by its words still works, and an id that is no container is still refused by name', async () => {
    const { ops } = fresh();
    await ops.createList({ circleId: C, text: 'Boodschappen' });
    expect((await ops.addToList({ circleId: C, list: 'boodschappen', text: 'melk' })).ok).toBe(true);
    const r = await ops.addToList({ circleId: C, list: 'Nergens', text: 'brood' });
    expect(r.ok).toBe(false);
    expect(r.error).toContain('no_such_list');
  });
});
