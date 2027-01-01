/**
 * circleControls — Tasks V1 Phase 10 lifecycle controls.
 *
 * Five skills:
 *
 *   - `pauseCircle()`      — admin/coord only. Sets `circle.paused = true`.
 *   - `unpauseCircle()`    — admin/coord only. Clears `circle.paused`.
 *   - `archiveCircle()`    — admin only. Sets `circle.archived = true`.
 *                          Reversible — does NOT delete items.
 *   - `unarchiveCircle()`  — admin only. Clears `circle.archived`.
 *
 * The pause/archive flags are honoured by `addTask` and `editTask` (in
 * `src/skills/index.js`) — when paused or archived, they return
 * `{error: 'circle-paused' | 'circle-archived'}` instead of writing.
 * The flags live in memory (`circleMutator`): gone at restart.
 *
 * Other skills (claim, complete, submit, approve, reject, revoke,
 * addSubtask) are NOT blocked by pause or archive — existing tasks keep
 * moving; only new tasks and task edits are refused.
 *
 * The circle config is mutated through `circle.circleMutator(patch)` so the
 * Circle.js wiring keeps the `liveCircle` pointer in sync (frozen-copy
 * swap pattern).
 */

import { defineSkill } from '@onderling/core';

import { argsFromParts } from '../bundleResolver.js';
import { makeRoleOf } from './roleOf.js';

/**
 * @param {object} args
 * @param {(parts: Array, ctx?: object) => object | null} args.bundleResolver
 */
export function buildCircleControlSkills({ bundleResolver, roleOf = makeRoleOf(null) } = {}) {
  if (typeof bundleResolver !== 'function') {
    throw new TypeError('buildCircleControlSkills: bundleResolver(parts, ctx) required');
  }

  return [
    defineSkill('pauseCircle', async ({ parts, from, envelope }) => {
      const circle = bundleResolver(parts, { envelope, from });
      if (!circle) return { error: 'circleId required' };
      const role = await roleOf(circle, from);
      if (role !== 'admin' && role !== 'coordinator') {
        return { error: 'admin or coordinator required' };
      }
      circle.circleMutator({ paused: true });
      return { ok: true, paused: !!circle.liveCircle?.paused };
    }, {
      description: 'Pause the circle — blocks new tasks and task edits on this device; claiming and completing go on.',
    }),

    defineSkill('unpauseCircle', async ({ parts, from, envelope }) => {
      const circle = bundleResolver(parts, { envelope, from });
      if (!circle) return { error: 'circleId required' };
      const role = await roleOf(circle, from);
      if (role !== 'admin' && role !== 'coordinator') {
        return { error: 'admin or coordinator required' };
      }
      circle.circleMutator({ paused: false });
      return { ok: true, paused: !!circle.liveCircle?.paused };
    }, {
      description: 'Resume the circle after a pause: new tasks and task edits are allowed again.',
    }),

    defineSkill('archiveCircle', async ({ parts, from, envelope }) => {
      const circle = bundleResolver(parts, { envelope, from });
      if (!circle) return { error: 'circleId required' };
      const role = await roleOf(circle, from);
      if (role !== 'admin') {
        return { error: 'admin required' };
      }
      circle.circleMutator({ archived: true });
      return { ok: true, archived: !!circle.liveCircle?.archived };
    }, {
      description: 'Archive the circle — blocks new tasks and task edits on this device (an in-memory flag); reversible via unarchiveCircle.',
    }),

    defineSkill('unarchiveCircle', async ({ parts, from, envelope }) => {
      const circle = bundleResolver(parts, { envelope, from });
      if (!circle) return { error: 'circleId required' };
      const role = await roleOf(circle, from);
      if (role !== 'admin') {
        return { error: 'admin required' };
      }
      circle.circleMutator({ archived: false });
      return { ok: true, archived: !!circle.liveCircle?.archived };
    }, {
      description: 'Reverse an archive: new tasks and task edits are allowed again.',
    }),

  ];
}
