/**
 * THE RECOVERY PHRASE ON THIS DEVICE: whether typed words are this person's, and whether the device's own lock lets the
 * words be shown. One place for both, read by the household ops that take or show the phrase (realAgent
 * `revealOwnerPhrase`, `confirmOwnerPhrase`, `restoreOwnerPhrase`).
 *
 * The words never leave the op that received them: nothing here logs them, keeps them or hands them on.
 */
import { authorityPubKeyB64Of } from '@onderling/core';

/**
 * Do these words derive the authority this device speaks as? A root made from them is a local of the caller and is
 * dropped when it returns; nothing goes over the network.
 * @param {{deriveProfileAuthority: (id: string) => object}} root   made from the typed words
 * @param {{authorityPubKeyB64: string|null, primaryId: string}} self
 * @returns {boolean}
 */
export function phraseIsThisPerson(root, { authorityPubKeyB64, primaryId }) {
  try { return Boolean(authorityPubKeyB64) && authorityPubKeyB64Of(root.deriveProfileAuthority(primaryId)) === authorityPubKeyB64; }
  catch { return false; }
}

/**
 * THE DEVICE'S OWN LOCK, before the words are shown. The lock is not the secret being shown: it is the difference
 * between a device picked up unlocked and a person who knows its code. Checked here, in the op, so every way of
 * calling it asks (a shell only paints the question). A wrong code is checked by the door itself, which changes
 * nothing for a wrong one. A key door without a lock has nothing to ask (`noLock`): one that cannot hold a lock (no
 * `unlock`: the phone's keystore, a vault) answers `unlocked` whenever it holds a seed (vault `RootKeyStore.status`),
 * and the browser's says `open` until a lock is set.
 *
 * A door whose platform asks the lock ITSELF (`confirmPresence`: the phone's screen lock, by the OS prompt) takes no
 * code from the op: the prompt is the question, and a code passed in changes nothing. It answers `{ok}` when the
 * person passed it, `{noLock}` when the phone has no screen lock, and anything else is refused (`lock-not-passed`).
 * @param {object|null} rootKeyStore   the agent's key door (`status`, `unlock` where it can hold a lock, or
 *   `confirmPresence` where the platform asks)
 * @param {string|undefined} lockCode
 * @returns {Promise<{ok: true, noLock: boolean}|{ok: false, error: 'lock-code-needed'|'lock-code-wrong'|'lock-not-passed'}>}
 */
export async function deviceLockLets(rootKeyStore, lockCode) {
  if (typeof rootKeyStore?.confirmPresence === 'function') {
    let r = null;
    try { r = await rootKeyStore.confirmPresence(); } catch { r = null; }
    if (r?.noLock === true) return { ok: true, noLock: true };
    return r?.ok === true ? { ok: true, noLock: false } : { ok: false, error: 'lock-not-passed' };
  }
  if (typeof rootKeyStore?.unlock !== 'function') return { ok: true, noLock: true };
  let status = null;
  try { status = typeof rootKeyStore.status === 'function' ? await rootKeyStore.status() : null; } catch { status = null; }
  if (status !== 'locked' && status !== 'unlocked') return { ok: true, noLock: true };
  if (typeof lockCode !== 'string' || !lockCode) return { ok: false, error: 'lock-code-needed' };
  let opened = false;
  try { opened = (await rootKeyStore.unlock(lockCode)) === true; } catch { opened = false; }
  return opened ? { ok: true, noLock: false } : { ok: false, error: 'lock-code-wrong' };
}
