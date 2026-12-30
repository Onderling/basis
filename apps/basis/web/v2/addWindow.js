/**
 * The lists' "+ Add" window on web (Circles and Contacts), painted from the one declaration (`addWindowFor`,
 * src/v2/addWindows.js) with the shared window part (web/v2/uiParts.js). The phone's twin is screens/v2/AddWindow.js.
 * Paint only: what a row opens and what a pasted text becomes are the host's (`onRow`, `onText`).
 *
 * Contacts' field: the sentence above it, the field, then one primary "Add", grey until something is in the field. A
 * text the router does not take for this field is said in the window and stays in the field. Web has no camera, so
 * the field's Scan is not painted here (docs/conventions/web-mobile-exceptions.md: QR scanning is mobile only).
 */
import { t as defaultT } from '../../src/localisation.js';
import { addFieldReady, addFieldVerdict } from '../../src/v2/addWindows.js';
import { openWindow, openRow } from './uiParts.js';

/**
 * The declared rows as rows that open something (also the empty Circles list's two choices).
 * @param {object} decl   `addWindowFor(...)`
 * @param {{ t?: Function, onRow: (row: object) => void, doc?: Document }} opts
 * @returns {HTMLElement[]}
 */
export function addRows(decl, { t = defaultT, onRow, doc = document } = {}) {
  return (decl?.rows ?? []).map((r) => {
    const row = openRow({ label: t(r.labelKey), sub: r.subKey ? t(r.subKey) : null, onOpen: () => onRow?.(r), testId: `add-${decl.id}-${r.id}` }, { doc });
    row.classList.add('cc-add__row', `cc-add__row--${r.id}`);
    return row;
  });
}

/**
 * Open the window. A row's tap closes it, then hands the row to `onRow`; the field's "Add" closes it and hands the
 * routed text to `onText({ text, route })`.
 * @param {object} decl   `addWindowFor(...)`
 * @param {{ t?: Function, onRow?: Function, onText?: Function, doc?: Document }} opts
 */
export function openAddWindow(decl, { t = defaultT, onRow, onText, doc = document } = {}) {
  if (!decl) return null;
  const body = doc.createElement('div');
  body.className = `cc-add cc-add--${decl.id}`;
  let win = null;
  const f = decl.field;
  if (f) {
    const lead = doc.createElement('p');
    lead.className = 'cc-add__lead';
    lead.textContent = t(f.leadKey);
    body.appendChild(lead);
    const field = doc.createElement('input');
    field.type = 'text';
    field.className = 'cc-add__field';
    field.placeholder = t(f.hintKey);
    field.setAttribute('aria-label', t(f.hintKey));
    field.autocomplete = 'off';
    field.spellcheck = false;
    body.appendChild(field);
    const say = doc.createElement('p');
    say.className = 'cc-add__say';
    say.setAttribute('role', 'alert');
    say.hidden = true;
    body.appendChild(say);
    const submit = doc.createElement('button');
    submit.type = 'button';
    submit.className = 'cc-btn cc-btn--primary cc-add__submit';
    submit.textContent = t(f.submitKey);
    submit.disabled = true;
    body.appendChild(submit);
    field.addEventListener('input', () => { submit.disabled = !addFieldReady(field.value); say.hidden = true; });
    const take = () => {
      const v = addFieldVerdict(field.value, f.for);
      if (v.kind === 'empty') return;
      if (v.kind === 'say') { say.textContent = t(v.sayKey); say.hidden = false; return; }
      win?.close();
      onText?.({ text: v.text, route: v.route });
    };
    submit.addEventListener('click', take);
    field.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); take(); } });
  }
  for (const row of addRows(decl, { t, doc, onRow: (r) => { win?.close(); onRow?.(r); } })) body.appendChild(row);
  win = openWindow({ title: t(decl.titleKey), body, t }, { doc });
  win.sheet.dataset.testid = `add-window-${decl.id}`;
  body.querySelector('.cc-add__field')?.focus?.();
  return win;
}
