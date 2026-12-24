# Draft variants and buyer selection
0066 requires an actual variant ID when a published product has variants;
old variantless cart lines remain removable but not purchasable. Real and
test delivery pricing plus checkout hold revalidation use that same guard.
0067 adds exact owned unreserved draft variant editing. Each request contains
the complete current variant list and an optimistic revision covering the
product and variant IDs/names/SKUs/prices/stocks. Missing/foreign IDs,
duplicate names/SKUs, stale changes, reserved stock and pending/published
products are rejected. Existing saved variants cannot be deleted by this
workflow. New variants must be explicit; price is whole THB; parent price
becomes the minimum variant price, parent stock the sum, and an old original
price is removed to avoid implying an unconfigured discount. Product
publication still requires review. Available variant stock in public catalog
deducts active reservations and remains bounded by parent availability.
The buyer web uses the existing option sheet and the actual variant IDs,
not fabricated color/size combinations. Native clients retain their original
flat variant picker. No shipment, live Stripe payment or paid provider enabled.
