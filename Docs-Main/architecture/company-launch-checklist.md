# Velnox: company launch readiness
This is the ordered release gate checklist, not a claim of production readiness. Keep the original VelShop, VelSeller and VelCenter design, and only modify wiring and behavior needed for correctness. Scope: MnsEn2001/velnox-marketplace.
## Stage 1 — Identity and tenant isolation
- [x] Original Pages deployed; public catalog reads actual PostgreSQL, labeled synthetic inventory only.
- [x] Local identity baseline: single-use DB session rotation, revocation, role drift blocked, no self-promotion.
- [x] Local candidate email challenge and DB-backed throttles, including replay, expiry, concurrent attempts.
- [x] Candidate first-party auth transport, explicit readiness and action-bound Turnstile; three web typechecks and gateway unit tests.
- [ ] Production secure first-party cookie/session transport; no refresh credentials in browser storage.
- [ ] Verified transactional sending, genuine bot verification, recovery + account verification; no production migration or live auth until tests pass.
- [ ] Staff MFA enrollment, challenge, recovery, permission grants, session revocation, audit events; verify user isolation and cross-shop denial.
## Stage 2 — First real commerce loop
- [x] Local verified-seller status and owner-scoped product reads; company moderation mutation with verified admin/owner and atomic audit, tested with disposable PostgreSQL.
- [ ] Seller onboarding and identity approval through company, catalog management with scoped R2 media and moderation; buyer search and product detail.
- [x] Local buyer delivery candidate: selection per shop, exact shipping and one whole-baht rounding discount, immutable order snapshot; original UI controls updated on main.
- [ ] Production cart/order redemption, real carrier rates and eligibility, booking/tracking, stock expiry/cancel, reconciliation and full end-to-end QA. No test-only options in production.
- [ ] Order reservation with idempotency and expiry, cancellation/return/refund, delivery tracking. Test failures, duplicate requests and concurrent stock races.
- [ ] Stripe Sandbox payment and refund, webhook signature/replays, ledger and reconciliation; real money stays off until approved.
## Stage 3 — Operations and scale
- [ ] Mobile builds reuse original application IDs and signing identity, test on real Android/iOS devices.
- [ ] Privacy-safe recommendations with consent and opt-out, access controls for sensitive records, retention/deletion workflows.
- [ ] Video and live with moderation and explicit provider-cost authorization.
- [ ] Rate limits, alerts, error budget, backup/restore drill, incident/rollback runbook, deletion and billing review.
- [ ] Set a load target based on expected pilot traffic and test end-to-end p95 latency, errors, stock consistency, database load and queue lag. Define launch SLOs before opening.
- [ ] Qualified legal/accounting review of privacy, marketplace contracts, tax, consumer protection, payment and delivery policies. Pilot with limited invited testers before public commerce.
All gates require evidence from the real integration or clearly marked isolated QA; mock tests alone are not a release approval.
