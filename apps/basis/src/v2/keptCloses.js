/**
 * THE KEPT CLOSES, PER DEVICE: a proposal's close this device folded while its author was an admin. A close counts
 * from an admin (or from the proposer withdrawing their own proposal: governanceLog.js), and "admin" is read off the
 * roster as it is now. Without this record, a close made by an admin who was later demoted or removed would stop
 * counting, and its proposal would open again: the admin's sweep would enact it a second time, and an op that then
 * refuses would record a rejection nobody made. So the first time a close folds with its author an admin, this device
 * notes the close's hash, and from then on that close counts here whatever the roster says.
 *
 * Kept on the device's own log, one silent entry per close (`governance-close-kept`, a record that never drops):
 * it survives a restart and a compaction. Noted, never removed. Not carried to the person's other devices, and a
 * fresh or restored device folds with today's admins: a device that first folds a close after its author's demotion
 * disagrees with one that folded it before (docs/decisions.md 2026-12-07; authority at the close's causal place would
 * make every device agree).
 */
export const GOVERNANCE_CLOSE_KEPT_KIND = 'governance-close-kept';

const idOf = (circleId, hash) => `${GOVERNANCE_CLOSE_KEPT_KIND}:${circleId}:${hash}`;

/**
 * The kept closes of one circle on this device: `has(hash)`, and `note(hash)` for a close that folded with its author
 * an admin. A log that cannot answer keeps nothing (the fold then reads today's admins alone).
 * @param {{append?: Function, entryById?: Function, query?: Function}|null} log  the device log
 * @param {string} circleId
 * @returns {{has: (hash: string) => boolean, note: (hash: string) => void}}
 */
export function keptClosesFor(log, circleId) {
  const usable = !!log && typeof circleId === 'string' && !!circleId;
  const has = (hash) => {
    if (!usable || typeof hash !== 'string' || !hash) return false;
    const id = idOf(circleId, hash);
    try {
      if (typeof log.entryById === 'function') return !!log.entryById(id);
      return (log.query?.({}) ?? []).some((e) => e?.id === id);
    } catch { return false; }
  };
  const note = (hash) => {
    if (!usable || typeof hash !== 'string' || !hash || typeof log.append !== 'function' || has(hash)) return;
    try {
      log.append({ id: idOf(circleId, hash), type: GOVERNANCE_CLOSE_KEPT_KIND, circleId, ts: Date.now(), silent: true, payload: { circleId, hash } });
    } catch { /* not kept: the next fold notes it again */ }
  };
  return { has, note };
}
