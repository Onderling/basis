/**
 * mediaType — what a picture IS, read from its first bytes, never from the type its sender names.
 *
 * Bytes another person sent (a media thumbnail, a full picture, a profile picture, a toolbox's shop picture) carry a
 * type the sender wrote. Made into a blob URL in this page's origin with that type, an HTML page or an SVG with a
 * script would run as a page of this app when the picture is opened in a tab of its own. So the type of anything a
 * door turns into a URL comes from here: jpeg, png or webp by their magic numbers (what a sealed picture is encoded
 * as, `ALLOWED_MIMES`), and everything else is `application/octet-stream`, which a browser never runs. Never svg.
 */

/** The picture type of `bytes` by its first bytes: 'image/jpeg' · 'image/png' · 'image/webp', or null. */
export function imageMime(bytes) {
  const b = bytes;
  if (!b || typeof b.length !== 'number') return null;
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png';
  if (b.length >= 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') return 'image/webp';
  return null;
}

/** The type to give a blob or data URL made from someone's picture bytes: the sniffed picture type, else octet-stream. */
export function pictureBlobType(bytes) {
  return imageMime(bytes) ?? 'application/octet-stream';
}
