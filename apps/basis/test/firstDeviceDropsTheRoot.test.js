/**
 * THE FIRST DEVICE STOPS KEEPING THE ROOT once the person has typed every word of the phrase back
 * (household `confirmOwnerPhrase`): the existing cutover (selfEnrolCutover.js) runs, the next start is a delegation
 * start, and the phrase can no longer be shown on this device. "Check my words" (`restoreOwnerPhrase` checkOnly) says
 * yes to the right words and no to one wrong word, without the root kept. The words are never logged.
 * The reveal asks for the device's own lock code where one is set (`revealOwnerPhrase` lockCode).
 */
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { VaultMemory, RootKeyStoreWebCrypto } from '@onderling/vault';
import { derivePassphraseKey, Bootstrap } from '@onderling/core';
import { createRealHouseholdAgent } from '../src/web/realAgent.js';
import { readCustodyMode } from '../src/core/agent/ownerRootCustody.js';

const boot = (vaults) => createRealHouseholdAgent(vaults);
const words = (m) => m.trim().split(/\s+/);
/** the same phrase with ONE word swapped for another word of the list, at `at` */
const oneWordWrong = (m, at = 5) => {
  const w = words(m);
  const other = words(Bootstrap.create().mnemonic).find((x) => x !== w[at]);
  w[at] = other;
  return w.join(' ');
};

afterEach(() => { vi.restoreAllMocks(); });

describe('the first device confirms the words, and stops keeping the root', () => {
  it('confirmed: the next start is a delegation start, the same person, and the words cannot be shown', async () => {
    const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
    const a = await boot(vaults);
    const { mnemonic } = await a.callSkill('household', 'revealOwnerPhrase', {});
    const me = a.identity.chat.pubKey;
    const r = await a.callSkill('household', 'confirmOwnerPhrase', { mnemonic });
    expect(r).toMatchObject({ ok: true, migrated: true });
    expect((await readCustodyMode(vaults.ownerRootVault))?.mode).toBe('delegation');
    const again = await boot(vaults);
    expect(again.identity.chat.pubKey).toBe(me);
    expect(await again.callSkill('household', 'revealOwnerPhrase', {})).toMatchObject({ ok: false, error: 'phrase-not-stored' });
  });

  it('confirmed: the device keeps everything a phrase ceremony hands — the recovery seal, the person key, its personas', async () => {
    const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
    const a = await boot(vaults);
    const werk = (await a.callSkill('agents', 'createProfile', { name: 'Werk' })).id;
    expect(werk).toMatch(/^p-/);
    const keyOf = (n, pid) => { const k = n.persona(pid).personKey; return k ? { version: k.version, linkKeyPub: k.linkKeyPub, seed: Buffer.from(k.seed).toString('hex') } : null; };
    const before = { general: keyOf(a, 'default'), werk: keyOf(a, werk) };
    const { mnemonic } = await a.callSkill('household', 'revealOwnerPhrase', {});
    expect(await a.callSkill('household', 'confirmOwnerPhrase', { mnemonic })).toMatchObject({ ok: true });
    const again = await boot(vaults);
    // the key a join announces is the one it spoke with before (identity/personKey.js `personKeyAnnouncement` reads it)
    expect(keyOf(again, 'default')).toEqual(before.general);
    expect(keyOf(again, werk)).toEqual(before.werk);
    // the seal opens the recovery file and the registry mirror: without it the device can add no device
    expect((await again.callSkill('household', 'exportRecoveryFile', {}))?.error).not.toBe('no-recovery-seal');
    expect((await again.callSkill('household', 'buildEnrollOffer', {}))?.error).not.toBe('no-recovery-seal');
    expect(again.persona('default').personKey, 'the general persona announces a person key at joins').toBeTruthy();
    expect(again.persona(werk), 'a persona made before the confirm still runs here').toBeTruthy();
    expect(again.persona(werk).personKey).toBeTruthy();
  });

  it('from the confirm on, this running device shows the words no more, and the confirm always asks for a restart', async () => {
    const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
    const a = await boot(vaults);
    const { mnemonic } = await a.callSkill('household', 'revealOwnerPhrase', {});
    // a device in no circle introduces no address: the restart is asked all the same, so the root leaves memory
    expect(await a.callSkill('household', 'confirmOwnerPhrase', { mnemonic })).toMatchObject({ ok: true, reloadRequired: true });
    // the same process, before any restart: refused, no words. The waist's restart state refuses first
    // (restartRequired.js); the ops say phrase-not-stored themselves to any caller past it
    for (const [op, args] of [['revealOwnerPhrase', {}], ['confirmOwnerPhrase', { mnemonic }]]) {
      const r = await a.callSkill('household', op, args);
      expect(r?.ok, op).toBe(false);
      expect(['restart-required', 'phrase-not-stored'], op).toContain(r?.error);
      expect(r?.mnemonic, op).toBeUndefined();
    }
  });

  it('not confirmed: the device keeps the root and still shows the words after a start', async () => {
    const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
    const a = await boot(vaults);
    const { mnemonic } = await a.callSkill('household', 'revealOwnerPhrase', {});
    const again = await boot(vaults);
    expect((await again.callSkill('household', 'revealOwnerPhrase', {})).mnemonic).toBe(mnemonic);
  });

  it('the agent says whether the words are here, without showing them: until they are typed back, never after, never on a restored device', async () => {
    const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
    const a = await boot(vaults);
    const { mnemonic } = await a.callSkill('household', 'revealOwnerPhrase', {});
    expect(a.recoveryWordsHere()).toBe(true);
    await a.callSkill('household', 'confirmOwnerPhrase', { mnemonic });
    expect(a.recoveryWordsHere(), 'typed back, before the restart').toBe(false);
    expect((await boot(vaults)).recoveryWordsHere(), 'typed back, after the restart').toBe(false);
    const other = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
    expect(await (await boot(other)).callSkill('household', 'restoreOwnerPhrase', { mnemonic })).toMatchObject({ ok: true });
    const restored = await boot(other);
    expect(restored.recoveryWordsHere(), 'restored').toBe(false);
    expect(await restored.callSkill('household', 'revealOwnerPhrase', {})).toMatchObject({ error: 'phrase-not-stored' });
  });

  it('one wrong word, or another person\'s phrase: refused, and the root stays', async () => {
    const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
    const a = await boot(vaults);
    const { mnemonic } = await a.callSkill('household', 'revealOwnerPhrase', {});
    const wrong = await a.callSkill('household', 'confirmOwnerPhrase', { mnemonic: oneWordWrong(mnemonic) });
    expect(wrong.ok).toBe(false);
    const another = await a.callSkill('household', 'confirmOwnerPhrase', { mnemonic: Bootstrap.create().mnemonic });
    expect(another).toMatchObject({ ok: false, error: 'not-this-phrase' });
    const again = await boot(vaults);
    expect((await again.callSkill('household', 'revealOwnerPhrase', {})).mnemonic).toBe(mnemonic);
  });

  it('check my words, after the root is gone: yes to the right words, no to one wrong word', async () => {
    const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
    const a = await boot(vaults);
    const { mnemonic } = await a.callSkill('household', 'revealOwnerPhrase', {});
    await a.callSkill('household', 'confirmOwnerPhrase', { mnemonic });
    const again = await boot(vaults);
    expect(await again.callSkill('household', 'restoreOwnerPhrase', { mnemonic, checkOnly: true })).toMatchObject({ ok: true, alreadyYou: true });
    const no = await again.callSkill('household', 'restoreOwnerPhrase', { mnemonic: oneWordWrong(mnemonic, 11), checkOnly: true });
    expect(no.alreadyYou ?? false).toBe(false);
    expect(await again.callSkill('household', 'revealOwnerPhrase', {})).toMatchObject({ ok: false, error: 'phrase-not-stored' });
  });

  it('the words are never written to the console, right or wrong', async () => {
    const seen = [];
    for (const k of ['log', 'info', 'warn', 'error', 'debug']) vi.spyOn(console, k).mockImplementation((...x) => { seen.push(x.map(String).join(' ')); });
    const a = await boot({ ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() });
    const { mnemonic } = await a.callSkill('household', 'revealOwnerPhrase', {});
    const bad = oneWordWrong(mnemonic);
    await a.callSkill('household', 'confirmOwnerPhrase', { mnemonic: bad });
    await a.callSkill('household', 'confirmOwnerPhrase', { mnemonic });
    const said = seen.join('\n');
    expect(said.includes(mnemonic)).toBe(false);
    expect(said.includes(bad)).toBe(false);
    // no run of four of its words either
    const w = words(mnemonic);
    for (let i = 0; i + 4 <= w.length; i += 1) expect(said.includes(w.slice(i, i + 4).join(' '))).toBe(false);
  });
});

