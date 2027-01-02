/**
 * tasksOps — the task noun's verbs over the circle's ONE store, beside `listsOps` and the bot's calendar ops.
 *
 * A chore is a typed item (`task`) in the circle's store, next to the list lines and the appointments. Its verbs are
 * the tasks engine's own (`TASK_CORES`, `EDIT_TASK_CORE` from `@onderling-app/tasks`), called over a circle made of
 * the bot's view of that store: the item store's verbs (`createTaskStore`) gated by the role policy the composition
 * hands in, and the circle's live state (paused, archived) as the tasks engine holds it. So a bot accepts the fields
 * the engine accepts and refuses what it refuses; the op ids and the answers are the engine's (`{task}`, `{result}`,
 * `{items}`, `{id}`), so the door's reply shaping reads them unchanged.
 *
 * Who acts: a host (a household bot) serves several people through ONE key. That key is the authority every gate
 * reads (`hostActor`, and the circle's `hostKey`, so the engine's host-only `actor` rule lets it name a person); the
 * person a call is for (`args.actor`, put there by the door after its own role gate) is who the chore records — who
 * added it, who holds it, who completed it. "Mine" is the chores that person holds.
 */
import { createTaskStore } from '@onderling/item-store';
import { TASK_CORES, EDIT_TASK_CORE } from '@onderling-app/tasks';

/**
 * @param {object} a
 * @param {(circleId: string) => object} a.storeFor   the circle's CircleItemStore
 * @param {() => string|null} a.activeCircle           the circle a call names none of
 * @param {string} a.hostActor                         the key with authority (the bot's own)
 * @param {object} [a.rolePolicy]                      the item store's RolePolicy (absent: allow)
 * @param {(circleId: string) => (object|null|Promise<object|null>)} [a.liveCircleOf]
 *   the circle's live state as the tasks engine holds it (`{paused, archived}`; pause and archive are the engine's
 *   ops); absent or null: neither
 */
export function makeTasksOps({ storeFor, activeCircle, hostActor, rolePolicy = null, liveCircleOf = null } = {}) {
  if (typeof storeFor !== 'function') throw new TypeError('makeTasksOps: storeFor is required');
  if (typeof hostActor !== 'string' || !hostActor) throw new TypeError('makeTasksOps: hostActor is required');
  const taskStores = new Map();
  /** The circle the engine's verbs run over: the store's task verbs, the host, the live state. Null: no circle. */
  const circleOf = async (args) => {
    const circleId = args?.circleId ?? activeCircle?.() ?? null;
    if (!circleId) return null;
    if (!taskStores.has(circleId)) taskStores.set(circleId, createTaskStore(storeFor(circleId), { rolePolicy }));
    const liveCircle = (typeof liveCircleOf === 'function' ? await liveCircleOf(circleId) : null) ?? { circleId };
    return { itemStore: taskStores.get(circleId), hostKey: hostActor, liveCircle };
  };
  const ctx = { from: hostActor };
  const person = (args) => (typeof args?.actor === 'string' && args.actor ? args.actor : null);
  // the engine's verb over this call's circle; a call that reaches no circle answers as the engine's does
  const run = (core) => async (args = {}) => core(await circleOf(args), args, ctx);

  return {
    addTask:      run(TASK_CORES.addTask),
    /** The open chores, with the engine's filters: type, requiredSkill, assignee (a holder), status, text. */
    listOpen:     run(TASK_CORES.listOpen),
    /** The chores the person holds; with no person, every open chore (the painting shells' "my work"). */
    async listMine(args = {}) {
      const circle = await circleOf(args);
      return person(args) ? TASK_CORES.listMine(circle, args, ctx) : TASK_CORES.listOpen(circle, {}, ctx);
    },
    claimTask:    run(TASK_CORES.claimTask),
    completeTask: run(TASK_CORES.completeTask),
    /**
     * Reassign, or unassign with no `newAssignee`: the item store's own verb. The engine has no pure core for it (its
     * skill reads the wire parts), and unlike that skill this records the person the host acts for.
     */
    async reassignTask(args = {}) {
      const circle = await circleOf(args);
      if (!circle) return { error: 'circleId required' };
      const by = { actor: hostActor, ...(person(args) ? { onBehalfOf: person(args) } : {}) };
      return { task: await circle.itemStore.reassign(args.id, args.newAssignee ?? null, by) };
    },
    editTask:     run(EDIT_TASK_CORE),
    removeTask:   run(TASK_CORES.removeTask),
  };
}

/** The ops `makeTasksOps` answers — what a household bot no longer routes to the separate tasks agent. */
export const TASKS_IN_CIRCLE_OPS = Object.freeze(['addTask', 'listOpen', 'listMine', 'claimTask', 'completeTask', 'reassignTask', 'editTask', 'removeTask']);
