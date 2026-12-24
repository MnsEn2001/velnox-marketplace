-- Seller-owned logistics metadata for genuine future carrier quotations.
-- No guessed defaults, rates, automatic publication, shipment or provider calls.
-- Origin stores routing geography only, not a sender's street/contact PII.
CREATE TABLE velnox_marketplace_auth.seller_fulfillment_origins (
 shop_id uuid PRIMARY KEY REFERENCES public.shops(id) ON DELETE CASCADE,
 postcode text NOT NULL CHECK(postcode~'^[1-9][0-9]{4}$'),
 province text NOT NULL CHECK(char_length(btrim(province)) BETWEEN 1 AND 100 AND province !~ '[[:cntrl:]]'),
 district text NOT NULL CHECK(char_length(btrim(district)) BETWEEN 1 AND 100 AND district !~ '[[:cntrl:]]'),
 subdistrict text NOT NULL CHECK(char_length(btrim(subdistrict)) BETWEEN 1 AND 100 AND subdistrict !~ '[[:cntrl:]]'),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE velnox_marketplace_auth.seller_fulfillment_product_parcels (
 product_id uuid PRIMARY KEY REFERENCES public.products(id) ON DELETE CASCADE,
 weight_grams int NOT NULL CHECK(weight_grams BETWEEN 1 AND 300000),
 length_mm int NOT NULL CHECK(length_mm BETWEEN 1 AND 5000),
 width_mm int NOT NULL CHECK(width_mm BETWEEN 1 AND 5000),
 height_mm int NOT NULL CHECK(height_mm BETWEEN 1 AND 5000),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE velnox_marketplace_auth.seller_fulfillment_variant_parcels (
 variant_id uuid PRIMARY KEY REFERENCES public.product_variants(id) ON DELETE CASCADE,
 weight_grams int NOT NULL CHECK(weight_grams BETWEEN 1 AND 300000),
 length_mm int NOT NULL CHECK(length_mm BETWEEN 1 AND 5000),
 width_mm int NOT NULL CHECK(width_mm BETWEEN 1 AND 5000),
 height_mm int NOT NULL CHECK(height_mm BETWEEN 1 AND 5000),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON velnox_marketplace_auth.seller_fulfillment_origins,velnox_marketplace_auth.seller_fulfillment_product_parcels,velnox_marketplace_auth.seller_fulfillment_variant_parcels FROM PUBLIC;

CREATE FUNCTION velnox_marketplace_auth.seller_fulfillment_actor(p_digest text,p_shop uuid)
RETURNS uuid LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT a.user_id FROM velnox_marketplace_auth.principal(p_digest,'seller-web') a
 JOIN public.users u ON u.id=a.user_id AND u.status='active'
 JOIN public.sellers s ON s.user_id=a.user_id AND s.verification_status='verified'
 JOIN public.shops sh ON sh.seller_id=s.id AND sh.id=p_shop AND sh.status='active'
 WHERE public.center_primary_real_email(u.email)
$$;

CREATE FUNCTION velnox_marketplace_auth.seller_fulfillment_origin(p_digest text,p_shop uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; origin jsonb;
BEGIN
 actor:=velnox_marketplace_auth.seller_fulfillment_actor(p_digest,p_shop);
 IF actor IS NULL THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 SELECT jsonb_build_object('postcode',o.postcode,'province',o.province,'district',o.district,'subdistrict',o.subdistrict,'updatedAt',o.updated_at)
 INTO origin FROM velnox_marketplace_auth.seller_fulfillment_origins o WHERE o.shop_id=p_shop;
 RETURN jsonb_build_object('shopId',p_shop,'origin',origin);
END $$;

CREATE FUNCTION velnox_marketplace_auth.seller_fulfillment_origin_set(p_digest text,p_shop uuid,p_postcode text,p_province text,p_district text,p_subdistrict text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid;
BEGIN
 IF p_postcode IS NULL OR p_postcode !~ '^[1-9][0-9]{4}$' OR p_province IS NULL OR p_district IS NULL OR p_subdistrict IS NULL
 OR char_length(btrim(p_province)) NOT BETWEEN 1 AND 100 OR char_length(btrim(p_district)) NOT BETWEEN 1 AND 100 OR char_length(btrim(p_subdistrict)) NOT BETWEEN 1 AND 100
 OR p_province~'[[:cntrl:]]' OR p_district~'[[:cntrl:]]' OR p_subdistrict~'[[:cntrl:]]' THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 actor:=velnox_marketplace_auth.seller_fulfillment_actor(p_digest,p_shop);
 IF actor IS NULL THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 -- Lock exact ownership and session rows before any change; expected shop is never authentication.
 PERFORM 1 FROM public.shops sh JOIN public.sellers s ON s.id=sh.seller_id JOIN public.users u ON u.id=s.user_id
 JOIN velnox_marketplace_auth.sessions sess ON sess.user_id=u.id AND sess.token_hash=p_digest AND sess.surface='seller-web' AND sess.expires_at>clock_timestamp()
 WHERE sh.id=p_shop AND sh.status='active' AND s.verification_status='verified' AND u.id=actor AND u.status='active' FOR SHARE OF sh,s,u,sess;
 IF NOT FOUND OR velnox_marketplace_auth.seller_fulfillment_actor(p_digest,p_shop) IS DISTINCT FROM actor THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 INSERT INTO velnox_marketplace_auth.seller_fulfillment_origins AS o(shop_id,postcode,province,district,subdistrict)
 VALUES(p_shop,p_postcode,btrim(p_province),btrim(p_district),btrim(p_subdistrict))
 ON CONFLICT(shop_id) DO UPDATE SET postcode=excluded.postcode,province=excluded.province,district=excluded.district,subdistrict=excluded.subdistrict,updated_at=clock_timestamp()
 WHERE (o.postcode,o.province,o.district,o.subdistrict) IS DISTINCT FROM (excluded.postcode,excluded.province,excluded.district,excluded.subdistrict);
 RETURN velnox_marketplace_auth.seller_fulfillment_origin(p_digest,p_shop);
END $$;

CREATE FUNCTION velnox_marketplace_auth.seller_fulfillment_parcel(p_digest text,p_shop uuid,p_product uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; parcel jsonb; variants jsonb;
BEGIN
 actor:=velnox_marketplace_auth.seller_fulfillment_actor(p_digest,p_shop);
 IF actor IS NULL THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 IF NOT EXISTS(SELECT 1 FROM public.products p WHERE p.id=p_product AND p.shop_id=p_shop) THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 SELECT jsonb_build_object('weightGrams',x.weight_grams,'lengthMm',x.length_mm,'widthMm',x.width_mm,'heightMm',x.height_mm,'updatedAt',x.updated_at)
 INTO parcel FROM velnox_marketplace_auth.seller_fulfillment_product_parcels x WHERE x.product_id=p_product;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',q.id,'name',q.name,'parcel',q.parcel) ORDER BY q.id),'[]'::jsonb)
 INTO variants FROM (
  SELECT v.id,v.name,CASE WHEN x.variant_id IS NULL THEN NULL ELSE jsonb_build_object('weightGrams',x.weight_grams,'lengthMm',x.length_mm,'widthMm',x.width_mm,'heightMm',x.height_mm,'updatedAt',x.updated_at) END parcel
  FROM public.product_variants v LEFT JOIN velnox_marketplace_auth.seller_fulfillment_variant_parcels x ON x.variant_id=v.id
  WHERE v.product_id=p_product ORDER BY v.id LIMIT 100
 ) q;
 RETURN jsonb_build_object('shopId',p_shop,'productId',p_product,'parcel',parcel,'variants',variants);
END $$;

CREATE FUNCTION velnox_marketplace_auth.seller_fulfillment_parcel_set(p_digest text,p_shop uuid,p_product uuid,p_variant uuid,p_weight int,p_length int,p_width int,p_height int)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid;
BEGIN
 IF p_weight IS NULL OR p_weight NOT BETWEEN 1 AND 300000 OR p_length IS NULL OR p_length NOT BETWEEN 1 AND 5000
 OR p_width IS NULL OR p_width NOT BETWEEN 1 AND 5000 OR p_height IS NULL OR p_height NOT BETWEEN 1 AND 5000 THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 actor:=velnox_marketplace_auth.seller_fulfillment_actor(p_digest,p_shop);
 IF actor IS NULL THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 PERFORM p.id FROM public.products p JOIN public.shops sh ON sh.id=p.shop_id JOIN public.sellers s ON s.id=sh.seller_id JOIN public.users u ON u.id=s.user_id
 JOIN velnox_marketplace_auth.sessions sess ON sess.user_id=u.id AND sess.token_hash=p_digest AND sess.surface='seller-web' AND sess.expires_at>clock_timestamp()
 WHERE p.id=p_product AND sh.id=p_shop AND p.status IN ('draft','published','pending_review') AND sh.status='active' AND s.verification_status='verified' AND u.id=actor AND u.status='active'
 FOR SHARE OF p,sh,s,u,sess;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 IF velnox_marketplace_auth.seller_fulfillment_actor(p_digest,p_shop) IS DISTINCT FROM actor THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 IF p_variant IS NULL THEN
  INSERT INTO velnox_marketplace_auth.seller_fulfillment_product_parcels AS x(product_id,weight_grams,length_mm,width_mm,height_mm)
  VALUES(p_product,p_weight,p_length,p_width,p_height)
  ON CONFLICT(product_id) DO UPDATE SET weight_grams=excluded.weight_grams,length_mm=excluded.length_mm,width_mm=excluded.width_mm,height_mm=excluded.height_mm,updated_at=clock_timestamp()
  WHERE (x.weight_grams,x.length_mm,x.width_mm,x.height_mm) IS DISTINCT FROM (excluded.weight_grams,excluded.length_mm,excluded.width_mm,excluded.height_mm);
 ELSE
  PERFORM v.id FROM public.product_variants v WHERE v.id=p_variant AND v.product_id=p_product FOR SHARE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
  INSERT INTO velnox_marketplace_auth.seller_fulfillment_variant_parcels AS x(variant_id,weight_grams,length_mm,width_mm,height_mm)
  VALUES(p_variant,p_weight,p_length,p_width,p_height)
  ON CONFLICT(variant_id) DO UPDATE SET weight_grams=excluded.weight_grams,length_mm=excluded.length_mm,width_mm=excluded.width_mm,height_mm=excluded.height_mm,updated_at=clock_timestamp()
  WHERE (x.weight_grams,x.length_mm,x.width_mm,x.height_mm) IS DISTINCT FROM (excluded.weight_grams,excluded.length_mm,excluded.width_mm,excluded.height_mm);
 END IF;
 RETURN velnox_marketplace_auth.seller_fulfillment_parcel(p_digest,p_shop,p_product);
END $$;

REVOKE ALL ON FUNCTION velnox_marketplace_auth.seller_fulfillment_actor(text,uuid),velnox_marketplace_auth.seller_fulfillment_origin(text,uuid),velnox_marketplace_auth.seller_fulfillment_origin_set(text,uuid,text,text,text,text),velnox_marketplace_auth.seller_fulfillment_parcel(text,uuid,uuid),velnox_marketplace_auth.seller_fulfillment_parcel_set(text,uuid,uuid,uuid,int,int,int,int) FROM PUBLIC;
