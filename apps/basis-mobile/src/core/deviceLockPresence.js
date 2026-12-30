/**
 * THE PHONE'S OWN SCREEN LOCK, asked by the OS before the recovery phrase is shown (decision 2026-12-13, the first
 * device drops the root). The shell owns the native module (expo-local-authentication, at the version Expo 52 names:
 * packages/react-native/docs/VERSION-MATRIX.md) and passes it in, like expo-secure-store, so this file imports
 * nothing native and runs off-device.
 *
 * The device credential (PIN, pattern, password) is allowed, not biometrics only: a phone without a fingerprint still
 * has its lock, and a person who cannot use one still passes. A phone with no screen lock has nothing to ask
 * (`noLock`, said on the screen). The op decides what each answer means (basis `ownerPhrase.js` `deviceLockLets`);
 * this only asks.
 *
 * Without the module this returns null, and the op then finds no lock to ask and answers `noLock`. That never happens
 * on a device: App.js imports the module at the top, and a build without its native half stops at that import, before
 * any screen. Only a test that hands no module sees the null.
 */

/**
 * @param {object|undefined} localAuth   the expo-local-authentication module
 * @param {{ promptMessage: () => string }} o   the prompt's line, read when asked (the person's language then)
 * @returns {(() => Promise<{ok: true}|{noLock: true}|{ok: false, reason: string}>)|null}  null without the module
 */
export function makeDeviceLockPresence(localAuth, { promptMessage } = {}) {
  if (!localAuth || typeof localAuth.authenticateAsync !== 'function') return null;
  const NONE = localAuth.SecurityLevel?.NONE ?? 0;
  return async function confirmPresence() {
    let level = null;
    try { level = typeof localAuth.getEnrolledLevelAsync === 'function' ? await localAuth.getEnrolledLevelAsync() : null; } catch { level = null; }
    if (level === NONE) return { noLock: true };
    let r = null;
    try {
      r = await localAuth.authenticateAsync({
        promptMessage: typeof promptMessage === 'function' ? promptMessage() : String(promptMessage ?? ''),
        disableDeviceFallback: false,   // the PIN, pattern or password counts: not biometrics only
      });
    } catch { r = null; }
    if (r?.success === true) return { ok: true };
    // the OS says the phone has no lock at all (the level read failed before)
    if (r?.error === 'not_enrolled' || r?.error === 'passcode_not_set') return { noLock: true };
    return { ok: false, reason: typeof r?.error === 'string' ? r.error : 'failed' };
  };
}
