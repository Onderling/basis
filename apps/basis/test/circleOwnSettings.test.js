/**
 * A circle's settings carry the person's own switches for that circle (the member override), on both shells, saved at
 * once: "Tasks → My things" (the claim mirror reads it), "Agents may contact me" (the secure agent's inbound gate
 * reads it; that it binds through the shells' membrane is agentsMayContactMeBites.test.js), "Lines I want to see" (the
 * conversation's notices read it) and "What I take part in" (the capability gate reads the opt-outs).
 */
import { describe, it, expect, afterAll } from 'vitest';
import { bootRealAgentNode, teardown } from './support/pairRealAgents.js';
import { createMemberOverrideStore } from '../src/v2/circlePolicyStore.js';
import { circleOwnRows, circleOwnPatch } from '../src/v2/circleOwnSettings.js';
import { NOTICE_KINDS, wantsNotice } from '../src/v2/noticeSettings.js';
import { circleOwnRowLabel, circleOwnParts, circleOwnFoldLabel } from '../src/v2/circleOwnSettings.js';
import { circleCapabilityVerdict } from '../src/v2/circleActGate.js';

const nodes = [];
afterAll(async () => { await teardown(...nodes); });
const until = async (read, ok, ms = 4000) => {
  const end = Date.now() + ms;
  let v = await read();
  while (!ok(v) && Date.now() < end) { await new Promise((r) => setTimeout(r, 50)); v = await read(); }
  return v;
};
const memoryStore = () => { const s = new Map(); return createMemberOverrideStore({ load: async (id) => s.get(id) ?? null, save: async (id, v) => { s.set(id, v); } }); };

