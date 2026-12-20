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
import { createBurstWindow } from './burstWindow.js';

const followersByOwner = new WeakMap();

/** How long after a re-read further changes of the same circle fold into one more (the burst window). */
export const FOLLOW_COALESCE_MS = param({ key: 'circle.followCoalesceMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 300 });

export function followCircleChanges({ onCircleChanged, circleId, onChange, owner = null, coalesceMs = FOLLOW_COALESCE_MS }) {
  if (owner && typeof owner === 'object') {
    try { followersByOwner.get(owner)?.(); } catch { /* the old one was gone already */ }
    followersByOwner.delete(owner);
  }
  if (typeof onCircleChanged !== 'function' || !circleId || typeof onChange !== 'function') return () => {};
  const changed = createBurstWindow({ run: (origins) => onChange({ origin: origins.at(-1) }), windowMs: coalesceMs });   // the latest change's origin
  const unsubscribe = onCircleChanged((cid, e) => { if (cid === circleId) changed(e?.origin); });
  const stop = () => {
    changed.stop();
    try { if (typeof unsubscribe === 'function') unsubscribe(); } catch { /* already gone */ }
    if (owner && followersByOwner.get(owner) === stop) followersByOwner.delete(owner);
  };
  if (owner && typeof owner === 'object') followersByOwner.set(owner, stop);
  return stop;
}
