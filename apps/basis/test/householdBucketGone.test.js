/**
 * The old 'household' bucket is gone. An op that names no circle, with no circle open, was written into a store that
 * belongs to no circle (and carried to the general persona's other devices); it is refused now, with one code and one
 * line. A noun declared for the person's own place (a note) lands in their own store instead. And what an older version
 * left in the bucket moves once into the own store at the next start (Frits 2026-12-27, "ok yes move").
 */
import { describe, it, expect, afterAll } from 'vitest';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { VaultNodeFs } from '@onderling/vault';
import { createCircleStores, memoryDataSource } from '@onderling/item-store';
import { createRealHouseholdAgent } from '../src/core/agent/realAgent.js';
import { tEn } from './support/bundleTranslator.js';
import { encodeGenericOpId } from '@onderling/app-manifest';
import { createOwnDevicesStore, lazyOwnStore } from '../src/v2/ownDevicesStore.js';
import { OWN_DEVICES_SCOPE } from '../src/v2/grantsManifest.js';
import { moveHouseholdBucketOnce, BUCKET_MOVED_KEY, CIRCLE_REQUIRED, PERSONAL_LIST_ID } from '../src/v2/householdBucketGone.js';

const dirs = [];
const agents = [];
afterAll(async () => {
  for (const a of agents) await a?.stop?.().catch(() => {});
  for (const d of dirs) await rm(d, { recursive: true, force: true }).catch(() => {});
});

async function deviceDir() {
  const dir = await mkdtemp(path.join(tmpdir(), 'household-bucket-'));
  dirs.push(dir);
  await writeFile(path.join(dir, 'vault.passphrase'), randomBytes(32).toString('base64url'), { mode: 0o600 });
  return dir;
}
const vaults = async (dir) => {
  const pass = await readFile(path.join(dir, 'vault.passphrase'), 'utf8');
  return { ownerRootVault: new VaultNodeFs(path.join(dir, 'vault.json'), pass), chatVault: new VaultNodeFs(path.join(dir, 'chat-vault.json'), pass) };
};
async function boot(dir, extra = {}) {
  const agent = await createRealHouseholdAgent({ ...(await vaults(dir)), householdPersistDb: { path: path.join(dir, 'household-items.json') }, t: tEn, ...extra });
  agents.push(agent);
  return agent;
}
/** The store saves on a timer: wait until its file has stopped changing, as a restart comes after the last save. */
async function saved(dir) {
  const { stat } = await import('node:fs/promises');
  let last = null; let same = 0;
  for (let i = 0; i < 100 && same < 4; i += 1) {
    const now = await stat(path.join(dir, 'household-items.json')).then((s) => `${s.size}:${s.mtimeMs}`).catch(() => null);
    same = now === last ? same + 1 : 0;
    last = now;
    await new Promise((r) => setTimeout(r, 250));
  }
}

describe('an op that names no circle, with none open', () => {
  it('is refused with circle-required, and nothing is written anywhere', async () => {
    const agent = await createRealHouseholdAgent({});
    agents.push(agent);
    const r = await agent.callSkill('household', 'addItem', { type: 'shopping', text: 'melk' });
    expect(r?.ok).toBe(false);
    expect(r?.code).toBe(CIRCLE_REQUIRED);
    expect(typeof r?.error).toBe('string');
    const listed = await agent.callSkill('household', 'listOpenItems', {});
    expect(listed?.code).toBe(CIRCLE_REQUIRED);
    expect(await agent.state()).toEqual([]);
    expect(((await (await agent.ownStore()).list()) ?? []).filter((i) => i.type === 'shopping')).toEqual([]);
  }, 30_000);

  it('a noun declared for the own place (a note) lands in the person\'s own store', async () => {
    const agent = await createRealHouseholdAgent({});
    agents.push(agent);
    const r = await agent.callSkill('household', encodeGenericOpId('household', 'add', 'note'), { body: 'de sleutel ligt onder de mat' });
    expect(r?.ok).not.toBe(false);
    const own = ((await (await agent.ownStore()).list()) ?? []).filter((i) => i.type === 'note');
    expect(own.map((i) => i.body)).toEqual(['de sleutel ligt onder de mat']);
  }, 30_000);

  it('a door\'s call that names no circle is refused, even for an own-place noun', async () => {
    const agent = await createRealHouseholdAgent({});
    agents.push(agent);
    const r = await agent.callSkill('household', encodeGenericOpId('household', 'add', 'note'), { body: 'x' }, { caller: 'webid:someone' });
    expect(r?.ok).toBe(false);
  }, 30_000);

  it('an op that names a circle still writes there', async () => {
    const agent = await createRealHouseholdAgent({});
    agents.push(agent);
    const r = await agent.callSkill('household', 'addItem', { circleId: 'c-kitchen', type: 'shopping', text: 'brood' });
    expect(r?.ok).not.toBe(false);
    const listed = await agent.callSkill('household', 'listOpenItems', { circleId: 'c-kitchen' });
    expect((listed?.items ?? []).map((i) => i.text ?? i.label)).toContain('brood');
  }, 30_000);
});

