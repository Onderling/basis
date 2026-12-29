/**
 * A BOX ENROLLED AGAIN FROM THE PHRASE ON A SECOND MACHINE, WITHIN ONE DATA VERSION, KEEPS ITS RECORD AND ITS
 * REMINDER MARKS (Frits 2026-12-28: backing up the box should be no different from backing up any agent). The box runs
 * the history mirror like a phone, into a sealed folder on its own shelf (`exports/history/`, carried by its snapshot);
 * the operator enrols a new box from the phrase on an empty folder and puts that folder back before its first start
 * (deploy/box/README.md), and the restore hydrates it the way a phone hydrates its pod.
 *
 *   1. The record and the reminder done-marks come back, and the thread rows' settings; the people's conversations
 *      with the bot do NOT (decisions.md 2026-11-13: a forget is final, they age out), nor anything a person said in a
 *      thread row.
 *   2. A folder written under another data version is refused whole: nothing lands, it is set aside, the rows stay.
 *   3. The shared restore itself refuses a head of another data version, before anything lands.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { mkdtempSync, cpSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { VaultMemory, RootKeyStoreVault } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { memoryDataSource } from '@onderling/item-store';
import { createRealHouseholdAgent } from '../src/web/realAgent.js';
import { EventLog } from '../src/eventLog.js';
import { memoryThreadStore } from '../src/v2/botThreads.js';
import { INTENTION_DONE_KIND } from '../src/v2/intentionRunner.js';
import { boxHistoryComposition, BOX_HISTORY_DIR } from '../src/v2/boxHistory.js';
import { hydrateHistory } from '../src/v2/historyMirror.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 8_000) => {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return null; await wait(50); }
};
const quiet = { info: () => {}, warn: () => {} };
const TURN = 'assistant-turn:p1:1';
const MARK = `${INTENTION_DONE_KIND}:reminder:chore-1:2026-12-29`;

describe('a box enrolled again from the phrase on a second machine', () => {
  const dirs = [];
  afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });
  const tmp = () => { const d = mkdtempSync(path.join(tmpdir(), 'box-history-')); dirs.push(d); return d; };
  const boot = ({ dataDir, deviceLog, threads, disk, mark = 'm1' }) => {
    const history = boxHistoryComposition({ dataDir, threads: async () => threads, mark, logger: quiet });
    const agent = createRealHouseholdAgent({
      seedHousehold: false, seedDemoData: false, ...disk, deviceLog, settingsDataSource: memoryDataSource(), ...history.agentOpts,
    });
    return { history, agent };
  };
  const freshDisk = () => {
    const ownerRootVault = new VaultMemory();
    return { ownerRootVault, rootKeyStore: new RootKeyStoreVault({ vault: ownerRootVault }), chatVault: new VaultMemory(), registryBackend: createMemoryBackend() };
  };

  /** The first machine: a circle, a turn with a person, a reminder said, a thread row; its folder flushed. */
  const firstMachine = async ({ mark = 'm1' } = {}) => {
    const dataDir = tmp();
    const deviceLog = new EventLog({ initial: [], muted: [] });
    const threads = memoryThreadStore();
    const A = await boot({ dataDir, deviceLog, threads, disk: freshDisk(), mark }).agent;
    const circleId = (await A.callSkill('pinboard', 'createGroupV2', { name: 'Thuis', rules: { text: 'Thuis' } }))?.groupId;
    deviceLog.append({ id: TURN, type: 'assistant-turn', ts: Date.now(), payload: { thread: 'p1', role: 'user', text: 'herinner me aan de vuilnis' } });
    deviceLog.append({ id: MARK, type: INTENTION_DONE_KIND, ts: Date.now(), payload: { occurrence: 'reminder:chore-1:2026-12-29' } });
    await threads.put({ id: 'p1', type: 'chat-thread', memory: 'on', lang: 'nl', pendingAsk: 'wat is de code van de kluis' });
    await A.callSkill('household', 'flushHistoryMirror', {});
    await wait(500);
    const mnemonic = (await A.callSkill('household', 'revealOwnerPhrase', {}))?.mnemonic;
    const circleEntries = deviceLog.query().filter((e) => JSON.stringify(e.payload ?? {}).includes(circleId)).map((e) => e.id);
    await A.shutdown?.();
    return { dataDir, mnemonic, circleEntries };
  };

  /** The second machine as the operator makes it: enrol on an empty folder, put the history folder back, start. */
  const secondMachine = async (first, { mark = 'm1', threads = memoryThreadStore() } = {}) => {
    const dataDir = tmp();
    const disk = freshDisk();
    const P = await boot({ dataDir, deviceLog: new EventLog({ initial: [], muted: [] }), threads: memoryThreadStore(), disk, mark }).agent;
    expect((await P.callSkill('household', 'enrollDevice', { mnemonic: first.mnemonic }))?.ok, 'the enrol from the phrase').toBe(true);
    await P.shutdown?.();
    rmSync(path.join(dataDir, BOX_HISTORY_DIR), { recursive: true, force: true });
    cpSync(path.join(first.dataDir, BOX_HISTORY_DIR), path.join(dataDir, BOX_HISTORY_DIR), { recursive: true });
    const deviceLog = new EventLog({ initial: [], muted: [] });
    const b = boot({ dataDir, deviceLog, threads, disk, mark });
    const B = await b.agent;
    return { B, deviceLog, threads, history: b.history, dataDir };
  };

  it('1 · the record, the reminder marks and the thread settings come back; the conversations with the bot do not', async () => {
    const first = await firstMachine();
    const { B, deviceLog, threads } = await secondMachine(first);
    const ids = () => new Set(deviceLog.query().map((e) => e.id));
    expect(await until(() => (ids().has(MARK) ? true : null)), 'the reminder mark did not come back: the reminder would be said again').toBe(true);
    expect(first.circleEntries.length, 'the walk needs a circle on the log').toBeGreaterThan(0);
    expect(await until(() => (first.circleEntries.every((id) => ids().has(id)) ? true : null)), 'the circle did not come back').toBe(true);
    expect(await until(async () => ((await threads.get('p1'))?.lang === 'nl' ? true : null)), 'the thread\'s settings did not come back').toBe(true);
    expect(ids().has(TURN), 'a conversation with the bot came back: a forget would not be final').toBe(false);
    expect((await threads.get('p1'))?.pendingAsk, 'what a person said in a thread row rode the backup').toBeUndefined();
    await B.shutdown?.();
  }, 90_000);

  it('2 · a folder of another data version is refused whole: nothing lands, it is set aside, the rows stay', async () => {
    const first = await firstMachine({ mark: 'before-the-break' });
    const threads = memoryThreadStore();
    await threads.put({ id: 'p1', type: 'chat-thread', memory: 'off', lang: 'en' });
    const { B, deviceLog, history, dataDir } = await secondMachine(first, { mark: 'after-the-break', threads });
    await wait(2_000);
    expect(deviceLog.query().some((e) => e.id === MARK), 'an entry of another data version landed').toBe(false);
    expect(history.outcome.setAside, 'the old folder was not set aside').toMatch(/history-other-version-/);
    expect(existsSync(history.outcome.setAside), 'the old folder is kept').toBe(true);
    expect(path.dirname(history.outcome.setAside)).toBe(path.join(dataDir, 'exports'));
    expect((await threads.get('p1'))?.lang, 'a row was overwritten from another data version').toBe('en');
    await B.shutdown?.();
  }, 90_000);

  it('3 · the shared restore refuses a head of another data version before anything lands', async () => {
    const source = memoryDataSource();
    await source.write('basis/history/head.json', JSON.stringify({ v: 1, mark: 'old' }));
    await source.write('basis/history/log/root/batch-1.json', JSON.stringify({ n: 1, entries: [{ id: 'x', type: 'chat-message', seq: 1, ts: Date.now(), payload: {} }] }));
    const log = new EventLog({ initial: [], muted: [] });
    const r = await hydrateHistory({ source, eventLog: log, mark: 'new', logger: quiet });
    expect(r.answer).toBe('other-version');
    expect(log.query().length).toBe(0);
  });
});
