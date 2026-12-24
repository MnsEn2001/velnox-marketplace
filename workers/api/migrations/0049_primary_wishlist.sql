-- Private buyer wishlist. The requested state is explicit, never toggle-on-retry.
-- Delisted/unavailable products remain removable, but private catalog fields
-- must never leak through a saved entry.
CREATE TABLE velnox_marketplace_auth.primary_wishlist (
 buyer_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
 product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
 saved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(buyer_id,product_id)
);
CREATE INDEX primary_wishlist_page ON velnox_marketplace_auth.primary_wishlist(buyer_id,saved_at DESC,product_id DESC);
CREATE TABLE velnox_marketplace_auth.primary_wishlist_rate_guard (
 buyer_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
 window_start timestamptz NOT NULL DEFAULT clock_timestamp(),
 mutations int NOT NULL DEFAULT 0 CHECK(mutations BETWEEN 0 AND 60)
);
REVOKE ALL ON velnox_marketplace_auth.primary_wishlist,velnox_marketplace_auth.primary_wishlist_rate_guard FROM PUBLIC;

CREATE FUNCTION velnox_marketplace_auth.primary_wishlist_actor(p_token text,p_surface text)
RETURNS uuid LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT p.user_id FROM velnox_marketplace_auth.principal(p_token,p_surface) p
 WHERE p_surface IN ('web','mobile') AND public.center_primary_real_email(p.email)
$$;

