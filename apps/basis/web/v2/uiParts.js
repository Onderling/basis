/**
 * The shared parts on web: the header, the window, the section label, the row that opens something and the empty
 * line, and the short choice, painted from what src/v2/uiParts.js says each one is, with the `.cc-header`, `.cc-window`, `.cc-label`,
 * `.cc-row` and `.cc-empty` rules of circle.css. The phone's twins are the screens/v2 parts (ScreenHeader, PartWindow,
 * SectionLabel, OpenRow, EmptyLine). Paint only: a part never decides what a screen does.
 */
import { t as defaultT } from '../../src/localisation.js';
import { ROW_OPENS_MARK, BACK_MARK, CLOSE_MARK, headerParts, swipeCloses, isShortChoice } from '../../src/v2/uiParts.js';

const el = (doc, tag, cls, text) => {
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};

/**
 * The header: an optional back link named for the place it returns to, the title on one line, at most one button.
 * @param {{ back?: { label: string, onBack: Function }, title: string, button?: { label: string, onPress: Function, variant?: string } }} p
 */
export function paintHeader(p = {}, { doc = document } = {}) {
  const parts = headerParts(p);
  const head = el(doc, 'header', 'cc-header');
  if (parts.back) {
    const back = el(doc, 'button', 'cc-header__back cc-btn cc-btn--ghost', `${BACK_MARK} ${parts.back.label}`);
    back.type = 'button';
    back.addEventListener('click', () => parts.back.onBack());
    head.appendChild(back);
  }
  const row = el(doc, 'div', 'cc-header__row');
  row.appendChild(el(doc, 'h1', 'cc-header__title', parts.title));
  if (parts.button) {
    const b = el(doc, 'button', `cc-header__button cc-btn cc-btn--${parts.button.variant}`, parts.button.label);
    b.type = 'button';
    b.addEventListener('click', () => parts.button.onPress());
    row.appendChild(b);
  }
  head.appendChild(row);
  return head;
}

/**
 * Paint the window into `container` (a fixed layer the caller places in the page): the title left, ✕ right, the body,
 * then the foot with the primary button last. It closes by its ✕, a click outside the sheet, Escape and a swipe down;
 * each calls `onClose` once. Returns `{ sheet, body, foot, close }`: `close()` takes the key handler away again.
 * @param {HTMLElement} container
 * @param {{ title?: string, body?: Node|null, actions?: Node[], onClose?: Function, closeLabel?: string, t?: Function, className?: string }} opts
 */
export function paintWindow(container, { title = '', body = null, actions = [], onClose, closeLabel, t = defaultT, className = '' } = {}) {
  const doc = container.ownerDocument ?? document;
  let closed = false;
  const onKey = (e) => { if (e?.key === 'Escape') { e.preventDefault(); close(); } };
  function close() {
    if (closed) return;
    closed = true;
    doc.removeEventListener('keydown', onKey);
    if (typeof onClose === 'function') onClose();
  }
  container.innerHTML = '';
  container.classList.add('cc-window');
  container.addEventListener('click', (e) => { if (e.target === container) close(); });
  doc.addEventListener('keydown', onKey);

  const sheet = el(doc, 'div', `cc-window__sheet${className ? ` ${className}` : ''}`);
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.addEventListener('click', (e) => e.stopPropagation());

  const head = el(doc, 'div', 'cc-window__head');
  const h = el(doc, 'h2', 'cc-window__title', title);
  head.appendChild(h);
  const x = el(doc, 'button', 'cc-window__close', CLOSE_MARK);
  x.type = 'button';
  x.setAttribute('aria-label', closeLabel ?? t('circle.window.close'));
  x.addEventListener('click', () => close());
  head.appendChild(x);
  sheet.appendChild(head);

  // a swipe down on the sheet closes it (a touch screen's idiom; the mouse has the ✕ and the outside)
  let start = null;
  sheet.addEventListener('touchstart', (e) => { const p = e.touches?.[0]; start = p ? { y: p.clientY, at: Date.now() } : null; }, { passive: true });
  sheet.addEventListener('touchend', (e) => {
    const p = e.changedTouches?.[0];
    if (!start || !p) return;
    const dy = p.clientY - start.y;
    const ms = Math.max(1, Date.now() - start.at);
    start = null;
    if (swipeCloses({ dy, vy: dy / ms })) close();
  });

  const bodyEl = el(doc, 'div', 'cc-window__body');
  if (body) bodyEl.appendChild(body);
  sheet.appendChild(bodyEl);
  const foot = el(doc, 'div', 'cc-window__foot');
  for (const a of actions) if (a) foot.appendChild(a);
  if (foot.childNodes.length) sheet.appendChild(foot);
  container.appendChild(sheet);
  return { sheet, body: bodyEl, foot, close, closeButton: x };
}

/** Open a window on its own layer at the end of the page; the layer goes when it closes. Same options as paintWindow. */
export function openWindow(opts = {}, { doc = document } = {}) {
  const layer = el(doc, 'div', null);
  doc.body.appendChild(layer);
  const w = paintWindow(layer, { ...opts, onClose: () => { layer.remove(); if (typeof opts.onClose === 'function') opts.onClose(); } });
  return { ...w, layer };
}

/** A section label: small grey capitals. */
export function sectionLabel(text, { doc = document } = {}) {
  return el(doc, 'div', 'cc-label', text);
}

/** A row a tap opens: its words, an optional grey second line, and "›" at the end. */
export function openRow({ label, sub = null, onOpen, testId = null } = {}, { doc = document } = {}) {
  const row = el(doc, 'button', 'cc-row');
  row.type = 'button';
  if (testId) row.dataset.testid = testId;
  const words = el(doc, 'span', 'cc-row__words');
  words.appendChild(el(doc, 'span', 'cc-row__label', label ?? ''));
  if (sub) words.appendChild(el(doc, 'span', 'cc-row__sub', sub));
  row.appendChild(words);
  const mark = el(doc, 'span', 'cc-row__mark', ROW_OPENS_MARK);
  mark.setAttribute('aria-hidden', 'true');
  row.appendChild(mark);
  if (typeof onOpen === 'function') row.addEventListener('click', () => onOpen());
  return row;
}

/**
 * The short choice (the fifth part): a row of small round shapes, the chosen one filled (`aria-checked`), for two to
 * SHORT_CHOICE_MAX options. A tap on another one calls `onPick(value)`. Returns null for a choice that is not short:
 * that one is a row opening its list.
 * @param {{ options: { value: any, label: string }[], value: any, label?: string, onPick?: Function, testId?: string }} p
 */
export function shortChoice({ options, value, label = '', onPick, testId = null } = {}, { doc = document } = {}) {
  if (!isShortChoice(options)) return null;
  const box = el(doc, 'div', 'cc-pick');
  box.setAttribute('role', 'radiogroup');
  if (label) box.setAttribute('aria-label', label);
  if (testId) box.dataset.testid = testId;
  for (const o of options) {
    const one = el(doc, 'button', 'cc-pick__one', o.label ?? '');
    one.type = 'button';
    one.setAttribute('role', 'radio');
    one.setAttribute('aria-checked', String(o.value === value));
    one.dataset.value = String(o.value);
    one.addEventListener('click', () => { if (o.value !== value && typeof onPick === 'function') onPick(o.value); });
    box.appendChild(one);
  }
  return box;
}

/** The line an empty place shows: grey, upright, no dash. */
export function emptyLine(text, { doc = document } = {}) {
  return el(doc, 'p', 'cc-empty', text);
}
