/**
 * shareMyContact — the Mij panel that hands out THIS person's contact (2026-09-19).
 *
 * Three forms of the one card, so the person picks what fits the moment: a QR for a phone camera in the room, the
 * raw `onderling-contact://` code for a paste box, and a LINK for anything with a browser at the other end —
 * `https://onderling.org/basis/#contact=…` opens the app with the contact added (the fragment never reaches a
 * server). This is paint only: the host resolves the card (`getContactShareQr`) and the link (`contactCardLink`);
 * a missing card is said, not guessed. Mobile paints the same three forms on its Mij screen (owed; the shared
 * helpers are in `src/v2/contactCardLink.js`).
 *
 * @param {HTMLElement} container
 * @param {object} a
 * @param {string|null} a.payload   the `onderling-contact://…` card, or null when none could be made
 * @param {string|null} a.link      the clickable form, or null when the app has no http(s) url (a file:// dev shell)
 * @param {string|null} [a.qr]      what the QR encodes — the link when there is one, else the code (the loader decides)
 * @param {string|null} [a.linkState] the link's state in words ("Not used yet" / "Used on 14 Nov"), from the shared
 *   `sharedLinkWords`; null says nothing
 * @param {(() => void)|null} [a.onWithdraw] "Withdraw this link"; absent when the link carries no token
 * @param {string[]} [a.available]  the routes the card can name (`cardRoutes.js`); ticks are shown when there are two or more
 * @param {string[]|null} [a.ticked] the routes the shown card names
 * @param {((route: string) => void)|null} [a.onFlipRoute] a tick flipped: the host shows the card again
 * @param {Function} a.t
 * @param {() => void} a.onBack
 */
import { translatorOr } from '../../src/locales/translatorOr.js';
import { CONTACT_QR } from '../../src/v2/contactCardLink.js';

