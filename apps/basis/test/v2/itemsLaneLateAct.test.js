/**
 * A STATEMENT THAT COMES LATE DOES NOT UNDO WHAT CAME AFTER IT.
 *
 * Since a catch-up brings what was missed in the middle (laneHoles.js), an item's add can land after its removal, and a
 * removal after the row was put back. The store keeps no trace of a removed row, so the late add put it back, and the
 * late removal took the restored row away. The statements' own links say which came first.
 */
import { describe, it, expect } from 'vitest';
import { AgentIdentity } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { createCircleStores, memoryDataSource, wireStoreMirror, addTasks } from '@onderling/item-store';
import { createRegistry, registerCanonicalTypes } from '@onderling/item-types';
import { EventLog } from '../../src/eventLog.js';
import { makeItemsRail, makeItemsEmitter, makeItemsPeerHandler, routeItemsMirror, ITEMS_BROADCAST } from '../../src/v2/itemsRail.js';

const CIRCLE = 'circle:late-act';
const settle = async () => { for (let i = 0; i < 12; i += 1) await new Promise((r) => setTimeout(r, 0)); };

function freshStores() {
  const registry = createRegistry();
  registerCanonicalTypes(registry);
  return createCircleStores({ dataSource: memoryDataSource(), registry });
}

async function device(ref, roster, wire) {
  const cid = await AgentIdentity.generate(new VaultMemory());
  roster.find((m) => m.webid === ref).circleAddress = cid.pubKey;
  const eventLog = new EventLog({ initial: [], muted: [] });
  const stores = freshStores();
  const rail = makeItemsRail({
    eventLog,
    circleIdentityFor: async () => cid,
    myRef: ref,
    callSkill: async () => ({}),
    storeFor: (circleId) => stores.getStore(circleId),
    verifyBinding: async ({ author, ref: r }) => roster.some((m) => m.circleAddress === author && m.webid === r),
  });
  const emitter = makeItemsEmitter({ rail, fan: (circleId, statement) => wire.push({ from: ref, circleId, statement }) });
  const store = stores.getStore(CIRCLE);
  wireStoreMirror(store, routeItemsMirror({ circleId: CIRCLE, emitter }));
  return { ref, eventLog, store, rail, receiver: makeItemsPeerHandler({ rail }) };
}

const ids = async (d) => ((await d.store.list()) ?? []).map((r) => r.text);

describe('a late statement of an item and what followed it', () => {
  async function pair() {
    const roster = [{ webid: 'webid:ada' }, { webid: 'webid:xavi' }];
    const wire = [];
    const ada = await device('webid:ada', roster, wire);
    const x = await device('webid:xavi', roster, wire);
    const take = async (st) => { await x.receiver(null, { subtype: ITEMS_BROADCAST, circleId: CIRCLE, event: st }); await settle(); };
    const said = async () => { await settle(); return wire.splice(0).map((w) => w.statement); };
    return { ada, x, take, said };
  }

  it('the add lands after the removal: the row stays away', async () => {
    const { ada, x, take, said } = await pair();
    const [row] = await addTasks(ada.store, [{ text: 'missed' }], { actor: 'webid:ada' });
    const [add] = await said();
    await ada.store.delete(row.id, { by: 'webid:ada' });
    const [gone] = await said();
    expect([add.body.kind, gone.body.kind]).toEqual(['snapshot', 'remove']);
    await take(gone); await take(add);
    expect(await ids(x)).toEqual([]);
    await x.rail.rebuildHead(CIRCLE);
    expect(await ids(x), 'nor when the store is opened again').toEqual([]);
  });

  it('two missed in a row, then the removal: the first comes while its place is not known yet, and goes once it is', async () => {
    const { ada, x, take, said } = await pair();
    const [row] = await addTasks(ada.store, [{ text: 'missed' }], { actor: 'webid:ada' });
    await addTasks(ada.store, [{ text: 'also missed' }], { actor: 'webid:ada' });
    const [add, other] = await said();
    await ada.store.delete(row.id, { by: 'webid:ada' });
    const [gone] = await said();
    for (const st of [gone, add, other]) await take(st);
    expect(await ids(x)).toEqual(['also missed']);
  });

  it('the removal lands after the row was put back: the row stays', async () => {
    const { ada, x, take, said } = await pair();
    const [row] = await addTasks(ada.store, [{ text: 'put back' }], { actor: 'webid:ada' });
    const [add] = await said();
    const kept = await ada.store.get(row.id);
    await ada.store.delete(row.id, { by: 'webid:ada' });
    const [gone] = await said();
    await ada.store.put(kept, { by: 'webid:ada' });
    const [back] = await said();
    expect(back.body.kind).toBe('snapshot');
    for (const st of [add, back, gone]) await take(st);
    expect(await ids(x)).toEqual(['put back']);
    await x.rail.rebuildHead(CIRCLE);
    expect(await ids(x), 'and when the store is opened again').toEqual(['put back']);
  });

  it('in order, as ever: added, removed, put back', async () => {
    const { ada, x, take, said } = await pair();
    const [row] = await addTasks(ada.store, [{ text: 'in order' }], { actor: 'webid:ada' });
    const kept = await ada.store.get(row.id);
    await take((await said())[0]);
    expect(await ids(x)).toEqual(['in order']);
    await ada.store.delete(row.id, { by: 'webid:ada' });
    await take((await said())[0]);
    expect(await ids(x)).toEqual([]);
    await ada.store.put(kept, { by: 'webid:ada' });
    await take((await said())[0]);
    expect(await ids(x)).toEqual(['in order']);
  });
});
