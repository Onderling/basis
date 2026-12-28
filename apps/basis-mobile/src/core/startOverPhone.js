/**
 * The phone's adapters for "start this device over from your phrase" (ledger L1115). The order is shared
 * (`basis/src/v2/startOver.js`); the phone hands in only how it clears and how it asks for the confirms.
 */
import { Alert } from 'react-native';
import { wipeKeyValueStorage, START_OVER_PENDING_KEY } from '../../../basis/src/v2/startOver.js';
import { storageName } from '../../../basis/src/v2/storageRegister.js';   // every storage name from the one register
import { makeSecureStoreRootKeyStore } from './secureStoreRootKeyStore.js';

/**
 * Whether THIS RUN of the app has cleared the phone, done or half way. What an earlier start built here (stores, pods,
 * vaults with the old key) outlives the clear, so after it nothing boots in this run: App.js asks for the restart. Kept
 * by the module, not by a screen: Android may build the screens again inside the same run.
 */
let clearedInThisRun = false;
export const phoneClearedInThisRun = () => clearedInThisRun;

/**
 * This phone's clear: every AsyncStorage key but the mark (the app's own storage), the key door's seed, and the files
 * the app keeps (`<documentDirectory>/attachments/`, the attachment blobs). Files the person saved OUT of the app are
 * not the app's to remove.
 *
 * `allFiles` (a removal of everything, `removeEverythingHere.js`): the app's whole private folders are emptied, the
 * documents folder (a circle file saved from the app lands at its root) and the cache folder (picked and resized
 * photos), not only the attachments. Both belong to this app alone; what the person saved through the system's
 * folder picker is outside them and stays.
 */
export async function wipePhone({ AsyncStorage, SecureStore, FileSystem = null, beforeAnyBoot = false, allFiles = false }) {
  // a removal finished at the start (removeEverythingHere.js) clears before this process built anything, so the start
  // goes on as a first start; a start-over clears after a boot was tried, and that process must not boot again
  if (!beforeAnyBoot) clearedInThisRun = true;
  await wipeKeyValueStorage(AsyncStorage, `${storageName('vaultOwnerRoot')}${START_OVER_PENDING_KEY}`);
  try { await makeSecureStoreRootKeyStore(SecureStore).deleteSeed(); } catch { /* nothing held there */ }
  if (allFiles) {
    // a failed read or delete is a failure of the clear: the shared order keeps the mark and the next start goes on
    for (const dir of [FileSystem?.documentDirectory, FileSystem?.cacheDirectory].filter(Boolean)) {
      for (const name of await FileSystem.readDirectoryAsync(dir)) await FileSystem.deleteAsync(`${dir}${name}`, { idempotent: true });
    }
    return;
  }
  if (FileSystem?.documentDirectory) {
    // a failed delete of the folder is a failure of the clear: the shared order keeps the mark and says so
    await FileSystem.deleteAsync(`${FileSystem.documentDirectory}attachments`, { idempotent: true });
  }
}

/**
 * The confirm in words (what comes back, what is lost; and, when this device could not name its own root, that it
 * cannot check the phrase is its own): resolves true only for "Start over".
 * @param {Function} t
 * @param {{known?: boolean}} [o]
 */
export function confirmStartOver(t, { known = true } = {}) {
  const body = known ? t('circle.start_over.confirm_body') : `${t('circle.start_over.confirm_body')}\n\n${t('circle.start_over.confirm_unknown')}`;
  return new Promise((resolve) => {
    Alert.alert(t('circle.start_over.confirm_title'), body, [
      { text: t('circle.start_over.confirm_no'), style: 'cancel', onPress: () => resolve(false) },
      { text: t('circle.start_over.confirm_yes'), style: 'destructive', onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) });
  });
}

/** The one tap at the start before a removal of everything clears (a mark alone clears nothing): true for "remove". */
export function confirmRemoveAtStart(t) {
  return new Promise((resolve) => {
    Alert.alert(t('circle.remove_everything.confirm_title'), t('circle.remove_everything.at_start'), [
      { text: t('circle.remove_everything.confirm_no'), style: 'cancel', onPress: () => resolve(false) },
      { text: t('circle.remove_everything.confirm_yes'), style: 'destructive', onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) });
  });
}

/** Cancel on a start-over cut short AFTER the clear: this device starts as a new identity. True only for that. */
export function confirmCancelCleared(t) {
  return new Promise((resolve) => {
    Alert.alert(t('circle.start_over.cancel_cleared_title'), t('circle.start_over.cancel_cleared_body'), [
      { text: t('circle.start_over.cancel_cleared_no'), style: 'cancel', onPress: () => resolve(false) },
      { text: t('circle.start_over.cancel_cleared_yes'), style: 'destructive', onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) });
  });
}
