/**
 * OPEN A CIRCLE FOR A WRITE: the one step every write into a circle takes first (the lists' ops, a share), on every
 * shell. It refuses a circle the person has LEFT or been REMOVED from, and otherwise opens it (`ensureCircleSync`), so
 * its sync runs and the write fans to the members.
 *
 * The leave's mark is the leave itself: the person's own signed `leave` (an admin's `evict`) on the circle's membership
 * lane, folded. `listMyCircles` says it (`left`, `removed`): my last word there is an exit the fold granted and I am off
 * its roster. My own leave is a statement in this device's own log, so it folds at once, offline too. Before this a
 * write opened such a circle as readily as any other: the row went into the store and onto the lane, where every
 * member's roster refuses a leaver's statement, so the person saw a row nobody else would.
 *
 * A circle whose membership cannot be read here is not refused (the read failing is not a leave); the op goes on.
 *
 * @param {{ circleId: string, callSkill: (app: string, op: string, args?: object) => Promise<any>,
 *   ensureCircleSync?: (circleId: string) => Promise<void> }} a
 * @returns {Promise<{ refused: 'left'|'removed' } | { refused: null }>}
 */
export async function openCircleForWrite({ circleId, callSkill, ensureCircleSync = null } = {}) {
  if (typeof circleId !== 'string' || !circleId) return { refused: null };
  let mine = null;
  try { mine = typeof callSkill === 'function' ? await callSkill('pinboard', 'listMyCircles', {}) : null; } catch { mine = null; }
  if (Array.isArray(mine?.left) && mine.left.includes(circleId)) return { refused: 'left' };
  if (Array.isArray(mine?.removed) && mine.removed.some((r) => (r?.id ?? r) === circleId)) return { refused: 'removed' };
  if (typeof ensureCircleSync === 'function') {
    try { await ensureCircleSync(circleId); } catch { /* an open that fails: the write lands here, and reaches a member at their next catch-up */ }
  }
  return { refused: null };
}

/** The words for a refused write, and its code: one place, every door says them the same. */
export const WRITE_REFUSED = Object.freeze({
  left:    { code: 'circle-left',    key: 'circle.membership.write_after_leave' },
  removed: { code: 'circle-removed', key: 'circle.membership.write_after_removal' },
});
