/**
 * MAY A PERSON'S LINE BE SIGNED FROM THE ADDRESS THIS DEVICE STANDS AT. A phone restored from a file older than the last
 * re-key comes back at an address the members have retired: what it signs there reaches nobody, also later. So a line
 * written there is kept, unsigned, says what it waits for, and is signed and sent once the address has moved.
 *
 * Beside the restore's hold (restoreHold.js), never in it: the retire that moves the address asks the hold first, and
 * would wait for itself. Asked where a person's line is signed (chatRail.js). The other lanes need no check here: an item
 * written meanwhile is served from the new address afterwards, and a proposal is refused in words until its lane answers.
 */
import { oneRunPerAsk } from './singleFlight.js';
import { HELD_FOR_HISTORY, HELD_FOR_RETIRE, HELD_FOR_HISTORY_OR_RETIRE, HELD_FOR_ADDRESS } from './deliveryState.js';

/**
 * @param {object} a
 * @param {(circleId: string) => boolean} a.seeking          an epoch seek runs: the address may be about to move
 * @param {(circleId: string) => Promise<boolean>} a.retired  it is retired, as this device's own membership lane says
 * @param {() => boolean} a.retireDue                        a restored device that still has to retire the others
 */
export function createAddressStanding({ seeking, retired, retireDue }) {
  let send = null;
  /** Try the kept lines again, after the caller is done. */
  const sendKept = () => { Promise.resolve().then(() => send?.()).catch(() => { /* kept; the next start tries again */ }); };
  return {
    /**
     * Why no line may be signed from here in this circle (a held reason), or null. `historyAway`: the restore's hold keeps
     * the line already, and what is asked is which words are true: no member answers a retired address, and none says so.
     */
    cannotSpeakIn: async (circleId, { historyAway = false } = {}) => {
      const trying = seeking(circleId);
      const gone = (await retired(circleId)) === true;
      if (historyAway) {
        if (!retireDue()) return HELD_FOR_HISTORY;
        return gone ? HELD_FOR_RETIRE : HELD_FOR_HISTORY_OR_RETIRE;
      }
      if (!trying && !gone) return null;
      return retireDue() ? HELD_FOR_RETIRE : HELD_FOR_ADDRESS;
    },
    /** Who signs and sends the kept lines. */
    sendWith: (fn) => { send = fn; },
    sendKept,
    /** A ceremony that can move the address: one run at a time, and whatever came of it, the kept lines are tried after it. */
    thenSendKept: (act) => oneRunPerAsk(async (ctx) => { try { return await act(ctx); } finally { sendKept(); } }),
  };
}
