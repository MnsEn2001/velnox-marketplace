# Primary cart add confirmation
The original web action now awaits an authoritative cart-add response before
showing success, animating or closing its option sheet. A successful HTTP
status alone is insufficient: primary add requires the exact returned line ID,
selected variant, resulting quantity, eligible state and real marketplace
marker. Rejected or ambiguous results resync without retrying a possibly
committed add. Duplicate in-flight adds to the same buyer/product/variant are
not sent. Pending owner changes and stale cart loads cannot expose another cart.
Canonical quick actions open the real product detail to choose options when
list-only data does not contain variant information.
Android native cart applies the exact-ID/variant/quantity confirmation in
its existing owner-scoped API parser. Its primary wishlist already opens
product detail. iOS Flutter fetches the published product detail, uses actual
variants and availability in the option dialog, passes the selected UUID
through the native bridge and requires the same exact confirmed returned
line before reporting success. No native sign-in browser, real payment or
shipping mutation is introduced; iOS device distribution still needs signing.
