/**
 * nearbyTabs — what Nearby's two tabs hold, in what order, and which opens first: decided once here, so the web and the
 * phone paint the same room. The tabs and their parts are declared in `screenSections.js` (`nearbyConversation`,
 * `nearbyQuestions`); this picks, for the model the painters already get (`createNearbyScreen`'s), the parts that have
 * something to show. A part with nothing in it is not painted — no "nothing here" line.
 *
 * Which tab is selected is paint state, kept by each shell; this gives only the one it starts on: Conversation while
 * the person is in the room chat and seen by the room, Questions otherwise.
 */
import { sectionsOf } from './screenSections.js';
import { nearbyChatOff, nearbyAskOff } from './nearbyStream.js';

/** The two tabs, in order: id, the words on the tab, and the declared screen whose sections it paints. */
export const NEARBY_TABS = Object.freeze([
  Object.freeze({ id: 'conversation', labelKey: 'circle.nearbyScreen.tab_conversation', screen: 'nearbyConversation' }),
  Object.freeze({ id: 'questions',    labelKey: 'circle.nearbyScreen.tab_questions',    screen: 'nearbyQuestions' }),
]);

const list = (v) => (Array.isArray(v) ? v : []);

/** Whether a declared part has something to show in this room. An id without a rule here is never shown (the test
 *  holds every declared id to a rule). */
const SHOWS = Object.freeze({
  // the stream only while the person is in the chat AND seen by the room (`nearbyChatOff`); `chat === null` means "not
  // in the chat" — distinct from a joined chat where nobody has said anything yet
  'nearby-cards-at-door': (m) => list(m.cardsAtDoor).length > 0,
  'nearby-chat':      (m) => nearbyChatOff(m) === null,
  'nearby-chat-off':  (m) => nearbyChatOff(m) !== null,
  // the composer only while the room sees the person; hidden, one line and the way to become visible (`nearbyAskOff`)
  'nearby-ask-field': (m) => nearbyAskOff(m) === null,
  'nearby-ask-off':   (m) => nearbyAskOff(m) !== null,
  'nearby-my-asks':   (m) => list(m.myAsks).length > 0,
  'nearby-asks':      (m) => list(m.asks).length > 0,
  'nearby-peers':     (m) => list(m.rows).length > 0 || Boolean(m.unnamedLine),   // the count of who shows no name, too
  'nearby-invites':   (m) => list(m.invites).length > 0,
});

/**
 * @param {object|null} model  the Nearby model (`{ chat, myAsks, asks, rows, invites, … }`)
 * @returns {{ tabs: Array<{ id: string, labelKey: string, sections: string[] }>, defaultTab: string,
 *   chatOff: ReturnType<typeof nearbyChatOff> }}  chatOff: why Conversation shows one line instead of the stream
 */
export function nearbyTabs(model) {
  const m = model && typeof model === 'object' ? model : {};
  const tabs = NEARBY_TABS.map((tab) => ({
    id: tab.id,
    labelKey: tab.labelKey,
    sections: sectionsOf(tab.screen).map((s) => s.id).filter((id) => SHOWS[id]?.(m) === true),
  }));
  const chatOff = nearbyChatOff(m);
  return { tabs, defaultTab: chatOff ? 'questions' : 'conversation', chatOff, askOff: nearbyAskOff(m) };
}

/**
 * The tab that holds a part in this room, or null when no tab shows it: where a shell moves when a press opens that
 * part (the answer form opens in the composer, `nearby-ask-field`, which the Questions tab holds; "Answer" on a question
 * in the Conversation stream opened it out of sight). Null keeps the screen where it is.
 * @param {object|null} model  the Nearby model
 * @param {string} sectionId   a declared part's id
 * @returns {string|null}      a tab id
 */
export function nearbyTabHolding(model, sectionId) {
  return nearbyTabs(model).tabs.find((tab) => tab.sections.includes(sectionId))?.id ?? null;
}
