/**
 * A REMOVAL THAT COMES LATE, AND WHAT FOLLOWED IT: ONE ANSWER, WHATEVER ORDER THEY ARRIVE IN.
 *
 * Ada adds a row and removes it; Mal, who saw both, writes a row with the same id. A device that gets the removal last
 * holds Ada's row when Mal's arrives, and refuses it there (it changes another's row, or a switch is off). That refused
 * statement once made the removal void, so Ada's removed row stayed. The removal takes her row away,
 * and Mal's is judged as it stands after it. Every order is taken, live and after the store is opened again.
 */
import { describe, it, expect } from 'vitest';
import { AgentIdentity } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { createCircleStores, memoryDataSource, wireStoreMirror, addTasks } from '@onderling/item-store';
import { createRegistry, registerCanonicalTypes } from '@onderling/item-types';
import { EventLog } from '../../src/eventLog.js';
import { makeItemsRail, makeItemsEmitter, makeItemsPeerHandler, routeItemsMirror, ITEMS_BROADCAST } from '../../src/v2/itemsRail.js';
import { noteKeptPolicyChanges } from '../../src/v2/keptPolicyChanges.js';
import { POLICY_UPDATE_KIND } from '../../src/v2/policyUpdateLane.js';
import { allManifests } from '../../src/v2/manifestSources.js';

const CIRCLE = 'circle:late-removal';
const settle = async () => { for (let i = 0; i < 12; i += 1) await new Promise((r) => setTimeout(r, 0)); };
const orders = (list) => (list.length < 2 ? [list] : list.flatMap((x) => orders(list.filter((y) => y !== x)).map((rest) => [x].concat(rest))));

async function device(ref, roster, wire, { whose = true, policies = [] } = {}) {
  const cid = await AgentIdentity.generate(new VaultMemory());
  const mine = roster.find((m) => m.webid === ref);
  if (mine) mine.circleAddress = cid.pubKey;
  const eventLog = new EventLog({ initial: [], muted: [] });
  const registry = createRegistry();
  registerCanonicalTypes(registry);
  const stores = createCircleStores({ dataSource: memoryDataSource(), registry });
  const news = [];
  const rail = makeItemsRail({
    eventLog, circleIdentityFor: async () => cid, myRef: ref,
    callSkill: async () => ({ members: roster.map((m) => Object.assign({ role: 'member' }, m)) }),
    storeFor: (c) => stores.getStore(c),
    verifyBinding: async ({ author, ref: r }) => roster.some((m) => m.circleAddress === author && m.webid === r),
    judge: { manifests: () => allManifests() },
    changedByOf: whose ? () => 'author' : undefined,
    onItemApplied: (_c, item) => { news.push(`put ${item.text}`); },
    onItemRemoved: () => { news.push('gone'); },
  });
  noteKeptPolicyChanges(eventLog, CIRCLE, policies);
  const emitter = makeItemsEmitter({ rail, fan: (_c, statement) => wire.push(statement) });
  const store = stores.getStore(CIRCLE);
  wireStoreMirror(store, routeItemsMirror({ circleId: CIRCLE, emitter }));
  const receiver = makeItemsPeerHandler({ rail });
  const take = async (st) => { await receiver(null, { subtype: ITEMS_BROADCAST, circleId: CIRCLE, event: st }); await settle(); };
  return { store, rail, take, news };
}

/** Ada adds and removes a row; Mal (or Ada) writes it again after the removal, `between`: after a row of Mal's own. */
async function written({ by = 'webid:mal', between = false, twice = false, unaware = false } = {}) {
  const roster = [{ webid: 'webid:ada' }, { webid: 'webid:mal' }];
  const wire = [];
  const ada = await device('webid:ada', roster, wire);
  const mal = await device('webid:mal', roster, []);
  const [row] = await addTasks(ada.store, [{ text: 'adas' }], { actor: 'webid:ada' }); await settle();
  await ada.store.delete(row.id, { by: 'webid:ada' }); await settle();
  const [add, gone] = wire.splice(0);
  await mal.take(add); if (!unaware) await mal.take(gone);
  const writer = by === 'webid:mal' ? mal : ada;
  const say = async (item) => (await writer.rail.append(CIRCLE, { kind: 'snapshot', subject: item.id, payload: { item, authorRef: by } })).statement;
  const other = between ? await say(Object.assign({}, row, { id: `${row.id}-other`, text: 'other', madeBy: by })) : null;
  const later = new Date(Date.parse(row.updatedAt) + 1000).toISOString();
  const back = await say(Object.assign({}, row, { text: 'again', madeBy: by, updatedAt: later, clock: (row.clock ?? 1) + 1 }));
  const again = (text, n) => Object.assign({}, row, { text, madeBy: by, clock: (row.clock ?? 1) + n, updatedAt: new Date(Date.parse(row.updatedAt) + n * 1000).toISOString() });
  const last = twice ? await say(again('last', 2)) : null;
  // Mal holds only the add, and changes it
  const beside = unaware ? (await mal.rail.append(CIRCLE, { kind: 'snapshot', subject: row.id, payload: { item: again('beside', 3), authorRef: 'webid:mal' } })).statement : null;
  return { roster, id: row.id, add, gone, other, back, last, beside };
}

