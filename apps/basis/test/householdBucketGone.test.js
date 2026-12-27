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
import { encodeGenericOpId } from '@onderling/app-manifest';
import { createOwnDevicesStore } from '../src/v2/ownDevicesStore.js';
import { moveHouseholdBucketOnce, BUCKET_MOVED_KEY, CIRCLE_REQUIRED } from '../src/v2/householdBucketGone.js';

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
async function boot(dir) {
  const agent = await createRealHouseholdAgent({ ...(await vaults(dir)), householdPersistDb: { path: path.join(dir, 'household-items.json') } });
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
  it('moves once into the own store at the next start, and the bucket is gone', async () => {
    const dir = await deviceDir();
    const first = await boot(dir);
    // an older version wrote here when a call named no circle; naming the old id is the one way left to write it
    await first.callSkill('household', encodeGenericOpId('household', 'add', 'note'), { circleId: 'household', body: 'de sleutel ligt onder de mat' });
    await first.callSkill('lists', 'createList', { circleId: 'household', text: 'Klusjes' });
    await first.callSkill('household', 'addItem', { circleId: 'household', type: 'shopping', text: 'melk' });
    await saved(dir);
    await first.stop?.().catch(() => {});
    // the start that wrote it already holds the mark (its bucket was empty then): take it away, as a device on an older
    // version never had it
    await (await vaults(dir)).ownerRootVault.set(BUCKET_MOVED_KEY, '');
    const second = await boot(dir);
    // the note and the list move; a shopping row is a type the own store does not take: it stays behind, said
    expect(second.householdBucketMove).toMatchObject({ ran: true, moved: 2, refused: 1 });
    const own = ((await (await second.ownStore()).list()) ?? []);
    expect(own.filter((i) => i.type === 'note').map((i) => i.body)).toEqual(['de sleutel ligt onder de mat']);
    expect(own.filter((i) => i.type === 'list').map((i) => i.text)).toEqual(['Klusjes']);
    const left = await second.callSkill('household', 'listOpenItems', { circleId: 'household' });
    expect((left?.items ?? []).map((i) => i.text ?? i.label)).toEqual(['melk']);
    await saved(dir);
    await second.stop?.().catch(() => {});
    const third = await boot(dir);
    expect(third.householdBucketMove).toMatchObject({ ran: false });
  }, 90_000);

  it('a bucket the own store takes whole goes whole', async () => {
    const stores = createCircleStores({ dataSource: memoryDataSource(), registry: { validate: () => ({ ok: true }) } });
    await stores.getStore('household').put({ id: 'n1', type: 'note', body: 'melk' }, { by: 'pk-me' });
    const own = createOwnDevicesStore();
    const markerVault = { get: async () => null, set: async () => {} };
    const forgotLog = [];
    const r = await moveHouseholdBucketOnce({ stores, ownStore: async () => own, markerVault, forgetLog: (id) => forgotLog.push(id), logger: { info: () => {}, warn: () => {} } });
    expect(r).toEqual({ ran: true, moved: 1, refused: 0, dropped: 0 });
    expect(await stores.count('household')).toBe(0);
    expect(forgotLog).toEqual(['household']);
  });

  it('the move keeps ids and makers, drops demo copies, leaves what the own store refused, and runs once', async () => {
    const stores = createCircleStores({ dataSource: memoryDataSource(), registry: { validate: () => ({ ok: true }) } });
    const bucket = stores.getStore('household');
    await bucket.put({ id: 'a1', type: 'note', body: 'melk' }, { by: 'pk-me' });
    await bucket.put({ id: 'demo', type: 'note', text: 'Milk' }, { by: 'webid:local-demo-user' });
    await bucket.put({ id: 'bad', type: 'not-a-type', text: 'x' }, { by: 'pk-me' });
    const own = createOwnDevicesStore();
    const marks = new Map();
    const markerVault = { get: async (k) => marks.get(k) ?? null, set: async (k, v) => { marks.set(k, v); } };
    const warned = [];
    const logger = { info: () => {}, warn: (m) => warned.push(m) };
    const r = await moveHouseholdBucketOnce({ stores, ownStore: async () => own, markerVault, isDemo: (i) => i.createdBy === 'webid:local-demo-user', logger });
    expect(r).toEqual({ ran: true, moved: 1, refused: 1, dropped: 1 });
    expect((await own.list()).map((i) => [i.id, i.createdBy])).toEqual([['a1', 'pk-me']]);
    // the refused row stays behind (never dropped unasked); the moved one and the demo copy are gone from it
    expect((await stores.peek('household').list()).map((i) => i.id)).toEqual(['bad']);
    expect(warned.join(' ')).toMatch(/not-a-type/);
    await stores.getStore('household').put({ id: 'late', type: 'note', body: 'y' }, { by: 'pk-me' });
    expect((await moveHouseholdBucketOnce({ stores, ownStore: async () => own, markerVault, logger })).ran).toBe(false);
  });
});
