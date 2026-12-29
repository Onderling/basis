/**
 * REMOVE EVERYTHING FROM THIS DEVICE: the person's own way to take Basis off a device (there is no server account to
 * delete: the account is made on the device, and what it keeps is on the device).
 *
 * The clear never runs while the app runs. A running app holds its databases open (a delete waits on them, or is
 * refused) and has saves pending that would write rows again after the clear, sealed under a key that is gone. So
 * the op only MARKS and answers `reloadRequired`, so every shell stops the way it stops after a restore
 * (`restartRequired.js`: the waist refuses every write from then on; the web's stop and the phone's say to start again);
 * the next start clears before anything reads or opens a store,
 * the way a start-over cut short is finished (`startOver.js`). The mark is the start-over's own key with its own stage,
 * so the clear that keeps the mark is the start-over's clear, unchanged.
 *
 * What it removes is what the shell's start-over clear removes: the app's keys and settings, its stores, the key door
 * and the files. What the circles' other members hold stays with them; the person comes back only with their words.
 *
 * The shells hand in their marker vault and, at the start, their clear; no shell decides the order. The box hands in nothing:
 * it has no person at a screen, and its data is its folder, removed by whoever runs it.
 */
import { START_OVER_PENDING_KEY, readStartOverMark } from './startOver.js';

/** The stage a removal's mark carries (beside the start-over's 'marked' and 'cleared'). */
export const REMOVE_STAGE = 'remove';

/**
 * The op: confirmed by the person, mark; then this process stops. `{ok: true, reloadRequired: true}`, or `{ok: false, code}` with
 * `'not-confirmed'`, `'not-here'` (a shell that hands in no device) or `'storage'` (the mark did not land).
 * @param {{confirmed?: boolean}} args
 * @param {{device: {markerVault: {get: Function, set: Function}}|null, t: Function}} ctx
 */
export async function removeEverythingHereOp(args, { device, t }) {
  if (args?.confirmed !== true) return { ok: false, code: 'not-confirmed' };
  if (!device?.markerVault) return { ok: false, code: 'not-here', error: t('circle.remove_everything.not_here') };
  const mark = JSON.stringify({ at: new Date().toISOString(), stage: REMOVE_STAGE });
  // read back: a marker vault swallows a refused write, and a stop without the mark would clear nothing
  let landed = false;
  try { await device.markerVault.set(START_OVER_PENDING_KEY, mark); landed = (await device.markerVault.get(START_OVER_PENDING_KEY)) === mark; } catch { landed = false; }
  if (!landed) return { ok: false, code: 'storage', error: t('circle.remove_everything.failed') };
  return { ok: true, reloadRequired: true };
}

/** "Keep it" on the start's page: the mark goes and nothing is cleared (a mark nobody asked for, or a mind changed). */
export async function cancelRemoveEverything(markerVault) {
  await markerVault.delete(START_OVER_PENDING_KEY);
}

/**
 * At a start, FIRST, before anything reads or opens a store: a removal's mark runs the shell's clear, and the mark
 * goes only when the clear finished, so a clear cut short or refused (a database another tab holds) is tried again at
 * the next start. `{ran: false}` for no mark or a start-over's own; else `{ran: true, ok}` or `{ran: true, ok: false,
 * code}`. A removed device then starts as a first start. The shell asks first, with one tap on a page of its own: a
 * mark is plain text in the device's storage, so one nobody asked for (or one left from a removal the person forgot)
 * clears nothing without that tap; "keep it" is `cancelRemoveEverything`.
 * @param {{mark: {stage: string}|null, markerVault: {delete: Function}, canClear?: () => Promise<{ok: boolean, code?: string}>, wipe: () => Promise<void>}} a
 *   `wipe` removes what the app keeps EXCEPT the mark (the start-over's clear); `canClear` as for a start-over
 */
export async function finishRemoveEverythingAtBoot({ mark, markerVault, canClear = null, wipe }) {
  if (mark?.stage !== REMOVE_STAGE) return { ran: false };
  // the mark read at the start may be gone by now: the ask waited for a tap, and another tab may have answered "keep
  // it" meanwhile. Read again, right before anything is cleared; no removal asked any more = nothing is touched.
  let now = null;
  try { now = await readStartOverMark(markerVault); } catch { now = null; }
  if (now?.stage !== REMOVE_STAGE) return { ran: false };
  if (canClear) {
    let can;
    try { can = await canClear(); } catch { can = { ok: false, code: 'storage' }; }
    if (!can?.ok) return { ran: true, ok: false, code: can?.code ?? 'storage' };
  }
  try { await wipe(); } catch (e) { return { ran: true, ok: false, code: e?.code === 'blocked' ? 'blocked' : 'storage' }; }
  try { await markerVault.delete(START_OVER_PENDING_KEY); } catch { return { ran: true, ok: false, code: 'storage' }; }
  return { ran: true, ok: true };
}
