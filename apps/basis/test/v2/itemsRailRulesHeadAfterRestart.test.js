/**
 * A CIRCLE'S RULES HEAD SURVIVES A RESTART'S RE-JUDGE. After a restart this device's kept settings changes are not known
 * until its settings lane answers, and the content judge PARKS every items statement until then. A rules head that has a
 * snapshot on the items log (an older build signed one; a peer may serve one) was then a "touched" row: the rebuild
 * deleted it and, the items lane refusing ever to put a rules head on the circle's head, never put it back. The circle
 * lost its name until the rules lane happened to write it again (seen on two phones, 2026-12-05).
 */
import { describe, it, expect } from 'vitest';
import { AgentIdentity, signSpine } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { memoryDataSource, createCircleStores } from '@onderling/item-store';
import { createRegistry, registerCanonicalTypes } from '@onderling/item-types';
import { EventLog } from '../../src/eventLog.js';
import { makeItemsRail } from '../../src/v2/itemsRail.js';
import { noteKeptPolicyChanges, provideKeptPolicyChanges } from '../../src/v2/keptPolicyChanges.js';
import { POLICY_UPDATE_KIND } from '../../src/v2/policyUpdateLane.js';
import { allManifests } from '../../src/v2/manifestSources.js';

const CIRCLE = 'circle:named';
const manifests = allManifests();
const V1 = { kind: POLICY_UPDATE_KIND, author: 'admin', hash: 'p1', payload: { policy: {}, version: 1, contentUpTo: { items: [], chat: [] } } };
const RULES = { id: 'rules-1', type: 'group-rules', text: 'Deel1205', source: { groupId: CIRCLE, rules: { name: 'Deel1205', version: 1 }, version: 1 } };

const railOn = (log, stores, id) => makeItemsRail({
  eventLog: log, circleIdentityFor: async () => id, myRef: 'webid:me', callSkill: async () => ({}),
  storeFor: (cid) => stores.getStore(cid), verifyBinding: async () => true, judge: { manifests: () => manifests },
});
const snap = (who, item) => signSpine(who, { kind: 'snapshot', circleId: CIRCLE, subject: item.id, payload: { item, authorRef: 'webid:me' }, parent: null });

describe('a rules head with a snapshot on the items log, across a restart', () => {
  it('the circle opens before the settings lane answers, then it answers: the rules head is still there', async () => {
    const id = await AgentIdentity.generate(new VaultMemory());
    const registry = createRegistry(); registerCanonicalTypes(registry);
    const stores = createCircleStores({ dataSource: memoryDataSource(), registry });
    const store = stores.getStore(CIRCLE);
    await store.put(RULES, { sync: false });

    // before the restart: the circle's signed settings v1 is known, and the founder's own write of the rules head went out
    // as a snapshot (what an older build's store hook did): this device's own add
    const before = new EventLog({ initial: [], muted: [] });
    noteKeptPolicyChanges(before, CIRCLE, [V1]);
    const made = await store.get('rules-1');
    await railOn(before, stores, id).append(CIRCLE, { kind: 'snapshot', subject: made.id, payload: { item: made } });
    expect(before.query().filter((e) => e?.type === 'items').length, 'the snapshot is on the items log').toBe(1);
    expect((await store.get('rules-1'))?.text, 'the row as it was').toBe('Deel1205');

    // the restart: the same log entries and store, nothing kept in memory; the settings lane is there but has not answered
    const log = new EventLog({ initial: before.query(), muted: [] });
    let answer = null;
    provideKeptPolicyChanges(log, () => new Promise((r) => { answer = r; }));
    const rail = railOn(log, stores, id);

    await rail.rebuildHead(CIRCLE);   // the circle opens
    expect((await store.get('rules-1'))?.text, 'opened before the settings lane answered: the rules head is still there').toBe('Deel1205');

    noteKeptPolicyChanges(log, CIRCLE, [V1]);   // the settings lane answers (the rail re-judges on it)
    answer?.();
    await rail.rejudge(CIRCLE);
    expect((await store.get('rules-1'))?.text, 'judged again with the settings known: the rules head is still there').toBe('Deel1205');
  });

  it('a remove of the rules head on the items lane leaves it: the lane never takes away what it never puts', async () => {
    const id = await AgentIdentity.generate(new VaultMemory());
    const registry = createRegistry(); registerCanonicalTypes(registry);
    const stores = createCircleStores({ dataSource: memoryDataSource(), registry });
    const store = stores.getStore(CIRCLE);
    await store.put(RULES, { sync: false });
    const log = new EventLog({ initial: [], muted: [] });
    noteKeptPolicyChanges(log, CIRCLE, [V1]);
    const rail = railOn(log, stores, id);
    await rail.ingest(CIRCLE, signSpine(id, { kind: 'remove', circleId: CIRCLE, subject: 'rules-1', payload: { id: 'rules-1', authorRef: 'webid:me' }, parent: null }));
    expect((await store.get('rules-1'))?.text).toBe('Deel1205');
  });
});
