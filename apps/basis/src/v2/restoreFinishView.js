/**
 * THE RESTORE-FINISH FLOW'S LAST SCREEN — which sentence ends which branch, decided once for both shells (it was
 * written twice: web's painter and mobile's `RestoreFinishModal`). The flow itself is declared on the household
 * manifest (`restore-finish`) and run by the shared flow runner; a shell paints this and nothing it decides itself.
 *
 * @param {object} inst   the flow instance at its end
 * @param {{ t?: Function }} [o]  the shell's translator, for a circle with no name in `messageParams`
 * @returns {{ messageKey: string|null, messageParams: object|null, retry: boolean, retiredCount: number, closeAtOnce: boolean }}
 *   `closeAtOnce` — the branch ends with no last screen ("Not now"): the shell closes the flow, `messageKey` is null;
 *   `retry` — a retire ran and did not succeed: offer to try again; `retiredCount` — the devices a LOST-phone retire
 *   took out (said under the message; 0 otherwise).
 */
import { HISTORY_LOADING } from './restoreHold.js';
export function restoreFinishOutcome(inst, { t = null } = {}) {
  const produces = inst?.produces ?? {};
  const retireOutcome = inst?.steps?.retire?.outcome;
  const sourceOutcome = inst?.steps?.source?.outcome;
  let messageKey;
  let messageParams = null;
  // "Not now": the flow closes at once, no last screen (the file can be loaded any time from My data's own action)
  if (sourceOutcome === 'later') return { messageKey: null, messageParams: null, retry: false, retiredCount: 0, closeAtOnce: true };
  // the web's sign-in navigates away: nothing to say here, the start after it takes the restore on
  if (sourceOutcome === 'pod-opening') return { messageKey: null, messageParams: null, retry: false, retiredCount: 0, closeAtOnce: true };
  if (sourceOutcome === 'not-your-file') messageKey = 'circle.restore_finish.err_not_yours';
  else if (sourceOutcome === 'unreadable-file') messageKey = 'circle.restore_finish.err_unreadable';
  else if (sourceOutcome === 'pod-empty') messageKey = 'circle.restore_finish.err_pod_empty';
  else if (sourceOutcome === 'pod-failed') messageKey = 'circle.restore_finish.err_pod_failed';
  else if (produces.intent === 'adding') messageKey = 'circle.restore_finish.done_adding';
  else if (retireOutcome === 'ok') messageKey = produces.intent === 'lost' ? 'circle.restore_finish.done_loud' : 'circle.restore_finish.done_quiet';
  else if (retireOutcome === 'wrong-phrase' || retireOutcome === 'invalid-phrase') messageKey = 'circle.enroll.invalid_phrase';
  // THE RESTORE'S HOLD (restoreHold.js): the retire signs nothing in a circle whose history has not answered yet; its own
  // line names those circles (by name, never an id) and says the old device still counts there. It promises no answer:
  // in a circle the person is alone in without a pod, nobody can give one.
  else if (retireOutcome === HISTORY_LOADING) {
    messageKey = 'circle.restore_finish.err_history_loading';
    const held = Array.isArray(inst?.steps?.retire?.out?.heldCircles) ? inst.steps.retire.out.heldCircles : [];
    const unnamed = typeof t === 'function' ? t('circle.launcher.unnamed') : '';
    messageParams = { circles: held.map((c) => (typeof c?.name === 'string' && c.name.trim() ? c.name.trim() : unnamed)).filter(Boolean).join(', ') };
  }
  else messageKey = 'circle.restore_finish.err_failed';
  const retired = inst?.steps?.retire?.out?.retiredDevices;
  const retiredCount = retireOutcome === 'ok' && produces.intent === 'lost' && Array.isArray(retired) ? retired.length : 0;
  return { messageKey, messageParams, retry: !!retireOutcome && retireOutcome !== 'ok', retiredCount, closeAtOnce: false };
}

/**
 * Where the circles came from, for the line under "your circles are here" — one rule for both shells (each used to
 * read the status step's `carrier` itself, and said "They came from this device." after a recovery FILE load: the
 * status step ran before the file was loaded).
 * @param {object} inst   the flow instance
 * @returns {string} the translation key
 */
export function restoreFinishCameFrom(inst) {
  const source = inst?.steps?.source;
  if (source?.outcome === 'ok' && source?.out?.source === 'file') return 'circle.restore_finish.status_file';
  if (source?.outcome === 'ok' && source?.out?.source === 'pod') return 'circle.restore_finish.status_pod';
  return inst?.steps?.status?.out?.carrier === 'pod' ? 'circle.restore_finish.status_pod' : 'circle.restore_finish.status_local';
}
