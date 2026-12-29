# VelCenter operator queue improvements — 2026-12-29

## Scope
The existing permitted customer-support and order-support APIs return an actor-scoped, bounded queue of up to 100 records. This release does not enable unavailable product moderation, carrier tariffs, permissions, refunds, payout, or administrative writes. It does not access production staff credentials.

## Changes
- Sort loaded requests by last updated, oldest created, or pending first (oldest first). Pending means tickets awaiting first response or order-support requests awaiting seller acknowledgement.
- Paginate the validated loaded snapshot at 10, 25, or 50 rows per page. Search/category/status filters reset to the first page. Display the range and actual loaded/matching record counts. These are not the database-wide totals and do not request additional customer data.
- Ticket closure now explicitly previews the reply; an operator can cancel and edit without a write. Once confirmed the existing guarded action is used; no new privileges.
- An unconfirmed reply or closure clears stale ticket and queue data, never automatically repeats the request, and requires refreshing to inspect the current state before another action.

## Test evidence
- Compiled VelCenter TypeScript/Vite build passed.
- Isolated, fully intercepted Chrome browser fixtures at 320, 390, 768, 1440px passed for priority sorting, local pagination, filter reset, close/cancel, uncertain write recovery, read-only after-sales, actor mismatch and session revocation. Queue paging makes no API calls or ticket mutations. Screens reviewed at 320px and 1440px.
- No production authentication, payment provider, or database modification was performed.
