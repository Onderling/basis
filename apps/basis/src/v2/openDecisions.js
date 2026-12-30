/**
 * THE DECISIONS OPEN IN ONE CIRCLE, as a conversation on screen needs them: the line "A decision opened" is said only
 * while that decision is open (governanceNotices.js). The answer is the governance fold's (`openDecisionIds`), never read
 * off the log here: who may close a decision is the fold's rule. A shell makes one per open circle, hands `ids()` to
 * `chatRows`, and repaints on `onChange`.
 */
import { GOVERNANCE_KIND } from './governanceLog.js';
import { MEMBERSHIP_LANE } from './membershipManifest.js';
import { eventCircleId } from './circleStream.js';
import { openDecisionIds } from './governanceAppWiring.js';

/**
 * @param {object} a
 * @param {() => object|null} a.governance   the shell's one governance binding (`getContext`); null while it is not there
 * @param {string} a.circleId
 * @param {(ids: string[]) => void} [a.onChange]   only when the set differs from the one before
 * @returns {{ ids: () => string[]|null, refresh: () => Promise<void>, follow: (eventLog: object) => () => void }}
 *   `ids()` is null until the first answer; `follow` reads again on each decision or membership entry of this circle
 *   (who is an admin decides which close counts), one read at a time, and returns its stop
 */
export function createOpenDecisions({ governance, circleId, onChange = null }) {
  let ids = null;
  let running = null;
  let again = false;
  const read = async () => {
    do {
      again = false;
      let next = null;
      try { const gov = governance(); next = gov ? await openDecisionIds(gov, circleId) : null; } catch { next = null; }
      if (next === null) continue;   // no answer: what was known stays
      if (ids !== null && next.length === ids.length && next.every((id) => ids.includes(id))) continue;
      ids = next;
      onChange?.(ids);
    } while (again);
  };
  const refresh = () => {
    if (running) { again = true; return running; }
    running = read().finally(() => { running = null; });
    return running;
  };
  const follow = (eventLog) => eventLog?.subscribe?.((e) => {
    if ((e?.type === GOVERNANCE_KIND || e?.type === MEMBERSHIP_LANE) && eventCircleId(e) === circleId) refresh();
  }) ?? (() => {});
  return { ids: () => ids, refresh, follow };
}
