# Discovery and storefront UX — 2026-12-29

Scope: existing Velnox design theme, actual Pages sites, no new services, no auth,
payment, fulfilment, database or signing changes.

## Observed on real websites, before changes

Cloud browser on the Dot VM: VelShop home → market → categories → product →
storefront → settings → help; VelSeller and VelCenter public sign-in pages.
The public catalogue returned 11 labelled test products; the example storefront
returned 6. Product photos were not supplied. Checkout is not a production
fulfilment acceptance test. Seller and Center require their own authenticated
sessions; no credentials or MFA were bypassed.

| Screen | Observed issue | Applied change |
| --- | --- | --- |
| Home | Seller recruiting banner dominated buyer journey, promised immediate opening/zero fees | Move after product browsing and use neutral application copy |
| Market | Header duplicated search vertically, sidebar long, single-column skeleton, unverified review filters | Compact header, scrollable filters, proper skeleton grid, labels and remove review-based controls until verified reviews exist |
| Category | Very large gradient cards, no search or recovery after API error | Compact brand-tinted cards, search root/child names and retry separately from empty state |
| Product tiles | Very small unlabeled missing-image state, interactive wishlist nested in product link, price lacks currency | Honest placeholder, accessible separate 44px wishlist target, visible THB with exact non-zero fraction |
| Public shop | Empty large color cover, small search/sort controls, unavailable review sorts, stale request and errors | Compact fallback, accessible search, price sorting, stock filter, result count, reset and retry, isolate shop result and prevent late responses |
| Settings | Mixed account and legal links | Separate permission-aware account/security and privacy/support groups |
| Help | Tall header; previous page's browser title could remain | Compact header, correct page metadata and readable secondary text |
| Seller sign-in | Narrow centered card, transient incorrect Sandbox heading and no persistent labels | Consistent desktop workspace introduction, explicit labeled fields and neutral loading state; existing challenge remains |
| Center | Existing scoped workspace behind MFA | Show real count of authorized available workspaces and improve role/scope readability; grants unchanged |

## Regression
The new `verify-store-discovery-browser.cjs` exercises the compiled app with
intercepted synthetic product/category/shop responses at 320, 390, 768 and 1440
CSS px, including retry, search, stock filtering, sorting, invalid legacy ratings,
navigation, settings and help. Real sign-in, payments and database mutations are
not exercised by this suite. No review write UI or merchant claims added.

Further phases: authenticated buyer account, address, order and support journeys;
seller catalog, orders and shop settings; Center moderation/finance only after
capabilities are provisioned. Android and Flutter need separate visual parity
changes and builds; this web release does not update an APK or IPA.
