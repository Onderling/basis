/**
 * A TURN THAT ARRIVES ON AN ADDRESS OF MINE BEFORE THIS DEVICE KNOWS WHOSE IT IS waits, and is judged again.
 *
 * A device enrolled by the phone's offer takes the circle's shared address at once, but the circle becomes one of its
 * own circles only when the phone's governance catch-up brings the rules row (enrollOffer.js). In those seconds a
 * member's turn can land here, on an address that names none of this device's personas yet: the contact door then
 * finds no circle behind it, and a member would be held as a stranger (a question about an offering losing its typed
 * part with it). So the turn is kept AS IT CAME, and handed back to the same handler (the same door, the same rules)
 * when a circle of this device changes and the address now names a persona. Who may write does not change: the door
 * judges it again exactly as it judges any turn. One that is still not placed after the wait is judged as it is then,
 * so a real stranger's turn on an address of no circle becomes a request, as before. Never dropped: past the most it
 * keeps, the oldest is judged at once.
 *
 * In memory only: a turn waiting when the app stops is gone with it (the window is seconds after an enrolment).
 *
 * @param {object} a
 * @param {(to: string) => Promise<boolean>|boolean} a.placed  whether this address of mine names a persona now
 * @param {number} [a.waitMs]   how long a turn waits for its address to be placed before it is judged as it is
 * @param {number} [a.max]      how many turns wait at once
 * @param {(fn: Function, ms: number) => any} [a.setTimer]
 * @param {(t: any) => void} [a.clearTimer]
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';

/** How long a turn on an address that names no persona yet waits for its circle to be known here. */
export const UNPLACED_TURN_WAIT_MS = param({ key: 'contact.unplacedTurnWaitMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 120_000 });
/** How many such turns wait at once. */
export const UNPLACED_TURNS_MAX = param({ key: 'contact.unplacedTurnsMax', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 50 });

export function createUnplacedTurns({
  placed,
  waitMs = UNPLACED_TURN_WAIT_MS,
  max = UNPLACED_TURNS_MAX,
  setTimer = (fn, ms) => { const t = setTimeout(fn, ms); t?.unref?.(); return t; },
  clearTimer = (t) => clearTimeout(t),
} = {}) {
  if (typeof placed !== 'function') throw new TypeError('createUnplacedTurns: placed is required');
  const waiting = new Set();   // { to, run, timer }
  const isPlaced = async (to) => { try { return (await placed(to)) === true; } catch { return false; } };
  const release = (w) => {
    if (!waiting.delete(w)) return;
    clearTimer(w.timer);
    Promise.resolve().then(w.run).catch(() => { /* the handler says its own failures */ });
  };

  return {
    /**
     * Keep this turn back when its address names no persona here yet. `run` hands it to the handler again. Answers
     * whether it was kept (false: the address is placed, or there is none, so it goes on now).
     */
    async keep(to, run) {
      if (typeof to !== 'string' || !to || typeof run !== 'function') return false;
      if (await isPlaced(to)) return false;
      const w = { to, run, timer: null };
      w.timer = setTimer(() => release(w), waitMs);
      waiting.add(w);
      console.info(`[contact] a turn on ${to.slice(0, 8)}… waits: this device does not know that circle yet`);
      while (waiting.size > max) release(waiting.values().next().value);
      return true;
    },
    /** A circle changed here: every waiting turn whose address names a persona now goes to the handler again. */
    async retry() {
      for (const w of [...waiting]) {
        if (waiting.has(w) && await isPlaced(w.to)) release(w);
      }
    },
    size: () => waiting.size,
  };
}