describe("a circle's own settings row", () => {
  it('names the switch, reads it from the override, and its patch is the one the claim mirror reads', async () => {
    expect(circleOwnRows({}).map((r) => [r.key, r.labelKey, r.on])).toEqual([
      ['tasksToPersonal', 'circle.override.tasksToPersonal', false],
      ['agentsMayContactMe', 'circle.override.agentsMayContactMe', true],
      ...NOTICE_KINDS.map((k) => [`notice:${k}`, `circle.notices.${k}`, wantsNotice(k, { policy: null, override: {} })]),
    ]);
    // the lines I want to see are ONE fold of their own ("Lines I want to see · 5 of 5")
    expect(circleOwnRows({}).filter((r) => r.fold === 'notices' && r.foldKey === 'circle.override.notices')).toHaveLength(NOTICE_KINDS.length);
    const fold = circleOwnParts(circleOwnRows({})).find((p) => p.kind === 'fold' && p.app === 'notices');
    expect(fold.total).toBe(NOTICE_KINDS.length);
    expect(circleOwnFoldLabel(fold, (k, o) => (o ? `${k}|${o.app}|${o.on}|${o.total}` : k))).toBe(`circle.override.fold|circle.override.notices|${fold.on}|${NOTICE_KINDS.length}`);
    const store = memoryStore();
    await store.update('c-buurt', circleOwnPatch('tasksToPersonal', true));
    expect(circleOwnRows(await store.get('c-buurt'))[0].on).toBe(true);
    expect(circleOwnRows(await store.get('c-werk'))[0].on).toBe(false);
    expect(() => circleOwnPatch('chatOff', true)).toThrow();
    expect(() => circleOwnPatch('notice:bogus', true)).toThrow();
  });

  it('a line kind switched in the row is the one the conversation reads, over the circle\'s default', async () => {
    const store = memoryStore();
    const policy = { notices: { joined: true } };
    await store.update('c-buurt', circleOwnPatch('notice:joined', false));
    const o = await store.get('c-buurt');
    expect(wantsNotice('joined', { policy, override: o })).toBe(false);
    expect(circleOwnRows(o, { policy }).find((r) => r.key === 'notice:joined').on).toBe(false);
    expect(circleOwnRows(await store.get('c-werk'), { policy }).find((r) => r.key === 'notice:joined').on).toBe(true);
  });

  it('switched on in the row, a task taken in the circle shows in "On your list"; the circle left off shows nothing', async () => {
    const node = await bootRealAgentNode('own'); nodes.push(node);
    const { agent } = node;
    const store = memoryStore();
    agent.useClaimMirror({ getOverride: (id) => store.get(id) });
    await store.update('c-buurt', circleOwnPatch('tasksToPersonal', true));
    for (const circleId of ['c-buurt', 'c-werk']) {
      const text = `klus in ${circleId}`;
      await agent.callSkill('tasks', 'addTask', { circleId, text });
      const row = ((await agent.callSkill('tasks', 'listOpen', { circleId }))?.items ?? []).find((t) => (t.text ?? t.title) === text);
      await agent.callSkill('tasks', 'claimTask', { circleId, id: row?.id });
    }
    const mine = await until(() => agent.onYourList('c-buurt'), (l) => l.length > 0);
    expect(mine.map((e) => e.text)).toEqual(['klus in c-buurt']);
    expect(await agent.onYourList('c-werk')).toEqual([]);
  }, 60_000);

  it('a capability the circle leaves optional is a row; switched off there, the gate refuses that act in that circle', async () => {
    const manifest = {
      app: 'tasks', itemTypes: ['task'],
      nouns: { task: { atoms: ['add', 'complete'] } },
      operations: [
        { id: 'addTask', verb: 'add', appliesTo: { type: 'task' } },
        { id: 'doneTask', verb: 'complete', appliesTo: { type: 'task' } },
      ],
    };
    const sources = [{ manifest }];
    // the admin made "add task" required (no row) and "complete task" optional (a row)
    const policy = { apps: ['tasks'], capabilities: { 'tasks add task': { freedom: 'required' }, 'tasks complete task': { freedom: 'optional' } } };
    const store = memoryStore();
    const caps = (o) => circleOwnRows(o, { policy, sources }).filter((r) => r.groupKey === 'circle.override.capabilities');
    expect(caps(await store.get('c-buurt')).map((r) => [r.key, r.on])).toEqual([['cap:tasks complete task', true]]);
    const t = (k) => ({ 'circle.settings.verb.complete': 'Complete', 'noun.task': 'task' })[k] ?? k;
    expect(circleOwnRowLabel(caps({})[0], t)).toBe('Complete · task');
    const verdict = async (op) => circleCapabilityVerdict({ app: 'tasks', op: manifest.operations.find((o) => o.id === op), manifests: [manifest], policy, optOuts: (await store.get('c-buurt'))?.capabilityOptOuts });
    expect((await verdict('doneTask')).allow).toBe(true);
    await store.update('c-buurt', circleOwnPatch('cap:tasks complete task', false, await store.get('c-buurt')));
    expect(caps(await store.get('c-buurt'))[0].on).toBe(false);
    expect(await verdict('doneTask')).toEqual({ allow: false, code: 'capability-denied' });
    expect((await verdict('addTask')).allow).toBe(true);
    await store.update('c-buurt', circleOwnPatch('cap:tasks complete task', true, await store.get('c-buurt')));
    expect((await verdict('doneTask')).allow).toBe(true);
  });

  const appManifest = (app, atoms) => ({
    app, itemTypes: ['item'], nouns: { item: { atoms } },
    operations: atoms.map((a) => ({ id: `${a}${app}`, verb: a, appliesTo: { type: 'item' } })),
  });

  it('the rows cover the apps the gate binds, as the join consent does: one scope, read the same three ways', async () => {
    const { circleCapabilityApps } = await import('../src/v2/capabilityScope.js');
    const { buildJoinConsentModel } = await import('../src/v2/circleConsent.js');
    const manifests = [appManifest('tasks', ['add', 'complete']), appManifest('lists', ['add']), appManifest('household', ['add'])];
    const sources = manifests.map((manifest) => ({ manifest }));
    const rowApps = (policy, o = {}) => [...new Set(circleOwnRows(o, { policy, sources }).filter((r) => r.capability).map((r) => r.capability.app))];
    const consentApps = (policy) => [...new Set(buildJoinConsentModel(sources, policy).items.map((i) => i.app))];
    const gateApps = (policy) => manifests.filter((m) => circleCapabilityVerdict({ app: m.app, op: m.operations[0], manifests, policy }).code !== 'app-disabled').map((m) => m.app);
    // every act left optional by the admin (the default is required: no rows), so the scope is what is compared
    const capabilities = { 'tasks add item': { freedom: 'optional' }, 'tasks complete item': { freedom: 'optional' }, 'lists add item': { freedom: 'optional' }, 'household add item': { freedom: 'optional' } };
    for (const bare of [{}, { features: { lists: true } }, { apps: ['tasks'] }, { apps: ['tasks'], features: { lists: true, tasks: false } }]) {
      const policy = { ...bare, capabilities };
      const scope = circleCapabilityApps(sources, policy);
      expect(rowApps(policy), JSON.stringify(policy)).toEqual(scope);
      expect(consentApps(policy), JSON.stringify(policy)).toEqual(scope);
      expect(gateApps(policy), JSON.stringify(policy)).toEqual(scope);
    }
    // a circle without a recipe has no lists tab, so no lists rows; the core household list is always there
    expect(rowApps({ capabilities })).toEqual(['tasks', 'household']);
  });

  it('an opt-out the person holds always has its row, also for an app outside the scope now', () => {
    const sources = [appManifest('tasks', ['add']), appManifest('lists', ['add'])].map((manifest) => ({ manifest }));
    // declined at join while lists was on; the admin has turned lists off since
    const rows = circleOwnRows({ capabilityOptOuts: ['lists add item'] }, { policy: { apps: ['tasks'], features: { lists: false }, capabilities: { 'tasks add item': { freedom: 'optional' } } }, sources });
    expect(rows.filter((r) => r.capability).map((r) => [r.key, r.on])).toEqual([['cap:tasks add item', true], ['cap:lists add item', false]]);
  });

  it('the capability rows are folded per app, closed, with the count taken part in; a privacy floor stays outside the fold', () => {
    const sources = [appManifest('tasks', ['add', 'complete']), appManifest('lists', ['add'])].map((manifest) => ({ manifest }));
    const policy = { features: { lists: true }, capabilities: { 'tasks add item': { privacyFloor: true }, 'tasks complete item': { freedom: 'optional' }, 'lists add item': { freedom: 'optional' } } };
    const parts = circleOwnParts(circleOwnRows({ capabilityOptOuts: ['tasks complete item'] }, { policy, sources }));
    const caps = parts.slice(parts.findIndex((p) => p.kind === 'head' && p.key === 'circle.override.capabilities'));
    expect(caps.map((p) => p.kind === 'fold' ? `fold ${p.app} ${p.on}/${p.total}` : p.kind === 'row' ? `row ${p.row.key}` : `head ${p.key}`)).toEqual([
      'head circle.override.capabilities', 'row cap:tasks add item', 'fold tasks 0/1', 'fold lists 1/1',
    ]);
    const t = (k, o) => ({ 'circle.settings.app.tasks': 'Tasks', 'circle.override.fold': `${o?.app} · ${o?.on} of ${o?.total}` })[k] ?? k;
    expect(circleOwnFoldLabel(caps[2], t)).toBe('Tasks · 0 of 1');
    // every row is still one the page paints: the other parts come before, each under its own head
    expect(parts.filter((p) => p.kind === 'row').length + parts.filter((p) => p.kind === 'fold').reduce((n, f) => n + f.rows.length, 0))
      .toBe(circleOwnRows({}, { policy, sources }).length);
  });
});

