#!/usr/bin/env node
/**
 * lint-android-release-surface — what a phone build a person installs may connect over and ask for.
 *
 * Two rules, for Google Play's data-safety form and for the person (ledger L2031):
 *
 * 1. NO PLAIN TEXT IN A BUILD THAT SHIPS. A build signed with the release key takes the strict network security config
 *    (`res/xml/network_security_config.xml`: no cleartext to any host). The manifest names the config by a placeholder,
 *    and build.gradle fills it: the strict one when `ONDERLING_RELEASE_KEYSTORE` is set, the open one
 *    (`network_security_config_open.xml`) for dev and walk builds, whose relay runs on the laptop at ws://. Red when the
 *    strict file allows cleartext anywhere, when the manifest names a fixed config, or when the gradle mapping is gone.
 *
 * 2. NO DANGEROUS PERMISSION NOBODY DECLARED. Every permission the app's own manifest asks for is on the list below,
 *    with why; storage only up to Android 12 (maxSdkVersion ≤ 32), and draw-over-apps and the microphone only as
 *    removed. When the phone app's node_modules are installed, the libraries' manifests are read too: a dangerous
 *    permission a library merges in must be on the list or removed in the app's manifest. Without node_modules (a bare
 *    CI checkout) that part is skipped and the line says so.
 *
 * Read-only; exit 1 on red.
 */
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const APP = path.join(ROOT, 'apps/basis-mobile');
const MAIN = path.join(APP, 'android/app/src/main');

/** Permissions the app may hold, with why. `maxSdk`: only up to that API level. */
export const ALLOWED = Object.freeze({
  'android.permission.INTERNET': 'every connection',
  'android.permission.VIBRATE': 'a notice that buzzes',
  'android.permission.WAKE_LOCK': 'finishing a send while the screen goes off',
  'android.permission.CAMERA': 'scanning QR codes (contact cards, invitations) and taking a picture to post',
  'android.permission.READ_EXTERNAL_STORAGE': { maxSdk: 32, why: 'the photo library up to Android 12 (expo-image-picker)' },
  'android.permission.WRITE_EXTERNAL_STORAGE': { maxSdk: 32, why: 'the photo library up to Android 12, a picture below Android 10 (expo-image-picker)' },
  'android.permission.RECEIVE_BOOT_COMPLETED': 'background fetch resumes after a restart (expo-background-fetch)',
  'android.permission.USE_BIOMETRIC': "the phone's own lock before the recovery words show (expo-local-authentication)",
  'android.permission.USE_FINGERPRINT': "the same, on older phones (expo-local-authentication)",
  'android.permission.ACCESS_NETWORK_STATE': 'knowing whether the phone is online (netinfo)',
  'android.permission.ACCESS_WIFI_STATE': 'the same (netinfo)',
});

/** Permissions the app's manifest must REMOVE (a library merges them in; nothing in Basis uses them). */
export const REMOVED = Object.freeze({
  'android.permission.SYSTEM_ALERT_WINDOW': "React Native's dev menu, a debug build's alone",
  'android.permission.RECORD_AUDIO': "expo-camera's video recording; Basis records none",
});

/** Android's dangerous and special permissions: one a library merges in must be ALLOWED or REMOVED. */
export const DANGEROUS = Object.freeze([
  'CAMERA', 'RECORD_AUDIO', 'ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION', 'ACCESS_BACKGROUND_LOCATION',
  'READ_CONTACTS', 'WRITE_CONTACTS', 'GET_ACCOUNTS', 'READ_CALENDAR', 'WRITE_CALENDAR', 'READ_PHONE_STATE',
  'READ_PHONE_NUMBERS', 'CALL_PHONE', 'READ_CALL_LOG', 'WRITE_CALL_LOG', 'READ_SMS', 'SEND_SMS', 'RECEIVE_SMS',
  'READ_EXTERNAL_STORAGE', 'WRITE_EXTERNAL_STORAGE', 'MANAGE_EXTERNAL_STORAGE', 'READ_MEDIA_IMAGES', 'READ_MEDIA_VIDEO',
  'READ_MEDIA_AUDIO', 'BODY_SENSORS', 'ACTIVITY_RECOGNITION', 'POST_NOTIFICATIONS', 'BLUETOOTH_SCAN',
  'BLUETOOTH_CONNECT', 'BLUETOOTH_ADVERTISE', 'NEARBY_WIFI_DEVICES', 'SYSTEM_ALERT_WINDOW', 'REQUEST_INSTALL_PACKAGES',
  'QUERY_ALL_PACKAGES',
].map((p) => `android.permission.${p}`));

/** The <uses-permission> elements of a manifest: name, maxSdkVersion, tools:node. */
export function permissionsIn(xml) {
  const out = [];
  for (const m of String(xml).replace(/<!--[\s\S]*?-->/g, '').matchAll(/<uses-permission\b([^>]*?)\/?>/g)) {
    const attr = (n) => m[1].match(new RegExp(`${n}\\s*=\\s*"([^"]*)"`))?.[1] ?? null;
    out.push({ name: attr('android:name'), maxSdk: attr('android:maxSdkVersion'), node: attr('tools:node') });
  }
  return out;
}

