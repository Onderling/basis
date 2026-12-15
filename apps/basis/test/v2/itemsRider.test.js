import { describe, it, expect } from 'vitest';
import { AgentIdentity, signSpine } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import {
  createCircleStores, memoryDataSource, wireStoreMirror,
  addTasks, claim as claimTask, reassign as reassignTask,
} from '@onderling/item-store';
import { createRegistry, registerCanonicalTypes } from '@onderling/item-types';
import {
  makeItemsRail, makeItemsEmitter, makeItemsPeerHandler, routeItemsMirror,
  ITEMS_BROADCAST, ITEMS_CATCHUP_SUBTYPES,
} from '../../src/v2/itemsRail.js';
import { makeFrontierReplay } from '../../src/v2/frontierReplay.js';

// The content re-root's acceptance (tasks first): a task write on one device rides the device log's task
// lane as a SIGNED full-item snapshot — fanned, verified at the receiver's rail, and causally merged into
// the receiver's store head with the writer's claim cluster intact. The legacy mirror stops carrying task
// items (the per-type valve); a forged statement never lands; the offline device converges via catch-up,
// including heads whose lane entries have aged out (served as signed snapshots).

const CIRCLE = 'circle:tasks';

function fakeEventLog() {
  const entries = []; const byId = new Set();
  return {
    entries,
    query() { return entries.slice().reverse(); },   // newest-first, as the device log reads
    appendSilentEntry({ circleId, kind, payload, id, ts }) {
      if (byId.has(id)) return entries.find((e) => e.id === id);
      byId.add(id);
      const entry = { id, type: kind, circleId, payload, ts, silent: true };
      entries.push(entry); return entry;
    },
  };
}

const settle = async () => { for (let i = 0; i < 12; i += 1) await new Promise((r) => setTimeout(r, 0)); };

/** A member device: per-circle identity, device log, store (real CircleItemStore), rail, and the
 *  publish valve wired exactly as production wires it (tasks → lane, the rest → the legacy mirror). */
async function device(ref, rosterAll, wire) {
  const cid = await AgentIdentity.generate(new VaultMemory());
  const row = rosterAll.find((m) => m.webid === ref);
  if (row) row.circleAddress = cid.pubKey;
  const registry = createRegistry();
  registerCanonicalTypes(registry);
  registry.registerType('shopping', { type: 'object', properties: { type: { const: 'shopping' }, text: { type: 'string' } }, required: ['type', 'text'] });
  const stores = createCircleStores({ dataSource: memoryDataSource(), registry });
  const eventLog = fakeEventLog();
  const rail = makeItemsRail({
    eventLog,
    circleIdentityFor: async () => cid,
    myRef: ref,
    // the folded roster, as `listGroupMembers` answers it: who is in, with their role
    callSkill: async (app, op) => (app === 'pinboard' && op === 'listGroupMembers' ? { members: rosterAll.map((m) => ({ ...m })) } : {}),
    storeFor: (circleId) => stores.getStore(circleId),
    verifyBinding: async ({ author, ref: r }) => rosterAll.some((m) => m.circleAddress === author && m.webid === r),
  });
  const emitter = makeItemsEmitter({
    rail,
    fan: (circleId, statement) => wire.push({ from: ref, circleId, statement }),
  });
  const store = stores.getStore(CIRCLE);
  wireStoreMirror(store, routeItemsMirror({ circleId: CIRCLE, emitter }));
  const receiver = makeItemsPeerHandler({ rail });
  return { registry, ref, cid, eventLog, store, rail, emitter, receiver };
}

/** Deliver every queued statement to every OTHER device (the live fan). */
async function pump(wire, devices) {
  while (wire.length) {
    const w = wire.shift();
    for (const d of devices) {
      if (d.ref === w.from) continue;
      await d.receiver(null, { subtype: ITEMS_BROADCAST, circleId: w.circleId, event: w.statement });
    }
  }
}

