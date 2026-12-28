// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * A build signed with the release key is one a person installs: its relay setting must be wss://, so the relay is
 * reached encrypted in transit; app.config.js stops such a bundle otherwise (releaseRelayGuard.cjs). Dev and walk
 * builds are not asked.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { assertReleaseRelayIsTls } = require('../releaseRelayGuard.cjs');
const here = path.dirname(fileURLToPath(import.meta.url));
const KEY = { ONDERLING_RELEASE_KEYSTORE: '/keys/release.jks' };

describe('a release-key build dials its relay over TLS', () => {
  it('refuses a ws:// relay, or anything else that is not wss://', () => {
    for (const url of ['ws://192.0.2.7:8787', 'http://relay.test', 'relay.test', 'wss://']) {
      expect(() => assertReleaseRelayIsTls({ ...KEY, EXPO_PUBLIC_CIRCLE_RELAY_URL: url }), url).toThrow(/wss:\/\//);
    }
  });

  it('takes a wss:// relay, and no relay at all (NKN only)', () => {
    expect(() => assertReleaseRelayIsTls({ ...KEY, EXPO_PUBLIC_CIRCLE_RELAY_URL: 'wss://relay.test' })).not.toThrow();
    expect(() => assertReleaseRelayIsTls({ ...KEY, EXPO_PUBLIC_CIRCLE_RELAY_URL: ' ' })).not.toThrow();
    expect(() => assertReleaseRelayIsTls({ ...KEY })).not.toThrow();
  });

  it('does not ask a dev or walk build (no release key): its relay runs on the laptop at ws://', () => {
    expect(() => assertReleaseRelayIsTls({ EXPO_PUBLIC_CIRCLE_RELAY_URL: 'ws://192.0.2.7:8787' })).not.toThrow();
  });

  it('app.config.js asks it for every build', () => {
    const src = readFileSync(path.join(here, '..', 'app.config.js'), 'utf8');
    expect(src).toMatch(/assertReleaseRelayIsTls\(process\.env\)/);
  });
});
