# Velnox prelaunch simulation — 2026-12-23

Scope: MnsEn2001/velnox-marketplace only; original Vite portals, primary Neon, real Pages/Workers/R2. All actual commerce remains prelaunch. No real charge, delivery, SMS/email OTP, or live streaming.

## Releases
- Main code: 11b12abab10c9b3a177d785b94c6a2e7004e22fa
- Original UI branch: 7d1af680cb8f0a174144af2b73d4add355b06100
- Cloudflare Pages production: VelShop a154bbc4-5724-4705-86b0-fa5f79441014, VelSeller dbeb96ad-7a68-4c65-b120-2235ba0d16df, VelCenter f62ebb5f-e0e2-439c-87dc-9d0fee63f728; all success.
- Private role Workers updated; workers.dev and previews disabled. R2_BUCKET bound to private velnox-storage for buyer account. Checkout and Stripe readiness flags stay 0. 

## Real operations verified
- VelShop real catalog 10 fixture products, search/detail/category, pending review products hidden (404). After approved fixture, exact product returned published 200 and stock 0; rejected fixture remains 404.
- Canonical buyer auth status 200 with passwordLogin and qaPasswordSignup true; guest profile, upload, media and checkout 401; wrong-origin profile 403. Actual positive buyer signup/login/profile/image upload still needs a genuine Turnstile challenge.
- Canonical Seller readiness 200, guest orders 401; category/shop/product guest and wrong-origin checks passed. Positive seller session and its product mutations remain unverified on the actual site due CAPTCHA. 
- Center actual admin and owner signed in with MFA, read queue, approved and rejected separate zero-stock, explicitly marked synthetic fixtures respectively (200). Both decisions each produced exactly one audit row in primary DB with correct role. Duplicate decision 409; logout 200; revoked review 401. Guest 401 and wrong origin 403. Browser navigation timed out on this run, so current moderation evidence is actual HTTP/API, not clicks through the new UI.
- Real R2 private bucket: generated 156-byte PNG and 1,983-byte 1-second H.264 MP4 uploaded and retrieved byte-exactly. This is storage-level verification, not live seller video upload or Stream.
- Stripe connected sandbox confirmed livemode=false; account charges_enabled=false, payouts_enabled=false, details_submitted=false, requirements.pending_verification. No provider Checkout or webhook from Stripe actually attempted; no real payment.

## Isolated simulation tests
- Full Worker suite: 152 pass, 0 fail, 830 assertions.
- Buyer profile: both migration lineages, real JWT/session/database, avatar/cover read/write byte equality with in-memory private object fixture, update, cross-owner, guest, revoked, no direct table access.
- Seller: both lineages, 2 accounts scoped shops, stock/draft, pending_review only, concurrency, cross-owner, synthetic order snapshot and immutable buyer-selected carrier. Real fulfillment mutations remain disabled.
- Center: both lineages in agent test, combined rerun clean lineage passes, ordinary staff denied, admin/owner decisions, atomic audit, exact concurrent winner, all legacy tab APIs closed.
- Buyer auth -> actual same-origin gateway -> isolated Hono/real PostgreSQL -> separate checkout HTTP gateway: successful two-shop THB 425.00 test reservation/checkout, deterministic local Turnstile and Stripe fixtures, signed synthetic webhook, idempotency, stock/cross-owner/quote denial, revoked session; no settlement. Checkout candidate is not opened on primary: broad direct SQL grants are not acceptable on the primary database, and Stripe is not ready.
- Private media local structural/ownership/concurrent quota checks passed incl MP4 and failed write compensation. 
- Worker typecheck and all three original Vite builds/typechecks pass.

## Remaining before end-to-end readiness
1. Genuine real-page CAPTCHA/account confirmation for buyer and seller; don't bypass. Test account media, cart, order, seller draft/submission and result from same authenticated sessions.
2. Scope actual buyer cart/address/shipping/checkout to primary DB using narrow RPC or reviewed isolation, connect original UI, seed test-only carrier offers, and verify real Stripe Sandbox account + dedicated key/webhook first.
3. Actual seller product photo/short-video attachment and moderated publication; no Stream/live, no paid changes.
4. Connect each original legacy business menu after route-specific authorization and test. Never equate SPA HTML200 with functional authenticated workflows.
