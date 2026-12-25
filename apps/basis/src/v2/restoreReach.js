/**
 * WHAT A RESTORE FROM THE POD TAKES UP, after the pod's copy was pulled in the start a restore made: the same as a
 * restore from the recovery file does.
 *
 * THE MEMBERS: the pod's copy carries each circle's member list (`pod.carriesMemberLists`, on by default, Frits
 * 2026-12-25). They become the same bootstrap offer the file makes (`bootstrapOfferFromRosters`: this device's new
 * address announced to each member, every lane pulled from them), and the circles it names are marked to be asked back,
 * none taken as complete. Before, the pod's restore made no offer: the circle came back named, with nobody to reach.
 *
 * THE POINTS: the pod's copy names on each circle record the point it rides (`recoveryBodyOf`); a circle no member
 * entry covers (the person alone in it) still has its point taken up (emulator walk 2026-12-25: "No connection point:
 * this message waits"). Both go through the shell's own consume of the enrol offer, which takes a point up as the
 * shells do (with no relay yet it becomes the relay).
 *
 * THE GATE IS THE START, NOT THE NOTE: the restore's note is read once at boot and handed in as `restoring`. The finish
 * screen's first step (`restoreStatus`) clears the note BEFORE the person picks the pod, so a gate read at the pull was
 * shut by then (emulator walk 2026-12-25). A pull on a device that already rides its points takes nothing up.
 *
 * The general self's circles only: a persona's ride the persona's own sockets, and come back with members through the
 * file.
 */
import { restorePointsOf, bodyWithRosters, bootstrapOfferFromRosters } from './recoveryBootstrap.js';
import { stashEnrollOffer, stashRestorePoints } from './enrollOffer.js';

/**
 * @param {object} a
 * @param {boolean} a.restoring                 this start is a restore's (the note as read at boot)
 * @param {object|null} a.storage               the shell's enrol-offer storage; none = nothing to stash into
 * @param {() => Promise<object>} a.memberships the general self's `{ [circleId]: record }`
 * @param {() => void} a.consume                the shell's consume of the stash (`bootstrapFromStashedOffer`)
 * @param {() => string} [a.selfPubKey]         the owner's own address: never a target
 * @param {(circleIds: string[]) => Promise<void>} [a.askBack]  marks circles to be asked back (none taken as complete)
 * @param {() => object|null} [a.snapshots]   the pod copy's circle snapshots from its last pull (handed out once)
 * @param {(snaps: object|null) => Promise<*>} [a.land]   lands those rows (each circle's own, through the seed's ingest)
 * @param {() => Promise<{reopened?: string[]}>} [a.reopen]  opens the circles the registry lists
 * @param {(fn: Function, ms: number) => void} [a.later]
 */
export function createRestoreReach({ restoring, storage, memberships, consume, selfPubKey = () => null, askBack = async () => {}, snapshots = () => null, land = async () => {}, reopen = async () => ({}), later = setTimeout } = {}) {
  /**
   * After a pull or a merge of the pod's copy. `status` is the carrier's: nothing is done unless it pulled or merged.
   * @param {object} status
   * @param {object|null} [rosters]  the pod copy's circle snapshots, as that pull brought them
   * @returns {Promise<boolean>} whether anything was stashed
   */
  async function afterPull(status, rosters = null) {
    if (!restoring || !storage || !(status?.pulled || status?.merged)) return false;
    let stashed = false;
    try {
      const own = await memberships().catch(() => ({}));
      const made = bootstrapOfferFromRosters({ body: bodyWithRosters({ body: {}, rosters: rosters ?? {} }), selfPubKey: selfPubKey(), memberships: own });
      if (made?.circles) {
        try { await askBack(made.entries.map((c) => c.id)); } catch { /* asked as any circle is */ }
        stashed = (await stashEnrollOffer(storage, made.offer, { keepPoints: true })).ok === true;
      } else {
        stashed = await stashRestorePoints(storage, restorePointsOf(own));
      }
    } catch { stashed = false; }
    if (stashed) later(() => { try { consume(); } catch { /* the shell's consume at its next connect */ } }, 0);
    return stashed;
  }
  /**
   * The whole step after the pod's copy came in, at boot or at the sign-in: each circle's own rows land, the circles
   * open, and on a restore their members are offered this device and their points are taken up. A landing or an opening that fails is retried at the next pull.
   * @returns {Promise<string[]>} the circles opened
   */
  async function landAndReach(status) {
    const rosters = snapshots();
    try { await land(rosters); } catch { /* the rows land at the next pull */ }
    let reopened = [];
    try { reopened = (await reopen())?.reopened ?? []; } catch { reopened = []; }
    await afterPull(status, rosters);
    return reopened;
  }
  return { afterPull, landAndReach };
}
