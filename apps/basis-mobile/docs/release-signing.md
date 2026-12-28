# Signing the Android app for release

Android updates an installed app in place only when the new build is signed by the same key. A build signed by
another key cannot replace it; the person must uninstall first, and uninstalling deletes the app's data, including
their keys (only their recovery phrase brings those back). So every build that leaves this machine is signed by one
release key, chosen before the first person outside installs, and kept where it outlives any one laptop.

## The decision

One release key, held by the maintainer, signs the directly installed APK. The same key is given to Google Play as
the app signing key, so an APK installed directly and a Play install are signed alike and can update each other.

The key stays off the machines that build walk and test builds. The maintainer runs `scripts/release-apk.sh` on a
machine that holds the key; no other build or release script calls it.

## Building

```sh
export ONDERLING_RELEASE_KEYSTORE=/path/to/release.jks
export ONDERLING_RELEASE_KEY_ALIAS=onderling
export ONDERLING_RELEASE_PASS_FILE=/path/to/release.pass   # one line: the keystore password (also the key's)
scripts/release-apk.sh
```

The script:

1. Checks the key and refuses a missing setting, a keystore that does not open, and the debug key that every Android
   checkout carries (`android/app/debug.keystore`). It does not yet refuse the test key that walk builds are re-signed
   with: that refusal is by its fingerprint, to be added once the fingerprint is recorded.
2. Builds the APK and the app bundle (`.aab`, the format Play takes). Gradle signs both through its `release` signing
   config, which reads the key from those variables. The password reaches Gradle through the environment of that one
   process, never through a command line.
3. Verifies that both outputs carry the key, and copies them to `dist-android/` as `onderling-<version>.apk` and
   `.aab`.
4. Prints the key's SHA-256 fingerprint. Keep it beside the key: it is how a build's signer is checked later
   (`apksigner verify --print-certs`).

`scripts/release-apk.sh --check-key-only` checks the key and stops.

Walk and test builds are not affected. Without `ONDERLING_RELEASE_KEYSTORE`, a release build is signed with the debug
key as before, and a phone walk build is re-signed with the test key afterwards.

A build with the release key is made with a `wss://` relay: its relay setting (`EXPO_PUBLIC_CIRCLE_RELAY_URL`) must
be `wss://` or unset, and `app.config.js` stops the bundle otherwise (`releaseRelayGuard.cjs`). Off the person's own
network its connections are then encrypted in transit, except NKN: the network security config still allows plain
text, as every build's does, only because NKN needs plain ws (its nodes take no wss on the main network). A connection
point added in the Connection setting may be `ws://` to a home-network host. `scripts/lint-android-release-surface.mjs`
pins the NKN reason, and the permissions the app asks for.

## Making and keeping the key

Make it once, with a long validity (Play asks for a key valid well past 2033):

```sh
keytool -genkeypair -keystore release.jks -alias onderling -keyalg RSA -keysize 4096 -validity 10000
```

Keep the keystore and its password apart from this repository, in at least two places that survive this machine (for
example a password manager and an offline copy). Losing it means no further update can reach anyone who installed
the APK directly.

## Google Play

When the app is created in Play Console, choose to use your own app signing key rather than one Google generates.
Play Console gives the current steps: it asks for the key encrypted with Google's tool, exported from the keystore
above. The upload key, which signs what is uploaded, can be the same key or a separate one. Play then signs what it
delivers with the release key, so a Play install and a directly installed APK share one signer.

## Devices that carry a test-signed build

Phones that carry a build signed with the test key cannot take a release-signed build in place. Either reinstall
them (their data goes; restore from the recovery phrase), or rotate them onto the release key with APK signature
scheme v3 key rotation (`apksigner rotate`, then sign with the lineage). Rotation keeps the data, but it must be
done before the test key is retired. Not built yet.
