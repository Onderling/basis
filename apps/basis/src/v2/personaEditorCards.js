/**
 * "Name and personas", the person's own editor: its five cards, in the order both shells paint them, under the name
 * and the place (the basics on top). Declared once here; a shell paints a card's contents and never orders or names
 * the cards itself.
 *
 *   1. About you, in general         the general persona's facts (place, age, role, household) and its picture
 *   2. Interests                     the one interests driver's tags
 *   3. What you offer and look for   the offerings and the goals (the wishes)
 *   4. Your personas                 one card per persona: its facts, who may write first, how far the "+" goes
 *   5. What each circle sees         per circle: persona × fact × how coarse, with the share acts
 *
 * Only the name is saved by a button (beside its field); everything else saves by its own act, so the window has no
 * Save at its foot.
 */
import { driverSections } from './driversSection.js';

export const PERSONA_EDITOR_CARDS = Object.freeze([
  Object.freeze({ id: 'general', labelKey: 'circle.mij.general_eyebrow' }),
  Object.freeze({ id: 'interests', labelKey: 'circle.mij.interests_label', drivers: Object.freeze(['interests']) }),
  Object.freeze({ id: 'offers', labelKey: 'circle.mij.offers_eyebrow', drivers: Object.freeze(['offerings', 'goals']) }),
  Object.freeze({ id: 'personas', labelKey: 'circle.mij.personas_eyebrow' }),
  Object.freeze({ id: 'circles', labelKey: 'circle.mij.circles_eyebrow' }),
]);

/**
 * The driver sections (`driverSections`) a card shows, in the card's order: none for a card that holds no drivers.
 * @param {string} cardId
 * @param {Array<object>} drivers  the general persona's driver rows
 */
export function driverSectionsOfCard(cardId, drivers = []) {
  const card = PERSONA_EDITOR_CARDS.find((c) => c.id === cardId);
  if (!card?.drivers) return [];
  const all = driverSections(drivers);
  return card.drivers.map((id) => all.find((s) => s.id === id)).filter(Boolean);
}
