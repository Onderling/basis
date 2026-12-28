import { describe, it, expect } from 'vitest';
import { permissionsIn, judgeCleartext, judgePermissions, judgeMerged, judgeSourceSets, codeOnly, nknDialsTls } from './lint-android-release-surface.mjs';

const STRICT = '<network-security-config><base-config cleartextTrafficPermitted="false" /></network-security-config>';
const OPEN = '<network-security-config><base-config cleartextTrafficPermitted="true" /></network-security-config>';
const ADAPTER = (dials, opts = '...(NKN_DIALS_TLS ? { tls: true } : {})') =>
  `// a tls: true in a comment does not count\nexport const NKN_DIALS_TLS = ${dials};\nconst url = 'wss://x'; // tls: true\nconst clientOpts = { ...(seed ? { seed } : {}), ${opts} };\nlog('tls is off');`;
const NKN_WS = ADAPTER('false');
const NKN_TLS = ADAPTER('true');
const APP = (perms, cfg = 'android:networkSecurityConfig="@xml/network_security_config"') =>
  `<manifest xmlns:tools="t">${perms}<application ${cfg}/></manifest>`;
const GOOD = [
  '<uses-permission android:name="android.permission.INTERNET"/>',
  '<uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" tools:node="replace"/>',
  '<uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="32" tools:node="replace"/>',
  '<uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" tools:node="remove"/>',
  '<uses-permission android:name="android.permission.RECORD_AUDIO" tools:node="remove"/>',
].join('');

describe('lint-android-release-surface: plain text only while NKN needs plain ws', () => {
  it('is green on plain text while NKN_DIALS_TLS is false, and on no plain text with it true', () => {
    expect(judgeCleartext({ configXml: OPEN, manifestXml: APP(''), nknSrc: NKN_WS })).toEqual([]);
    expect(judgeCleartext({ configXml: STRICT, manifestXml: APP(''), nknSrc: NKN_TLS })).toEqual([]);
  });

  it('is red when plain text is allowed but NKN_DIALS_TLS is true: the reason is gone', () => {
    expect(judgeCleartext({ configXml: OPEN, manifestXml: APP(''), nknSrc: NKN_TLS }).join()).toMatch(/reason for the allowance is gone/);
  });

  it('is red on tls set any other way: an assignment, a variable, !0, a tls: false', () => {
    for (const other of ['tls: true', 'tls: useTls', 'tls: !0', 'tls: false', 'tls: NKN_DIALS_TLS']) {
      expect(judgeCleartext({ configXml: OPEN, manifestXml: APP(''), nknSrc: ADAPTER('false', other) }).join(), other).toMatch(/sets tls outside NKN_DIALS_TLS/);
    }
    const assigned = NKN_WS + '\nclientOpts.tls = true;';
    expect(judgeCleartext({ configXml: OPEN, manifestXml: APP(''), nknSrc: assigned }).join()).toMatch(/sets tls outside NKN_DIALS_TLS/);
  });

  it('is red when NKN_DIALS_TLS is not a plain boolean, or missing', () => {
    expect(judgeCleartext({ configXml: OPEN, manifestXml: APP(''), nknSrc: ADAPTER('!0') }).join()).toMatch(/plain boolean/);
    expect(judgeCleartext({ configXml: OPEN, manifestXml: APP(''), nknSrc: 'const clientOpts = {};' }).join()).toMatch(/plain boolean/);
  });

  it('reads code only: a // inside a string is not a comment, a tls in a string or a comment does not count', () => {
    expect(codeOnly("const a = 'wss://x'; const tls = 1;")).toMatch(/const tls = 1/);
    expect(codeOnly('log(`tls ${x}`); /* tls */ // tls')).not.toMatch(/tls/);
    expect(nknDialsTls("// export const NKN_DIALS_TLS = true;\nexport const NKN_DIALS_TLS = false;")).toBe(false);
  });

  it('is red when the manifest names another config, or the config has no base-config', () => {
    expect(judgeCleartext({ configXml: OPEN, manifestXml: APP('', 'android:networkSecurityConfig="@xml/other"'), nknSrc: NKN_WS }).join()).toMatch(/networkSecurityConfig/);
    expect(judgeCleartext({ configXml: '<network-security-config/>', manifestXml: APP(''), nknSrc: NKN_WS }).join()).toMatch(/no base-config/);
  });
});

