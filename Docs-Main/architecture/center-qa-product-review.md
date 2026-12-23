# VelCenter synthetic product review and twelve-tab acceptance audit

## Narrow candidate

The Center private Worker gains **only** `GET /api/center-qa/product-review` (pending queue, at most 50 test products) and `POST /api/center-qa/product-review/decision` (exact JSON `{productId,status:"published"|"delisted",reason?}`). Rejecting requires a nonblank reason, capped at 1,000 characters. They use the existing canonical same-origin Pages service binding and opaque Center MFA session; no marketplace or seller cookies, bearer headers, arbitrary query, role from caller, or public Worker route. The new feature is disabled unless `CENTER_QA_MODERATION_ENABLED=1`; existing status data then includes `productReview:true` only when identity readiness and the required database EXECUTE privileges exist. No real payments, shipping, staff grants or Stream operations.

The database rechecks the marker, hashed opaque session, expiry/revocation, credential version and active current admin/owner role in the review operation, locking the marker and live actor/session rows so role changes and revocation cannot race the write. Only product IDs belonging to reserved .invalid seller fixtures are eligible, and only `pending_review` may transition. Publication additionally requires an active seller account/store, verified seller record and active category. Real-like seller product IDs and nonexistent IDs are indistinguishable (404). Reject changes to delisted with reason. Both decision and actor-linked immutable moderation audit insert are atomic in one SQL function. Replays, already-decided state, an ineligible product and concurrent loser get 409. Database errors are sanitized. The queue returns only id, product name, shop name, exact price satang/currency, status, never private seller verification/contact data or staff data. No broad table access is granted.

The original Center tab navigation previously always rendered chat/orders/products/sellers triggers even for accounts lacking permission; now their triggers **and** content are gated by the existing `canSee` predicate. Audit and payment incident components only mount when permitted. This is a UX boundary only; API checks remain mandatory and legacy routes stay closed.

## Original twelve-tab workflow audit / acceptance matrix

| Tab | Original required endpoints/workflow | Candidate scope/result | Still blocked for full workflow |
|---|---|---|---|
| Overview | /api/admin/overview, market-overview, dashboard/counts | Existing actual deployed scoped synthetic overview previously verified by parent. Full legacy remains closed. | Live business-wide KPIs, permissions and verified finance; legacy zero/projection mismatches noted. |
| Marketing | /api/admin/announcements GET/PUT | Legacy inaccessible, no mutations. | Audited owner/general-admin scoped announcement publish/rollback and image ownership. |
| Orders | /api/admin/orders, order details/status/refund | Legacy inaccessible; no real shipment/payment/refund. | Real Stripe Sandbox settlement, valid state transitions, actor permissions, tenant privacy, audited operations. |
| Incidents | /api/admin/payment-incidents, resolve | Legacy inaccessible. | Verified incident schema and settlement; no fake paid/refund status. |
| Products | /api/admin/products/moderation and detail/action | **New local candidate**, synthetic pending queue/approve/reject + audit; actual not deployed by this agent. | Seller submission, storefront publication/cross-role re-test after explicit approval. Original broad moderation API remains closed. |
| Sellers | /api/admin/sellers, /api/admin/verifications, evidence/revoke | Legacy inaccessible. | Scoped seller approval/reject/suspension, private evidence access and consent, audited state transition. |
| Categories | /api/admin/categories GET/POST/PATCH/DELETE | Legacy inaccessible. | Scoped owner/admin category management with cycle/parent constraints and referential-integrity checks; no destructive action. |
| Staff | /api/admin/users, employees, permissions, owner claim/reset | Legacy inaccessible; QA staff/owner MFA exists separately. | Scoped workforce operations, prevent self-grant/owner bootstrap; real provisioning not simulated. |
| Audit | /api/admin/audit-logs | Legacy inaccessible; local product decision audit row verified using DB owner fixture inspector (not exposed to runtime). | Scoped audit pagination, redaction, role checks; no broader audit read endpoint. |
| Settings | /api/admin/settings GET/PATCH | Legacy inaccessible. | Platform settings role/department checks, validated edits, audited rollback. |
| Chat | /api/center/chat/conversations, unread, messages | Legacy inaccessible. | Center role + conversation participant checks, read/write privacy, real messaging and realtime transport. |
| Tracking | /api/admin/tracking/health, search, detail, refresh | Legacy inaccessible. | Real order/courier adapter scoped access and simulation; no carrier booking. |

Local HTTP tests use the **valid Center admin cookie** against each legacy tab endpoint through both dedicated private Worker and same-origin gateway; all deny (404 in that private boundary), including owner claim, employee creation, refund, settings mutation and category mutation. This is an isolation test, not evidence that the legacy features work. The original legacy public edge readiness must independently stay closed. Original role visibility comments do not constitute server authorization; the broad admin route has known status inconsistencies and false-zero fallback. Never mount the legacy router as a shortcut.

## Approved deployment prerequisites (no action done here)

Migration `0023_center_qa_product_review.sql` identical both lineages, additive functions only, PUBLIC EXECUTE revoked. Verify existing `0013_center_product_moderation.sql`, `0015_staff_mfa_candidate.sql`, marker and schema on the intended primary branch. Grant **only** the following functions to existing scoped Center runtime (confirm exact role name) after approval:

```sql
GRANT EXECUTE ON FUNCTION public.center_qa_product_review_queue(text,text) TO velnox_center_qa_runtime;
GRANT EXECUTE ON FUNCTION public.center_qa_product_review_decide(text,text,uuid,text,text) TO velnox_center_qa_runtime;
```

Do not grant the internal actor helper, table SELECT, UPDATE or audit INSERT. Keep Worker private, existing scoped runtime creds, unchanged MFA/keys. Deploy updated Worker and matching canonical Pages branch. Separate explicit opt-in `CENTER_QA_MODERATION_ENABLED=1` only when owner is ready for **synthetic** real DB mutations; off by default. Dashboard renders only for the reviewer role and feature-readiness flag. Approval wording clearly communicates actual DB status change; no auto-submit. If queue empty, show actual zero pending entries. Do not create/update fixture product status through direct SQL just to claim that seller workflow passed; use vetted seller submission when available. Re-test actual admin/owner, guest, staff, revoked, outsider, and recorded audit; no real payment or shipping.

## Test evidence

Disposable loopback PG with restricted runtime and same Pages gateway→private Worker HTTP entry: both migration lineages passed admin approval, owner rejection/reason, staff/guest/revoked deny, cross-scope 404, ineligible product 409, exact status/reason validation, wrong origin/method/query deny, bounded queue contract, race yielding one approval/one conflict, atomic rollback when audit insert fails, direct table UPDATE/SELECT and internal helper denial, all twelve legacy tab paths closed. Existing overview HTTP regression also passed. Worker and Center typechecks and UI unit tests (payload, role controls, legacy tab visibility) passed. No actual role-specific live product action or business-wide workflow verified by this agent.
