# Primary delivery preview (no checkout enabled)

Canonical buyer web and native API:
`POST /api/{auth|mobile-auth}/provisional/commerce/shipping/quote`.

This uses the existing shipping request contract:
`{addressId, cartItemIds?, buyNow?:{productId,variantId?,quantity},
selections:[{shopId,offerId}]}`. Cart selection and buy-now are mutually
exclusive. Only the active primary buyer session's actual address/cart is
eligible, and products require current published status, active shop/owner,
and actual seller verification. No identity or KYC status is promoted.

First request with no selections returns available configured **non-test**
carrier offers (maximum 40 per shop; each shop needs a buyer-selected offer).
Missing real configured coverage yields HTTP 422 `NO_DELIVERY_OFFERS`.
Unconfigured fees are not estimated, simulated or silently substituted.
Selected results are priced in satang with one whole-THB rounding discount,
as in `BuyerShippingService`. Every response is a nonbinding preview:
`previewOnly:true, checkoutReady:false, quoteId:null, expiresAt:null`.
No product, cart, address, quote, order, stock, payment or shipment is written.

Apply the identical SQL migration 0039 in the chosen schema lineage, grant the
primary buyer role `EXECUTE` on
`velnox_marketplace_auth.primary_delivery_preview(text,text,uuid,uuid[],uuid,uuid,int,jsonb)`,
and keep `PRIMARY_DELIVERY_PREVIEW_ENABLED=1` off until verified.
Do not grant raw address or financial table access.

## Why order creation is still gated

`SandboxCheckoutService(db,"primary")` already performs real catalog,
inventory and orders with payment_environment=stripe_sandbox. But its direct
SQL reads address snapshots and locks and writes many underlying commerce and
financial tables. The current credential is not permitted to execute those
raw operations. Enabling RLS globally without a complete grants audit could
break other app roles; adding unrestricted SELECT/UPDATE would expose PII
and financial data. The next increment needs narrowly scoped transactional
RPCs for quote creation/redeem/order holds and immutable verified Stripe-event
reconciliation, or audited request-actor RLS and dedicated transaction
credentials, covering both buyer and reconciler scopes. Keep mode/quote lookup
isolated from legacy pilot, use real non-test delivery configuration, a Stripe
restricted Sandbox key and verified test-account/method/webhook setup before
allowing stock holds. No dispatch or withdrawal is implied.

The isolated test runs the actual Pages handler and Hono with real fresh
PostgreSQL records, compares pricing against the existing primary
`BuyerShippingService` using the same synthetic fixture, and checks that
the execute-only caller cannot query raw addresses or alter stock. It does
not call any carrier or Stripe provider.

## VelShop entry point

For a primary account the original `/checkout` route has a dedicated preview:
normal address and selected-cart or buy-now handoff, explicit per-shop
carrier selection, server-computed subtotal/shipping/whole-THB total, and a
disabled payment control. A changed address, cart or carrier aborts the old
request and invalidates its total. The primary cart summary is explicitly
merchandise-only until shipping is known. Legacy checkout remains separate.

The UI decoder rejects test-only rates, payable quote IDs, incomplete
selected totals and non-whole-THB totals. Local checks:
`bun test apps/velshop/src/lib/primary-delivery-preview.test.ts`,
Worker/VelShop typechecking, VelShop production Vite build, and the isolated
profile, seller-products and delivery-preview PostgreSQL scripts.
Optional offline Chromium fixture:
`PLAYWRIGHT_MODULE=... CHROMIUM_EXECUTABLE=... node scripts/verify-primary-delivery-browser.cjs`
after building `apps/velshop/dist`; the fixture never accesses the live origin.

## Exact browser customer (0060)
The original browser checkout sends `X-Velnox-Commerce-Owner` for real and simulated nonbinding delivery previews. The gateway and Worker require it for authenticated web requests and verify success echoes the exact owner. The new EXECUTE-only RPC checks and locks the active matching buyer session and customer before calling the unchanged read-only preview/review engines. Test rates remain isolated from genuine rates; no quote, reservation, order, payment or dispatch is created. Native bearer-only compatibility remains intact; if a native client explicitly supplies an owner it must match. No raw table grants or new enabled payment capability.
