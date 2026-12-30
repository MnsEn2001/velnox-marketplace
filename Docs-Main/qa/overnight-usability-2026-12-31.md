# Velnox overnight usability — 2026-12-31 ICT

Scope: UI/operational usability, original theme, actual existing API routes only, no production identity, payment, shipment, customer or migration action. Source baseline `173d4f30a0caf077bae94103b7e472bd16d0e81d` (already published Google registration release). Candidate is not a production deployment.

## Public browser evidence (canonical sites)
- VelShop Home, market, categories, item page, storefront rendered in the cloud browser. Catalog lists 11 explicitly labelled test items; sample notebook stand ฿590 and exact option, six listings in sample store. Existing item detail states no real charge or dispatch. Home and tiles previously implied real shops/ready dispatch: corrected in candidate.
- VelCenter real entry displayed owner/staff email/password/current six-digit Authenticator MFA. No owner login, CAPTCHA or private record accessed. VelSeller previous release's actual Google button and one managed challenge independently verified on the canonical page; no provider callback completed by the tester.
- Canonical Cloudflare Pages deployments all reported success; Google links/registrations aggregate zero at time checked. Actual user's provider callback remains unverified.

## Candidate slices
- Auth on both Shop and Seller: one click initiates guest Google, automatically starts only after fresh action-specific Turnstile token; one start for repeated callback, no silent retry on error, clear status and explicit retry. Slow/unavailable LINE no longer delays Google (each status fetched independently). Password form hides while Google flow active; cancellation restores it. Link/unlink remains explicit password-confirmed. Buyer return-to is a strict internal UI allowlist; query filters bounded, payment/API/foreign URL rejected, no secret stored. Navigation after callback requires server-confirmed marketplace session.
- Catalog: explicit `[ทดสอบ]` / `[Test]` test fixture badges and notices on Home/market/storefront, inventory wording is not a shipping guarantee; unknown stock remains unknown. Neutral welcome/SEO text and existing prelaunch noindex. Real products without the prefix are not labelled test. No fixture data fabricated or written.
- Buyer: profile/settings account sign-in-method navigation, Google-only limitations, order history search/filters and bounded pagination/retry, confirmed same-owner reads, canonical product-media thumbnails; see buyer QA note.
- Seller: bounded explicit after-sales support checks through existing order-specific GETs, checked/unchecked/unknown count, exact owner/order scope and detail navigation; no automatic fan-out, refund or fulfillment mutation.
- Center: loaded support priority workflow, exact reply/closure verification, uncertain outcomes require reread, read-only after-sales, capability/MFA/session safeguards, responsive sort.

## Evidence and reproduction
- Root new one-click Google/return flow, catalog truth and store discovery browser fixtures all four widths 320/390/768/1440 (12 cases). Two pure safe-return tests pass. TypeScript and Vite build of all three apps passed on root slice.
- Buyer, Seller and Center each have independent scoped fixture evidence in their notes. All browser network paths are intercepted for candidate tests, not provider or customer data.
- Full integrated final build/regression results appended when complete.

## Real-world launch gates (read-only Neon MVP audit)
At ~02:08 ICT gate `mvp_no_enrolled_owner` returned 0 failures (an enrolled owner exists; operator journey not impersonated). `mvp_no_verified_primary_seller` = 1, `mvp_public_test_or_unverified_listing` = 11, `mvp_no_sellable_product_candidate` = 1, `mvp_no_active_real_rate_for_candidate_shop` = 1. These are currently blockers, not bugs to bypass. No actual merchant/provider/rate/sale was manufactured; canonical website remains prelaunch. Stripe Sandbox only, no Live/provider contact; LINE deferred. Keep mandatory one-payment-many-shops + buyer-selected carrier per shop, separate settlement, and genuine business verification.

No further production rollout or new database migration authorized by the specific Google 0080 release approval. Review candidate and obtain explicit approval for any new production change.
