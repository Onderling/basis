import { describe, it, expect } from 'vitest';
import { permissionsIn, judgeCleartext, judgePermissions } from './lint-android-release-surface.mjs';

const STRICT = '<network-security-config><base-config cleartextTrafficPermitted="false" /></network-security-config>';
const OPEN = '<network-security-config><base-config cleartextTrafficPermitted="true" /></network-security-config>';
const NKN_WS = "const clientOpts = seed ? { seed } : {}; // tls: true would need wss nodes";
const NKN_TLS = 'const clientOpts = { ...(seed ? { seed } : {}), tls: true };';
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
  it('is green on plain text while NKN opens without tls (a tls in a comment does not count), and on no plain text', () => {
    expect(judgeCleartext({ configXml: OPEN, manifestXml: APP(''), nknSrc: NKN_WS })).toEqual([]);
    expect(judgeCleartext({ configXml: STRICT, manifestXml: APP(''), nknSrc: NKN_TLS })).toEqual([]);
  });

  it('is red when plain text is allowed but NKN opens with tls: the reason is gone', () => {
    expect(judgeCleartext({ configXml: OPEN, manifestXml: APP(''), nknSrc: NKN_TLS }).join()).toMatch(/reason for the allowance is gone/);
  });

  it('is red when the manifest names another config, or the config has no base-config', () => {
    expect(judgeCleartext({ configXml: OPEN, manifestXml: APP('', 'android:networkSecurityConfig="@xml/other"'), nknSrc: NKN_WS }).join()).toMatch(/networkSecurityConfig/);
    expect(judgeCleartext({ configXml: '<network-security-config/>', manifestXml: APP(''), nknSrc: NKN_WS }).join()).toMatch(/no base-config/);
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

  it('is red on a dangerous permission a library merges in that nobody declared', () => {
    const lib = '<uses-permission android:name="android.permission.ACCESS_FINE_LOCATION"/>';
    expect(judgePermissions({ manifestXml: APP(GOOD), libraries: new Map([['some-lib', lib]]) }).join()).toMatch(/some-lib merges in android\.permission\.ACCESS_FINE_LOCATION/);
  });
});
