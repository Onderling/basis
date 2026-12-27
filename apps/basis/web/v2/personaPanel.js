/**
 * basis v2 — the Me panel (web DOM renderer): what the persona button opens over the tab that is showing, painted in
 * the shared window (`paintWindow`, web/v2/uiParts.js: the title left, ✕ right, closed by its ✕, a click outside,
 * Escape and a swipe down). What it lists is the shared projection (`mePanelView`, src/v2/personaPanel.js), painted
 * here: a tab per persona when there are several (the shared tabs part), the rows (the availability with "Change",
 * the others ending in "›") and the first Me action as the window's primary button ("Share my card"). The phone's
 * twin is PersonaPanelSheet.js. Pure render: the host says what each tap does.
 */
import { translatorOr } from '../../src/locales/translatorOr.js';
import { paintWindow, openRow, menuRow, paintTabs } from './uiParts.js';

/** A row's hook class, kept for the host's walks: `cc-persona-panel__<id>`. */
const rowHook = (id) => `cc-persona-panel__${id}`;

/**
 * Paint the Me panel into `container` (a fixed layer the host placed). Returns the window (`{ sheet, body, foot,
 * close, repaint }`); `repaint(view)` paints a newer view (the blocks arrived, a refold) into the same window.
 * @param {HTMLElement} container
 * @param {{ view: ReturnType<typeof import('../../src/v2/personaPanel.js').mePanelView>, t?: Function,
 *   onRow?: (id: string) => void, onTab?: (id: string) => void, onAction?: (id: string) => void, onClose?: Function }} p
 */
export function renderPersonaPanel(container, { view, t, onRow, onTab, onAction, onClose } = {}) {
  if (!container || !view) return null;
  const tr = translatorOr(t, 'personaPanel.js');
  const doc = container.ownerDocument ?? document;
  const w = paintWindow(container, { title: view.title, onClose, t: tr, className: 'cc-persona-panel' });
  const repaint = (v) => {
    const title = w.sheet.querySelector('.cc-window__title');
    if (title) title.textContent = v.title;
    w.body.innerHTML = '';
    if (v.tabs.length > 0) {
      w.body.appendChild(paintTabs({ tabs: v.tabs, active: v.activeTab, onTab: (id) => onTab?.(id), label: v.title,
        hooks: { row: 'cc-persona-panel__tabs', tab: 'cc-persona-panel__tab' } }, { doc }));
    }
    for (const r of v.rows) {
      // the availability row is changed in place: its words, then "Change" (the menu row with its own text button)
      const row = r.change
        ? menuRow({ label: r.label, sub: r.sub, className: rowHook(r.id), onPress: () => onRow?.(r.id),
          pin: { label: r.change, onPin: () => onRow?.(r.id) } }, { doc })
        : openRow({ label: r.label, sub: r.sub, onOpen: () => onRow?.(r.id) }, { doc });
      if (!r.change) row.classList.add(rowHook(r.id));
      row.dataset.row = r.id;
      w.body.appendChild(row);
    }
    w.foot.innerHTML = '';
    for (const a of v.more ?? []) w.foot.appendChild(button(doc, a, 'quiet', onAction));
    if (v.primary) w.foot.appendChild(button(doc, v.primary, 'primary', onAction));
    if (w.foot.childNodes.length && !w.foot.parentNode) w.sheet.appendChild(w.foot);
  };
  repaint(view);
  return { ...w, repaint };
}

// a Me action's button: its hook class `cc-profile__<id>` is the one the walks have always pressed ("Share my card")
function button(doc, a, kind, onAction) {
  const b = doc.createElement('button');
  b.type = 'button';
  b.className = `cc-btn cc-btn--${kind} cc-profile__${a.id}`;
  b.textContent = a.label;
  b.addEventListener('click', () => onAction?.(a.id));
  return b;
}
