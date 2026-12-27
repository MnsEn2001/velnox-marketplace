# VelCenter operator journey — 27 Dec 2026

## Reference patterns adopted

- [Shopify admin navigation](https://help.shopify.com/en/manual/shopify-admin/shopify-admin-overview?links=false): centrally accessible page search and keyboard shortcut; actionable shortcuts precede analytics. Velnox's search only finds presently enabled, role-granted management pages. It does not search/index customers, payment or other records.
- [Shopify order filtering](https://help.shopify.com/en/manual/fulfillment/managing-orders/viewing-orders/filtering-orders): status views plus a free-text query and a second filter; request counts are explicitly scoped to loaded rows rather than fabricated platform totals.
- [Shopify user roles](https://help.shopify.com/en/manual/your-account/users/roles): permission-based navigation and least privilege. Keep existing VelCenter MFA/session checks, capability gates, actor-bound requests and existing backend policy. No role-management action is invented.

## Actual canonical audit before this patch

- Opened `https://velcenter.pages.dev/auth` in the cloud browser (1363×936): desktop split layout, password and six-digit Authenticator, sign-in disabled when fields empty. Clicked language selector Thai→English→Thai and password visibility on/off without entering credentials or submitting.
- `GET https://velcenter.pages.dev/api/center-qa/status`: success, `serviceConfigured=true`, `staffLogin=true`, `identityScope=primary_marketplace`, `primaryOverview=true`, `customerSupport=true`, `orderSupport=true`; product review and carrier tariff capability absent.
- Unauthenticated `GET /api/center-qa/overview`: HTTP 401; no owner impersonation, credentials, customer records, real requests or financial mutations.

## Improvements

- Global page finder on every authenticated workspace page, accessible dialog with keyboard shortcut Ctrl/Cmd+K, Escape/focus return, Thai/English matching, no results state and direct section navigation. Shortcut cards now precede overview metrics. Compact mobile header and semantic Velnox tokens preserved.
- Customer support shows actionable state counts over the latest loaded 100 tickets, adds reference/category search and category filter, reset and results counts, distinct selected row, focusable details, response length indication and explicit reply/acknowledge/close actions against existing audited API. No background prefetch of ticket details or change to buyer support UI.
- Order support shows state counts, order/shop/reason search, request type filter, reset and read-only detail drawer/pane with request status, reason and creation/update timestamps. Only data from the validated actor-bound existing queue; no refund, fulfillment, changes to order or real payment.
- No database, API, account credentials, payment flags or provider capability configuration changed.

## Acceptance evidence

- Compiled Vite UI through intercepted local fixture routes at 320/390/768/1440px: page finder matches only authorized capability, no private record prefetch, compound ticket filters, ticket acknowledge/close validated fixture body, separate read-only order details, loading/error/retry, wrong actor denied, role revocation clears protected UI, zero page overflow. All synthetic fixtures, not live actions.
- Screenshots inspected on desktop/mobile; reports/permissions not connected to any new data service. Actual authorized production workflow requires the owner/operator session; product-review and carrier tariff still disabled in canonical environment, so those actions cannot be represented as live verified.
