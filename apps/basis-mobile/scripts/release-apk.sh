#!/usr/bin/env bash
# Build the Android app a person outside installs: the APK (to install directly) and the app bundle (for Play), both
# signed with ONE release key. Android updates an app in place only from the same signer, so every build that leaves
# this machine is signed with this key and no other; Play is given the same key as its app signing key, so a directly
# installed APK and a Play install can update each other.
#
# The key is named by the environment, never written in the repository:
#   ONDERLING_RELEASE_KEYSTORE   path to the keystore (.jks)
#   ONDERLING_RELEASE_KEY_ALIAS  the key's alias in it
#   ONDERLING_RELEASE_PASS_FILE  a file holding the keystore password (one line; also the key's password)
#
#   scripts/release-apk.sh                   check the key, build both, verify both are signed with it
#   scripts/release-apk.sh --check-key-only  check the key and stop (no build)
#
# Refused: a missing setting, an unreadable key, and the debug key every Android checkout carries.
# The output goes to dist-android/; the key's SHA-256 fingerprint is printed, to keep beside the key.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
check_only=false
[[ "${1:-}" == "--check-key-only" ]] && check_only=true

missing=()
for v in ONDERLING_RELEASE_KEYSTORE ONDERLING_RELEASE_KEY_ALIAS ONDERLING_RELEASE_PASS_FILE; do
  [[ -n "${!v:-}" ]] || missing+=("$v")
done
if (( ${#missing[@]} )); then
  echo "release-apk: no release key named; set ${missing[*]} (see the head of this script)" >&2
  exit 2
fi
ks="$ONDERLING_RELEASE_KEYSTORE"; alias="$ONDERLING_RELEASE_KEY_ALIAS"; passfile="$ONDERLING_RELEASE_PASS_FILE"
[[ -r "$ks" ]] || { echo "release-apk: cannot read the keystore at ONDERLING_RELEASE_KEYSTORE" >&2; exit 2; }
[[ -r "$passfile" ]] || { echo "release-apk: cannot read the password file at ONDERLING_RELEASE_PASS_FILE" >&2; exit 2; }

# A certificate's SHA-256 fingerprint, as lowercase hex without separators (the form apksigner prints).
norm() { tr -d ':[:space:]' | tr 'A-F' 'a-f'; }
norm_lines() { while IFS= read -r l; do printf '%s\n' "$l" | norm; echo; done; }
fp_of_key() {   # keystore, alias, password file
  keytool -list -v -keystore "$1" -alias "$2" -storepass:file "$3" 2>/dev/null | sed -n 's/^[[:space:]]*SHA256:[[:space:]]*//p' | head -1 | norm
}

key_fp="$(fp_of_key "$ks" "$alias" "$passfile")"
[[ -n "$key_fp" ]] || { echo "release-apk: the keystore does not open with that alias and password" >&2; exit 3; }

debug_pass="$(mktemp)"; trap 'rm -f "$debug_pass"' EXIT
printf 'android\n' > "$debug_pass"
debug_fp="$(fp_of_key "$here/android/app/debug.keystore" androiddebugkey "$debug_pass")"
if [[ -n "$debug_fp" && "$key_fp" == "$debug_fp" ]]; then
  echo "release-apk: refused: that is the debug key every Android checkout carries, not a release key" >&2
  exit 3
fi
echo "release-apk: key ok, SHA-256 ${key_fp}"
$check_only && exit 0

: "${ANDROID_HOME:?release-apk: ANDROID_HOME is not set}"
apksigner="$(ls -d "$ANDROID_HOME"/build-tools/*/apksigner 2>/dev/null | sort -V | tail -1)"
[[ -x "$apksigner" ]] || { echo "release-apk: no apksigner under ANDROID_HOME/build-tools" >&2; exit 2; }

# The password reaches Gradle through the environment of this process only, never a command line.
ONDERLING_RELEASE_STORE_PASSWORD="$(head -1 "$passfile")"
export ONDERLING_RELEASE_STORE_PASSWORD ONDERLING_RELEASE_KEYSTORE ONDERLING_RELEASE_KEY_ALIAS
(cd "$here/android" && ./gradlew --no-daemon :app:createBundleReleaseJsAndAssets --rerun :app:assembleRelease :app:bundleRelease)
unset ONDERLING_RELEASE_STORE_PASSWORD

apk="$here/android/app/build/outputs/apk/release/app-release.apk"
aab="$here/android/app/build/outputs/bundle/release/app-release.aab"
# every signer the APK carries (its label depends on the schemes the build used: "Signer #1", "V2 Signer", ...) must be
# the release key, and there must be one
apk_fps="$("$apksigner" verify --print-certs "$apk" | sed -n 's/^.*[Ss]igner.*certificate SHA-256 digest:[[:space:]]*//p' | norm_lines | grep . | sort -u)"
apk_fp="$([[ "$(printf '%s\n' "$apk_fps" | grep -c .)" == 1 ]] && printf '%s' "$apk_fps" || printf '%s' "${apk_fps//$'\n'/,}")"
aab_fp="$(keytool -printcert -jarfile "$aab" | sed -n 's/^[[:space:]]*SHA256:[[:space:]]*//p' | head -1 | norm)"
[[ "$apk_fp" == "$key_fp" ]] || { echo "release-apk: the APK is not signed with the release key (${apk_fp:-unsigned})" >&2; exit 4; }
[[ "$aab_fp" == "$key_fp" ]] || { echo "release-apk: the app bundle is not signed with the release key (${aab_fp:-unsigned})" >&2; exit 4; }

version="$(node -e "process.stdout.write(require('$here/app.json').expo.version)")"
out="$here/dist-android"; mkdir -p "$out"
cp "$apk" "$out/onderling-$version.apk"
cp "$aab" "$out/onderling-$version.aab"
echo "release-apk: $out/onderling-$version.apk and .aab, both signed with SHA-256 ${key_fp}"