describe('the items lane — snapshots on the device log, heads causally merged', () => {
  it('an added task fans as a SIGNED snapshot and materialises on the peer; the mirror no longer carries it', async () => {
    const rosterAll = [{ webid: 'webid:ada', role: 'admin' }, { webid: 'webid:bo', role: 'member' }];
    const wire = [];
    const ada = await device('webid:ada', rosterAll, wire);
    const bo  = await device('webid:bo',  rosterAll, wire);

    const [task] = await addTasks(ada.store, [{ text: 'fix the gate' }], { actor: 'webid:ada' });
    await settle();
    expect(ada.eventLog.entries).toHaveLength(1);                       // the lane entry, on the writer's own log

    await pump(wire, [ada, bo]);
    const boHead = await bo.store.get(task.id);
    expect(boHead?.text).toBe('fix the gate');                          // materialised via the causal merge
    expect(bo.eventLog.entries).toHaveLength(1);                        // and recorded signed on bo's log
    expect(bo.eventLog.entries[0].payload.sig).toBeTruthy();

    // The valve extension: a LIST item rides the lane too now (snapshot + causal merge, no claim
    // cluster involved) — and `contact` closed the set (a plain name record; the actual identity
    // data — ContactBook, roster — never was store cargo), so NO type reaches the legacy mirror.
    await ada.store.put({ id: 'shop-1', type: 'shopping', text: 'milk' }, { by: 'webid:ada' });
    await settle();
    expect(ada.eventLog.entries).toHaveLength(2);                       // the shopping snapshot joined the lane
    await ada.store.put({ id: 'c-1', type: 'contact', displayName: 'bea' }, { by: 'webid:ada' });
    await settle();
    expect(ada.eventLog.entries).toHaveLength(3);                       // the contact snapshot joined the lane
  });

  it('a statement delivered AGAIN is not applied again: a re-carried old snapshot never brings back what was removed', async () => {
    const rosterAll = [{ webid: 'webid:ada', role: 'admin' }, { webid: 'webid:bo', role: 'member' }];
    const wire = [];
    const ada = await device('webid:ada', rosterAll, wire);
    const bo  = await device('webid:bo',  rosterAll, wire);
    const [task] = await addTasks(ada.store, [{ text: 'water the plants' }], { actor: 'webid:ada' });
    await settle();
    const snapshot = wire[0]?.statement;
    expect(snapshot?.body?.kind).toBe('snapshot');
    await pump(wire, [ada, bo]);
    expect((await bo.store.get(task.id))?.text).toBe('water the plants');
    // ada removes it; the remove reaches bo
    await ada.store.delete(task.id, { by: 'webid:ada' });
    await settle();
    await pump(wire, [ada, bo]);
    expect(await bo.store.get(task.id), 'removed on bo').toBeFalsy();
    // a sibling re-carries the OLD snapshot (it landed there earlier): bo already holds it, and must not apply it again
    await bo.receiver(null, { subtype: ITEMS_BROADCAST, circleId: CIRCLE, event: snapshot });
    await settle();
    expect(await bo.store.get(task.id), 'still removed after the old snapshot came again').toBeFalsy();
  });

  it('a ROSTER row never rides this lane: not served in a catch-up, and refused if a peer snapshots one (2026-09-13)', async () => {
    // Two devices of one person each hold "the person's row" with a different primary (a device never
    // records its own address; it records its siblings' by announce). Carried as a items-lane snapshot,
    // the phone's version replaced the box's freshly patched one and everything the phone signed was
    // refused on the box as unbindable — one enrol in ten. The roster converges by its own carriers.
    const rosterAll = [{ webid: 'webid:ada', role: 'admin' }, { webid: 'webid:bo', role: 'member' }];
    const wire = [];
    const ada = await device('webid:ada', rosterAll, wire);
    const bo  = await device('webid:bo',  rosterAll, wire);

    // ada holds a roster row and a task; a catch-up from ada serves the task, never the row.
    await ada.store.put({ id: 'row-ada', type: 'membership-redemption', source: { groupId: CIRCLE, redeemedBy: 'webid:ada', circleAddress: 'ada-in-circle' } }, { by: 'webid:ada', sync: false });
    await ada.store.put({ id: 'task-1', type: 'task', text: 'fix the gate', createdBy: 'webid:ada' }, { by: 'webid:ada', sync: false });
    const served = await ada.rail.catchUpStatements(CIRCLE);
    const servedIds = served.map((s) => s.body?.payload?.item?.id ?? s.body?.subject);
    expect(servedIds).toContain('task-1');
    expect(servedIds, 'a roster row is not items-lane content').not.toContain('row-ada');

    // …and a peer that DOES snapshot one (an older device, or a hostile one) does not overwrite bo's row.
    await bo.store.put({ id: 'row-ada', type: 'membership-redemption', source: { groupId: CIRCLE, redeemedBy: 'webid:ada', circleAddress: 'ada-as-bo-knows-it', circleAddressProof: 'p' } }, { by: 'webid:bo', sync: false });
    const stmt = await ada.rail.append(CIRCLE, { kind: 'snapshot', subject: 'row-ada', payload: { item: { id: 'row-ada', type: 'membership-redemption', source: { groupId: CIRCLE, redeemedBy: 'webid:ada', circleAddress: 'ada-in-circle' } } } });
    await bo.receiver(null, { subtype: ITEMS_BROADCAST, circleId: CIRCLE, event: stmt.statement });
    const boRow = await bo.store.get('row-ada');
    expect(boRow?.source?.circleAddress, 'bo\'s proven row survived a peer\'s snapshot of it').toBe('ada-as-bo-knows-it');
  });

  it("a circle's RULES HEAD never rides this lane either: not served, and refused when a peer snapshots one", async () => {
    // The rules travel by the rules lane's signed rules-update, whose receiver checks the author is an admin; a member's
    // own write of a rules row riding the store door would skip that check.
    const rosterAll = [{ webid: 'webid:ada', role: 'admin' }, { webid: 'webid:bo', role: 'member' }];
    const wire = [];
    const ada = await device('webid:ada', rosterAll, wire);
    const bo  = await device('webid:bo',  rosterAll, wire);
    const rules = (v, who) => ({ id: 'rules-1', type: 'group-rules', text: 'kring', createdAt: new Date().toISOString(), createdBy: who, source: { groupId: CIRCLE, rules: { purpose: 'circle', admins: [who] }, version: v } });

    await ada.store.put(rules(1, 'webid:ada'), { by: 'webid:ada', sync: false });
    const served = (await ada.rail.catchUpStatements(CIRCLE)).map((s) => s.body?.payload?.item?.id ?? s.body?.subject);
    expect(served, 'a rules head is not items-lane content').not.toContain('rules-1');

    await ada.store.put(rules(1, 'webid:ada'), { by: 'webid:ada', sync: false });
    await bo.store.put(rules(1, 'webid:ada'), { by: 'webid:bo', sync: false });
    const stmt = await bo.rail.append(CIRCLE, { kind: 'snapshot', subject: 'rules-1', payload: { item: rules(7, 'webid:bo') } });
    await ada.receiver(null, { subtype: ITEMS_BROADCAST, circleId: CIRCLE, event: stmt.statement });
    expect((await ada.store.get('rules-1'))?.source?.version, "a member's snapshot of the rules did not replace ada's head").toBe(1);
  });

  it('an ANNOUNCEMENT rides this lane but lands only from an admin: a member\'s is refused at the apply', async () => {
    const rosterAll = [{ webid: 'webid:ada', role: 'admin' }, { webid: 'webid:bo', role: 'member' }];
    const wire = [];
    const ada = await device('webid:ada', rosterAll, wire);
    const bo  = await device('webid:bo',  rosterAll, wire);
    const note = (id, who) => ({ id, type: 'announcement', text: 'vergadering vanavond', body: 'vergadering vanavond', createdAt: new Date().toISOString(), createdBy: who, source: { groupId: CIRCLE, postedBy: who } });

    const fromMember = await bo.rail.append(CIRCLE, { kind: 'snapshot', subject: 'a-bo', payload: { item: note('a-bo', 'webid:bo') } });
    await ada.receiver(null, { subtype: ITEMS_BROADCAST, circleId: CIRCLE, event: fromMember.statement });
    expect(await ada.store.get('a-bo'), "a member's announcement did not land").toBeFalsy();

    const fromAdmin = await ada.rail.append(CIRCLE, { kind: 'snapshot', subject: 'a-ada', payload: { item: note('a-ada', 'webid:ada') } });
    await bo.receiver(null, { subtype: ITEMS_BROADCAST, circleId: CIRCLE, event: fromAdmin.statement });
    expect((await bo.store.get('a-ada'))?.id, "the admin's announcement landed").toBe('a-ada');
  });

  it('the writer-computed claim cluster travels: a claim lands with claimSeq + confirmation; a later authoritative reassign supersedes it', async () => {
    const rosterAll = [{ webid: 'webid:ada', role: 'admin' }, { webid: 'webid:bo', role: 'member' }];
    const wire = [];
    const ada = await device('webid:ada', rosterAll, wire);
    const bo  = await device('webid:bo',  rosterAll, wire);

    const [task] = await addTasks(ada.store, [{ text: 'water plants' }], { actor: 'webid:ada' });
    await settle(); await pump(wire, [ada, bo]);

    await claimTask(bo.store, task.id, { actor: 'webid:bo' });          // bo claims on THEIR device
    await settle(); await pump(wire, [ada, bo]);
    const onAda = await ada.store.get(task.id);
    expect(onAda.assignee).toBe('webid:bo');
    expect(onAda.claimSeq).toBe(1);
    expect(onAda.confirmedAssignee).toBe('webid:bo');                   // the confirmation crossed intact

    await reassignTask(ada.store, task.id, 'webid:ada', { actor: 'webid:ada' });   // authoritative supersede
    await settle(); await pump(wire, [ada, bo]);
    const onBo = await bo.store.get(task.id);
    expect(onBo.assignee).toBe('webid:ada');
    expect(onBo.claimSeq).toBe(2);                                      // the higher claim sequence won on bo too
  });

  it('CONCURRENT first claims converge to the same single winner on both devices (the claim fold)', async () => {
    const rosterAll = [{ webid: 'webid:ada', role: 'admin' }, { webid: 'webid:bo', role: 'member' }];
    const wire = [];
    const ada = await device('webid:ada', rosterAll, wire);
    const bo  = await device('webid:bo',  rosterAll, wire);

    const [task] = await addTasks(ada.store, [{ text: 'sweep pinboard' }], { actor: 'webid:ada' });
    await settle(); await pump(wire, [ada, bo]);

    // Partitioned: both claim what each still sees as unclaimed. Two snapshots, both claimSeq 1.
    await claimTask(ada.store, task.id, { actor: 'webid:ada' });
    await claimTask(bo.store,  task.id, { actor: 'webid:bo'  });
    await settle(); await pump(wire, [ada, bo]);

    const a = await ada.store.get(task.id);
    const b = await bo.store.get(task.id);
    expect(a.assignee).toBe(b.assignee);                                // one winner, same on both
    expect(['webid:ada', 'webid:bo']).toContain(a.assignee);
    expect(a.claimSeq).toBe(b.claimSeq);
  });

  it('a FORGED statement (rogue key claiming a member ref) is refused — log and head untouched', async () => {
    const rosterAll = [{ webid: 'webid:ada', role: 'admin' }, { webid: 'webid:bo', role: 'member' }];
    const wire = [];
    const ada = await device('webid:ada', rosterAll, wire);
    const rogue = await AgentIdentity.generate(new VaultMemory());

    await ada.receiver(null, {
      subtype: ITEMS_BROADCAST, circleId: CIRCLE,
      event: signSpine(rogue, {
        kind: 'snapshot', circleId: CIRCLE, subject: 't-x',
        payload: { item: { id: 't-x', type: 'task', text: 'planted' }, authorRef: 'webid:bo' }, parent: null,
      }),
    });
    expect(ada.eventLog.entries).toHaveLength(0);                       // unverifiable binding → refused
    expect(await ada.store.get('t-x')).toBeNull();                      // and the head never materialised
  });

  it('a REMOVE fans and deletes the peer head; an undeclared kind is refused loudly at append', async () => {
    const rosterAll = [{ webid: 'webid:ada', role: 'admin' }, { webid: 'webid:bo', role: 'member' }];
    const wire = [];
    const ada = await device('webid:ada', rosterAll, wire);
    const bo  = await device('webid:bo',  rosterAll, wire);

    const [task] = await addTasks(ada.store, [{ text: 'old chore' }], { actor: 'webid:ada' });
    await settle(); await pump(wire, [ada, bo]);
    expect(await bo.store.get(task.id)).toBeTruthy();

    await ada.store.delete(task.id);
    await settle(); await pump(wire, [ada, bo]);
    expect(await bo.store.get(task.id)).toBeNull();                     // the remove crossed the lane

    await expect(ada.rail.append(CIRCLE, { kind: 'sneaky', subject: 'x', payload: {} }))
      .rejects.toThrow(/not declared/);
  });

  it('catch-up serves stored entries AND signed live heads whose entries aged out; the offline device converges', async () => {
    const rosterAll = [{ webid: 'webid:ada', role: 'admin' }, { webid: 'webid:cato', role: 'member' }];
    const wire = [];
    const ada  = await device('webid:ada',  rosterAll, wire);
    const cato = await device('webid:cato', rosterAll, wire);

    const [t1] = await addTasks(ada.store, [{ text: 'recent task' }], { actor: 'webid:ada' });
    await settle();
    // An OLD head whose lane entry has aged out: the row exists in ada's store with NO stored statement.
    await ada.store.put({ id: 'task-old', type: 'task', text: 'ancient but open' }, { by: 'webid:ada' });
    await settle();
    ada.eventLog.entries.splice(ada.eventLog.entries.findIndex((e) => e.payload?.body?.subject === 'task-old'), 1);
    wire.length = 0;                                                    // cato was OFFLINE for all of it

    const batches = [];
    const serve = makeFrontierReplay({ mayServe: () => true,
      rail: ada.rail, sendToPeer: (a, p) => batches.push(p),
      subtypes: ITEMS_CATCHUP_SUBTYPES, statementsFor: (cid) => ada.rail.catchUpStatements(cid),
    });
    const pull = makeFrontierReplay({ mayServe: () => true,
      rail: cato.rail, sendToPeer: () => {}, subtypes: ITEMS_CATCHUP_SUBTYPES,
    });
    await pull.requestFrom('peer:ada', CIRCLE);                         // cato asks: what ada SERVES is taken only then
    await serve.onRequest('peer:cato', {
      subtype: ITEMS_CATCHUP_SUBTYPES.request, circleId: CIRCLE,
      frontier: pull.localFrontier(CIRCLE),                             // cato's (empty) head set
    });
    expect(batches).toHaveLength(1);
    expect(batches[0].statements.length).toBe(2);                       // the stored entry + the synthesized head
    const res = await pull.onBatch('peer:ada', batches[0]);
    expect(res.landed).toBe(2);

    expect((await cato.store.get(t1.id))?.text).toBe('recent task');
    expect((await cato.store.get('task-old'))?.text).toBe('ancient but open');   // the aged-out head still arrived
  });

  it('catch-up synthesizes a head of ANY type the store holds — no hand-written type list decides', async () => {
    // "Whatever the store holds is what syncs to the circle's other members." The store's registry already
    // decided what may be written; a second list of types at the catch-up valve can only disagree with it —
    // a type the registry accepted but the list did not know silently never reached a device that was away.
    const rosterAll = [{ webid: 'webid:ada', role: 'admin' }, { webid: 'webid:cato', role: 'member' }];
    const wire = [];
    const ada  = await device('webid:ada',  rosterAll, wire);
    const cato = await device('webid:cato', rosterAll, wire);
    ada.registry.registerType('plant', { type: 'object', properties: { type: { const: 'plant' }, text: { type: 'string' } }, required: ['type', 'text'] });
    await ada.store.put({ id: 'plant-1', type: 'plant', text: 'water the fern' }, { by: 'webid:ada' });
    await settle();
    ada.eventLog.entries.splice(ada.eventLog.entries.findIndex((e) => e.payload?.body?.subject === 'plant-1'), 1);
    const batches = [];
    const serve = makeFrontierReplay({ mayServe: () => true,
      rail: ada.rail, sendToPeer: (a, p) => batches.push(p),
      subtypes: ITEMS_CATCHUP_SUBTYPES, statementsFor: (cid) => ada.rail.catchUpStatements(cid),
    });
    const pull = makeFrontierReplay({ mayServe: () => true, rail: cato.rail, sendToPeer: () => {}, subtypes: ITEMS_CATCHUP_SUBTYPES });
    await serve.onRequest('peer:cato', { subtype: ITEMS_CATCHUP_SUBTYPES.request, circleId: CIRCLE, frontier: pull.localFrontier(CIRCLE) });
    expect(batches[0]?.statements.map((st) => st.body.payload?.item?.type), 'the plant row must be served').toContain('plant');
  });

  it('THE VALVE, CLOSED: every store type rides the lane — the unsigned mirror carry is DELETED', () => {
    const laneCalls = [];
    const valve = routeItemsMirror({
      circleId: 'circle-v',
      emitter: { snapshot: (cid, it) => laneCalls.push(it.type), remove: (cid, id) => laneCalls.push(`rm:${id}`) },
    });
    for (const type of ['task', 'shopping', 'errand', 'repair', 'schedule', 'note', 'contact']) {
      valve.publishItem({ id: `i-${type}`, type });
    }
    valve.publishItemRemoved('i-shopping');
    valve.publishItemRemoved('i-contact');
    expect(laneCalls).toEqual(['task', 'shopping', 'errand', 'repair', 'schedule', 'note', 'contact', 'rm:i-shopping', 'rm:i-contact']);

    // No emitter + not required (a composition without a lane): a publish is a NO-OP — there is no
    // unsigned fallback left to take. The write stays local; convergence needs the lane.
    const bare = routeItemsMirror({ circleId: 'circle-v' });
    expect(bare.publishItem({ id: 'i-x', type: 'task' })).toBeUndefined();
    expect(bare.publishItemRemoved('i-x')).toBeUndefined();

    // Required + no emitter (a device-log composition before the emitter lands): LOUD refusal.
    const strict = routeItemsMirror({ circleId: 'circle-v', requireSigned: true });
    expect(() => strict.publishItem({ id: 'i-y', type: 'task' })).toThrow(/unsigned mirror carry is deleted/);
  });
});

