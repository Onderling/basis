/**
 * A TASK ON A LIST TAKES SUBTASKS, IN THE LISTS VIEW. Since 2026-08-07 a subtask is a task CONTAINED by its parent
 * (the same containment a list uses for its entries), made by the tasks app's own spawn op, `addSubtask`, which holds
 * who may spawn one (the parent's confirmed claimant, its master, an admin) and the circle's approval depth. The Lists
 * view already paints a task's contained children nested under it; what was missing is the way in: a task accepted no
 * children, so its row had no "+ add", and an add there would have gone around the op as a plain contained entry.
 *
 * The declaration (`tasksInLists.js`: a task accepts a task, through `addSubtask`) gives the row its "+ add"; the
 * lists' add (`addToList`, which both shells' add form reaches through `submitListAdd`) hands an add under a task to
 * the subtask op, and never writes the child itself.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { createCircleStores, memoryDataSource } from '@onderling/item-store';
import { createRegistry, registerCanonicalTypes } from '@onderling/item-types';
import { makeCircleLists } from '@onderling/kring-host/circleLists';
import { makeListsOps, submitListAdd, listsViewer, createListsViewer } from '../src/v2/listsOps.js';
import { bootRealAgentNode, teardown } from './support/pairRealAgents.js';
import { ensureHouseholdLists } from '../src/v2/householdTemplate.js';
import { HOUSEHOLD_BOT_STORE_OPTS } from '../src/v2/householdBotStore.js';

const t = (k, p) => (p ? `${k} ${JSON.stringify(p)}` : k);
const C = 'c1';

function fresh(seams = {}) {
  const registry = createRegistry();
  registerCanonicalTypes(registry);
  const stores = createCircleStores({ dataSource: memoryDataSource(), registry });
  const storeFor = (cid) => stores.getStore(cid);
  const ops = makeListsOps({ storeFor, t, activeCircle: () => C, localActor: 'me', ...seams });
  return { ops, store: stores.getStore(C), svc: makeCircleLists({ storeFor }) };
}

async function listWithTask(ops) {
  const list = await ops.createList({ circleId: C, text: 'Klusjes' });
  const task = await ops.addToList({ circleId: C, list: list.itemId, text: 'Schuur opruimen', kind: 'task' });
  expect(task).toMatchObject({ ok: true, kind: 'task' });
  return { list, task };
}

describe('a task on a list takes subtasks', () => {
  it('the task\'s row in the Lists view offers "+ add", and its one kind is a task made by addSubtask', async () => {
    const { ops, svc } = fresh();
    const { list, task } = await listWithTask(ops);
    const canAddFor = async (viewer) => (await svc.tree(C, list.itemId, { viewer })).children.find((c) => c.id === task.itemId)?.canAdd;
    expect(await canAddFor({ id: 'me', isAdmin: true }), 'a task row has no "+ add" in the Lists view').toBe(true);
    // the row offers it only where the subtask op would take it: a member who is not its master or holder is refused
    expect(await canAddFor({ id: 'someone', isAdmin: false })).toBe(false);
    const { kinds, ambiguous } = svc.addKinds('task');
    expect(ambiguous).toBe(false);
    expect(kinds).toEqual([{ type: 'task', op: 'addSubtask' }]);
  });

  it('an add under a task goes through the subtask op, with the task as parent, and the reply names the task', async () => {
    const calls = [];
    const { ops, store } = fresh({
      addSubtask: async ({ circleId, parentId, text, ctx }) => {
        calls.push({ circleId, parentId, text, door: ctx?.door });
        return { queued: false, task: { id: 'sub-1', text } };
      },
    });
    const { task } = await listWithTask(ops);
    const before = (await store.list()).length;
    const r = await ops.addToList({ circleId: C, list: task.itemId, text: 'Fietsen eruit' }, { door: 'tap' });
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true, itemId: 'sub-1', kind: 'task', list: 'Schuur opruimen' });
    expect(calls).toEqual([{ circleId: C, parentId: task.itemId, text: 'Fietsen eruit', door: 'tap' }]);
    expect((await store.list()).length, 'the lists wrote the child themselves, around the subtask op').toBe(before);
  });

  it('a refusal of the subtask op is a refusal of the add, and keeps the typed text', async () => {
    const { ops } = fresh({ addSubtask: async () => ({ error: 'only the parent\'s assignee, master, or an admin/coordinator may spawn sub-tasks', errorKey: 'circle.tasks.subtask_not_allowed', code: 'not-allowed' }) });
    const { task } = await listWithTask(ops);
    const callSkill = (app, op, args, ctx) => ops[op](args, ctx);
    const { result, keepText } = await submitListAdd({ callSkill, circleId: C, target: task.itemId, text: 'Fietsen eruit' });
    expect(result?.ok).toBe(false);
    // a refusal that still comes (the rule changed between paint and tap) reads in the person's language
    expect(result?.error).toBe('circle.tasks.subtask_not_allowed');
    expect(result?.errorKey).toBe('circle.tasks.subtask_not_allowed');
    expect(keepText).toBe('Fietsen eruit');
  });

  it('a held subtask (past the circle\'s approval depth) is an answered add that says it waits', async () => {
    const { ops } = fresh({ addSubtask: async () => ({ queued: true, requestId: 'req-1', newDepth: 4, threshold: 3 }) });
    const { task } = await listWithTask(ops);
    const r = await ops.addToList({ circleId: C, list: task.itemId, text: 'Diep' });
    expect(r).toMatchObject({ ok: true, queued: true });
    expect(r.message).toContain('circle.lists.subtask_held');
  });

  it('a provisional subtask (the claim is not confirmed yet) is an answered add that says it waits on the claim', async () => {
    const { ops } = fresh({ addSubtask: async () => ({ queued: false, provisional: true, task: { id: 'sub-p' }, depth: 2 }) });
    const { task } = await listWithTask(ops);
    const r = await ops.addToList({ circleId: C, list: task.itemId, text: 'Later' });
    expect(r).toMatchObject({ ok: true, provisional: true, itemId: 'sub-p' });
    expect(r.message, 'it said "added" for a subtask that does not show under its task yet').toContain('circle.lists.subtask_provisional');
  });

  it('with no subtask op composed, an add under a task is refused and nothing is written', async () => {
    const { ops, store } = fresh();
    const { task } = await listWithTask(ops);
    const before = (await store.list()).length;
    const r = await ops.addToList({ circleId: C, list: task.itemId, text: 'Fietsen eruit' });
    expect(r.ok).toBe(false);
    expect((await store.list()).length).toBe(before);
  });
});

describe('who is looking at the Lists view: the one viewer both shells ask', () => {
  it('the self in that circle when known, else whoAmI; an admin by the circle\'s roster', async () => {
    const asked = [];
    const callSkill = async (app, op, args) => {
      asked.push(op);
      if (op === 'whoAmI') return { webid: 'me-general' };
      if (op === 'listGroupMembers') return { members: [{ webid: 'me-persona', role: 'admin' }, { webid: 'me-general', role: 'member' }] };
      return null;
    };
    expect(await listsViewer(C, { callSkill, self: 'me-persona' })).toEqual({ id: 'me-persona', isAdmin: true });
    expect(asked).not.toContain('whoAmI');
    expect(await listsViewer(C, { callSkill })).toEqual({ id: 'me-general', isAdmin: false });
  });

  it('a viewer that cannot be told is nobody (no "+ add" under a task), never a guess', async () => {
    expect(await listsViewer(C, { callSkill: async () => { throw new Error('down'); } })).toEqual({ id: null, isAdmin: null });
    expect(await listsViewer(C, {})).toEqual({ id: null, isAdmin: null });
  });
});

describe('the viewer a lists view keeps, per circle', () => {
  it('is kept once known, asked again while the roster has not answered, and never carried to another circle', async () => {
    let rosterUp = false;
    let asks = 0;
    const callSkill = async (app, op, args) => {
      if (op === 'listGroupMembers') {
        asks += 1;
        if (!rosterUp) throw new Error('no roster yet');
        return { members: [{ webid: 'me-in-a', role: 'admin' }, { webid: 'me-in-b', role: 'member' }].filter((m) => m.webid.endsWith(args.groupId)) };
      }
      return null;
    };
    const selfIn = (cid) => `me-in-${cid}`;
    const viewers = createListsViewer({ callSkill, selfIn });
    expect(await viewers.now('a')).toEqual({ id: 'me-in-a', isAdmin: null });
    rosterUp = true;
    expect(await viewers.now('a')).toEqual({ id: 'me-in-a', isAdmin: true });
    const before = asks;
    expect(await viewers.now('a')).toEqual({ id: 'me-in-a', isAdmin: true });
    expect(asks, 'a known viewer is asked again').toBe(before);
    expect(await viewers.now('b'), 'circle a\'s viewer was carried to circle b').toEqual({ id: 'me-in-b', isAdmin: false });
  });
});

describe('a task on a list takes subtasks, composed as the box composes it', () => {
  const nodes = [];
  afterAll(() => teardown(nodes));

  it('the subtask is made by the tasks engine, contained by the task, and shown under it in the list\'s tree', async () => {
    const node = await bootRealAgentNode('bot', { itemsLane: true, agentOpts: { ...HOUSEHOLD_BOT_STORE_OPTS } });
    nodes.push(node);
    const call = (a, o, x, ctx) => node.agent.callSkill(a, o, x, ctx);
    await ensureHouseholdLists({ callSkill: call, t: (k) => ({ 'circle.lists.template.chores': 'Klusjes' }[k] ?? k.split('.').pop()) });
    const task = await call('lists', 'addToList', { list: 'Klusjes', text: 'band plakken' });
    expect(task).toMatchObject({ ok: true, kind: 'task' });
    const claim = await call('tasks', 'claimTask', { id: task.itemId });
    expect(claim?.error, JSON.stringify(claim)).toBeUndefined();
    const sub = await call('lists', 'addToList', { list: task.itemId, text: 'ventiel nakijken' });
    expect(sub, JSON.stringify(sub)).toMatchObject({ ok: true, kind: 'task' });
    const lists = await call('lists', 'listLists', {});
    const klusjes = lists.items.find((l) => l.label === 'Klusjes');
    const entries = await call('lists', 'listEntries', { list: klusjes.id });
    expect(JSON.stringify(entries)).toContain('band plakken');
    const open = await call('tasks', 'listOpen', {});
    const made = (open?.items ?? []).find((x) => x.id === sub.itemId);
    expect(made, 'the tasks engine does not know the subtask').toBeTruthy();
    expect(made.containedBy, 'the subtask does not hang under its task').toContain(task.itemId);
  }, 90_000);
});
