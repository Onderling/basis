/**
 * WHAT YOU SHARE CAN BE COPIED, said once, BEFORE the first line this person shares in a circle, in the conversation, to
 * them alone. One line on how sharing works, in place of a notice per feature that lets a member copy something (the
 * limits page says the same). Until the person has shared anything, it stands at the foot of any circle they open, so it
 * is read before the first line or file goes (it used to come after the first file was already sent, the attachment
 * walk 2027-01-02); once they shared, it stays right before that first line, in that circle alone.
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
 * @param {{events?: Array<object>, circleId: string, viewerId: string, t: (key: string) => string, latestTs?: number}} a
 *   `events`: the device log over EVERY circle, or "first" would be per circle; `latestTs`: the newest row of this
 *   circle's conversation, so the line waiting for a first share stands under it
 */
export function shareNoticeRows({ events = [], circleId, viewerId, t, latestTs = 0 } = {}) {
  if (typeof t !== 'function' || !circleId || !viewerId) return [];
  let first = null;
  for (const e of events ?? []) if (isMyShared(e, viewerId) && (first === null || (e.ts ?? 0) < (first.ts ?? 0))) first = e;
  if (first && (first.circleId ?? first.payload.circleId) !== circleId) return [];
  const id = first ? `notice:sharing:${first.id}` : 'notice:sharing:before-first';
  // right before the line it is about; with no line yet, at the foot of this conversation
  const ts = first ? (first.ts ?? 0) - 1 : (Number.isFinite(latestTs) ? latestTs : 0) + 1;
  return [{
    id, ts, app: 'basis', type: 'chat-message', actor: 'bot', circleId, circleName: null,
    event: { id, ts, app: 'basis', type: 'chat-message', actor: 'bot',
      payload: { circleId, kind: 'chat-message', scope: 'self', text: t(SHARE_NOTICE_KEY), notice: 'sharing' } },
  }];
}
