-- Bind browser history and simulated credit reads to the account rendered by
-- the client. Existing native bearer-only RPC remains compatible.
CREATE FUNCTION velnox_marketplace_auth.primary_buyer_orders_owned(p_token text,p_owner uuid,p_cursor uuid,p_order uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE actor uuid; result jsonb;
BEGIN
 SELECT p.user_id INTO actor FROM velnox_marketplace_auth.principal(p_token,'web') p
 WHERE public.center_primary_real_email(p.email);
 IF actor IS NULL THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 IF actor IS DISTINCT FROM p_owner THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 result:=velnox_marketplace_auth.primary_orders(p_token,'web',p_cursor,p_order);
 RETURN CASE WHEN result ? 'error' THEN result ELSE result||jsonb_build_object('owner',actor) END;
END $fn$;
CREATE FUNCTION velnox_marketplace_auth.primary_seller_order_expected_shop(p_token text,p_shop uuid)
RETURNS text LANGUAGE plpgsql STABLE SET search_path=pg_catalog AS $fn$
DECLARE actor uuid; current_shop jsonb;
BEGIN
 SELECT p.user_id INTO actor FROM velnox_marketplace_auth.principal(p_token,'seller-web') p
 WHERE public.center_primary_real_email(p.email);
 IF actor IS NULL THEN RETURN 'UNAUTHORIZED'; END IF;
 current_shop:=velnox_marketplace_auth.my_shop(p_token,'seller-web');
 IF p_shop IS NULL OR current_shop->>'id' IS DISTINCT FROM p_shop::text OR current_shop->>'status' IS DISTINCT FROM 'active' THEN RETURN 'FORBIDDEN'; END IF;
 RETURN NULL;
END $fn$;
CREATE FUNCTION velnox_marketplace_auth.primary_seller_orders_owned(p_token text,p_shop uuid,p_cursor uuid,p_order uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE denied text; result jsonb;
BEGIN
 denied:=velnox_marketplace_auth.primary_seller_order_expected_shop(p_token,p_shop);
 IF denied IS NOT NULL THEN RETURN jsonb_build_object('error',denied); END IF;
 result:=velnox_marketplace_auth.primary_seller_orders(p_token,p_cursor,p_order);
 RETURN CASE WHEN result ? 'error' THEN result ELSE result||jsonb_build_object('owner',p_shop) END;
END $fn$;
CREATE FUNCTION velnox_marketplace_auth.primary_order_credits_owned(p_token text,p_shop uuid,p_cursor uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE denied text; result jsonb;
BEGIN
 denied:=velnox_marketplace_auth.primary_seller_order_expected_shop(p_token,p_shop);
 IF denied IS NOT NULL THEN RETURN jsonb_build_object('error',denied); END IF;
 result:=velnox_marketplace_auth.primary_order_credits(p_token,p_cursor);
 RETURN CASE WHEN result ? 'error' THEN result ELSE result||jsonb_build_object('owner',p_shop) END;
END $fn$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.primary_buyer_orders_owned(text,uuid,uuid,uuid),
 velnox_marketplace_auth.primary_seller_order_expected_shop(text,uuid),
 velnox_marketplace_auth.primary_seller_orders_owned(text,uuid,uuid,uuid),
 velnox_marketplace_auth.primary_order_credits_owned(text,uuid,uuid) FROM PUBLIC;
