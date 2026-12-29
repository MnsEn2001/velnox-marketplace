# Seller draft workflow and stock preview

## Scope
VelSeller primary marketplace product management and inventory. Existing seller APIs and the Velnox theme are unchanged. No new production capability, subscription, payment or delivery claims.

## Workflow
- A review work queue sorts the loaded draft snapshot into items that pass known checklist requirements and items needing attention. Both queues link to actual catalog filters, and the user can clear those filters.
- The pre-submission dialog presents draft status, nonblank name, whole-baht selling/original price, no reserved stock, and active-category checks. These mirror seller product submit conditions in migration 0038, with the shop-bound wrapper in 0057. The category API is capped at 300; absence in a full list is inconclusive and is explicitly marked for server validation. The server remains authoritative; a passed local check is not approval. Seller verification is required to publish, not represented as a submission requirement. Zero-stock and empty description are advisory, not new hard requirements.
- Stock form previews available inventory (proposed total less current reservation) and identifies invalid inputs. No-op saves, under-reservation amounts and amounts above the API cap are disabled. The existing API confirms the actual saved values.
- Search matches product ID, name, category slug/localized category name, every variant label and SKU, including multi-word queries. The 200-record server snapshot cap is disclosed for counts and export.
- New and existing isolated browser regression fixtures use the real compiled app against intercepted canonical-origin responses only.

## Not covered
Real seller credentials and live authenticated writes, review activation by Center, real carrier tariffs, actual payments and payouts, and live fulfillment were not exercised or enabled. Shop verification and server moderation still govern publication.
