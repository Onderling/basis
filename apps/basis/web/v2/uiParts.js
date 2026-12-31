/**
 * The shared parts on web: the header, the window, the section label, the row that opens something and the empty
 * line, and the short choice, painted from what src/v2/uiParts.js says each one is, with the `.cc-header`, `.cc-window`, `.cc-label`,
 * `.cc-row` and `.cc-empty` rules of circle.css. The phone's twins are the screens/v2 parts (ScreenHeader, PartWindow,
 * SectionLabel, OpenRow, EmptyLine). Paint only: a part never decides what a screen does.
 */
import { t as defaultT } from '../../src/localisation.js';
import { ROW_OPENS_MARK, CLOSE_MARK, FOLD_MARK, headerParts, tabHeadParts, backText, swipeCloses, isShortChoice, menuRowParts } from '../../src/v2/uiParts.js';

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
export function paintHeader(p = {}, { doc = document, hooks = {} } = {}) {
  const parts = headerParts(p);
  // `hooks`: extra class names a screen keeps on the head's pieces (its own tests and walks find them by those)
  const hook = (name) => (hooks?.[name] ? ` ${hooks[name]}` : '');
  const head = el(doc, 'header', `cc-header${hook('head')}`);
  if (parts.back) {
    const back = el(doc, 'button', `cc-header__back cc-btn cc-btn--ghost${hook('back')}`, backText(parts.back.label));
    back.type = 'button';
    back.addEventListener('click', () => parts.back.onBack());
    head.appendChild(back);
  }
  const row = el(doc, 'div', 'cc-header__row');
  row.appendChild(el(doc, 'h1', `cc-header__title${hook('title')}`, parts.title));
  if (parts.button) {
    const b = el(doc, 'button', `cc-header__button cc-btn cc-btn--${parts.button.variant}${hook('button')}`, parts.button.label);
    b.type = 'button';
    if (parts.button.a11yLabel !== parts.button.label) b.setAttribute('aria-label', parts.button.a11yLabel);
    b.addEventListener('click', () => parts.button.onPress());
    row.appendChild(b);
  }
  head.appendChild(row);
  return head;
}

/**
 * The tab head: every tab's top line (src/v2/uiParts.js `TAB_HEAD_LOOK`), the title and at most one quiet button on the
 * line of the fixed persona and settings buttons. `below` is what the tab hangs under the line inside the head (Today's
 * pages, a list's name filter). The phone's twin is `TabHead` (screens/v2/Parts.js).
 * @param {{ title: string, button?: { label: string, onPress: Function, a11yLabel?: string }|null, below?: Node[] }} p
 */
