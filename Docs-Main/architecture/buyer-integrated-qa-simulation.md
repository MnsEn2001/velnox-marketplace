# VelShop integrated isolated buyer simulation

Base verified: GitHub main `f062a51e83b1da012319658b8cd9e56d56c9beb5`.
Run `scripts/verify-buyer-auth-checkout-postgres.sh` with the same local
embedded PostgreSQL binaries/module as the other schema QA scripts. It creates
an ephemeral loopback PostgreSQL cluster, unsets cloud DB settings, imports
actual Pages identity gateway and Hono app, and mocks only the DB connection
adapter to local PG and outbound Siteverify endpoint. Only this fixture
runner treats deterministic Siteverify answers as valid; the application code
and hosted CAPTCHA are unchanged. No cloud credentials, SMS, email or real
Stripe call are used.

Observed passing:
* QA-only password registration, no ownership claim or email challenge,
  actual 600k hash, incorrect host and action rejected, rate limit 429,
  duplicate signup 409 after advancing disposable window, wrong password
  401, incorrect Origin 403, one-time Turnstile response, cookie-only session,
  actual /me identity/role, refresh rotation, logout and stale session denial.
* The exact authenticated buyer ID proceeds into real candidate shipping and
  checkout services against the same PostgreSQL data: two seller stores,
  selected carriers, exact 425.00 THB, quote/checkout idempotency, variant
  reservations, selected-only cart removal. The real Stripe Sandbox client
  builds a request with fixture provider response; actual webhook
  signature verification rejects tampering and accepts synthetic event once.
  No settlement/physical delivery.
* Explicitly verify that actual existing HTTP cart/quote/checkout routes
  still return 503 with valid QA credentials. Candidate commerce is safe
  service-level simulation, not an end-to-end on-site checkout yet.

Next necessary implementation: dedicated, first-party, exact-origin,
QA-marked buyer HTTP routes for address/cart ownership, shipping offer
selection, sandbox batch/session status and verified Stripe test webhook;
integrate original UI only after isolated authorization and route tests.
Do not expose legacy checkout or remove readiness checks. A successful
auth/commerce database test never proves hosted provider/real UI success.
