/**
 * A HELD CIRCLE ASKS AGAIN WHEN SOMEONE IN IT IS HEARD.
 *
 * A restored device signs nothing in a circle until that circle's history answered (restoreHold.js). It asks at start
 * and when the person acts; a member who was offline then and comes online later was never asked again, so the hold
 * stayed until the next start (seen on a phone: the other member came online, nothing lifted, an app restart answered
 * every lane within seconds).
 *
 * Every frame that names a circle passes here (the agent's inbound path, all shells). While the device is held and the
 * circle is held in any lane, the lanes still held are asked ONCE PER QUIET WINDOW, so a stranger naming a circle costs
 * one ask per window at most, and the ask goes to the circle's members and the person's own devices, never to the sender.
 *
 * The window is taken BEFORE the look whether the circle is held: that look waits, seconds on a busy phone, and every
 * frame that came in meanwhile asked too (a join, a burst of frames, was asked three times over; 2026-12-19). It is given
 * back when the circle is not held. The pull a join or a start makes opens the same window (`asked`), and takes over one
 * whose look is still under way: a join says it at its first step, and the answer to its own redeem was heard just before.
 *
 * Someone heard INSIDE a window is not forgotten: is a lane still held when it ends, it is asked once more then. In the
 * window after that only someone not heard before counts, so members whose answers free nothing do not keep it asking.
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';

/** How long after one ask a held circle is not asked again for someone heard in it. */
export const HELD_CIRCLE_ASK_QUIET_MS = param({ key: 'restore.heldCircleAskQuietMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 20_000 });

/**
 * @param {object} a
 * @param {() => boolean} a.held                       the device is under the restore's hold
 * @param {(circleId: string, lanes: string[]) => Promise<string[]>} a.heldLanes   those of `lanes` still held in the circle
 * @param {() => string[]} a.lanes                     the lanes this device signs in
 * @param {(circleId: string, lanes: string[]) => any} a.ask   ask the circle's history for those lanes
 * @param {number} [a.quietMs]
 * @param {() => number} [a.now]
 * @param {(fn: Function, ms: number) => any} [a.setTimer]
 * @returns {{ heard: (circleId: string, from?: string|null) => Promise<boolean>, asked: (circleId: string) => (() => void), remembered: () => string[] }}
 *   `heard`: true when this frame made the circle be asked; `asked`: somebody else asks this circle's lanes now, answers a
 *   function that gives the window back when nobody could be asked; `remembered`: the circles with a window
 */
export function createHeldCircleAsk({
  held, heldLanes, lanes, ask, quietMs = HELD_CIRCLE_ASK_QUIET_MS, now = () => Date.now(),
  setTimer = (fn, ms) => { const t = setTimeout(fn, ms); t?.unref?.(); return t; },
} = {}) {
  // circleId → its window: since when, who was heard in it (and in the ones it follows), and whether one more ask is owed
  const windows = new Map();
  const deviceHeld = () => { try { return held?.() === true; } catch { return false; } };
  const isOpen = (w) => Boolean(w) && now() - w.at < quietMs;
  const close = (circleId, w) => { if (windows.get(circleId) === w) windows.delete(circleId); };
  function open(circleId, heardBefore) {
    const w = { at: now(), heard: heardBefore, owed: false };
    windows.set(circleId, w);
    setTimer(() => {
      if (windows.get(circleId) !== w) return;
      windows.delete(circleId);
      if (w.owed) askHeld(circleId, w.heard).catch(() => {});
    }, quietMs);
    return w;
  }
  /** Ask the lanes still held, in a window of its own. `heardBefore`: this ask follows a window, with who was heard there. */
  async function askHeld(circleId, heardBefore = null) {
    if (!deviceHeld()) return false;
    const w = open(circleId, heardBefore ?? new Set());
    let still = [];
    w.looking = true;
    try { still = await heldLanes(circleId, (typeof lanes === 'function' ? lanes() : []).filter(Boolean)); } catch { still = []; }
    w.looking = false;
    if (w.takenOver) return false;   // a join or a start asks these lanes itself
    if (!still.length) { close(circleId, w); return false; }
    // who was heard while it looked is asked now
    w.owed = false;
    if (!heardBefore) w.heard.clear();
    try { await ask(circleId, still); } catch { /* asked again for the next one heard, after the window */ }
    return true;
  }
  async function heard(circleId, from = null) {
    if (typeof circleId !== 'string' || !circleId || !deviceHeld()) return false;
    const w = windows.get(circleId);
    if (!isOpen(w)) return askHeld(circleId);
    if (!w.heard.has(from)) { w.heard.add(from); w.owed = true; }
    return false;
  }
  function asked(circleId) {
    if (typeof circleId !== 'string' || !circleId || !deviceHeld()) return () => {};
    const prior = windows.get(circleId);
    if (isOpen(prior) && !prior.looking) return () => {};
    const w = open(circleId, new Set());
    // whoever made it look is owed an ask, should this one reach nobody
    if (isOpen(prior)) { prior.takenOver = true; w.owed = true; }
    return () => {
      if (windows.get(circleId) !== w) return;
      windows.delete(circleId);
      if (w.owed) askHeld(circleId).catch(() => {});
    };
  }
  return { heard, asked, remembered: () => [...windows.keys()] };
}
