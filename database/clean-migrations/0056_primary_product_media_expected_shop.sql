-- Keep deployed 0046 functions unchanged. New runtime grants only owned wrappers.
CREATE FUNCTION velnox_marketplace_auth.seller_product_media_expected_shop(p_digest text,p_shop uuid,p_product uuid,p_write boolean)
RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE auth jsonb; actual_shop uuid;
BEGIN
 IF p_shop IS NULL THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 auth:=velnox_marketplace_auth.seller_product_media_actor(p_digest,p_product,p_write);
 IF auth IS NULL OR auth ? 'error' THEN RETURN auth; END IF;
 -- Write actor already holds product lock. Read locks the product before checking the exact shop.
 SELECT shop_id INTO actual_shop FROM public.products WHERE id=p_product FOR SHARE;
 IF actual_shop IS DISTINCT FROM p_shop THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 RETURN auth;
END $$;
CREATE FUNCTION velnox_marketplace_auth.seller_product_media_owned_list(p_digest text, p_shop uuid, p_product uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE auth jsonb;
BEGIN
 auth:=velnox_marketplace_auth.seller_product_media_expected_shop(p_digest,p_shop,p_product,false);
 IF auth IS NULL OR auth ? 'error' THEN RETURN auth; END IF;
 RETURN velnox_marketplace_auth.seller_product_media_list(p_digest, p_product);
END $$;
CREATE FUNCTION velnox_marketplace_auth.seller_product_media_owned_read(p_digest text, p_shop uuid, p_product uuid, p_asset uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE auth jsonb;
BEGIN
 auth:=velnox_marketplace_auth.seller_product_media_expected_shop(p_digest,p_shop,p_product,false);
 IF auth IS NULL OR auth ? 'error' THEN RETURN auth; END IF;
 RETURN velnox_marketplace_auth.seller_product_media_read(p_digest, p_product, p_asset);
END $$;
CREATE FUNCTION velnox_marketplace_auth.seller_product_media_owned_reserve(p_digest text, p_shop uuid, p_product uuid, p_asset uuid, p_type text, p_size integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE auth jsonb;
BEGIN
 auth:=velnox_marketplace_auth.seller_product_media_expected_shop(p_digest,p_shop,p_product,true);
 IF auth IS NULL OR auth ? 'error' THEN RETURN auth; END IF;
 RETURN velnox_marketplace_auth.seller_product_media_reserve(p_digest, p_product, p_asset, p_type, p_size);
END $$;
CREATE FUNCTION velnox_marketplace_auth.seller_product_media_owned_finish(p_digest text, p_shop uuid, p_product uuid, p_asset uuid, p_accepted boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE auth jsonb;
BEGIN
 auth:=velnox_marketplace_auth.seller_product_media_expected_shop(p_digest,p_shop,p_product,true);
 IF auth IS NULL OR auth ? 'error' THEN RETURN auth; END IF;
 RETURN velnox_marketplace_auth.seller_product_media_finish(p_digest, p_product, p_asset, p_accepted);
END $$;
CREATE FUNCTION velnox_marketplace_auth.seller_product_media_owned_remove(p_digest text, p_shop uuid, p_product uuid, p_asset uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE auth jsonb;
BEGIN
 auth:=velnox_marketplace_auth.seller_product_media_expected_shop(p_digest,p_shop,p_product,true);
 IF auth IS NULL OR auth ? 'error' THEN RETURN auth; END IF;
 RETURN velnox_marketplace_auth.seller_product_media_remove(p_digest, p_product, p_asset);
END $$;
CREATE FUNCTION velnox_marketplace_auth.seller_product_media_owned_primary(p_digest text, p_shop uuid, p_product uuid, p_asset uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE auth jsonb;
BEGIN
 auth:=velnox_marketplace_auth.seller_product_media_expected_shop(p_digest,p_shop,p_product,true);
 IF auth IS NULL OR auth ? 'error' THEN RETURN auth; END IF;
 RETURN velnox_marketplace_auth.seller_product_media_primary(p_digest, p_product, p_asset);
END $$;
REVOKE ALL ON FUNCTION
 velnox_marketplace_auth.seller_product_media_expected_shop(text,uuid,uuid,boolean),
 velnox_marketplace_auth.seller_product_media_owned_list(text,uuid,uuid),
 velnox_marketplace_auth.seller_product_media_owned_read(text,uuid,uuid,uuid),
 velnox_marketplace_auth.seller_product_media_owned_reserve(text,uuid,uuid,uuid,text,integer),
 velnox_marketplace_auth.seller_product_media_owned_finish(text,uuid,uuid,uuid,boolean),
 velnox_marketplace_auth.seller_product_media_owned_remove(text,uuid,uuid,uuid),
 velnox_marketplace_auth.seller_product_media_owned_primary(text,uuid,uuid,uuid)
 FROM PUBLIC;
