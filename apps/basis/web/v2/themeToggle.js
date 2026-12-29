/**
 * The display-theme toggle (systeem / licht / donker) — ONE renderer, rendered in more than one place.
 *
 * The control was built into "Mijn gegevens" only, where nobody looks for it (2026-07-22 demo feedback:
 * "the theme toggle exists but is buried"). Rather than copy the DOM into the settings panel, the markup +
 * classes live here once and both surfaces call it — so the pill toggle can never drift into two looks
 * (CLAUDE.md invariant #3).
 *
 * Pure DOM + injected deps: `themePref` is the current choice and `onSetTheme(next)` persists it. The
 * persistence/stamping itself stays in the host (circleApp writes `localStorage['basis.theme']` and stamps
 * `document.documentElement.dataset.theme`; the pre-paint hook in index.html reads the same key at boot).
 */

import { translatorOr } from '../../src/locales/translatorOr.js';
import { THEME_CHOICES, choiceOptions } from '../../src/v2/appearanceChoices.js';
import { shortChoice } from './uiParts.js';

/**
 * Append the theme choice (the shared short choice) to `container`.
 *
 * @param {HTMLElement} container
 * @param {object} opts
 * @param {'system'|'light'|'dark'} opts.themePref  the active choice.
 * @param {(next: string) => void} opts.onSetTheme  persist + apply; absent ⇒ nothing is rendered.
 * @param {(key: string) => string} opts.t          locale lookup (invariant #8 — no baked strings).
 * @param {string} [opts.className='cc-mydata__theme-toggle']  wrapper class, so a host can scope layout.
 * @returns {HTMLElement|null} the toggle element, or null when no handler was wired.
 */
export function renderThemeToggle(container, { themePref, onSetTheme, t, className = 'cc-mydata__theme-toggle' } = {}) {
  if (typeof onSetTheme !== 'function' || !container) return null;
  const tr = translatorOr(t, 'themeToggle.js');
  const toggle = shortChoice({
    options: choiceOptions(THEME_CHOICES, tr), value: themePref, label: tr('circle.mydata.theme'),
    onPick: (th) => onSetTheme(th), hooks: { box: className, one: 'cc-mydata__theme-btn' }, dataKey: 'theme',
  });
  container.appendChild(toggle);
  return toggle;
}

export default renderThemeToggle;
