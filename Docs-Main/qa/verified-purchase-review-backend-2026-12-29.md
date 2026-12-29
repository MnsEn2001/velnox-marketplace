# Verified-purchase review backend stage — 29 December 2026

## Existing public contract correction

The catalog formerly returned legacy product rating/count columns despite its review detail and submit routes being unavailable. The edge mapper now returns `rating:null`, `reviewCount:null`, `reviewsAvailable:false`. Older clients requesting `popular` or `rating` sort receive newest results and an explicit `sortApplied` / `requestedSort` response. Unsupported positive rating filters return `422 REVIEWS_UNAVAILABLE`; no invented aggregate/query result is exposed. Duplicate query parameters return 400.

## Staged persistent storage

Migration 0078 is identical for the split Worker and clean schema lineages. It creates a private table and scoped RPCs for verified-purchase eligibility, one immutable buyer review per order line, idempotent exact request replay, and a redacted read of visible reviews with stable cursor/aggregate. New review state is **pending**. Eligibility requires the canonical primary web/mobile principal and expected owner, delivered and paid order, live immutable payment environment, matching successful payment, active verified seller, published product in that shop, no seller self-review or labelled test fixture. Unclassified, Sandbox, unpaid, absent-payment, undelivered and refunded orders are not eligible. The aggregate excludes hidden or non-eligible purchases. Public projection contains no identity, order, shop, request or payment identifiers. All new functions and table privileges are revoked from PUBLIC; no actual runtime permissions, Worker routes or flags are granted.

## Verification

Offline edge suite: `cd platform/edge && npm test` (14 passed, 0 failed). A separate in-memory PostgreSQL WASM suite applied all tracked migrations to each fresh lineage and tested ownership, surface binding, revoked sessions, wrong owner/line, payment and delivery eligibility, Sandbox and self-review rejection, star and comment bounds, persistent idempotency, one-per-line, pending privacy, redacted pagination, accurate aggregate/distribution, refund and moderation exclusion, and absence of PUBLIC table/RPC grants.

Optional local-only reproduction (does not require variables pointing to any actual database):

```sh
npm install --prefix /tmp/velnox-review-pg --ignore-scripts --no-save @electric-sql/pglite@0.3.15
VELNOX_REVIEW_PGLITE_ROOT=/tmp/velnox-review-pg/node_modules/@electric-sql/pglite \
  node database/tests/primary-verified-purchase-reviews-pglite.mjs
```

## Remaining gates before release

Do not enable review writing or public reading yet. The new persistent capability is a database stage and **not** a verified live delivery flow. Add and test separate seller response/report ownership and staff moderator MFA/capability/decision audit workflow, publication state controls (including content privacy), read contract adapters, backend rate limiting, web/mobile scoped clients, and verified real payment/fulfillment integration. Production is still Sandbox-only for payment. Require the regular disposable PostgreSQL CI, schema role review, explicit authorization for deployment/migration, and production acceptance without test records before real reviews can publish. No live databases, users, settings or payments were touched during this stage.
