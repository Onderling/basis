/**
 * A CIRCLE'S HEAD, said once for both shells: where its back link goes and what it says. The circle's own screen
 * returns to the circle list and names it with that tab's own word ("‹ Circles"); a screen opened from inside the
 * circle (its settings, decisions, files, rules, …) returns to the circle and names the circle ("‹ Club Zuid"). Both
 * used to say "← circles", also where the tap went back to the circle (and "← ← circles" on Decisions).
 *
 * The head itself is the shared header part (uiParts.js `headerParts`: the back link above, the title with the "⋯"
 * beside it); the tabs under the title come from circleTabs.js (`buildCircleTabs`), their look from uiParts.js
 * (`CIRCLE_TABS_LOOK`). Pure: the shells paint it (web circleView.js, the phone's CircleDetail).
 */
import { backText } from './uiParts.js';

/** Where the circle's own back link goes, and the key of its word: the tab of the circle list ("Circles"). */
export const CIRCLE_HEAD_BACK = Object.freeze({ to: 'circles', labelKey: 'circle.tab.circles' });

/**
 * The circle's own back link: the circle list, named by its tab.
 * @param {Function} t   the host translator
 * @returns {{ to: 'circles', place: string, text: string }}   `place` for the header part (it adds the mark), `text`
 *   for a screen that paints its back link itself
 */
export function circleHeadBack(t) {
  const place = typeof t === 'function' ? t(CIRCLE_HEAD_BACK.labelKey) : CIRCLE_HEAD_BACK.labelKey;
  return { to: CIRCLE_HEAD_BACK.to, place, text: backText(place) };
}

/**
 * A screen inside a circle goes back to the circle, named as its head names it (its name, or its id without one).
 * @param {{ id?: string, name?: string }|null} circle
 * @returns {{ to: 'circle', place: string, text: string }}
 */
export function backToCircle(circle) {
  const place = String(circle?.name || circle?.id || '').trim();
  return { to: 'circle', place, text: backText(place) };
}