/**
 * The parked-statement convergence (was F-016).
 *
 * `storeFor` peeks and never builds, so a statement for a circle this device has not opened yet
 * parks on the log — deliberate, because a store built without its pod medium is worse than a
 * delay. What was missing is the other half: the store is a PROJECTION, so opening one must rebuild
 * it from the lane instead of starting empty next to a log that already holds the answer.
 *
 * Left unbuilt, a task created in the moments after someone joined was lost to them permanently:
 * verified, chained, stored on their rail, never applied. Catch-up could not heal it either —
 * catch-up fetches what the rail LACKS, and the rail had it.
 */
describe('itemsRail.rebuildHead — the head a circle already owes itself', () => {
  it('applies statements that arrived before the store existed, and is idempotent', async () => {
    const roster = [{ webid: 'anne' }, { webid: 'cato' }];
    const wire = [];
    const anne = await device('anne', roster, wire);

    // CATO's device, composed the way realAgent composes it: `storeFor` PEEKS — it hands back a
    // store only once the circle has been opened. Until then a statement has nowhere to land.
    const catoId = await AgentIdentity.generate(new VaultMemory());
    roster.find((m) => m.webid === 'cato').circleAddress = catoId.pubKey;
    const registry = createRegistry();
    registerCanonicalTypes(registry);
    const catoStores = createCircleStores({ dataSource: memoryDataSource(), registry });
    let circleOpen = false;
    const catoRail = makeItemsRail({
      eventLog: fakeEventLog(),
      circleIdentityFor: async () => catoId,
      myRef: 'cato',
      callSkill: async () => ({}),
      storeFor: (cid) => (circleOpen ? catoStores.getStore(cid) : null),
      verifyBinding: async ({ author, ref: r }) => roster.some((m) => m.circleAddress === author && m.webid === r),
    });
    const catoReceiver = makeItemsPeerHandler({ rail: catoRail });

    // Anne writes while cato's circle is still closed — the join-window this reproduces.
    await anne.store.put({ id: 'task-1', type: 'task', text: 'de schuur opruimen' });
    await settle();
    await pump(wire, [anne, { ref: 'cato', receiver: catoReceiver }]);
    await settle();

    // It verified and landed on cato's RAIL, and applied to nothing.
    expect((await catoRail.readVerifiedBodies(CIRCLE)).bodies.length).toBeGreaterThan(0);

    // The circle opens. This is the moment the head must catch up with the log.
    circleOpen = true;
    const catoStore = catoStores.getStore(CIRCLE);
    expect(await catoStore.get('task-1')).toBeFalsy();

    expect(await catoRail.rebuildHead(CIRCLE)).toBeGreaterThan(0);
    expect((await catoStore.get('task-1'))?.text).toBe('de schuur opruimen');

    // Idempotent — a re-applied snapshot re-merges to the same result, so re-opening is harmless.
    await catoRail.rebuildHead(CIRCLE);
    expect((await catoStore.get('task-1'))?.text).toBe('de schuur opruimen');
  });

  it('does nothing, without throwing, while the store is still absent', async () => {
    const cid = await AgentIdentity.generate(new VaultMemory());
    const rail = makeItemsRail({
      eventLog: fakeEventLog(),
      circleIdentityFor: async () => cid,
      myRef: 'nobody',
      callSkill: async () => ({}),
      storeFor: () => null,
    });
    expect(await rail.rebuildHead(CIRCLE)).toBe(0);
  });
});
