/**
 * The Ask button with its field (web DOM renderer), over the shared `src/v2/offeringAskForm.js`. The state is the
 * host's, so a repaint of the screen around it keeps the words.
 */
import { askButtonKey } from '../../src/v2/offeringAskForm.js';

/**
 * @param {HTMLElement} box
 * @param {{tr: Function, state: object, away?: boolean, askClass?: string, onSend: (text: string) => Promise<{sent: boolean, key: string}>, onOpen?: Function|null}} o
 *   `onOpen` opens the conversation with them, offered once the question is sent
 */
export function renderOfferingAsk(box, { tr, state, away = false, askClass = '', onSend, onOpen = null }) {
  const button = (cls, key, fn, disabled = false) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `cc-btn ${cls}`;
    b.textContent = tr(key);
    b.disabled = disabled;
    b.addEventListener('click', fn);
    box.appendChild(b);
  };
  const paint = () => {
    box.innerHTML = '';
    if (!state.open) button(`cc-btn--primary cc-ask__ask ${askClass}`.trim(), askButtonKey({ away }), () => { state.open = true; state.said = null; paint(); box.querySelector('textarea')?.focus(); });
    else {
      const field = document.createElement('textarea');
      field.className = 'cc-ask__field';
      field.rows = 2;
      field.value = state.text;
      field.setAttribute('aria-label', tr('circle.offerings.ask.field'));
      field.placeholder = tr('circle.offerings.ask.field');
      field.addEventListener('input', () => { state.text = field.value; });
      box.appendChild(field);
      button('cc-btn--primary cc-ask__send', 'circle.contacts.send', send, state.busy);
    }
    if (state.said) {
      const said = document.createElement('p');
      said.className = 'cc-ask__said';
      said.setAttribute('role', 'status');
      said.textContent = tr(state.said.key);
      box.appendChild(said);
      if (state.said.sent && typeof onOpen === 'function') button('cc-btn--quiet cc-ask__open', 'circle.offerings.ask.open', () => onOpen());
    }
  };
  async function send() {
    const text = state.text.trim();
    if (!text || state.busy) return;
    state.busy = true; state.paint();
    state.said = await onSend(text);
    state.busy = false;
    if (state.said.sent) { state.open = false; state.text = ''; }
    state.paint();   // the button as it stands on the screen now: a repaint may have come between
  }
  state.paint = paint;
  paint();
  return box;
}
