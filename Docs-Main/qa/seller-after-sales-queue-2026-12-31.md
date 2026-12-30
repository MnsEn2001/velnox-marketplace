# VelSeller after-sales work queue • 31 December 2026

## Scope

Existing VelSeller marketplace Orders workspace and its Overview. No backend, shared auth, payment, provider, permission, database migration, deployment or real-order changes. The seller's existing buyer-selected delivery remains read-only.

## Implemented

- The Overview has a direct, bookmarkable After-sales requests workspace. Orders and After-sales use a URL-backed view selector; opening order details preserves the work queue link, and the order's support section is focused/scrolled into view.
- The queue uses the existing, protected per-order support GET endpoint to surface actual cancellation and return requests. Request controls use a deliberate batch of at most six loaded orders, max two concurrent GETs, no speculative/polling fan-out. Loading more orders uses the original owner-scoped cursor; prior successful checks are retained until leaving or refreshing the workspace.
- Distinguishes loaded, successfully checked, unchecked, and unavailable orders. Pending acknowledgement by request kind and all checked requests are filterable. Empty findings are explicitly scoped to successful checks, not a fabricated total. Failed checks can be retried; each pending case links to the real existing cancellation/return acknowledgement UI in Order Details. The queue itself performs no mutations.
- The header and original Velnox theme are retained, with accessible 44px targets and responsive metric/filter cards. Acknowledgement never promises actual cancellation, refunds, shipment, payout, or return shipping.
- Every batch validates the seller session before and after requests and validates both owner and order ID on each response. Any foreign owner, wrong order ID, 401/403, or unverifiable session discards the whole scoped snapshot; failed/unavailable single-order checks are explicitly unknown. Request state is canceled on unmount/refresh, and case records are hidden while the next batch is checked.

## Test evidence

The actual compiled VelSeller bundle was exercised with Chromium at 320/390/768/1440px and entirely intercepted synthetic canonical-origin routes:
- direct Overview → After-sales navigation; no support GET before deliberate check;
- exactly six orders per first request batch, maximum concurrency two, independent failure/error counts and retry;
- cancellation/return/all filtering, actual server pagination, detail navigation and single existing acknowledgement action;
- no wrong-owner/order response or switched-session data retained; no screenshot/document overflow.
- Local TypeScript and production Vite build successful. Existing seller workspace, seller journey, product review preflight, product-owner protection and notification bell suites also passed at 320/390/768/1440 (20 regression viewport cases). The notification suite had one timeout during a concurrent rebuild; the complete standalone rerun passed. No live credentials, customer data, payment or production database writes.

## Remaining gap

There is no global seller support queue/list/count API. This release intentionally verifies loaded orders in bounded batches, not all historical orders automatically. Each case is a request-only acknowledgement under the current marketplace API, not a real return/refund or physical dispatch lifecycle. A global queue should be implemented as a separately reviewed owner-scoped backend endpoint, not simulated with hidden bulk fan-out.
