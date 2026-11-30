/**
 * flushOnLeave — what a shell does the moment the app is put away (the phone to the background, a page hidden or
 * closed): write what is waiting. The local stores save behind a short debounce and the history mirror writes every
 * two seconds; the system may end a backgrounded app without another word, and the last acts would be lost: on the
 * device (the stores) and in the person's copy on their pod (the mirror). One function both shells call, so neither
 * forgets one of the two.
 *
 * Best-effort: each half is wrapped, a failure is never thrown (a leaving app has nobody to tell).
 *
 * @param {object} a
 * @param {() => Promise<unknown>} a.flushPendingSaves  the local stores' flush (`@onderling/local-store`)
 * @param {((app: string, op: string, args: object) => Promise<unknown>)|null} [a.callSkill]  the agent's waist, once booted
 * @returns {Promise<void>}
 */
export async function flushOnLeave({ flushPendingSaves, callSkill = null } = {}) {
  await Promise.all([
    Promise.resolve().then(() => flushPendingSaves?.()).catch(() => {}),
    Promise.resolve().then(() => (typeof callSkill === 'function' ? callSkill('household', 'flushHistoryMirror', {}) : null)).catch(() => {}),
  ]);
}
