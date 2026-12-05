/**
 * WHEN A PARKED ENVELOPE IS JUDGED THE SECOND TIME.
 *
 * The sender check parks an envelope it cannot vouch for YET (a circle's roster not read, a sender not on the roster
 * read); the secure agent judges it exactly once more, when the host says so or at its time limit, and drops it if it
 * is still not admitted.
 *
 * That one second chance is spent when the circle's sender keys GAIN a key (a member's address learned, by an announce
 * or a seed), never straight after the read the park itself starts. A member that moved to a new address introduces it
 * and then speaks from it at once; on a loaded device the introduction is recorded a moment after the first envelope
 * from the new address arrives, and the park's own read, run before that record, judged the envelope against the old
 * roster and dropped it (the re-key ceremony lost on a loaded runner). The door admits exactly whom it admitted before;
 * this changes only WHEN it judges. Without a gain the secure agent's time limit still judges.
 */

/**
 * @param {object} a
 * @param {(circleId: string, info: object) => any} a.refresh   read the circle's roster again (records the senders)
 * @param {(circleId: string) => any} a.rejudge                   judge the circle's parked envelopes once more
 */
export function makeParkedRejudge({ refresh, rejudge }) {
  return {
    /**
     * An envelope was parked in this circle: read its roster; the record judges it if a key was gained. An UNBOUND
     * sender (its key already on the roster, its address not bound to it yet) gains no key by the rebind, so it is
     * judged right after the rebind, as before.
     */
    onParked(circleId, info) {
      const refreshed = Promise.resolve().then(() => refresh(circleId, info)).catch(() => { /* the time limit still judges */ });
      if (info?.reason === 'unbound-sender') refreshed.then(() => rejudge(circleId)).catch(() => {});
    },
    /** The circle's sender keys were recorded again; `before`/`after` are its key lists. True when it gained a key. */
    afterRecord(circleId, before, after) {
      const had = new Set(before ?? []);
      const gained = (after ?? []).some((k) => !had.has(k));
      if (gained) { try { rejudge(circleId); } catch { /* the time limit still judges */ } }
      return gained;
    },
  };
}
