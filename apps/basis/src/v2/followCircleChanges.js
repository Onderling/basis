/**
 * Follow ONE circle's changes: this device's own writes and a member's that landed (the agent's `onCircleChanged`,
 * which every shell's agent offers). An open view of one circle (its Lists) re-reads on them, so a list that arrives
 * from another member paints without leaving the tab and opening it again. Both shells hand the same feed.
 *
 * The neighbour, `watchCircleChanges` (src/v2/headCircleWatch.js), wraps the same feed for the SCREEN HEAD: it passes
 * every circle's change on and first refreshes the head's circle list when the circle is unknown. This one is the
 * other job: one open view of one circle, filtered to it, nothing refreshed.
 *
 * `owner` (the view's element on web): ONE follower per owner. A view rendered again into the same element (the tab
 * opened again, another circle) stops the previous follower, so N visits never mean N redraws per change.
 *
 * A BURST IS ONE RE-READ (2026-12-03): a catch-up or a long history lands many statements in a row, and each is a change.
 * The first change of a quiet moment re-reads at once (a single vote waits for nothing); every further change inside
 * `coalesceMs` folds into ONE re-read at the window's end. A stopped follower drops what was pending.
 *
 * @param {{ onCircleChanged: ((fn: Function) => (() => void))|null, circleId: string,
 *   onChange: (e: {origin?: string}) => void, owner?: object, coalesceMs?: number }} a
 * @returns {() => void} stop following
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';

const followersByOwner = new WeakMap();

/** How long after a re-read further changes of the same circle fold into one more (the burst window). */
export const FOLLOW_COALESCE_MS = param({ key: 'circle.followCoalesceMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 300 });

export function followCircleChanges({ onCircleChanged, circleId, onChange, owner = null, coalesceMs = FOLLOW_COALESCE_MS }) {
  if (owner && typeof owner === 'object') {
    try { followersByOwner.get(owner)?.(); } catch { /* the old one was gone already */ }
    followersByOwner.delete(owner);
  }
  if (typeof onCircleChanged !== 'function' || !circleId || typeof onChange !== 'function') return () => {};
  const call = (origin) => { try { onChange({ origin }); } catch { /* a view's re-read never breaks the feed */ } };
  let timer = null;        // the window after a re-read; a change inside it waits for the window's end
  let pending = null;      // the origin of the latest change that waits, or null
  const windowEnds = () => {
    timer = null;
    if (pending === null) return;
    const origin = pending; pending = null;
    call(origin);
    timer = setTimeout(windowEnds, coalesceMs);   // a burst still going goes on folding
  };
  const unsubscribe = onCircleChanged((cid, e) => {
    if (cid !== circleId) return;
    if (timer) { pending = e?.origin; return; }
    call(e?.origin);
    timer = setTimeout(windowEnds, coalesceMs);
  });
  const stop = () => {
    if (timer) { clearTimeout(timer); timer = null; } pending = null;
    try { if (typeof unsubscribe === 'function') unsubscribe(); } catch { /* already gone */ }
    if (owner && followersByOwner.get(owner) === stop) followersByOwner.delete(owner);
  };
  if (owner && typeof owner === 'object') followersByOwner.set(owner, stop);
  return stop;
}
