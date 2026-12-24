# Velnox web + mobile delivery plan

Repository: `MnsEn2001/velnox-marketplace` only.

## Source of truth and release rules

* Keep `velnox-mobile/` as the source of truth for the existing Android native Kotlin/Compose UI, icons, screen behavior, package identity and brand. Do not replace it with the current read-only Flutter catalog.
* Incrementally translate the original screens into the existing `apps/velshop-flutter/` foundation; it is a port, not a redesign. Flutter supports Android and iOS. Compare screenshots against the original native app for each ported screen.
* Keep original Android builds alive until the Flutter port achieves parity. Both must use the same actual public Worker catalog as VelShop.
* Browser sessions are cookie-scoped; native auth must use a separately reviewed mobile session contract with OS-backed secure storage, rotation/revocation and supported bot verification. Never copy browser QA cookies or bypass a CAPTCHA.
* Android release package remains `com.velnox.app`; debug Flutter builds retain `.preview` so they cannot overwrite the existing app with an unrelated debug key. Record and verify SHA-256 signing certificate and monotonically increasing versionCode before release. Store the verified existing signer in a protected secret manager with a separate encrypted backup. No new production signing key without confirming the existing app's signer.
* iOS simulator build via macOS GitHub Actions; device/TestFlight release requires the owner's Apple Developer team, original bundle identifier if one previously shipped, signing and provisioning. No unsigned simulator artifact can be installed on an iPhone.

## Incremental acceptance gates

| Stage | Website/Worker and mobile delivery | Required acceptance |
|---|---|---|
| 1 | Public catalog and search, exact original Android UI retained; Flutter catalog first slice | Real Worker response, paginated envelope, availability including zero stock; tests Android and Flutter; responsive 320/390/768. |
| 2 | Auth, account and profile | Signup/login with approved identity, Google only when provider configured; mobile secure session, owner-scoped profile/addresses/R2; logout and revoked session fail closed. No SMS/email OTP during prelaunch. |
| 3 | Cart and delivery | Same item/stock/price data across devices; buyer selects each shop's carrier; exact fees and whole-baht total; only simulated offers until carrier approved. |
| 4 | Order and payments | Atomic server-side quote redemption, stock, idempotency, order history; Stripe sandbox only when merchant is ready; no real shipments or charges. |
| 5 | Social, messages and media | Owner-scoped images/profile/cover, short clip R2 upload if ready; notifications/chat; no paid Stream/live. |
| 6 | Mobile parity and releases | Every original screen and route tested; Android APK signature and install-over checked against owner's app; iOS signed TestFlight/device build only after Apple prerequisites; responsive, accessibility and regressions. |

For each stage, test browser + Android + iOS-compatible Flutter logic in the same change. Update web and mobile API-contract tests together, and record which device/build/runtime tests actually ran. Native screens must not present unavailable private functionality as successful. Existing production Pages remain on original web UI. Release only after explicit verification of source provenance.

## Current initial implementation

* Original Android catalog client parses current `data.items/total` (and legacy arrays), derives availability from real inventory, fixes object image parsing, and can fetch public categories on the canonical compatibility route. Default fallback domain and obsolete R2 CDN removed; do not guess private file URLs.
* Flutter client points at the real public catalog Worker by default and uses the same published response, integer satang, stock availability, and encoded search. This is the first read-only slice; NOT the complete source UI port.
* Original native Android verification workflow plus existing Flutter Android and iOS simulator workflow (no production signing or store upload by CI).

The original Android adaptive icon vectors match Flutter Android byte-for-byte. The iOS foundation previously used the default Flutter logo; its AppIcon catalog now uses all declared sizes of the original Velnox emerald icon from `velnox-mobile/.ai/velnox-logo-pack`. iOS remains a separate unsigned simulator target `com.velnox.app.preview`; production identity is not changed.

Verification on 2026-12-23: Flutter 3.27.3 / Dart 3.6.1 installed; dependency lock verified; analyzer clean; seven Dart/widget tests passed including 320, 390 and 768 logical-pixel viewport checks. A real read-only request through the Dart client returned 11 published fixtures, including one unavailable product; search for แท่นวางโน้ตบุ๊ก returned one matching result. No login or checkout claimed. These are Linux tests, not an iPhone or Android handset test.

