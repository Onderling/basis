/**
 * OTHER PEOPLE'S WORDS IN A CIRCLE'S CHAT: on a route somebody outside can read, the circle's items, what others said
 * and a list read back stay on this device. The person's own line and their own messages go.
 *
 * The rule itself is `routeAsksFirst` (sendCheck.js), the one the person's own "+" uses; the assistant engine applies it
 * per turn. Here is what the person sees of it: that something stayed, and the offer to send it for this one question.
 */
import { assistantReplyText } from '../v2/assistantEngine.js';

const SEND_ONCE = 'send-once:';

/** The line a tapped "send once" button stands for, or null for any other button. */
export const sendOnceLine = (id) => (typeof id === 'string' && id.startsWith(SEND_ONCE) ? id.slice(SEND_ONCE.length) : null);

/**
 * The bubble when the assistant did not act: its words, and when something stayed here, that and the offer.
 * @param {{reply?: string, partial?: boolean, notDone?: boolean, held?: boolean}|undefined} opts  what `onNoMatch` got
 * @param {{line: string, route: {host?: string|null}|null, t: Function, fallbackKey: string}} a
 * @returns {{text: string, buttons?: Array<{id: string, action: string, label: string}>}}  the web reads `action`, the phone `id`
 */
export function circleAssistantReply(opts, { line, route, t, fallbackKey }) {
  const text = assistantReplyText(opts, t, fallbackKey);
  if (!opts?.held) return { text };
  const stayed = route?.host ? t('circle.bot.words_stayed', { host: route.host }) : t('circle.bot.words_stayed_unnamed');
  const id = `${SEND_ONCE}${line}`;
  return { text: `${text}\n\n${stayed}`, buttons: [{ id, action: id, label: t('circle.bot.send_once') }] };
}
