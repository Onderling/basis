/**
 * A HISTORY OF ANOTHER DATA VERSION IS NEVER HALF READ, on the web as on the box. The mirror's head and every batch carry
 * the data mark of the code that wrote them (`DATA_MARK`, one reading of the declared `*.data-break.json` files), and a
 * restore of another mark lands nothing. The box used to be the only host that passed a mark: a web or phone device
 * restoring after a RESET release read the old entries one by one.
 *
 *   1. A device of the old release wrote its history; a device composed as the web composes it (no mark of its own
 *      passed) restores from the same pod: nothing of it lands, and My data says why.
 *   2. That device's own history then goes on under the new mark into the same pod; a third device restores: what the
 *      new release wrote comes back, the old release's batches beside it still do not.
 */
import { describe, it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { memoryDataSource, isMirroredKind } from '@onderling/item-store';
import { createRealHouseholdAgent } from '../src/web/realAgent.js';
import { createHistoryPodMedium, historyStatusLine, hydrateHistory } from '../src/v2/historyMirror.js';
import { EventLog } from '../src/eventLog.js';
import { solidShapedPod as memoryPodSource, POD_ROOT } from './support/solidShapedPod.js';
import en from '../src/locales/circle.en.json' with { type: 'json' };
import nl from '../src/locales/circle.nl.json' with { type: 'json' };

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 8_000) => {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return null; await wait(50); }
};
const textOf = (locale, key) => key.replace(/^circle\./, '').split('.').reduce((o, k) => o?.[k], locale)?.text ?? null;

describe('a history of another data version is never half read', () => {
  it('1+2 · the web refuses the old release\'s history whole and says why; a later restore still skips its batches', async () => {
    const podMap = new Map();
    const vaults = { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory() };
    const boot = (deviceLog, extra = {}) => createRealHouseholdAgent({
      seedHousehold: false, seedDemoData: false, ...vaults, ...extra, registryBackend: createMemoryBackend(), deviceLog, settingsDataSource: memoryDataSource(),
      provisionHistoryMirror: async (strategy) => createHistoryPodMedium({ podSource: memoryPodSource(podMap), podRoot: POD_ROOT, strategy }),
    });

    // the old release (another data version) writes its history
    const logA = new EventLog({ initial: [], muted: [] });
    const A = await boot(logA, { historyMark: 'before-the-break' });
    await A.callSkill('pinboard', 'createGroupV2', { name: 'Oud', rules: { text: 'Oud' }, handle: 'anna' });
    await A.callSkill('household', 'flushHistoryMirror', {});
    const idsA = logA.query().filter((e) => isMirroredKind(e.type)).map((e) => e.id);
    expect(idsA.length, 'the walk needs an old history').toBeGreaterThan(0);
    await A.shutdown?.();

    // a device as the web composes it: no mark passed by the host
    const logB = new EventLog({ initial: [], muted: [] });
    const B = await boot(logB);
    const said = await until(() => (B.historyMirrorStatus?.()?.otherVersion ? true : null));
    const landed = idsA.filter((id) => logB.query().some((e) => e.id === id));
    expect(landed, 'entries of another data version landed on the web device').toEqual([]);
    expect(said, `the device does not know its history was of another version: ${JSON.stringify(B.historyMirrorStatus?.())}`).toBe(true);
    const line = historyStatusLine({ enabled: true, status: B.historyMirrorStatus() });
    expect(line.key).toBe('circle.mydata.history_other_version');
    expect(textOf(en, line.key), 'no English words for it').toBeTruthy();
    expect(textOf(nl, line.key), 'no Dutch words for it').toBeTruthy();

    // its own history goes on under the new mark, into the same pod
    await B.callSkill('pinboard', 'createGroupV2', { name: 'Nieuw', rules: { text: 'Nieuw' }, handle: 'anna' });
    await B.callSkill('household', 'flushHistoryMirror', {});
    const idsB = logB.query().filter((e) => isMirroredKind(e.type)).map((e) => e.id);
    await B.shutdown?.();

    const logC = new EventLog({ initial: [], muted: [] });
    const C = await boot(logC);
    const back = await until(() => (idsB.every((id) => logC.query().some((e) => e.id === id)) ? true : null));
    expect(back, 'what the new release wrote did not come back').toBe(true);
    await wait(500);
    expect(idsA.filter((id) => logC.query().some((e) => e.id === id)), 'the old release\'s batches were read beside the new head').toEqual([]);
    await C.shutdown?.();
  }, 90_000);

  it('3 · a head without a mark, a log without a head, and batches of another mark beside this one\'s head land nothing of the old', async () => {
    const quiet = { warn() {}, info() {} };
    const entry = (id) => ({ id, type: 'chat-message', seq: 1, ts: Date.now(), payload: {} });
    const pod = async (files) => { const s = memoryDataSource(); for (const [k, v] of Object.entries(files)) await s.write(k, JSON.stringify(v)); return s; };
    const run = async (files) => { const log = new EventLog({ initial: [], muted: [] }); const r = await hydrateHistory({ source: await pod(files), eventLog: log, mark: 'now', logger: quiet }); await r.tailDone; return { r, ids: log.query().map((e) => e.id) }; };

    const unmarked = await run({ 'basis/history/head.json': { v: 1 }, 'basis/history/log/a/batch-1.json': { n: 1, entries: [entry('old')] } });
    expect([unmarked.r.answer, unmarked.ids]).toEqual(['other-version', []]);
    const headless = await run({ 'basis/history/log/a/batch-1.json': { n: 1, mark: 'now', entries: [entry('old')] } });
    expect([headless.r.answer, headless.ids]).toEqual(['other-version', []]);
    const mixed = await run({
      'basis/history/head.json': { v: 1, mark: 'now' },
      'basis/history/log/a/batch-1.json': { n: 1, mark: 'before', entries: [entry('old')] },
      'basis/history/log/a/batch-2.json': { n: 2, entries: [entry('unmarked')] },
      'basis/history/log/a/batch-3.json': { n: 3, mark: 'now', entries: [entry('new')] },
    });
    expect([mixed.r.answer, mixed.ids, mixed.r.otherBatches]).toEqual(['read', ['new'], 2]);
    const allOld = await run({ 'basis/history/head.json': { v: 1, mark: 'now' }, 'basis/history/log/a/batch-1.json': { n: 1, mark: 'before', entries: [entry('old')] } });
    expect([allOld.r.answer, allOld.ids]).toEqual(['other-version', []]);
    const empty = await run({});
    expect(empty.r.answer, 'an empty pod is still empty').toBe('empty');
  });
});
