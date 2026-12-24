# Velnox — primary marketplace with Stripe test payments only

Owner correction 2026-12-23: normal marketplace data and experiences are not a
sandbox. Use the existing project and canonical Pages sites, primary Neon
database, normal buyers/sellers/shops/products/stock/carts/orders; Stripe alone
runs in Sandbox (no live charges or withdrawals). Preserve original UI and icons.
Live streaming is deferred.

## First slice and safeguards
- Migration 0033 creates a normal `public.users` row with explicit unverified
  email and stores only peppered bcrypt credentials and scoped session transport
  in `velnox_marketplace_auth`. No 30-day reset or auto-link to existing identities.
- Web and mobile resolve the same real account ID. Seller web has its own
  cookie bound to a real shop owner. Registration and seller enrollment are
  idempotent. The seller/shops records are normal, not fixture records.
- Seller email/KYC verification is not fabricated. Staff controls remain in place.
- Old provisional records are preserved. No automatic account/identity merging
  or user deletion. If legacy accounts exist, migrate only after password
  verification and a collision check. No automatic email-based recovery/link.
- Migration 0034 marks the payment environment on canonical orders, forbids
  changing a test payment into live, physical dispatch and real settlement.
- A primary-mode checkout uses actual address, configured non-fixture delivery
  offers, main cart/product stock/order items and immutable delivery selection.
  Stripe test batch/receipt/credit metadata stays separate from real finance.
- Migration 0035 exposes only the real seller's own non-withdrawable simulated
  payment proceeds through a scoped function.
- Server feature flag AUTH_PRIMARY_MARKETPLACE_ENABLED switches existing native
  and web authentication transport to primary identities. The former isolated
  test marketplace checkout fails closed in this mode.

## Release gates (not done merely because migrations/tests pass)
1. Apply and verify additive primary schema, narrowly grant functions to auth
   runtime; deploy canonical buyer/seller UI capability detection; verify status.
2. Connect real buyer profile/cart/address and seller catalog/inventory routes
   with primary sessions; staff reviews products without misrepresenting KYC.
3. Connect actual carrier rates (none configured at initial audit), buyer chooses
   exact server quote; no fake carrier quotes or physical dispatch.
4. Wire main checkout and order history to primary session, separate scoped
   transaction role, verified test account/key and webhook. Confirm Stripe
   Sandbox availability before opening checkout. Test payment event, stock debit,
   credit exactly once and quarantine settlement. Never enable live keys.
5. Native Android and iOS consume same primary ID and operations; retain signer.
   iOS device distribution awaits Apple signing. Actual live-site role/browser
   and handset tests, responsive and regression checks are still required.

Local evidence: disposable real PostgreSQL integration tested primary user and
shop creation, same ID in web/mobile, distinct seller session, collision and
suspension denial; payment fixture test used main inventory, normal configured
delivery, real order rows and test credit; immutable payment mode, payout and
physical dispatch constraints passed. No Stripe provider transaction in tests.
