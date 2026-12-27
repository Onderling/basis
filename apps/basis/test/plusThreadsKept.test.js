/**
 * THE PERSON'S "+" THREADS ON A PHONE OR BROWSER ARE KEPT, AND START FROM THE ADMIN'S DEFAULT. The agent holds the one
 * "+" thread store both shells paint and a held connection card obeys (`plusThreads()`): a person's memory setting
 * survives a restart (a sealed store beside the settings one, as the box keeps its threads), and a thread with no
 * setting of its own takes `assistant.memoryDefault`. The card's words for what a program filled in are the op's own
 * parameter words, never the raw argument names.
 */
import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventLog } from '../src/eventLog.js';
import { VaultMemory } from '@onderling/vault';
import { memoryDataSource } from '@onderling/item-store';
import { createRealHouseholdAgent } from '../src/core/agent/realAgent.js';
import { ASSISTANT_MEMORY_DEFAULT_KEY } from '../src/v2/botThreads.js';
import { heldArgsSummary } from '../src/v2/connectionYes.js';
import { PLUS_THREADS_SUFFIX } from '../src/v2/plusThreadsStore.js';
import { STORAGE } from '../src/v2/storageRegister.js';
import { besidePersistDb } from '../src/household/persist.js';
import { notReadableStores, resetNotReadableStores } from '@onderling/local-store';

const boot = (vaults, settingsPersistDb) => createRealHouseholdAgent({
  seedHousehold: false, settingsDataSource: memoryDataSource(), settingsPersistDb,
  ownerRootVault: vaults.owner, chatVault: vaults.chat, deviceLog: new EventLog({ initial: [], muted: [] }),
});

describe('the "+" threads the shells paint', () => {
  it('a person\'s memory off survives a restart', async () => {
    const vaults = { owner: new VaultMemory(), chat: new VaultMemory() };
    const persist = { path: join(mkdtempSync(join(tmpdir(), 'plus-threads-')), 'settings.json'), saveDelayMs: 1 };   // the file save is debounced
    const first = await boot(vaults, persist);
    const id = `own:${first.identity?.chat?.pubKey}`;
    first.plusThreads().setMode(id, 'off');
    await new Promise((r) => setTimeout(r, 200));   // the row's write is queued behind the call, then the file's save
    await first.shutdown?.();
    const again = await boot(vaults, persist);
    expect(again.plusThreads().modeOf(id), 'the person\'s off was lost at restart').toBe('off');
    await again.shutdown?.();
  }, 120_000);

  it('a thread with no setting of its own takes the admin\'s default', async () => {
    const A = await boot({ owner: new VaultMemory(), chat: new VaultMemory() }, undefined);
    const r = await A.callSkill('params', 'set-param', { key: ASSISTANT_MEMORY_DEFAULT_KEY, value: 'off' });
    expect(r?.ok, JSON.stringify(r)).toBe(true);
    expect(A.plusThreads().modeOf('own:someone'), 'the admin\'s default was ignored').toBe('off');
    await A.shutdown?.();
  }, 120_000);
});

describe('the "+" threads\' own store', () => {
  it('is in the storage register under the name the agent opens, so a start-over and a fresh enrol remove it', () => {
    // the shells hand the agent the settings store under its register name; the threads sit beside it
    const opened = besidePersistDb({ dbName: STORAGE.settings.name }, PLUS_THREADS_SUFFIX).dbName;
    const row = Object.values(STORAGE).find((r) => r.name === opened);
    expect(row, `no register row for ${opened}`).toMatchObject({ kind: 'store', forget: 'throwaway', seal: 'sealed' });
  });

  it('that cannot be read fails closed: every thread off, and the notice names it as messages', async () => {
    resetNotReadableStores();
    const dir = mkdtempSync(join(tmpdir(), 'plus-threads-'));
    const persist = { path: join(dir, 'settings.json') };
    writeFileSync(besidePersistDb(persist, PLUS_THREADS_SUFFIX).path, 'not a snapshot this build reads');
    const A = await boot({ owner: new VaultMemory(), chat: new VaultMemory() }, persist);
    expect(A.plusThreads().modeOf('own:someone'), 'an unreadable store answered as if memory were on').toBe('off');
    const said = notReadableStores().find((e) => e.name === besidePersistDb(persist, PLUS_THREADS_SUFFIX).path);
    expect(said?.kind).toBe('messages');
    await A.shutdown?.();
  }, 120_000);
});

describe('one "+" row this device cannot open', () => {
  it('is set aside, and that person counts as memory off; everyone else keeps the default', async () => {
    const persist = { path: join(mkdtempSync(join(tmpdir(), 'plus-threads-')), 'settings.json'), saveDelayMs: 1 };
    const first = await boot({ owner: new VaultMemory(), chat: new VaultMemory() }, persist);
    const id = `own:${first.identity?.chat?.pubKey}`;
    first.plusThreads().setMode(id, 'off');
    await new Promise((r) => setTimeout(r, 200));   // the row's write, then the file's save
    await first.shutdown?.();
    // the same file read by a device with another content key: the row will not open, so it is set aside
    const other = await boot({ owner: new VaultMemory(), chat: new VaultMemory() }, persist);
    expect(other.plusThreads().modeOf(id), 'a row set aside fell back to the default: that person\'s off was lost').toBe('off');
    expect(other.plusThreads().modeOf('own:someone-else')).toBe('short');
    await other.shutdown?.();
  }, 120_000);
});

describe('the card\'s words for what a program filled in', () => {
  it('uses the op\'s parameter words and leaves out an argument that has none', () => {
    const words = { type: 'on which list', text: 'what goes on it' };
    expect(heldArgsSummary({ circleId: 'c-1', text: 'bananas', type: 'shopping', raw: 'x' }, words))
      .toBe('what goes on it: bananas, on which list: shopping');
    expect(heldArgsSummary({ circleId: 'c-1', raw: 'x' }, words)).toBeNull();
  });
});
