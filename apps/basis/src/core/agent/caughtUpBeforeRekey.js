/**
 * A RE-KEY WAITS UNTIL THIS DEVICE HAS CAUGHT UP. When the removed device was the one that signs for the person, this one
 * takes that over and may not hold the last statement that device signed; until it does, it signs nothing there. A re-key
 * that goes on meanwhile says the next address by the live announcement only and cannot retire the old one before it moves,
 * and the removed device holds that old address: an app that closes then leaves it standing at every member until the next
 * start. So the re-key waits here first. Bounded: with nobody there to answer, a removal is not held up for good.
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';

/** How long a re-key waits for this device to catch up in the circles it signs in. */
export const REKEY_CATCH_UP_WAIT_MS = param({ key: 'ceremony.rekeyCatchUpWaitMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 15000 });

/**
 * @param {object} a
 * @param {(circleId: string) => boolean} a.signsHere   this device is the one that signs there
 * @param {(circleId: string) => boolean} a.isOpen      …and has caught up
 * @param {(circleId: string) => void} a.ask            ask the circle for what it misses (once per closed circle)
 * @param {number} [a.waitMs]
 */
export function createCaughtUpBeforeRekey({ signsHere, isOpen, ask, waitMs = REKEY_CATCH_UP_WAIT_MS }) {
  const waiting = new Set();
  return {
    /** A circle caught up: whoever waits looks again. */
    opened() { for (const look of [...waiting]) look(); },
    /** Resolves once every circle this device signs in has caught up, or at the bound. @returns {Promise<string[]>} the ones that have not */
    async wait(circleIds) {
      const closed = () => circleIds.filter((c) => signsHere(c) && !isOpen(c));
      if (!closed().length) return [];
      for (const c of closed()) ask(c);
      await new Promise((resolve) => {
        const end = () => { clearTimeout(timer); waiting.delete(look); resolve(); };
        const look = () => { if (!closed().length) end(); };
        const timer = setTimeout(end, waitMs);
        waiting.add(look); look();
      });
      return closed();
    },
  };
}
