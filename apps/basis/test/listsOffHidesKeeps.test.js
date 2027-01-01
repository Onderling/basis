/**
 * A circle's lists switch hides its lists and deletes nothing: switching lists off takes the tab away and refuses a
 * tapped write; switching it on again brings every list back whole.
 *
 * @guard lists switched off are hidden and refused, never deleted; switched on again they come back whole
 *
 * Before: lists had no feature in APP_FEATURE, so a circle with lists off still made a list on a tap. Lists made
 * before the switch went off must still be there when an admin switches it back on: off is a view, not a wipe.
 * The real agent and its outer waist; the circle's policy comes from the one reader a shell hands in.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { VaultNodeFs } from '@onderling/vault';
import { createRealHouseholdAgent } from '../src/core/agent/realAgent.js';
import { buildCircleTabs } from '../src/v2/circleTabs.js';

const CIRCLE = 'lists-switch-circle';
const t = (k) => k;
// the circle's views: its tabs, and the kinds inside Items (lists is one)
const tabIds = (policy) => buildCircleTabs(policy, t).flatMap((tab) => [tab.id, ...(tab.kinds ?? []).map((k) => k.id)]);

describe('a circle with lists off hides them and deletes nothing', () => {
  let dir; let agent; let policy = { features: { lists: true } };
  afterAll(async () => { await agent?.stop?.().catch(() => {}); if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {}); });

  it('with lists on, a list and its entry are made', async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'lists-switch-'));
    const pass = randomBytes(32).toString('base64url');
    await writeFile(path.join(dir, 'vault.passphrase'), pass, { mode: 0o600 });
    agent = await createRealHouseholdAgent({
      ownerRootVault: new VaultNodeFs(path.join(dir, 'vault.json'), pass), chatVault: new VaultNodeFs(path.join(dir, 'chat-vault.json'), pass),
      householdPersistDb: { path: path.join(dir, 'household-items.json') }, seedDemoData: false, seedHousehold: false,
      getActiveCircleId: () => CIRCLE,
      circleCapabilityInputs: async (circleId) => (circleId === CIRCLE ? { policy, override: {} } : null),
    });
    expect((await agent.callSkill('lists', 'createList', { circleId: CIRCLE, text: 'Boodschappen' }, { door: 'tap' }))?.ok).toBe(true);
    const add = await agent.callSkill('lists', 'addToList', { circleId: CIRCLE, list: 'Boodschappen', text: 'melk' }, { door: 'tap' });
    expect(add?.ok, JSON.stringify(add)).toBe(true);
    expect(tabIds(policy)).toContain('lists');
  }, 30_000);

  it('switched off: the tab is gone, a tapped write is refused as app-disabled, and the rows stay', async () => {
    const before = (await agent.circleStoreFor(CIRCLE).list()).length;
    policy = { features: { lists: false } };
    expect(tabIds(policy)).not.toContain('lists');
    const r = await agent.callSkill('lists', 'addToList', { circleId: CIRCLE, list: 'Boodschappen', text: 'kaas' }, { door: 'tap' });
    expect(r).toMatchObject({ ok: false, code: 'app-disabled' });
    expect((await agent.circleStoreFor(CIRCLE).list()).length).toBe(before);
  });

  it('switched on again: the tab, the list and its entry are back whole', async () => {
    policy = { features: { lists: true } };
    expect(tabIds(policy)).toContain('lists');
    const read = await agent.callSkill('lists', 'listEntries', { circleId: CIRCLE, list: 'Boodschappen' }, { door: 'tap' });
    expect(read?.ok, JSON.stringify(read)).toBe(true);
    expect(JSON.stringify(read)).toContain('melk');
    expect(JSON.stringify(read)).not.toContain('kaas');
  });
});
