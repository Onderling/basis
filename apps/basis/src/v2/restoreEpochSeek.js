/**
 * A RESTORED DEVICE FINDS THE EPOCH ITS MEMBERS HOLD.
 *
 * A re-key moves a person's per-circle addresses to the next epoch of their circle root; every member then holds the
 * new address and keeps the old one as retired. A recovery file written BEFORE that re-key names the old epoch, so a
 * device restored from it comes back at an address every member refuses ("the key is not on its roster") and listens
 * where nobody writes any more. Its own rows cannot tell it: they never saw the re-key. And the history that would tell
 * it never answers, because the ask itself comes from the retired address (phone walk 2026-12-06).
 *
 * The phrase derives every epoch's root. So while the restore's hold is on (nothing is signed as the person, only asked),
 * a circle with other members whose history did not answer is asked again from the NEXT epoch: the device moves there
 * (it speaks AND listens there), asks, and waits one answer window. The first epoch a member answers at is the one
 * kept; the person's next retire re-keys above it as any re-key does. When no epoch up to the bound answers (the
 * members are all away, or the file was current after all), the device goes back to the epoch it started at.
 *
 * TRIED FIRST are the epochs the person's own roster rows still show live, when the caller can tell them (`first`): the
 * file's rosters carry the one the members held when it was made. They may lie BELOW the start: a device left at an
 * epoch no member holds never finds them by only going up.
 *
 * Only the order and the stopping live here; the move, the ask and the wait are the agent's (realAgent.js).
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';

/** How many epochs above the recovery file's a restored device tries before it goes back: each costs one answer window. */
export const RESTORE_EPOCH_SEEK_STEPS = param({ key: 'circle.restoreEpochSeekSteps', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 6 });

/** After a seek no epoch answered (the members are away), the next ceremony does not seek again for this long: each
 *  seek costs one answer window per epoch, and the hold's own answers (the pod, a member back) lift it meanwhile. */
export const RESTORE_EPOCH_SEEK_AGAIN_MS = param({ key: 'circle.restoreEpochSeekAgainMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 5 * 60_000 });

/**
 * @param {object} a
 * @param {(epoch: number) => Promise<void>} a.moveTo     move the persona to this epoch (speak and listen there)
 * @param {(epoch: number) => Promise<boolean>} a.answeredAt   ask the held circles from the current epoch; true when a
 *   member answered within the window
 * @param {number} [a.steps]
 * @param {{ info?: Function }} [a.logger]
 * @returns {{ seek: (startEpoch: number, o?: { first?: number[] }) => Promise<{ found: number|null, tried: number[] }>, running: () => boolean }}
 */
export function createRestoreEpochSeek({ moveTo, answeredAt, steps = RESTORE_EPOCH_SEEK_STEPS, logger = console }) {
  if (typeof moveTo !== 'function' || typeof answeredAt !== 'function') throw new Error('createRestoreEpochSeek: moveTo and answeredAt are required');
  let inFlight = null;
  const run = async (startEpoch, first) => {
    const tried = [];
    const max = Math.max(0, Math.floor(Number(steps) || 0));
    const up = Array.from({ length: max }, (_, i) => startEpoch + 1 + i);
    const order = max ? [...new Set([...first, ...up])].filter((e) => Number.isInteger(e) && e >= 0 && e !== startEpoch) : [];
    for (const e of order) {
      tried.push(e);
      await moveTo(e);
      if (await answeredAt(e)) {
        logger.info?.(`[restore-epoch] a member answered at epoch ${e} (the recovery file named ${startEpoch}): kept`);
        return { found: e, tried };
      }
    }
    if (tried.length) {
      await moveTo(startEpoch);
      logger.info?.(`[restore-epoch] no member answered at epochs ${tried.join(', ')}: back at ${startEpoch}`);
    }
    return { found: null, tried };
  };
  return {
    /** One seek at a time: a second call while one runs gets the running one. */
    seek(startEpoch, { first = [] } = {}) {
      if (!Number.isInteger(startEpoch) || startEpoch < 0) return Promise.resolve({ found: null, tried: [] });
      if (!inFlight) inFlight = run(startEpoch, Array.isArray(first) ? first : []).finally(() => { inFlight = null; });
      return inFlight;
    },
    running: () => inFlight !== null,
  };
}
