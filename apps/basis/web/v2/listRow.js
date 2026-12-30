/**
 * basis v2 — the web's drawing of the one list row and the one list header (Circles and Contacts).
 *
 * The row's CONTENT is shared (`src/v2/listRows.js`: name, initial, the line under it, the unread count); this file
 * only draws it, the same way for both lists, so a circle and a contact look like what they are: the same kind of
 * entry. Each list keeps its own class names on the slots as hooks (`circle-tile__name`, `cc-contacts__name`) and
 * adds what only it has (a circle's proposals and pin, a contact's look-alike tell) after the shared parts.
 *
 * The header is the list's title, the name filter and the list's one "+ Add" button, in that place whatever the
 * length of the list. The filter hides rows in place (no repaint, so the field keeps its focus); a repaint of the list carries
 * the typed text over (`carryFilter`).
 */
import { nameMatches } from '../../src/v2/listRows.js';
import { headerParts } from '../../src/v2/uiParts.js';

/**
 * Draw a shared row into `el` (a button or an li the list made).
 * @param {HTMLElement} el
 * @param {{key, name, initial, line, unread}} row   from `circleRowView` / `contactRowView`
 * @param {object} opts
 * @param {object} opts.hooks     this list's slot classes `{face, body, name, line, unread}`
 * @param {(slot: HTMLElement) => void} [opts.paintFace]  draws the face; default: the row's initial
 * @param {string} [opts.unreadLabel]  the badge's accessible label
 * @returns {{face: HTMLElement, body: HTMLElement, name: HTMLElement}}
 */
export function paintListRow(el, row, { hooks = {}, paintFace = null, unreadLabel = null } = {}) {
  el.classList.add('cc-row');
  el.dataset.rowName = row.name;
  const cls = (shared, hook) => (hook ? `${shared} ${hook}` : shared);

  const face = document.createElement('span');
  face.className = cls('cc-row__face', hooks.face);
  face.setAttribute('aria-hidden', 'true');
  if (typeof paintFace === 'function') paintFace(face); else face.textContent = row.initial;
  el.appendChild(face);

  const body = document.createElement('div');
  body.className = cls('cc-row__body', hooks.body);
  const name = document.createElement('div');
  name.className = cls('cc-row__name', hooks.name);
  name.textContent = row.name;
  body.appendChild(name);
  if (row.line) {
    const line = document.createElement('div');
    line.className = cls('cc-row__line', hooks.line);
    line.textContent = row.line;
    body.appendChild(line);
  }
  el.appendChild(body);

  if (row.unread > 0) {
    el.classList.add('is-unread');
    const badge = document.createElement('span');
    badge.className = cls('cc-row__unread', hooks.unread);
    badge.textContent = String(row.unread);
    if (unreadLabel) badge.setAttribute('aria-label', unreadLabel);
    el.appendChild(badge);
  }
  return { face, body, name };
}

/**
 * The list's header: title, the name filter, and at most ONE button (the list's "+ Add", which opens its window): the
 * shared header's rule (`headerParts`, src/v2/uiParts.js), a quiet button beside the title.
 * @param {object} opts
 * @param {string} opts.title
 * @param {string} [opts.titleClass]   the list's own hook on the heading
 * @param {string} [opts.filterHint]   the field's placeholder and label; absent = no field (an empty list)
 * @param {string} [opts.query]        the text carried over from the last paint
 * @param {(q: string) => void} opts.onQuery
 * @param {{label: string, className?: string, onPress: Function}|null} [opts.button]
 */
export function paintListHeader({ list, title, titleClass = '', filterHint, query = '', onQuery, button = null }) {
  const head = document.createElement('div');
  head.className = 'cc-list-head';
  const top = document.createElement('div');
  top.className = 'cc-list-head__top';
  const heading = document.createElement('h2');
  heading.className = `cc-list-head__title${titleClass ? ` ${titleClass}` : ''}`;
  heading.textContent = title;
  top.appendChild(heading);
  const parts = headerParts({ title, button: button ? { ...button, variant: 'quiet' } : null });
  if (parts.button) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `cc-btn cc-btn--quiet cc-list-head__add${button.className ? ` ${button.className}` : ''}`;
    b.textContent = parts.button.label;
    b.addEventListener('click', () => parts.button.onPress());
    top.appendChild(b);
  }
  head.appendChild(top);
  if (!filterHint) return head;   // nothing to find in an empty list: no field

  const field = document.createElement('input');
  field.type = 'search';
  field.className = 'cc-list-head__filter';
  field.dataset.list = list;   // whose filter this is: a repaint of THIS list carries it (`carryFilter`)
  field.placeholder = filterHint;
  field.setAttribute('aria-label', filterHint);
  field.autocomplete = 'off';
  field.value = query;
  field.addEventListener('input', () => onQuery(field.value));
  head.appendChild(field);
  return head;
}

/**
 * Hide the rows of `container` whose name does not hold `query`, the groups left with none, and say so when
 * nothing is left. A row is any `[data-row-name]`; a group is any `[data-row-group]`.
 */
export function applyNameFilter(container, query, { noneText }) {
  let shown = 0;
  for (const row of container.querySelectorAll('[data-row-name]')) {
    const keep = nameMatches(row.dataset.rowName, query);
    row.hidden = !keep;
    if (keep) shown += 1;
  }
  for (const group of container.querySelectorAll('[data-row-group]')) {
    group.hidden = !group.querySelector('[data-row-name]:not([hidden])');
  }
  const child = (cls) => [...container.children].find((el) => el.classList.contains(cls)) ?? null;
  let none = child('cc-list-none');
  const filtering = Boolean(String(query ?? '').trim());
  const any = container.querySelector('[data-row-name]');
  if (filtering && any && shown === 0) {
    if (!none) {
      none = document.createElement('p');
      none.className = 'cc-list-none';
      const head = child('cc-list-head');
      head ? head.after(none) : container.prepend(none);
    }
    none.textContent = noneText(String(query).trim());
  } else if (none) {
    none.remove();
  }
}

/**
 * Before a list repaints itself: what was typed in its filter and whether the field had the focus, so the new
 * paint can put both back (`restore`). A repaint arrives whenever a line lands; typing must survive it.
 */
export function carryFilter(container, list) {
  // Only the SAME list's field, still on the page, carries over: every tab paints into one root, so leaving the tab
  // removes the field and the filter is gone when the person comes back (a filter is a moment's tool, not a setting).
  const old = [...container.querySelectorAll('.cc-list-head__filter')].find((f) => f.dataset.list === list) ?? null;
  const query = old ? old.value : '';
  const focused = Boolean(old && old.ownerDocument?.activeElement === old);
  return {
    query,
    restore() {
      const field = container.querySelector('.cc-list-head__filter');
      if (!field || !focused) return;
      field.focus();
      try { field.setSelectionRange(field.value.length, field.value.length); } catch { /* a search field may refuse */ }
    },
  };
}
