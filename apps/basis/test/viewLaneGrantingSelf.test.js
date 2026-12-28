/**
 * A CONNECTION'S SEE LANE HOLDS ONLY THE GRANTING SELF'S ROWS. The device log is one sealed log for the whole person
 * (the owner root's custody); a connection is a door, and a door acts for exactly one persona (decision 2026-12-26,
 * personas on one device are walled). So a read grant made by the general self, even for "all circles", carries the
 * rows of circles that self is in and never a row of a circle another persona is in. A row with no circle (an own act,
 * a settings change) does not say which self it belongs to yet, so it is kept out of every view lane: fail closed.
 */
import { describe, it, expect } from 'vitest';
import { AgentIdentity } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { createSealedPodDataSource } from '@onderling/pod-client';
import { memoryDataSource } from '@onderling/item-store';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { createHistoryPodMedium, hydrateHistory } from '../src/v2/historyMirror.js';
import { sealStrategyForRecipients } from '../src/v2/sharedCopyOpener.js';
import { createRealHouseholdAgent } from '../src/core/agent/realAgent.js';
import { EventLog } from '../src/eventLog.js';
import { connectionLaneFilter } from '../src/v2/surfaceGrants.js';

function memoryPodSource(map = new Map()) {
  return {
    async read(uri) { if (!map.has(uri)) { const e = new Error('404'); e.status = 404; throw e; } return { content: map.get(uri) }; },
    async write(uri, body) { map.set(uri, String(body)); },
    async delete(uri) { map.delete(uri); },
    async list(pre) { return [...map.keys()].filter((k) => k.startsWith(pre)); },
  };
}

const entry = (id, circleId) => ({ id, ts: Date.now(), ...(circleId ? { circleId } : {}), app: 'circle', type: 'chat-message', payload: { text: id } });

describe('a SEE lane carries the granting self\'s rows only', () => {
  it('the general self\'s "all circles" holds no row of a persona\'s circle, and no row without a circle', async () => {
    const podMap = new Map();
    const log = new EventLog({ initial: [], muted: [] });
    const view = await AgentIdentity.generate(new VaultMemory());
    const A = await createRealHouseholdAgent({
      seedHousehold: false, settingsDataSource: memoryDataSource(), deviceLog: log,
      ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend(),
      provisionHistoryMirror: async (strategy) => createHistoryPodMedium({ podSource: memoryPodSource(podMap), strategy }),
      surfaceNudge: () => {},
    });
    const { id: work } = await A.callSkill('agents', 'createProfile', { name: 'Werk' });
    const bound = await A.callSkill('household', 'bindCirclePersona', { circleId: 'werk', personaId: work });
    expect(bound?.ok, JSON.stringify(bound)).toBe(true);
    // a circle the persona was in and LEFT: its old rows stay in the log, and the map no longer names its self
    await A.callSkill('household', 'bindCirclePersona', { circleId: 'oud', personaId: work });
    const joined = await A.callSkill('agents', 'setProfileCircleMembership', { id: work, circleId: 'oud', handle: 'w', address: 'oud-address' });
    expect(joined?.ok, JSON.stringify(joined)).toBe(true);
    const left = await A.callSkill('agents', 'removeProfileCircleMembership', { id: work, circleId: 'oud' });
    expect(left?.ok, JSON.stringify(left)).toBe(true);
    // the general self's own circle, recorded as such
    const fam = await A.callSkill('agents', 'setProfileCircleMembership', { id: 'default', circleId: 'fam', handle: 'f', address: 'fam-address' });
    expect(fam?.ok, JSON.stringify(fam)).toBe(true);

    log.append(entry('fam-row', 'fam'));
    log.append(entry('werk-row', 'werk'));
    log.append(entry('own-row', null));
    log.append(entry('oud-row', 'oud'));
    log.append(entry('vreemd-row', 'vreemd'));
    log.append(entry('home-row', 'household'));   // the old bucket's id: no circle any self here holds, so nobody's

    await A.callSkill('params', 'set-param', { key: 'history.mirror', value: true });
    const grant = await A.callSkill('household', 'grantSurface', { viewPubKey: view.pubKey, ops: ['params.setAppearance'], reads: { circles: '*', device: true }, persona: 'default' });
    expect(grant.ok, JSON.stringify(grant)).toBe(true);
    const lane = grant.laneId;
    const batches = () => [...podMap.keys()].filter((k) => k.includes(`/${lane}/`) && k.includes('batch-')).length;
    const deadline = Date.now() + 5000;
    while (batches() === 0 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
    expect(batches()).toBeGreaterThan(0);

    const viewLog = new EventLog({ initial: [], muted: [] });
    const source = createSealedPodDataSource({ podSource: memoryPodSource(podMap), podUrl: 'mem://', strategy: sealStrategyForRecipients(view, []) });
    const r = await hydrateHistory({ source, eventLog: viewLog, lanes: (l) => l === lane, logger: { warn: () => {} } });
    await r.tailDone;
    const ids = viewLog.query().map((e) => e.id);
    expect(ids).toContain('fam-row');
    expect(ids, 'the old household bucket is no circle and reached the general self\'s connection').not.toContain('home-row');
    expect(ids, 'a persona\'s circle reached the general self\'s connection').not.toContain('werk-row');
    expect(ids, 'a row that names no self reached a connection').not.toContain('own-row');
    expect(ids, 'a circle a persona left fell back to the general self').not.toContain('oud-row');
    expect(ids, 'a circle no self here is in reached the general self\'s connection').not.toContain('vreemd-row');
    await A.shutdown?.();
  }, 120_000);
});

describe('connectionLaneFilter', () => {
  const selfOfCircle = (cid) => (cid === 'werk' ? 'p-work' : 'default');
  it('passes a granted circle of the granting self only', () => {
    const f = connectionLaneFilter({ circles: '*', device: true }, { self: 'default', selfOfCircle });
    expect(f(entry('a', 'fam'))).toBe(true);
    expect(f(entry('b', 'werk'))).toBe(false);
    expect(f(entry('c', null))).toBe(false);
  });
  it('a persona\'s grant sees its own circle, not the general self\'s', () => {
    const f = connectionLaneFilter({ circles: '*' }, { self: 'p-work', selfOfCircle });
    expect(f(entry('b', 'werk'))).toBe(true);
    expect(f(entry('a', 'fam'))).toBe(false);
  });
  it('the ticked circles still narrow it', () => {
    const f = connectionLaneFilter({ circles: ['fam'] }, { self: 'default', selfOfCircle });
    expect(f(entry('a', 'fam'))).toBe(true);
    expect(f(entry('d', 'buurt'))).toBe(false);
  });
});
