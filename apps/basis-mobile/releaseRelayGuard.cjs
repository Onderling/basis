/**
 * A build a person installs is made with a relay it dials over TLS. Such a build is signed with the release key
 * (`ONDERLING_RELEASE_KEYSTORE`, set by scripts/release-apk.sh). The relay carries every circle's traffic and sees who
 * talks to whom, so the relay a build that leaves this machine is made with is reached encrypted in transit, as the
 * Play data-safety answers say (a connection point a person adds later may be ws:// only to a host on their own
 * network). (The network security config still allows plain text, only because NKN needs plain ws; see
 * android/app/src/main/res/xml/network_security_config.xml.) So `app.config.js` asks this for every build, and a
 * release-key build whose relay setting (`EXPO_PUBLIC_CIRCLE_RELAY_URL`) is set and is not `wss://` stops the bundle
 * there, with the reason. An unset relay is allowed (the build is NKN only). Dev and walk builds (no release key) are
 * not asked: their relay runs on the laptop at ws://.
 */

/** Throws when a release-key build names a relay that is not wss://. */
function assertReleaseRelayIsTls(env = {}) {
  if (!env.ONDERLING_RELEASE_KEYSTORE) return;
  const relay = typeof env.EXPO_PUBLIC_CIRCLE_RELAY_URL === 'string' ? env.EXPO_PUBLIC_CIRCLE_RELAY_URL.trim() : '';
  if (!relay) return;
  if (!/^wss:\/\/[^/\s]/i.test(relay)) {
    throw new Error('EXPO_PUBLIC_CIRCLE_RELAY_URL must be a wss:// address in a build signed with the release key: a build a person installs reaches its relay encrypted in transit');
  }
}

module.exports = { assertReleaseRelayIsTls };
