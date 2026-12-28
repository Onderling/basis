/**
 * A build a person installs dials its relay over TLS. Such a build is signed with the release key
 * (`ONDERLING_RELEASE_KEYSTORE`, set by scripts/release-apk.sh), and its network security config refuses every
 * plain-text connection (android/app/src/main/res/xml/network_security_config.xml): a `ws://` relay baked into it would
 * never connect, and every tester would sit unreachable. So `app.config.js` asks this for every build, and a release-key
 * build whose relay setting (`EXPO_PUBLIC_CIRCLE_RELAY_URL`) is set and is not `wss://` stops the bundle there, with the
 * reason. An unset relay is allowed (the build is NKN only). Dev and walk builds (no release key) are not asked: their
 * relay runs on the laptop at ws://.
 */

/** Throws when a release-key build names a relay that is not wss://. */
function assertReleaseRelayIsTls(env = {}) {
  if (!env.ONDERLING_RELEASE_KEYSTORE) return;
  const relay = typeof env.EXPO_PUBLIC_CIRCLE_RELAY_URL === 'string' ? env.EXPO_PUBLIC_CIRCLE_RELAY_URL.trim() : '';
  if (!relay) return;
  if (!/^wss:\/\/[^/\s]/i.test(relay)) {
    throw new Error('EXPO_PUBLIC_CIRCLE_RELAY_URL must be a wss:// address in a build signed with the release key: such a build refuses plain-text connections, so a ws:// relay would never connect');
  }
}

module.exports = { assertReleaseRelayIsTls };
