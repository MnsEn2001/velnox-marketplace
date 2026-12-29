# Enterprise marketplace execution — 2026-12-29

This is an implementation and acceptance backlog, not a claim that Velnox has enterprise capacity or real-money launch readiness. Keep the current design theme, genuine data sources, free-first operation, one customer payment for multiple sellers and buyer-selected carrier per shop. Live video and paid services remain deferred.

## Reference evidence

Adapt information architecture, not artwork/branding or unsupported claims:
- [TikTok Shop Seller Center order work queues](https://seller-th.tiktok.com/university/essay?identity=1&knowledge_id=6837801752626946&role=1), [product SKU search and management](https://seller-th.tiktok.com/university/essay?knowledge_id=6837816604690177), [inventory](https://seller-th.tiktok.com/university/essay?knowledge_id=6837818890553090), [returns and evidence](https://seller-th.tiktok.com/university/essay?knowledge_id=4227429091264258): actionable queues, stock versus reserved inventory and clear ownership/appeal.
- [Lazada Thailand seller help](https://sellercenter.lazada.co.th/helpcenter/s/faq) and [LazMall performance guidance](https://m.sellercenter.lazada.co.th/portal/register/lazmall/joining): separate product, fulfillment, refunds, finance, performance and policy workflows. Do not copy their thresholds.
- [Shopee Thailand order status](https://help.shopee.co.th/portal/4/article/80590?seo=1), [returns](https://help.shopee.co.th/portal/4/article/80427?seo=1), and [Shopee Seller app](https://play.google.com/store/apps/details?id=com.shopee.shopeeseller): distinct order stages, actionable support and evidence.
- [Stripe Thailand marketplace restrictions](https://support.stripe.com/questions/stripe-thailand-support-for-marketplaces?locale=th-TH): separate charges/transfers are not supported for a Thailand platform; preserve the one-payment requirement, do not enable Live or substitute per-shop payments without a new decision.

## Read-only production checks, 29 Dec

- Cloudflare: three canonical production Pages sites successfully deployed identical commit `76362e61d7e0c711e9e51eb91274d8be3cb15713`; the public product UI was visually and interactively checked. Real catalog price 590 THB × 2 = 1,180 THB, no charge/order made. R2 bucket `velnox-storage` exists. Worker names present: velnox-api, velnox-identity-qa, velnox-seller-qa, velnox-center-qa.
- GitHub Actions for main `a84959e67844e51124c7d323203634cf2cd0994b`: portal regression, native Android verification and Flutter preview builds all completed successfully. Not a new signed mobile release.
- Neon aggregate-only read-only check: all five schema gates and all seven consistency gates returned zero failures. One active staff credential, one enabled operator grant and one consumed owner invitation: owner enrollment gate now passes. The other MVP gates remain blocked: no verified merchant or genuine in-stock listing candidate, 11 public test/unverified listings, zero active non-test carrier offers. The no-origin/no-parcel checks return zero only because no candidate shop/product exists.
- Stripe MCP: existing TH Sandbox only, charges_enabled=false, payouts_enabled=false, details_submitted=false, pending_verification. No principal, customer or financial data copied; no provider or production DB mutation.

## Prioritized implementation and acceptance

| Workstream | Next acceptance milestone |
|---|---|
| Buyer | Search/catalog, purchase options and addresses; only eligible cart items selected, consistent cart totals and buyer-controlled carriers; order support, cancellation/return requests with status and evidence; recommendations only with consent. |
| Seller | Actual actionable own-shop queues, draft readiness and product evidence, SKU/inventory search & available/reserved stock; fulfillment origin/package, own orders and support; settlement reports only from reconciled records. |
| Center | Scoped operator capability dashboard, order and support queues, searchable/paginated case details, explicit confirmations and audit; no raw PII directory or ungranted moderation. |
| Mobile | Android/Flutter parity for option selection, cart, checkout, native login and account settings; signed Android artifact verification plus physical device; iOS simulator until Apple signing exists. |
| Backend | Verified-purchase reviews, owner/order line/product/shop matching, one per eligible paid delivered line, disabled by default until migration/RPC/HTTP/moderation and privacy tests pass; test-only versus real ledger and payment isolation. |
| Launch | Genuine approved sellers/products, real rates and origin, provider qualification/verification and genuine Sandbox events, partial-refund reconciliation, backup/restore, monitoring and load tests, policies and launch approval. |

Work in independently tested slices. Keep the production surfaces on verified commits; release separately from database migrations and mobile signing. A canonical page returning HTTP 200 does not demonstrate authenticated access, shipment, charge or payout. Do not enable unverified UI controls just to fill a page.
