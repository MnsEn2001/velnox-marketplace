-- Optional, account-scoped recommendations. Default OFF. Only recent product
-- IDs and timestamps are stored; no address, payment, contact, search or IP.
CREATE TABLE velnox_marketplace_auth.primary_personalization_preferences(
 user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE RESTRICT,
 enabled boolean NOT NULL DEFAULT false,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE velnox_marketplace_auth.primary_personalization_views(
 user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
 viewed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(user_id,product_id)
);
CREATE INDEX primary_personalization_recent_idx ON velnox_marketplace_auth.primary_personalization_views(user_id,viewed_at DESC,product_id);
REVOKE ALL ON velnox_marketplace_auth.primary_personalization_preferences,velnox_marketplace_auth.primary_personalization_views FROM PUBLIC;
CREATE FUNCTION velnox_marketplace_auth.personalization(
 p_digest text,p_surface text,p_owner uuid,p_action text,p_product uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; enabled_now boolean:=false; recent jsonb:='[]'; recommendations jsonb:='[]';
BEGIN
 IF p_digest IS NULL OR p_digest !~ '^[0-9a-f]{64}$' OR p_surface IS NULL OR p_surface NOT IN ('web','mobile')
 OR p_owner IS NULL OR p_action IS NULL OR p_action NOT IN ('read','enable','disable','clear','view')
 OR (p_action='view')<>(p_product IS NOT NULL)
 THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 SELECT p.user_id INTO actor FROM velnox_marketplace_auth.principal(p_digest,p_surface) p;
 IF actor IS NULL THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 IF actor IS DISTINCT FROM p_owner THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 IF p_action<>'read' AND NOT velnox_marketplace_auth.buyer_lock(p_digest,actor,p_surface,'marketplace') THEN
  RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 IF p_action IN ('enable','disable') THEN
  INSERT INTO velnox_marketplace_auth.primary_personalization_preferences(user_id,enabled) VALUES(actor,p_action='enable')
  ON CONFLICT(user_id) DO UPDATE SET enabled=EXCLUDED.enabled,updated_at=clock_timestamp();
 END IF;
 SELECT coalesce((SELECT p.enabled FROM velnox_marketplace_auth.primary_personalization_preferences p WHERE p.user_id=actor),false) INTO enabled_now;
 IF p_action IN ('disable','clear') THEN
  DELETE FROM velnox_marketplace_auth.primary_personalization_views WHERE user_id=actor;
 ELSIF p_action='view' AND enabled_now THEN
  -- Track only actual published products from eligible stores. Do not write
  -- anything when consent is OFF, even if a stale client sends the event.
  IF EXISTS(SELECT 1 FROM public.products p JOIN public.shops sh ON sh.id=p.shop_id JOIN public.sellers se ON se.id=sh.seller_id JOIN public.users u ON u.id=se.user_id
   WHERE p.id=p_product AND p.status='published' AND p.currency='THB' AND sh.status='active' AND se.verification_status='verified' AND u.status='active') THEN
   INSERT INTO velnox_marketplace_auth.primary_personalization_views(user_id,product_id,viewed_at) VALUES(actor,p_product,clock_timestamp())
   ON CONFLICT(user_id,product_id) DO UPDATE SET viewed_at=EXCLUDED.viewed_at
   WHERE velnox_marketplace_auth.primary_personalization_views.viewed_at<clock_timestamp()-interval '30 minutes';
  END IF;
 END IF;
 IF enabled_now AND p_action<>'read' THEN
  -- Physically prune on next authorized write; reads always exclude expired
  -- records regardless of whether pruning has occurred.
  DELETE FROM velnox_marketplace_auth.primary_personalization_views WHERE user_id=actor AND viewed_at<=clock_timestamp()-interval '30 days';
  DELETE FROM velnox_marketplace_auth.primary_personalization_views v WHERE v.user_id=actor AND v.product_id IN(
   SELECT x.product_id FROM velnox_marketplace_auth.primary_personalization_views x WHERE x.user_id=actor ORDER BY x.viewed_at DESC,x.product_id OFFSET 50);
 END IF;
 IF enabled_now THEN
  WITH visible AS(
   SELECT v.product_id,v.viewed_at,p.name,sh.name shop_name,p.category_id
   FROM velnox_marketplace_auth.primary_personalization_views v JOIN public.products p ON p.id=v.product_id
   JOIN public.shops sh ON sh.id=p.shop_id JOIN public.sellers se ON se.id=sh.seller_id JOIN public.users u ON u.id=se.user_id
   WHERE v.user_id=actor AND v.viewed_at>clock_timestamp()-interval '30 days' AND p.status='published' AND p.currency='THB'
   AND sh.status='active' AND se.verification_status='verified' AND u.status='active'
  ), latest AS(SELECT * FROM visible ORDER BY viewed_at DESC,product_id LIMIT 12),
  categories AS(SELECT category_id,count(*) n,max(viewed_at) last_seen FROM visible GROUP BY category_id ORDER BY n DESC,last_seen DESC,category_id LIMIT 3),
  picks AS(
   SELECT p.id,p.name,sh.name shop_name,c.n,c.last_seen,p.updated_at FROM categories c JOIN public.products p ON p.category_id=c.category_id
   JOIN public.shops sh ON sh.id=p.shop_id JOIN public.sellers se ON se.id=sh.seller_id JOIN public.users u ON u.id=se.user_id
   WHERE p.status='published' AND p.currency='THB' AND sh.status='active' AND se.verification_status='verified' AND u.status='active'
   AND p.total_quantity>p.reserved_quantity
   AND (NOT EXISTS(SELECT 1 FROM public.product_variants pv WHERE pv.product_id=p.id)
     OR EXISTS(SELECT 1 FROM public.product_variants pv WHERE pv.product_id=p.id AND pv.stock>(SELECT coalesce(sum(ir.quantity),0) FROM public.inventory_reservations ir WHERE ir.variant_id=pv.id AND ir.status='reserved')))
   AND NOT EXISTS(SELECT 1 FROM visible v WHERE v.product_id=p.id)
   ORDER BY c.n DESC,c.last_seen DESC,p.updated_at DESC,p.id LIMIT 12
  )
  SELECT coalesce((SELECT jsonb_agg(jsonb_build_object('productId',product_id,'name',name,'shopName',shop_name,'viewedAt',viewed_at) ORDER BY viewed_at DESC,product_id) FROM latest),'[]'::jsonb),
  coalesce((SELECT jsonb_agg(jsonb_build_object('productId',id,'name',name,'shopName',shop_name) ORDER BY n DESC,last_seen DESC,updated_at DESC,id) FROM picks),'[]'::jsonb)
  INTO recent,recommendations;
 END IF;
 RETURN jsonb_build_object('owner',actor,'enabled',enabled_now,'recent',recent,'recommendations',recommendations,'windowDays',30);
END $$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.personalization(text,text,uuid,text,uuid) FROM PUBLIC;
