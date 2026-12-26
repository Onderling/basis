/**
 * THE NEXT ADDRESS OF A RE-KEY, SAID BY THE DEVICE THAT SIGNS. Only one device of a person signs their statements in a
 * circle. When that is not the one the re-key runs on (an always-on device the person keeps), the introduction is handed to
 * it, and its answer names the statement: that is where the address being left stops, so the retirement can be signed with
 * that cut and handed over too, before the re-keying device moves.
 *
 * An introduction signed late would stand past that cut, so it is good for a short time only: after it, nobody signs it, and
 * the re-key goes on with the live announcement alone.
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';

/** How long the device a re-key runs on waits for the device that signs. */
export const INTRODUCED_BY_POINT_WAIT_MS = param({ key: 'ceremony.introducedByPointWaitMs', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 8000 });

/**
 * @param {object} a
 * @param {(lane: string, act: object) => Promise<{actId: string, held?: boolean}>} a.handOver  an act handed to the device that signs
 * @param {(actId: string) => Promise<void>} a.withdraw       …and taken back: never sent again
 * @param {(circleId: string) => string|null} a.circleAddressFor  the address this device presents there
 * @param {(circleIds: string[]) => () => void} a.holdActs    the person's other acts there wait until it is called
 */
export function createIntroducedByThePoint({ handOver, withdraw, circleAddressFor, holdActs, waitMs = INTRODUCED_BY_POINT_WAIT_MS }) {
  const waiting = new Map();   // actId → resolve
  const answered = new Map();  // actId → hash: the answer can come before the send returns
  const holding = new Map();   // circleId → { letGo, timer }
  const letGo = (c) => { const h = holding.get(c); if (h) { holding.delete(c); clearTimeout(h.timer); h.letGo(); } };
  return {
    /** The device that signs answered for an act. */
    acked(actId, hash) { if (waiting.has(actId)) waiting.get(actId)(hash ?? null); else { answered.clear(); answered.set(actId, hash ?? null); } },
    /** Hand it over and wait. @returns {Promise<string|null>} the hash of the signed statement; null when there is none in time */
    async say(act) {
      const { actId, held } = await handOver('membership', { ...act, goodUntil: Date.now() + waitMs });
      const hash = answered.has(actId) ? answered.get(actId) : held ? null : await new Promise((resolve) => {
        const timer = setTimeout(() => resolve(null), waitMs);
        waiting.set(actId, (h) => { clearTimeout(timer); resolve(h); });
      });
      waiting.delete(actId); answered.delete(actId);
      if (!hash) await withdraw(actId);
      return hash;
    },
    /** On the device that signs: nobody signs it any more (too late, or this device stands at that address already). */
    tooLate: (act) => act?.kind === 'address' && Number.isFinite(act.goodUntil)
      && (Date.now() > act.goodUntil || act.payload?.address === circleAddressFor(act.circleId)),
    /** …and once it is signed here: what the person does there waits until this device stands at that address too. */
    signed(act) {
      if (act?.kind !== 'address' || !Number.isFinite(act.goodUntil)) return;
      letGo(act.circleId);
      const timer = setTimeout(() => letGo(act.circleId), 2 * waitMs); timer?.unref?.();
      holding.set(act.circleId, { letGo: holdActs([act.circleId]), timer });
    },
    /** This device moved: what waited there goes. */
    moved(circleIds) { for (const c of circleIds) letGo(c); },
  };
}
