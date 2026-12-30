/**
 * THE INTRODUCTION — eight short cards a new person can read once: what Basis is, how it should look, circles, contacts,
 * the "+", selves, Nearby, the recovery phrase. The look card holds a choice (the look, "Warmer in the evening", light
 * or dark: `lookChoiceModel` in ./looks.js); Skip or Next without a pick leaves the standard. Settings > Introduction
 * reopens the deck, so the choice can be made again. One card per screen, "Next" (the last one: "Get started"), "Skip" under each. Opened from
 * Today's "New to Basis?" card ("Read more"); both shells paint this one model, so the cards, their order and the
 * buttons cannot drift between web and the phone.
 *
 * The words live in the locale files (`circle.introDeck.*`); this file only orders them and says which buttons a step
 * has. The shells mark the intro seen on this device when the deck OPENS (`onboardingFlags.markIntroSeen`, as "Read
 * more" did before), so Today's card goes once it is opened, however the deck is left.
 */

/** The cards, in order: each id names its title and body keys (`circle.introDeck.<id>_title` / `_body`). */
export const INTRO_CARDS = Object.freeze(['welcome', 'look', 'circles', 'contacts', 'plus', 'selves', 'nearby', 'keys']);

/**
 * What one step of the deck shows.
 * @param {number} index  0-based; clamped into the deck
 * @returns {{ index: number, id: string, titleKey: string, bodyKey: string, isLast: boolean, nextKey: string,
 *   skipKey: string, position: { at: number, of: number }, choice: 'look'|null }}
 */
export function introStep(index = 0) {
  const last = INTRO_CARDS.length - 1;
  const i = Math.min(Math.max(0, Number.isInteger(index) ? index : 0), last);
  const id = INTRO_CARDS[i];
  return {
    index: i,
    id,
    titleKey: `circle.introDeck.${id}_title`,
    bodyKey: `circle.introDeck.${id}_body`,
    isLast: i === last,
    // the last card's button leaves the deck for Today; the others turn the page
    nextKey: i === last ? 'circle.introDeck.start' : 'circle.introDeck.next',
    skipKey: 'circle.introDeck.skip',
    position: { at: i + 1, of: INTRO_CARDS.length },
    // a card that holds a choice: the shell paints that choice's model under the body
    choice: id === 'look' ? 'look' : null,
  };
}

/**
 * Where "Next" leads: the following step, or `null` when the deck is done (the shell closes it, marks it seen and
 * shows Today).
 * @param {number} index
 * @returns {number|null}
 */
export function introNext(index) {
  const step = introStep(index);
  return step.isLast ? null : step.index + 1;
}

/**
 * Nearby the first time it is opened on this device: the deck's own Nearby card body, the same words the introduction
 * says (no copy of them), shown as a note under the Nearby title for that open. Frits 2026-12-29: a first user has no
 * idea what Nearby can do, and the introduction already says it. `seen` is the device's once-only mark
 * (`onboardingFlags.isNearbyIntroSeen`); anything but a plain `false` (seen, or the read failed) shows nothing. The
 * shells mark it seen when they show it, so it goes once it was opened, as the deck does.
 * @param {{seen?: boolean}} [a]
 * @returns {{bodyKey: string}|null}
 */
export function nearbyFirstOpenIntro({ seen = true } = {}) {
  if (seen !== false) return null;
  return { bodyKey: introStep(INTRO_CARDS.indexOf('nearby')).bodyKey };
}

/**
 * What becomes of the Nearby intro note after something happens on the page, for both shells (they repaint with the
 * answer): its close mark (`'close'`) and the first-time wizard finished (`'wizard-done'`, the note explained what the
 * wizard asks) take it away at once; anything else keeps it for this open. Frits 2026-12-30: the note stayed on the
 * page until he went to another tab and back, because nothing repainted the page when it had done its work.
 * @param {{bodyKey: string}|null} intro   what is shown now (`nearbyFirstOpenIntro`)
 * @param {'close'|'wizard-done'|string} [event]
 * @returns {{bodyKey: string}|null}
 */
export function nearbyIntroAfter(intro, event) {
  if (!intro) return null;
  return event === 'close' || event === 'wizard-done' ? null : intro;
}