/** Rule 1 over the three texts. @returns {string[]} red lines */
export function judgeCleartext({ strictXml, manifestXml, gradle }) {
  const red = [];
  const strict = String(strictXml).replace(/<!--[\s\S]*?-->/g, '');
  if (/cleartextTrafficPermitted\s*=\s*"true"/.test(strict)) red.push('res/xml/network_security_config.xml allows cleartext: the config of a build that ships allows none');
  if (!/<base-config\b[^>]*cleartextTrafficPermitted\s*=\s*"false"/.test(strict)) red.push('res/xml/network_security_config.xml: its base-config must say cleartextTrafficPermitted="false"');
  if (!/android:networkSecurityConfig\s*=\s*"\$\{networkSecurityConfig\}"/.test(manifestXml)) red.push('AndroidManifest.xml: android:networkSecurityConfig must be "${networkSecurityConfig}" (build.gradle picks the strict config for a release-key build)');
  if (!/networkSecurityConfig:\s*System\.getenv\('ONDERLING_RELEASE_KEYSTORE'\)\s*\?\s*'@xml\/network_security_config'\s*:/.test(gradle)) red.push("android/app/build.gradle: the release build type must map ONDERLING_RELEASE_KEYSTORE to '@xml/network_security_config'");
  return red;
}

/** Rule 2 over the app's manifest and the libraries' (name → xml). @returns {string[]} red lines */
export function judgePermissions({ manifestXml, libraries = new Map() }) {
  const red = [];
  const own = permissionsIn(manifestXml);
  const ownByName = new Map(own.map((p) => [p.name, p]));
  for (const p of own) {
    if (REMOVED[p.name]) {
      if (p.node !== 'remove') red.push(`AndroidManifest.xml: ${p.name} must be declared tools:node="remove" (${REMOVED[p.name]})`);
      continue;
    }
    const rule = ALLOWED[p.name];
    if (!rule) { red.push(`AndroidManifest.xml asks for ${p.name}, which is not on lint-android-release-surface's list: add it there with why, or remove it`); continue; }
    if (typeof rule === 'object' && !(p.maxSdk && Number(p.maxSdk) <= rule.maxSdk)) red.push(`AndroidManifest.xml: ${p.name} only up to API ${rule.maxSdk} (android:maxSdkVersion="${rule.maxSdk}"), for ${rule.why}`);
  }
  for (const name of Object.keys(REMOVED)) if (ownByName.get(name)?.node !== 'remove') red.push(`AndroidManifest.xml: declare ${name} with tools:node="remove" (${REMOVED[name]})`);
  for (const [lib, xml] of libraries) {
    for (const p of permissionsIn(xml)) {
      if (!DANGEROUS.includes(p.name)) continue;
      const mine = ownByName.get(p.name);
      if (mine?.node === 'remove' || mine?.node === 'replace') continue;
      if (!ALLOWED[p.name]) red.push(`${lib} merges in ${p.name}: put it on lint-android-release-surface's list with why, or remove it in AndroidManifest.xml (tools:node="remove")`);
      else if (typeof ALLOWED[p.name] === 'object') red.push(`${lib} merges in ${p.name} uncapped: replace it in AndroidManifest.xml with android:maxSdkVersion (tools:node="replace")`);
    }
  }
  return red;
}

/** The manifests of the phone app's dependencies that ship Android code, or null when node_modules is absent. */
function libraryManifests() {
  const nm = path.join(APP, 'node_modules');
  if (!existsSync(nm)) return null;
  const pkg = JSON.parse(readFileSync(path.join(APP, 'package.json'), 'utf8'));
  const out = new Map();
  for (const dep of Object.keys(pkg.dependencies ?? {})) {
    const f = path.join(nm, dep, 'android/src/main/AndroidManifest.xml');
    if (existsSync(f)) out.set(dep, readFileSync(f, 'utf8'));
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const manifestXml = readFileSync(path.join(MAIN, 'AndroidManifest.xml'), 'utf8');
  const libs = libraryManifests();
  const red = [
    ...judgeCleartext({
      strictXml: readFileSync(path.join(MAIN, 'res/xml/network_security_config.xml'), 'utf8'),
      manifestXml,
      gradle: readFileSync(path.join(APP, 'android/app/build.gradle'), 'utf8'),
    }),
    ...judgePermissions({ manifestXml, libraries: libs ?? new Map() }),
  ];
  if (red.length) {
    console.error(`lint-android-release-surface: ${red.length} problem(s)\n  ${red.join('\n  ')}`);
    process.exit(1);
  }
  console.log(`lint-android-release-surface: a release-key build allows no cleartext; every permission is declared${libs ? ` (${libs.size} library manifests read)` : ' (library manifests skipped: no node_modules in apps/basis-mobile)'}`);
}
