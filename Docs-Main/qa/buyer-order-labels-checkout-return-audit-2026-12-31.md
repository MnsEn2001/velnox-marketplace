# VelShop follow-up: distinguish order lifecycle from test payment

Supplemental to the buyer account/order-history patch (base deployed source `173d4f30a0caf077bae94103b7e472bd16d0e81d`, initial patch SHA256 `282d6773cdf0bb4cc7137f376939056590c315c22f5659d8f73d35f5234190ba`).

## Changed
- In the order list and all detail/status-only routes, show separately labeled order lifecycle and **test payment** statuses. Their values come independently from `status` and `paymentStatus`; equal paid states no longer appear as two indistinguishable pills. A divergent or failed payment stays visible as returned by the server.
- Shipping/delivery/refund status pills and timeline steps are described as saved records. The timeline explicitly does not certify a payment-provider confirmation or actual carrier event. Tracking and payment actions open read-only status routes, with the Sandbox/record qualifier in their labels. No shipment, refund, retry-payment action or payment-provider status is invented.
- Existing responsive theme/fixtures and all backend state/permission checks are preserved.

## Checkout return-to audit — residual issues, not changed
- `RequireAuth` carries path plus query into `/auth?returnTo=...`. The primary provisional web Auth branch skips its general return navigation, its password login presents the signed-in card, and the Google callback branch explicitly replaces the location with `/`. A buyer reauthenticating at a read-only receipt URL (for example `/checkout/return?batchId=...`) can therefore lose the intended receipt path after sign-in.
- Cart subset and Buy Now choices are carried in React Router history state; the sign-in redirect does not safely preserve that purchase intent. Direct `/checkout` currently falls back to the entire active cart if the selection state is missing. This does **not** automatically trigger a charge (address/carrier/review/consent remain required), but can switch the selection unexpectedly after login. A future repair should preserve only an allowlisted own-site read-only receipt/cart destination and require explicit reselection if the checkout intent was lost, never silently resume payment or restore a prior owner's selection.
- `GenuineCheckoutReturn` keys its rendered receipt by query only; its backend `primary_checkout_batch_status` still checks principal and batch ownership, but the displayed old read can survive a same-URL client session change until refreshed. A future owner-keyed/read-only refresh should clear stale receipt state on owner/focus change and validate the active buyer before showing results. No server-side cross-account disclosure is asserted.

## Verification
`scripts/verify-primary-buyer-order-status-labels-browser.cjs` exercises the compiled buyer UI at 320/390/768/1440 CSS pixels in Thai, and 320px in English/Myanmar. Synthetic order status and payment status are deliberately different in fixtures, including unpaid/failed and recorded shipping/refund states. Tracking/payment links are read-only and owner-scoped. No provider requests or writes. Existing buyer workspace and order journey regression scripts also cover the same routes.

No auth source, checkout/payment code, DB, production resources, seller/center source or shared global styles changed in this follow-up. Production checkout/auth return behavior remains a separate task.
