# Primary marketplace checkout (payment-only Stripe Sandbox)

This candidate uses canonical primary marketplace accounts, catalog, cart, addresses, orders and stock. Only the payment is simulated. Default-off, never a real charge or transfer.

## Release prerequisites

- Verify the current canonical Pages source and retain the original UI. Apply 0041–0044 in order on the intended Neon branch after an authorized backup and migration review. Do not grant application credentials raw SQL access.
- Provision distinct runtime credentials named `velnox_primary_checkout_runtime` and `velnox_primary_stripe_reconciler`. Use schema usage and **only** the five buyer RPCs in `primary-checkout.ts` for the former; grant only `public.primary_stripe_reconcile(text,text,uuid,text,bigint,text,text,text)` to the latter. Do not assign membership in owner/admin roles. Credential URLs are Worker secrets, not client variables.
- Use documented actual carrier tariffs from authorized Center staff (0042); the buyer selects each shop's carrier. No fixture tariffs or fabricated seller verification in the public database.
- Configure dedicated restricted Stripe **test** credential, active Sandbox payment-method configuration, expected Sandbox account and dedicated signed webhook. Verify charges enabled in Sandbox and test webhook delivery before turning on creation. No live key, payout or physical dispatch.
- Set `PRIMARY_CHECKOUT_RECONCILE_ENABLED=1` independently on private Worker and VelShop Pages after signed webhook/reconciler verification. Enable `PRIMARY_CHECKOUT_ENABLED=1` only after all gates pass. Turn creation off independently to pause new holds; retain reconciliation and owner order reads.
- Environment secrets: `PRIMARY_CHECKOUT_DATABASE_URL`, `PRIMARY_CHECKOUT_RECONCILER_DATABASE_URL`, `PRIMARY_CHECKOUT_STRIPE_KEY`, `PRIMARY_CHECKOUT_STRIPE_WEBHOOK_SECRET`; provider configuration/account and the test-mode flag are server-only. Do not log or commit credentials.

## Flow and verification

Canonical web uses owner-scoped same-origin cookie; native client uses bearer session. Status is fail-closed. Buyer reviews exact server quote, confirms test-only payment, then a transaction creates one order per shop and a single stock hold; retries reuse the quote/batch and Stripe idempotency key. A verified Stripe Sandbox event, not redirects, commits or releases stock and records simulated seller credits exactly once. Return UI reads owned batch status only. A provider timeout does not automatically release stock: ambiguous holds need operator reconciliation against the provider. No production charge/payout or real carrier dispatch.

Run the disposable local PostgreSQL scripts `scripts/verify-primary-checkout-hold-postgres.sh` and `scripts/verify-primary-stripe-reconciliation.sh` against both migration lineages, the Pages gateway test, Stripe provider fixture tests, API typecheck/dry-run and original shop build. Provider fixtures are not proof of a live Sandbox acceptance. Review actual signup/login, buyer/seller/Center permissions, device checkout, signed webhook delivery, and seller ledger visibility before enabling.

## Candidate owner fence (0061, not enabled or deployed)
Browser checkout status, real-rate Sandbox quote/start, and receipt require `X-Velnox-Checkout-Owner`, matching the rendered buyer. The private Worker invokes exact-owner RPC variants for every SQL step, including attach of the verified Sandbox session ID. They recheck and lock the valid session and customer using the existing buyer-lock order, then delegate unchanged quote/hold/reconciliation behavior. Gateway/client verify the success owner echo and a fresh browser cookie check prevents a stale asynchronous payment redirect after an account switch. The same pending quote is retained; older native bearer-only RPCs remain compatible. No real charges, payouts, shipments, new provider capability or payment gates enabled.

Do not deploy this candidate's Pages/Worker until 0061 is applied and the five owned RPCs have explicit EXECUTE for the existing dedicated checkout runtime (do not grant internal owner guard, opposite reconciler or PUBLIC). Keep original buyer RPCs for native and the signed webhook independent; missing optional owner RPCs do not block reconciliation. Test both role boundaries and exact canonical configuration after coordinated deploy. It is deliberately kept out of the live deployment branch while payment activation and provider/tax checks remain pending.
