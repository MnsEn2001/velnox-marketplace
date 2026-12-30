# VelSeller product/inventory write confirmation • 31 December 2026

## Risk and scope

The marketplace product UI previously accepted any shape-valid same-shop product for a write (status/ID checks only), and did not re-confirm the current seller session after the response. A lost response, malformed success, mismatched stock/variant values or changed session could leave misleading success or stale data, allowing an accidental second operation. This isolated UI change uses the existing owner-scoped product endpoints only. No auth, backend, migration, provider, payment, production data or deployment change.

## Behaviour

- A fresh active seller/shop proof is required before the product draft, metadata, stock, variant or review write can be sent. No write is sent if that proof fails.
- A second fresh proof must match the same shop after the API reply. Changed/unavailable session or 401/403 discards the old catalog/dialogs; the UI reports that a sent request outcome is unknown, not saved. A normal expired session before sending keeps the existing sign-in redirect.
- Success additionally requires the actual endpoint status, owner, product ID, resulting product status, and the exact fields controlled by that operation: draft metadata/quantity/new returned ID; metadata details; stock target; variant IDs, names, SKUs, prices, stock, aggregate/minimum price; or pending-review state.
- Definite documented rejection codes are handled separately. A stale revision, missing product or changed shop clears stale forms and requires deliberately refreshing the latest catalog.
- Timeout, dropped connection, 5xx, malformed success, mismatched returned ID/owner/fields, or unrecognized error is **uncertain**. Close stale forms and perform only a read-only scoped catalog/category refresh, with session proof before/after. No automatic replay of the original request.
- The warning distinguishes current loaded values that match/differ from the requested change, absence from the loaded snapshot, and failed readback. It never attributes the current values to the uncertain request. For a stock change, compare requested quantity with current quantity. For a lost draft creation, never infer success from same-name or same-field products; highlight same-name records in the loaded snapshot, review them and avoid duplicates.
- Until the user has reviewed an actual validated fresh catalog, all new product/stock/variant/review/media/logistics writes and CSV export in this workspace remain disabled. Retry performs only the two existing read endpoints (plus session checks); a successful readback can be deliberately acknowledged to continue. The direct valid draft flow still opens its existing product gallery.

## Verification

- Pure contract checks: scripts/verify-primary-seller-product-write-contract.test.ts (4 tests, 33 assertions: exact operation fields, returned ID, variant identity/order and rejection contracts).
- scripts/verify-primary-seller-product-write-browser.cjs: actual compiled app and entirely intercepted synthetic canonical-origin routes at 320/390/768/1440px. Verifies delayed post-write proof, no duplicate submit, malformed/connection-lost responses, wrong owner/ID/quantity, changed account before/after write, unavailable readback requiring retry, unknown duplicate-name draft, deliberate acknowledgement, direct valid 201 creation opening the existing gallery, and no viewport overflow. No real writes or credentials.
- Existing product owner, draft edit, variant, draft-review-preflight and seller workspace regression suites passed at all four widths (20/20 viewport cases). The former unsafe stale-dialog retry expectations are replaced by deliberate reload/reopen; rejection and exact scoped write proofs are retained.

## Remaining constraints

The existing write APIs do not expose a server idempotency key or operation ledger. A lost request can be reconciled only against the current loaded catalog (max 200 rows), not cryptographically attributed to one write or automatically matched to a new draft. The warning is in the current web workspace; leaving/reloading the page during an in-flight operation may still require checking the actual catalog after returning. Browser interception verifies UI contracts but not real account identity/payment/production data.