-- Only current public catalog metadata. No address, seller user ID, raw R2
-- key, contact data, unpublished description or stock reservation is exposed.
CREATE FUNCTION velnox_marketplace_auth.primary_wishlist_product(p_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('id',v.id,'shopId',v.shop_id,'shopName',v.store_name,'name',v.title,
  'currency','THB','priceSatang',v.price_satang::text,'inStock',v.stock>0,'imageMediaId',v.image_media_ids->>0)
 FROM public.velnox_original_storefront_products v WHERE v.id=p_id::text
$$;

CREATE FUNCTION velnox_marketplace_auth.primary_wishlist_list(p_token text,p_surface text,p_expected_owner uuid,p_cursor uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; anchor velnox_marketplace_auth.primary_wishlist; items jsonb; next_id uuid;
BEGIN
 IF p_surface NOT IN ('web','mobile') THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 actor:=velnox_marketplace_auth.primary_wishlist_actor(p_token,p_surface);
 IF actor IS NULL THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 IF p_expected_owner IS NULL OR actor IS DISTINCT FROM p_expected_owner THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 IF p_cursor IS NOT NULL THEN
  SELECT * INTO anchor FROM velnox_marketplace_auth.primary_wishlist WHERE buyer_id=actor AND product_id=p_cursor;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 END IF;
 WITH page AS (
  SELECT w.product_id,w.saved_at FROM velnox_marketplace_auth.primary_wishlist w WHERE w.buyer_id=actor
   AND (p_cursor IS NULL OR (w.saved_at,w.product_id)<(anchor.saved_at,anchor.product_id))
  ORDER BY w.saved_at DESC,w.product_id DESC LIMIT 31
 ), ranked AS (
  SELECT product_id, row_number() OVER(ORDER BY saved_at DESC,product_id DESC) n,
   jsonb_build_object('productId',product_id,'savedAt',saved_at,'product',velnox_marketplace_auth.primary_wishlist_product(product_id)) item FROM page
 )
 SELECT coalesce(jsonb_agg(item ORDER BY n) FILTER(WHERE n<=30),'[]'::jsonb),
  (array_agg(product_id ORDER BY n) FILTER(WHERE n=30 AND (SELECT count(*) FROM page)>30))[1]
 INTO items,next_id FROM ranked;
 RETURN jsonb_build_object('items',items,'nextCursor',next_id);
END $$;

CREATE FUNCTION velnox_marketplace_auth.primary_wishlist_status(p_token text,p_surface text,p_expected_owner uuid,p_product uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid;
BEGIN
 IF p_surface NOT IN ('web','mobile') THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 IF p_product IS NULL THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 actor:=velnox_marketplace_auth.primary_wishlist_actor(p_token,p_surface);
 IF actor IS NULL THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 IF p_expected_owner IS NULL OR actor IS DISTINCT FROM p_expected_owner THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 RETURN jsonb_build_object('productId',p_product,'saved',EXISTS(SELECT 1 FROM velnox_marketplace_auth.primary_wishlist WHERE buyer_id=actor AND product_id=p_product));
END $$;

CREATE FUNCTION velnox_marketplace_auth.primary_wishlist_set(p_token text,p_surface text,p_expected_owner uuid,p_product uuid,p_saved boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; present boolean; w velnox_marketplace_auth.primary_wishlist_rate_guard;
BEGIN
 IF p_surface NOT IN ('web','mobile') THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 IF p_product IS NULL OR p_saved IS NULL THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 actor:=velnox_marketplace_auth.primary_wishlist_actor(p_token,p_surface);
 IF actor IS NULL THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 IF p_expected_owner IS NULL OR actor IS DISTINCT FROM p_expected_owner THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 INSERT INTO velnox_marketplace_auth.primary_wishlist_rate_guard(buyer_id) VALUES(actor) ON CONFLICT DO NOTHING;
 SELECT * INTO w FROM velnox_marketplace_auth.primary_wishlist_rate_guard WHERE buyer_id=actor FOR UPDATE;
 IF velnox_marketplace_auth.primary_wishlist_actor(p_token,p_surface) IS DISTINCT FROM actor THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 SELECT EXISTS(SELECT 1 FROM velnox_marketplace_auth.primary_wishlist WHERE buyer_id=actor AND product_id=p_product) INTO present;
 -- Duplicate desired state is a no-op, including retries following a lost response.
 IF present=p_saved THEN RETURN jsonb_build_object('productId',p_product,'saved',p_saved); END IF;
 IF p_saved THEN
  -- Hold visibility/ownership rows while saving; no product metadata for a draft.
  PERFORM p.id FROM public.products p JOIN public.shops sh ON sh.id=p.shop_id AND sh.status='active'
   JOIN public.sellers se ON se.id=sh.seller_id AND se.verification_status='verified'
   JOIN public.users u ON u.id=se.user_id AND u.status='active'
   JOIN public.categories c ON c.id=p.category_id AND c.is_active
   WHERE p.id=p_product AND p.status='published' AND p.currency='THB'
     AND EXISTS(SELECT 1 FROM public.velnox_original_storefront_products v WHERE v.id=p.id::text) FOR SHARE OF p,sh,se,u,c;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
  IF (SELECT count(*) FROM velnox_marketplace_auth.primary_wishlist WHERE buyer_id=actor)>=300 THEN RETURN jsonb_build_object('error','WISHLIST_LIMIT'); END IF;
 END IF;
 -- Fence the final mutation against concurrent session revocation and account suspension.
 PERFORM 1 FROM velnox_marketplace_auth.sessions s JOIN public.users u ON u.id=s.user_id
 WHERE s.user_id=actor AND s.token_hash=p_token AND s.surface=p_surface AND s.expires_at>clock_timestamp()
  AND u.status='active' AND u.role IN ('customer','seller') FOR SHARE OF s,u;
 IF NOT FOUND OR velnox_marketplace_auth.primary_wishlist_actor(p_token,p_surface) IS DISTINCT FROM actor THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 IF w.window_start<=clock_timestamp()-interval '1 minute' THEN
  UPDATE velnox_marketplace_auth.primary_wishlist_rate_guard SET window_start=clock_timestamp(),mutations=1 WHERE buyer_id=actor;
 ELSIF w.mutations>=60 THEN RETURN jsonb_build_object('error','RATE_LIMITED');
 ELSE UPDATE velnox_marketplace_auth.primary_wishlist_rate_guard SET mutations=mutations+1 WHERE buyer_id=actor;
 END IF;
 IF p_saved THEN INSERT INTO velnox_marketplace_auth.primary_wishlist(buyer_id,product_id) VALUES(actor,p_product);
 ELSE DELETE FROM velnox_marketplace_auth.primary_wishlist WHERE buyer_id=actor AND product_id=p_product;
 END IF;
 RETURN jsonb_build_object('productId',p_product,'saved',p_saved);
END $$;

REVOKE ALL ON FUNCTION velnox_marketplace_auth.primary_wishlist_actor(text,text),velnox_marketplace_auth.primary_wishlist_product(uuid),velnox_marketplace_auth.primary_wishlist_list(text,text,uuid,uuid),velnox_marketplace_auth.primary_wishlist_status(text,text,uuid,uuid),velnox_marketplace_auth.primary_wishlist_set(text,text,uuid,uuid,boolean) FROM PUBLIC;
