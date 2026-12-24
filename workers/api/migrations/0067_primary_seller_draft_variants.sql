-- Manage exact owned draft variants in a single atomic revision. Existing IDs
-- must be retained; this workflow does not delete any persisted variant or edit a published product.
CREATE OR REPLACE FUNCTION velnox_marketplace_auth.seller_product_revision(p public.products) RETURNS text
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT encode(public.digest(jsonb_build_array(p.id,p.shop_id,p.category_id,p.name,p.description,p.price,p.original_price,p.currency,
 p.status,p.total_quantity,p.reserved_quantity,p.updated_at,
 coalesce((SELECT jsonb_agg(jsonb_build_array(v.id,v.name,v.sku,v.price,v.stock) ORDER BY v.id) FROM public.product_variants v WHERE v.product_id=p.id),'[]'::jsonb))::text,'sha256'),'hex')
$$;
CREATE OR REPLACE FUNCTION velnox_marketplace_auth.seller_product_view(p public.products,c public.categories) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('id',p.id,'shopId',p.shop_id,'name',p.name,'description',p.description,'slug',p.slug,
   'categoryId',p.category_id,'categorySlug',c.slug,'status',p.status,'currency',p.currency,'price',p.price::numeric/100,
   'originalPrice',p.original_price::numeric/100,'inventory',jsonb_build_object('quantity',p.total_quantity,
     'reservedQuantity',p.reserved_quantity,'available',p.total_quantity-p.reserved_quantity),
   'revision',velnox_marketplace_auth.seller_product_revision(p),
   'hasVariants',EXISTS(SELECT 1 FROM public.product_variants v WHERE v.product_id=p.id),
   'variants',CASE WHEN p.status='draft' AND (SELECT count(*) FROM public.product_variants v WHERE v.product_id=p.id)<=50 THEN
      coalesce((SELECT jsonb_agg(jsonb_build_object('id',v.id,'name',v.name,'sku',v.sku,'price',v.price::numeric/100,'stock',v.stock)
        ORDER BY v.created_at,v.id) FROM public.product_variants v WHERE v.product_id=p.id),'[]'::jsonb) ELSE NULL END)
