-- Product image attachments are distinct from legacy private media and profile images.
-- No object removal or raw table privileges; reserve counts even failed/detached inventory.
CREATE TABLE velnox_marketplace_auth.seller_product_media_reservations (
 product_id uuid NOT NULL REFERENCES public.products(id),
 asset_id uuid PRIMARY KEY REFERENCES public.owned_private_media(id),
 UNIQUE(product_id,asset_id)
);
REVOKE ALL ON velnox_marketplace_auth.seller_product_media_reservations FROM PUBLIC;
CREATE TABLE velnox_marketplace_auth.seller_product_media_attachments (
 product_id uuid NOT NULL REFERENCES public.products(id),
 asset_id uuid PRIMARY KEY,
 position bigint GENERATED ALWAYS AS IDENTITY,
 is_primary boolean NOT NULL DEFAULT false,
 FOREIGN KEY(product_id,asset_id) REFERENCES velnox_marketplace_auth.seller_product_media_reservations(product_id,asset_id)
);
CREATE UNIQUE INDEX seller_product_media_one_primary ON velnox_marketplace_auth.seller_product_media_attachments(product_id) WHERE is_primary;
REVOKE ALL ON velnox_marketplace_auth.seller_product_media_attachments FROM PUBLIC;

CREATE FUNCTION velnox_marketplace_auth.seller_product_media_actor(p_digest text,p_product uuid,p_write boolean)
RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE actor uuid; item public.products;
BEGIN
 SELECT user_id INTO actor FROM velnox_marketplace_auth.principal(p_digest,'seller-web');
 IF actor IS NULL THEN RETURN NULL; END IF;
 IF p_write THEN
  -- Lock the product/shop/seller first, consistent with product edits and checkout.
  SELECT p.* INTO item FROM public.products p JOIN public.shops sh ON sh.id=p.shop_id AND sh.status='active'
   JOIN public.sellers se ON se.id=sh.seller_id WHERE p.id=p_product AND se.user_id=actor FOR UPDATE OF p FOR SHARE OF sh,se;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
  -- Owner row serializes inventory quota with the profile uploader too.
  PERFORM 1 FROM public.users u WHERE u.id=actor AND u.status='active' FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  PERFORM 1 FROM velnox_marketplace_auth.sessions t WHERE t.user_id=actor AND t.token_hash=p_digest AND t.surface='seller-web' FOR SHARE;
  IF NOT FOUND THEN RETURN NULL; END IF;
 ELSE
  SELECT p.* INTO item FROM public.products p JOIN public.shops sh ON sh.id=p.shop_id AND sh.status='active'
   JOIN public.sellers se ON se.id=sh.seller_id WHERE p.id=p_product AND se.user_id=actor;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM velnox_marketplace_auth.principal(p_digest,'seller-web') a WHERE a.user_id=actor) THEN RETURN NULL; END IF;
 IF p_write AND item.status<>'draft' THEN RETURN jsonb_build_object('error','PRODUCT_NOT_EDITABLE'); END IF;
 RETURN jsonb_build_object('actor',actor);
END $$;

CREATE VIEW velnox_marketplace_auth.seller_product_media_ready WITH (security_barrier=true) AS
 SELECT a.product_id,a.asset_id,a.position,a.is_primary,m.owner_id,m.object_key,m.content_type,m.size_bytes
 FROM velnox_marketplace_auth.seller_product_media_attachments a
 JOIN public.owned_private_media m ON m.id=a.asset_id AND m.state='ready' AND m.purpose='product_image' AND m.target_id=a.product_id
 JOIN public.products p ON p.id=a.product_id JOIN public.shops sh ON sh.id=p.shop_id
 JOIN public.sellers se ON se.id=sh.seller_id AND se.user_id=m.owner_id;
REVOKE ALL ON velnox_marketplace_auth.seller_product_media_ready FROM PUBLIC;

