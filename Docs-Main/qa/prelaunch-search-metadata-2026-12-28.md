# Prelaunch search metadata (2026-12-28)

Verified HTTP 200 responses at the three canonical Pages origins exposed sitemap references to unverified hosts. Root entry HTML and direct test product, Seller workspace and Center workspace paths had no robots meta directive or X-Robots-Tag; the product detail source inferred merchant availability from stock even when real payment is unavailable. The actual rendered test-product detail confirmed Product/Offer JSON-LD with InStock and 590 THB, and no robots meta.

Changes:
- All three existing portals keep direct links and authentication unchanged. Initial HTML declares noindex, nofollow before React loads. Crawlers remain allowed to fetch the directive: robots.txt is not access control.
- Robots no longer advertises unverified hosts. The old sitemap endpoint contains an empty, unsubmitted prelaunch placeholder with no indexed URLs.
- VelShop omits commercial Product/Offer JSON-LD until real purchasability is established. Managed JSON-LD and product metadata are cleared on navigation, including routes that lack custom metadata.
- No API, role, payment, inventory or provider changes. No claim that a search engine had indexed any products or that search removal is immediate.

When paid and verified genuine commerce is ready, enable indexing only on approved real public buyer routes, create a first-party sitemap with verified canonical origins, and emit merchant offers only for actually purchasable items. Keep test/private and staff paths noindex. Verify rendered and initial metadata, and keep seller workspace private. No domain purchase is required for this patch.
