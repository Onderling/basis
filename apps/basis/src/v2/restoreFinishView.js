/**
 * THE RESTORE-FINISH FLOW'S LAST SCREEN — which sentence ends which branch, decided once for both shells (it was
 * written twice: web's painter and mobile's `RestoreFinishModal`). The flow itself is declared on the household
 * manifest (`restore-finish`) and run by the shared flow runner; a shell paints this and nothing it decides itself.
 *
 * @param {object} inst   the flow instance at its end
 * @param {{ t?: Function }} [o]  the shell's translator, for a circle with no name in `messageParams`
 * @returns {{ messageKey: string|null, messageParams: object|null, retry: boolean, retiredCount: number, closeAtOnce: boolean,
 *   alone: {ids: string[], lineKey: string, lineParams: object, buttonKey: string}|null }}
 *   `closeAtOnce` — the branch ends with no last screen ("Not now"): the shell closes the flow, `messageKey` is null;
 *   `retry` — a retire ran and did not succeed: offer to try again; `retiredCount` — the devices a LOST-phone retire
 *   took out (said under the message; 0 otherwise); `alone` — of the circles nobody could answer for, the ones the
 *   recovery file lists with only this person: the shell paints the line and one button that runs `confirmAloneIn`,
 *   then retries; null when there are none. `noPoint` — the history could not be checked because this device has no
 *   connection point: the shell paints the line and one button that opens the connection points; null otherwise.
 *   `silentLines` — whom to wait for: the members who did not answer a retire that went through (`silentMembersLine`), or,
 *   for a held one, one line per held circle; empty when everybody answered.
 */
import { HISTORY_LOADING } from './restoreHold.js';

/**
 * A RETIRE THE RESTORE'S HOLD STOPPED, as both doors to it say it (the restore's finish screen, and Settings, Devices,
 * Retire my other devices: one op, `replaceDevice`, so one reading of what it answered). The retire signs nothing in a
 * circle whose history has not answered yet; its line names those circles (by name, never an id) and says the old
 * device still counts (in every circle: while one is held, the retire signs in none). It promises no answer: in a circle the person is alone in without a pod, nobody can give one.
 * @param {object|null} out  the op's answer (`heldCircles`, `aloneCircles`, `noConnectionPoint`)
 * @param {{ t?: Function }} [o]  the shell's translator, for a circle with no name
 * @returns {{ circles: string, alone: {ids: string[], lineKey: string, lineParams: object, buttonKey: string}|null,
 *   noPoint: {lineKey: string, buttonKey: string}|null }}
 */
export function heldRetireView(out, { t = null } = {}) {
  const unnamed = typeof t === 'function' ? t('circle.launcher.unnamed') : '';
  const namesOf = (list) => list.map((c) => (typeof c?.name === 'string' && c.name.trim() ? c.name.trim() : unnamed)).filter(Boolean).join(', ');
  const held = Array.isArray(out?.heldCircles) ? out.heldCircles : [];
  // the ones the recovery file lists with only this person: nobody can ever answer there, so the person may say so
  const mine = Array.isArray(out?.aloneCircles) ? out.aloneCircles.filter((c) => typeof c?.id === 'string' && c.id) : [];
  const alone = mine.length ? { ids: mine.map((c) => c.id), lineKey: 'circle.restore_finish.alone_line', lineParams: { circles: namesOf(mine) }, buttonKey: 'circle.restore_finish.alone_button' } : null;
  // the device has no connection point (none set yet after the restore): the others in those circles cannot reach it, so
  // no answer will come until one is set; the line says so and where, rather than leaving "try again" to fail again
  const noPoint = out?.noConnectionPoint === true ? { lineKey: 'circle.restore_finish.no_point_line', buttonKey: 'circle.vandaag.onboarding_reach_add' } : null;
  // whom to wait for: one line per held circle a member did not answer in (the walk of 2026-12-17 named nobody)
  const silentLines = held.filter((c) => Array.isArray(c?.silent) && c.silent.length)
    .map((c) => ({ lineKey: 'circle.restore_finish.held_silent_line', lineParams: { circle: namesOf([c]), names: namedAndCounted(c.silent) } }));
  return { circles: namesOf(held), alone, noPoint, silentLines };
}

/**
 * Did a removal end while this device still had to catch up in a circle (a re-key's `behindIn`)? The members there take the
 * removed device for the person until it has; the re-key finishes by itself then, so there is nothing to press again.
 * @param {object|null} out  the op's answer
 */
export function removalWaitsToCatchUp(out) {
  return [out?.rekey, ...Object.values(out?.personaRekeys ?? {})].some((r) => r?.behindIn?.length > 0);
}

/** How many of the members who did not answer are named; the rest are counted. */
const NAMED = 3;
/**
 * WHO DID NOT ANSWER a retire that went through, by name, as both doors to it say it: such a member may know of a move
 * the retire could not, and then it takes one more press. Null when everybody answered.
 * @param {object|null} out  the op's answer (`silentMembers`: names, null where a member has none)
 * @returns {{lineKey: string, lineParams: {names: string}}|null}
 */
export function silentMembersLine(out) {
  const all = Array.isArray(out?.silentMembers) ? out.silentMembers : [];
  if (!all.length) return null;
  return { lineKey: 'circle.restore_finish.silent_line', lineParams: { names: namedAndCounted(all) } };
}
/** Three by name, the rest (and a member with no name) counted: "Bea, Cas, Dee, +2". */
function namedAndCounted(all) {
  const named = all.filter((n) => typeof n === 'string' && n.trim()).slice(0, NAMED);
  const more = all.length - named.length;
  return [...named, ...(more ? [`+${more}`] : [])].join(', ');
}