$$;
CREATE FUNCTION velnox_marketplace_auth.seller_product_variants_owned(p_digest text,p_shop uuid,p_product uuid,p_revision text,p_variants jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; item public.products; category public.categories; row_value jsonb; variant_id uuid; n int; total_stock bigint; min_price bigint;
BEGIN
 IF p_shop IS NULL OR p_product IS NULL OR p_revision IS NULL OR p_revision !~ '^[0-9a-f]{64}$'
 OR p_variants IS NULL OR jsonb_typeof(p_variants)<>'array' OR jsonb_array_length(p_variants) NOT BETWEEN 1 AND 50
 THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 FOR row_value IN SELECT value FROM jsonb_array_elements(p_variants) LOOP
  IF jsonb_typeof(row_value)<>'object' THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(row_value))<>5 OR NOT (row_value ?& ARRAY['id','name','sku','priceBaht','stock'])
     OR (row_value->'id'<>'null'::jsonb AND coalesce(row_value->>'id','') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
     OR jsonb_typeof(row_value->'name')<>'string' OR char_length(btrim(row_value->>'name')) NOT BETWEEN 1 AND 160 OR (row_value->>'name') ~ '[[:cntrl:]]'
     OR (row_value->'sku'<>'null'::jsonb AND (jsonb_typeof(row_value->'sku')<>'string' OR char_length(btrim(row_value->>'sku')) NOT BETWEEN 1 AND 80 OR (row_value->>'sku') ~ '[[:cntrl:]]'))
     OR jsonb_typeof(row_value->'priceBaht')<>'number' OR coalesce(row_value->>'priceBaht','') !~ '^[0-9]{1,9}$'
     OR jsonb_typeof(row_value->'stock')<>'number' OR coalesce(row_value->>'stock','') !~ '^[0-9]{1,7}$'
  THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
  IF (row_value->>'priceBaht')::bigint NOT BETWEEN 1 AND 100000000 OR (row_value->>'stock')::int NOT BETWEEN 0 AND 1000000
  THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_variants) a GROUP BY lower(btrim(a->>'name')) HAVING count(*)>1)
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_variants) a WHERE a->>'sku' IS NOT NULL GROUP BY lower(btrim(a->>'sku')) HAVING count(*)>1)
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_variants) a WHERE a->>'id' IS NOT NULL GROUP BY a->>'id' HAVING count(*)>1)
 THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 SELECT sum((a->>'stock')::int),min((a->>'priceBaht')::bigint*100) INTO total_stock,min_price FROM jsonb_array_elements(p_variants) a;
 IF total_stock>1000000 THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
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
 PERFORM v.id FROM public.product_variants v WHERE v.product_id=item.id ORDER BY v.id FOR UPDATE;
 IF item.reserved_quantity<>0 OR EXISTS(SELECT 1 FROM public.inventory_reservations r WHERE r.product_id=item.id AND r.status='reserved')
 THEN RETURN jsonb_build_object('error','STOCK_RESERVED'); END IF;
 IF velnox_marketplace_auth.seller_product_revision(item) IS DISTINCT FROM p_revision THEN RETURN jsonb_build_object('error','PRODUCT_CHANGED'); END IF;
 -- No implicit deletion and no foreign variant IDs.
 SELECT count(*) INTO n FROM public.product_variants v WHERE v.product_id=item.id;
 IF n<>(SELECT count(*) FROM jsonb_array_elements(p_variants) a WHERE a->>'id' IS NOT NULL)
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_variants) a WHERE a->>'id' IS NOT NULL AND NOT EXISTS(
     SELECT 1 FROM public.product_variants v WHERE v.product_id=item.id AND v.id=(a->>'id')::uuid))
 THEN RETURN jsonb_build_object('error','PRODUCT_CHANGED'); END IF;
 SELECT c.* INTO category FROM public.categories c WHERE c.id=item.category_id AND c.is_active FOR SHARE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 FOR row_value IN SELECT value FROM jsonb_array_elements(p_variants) LOOP
  variant_id:=(row_value->>'id')::uuid;
  IF variant_id IS NULL THEN
   INSERT INTO public.product_variants(product_id,name,sku,price,stock)
   VALUES(item.id,btrim(row_value->>'name'),btrim(row_value->>'sku'),(row_value->>'priceBaht')::bigint*100,(row_value->>'stock')::int);
  ELSE
   UPDATE public.product_variants SET name=btrim(row_value->>'name'),sku=btrim(row_value->>'sku'),price=(row_value->>'priceBaht')::bigint*100,
   stock=(row_value->>'stock')::int WHERE id=variant_id AND product_id=item.id;
  END IF;
 END LOOP;
 -- Product list shows starting price and total physical stock across variants.
 -- Original-price discounts are not fabricated for variants.
 UPDATE public.products SET price=min_price,original_price=NULL,total_quantity=total_stock::int,updated_at=clock_timestamp() WHERE id=item.id RETURNING * INTO item;
 RETURN velnox_marketplace_auth.seller_product_view(item,category);
END $$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.seller_product_variants_owned(text,uuid,uuid,text,jsonb) FROM PUBLIC;
-- Public catalog retains only published rows and displays available variant stock.
CREATE OR REPLACE VIEW public.velnox_original_storefront_variants WITH (security_barrier=true) AS
SELECT pv.id::text AS id, pv.product_id::text AS product_id, left(pv.name,160) AS name,
 pv.price AS price_satang, greatest(0,least(p.stock,pv.stock-coalesce((SELECT sum(r.quantity) FROM public.inventory_reservations r
 WHERE r.variant_id=pv.id AND r.status='reserved'),0)))::int AS stock
FROM public.product_variants pv
JOIN public.velnox_original_storefront_products p ON p.id=pv.product_id::text
WHERE pv.price BETWEEN 0 AND 9007199254740991;