Native JVM verification: 22 JUnit tests passed for the unchanged-screen Kotlin application's catalog client, endpoint router and media resolver, including the new pagination/zero-stock regression. The compiled original Kotlin catalog client also contacted the real Worker: 11 products, 1 unavailable, 8 categories, one matching search result. This was a direct JDK/Kotlin compile and runtime, not a full Android Gradle APK build. Full native and Flutter APK build verification remains separate; no signed APK or IPA has been released.

Native Gradle troubleshooting also identified a genuine project configuration defect: the original repo lacked `gradle.properties` enabling AndroidX. Added `android.useAndroidX=true` without modifying any UI. Full Gradle build still needs successful dependency resolution/compilation before release; do not treat the direct JVM tests as an APK build.

## Android QA package (2026-12-23)
- The complete native Gradle compile revealed that the imported code lacked `CredentialRules`, `PasswordStrength`, and `CredentialManagerGoogleSignIn`. Restored the missing validators and provider integration without replacing screens; removed the stale OAuth client ID. Google is not enabled without verified provider/backend readiness.
- Fixed the app's global fatal-exception handler to delegate to Android's normal handler instead of leaving a potentially frozen process; image cache respects server headers.
- All 260 native JVM unit tests passed (30 suites, zero failures/skips); this does not certify every mobile page or real device.
- Public Worker `/health/live` and catalog returned HTTP 200; `/api/auth/status` returned `serviceConfigured:false` and `passwordLogin:false`. The separate debug QA package `com.velnox.app.qa` is catalog-only and shows an explicit account/payment readiness message, without sending real login passwords. Production package/signer unchanged.
- iOS device IPA remains blocked by the absence of a macOS/Xcode environment, existing Apple distribution signing identity and device-specific provisioning profile. `apps/velshop-flutter/tool/build_signed_ios_qa.sh` checks these prerequisites; it has been syntax-checked on Linux and correctly refuses to build here. Never label a simulator app or unsigned archive as an installable IPA.

Android QA build succeeded: `testDebugUnitTest assembleDebug` exited 0, all 260 tests passed. APK `Velnox-QA-1.0.0-Android.apk` (14,019,944 bytes), package `com.velnox.app.qa`, version `1.0.0-qa` code 1, min Android API 26, Android APK Signature Scheme v2 verified and ZIP integrity passed. APK SHA-256 `0aceafafef104fc1bcdf80ba36adab763ec78516f801e97005e5c3e999fb5d0c`; QA signing certificate SHA-256 `2909b44d751b99ce8a02f61f7bae994083217d6d628612cfc9f9988f09b7ad3d`. Preserve the separate QA-only debug key privately; never replace the original production signing key or use QA debug signing for a production release. The APK was not installed on a real handset by this environment.

## 2026-12-24 incremental Flutter order and checkout parity

- Preserve the original native Android app, its production package `com.velnox.app` and the permanent release signer approved by the owner. The signed 1.0.10 release and GitHub Actions signer verification supersede the older QA-signing status above (see [Android release signing](../android-release-signing.md)).
- Flutter's existing iOS-native method channel now has owner-bound primary order list/detail, pagination and explicit Sandbox-only checkout consent. The app uses canonical mobile bearer sessions in Swift; no bearer or hosted checkout URL reaches Dart. Order payloads are validated and stripped, including totals and line arithmetic.
- A buyer selects each shop's available carrier, reviews the updated whole-baht quote, and explicitly confirms payment. The Swift bridge validates Sandbox environment, exact confirmed satang amount and retry batch before opening the provider's HTTPS hosted checkout; only checkout.stripe.com is accepted. No real funds, automatic payout, or shipment. Do not claim payment based on launching the hosted page; server reconciliation determines status.
- The checkout readiness response must explicitly report confirmed real carrier availability and enabled Stripe Sandbox. Without readiness, the payment button remains disabled, but the original cart, address and delivery functions still work when their own backend capabilities are enabled.
- The Android Flutter artifact remains a separate read-only catalog preview (no native account bridge on that target); the original Kotlin app remains the operational Android source. No iOS device-signing identity or provisioning is implied. Flutter analysis/widget tests are Linux verification only; macOS simulator build and actual handset remain separate.
