# ผลทดสอบ Velnox 3 เว็บไซต์ — 23 ธันวาคม 2026 (ICT)

Repository: MnsEn2001/velnox-marketplace. GitHub main c820bc57; VelShop production branch d17de830. Pending candidate 591688de and subsequent fixes are not deployed.

## Browser acceptance (real canonical URLs)

| Portal | Coverage | Result |
|---|---|---|
| VelShop | Home, market, categories, product, shop, search, price, help, cookies, cart, checkout/success/cancel | Market 10 products, Thai search 1, electronics 5 and detail correct; help/cookies render; success without order displays not found, cancel renders. Home crash; price cards stale; shop detail 404; cart guest blank. |
| VelShop | Checkout, orders, order detail/tracking/pay, wishlist, addresses, profile/account, chat, notifications | All 11 protected routes redirect to auth with correct returnTo. Authenticated usage blocked. |
| VelSeller | Goals, shop, orders, order detail, income, gross, returns, commission, payout, chat, profile | All 11 redirect unauthenticated to auth; signup tab renders; no actual seller session. |
| VelCenter | Root + owner/staff entry | Redirects to staff login, no self-service signup on form; 12 internal tabs not accessible without provisioned staff session. |

## Actual API smoke tests (read-only, unauthenticated)

503 means service intentionally unavailable, not a successful authenticated/RBAC workflow. 404 for a public expected route is a defect; 404 on a private route means route absent, not proof of authorization. No test order or payment was made.

### velshop

| Endpoint | HTTP | Verdict |
|---|---:|---|
| `/api/products/catalog?limit=10` | 200 | PASS_PUBLIC |
| `/api/categories/tree` | 200 | PASS_PUBLIC |
| `/api/categories/stats` | 200 | PASS_PUBLIC |
| `/api/products/de000000-0000-4000-8000-000000000402` | 200 | PASS_PUBLIC |
| `/api/shops` | 200 | PASS_PUBLIC |
| `/api/shops/de000000-0000-4000-8000-000000000300` | 404 | FAIL_PUBLIC |
| `/api/products/de000000-0000-4000-8000-000000000402/reviews` | 404 | FAIL_PUBLIC |
| `/api/shops/de000000-0000-4000-8000-000000000300/reviews` | 404 | FAIL_PUBLIC |
| `/api/announcements` | 404 | FAIL_PUBLIC |
| `/api/customer/profile` | 503 | CLOSED_UNAUTH |
| `/api/customer/account-summary` | 503 | CLOSED_UNAUTH |
| `/api/customer/addresses` | 503 | CLOSED_UNAUTH |
| `/api/customer/cart` | 503 | CLOSED_UNAUTH |
| `/api/customer/orders?limit=1` | 503 | CLOSED_UNAUTH |
| `/api/customer/orders/00000000-0000-4000-8000-000000000000` | 503 | CLOSED_UNAUTH |
| `/api/customer/orders/00000000-0000-4000-8000-000000000000/tracking` | 503 | CLOSED_UNAUTH |
| `/api/customer/orders/00000000-0000-4000-8000-000000000000/delivery` | 503 | CLOSED_UNAUTH |
| `/api/customer/wishlist` | 503 | CLOSED_UNAUTH |
| `/api/customer/notifications` | 503 | CLOSED_UNAUTH |
| `/api/customer/conversations` | 503 | CLOSED_UNAUTH |
| `/api/payments/methods` | 503 | CLOSED_UNAUTH |

### velseller

| Endpoint | HTTP | Verdict |
|---|---:|---|
| `/api/seller/status` | 503 | CLOSED_UNAUTH |
| `/api/seller/profile` | 503 | CLOSED_UNAUTH |
| `/api/seller/products` | 503 | CLOSED_UNAUTH |
| `/api/seller/goals` | 503 | CLOSED_UNAUTH |
| `/api/seller/orders?limit=1` | 503 | CLOSED_UNAUTH |
| `/api/seller/orders/00000000-0000-4000-8000-000000000000` | 503 | CLOSED_UNAUTH |
| `/api/seller/orders/00000000-0000-4000-8000-000000000000/tracking` | 503 | CLOSED_UNAUTH |
| `/api/seller/orders/00000000-0000-4000-8000-000000000000/delivery` | 503 | CLOSED_UNAUTH |
| `/api/seller/income` | 503 | CLOSED_UNAUTH |
| `/api/seller/reorder-suggestions` | 503 | CLOSED_UNAUTH |
| `/api/seller/conversations` | 503 | CLOSED_UNAUTH |
| `/api/seller/verification` | 503 | CLOSED_UNAUTH |
| `/api/seller/evidence` | 503 | CLOSED_UNAUTH |

### velcenter

| Endpoint | HTTP | Verdict |
|---|---:|---|
| `/api/admin/overview` | 503 | CLOSED_UNAUTH |
| `/api/admin/market-overview` | 503 | CLOSED_UNAUTH |
| `/api/admin/dashboard/counts` | 503 | CLOSED_UNAUTH |
| `/api/admin/announcements` | 503 | CLOSED_UNAUTH |
| `/api/admin/orders?limit=1` | 503 | CLOSED_UNAUTH |
| `/api/admin/payment-incidents?limit=1` | 503 | CLOSED_UNAUTH |
| `/api/admin/products/moderation?limit=1` | 503 | CLOSED_UNAUTH |
| `/api/admin/sellers?status=all&limit=1` | 503 | CLOSED_UNAUTH |
| `/api/admin/categories` | 503 | CLOSED_UNAUTH |
| `/api/admin/employees` | 503 | CLOSED_UNAUTH |
| `/api/admin/users?segment=all` | 503 | CLOSED_UNAUTH |
| `/api/admin/permissions` | 503 | CLOSED_UNAUTH |
| `/api/admin/audit-logs?limit=1` | 503 | CLOSED_UNAUTH |
| `/api/admin/settings` | 503 | CLOSED_UNAUTH |
| `/api/center/chat/conversations?type=customer` | 404 | CLOSED_UNAUTH |
| `/api/center/chat/unread` | 404 | CLOSED_UNAUTH |
| `/api/admin/tracking/health` | 503 | CLOSED_UNAUTH |
| `/api/admin/bootstrap-status` | 503 | CLOSED_UNAUTH |

## Local software tests

- Full legacy backend suite after repairs: 1694 passed, 434 skipped (no disposable database configured), 34 failed, 2 errors. Not a passing quality gate.
- Fixed invalid imported test syntax, module imports, and contract fixture; focused 34 passed / 2 skipped.
- Previous candidate Worker suite 150 passed; ten separate disposable PostgreSQL integration scripts passed. Real Neon/R2 acceptance is separate.
- Local patches: homepage envelope normalization; price/shop filters; public shop detail constrained to published-product view; guest cart redirect; test syntax and contract fixture.
- Remaining failures include legacy schema reconciliation, upload size mismatch, checkout, tracking, realtime, Center UX, auth contract drift and missing CI file. No weakening checks to get green.

## Release blockers

- GitHub updates not applied; deploy patches and rerun canonical browser acceptance.
- Wire and test buyer authentication, owner-scoped account/cart & media, seller and center sessions/MFA, Stripe Sandbox before any end-to-end checkout.
- Live streaming remains disabled; no live payments or shipment.
- FCM audit: legacy PushNotificationService queries undeclared `user_device_tokens` while clean/Worker migrations declare `fcm_tokens`; credential presence plus token rows currently returns "delivered" without calling the provider. Keep FCM readiness closed until token/schema and real HTTP v1 delivery are implemented and verified.
