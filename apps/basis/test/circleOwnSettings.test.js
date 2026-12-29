/**
 * A circle's settings carry the person's own switches for that circle (the member override), on both shells, saved at
 * once: "Tasks → My things" (the claim mirror reads it), "Agents may contact me" (the secure agent's inbound gate
 * reads it), "Lines I want to see" (the conversation's notices read it) and "What I take part in" (the capability
 * gate reads the opt-outs).
 */
import { describe, it, expect, afterAll } from 'vitest';
import { bootRealAgentNode, teardown } from './support/pairRealAgents.js';
import { createMemberOverrideStore } from '../src/v2/circlePolicyStore.js';
import { circleOwnRows, circleOwnPatch } from '../src/v2/circleOwnSettings.js';
import { createSecureAgent } from '@onderling/secure-agent';
import { VaultMemory } from '@onderling/vault';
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
    expect(circleOwnRows({}).filter((r) => r.groupKey === 'circle.override.notices')).toHaveLength(NOTICE_KINDS.length);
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

  it('"Agents may contact me" switched off in the row: the secure agent drops an inbound agent of that circle', async () => {
    const store = memoryStore();
    const bot = { webid: 'https://bot.example/#me', pubKey: 'pk-bot', stableId: 'sid-bot', relation: 'agent' };
    const mm = {
      async resolveByPubKey(pk) { return pk === bot.pubKey ? bot : null; },
      async resolveByWebid(w) { return w === bot.webid ? bot : null; },
      async resolveByStableId(s) { return s === bot.stableId ? bot : null; },
    };
    const sa = await createSecureAgent({
      vault: new VaultMemory(),
      identityResolver: mm,
      circleEnforcement: {
        groupsIndex: { groupsFor: () => ['c-buurt'] },
        getOverride: (id) => store.get(id),   // the store the row writes, as circleMembrane.js wires it
        getCirclePolicy: async () => ({ agents: 'yes' }),
        memberMap: mm,
        getCircleIdForEnv: () => 'c-buurt',
      },
    });
    try {
      sa.agent.security.registerPeer('app.bot.111', 'pk-bot');
      expect(await sa.circleEnforcement.isInboundBlocked({ _from: 'app.bot.111' })).toBe(false);
      await store.update('c-buurt', circleOwnPatch('agentsMayContactMe', false));
      expect(circleOwnRows(await store.get('c-buurt')).find((r) => r.key === 'agentsMayContactMe').on).toBe(false);
      expect(await sa.circleEnforcement.isInboundBlocked({ _from: 'app.bot.111' })).toBe(true);
      await store.update('c-buurt', circleOwnPatch('agentsMayContactMe', true));
      expect(await sa.circleEnforcement.isInboundBlocked({ _from: 'app.bot.111' })).toBe(false);
    } finally { await sa.shutdown(); }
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

  it('a circle without a recipe shows rows only for the apps it has, never for an app outside them', () => {
    const sources = [appManifest('tasks', ['add', 'complete']), appManifest('basis', ['add', 'remove']), appManifest('lists', ['add'])].map((manifest) => ({ manifest }));
    const apps = (policy) => [...new Set(circleOwnRows({}, { policy, sources }).filter((r) => r.capability).map((r) => r.capability.app))];
    // no recipe, no apps chosen: the circle has the circle apps, and basis (the account's own) is not one of them
    expect(apps({})).toEqual(['tasks', 'lists']);
    // the admin (or a recipe) chose tasks only
    expect(apps({ apps: ['tasks'] })).toEqual(['tasks']);
  });

  it('the capability rows are folded per app, closed, with the count taken part in; a privacy floor stays outside the fold', () => {
    const sources = [appManifest('tasks', ['add', 'complete']), appManifest('lists', ['add'])].map((manifest) => ({ manifest }));
    const policy = { capabilities: { 'tasks add item': { privacyFloor: true } } };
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
