/**
 * EVERY QR CODE IS DRAWN THROUGH THE ONE PAINTER OF ITS SHELL, so every code says when a camera may miss it (Frits
 * 2026-12-23: the codes were too dense). The web draws with `src/web/paintQr.js`, the phone with
 * `screens/v2/QrWithNote.js`; both ask the shared `qrFit`. A screen that loads the `qrcode` library itself, or the
 * phone's bare `QrCodeView`, draws a code that never says so: that is what this refuses.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BASIS = path.resolve(HERE, '../..');
const MOBILE = path.resolve(BASIS, '../basis-mobile/src');

function jsFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (name === 'node_modules') continue;
    if (statSync(p).isDirectory()) out.push(...jsFiles(p));
    else if (/\.(js|jsx|mjs)$/.test(name)) out.push(p);
  }
  return out;
}

describe('one QR painter per shell', () => {
  it('web: only paintQr.js loads the qrcode library', () => {
    const offenders = [...jsFiles(path.join(BASIS, 'src')), ...jsFiles(path.join(BASIS, 'web'))]
      .filter((f) => !f.endsWith(path.join('src', 'web', 'paintQr.js')))
      .filter((f) => /import\(\s*['"]qrcode['"]\s*\)|from\s+['"]qrcode['"]/.test(readFileSync(f, 'utf8')))
      .map((f) => path.relative(BASIS, f));
    expect(offenders, 'draw the code with paintQr (src/web/paintQr.js), which says when a camera may miss it').toEqual([]);
  });

  it('phone: only QrWithNote.js uses the bare QrCodeView', () => {
    const offenders = jsFiles(MOBILE)
      .filter((f) => !f.endsWith(path.join('screens', 'v2', 'QrWithNote.js')))
      .filter((f) => /qr\/view['"]|<QrCodeView\b/.test(readFileSync(f, 'utf8')))
      .map((f) => path.relative(MOBILE, f));
    expect(offenders, 'show the code with QrWithNote (screens/v2/QrWithNote.js), which says when a camera may miss it').toEqual([]);
  });
});
