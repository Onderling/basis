/**
 * THE ONE ASK BUTTON, what both shells share: under the asker's own ask (per match) and on a member's card (per offering
 * they show in full: one shown as a category only has no text to ask about, so no button). Ask opens a field, the question goes to that member, and one line says what became of it.
 *
 * Whether questions land in their list is THEIR switch ("people may ask me"); it does not travel, so nothing here
 * claims to know it.
 */

/** One button's state, kept by the host across repaints: what is typed, and what was said. */
export function askStateIn(states, key, { text = '' } = {}) {
  if (!states.has(key)) states.set(key, { open: false, text, busy: false, said: null });
  return states.get(key);
}

/**
 * Send it, and answer with the line to show.
 * @param {{ask: Function, circleId: string, who: string, offering: string, text: string}} q  `ask` = `offeringAsks.ask`
 * @returns {Promise<{sent: boolean, key: string}>}  never throws
 */
export async function sendOfferingAsk({ ask, circleId, who, offering, text }) {
  let r = null;
  try { r = await ask({ circleId, who, offering, text }); } catch { r = null; }
  if (r?.ok) return { sent: true, key: 'circle.offerings.ask.sent' };
  if (r?.reason === 'unsealed') return { sent: false, key: 'circle.offerings.ask.not_private' };
  return { sent: false, key: 'circle.offerings.ask.failed' };
}

/** The words on the button: a member who says they are away may take a day to get it. */
export const askButtonKey = ({ away = false } = {}) => (away ? 'circle.offerings.ask.button_away' : 'circle.offerings.match_ask');