export function restoreFinishOutcome(inst, { t = null } = {}) {
  const produces = inst?.produces ?? {};
  const retireOutcome = inst?.steps?.retire?.outcome;
  const sourceOutcome = inst?.steps?.source?.outcome;
  let messageKey;
  let messageParams = null;
  let alone = null;
  let noPoint = null;
  let silentLines = [];
  // "Not now": the flow closes at once, no last screen (the file can be loaded any time from My data's own action)
  if (sourceOutcome === 'later') return { messageKey: null, messageParams: null, retry: false, retiredCount: 0, closeAtOnce: true, alone: null, noPoint: null };
  // the web's sign-in navigates away: nothing to say here, the start after it takes the restore on
  if (sourceOutcome === 'pod-opening') return { messageKey: null, messageParams: null, retry: false, retiredCount: 0, closeAtOnce: true, alone: null, noPoint: null };
  if (sourceOutcome === 'not-your-file') messageKey = 'circle.restore_finish.err_not_yours';
  else if (sourceOutcome === 'unreadable-file') messageKey = 'circle.restore_finish.err_unreadable';
  else if (sourceOutcome === 'pod-empty') messageKey = 'circle.restore_finish.err_pod_empty';
  else if (sourceOutcome === 'pod-failed') messageKey = 'circle.restore_finish.err_pod_failed';
  else if (produces.intent === 'adding') messageKey = 'circle.restore_finish.done_adding';
  else if (retireOutcome === 'ok' && removalWaitsToCatchUp(inst?.steps?.retire?.out)) messageKey = 'circle.revoke.not_finished';
  else if (retireOutcome === 'ok') messageKey = produces.intent === 'lost' ? 'circle.restore_finish.done_loud' : 'circle.restore_finish.done_quiet';
  else if (retireOutcome === 'wrong-phrase' || retireOutcome === 'invalid-phrase') messageKey = 'circle.enroll.invalid_phrase';
  // THE RESTORE'S HOLD stopped the retire: the one reading both doors share (`heldRetireView`)
  else if (retireOutcome === HISTORY_LOADING) {
    const held = heldRetireView(inst?.steps?.retire?.out, { t });
    messageKey = 'circle.restore_finish.err_history_loading';
    messageParams = { circles: held.circles };
    ({ alone, noPoint, silentLines } = held);
  }
  else messageKey = 'circle.restore_finish.err_failed';
  const retired = inst?.steps?.retire?.out?.retiredDevices;
  const retiredCount = retireOutcome === 'ok' && produces.intent === 'lost' && Array.isArray(retired) ? retired.length : 0;
  if (retireOutcome === 'ok') { const silent = silentMembersLine(inst?.steps?.retire?.out); silentLines = silent ? [silent] : []; }
  return { messageKey, messageParams, retry: !!retireOutcome && retireOutcome !== 'ok', retiredCount, closeAtOnce: false, alone, noPoint, silentLines };
}

/**
 * The person's tap on "I was the only one in these": the household op once per proposed circle (it refuses what is
 * not on the file's list or no longer held, and says why). The shell then runs the retire again.
 * @param {(app: string, op: string, args: object) => Promise<any>} callSkill
 * @param {string[]} ids  `restoreFinishOutcome(...).alone.ids`
 * @returns {Promise<{lifted: string[], refused: Array<{circleId: string, reason: string}>}>}
 */
export async function confirmAloneIn(callSkill, ids) {
  const lifted = []; const refused = [];
  for (const circleId of Array.isArray(ids) ? ids : []) {
    try {
      const r = await callSkill('household', 'confirmAloneInCircles', { circleId });
      lifted.push(...(r?.lifted ?? []));
      refused.push(...(r?.refused ?? []));
    } catch { refused.push({ circleId, reason: 'failed' }); }
  }
  return { lifted, refused };
}

/**
 * WHAT A FLOW'S SCREEN SAYS WHILE A RUN GOES, the same at both doors to the retire and on both shells. A retire asks the
 * members first, and with nobody online that can take minutes (each relay takes so many addresses at a time, and
 * every one gets its wait): its line says so. Anything else: the act strip's own line.
 * @param {{steps?: Array<{id: string, op?: string}>}} flow
 * @param {object|null} inst  the instance the run started from: the step it waited at, or an ended one (the retire again)
 * @returns {string} the translation key
 */
export function flowWorkingKey(flow, inst) {
  const at = inst?.awaiting?.step ?? null;
  const steps = flow?.steps ?? [];
  const retires = at ? steps.find((s) => s.id === at)?.op === 'replaceDevice' : !!inst && steps.some((s) => s.op === 'replaceDevice');
  return retires ? 'circle.restore_finish.retire_working' : 'circle.act.pending';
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

/**
 * RUN THE RETIRE AGAIN WITH WHAT WAS GIVEN: after "I was the only one in these" the retire runs again by itself, with
 * the input each step got before (the intent, the phrase), on both doors (the restore's finish and Settings, Devices).
 * It stops at a step it holds nothing for, where the form shows as it would; each step is fed at most once.
 * @param {{start: Function, resume: Function}} runner  the flow runner (`createFlowRunner`)
 * @param {object} flow
 * @param {{needs?: object, given?: Record<string, object>}} [a]  `given`: the input each step was resumed with, by step id
 */
export async function replayFlow(runner, flow, { needs = {}, given = {} } = {}) {
  let inst = await runner.start(flow, { needs });
  const fed = new Set();
  while (inst?.status === 'awaiting-input' && inst.awaiting?.step && given[inst.awaiting.step] && !fed.has(inst.awaiting.step)) {
    const step = inst.awaiting.step;
    fed.add(step);
    inst = await runner.resume(flow, inst, { input: given[step] });
  }
  return inst;
}
