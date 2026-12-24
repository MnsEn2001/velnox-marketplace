# Provisional sandbox seller [candidate]

Requires `AUTH_PROVISIONAL_SIGNUP_ENABLED=1`, `AUTH_PROVISIONAL_SELLER_SANDBOX=1`
and migration 0028. Use the canonical VelShop web session. No shared VelSeller
cookie and no mobile bearer enrollment. The separate VelSeller surface should
use a reviewed origin-scoped session flow before exposing this feature there.

- `GET /api/auth/provisional/seller`: `{shop,balanceAvailable:false}`.
  A valid provisional account with no sandbox shop receives `shop:null`.
- `POST /api/auth/provisional/seller-enroll` accepts
  `{name,acceptSandboxOnly:true}`. Returns the same representation and is
  idempotent for the active lease. No system seller/staff role is created.
- Owner identity and expiry come from a live **web** credential, resolved in SQL.
  Clients cannot supply or select a shop, lease or seller ID. Expired claims
  cannot read their old shop and new claims never inherit old shop data.
- Grant the provisional runtime only `USAGE` on schema
  `velnox_provisional_seller` and `EXECUTE` on `enroll(text,text)` and
  `my_shop(text)`. Grant no direct sandbox shop table permissions.

The existing sandbox credits table references public shop IDs and is intentionally
not connected. Keep `balanceAvailable:false` until checkout and its Stripe test
events are reconciled against a separately approved sandbox-only catalog,
tenant mapping and simulated credit ledger. No real payout, shipments, balance
or live listings are exposed.

## Confirmed test credits (0030 candidate)

The existing public-sector sandbox credits remain separate. Operator-only
`velnox_provisional_seller.inventory_allocations` pairs an explicitly designated
test inventory product with a provisional shop; rows start disabled. Never grant
seller or checkout API credentials permission to insert or modify those rows.
An eligible mapping is snapshotted only for a newly reserved sandbox order.
Later mapping changes do not move old credits or backfill previously unmapped
orders. No stock, public catalog, public shop or public order is modified.

The Stripe Sandbox reconciliation runtime alone may execute
`record_test_credit(uuid,text,text,text,int)` in the verified paid event
transaction. The function checks receipt, order, test session, intent, exact
confirmed amount and original mapping. Unmapped orders receive no provisional
credit. A paid receipt appends once, for product subtotal capped by the actual
rounded sandbox total; shipping is not credited. Operation does not queue a
payout or effect real money.

The current shop owner API response includes `balanceAvailable:true` and
`balance:{currency:"THB",testOnly:true,withdrawable:false,totalSatang:string}`
after 0030. Read access is via `my_test_balance(text)` only. No enrolled shop
means `balance:null`. No historical/backfilled credit is implied.

## Canonical VelSeller portal (0031 candidate)

Turn on `AUTH_PROVISIONAL_SELLER_WEB=1` only after migrations 0028–0031, correct
VelSeller Pages service binding, production Turnstile hostname support, and
runtime grants for `velnox_provisional_seller.portal_summary(text)`. Existing
public provisional and seller-enrollment flags must also remain on. The original
VelSeller staff/customer login is unchanged; present this as a dedicated sandbox
entry point. Seller enrollment itself requires explicit opt-in on VelShop.

At `https://velseller.pages.dev/api/auth/provisional-seller/` the seller can use
`status`, `login`, `me`, and `logout`. Login requires the same provisional
password, a verified `password_login` Turnstile action for **VelSeller** and an
already-owned sandbox shop. Logout clears only the seller cookie. The host-only
seller cookie never goes to VelShop, and the database session surface
`seller-web` is not accepted by either the buyer checkout or mobile flows.
Login and `me` return only the sandbox shop and simulated balance, not a real
seller session, staff access, public store or payment entitlement.
