/**
 * basis v2 — "Find a setting" on web: the field at the top of the settings home and of a circle's settings, the list
 * it paints in place of the page's rows while something is typed, and the brief mark on the row a result opens. What
 * is found is the shared search's (`settingsSearch` / `circleSettingsSearch`, src/v2/settingsSearch.js); this only
 * paints. Phone twin: SettingsSearchField in basis-mobile Parts.js. Its look is SETTINGS_SEARCH_LOOK (circle.css).
 */
import { SETTINGS_FOUND_MARK_MS } from '../../src/v2/settingsSearch.js';
import { openRow, emptyLine } from './uiParts.js';

/**
 * The field and its results. `search(q)` is the shared search (null = no search: `onIdle` paints the page as it is);
 * `onChoose(result)` opens the place a result names.
 * @returns {{field: HTMLInputElement, results: HTMLElement}}   the host puts `results` where the page's rows stand
 */
export function settingsSearchField({ tr, search, onChoose, onIdle, doc = document } = {}) {
  const field = doc.createElement('input');
  field.type = 'search';
  field.className = 'cc-settings-search';
  field.placeholder = tr('circle.settings_search.field');
  field.setAttribute('aria-label', tr('circle.settings_search.field'));
  field.autocomplete = 'off';
  const results = doc.createElement('div');
  results.className = 'cc-settings-search__results';
  results.hidden = true;
  const paint = () => {
    const found = search(field.value);
    results.innerHTML = '';
    results.hidden = found === null;
    onIdle?.(found === null);
    if (found === null) return;
    if (!found.length) {
      const none = emptyLine(tr('circle.settings_search.none'), { doc });
      none.classList.add('cc-settings-search__none');
      results.appendChild(none);
      return;
    }
    for (const r of found) {
      const b = openRow({ label: tr(r.labelKey), sub: r.whereKey ? tr(r.whereKey) : null, onOpen: () => onChoose(r) }, { doc });
      b.classList.add('cc-settings__row', 'cc-settings-search__result');
      b.dataset.id = r.id;
      results.appendChild(b);
    }
  };
  field.addEventListener('input', paint);
  return { field, results };
}

/** Bring the row a result opened into view and mark it briefly (the same mark on every settings page). */
export function markSettingsFound(el) {
  if (!el) return;
  try { el.scrollIntoView({ block: 'center' }); } catch { /* a document without layout */ }
  el.classList.add('is-settings-found');
  setTimeout(() => el.classList.remove('is-settings-found'), SETTINGS_FOUND_MARK_MS);
}
