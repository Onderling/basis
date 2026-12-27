/**
 * basis v2 — which personas the app shows (web DOM renderer), in the shared window (`paintWindow`: its title is the
 * words of the Me panel's row that opens it, ✕ closes). Painted from the shared model (`switcherModel`): one row per
 * self (a tick; the last one on cannot be turned off) with its own "Edit", and "All" as the window's button. Every act
 * is the op the model compiles (`screen-set-personas`); the host runs it. The phone's twin is PersonaSwitcherModal.js.
 */
import { translatorOr } from '../../src/locales/translatorOr.js';
import { paintWindow, menuRow } from './uiParts.js';

/**
 * Paint into `container` (a fixed layer the host placed). Returns the window (`{ sheet, body, foot, close }`).
 * @param {HTMLElement} container
 * @param {{ model: ReturnType<typeof import('../../src/v2/personaSet.js').switcherModel>, t?: Function, onAct?: Function,
 *   onEdit?: (id: string) => void, onClose?: Function }} p
 */
export function renderPersonaSwitcher(container, { model, t, onAct, onEdit, onClose } = {}) {
  if (!container || !model) return null;
  const tr = translatorOr(t, 'personaSwitcher.js');
  const doc = container.ownerDocument ?? document;
  const all = doc.createElement('button');
  all.type = 'button';
  all.className = 'cc-btn cc-btn--quiet cc-persona-switcher__all';
  all.disabled = model.allOn;
  all.textContent = tr('circle.switcher.all');
  all.addEventListener('click', () => onAct?.(model.all()));
  const w = paintWindow(container, { title: tr('circle.switcher.title'), actions: [all], onClose, t: tr, className: 'cc-persona-switcher' });
  w.closeButton.classList.add('cc-persona-switcher__close');
  for (const row of model.rows) {
    const line = menuRow({
      label: `${row.on ? '☑' : '☐'} ${row.id === 'default' ? tr('circle.switcher.you') : (row.name || row.id)}`,
      className: 'cc-persona-switcher__tick',
      onPress: row.canToggle ? () => { const op = model.toggle(row.id); if (op) onAct?.(op); } : undefined,
      pin: { label: tr('circle.switcher.edit'), onPin: () => onEdit?.(row.id) },
      pinClassName: 'cc-persona-switcher__edit',
    }, { doc });
    line.classList.add('cc-persona-switcher__row');
    line.dataset.self = row.id;
    const tick = line.querySelector('.cc-persona-switcher__tick');
    tick.setAttribute('aria-pressed', String(row.on));
    // the last one on cannot be turned off; its "Edit" still opens it
    tick.disabled = !row.canToggle;
    w.body.appendChild(line);
  }
  return w;
}
