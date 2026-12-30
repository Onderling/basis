/**
 * PAINT A QR CODE ON THE WEB — the one painter every web screen draws its codes with. It loads the `qrcode` library
 * lazily (cold start stays small), asks the shared `qrFit` whether a camera will read the code, draws it, and says so
 * when it will not: a note under a dense code (with the ways out), the note IN PLACE of a code too big to draw (which
 * used to leave an empty square). The phone's `QrWithNote` asks the same `qrFit`.
 */
import { qrFit } from '../v2/qrFit.js';

/**
 * @param {HTMLCanvasElement} canvas  already in the document
 * @param {string} text  what the code carries
 * @param {{width?: number, margin?: number, ecl?: 'L'|'M'|'Q'|'H', t: (key: string) => string, onDrawn?: Function}} opts
 *   `onDrawn` runs after the library has drawn (a screen that sizes the canvas by CSS resets it there)
 * @returns {Promise<ReturnType<typeof qrFit>|null>} the fit, or null when the library did not load: the empty canvas
 *   is removed and the screen's own text fallback stands
 */
export async function paintQr(canvas, text, { width = 240, margin = 1, ecl = 'M', t, onDrawn } = {}) {
  let qrcode;
  try { const mod = await import('qrcode'); qrcode = mod.default ?? mod; }
  catch (err) { console.warn('[qr] qrcode lib failed to load', err); canvas.remove(); return null; }
  const fit = qrFit(qrcode, text, ecl);
  // a redraw (the contact code enlarged) replaces the note it left before, never adds a second
  if (canvas.nextElementSibling?.classList?.contains('cc-qr-note')) canvas.nextElementSibling.remove();
  if (fit.drawable) {
    qrcode.toCanvas(canvas, text, { width, margin, errorCorrectionLevel: ecl }, (err) => {
      if (err) console.warn('[qr] render failed', err);
      else onDrawn?.();
    });
  }
  if (fit.noteKey && typeof t === 'function') {
    const note = canvas.ownerDocument.createElement('p');
    note.className = 'cc-qr-note';
    note.textContent = t(fit.noteKey);
    if (fit.drawable) canvas.after(note);
    else canvas.replaceWith(note);
  }
  return fit;
}
