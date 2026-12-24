-- Additive guarded chat RPCs. Old 0048 functions stay unchanged.
-- New runtime roles must receive ONLY these guarded functions, never old wrappers.
CREATE FUNCTION velnox_marketplace_auth.primary_chat_owned_start(p_token text,p_surface text,p_owner uuid,p_shop uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF p_surface NOT IN ('web','mobile') OR p_owner IS NULL THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 IF velnox_marketplace_auth.primary_chat_actor(p_token,p_surface) IS NULL THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 IF velnox_marketplace_auth.primary_chat_actor(p_token,p_surface) IS DISTINCT FROM p_owner THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 RETURN velnox_marketplace_auth.primary_chat_start(p_token,p_surface,p_shop);
END $$;
CREATE FUNCTION velnox_marketplace_auth.primary_chat_owned_buyer_list(p_token text,p_surface text,p_owner uuid,p_cursor uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF p_surface NOT IN ('web','mobile') OR p_owner IS NULL THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 IF velnox_marketplace_auth.primary_chat_actor(p_token,p_surface) IS NULL THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 IF velnox_marketplace_auth.primary_chat_actor(p_token,p_surface) IS DISTINCT FROM p_owner THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 RETURN velnox_marketplace_auth.primary_chat_buyer_list(p_token,p_surface,p_cursor);
END $$;
CREATE FUNCTION velnox_marketplace_auth.primary_chat_owned_buyer_read(p_token text,p_surface text,p_owner uuid,p_thread uuid,p_cursor uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF p_surface NOT IN ('web','mobile') OR p_owner IS NULL THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 IF velnox_marketplace_auth.primary_chat_actor(p_token,p_surface) IS NULL THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 IF velnox_marketplace_auth.primary_chat_actor(p_token,p_surface) IS DISTINCT FROM p_owner THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 RETURN velnox_marketplace_auth.primary_chat_buyer_read(p_token,p_surface,p_thread,p_cursor);
END $$;
CREATE FUNCTION velnox_marketplace_auth.primary_chat_owned_buyer_send(p_token text,p_surface text,p_owner uuid,p_thread uuid,p_client uuid,p_body text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF p_surface NOT IN ('web','mobile') OR p_owner IS NULL THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 IF velnox_marketplace_auth.primary_chat_actor(p_token,p_surface) IS NULL THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 IF velnox_marketplace_auth.primary_chat_actor(p_token,p_surface) IS DISTINCT FROM p_owner THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 RETURN velnox_marketplace_auth.primary_chat_buyer_send(p_token,p_surface,p_thread,p_client,p_body);
END $$;
-- A seller asserts the exact selected shop, not merely any shop of that user.
CREATE FUNCTION velnox_marketplace_auth.primary_chat_owned_seller_list(p_token text,p_shop uuid,p_cursor uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; anchor velnox_marketplace_auth.primary_chat_threads; result jsonb; next_id uuid;
BEGIN
 IF velnox_marketplace_auth.primary_chat_actor(p_token,'seller-web') IS NULL THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 actor:=velnox_marketplace_auth.seller_fulfillment_actor(p_token,p_shop);
 IF actor IS NULL OR actor IS DISTINCT FROM velnox_marketplace_auth.primary_chat_actor(p_token,'seller-web') THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 IF p_cursor IS NOT NULL THEN
  anchor:=velnox_marketplace_auth.primary_chat_eligible(actor,'seller-web',p_cursor);
  IF anchor.id IS NULL OR anchor.shop_id IS DISTINCT FROM p_shop THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 END IF;
 WITH page AS (
 SELECT t.* FROM velnox_marketplace_auth.primary_chat_threads t WHERE t.seller_user_id=actor AND t.shop_id=p_shop
 AND (velnox_marketplace_auth.primary_chat_eligible(actor,'seller-web',t.id)).id IS NOT NULL
 AND (p_cursor IS NULL OR (t.last_message_at,t.id)<(anchor.last_message_at,anchor.id))
 ORDER BY t.last_message_at DESC,t.id DESC LIMIT 31
 ), ranked AS (
 SELECT p.id,velnox_marketplace_auth.primary_chat_thread_json(p::velnox_marketplace_auth.primary_chat_threads,'seller-web') item,row_number() OVER (ORDER BY p.last_message_at DESC,p.id DESC) n FROM page p
 )
 SELECT coalesce(jsonb_agg(item ORDER BY n) FILTER(WHERE n<=30),'[]'::jsonb),
 (array_agg(id ORDER BY n) FILTER(WHERE n=30 AND (SELECT count(*) FROM page)>30))[1] INTO result,next_id FROM ranked;
 RETURN jsonb_build_object('items',result,'nextCursor',next_id);
END $$;
CREATE FUNCTION velnox_marketplace_auth.primary_chat_owned_seller_read(p_token text,p_shop uuid,p_thread uuid,p_cursor uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; t velnox_marketplace_auth.primary_chat_threads;
BEGIN
 IF velnox_marketplace_auth.primary_chat_actor(p_token,'seller-web') IS NULL THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 actor:=velnox_marketplace_auth.seller_fulfillment_actor(p_token,p_shop);
 IF actor IS NULL OR actor IS DISTINCT FROM velnox_marketplace_auth.primary_chat_actor(p_token,'seller-web') THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 t:=velnox_marketplace_auth.primary_chat_eligible(actor,'seller-web',p_thread);
 IF t.id IS NULL OR t.shop_id IS DISTINCT FROM p_shop THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 RETURN velnox_marketplace_auth.primary_chat_seller_read(p_token,p_thread,p_cursor);
END $$;
CREATE FUNCTION velnox_marketplace_auth.primary_chat_owned_seller_send(p_token text,p_shop uuid,p_thread uuid,p_client uuid,p_body text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; t velnox_marketplace_auth.primary_chat_threads;
BEGIN
 IF velnox_marketplace_auth.primary_chat_actor(p_token,'seller-web') IS NULL THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 actor:=velnox_marketplace_auth.seller_fulfillment_actor(p_token,p_shop);
 IF actor IS NULL OR actor IS DISTINCT FROM velnox_marketplace_auth.primary_chat_actor(p_token,'seller-web') THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 t:=velnox_marketplace_auth.primary_chat_eligible(actor,'seller-web',p_thread);
 IF t.id IS NULL OR t.shop_id IS DISTINCT FROM p_shop THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 RETURN velnox_marketplace_auth.primary_chat_seller_send(p_token,p_thread,p_client,p_body);
END $$;
REVOKE ALL ON FUNCTION
 velnox_marketplace_auth.primary_chat_owned_start(text,text,uuid,uuid),
 velnox_marketplace_auth.primary_chat_owned_buyer_list(text,text,uuid,uuid),
 velnox_marketplace_auth.primary_chat_owned_buyer_read(text,text,uuid,uuid,uuid),
 velnox_marketplace_auth.primary_chat_owned_buyer_send(text,text,uuid,uuid,uuid,text),
 velnox_marketplace_auth.primary_chat_owned_seller_list(text,uuid,uuid),
 velnox_marketplace_auth.primary_chat_owned_seller_read(text,uuid,uuid,uuid),
 velnox_marketplace_auth.primary_chat_owned_seller_send(text,uuid,uuid,uuid,text)
 FROM PUBLIC;
