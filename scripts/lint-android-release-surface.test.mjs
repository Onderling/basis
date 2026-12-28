import { describe, it, expect } from 'vitest';
import { permissionsIn, judgeCleartext, judgePermissions } from './lint-android-release-surface.mjs';

const STRICT = '<network-security-config><base-config cleartextTrafficPermitted="false" /></network-security-config>';
const OPEN = '<network-security-config><base-config cleartextTrafficPermitted="true" /></network-security-config>';
const GRADLE = "manifestPlaceholders += [networkSecurityConfig: System.getenv('ONDERLING_RELEASE_KEYSTORE') ? '@xml/network_security_config' : '@xml/network_security_config_open']";
const APP = (perms, cfg = 'android:networkSecurityConfig="${networkSecurityConfig}"') =>
  `<manifest xmlns:tools="t">${perms}<application ${cfg}/></manifest>`;
const GOOD = [
  '<uses-permission android:name="android.permission.INTERNET"/>',
  '<uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" tools:node="replace"/>',
  '<uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="32" tools:node="replace"/>',
  '<uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" tools:node="remove"/>',
  '<uses-permission android:name="android.permission.RECORD_AUDIO" tools:node="remove"/>',
].join('');

describe('lint-android-release-surface: no cleartext in a build that ships', () => {
  it('is green on the strict config, the placeholder and the gradle mapping', () => {
    expect(judgeCleartext({ strictXml: STRICT, manifestXml: APP(''), gradle: GRADLE })).toEqual([]);
  });

  it('is red when the strict config allows cleartext, also for one domain', () => {
    expect(judgeCleartext({ strictXml: OPEN, manifestXml: APP(''), gradle: GRADLE }).join()).toMatch(/allows cleartext/);
    const oneDomain = '<network-security-config><base-config cleartextTrafficPermitted="false" /><domain-config cleartextTrafficPermitted="true"><domain>192.0.2.1</domain></domain-config></network-security-config>';
    expect(judgeCleartext({ strictXml: oneDomain, manifestXml: APP(''), gradle: GRADLE }).join()).toMatch(/allows cleartext/);
  });

  it('is red when the manifest names a fixed config, or the gradle mapping is gone', () => {
    expect(judgeCleartext({ strictXml: STRICT, manifestXml: APP('', 'android:networkSecurityConfig="@xml/network_security_config_open"'), gradle: GRADLE }).join()).toMatch(/placeholder|networkSecurityConfig/);
    expect(judgeCleartext({ strictXml: STRICT, manifestXml: APP(''), gradle: "manifestPlaceholders += [networkSecurityConfig: '@xml/network_security_config_open']" }).join()).toMatch(/build\.gradle/);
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
