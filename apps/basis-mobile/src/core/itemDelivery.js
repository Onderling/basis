/**
 * The phone's item delivery line, composed once: the shared follower (`followItemDelivery`, over the ONE log and the
 * ONE delivery map the bubbles use) is set here by the inbound wiring, and a screen that paints items asks it through
 * `useItemDeliveryOf`. A screen re-renders when one of the lines moves (an item starts to wait, its copy goes out):
 * React repaints only what changed, the composer keeps what is typed.
 */
import { useCallback, useEffect, useState } from 'react';

let follower = null;
let offFollower = null;
const listeners = new Set();
const tell = () => { for (const fn of listeners) { try { fn(); } catch { /* a screen never breaks the follow */ } } };

/** The inbound wiring hands its follower here (a rebuild replaces and stops the old one). */
export function setItemDelivery(next) {
  try { offFollower?.(); } catch { /* */ }
  try { if (follower && follower !== next) follower.stop?.(); } catch { /* */ }
  follower = next ?? null;
  offFollower = follower?.subscribe?.(tell) ?? null;
  tell();
}

/** The line for an item now: in its own circle when it names one, else `circleId`. */
export function itemDeliveryOf(circleId, item) {
  return follower?.presentationOf(item?.circleId ?? circleId ?? null, item?.id) ?? null;
}

/** Be told when any item's line moves (or the follower is replaced). @returns {() => void} stop */
export function watchItemDelivery(fn) {
  if (typeof fn !== 'function') return () => {};
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/**
 * @param {string|null} circleId  the circle on screen (an item that names its own circle asks that one)
 * @returns {(item: object) => object|null}  the line's presentation for an item, or null; a new function when a line
 *   moved, so a screen that depends on it paints again
 */
export function useItemDeliveryOf(circleId = null) {
  const [tick, setTick] = useState(0);
  useEffect(() => watchItemDelivery(() => setTick((n) => n + 1)), []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useCallback((item) => itemDeliveryOf(circleId, item), [circleId, tick]);
}
