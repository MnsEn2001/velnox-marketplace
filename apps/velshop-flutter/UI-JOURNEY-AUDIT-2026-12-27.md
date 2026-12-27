# VelShop Flutter buyer journey audit (2026-12-27)

Scope: existing Flutter iOS migration foundation, and read-only Flutter Android
catalog preview. The actual downloadable Android application remains the native
Kotlin project. Velnox design tokens (white/slate, emerald, dark primary)
retained. This is not evidence of real checkout or a signed iPhone release.

## Industry patterns applied

- [Shopee order status and tracking](https://help.shopee.co.th/portal/4/article/80590?seo=1):
  account shortcuts deep-link into actual order states, searchable order history,
  explicit shipping service and order-level details. No invented carrier events
  or tracking numbers.
- [Shopee returns](https://help.shopee.co.th/portal/4/article/80427?seo=1):
  keep existing order-scoped cancellation/return reason and result. Request status
  is distinct from refund, delivery or automatic cancellation.
- Standard marketplace detail workflow separates finding a product, choosing an
  available variant/quantity and reviewing shipping or adding to cart. Both
  purchase paths use the same server-validated selected variant. Cart supports
  explicitly checking eligible lines and a single delivery review for the chosen
  shops, never replacing buyer-selected carriers or cutting real funds.

## Source route checklist

| UI surface | Review / change | Verification status |
|---|---|---|
| Market catalog, query, local preview | Public data only; product cards use space rather than four trailing icons; new tap opens detail | Existing catalog tests plus new detail tests; CI required |
| Product details | Published variant stock/quantity, authenticated native iOS actions, error/retry/read-only state; actual selection sent to cart or delivery review | New product detail widget fixture; CI required |
| Account, registration, login | Existing native credentials and account safeguards retained; scrollable account hub now launches real order states | Existing account/credential widget fixtures; CI required |
| Cart | Responsive quantity and remove controls; select valid eligible rows; total explicitly excludes shipping; choose shipping and reload on return | Existing owned-fixture tests updated and new narrow/large-text fixture; CI required |
| Address list, edit/create/delete | Responsive address cards, default marker and default address selected in checkout; existing native save and postcode checks retained | Existing owner-scoped import/edit fixture; CI required |
| Checkout/delivery/Sandbox | Selected line subtotal, variant and verified image; delivery review uses buyer-selected carriers and existing server-side quote/readiness checks | Existing delivery preview fixtures; no provider transaction or shipment |
| Order history/detail | Real status/search controls, local loaded-page count, safe pagination, owner-switch invalidation, order summary/carrier info | Existing owner-scoped fixtures and new pagination/large-text fixture; CI required |
| Order support/reorder | Existing owner-scoped request, withdraw, retry, and reorder controls retained | Existing fixtures; no refund or order-state mutation |
| Notification/chat/wishlist | Existing authenticated API routes left intact; reachable through account/detail | Existing scoped fixtures; not newly exercised on a real device |
| Profile/password/sessions/privacy/customer support | Existing authenticated settings routes kept accessible in account hub | Existing scoped fixtures; no real account access or mutation |

The newly added tests use MethodChannel fixtures, not live accounts, provider
charges or an emulator. This editor host does not have the Flutter or Dart
executables. Run `flutter pub get`, `flutter analyze`, `flutter test` in
the existing CI before claiming build success. iOS device IPA distribution
still requires a confirmed Apple Developer signing team; Flutter Android
preview is not the signed Kotlin Android release.
