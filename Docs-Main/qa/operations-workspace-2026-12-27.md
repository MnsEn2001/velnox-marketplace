# Portal operations follow-up — 27 December 2026

Scope: MnsEn2001/velnox-marketplace only. Existing Velnox theme and underlying API/session boundaries retained. No provider, payment, database migration, owner role or production account changes.

## Implemented
- VelShop: searchable notifications with read/type filters, visible counts, true API actions and retry handling; saved products searchable by product/shop, availability filter and price sort; 44px touch targets and small-screen layout.
- VelSeller: manage catalogue in 20-row pages with filter reset; export **loaded, filtered** inventory rows to UTF-8 CSV with safe spreadsheet cells, no customer data; revalidate active shop before showing loaded rows and before exporting. No fake inventory or new shipping/payment actions.
- VelCenter: show current validated overview counts as actionable priorities; link to product review only with matching capability; pending seller count and unclassified orders are read-only. Refresh timestamp, compact mobile layout, expire unauthorized sessions.

## Evidence before deployment
- The three TypeScript/Vite builds and the focused compiled browser tests for Center, Seller and buyer notifications/wishlist passed. Fixture browser requests are intercepted; they are **not** actual production login, payment or shipping.
- Seller test includes a 26-row catalogue, two pages, CSV formula safety and refusal after shop session changes. Center test includes 401/403 and role/capability fences. Notifications/wishlist test includes failed operations, owner isolation, filter and order behaviour. Desktop and mobile layout checked at 320/390/768/1440px.
- Worker tests: 167 passed; no Worker changes.

## Still needed before wider marketplace launch
- Verify authorized seller and staff sessions using real workflows, not borrowed credentials; buyer checkout through a genuinely enabled Stripe Sandbox provider, one payment across shops with buyer-selected shipping per shop.
- Genuine seller verification, product moderation access, real carrier rates and fulfillment origin; verified-purchase reviews and moderation, audited staff permissions and operating reports. No fabricated review data or finance metrics. Real payment/payouts, Stream and new paid subscriptions remain out of scope of this release.
- Keep mobile app's existing signed release and shared API compatible; these changes target three web portals. The later [Flutter CI run 52066074266](https://github.com/MnsEn2001/velnox-marketplace/actions/runs/52066074266) passed 60/60 tests and built unsigned iOS Simulator successfully; this is not a signed IPA or physical-device test.
