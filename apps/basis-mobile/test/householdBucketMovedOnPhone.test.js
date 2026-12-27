/**
 * The phone, booted the way the app boots it (`bootAgentBundle`, the real agent): a shopping row an older version left
 * in the old 'household' bucket is, after the next start, an entry of the person's "My things" list in their own store
 * (the shared move, `householdBucketGone.js`, reached through the phone's own composition).
 */
import { describe, it, expect, afterAll } from 'vitest';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { bootAgentBundle } from '../src/core/agentBundle.js';
import { t, initLocalisation } from '../src/core/localisation.js';
import { BUCKET_MOVED_KEY } from '../../basis/src/v2/householdBucketGone.js';
import { OWN_DEVICES_SCOPE } from '../../basis/src/v2/grantsManifest.js';

const dirs = [];
afterAll(async () => { for (const d of dirs) await rm(d, { recursive: true, force: true }).catch(() => {}); });

/** The household file saves on a timer: wait until it has stopped changing, as a restart comes after the last save. */
async function saved(file) {
  let last = null; let same = 0;
  for (let i = 0; i < 100 && same < 4; i += 1) {
    const now = await stat(file).then((s) => `${s.size}:${s.mtimeMs}`).catch(() => null);
    same = now === last ? same + 1 : 0;
    last = now;
    await new Promise((r) => setTimeout(r, 250));
  }
}

describe('the phone moves the old bucket into "My things"', () => {
  it('a shopping row left in the bucket is an entry of the personal list after the next start', { timeout: 120_000 }, async () => {
    await initLocalisation({ lng: 'en' });
    const { VaultMemory } = await import('@onderling/vault');
    const dir = await mkdtemp(path.join(tmpdir(), 'phone-bucket-'));
    dirs.push(dir);
    const file = path.join(dir, 'household.json');
    const vaults = { chatVault: new VaultMemory(), hostVault: new VaultMemory(), ownerRootVault: new VaultMemory() };
    const boot = () => bootAgentBundle({ ...vaults, householdPersistDb: { path: file }, t });

    const older = await boot();
    // an older version wrote here when a call named no circle; naming the old id is the one way left to write it
    expect((await older.callSkill('household', 'addItem', { circleId: 'household', type: 'shopping', text: 'melk' }))?.ok).not.toBe(false);
    await saved(file);
    await older.dispose();
    // the start that wrote it already holds the mark (its bucket was empty then): a phone on an older version never had it
    await vaults.ownerRootVault.set(BUCKET_MOVED_KEY, '');

    const next = await boot();
    const entries = await next.callSkill('lists', 'listEntries', { circleId: OWN_DEVICES_SCOPE, list: 'My things' });
    expect(entries?.ok, JSON.stringify(entries)).toBe(true);
    expect(entries.items.map((i) => i.label)).toEqual(['melk']);
    expect((await next.callSkill('household', 'listOpenItems', { circleId: 'household' }))?.items ?? []).toEqual([]);
    await next.dispose();
  });
});
