// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * FITNESS: the web page names its icon, and every icon it names ships.
 *
 * The browser tab, a phone's home screen ("add to home screen") and an installed web app each read their own link in
 * the page head. The files live in web/public, which vite copies into the build as they are; the links are relative,
 * so the page works under whatever path it is served from. A link to a file that is not there shows the browser's
 * blank page icon, and nothing else fails.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.join(here, '..', '..', 'web');
const html = readFileSync(path.join(web, 'index.html'), 'utf-8');
const pub = (rel) => path.join(web, 'public', rel);

const linkHref = (rel) => html.match(new RegExp(`<link rel="${rel}" href="\\./([^"]+)"`))?.[1];

describe('the web icon', () => {
  it('the page links a tab icon, a home-screen icon and a manifest, relative, each a shipped file', () => {
    for (const rel of ['icon', 'apple-touch-icon', 'manifest']) {
      const href = linkHref(rel);
      expect(href, `<link rel="${rel}" href="./…">`).toBeTruthy();
      expect(existsSync(pub(href)), `web/public/${href}`).toBe(true);
    }
  });

  it('every icon the manifest names ships', () => {
    const manifest = JSON.parse(readFileSync(pub(linkHref('manifest')), 'utf-8'));
    expect(manifest.name).toBe('Basis');
    expect(manifest.icons.length).toBeGreaterThan(0);
    for (const icon of manifest.icons) {
      expect(icon.src.startsWith('/'), `${icon.src} is relative`).toBe(false);
      expect(existsSync(pub(icon.src)), `web/public/${icon.src}`).toBe(true);
    }
  });
});
