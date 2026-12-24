# Isolated VelShop buyer checkout HTTP candidate

**Not deployed; no actual Stripe API call.** The Stripe Sandbox account was
reported charges_enabled=false/details_submitted=false/pending verification.
Keep checkout readiness **false** until Stripe approves the account and the
payment configuration/webhook secret are explicitly verified.

## Integration contract

* Exact QA origin `https://velshop.pages.dev`. Same private identity Worker
  and same isolated marker DB as buyer auth; no primary database grants.
* `workers/api/src/routes/buyer-qa-checkout.ts` exports
  `buyerQaCheckoutRoutes`. In the private identity Worker Hono app allow only
  the exact supported method/path pairs under `/api/buyer-qa`, then mount
  `app.route("/api/buyer-qa",buyerQaCheckoutRoutes)`. Do not broadly allow
  legacy customer, payments, seller or admin routes. Hono middleware checks
  explicit QA flag, exact marker, current customer session/role, exact user
  origin, bounded request data and scoped SQL.
* Shared dispatch for `functions/api/buyer-qa/[[route]].js`: import
  `isBuyerQaCheckoutRoute,buyerQaCheckoutGateway` from the separate
  `packages/shared/cloudflare/buyer-qa-checkout-gateway.mjs` helper. If
  `isBuyerQaCheckoutRoute(new URL(context.request.url).pathname)`, return
  `buyerQaCheckoutGateway({request:context.request,binding:context.env.VELNOX_API})`,
  otherwise dispatch exact profile/media routes separately. No bearer/raw
  refresh token forwarded. No client-selected upstream. Webhook is not
  routed via Pages; signed webhook stays disabled until approved provider
  readiness and dedicated callback route are verified. Never open a legacy
  Stripe endpoint instead.
* `ENVIRONMENT=qa`, `AUTH_QA_PASSWORD_SIGNUP=1`, `AUTH_QA_EMAIL` and exact
  `AUTH_QA_DB_MARKER` existing, separate explicit `BUYER_QA_CHECKOUT_ENABLED=1`
  (otherwise all routes 503). Checkout requires `BUYER_QA_STRIPE_READY=1`,
  `STRIPE_MODE=test`, dedicated test key (`sk_test_`/`rk_test_`),
  approved `STRIPE_QA_PAYMENT_METHOD_CONFIG=pmc_...` and test webhook signing
  secret (`whsec_...`), stored through secret managers only. All variables
  absent by default; do not set readiness merely to demonstrate UI. Cart and
  shipping can be checked separately while checkout reports false.
* Endpoints: GET status, addresses, cart, checkout/{uuid}; POST
  addresses/create, cart/add, cart/remove, shipping/quote, checkout. Only
  authenticated owner IDs from the session. Checkout body contains quoteId
  only. User cannot submit price, other owner, payment intent or carrier fee.
* Webhook path POST /stripe/webhook is signed Sandbox only and no browser
  route. Missing/invalid signing config, wrong mode, wrong amount/session or
  duplicate event fail closed / idempotently handled.

## SQL prerequisites and access (QA database only)

Apply clean migrations through 0011 and 0016 (plus later valid prerequisites)
on the marked isolated branch. Seed synthetic approved QA products/variants,
shops, sellers, and test-only carrier offers with explicit `is_test=true`.
No real carrier, seller settlement or real payment. The API's operational QA
role must have the existing identity/session permissions and SELECT on
`velnox_qa_environment`. Do **not** grant a production DB owner credential.
The exact required operations for the new routes/service are listed below;
scope them to a dedicated role in the marked QA branch and test the actual
grants before hosted enabling. Never run this grant plan on primary.

Address/cart/shipping stage: SELECT `users,sellers,shops,products,product_variants,
inventory_reservations,addresses,carts,cart_items,platform_delivery_offers,
buyer_shipping_quotes`; INSERT on addresses,carts,cart_items,buyer_shipping_quotes;
UPDATE on carts/addresses (locking), cart_items.quantity/updated_at; DELETE
cart_items (owner-service guarded). Row locks also require UPDATE privileges
on at least one column of the locked users, shops, sellers, products, variants
and offers (e.g. a non-sensitive existing timestamp or id where necessary;
no API method mutates those). Review existing QA grants and choose minimal
column privilege. The actual checkout and webhook additionally require
SELECT+INSERT on sandbox_checkout_batches, sandbox_checkout_batch_orders,
sandbox_checkout_events, orders, order_items, payments, inventory_reservations,
order_buyer_delivery; UPDATE buyer_shipping_quotes.consumed_at,
products.reserved_quantity/total_quantity/updated_at, product_variants.stock,
inventory_reservations.status, orders.status/payment_status/paid_at/cancelled_at/updated_at
(and cancellation_reason if used by installed service), payments.status/updated_at,
sandbox_checkout_batches.stripe_session_id/status/stripe_payment_intent_id/updated_at.
No UPDATE/DELETE on immutable delivery snapshot; no seller settlement grants. The exact local QA role GRANT statements in the fixture test are verified under real PostgreSQL (non-owner login, auth plus checkout). No settlement INSERT or delivery UPDATE permission; this is local evidence, not a cloud migration. Review per-environment role before applying any grants.

## Evidence and release boundary

The local test `scripts/verify-buyer-auth-checkout-postgres.sh` uses the
original Pages auth gateway -> real Hono auth -> disposable PostgreSQL,
then the same newly authenticated buyer cookie through the new exact Pages
gateway -> mounted QA route -> same PostgreSQL. Local deterministic
Siteverify, injected Stripe Sandbox fixture, signed webhook fixture only.
Wrong origin/session/marker, invalid variant, out-of-stock, duplicate
NULL-variant concurrency, owner foreign address, exact two-store 425 THB,
Stripe disabled before reservation/provider contact, idempotent checkout and
webhook, selected-only cart, no settlements, logout/session revocation.
Legacy HTTP commerce remains 503. Positive route testing is local, not the
actual live site or actual provider. Original VelShop checkout UI is not yet
wired to this QA-only API, and test-only shipping is not a real shipping
agreement; only explicit QA user should ever see sandbox purchase controls.
