/**
 * Follow ONE circle's changes: this device's own writes and a member's that landed (the agent's `onCircleChanged`,
 * which every shell's agent offers). An open view of one circle (its Lists) re-reads on them, so a list that arrives
 * from another member paints without leaving the tab and opening it again. Both shells hand the same feed.
 *
 * @param {{ onCircleChanged: ((fn: Function) => (() => void))|null, circleId: string, onChange: (e: {origin?: string}) => void }} a
 * @returns {() => void} stop following
 */
export function followCircleChanges({ onCircleChanged, circleId, onChange }) {
  if (typeof onCircleChanged !== 'function' || !circleId || typeof onChange !== 'function') return () => {};
  const stop = onCircleChanged((cid, e) => {
    if (cid !== circleId) return;
    try { onChange({ origin: e?.origin }); } catch { /* a view's re-read never breaks the feed */ }
  });
  return typeof stop === 'function' ? stop : () => {};
}
