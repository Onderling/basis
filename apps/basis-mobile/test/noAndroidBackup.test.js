// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * FITNESS — the phone app takes no part in Android's backup or device-to-device transfer.
 *
 * Android's backup brings an app's DATA back on a fresh install (a reinstall, a new phone), never its KeyStore keys.
 * The app's data is sealed under a key the KeyStore holds, so what comes back is data without its key: the app starts
 * into "the key door holds no seed" instead of the welcome. Seen on the Samsung test phone, 2026-11-29: a reinstall
 * came up with the old data and none of its keys. A person's way back is the recovery phrase (and a pod or a recovery
 * file for the circles), never Android's copy.
 *
 * So: `allowBackup` off, `fullBackupContent` off, and extraction rules that exclude every domain from both the cloud
 * backup and the device transfer (Android 12+ still transfers device-to-device when only `allowBackup` is off).
 * The manifest under android/ is committed and is what builds; app.json says the same for a prebuild.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const main = path.join(here, '..', 'android', 'app', 'src', 'main');
const manifest = readFileSync(path.join(main, 'AndroidManifest.xml'), 'utf-8');
const application = manifest.match(/<application\b[^>]*>/)?.[0] ?? '';
const appJson = JSON.parse(readFileSync(path.join(here, '..', 'app.json'), 'utf-8'));

// every domain Android's extraction rules know; each must be excluded
const DOMAINS = ['root', 'file', 'database', 'sharedpref', 'external', 'device_root', 'device_file', 'device_database', 'device_sharedpref'];

describe('the phone app is not backed up or transferred by Android', () => {
  it('the manifest turns backup off', () => {
    expect(application, 'android:allowBackup="false" on <application>').toMatch(/android:allowBackup="false"/);
    expect(application, 'android:fullBackupContent="false" on <application>').toMatch(/android:fullBackupContent="false"/);
  });

  it('the extraction rules exclude every domain from the cloud backup AND the device transfer', () => {
    const ref = application.match(/android:dataExtractionRules="@xml\/([a-z_]+)"/)?.[1];
    expect(ref, 'android:dataExtractionRules="@xml/…" on <application>').toBeTruthy();
    const rules = readFileSync(path.join(main, 'res', 'xml', `${ref}.xml`), 'utf-8');
    for (const section of ['cloud-backup', 'device-transfer']) {
      const body = rules.match(new RegExp(`<${section}[^>]*>([\\s\\S]*?)</${section}>`))?.[1] ?? '';
      expect(body, `<${section}> present`).not.toBe('');
      expect(body, `<${section}> includes nothing`).not.toMatch(/<include\b/);
      for (const d of DOMAINS) expect(body, `<${section}> excludes domain ${d}`).toMatch(new RegExp(`<exclude\\s+domain="${d}"\\s+path="\\."\\s*/>`));
    }
  });

  it('app.json says the same, for a prebuild', () => {
    expect(appJson.expo.android.allowBackup).toBe(false);
  });
});
