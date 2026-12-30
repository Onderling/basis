/** WHAT AN ADDRESS THIS DEVICE LEAVES CAN OPEN, kept in the history sidecar first, so the person still reads the past. */
import { readKeyChain } from '@onderling/pod-client';
import { keyEventsFromRail } from '../../v2/keyRail.js';

/**
 * @param {object} a
 * @param {() => object|null} a.keyRail  this device's key lane
 * @param {(circleId: string) => Promise<object>} a.circleIdentityFor  the identity presented there now
 * @param {object} a.sharedCopyOpener    the device's opener of shared copies
 * @param {(circleId: string, chain: object) => Promise<any>} a.absorbHistoryKeys
 * @returns {(circleIds: string[]) => Promise<void>}
 */
export const createKeepWhatItOpens = ({ keyRail, circleIdentityFor, sharedCopyOpener, absorbHistoryKeys }) => async (circleIds) => {
  for (const c of circleIds) {
    try {
      const events = await keyEventsFromRail(keyRail(), c);
      if (!events.length) continue;
      const opener = (await circleIdentityFor(c)).sharedCopyOpener(sharedCopyOpener);
      await absorbHistoryKeys(c, readKeyChain(events, { groupId: c, opener }));
    } catch { /* a circle with no chain here: nothing to keep */ }
  }
};
