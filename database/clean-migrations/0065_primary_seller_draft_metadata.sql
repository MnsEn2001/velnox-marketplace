-- Add a stable server revision to the existing product representation.
-- Only unreserved, variant-free draft metadata may be revised here.
CREATE FUNCTION velnox_marketplace_auth.seller_product_revision(p public.products) RETURNS text
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT encode(public.digest(jsonb_build_array(p.id,p.shop_id,p.category_id,p.name,p.description,p.price,p.original_price,p.currency,
 p.status,p.total_quantity,p.reserved_quantity,p.updated_at,
 EXISTS(SELECT 1 FROM public.product_variants v WHERE v.product_id=p.id))::text,'sha256'),'hex')
$$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.seller_product_revision(public.products) FROM PUBLIC;
CREATE OR REPLACE FUNCTION velnox_marketplace_auth.seller_product_view(p public.products,c public.categories) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('id',p.id,'shopId',p.shop_id,'name',p.name,'description',p.description,'slug',p.slug,
   'categoryId',p.category_id,'categorySlug',c.slug,'status',p.status,'currency',p.currency,'price',p.price::numeric/100,
   'originalPrice',p.original_price::numeric/100,'inventory',jsonb_build_object('quantity',p.total_quantity,
     'reservedQuantity',p.reserved_quantity,'available',p.total_quantity-p.reserved_quantity),
   'revision',velnox_marketplace_auth.seller_product_revision(p),
   'hasVariants',EXISTS(SELECT 1 FROM public.product_variants v WHERE v.product_id=p.id))
$$;
CREATE FUNCTION velnox_marketplace_auth.seller_product_edit_owned(p_digest text,p_shop uuid,p_product uuid,p_revision text,
 p_category uuid,p_name text,p_description text,p_price bigint,p_original bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; item public.products; category public.categories;
BEGIN
 IF p_shop IS NULL OR p_product IS NULL OR p_revision IS NULL OR p_revision !~ '^[0-9a-f]{64}$' OR p_category IS NULL
 OR p_name IS NULL OR char_length(btrim(p_name)) NOT BETWEEN 1 AND 160 OR p_name ~ '[[:cntrl:]]'
 OR p_description IS NULL OR char_length(p_description)>4000 OR p_price IS NULL OR p_price NOT BETWEEN 100 AND 10000000000
 OR p_price%100<>0 OR (p_original IS NOT NULL AND (p_original NOT BETWEEN p_price AND 10000000000 OR p_original%100<>0))
 THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 SELECT user_id INTO actor FROM velnox_marketplace_auth.principal(p_digest,'seller-web');
 IF actor IS NULL THEN RETURN NULL; END IF;
 SELECT p.* INTO item FROM public.products p JOIN public.shops sh ON sh.id=p.shop_id AND sh.status='active'
 JOIN public.sellers se ON se.id=sh.seller_id JOIN public.users u ON u.id=se.user_id
 WHERE p.id=p_product AND sh.id=p_shop AND u.id=actor AND u.status='active'
 FOR UPDATE OF p FOR SHARE OF sh,se,u;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 PERFORM 1 FROM velnox_marketplace_auth.sessions s WHERE s.user_id=actor AND s.token_hash=p_digest AND s.surface='seller-web' AND s.expires_at>clock_timestamp() FOR SHARE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM velnox_marketplace_auth.principal(p_digest,'seller-web') p WHERE p.user_id=actor) THEN RETURN NULL; END IF;
 IF item.status<>'draft' OR item.currency<>'THB' THEN RETURN jsonb_build_object('error','PRODUCT_NOT_EDITABLE'); END IF;
 IF item.reserved_quantity<>0 THEN RETURN jsonb_build_object('error','STOCK_RESERVED'); END IF;
 IF EXISTS(SELECT 1 FROM public.product_variants v WHERE v.product_id=item.id) THEN RETURN jsonb_build_object('error','VARIANTS_REQUIRED'); END IF;
 IF velnox_marketplace_auth.seller_product_revision(item) IS DISTINCT FROM p_revision THEN RETURN jsonb_build_object('error','PRODUCT_CHANGED'); END IF;
 SELECT c.* INTO category FROM public.categories c WHERE c.id=p_category AND c.is_active FOR SHARE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 UPDATE public.products SET category_id=p_category,name=btrim(p_name),description=p_description,price=p_price,original_price=p_original,
 updated_at=clock_timestamp() WHERE id=item.id RETURNING * INTO item;
 RETURN velnox_marketplace_auth.seller_product_view(item,category);
END $$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.seller_product_edit_owned(text,uuid,uuid,text,uuid,text,text,bigint,bigint) FROM PUBLIC;