CREATE FUNCTION velnox_marketplace_auth.seller_product_media_items(p_product uuid,p_actor uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('items',coalesce(jsonb_agg(jsonb_build_object('id',asset_id,'contentType',content_type,'sizeBytes',size_bytes,'isPrimary',is_primary) ORDER BY is_primary DESC,position,asset_id),'[]'::jsonb))
 FROM velnox_marketplace_auth.seller_product_media_ready WHERE product_id=p_product AND owner_id=p_actor
$$;
CREATE FUNCTION velnox_marketplace_auth.seller_product_media_sync(p_product uuid,p_actor uuid)
RETURNS void LANGUAGE sql SET search_path=pg_catalog AS $$
 UPDATE public.products p SET primary_image_url=x.urls->>0,images=x.urls,updated_at=statement_timestamp()
 FROM (SELECT coalesce(jsonb_agg('https://velshop.pages.dev/api/product-media/'||asset_id::text ORDER BY is_primary DESC,position,asset_id),'[]'::jsonb) urls
 FROM velnox_marketplace_auth.seller_product_media_ready WHERE product_id=p_product AND owner_id=p_actor) x WHERE p.id=p_product
$$;

CREATE FUNCTION velnox_marketplace_auth.seller_product_media_list(p_digest text,p_product uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE auth jsonb; actor uuid; new_key text;
BEGIN
 auth:=velnox_marketplace_auth.seller_product_media_actor(p_digest,p_product,false);
 IF auth IS NULL OR auth ? 'error' THEN RETURN auth; END IF;
 actor:=(auth->>'actor')::uuid;
 RETURN velnox_marketplace_auth.seller_product_media_items(p_product,actor);
END $$;

CREATE FUNCTION velnox_marketplace_auth.seller_product_media_read(p_digest text,p_product uuid,p_asset uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE auth jsonb; actor uuid; new_key text;
BEGIN
 auth:=velnox_marketplace_auth.seller_product_media_actor(p_digest,p_product,false);
 IF auth IS NULL OR auth ? 'error' THEN RETURN auth; END IF;
 actor:=(auth->>'actor')::uuid;
 RETURN (SELECT jsonb_build_object('key',object_key,'contentType',content_type,'size',size_bytes)
 FROM velnox_marketplace_auth.seller_product_media_ready WHERE product_id=p_product AND owner_id=actor AND asset_id=p_asset);
END $$;

CREATE FUNCTION velnox_marketplace_auth.seller_product_media_reserve(p_digest text,p_product uuid,p_asset uuid,p_type text,p_size int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE auth jsonb; actor uuid; new_key text;
BEGIN
 auth:=velnox_marketplace_auth.seller_product_media_actor(p_digest,p_product,true);
 IF auth IS NULL OR auth ? 'error' THEN RETURN auth; END IF;
 actor:=(auth->>'actor')::uuid;
 IF p_asset IS NULL OR p_type IS NULL OR p_type NOT IN ('image/jpeg','image/png','image/webp') OR p_size IS NULL OR p_size NOT BETWEEN 1 AND 5242880 THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 IF ((SELECT count(*) FROM velnox_marketplace_auth.seller_product_media_attachments WHERE product_id=p_product)
 + (SELECT count(*) FROM public.owned_private_media m JOIN velnox_marketplace_auth.seller_product_media_reservations r ON r.asset_id=m.id AND r.product_id=p_product WHERE owner_id=actor AND target_id=p_product AND purpose='product_image' AND state='pending'))>=8 THEN RETURN jsonb_build_object('error','MEDIA_LIMIT'); END IF;
 IF (SELECT count(*)>=25 OR coalesce(sum(size_bytes),0)+p_size>52428800 FROM public.owned_private_media WHERE owner_id=actor) THEN RETURN jsonb_build_object('error','MEDIA_QUOTA'); END IF;
 new_key:='private/v1/'||actor::text||'/'||p_asset::text||'.'||CASE p_type WHEN 'image/jpeg' THEN 'jpg' WHEN 'image/png' THEN 'png' ELSE 'webp' END;
 INSERT INTO public.owned_private_media(id,owner_id,purpose,target_id,object_key,content_type,size_bytes)
 VALUES(p_asset,actor,'product_image',p_product,new_key,p_type,p_size) ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','MEDIA_CONFLICT'); END IF;
 INSERT INTO velnox_marketplace_auth.seller_product_media_reservations(product_id,asset_id) VALUES(p_product,p_asset);
 RETURN jsonb_build_object('id',p_asset,'key',new_key);
END $$;

CREATE FUNCTION velnox_marketplace_auth.seller_product_media_finish(p_digest text,p_product uuid,p_asset uuid,p_accepted boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE auth jsonb; actor uuid; new_key text;
BEGIN
 auth:=velnox_marketplace_auth.seller_product_media_actor(p_digest,p_product,true);
 IF auth IS NULL OR auth ? 'error' THEN RETURN auth; END IF;
 actor:=(auth->>'actor')::uuid;
 IF p_accepted IS NULL THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 UPDATE public.owned_private_media SET state=CASE WHEN p_accepted THEN 'ready' ELSE 'failed' END
 WHERE id=p_asset AND owner_id=actor AND target_id=p_product AND purpose='product_image' AND state='pending'
 AND id IN (SELECT asset_id FROM velnox_marketplace_auth.seller_product_media_reservations WHERE product_id=p_product);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 IF p_accepted THEN
 INSERT INTO velnox_marketplace_auth.seller_product_media_attachments(product_id,asset_id,is_primary)
 VALUES(p_product,p_asset,NOT EXISTS(SELECT 1 FROM velnox_marketplace_auth.seller_product_media_attachments WHERE product_id=p_product));
 PERFORM velnox_marketplace_auth.seller_product_media_sync(p_product,actor);
 END IF;
 RETURN velnox_marketplace_auth.seller_product_media_items(p_product,actor);
END $$;

CREATE FUNCTION velnox_marketplace_auth.seller_product_media_remove(p_digest text,p_product uuid,p_asset uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE auth jsonb; actor uuid; new_key text;
BEGIN
 auth:=velnox_marketplace_auth.seller_product_media_actor(p_digest,p_product,true);
 IF auth IS NULL OR auth ? 'error' THEN RETURN auth; END IF;
 actor:=(auth->>'actor')::uuid;
 DELETE FROM velnox_marketplace_auth.seller_product_media_attachments WHERE product_id=p_product AND asset_id=p_asset
 AND asset_id IN (SELECT asset_id FROM velnox_marketplace_auth.seller_product_media_ready WHERE product_id=p_product AND owner_id=actor);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 IF NOT EXISTS(SELECT 1 FROM velnox_marketplace_auth.seller_product_media_attachments WHERE product_id=p_product AND is_primary) THEN
 UPDATE velnox_marketplace_auth.seller_product_media_attachments SET is_primary=true WHERE asset_id=(SELECT asset_id FROM velnox_marketplace_auth.seller_product_media_ready WHERE product_id=p_product AND owner_id=actor ORDER BY position,asset_id LIMIT 1);
 END IF;
 PERFORM velnox_marketplace_auth.seller_product_media_sync(p_product,actor);
 RETURN velnox_marketplace_auth.seller_product_media_items(p_product,actor);
END $$;

CREATE FUNCTION velnox_marketplace_auth.seller_product_media_primary(p_digest text,p_product uuid,p_asset uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE auth jsonb; actor uuid; new_key text;
BEGIN
 auth:=velnox_marketplace_auth.seller_product_media_actor(p_digest,p_product,true);
 IF auth IS NULL OR auth ? 'error' THEN RETURN auth; END IF;
 actor:=(auth->>'actor')::uuid;
 IF NOT EXISTS(SELECT 1 FROM velnox_marketplace_auth.seller_product_media_ready WHERE product_id=p_product AND owner_id=actor AND asset_id=p_asset) THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 UPDATE velnox_marketplace_auth.seller_product_media_attachments SET is_primary=false WHERE product_id=p_product AND is_primary;
 UPDATE velnox_marketplace_auth.seller_product_media_attachments SET is_primary=true WHERE product_id=p_product AND asset_id=p_asset;
 PERFORM velnox_marketplace_auth.seller_product_media_sync(p_product,actor);
 RETURN velnox_marketplace_auth.seller_product_media_items(p_product,actor);
END $$;
-- Original UI contract: public fields only, behind the existing publication gate.
CREATE OR REPLACE VIEW public.velnox_original_storefront_products WITH (security_barrier=true) AS
SELECT v.id, v.title, v.category_slug, v.price_satang, v.store_name,
       p.shop_id::text AS shop_id, s.seller_id::text AS seller_id, s.slug AS shop_slug,
       left(p.description,10000) AS description, p.original_price,
       p.total_quantity-p.reserved_quantity AS stock,
       p.rating, p.review_count, p.created_at, p.updated_at,
       coalesce((SELECT jsonb_agg(m.asset_id ORDER BY m.is_primary DESC,m.position,m.asset_id) FROM velnox_marketplace_auth.seller_product_media_ready m WHERE m.product_id=p.id),'[]'::jsonb) AS image_media_ids
FROM public.velnox_marketplace_public_catalog v
JOIN public.products p ON p.id::text=v.id
JOIN public.shops s ON s.id=p.shop_id
JOIN public.velnox_marketplace_public_categories c ON c.slug=v.category_slug;

CREATE FUNCTION public.primary_product_media_read(p_asset uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('key',m.object_key,'contentType',m.content_type,'size',m.size_bytes)
 FROM velnox_marketplace_auth.seller_product_media_ready m JOIN public.velnox_original_storefront_products p ON p.id=m.product_id::text
 WHERE m.asset_id=p_asset
$$;
REVOKE ALL ON FUNCTION public.primary_product_media_read(uuid),
 velnox_marketplace_auth.seller_product_media_actor(text,uuid,boolean),
 velnox_marketplace_auth.seller_product_media_items(uuid,uuid),
 velnox_marketplace_auth.seller_product_media_sync(uuid,uuid),
 velnox_marketplace_auth.seller_product_media_list(text,uuid),
 velnox_marketplace_auth.seller_product_media_reserve(text,uuid,uuid,text,int),
 velnox_marketplace_auth.seller_product_media_finish(text,uuid,uuid,boolean),
 velnox_marketplace_auth.seller_product_media_read(text,uuid,uuid),
 velnox_marketplace_auth.seller_product_media_remove(text,uuid,uuid),
 velnox_marketplace_auth.seller_product_media_primary(text,uuid,uuid) FROM PUBLIC;
