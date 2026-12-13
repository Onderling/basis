/**
 * WHAT A SHELL SAYS about the recovery phrase's answers, once for every shell: after the words are typed back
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
