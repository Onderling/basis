/**
 * circleLine — the one send of a line the person says in a circle: the chat line appended to the device log as theirs and
 * shared with the circle, then the SIGNED statement of that very entry fanned to the members (`broadcastCircleFanOut`,
 * which marks the bubble's delivery state). A circle's composer takes the two steps apart (`appendCircleLine`, then the
 * circle bot decides whether the words go out and calls `fanCircleLine`); a line sent from somewhere else (the "+":
 * "stuur een bericht naar de kring: …") takes both at once with `sendCircleLine`. Never a second way: both composers
 * are held to these by plusMessageCard.test.js. A chat line is the circle's log, not a manifest act: there is no op for it.
 */
import { circleChatMessageEvent, broadcastCircleFanOut } from '@onderling/kring-host/circleBroadcast';

/**
 * Step one: the person's line in the device log, shared with the circle. `card` rides along (a photo, an item).
 * @param {{eventLog: {append: Function}, circleId: string, text: string, card?: object, buttons?: Array, now?: number}} o
 * @returns {{msgId: string, ts: number}}
 */
export function appendCircleLine({ eventLog, circleId, text, card, buttons, now = Date.now() }) {
  const msgId = `circle-${circleId}-${now}-${Math.random().toString(36).slice(2, 6)}`;
  eventLog.append(circleChatMessageEvent({ msgId, ts: now, circleId, actor: 'me', text, scope: 'circle', card, buttons }));
  return { msgId, ts: now };
}

/**
 * Step two: the SIGNED statement of that entry fanned to the members; the same msgId on a retry, so receivers dedup.
 * @param {{rawCallSkill: Function, deliveryStateMap: object, signStatement?: Function, circleId: string, msgId: string,
 *   text: string, ts: number, card?: object, onChange?: Function}} o
 */
export function fanCircleLine({ rawCallSkill, deliveryStateMap, signStatement, circleId, msgId, text, ts, card, onChange }) {
  return broadcastCircleFanOut({ rawCallSkill, circleId, msgId, text, ts, card, deliveryStateMap, onChange, signStatement });
}

/**
 * Both steps at once.
 * @param {{eventLog: {append: Function}, rawCallSkill: Function, deliveryStateMap: object, signStatement: Function,
 *   circleId: string, text: string, onChange?: Function, now?: number}} o
 * @returns {{msgId: string, ts: number}}
 */
export function sendCircleLine({ eventLog, rawCallSkill, deliveryStateMap, signStatement, circleId, text, onChange, now = Date.now() }) {
  const { msgId, ts } = appendCircleLine({ eventLog, circleId, text, now });
  fanCircleLine({ rawCallSkill, deliveryStateMap, signStatement, circleId, msgId, text, ts, onChange });
  return { msgId, ts };
}
