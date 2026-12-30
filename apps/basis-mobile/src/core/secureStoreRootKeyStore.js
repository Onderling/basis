/**
 * The mobile key door for the owner-root seed — expo-secure-store, i.e. the Android
 * Keystore / iOS Keychain behind the device unlock. This is the adapter the custody
 * layer (`ownerRootCustody.js`) plugs into; the shell owns it because the shell owns
 * the native dependency (invariant 1: composition + adapter, no logic).
 *
 * `WHEN_UNLOCKED_THIS_DEVICE_ONLY`: the entry never leaves this device (no cloud
 * keychain backup) — by design, since the recovery phrase re-derives the seed anywhere,
 * and a synced copy would be one more place the secret lives.
 */
import { storageName } from '../../../basis/src/v2/storageRegister.js';   // every storage name from the one register
import { RootKeyStore, assertSeed, seedToString, seedFromString } from '@onderling/vault';

const SEED_KEY = storageName('vaultOwnerRootSeed');

/**
 * @param {object} secureStore  the expo-secure-store module (passed in from the app
 *        bootstrap, like asyncStorage is — keeps this file importable off-device).
 * @param {{ confirmPresence?: Function|null }} [o]  the phone's screen lock, asked by the OS (deviceLockPresence.js):
 *        given, the door has `confirmPresence`, which the reveal asks before the words (basis ownerPhrase.js)
 */
export function makeSecureStoreRootKeyStore(secureStore, { confirmPresence = null } = {}) {
  if (!secureStore || typeof secureStore.getItemAsync !== 'function') {
    throw new Error('makeSecureStoreRootKeyStore: an expo-secure-store module is required');
  }
  const opts = secureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY != null
    ? { keychainAccessible: secureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }
    : {};

  const door = new (class extends RootKeyStore {
    async getSeed() {
      const s = await secureStore.getItemAsync(SEED_KEY, opts);
      if (s == null || s === '') return null;
      const seed = seedFromString(s);
      assertSeed(seed, 'secureStoreRootKeyStore.getSeed');
      return seed;
    }
    async setSeed(seed) {
      assertSeed(seed, 'secureStoreRootKeyStore.setSeed');
      await secureStore.setItemAsync(SEED_KEY, seedToString(seed), opts);
    }
    async deleteSeed() {
      await secureStore.deleteItemAsync(SEED_KEY, opts);
    }
  })();
  if (typeof confirmPresence === 'function') door.confirmPresence = confirmPresence;
  return door;
}
