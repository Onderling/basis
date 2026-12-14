/**
 * THE EPOCH A RESTORE COMES BACK AT, found from the recovery file while the phrase is in hand (docs/decisions.md,
 * 2026-12-14 "A restore finds its circle-root epoch from the file's own address").
 *
 * A self's circle root moves on at every re-key (`deriveCircleRoot(profileSeed, epoch)`), and its members retire the
 * address of the epoch before. A restore that handed epoch 0 came back on an address the members no longer reach. The
 * later roots derive only from the phrase, and a restored device does not keep the phrase, so the epoch is settled in
 * the phrase step itself.
 *
 * The file names no epoch and carries no root: a device that was removed keeps the recovery seal and could open a newer
 * file, so a root in it would undo the removal. What the file does carry is this person's own address in each circle
 * (`own`, the announcement the export minted). That is only a HINT: an epoch counts only when the phrase derives that
 * very address from it, so nothing a lost device holds decides the epoch. The search is bounded (CIRCLE_ROOT_EPOCH_BOUND,
 * the same bound the ceremony's seek uses).
 */
import { deriveCircleRoot, deriveCircleAddress } from '@onderling/core';

/** How far a seek for a self's circle-root epoch looks: the ceremony's seek and the file's, one bound. */
export const CIRCLE_ROOT_EPOCH_BOUND = 16;

/**
 * Per self, the highest epoch whose root derives one of the file's own addresses.
 * @param {object} a
 * @param {(pid: string) => Uint8Array} a.profileSeedOf  a self's profile seed, from the phrase's root
 * @param {string[]} a.pids                              the selves to try (the default, each persona the file lists)
 * @param {Object<string, {own?: {circleAddress?: string}}>} a.snapshots  the file's per-circle rosters (`rostersOf`)
 * @param {number} [a.bound]
 * @returns {{epochs: Object<string, number>, unmatched: string[]}}  `unmatched`: the circles whose own address no self
 *   derives at any epoch within the bound: the file says nothing this phrase can prove there
 */
export function epochsFromOwnAddresses({ profileSeedOf, pids, snapshots, bound = CIRCLE_ROOT_EPOCH_BOUND } = {}) {
  const epochs = {};
  const unmatched = [];
  const seeds = new Map((pids ?? []).map((pid) => [pid, profileSeedOf(pid)]));
  for (const [circleId, snap] of Object.entries(snapshots ?? {})) {
    const address = snap?.own?.circleAddress;
    if (typeof address !== 'string' || !address) continue;
    let found = false;
    for (const [pid, seed] of seeds) {
      for (let e = bound; e >= 0; e -= 1) {
        if (deriveCircleAddress(deriveCircleRoot(seed, e), circleId) !== address) continue;
        epochs[pid] = Math.max(epochs[pid] ?? 0, e);
        found = true;
        break;
      }
      if (found) break;
    }
    if (!found) unmatched.push(circleId);
  }
  return { epochs, unmatched };
}

/**
 * What the restore does with a file's own addresses: the epochs to hand, or the refusal the wizard words. An epoch is
 * per self: a self with one proven address has its epoch, whatever its other circles say (a circle of a persona this
 * restore does not hand, an address past the bound). Refused only when the file names own addresses and NONE is
 * proven; a file with none hands nothing.
 * @param {{epochs: Object<string, number>, unmatched: string[]}} found  `epochsFromOwnAddresses`'s answer
 * @returns {{ok: true, epochs: Object<string, number>}|{ok: false, error: 'file-epoch-unproven'}}
 */
export function restoreEpochsOf({ epochs, unmatched }) {
  if (unmatched.length && Object.keys(epochs).length === 0) return { ok: false, error: 'file-epoch-unproven' };
  return { ok: true, epochs };
}

/**
 * THE EPOCH OF EACH SELF RECEIVED AFTER A RESTORE (`receivePersonas`), found the same way while the phrase is in hand
 * again: the self's own row in each of its circles (the rosters the recovery file landed on this device) names its
 * address, and an epoch counts only when the phrase derives that very address. A self with none proven is left out: it
 * comes back at the first epoch, and the retire's seek finds it (nothing is refused here: a receive has no "restore
 * without it" to offer).
 * @param {object} a
 * @param {string[]} a.pids                                   the selves received
 * @param {(pid: string) => Uint8Array} a.profileSeedOf       a self's profile seed, from the phrase's root
 * @param {(pid: string) => Promise<string[]>} a.circlesOf    the circles a self is in (the registry's memberships)
 * @param {(pid: string, circleId: string) => Promise<{circleAddress?: string}|null>} a.ownRowOf  the self's own row there
 * @returns {Promise<Object<string, number>>}  per self, the epoch proven
 */
export async function receivedSelfEpochs({ pids = [], profileSeedOf, circlesOf, ownRowOf } = {}) {
  const epochs = {};
  for (const pid of pids) {
    const snapshots = {};
    for (const circleId of await circlesOf(pid)) {
      const address = (await ownRowOf(pid, circleId))?.circleAddress;
      if (typeof address === 'string' && address) snapshots[circleId] = { own: { circleAddress: address } };
    }
    const found = epochsFromOwnAddresses({ profileSeedOf, pids: [pid], snapshots }).epochs[pid];
    if (Number.isInteger(found)) epochs[pid] = found;
  }
  return epochs;
}
