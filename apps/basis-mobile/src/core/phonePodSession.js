/**
 * THE PHONE'S POD SIGN-IN, the steps after a session is held. App.js runs them when its session restores or changes
 * and once the bundle is up; the phone in Node (test/support/mobileNode.js) runs the same two, so a story about a pod
 * circle on the phone signs in the way the app does.
 *   - the circle pods read the session (setCirclePodSession, done by the caller: it owns the session ref);
 *   - the shared-with-me writer is built from the session (`buildCirclePodWriter`);
 *   (pinboard's own item store is NOT attached to the pod: see scripts/lint-no-pinboard-pod-attach.mjs.)
 * Best-effort, as before: a step that cannot run leaves the phone as it was (signed out for that part).
 */
import { buildCirclePodWriter } from './circleStoresRN.js';

/**
 * The shared-with-me pod writer for the session (null while signed out).
 * @param {object|null} session
 */
export async function circlePodWriterFor(session) {
  return buildCirclePodWriter(session).catch(() => null);
}

/**
 * Open the pod session's door (`podSessionReady`: the registry, settings and history mirrors attach) once BOTH the
 * bundle is up and the pod writer is ready. App.js calls this at both moments, whichever comes second does it: a
 * session restored before the bundle booted asked a bundle that was not there, and no mirror attached for the whole
 * start. The op is idempotent, so a second call is harmless. Resolves true when the door was called and answered.
 * @param {{ bundle: object|null, writer: object|null }} opts
 */
export async function openPodSessionDoor({ bundle, writer }) {
  if (!writer || typeof bundle?.callSkill !== 'function') return false;
  try {
    await bundle.callSkill('household', 'podSessionReady', {});
    return true;
  } catch {
    return false;
  }
}
