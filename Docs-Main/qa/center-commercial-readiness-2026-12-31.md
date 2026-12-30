# Center capability release readiness (read-only)

Checked 31 Dec ICT using scoped Cloudflare metadata + Neon aggregate/catalog privilege checks. No credentials, individual records, flags or grants were changed.

- Center Worker active version `b9a2f742-aa7c-4375-ac3f-f35242c30fb1`: primary overview flag 1; product moderation flag 0; product-media and carrier-tariff flags absent; no R2 binding on Center Worker.
- One active owner credential/operator exists; zero enabled product reviewer grants, zero enabled carrier-tariff grants, zero pending-review products.
- `velnox_center_primary_runtime` has no EXECUTE for product-review queue or decision, and no EXECUTE for carrier tariff list; no raw reviewer-grants table access. Separate QA runtime remains denied.
- Product decisions already exist, but `center_primary_product_review_decide` intentionally cannot publish a product with photos without exact reviewed asset IDs. The media-aware decision path requires the scoped media RPCs and private R2 binding; enabling only a menu would not make it work.
- Existing owner, MFA, session and verified seller publication constraints remain essential. No real eligible seller/product/rate exists per MVP gate. Therefore do not claim moderation, shipping-rate management or real commerce is operational merely from UI or fixture tests.

## Next scoped activation after owner approval
1. Owner verifies MFA login in their own device/session. Explicitly approve owner as the initial reviewer (one active owner only, no admin or general seller role grants) and verify rollback/revocation procedure.
2. Verify runtime's current bindings/role, exact existing function signatures and R2 private bucket. Grant EXECUTE only for the specific product review queue/decision and media list/read/decision RPCs needed; no raw table permissions. Add only one enabled reviewer grant for the confirmed owner. Keep QA runtime separate. Stage a new Worker version preserving other bindings and set only the product-review/media flags and private R2 binding after approval. Test a controlled seller draft through actual upload, preview, approval/denial and audit event, never publish a fixture as commercial stock.
3. Carrier setup is a separate gate: real fulfillment origin, verified carrier/service/rates and explicit authorization for restricted list/create/disable RPCs and owner tariff grant. No synthetic tariffs in production.
4. Financial/refund/staff-management modules must wait for real backend capability and provider/role evidence, not fake UI actions. Keep Stripe Sandbox, LINE deferred and one-payment-multi-shop model.

This is diagnosis/plan only, not a grant, live change, or claim of full commercial readiness.

The existing read-only database smoke and consistency SQL also returned 0 failures for all 12 checks (required relations/RPCs, sandbox guards and no physical dispatch, valid reserved-variant index, stock/reservation consistency, no sandbox actual settlement or cross-environment batch). No records were written. This does not establish real carrier/provider acceptance.
