/**
 * PASSING A LINE from the person's own "+" to a circle, a person or a bot. One op, `passLine` (./messagesManifest.js), for the
 * plain line ("tell the circle …"), the slash command and what the person's model proposes: a card first, with the words and
 * a button per place. Only the person's own typed words go without one, to a place they ticked for that (`passesUnasked`).
 *
 * There is no send here. The handler hands the words to the two that exist: a circle line's (`sendCircleLine`,
 * ./circleLine.js) and a contact thread's (`sendTurn`, by the address and with the filter that thread uses). A shell
 * gives both to the agent (`agent.passLineBy`); who the line comes from is decided there, by the circle or by the persona
 * the contact knows, never by this op.
 *
 * Whom a name means is looked up on the device: a model hands the name the person said and is never given the contacts.
 */
import { contactSendRoute } from './contactsSource.js';
import { presendFloorFor } from './presendFloor.js';
import { trackContactTurn, deliveryAfterContactSend } from './contactTurnDelivery.js';
import { DELIVERY } from './deliveryState.js';

export const PASS_LINE_OP = 'passLine';
export const PASS_LINE_APP = 'messages';

/** Which place a card's button stands for: `circle:<id>` or `contact:<id>`. The op takes this, never a name. */
export const passRef = (row) => row?.ref ?? (row?.circleId ? `circle:${row.circleId}` : null);

const readRef = (ref) => {
  const m = /^(circle|contact):(.+)$/su.exec(String(ref ?? ''));
  return m ? { kind: m[1], id: m[2] } : null;
};
const words = (v) => String(v ?? '').trim();
const low = (v) => words(v).toLowerCase();

/**
 * Every place a line can go: the person's circles, then the people and bots they can write to. Left out: a hidden
 * contact, one with no way to write to them, and one without a name (a button must say who it is).
 * @param {{circles?: Array<{id: string, name?: string}>, contacts?: Array<object>}} a
 */
export function passPlaces({ circles = [], contacts = [] } = {}) {
  return [
    ...(circles ?? []).filter((c) => c?.id).map((c) => ({ ref: `circle:${c.id}`, circleId: c.id, name: c.name ?? '' })),
    ...(contacts ?? []).filter((c) => c?.contactId && c.hidden !== true && words(c.name) && !contactSendRoute(c, c.peerAddr).blocked)
      .map((c) => ({ ref: `contact:${c.contactId}`, contactId: c.contactId, name: words(c.name) })),
  ];
}

/** The places a name means: the whole name, else a name that begins with those words ("Anna" for "Anna de Boer"). */
function placesNamed(places, name) {
  const n = low(name);
  const whole = places.filter((p) => low(p.name) === n);
  return whole.length ? whole : places.filter((p) => low(p.name).startsWith(`${n} `));
}

/** "Anna: I am late" → who and what; a line without a name before a colon is only the words. */
export function readPassWords(line) {
  const m = /^([^:]{1,60}):\s*(.+)$/su.exec(words(line));
  return m ? { to: words(m[1]), text: words(m[2]) } : { text: words(line) };
}

/**
 * The card for a line, or null when there is nothing to say or nobody by that name. No name: a button per circle.
 * @param {string} line  what the person typed  @param {{text?: string, to?: string, _match?: string}} args
 * @param {ReturnType<typeof passPlaces>} places
 */
export function passCard(line, args = {}, places = []) {
  const { text, to } = args._match != null ? readPassWords(args._match) : { text: words(args.text), to: words(args.to) };
  const rows = to ? placesNamed(places, to) : places.filter((p) => p.circleId);
  if (!text || !rows.length) return null;
  return { line, to: rows, message: { text }, command: { appOrigin: PASS_LINE_APP, opId: PASS_LINE_OP, args: { text } } };
}

