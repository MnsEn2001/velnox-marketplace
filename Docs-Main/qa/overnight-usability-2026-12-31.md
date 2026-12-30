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

### Further independent overnight fixes
- Buyer explicitly separates order, payment, and recorded shipping states (Sandbox/no real shipment); 6 focused language/viewport cases and 12 related regressions passed in the supplemental slice.
- Checkout return: only a structurally valid one-of-two opaque receipt reference is preserved through reauthentication; other checkout queries discarded. Lost checkout navigation state returns to cart for deliberate reselection rather than assuming all items. Receipt reads are bounded, owner-confirmed before/after, keyed by owner and cleared/revalidated on focus/visibility; no mutation or charge.
- Seller product/inventory write confirmation: scoped pre/post session readback and exact server receipt, uncertain result stays unknown, explicit read-only recovery and review, never blind resubmit. 4 contract tests + 4 focused browser widths + 20 old seller cases passed independently.
- Center enrollment/login recovery: invitation fragment removed early even malformed, bounded info fetch and explicit verification after ambiguous submit, no automatic resend or MFA bypass; post-login exact actor readback and retry; no algorithm changes. See supplemental Center note.
- Optional Google-only password enrollment is prepared separately on an additive 0081 candidate with same-subject OAuth proof, not included in this UI-only release.

### Integrated full-candidate checks
- All three canonical-config TypeScript and Vite builds passed, Worker TypeScript and 173/173 existing tests passed; 25 compiled-browser regression suites exited 0 (Google one-click, receipt return, product/store discovery, buyer cart/variant/delivery/checkout/order/account/password/session, seller after-sales/write/owner/draft review, Center entry/owner/order/customer support/queue and all three portal journeys). These suites use only intercepted fixture auth/commerce, including viewport coverage. Do not confuse them with actual Google/MFA account acceptance or real orders.
- Added exact owner-bound linked-account status/confirmation for buyer and seller: confirmed current account/shop both before and after social status and before link/unlink POST; unlink readback confirms same owner before UI updates. Old owner/cookie change does not dispatch a link request. Focused browser suite passed all four widths.
- Read-only Neon smoke and consistency checks passed 12/12; commercial gates remain blocked as described in the read-only Center capability note.
- Native Google configuration prep: extracted SHA-1 public release cert from delivered APK 1.0.33 and verified its SHA-256 against the pinned certificate. See native Google readiness note for exact package/fingerprint and secure next-step contract. No APK release, signing key change, or Google Cloud configuration was performed.

Final targeted authentication reruns after owner binding: Google sign-in, checkout receipt return, account-method fixtures and linked owner verification all 4/4; original UI entry 4/4 and password/Seller Turnstile error/retry suites both passed on isolated Chromium. Earlier concurrent browser page crashes/timeouts were rerun in isolation. Retry labels distinguish the independent Google status retry from the password Turnstile retry; no weakened verification.

Separate native QA candidate branch feature/android16-aab-qa at f2b103e7f845ad924fc83b81230d862226287be5 has an unsigned Android 16/API36, AAB packaging and emulator-only verification workflow in progress (GitHub Actions run 52823561611). It does not publish a signed APK/AAB or touch main; only evidence files. Installed Velnox 1.0.33 remains unchanged. CI success still pending at this checkpoint.
