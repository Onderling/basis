/**
 * A circle's RULES HEAD (`group-rules`) is carried by its own lane, never by the items lane. If a snapshot of it is on the
 * items lane's log anyway (a catch-up republish signed one; a peer served one), judging the circle's items again must
 * never take the row away: the items lane refuses to put a rules head on the circle's head, so a rebuild that deleted
 * it first would leave the circle without its name.
 */
import { describe, it, expect } from 'vitest';
import { AgentIdentity, signSpine } from '@onderling/core';
import { VaultMemory } from '@onderling/vault';
import { memoryDataSource, createCircleStores } from '@onderling/item-store';
import { createRegistry, registerCanonicalTypes } from '@onderling/item-types';
import { EventLog } from '../../src/eventLog.js';
import { makeItemsRail, makeItemsEmitter } from '../../src/v2/itemsRail.js';
import { noteKeptPolicyChanges } from '../../src/v2/keptPolicyChanges.js';
import { POLICY_UPDATE_KIND } from '../../src/v2/policyUpdateLane.js';
import { allManifests } from '../../src/v2/manifestSources.js';

const CIRCLE = 'circle:named';
const manifests = allManifests();
const change = (version, policy, items, hash) => ({ kind: POLICY_UPDATE_KIND, author: 'admin', hash, payload: { policy, version, contentUpTo: { items, chat: [] } } });
const ON = {};
const ADD_OFF = { capabilities: { 'tasks add task': { enabled: false } } };
const RULES = { id: 'rules-1', type: 'group-rules', text: 'Kaartproef', source: { groupId: CIRCLE, rules: { name: 'Kaartproef', version: 1 }, version: 1 } };

async function rig() {
  const id = await AgentIdentity.generate(new VaultMemory());
  const log = new EventLog({ initial: [], muted: [] });
  const registry = createRegistry(); registerCanonicalTypes(registry);
  const stores = createCircleStores({ dataSource: memoryDataSource(), registry });
  const rail = makeItemsRail({
    eventLog: log, circleIdentityFor: async () => id, myRef: 'webid:me', callSkill: async () => ({}),
    storeFor: (cid) => stores.getStore(cid), verifyBinding: async () => true, judge: { manifests: () => manifests },
  });
  const store = stores.getStore(CIRCLE);
  await store.put(RULES, { sync: false });
  return { id, log, rail, store };
}
const snap = (who, item, parent = null) => signSpine(who, { kind: 'snapshot', circleId: CIRCLE, subject: item.id, payload: { item, authorRef: 'webid:me' }, parent });

describe('the items lane never signs a rules head or a roster row, whatever path asks', () => {
  it('the emitter refuses them before anything is appended or fanned; any other row goes out', async () => {
    const appended = []; const fanned = [];
    const rail = { append: async (cid, st) => { appended.push(st.subject); return { statement: { body: { ...st, hash: `h-${st.subject}` } } }; } };
    const emitter = makeItemsEmitter({ rail, fan: (cid, st) => fanned.push(st.body.subject) });
    expect(await emitter.snapshot(CIRCLE, RULES)).toBeNull();
    expect(await emitter.snapshot(CIRCLE, { id: 'trail-1', type: 'membership-redemption', source: { groupId: CIRCLE } })).toBeNull();
    expect(await emitter.snapshot(CIRCLE, { id: 't1', type: 'task', text: 'a task' })).toBeTruthy();
    expect(appended).toEqual(['t1']);
    expect(fanned).toEqual(['t1']);
  });
});

describe('the rules head stays when the items lane judges again', () => {
  for (const parent of [null, 'a-parent-nobody-holds']) {
    it(`a rules snapshot on the items log (parent ${parent ? 'unknown' : 'none'}), then a switch-off and a re-judge: the row stays`, async () => {
      const { id, log, rail, store } = await rig();
      noteKeptPolicyChanges(log, CIRCLE, [change(1, ON, [], 'p1')]);
      await rail.ingest(CIRCLE, snap(id, { ...(await store.get('rules-1')) }, parent));
      expect((await store.get('rules-1'))?.text, 'the landing refused it; the row as it was').toBe('Kaartproef');
      noteKeptPolicyChanges(log, CIRCLE, [change(1, ON, [], 'p1'), change(2, ADD_OFF, [], 'p2')]);
      await rail.rejudge(CIRCLE);
      expect((await store.get('rules-1'))?.text, 'judged again: the rules head is still here').toBe('Kaartproef');
      await rail.rejudge(CIRCLE, { reapply: true });
      expect((await store.get('rules-1'))?.text, 'rebuilt from the log: still here').toBe('Kaartproef');
    });
  }
});
