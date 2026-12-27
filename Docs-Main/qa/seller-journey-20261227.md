# VelSeller order workspace and profile audit • 2026-12-27

## Benchmark decisions
- [TikTok Shop Thailand Seller Center guide](https://seller-th.tiktok.com/university/essay?knowledge_id=4428145186359042) explains the seller app's operational flow across orders, products, stock, messages and analytics. Velnox uses task-oriented dashboard links to the order queue, not invented company totals.
- [Shopify order filtering](https://help.shopify.com/en/manual/fulfillment/managing-orders/viewing-orders/filtering-orders) describes narrowing an order list by search and payment/fulfillment status. Velnox implements status queues, separate payment filtering, text search across loaded order number/product/carrier and date/amount ordering. Counts and search are explicitly limited to retrieved records; pagination is real.
- [Shopify order detail](https://help.shopify.com/en/manual/fulfillment/managing-orders/managing-order-details) separates product records, amounts and operational information. The new Velnox view separates line items, buyer-selected shipping, payment summary and the existing after-sales request workflow. It intentionally does not offer actual dispatch, refunds or payout controls.

These are original Velnox screens using the existing brand and Squircle tokens, not visual copies or externally hosted components.

## Real public site audit (before this change)
- Actual `https://velseller.pages.dev/` root routed to the overview, then guest to `/auth?marketplace=1`. Visually inspected the actual log-in form, payment restriction notice, responsive desktop layout, genuine Turnstile and disabled submit.
- On actual browser page switched Thai→English (English text rendered), toggled password visibility (input type text), restored Thai. Clicked approved seller sign-in to `/auth?qa=1`; visually inspected the separate authorized sign-in and clicked back to primary marketplace sign-in.
- No actual login, CAPTCHA solving, credential submission, payment, product moderation, withdrawal, order mutation or seller data read was attempted on production.

## Source changes
- `PrimarySellerOrders.tsx`: seller-only workspace for order status filters/search/sort, honest loaded-record counts and pagination, detailed line items/delivery/support/payment, and simulated finances with individual credit drill-down. Status/payment/sort filter URL survives detail navigation. No fictitious totals or tracking. Seller cannot edit buyer-selected carrier.
- Scope safety: rejects every foreign-shop row, wrong owner echo and session change during read, verifies active marketplace session before/after response, invalidates stale data on visibility/focus, and prevents paginating if the session belongs to a different store.
- `PrimarySellerOverview.tsx`: links directly to pending payment, processing and shipped queues using actual loaded counts.
- `PrimarySellerProfile.tsx`: clear real store identity/verification, explicit media limitation, name/description lengths, discard changes, linked shipping and inventory operations/account management; revalidates existing session when tab resumes and hides unauthorized profile data.
- `scripts/verify-seller-journey-20261227.cjs`: intercepted local compiled UI fixture, four responsive widths, status/search/sort/payment/pagination, order detail and acknowledgement, finance drill-down, wrong owner/row and mid-request switch rejection, profile discard and scope revalidation. No production requests.

## Remaining gaps
Actual authenticated production Seller sessions have not been tested. Product/stock/draft/variants and dispatch origin configuration use supported scoped APIs; product moderation and physical shipping need verified backend/provider capabilities. Test-only credit is not actual revenue, withdrawal, payout, charge or real fulfillment.
