/**
 * OPEN A CIRCLE FOR A WRITE: the one step every write into a circle takes first (the lists' ops, a share), on every
 * shell. It refuses a circle the person has LEFT or been REMOVED from, and otherwise opens it (`ensureCircleSync`), so
 * its sync runs and the write fans to the members.
 *
 * The leave's mark is the leave itself: the person's own signed `leave` (an admin's `evict`) on the circle's membership
 * lane, folded. `myCircleExit` says it of that one circle, for its own self (in a persona's circle, the persona): my
 * last word there is an exit the fold granted and I am off its roster. The outer waist asks the same read before every
 * write of content into a circle (`circleActRefusal`); this open still asks it for the doors that write without the
 * waist (a share's store). My own leave is a statement in this device's own log, so it folds at once, offline too. Before this a
 * write opened such a circle as readily as any other: the row went into the store and onto the lane, where every
 * member's roster refuses a leaver's statement, so the person saw a row nobody else would.
 *
 * A circle whose membership cannot be read here is not refused (the read failing is not a leave); the op goes on.
 *
 * @param {{ circleId: string, callSkill: (app: string, op: string, args?: object) => Promise<any>,
 *   exitOf?: (circleId: string) => Promise<'left'|'removed'|null>,
 *   ensureCircleSync?: (circleId: string) => Promise<void> }} a   `exitOf`: the agent's `circleExitOf` (every self it holds)
 * @returns {Promise<{ refused: 'left'|'removed' } | { refused: null }>}
 */
export async function openCircleForWrite({ circleId, callSkill, exitOf = null, ensureCircleSync = null } = {}) {
  if (typeof circleId !== 'string' || !circleId) return { refused: null };
  let exit = null;
  try { exit = await (typeof exitOf === 'function' ? exitOf : circleExitReader(callSkill))(circleId); } catch { exit = null; }
  if (WRITE_REFUSED[exit]) return { refused: exit };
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

/**
 * THE ONE READ of a circle's exit for a write: pinboard's `myCircleExit`, of every self this device holds (`selves`: the
 * default's and each persona's; a leave takes the circle off its persona, so the circle cannot say which self was in
 * it). `'left'`, `'removed'` or null (nothing read, or a failure). The agent builds it once (`circleExitOf`); the outer
 * waist's check (`circleActRefusal`) and the write's open above ask it.
 * @param {(app: string, op: string, args?: object) => Promise<any>} callSkill
 * @param {() => string[]|null} [selves]
 * @returns {(circleId: string) => Promise<'left'|'removed'|null>}
 */
export function circleExitReader(callSkill, selves = () => null) {
  return async (circleId) => {
    if (typeof callSkill !== 'function' || typeof circleId !== 'string' || !circleId) return null;
    const named = selves?.() ?? null;
    const r = await callSkill('pinboard', 'myCircleExit', { groupId: circleId, ...(Array.isArray(named) && named.length ? { selves: named } : {}) });
    return r?.exit === 'left' || r?.exit === 'removed' ? r.exit : null;
  };
}
