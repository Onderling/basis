/**
 * WHAT THIS PERSON SIGNS IN A CIRCLE WAITS WHILE A RE-KEY MOVES IT. From the introduction of the next address on, the old
 * one has stopped: its retirement names the introduction as its last statement, and every member refuses what it signed
 * after that. A role given in that moment was signed by the old address, and never counted. So an act of the person waits
 * for the move, and is signed by the address they stand at then. The move did not happen: it goes as it would have.
 *
 * Not the re-key's own statements: those are said by the old address on purpose, and the re-key waits for them.
 */
import { PERSON_KEY_KIND } from '@onderling/core';
import { CONTENT_LANES } from '../../v2/retiredContentCut.js';

const OF_THE_REKEY = new Set(['address', 'address-revoke', PERSON_KEY_KIND]);

export function createActsWaitForMove() {
  const moving = new Map();   // circleId → the moves under way there, as promises
  return {
    /** The re-key starts in these circles. @returns {() => void} it moved, or gave up: whatever waited goes now */
    hold(circleIds) {
      let done; const move = new Promise((res) => { done = res; });
      for (const c of circleIds) moving.set(c, new Set([...(moving.get(c) ?? []), move]));
      return () => {
        for (const c of circleIds) { const at = moving.get(c); at?.delete(move); if (!at?.size) moving.delete(c); }
        done();
      };
    },
    /** Before a statement of this kind is signed there. */
    async wait(circleId, kind) {
      while (!OF_THE_REKEY.has(kind) && moving.get(circleId)?.size) await Promise.all([...moving.get(circleId)]);
    },
  };
}

/**
 * What this person signs on the content lanes (a line, a vote, an item) waits as well: the introduction names the old
 * address's last statement on each, and one after it would count nowhere. Asked where every rail asks before it signs
 * (`mayChain`), so a rail a shell builds itself waits too.
 */
export const contentWaitsForMove = (mayChain, acts) => async (circleId, lane, o = {}) => {
  if (CONTENT_LANES.includes(lane)) await acts.wait(circleId, o?.kind);
  return mayChain(circleId, lane, o);
};
