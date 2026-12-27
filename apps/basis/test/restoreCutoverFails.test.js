/**
 * A RESTORE WHOSE CUTOVER FAILS KEEPS NO ROOT (decision 2026-12-05, "A restored device does not keep the recovery
 * phrase"). A phrase ceremony ends with the key door holding this device's delegation seed, never the root. When that
 * last step failed, the ceremony used to write the ROOT into the key door and answer ok: the device kept the seed behind
 * the words, could show them again, and nobody was told. Now the ceremony answers that it did not finish, and the device
 * is left as it was before: its key door, its custody note and the notes for the next start.
 */
import { describe, it, expect } from 'vitest';
import { VaultMemory, RootKeyStoreVault, RootKeyStoreMemory } from '@onderling/vault';
import { Bootstrap } from '@onderling/core';
import { restoreOwnerRoot, RESTORE_PENDING_KEY } from '../src/core/agent/ownerRootRestore.js';
import { CUSTODY_MODE_KEY } from '../src/core/agent/ownerRootCustody.js';
import { FORGET_PENDING_KEY } from '../src/v2/enrolForgets.js';

const same = (a, b) => !!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]);

/** A marker vault whose custody note cannot be written: the cutover's last write fails. */
function markerRefusingCustody() {
  const v = new VaultMemory();
  const set = v.set.bind(v);
  v.set = async (k, val) => { if (k === CUSTODY_MODE_KEY) throw new Error('storage full'); return set(k, val); };
  return v;
}

describe('a restore whose cutover fails', () => {
  it('a first-run restore: answers not ok, and the key door holds no root', async () => {
    const { mnemonic } = Bootstrap.create();
    const root = Bootstrap.fromMnemonic(mnemonic);
    const markerVault = markerRefusingCustody();
    const rootKeyStore = new RootKeyStoreMemory();
    const r = await restoreOwnerRoot({ mnemonic, rootKeyStore, chatVault: new VaultMemory(), markerVault });
    expect(r.ok, `a failed cutover answered ok: ${JSON.stringify(r)}`).toBe(false);
    expect(r.code).toBe('cutover');
    const door = await rootKeyStore.getSeed();
    expect(same(door, root.secret), 'the key door kept the root').toBe(false);
    expect(door, 'the key door kept a seed this device had not before').toBe(null);
    expect(await markerVault.get(RESTORE_PENDING_KEY), 'the next start would finish a restore that did not happen').toBe(null);
    expect(await markerVault.get(FORGET_PENDING_KEY), 'the next start would forget this device\'s self').toBe(null);
  });

  it('a device that already had a self: its key door and custody note are put back', async () => {
    const markerVault = markerRefusingCustody();
    const rootKeyStore = new RootKeyStoreVault({ vault: markerVault });
    const before = { secret: crypto.getRandomValues(new Uint8Array(32)) };   // the seed the door held before
    await rootKeyStore.setSeed(before.secret);
    const { mnemonic } = Bootstrap.create();
    const r = await restoreOwnerRoot({ mnemonic, rootKeyStore, chatVault: new VaultMemory(), markerVault, throwawayCircleIds: ['c-1'] });
    expect(r.ok).toBe(false);
    expect(same(await rootKeyStore.getSeed(), before.secret), 'the previous key door is not back').toBe(true);
    expect(same(await rootKeyStore.getSeed(), Bootstrap.fromMnemonic(mnemonic).secret), 'the key door kept the restored root').toBe(false);
    expect(await markerVault.get(CUSTODY_MODE_KEY)).toBe(null);
    expect(await markerVault.get(FORGET_PENDING_KEY)).toBe(null);
  });

  it('the cutover that works is unchanged: delegation custody, no root in the door', async () => {
    const markerVault = new VaultMemory();
    const rootKeyStore = new RootKeyStoreVault({ vault: markerVault });
    const { mnemonic } = Bootstrap.create();
    const r = await restoreOwnerRoot({ mnemonic, rootKeyStore, chatVault: new VaultMemory(), markerVault });
    expect(r).toMatchObject({ ok: true, custody: 'delegation' });
    expect(same(await rootKeyStore.getSeed(), Bootstrap.fromMnemonic(mnemonic).secret)).toBe(false);
    expect(await markerVault.get(RESTORE_PENDING_KEY)).not.toBe(null);
  });
});
