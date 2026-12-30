/**
 * saveSchedule — when a store's persistence adapter writes: a burst of changes is one save, made a moment after the
 * last one, and at once when the page or the app goes away. One copy for every adapter (file, IndexedDB, AsyncStorage).
 *
 * A save is counted by `flushPendingSaves` from the change until it is DONE, not only until it starts: a device that
 * starts next on the same disk must find it there.
 */
import { trackPendingSave, trackRunningSave } from './pendingSaves.js';

/**
 * @param {object} a
 * @param {(map: Map<string, any>) => Promise<void>} a.save   the adapter's own save
 * @param {number} a.delayMs                                  how long after the last change
 * @returns {{ schedule: (map: Map<string, any>) => void, cancel: () => void }}  `cancel` drops what waits, unsaved
 */
export function saveSchedule({ save, delayMs }) {
  let timer = null;
  let untrack = null;
  const cancel = () => {
    if (timer) { clearTimeout(timer); timer = null; }
    untrack?.(); untrack = null;
  };
  return {
    schedule(map) {
      cancel();
      // best-effort: a save that fails leaves the store as it was, and the next change tries again
      const go = () => {
        if (timer !== own) return undefined;   // a newer change replaced this save: its own timer makes it
        cancel();
        return trackRunningSave((async () => { try { await save(map); } catch { /* above */ } })());
      };
      untrack = trackPendingSave(go);
      const own = timer = setTimeout(go, delayMs);
    },
    cancel,
  };
}

/**
 * One file's operations, one at a time. A write is a temp file and a rename, and a key-value change is a read, a
 * change and a write: run two at once and they share the temp name (the second rename finds nothing — ENOENT, which
 * crashed the box when it joined two circles together — or the file comes out damaged) and each writes back only its
 * own change. Every operation on one path waits for the one before; a failed one does not stop the next.
 */
const fileQueues = new Map();
export function onePerFile(filePath, op) {
  const prev = fileQueues.get(filePath) ?? Promise.resolve();
  const run = prev.catch(() => {}).then(op);
  const tail = run.catch(() => {});
  fileQueues.set(filePath, tail);
  tail.then(() => { if (fileQueues.get(filePath) === tail) fileQueues.delete(filePath); });
  return run;
}