describe('take-part rows only where an admin asked for them', () => {
  const capRows = (o, policy, sources) => circleOwnRows(o, { policy, sources }).filter((r) => r.capability);

  it('a default circle has none; an admin\'s explicit optional is one row', async () => {
    const { catalogueManifests } = await import('../src/v2/manifestSources.js');
    const { DEFAULT_CIRCLE_POLICY } = await import('../src/v2/circlePolicy.js');
    const sources = catalogueManifests().map((manifest) => ({ manifest }));
    expect(capRows({}, DEFAULT_CIRCLE_POLICY, sources)).toHaveLength(0);
    const policy = { ...DEFAULT_CIRCLE_POLICY, capabilities: { 'tasks add task': { freedom: 'optional' } } };
    expect(capRows({}, policy, sources).map((r) => r.key)).toEqual(['cap:tasks add task']);
  });

  it('an opt-out the person holds at the default keeps its row and stays refused, until an admin makes it required', () => {
    const manifest = {
      app: 'tasks', itemTypes: ['task'], nouns: { task: { atoms: ['add', 'complete'] } },
      operations: [{ id: 'addTask', verb: 'add', appliesTo: { type: 'task' } }, { id: 'doneTask', verb: 'complete', appliesTo: { type: 'task' } }],
    };
    const sources = [{ manifest }];
    const override = { capabilityOptOuts: ['tasks complete task'] };
    const verdict = (policy) => circleCapabilityVerdict({ app: 'tasks', op: manifest.operations[1], manifests: [manifest], policy, optOuts: override.capabilityOptOuts });
    const policy = { apps: ['tasks'] };
    expect(capRows(override, policy, sources).map((r) => [r.key, r.on])).toEqual([['cap:tasks complete task', false]]);
    expect(verdict(policy)).toEqual({ allow: false, code: 'capability-denied' });
    // the admin's explicit required: the act binds everyone, and the row goes
    const required = { apps: ['tasks'], capabilities: { 'tasks complete task': { freedom: 'required' } } };
    expect(capRows(override, required, sources)).toHaveLength(0);
    expect(verdict(required).allow).toBe(true);
  });
});
