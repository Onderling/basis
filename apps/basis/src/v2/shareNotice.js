/**
 * WHAT YOU SHARE CAN BE COPIED, said once: after the first line this person ever shared in a circle, in that circle's
 * conversation, to them alone. One line on how sharing works, in place of a notice per feature that lets a member copy
 * something (the limits page says the same).
 *
 * RENDERED from the log like the membership notices, never appended: a line that went to a circle keeps its signed
 * statement on the log, and the conversation's record never drops, so the first one stays the first and no "told" mark
 * is needed. A command typed in the composer signs nothing, and a post on the noticeboard is no conversation line: neither
 * counts here.
 */
export const SHARE_NOTICE_KEY = 'circle.sharing.can_be_copied';

/** A conversation line of this person's own that went to its circle: its statement was signed. */
const isMyShared = (e, viewerId) => e?.type === 'chat-message' && Boolean(e.payload?.statement?.body)
  && (e.actor === 'me' || e.payload.statement.body.payload?.authorRef === viewerId);

/**
 * The one row, in the shape `membershipNoticeRows` gives, or none.
 * @param {{events?: Array<object>, circleId: string, viewerId: string, t: (key: string) => string}} a
 *   `events`: the device log over EVERY circle, or "first" would be per circle
 */
export function shareNoticeRows({ events = [], circleId, viewerId, t } = {}) {
  if (typeof t !== 'function' || !circleId || !viewerId) return [];
  let first = null;
  for (const e of events ?? []) if (isMyShared(e, viewerId) && (first === null || (e.ts ?? 0) < (first.ts ?? 0))) first = e;
  if (!first || (first.circleId ?? first.payload.circleId) !== circleId) return [];
  const id = `notice:sharing:${first.id}`;
  const ts = (first.ts ?? 0) + 1;   // right after the line it is about
  return [{
    id, ts, app: 'basis', type: 'chat-message', actor: 'bot', circleId, circleName: null,
    event: { id, ts, app: 'basis', type: 'chat-message', actor: 'bot',
      payload: { circleId, kind: 'chat-message', scope: 'self', text: t(SHARE_NOTICE_KEY), notice: 'sharing' } },
  }];
}
