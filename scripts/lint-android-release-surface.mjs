#!/usr/bin/env node
/**
 * lint-android-release-surface — what a phone build a person installs may connect over and ask for.
 *
 * Two rules, for Google Play's data-safety form and for the person (ledger L2031):
 *
 * 1. PLAIN TEXT ONLY WHILE NKN NEEDS PLAIN WS. Every build, also the one a person installs, takes one network security
 *    config (`res/xml/network_security_config.xml`). It may allow plain text for one reason only: NKN still dials its
 *    nodes at ws://<ip> (on the main network most nodes take no wss). The adapter the phone runs is
 *    `packages/transports/src/NknTransport.js` (through @onderling/secure-agent), and its `NKN_DIALS_TLS` is the one
 *    place NKN's tls is set. Red when the manifest names another config, when `NKN_DIALS_TLS` is not a plain
 *    `true`/`false`, when that file sets `tls` any other way, or when the config allows plain text while
 *    `NKN_DIALS_TLS` is true: then the allowance has no reason left.
 *
 * 2. NO DANGEROUS PERMISSION NOBODY DECLARED. Every permission the app's own manifest asks for is on the list below,
 *    with why; storage only up to Android 12 (maxSdkVersion ≤ 32), and draw-over-apps and the microphone only as
 *    removed. When the phone app's node_modules are installed, the libraries' manifests are read too: a dangerous or
 *    special permission a library merges in must be on the list or removed in the app's manifest. Without
 *    node_modules (a bare CI checkout) that part is skipped and the line says so. When a release build has been made
 *    here, its MERGED manifest is judged too (what Android really gets, the AARs' permissions included): every
 *    permission on the list, storage capped, none of the removed ones. The app has no manifest outside the main,
 *    debug and androidTest source sets: another (a flavour, `release`) would add to a build unseen.
 *
 * Read-only; exit 1 on red.
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs';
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
  // Not android.permission.*: both come from an Android library's own manifest (an AAR, not node_modules), so only the
  // merged manifest shows them (build/outputs/logs/manifest-merger-release-report.txt says where from).
  'org.onderling.basis.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION':
    "androidx.core's own signature permission, so a broadcast receiver it registers takes nothing from another app",
  'com.google.android.finsky.permission.BIND_GET_INSTALL_REFERRER_SERVICE':
    "Play's install-referrer library (com.android.installreferrer), which expo-application depends on; Basis never asks the referrer",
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
  // the special ones Play asks about on its own
  'SCHEDULE_EXACT_ALARM', 'USE_EXACT_ALARM', 'FOREGROUND_SERVICE', 'USE_FULL_SCREEN_INTENT',
  'REQUEST_IGNORE_BATTERY_OPTIMIZATIONS', 'ACCESS_MEDIA_LOCATION', 'READ_MEDIA_VISUAL_USER_SELECTED',
].map((p) => `android.permission.${p}`));

/** Dangerous or special: on the list above, or a typed foreground service (FOREGROUND_SERVICE_CAMERA, …). */
export function isDangerous(name) {
  return DANGEROUS.includes(name) || /^android\.permission\.FOREGROUND_SERVICE_[A-Z_]+$/.test(name);
}

/** The <uses-permission> elements of a manifest: name, maxSdkVersion, tools:node. */
export function permissionsIn(xml) {
  const out = [];
  for (const m of String(xml).replace(/<!--[\s\S]*?-->/g, '').matchAll(/<uses-permission\b([^>]*?)\/?>/g)) {
    const attr = (n) => m[1].match(new RegExp(`${n}\\s*=\\s*"([^"]*)"`))?.[1] ?? null;
    out.push({ name: attr('android:name'), maxSdk: attr('android:maxSdkVersion'), node: attr('tools:node') });
  }
  return out;
}

/**
 * JavaScript source with comments AND the contents of strings and template literals blanked, so only code is left:
 * `'wss://x' // y` keeps its code and drops the comment, and a `tls` in a log line or a comment does not count.
 */
