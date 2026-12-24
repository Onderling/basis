/**
 * Mobile file-save adapter for Bundle F.
 *
 * Wraps `expo-file-system` to write base64-encoded blobs to the
 * app's `documentDirectory`.  Used by `buttonSpecials.downloadFile`
 * when a list-item carries an inline `embed.snapshot.dataB64`.
 *
 * V1 caveats:
 *   - Saves to `documentDirectory` only (app-internal; user can
 *     access via a separate Files-app step on Android).  A circle file
 *     OPENS in another app through ACTION_VIEW (openFileWithPhone below).
 *   - Returns the saved URI so the caller can show it in the bot
 *     bubble (matches web's "saved as <name>" UX).
 *   - No name collision handling — overwrites silently.  Names
 *     include a timestamp suffix to make collisions unlikely.
 *
 * Why a dedicated module?  Keeps the expo-file-system import
 * narrow + makes the save semantics swappable when share-sheet
 * lands (caller stays the same).
 */
import * as FileSystem from 'expo-file-system';
import * as IntentLauncher from 'expo-intent-launcher';
import { localFileStamp } from '../../../basis/src/v2/localFileStamp.js';   // the person's own clock, shared with every shell

/**
 * Sanitise + stamp a filename so saves don't collide.  Replaces
 * filesystem-unsafe chars with `_`; appends a `-YYYY-MM-DDTHH-MM-SS`
 * stamp before the extension.
 */
function stampedName(originalName) {
  const name = String(originalName ?? 'file').replace(/[^A-Za-z0-9._-]/g, '_');
  const stamp = localFileStamp();
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return `${name}-${stamp}`;
  return `${name.slice(0, dot)}-${stamp}${name.slice(dot)}`;
}

/**
 * Save a base64 blob to the app's documentDirectory.
 *
 * @param {object} args
 * @param {string} args.dataB64    base64 (no `data:...;base64,` prefix)
 * @param {string} args.name       human-readable filename hint
 * @returns {Promise<{ok: true, uri: string, name: string} | {ok: false, error: string}>}
 */
export async function saveBase64File({ dataB64, name }) {
  if (!dataB64 || typeof dataB64 !== 'string') {
    return { ok: false, error: 'no data to save' };
  }
  if (!FileSystem?.documentDirectory) {
    return { ok: false, error: 'documentDirectory unavailable' };
  }
  const finalName = stampedName(name ?? 'download');
  const uri       = `${FileSystem.documentDirectory}${finalName}`;
  try {
    await FileSystem.writeAsStringAsync(uri, dataB64, {
      encoding: FileSystem.EncodingType?.Base64 ?? 'base64',
    });
    return { ok: true, uri, name: finalName };
  } catch (err) {
    return { ok: false, error: err?.message ?? String(err) };
  }
}

/**
 * Save a file WHERE THE PERSON CHOOSES: Android's folder picker (the Storage Access Framework), then the file made
 * there with its name and type, then the bytes. The twin of web's Download link — the app-private directory above is
 * no answer for a file a person wants to keep or open, they cannot reach it. A closed picker is `not-chosen`; a
 * platform without the picker is `no-picker` (said, never thrown).
 *
 * @param {{dataB64?: string, text?: string, name?: string, mime?: string}} file  bytes as base64, or `text` written as UTF-8
 * @param {{fs?: object}} [opts]  `fs`: expo-file-system (injectable for tests)
 * @returns {Promise<{ok: true, uri: string, name: string} | {ok: false, error: string}>}
 */
