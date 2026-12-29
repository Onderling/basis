/**
 * THE PHONE REFUSES A HISTORY OF ANOTHER DATA VERSION, as the web and the box do. The real phone bundle boots twice over
 * one storage (one person, one device, so its own sealed mirror opens): first as the OLD release (its data mark another
 * one), writing its history into the pod; then as this release. The second reads none of it, and My data says why.
 * Before every host composed the mark, the phone passed none and read the old release's entries one by one.
 */
import { describe, it, expect, vi } from 'vitest';
import { solidShapedPod as memoryPodSource, POD_ROOT } from '../../basis/test/support/solidShapedPod.js';
import en from '../../basis/src/locales/circle.en.json' with { type: 'json' };

function fakeAsyncStorage(store = new Map()) {
  return {
    store,
    getItem: async (k) => (store.has(k) ? store.get(k) : null),
    setItem: async (k, v) => { store.set(k, v); },
    removeItem: async (k) => { store.delete(k); },
    getAllKeys: async () => [...store.keys()],
    multiGet: async (ks) => ks.map((k) => [k, store.has(k) ? store.get(k) : null]),
    multiSet: async (kvs) => { for (const [k, v] of kvs) store.set(k, v); },
    multiRemove: async (ks) => { for (const k of ks) store.delete(k); },
  };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 10_000) => {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return null; await wait(50); }
};
const MARK_MODULE = '../../basis/src/v2/dataMark.generated.js';

/** One launch of the phone, of the release whose modules are loaded now. */
async function launch(asyncStorage, podMap) {
  const { bootAgentBundle } = await import('../src/core/agentBundle.js');
  const { createHistoryPodMedium, historyStatusLine } = await import('../../basis/src/v2/historyMirror.js');
  const { EventLog } = await import('../../basis/src/eventLog.js');
  const deviceLog = new EventLog({ initial: [], muted: [] });
  const bundle = await bootAgentBundle({
    asyncStorage,
    // as App.js: the device log the mirror follows (App.js keeps it in a ref; a launch here starts it empty)
    deviceLog,
    provisionHistoryMirror: async (strategy) => createHistoryPodMedium({ podSource: memoryPodSource(podMap), podRoot: POD_ROOT, strategy }),
  });
  return { bundle, historyStatusLine, deviceLog };
}

describe('the phone and a history of another data version', () => {
  it('reads none of it and says why', { timeout: 120_000 }, async () => {
    const asyncStorage = fakeAsyncStorage();
    const podMap = new Map();

    // the old release
    vi.resetModules();
    vi.doMock(MARK_MODULE, () => ({ DATA_MARK: 'before-the-break' }));
    const old = await launch(asyncStorage, podMap);
    await old.bundle.callSkill('pinboard', 'createGroupV2', { name: 'Oud', rules: { text: 'Oud' }, handle: 'anna' });
    await old.bundle.callSkill('household', 'flushHistoryMirror', {});
    expect([...podMap.keys()].some((k) => /\/batch-\d+\.json$/.test(k)), 'the old release wrote no history').toBe(true);
    const oldIds = old.deviceLog.query().map((e) => e.id);
    try { await old.bundle.agent?.stop?.(); } catch { /* the process died */ }
    try { await old.bundle.agent?.shutdown?.(); } catch { /* */ }

    // this release, on the same phone
    vi.doUnmock(MARK_MODULE);
    vi.resetModules();
    const now = await launch(asyncStorage, podMap);
    const agent = now.bundle.agent;
    const said = await until(() => (agent?.historyMirrorStatus?.()?.otherVersion ? true : null));
    expect(said, `the phone read a history of another data version: ${JSON.stringify(agent?.historyMirrorStatus?.())}`).toBe(true);
    expect(oldIds.filter((id) => now.deviceLog.query().some((e) => e.id === id)), 'entries of another data version landed on the phone').toEqual([]);
    const line = now.historyStatusLine({ enabled: true, status: agent.historyMirrorStatus() });
    expect(line.key).toBe('circle.mydata.history_other_version');
    expect(en.mydata?.history_other_version?.text, 'no words for it').toBeTruthy();
    try { await agent?.stop?.(); } catch { /* */ }
    try { await agent?.shutdown?.(); } catch { /* */ }
  });
});
