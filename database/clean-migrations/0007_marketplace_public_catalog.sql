-- No grants here: the deployment must grant SELECT only to its dedicated login.
CREATE VIEW public.velnox_marketplace_public_catalog WITH (security_barrier = true) AS
SELECT p.id::text AS id,
       left(btrim(p.name), 200) AS title,
       left(coalesce(nullif(btrim(c.name_th), ''), btrim(c.name)), 120) AS category,
       c.slug AS category_slug,
       p.price AS price_satang,
       left(btrim(s.name), 160) AS store_name,
       p.total_quantity > p.reserved_quantity AS available,
       p.created_at AS published_order
FROM public.products p
JOIN public.shops s ON s.id = p.shop_id
JOIN public.sellers seller ON seller.id = s.seller_id
JOIN public.users owner ON owner.id = seller.user_id
JOIN public.categories c ON c.id = p.category_id
LEFT JOIN public.categories parent ON parent.id = c.parent_id
LEFT JOIN public.categories grandparent ON grandparent.id = parent.parent_id
WHERE p.status = 'published' AND s.status = 'active'
  AND seller.verification_status = 'verified' AND owner.status = 'active'
  AND c.is_active AND COALESCE(parent.is_active,true) AND COALESCE(grandparent.is_active,true)
  AND p.currency = 'THB' AND p.price BETWEEN 0 AND 9007199254740991
  AND length(btrim(p.name)) > 0 AND length(btrim(s.name)) > 0;
