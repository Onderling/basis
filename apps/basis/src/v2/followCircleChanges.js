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
 * @param {{ onCircleChanged: ((fn: Function) => (() => void))|null, circleId: string,
 *   onChange: (e: {origin?: string}) => void, owner?: object }} a
 * @returns {() => void} stop following
 */
const followersByOwner = new WeakMap();

export function followCircleChanges({ onCircleChanged, circleId, onChange, owner = null }) {
  if (owner && typeof owner === 'object') {
    try { followersByOwner.get(owner)?.(); } catch { /* the old one was gone already */ }
    followersByOwner.delete(owner);
  }
  if (typeof onCircleChanged !== 'function' || !circleId || typeof onChange !== 'function') return () => {};
  const unsubscribe = onCircleChanged((cid, e) => {
    if (cid !== circleId) return;
    try { onChange({ origin: e?.origin }); } catch { /* a view's re-read never breaks the feed */ }
  });
  const stop = () => {
    try { if (typeof unsubscribe === 'function') unsubscribe(); } catch { /* already gone */ }
    if (owner && followersByOwner.get(owner) === stop) followersByOwner.delete(owner);
  };
  if (owner && typeof owner === 'object') followersByOwner.set(owner, stop);
  return stop;
}