describe('the reveal asks for the device\'s own lock code', () => {
  const lockedDoor = async (code) => {
    const door = new RootKeyStoreWebCrypto({ dbName: `root-key-test-${Math.random().toString(36).slice(2)}`, kdf: { name: 'argon2id', params: { m: 64, t: 1, p: 1 }, derive: derivePassphraseKey } });   // a cheap cost: a test
    return { door, lock: async () => door.setLock(code) };
  };

  it('with a lock: no code or a wrong code is refused with a reason; the right code shows the words', async () => {
    const { door, lock } = await lockedDoor('2468');
    const a = await boot({ ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), rootKeyStore: door });
    await lock();
    expect(await a.callSkill('household', 'revealOwnerPhrase', {})).toMatchObject({ ok: false, error: 'lock-code-needed' });
    expect(await a.callSkill('household', 'revealOwnerPhrase', { lockCode: '1357' })).toMatchObject({ ok: false, error: 'lock-code-wrong' });
    const right = await a.callSkill('household', 'revealOwnerPhrase', { lockCode: '2468' });
    expect(words(right.mnemonic)).toHaveLength(24);
    expect(right.noLock ?? false).toBe(false);
  });

  it('without a lock: the words, and the answer says there is no lock to ask', async () => {
    const a = await boot({ ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() });
    const r = await a.callSkill('household', 'revealOwnerPhrase', {});
    expect(words(r.mnemonic)).toHaveLength(24);
    expect(r.noLock).toBe(true);
  });
});
