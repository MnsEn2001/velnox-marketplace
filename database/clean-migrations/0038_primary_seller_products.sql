-- Real marketplace draft management. Payment sandbox mode is unrelated to this scope.
CREATE FUNCTION velnox_marketplace_auth.seller_product_view(p public.products,c public.categories) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog AS $fn$
 SELECT jsonb_build_object('id',p.id,'shopId',p.shop_id,'name',p.name,'description',p.description,'slug',p.slug,
   'categoryId',p.category_id,'categorySlug',c.slug,'status',p.status,'currency',p.currency,'price',p.price::numeric/100,
   'originalPrice',p.original_price::numeric/100,'inventory',jsonb_build_object('quantity',p.total_quantity,
     'reservedQuantity',p.reserved_quantity,'available',p.total_quantity-p.reserved_quantity))
$fn$;

CREATE FUNCTION velnox_marketplace_auth.seller_products(p_digest text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
 SELECT coalesce((SELECT jsonb_agg(x.item ORDER BY x.created_at DESC,x.id) FROM (
   SELECT p.id,p.created_at,velnox_marketplace_auth.seller_product_view(p,c) item
   FROM public.products p JOIN public.shops sh ON sh.id=p.shop_id AND sh.status='active'
   JOIN public.sellers s ON s.id=sh.seller_id JOIN public.categories c ON c.id=p.category_id
   WHERE s.user_id=a.user_id ORDER BY p.created_at DESC,p.id LIMIT 200
 ) x),'[]'::jsonb) FROM velnox_marketplace_auth.principal(p_digest,'seller-web') a
$fn$;

CREATE FUNCTION velnox_marketplace_auth.seller_product_categories(p_digest text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
 SELECT coalesce((SELECT jsonb_agg(jsonb_build_object('id',i.id,'name',i.name,'nameTh',i.name_th,'slug',i.slug,
  'parentId',i.parent_id,'level',i.level) ORDER BY i.sort_order,i.name,i.id)
  FROM (SELECT c.* FROM public.categories c WHERE c.is_active ORDER BY c.sort_order,c.name,c.id LIMIT 300) i),'[]'::jsonb)
 FROM velnox_marketplace_auth.principal(p_digest,'seller-web')
$fn$;

CREATE FUNCTION velnox_marketplace_auth.seller_product_draft(
 p_digest text,p_shop uuid,p_category uuid,p_name text,p_description text,p_price bigint,p_original bigint,p_quantity int
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE actor uuid; created public.products; category public.categories; new_id uuid:=gen_random_uuid();
BEGIN
 IF p_name IS NULL OR char_length(btrim(p_name)) NOT BETWEEN 1 AND 160 OR p_name ~ '[[:cntrl:]]'
 OR p_description IS NULL OR char_length(p_description)>4000 OR p_price IS NULL OR p_price NOT BETWEEN 100 AND 10000000000
 OR p_price%100<>0 OR (p_original IS NOT NULL AND (p_original NOT BETWEEN p_price AND 10000000000 OR p_original%100<>0))
 OR p_quantity IS NULL OR p_quantity NOT BETWEEN 0 AND 1000000 THEN
  RETURN jsonb_build_object('error','VALIDATION_ERROR');
 END IF;
 SELECT user_id INTO actor FROM velnox_marketplace_auth.principal(p_digest,'seller-web');
 IF actor IS NULL THEN RETURN NULL; END IF;
 -- Lock the owned shop first to serialize draft quotas; pin ownership and active account.
 PERFORM sh.id FROM public.shops sh JOIN public.sellers se ON se.id=sh.seller_id JOIN public.users u ON u.id=se.user_id
 WHERE sh.id=p_shop AND sh.status='active' AND u.id=actor AND u.status='active' FOR UPDATE OF sh FOR SHARE OF se,u;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 IF NOT EXISTS (SELECT 1 FROM velnox_marketplace_auth.principal(p_digest,'seller-web') a WHERE a.user_id=actor) THEN RETURN NULL; END IF;
 SELECT c.* INTO category FROM public.categories c WHERE c.id=p_category AND c.is_active FOR SHARE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 IF (SELECT count(*) FROM public.products p WHERE p.shop_id=p_shop AND p.status IN ('draft','pending_review'))>=50 THEN
  RETURN jsonb_build_object('error','DRAFT_LIMIT');
 END IF;
 INSERT INTO public.products(id,shop_id,category_id,name,slug,description,price,original_price,currency,total_quantity,reserved_quantity,status,images)
 VALUES(new_id,p_shop,p_category,btrim(p_name),'product-'||new_id::text,p_description,p_price,p_original,'THB',p_quantity,0,'draft','[]'::jsonb)
 RETURNING * INTO created;
 RETURN velnox_marketplace_auth.seller_product_view(created,category);
END;
$fn$;

CREATE FUNCTION velnox_marketplace_auth.seller_product_change(p_digest text,p_product uuid,p_action text,p_quantity int)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE actor uuid; item public.products; category public.categories;
BEGIN
 IF p_action IS NULL OR p_action NOT IN ('stock','submit') THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 SELECT user_id INTO actor FROM velnox_marketplace_auth.principal(p_digest,'seller-web');
 IF actor IS NULL THEN RETURN NULL; END IF;
 SELECT p.* INTO item FROM public.products p
 JOIN public.shops sh ON sh.id=p.shop_id AND sh.status='active'
 JOIN public.sellers se ON se.id=sh.seller_id JOIN public.users u ON u.id=se.user_id
 WHERE p.id=p_product AND u.id=actor AND u.status='active' FOR UPDATE OF p FOR SHARE OF sh,se,u;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 IF NOT EXISTS (SELECT 1 FROM velnox_marketplace_auth.principal(p_digest,'seller-web') a WHERE a.user_id=actor) THEN RETURN NULL; END IF;
 SELECT c.* INTO category FROM public.categories c WHERE c.id=item.category_id FOR SHARE;
 IF p_action='stock' THEN
  IF p_quantity IS NULL OR p_quantity NOT BETWEEN 0 AND 1000000 THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
  IF item.status NOT IN ('draft','published') THEN RETURN jsonb_build_object('error','PRODUCT_NOT_EDITABLE'); END IF;
  IF p_quantity<item.reserved_quantity THEN RETURN jsonb_build_object('error','STOCK_RESERVED'); END IF;
  IF EXISTS(SELECT 1 FROM public.product_variants v WHERE v.product_id=item.id) THEN RETURN jsonb_build_object('error','VARIANTS_REQUIRED'); END IF;
  UPDATE public.products SET total_quantity=p_quantity,updated_at=statement_timestamp() WHERE id=item.id RETURNING * INTO item;
 ELSE
  IF p_quantity IS NOT NULL THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
  IF item.status<>'draft' THEN RETURN jsonb_build_object('error','PRODUCT_NOT_EDITABLE'); END IF;
  IF category.is_active IS DISTINCT FROM true OR item.currency<>'THB' OR btrim(item.name)='' OR item.price NOT BETWEEN 100 AND 10000000000
    OR item.price%100<>0 OR (item.original_price IS NOT NULL AND (item.original_price NOT BETWEEN item.price AND 10000000000 OR item.original_price%100<>0))
    OR item.reserved_quantity<>0 THEN RETURN jsonb_build_object('error','PRODUCT_NOT_READY'); END IF;
  UPDATE public.products SET status='pending_review',updated_at=statement_timestamp() WHERE id=item.id RETURNING * INTO item;
 END IF;
 RETURN velnox_marketplace_auth.seller_product_view(item,category);
END;
$fn$;

REVOKE ALL ON FUNCTION velnox_marketplace_auth.seller_product_view(public.products,public.categories) FROM PUBLIC;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.seller_products(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.seller_product_categories(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.seller_product_draft(text,uuid,uuid,text,text,bigint,bigint,int) FROM PUBLIC;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.seller_product_change(text,uuid,text,int) FROM PUBLIC;
