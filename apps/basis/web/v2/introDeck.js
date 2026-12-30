/**
 * THE INTRODUCTION, painted on web: one card per screen from the shared model (`src/v2/introDeck.js`), "Next" (the
 * last card: "Get started") and "Skip". Paint only: which card, its words and its buttons come from the model; the
 * host decides what closing means (Today again). Phone twin: IntroDeckModal.js.
 */
import { introStep, introNext } from '../../src/v2/introDeck.js';

/**
 * The look card's choice, painted from `lookChoiceModel` (src/v2/looks.js): the three looks, the evening switch, light
 * or dark. Each pick goes to the host at once (it sets the param and repaints the page), then the card repaints.
 */
function paintLookChoice(doc, t, look, repaint) {
  const m = look.model();
  const wrap = doc.createElement('div');
  wrap.className = 'circle-intro__choice';
  const group = (labelKey, items, onPick, cls) => {
    const g = doc.createElement('div');
    g.className = `circle-intro__group ${cls}`;
    g.setAttribute('role', 'group');
    if (labelKey) g.setAttribute('aria-label', t(labelKey));
    for (const it of items) {
      const b = doc.createElement('button');
      b.type = 'button';
      b.className = `cc-btn${it.lit ? ' is-active' : ''}`;
      b.dataset.choice = it.id;
      b.setAttribute('aria-pressed', it.lit ? 'true' : 'false');
      b.textContent = t(it.labelKey);
      b.addEventListener('click', async () => { await onPick(it.id); repaint(); });
      g.appendChild(b);
    }
    return g;
  };
  wrap.appendChild(group('circle.looks.group', m.looks, (id) => look.onLook?.(id), 'circle-intro__looks'));
  const ev = doc.createElement('label');
  ev.className = 'circle-intro__evening';
  const box = doc.createElement('input');
  box.type = 'checkbox';   // sets: param:display.lookEvening — warmer in the evening, follows the person
  box.checked = m.evening.on;
  box.addEventListener('change', async () => { await look.onEvening?.(box.checked); repaint(); });
  const words = doc.createElement('span');
  const strong = doc.createElement('b');
  strong.textContent = t(m.evening.labelKey);
  const sub = doc.createElement('span');
  sub.className = 'circle-intro__sub';
  sub.textContent = t(m.evening.subKey);
  words.append(strong, doc.createElement('br'), sub);
  ev.append(words, box);
  wrap.appendChild(ev);
  const modeHead = doc.createElement('p');
  modeHead.className = 'circle-intro__mode-head';
  modeHead.textContent = t(m.modeKey);
  wrap.append(modeHead, group(m.modeKey, m.modes, (id) => look.onMode?.(id), 'circle-intro__modes'));
  return wrap;
}

/**
 * @param {{ container: HTMLElement, t: (key: string, vars?: object) => string, onClose?: () => void, doc?: Document,
 *   look?: { model: () => object, onLook?: (id: string) => any, onEvening?: (on: boolean) => any, onMode?: (id: string) => any } }} p
 * @returns {HTMLElement}
 */
export function renderIntroDeck({ container, t, onClose, look = null, doc = globalThis.document } = {}) {
  if (!container) return container;
  let index = 0;
  const done = () => onClose?.();
  const paint = () => {
    const step = introStep(index);
    container.innerHTML = '';
    container.classList.add('circle-intro');
    container.dataset.card = step.id;
    const pos = doc.createElement('p');
    pos.className = 'circle-intro__position';
    pos.textContent = t('circle.introDeck.position', { at: step.position.at, of: step.position.of });
    const h = doc.createElement('h2');
    h.className = 'circle-intro__title';
    h.textContent = t(step.titleKey);
    const body = doc.createElement('p');
    body.className = 'circle-intro__body';
    body.textContent = t(step.bodyKey);
    const next = doc.createElement('button');
    next.type = 'button';
    next.className = 'cc-btn cc-btn--primary circle-intro__next';
    next.textContent = t(step.nextKey);
    next.addEventListener('click', () => {
      const n = introNext(index);
      if (n === null) { done(); return; }
      index = n;
      paint();
    });
    container.append(pos, h, body);
    if (step.choice === 'look' && look) container.appendChild(paintLookChoice(doc, t, look, paint));
    container.appendChild(next);
    // "Skip" under each card but the last (there "Get started" already leaves)
    if (!step.isLast) {
      const skip = doc.createElement('button');
      skip.type = 'button';
      skip.className = 'cc-btn cc-btn--quiet circle-intro__skip';
      skip.textContent = t(step.skipKey);
      skip.addEventListener('click', done);
      container.appendChild(skip);
    }
    next.focus?.();
  };
  paint();
  return container;
}
