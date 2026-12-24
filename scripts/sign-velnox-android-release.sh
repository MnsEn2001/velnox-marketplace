#!/usr/bin/env bash
# Sign an unsigned release with the fixed Velnox release identity. No secret output.
set -euo pipefail
umask 077
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
unsigned="${1:?unsigned APK path}"; output="${2:?signed APK output path}"
key="${VELNOX_SIGNING_KEY_PATH:?PKCS12 key path required}"
password="${VELNOX_SIGNING_PASSWORD_FILE:?Password file required}"
tools="${VELNOX_ANDROID_BUILD_TOOLS:?Android build-tools directory required}"
expected="$(tr -d '[:space:]' < velnox-mobile/signing/release-cert.sha256)"
[[ "$expected" =~ ^[a-f0-9]{64}$ ]]
test -s "$key" && test -s "$password" && test -s "$unsigned"
test -x "$tools/apksigner" && test -x "$tools/aapt"
[[ "$unsigned" != "$output" ]]
# Refuse a different package, rather than silently signing another app.
badging="$("$tools/aapt" dump badging "$unsigned")"
grep -q "^package: name='com.velnox.app' " <<< "$badging"
# Sign to a temporary file and only publish it after fingerprint verification.
tmp="$(mktemp --suffix=.apk)"
trap 'rm -f -- "$tmp" "$tmp.idsig"' EXIT
"$tools/apksigner" sign --ks "$key" --ks-type PKCS12 --ks-key-alias velnox-release --ks-pass "file:$password" --v4-signing-enabled false --out "$tmp" "$unsigned"
actual="$("$tools/apksigner" verify --print-certs "$tmp" | awk -F': ' '/Signer #1 certificate SHA-256 digest:/ {print $2}')"
if [[ "$actual" != "$expected" ]];then echo "Signing certificate mismatch; refusing APK" >&2;exit 1;fi
mkdir -p -- "$(dirname -- "$output")"
install -m 0644 -- "$tmp" "$output"
"$tools/apksigner" verify "$output"
sha256sum -- "$output"
