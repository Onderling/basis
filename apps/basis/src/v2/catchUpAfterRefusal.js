/**
 * A REFUSED ENVELOPE IS NOT KEPT; THE CIRCLE IS ASKED AGAIN WHEN THE SENDER COULD BE KNOWN.
 *
 * A member is on a circle's roster before every other member's device holds that member's per-circle key (the
 * membership fan arrives first, the address announcement seconds later: 5 s at 20 members, 42 s at 50). In that gap
 * a device refuses a validly-signed envelope from a member whose key it does not hold yet. The envelope waits for one
 * more roster read and is then dropped; if the key lands after that read, the line is gone from this device until its
 * next start, and the sender has counted it as written.
 *
 * The same for a KEY STATEMENT that came in a member's envelope but was signed by an address not on their row here (a
 * re-keyed member's rotation, carried ahead of the announcement of the address that signed it): keyRail.js says so.
 *
 * No buffer of refused envelopes (a store an outsider could fill). The device remembers only THAT a circle refused
 * something, in memory, and when its roster for that circle next gains a key it pulls the circle's lanes once, the
 * pull a shell makes on reconnect. A burst of keys is one pull: the timer restarts on each.
 *
 * A stranger costs one pull per roster change at most, and only in a circle that is actually gaining members.
 *
 * AN ADDRESS A MEMBER RETIRED IS NOT WAITED FOR: the roster never gains it back. A member's own device can still be
 * saying things as the address it left (a rotation, held since before its retirement went out), to a device that
 * folded the retirement first and already holds the member's next address: no key is gained after that refusal, so
 * nothing above would pull. Such a refusal (`refusedRetired`) pulls the circle's lanes by itself, at most once per
 * window per circle: at once when the window is free, else once more when it ends, so a refusal after the last pull
 * always gets a pull. Nothing is sent to the retired address. Whoever holds a lost device's key can make a member pull
 * once per window, no more.
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';

/** The shortest time between two pulls that refused envelopes of a retired address start in one circle. */
export const RETIRED_REFUSAL_PULL_WINDOW_MS = param({ key: 'circle.retiredRefusalPullWindowMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 30_000 });

/** How long after the last key gained the pull waits, so a busy join is one pull and not one per member. */
export const REFUSAL_CATCHUP_DEBOUNCE_MS = param({ key: 'circle.refusalCatchUpDebounceMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 1500 });

/**
 * @param {object} [a]
 * @param {number} [a.debounceMs]
 * @param {number} [a.retiredWindowMs]
 * @param {() => number} [a.now]
 * @returns {{
 *   refused: (circleId: string) => void,       a validly-signed envelope, or a key statement, was refused in this circle: key not on its roster
 *   refusedRetired: (circleId: string) => void, an envelope was refused there because a member retired the address that signed it
 *   rosterGained: (circleId: string) => void,  this circle's roster holds more keys than before
 *   setPull: (fn: ((circleId: string) => any)|null) => void,   the shell's one-circle pull of every lane
 *   forget: (circleId: string) => void,        the circle was left
 *   waiting: () => string[],
 * }}
 */
export function createCatchUpAfterRefusal({ debounceMs = REFUSAL_CATCHUP_DEBOUNCE_MS, retiredWindowMs = RETIRED_REFUSAL_PULL_WINDOW_MS, now = () => Date.now() } = {}) {
  const noted = new Set();    // circles that refused something since their last pull
  const timers = new Map();   // circleId → the pull about to run
  const retiredPulled = new Map();   // circleId → when a retired address's refusal last pulled it
  const retiredTimers = new Map();   // circleId → the one pull that waits for the window's end
  let pull = null;

  /** The pull a retired address's refusal starts. No pull handed yet: nothing is marked, the next refusal tries again. */
  function pullForRetired(circleId) {
    retiredTimers.delete(circleId);
    if (typeof pull !== 'function') return;
    retiredPulled.set(circleId, now());
    Promise.resolve().then(() => pull(circleId)).catch(() => { /* best-effort: the next refusal, or the next connect, pulls */ });
  }

  function run(circleId) {
    timers.delete(circleId);
    // no pull yet (the lane table is built after the agent): the note stays, the next key gained tries again
    if (typeof pull !== 'function' || !noted.has(circleId)) return;
    noted.delete(circleId);
    Promise.resolve().then(() => pull(circleId)).catch(() => { /* best-effort: the catch-up at the next connect remains */ });
  }

  return {
    refused(circleId) { if (typeof circleId === 'string' && circleId) noted.add(circleId); },
    refusedRetired(circleId) {
      if (typeof circleId !== 'string' || !circleId || retiredTimers.has(circleId)) return;
      const last = retiredPulled.get(circleId);
      const wait = last === undefined ? 0 : Number(retiredWindowMs) - (now() - last);
      if (wait <= 0) { pullForRetired(circleId); return; }
      const t = setTimeout(() => pullForRetired(circleId), wait);
      t.unref?.();
      retiredTimers.set(circleId, t);
    },
    rosterGained(circleId) {
      if (!noted.has(circleId)) return;
      clearTimeout(timers.get(circleId));
      const t = setTimeout(() => run(circleId), debounceMs);
      t.unref?.();
      timers.set(circleId, t);
    },
    setPull(fn) { pull = typeof fn === 'function' ? fn : null; },
    forget(circleId) {
      noted.delete(circleId); clearTimeout(timers.get(circleId)); timers.delete(circleId);
      retiredPulled.delete(circleId); clearTimeout(retiredTimers.get(circleId)); retiredTimers.delete(circleId);
    },
    waiting: () => [...noted],
  };
}
