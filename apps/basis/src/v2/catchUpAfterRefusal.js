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
 * nothing above would pull. Such a refusal (`refusedRetired`) pulls by itself, FROM THE MEMBER WHOSE ROW RETIRED THE
 * ADDRESS and nobody else (that member's live addresses: its device holds what the old address carried), at most once
 * per window per circle: at once when the window is free, else once more when it ends, so a refusal after the last
 * pull always gets a pull. Nothing is sent to the retired address.
 *
 * Whoever holds a lost device's key can start such pulls, so the window GROWS WHILE THEY BRING NOTHING: when a pull is
 * about to run and the circle's lanes hold what they held at the pull before, the window is multiplied, up to a
 * ceiling; when they hold more, it is the first window again. A member's own device, whose rotation does arrive, is
 * served at the first window; a lost device's key ends at one pull per ceiling, from one member.
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';

/** The shortest time between two pulls that refused envelopes of a retired address start in one circle. */
export const RETIRED_REFUSAL_PULL_WINDOW_MS = param({ key: 'circle.retiredRefusalPullWindowMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 30_000 });
/** What that window is multiplied by each time the pull before brought nothing. */
export const RETIRED_REFUSAL_PULL_BACKOFF = param({ key: 'circle.retiredRefusalPullBackoff', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 2 });
/** The longest that window gets. */
export const RETIRED_REFUSAL_PULL_WINDOW_MAX_MS = param({ key: 'circle.retiredRefusalPullWindowMaxMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 30 * 60_000 });

/** How long after the last key gained the pull waits, so a busy join is one pull and not one per member. */
export const REFUSAL_CATCHUP_DEBOUNCE_MS = param({ key: 'circle.refusalCatchUpDebounceMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 1500 });

/**
 * @param {object} [a]
 * @param {number} [a.debounceMs]
 * @param {number} [a.retiredWindowMs]
 * @param {number} [a.retiredBackoff]
 * @param {number} [a.retiredWindowMaxMs]
 * @param {() => number} [a.now]
 * @returns {{
 *   refused: (circleId: string) => void,       a validly-signed envelope, or a key statement, was refused in this circle: key not on its roster
 *   refusedRetired: (circleId: string, member: string) => void, an envelope was refused there because that member retired the address that signed it
 *   rosterGained: (circleId: string) => void,  this circle's roster holds more keys than before
 *   setPull: (fn: ((circleId: string, o?: {members: string[]}) => any)|null, o?: {progressOf?: (circleId: string) => any}) => void,
 *     the shell's one-circle pull of every lane: from everyone, or with `members` from those members only (it answers
 *     `{asked}`); `progressOf` reads what the circle's lanes hold, as a value that changes when something lands
 *   forget: (circleId: string) => void,        the circle was left
 *   waiting: () => string[],
 * }}
 */
export function createCatchUpAfterRefusal({
  debounceMs = REFUSAL_CATCHUP_DEBOUNCE_MS, retiredWindowMs = RETIRED_REFUSAL_PULL_WINDOW_MS, retiredBackoff = RETIRED_REFUSAL_PULL_BACKOFF,
  retiredWindowMaxMs = RETIRED_REFUSAL_PULL_WINDOW_MAX_MS, now = () => Date.now(),
} = {}) {
  const noted = new Set();    // circles that refused something since their last pull
  const timers = new Map();   // circleId → the pull about to run
  // circleId → what refusals of retired addresses did there: the members to ask at the next pull, the pull that waits
  // for the window's end, when the last one ran, the window now, and what the lanes held at that pull
  const retiredIn = new Map();
  let pull = null;
  let progressOf = null;
  const base = () => Number(retiredWindowMs);
  const held = (circleId) => { try { return typeof progressOf === 'function' ? progressOf(circleId) : undefined; } catch { return undefined; } };

  /** Did the pull before bring anything: judged when the next one is about to run, so it had a whole window to answer. */
  function judge(circleId, st) {
    if (st.judged) return;
    st.judged = true;
    if (typeof progressOf !== 'function') return;   // nothing to tell by: the first window stays
    st.window = held(circleId) !== st.heldAt ? base() : Math.min(st.window * Math.max(1, Number(retiredBackoff)), Math.max(base(), Number(retiredWindowMaxMs)));
  }
  /** The pull a retired address's refusal starts. No pull handed yet: the members stay noted, the next refusal tries again. */
  function pullForRetired(circleId) {
    const st = retiredIn.get(circleId);
    if (!st) return;
    st.timer = null;
    if (typeof pull !== 'function') return;
    const members = [...st.members];
    st.members.clear();
    judge(circleId, st);
    st.lastAt = now(); st.heldAt = held(circleId); st.judged = false;
    Promise.resolve().then(() => pull(circleId, { members }))
      // nobody was asked (that member shows no live address here): nothing could come, so it does not count as a pull that brought nothing
      .then((r) => { if (r?.asked === 0) st.judged = true; })
      .catch(() => { /* best-effort: the next refusal, or the next connect, pulls */ });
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
    refusedRetired(circleId, member) {
      if (typeof circleId !== 'string' || !circleId) return;
      let st = retiredIn.get(circleId);
      if (!st) retiredIn.set(circleId, (st = { members: new Set(), timer: null, lastAt: null, window: base(), heldAt: undefined, judged: true }));
      if (typeof member === 'string' && member) st.members.add(member);
      if (st.timer) return;
      // the time since the last pull is never taken as negative: after a clock set back the wait is one window, no longer
      const wait = st.lastAt === null ? 0 : st.window - Math.max(0, now() - st.lastAt);
      if (wait <= 0) { pullForRetired(circleId); return; }
      st.timer = setTimeout(() => pullForRetired(circleId), wait);
      st.timer.unref?.();
    },
    rosterGained(circleId) {
      if (!noted.has(circleId)) return;
      clearTimeout(timers.get(circleId));
      const t = setTimeout(() => run(circleId), debounceMs);
      t.unref?.();
      timers.set(circleId, t);
    },
    setPull(fn, o = null) {
      pull = typeof fn === 'function' ? fn : null;
      if (o && 'progressOf' in o) progressOf = typeof o.progressOf === 'function' ? o.progressOf : null;
    },
    forget(circleId) {
      noted.delete(circleId); clearTimeout(timers.get(circleId)); timers.delete(circleId);
      clearTimeout(retiredIn.get(circleId)?.timer); retiredIn.delete(circleId);
    },
    waiting: () => [...noted],
  };
}