export function paintTabHead({ title = '', button = null, below = [] } = {}, { doc = document, hooks = {} } = {}) {
  const parts = tabHeadParts({ title, button });
  const hook = (name) => (hooks?.[name] ? ` ${hooks[name]}` : '');
  const head = el(doc, 'header', `cc-tab-head${hook('head')}`);
  const row = el(doc, 'div', 'cc-tab-head__row');
  row.appendChild(el(doc, 'h1', `cc-tab-head__title${hook('title')}`, parts.title));
  if (parts.button) {
    const b = el(doc, 'button', `cc-tab-head__button cc-btn cc-btn--quiet${hook('button')}`, parts.button.label);
    b.type = 'button';
    if (parts.button.a11yLabel !== parts.button.label) b.setAttribute('aria-label', parts.button.a11yLabel);
    b.addEventListener('click', () => parts.button.onPress());
    row.appendChild(b);
  }
  head.appendChild(row);
  for (const n of below ?? []) if (n) head.appendChild(n);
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
 * A menu row (`menuRowParts`, src/v2/uiParts.js): its words, an optional grey line, then "›" for a row that opens a
 * place, or its own text button (`pin`). Leave wears `.cc-row--danger`; a row that cannot be used yet is disabled and
 * grey (`.cc-row--off`) with its reason as the line. The row is a `div` holding the press target, so the pin's
 * button is not nested in another button. `className` and `dataset` stay on the press target for a screen's hooks.
 */
export function menuRow(r = {}, { doc = document } = {}) {
  const p = menuRowParts(r);
  const box = el(doc, 'div', `cc-menu__line cc-row--${p.tone}`);
  const row = el(doc, 'button', `cc-row cc-menu__row${r.className ? ` ${r.className}` : ''}`);
  row.type = 'button';
  for (const [k, v] of Object.entries(r.dataset ?? {})) if (v != null) row.dataset[k] = String(v);
  if (r.testId) row.dataset.testid = r.testId;
  const words = el(doc, 'span', 'cc-row__words');
  words.appendChild(el(doc, 'span', 'cc-row__label', p.label));
  if (p.sub) words.appendChild(el(doc, 'span', 'cc-row__sub', p.sub));
  row.appendChild(words);
  if (p.mark) {
    const mark = el(doc, 'span', 'cc-row__mark', p.mark);
    mark.setAttribute('aria-hidden', 'true');
    row.appendChild(mark);
  }
  if (!p.live) row.disabled = true;
  else if (typeof r.onPress === 'function') row.addEventListener('click', () => r.onPress());
  box.appendChild(row);
  if (p.pin) {
    const pin = el(doc, 'button', `cc-btn cc-btn--ghost cc-menu__pin${r.pinClassName ? ` ${r.pinClassName}` : ''}`, p.pin.label);
    pin.type = 'button';
    for (const [k, v] of Object.entries(r.dataset ?? {})) if (v != null) pin.dataset[k] = String(v);
    pin.addEventListener('click', () => p.pin.onPin());
    box.appendChild(pin);
  }
  return box;
}

/**
 * Open a menu: the window with rows in it. A row's tap closes the window, then runs the row (its `onPress`, or its
 * pin's `onPin`). Returns the window (`{ sheet, close, ... }`).
 * @param {{ title: string, rows: object[], className?: string, testId?: string, onClose?: Function, t?: Function }} opts
 */
export function openMenu({ title = '', rows = [], className = '', testId = null, onClose, t = defaultT } = {}, { doc = document } = {}) {
  const body = el(doc, 'div', 'cc-menu');
  body.setAttribute('role', 'menu');
  let win = null;
  const closeThen = (fn) => () => { win?.close(); fn(); };
  for (const r of rows) {
    if (!r) continue;
    body.appendChild(menuRow({
      ...r,
      onPress: typeof r.onPress === 'function' ? closeThen(r.onPress) : undefined,
      pin: r.pin && typeof r.pin.onPin === 'function' ? { ...r.pin, onPin: closeThen(r.pin.onPin) } : null,
    }, { doc }));
  }
  win = openWindow({ title, body, t, className, onClose }, { doc });
  if (testId) win.sheet.dataset.testid = testId;
  return win;
}

/**
 * The short choice (the fifth part): equal parts side by side in one outline, the chosen one filled (`aria-checked`),
 * for two to SHORT_CHOICE_MAX options. A tap on another one calls `onPick(value)`. Returns null for a choice that is not
 * short: that one is a list. `hooks.box` / `hooks.one`: extra class names the screen keeps; `dataKey`: the data name
 * each part carries its value under (default `value`).
 * @param {{ options: { value: any, label: string }[], value: any, label?: string, onPick?: Function, testId?: string, hooks?: { box?: string, one?: string }, dataKey?: string }} p
 */
export function shortChoice({ options, value, label = '', onPick, testId = null, hooks = {}, dataKey = 'value' } = {}, { doc = document } = {}) {
  if (!isShortChoice(options)) return null;
  const box = el(doc, 'div', `cc-pick${hooks?.box ? ` ${hooks.box}` : ''}`);
  box.setAttribute('role', 'radiogroup');
  if (label) box.setAttribute('aria-label', label);
  if (testId) box.dataset.testid = testId;
  for (const o of options) {
    const one = el(doc, 'button', `cc-pick__one${hooks?.one ? ` ${hooks.one}` : ''}`, o.label ?? '');
    one.type = 'button';
    one.setAttribute('role', 'radio');
    one.setAttribute('aria-checked', String(o.value === value));
    one.dataset[dataKey] = String(o.value);
    one.addEventListener('click', () => { if (o.value !== value && typeof onPick === 'function') onPick(o.value); });
    box.appendChild(one);
  }
  return box;
}

/** The line an empty place shows: grey, upright, no dash. */
/**
 * A fold (FOLD_LOOK): one line that opens a group of rows, closed unless `open`. `onToggle(open)` tells the host, so a
 * repaint keeps a fold the person opened open. The phone's twin is `Fold` (Parts.js).
 */
export function paintFold({ label = '', open = false, onToggle = null, children = [], testId = null } = {}, { doc = document } = {}) {
  const fold = el(doc, 'details', 'cc-fold');
  if (testId) fold.dataset.testid = testId;
  fold.open = !!open;
  const head = el(doc, 'summary', 'cc-fold__head');
  head.append(el(doc, 'span', 'cc-fold__mark', open ? FOLD_MARK.open : FOLD_MARK.closed), el(doc, 'span', 'cc-fold__label', label));
  fold.appendChild(head);
  const body = el(doc, 'div', 'cc-fold__body');
  for (const c of children) body.appendChild(c);
  fold.appendChild(body);
  fold.addEventListener('toggle', () => {
    head.firstChild.textContent = fold.open ? FOLD_MARK.open : FOLD_MARK.closed;
    if (typeof onToggle === 'function') onToggle(fold.open);
  });
  return fold;
}

/**
 * The window asking for a line of text (in place of the browser's `prompt`): its title, one field, the primary button
 * last; every way it closes without that button answers null. Resolves with the text as typed, trimmed ('' counts as
 * nothing: null). Paint only; what the text is for is the caller's.
 * @param {{ title?: string, placeholder?: string, sendLabel?: string, maxLength?: number, t?: Function, testId?: string|null }} [o]
 * @returns {Promise<string|null>}
 */
export function askTextWindow({ title = '', placeholder = '', sendLabel = '', maxLength = 0, t = defaultT, testId = null } = {}, { doc = document } = {}) {
  return new Promise((resolve) => {
    let answered = false;
    const field = el(doc, 'textarea', 'cc-ask-text__field');
    field.rows = 3;
    if (placeholder) field.placeholder = placeholder;
    if (maxLength > 0) field.maxLength = maxLength;
    field.setAttribute('aria-label', placeholder || title);
    const send = el(doc, 'button', 'cc-btn cc-btn--primary cc-ask-text__send', sendLabel);
    send.type = 'button';
    const w = openWindow({ title, body: field, actions: [send], t,
      onClose: () => { if (!answered) resolve(null); } }, { doc });
    if (testId) w.sheet.dataset.testid = testId;
    send.addEventListener('click', () => {
      const text = field.value.trim();
      if (!text) return;   // nothing typed: the window stays, nothing is sent
      answered = true;
      resolve(text);
      w.close();
    });
    field.focus?.();
  });
}

export function emptyLine(text, { doc = document } = {}) {
  return el(doc, 'p', 'cc-empty', text);
}

/**
 * A circle's tabs, the row under its title (CIRCLE_TABS_LOOK): ordinary letters, one line each, never shrunk; when
 * they do not fit (five at a large text size) the row scrolls sideways. A tap on the open tab calls `onTab` too (it
 * re-reads that tab). `hooks.row` / `hooks.tab`: extra class names the screen keeps on the row and its tabs. A tab's
 * `kinds` (the Items tab's) is written on it as `data-kinds`, so what the tab holds can be read without opening it.
 * @param {{ tabs: Array<{id: string, label: string, kinds?: string[]}>, active?: string|null, onTab?: Function, label?: string, hooks?: { row?: string, tab?: string } }} p
 */
export function paintTabs({ tabs = [], active = null, onTab, label = '', hooks = {} } = {}, { doc = document } = {}) {
  const row = el(doc, 'nav', `cc-tabs${hooks?.row ? ` ${hooks.row}` : ''}`);
  if (label) row.setAttribute('aria-label', label);
  for (const tab of tabs) {
    const b = el(doc, 'button', `cc-tabs__tab${hooks?.tab ? ` ${hooks.tab}` : ''}`, tab.label ?? '');
    b.type = 'button';
    b.dataset.tab = tab.id;
    if (Array.isArray(tab.kinds)) b.dataset.kinds = tab.kinds.join(' ');
    if (tab.id === active) { b.classList.add('is-active'); b.setAttribute('aria-current', 'page'); }
    b.addEventListener('click', () => { if (typeof onTab === 'function') onTab(tab.id); });
    row.appendChild(b);
  }
  return row;
}
