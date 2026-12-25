# Catalog discovery correctness

25 Dec 2026. Existing original storefront layout and the original Android app are retained.

Live public VelShop browser verification observed 11 listed products, the in-stock filter returned 10, Thai search for เคสโทรศัพท์ returned one, product details opened, and unauthenticated Buy now reached the authentication screen without creating checkout. The Home rail claimed real sales despite a lack of sales signals and displayed an unavailable product first; Market showed untranslated category keys. Native search seeded fictitious history, static trend suggestions and a fire emoji. Native search sort strings were incompatible with the existing canonical catalog parser, and stock/discount filters were applied after pagination rather than sent to that parser.

This change:
- Home lists newer currently available products rather than implying a best-seller ranking. The link opens newest with the server in-stock filter; the count banner describes a catalog selection rather than all stocked products. Existing personalized recommendations remain opt-in only.
- Localized category filter accessibility and all-category text; the existing popular sort is accurately described as review count, which is the actual server order.
- Native search uses canonical sort query keys (newest, popular/review count, price_asc, price_desc, rating), session-local real search history with an empty default and no trend fabrication, no emoji, and suggestions from actual category names or recent queries. History is discarded across account identity changes. One cancellable request per query/filter/page; old results are cleared, failures show retry, additional pages can be requested.
- Native Market sends stock and sale flags to the real server and separates cache entries; primary mode trusts server category descendants and ordering instead of filtering each already paginated slice locally. Legacy compatibility still applies local filtering. Featured rows use newest available items; the review sort label matches the server.

No new data, no sales, reviews, user accounts, payment, or shipping records were created. No database or Worker activation is required for these client-only changes. The physical Android device and authenticated role acceptance remain separate from JVM/compiled UI checks. iOS Flutter source has no fabricated trending section; its release version is advanced alongside Android, simulator only without Apple provisioning.
