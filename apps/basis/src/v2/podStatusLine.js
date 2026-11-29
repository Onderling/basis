/**
 * My data's pod line, as a translation key and its values: one choice both shells paint (the history mirror's line is
 * `historyStatusLine`, beside it in historyMirror.js).
 *
 * The input is the `whoami` op's answer, read through the waist: `signedIn` is the session's one answer to "can this
 * session reach the pod" (on the phone `canAuthenticate()`: a valid access token, or a refresh token that can renew
 * it). A webid WITHOUT that is a sign-in that has expired: the screen says so and offers to sign in again, instead of
 * saying "Signed in" from the stored webid while nothing can reach the pod.
 *
 * @param {{ signedIn?: boolean, webid?: string|null }} [a]
 * @returns {{ state: 'signed-in'|'expired'|'signed-out', key: string, vars?: object, action?: string }}
 */
export function podStatusLine({ signedIn, webid } = {}) {
  if (signedIn) return { state: 'signed-in', key: 'circle.mydata.pod_signed_in', vars: { webid: webid ?? '' } };
  if (webid) return { state: 'expired', key: 'circle.mydata.pod_expired', action: 'circle.mydata.pod_sign_in_again' };
  return { state: 'signed-out', key: 'circle.mydata.pod_local', action: 'circle.mydata.pod_sign_in' };
}
