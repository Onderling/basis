/**
 * WILL A CAMERA READ THIS CODE? One answer for every QR a shell draws (Frits 2026-12-23: the codes were too dense for
 * some screens and cameras). A QR's version is its size: version v is 17 + 4v modules a side. Past version 15 (77
 * modules) a phone camera at arm's length starts to miss, so the person showing the code is told so, with the ways
 * out: send the link, show it larger, turn the screen brighter. Past version 40 the code cannot be drawn at all
 * (add a device with many circles was such a code, and the screen drew nothing): then the screen says that instead.
 *
 * Pure: the shell passes the `qrcode` library it already loads (the web loads it lazily), so this file costs nothing
 * until a code is drawn. Both shells call it; neither decides density on its own.
 */

/** The largest version shown without the note: 77 modules a side. */
export const QR_DENSE_VERSION = 15;

/**
 * @param {{create: Function}} qrcode  the `qrcode` library (the same one react-native-qrcode-svg draws with)
 * @param {string} text  what the code carries
 * @param {'L'|'M'|'Q'|'H'} [ecl='M']  the error-correction level the shell draws at
 * @returns {{version: number|null, drawable: boolean, dense: boolean, noteKey: string|null}}
 *   `noteKey` is the line to show under (or instead of) the code, or null when none is needed
 */
export function qrFit(qrcode, text, ecl = 'M') {
  if (typeof text !== 'string' || !text) return { version: null, drawable: false, dense: false, noteKey: null };
  let version;
  try { version = qrcode.create(text, { errorCorrectionLevel: ecl }).version; }
  catch { return { version: null, drawable: false, dense: true, noteKey: 'circle.qrCode.too_big' }; }
  const dense = version > QR_DENSE_VERSION;
  return { version, drawable: true, dense, noteKey: dense ? 'circle.qrCode.dense' : null };
}
