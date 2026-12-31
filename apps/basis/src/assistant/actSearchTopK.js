/**
 * The act search's top k: how many acts the assistant's model is offered for a line, best first. The person's setting,
 * declared here on its own so the parameter register (`paramsService.js`) reads it without loading the search and the
 * manifests it reads (`actSearch.js`).
 */
import { param, PARAM_SCOPE, PARAM_KIND } from '@onderling/item-store';

/** The setting's key (Mij → settings). */
export const ACT_SEARCH_TOP_K_KEY = 'assistant.searchTopK';
/** Its default, set from the recall test (`test/v2/actSearchRecall.test.js`): see the numbers there. */
export const ACT_SEARCH_TOP_K = param({ key: ACT_SEARCH_TOP_K_KEY, scope: PARAM_SCOPE.DEVICE, kind: PARAM_KIND.USER, default: 8 });
/** The lowest and highest the setting takes: fewer than 3 leaves the model no choice, more than 20 costs a full list. */
const TOP_K_MIN = 3;
const TOP_K_MAX = 20;

/**
 * The person's top k as the search uses it: a whole number from 3 to 20; anything else is the default.
 * @param {unknown} value  the register's live value
 * @returns {number}
 */
export function actSearchTopK(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return ACT_SEARCH_TOP_K;
  return Math.min(TOP_K_MAX, Math.max(TOP_K_MIN, Math.round(n)));
}
