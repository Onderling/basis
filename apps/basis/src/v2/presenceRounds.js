/**
 * THIS DEVICE'S PRESENCE IN ITS CIRCLES, one round at a time: its per-circle addresses on the relays, then the announce.
 *
 * A round covers every circle the person is in, and many things ask for one: a new socket, a join, a re-key, each load
 * of the circle list. Side by side they do the same work over and over: a phone that joined a circle of 20 ran 21 at
 * once, right when it also had the members' statements to take in. So an ask made while a round runs shares ONE round after
 * it, for all the circles asked meanwhile: that round starts after the ask, so it sees the new socket or circle.
 *
 * The announce sends to every member and waits for each, which can take many seconds. It has a queue of its own, so it
 * never keeps the next registration waiting, and it only starts once the addresses it speaks from are on the relay (one
 * sent earlier is signed by the canonical key, and every member refuses it).
 *
 * @param {object} a
 * @param {(extraIds: string[]) => Promise<string[]|null>} a.register  list, prime, register; the circles it covered, or
 *   null when there is nothing to announce from (no relay, a failure it has said itself)
 * @param {(circleIds: string[]) => Promise<any>} a.announce
 * @param {(msg: string, err: any) => void} [a.onWarn]
 * @returns {(extraIds?: string[]|null, o?: { onRegistered?: () => void }) => Promise<void>}  settles when the round it got is
 *   registered AND announced; `onRegistered` is told as soon as the addresses stand
 */
import { timed } from './walkTimes.js';
import { createOneMoreAfter } from './singleFlight.js';

export function createPresenceRounds({ register, announce, onWarn = (msg, err) => console.warn(msg, err?.message ?? err) }) {
  const announceRound = createOneMoreAfter((ids) => timed('presence announce', () => announce(ids)));
  const registerRound = createOneMoreAfter(async (ids) => {
    const covered = await timed('presence round', () => register(ids));
    const announced = covered?.length
      ? announceRound(covered).catch((err) => onWarn('[circle-address] announce failed:', err))
      : Promise.resolve();
    return { announced };
  });
  return async (extraIds = [], { onRegistered = null } = {}) => {
    const { announced } = await registerRound(extraIds ?? []);
    onRegistered?.();
    await announced;
  };
}