/** The row's text on a device that took the statements in this order: as they came, and after the store is opened again. */
async function outcome(w, order, opts) {
  const x = await device('webid:xavi', w.roster.map((m) => Object.assign({}, m)), [], opts);
  for (const st of order) await x.take(st);
  const textNow = async () => (await x.store.get(w.id))?.text ?? null;
  const live = await textNow();
  const news = x.news.slice();
  await x.rail.rebuildHead(CIRCLE);
  return { live, reopened: await textNow(), news };
}

async function everyOrder(w, list, opts) {
  const names = new Map([[w.add, 'add'], [w.gone, 'gone'], [w.back, 'back'], [w.other, 'other'], [w.last, 'last']]);
  const seen = {};
  for (const order of orders(list)) {
    const { live, reopened } = await outcome(w, order, opts);
    (seen[`${live}, reopened ${reopened}`] ??= []).push(order.map((s) => names.get(s)).join(' '));
  }
  return seen;
}

const settingsAfter = (w, policy) => [
  { kind: POLICY_UPDATE_KIND, author: 'admin', hash: 'p1', payload: { policy: {}, version: 1, contentUpTo: { items: [], chat: [] } } },
  { kind: POLICY_UPDATE_KIND, author: 'admin', hash: 'p2', payload: { policy, version: 2, contentUpTo: { items: [w.gone.body.hash], chat: [] } } },
];
const changeAtoms = () => allManifests().find((m) => m.app === 'tasks').nouns.task.atoms.filter((a) => !['add', 'list', 'remove'].includes(a));
const off = (atoms) => ({ capabilities: Object.fromEntries(atoms.map((a) => [`tasks ${a} task`, { enabled: false }])) });

describe('a late removal and what followed it', () => {
  it("another member's row under the same id: theirs stands, in every order", async () => {
    const w = await written();
    expect(Object.keys(await everyOrder(w, [w.add, w.gone, w.back]))).toEqual(['again, reopened again']);
  }, 60_000);

  it('the same with a link that is missing until later', async () => {
    const w = await written({ between: true });
    const seen = await everyOrder(w, [w.add, w.gone, w.other, w.back]);
    expect(seen, JSON.stringify(seen)).toEqual({ 'again, reopened again': expect.any(Array) });
  }, 120_000);

  for (const whose of [true, false]) {
    it(`adding switched off after the removal: the row is gone, in every order (makers judged: ${whose})`, async () => {
      const w = await written();
      const seen = await everyOrder(w, [w.add, w.gone, w.back], { whose, policies: settingsAfter(w, off(['add'])) });
      expect(seen, JSON.stringify(seen)).toEqual({ 'null, reopened null': expect.any(Array) });
    }, 60_000);

    it(`changing switched off after the removal: a new row still stands, in every order (makers judged: ${whose})`, async () => {
      const w = await written();
      const seen = await everyOrder(w, [w.add, w.gone, w.back], { whose, policies: settingsAfter(w, off(changeAtoms())) });
      expect(seen, JSON.stringify(seen)).toEqual({ 'again, reopened again': expect.any(Array) });
    }, 60_000);
  }

  it('adding switched off, a link missing until later: gone, in every order', async () => {
    const w = await written({ between: true });
    const seen = await everyOrder(w, [w.add, w.gone, w.other, w.back], { policies: settingsAfter(w, off(['add'])) });
    expect(seen, JSON.stringify(seen)).toEqual({ 'null, reopened null': expect.any(Array) });
  }, 120_000);

  it('a row written again and changed after that: the last wording stands, in every order', async () => {
    const w = await written({ twice: true });
    const seen = await everyOrder(w, [w.add, w.gone, w.back, w.last]);
    expect(seen, JSON.stringify(seen)).toEqual({ 'last, reopened last': expect.any(Array) });
  }, 120_000);

  it('a change by a member who never saw the removal, landed after the row was put back, outlives the late removal', async () => {
    const w = await written({ by: 'webid:ada', unaware: true });
    const opts = { whose: false };
    expect(await outcome(w, [w.add, w.gone, w.back, w.beside], opts)).toMatchObject({ live: 'beside', reopened: 'beside' });
    expect(await outcome(w, [w.add, w.back, w.beside, w.gone], opts)).toMatchObject({ live: 'beside', reopened: 'beside' });
  }, 60_000);

  it('what listens to the list hears of it once, and nothing when the maker had already put the row back', async () => {
    const mals = await written();
    expect((await outcome(mals, [mals.add, mals.back, mals.gone])).news).toEqual(['put adas', 'put again']);
    const own = await written({ by: 'webid:ada' });
    expect((await outcome(own, [own.add, own.back, own.gone])).news).toEqual(['put adas', 'put again']);
  }, 60_000);
});
