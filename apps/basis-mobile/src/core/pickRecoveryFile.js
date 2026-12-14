/**
 * The phone's recovery-file picker: the system document picker, the chosen file read as text. ONE picker for every
 * door that takes the file (the recovery file's load, the restore wizard's optional file in its phrase step), passed
 * in as `onPickFile` so the shared wizards stay free of expo modules.
 * @returns {Promise<{text: string, name: string|null}|null>}  null when the person picked nothing
 */
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';

export async function pickRecoveryFile() {
  const r = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'text/plain', '*/*'], copyToCacheDirectory: true });
  const asset = r?.assets?.[0];
  if (r?.canceled || !asset?.uri) return null;
  return { text: await FileSystem.readAsStringAsync(asset.uri), name: asset.name ?? null };
}
