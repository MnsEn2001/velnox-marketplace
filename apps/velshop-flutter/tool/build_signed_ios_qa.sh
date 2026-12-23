#!/usr/bin/env bash
# Build a privately installable QA IPA with an existing Apple distribution
# identity and exact ad hoc provisioning profile. No upload, no key creation.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "$(uname -s)" == Darwin ]] || { echo "Requires macOS with Xcode." >&2; exit 2; }
: "${VELNOX_IOS_TEAM_ID:?Set the existing Apple Developer Team ID}"
: "${VELNOX_IOS_PROVISIONING_PROFILE_PATH:?Set local path to the existing ad hoc profile}"
: "${VELNOX_IOS_BUILD_NUMBER:?Set a new monotonically increasing QA build number}"
[[ "$VELNOX_IOS_TEAM_ID" =~ ^[A-Z0-9]{10}$ ]] || exit 2
[[ "$VELNOX_IOS_BUILD_NUMBER" =~ ^[1-9][0-9]*$ ]] || exit 2
[[ -s "$VELNOX_IOS_PROVISIONING_PROFILE_PATH" ]] || exit 2
bundle_id=com.velnox.app.preview
umask 077
work_dir="$(mktemp -d)"
cleanup() { rm -rf "$work_dir"; }
trap cleanup EXIT

# Parse profile locally without printing device IDs, certificates or personal data.
security cms -D -i "$VELNOX_IOS_PROVISIONING_PROFILE_PATH" > "$work_dir/profile.plist"
profile_uuid="$(python3 - "$work_dir/profile.plist" "$VELNOX_IOS_TEAM_ID" "$bundle_id" <<'PY'
import datetime, plistlib, re, sys
p=plistlib.load(open(sys.argv[1],"rb")); team=sys.argv[2]; app=sys.argv[3]
e=p.get("Entitlements",{})
assert team in p.get("TeamIdentifier",[]), "Profile team mismatch"
assert e.get("application-identifier")==team+"."+app, "Profile app identifier mismatch"
assert p.get("ProvisionedDevices") and not p.get("ProvisionsAllDevices"), "Not a device-specific profile"
assert not e.get("get-task-allow"), "Expected an ad hoc distribution profile"
expiry=p["ExpirationDate"]
if expiry.tzinfo: now=datetime.datetime.now(datetime.timezone.utc)
else: now=datetime.datetime.utcnow()
assert expiry > now, "Provisioning profile expired"
uuid=p["UUID"]; assert re.fullmatch(r"[0-9A-Fa-f-]{36}",uuid)
print(uuid)
PY
)"
# Requires owner-installed signing identity/profile. No new Apple account or paid service is created.
security find-identity -v -p codesigning | grep -q "Apple Distribution" ||
  { echo "Install the existing Apple Distribution identity in the local keychain." >&2; exit 2; }
# Xcode 16+ reads the existing profile by UUID from the user's profile store.
# The user must install their approved profile before running this script.
flutter config --no-analytics
flutter pub get --enforce-lockfile
flutter analyze
flutter test
flutter build ios --release --no-codesign --build-number="$VELNOX_IOS_BUILD_NUMBER"

archive="$PWD/build/ios/qa/Runner-${VELNOX_IOS_BUILD_NUMBER}.xcarchive"
out="$PWD/build/ios/qa/ipa-${VELNOX_IOS_BUILD_NUMBER}"
[[ ! -e "$archive" && ! -e "$out" ]] || { echo "Outputs already exist; use a new QA build number." >&2; exit 2; }
mkdir -p "$(dirname "$archive")"
xcodebuild -workspace ios/Runner.xcworkspace -scheme Runner -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$archive" \
  DEVELOPMENT_TEAM="$VELNOX_IOS_TEAM_ID" PRODUCT_BUNDLE_IDENTIFIER="$bundle_id" \
  CODE_SIGN_STYLE=Manual CODE_SIGN_IDENTITY="Apple Distribution" \
  PROVISIONING_PROFILE_SPECIFIER="$profile_uuid" archive

method=ad-hoc
if xcodebuild -help 2>&1 | grep -q 'release-testing'; then method=release-testing; fi
python3 - "$work_dir/ExportOptions.plist" "$VELNOX_IOS_TEAM_ID" "$bundle_id" "$profile_uuid" "$method" <<'PY'
import plistlib,sys
file,team,app,uuid,method=sys.argv[1:]
with open(file,"wb") as out:
    plistlib.dump({"method":method,"signingStyle":"manual","teamID":team,
        "signingCertificate":"Apple Distribution","provisioningProfiles":{app:uuid},
        "destination":"export"},out)
PY
xcodebuild -exportArchive -archivePath "$archive" -exportOptionsPlist "$work_dir/ExportOptions.plist" -exportPath "$out"
codesign --verify --deep --strict "$archive/Products/Applications/Runner.app"
actual_bundle="$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$archive/Products/Applications/Runner.app/Info.plist")"
[[ "$actual_bundle" == "$bundle_id" ]]
ipa="$(find "$out" -maxdepth 1 -type f -name '*.ipa' -print -quit)"
[[ -n "$ipa" && -s "$ipa" ]]
unzip -tq "$ipa"
echo "QA IPA exported to the local output directory. Verify on a registered iPhone before claiming install success."
