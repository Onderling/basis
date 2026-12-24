/**
 * A ROW CLOCK FROM THE FAR FUTURE DOES NOT LAND, OVER THE ITEMS LANE.
 *
 * A changed member signs a snapshot of a task with a clock near the top of the number range. The receiving device's store
 * refuses it (CircleItemStore: ROW_CLOCK_LEAD_MAX), the lane notes the refusal and takes nothing, and the next honest change
 * by anyone still crosses: one member cannot freeze every later change in the circle.
 */
import { describe, it, expect } from 'vitest';
import { AgentIdentity } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { createCircleStores, memoryDataSource, wireStoreMirror, addTasks, update } from '@onderling/item-store';
import { createRegistry, registerCanonicalTypes } from '@onderling/item-types';
import { EventLog } from '../../src/eventLog.js';
import { makeItemsRail, makeItemsEmitter, makeItemsPeerHandler, routeItemsMirror, ITEMS_BROADCAST } from '../../src/v2/itemsRail.js';
import { allManifests } from '../../src/v2/manifestSources.js';
import { processRefusalLog } from '../../src/v2/refusalLog.js';

const CIRCLE = 'circle:clock';
const settle = async () => { for (let i = 0; i < 12; i += 1) await new Promise((r) => setTimeout(r, 0)); };

async function device(ref, roster, wire) {
  const cid = await AgentIdentity.generate(new VaultMemory());
  roster.find((m) => m.webid === ref).circleAddress = cid.pubKey;
  let rail = null;
  const registry = createRegistry();
  registerCanonicalTypes(registry);
  const stores = createCircleStores({ dataSource: memoryDataSource(), registry, makerFor: (circleId) => rail?.selfRefFor(circleId) ?? null });
  rail = makeItemsRail({
    eventLog: new EventLog({ initial: [], muted: [] }),
    circleIdentityFor: async () => cid,
    myRef: ref,
    callSkill: async (app, op) => (app === 'pinboard' && op === 'listGroupMembers' ? { members: roster.map((m) => ({ ...m })) } : {}),
    storeFor: (circleId) => stores.getStore(circleId),
    verifyBinding: async ({ author, ref: r }) => roster.some((m) => m.circleAddress === author && m.webid === r),
    judge: { manifests: () => allManifests() },
  });
  const emitter = makeItemsEmitter({ rail, fan: (circleId, statement) => wire.push({ from: ref, circleId, statement }) });
  const store = stores.getStore(CIRCLE);
  const valve = routeItemsMirror({ circleId: CIRCLE, emitter });
  wireStoreMirror(store, valve);
  return { ref, store, valve, receiver: makeItemsPeerHandler({ rail }) };
}

async function deliver(wire, to) {
  await settle();   // the store's publish reaches the wire a tick later
  for (const w of wire.splice(0)) {
    if (w.from === to.ref) continue;
    await to.receiver(null, { subtype: ITEMS_BROADCAST, circleId: w.circleId, event: w.statement });
  }
  await settle();
}

describe('a far-future row clock over the items lane', () => {
  for (const far of [Number.MAX_SAFE_INTEGER, 1e300]) {
    it(`a snapshot with clock ${far} is not taken, and a later honest change still crosses`, async () => {
      const roster = [{ webid: 'webid:ada', role: 'member' }, { webid: 'webid:xavi', role: 'admin' }];
      const wire = [];
      const ada = await device('webid:ada', roster, wire);   // the changed sender
      const xavi = await device('webid:xavi', roster, wire);
      const [task] = await addTasks(xavi.store, [{ text: 'standplaats aanvragen' }], { actor: 'webid:xavi' });
      await deliver(wire, ada);
      expect((await ada.store.get(task.id))?.text).toBe('standplaats aanvragen');

      ada.valve.publishItem({ ...(await ada.store.get(task.id)), text: 'gekaapt', clock: far, textAt: far });
      await deliver(wire, xavi);
      expect((await xavi.store.get(task.id)).text).toBe('standplaats aanvragen');
      expect(processRefusalLog().size).toBeGreaterThan(0);   // noted (the process-wide log keeps one entry per kind of refusal)

      await update(xavi.store, task.id, { text: 'titel van Xavi, later' }, { actor: 'webid:xavi' });
      await deliver(wire, ada);
      expect((await ada.store.get(task.id)).text).toBe('titel van Xavi, later');
      expect((await xavi.store.get(task.id)).clock).toBeLessThan(100);
    });
  }
});