describe('what an older version left in the bucket', () => {
  // an older version wrote here when a call named no circle; naming the old id is the one way left to write it
  async function olderVersionWrote(dir, extra) {
    const first = await boot(dir, extra);
    await first.callSkill('household', encodeGenericOpId('household', 'add', 'note'), { circleId: 'household', body: 'de sleutel ligt onder de mat' });
    await first.callSkill('lists', 'createList', { circleId: 'household', text: 'Klusjes' });
    await first.callSkill('household', 'addItem', { circleId: 'household', type: 'shopping', text: 'melk' });
    await first.callSkill('household', 'addItem', { circleId: 'household', type: 'errand', text: 'pakje posten' });
    await first.callSkill('household', 'markComplete', { circleId: 'household', match: 'pakje' });
    await saved(dir);
    await first.stop?.().catch(() => {});
    // the start that wrote it already holds the mark (its bucket was empty then): take it away, as a device on an older
    // version never had it
    await (await vaults(dir)).ownerRootVault.set(BUCKET_MOVED_KEY, '');
  }
  const personalList = async (agent) => agent.callSkill('lists', 'listEntries', { circleId: OWN_DEVICES_SCOPE, list: 'My things' });
  const doneOf = async (agent) => ((await (await agent.ownStore()).list()) ?? []).filter((i) => i.type === 'list-item' && i.kind === 'errand');

  for (const [shell, extra] of [
    ['a shell (the own store the shell hands in memory)', () => ({})],
    // the box: its own store on a sealed file beside the household file, as bin/device-runner.mjs composes it
    ['the box (the own store on its sealed file)', (dir) => ({ ownStore: lazyOwnStore({ path: path.join(dir, 'own-devices.json') }) })],
  ]) {
    it(`on ${shell}: moves once into the own store at the next start; a household noun becomes an item of the personal list`, async () => {
      const dir = await deviceDir();
      await olderVersionWrote(dir, extra(dir));
      const second = await boot(dir, extra(dir));
      expect(second.householdBucketMove).toMatchObject({ ran: true, moved: 4, listed: 2, refused: 0 });
      const own = ((await (await second.ownStore()).list()) ?? []);
      expect(own.filter((i) => i.type === 'note').map((i) => i.body)).toEqual(['de sleutel ligt onder de mat']);
      expect(own.filter((i) => i.type === 'list').map((i) => i.text).sort()).toEqual(['Klusjes', 'My things']);
      // the shopping row is an open entry of the personal list, its old noun only as its kind; the errand kept its done
      const entries = await personalList(second);
      expect(entries?.ok, JSON.stringify(entries)).toBe(true);
      // an own list keeps a done entry until it is taken off (decision 2026-11-16), marked done
      expect(entries.items.map((i) => i.label)).toEqual(['melk', expect.stringMatching(/^pakje posten .*done/)]);
      const errand = await doneOf(second);
      expect(errand.map((i) => [i.text, !!i.completedAt])).toEqual([['pakje posten', true]]);
      // nothing stays behind: the bucket is gone
      const left = await second.callSkill('household', 'listOpenItems', { circleId: 'household' });
      expect(left?.items ?? []).toEqual([]);
      await saved(dir);
      await second.stop?.().catch(() => {});
      const third = await boot(dir, extra(dir));
      expect(third.householdBucketMove).toMatchObject({ ran: false });
      if (extra(dir).ownStore) expect((await personalList(third)).items.map((i) => i.label)[0]).toBe('melk');
    }, 120_000);
  }

  it('a bucket the own store takes goes whole', async () => {
    const stores = createCircleStores({ dataSource: memoryDataSource(), registry: { validate: () => ({ ok: true }) } });
    await stores.getStore('household').put({ id: 'n1', type: 'note', body: 'melk' }, { by: 'pk-me' });
    const own = createOwnDevicesStore();
    const markerVault = { get: async () => null, set: async () => {} };
    const forgotLog = [];
    const r = await moveHouseholdBucketOnce({ stores, ownStore: async () => own, markerVault, forgetLog: (id) => forgotLog.push(id), logger: { info: () => {}, warn: () => {} } });
    expect(r).toEqual({ ran: true, moved: 1, listed: 0, refused: 0, dropped: 0 });
    expect(await stores.count('household')).toBe(0);
    expect(forgotLog).toEqual(['household']);
  });

  it('the move keeps ids, moves as the acting self with the maker kept, drops demo copies, and runs once', async () => {
    const stores = createCircleStores({ dataSource: memoryDataSource(), registry: { validate: () => ({ ok: true }) } });
    const bucket = stores.getStore('household');
    await bucket.put({ id: 'a1', type: 'note', body: 'melk' }, { by: 'pk-other' });
    await bucket.put({ id: 'demo', type: 'note', text: 'Milk' }, { by: 'webid:local-demo-user' });
    await bucket.put({ id: 's1', type: 'shopping', text: 'brood', dueAt: '2026-12-28T09:00:00.000Z' }, { by: 'pk-me' });
    const own = createOwnDevicesStore();
    const marks = new Map();
    const markerVault = { get: async (k) => marks.get(k) ?? null, set: async (k, v) => { marks.set(k, v); } };
    const logger = { info: () => {}, warn: () => {} };
    const r = await moveHouseholdBucketOnce({ stores, ownStore: async () => own, markerVault, self: 'pk-self', listName: 'Mijn dingen', isDemo: (i) => i.createdBy === 'webid:local-demo-user', logger });
    expect(r).toEqual({ ran: true, moved: 2, listed: 1, refused: 0, dropped: 1 });
    const rows = await own.list();
    const list = rows.find((i) => i.type === 'list');
    expect([list.id, list.text, list.createdBy]).toEqual([PERSONAL_LIST_ID, 'Mijn dingen', 'pk-self']);
    const item = rows.find((i) => i.id === 's1');
    expect(item).toMatchObject({ type: 'list-item', text: 'brood', kind: 'shopping', dueAt: '2026-12-28T09:00:00.000Z', createdBy: 'pk-self', madeBy: 'pk-me', completedAt: null });
    expect(item.containedBy).toEqual([list.id]);
    // another person's row does not ride this lane as theirs: it is the acting self's, their name kept as the maker
    expect(rows.find((i) => i.id === 'a1')).toMatchObject({ createdBy: 'pk-self', madeBy: 'pk-other' });
    expect(await stores.count('household')).toBe(0);
    expect(marks.get(BUCKET_MOVED_KEY)).toBeTruthy();
    await stores.getStore('household').put({ id: 'late', type: 'note', body: 'y' }, { by: 'pk-me' });
    expect((await moveHouseholdBucketOnce({ stores, ownStore: async () => own, markerVault, logger })).ran).toBe(false);
  });
});

