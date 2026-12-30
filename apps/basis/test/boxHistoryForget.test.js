/**
 * A FORGOTTEN THREAD'S ROW IS WRITTEN TO THE BOX'S HISTORY HEAD AT ONCE. `/vergeet` clears the thread's row down to the
 * person's chosen settings (or removes it when it holds none), so a restore holds no part of the conversation. The head
 * carries the thread rows; it is written at a flush that mirrors an entry, so after a forget nothing would rewrite it
 * until the next one. `flushHistoryMirror` with `head: true` writes it again at once: a row removed is gone from the
 * head too.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { VaultMemory, RootKeyStoreVault } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { memoryDataSource } from '@onderling/item-store';
import { createRealHouseholdAgent } from '../src/web/realAgent.js';
import { EventLog } from '../src/eventLog.js';
import { memoryThreadStore } from '../src/v2/botThreads.js';
import { boxHistoryComposition } from '../src/v2/boxHistory.js';
import { readHistoryHead } from '../src/v2/historyMirror.js';

const quiet = { info: () => {}, warn: () => {} };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

describe('the box history head after a forget', () => {
  const dirs = [];
  afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

  it('flushHistoryMirror with head: true writes the head again, without the dropped row', async () => {
    const dataDir = mkdtempSync(path.join(tmpdir(), 'box-forget-'));
    dirs.push(dataDir);
    const threads = memoryThreadStore();
    await threads.put({ id: 'p1', type: 'chat-thread', memory: 'long', lang: 'en' });
    const history = boxHistoryComposition({ dataDir, threads: async () => threads, mark: 'm1', logger: quiet });
    let sealed = null;
    const provision = history.agentOpts.provisionHistoryMirror;
    const ownerRootVault = new VaultMemory();
    const agent = await createRealHouseholdAgent({
      seedHousehold: false, seedDemoData: false, ownerRootVault, rootKeyStore: new RootKeyStoreVault({ vault: ownerRootVault }),
      chatVault: new VaultMemory(), registryBackend: createMemoryBackend(), deviceLog: new EventLog({ initial: [], muted: [] }),
      settingsDataSource: memoryDataSource(),
      ...history.agentOpts, provisionHistoryMirror: async (s) => (sealed = await provision(s)),
    });
    const head = async () => {
      for (const key of await sealed.list('')) if (String(key).endsWith('history/head.json')) return readHistoryHead(sealed, String(key).slice(0, -'head.json'.length));
      return null;
    };
    for (let i = 0; i < 100 && !(await head().catch(() => null)); i += 1) await wait(50);
    expect((await head())?.botThreads?.map((r) => r.id), 'the head carries the row at the start').toEqual(['p1']);
    await threads.remove('p1');
    await agent.callSkill('household', 'flushHistoryMirror', {});
    expect((await head())?.botThreads?.map((r) => r.id), 'a plain flush with nothing to mirror leaves the head as it was').toEqual(['p1']);
    await agent.callSkill('household', 'flushHistoryMirror', { head: true });
    expect((await head())?.botThreads ?? [], 'the forgotten row is still in the head').toEqual([]);
    await agent.shutdown?.();
  }, 60_000);
});
