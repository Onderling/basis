/**
 * HOW MANY DECISIONS WAIT IN EACH CIRCLE, for the badge on its tile. A phone in a circle of 20 that read every circle for
 * each new circle list had four of these rounds at once, seconds each, all through a join. So: what is asked inside a
 * window is one round (`createShellReads`), and an ask made while a round is going waits for it and shares the next
 * (`createOneMoreAfter`), which reads what came in meanwhile. A decision that lands asks for its own circle only.
 * Only the tiles' badge: an open circle's own decisions are read by its own view, live (openDecisions.js).
 *
 * @param {object} a
 * @param {() => Iterable<string>} a.circleIds                  the circles on the list now, read when a round starts
 * @param {(circleId: string) => Promise<number>} a.countFor    a circle that cannot be read shows no badge
 * @param {(counts: Record<string, number>) => void} a.onCounts  told only when a count differs; circles with none left out
 * @returns {((circleId?: string) => void) & { now: (circleId?: string) => void, follow: (eventLog: object) => () => void }}
 *   ask for a round over this circle, or over all of them; `follow`: ask for a circle when a decision or a membership
 *   statement of it lands (who is an admin decides which close counts), returns its stop
 */
import { createShellReads } from './burstWindow.js';
import { createOneMoreAfter } from './singleFlight.js';
import { eventCircleId } from './circleStream.js';
import { GOVERNANCE_KIND } from './governanceLog.js';
import { MEMBERSHIP_LANE } from './membershipManifest.js';

const EVERY = '*';   // a round over the whole list

export function createProposalCounts({ circleIds, countFor, onCounts }) {
  let shown = {};
  const round = createOneMoreAfter(async (asked) => {
    const listed = [...circleIds()];
    const every = asked.includes(EVERY);
    const next = every ? {} : { ...shown };
    for (const id of every ? listed : listed.filter((c) => asked.includes(c))) {
      const n = Number(await Promise.resolve().then(() => countFor(id)).catch(() => 0)) || 0;
      if (n > 0) next[id] = n; else delete next[id];
    }
    const ids = Object.keys(next);
    if (ids.length === Object.keys(shown).length && ids.every((id) => next[id] === shown[id])) return;
    shown = next;
    onCounts(next);
  });
  const reads = createShellReads((asked) => round(asked));
  const ask = (circleId = EVERY) => reads(circleId);
  ask.now = (circleId = EVERY) => reads.now(circleId);
  ask.follow = (eventLog) => eventLog?.subscribe?.((e) => {
    if (e?.type !== GOVERNANCE_KIND && e?.type !== MEMBERSHIP_LANE) return;
    const id = eventCircleId(e);
    if (id) ask(id);
  }) ?? (() => {});
  return ask;
}
