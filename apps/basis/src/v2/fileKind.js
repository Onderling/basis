/**
 * WHAT A CIRCLE FILE IS, decided once for both shells: the icon it wears and the word (through t()) a card shows for it.
 * The types are the one allowed list's (pinboard's ALLOWED_MIMES); anything else is a plain "File".
 */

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
