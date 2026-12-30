/**
 * Media mobile twin (2026-07) — the RN media input for the sealed
 * media path (plans/NOTE-media-and-streaming.md: "pickAndResize as the
 * file input").
 *
 * Two seams, both consumed by hostOps' composition of the shared
 * `embed-file` builtin (apps/basis/src/core/localBuiltins.js →
 * handlers/mediaEmbed.js):
 *
 *   openMediaFilePicker()   — `openFilePicker`-shaped: opens the RN
 *     image picker (`@onderling/react-native/picker` pickAndResize) and
 *     returns a File-like the shared handler already understands.
 *     pickAndResize resizes + thumbnails ON ITS OWN SIDE (JPEG,
 *     preset-bounded), so RN needs NO real encodeImage seam — the
 *     picked object carries {mime, dataB64, width, height, thumbnail}
 *     ready-made.  `dataB64` rides the File-like because Hermes has no
 *     FileReader/arrayBuffer; mediaEmbed's `fileToBytes` handles it.
 *
 *   encodePickedImage(file) — the identity-shaped `encodeImage`
 *     adapter.  Verified against mediaEmbed's input handling: WITHOUT
 *     an encodeImage, only `fileToBytes(picked)` runs and the picker's
 *     width/height/thumbnail are DROPPED (media = {mime} only).  This
 *     adapter re-emits the already-encoded fields in exactly the shape
 *     the web canvas encoder produces ({mime, dataB64, width, height,
 *     thumbnail: data-URL}), so mediaEmbed seals the pre-made thumbnail
 *     into the manifest line and stamps the dims on the media item —
 *     no re-encode, no canvas.  For files that carry only dataB64
 *     (the generic document picker) it degrades to {mime, dataB64} —
 *     byte-identical to the raw fileToBytes path (raw upload, no thumb,
 *     placeholder chip — same as web's "without an encoder" case).
 *
 * The picker substrate stays generic; this module is the chat-shell
 * contract translation (same placement argument as filePicker.js).
 */
import { pickAndResize, pickOneDocument, resizeImageAt, DELIVERABLE_PRESET } from '@onderling/react-native/picker';
import { PICKABLE_MIMES, PICKABLE_IMAGE_MIMES } from '../../../basis/src/v2/attachmentEncoder.js';
import { FAN_FILE_MAX_BYTES } from '../../../basis/src/v2/circleMediaFan.js';

/** Preset for chat media: 1280px JPEG + ~120px thumbnail, encoded down to the circle's file cap (a media embed goes
 *  into a circle, where every member gets a copy; the fan bucket refuses more). */
export const MEDIA_PRESET = Object.freeze({ ...DELIVERABLE_PRESET, maxBytes: FAN_FILE_MAX_BYTES });

/**
 * PickedImage ({mime, width, height, dataB64, bytes, thumbnail}) →
 * the File-like shape the shared embed-file/mediaEmbed path expects.
 * Returns null for a cancel/empty pick (→ t('embed-file.pick_cancelled')).
 */
export function pickedImageToFile(picked) {
  if (!picked || typeof picked.dataB64 !== 'string' || picked.dataB64.length === 0) return null;
  return {
    name:      picked.name ?? `photo-${Date.now()}.jpg`,
    type:      picked.mime,          // createFileEmbed reads `type || mime`
    mime:      picked.mime,
    size:      picked.bytes,
    dataB64:   picked.dataB64,       // fileToBytes' RN branch (no FileReader on Hermes)
    width:     picked.width,
    height:    picked.height,
    thumbnail: picked.thumbnail,     // data-URL, already ~120px JPEG
  };
}

/**
 * The RN media input — `openFilePicker`-shaped over pickAndResize.
 * One image from the photo library (or camera via `mode`), resized +
 * thumbnailed by the picker itself.  Null on cancel.
 *
 * @param {object} [opts]
 * @param {'library'|'camera'} [opts.mode='library']
 * @param {function} [opts._pick]   inject a pickAndResize stub for tests
 * @returns {Promise<object|null>}  File-like (see pickedImageToFile)
 */
export async function openMediaFilePicker({ mode = 'library', _pick } = {}) {
  const pick = _pick ?? pickAndResize;
  const picked = await pick({ mode, preset: MEDIA_PRESET, max: 1 });
  const first = Array.isArray(picked) ? picked[0] : picked;
  return pickedImageToFile(first ?? null);
}

/**
 * Identity-shaped `encodeImage` for RN (see module doc).  Sync-safe:
 * mediaEmbed awaits the result either way; a null return sends the
 * handler down its raw fileToBytes path.
 */
export function encodePickedImage(file) {
  if (!file || typeof file.dataB64 !== 'string' || file.dataB64.length === 0) return null;
  const enc = { mime: file.mime ?? file.type, dataB64: file.dataB64 };
  if (file.width  != null) enc.width  = file.width;
  if (file.height != null) enc.height = file.height;
  if (typeof file.thumbnail === 'string' && file.thumbnail !== '') enc.thumbnail = file.thumbnail;
  return enc;
}

/**
 * The circle's "+ → File" on the phone: one picker (the document picker) offering what web offers, the one allowed list.
 * A PDF, a song, a voice note or a text file goes as its bytes; a picture is resized from its uri to the circle's file
 * cap first, as a library pick is (a HEIC or GIF leaves as a JPEG still), and keeps the name it was picked as. The
 * shared step refuses, in words, whatever the list does not hold. Null on cancel.
 *
 * @param {object} [opts]
 * @param {function} [opts._pickDoc]  inject a pickOneDocument stub for tests
 * @param {function} [opts._resize]   inject a resizeImageAt stub for tests
 */
export async function openCircleFilePicker({ _pickDoc, _resize } = {}) {
  const pickDoc = _pickDoc ?? pickOneDocument;
  const resize = _resize ?? resizeImageAt;
  const picked = await pickDoc({ type: [...PICKABLE_MIMES] });
  if (!picked) return null;
  if (PICKABLE_IMAGE_MIMES.has(picked.mime) && picked.uri) {
    const img = await resize(picked.uri, MEDIA_PRESET);
    return pickedImageToFile({ ...img, name: picked.name });
  }
  return { name: picked.name, type: picked.mime, mime: picked.mime, size: picked.bytes, dataB64: picked.dataB64 };
}
