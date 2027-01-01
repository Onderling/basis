/**
 * FITNESS — a household bot's chores ARE the tasks engine's verbs, so the tasks hints hold on a bot too.
 *
 * The bot answers the task ops itself (`makeTasksOps`, over its view of the circle's one store) instead of asking
 * the separate tasks agent. Its ops once drifted from the engine's: listOpen read two of five filters, addTask and
 * editTask skipped the paused/archived gate and dropped fields, and the hints had to say "(not on a household bot)".
 * The fix made every op call the engine's own core (`TASK_CORES`, `EDIT_TASK_CORE`). This pins that, three ways:
 *   1. BEHAVIOUR: each op, driven with every param its manifest op declares (plus engine-only fields), in a live, a
 *      paused and an archived circle, answers what the engine's core answers over an equal store: the same fields
 *      kept, the same refusals.
 *   2. SOURCE: `tasksOps.js` calls no item-store verb of its own except `reassign` (the engine has no pure core for
 *      reassign; the store verb is the shared one).
 *   3. WORDS: no hint of an op the bot answers carries a household-bot exception.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MemorySource } from '@onderling/core';
import { CircleItemStore, createTaskStore } from '@onderling/item-store';
import { buildStandardRolePolicy, TASK_CORES, EDIT_TASK_CORE, tasksManifest } from '@onderling-app/tasks';
import { makeTasksOps, TASKS_IN_CIRCLE_OPS } from '../../src/v2/tasksOps.js';

const HOST = 'HOST-KEY';
const SRC = fileURLToPath(new URL('../../src/v2/tasksOps.js', import.meta.url));
const ENGINE = { ...TASK_CORES, editTask: EDIT_TASK_CORE };

/** Two fresh, equal worlds sharing one live state: the bot's ops over one store, the engine's core over another. */
function worlds() {
  const mk = () => new CircleItemStore({ dataSource: new MemorySource(), rootContainer: 'pod://c/' });
  const rolePolicy = buildStandardRolePolicy({ [HOST]: 'admin' });
  const live = { liveCircle: { circleId: 'c', paused: false, archived: false } };
  const botStore = mk();
  const bot = makeTasksOps({ storeFor: () => botStore, activeCircle: () => 'c', hostActor: HOST, rolePolicy, liveCircleOf: () => live.liveCircle });
  const engineCircle = { itemStore: createTaskStore(mk(), { rolePolicy }), hostKey: HOST, get liveCircle() { return live.liveCircle; } };
  const engine = (op, args) => ENGINE[op](engineCircle, args, { from: HOST });
  return { bot, engine, live };
}

/** What may differ between two runs: generated ids, clocks, sync stamps. */
function shape(v) {
  return JSON.parse(JSON.stringify(v ?? null, (k, x) => {
    if (/^(_lastSync|_sync)$/.test(k) || /(At|Seq)$/.test(k)) return typeof x;
    if (typeof x === 'string' && /^[0-9A-HJKMNP-TV-Z]{26}$/.test(x)) return 'ulid';
    return x;
  }));
}

/** Every param the manifest declares for the op, with a value of its kind. */
function declaredArgs(op) {
  const out = {};
  for (const p of tasksManifest.operations.find((o) => o.id === op)?.params ?? []) {
    out[p.name] = p.kind === 'enum' ? p.of[p.of.length - 1] : p.kind === 'number' ? 60000 : 'x';
  }
  return out;
}

// each case: [op, args given the seeded task's id]; engine-only fields ride along on add and edit
const CASES = [
  ['addTask', () => ({ ...declaredArgs('addTask'), text: 'ramen', actor: 'telegram:7', maxAssignees: 2, requiredSkills: ['glas'], estimateMinutes: 30 })],
  ['listOpen', () => ({})],
  ['listOpen', () => ({ status: 'claimed', requiredSkill: 'glas', text: 'seed' })],
  ['listOpen', () => ({ assignee: 'telegram:7' })],
  ['listOpen', () => ({ type: 'list-item' })],
  ['listMine', () => ({ actor: 'telegram:7' })],
  ['claimTask', (id) => ({ id, actor: 'telegram:9' })],
  ['completeTask', (id) => ({ id, actor: 'telegram:7' })],
  ['editTask', (id) => ({ ...declaredArgs('editTask'), id, dueAt: 123, requiredSkills: ['verf'], scheduledAt: 456, dependencies: [], actor: 'telegram:7' })],
  ['editTask', (id) => ({ id })],
  ['editTask', () => ({ id: 'nope', text: 'y' })],
  ['removeTask', (id) => ({ id })],
];
const STATES = { live: {}, paused: { paused: true }, archived: { archived: true } };

describe('a household bot\'s task ops are the engine\'s verbs', () => {
  for (const [state, patch] of Object.entries(STATES)) {
    for (const [op, argsOf] of CASES) {
      it(`${op} ${JSON.stringify(argsOf('<id>'))} in a ${state} circle answers as the engine does`, async () => {
        const { bot, engine, live } = worlds();
        // seed both worlds alike while the circle is live, then set the state the call meets
        const seed = { text: 'seed', requiredSkills: ['glas'], actor: 'telegram:7' };
        const a = (await bot.addTask(seed)).task;
        const b = (await engine('addTask', seed)).task;
        await bot.claimTask({ id: a.id, actor: 'telegram:7' });
        await engine('claimTask', { id: b.id, actor: 'telegram:7' });
        live.liveCircle = { ...live.liveCircle, ...patch };
        const got = await bot[op](argsOf(a.id)).catch((e) => ({ threw: e?.code ?? e?.message }));
        const want = await engine(op, argsOf(b.id)).catch((e) => ({ threw: e?.code ?? e?.message }));
        expect(shape(got)).toEqual(shape(want));
      });
    }
  }

  it('the cases cover every op the bot answers (reassignTask: the store verb, below)', () => {
    const covered = new Set([...CASES.map(([op]) => op), 'reassignTask']);
    expect(TASKS_IN_CIRCLE_OPS.filter((op) => !covered.has(op))).toEqual([]);
  });

  it('tasksOps.js calls no item-store verb of its own but reassign', () => {
    const src = readFileSync(SRC, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    const own = [...src.matchAll(/(?<!TASK_CORES)\.(addItems|update|listOpen|listClosed|claim|markComplete|removeItems|submit|approve|reject|revoke|reassign)\(/g)]
      .map((m) => m[1]).filter((v) => v !== 'reassign');
    expect(own).toEqual([]);
    expect(src).toMatch(/TASK_CORES/);
    expect(src).toMatch(/EDIT_TASK_CORE/);
  });

  it('no hint of an op the bot answers carries a household-bot exception', () => {
    const hints = TASKS_IN_CIRCLE_OPS.map((id) => [id, tasksManifest.operations.find((o) => o.id === id)?.surfaces?.chat?.hint ?? '']);
    expect(hints.filter(([, h]) => /household bot|huishoudbot/i.test(h))).toEqual([]);
  });
});