describe('lint-android-release-surface: the merged manifest and the source sets', () => {
  const merged = (extra = '') => `<manifest><uses-permission android:name="android.permission.INTERNET"/><uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32"/><uses-permission android:name="com.google.android.finsky.permission.BIND_GET_INSTALL_REFERRER_SERVICE"/>${extra}</manifest>`;
  it('is green on the permissions a release build really gets', () => {
    expect(judgeMerged(merged())).toEqual([]);
  });
  it('is red on a removed one left in, an unlisted one (a special one too), and uncapped storage', () => {
    expect(judgeMerged(merged('<uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW"/>')).join()).toMatch(/must be removed/);
    expect(judgeMerged(merged('<uses-permission android:name="android.permission.FOREGROUND_SERVICE_DATA_SYNC"/>')).join()).toMatch(/FOREGROUND_SERVICE_DATA_SYNC/);
    expect(judgeMerged(merged().replace(' android:maxSdkVersion="32"', '')).join()).toMatch(/uncapped/);
  });
  it('is red on a manifest outside main, debug and androidTest', () => {
    expect(judgeSourceSets(['main', 'debug', 'androidTest'])).toEqual([]);
    expect(judgeSourceSets(['main', 'release']).join()).toMatch(/src\/release\/AndroidManifest/);
  });
});

describe('lint-android-release-surface: no dangerous permission nobody declared', () => {
  it('reads permissions, not the ones in a comment', () => {
    expect(permissionsIn('<!-- <uses-permission android:name="android.permission.CALL_PHONE"/> -->' + GOOD).map((p) => p.name))
      .not.toContain('android.permission.CALL_PHONE');
  });

  it('is green on the app as declared, with a library that merges in storage, the camera and the microphone', () => {
    const lib = '<uses-permission android:name="android.permission.CAMERA"/><uses-permission android:name="android.permission.RECORD_AUDIO"/><uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE"/>';
    expect(judgePermissions({ manifestXml: APP(GOOD), libraries: new Map([['expo-camera', lib]]) })).toEqual([]);
  });

  it('is red on a permission that is not on the list, uncapped storage, and draw-over-apps left in', () => {
    const extra = APP(GOOD + '<uses-permission android:name="android.permission.READ_CONTACTS"/>');
    expect(judgePermissions({ manifestXml: extra }).join()).toMatch(/READ_CONTACTS/);
    const uncapped = APP(GOOD.replace(' android:maxSdkVersion="32" tools:node="replace"', ''));
    expect(judgePermissions({ manifestXml: uncapped }).join()).toMatch(/READ_EXTERNAL_STORAGE only up to API 32/);
    const kept = APP(GOOD.replace('android.permission.SYSTEM_ALERT_WINDOW" tools:node="remove"', 'android.permission.SYSTEM_ALERT_WINDOW"'));
    expect(judgePermissions({ manifestXml: kept }).join()).toMatch(/SYSTEM_ALERT_WINDOW/);
  });

  it('is red on a special permission a library merges in (an exact alarm, a typed foreground service)', () => {
    for (const name of ['SCHEDULE_EXACT_ALARM', 'USE_FULL_SCREEN_INTENT', 'FOREGROUND_SERVICE_CAMERA']) {
      const lib = `<uses-permission android:name="android.permission.${name}"/>`;
      expect(judgePermissions({ manifestXml: APP(GOOD), libraries: new Map([['some-lib', lib]]) }).join(), name).toMatch(new RegExp(name));
    }
  });

  it('is red on a dangerous permission a library merges in that nobody declared', () => {
    const lib = '<uses-permission android:name="android.permission.ACCESS_FINE_LOCATION"/>';
    expect(judgePermissions({ manifestXml: APP(GOOD), libraries: new Map([['some-lib', lib]]) }).join()).toMatch(/some-lib merges in android\.permission\.ACCESS_FINE_LOCATION/);
  });
});
