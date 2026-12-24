-- Read-only nonbinding delivery preview for an exact rendered customer.
-- Preserve older bearer-only native clients; web requests use this RPC.
CREATE FUNCTION velnox_marketplace_auth.primary_delivery_preview_owned(
 p_digest text,p_surface text,p_owner uuid,p_operation text,p_address uuid,p_cart uuid[],
 p_product uuid,p_variant uuid,p_quantity int,p_selections jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE actor uuid; result jsonb;
BEGIN
 IF p_surface NOT IN ('web','mobile') OR p_operation NOT IN ('quote','review','test-review') THEN
  RETURN jsonb_build_object('error','INVALID_SELECTION');
 END IF;
 SELECT s.user_id INTO actor FROM velnox_marketplace_auth.sessions s
 JOIN public.users u ON u.id=s.user_id
 WHERE s.token_hash=p_digest AND s.surface=p_surface AND s.expires_at>statement_timestamp()
 AND u.status='active' AND u.role='customer' FOR SHARE OF s,u;
 IF actor IS NULL THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 IF actor IS DISTINCT FROM p_owner THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 CASE p_operation
 WHEN 'quote' THEN result:=velnox_marketplace_auth.primary_delivery_preview(p_digest,p_surface,p_address,p_cart,p_product,p_variant,p_quantity,p_selections);
 WHEN 'review' THEN result:=velnox_marketplace_auth.primary_delivery_review(p_digest,p_surface,p_address,p_cart,p_product,p_variant,p_quantity,p_selections);
 WHEN 'test-review' THEN result:=velnox_marketplace_auth.primary_test_delivery_preview(p_digest,p_surface,p_address,p_cart,p_product,p_variant,p_quantity,p_selections);
 ELSE RETURN jsonb_build_object('error','INVALID_SELECTION');
 END CASE;
 RETURN CASE WHEN result ? 'error' THEN result ELSE result||jsonb_build_object('owner',actor) END;
END $fn$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.primary_delivery_preview_owned(text,text,uuid,text,uuid,uuid[],uuid,uuid,int,jsonb) FROM PUBLIC;
