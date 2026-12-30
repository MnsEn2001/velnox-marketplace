# Native Android Google sign-in readiness (31 Dec 2026)

This is verified preparation, not native Google activation/release. The web Google OAuth client and browser callback are live. LINE and native Google are not enabled.

## Exact Android OAuth client configuration
In the same Google Cloud project as the existing Web application OAuth client, create a separate **Android** OAuth client. The official Android configuration requires the package name and signing certificate SHA-1.

- Name: Velnox Android (suggested)
- Package: `com.velnox.app`
- SHA-1: `47:F6:C6:60:D7:96:C8:41:4C:A2:D1:E6:8C:13:24:A6:B0:52:3A:AE`
- SHA-256 pin (existing release certificate): `41600cf111fc0acbd9a5354343e407a9adf7dfa8921831a52d4a8d19e38a6b34`
- Keep the existing web client ID for the server token audience; do not put a client secret inside the app. If later enrolled into Play App Signing with another signing certificate, register that signing fingerprint separately.

Evidence: exact delivered Velnox 1.0.33 APK (versionCode 34, 10,179,493 bytes) read from user-authorized saved artifact. ZIP CRC verified; parsed v2/v3 signing-block public certificate DER fingerprints matched repository release SHA-256 pin. APK SHA-256 `5f442a31bb5a1c17b3d6aa9d90acd4b0da64661e31b83facad8f7faf65eee966`. No signing key accessed or changed. The certificate extraction independently checks fingerprint consistency, not a new cryptographic APK signature verification or Play release. CI signed-release run 52461024020 succeeded.

## Why the current app still cannot sign in with Google
- Native source already uses Credential Manager via `CredentialManagerGoogleSignIn.kt`, but primary `MobileBrowserAuthApi.kt` intentionally returns null for googleClientId and ProviderUnavailable for googleSignIn/linkGoogle. The current chooser builder does not supply a server-generated nonce. Turning on UI/config alone would therefore not work or be safe.
- Existing primary mobile credentials use the explicit `/api/mobile-auth/provisional` session contract, native password+managed challenge. The live identity Worker still explicitly requires the mobile challenge; no bypass.
- The optional separate 0081 password-setup candidate would let a Google-only buyer set a password after fresh same-subject proof, then use the existing native email/password method. This is not native Google login and is not deployed.

## Real native Google next step (separate approved release)
1. Configure the Android client above and retain current Web client ID as server audience. Use the existing stable APK release key; no debug key rotation. For iOS, separately confirm correct bundle ID, installed SDK, OAuth type/client ID and URL scheme, plus Apple signing distribution.
2. Add narrowly scoped primary native Google status/start/complete, separate from legacy QA; obtain action-bound managed verification/rate limit and server-created single-use nonce bound to the native request. Credential Manager requests token with that nonce. Server verifies signed token, issuer, audience, freshness, nonce, stable sub; reuse existing Google subject identity, never match or take over by email. New Google buyer registration remains strict conflict handling with independent commerce gates. Session remains scoped to mobile (not web cookie), and secure native storage/explicit logout required. Never send Google client secret to the phone.
3. Test invalid/replayed nonce, wrong audience/issuer/hash, conflicting email, expired/revoked identities, unsupported devices, account chooser cancel/recovery and same user across web/native. Build signed APK using persistent certificate, target Android 16 and test AAB/16KB alignment, then use Xiaomi device for actual authorized Google acceptance. iOS simulator is not signed IPA.
4. Keep native Google unavailable until the Android OAuth client is configured and actual signed build/provider acceptance is verified; no fake button, no user account impersonation and no live payment.

Official references: [Android OAuth setup](https://developer.android.com/identity/legacy/gsi), [Credential Manager Google implementation](https://developer.android.com/identity/sign-in/credential-manager-siwg-implementation), [server ID token verification](https://developers.google.com/identity/sign-in/android/backend-auth), [Google identity best practices](https://developers.google.com/identity/siwg/best-practices).
