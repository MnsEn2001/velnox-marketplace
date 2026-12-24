# Velnox: prelaunch verification and remaining release gates
Snapshot: 2026-12-25 ICT. Scope is MnsEn2001/velnox-marketplace only. This is a
current summary of the earlier company launch checklist and acceptance matrix,
not a release authorization.

## Verified against the current environment

- Canonical original UI is served at https://velshop.pages.dev,
  https://velseller.pages.dev and https://velcenter.pages.dev. All three roots
  and auth pages responded HTTP 200 (one transient Shop connection timeout
  resolved on retry). Canonical frontend source is deploy-original-ui
  8dc25119f369a1566cdaa24c5d7a98b1c89c2f5e; the main branch also contains
  mobile source that does not require a Pages deployment.
- Shop actual web and mobile primary marketplace status endpoints
  `/api/auth/provisional/status` and `/api/mobile-auth/provisional/status`
  returned enabled, marketplace, and Turnstile required. Legacy mobile status
  remains disabled (503); the current native apps use the primary endpoint.
  Guest order access returned 401. These results do not demonstrate successful
  human registration or login on a physical device.
- Production infrastructure is shared Neon and private velnox-storage R2.
  The public catalog contains labeled prelaunch test products, not real
  merchants. Public reads, search, categories, and original storefront
  navigation have been exercised. Cart, address, profile, wishlist, chat,
  shipping previews and scoped order reads have authenticated integration
  and/or fixture coverage; actual role-based acceptance still needs human
  account enrollment and end-to-end verification.
- The Android Velnox 1.0.17 signed release passed 308 JVM tests and CI
  verification. The APK has package com.velnox.app, versionCode 18, and the
  same release certificate as 1.0.16. It was delivered for physical-device
  testing; the tests do not establish successful device use.
- iOS Flutter source uses the same backend through native authentication.
  Account-scoped commerce passed 38 Dart/widget tests and static analysis.
  CI run 51636442315 passed both the Android preview and iOS simulator
  jobs at commit d355b675c8a6f5dd0e8eb315252e5276f4c8e291; no signed
  device IPA is available without Apple signing/provisioning.

## Open release gates, in order

| Gate | Evidence / required next action |
|---|---|
| Real identity and roles | Owner must register using their nominated address, prove account ownership, and enroll MFA through the legitimate setup. No self-grant or promotion of an unverified account. Real seller onboarding/approval and Center staff permissions must then be exercised. |
| Buyer, seller, Center acceptance | Use the real websites and shared DB; exercise signed-in buyer settings, address/cart, catalog upload/approval, owner-scoped orders, refund and staff audit with labeled test data. Do not mark synthetic fixtures or unauthenticated route status as actual signed-in acceptance. |
| Delivery | Preserve buyer-owned choice, exact price and immutable carrier. Simulated delivery rates are for test previews only (never live fulfillment). Actual rates require merchant origin/packing data and an authorized carrier integration; no active real rate was previously available. |
| Payment | Keep Stripe Sandbox only. Payment readiness, scoped credentials, correct webhook/reconciliation, tax treatment and explicit test-only credit remain release gates. Actual payment issuance is closed; no live charge, shipment, payout or simulated credit claim. The checkout-owner-fence candidate stays separate until migration and coordinated review. |
| Media | Private R2 integration and ownership checks exist; exercise actual authenticated avatar/cover/product upload and replacement. Seller media activation requires its scoped runtime connection. Cloudflare Stream and live remain disabled until funding and authorization. |
| Mobile | Install and test the delivered signed Android APK with the actual buyer account. iOS use the simulator build only until the owner has Apple Developer signing and provisioning. |
| Launch | Security and abuse safeguards, data retention/privacy, backup + recovery drill, concurrency/load testing, observability, legal/tax review and rollback must pass before public commercial opening. No claim of enterprise capacity until measured. |

## Code continuity

Keep original UI and the three canonical domains. Use CodeGraph, Understand
Anything and relevant installed platform skills to analyze a specific change,
then test the actual affected entry point. Do not fabricate features or mark a
gate complete without evidence. No real funds, paid service upgrades or
shipments are authorized by this prelaunch checklist.