export function codeOnly(src) {
  const text = String(src); let out = ''; let i = 0;
  while (i < text.length) {
    const c = text[i]; const d = text[i + 1];
    if (c === '/' && d === '/') { while (i < text.length && text[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') { const e = text.indexOf('*/', i + 2); i = e < 0 ? text.length : e + 2; out += ' '; continue; }
    if (c === '"' || c === "'" || c === '`') {
      i++;
      while (i < text.length && text[i] !== c) { if (text[i] === '\\') i++; i++; }
      i++; out += `${c}${c}`; continue;
    }
    out += c; i++;
  }
  return out;
}

/** The one form the adapter may set tls in: the constant, spread in when true. */
const TLS_FROM_CONSTANT = /NKN_DIALS_TLS\s*\?\s*\{\s*tls\s*:\s*true\s*\}\s*:\s*\{\s*\}/g;

/** NKN_DIALS_TLS's value in the adapter's source: true, false, or null when it is not a plain boolean. */
export function nknDialsTls(nknSrc) {
  const m = codeOnly(nknSrc).match(/export\s+const\s+NKN_DIALS_TLS\s*=\s*(true|false)\s*;/);
  return m ? m[1] === 'true' : null;
}

/** Rule 1 over the config, the manifest and the NKN adapter's source. @returns {string[]} red lines */
export function judgeCleartext({ configXml, manifestXml, nknSrc }) {
  const red = [];
  const config = String(configXml).replace(/<!--[\s\S]*?-->/g, '');
  if (!/android:networkSecurityConfig\s*=\s*"@xml\/network_security_config"/.test(manifestXml)) red.push('AndroidManifest.xml: android:networkSecurityConfig must be "@xml/network_security_config" (one config, pinned here)');
  if (!/<base-config\b/.test(config)) red.push('res/xml/network_security_config.xml has no base-config: say cleartextTrafficPermitted outright');
  const tls = nknDialsTls(nknSrc);
  if (tls === null) red.push('packages/transports/src/NknTransport.js: `export const NKN_DIALS_TLS = true;` or `= false;`, a plain boolean, is the one place NKN\'s tls is set');
  const elsewhere = codeOnly(nknSrc).replace(TLS_FROM_CONSTANT, '').match(/\btls\b/g);
  if (elsewhere) red.push(`packages/transports/src/NknTransport.js sets tls outside NKN_DIALS_TLS (${elsewhere.length}×): set it only as \`...(NKN_DIALS_TLS ? { tls: true } : {})\``);
  if (tls === true && /cleartextTrafficPermitted\s*=\s*"true"/.test(config)) red.push('res/xml/network_security_config.xml allows plain text, but NKN_DIALS_TLS is true: the only reason for the allowance is gone; set cleartextTrafficPermitted="false"');
  return red;
}

/** The merged manifest of a release build (what Android gets): every permission listed, capped, none removed. */
export function judgeMerged(mergedXml, label = 'the merged release manifest') {
  const red = [];
  for (const p of permissionsIn(mergedXml)) {
    if (REMOVED[p.name]) { red.push(`${label} still asks for ${p.name} (${REMOVED[p.name]}): it must be removed`); continue; }
    const rule = ALLOWED[p.name];
    if (!rule) red.push(`${label} asks for ${p.name}, which is not on lint-android-release-surface's list (the manifest-merger report says which library): add it with why, or remove it`);
    else if (typeof rule === 'object' && !(p.maxSdk && Number(p.maxSdk) <= rule.maxSdk)) red.push(`${label}: ${p.name} uncapped (only up to API ${rule.maxSdk})`);
  }
  return red;
}

/** Source sets that may hold a manifest; any other adds to a build unseen. @returns {string[]} red lines */
export function judgeSourceSets(setsWithManifest) {
  const known = new Set(['main', 'debug', 'androidTest']);
  return setsWithManifest.filter((s) => !known.has(s)).map((s) => `android/app/src/${s}/AndroidManifest.xml: a manifest outside main, debug and androidTest adds to a build unseen; put it in main (judged here) or remove it`);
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
      if (!isDangerous(p.name)) continue;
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

/** The merged manifests of a release build made here (android/app/build/intermediates/merged_manifests/release/). */
function mergedReleaseManifests() {
  const root = path.join(APP, 'android/app/build/intermediates/merged_manifests/release');
  if (!existsSync(root)) return [];
  return readdirSync(root, { recursive: true }).map(String).filter((f) => f.endsWith('AndroidManifest.xml')).map((f) => path.join(root, f));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const manifestXml = readFileSync(path.join(MAIN, 'AndroidManifest.xml'), 'utf8');
  const libs = libraryManifests();
  const sets = readdirSync(path.join(APP, 'android/app/src')).filter((d) => existsSync(path.join(APP, 'android/app/src', d, 'AndroidManifest.xml')));
  const merged = mergedReleaseManifests();
  const red = [
    ...judgeCleartext({
      configXml: readFileSync(path.join(MAIN, 'res/xml/network_security_config.xml'), 'utf8'),
      manifestXml,
      nknSrc: readFileSync(path.join(ROOT, 'packages/transports/src/NknTransport.js'), 'utf8'),
    }),
    ...judgePermissions({ manifestXml, libraries: libs ?? new Map() }),
    ...merged.flatMap((f) => judgeMerged(readFileSync(f, 'utf8'), path.relative(APP, f))),
    ...judgeSourceSets(sets),
  ];
  if (red.length) {
    console.error(`lint-android-release-surface: ${red.length} problem(s)\n  ${red.join('\n  ')}`);
    process.exit(1);
  }
  console.log(`lint-android-release-surface: plain text only while NKN needs plain ws; every permission is declared${libs ? ` (${libs.size} library manifests read)` : ' (library manifests skipped: no node_modules in apps/basis-mobile)'}${merged.length ? `; the release build's merged manifest too` : '; no release build here, so no merged manifest'}`);
}
