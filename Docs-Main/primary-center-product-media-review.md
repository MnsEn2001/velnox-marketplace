# Primary Center review of product photographs — 0047

This adds to the existing VelCenter product review interface, not a new portal.
**Candidate only; flags remain off.** No real accounts, storage objects or grants are created by migration.

- The primary Center operator must have a current password+TOTP session and the existing explicit primary reviewer grant. QA and ordinary staff cannot read pending attachments.
- The private Pages service binding accepts two same-origin JSON POST routes:
  /api/center-qa/product-review/media/list (productId) and /api/center-qa/product-review/media/read (productId, assetId).
  The latter returns a bounded JPEG, PNG or WebP with private/no-store and same-origin policy. The UI receives no raw object keys, credentials, seller personal information or signatures.
- Only ready, provenance-bound attached photos for an actual pending-review product are returned. Detached, draft, unapproved, unrelated, and missing images cannot be read on these routes; the public buyer endpoint remains publication-gated.
- The reviewer must confirm after images load; failed reads/decode block the approve action. The exact ordered gallery IDs are sent with the approval. The migration locks the product and compares that ordered set against the actual ready attachments, writes the moderation event and a linked immutable image-review audit in the same transaction. Empty galleries are explicit; the old RPC can approve a product without attachments but cannot approve one with a gallery. Rejection does not require a gallery because it does not publish anything.
- No new public R2 route, object ACL, seller identity or staff credential is introduced. Same private bucket as seller media; only CENTER_PRIMARY_PRODUCT_MEDIA_BUCKET is required, read-only code path.
- Keep CENTER_PRIMARY_PRODUCT_MEDIA_ENABLED=0 until both migration lineages are tested, actual operator grants are verified and the exact Center private Worker service/Pages gateway are deployed together. Never enable public photo serving before this review gate is active. The Center runtime remains the dedicated least-privilege primary staff role; no table reads or writes.
- After applying 0047 through the approved migration process, grant only these RPCs to that existing role (never PUBLIC):
  public.center_primary_product_media_list(text,text,uuid),
  public.center_primary_product_media_read(text,text,uuid,uuid),
  public.center_primary_product_review_decide_media(text,text,uuid,text,text,uuid[]).
  Bind the existing private velnox-storage bucket (CENTER_PRIMARY_PRODUCT_MEDIA_BUCKET). Do not create a new bucket, paid service, or synthetic live operator. Enable only along with CENTER_PRIMARY_ENABLED and CENTER_PRIMARY_MODERATION_ENABLED after real configuration has been reviewed.
- Verification: scripts/verify-center-primary-identity-postgres.sh on both migration lineages, including real local MFA, grant checks, stale/missing/reordered IDs, image read through actual gateway + Worker, unauthorized/QA/cross-site refusal and audit. Browser script scripts/verify-primary-center-product-media-browser.cjs uses local built UI and fixture bytes, not live photos or accounts.
