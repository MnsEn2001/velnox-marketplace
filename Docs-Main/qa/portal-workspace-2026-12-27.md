# Velnox portal workspace upgrade — 2026-12-27

Source: MnsEn2001/velnox-marketplace only. The existing Vite applications and canonical Pages sites remain the source of truth; preserve the Velnox theme, Inter/Noto typography, brand emerald, white/slate surfaces, dark primary action and Squircle/icon system. No replacement websites, new service subscriptions, or credentials embedded in UI.

## Release acceptance
- A visible control must lead to a real route, operate on real scoped data, or clearly state why the capability is unavailable. Loading, empty, denied, and error states must be distinguishable from a zero-valued success.
- VelShop: browse, search, filters, account/profile, addresses, notifications, wishlist, cart, orders, tracking and support use existing routes. Buyer chooses each carrier. Payment remains Sandbox/free-first; provider readiness is not invented.
- VelSeller: store-specific catalog/order/profile/notification/chat/fulfillment operations only; merchant KPIs must describe their actual data scope. Never equate a test or unknown order with settled money.
- VelCenter: authenticated owner/staff workspace, actual market overview and existing capability-gated actions. Owner activation was confirmed from Neon; canonical status serviceConfigured/staffLogin/primaryOverview/customerSupport/orderSupport true. Do not expose a raw SQL console or unrelated private rows. MFA, server-side authorization, audit and explicit confirmation for sensitive mutations stay intact.
- Responsive entry points and workspaces: 320, 390, 768, 1440 px; usable tap targets, keyboard focus, no horizontal document overflow. Browser fixtures must intercept requests, use scoped synthetic rows and prevent production mutations. Actual canonical post-deploy checks are read-only; no production CAPTCHA bypass, payment, payout, fulfillment or owner impersonation.

## Cross-portal changes
- Shared floating mobile navigation uses higher contrast, semantic active/badge labels, constrained icon width and up to two label lines at narrow widths.
- Shared empty-state icons no longer collapse under excess padding; clear description contrast and touch-sized action.
- Shared section heading wraps naturally; view-all controls are touch-sized.
- Center database overview clearly groups accounts/shops, catalog, orders and sandbox/test activity with actual existing scoped counters, rather than presenting a single undifferentiated metric wall.

## Implementation
- VelShop: expanded header and responsive menu, Home shortcuts, status-specific account links, real owner-bound order list with filters/search/load more; authoritative catalog response, atomic price boundaries and pagination.
- VelSeller: enterprise desktop operations sidebar and mobile tabs; shop-scoped overview, catalog/inventory filters, product detail, order detail and fulfillment origin management (existing API only). Test credits explicitly non-withdrawable, no seller-selected carrier changes.
- VelCenter: host-local protected company workspace with capabilities and role-scoped panels rather than a flat single-page login/demo; actual primary overview, customer and order support, conditional carrier/product review based on server status. Existing owner invite and MFA remain intact.

## Evidence
- Worker baseline: 167 tests, 0 failures. No Worker or database schema changes for this UI release.
- Local compiled UI fixtures and real read-only canonical deployment checks are separate acceptance layers. Use `scripts/verify-portal-workspaces-20261227.sh` for the isolated UI suite; never deploy its fixture builds.
- VelShop compiled browser tests passed all four viewports: order status links, pagination/search, wrong buyer echo rejected, mobile/desktop menus, catalog pagination and price filter; existing profile and catalog regressions also passed all four widths.
- VelSeller compiled browser tests passed all four viewports: eight menu routes, inventory filters, product dialog, existing origin save/readback on intercepted fixture data, order detail, wrong-owner rejection; six existing seller regressions (draft edit, fulfillment, notifications, product owner, profile, variants) passed.
- VelCenter compiled workspace test passed all four viewports: role/capability tabs, ticket detail and scoped fixture close, order support, tariff validation, unverified product approval blocked, synthetic MFA/login/logout body, session expiry and focus role changes. Current canonical status enables overview, customer support and order support; product review and tariff actions are not presented unless the server enables them.
- Screenshots of actual compiled fixture UI were inspected at 320 and 1440 px; compact navigation, dashboard sections and existing theme verified. No cross-account or unauthorized writes or real purchases.
