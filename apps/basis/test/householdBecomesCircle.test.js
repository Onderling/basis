/**
 * The household becomes a circle with an id of its own. A circle id is the scope key on every device, so two households
 * both called `household` would MERGE on the phone of a person who is in both: the id is minted from the bot's founding
 * (`house-<hex>`) at its first boot, and kept in its vault before anything uses it. A household exported from one box
 * lands under the minted id of the box it is restored on.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { VaultNodeFs } from '@onderling/vault';
import { foundingGivesId } from '@onderling/core';
import { createRealHouseholdAgent } from '../src/core/agent/realAgent.js';
import { ensureHouseholdLists } from '../src/v2/householdTemplate.js';
import { botOpLevel, botRoleAllows } from '../src/v2/botOpMap.js';
import { HOUSEHOLD_BOT_STORE_OPTS } from '../src/v2/householdBotStore.js';
import { createHouseholdInApp } from '../src/v2/householdInApp.js';
import { exportFromHost, importHousehold } from '../src/v2/householdExport.js';

const NAMES = { 'circle.lists.template.shopping': 'Boodschappen', 'circle.lists.template.chores': 'Klusjes', 'circle.lists.template.repairs': 'Reparaties', 'circle.lists.template.schedule': 'Agenda' };
const t = (k, p) => NAMES[k] ?? (p ? `${k} ${JSON.stringify(p)}` : k);

const HOUSE_ID = /^house-[0-9a-f]+$/;

const dirs = [];
const agents = [];
afterAll(async () => {
  for (const a of agents) await a?.stop?.().catch(() => {});
  for (const d of dirs) await rm(d, { recursive: true, force: true }).catch(() => {});
});

async function boxDir() {
  const dir = await mkdtemp(path.join(tmpdir(), 'household-circle-'));
  dirs.push(dir);
  await writeFile(path.join(dir, 'vault.passphrase'), randomBytes(32).toString('base64url'), { mode: 0o600 });
  return dir;
}
async function boot(dir, storeOpts) {
  const { readFile } = await import('node:fs/promises');
  const pass = await readFile(path.join(dir, 'vault.passphrase'), 'utf8');
  const agent = await createRealHouseholdAgent({
    ownerRootVault: new VaultNodeFs(path.join(dir, 'vault.json'), pass),
    chatVault: new VaultNodeFs(path.join(dir, 'chat-vault.json'), pass),
    householdPersistDb: { path: path.join(dir, 'household-items.json') },
    seedDemoData: false, seedHousehold: false,
    ...storeOpts, doorOpLevel: botOpLevel, doorRoleAllows: botRoleAllows, t,
  });
  agents.push(agent);
  return agent;
}

describe('the household circle id', () => {
  it('is minted at the first boot and kept: the same box the same id, two boxes two ids', async () => {
    const dir = await boxDir();
    const first = await boot(dir, HOUSEHOLD_BOT_STORE_OPTS);
    expect(first.householdCircleId).toMatch(HOUSE_ID);
    await first.stop?.().catch(() => {});
    const again = await boot(dir, HOUSEHOLD_BOT_STORE_OPTS);
    expect(again.householdCircleId).toBe(first.householdCircleId);
    const other = await boot(await boxDir(), HOUSEHOLD_BOT_STORE_OPTS);
    expect(other.householdCircleId).toMatch(HOUSE_ID);
    expect(other.householdCircleId).not.toBe(first.householdCircleId);
  }, 120_000);

  it('a box stopped between the boot that minted it and the first invite founds ONE circle, under the kept id, and its creation gives that id', async () => {
    const dir = await boxDir();
    const first = await boot(dir, HOUSEHOLD_BOT_STORE_OPTS);
    const id = first.householdCircleId;
    await first.stop?.().catch(() => {});   // the crash: no circle yet, the id already kept (sealed in its vault)

    const bot = await boot(dir, HOUSEHOLD_BOT_STORE_OPTS);
    expect(bot.householdCircleId).toBe(id);
    const self = bot.identity?.chat?.pubKey;
    const inApp = createHouseholdInApp({ callSkill: (a, o, x) => bot.callSkill(a, o, x), circleId: id, selfWebid: self, name: () => 'Thuis' });
    expect(await inApp.ensureCircle()).toEqual({ created: true });
    expect(await inApp.ensureCircle()).toEqual({ created: false });
    const mine = ((await bot.callSkill('pinboard', 'listMyCircles', {}))?.circles ?? []).map((c) => (typeof c === 'string' ? c : c?.groupId ?? c?.id));
    expect(mine.filter((c) => HOUSE_ID.test(c))).toEqual([id]);
    // the creation says the founding the id was minted from: the nonce held again from the vault, not a new one
    const row = ((await bot.callSkill('pinboard', 'listGroupMembers', { groupId: id }))?.members ?? []).find((m) => m?.webid === self);
    expect(typeof row?.ceremonyNonce, `the founder's row carries the creation's nonce: ${JSON.stringify(row)}`).toBe('string');
    expect(foundingGivesId(id, { founder: self, commitment: row.ceremonyCommitment, personKey: row.personKey, nonce: row.ceremonyNonce }), 'its facts give the kept id').toBe(true);
  }, 120_000);
});

describe('a household restored on another box', () => {
  it('lands under the minted id of the box it is restored on', async () => {
    const old = await boot(await boxDir(), HOUSEHOLD_BOT_STORE_OPTS);
    await ensureHouseholdLists({ callSkill: (a, o, x) => old.callSkill(a, o, x), t });
    await old.callSkill('lists', 'addToList', { list: 'Boodschappen', text: 'appels' });
    const file = await exportFromHost({ items: old.householdItems, people: async () => [], params: async () => [] });

    const fresh = await boot(await boxDir(), HOUSEHOLD_BOT_STORE_OPTS);
    expect(fresh.householdCircleId).toMatch(HOUSE_ID);
    expect(fresh.householdCircleId).not.toBe(old.householdCircleId);
    const r = await importHousehold(file, { call: (a, o, x, c) => fresh.callSkill(a, o, x, c) });
    expect(r.ok, JSON.stringify(r)).not.toBe(false);
    expect((await fresh.householdItems()).map((i) => i.text)).toContain('appels');
    expect((await fresh.callSkill('lists', 'listEntries', { list: 'Boodschappen' })).items.map((i) => i.label)).toContain('appels');
  }, 120_000);
});