/** The words that would be sent are the person's own, as typed: only such a card offers "next time without asking". */
export function typedLine(card, door) {
  return (door === 'slash' || door === 'phrase') && !!card?.message?.text && String(card.line ?? '').includes(card.message.text);
}
/**
 * MAY THIS LINE GO WITHOUT A CARD? Only the person's own words (`typedLine`), and only to one place, which the person ticked
 * before. A line a model worded, a name that fits two and a way in nobody named are asked.
 * @param {{line: string, to: object[], message: {text: string}}} card  @param {string|null} door  how the line came in
 * @param {Record<string, string>} unasked  the places that take a line without asking
 * @returns {string|null} the place, or null: ask
 */
export function passesUnasked(card, door, unasked = {}) {
  const ref = card?.to?.length === 1 ? passRef(card.to[0]) : null;
  return ref && typedLine(card, door) && Object.hasOwn(unasked ?? {}, ref) ? ref : null;
}

/**
 * The op's handler.
 * @param {{text?: string, to?: string}} args  `to`: a card row's `passRef`
 * @param {{circle?: Function|null, contact?: Function|null}} by  the shell's two sends, each `(id, text) => {ok, …}`
 * @returns {Promise<{ok: boolean, passed?: {to: string, name: string, waiting?: boolean, filtered?: boolean}, error?: string}>}
 */
export async function passLine(args = {}, by = {}) {
  const text = words(args.text);
  const place = readRef(args.to);
  if (!text) return { ok: false, error: 'nothing-to-send' };
  if (!place) return { ok: false, error: 'no-such-place' };
  const send = by?.[place.kind];
  if (typeof send !== 'function') return { ok: false, error: 'no-way-to-send' };
  const r = await Promise.resolve().then(() => send(place.id, text)).catch((err) => ({ ok: false, error: err?.message ?? String(err) }));
  if (r?.ok === false) return { ok: false, error: r.error ?? 'not-sent' };
  return { ok: true, passed: { to: args.to, name: r?.name ?? '', ...(r?.waiting ? { waiting: true } : {}), ...(r?.filtered ? { filtered: true } : {}) } };
}

/**
 * A line into a contact's thread, as that thread's own composer sends it: the address it writes to, the filter the
 * contact asked for, the turn followed on the delivery map.
 * @param {{channel: {sendTurn: Function}, rows: object[], contactId: string, text: string, deliveryMap?: object|null}} o
 * @returns {Promise<{ok: boolean, name?: string, waiting?: boolean, filtered?: boolean, error?: string}>}
 */
export async function sendContactLine({ channel, rows, contactId, text, deliveryMap = null }) {
  const row = (rows ?? []).find((c) => c?.contactId === contactId) ?? null;
  const route = row ? contactSendRoute(row, row.peerAddr ?? contactId) : null;
  if (!channel || !route?.to || route.blocked) return { ok: false, error: 'no-way-to-send' };
  const turn = channel.sendTurn({ peerAddr: route.to, threadId: contactId, text, floor: presendFloorFor(row) });
  // the bubble follows the send to its end, also one that is held for hours; the answer here waits for the first verdict only
  trackContactTurn({ messageId: turn.messageId, sent: turn.sent, deliveryMap }).catch(() => {});
  const { state } = await Promise.resolve(turn.sent).then(deliveryAfterContactSend, () => ({ state: DELIVERY.FAILED }));
  if (state === DELIVERY.FAILED) return { ok: false, error: 'not-sent' };
  return { ok: true, name: words(row.name), ...(state === DELIVERY.PENDING ? { waiting: true } : {}), ...(turn.text !== text ? { filtered: true } : {}) };
}

/** What the person reads after the yes; null for an answer that is not this op's. */
export function passedWords(result, { t }) {
  if (!result?.passed) return null;
  const name = result.passed.name || t('circle.screens.untitled');
  const said = t(result.passed.waiting ? 'circle.vandaag.plus_message_waiting' : 'circle.vandaag.plus_message_sent', { name });
  return result.passed.filtered ? `${said} ${t('circle.vandaag.plus_message_filtered', { name })}` : said;
}
