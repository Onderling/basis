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
 */
import { addChildTo } from '@onderling/item-store';
import { ensurePersonalList } from './householdBucketGone.js';

/** The tag an entry carries for the circle it was claimed in. */
export const viaTag = (circleId) => `via:${circleId}`;

/**
 * @param {object} a
 * @param {() => Promise<object>} a.ownStore   the person's own store (built on first use)
 * @param {(circleId: string) => string|null} a.writerFor   the self the person is in that circle (null: the general self)
 * @param {string|null} a.general   the general self's key
 * @param {() => string} a.listName   the personal list's name, in the person's words
 * @returns {{ add: Function, from: Function }}
 *   `add` is the claim router's sink (`addToPersonalCircle`); `from(circleId)` the open entries claimed in that circle.
 */
export function makeClaimMirror({ ownStore, writerFor = () => null, general = null, listName = () => 'My things' } = {}) {
  const entries = async () => ((await (await ownStore()).list()) ?? []).filter((r) => r?.type === 'list-item' && Array.isArray(r.tags));
  return {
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
      try { return (await entries()).filter((r) => r.tags.includes(viaTag(circleId)) && !r.completedAt); } catch { return []; }
    },
  };
}
