-- Original UI contract: public fields only, behind the existing publication gate.
CREATE VIEW public.velnox_original_storefront_products WITH (security_barrier=true) AS
SELECT v.id, v.title, v.category_slug, v.price_satang, v.store_name,
       p.shop_id::text AS shop_id, s.seller_id::text AS seller_id, s.slug AS shop_slug,
       left(p.description,10000) AS description, p.original_price,
       p.total_quantity-p.reserved_quantity AS stock,
       p.rating, p.review_count, p.created_at, p.updated_at
FROM public.velnox_marketplace_public_catalog v
JOIN public.products p ON p.id::text=v.id
JOIN public.shops s ON s.id=p.shop_id
JOIN public.velnox_marketplace_public_categories c ON c.slug=v.category_slug;
CREATE VIEW public.velnox_original_storefront_variants WITH (security_barrier=true) AS
SELECT pv.id::text AS id, pv.product_id::text AS product_id, left(pv.name,160) AS name,
       pv.price AS price_satang, pv.stock
FROM public.product_variants pv
JOIN public.velnox_original_storefront_products p ON p.id=pv.product_id::text
WHERE pv.price BETWEEN 0 AND 9007199254740991;
