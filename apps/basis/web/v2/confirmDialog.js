/**
 * basis v2 — confirm-gate dialog (web presenter).
 *
 * Renders the shared `ConfirmRequest` model (src/v2/confirmGate.js —
 * the manifest's `surfaces.ui.confirm` message + localised chrome) in
 * the shared window (web/v2/uiParts.js paintWindow): the question as its
 * title, the message, the accept button last. Its ✕ is the cancel, and
 * so are a click outside, Escape and a swipe down: there is no separate
 * Cancel button (one window, the all-tabs pass's rule).
 *
 * Severity 'danger' colours the accept button with the theme's
 * `--danger` tokens (red confirm — the Tier C affordance the
 * agents manifest declares on revokeAgent / purgeAgent /
 * restoreDataVersion).
 *
 * Pure DOM + single-shot `onResolve(accepted)` — the host wraps it in a
 * Promise (see circleApp's `openCircleConfirmDialog`) and removes the
 * container after settle.  NO dispatch logic lives here (invariant #1):
 * accept/cancel semantics belong to the shared `runConfirmGate`.
 */

import { paintWindow } from './uiParts.js';

/**
 * @param {HTMLElement} container
 * @param {object} args
 * @param {import('../../src/v2/confirmGate.js').ConfirmRequest} args.request
 * @param {(accepted: boolean) => void} args.onResolve  called exactly once
 */
export function renderConfirmDialog(container, { request = {}, onResolve } = {}) {
  const resolved = typeof onResolve === 'function' ? onResolve : () => {};
  const severity = request.severity === 'danger' ? 'danger' : 'warn';
  const doc = container.ownerDocument ?? document;

  let settled = false;
  function settle(accepted) {
    if (settled) return;
    settled = true;
    try { resolved(!!accepted); } catch { /* host decides what to do with errors */ }
  }

  const msgEl = doc.createElement('p');
  msgEl.className = 'cc-confirm__message';
  msgEl.textContent = request.message ?? '';

  const acceptBtn = doc.createElement('button');
  acceptBtn.type = 'button';
  // Destructive accept wears the theme's rust (.cc-btn--danger — theme.css --danger).
  acceptBtn.className = `cc-confirm__accept cc-confirm__accept--${severity} cc-btn `
    + (severity === 'danger' ? 'cc-btn--danger' : 'cc-btn--primary');
  acceptBtn.dataset.severity = severity;
  acceptBtn.textContent = request.acceptLabel ?? '';

  // every way the window closes is a cancel (never an accept)
  const w = paintWindow(container, {
    title: request.title ?? '', body: msgEl, actions: [acceptBtn],
    closeLabel: request.cancelLabel ?? '', onClose: () => settle(false),
  });
  acceptBtn.addEventListener('click', () => { settle(true); w.close(); });
  container.classList.add('cc-confirm');
  container.dataset.severity = severity;
  w.sheet.classList.add('cc-confirm__sheet');
  w.sheet.querySelector('.cc-window__title')?.classList.add('cc-confirm__title');
  w.closeButton.classList.add('cc-confirm__cancel');
  // Focus the SAFE choice so Enter doesn't accidentally accept a destructive op.
  try { w.closeButton.focus(); } catch { /* non-interactive env */ }
  return container;
}
