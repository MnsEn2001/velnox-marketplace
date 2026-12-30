# VelCenter queue integrity and navigation — 2026-12-31

## What changed

The deployed back-office uses an MFA-qualified actor, its enabled capability list, and bounded customer-support / order-support snapshots. This change makes those real operator workflows easier to use without opening new permissions or expanding the data projection.

- Customer support now displays the count of loaded tickets still awaiting first response, the oldest creation timestamp, and a single action to open that exact oldest ticket. It resets filters and orders the bounded queue by priority. The next ticket is never fetched or written until the operator explicitly selects it. Full references are selectable; closing the detail restores focus to the originating row (or the next/resume control if the row moved out of the selected filter).
- An action response must match the selected ticket, stable category and creation timestamp, non-regressing update timestamp, expected state, and exact submitted reply. Unchanged/wrong or malformed success responses no longer look successful. The queue, details and draft are cleared on uncertain results, and the operator must refresh and reopen the actual current ticket before another write. A verified acknowledgement/closure is explicitly confirmed.
- The read-only after-sales queue has an equivalent "view oldest awaiting seller" action and full request references. It acts only on the loaded snapshot: no new API call, state change, dispatch, or money movement.
- Both queues show their last successful list fetch timestamp. A rejected deep link tells the operator that the requested workspace is unavailable rather than silently presenting a different module. Capability changes on focus are applied only after re-confirming the same MFA actor. Expired access and confirmed sign-out are stated clearly.
- Existing customer-scope, MFA and role constraints, API paths, server data schemas, feature flags and test-only Stripe guards remain unchanged.

## Evidence

- Source baseline: `173d4f30a0caf077bae94103b7e472bd16d0e81d`.
- VelCenter TypeScript and Vite production build passed.
- `scripts/verify-center-queue-integrity-browser.cjs` uses the compiled canonical UI and synthetic intercepted HTTP responses, at 320 / 390 / 768 / 1440 CSS pixels. All four cases pass. It verifies rejected deep links make no unauthorized request, exact oldest pending detail, exact action confirmation and non-retry on unchanged/wrong reply, detail metadata mismatch fail-closed, full references, focus restoration, read-only order request quick path, and revoked actor clearing on focus. It checks document width at each viewport.
- Visual inspection of actual compiled fixture screenshots at 320 and 1440 showed the same Velnox colors and bounded, readable content without horizontal overflow. No production data, staff credentials, OTP, user session, customer writes, payments, or live provider actions were used.

Run fixture test from repository root against the compiled canonical VelCenter build (`VITE_PORTAL_QA_AUTH=1`), with an installed Chromium and Playwright. The test aborts all unrecognized external traffic.
