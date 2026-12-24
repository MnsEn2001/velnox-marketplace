-- Keep the existing product workflow and exact rendered shop together.
-- Existing draft RPC already locks and checks its explicit shop id.
CREATE FUNCTION velnox_marketplace_auth.seller_products_owned(p_digest text,p_shop uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE actor uuid; result jsonb;
BEGIN
 SELECT user_id INTO actor FROM velnox_marketplace_auth.principal(p_digest,'seller-web');
 IF actor IS NULL THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.shops sh JOIN public.sellers se ON se.id=sh.seller_id JOIN public.users u ON u.id=se.user_id
  WHERE sh.id=p_shop AND sh.status='active' AND u.id=actor AND u.status='active') THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 SELECT coalesce(jsonb_agg(x.item ORDER BY x.created_at DESC,x.id),'[]'::jsonb) INTO result FROM (
  SELECT p.id,p.created_at,velnox_marketplace_auth.seller_product_view(p,c) item
  FROM public.products p JOIN public.categories c ON c.id=p.category_id
  WHERE p.shop_id=p_shop ORDER BY p.created_at DESC,p.id LIMIT 200
 ) x;
 RETURN result;
END $fn$;
CREATE FUNCTION velnox_marketplace_auth.seller_product_categories_owned(p_digest text,p_shop uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE actor uuid;
BEGIN
 SELECT user_id INTO actor FROM velnox_marketplace_auth.principal(p_digest,'seller-web');
 IF actor IS NULL THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.shops sh JOIN public.sellers se ON se.id=sh.seller_id JOIN public.users u ON u.id=se.user_id
  WHERE sh.id=p_shop AND sh.status='active' AND u.id=actor AND u.status='active') THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 RETURN velnox_marketplace_auth.seller_product_categories(p_digest);
END $fn$;
CREATE FUNCTION velnox_marketplace_auth.seller_product_change_owned(p_digest text,p_shop uuid,p_product uuid,p_action text,p_quantity int)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE actor uuid;
BEGIN
 SELECT user_id INTO actor FROM velnox_marketplace_auth.principal(p_digest,'seller-web');
 IF actor IS NULL THEN RETURN NULL; END IF;
 -- Same lock order as the old change function; shop cannot move between checks.
 PERFORM p.id FROM public.products p JOIN public.shops sh ON sh.id=p.shop_id AND sh.status='active'
  JOIN public.sellers se ON se.id=sh.seller_id JOIN public.users u ON u.id=se.user_id
 WHERE p.id=p_product AND sh.id=p_shop AND u.id=actor AND u.status='active'
 FOR UPDATE OF p FOR SHARE OF sh,se,u;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 RETURN velnox_marketplace_auth.seller_product_change(p_digest,p_product,p_action,p_quantity);
END $fn$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.seller_products_owned(text,uuid),
 velnox_marketplace_auth.seller_product_categories_owned(text,uuid),
 velnox_marketplace_auth.seller_product_change_owned(text,uuid,uuid,text,integer) FROM PUBLIC;
