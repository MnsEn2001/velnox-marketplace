# Primary marketplace product review (0040)

This extends the **existing private VelCenter MFA operator** service and
original review UI, not the legacy broad admin router. Primary use additionally
requires migration 0041 and the independently verified real human primary
operator credential, marker and dedicated runtime described in
[primary Center identity](primary-center-identity.md). QA credentials/markers
are denied. The primary queue returns actual pending products belonging
to a canonical marketplace credential owner, not a synthetic pilot catalog.
Other historical paths require their own review and are intentionally excluded.

## Release and permissions

- Apply 0040 and additive correction 0041 in the chosen schema lineage.
- Keep `CENTER_PRIMARY_MODERATION_ENABLED=1` off until explicitly authorized.
  When on, the existing `/api/center-qa/product-review` and
  `/api/center-qa/product-review/decision` choose the primary scope exclusively;
  there is no fallback to the QA queue. When off, the old QA flag behaves as before.
- Grant the private Center runtime EXECUTE on
  `public.center_primary_product_review_queue(text,text)` and
  `public.center_primary_product_review_decide(text,text,uuid,text,text)`
  only. Do not grant helper execution, table writes or credential administration.
- A trusted operator must explicitly enable the intended existing MFA reviewer
  in `public.center_primary_product_reviewer_grants` (0041). Old QA-linked
  candidate grants are not used. There are no seeded grants.
  Existing admin/owner/center-admin/center-superadmin review roles remain
  necessary, but their role alone is insufficient. Grant changes are checked
  against current MFA session, live credentials and database role on each call.
- Readiness reports capability configuration, not the current user's authority.

Primary queue: `{scope:"primary_marketplace",products:[...]}`, bounded to 50.
Each product includes name, shop name, price (satang), currency/status,
`publishEligible` and a bounded `blockedReason` enum. There is no seller email,
address, phone, KYC document, credential or payment data in the queue.
Approval is only `pending_review -> published` after server-side seller
verification, shop, owner, category, currency and product checks.
Rejecting a pending product requires a reason and moves it to `delisted`.
Status and audit record (actual actor ID, previous/next state and reason)
are committed atomically. No self-review, seller self-publishing, KYC promotion,
payments, payouts or fulfillment are enabled. The existing QA overview panel
remains explicitly synthetic; this patch does not migrate unrelated Center
features.

Reproduce with `scripts/verify-center-qa-product-review-postgres.sh` against
a disposable local PostgreSQL. Tests exercise the actual private Pages gateway,
password+TOTP (and optional fixture machine credential), actual primary seller
draft/submit RPC, approval/reject, unverified denial, concurrent and revoked
decisions, audit rollback, and the prior QA moderation scope.
