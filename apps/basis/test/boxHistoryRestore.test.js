/**
 * A BOX RESTORED ON A SECOND MACHINE, WITHIN ONE VERSION, KEEPS ITS CONVERSATIONS AND ITS REMINDER MARKS (Frits
 * 2026-12-28: backing up the box should be no different from backing up any agent). The box runs the history mirror
 * like a phone, into a sealed folder on its own shelf (`exports/history/`) that the box's snapshot carries; a restore
 * hydrates it the way a phone hydrates from its pod. What the box keeps beyond a person's record rides along: the bot's
 * turns with each person (`assistant-turn`, which a person's own mirror leaves out) and its thread rows (memory mode,
 * language, a pending ask) in the mirror's head. The reminder done-marks are mirrored kinds already.
 *
 * Two boots of the box's own agent composition: the same identity (the box's root, as a restore from its phrase
 * gives it), a fresh device log and fresh thread rows on the second, and a copy of the first one's shelf folder.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { mkdtempSync, cpSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { memoryDataSource } from '@onderling/item-store';
import { createRealHouseholdAgent } from '../src/web/realAgent.js';
import { EventLog } from '../src/eventLog.js';
import { memoryThreadStore } from '../src/v2/botThreads.js';
import { INTENTION_DONE_KIND } from '../src/v2/intentionRunner.js';
import { boxHistoryComposition } from '../src/v2/boxHistory.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 8_000) => {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return null; await wait(50); }
};

describe('a box restored on a second machine within a version', () => {
  const dirs = [];
  afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });
  const tmp = () => { const d = mkdtempSync(path.join(tmpdir(), 'box-history-')); dirs.push(d); return d; };

  it('keeps the conversations, the reminder marks and the thread rows', async () => {
    const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };   // the box's identity, as its phrase restores it
    const boot = (dataDir, deviceLog, threads) => {
      const history = boxHistoryComposition({ dataDir, threads: async () => threads });
      return createRealHouseholdAgent({
        seedHousehold: false, seedDemoData: false, ...vaults, registryBackend: createMemoryBackend(), deviceLog,
        settingsDataSource: memoryDataSource(), ...history.agentOpts,
      });
    };

    // THE FIRST MACHINE: a turn with a person, a reminder said (its done-mark), a thread row
    const dirA = tmp();
    const logA = new EventLog({ initial: [], muted: [] });
    const threadsA = memoryThreadStore();
    const A = await boot(dirA, logA, threadsA);
    logA.append({ id: 'assistant-turn:p1:1', type: 'assistant-turn', ts: Date.now(), payload: { thread: 'p1', role: 'user', text: 'herinner me aan de vuilnis' } });
    logA.append({ id: `${INTENTION_DONE_KIND}:reminder:chore-1:2026-12-29`, type: INTENTION_DONE_KIND, ts: Date.now(), payload: { occurrence: 'reminder:chore-1:2026-12-29' } });
    await threadsA.put({ id: 'p1', memory: 'on', lang: 'nl' });
    await A.callSkill('household', 'flushHistoryMirror', {});
    await wait(500);
    await A.shutdown?.();

    // THE SECOND MACHINE: the shelf folder as the snapshot carried it, nothing else of the first one
    const dirB = tmp();
    cpSync(path.join(dirA, 'exports'), path.join(dirB, 'exports'), { recursive: true });
    const logB = new EventLog({ initial: [], muted: [] });
    const threadsB = memoryThreadStore();
    const B = await boot(dirB, logB, threadsB);

    const ids = () => new Set(logB.query().map((e) => e.id));
    expect(await until(() => (ids().has('assistant-turn:p1:1') ? true : null)), 'the conversation did not come back').toBe(true);
    expect(ids().has(`${INTENTION_DONE_KIND}:reminder:chore-1:2026-12-29`), 'the reminder mark did not come back: the reminder would be said again').toBe(true);
    expect(await until(async () => ((await threadsB.get('p1'))?.lang === 'nl' ? true : null)), 'the thread row (memory, language) did not come back').toBe(true);
    await B.shutdown?.();
  }, 60_000);
});
