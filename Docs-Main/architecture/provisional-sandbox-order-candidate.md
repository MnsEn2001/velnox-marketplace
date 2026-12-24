# Provisional Sandbox-only order candidate

Migrations 0027 and 0029, private source only. Do not mount routes or grant access until dedicated Sandbox credentials, verified account and test payment methods, webhook signing secret and a least-privilege test-only database role are ready. No default enabled inventory, no real stock copied, and no public identity or commerce table is written.

- One designated catalog product per provisional lease. A cart revision fences quantity changes; a quote records one explicitly buyer-selected test carrier, delivery fee, postal-code coverage and server price. Integer satang are rounded once to whole THB using floor, matching existing checkout.
- One order holds isolated stock units once. Only a bound, amount-matched, signed Sandbox event may mark it paid or restore test units. Duplicate events do not settle twice. Failure after provider creation keeps the original hold; retry uses its exact order/idempotency key. If it cannot retry within the provider's validity window, reconcile as an operator rather than freeing stock blindly. A signed late paid event after release requires reconciliation.
- No shipment, payout, refund, real order or identity changes, and no simulated seller balance or link to independently enrolled provisional sellers. An explicit authorized seller mapping would be needed. No multi-item or multi-shop orders.
- Local SQL tests use a deterministic injected Stripe responder through the existing adapter, not an external charge. Before enabling, add real server-side provider readiness, first-party route and CSRF/session controls, real Stripe Sandbox verification, and operational recovery of network-ambiguous holds.

## Private route acceptance candidate

The implementation is now wired behind the explicit default-off PROVISIONAL_SANDBOX_CHECKOUT_ENABLED=1 flag on both the canonical Pages function and private Worker. Do not set it for preview URLs or before verifying the operator-owned test setup. Existing account-level Stripe variables do not activate this lane. Configure a distinct least-privilege PROVISIONAL_SANDBOX_DATABASE_URL and Sandbox-only PROVISIONAL_SANDBOX_STRIPE_KEY, PROVISIONAL_SANDBOX_STRIPE_ACCOUNT, PROVISIONAL_SANDBOX_STRIPE_METHOD_CONFIG and PROVISIONAL_SANDBOX_STRIPE_WEBHOOK_SECRET, with STRIPE_MODE=test. Production-form credentials, secret keys with live prefixes and full-access secret keys are rejected. Operator must apply migrations 0027, 0029 and the 0030 seller-credit function before mounting webhook settlement. The complete declared role grants and database provisioning remain outside this patch.

On https://velshop.pages.dev use /api/auth/provisional/sandbox for web, /api/mobile-auth/provisional/sandbox for mobile. GET /status only; all remaining actions POST with strict JSON and sandbox:true.

| Action | Additional JSON parameters | Result |
|---|---|---|
| cart | productId UUID, quantity 1–99 | revision |
| delivery | productId, quantity, postalCode (five digits) | test carrier offers |
| quote | productId, quantity, postalCode, rateId UUID | quoteId and exact cost/shipping |
| start | quoteId UUID | orderId and provider-hosted Checkout URL |
| order | orderId UUID | owner-scoped status and cost/shipping |

Stripe sends raw signed POST to /api/stripe-sandbox/provisional. A signed event's connected-account value must match the configured sandbox account when present; the account and payment-method configuration are checked via Stripe GETs (no redirects) before new payment actions and valid webhook settlement. Invalid signatures never initiate relay calls. A webhook is the only route establishing paid status; Checkout return/cancel URLs do not establish it. Failure to reach the settlement dependency keeps Stripe's delivery pending. The seller-credit callback is mandatory in this route and runs in the same transaction after proof; without an authorized explicit mapping, the credit function must not invent a seller linkage.
