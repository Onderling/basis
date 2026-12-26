/**
 * THE REPLY TO A LINE PASSED ON FROM THE "+", SHOWN AS A QUOTE. Nothing is copied: the "+" keeps with its own turn where the
 * line went (`passed: {to, name, at}`), and the sheet reads the first line by somebody else that came in there after it.
 * So what is erased in that thread is gone here too, and the model never gets it: its memory (`botThreads.js` `recent`)
 * is made of the "+"'s own turns only.
 */
import { CHAT_KIND } from './conversationKinds.js';

const words = (v) => (typeof v === 'string' ? v.trim() : '');
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const first = (rows) => rows.filter((r) => r.text).sort((a, b) => a.at - b.at)[0] ?? null;

/** The circle's lines by its other members: not the person's own (`me`), not what this device's assistant or the app said. */
export function circleReplyRows(eventLog, circleId) {
  return (eventLog?.query?.({}) ?? [])
    .filter((e) => e?.type === CHAT_KIND && e.payload?.circleId === circleId && e.actor && e.actor !== 'me' && e.actor !== 'bot')
    .map((e) => ({ at: num(e.ts), text: words(e.payload?.text) }));
}

/** What a contact (or a bot) wrote in their thread. The time it ARRIVED where that is known: their clock is not this one's. */
export function contactReplyRows(turns) {
  return (Array.isArray(turns) ? turns : [])
    .filter((x) => x?.origin !== 'user')
    .map((x) => ({ at: num(x.receivedAt) || num(x.ts), text: words(x.text) }));
}

/**
 * The quote under each turn that passed a line on, found again by when it went (`at`); a turn with no reply yet has none.
 * @param {Array<{passed?: {to: string, name: string, at: number}}>} turns  the "+" conversation as shown
 * @param {{circle?: Function|null, contact?: Function|null}} rowsOf  each `(id) => rows` (`circleReplyRows` / `contactReplyRows`)
 * @returns {Promise<Array<{at: number, to: string, kind: 'circle'|'contact', id: string, name: string, text: string}>>}
 */
export async function passedReplies(turns, rowsOf = {}) {
  const out = [];
  for (const turn of Array.isArray(turns) ? turns : []) {
    const m = /^(circle|contact):(.+)$/.exec(turn?.passed?.to ?? '');
    if (!m || typeof rowsOf[m[1]] !== 'function') continue;
    const [, kind, id] = m;
    // a thread that cannot be read has no quote; the turn itself stands
    const rows = await Promise.resolve().then(() => rowsOf[kind](id)).catch(() => []);
    const hit = first((rows ?? []).filter((r) => r.at > turn.passed.at));
    if (hit) out.push({ at: turn.passed.at, to: turn.passed.to, kind, id, name: turn.passed.name ?? '', text: hit.text });
  }
  return out;
}

/** The quote that belongs under this turn, or null. */
export const replyFor = (turn, replies) => (turn?.passed ? (replies ?? []).find((q) => q.at === turn.passed.at && q.to === turn.passed.to) ?? null : null);

/** What both shells paint: where the words come from, the words between quotes, and the button to that thread. */
export function replyQuoteWords(q, { t }) {
  const name = q.name || t('circle.screens.untitled');
  return {
    from: t(q.kind === 'circle' ? 'circle.vandaag.plus_reply_circle' : 'circle.vandaag.plus_reply_from', { name }),
    text: `“${q.text}”`,
    open: t('circle.vandaag.plus_reply_open'),
  };
}
