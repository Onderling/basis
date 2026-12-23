/**
 * circleLine — the one send of a line the person says in a circle: the chat line appended to the device log as theirs and
 * shared with the circle, then the SIGNED statement of that very entry fanned to the members (`broadcastCircleFanOut`,
 * which marks the bubble's delivery state). The same two steps a circle's composer takes for a typed line; a line
 * sent from somewhere else (the "+": "stuur een bericht naar de kring: …") takes them here, never a second way.
 * A chat line is the circle's log, not a manifest act: there is no op for it.
 */
import { circleChatMessageEvent, broadcastCircleFanOut } from '@onderling/kring-host/circleBroadcast';

/**
 * @param {{eventLog: {append: Function}, rawCallSkill: Function, deliveryStateMap: object, signStatement: Function,
 *   circleId: string, text: string, onChange?: Function, now?: number}} o
 * @returns {{msgId: string, ts: number}}
 */
export function sendCircleLine({ eventLog, rawCallSkill, deliveryStateMap, signStatement, circleId, text, onChange, now = Date.now() }) {
  const msgId = `circle-${circleId}-${now}-${Math.random().toString(36).slice(2, 6)}`;
  eventLog.append(circleChatMessageEvent({ msgId, ts: now, circleId, actor: 'me', text, scope: 'circle' }));
  broadcastCircleFanOut({ rawCallSkill, circleId, msgId, text, ts: now, deliveryStateMap, onChange, signStatement });
  return { msgId, ts: now };
}
