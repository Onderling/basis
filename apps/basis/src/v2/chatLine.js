/**
 * A LINE IN A CIRCLE'S CHAT, decided once for both shells (the filled chat of the all-tabs design): the bubble holds only
 * what was said, and three things around it are read here.
 *
 *  - `chatLineFoot` — the one small grey line under the bubble: when, who can read it (the message's scope) and how far
 *    it got (only on my own line: someone else's sending is not mine to report). The time first, "08:07 · Whole circle"
 *    (Frits 2026-12-27). Always there; never pills.
 *  - `chatLineFace` — the small avatar beside what someone else said: their initial on their own colour (looks.js).
 *    None on my own lines and none for the app speaking (it has no colour and no avatar).
 *  - `chatLineFile` — a file said in words: its name once and what it is ("Text file", "Picture"), never its media id,
 *    its mime, its pixel size or a kind icon. A picture keeps its thumbnail above those words.
 *
 * This does not change WHAT is shown about who reads a line, only how: the scope words, the delivery presentation
 * (deliverySettings.js) and the file kinds (fileKind.js) are the ones the bubble had. How it looks is CHAT_LINE_LOOK in
 * uiParts.js. Web paints it in web/v2/circleView.js, the phone in CircleLauncherScreen.js.
 */
import { deliveryPresentation } from './deliverySettings.js';
import { personColour } from './looks.js';
import { fileKindOf } from './fileKind.js';
import { timeWords } from './whenWords.js';

const BOT_ACTOR = 'bot';

/**
 * A chat message's audience: 'circle' or 'self'; null for a row that is not a chat message. My own line without a scope
 * was kept to me, and so was the app's answer to me. Someone else's line without one says nothing: "Only you" is the wrong guess for a line another person
 * wrote (seen on the Samsung 2026-12-19, lines from a sender that stamps no scope).
 */
function audienceOf(row, mine) {
  const p = row?.event?.payload;
  if (!p || p.kind !== 'chat-message') return null;
  if (p.scope === 'circle') return 'circle';
  // the app's own answer to me without a scope stays on this device: only I read it
  const fromApp = row?.actor === BOT_ACTOR || row?.event?.actor === BOT_ACTOR;
  if (p.scope === 'self' || mine || fromApp) return 'self';
  return null;
}

/**
 * The grey line under a bubble, as parts in the order they are said, joined by CHAT_LINE_LOOK.foot.join:
 *   { part: 'time', text }             when, on the household's clock (first: "08:07 · Whole circle")
 *   { part: 'audience', scope, key }   who can read it (a locale key)
 *   { part: 'delivery', presentation } how far my own line got (the shells draw it with their delivery chip)
 * A delivery state that shows nothing leaves no part, so no empty gap between two separators.
 * @param {object} row  a chat row (`chatRows` output)
 * @param {{ mine?: boolean, delivery?: { state?: string|null, reason?: string|null, waiting?: object|null, relayGaveUp?: any }|null }} [o]
 * @returns {{ parts: object[], align: 'start'|'end' }}
 */
export function chatLineFoot(row, { mine = false, delivery = null } = {}) {
  const parts = [];
  if (typeof row?.ts === 'number' && Number.isFinite(row.ts)) {
    const text = timeWords(row.ts);
    if (text) parts.push({ part: 'time', text });
  }
  const scope = audienceOf(row, mine);
  if (scope) parts.push({ part: 'audience', scope, key: `circle.scope.${scope}` });
  if (mine && delivery) {
    const presentation = deliveryPresentation(delivery.state ?? null, {
      reason: delivery.reason ?? null, waiting: delivery.waiting ?? null, relayGaveUp: delivery.relayGaveUp ?? null,
    });
    if (presentation) parts.push({ part: 'delivery', presentation });
  }
  return { parts, align: mine ? 'end' : 'start' };
}

/** One whole character, upper case: `[...s][0]`, since `'Émile'[0]` and an emoji name both hand back half of one. */
function initialOf(label) {
  const s = String(label ?? '').trim();
  const first = [...s][0] ?? '';
  return first ? first.toLocaleUpperCase() : '·';
}

/**
 * The small avatar beside someone else's line, or null where none stands.
 * The colour's seed is the sender's own address (`senderSeed`, stamped by `stampSenderLabels` from the roster: the
 * persona's webid, the same seed their own header colour comes from), else the line's actor. An empty one is no seed:
 * it gave no colour, so the face fell back to the plain ground, a grey.
 * @param {object} row
 * @param {{ mine?: boolean, label?: string|null }} [o]  `label`: the sender's name as the shell shows it (the reveal
 *   ladder has already decided it; the initial is taken from what is shown, never from a name not revealed)
 * @returns {{ initial: string, colour: object|null }|null}
 */
export function chatLineFace(row, { mine = false, label = null } = {}) {
  if (mine || row?.senderSelf) return null;
  if (row?.actor === BOT_ACTOR || row?.event?.actor === BOT_ACTOR) return null;
  const seed = [row?.senderSeed, row?.actor].find((v) => typeof v === 'string' && v.trim() !== '') ?? null;
  if (seed == null) return null;
  return { initial: initialOf(label), colour: personColour(seed) };
}

const KIND_ICONS = ['📷', '📄', '🎵', '📝', '📎', '🖼'];

/** A line's own text, its leading kind icon left off: the name an older file line carried only there. */
function nameFromText(text) {
  let s = String(text ?? '').trim();
  for (const icon of KIND_ICONS) {
    if (s.startsWith(icon)) { s = s.slice(icon.length).trim(); break; }
  }
  return s;
}

/**
 * A file riding a line (`payload.card`, a media card), said in words: `{ name, kindKey, picture, text }`, or null when
 * the line carries no file. `kindKey` is the locale key of what it is (fileKind.js); `picture` tells a shell to show
 * the picture itself (its thumbnail) above the words; `text` is what the line says beside the file, '' when its text is
 * only the file's name (with or without a kind icon), so the name is said once.
 * @param {object|null} card
 * @param {string} [text]  the line's own text (an older file line has its name only there)
 */
export function chatLineFile(card, text = '') {
  if (!card || typeof card !== 'object' || card.kind !== 'media-card') return null;
  const snap = card.snapshot && typeof card.snapshot === 'object' ? card.snapshot : {};
  const mime = snap.source?.enc?.mime ?? snap.mime;
  const kind = fileKindOf(mime);
  const said = nameFromText(text);
  const name = String(snap.caption ?? snap.name ?? snap.title ?? '').trim() || said;
  return { name, kindKey: kind.key, picture: kind.kind === 'picture', text: said === name ? '' : said };
}
