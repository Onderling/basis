/**
 * confirmDispatch — the MOBILE binding of the shared confirm gate
 * (web twin: circleApp's `openCircleConfirmDialog` + confirmDialog.js).
 *
 * Invariant #1: NO confirm/dispatch logic lives here — accept-exactly-
 * once / cancel-never-executes semantics come from shared
 * `apps/basis/src/v2/confirmGate.js` (consumed by both shells).
 * This module only binds the one mobile-specific choice: the presenter
 * is the shared window (PartWindow, painted by ConfirmWindowHost in
 * App.js, the twin of web's confirm in its window): a screen hands the
 * gate `windowConfirmPresenter`, the host shows the question, and every
 * way the window closes (✕, a touch outside, the back key, a swipe down)
 * is a cancel.
 *
 * Portable (zero RN imports) so the gate wiring is unit-testable in
 * vitest (which excludes src/screens entirely).
 */
import { runConfirmGate, confirmRequestFromRoute, readyFromConfirm }
  from '../../../basis/src/v2/confirmGate.js';

// Shared gate seam, re-exported so the RN shell imports ONE module for
// the whole confirm path (no second import site to drift).
export { runConfirmGate, confirmRequestFromRoute, readyFromConfirm };

/**
 * The question the window shows, one at a time: `present(request)` resolves `true` ONLY on the accept; every close
 * resolves `false`; each settles once. A second question while one is open cancels the first (never accepts it).
 * The host (ConfirmWindowHost) subscribes and paints `current()`.
 */
export function createConfirmWindowStore() {
  let current = null;
  const listeners = new Set();
  const emit = () => { for (const l of listeners) l(current); };
  const present = (request) => new Promise((resolve) => {
    if (current) current.settle(false);
    let settled = false;
    const entry = {
      request: request ?? {},
      settle: (accepted) => {
        if (settled) return;
        settled = true;
        if (current === entry) { current = null; emit(); }
        resolve(!!accepted);
      },
    };
    current = entry;
    emit();
  });
  const subscribe = (fn) => { listeners.add(fn); fn(current); return () => { listeners.delete(fn); }; };
  return { present, subscribe, current: () => current };
}

/** The app's one confirm window: screens pass `windowConfirmPresenter` to runConfirmGate; App.js mounts its host. */
export const confirmWindow = createConfirmWindowStore();
export const windowConfirmPresenter = confirmWindow.present;
