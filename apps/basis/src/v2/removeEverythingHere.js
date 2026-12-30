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
/** The stage once the clear BEGAN: from then on the removal is only finished, never kept (a "keep it" then would leave the
 *  device half cleared with no mark to go on from). */
export const REMOVE_CLEARING_STAGE = 'remove-clearing';
/** Whether a mark read at a start is a removal of everything, asked or under way. */
export const isRemoveMark = (mark) => mark?.stage === REMOVE_STAGE || mark?.stage === REMOVE_CLEARING_STAGE;
/** Whether the removal's clear already began: the start asks nothing again and goes on. */
export const removeClearBegan = (mark) => mark?.stage === REMOVE_CLEARING_STAGE;

/** The code for a start whose removal another tab decided while this one waited for its answer: kept, or removed and
 *  done (`finishRemoveEverythingAtBoot`); also what a shell says after a reload another tab's answer caused. */
export const ANSWERED_ELSEWHERE = 'answered-elsewhere';

/** What a tab says when another tab decided its removal: 'clearing' (its "keep it" came after the other's clear began)
 *  says the removal goes on; any other code says another tab answered first (kept, or removed and done). The keys of
 *  the words and of the one button that lets the start go on. One process (the phone) never meets either. */
export const removeAnsweredWords = (code) => ({
  say: code === 'clearing' ? 'circle.remove_everything.removing_elsewhere' : 'circle.remove_everything.answered_elsewhere',
  button: 'circle.remove_everything.go_on',
});

/** The one name a shell holds a device-wide lock under while it answers a removal (a Web Lock: every tab of the origin). */
export const REMOVE_EVERYTHING_LOCK = 'onderling-remove-everything';

/**
 * ONE ANSWER AT A TIME: the run of `fn` under the device-wide lock the shell has. Web: `navigator.locks` (two tabs
 * answering the start's ask, one "remove" and one "keep it", take turns, so neither acts on a mark the other changed
 * half way). A shell with one process (the phone) has nothing to take turns with: `fn` runs as it is.
 * @param {{request?: Function}|null} locks  `navigator.locks`, or nothing
 * @returns {(fn: () => Promise<any>) => Promise<any>}
 */
export function removalTurns(locks) {
  if (typeof locks?.request !== 'function') return (fn) => fn();
  return (fn) => locks.request(REMOVE_EVERYTHING_LOCK, { mode: 'exclusive' }, fn);
}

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

/**
 * "Keep it" on the start's page: the mark goes and nothing is cleared (a mark nobody asked for, or a mind changed). In
 * its turn (`exclusive`, removalTurns), and only while the removal is still only asked: once its clear began (another
 * tab said "remove"), keeping it would leave this device half cleared with no mark, so the answer is `{kept: false,
 * code: 'clearing'}` and the shell starts again, which finishes the clear.
 * @returns {Promise<{kept: boolean, code?: string}>}
 */
export async function cancelRemoveEverything(markerVault, { exclusive = (fn) => fn() } = {}) {
  return exclusive(async () => {
    if (removeClearBegan(await readStartOverMark(markerVault))) return { kept: false, code: 'clearing' };
    await markerVault.delete(START_OVER_PENDING_KEY);
    return { kept: true };
  });
}

/**
 * At a start, FIRST, before anything reads or opens a store: a removal's mark runs the shell's clear, and the mark
 * goes only when the clear finished, so a clear cut short or refused (a database another tab holds) is tried again at
 * the next start. `{ran: false}` for no mark or a start-over's own; else `{ran: true, ok}` or `{ran: true, ok: false,
 * code}`, `{ran: false, code: 'answered-elsewhere'}` when another tab took the mark meanwhile. A removed device then starts as a first start. The shell asks first, with one tap on a page of its own: a
 * mark is plain text in the device's storage, so one nobody asked for (or one left from a removal the person forgot)
 * clears nothing without that tap; "keep it" is `cancelRemoveEverything`.
 * @param {{mark: {stage: string}|null, markerVault: {get: Function, set: Function, delete: Function}, canClear?: () => Promise<{ok: boolean, code?: string}>, wipe: () => Promise<void>, exclusive?: Function}} a
 *   `wipe` removes what the app keeps EXCEPT the mark (the start-over's clear); `canClear` as for a start-over;
 *   `exclusive` the shell's turn (removalTurns)
 */
export async function finishRemoveEverythingAtBoot({ mark, markerVault, canClear = null, wipe, exclusive = (fn) => fn() }) {
  if (!isRemoveMark(mark)) return { ran: false };
  // the re-read, the clear and the mark's delete are ONE TURN (removalTurns): a "keep it" in another tab waits for it,
  // and finds the clear begun (cancelRemoveEverything) instead of taking the mark from under a clear half done
  return exclusive(async () => {
    // the mark read at the start may be gone by now: the ask waited for a tap, and another tab may have answered "keep
    // it" meanwhile. Read again, right before anything is cleared; no removal asked any more = nothing is touched. A
    // re-read that FAILS is not "nothing asked": it is said as not finished, and the next start reads again.
    let raw;
    try { raw = await markerVault.get(START_OVER_PENDING_KEY); } catch { return { ran: true, ok: false, code: 'storage' }; }
    const now = raw ? await readStartOverMark({ get: async () => raw }) : null;
    // no removal asked any more: another tab answered while this one waited (kept it, or removed it and was done). This
    // tab did not decide, so the shell says so instead of going on as if its own answer was taken
    if (!isRemoveMark(now)) return { ran: false, code: ANSWERED_ELSEWHERE };
    if (canClear) {
      let can;
      try { can = await canClear(); } catch { can = { ok: false, code: 'storage' }; }
      if (!can?.ok) return { ran: true, ok: false, code: can?.code ?? 'storage' };
    }
    // from here the removal is only finished: the mark says the clear began, read back (a vault swallows a refused write)
    if (!removeClearBegan(now)) {
      const clearing = JSON.stringify({ at: new Date().toISOString(), stage: REMOVE_CLEARING_STAGE });
      let landed = false;
      try { await markerVault.set(START_OVER_PENDING_KEY, clearing); landed = (await markerVault.get(START_OVER_PENDING_KEY)) === clearing; } catch { landed = false; }
      if (!landed) return { ran: true, ok: false, code: 'storage' };
    }
    try { await wipe(); } catch (e) { return { ran: true, ok: false, code: e?.code === 'blocked' ? 'blocked' : 'storage' }; }
    try { await markerVault.delete(START_OVER_PENDING_KEY); } catch { return { ran: true, ok: false, code: 'storage' }; }
    return { ran: true, ok: true };
  });
}
