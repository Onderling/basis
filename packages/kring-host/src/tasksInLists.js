/**
 * tasksInLists — the TASKS app's `accepts` declaration over the lists substrate (surfacing).
 *
 * This is the composition seam the -SPIKE (plans PLAN-capabilities-tasks-roles.md "-SPIKE VERDICT")
 * decided on: a `list` and a `list-item` ALSO accept `task` CHILDREN — making the long-advertised
 * "offer→list→tasks→…" nesting REAL — with NO new type and WITHOUT unifying `task` with `list-item` (they
 * stay DISTINCT: `list-item` is a deliberate 3-field leaf; `task` carries the full status/assignee/DoD
 * lifecycle). `buildAcceptsPolicy` merges this per container type (first-declarer-per-child-type wins), so
 * `list` → `[list-item (default), task]`: a bare "add" still creates a `list-item`, while the shell's type
 * picker (`acceptsFor`/`addKinds`) now also offers `task`. `task` is a NON-DEFAULT alternative — it never
 * displaces the default checklist row.
 *
 * `task` is the canonical noun from `@onderling/item-types` (registered on the lists store's registry via
 * `registerCanonicalTypes`), so no extra type registration is needed for a container to hold task children.
 *
 * A `task` ALSO accepts a `task` child: its SUBTASK. Subtasks live on containment since 2026-08-07 (the spawn verb
 * `spawnSubtask` contains the child in its parent, no `parentTaskId`), so the Lists view that paints a list's tree
 * paints a task's subtasks under it, and this entry gives the task's row its "+ add". The child is made by the tasks
 * app's own `addSubtask` op, never as a plain contained entry: that op holds who may spawn one (the parent's confirmed
 * claimant, its master, an admin or coordinator) and the circle's approval depth. The lists' add (`addToList`) hands
 * an add under a task to it.
 */
export const TASKS_ACCEPTS_MANIFEST = Object.freeze({
  app: 'tasks',
  accepts: {
    // A `list` / a `list-item` ALSO accepts a `task` child — offered ALONGSIDE `list-item` (which stays the
    // default), so a bare add keeps making a checklist row and the picker gains `task` as an alternative.
    list:        [{ type: 'task', op: 'addTask' }],
    'list-item': [{ type: 'task', op: 'addTask' }],
    // A task accepts a task: its subtask, made by the tasks app's spawn op (who may, how deep: that op's).
    task:        [{ type: 'task', op: 'addSubtask' }],
  },
});
