// The app a person outside installs is signed with ONE key that Frits holds (the same key Play is given as its app
// signing key), never the stock debug key every Android checkout carries: Android updates an app in place only from the
// same signer, so a build signed with another key makes a tester uninstall, which wipes their keys.
// `scripts/release-apk.sh` is the one way to build it; Gradle signs with the key the environment names.
import { describe, it, expect } from 'vitest';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, '..');
const script = join(app, 'scripts', 'release-apk.sh');
const gradle = readFileSync(join(app, 'android', 'app', 'build.gradle'), 'utf8');

const run = (env) => spawnSync('bash', [script, '--check-key-only'], {
  cwd: app, encoding: 'utf8',
  env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env },
});

describe('the release build is signed with the key the environment names', () => {
  it('Gradle has a release signing config read from the environment, used for release when it is named', () => {
    expect(gradle).toMatch(/signingConfigs\s*\{[\s\S]*\brelease\s*\{[\s\S]*System\.getenv\('ONDERLING_RELEASE_KEYSTORE'\)/);
    expect(gradle, 'no password in the build file').not.toMatch(/ONDERLING_RELEASE[\s\S]{0,80}storePassword\s+'[^']+'/);
    expect(gradle).toMatch(/signingConfig\s+\(?\s*System\.getenv\('ONDERLING_RELEASE_KEYSTORE'\)\s*\?\s*signingConfigs\.release\s*:\s*signingConfigs\.debug/);
  });

  it('the script refuses to start without a key, and says which setting is missing', () => {
    const r = run({});
    expect(r.status).not.toBe(0);
    expect(r.stderr + r.stdout).toMatch(/ONDERLING_RELEASE_KEYSTORE/);
  });

  it('the script refuses the debug key that every checkout carries', () => {
    const dir = mkdtempSync(join(app, '.x-release-test-'));
    try {
      const pass = join(dir, 'pass');
      writeFileSync(pass, 'android\n');
      const r = run({
        ONDERLING_RELEASE_KEYSTORE: join(app, 'android', 'app', 'debug.keystore'),
        ONDERLING_RELEASE_KEY_ALIAS: 'androiddebugkey',
        ONDERLING_RELEASE_PASS_FILE: pass,
      });
      expect(r.status).not.toBe(0);
      expect(r.stderr + r.stdout).toMatch(/debug key/i);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
