# Primary marketplace order history and payment-test credit

The canonical buyer web and mobile read real order records from the primary marketplace. Seller reads are scoped to the seller's active shops; seller sees only order snapshots and carrier name/service, not buyer PII or provider IDs. Buyer and seller both see payment-only Stripe Sandbox labels. Neither these endpoints nor the UI can ship, change the buyer's carrier, pay out, refund, mark paid, or collect real money.

## Gate / deployment

Apply mirrored 0045 only after 0041–0044 have been reviewed and applied to the intended database. Create two independent login roles with no role inheritance, raw table/column access, or admin privileges:
- `velnox_primary_buyer_order_reader`: schema usage on `velnox_marketplace_auth`, EXECUTE only on `primary_buyer_orders(text,text,uuid,uuid)`.
- `velnox_primary_seller_order_reader`: schema usage on that schema, EXECUTE only on `primary_seller_orders(text,uuid,uuid)` and `primary_order_credits(text,uuid)`.

Do not grant the internal helper functions or reuse auth/checkout/reconciler/owner secrets. Configure distinct Worker secrets `PRIMARY_BUYER_ORDER_DATABASE_URL`, `PRIMARY_SELLER_ORDER_DATABASE_URL`. After verifying least privilege, enable `PRIMARY_ORDER_READ_ENABLED=1` on private Worker and canonical Pages. Read access is independent of new checkout creation, so pausing payment does not conceal existing orders. Default disabled.

## Contract

Buyer: GET `/api/auth/provisional/commerce/orders` and `/orders/:id`; bearer mobile uses `/api/mobile-auth/provisional/commerce/`. Seller: GET `/api/auth/provisional-seller/orders`, `/orders/:id`, `/order-credits`. Lists accept only optional `?cursor=<last-owned-uuid>`, up to 30 records. No raw IDs from another account, no password/email/address or private Stripe identifiers. Credits are simulated and not withdrawable, sourced from already-reconciled canonical orders; no legacy fixtures.

## Evidence

Disposable PostgreSQL both migration lineages: primary checkout issue/redeem/reconcile plus order read, buyer web/mobile and seller scope, cross-owner detail/cursor denial, raw grant denial, same-origin gateway. Provider calls were fixture-only and no live DB/app changes made. Gateway and shared decoder unit tests; Worker dry run and web builds. Android/Flutter checkout candidate is separate until platform builds pass. No APK/IPA claim from a source-only candidate.
