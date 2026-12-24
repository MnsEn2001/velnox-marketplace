# Velnox Android release identity

The owner chose a new permanent signing identity for the application **Velnox**, package **com.velnox.app**. Version 1.0.10 (versionCode 11) continues the primary marketplace implementation, using native credential entry and the same real backend/database as the websites. The payment-only Stripe Sandbox capability remains fail-closed. Debug builds retain their separate `com.velnox.app.qa` package, and the old QA signer is not the new release signer. An install under the same package but a different signing certificate cannot be updated in place.

The public certificate SHA-256 is pinned in `velnox-mobile/signing/release-cert.sha256`. It is not the private key. Never generate a replacement key automatically; every future release must match this fingerprint. Increment versionCode for each distribution.

## Builds

Use `scripts/sign-velnox-android-release.sh <unsigned.apk> <signed.apk>` with environment variables `VELNOX_SIGNING_KEY_PATH`, `VELNOX_SIGNING_PASSWORD_FILE` and `VELNOX_ANDROID_BUILD_TOOLS`. The script refuses a different application ID or signing certificate, signs locally, validates the APK and reports only its digest.

For automated release builds, the manual **Velnox Android signed release** GitHub Actions workflow is restricted to main and expects the protected repository secret `VELNOX_ANDROID_SIGNING_BUNDLE` containing the password-protected PKCS12 key and matching password/alias. Store the bundle only after the owner authorizes that destination. The workflow fails closed if absent or invalid. It never generates a signing key and uploads only the signed APK and checksum, not credentials. Ordinary CI verification remains unsigned.

Keep an encrypted recovery copy of the key and protect the passphrase separately. Do not commit signing materials, paste them into chat or use keys from other projects. The iOS signing identity is independent and requires an Apple Developer team.
