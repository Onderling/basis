/**
 * A claimed task, mirrored into the claimer's own things.
 *
 * With a circle's "Tasks → My things" switch on, a task the person claims there gets a copy in their own store: an
 * entry of their personal list ("My things", the same list the old household rows moved into), never a store of its
 * own (Frits 2026-12-27, "yes personal list"). The task in the circle is not changed: this mirrors, it does not move.
 * The entry says where it came from (`via:<circleId>`, the circle's name, the task's id), so the circle's "On your
 * list" block reads back what was claimed there — the same read on the web and the phone.
 *
 * Whose list: the self the person is in that circle (a persona keeps its own list; the persona wall), else the
 * general self. A second claim of the same task adds nothing.
 *
 * The copy lasts as long as the claim: a read asks the tasks engine for the circle's tasks that are the person's
 * (`tasksHere`) and keeps a copy only while its task is not done and the self that claimed it still holds it;  an entry whose task was given back, done or removed is ticked off in the own list, so
 * neither "On your list" nor "My things" keeps it. When the engine cannot be asked, the read shows nothing and ticks
 * nothing.
 */
import { addChildTo } from '@onderling/item-store';
import { ensurePersonalList } from './householdBucketGone.js';
import { makeAfterClaimHook } from './claimRouter.js';

/** The tag an entry carries for the circle it was claimed in. */
export const viaTag = (circleId) => `via:${circleId}`;

/**
 * @param {object} a
 * @param {() => Promise<object>} a.ownStore   the person's own store (built on first use)
 * @param {(circleId: string) => string|null} a.writerFor   the self the person is in that circle (null: the general self)
 * @param {string|null} a.general   the general self's key
 * @param {() => string} a.listName   the personal list's name, in the person's words
 * @param {(circleId: string) => Promise<object[]|null>} [a.tasksHere]   that circle's tasks the tasks engine counts as
 *        the person's (its `listMine`: made or held by them); null when it cannot be asked
 * @param {() => number} [a.now]
 * @returns {{ add: Function, from: Function, hookFor: Function }}
 *   `add` is the claim router's sink (`addToPersonalCircle`); `from(circleId)` the entries claimed there that still
 *   hold; `hookFor({getOverride, resolveCircleName, onChanged})` the after-claim hook a shell wires.
 */
export function makeClaimMirror({ ownStore, writerFor = () => null, general = null, listName = () => 'My things', tasksHere = async () => null, now = Date.now } = {}) {
  const entries = async () => ((await (await ownStore()).list()) ?? []).filter((r) => r?.type === 'list-item' && Array.isArray(r.tags));
  const api = {
    async add({ text, originCircleId, originCircleName, originTaskId, tag }) {
      const own = await ownStore();
      const writer = writerFor(originCircleId) ?? general;
      if (originTaskId) {
        const there = (await entries()).find((r) => r.originTaskId === originTaskId && r.originCircleId === originCircleId);
        if (there) return there;
      }
      const listId = await ensurePersonalList(own, { writer, general, listName: listName() });
      return addChildTo(own, listId, {
        type: 'list-item', text, completedAt: null, tags: [tag ?? viaTag(originCircleId)], originCircleId,
        ...(originCircleName ? { originCircleName } : {}), ...(originTaskId ? { originTaskId } : {}), ...(writer ? { createdBy: writer } : {}),
      });
    },
    async from(circleId) {
      if (!circleId) return [];
      try {
        const here = (await entries()).filter((r) => r.tags.includes(viaTag(circleId)) && !r.completedAt);
        if (!here.length) return [];
        const tasks = await tasksHere(circleId);
        if (!Array.isArray(tasks)) return [];
        // still claimed by the self the copy was made as: not done, and that self holds it
        const holds = (t, self) => t?.state !== 'done' && [t?.assignee, ...(Array.isArray(t?.assignees) ? t.assignees : []), ...(Array.isArray(t?.heldBy) ? t.heldBy : [])].includes(self);
        const held = (r) => tasks.some((t) => (t?.id ?? t?.itemId) === r.originTaskId && holds(t, r.createdBy ?? general));
        const own = await ownStore();
        const kept = [];
        for (const r of here) {
          if (!r.originTaskId || held(r)) { kept.push(r); continue; }
          // given back, done or removed: the copy goes off the list too (as the self that made it)
          try { await own.put({ ...r, completedAt: new Date(now()).toISOString() }, { by: r.createdBy ?? undefined }); } catch { /* the next read tries again */ }
        }
        return kept;
      } catch { return []; }
    },
    hookFor({ getOverride, resolveCircleName, onChanged = null } = {}) {
      const hook = makeAfterClaimHook({ getOverride, resolveCircleName, addToPersonalCircle: api.add });
      return async (claim) => {
        const r = await hook(claim);
        if (r?.routed) { try { onChanged?.(claim?.circleId ?? null); } catch { /* a listener never breaks a claim */ } }
        return r;
      };
    },
  };
  return api;
}
