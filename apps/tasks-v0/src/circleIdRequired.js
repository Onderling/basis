/**
 * What a tasks call answers when it reaches no circle: it named no `circleId`, and there is no primary circle to fall
 * back to (a person's node has none). Every circle skill gives it, and so does the actor gate in front of them, so the
 * host can tell "no circle" from every other refusal.
 */
export const CIRCLE_ID_REQUIRED = 'circleId required';

/** Whether a tasks reply is that answer, in either of the shapes the skills give it (`error`, or `text` for a chat line). */
export function isCircleIdRequired(data) {
  return !!data && typeof data === 'object' && (data.error === CIRCLE_ID_REQUIRED || data.text === CIRCLE_ID_REQUIRED);
}