export async function saveFileToChosenPlace({ dataB64, text, name, mime } = {}, { fs = FileSystem } = {}) {
  // bytes as base64, or TEXT (the recovery file) written as UTF-8 as it is
  const asText = typeof text === 'string' && text.length > 0;
  if (!asText && (!dataB64 || typeof dataB64 !== 'string')) return { ok: false, error: 'no-data' };
  const saf = fs?.StorageAccessFramework;
  if (typeof saf?.requestDirectoryPermissionsAsync !== 'function' || typeof saf?.createFileAsync !== 'function') return { ok: false, error: 'no-picker' };
  const type = typeof mime === 'string' && mime ? mime : 'application/octet-stream';
  // the picker adds the extension its type names; a name keeps its own only when the type is unknown
  const raw = String(name ?? 'file').replace(/[\\/:*?"<>|]/g, '_');
  const dot = raw.lastIndexOf('.');
  const finalName = type !== 'application/octet-stream' && dot > 0 ? raw.slice(0, dot) : raw;
  try {
    const perm = await saf.requestDirectoryPermissionsAsync();
    if (!perm?.granted || !perm.directoryUri) return { ok: false, error: 'not-chosen' };
    const uri = await saf.createFileAsync(perm.directoryUri, finalName, type);
    if (asText) await fs.writeAsStringAsync(uri, text, { encoding: fs.EncodingType?.UTF8 ?? 'utf8' });
    else await fs.writeAsStringAsync(uri, dataB64, { encoding: fs.EncodingType?.Base64 ?? 'base64' });
    return { ok: true, uri, name: finalName };
  } catch (err) {
    return { ok: false, error: err?.message ?? String(err) };
  }
}

/** The words for what a save answered: kept (and where), or why not; the person closing the picker says nothing. */
export function fileSaveWords(r) {
  if (r?.ok) return { key: 'circle.fileShare.saved', params: { name: r.name ?? '' } };
  if (r?.error === 'not-chosen') return null;
  return { key: 'circle.fileShare.save_failed', params: { error: r?.error ?? '' } };
}

/** Android's FLAG_GRANT_READ_URI_PERMISSION: the viewer may read this one file, and nothing else of the app's. */
const GRANT_READ = 1;

/**
 * OPEN A CIRCLE FILE IN THE PHONE'S OWN VIEWER (a PDF reader, a music player): the bytes are written to the app's
 * cache under the name the shared side chose (readCircleCardFile: the receiver's type, its extension), then opened
 * with Android's VIEW intent on a content URI that grants the viewer read access to that file only. It is an OPEN,
 * never a send: no share sheet, so no tap away from a private circle file reaching a chat or a mail. A phone with no
 * app for the type (or no intent launcher) says `no-viewer`; nothing is thrown.
 *
 * @param {{dataB64?: string, mime?: string, name?: string}} file  from readCircleCardFile
 * @param {{fs?: object, intent?: object}} [opts]  expo-file-system and expo-intent-launcher (injectable for tests)
 * @returns {Promise<{ok: true, uri: string} | {ok: false, error: string}>}
 */
export async function openFileWithPhone({ dataB64, mime, name } = {}, { fs = FileSystem, intent = IntentLauncher } = {}) {
  if (!dataB64 || typeof dataB64 !== 'string') return { ok: false, error: 'no-data' };
  if (typeof intent?.startActivityAsync !== 'function' || typeof fs?.getContentUriAsync !== 'function' || !fs?.cacheDirectory) {
    return { ok: false, error: 'no-viewer' };
  }
  const dir = circleFileCopies(fs);
  const uri = `${dir}${String(name || 'file').replace(/[\\/:*?"<>|]/g, '_')}`;
  let written = false;
  try {
    try { await fs.makeDirectoryAsync?.(dir, { intermediates: true }); } catch { /* already there */ }
    await fs.writeAsStringAsync(uri, dataB64, { encoding: fs.EncodingType?.Base64 ?? 'base64' });
    written = true;
    const data = await fs.getContentUriAsync(uri);
    // resolves when the viewer RETURNS (startActivityForResult): the copy is not needed after that
    await intent.startActivityAsync('android.intent.action.VIEW', { data, type: mime || 'application/octet-stream', flags: GRANT_READ });
    return { ok: true, uri };
  } catch (err) {
    const message = err?.message ?? String(err);
    // Android has no app for this type: said in words, never turned into a send
    if (/ActivityNotFound|No Activity found/i.test(message)) return { ok: false, error: 'no-viewer' };
    return { ok: false, error: message };
  } finally {
    // a sealed circle file never stays plain on disk: the copy goes once the viewer is done (or never came)
    if (written) { try { await fs.deleteAsync?.(uri, { idempotent: true }); } catch { /* the sweep at start takes it */ } }
  }
}

/** The folder the opened copies are written to (the app's own cache). */
const circleFileCopies = (fs) => `${fs.cacheDirectory}circle-files/`;

/**
 * At start, the opened copies an earlier run left behind go: an app ended while a viewer still had a file never came
 * back to delete it. Returns whether it could look.
 * @param {{fs?: object}} [opts]
 */
export async function sweepCircleFileCopies({ fs = FileSystem } = {}) {
  if (!fs?.cacheDirectory || typeof fs.deleteAsync !== 'function') return false;
  await fs.deleteAsync(circleFileCopies(fs), { idempotent: true });
  return true;
}

/** The words for a file that did not open (it opened: nothing to say, the viewer shows it). */
export function fileOpenWords(r) {
  if (r?.ok) return null;
  const key = { 'not-here': 'media.open.not_here', 'asked': 'media.open.asked', 'no-media': 'media.no_gateway', 'no-viewer': 'media.open.no_viewer' }[r?.error] ?? 'media.open.failed';
  return { key, params: { error: r?.error ?? '' } };
}
