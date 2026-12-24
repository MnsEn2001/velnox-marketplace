-- Public shop presentation only. The selected shop, session and active seller are bound together.
CREATE FUNCTION velnox_marketplace_auth.seller_shop_profile_owned(p_digest text,p_shop uuid,p_action text,p_revision text,p_name text,p_description text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; item public.shops; verification text; revision text; denied text;
BEGIN
 IF p_shop IS NULL OR p_action IS NULL OR p_action NOT IN ('read','edit')
 OR (p_action='read' AND (p_revision IS NOT NULL OR p_name IS NOT NULL OR p_description IS NOT NULL))
 OR (p_action='edit' AND (p_revision IS NULL OR p_revision !~ '^[0-9a-f]{64}$'
 OR p_name IS NULL OR char_length(btrim(p_name)) NOT BETWEEN 1 AND 160 OR p_name ~ '[[:cntrl:]]'
 OR p_description IS NULL OR char_length(p_description)>4000)) THEN
  RETURN jsonb_build_object('error','VALIDATION_ERROR');
 END IF;
 SELECT p.user_id INTO actor FROM velnox_marketplace_auth.principal(p_digest,'seller-web') p
 WHERE public.center_primary_real_email(p.email);
 IF actor IS NULL THEN RETURN NULL; END IF;
 denied:=velnox_marketplace_auth.primary_seller_order_expected_shop(p_digest,p_shop);
 IF denied IS NOT NULL THEN RETURN CASE WHEN denied='UNAUTHORIZED' THEN NULL ELSE jsonb_build_object('error','NOT_FOUND') END; END IF;
 -- Take the exact shop lock before validating its revision; preserve the slug and verification state.
 SELECT sh.* INTO item FROM public.shops sh JOIN public.sellers se ON se.id=sh.seller_id
 JOIN public.users u ON u.id=se.user_id
 WHERE sh.id=p_shop AND sh.status='active' AND u.id=actor AND u.status='active'
 FOR UPDATE OF sh FOR SHARE OF se,u;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 PERFORM 1 FROM velnox_marketplace_auth.sessions s WHERE s.user_id=actor AND s.token_hash=p_digest
 AND s.surface='seller-web' AND s.expires_at>clock_timestamp() FOR SHARE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM velnox_marketplace_auth.principal(p_digest,'seller-web') p WHERE p.user_id=actor) THEN RETURN NULL; END IF;
 denied:=velnox_marketplace_auth.primary_seller_order_expected_shop(p_digest,p_shop);
 IF denied IS NOT NULL THEN RETURN CASE WHEN denied='UNAUTHORIZED' THEN NULL ELSE jsonb_build_object('error','NOT_FOUND') END; END IF;
 SELECT se.verification_status INTO verification FROM public.sellers se WHERE se.id=item.seller_id;
 revision:=encode(public.digest(jsonb_build_array(item.id,item.name,item.description,item.slug,item.status,item.updated_at)::text,'sha256'),'hex');
 IF p_action='edit' THEN
  IF revision IS DISTINCT FROM p_revision THEN RETURN jsonb_build_object('error','SHOP_CHANGED'); END IF;
  IF item.name IS DISTINCT FROM btrim(p_name) OR item.description IS DISTINCT FROM p_description THEN
   UPDATE public.shops SET name=btrim(p_name),description=p_description,updated_at=clock_timestamp() WHERE id=item.id RETURNING * INTO item;
  END IF;
  revision:=encode(public.digest(jsonb_build_array(item.id,item.name,item.description,item.slug,item.status,item.updated_at)::text,'sha256'),'hex');
 END IF;
 RETURN jsonb_build_object('id',item.id,'name',item.name,'description',item.description,'slug',item.slug,
 'status',item.status,'verificationStatus',verification,'revision',revision);
END $$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.seller_shop_profile_owned(text,uuid,text,text,text,text) FROM PUBLIC;
