/**
 * SEVERAL PEOPLE OR PERSONAS ON ONE POD (Frits 2026-11-27: they fit on one pod, no rule of one pod per person). Each one's
 * own keys, one pod login. The registry already sits under the person's own opaque name; the settings mirror and the
 * history mirror sat at fixed paths, so the second person's settings were HELD (the pod copy would not open under their
 * key) and the history head was last-writer-wins, and a restore read the other person's batches, could not open them and
 * answered 'failed'. Now every Basis name on the pod sits under the person's own opaque space.
 *
 * Each person: sets a setting, makes a circle, flushes. Then each person's restored device (the keys back; log, registry
 * and settings empty) signs in to the same pod and must get back its own setting and its own history, and nothing of the
 * other person's.
 */
import { describe, it, expect } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { memoryDataSource } from '@onderling/item-store';
import { CachingDataSource } from '@onderling/local-store';
import { createRealHouseholdAgent } from '../src/web/realAgent.js';
import { createHistoryPodMedium } from '../src/v2/historyMirror.js';
import { createSettingsPodMedium } from '../src/v2/settingsPodMedium.js';
import { EventLog } from '../src/eventLog.js';
import { solidShapedPod, POD_ROOT } from './support/solidShapedPod.js';

// a setting that follows the person to every device (the pod's shared.json), not one of a device's own
const SHARED_SETTING = 'calendarEmission.defaultDurationMin';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 8_000) => {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return null; await wait(50); }
};

const boot = ({ keys, podMap, deviceLog }) => createRealHouseholdAgent({
  seedHousehold: false, seedDemoData: false,
  ownerRootVault: keys.owner, chatVault: keys.chat,
  registryBackend: createMemoryBackend(), deviceLog,
  settingsDataSource: new CachingDataSource({ local: memoryDataSource() }),
  provisionSettingsMedium: async (strategy) => createSettingsPodMedium({ podSource: solidShapedPod(podMap), podRoot: POD_ROOT, strategy }),
  provisionHistoryMirror: async (strategy) => createHistoryPodMedium({ podSource: solidShapedPod(podMap), podRoot: POD_ROOT, strategy }),
});

describe('two people with their own keys on one pod', () => {
  it('each keeps its own settings and history, and a restore brings back only its own', async () => {
    const podMap = new Map();
    const people = [
      { name: 'anna', circle: 'kring-anna', minutes: 45 },
      { name: 'bea', circle: 'kring-bea', minutes: 60 },
    ];
    for (const p of people) {
      p.keys = { owner: new VaultMemory(), chat: new VaultMemory() };
      const log = new EventLog({ initial: [], muted: [] });
      const agent = await boot({ keys: p.keys, podMap, deviceLog: log });
      const set = await agent.callSkill('params', 'set-param', { key: SHARED_SETTING, value: p.minutes });
      expect(set?.ok ?? true, JSON.stringify(set)).not.toBe(false);
      await agent.callSkill('pinboard', 'createGroupV2', { groupId: p.circle, name: p.name, rules: { text: p.name }, handle: p.name });
      const flushed = await agent.callSkill('household', 'flushHistoryMirror', {});
      expect(flushed?.ok, `${p.name}'s flush: ${JSON.stringify(flushed)}`).toBe(true);
      await wait(500);
      p.ids = log.query().filter((e) => e.circleId === p.circle || e.payload?.groupId === p.circle).map((e) => e.id);
      expect(p.ids.length, `${p.name} made nothing to restore`).toBeGreaterThan(0);
      await agent.shutdown?.();
    }

    const heads = [...podMap.keys()].filter((k) => k.endsWith('head.json'));
    expect(heads.length, `one history head for two people (last writer wins): ${heads.join(' ')}`).toBe(2);
    const settings = [...podMap.keys()].filter((k) => k.endsWith('settings/shared.json'));
    expect(settings.length, `the second person's settings were held, not mirrored: ${[...podMap.keys()].filter((k) => !k.includes('/log/')).join(' ')}`).toBe(2);

    for (const [p, other] of [[people[0], people[1]], [people[1], people[0]]]) {
      const log = new EventLog({ initial: [], muted: [] });
      const restored = await boot({ keys: p.keys, podMap, deviceLog: log });
      const back = await until(async () => { const held = new Set(log.query().map((e) => e.id)); return p.ids.every((id) => held.has(id)) ? true : null; });
      expect(back, `${p.name}'s history did not come back from the shared pod`).toBe(true);
      const held = new Set(log.query().map((e) => e.id));
      expect(other.ids.filter((id) => held.has(id)), `${other.name}'s history landed on ${p.name}'s device`).toEqual([]);
      const minutes = await until(async () => {
        const got = await restored.callSkill('params', 'get-param', { key: SHARED_SETTING });
        return got?.value === p.minutes ? got.value : null;
      });
      expect(minutes, `${p.name}'s own setting did not come back`).toBe(p.minutes);
      await restored.shutdown?.();
    }
  }, 120_000);
});