describe('the move never loses a row, and retries what it could not do', () => {
  const quiet = { info: () => {}, warn: () => {} };
  const marksOf = () => { const m = new Map(); return { m, vault: { get: async (k) => m.get(k) ?? null, set: async (k, v) => { m.set(k, v); } } }; };
  async function bucketWith(rows, { unreadable = 0 } = {}) {
    const ds = memoryDataSource();
    const stores = createCircleStores({ dataSource: ds, registry: { validate: () => ({ ok: true }) } });
    for (const [row, by] of rows) await stores.getStore('household').put(row, { by });
    // a row the list cannot read (a sealed row that does not open reads the same way): it is on the backing all the same
    for (let i = 0; i < unreadable; i += 1) await ds.write(`${stores.rootFor('household')}items/sealed-${i}.json`, 'not a row {');
    return { ds, stores };
  }

  it('a row it cannot read keeps the bucket: what moved leaves it, the unread row stays, no mark', async () => {
    const { stores } = await bucketWith([[{ id: 's1', type: 'shopping', text: 'melk' }, 'pk-me']], { unreadable: 1 });
    const own = createOwnDevicesStore();
    const { m, vault } = marksOf();
    const r = await moveHouseholdBucketOnce({ stores, ownStore: async () => own, markerVault: vault, self: 'pk-self', logger: quiet });
    expect(r).toMatchObject({ ran: true, moved: 1, listed: 1, refused: 0, left: 1 });
    expect(await stores.count('household')).toBe(1);   // the unread row is still there
    expect(((await stores.peek('household').list()) ?? []).map((i) => i.id)).toEqual([]);   // the moved one is not
    expect(m.get(BUCKET_MOVED_KEY)).toBeFalsy();
    // the next start: the moved row is not moved twice, the unread one still waits
    const again = await moveHouseholdBucketOnce({ stores, ownStore: async () => own, markerVault: vault, self: 'pk-self', logger: quiet });
    expect(again).toMatchObject({ ran: true, moved: 0, left: 1 });
    expect((await own.list()).filter((i) => i.type === 'list-item')).toHaveLength(1);
  });

  it('a dictionary row the own store refuses stays, is never turned into a list entry, and sets no mark; the next start retries', async () => {
    const { stores } = await bucketWith([[{ id: 'n1', type: 'note', body: 'sleutel' }, 'pk-me'], [{ id: 's1', type: 'errand', text: '' }, 'pk-me']]);
    const real = createOwnDevicesStore();
    let refuseNotes = true;
    const picky = new Proxy(real, { get: (t, k) => (k === 'put' ? async (item, o) => { if (refuseNotes && item?.type === 'note') throw new Error('refused'); return t.put(item, o); } : (typeof t[k] === 'function' ? t[k].bind(t) : t[k])) });
    const { m, vault } = marksOf();
    const r = await moveHouseholdBucketOnce({ stores, ownStore: async () => picky, markerVault: vault, self: 'pk-self', logger: quiet });
    expect(r).toMatchObject({ ran: true, moved: 1, listed: 1, refused: 1 });
    const ownRows = await real.list();
    expect(ownRows.find((i) => i.id === 'n1')).toBeUndefined();
    // a household noun with no words gets its old noun as its text, so it is not refused
    expect(ownRows.find((i) => i.id === 's1')).toMatchObject({ type: 'list-item', text: 'errand', kind: 'errand' });
    expect(((await stores.peek('household').list()) ?? []).map((i) => i.id)).toEqual(['n1']);
    expect(m.get(BUCKET_MOVED_KEY)).toBeFalsy();
    refuseNotes = false;
    const again = await moveHouseholdBucketOnce({ stores, ownStore: async () => picky, markerVault: vault, self: 'pk-self', logger: quiet });
    expect(again).toMatchObject({ ran: true, moved: 1, refused: 0 });
    expect(await stores.count('household')).toBe(0);
    expect(m.get(BUCKET_MOVED_KEY)).toBeTruthy();
  });

  it('every maker, a persona and an unknown one too, lands in the ONE personal list', async () => {
    const { stores } = await bucketWith([[{ id: 'a', type: 'shopping', text: 'melk' }, 'pk-me'], [{ id: 'b', type: 'repair', text: 'lamp' }, 'pk-werk'], [{ id: 'c', type: 'schedule', text: 'tandarts' }, undefined], [{ id: 'd', type: 'some-old-noun', text: 'x' }, 'pk-other']]);
    const own = createOwnDevicesStore();
    const r = await moveHouseholdBucketOnce({ stores, ownStore: async () => own, markerVault: marksOf().vault, self: 'pk-self', logger: quiet });
    expect(r).toMatchObject({ moved: 4, listed: 4, refused: 0 });
    const rows = await own.list();
    expect(rows.filter((i) => i.type === 'list').map((i) => i.id)).toEqual([PERSONAL_LIST_ID]);
    const entries = rows.filter((i) => i.type === 'list-item');
    expect(entries.every((i) => i.createdBy === 'pk-self' && i.containedBy?.[0] === PERSONAL_LIST_ID)).toBe(true);
    expect(Object.fromEntries(entries.map((i) => [i.id, i.madeBy]))).toEqual({ a: 'pk-me', b: 'pk-werk', c: 'unknown', d: 'pk-other' });
  });

  it('the persona wall: a persona note and a persona shopping row land with the persona, never on the general lane', async () => {
    const { stores } = await bucketWith([[{ id: 'pn', type: 'note', body: 'werk-sleutel' }, 'pk-werk'], [{ id: 'ps', type: 'shopping', text: 'printerpapier' }, 'pk-werk'], [{ id: 'gs', type: 'shopping', text: 'melk' }, 'pk-other']]);
    const own = createOwnDevicesStore();
    const { m, vault } = marksOf();
    const r = await moveHouseholdBucketOnce({ stores, ownStore: async () => own, markerVault: vault, self: 'pk-self', personaSelves: async () => [{ key: 'pk-werk', here: true }], logger: quiet });
    expect(r).toMatchObject({ ran: true, moved: 3, listed: 2, refused: 0 });
    const rows = await own.list();
    expect(rows.find((i) => i.id === 'pn')).toMatchObject({ type: 'note', createdBy: 'pk-werk' });
    const werkList = rows.find((i) => i.type === 'list' && i.createdBy === 'pk-werk');
    expect(werkList).toMatchObject({ id: `${PERSONAL_LIST_ID}:pk-werk`, text: 'My things' });
    expect(rows.find((i) => i.id === 'ps')).toMatchObject({ type: 'list-item', createdBy: 'pk-werk', containedBy: [werkList.id] });
    // the general self's list holds only the other person's row
    const general = rows.filter((i) => i.containedBy?.[0] === PERSONAL_LIST_ID).map((i) => i.id);
    expect(general).toEqual(['gs']);
    expect(rows.filter((i) => i.createdBy === 'pk-self').map((i) => i.id).sort()).toEqual(['gs', PERSONAL_LIST_ID].sort());
    expect(m.get(BUCKET_MOVED_KEY)).toBeTruthy();
  });

  it('a persona that does not run here: its rows wait in the bucket, the rest moves, no mark', async () => {
    const { stores } = await bucketWith([[{ id: 'pn', type: 'note', body: 'werk-sleutel' }, 'pk-werk'], [{ id: 'gs', type: 'shopping', text: 'melk' }, 'pk-other']]);
    const own = createOwnDevicesStore();
    const { m, vault } = marksOf();
    const r = await moveHouseholdBucketOnce({ stores, ownStore: async () => own, markerVault: vault, self: 'pk-self', personaSelves: async () => [{ key: 'pk-werk', here: false }], logger: quiet });
    expect(r).toMatchObject({ ran: true, moved: 1, waiting: 1 });
    expect((await own.list()).find((i) => i.id === 'pn')).toBeUndefined();
    expect(((await stores.peek('household').list()) ?? []).map((i) => i.id)).toEqual(['pn']);
    expect(m.get(BUCKET_MOVED_KEY)).toBeFalsy();
    // the next start, the persona running: it moves, as the persona, and the mark is set
    const again = await moveHouseholdBucketOnce({ stores, ownStore: async () => own, markerVault: vault, self: 'pk-self', personaSelves: async () => [{ key: 'pk-werk', here: true }], logger: quiet });
    expect(again).toMatchObject({ ran: true, moved: 1 });
    expect((await own.list()).find((i) => i.id === 'pn')?.createdBy).toBe('pk-werk');
    expect(m.get(BUCKET_MOVED_KEY)).toBeTruthy();
  });

  it('an own store that fails, or a forget that fails, never throws, never blocks, and sets no mark', async () => {
    const { stores } = await bucketWith([[{ id: 's1', type: 'shopping', text: 'melk' }, 'pk-me']]);
    const { m, vault } = marksOf();
    const r = await moveHouseholdBucketOnce({ stores, ownStore: async () => { throw new Error('disk gone'); }, markerVault: vault, logger: quiet });
    expect(r.ran).toBe(false);
    expect(await stores.count('household')).toBe(1);
    const broken = new Proxy(stores, { get: (t, k) => (k === 'forget' ? async () => { throw new Error('forget failed'); } : t[k]) });
    const r2 = await moveHouseholdBucketOnce({ stores: broken, ownStore: async () => createOwnDevicesStore(), markerVault: vault, logger: quiet });
    expect(r2).toMatchObject({ ran: true, moved: 1 });
    expect(m.get(BUCKET_MOVED_KEY)).toBeFalsy();
  });
});
