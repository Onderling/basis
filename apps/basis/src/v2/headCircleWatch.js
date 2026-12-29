/**
 * A head hears of a circle it does not know yet.
 *
 * Vandaag's and Mij's heads (`screenHead.js`) re-read when a circle's items change, over the circle list the shell
 * holds. A circle that arrives while the page is shown — joined on another device, through an offer, made by an op —
 * changes items in a circle that list does not hold yet, so the head re-read without it and the new circle's items
 * stayed off the page until a reload. Here the list is re-read FIRST, then the head hears the change.
 *
 * @param {object} a
 * @param {(fn: (circleId: string, meta?: object) => void) => (() => void)} a.onCircleChanged  the agent's change feed
 * @param {(circleId: string) => boolean} a.knows    does the shell's circle list hold this circle?
 * @param {() => Promise<any>} a.refresh             re-read the shell's circle list
 * @returns {(fn: (circleId: string, meta?: object) => void) => (() => void)}  a subscribe for `createScreenHead`
 */
export function watchCircleChanges({ onCircleChanged, knows, refresh }) {
  const isKnown = (circleId) => { try { return !circleId || knows(circleId) !== false; } catch { return true; } };
  // ONE RE-READ FOR A RUN OF UNKNOWN CIRCLES: at boot each circle's open says 'opened', in turn, and a list read before
  // them may hold none yet; one re-read each was N list reads for one boot. A change that comes while a re-read is out
  // waits for ONE more after it, shared by every change that came meanwhile, and skipped when the one that ran already
  // brought every circle that waited.
  let running = null;           // the re-read in flight
  let after = null;             // the one more after it: { circles, promise }
  const start = () => {
    running = Promise.resolve().then(() => refresh()).catch(() => { /* the head hears it regardless */ })
      .then(() => { running = null; });
    return running;
  };
  const reread = (circleId) => {
    if (!running) return start();
    if (!after) {
      const circles = new Set();
      const promise = running.then(() => { after = null; return [...circles].some((c) => !isKnown(c)) ? start() : undefined; });
      after = { circles, promise };
    }
    after.circles.add(circleId);
    return after.promise;
  };
  return (fn) => onCircleChanged((circleId, meta) => {
    if (isKnown(circleId)) { fn(circleId, meta); return; }
    reread(circleId).then(() => fn(circleId, meta));
  });
}

/**
 * Does the shell's circle list KNOW this circle, for `watchCircleChanges`' `knows`: held AND named. A row marked
 * `unnamed` (circleSources: no name reached this device yet) is not known, so the change that brings its name (its
 * rules item landing) re-reads the list and the tile, header and Today tag paint the name instead of "Circle without
 * a name". Both shells hand this, never their own test.
 * @param {Array<{id: string, unnamed?: boolean}>|null} list  the shell's circle list
 * @param {string} circleId
 * @returns {boolean}
 */
export function knowsNamedCircle(list, circleId) {
  return (Array.isArray(list) ? list : []).some((c) => c?.id === circleId && c.unnamed !== true);
}
