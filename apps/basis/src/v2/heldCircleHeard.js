/**
 * A HELD CIRCLE ASKS AGAIN WHEN SOMEONE IN IT IS HEARD.
 *
 * A restored device signs nothing in a circle until that circle's history answered (restoreHold.js). It asks at start
 * and when the person acts; a member who was offline then and comes online later was never asked again, so the hold
 * stayed until the next start (seen on a phone: the other member came online, nothing lifted, an app restart answered
 * every lane within seconds).
 *
 * Every frame that names a circle passes here (the agent's inbound path, all shells). While the device is held and the
 * circle is held in any lane, the circle's lanes are asked once; a busy circle is asked at most once per quiet window,
 * so a stranger naming a circle costs one ask per window at most, and the ask goes to the circle's members and the
 * person's own devices, never to the sender.
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';

/** How long after one ask a held circle is not asked again for someone heard in it. */
export const HELD_CIRCLE_ASK_QUIET_MS = param({ key: 'restore.heldCircleAskQuietMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 20_000 });

/**
 * @param {object} a
 * @param {() => boolean} a.held                       the device is under the restore's hold
 * @param {(circleIds: string[], lanes: string[]) => Promise<string[]>} a.heldOf   the circles still held in any of `lanes`
 * @param {() => string[]} a.lanes                     the lanes this device signs in
 * @param {(circleId: string, lanes: string[]) => any} a.ask   ask the circle's history for those lanes
 * @param {number} [a.quietMs]
 * @param {() => number} [a.now]
 * @returns {{ heard: (circleId: string) => Promise<boolean>, remembered: () => string[] }}  `heard`: true when this
 *   frame made the circle be asked; `remembered`: the circles kept for their window (held ones only)
 */
export function createHeldCircleAsk({ held, heldOf, lanes, ask, quietMs = HELD_CIRCLE_ASK_QUIET_MS, now = () => Date.now() } = {}) {
  // circleId → when it was last asked for someone heard. Only a circle `heldOf` says is held is kept: an id any verified
  // sender names that nobody holds costs one lookup and leaves no entry
  const askedAt = new Map();
  async function heard(circleId) {
    if (typeof circleId !== 'string' || !circleId) return false;
    try { if (held?.() !== true) return false; } catch { return false; }
    const last = askedAt.get(circleId);
    if (last != null && now() - last < quietMs) return false;
    const ls = (typeof lanes === 'function' ? lanes() : []).filter(Boolean);
    let still = [];
    try { still = await heldOf([circleId], ls); } catch { still = []; }
    if (!still.length) { askedAt.delete(circleId); return false; }
    askedAt.set(circleId, now());
    try { await ask(circleId, ls); } catch { /* asked again for the next one heard, after the window */ }
    return true;
  }
  return { heard, remembered: () => [...askedAt.keys()] };
}
