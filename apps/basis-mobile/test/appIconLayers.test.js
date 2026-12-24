// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * FITNESS: the phone app's icon is the disc with the line low in it, in every form Android asks for.
 *
 * Android 8 and later draws the launcher icon from two layers (a plate the phone cuts to its own shape, and the disc
 * on it) and, from Android 13, a one-colour layer it tints for themed icons. Older launchers take the ready-made
 * pictures in mipmap-<density>/. The notification bar takes a separate flat shape. Every name a layer file points to
 * must exist, or the build falls back to a picture nobody chose. The web icon (apps/basis/web/public/favicon.svg) is
 * the same picture in the same two colours: the agreement is pinned here, so a change to one is a change to both.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const res = path.join(here, '..', 'android', 'app', 'src', 'main', 'res');
const manifest = readFileSync(path.join(here, '..', 'android', 'app', 'src', 'main', 'AndroidManifest.xml'), 'utf-8');
const read = (rel) => readFileSync(path.join(res, rel), 'utf-8');

const PLATE = '#131313';
const DISC = '#F5F5F5';

describe('the phone app icon', () => {
  it('the launcher and its round form are adaptive icons with a plate, the disc and a one-colour layer', () => {
    for (const name of ['ic_launcher', 'ic_launcher_round']) {
      const xml = read(`mipmap-anydpi-v26/${name}.xml`);
      expect(xml).toMatch(/<background android:drawable="@color\/ic_launcher_plate"\/>/);
      expect(xml).toMatch(/<foreground android:drawable="@drawable\/ic_launcher_foreground"\/>/);
      expect(xml).toMatch(/<monochrome android:drawable="@drawable\/ic_launcher_monochrome"\/>/);
    }
    expect(read('values/colors.xml')).toMatch(new RegExp(`<color name="ic_launcher_plate">${PLATE}</color>`, 'i'));
    expect(read('drawable/ic_launcher_foreground.xml')).toMatch(new RegExp(`fillColor="${DISC}"`, 'i'));
    expect(read('drawable/ic_launcher_foreground.xml')).toMatch(new RegExp(`fillColor="${PLATE}"`, 'i'));
    expect(existsSync(path.join(res, 'drawable', 'ic_launcher_monochrome.xml'))).toBe(true);
  });

  it('every density keeps a ready-made picture for launchers older than Android 8', () => {
    for (const d of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
      for (const name of ['ic_launcher', 'ic_launcher_round']) {
        expect(existsSync(path.join(res, `mipmap-${d}`, `${name}.webp`)), `mipmap-${d}/${name}.webp`).toBe(true);
      }
    }
    const application = manifest.match(/<application\b[^>]*>/)?.[0] ?? '';
    expect(application).toMatch(/android:icon="@mipmap\/ic_launcher"/);
    expect(application).toMatch(/android:roundIcon="@mipmap\/ic_launcher_round"/);
  });

  it('the notification bar has its own flat shape, named where expo-notifications reads it', () => {
    const ref = manifest.match(/expo\.modules\.notifications\.default_notification_icon" android:resource="@drawable\/([a-z_]+)"/)?.[1];
    expect(ref, 'the default_notification_icon meta-data').toBeTruthy();
    const xml = read(`drawable/${ref}.xml`);
    expect(xml).toMatch(/<vector\b/);
    // one colour only: the phone tints it
    expect(new Set(xml.match(/fillColor="#[0-9A-Fa-f]{6}"/g))).toEqual(new Set(['fillColor="#FFFFFF"']));
  });

  it('the web icon is the same picture in the same two colours', () => {
    const web = readFileSync(path.join(here, '..', '..', 'basis', 'web', 'public', 'favicon.svg'), 'utf-8');
    expect(web.toLowerCase()).toContain(`fill="${DISC.toLowerCase()}"`);
    expect(web.toLowerCase()).toContain(`fill="${PLATE.toLowerCase()}"`);
  });
});
