/**
 * A BURST IS ONE READ. Many changes land in a row (a join brings every member's statement, a catch-up a long history) and
 * each asks a screen to read again. The first change of a quiet moment runs at once; every further one inside the window
 * waits for its end and shares that run. A burst that goes on gets one run per window, so it never starves the screen.
 * A run never overlaps the one before: a read slower than the window is waited for, so an older answer cannot land
 * after a newer one and paint over it.
 *
 * @param {object} a
 * @param {(values: any[]) => any} a.run  what was asked since the last run, each value once, the latest last
 * @param {number} a.windowMs
 * @returns {((value?: any) => void) & { now: (value?: any) => void, stop: () => void }}  `now`: run at once (or as soon
 *   as the read in flight ends), with what was waiting; `stop`: drop what was waiting
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';

/** The longest a shell's circle list waits for a membership change that came in a burst. */
export const SHELL_READS_WINDOW_MS = param({ key: 'circle.shellReadsWindowMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 1000 });

export function createBurstWindow({ run, windowMs }) {
  let timer = null;             // the window after a run
  let running = null;           // the run in flight: the next waits for it, so an older answer never paints last
  let stopped = false;
  const waiting = new Set();
  const go = () => {
    if (running) return;        // asked again when it settles
    const values = [...waiting]; waiting.clear();
    timer = setTimeout(() => { timer = null; if (waiting.size) go(); }, Number(windowMs));
    let out;
    try { out = run(values); } catch { return; }   // a read never breaks what asked for it
    if (!out || typeof out.then !== 'function') return;   // done already: nothing to wait for
    running = Promise.resolve(out).catch(() => { /* likewise */ }).then(() => {
      running = null;
      // what came in while it ran, once its window is over too (a window still going runs it at its end)
      if (!stopped && !timer && waiting.size) go();
    });
  };
  const add = (value) => { waiting.delete(value); waiting.add(value); };
  const ask = (value) => { stopped = false; add(value); if (!timer) go(); };
  // the timer is cleared AND forgotten: a `timer` left set would make every later ask and the settle wait for good
  ask.now = (value) => { stopped = false; clearTimeout(timer); timer = null; add(value); go(); };
  ask.stop = () => { stopped = true; clearTimeout(timer); timer = null; waiting.clear(); };
  return ask;
}

/**
 * WHAT A SHELL READS AGAIN WHEN A MEMBERSHIP CHANGE LANDS: its circle list, and on the web the open circle's members. Handed
 * as the lane table's `membershipChange`. Only the shell's reads wait here: the roster window, who may speak and who this
 * person shares a circle with are `membershipLanded`'s own part (circleLanes.js), per statement and at once. The person's
 * own leave or removal comes by another signal (`circleFollowSync.onLanded`) and does not wait either.
 * @param {(circleIds: string[]) => any} read
 */
export const createShellReads = (read) => createBurstWindow({ run: read, windowMs: SHELL_READS_WINDOW_MS });
