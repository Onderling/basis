/**
 * A content rail (chat, items, rules and votes) keeps what a RETIRED address signed while nothing here proves yet that it
 * came before the address stopped: a catch-up brings the oldest line first, and the one the retirement names last. Each
 * line that lands proves the one its author signed just before it, so only that one is judged again.
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';
import { keepToJudgeAgain } from './keptToJudgeAgain.js';

/** How many such lines one lane keeps per circle: what a person said in the time another was away. */
export const LINES_KEPT_PER_CIRCLE = param({ key: 'lanes.keptOfRetiredAddressPerCircle', scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.INTERNAL, default: 500 });

/** `awaiting` goes to the rail's binding verifier (built before the rail), `on(rail)` wraps the rail's own door. */
export function keepLinesOfTheAddressLeft() {
  let keeper = null;
  return {
    awaiting: (circleId, hash) => keeper?.awaiting(circleId, hash),
    on(rail) {
      keeper = keepToJudgeAgain({ rail, max: LINES_KEPT_PER_CIRCLE, next: (landed) => [landed?.body?.parentHash].filter(Boolean) });
      return rail;
    },
  };
}
