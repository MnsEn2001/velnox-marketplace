# VelShop Flutter migration foundation

The legacy Jetpack Compose app stays in `../../velnox-mobile`. This first slice is an anonymous, read-only catalog search using the real Velnox public Worker shared with VelShop. No bundled sample products, login, cart, orders, or payments.

Flutter 3.27.3: `flutter pub get`, `flutter analyze`, `flutter test`. The default is the canonical public Velnox Worker (published prelaunch test products may be visible). Use `--dart-define=VELNOX_CATALOG_ORIGIN=https://YOUR-VERIFIED-ORIGIN` only for a verified HTTPS origin. Read-only smoke: `dart tool/check_live_catalog.dart`. See [mobile/web parity plan](../../Docs-Main/architecture/mobile-web-parity.md).

Android's legacy application ID is `com.velnox.app`. Before producing an upgrade, verify the original install's certificate and signing lineage and use a versionCode higher than the distributed build. A debug APK must not be presented as an upgrade. Keep release signing outside the repo; never generate a replacement key for an existing installed release. iOS remains blocked on confirmed Apple Developer Team/bundle ID and signing/provisioning on macOS. The generated debug variant uses `com.velnox.app.preview` to coexist; no release signer is configured.

## iOS simulator foundation
The iOS host is an unsigned scaffold. Its bundle identifier is deliberately
`com.velnox.app.preview`. Do not distribute it or claim update
compatibility. Confirm the Apple team's real bundle identifier, provisioning,
and distribution credentials before producing a TestFlight or device build.
The simulator CI does not read signing credentials, submit to Apple, or build
an installable IPA.