export function renderShareMyContact(container, { payload = null, link = null, qr = null, linkState = null, onWithdraw = null, available = [], ticked = null, onFlipRoute = null, t, onBack, backLabel = null } = {}) {
  if (!container) return container;
  const tr = translatorOr(t, 'shareMyContact.js');
  container.innerHTML = '';
  container.className = 'cc-share';

  const back = document.createElement('button');
  back.type = 'button';
  back.className = 'cc-share__back cc-btn cc-btn--quiet';
  back.textContent = backLabel ?? tr('circle.back_to', { place: tr('circle.tab.vandaag') });   // the tab it was opened on
  back.addEventListener('click', () => { if (typeof onBack === 'function') onBack(); });
  container.appendChild(back);

  const title = document.createElement('h2');
  title.className = 'cc-share__title';
  title.textContent = tr('circle.shareContact.title');
  container.appendChild(title);

  if (!payload) {
    const err = document.createElement('p');
    err.className = 'cc-share__error';
    err.textContent = tr('circle.shareContact.error');
    container.appendChild(err);
    return container;
  }

  const hint = document.createElement('p');
  hint.className = 'cc-share__hint';
  hint.textContent = tr('circle.shareContact.hint');
  container.appendChild(hint);

  // The QR: the LINK when there is one — a phone's camera opens it in the browser, where the app adds the contact;
  // the in-app scanner reads it too. Else the raw code (only the in-app scanner reads that). Drawn lazily by the
  // qrcode lib with the shared contact-QR settings (level L, the standard quiet zone), at the screen's pixel
  // density so a module is a crisp block rather than a blurred one; a tap enlarges it for a camera across the table.
  // The copyable rows below are the fallback when the lib cannot load.
  const qrValue = qr ?? payload;
  const canvas = document.createElement('canvas');
  canvas.className = 'cc-share__qr';
  canvas.dataset.encodes = qrValue === link ? 'link' : 'code';
  canvas.style.cssText = 'display:block;margin:8px 0;background:#fff;cursor:zoom-in'; // hex-ok: QR scanner contrast
  container.appendChild(canvas);
  const draw = (cssPx) => {
    const dpr = Math.max(1, Number(globalThis.devicePixelRatio) || 1);
    canvas.style.width = `${cssPx}px`;
    canvas.style.height = `${cssPx}px`;
    import('qrcode').then((mod) => {
      (mod.default ?? mod).toCanvas(canvas, qrValue, {
        width: Math.round(cssPx * dpr), margin: CONTACT_QR.quietZoneModules, errorCorrectionLevel: CONTACT_QR.errorCorrectionLevel,
      }, () => {
        // the lib sizes the canvas in device pixels; keep it at the CSS size asked for
        canvas.style.width = `${cssPx}px`;
        canvas.style.height = `${cssPx}px`;
      });
    }).catch(() => { canvas.remove(); });
  };
  const enlarged = () => Math.max(CONTACT_QR.size, Math.min((globalThis.innerWidth || 0) - 32, (globalThis.innerHeight || 0) - 32, 560));
  canvas.addEventListener('click', () => {
    const large = canvas.classList.toggle('cc-share__qr--large');
    canvas.style.cursor = large ? 'zoom-out' : 'zoom-in';
    draw(large ? enlarged() : CONTACT_QR.size);
  });
  draw(CONTACT_QR.size);

  const copyRow = (cls, value, label) => {
    const row = document.createElement('div');
    row.className = `cc-share__row ${cls}`;
    const lab = document.createElement('span');
    lab.className = 'cc-share__label';
    lab.textContent = label;
    const input = document.createElement('input');
    input.type = 'text';
    input.readOnly = true;
    input.value = value;
    input.className = 'cc-share__value';
    input.addEventListener('focus', () => input.select());
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'cc-share__copy cc-btn cc-btn--quiet';
    copy.textContent = tr('circle.pairedDevices.copy');
    copy.addEventListener('click', () => {
      try { navigator.clipboard?.writeText(value); } catch { /* the input stays selectable */ }
      copy.textContent = tr('circle.pairedDevices.copied');
      setTimeout(() => { copy.textContent = tr('circle.pairedDevices.copy'); }, 1500);
    });
    row.append(lab, input, copy);
    return row;
  };
  container.appendChild(copyRow('cc-share__code', payload, tr('circle.shareContact.code_label')));
  if (link) container.appendChild(copyRow('cc-share__link', link, tr('circle.shareContact.link_label')));
  // the link's state and its withdraw (a shared link lets its first opener write directly; L806)
  if (link && linkState) {
    const st = document.createElement('p');
    st.className = 'cc-share__state';
    st.textContent = linkState;
    container.appendChild(st);
  }
  // THE ROUTE TICKS (cardRoutes.js): only when the card can name more than one route; the last one cannot go off
  if (Array.isArray(available) && available.length > 1 && typeof onFlipRoute === 'function') {
    const box = document.createElement('fieldset');
    box.className = 'cc-share__routes';
    const legend = document.createElement('legend');
    legend.textContent = tr('circle.shareContact.routes_label');
    box.appendChild(legend);
    for (const route of available) {
      const label = document.createElement('label');
      label.className = 'cc-share__route';
      const box1 = document.createElement('input');
      box1.type = 'checkbox';   // sets: view — the card shown names only the ticked routes; nothing is saved
      box1.dataset.route = route;
      box1.checked = (ticked ?? available).includes(route);
      box1.disabled = box1.checked && (ticked ?? available).length === 1;
      box1.addEventListener('change', () => onFlipRoute(route));
      label.append(box1, document.createTextNode(` ${tr(`circle.shareContact.route_${route}`)}`));
      box.appendChild(label);
    }
    const hint1 = document.createElement('p');
    hint1.className = 'cc-share__hint';
    hint1.textContent = tr('circle.shareContact.routes_hint');
    box.appendChild(hint1);
    container.appendChild(box);
  }
  if (link && typeof onWithdraw === 'function') {
    const w = document.createElement('button');
    w.type = 'button';
    w.className = 'cc-share__withdraw cc-btn cc-btn--quiet';
    w.textContent = tr('circle.shareContact.link_withdraw');
    w.addEventListener('click', () => { w.disabled = true; onWithdraw(); });
    container.appendChild(w);
  }
  return container;
}
