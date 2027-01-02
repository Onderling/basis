/**
 * WHAT A CIRCLE FILE IS, decided once for both shells: the icon it wears and the word (through t()) a card shows for it.
 * The types are the one allowed list's (pinboard's ALLOWED_MIMES); anything else is a plain "File".
 */

import { ALLOWED_MIMES } from './attachmentEncoder.js';
import { formatFileSize } from '@onderling-app/folio/browser';   // the one size format

/**
 * THE RECEIVER DECIDES HOW A FILE OPENS, never the poster: the mime on a post is what its poster declared, and a poster
 * can skip the sender's list. A blob or data URL opens in Basis's own origin, so a declared text/html or image/svg+xml
 * would run script as Basis. Outside the one allowed list a file is application/octet-stream: a download, never
 * rendered. Every opener (web's lightbox, the phone's) asks this before it makes a URL.
 * @param {string|undefined} mime  as the post declares it
 * @returns {string}
 */
export function openableMime(mime) {
  const m = typeof mime === 'string' ? mime.toLowerCase().split(';')[0].trim() : '';
  return ALLOWED_MIMES.has(m) ? m : 'application/octet-stream';
}

/** The extension each allowed type is saved with, so the phone's own viewer knows what it holds. */
const EXTENSIONS = Object.freeze({
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf', 'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/ogg': 'ogg', 'audio/opus': 'opus', 'text/plain': 'txt',
});

/**
 * THE TYPE AND THE NAME A FILE OPENS WITH: the receiver's type (openableMime) and a plain name from the caption, its
 * own extension replaced by the one that type is saved with. A type outside the list keeps no extension at all, so a
 * poster's "page.html" never reaches a viewer as a page.
 * @param {{mime?: string, caption?: string}} f
 * @returns {{mime: string, name: string}}
 */
export function openableFile({ mime, caption } = {}) {
  const type = openableMime(mime);
  const ext = EXTENSIONS[type];
  let base = String(caption ?? '').trim();
  if (ext && base.toLowerCase().endsWith(`.${ext}`)) base = base.slice(0, -(ext.length + 1));
  base = base.replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'file';
  return { mime: type, name: ext ? `${base}.${ext}` : base };
}

const KINDS = Object.freeze({
  picture: Object.freeze({ kind: 'picture', icon: '📷', key: 'media.kind.picture' }),
  pdf:     Object.freeze({ kind: 'pdf',     icon: '📄', key: 'media.kind.pdf' }),
  audio:   Object.freeze({ kind: 'audio',   icon: '🎵', key: 'media.kind.audio' }),
  text:    Object.freeze({ kind: 'text',    icon: '📝', key: 'media.kind.text' }),
  file:    Object.freeze({ kind: 'file',    icon: '📎', key: 'media.kind.file' }),
});

/**
 * @param {string|undefined} mime
 * @returns {{kind: string, icon: string, key: string}}
 */
export function fileKindOf(mime) {
  const m = typeof mime === 'string' ? mime.toLowerCase() : '';
  if (m.startsWith('image/')) return KINDS.picture;
  if (m === 'application/pdf') return KINDS.pdf;
  if (m.startsWith('audio/')) return KINDS.audio;
  if (m === 'text/plain') return KINDS.text;
  return KINDS.file;
}

/**
 * THE LINE A FILE IN A CONTACT THREAD READS, for both shells: the icon and the kind word the circle's file line uses,
 * the name, and the size in the one format (B, KB, MB: folio's `formatFileSize`, so a 69-byte file reads "69 B", never
 * "0 KB"). A size the turn does not carry is said as nothing.
 * @param {{name?: string, mime?: string, size?: number}} file
 * @returns {{icon: string, name: string, kindKey: string, size: string}}
 */
export function fileLineOf({ name, mime, size } = {}) {
  const kind = fileKindOf(mime);
  return { icon: kind.icon, name: typeof name === 'string' ? name : '', kindKey: kind.key, size: Number.isFinite(size) ? formatFileSize(size) : '' };
}
