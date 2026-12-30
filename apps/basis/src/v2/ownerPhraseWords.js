/**
 * WHAT A SHELL SAYS about the recovery phrase's answers, once for every shell: the reveal on the phone, after the words are typed back
 * (`household.confirmOwnerPhrase`) and after Check my words (`household.restoreOwnerPhrase` with `checkOnly`). The
 * keys are in the shared locale (`circle.mydata.*`); a shell paints the line and nothing else.
 */

/**
 * @param {object|null} r  confirmOwnerPhrase's answer
 * @returns {{done: boolean, key: string}}  done: the device no longer keeps the root
 */
export function typeBackSaid(r) {
  if (r?.ok === true) return { done: true, key: 'circle.mydata.typeback_done' };
  const wrong = r?.error === 'invalid-phrase' || r?.error === 'not-this-phrase';
  return { done: false, key: wrong ? 'circle.mydata.typeback_wrong' : 'circle.mydata.typeback_failed' };
}

/**
 * @param {object|null} r  restoreOwnerPhrase's answer to a check
 * @returns {string}  the line's key
 */
export function checkSaid(r) {
  return r?.alreadyYou === true ? 'circle.mydata.check_right' : 'circle.mydata.check_wrong';
}

/**
 * What the phone does with the reveal's answer (`household.revealOwnerPhrase`): the words to show, or the line that
 * says why they are not shown; and, beside shown words, the line for a phone without a screen lock.
 * @param {object|null} r
 * @returns {{words: string, refusedKey: string|null, noLockKey: string|null}}
 */
export function revealSaid(r) {
  if (r?.error === 'lock-not-passed') return { words: '', refusedKey: 'circle.mydata.mnemonic_lock_not_passed', noLockKey: null };
  const w = r && !r.error ? (r.mnemonic ?? r.phrase ?? r.words ?? '') : '';
  const words = Array.isArray(w) ? w.join(' ') : String(w || '');
  return { words, refusedKey: null, noLockKey: words && r?.noLock === true ? 'circle.mydata.mnemonic_no_screen_lock' : null };
}
