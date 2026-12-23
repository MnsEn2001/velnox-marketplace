# Seller prelaunch sandbox order snapshot (candidate)
This enables GET `/api/seller-qa/orders` only through the already scoped same-origin
VelSeller QA gateway and private worker. The primary response is a bounded
read-only list of explicit Sandbox checkout batch orders. The SQL matches each
order to its immutable buyer-selected delivery, test quote/offer, canonical
buyer and seller-owned active shop. A revoked/invalid session, cross-origin
request or another seller never receives order data. Input cannot choose a seller.
No buyer address, contact, notes, Stripe IDs, payment data or carrier mutation
are returned. An empty list is honest; missing dependencies return unavailable.

Apply `database/qa-only/0005_seller_sandbox_orders.sql` only after confirming the
main database has 0011 buyer-shipping and 0016 sandbox checkout tables. Grant
EXECUTE on this one function to the exact prelaunch seller runtime role, not
direct base-table access. Deploy the private Worker and original UI Pages
gateway together; keep workers.dev and previews disabled. Existing draft UI
and original Seller pages are unchanged except the pilot authenticated order
card. No shipment/fulfillment writes, payouts, real payment, or Stream.
Legacy Nest/Worker order detail and tracking routes must remain closed until
current schema and buyer-carrier immutable transition authorization are verified.

Validation: both migration lineages using disposable loopback PostgreSQL,
two synthetic sellers, two explicit sandbox orders (one paid, one unpaid),
unlinked order excluded, exact prices/stock, PII exclusion, cross-tenant,
guest, wrong/missing session, suspended shop, revoked credentials and write
denials. UI payload projection rejects non-test/cross-shop/inconsistent values.
The real canonical route currently returned 404 before this candidate; no
actual positive Seller login or orders were attempted because Turnstile awaits
explicit approval. Live website transport returned HTML for all 13 route entry
URLs; that is not a sign of authenticated UI or order fulfillment.

Legacy fulfillment source suite: 43 pass, 6 DB gated skips, 2 stale UI source
assertions against seller-selected carrier. The legacy backend still accepts a
carrier from the request instead of deriving buyer selection, so those routes
must not be treated as a safe active implementation.
