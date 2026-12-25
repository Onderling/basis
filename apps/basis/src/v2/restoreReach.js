/**
 * WHAT A RESTORE FROM THE POD TAKES UP, after the pod's copy was pulled in the start a restore made.
 *
 * The pod's copy names on each circle record the point it rides (`recoveryBodyOf`); nothing else took those up, so a
 * restored device sat on no point at all (emulator walk 2026-12-25: "No connection point: this message waits"). Here
 * they are stashed for the shell's own consume of the enrol offer, which takes a point up as the shells do (with no
 * relay yet it becomes the relay).
 *
 * THE GATE IS THE START, NOT THE NOTE: the restore's note is read once at boot and handed in as `restoring`. The finish
 * screen's first step (`restoreStatus`) clears the note BEFORE the person picks the pod, so a gate read at the pull was
 * shut by then (emulator walk 2026-12-25). A pull on a device that already rides its points takes nothing up.
 *
 * The general self's circles only: a persona's ride the persona's own sockets.
 */
import { restorePointsOf } from './recoveryBootstrap.js';
import { stashRestorePoints } from './enrollOffer.js';

/**
 * @param {object} a
 * @param {boolean} a.restoring                 this start is a restore's (the note as read at boot)
 * @param {object|null} a.storage               the shell's enrol-offer storage; none = nothing to stash into
 * @param {() => Promise<object>} a.memberships the general self's `{ [circleId]: record }`
 * @param {() => void} a.consume                the shell's consume of the stash (`bootstrapFromStashedOffer`)
 * @param {() => object|null} [a.snapshots]   the pod copy's circle snapshots from its last pull (handed out once)
 * @param {(snaps: object|null) => Promise<*>} [a.land]   lands those rows (each circle's own, through the seed's ingest)
 * @param {() => Promise<{reopened?: string[]}>} [a.reopen]  opens the circles the registry lists
 * @param {(fn: Function, ms: number) => void} [a.later]
 */
export function createRestoreReach({ restoring, storage, memberships, consume, snapshots = () => null, land = async () => {}, reopen = async () => ({}), later = setTimeout } = {}) {
  /**
   * After a pull or a merge of the pod's copy. `status` is the carrier's: nothing is done unless it pulled or merged.
   * @returns {Promise<boolean>} whether anything was stashed
   */
  async function afterPull(status) {
    if (!restoring || !storage || !(status?.pulled || status?.merged)) return false;
    let stashed = false;
    try { stashed = await stashRestorePoints(storage, restorePointsOf(await memberships().catch(() => ({})))); } catch { stashed = false; }
    if (stashed) later(() => { try { consume(); } catch { /* the shell's consume at its next connect */ } }, 0);
    return stashed;
  }
  /**
   * The whole step after the pod's copy came in, at boot or at the sign-in: each circle's own rows land, the circles
   * open, and on a restore their points are taken up. A landing or an opening that fails is retried at the next pull.
   * @returns {Promise<string[]>} the circles opened
   */
  async function landAndReach(status) {
    try { await land(snapshots()); } catch { /* the rows land at the next pull */ }
    let reopened = [];
    try { reopened = (await reopen())?.reopened ?? []; } catch { reopened = []; }
    await afterPull(status);
    return reopened;
  }
  return { afterPull, landAndReach };
}
