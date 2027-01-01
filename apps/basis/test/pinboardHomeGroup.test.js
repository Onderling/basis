/**
 * Pinboard's old home group is gone. basis handed the pinboard substrate a group nobody joined ('cc-default-circle'):
 * a post or a group op that named no circle landed there or acted on it. Now the substrate's home group is the person's
 * own store, a pinboard op that makes something in a circle or acts on a group is refused with `circle-required` when it
 * names no circle, and what an older version put in the old group moves once into the own store at the next start
 * (the same move the old 'household' bucket got; decided by precedent 2026-12-31).
 */
import { describe, it, expect, afterAll } from 'vitest';
import { mkdtemp, rm, writeFile, readFile, stat } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { VaultNodeFs } from '@onderling/vault';
import { createCircleStores, memoryDataSource } from '@onderling/item-store';
import { createRealHouseholdAgent } from '../src/core/agent/realAgent.js';
import { tEn } from './support/bundleTranslator.js';
import { createOwnDevicesStore } from '../src/v2/ownDevicesStore.js';
import { CIRCLE_REQUIRED } from '../src/v2/householdBucketGone.js';
import { movePinboardHomeGroupOnce, RETIRED_HOME_GROUP_ID, HOME_GROUP_MOVED_KEY, PINBOARD_HOME_GROUP } from '../src/v2/pinboardHomeGroup.js';

const dirs = [];
const agents = [];
afterAll(async () => {
  for (const a of agents) await a?.stop?.().catch(() => {});
  for (const d of dirs) await rm(d, { recursive: true, force: true }).catch(() => {});
});
async function deviceDir() {
  const dir = await mkdtemp(path.join(tmpdir(), 'pinboard-home-'));
  dirs.push(dir);
  await writeFile(path.join(dir, 'vault.passphrase'), randomBytes(32).toString('base64url'), { mode: 0o600 });
  return dir;
}
const vaults = async (dir) => {
  const pass = await readFile(path.join(dir, 'vault.passphrase'), 'utf8');
  return { ownerRootVault: new VaultNodeFs(path.join(dir, 'vault.json'), pass), chatVault: new VaultNodeFs(path.join(dir, 'chat-vault.json'), pass) };
};
async function boot(dir) {
  const agent = await createRealHouseholdAgent({ ...(await vaults(dir)), householdPersistDb: { path: path.join(dir, 'household-items.json') }, t: tEn });
  agents.push(agent);
  return agent;
}
async function saved(dir) {
  let last = null; let same = 0;
  for (let i = 0; i < 100 && same < 4; i += 1) {
    const now = await stat(path.join(dir, 'household-items.json')).then((s) => `${s.size}:${s.mtimeMs}`).catch(() => null);
    same = now === last ? same + 1 : 0;
    last = now;
    await new Promise((r) => setTimeout(r, 250));
  }
}

describe('a pinboard op that names no circle, with none open', () => {
  it('a post, an announcement and every group op are refused with circle-required', async () => {
    const agent = await createRealHouseholdAgent({ t: tEn });
    agents.push(agent);
    for (const [op, args] of [
      ['postRequest', { text: 'wie leent me een ladder', kind: 'request' }],
      ['postAnnouncement', { text: 'straatfeest zaterdag' }],
      ['getGroupRules', {}], ['editGroupRules', { rules: 'x' }], ['removeMember', { webid: 'webid:x' }],
      ['leaveGroup', { confirm: true }], ['getCurrentGroup', {}],
    ]) {
      const r = await agent.callSkill('pinboard', op, args);
      expect(r?.code, `${op}: ${JSON.stringify(r)}`).toBe(CIRCLE_REQUIRED);
      expect(r?.ok).toBe(false);
    }
    expect(JSON.stringify(await agent.callSkill('pinboard', 'listOpenRequests', {}))).not.toContain('ladder');
  }, 60_000);

  it('the profile names no group nobody joined', async () => {
    const agent = await createRealHouseholdAgent({ t: tEn });
    agents.push(agent);
    const r = await agent.callSkill('pinboard', 'getPinboardProfile', {});
    expect(JSON.stringify(r ?? null)).not.toContain(RETIRED_HOME_GROUP_ID);
  }, 60_000);
});

describe('what an older version put in the old home group', () => {
  it('moves once into the own store at the next start: the post keeps its id and its type, the group is gone', async () => {
    const dir = await deviceDir();
    const first = await boot(dir);
    // an older version wrote here when a post named no circle; naming the old id is the one way left to write it
    const made = await first.callSkill('pinboard', 'postRequest', { text: 'wie leent me een ladder', kind: 'request', groupId: RETIRED_HOME_GROUP_ID });
    const postId = made?.itemId ?? made?.id ?? made?.item?.id;
    expect(postId, JSON.stringify(made)).toBeTruthy();
    expect(await first.circleStoreFor(RETIRED_HOME_GROUP_ID).get(postId)).toBeTruthy();
    await saved(dir);
    await first.stop?.().catch(() => {});
    await (await vaults(dir)).ownerRootVault.set(HOME_GROUP_MOVED_KEY, '');

    const second = await boot(dir);
    expect(second.pinboardHomeGroupMove).toMatchObject({ ran: true, refused: 0 });
    const own = (await (await second.ownStore()).list()) ?? [];
    const moved = own.find((i) => i.id === postId);
    expect(moved, JSON.stringify(own.map((i) => [i.id, i.type]))).toBeTruthy();
    expect(moved.type).toBe('request');
    expect(JSON.stringify(moved)).toContain('ladder');
    expect(await second.circleStoreFor(RETIRED_HOME_GROUP_ID).get(postId).catch(() => null)).toBeFalsy();
    await saved(dir);
    await second.stop?.().catch(() => {});
    const third = await boot(dir);
    expect(third.pinboardHomeGroupMove).toMatchObject({ ran: false });
  }, 120_000);

  it('the old group\'s own bookkeeping goes with it, a post moves, the mark is set, and it runs once', async () => {
    const stores = createCircleStores({ dataSource: memoryDataSource(), registry: { validate: () => ({ ok: true }) } });
    const group = stores.getStore(RETIRED_HOME_GROUP_ID);
    await group.put({ id: 'n1', type: 'note', body: 'de ladder staat in de schuur' }, { by: 'pk-me' });
    await group.put({ id: 'tr1', type: 'membership-redemption', groupId: RETIRED_HOME_GROUP_ID }, { by: 'pk-me' });
    await group.put({ id: 'rh1', type: 'group-rules', groupId: RETIRED_HOME_GROUP_ID }, { by: 'pk-me' });
    const own = createOwnDevicesStore();
    const marks = new Map();
    const markerVault = { get: async (k) => marks.get(k) ?? null, set: async (k, v) => { marks.set(k, v); } };
    const quiet = { info: () => {}, warn: () => {} };
    const r = await movePinboardHomeGroupOnce({ stores, ownStore: async () => own, markerVault, self: 'pk-self', logger: quiet });
    expect(r).toEqual({ ran: true, moved: 1, listed: 0, refused: 0, dropped: 2 });
    expect((await own.list()).map((i) => i.id)).toEqual(['n1']);
    expect(await stores.count(RETIRED_HOME_GROUP_ID)).toBe(0);
    expect(marks.get(HOME_GROUP_MOVED_KEY)).toBeTruthy();
    expect((await movePinboardHomeGroupOnce({ stores, ownStore: async () => own, markerVault, logger: quiet })).ran).toBe(false);
  });

  it('the substrate\'s home group is the own store', () => {
    expect(PINBOARD_HOME_GROUP).toBe('own-devices');
  });
});
