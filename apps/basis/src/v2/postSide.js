/**
 * The side a post is on, for the on-device matcher. One reading for every caller: the board (both shells), the arriving
 * post, and the agent's own "this post matches what I offer".
 */
import { noticeboardIntentOf } from '@onderling/item-types';

/** The post types and board words that state an intent (stored canonically, or as the board names them). */
const STATES_AN_INTENT = new Set(['request', 'offer', 'ask', 'lend']);

/**
 * THE SIDE A POST IS ON, for the matcher (`MATCH_SIDES` in @onderling/agent-registry): an ask `seeks`, an offer or
 * something to lend `offers`, an announcement is on a `topic`. Read from the post as it is stored, as the agent's reply
 * rows carry it (`postType`) or as a shell's board row names it, by the board's own translator (`noticeboardIntentOf`).
 * A thing that states no intent (a plain tagged item) is on no side: null, and the matcher then lets it meet nothing.
 * @param {object} item
 * @returns {'seeks'|'offers'|'topic'|null}
 */
export function postSide(item) {
  const src = (item?.source && typeof item.source === 'object') ? item.source : {};
  // a board row carries the stored type as `postType` beside its badge word (`type`, 'ask' when the store said none):
  // the stored one decides, also when it is empty
  const stored = item && Object.hasOwn(item, 'postType') ? (item.postType ?? null) : (item?.type ?? null);
  const type = item?.intent ?? stored ?? src.intent ?? src.type ?? null;
  if (type === 'announcement') return 'topic';
  if (!STATES_AN_INTENT.has(type)) return null;
  const intent = noticeboardIntentOf(item?.intent || stored ? item : src);
  return intent === 'ask' ? 'seeks' : 'offers';
}
