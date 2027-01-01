/**
 * THE FIRST OPEN, painted on web: the welcome's title, what Basis is, one line, the three doors and the restore line from the shared model
 * (`src/v2/firstOpen.js`). Paint only: the host marks the first open answered and runs what the door asks for.
 * Phone twin: FirstRunWelcomeScreen.js (its doors, on the welcome before the first boot).
 */
import { FIRST_OPEN_DOORS, FIRST_OPEN_WORDS } from '../../src/v2/firstOpen.js';

/**
 * @param {HTMLElement} container
 * @param {{ t: (key: string) => string, onDoor: (id: string) => void, doc?: Document }} p
 * @returns {HTMLElement}
 */
export function renderFirstOpen(container, { t, onDoor, doc = globalThis.document } = {}) {
  if (!container) return container;
  container.innerHTML = '';
  const page = doc.createElement('section');
  page.className = 'circle-first-open';
  const h = doc.createElement('h1');
  h.className = 'circle-first-open__title';
  h.textContent = t(FIRST_OPEN_WORDS.titleKey);
  const about = doc.createElement('p');
  about.className = 'circle-first-open__about';
  about.textContent = t(FIRST_OPEN_WORDS.aboutKey);
  const lead = doc.createElement('p');
  lead.className = 'circle-first-open__lead';
  lead.textContent = t(FIRST_OPEN_WORDS.leadKey);
  page.append(h, about, lead);
  for (const door of FIRST_OPEN_DOORS) {
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = `cc-btn ${door.primary ? 'cc-btn--primary' : 'cc-btn--quiet'} circle-first-open__door`;
    b.dataset.door = door.id;
    b.textContent = t(door.labelKey);
    b.addEventListener('click', () => onDoor?.(door.id));
    page.appendChild(b);
  }
  // web has no restore at the start: the line says where the recovery phrase goes once the app is open
  const hint = doc.createElement('p');
  hint.className = 'circle-first-open__restore';
  hint.textContent = t(FIRST_OPEN_WORDS.restoreHintKey);
  page.appendChild(hint);
  container.appendChild(page);
  return container;
}
