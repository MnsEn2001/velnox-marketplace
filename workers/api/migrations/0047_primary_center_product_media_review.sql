-- Center visual review: private gallery for real MFA-granted reviewers only.
-- No grants or operators are provisioned here.
CREATE TABLE public.center_product_media_review_events (
 audit_id uuid PRIMARY KEY REFERENCES public.product_moderation_events(id) ON DELETE RESTRICT,
 reviewed_asset_ids uuid[] NOT NULL CHECK(cardinality(reviewed_asset_ids)<=8),
 reviewed_at timestamptz NOT NULL DEFAULT statement_timestamp()
);
REVOKE ALL ON TABLE public.center_product_media_review_events FROM PUBLIC;

CREATE FUNCTION public.center_primary_product_media_list(target_marker text,session_hash text,target_product uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; owner_id uuid;
BEGIN
 actor:=public.center_primary_product_review_actor(target_marker,session_hash);
 IF actor IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Center review access denied'; END IF;
 SELECT u.id INTO owner_id FROM public.products p JOIN public.shops sh ON sh.id=p.shop_id
 JOIN public.sellers s ON s.id=sh.seller_id JOIN public.users u ON u.id=s.user_id
 JOIN velnox_marketplace_auth.credentials cred ON cred.user_id=u.id
 WHERE p.id=target_product AND p.status='pending_review' AND u.role IN ('customer','seller') AND u.id<>actor;
 IF owner_id IS NULL THEN RETURN NULL; END IF;
 RETURN velnox_marketplace_auth.seller_product_media_items(target_product,owner_id);
END $$;

CREATE FUNCTION public.center_primary_product_media_read(target_marker text,session_hash text,target_product uuid,target_asset uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid;
BEGIN
 actor:=public.center_primary_product_review_actor(target_marker,session_hash);
 IF actor IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Center review access denied'; END IF;
 RETURN (SELECT jsonb_build_object('key',m.object_key,'contentType',m.content_type,'size',m.size_bytes)
 FROM velnox_marketplace_auth.seller_product_media_ready m
 JOIN public.products p ON p.id=m.product_id
 JOIN public.users u ON u.id=m.owner_id
 JOIN velnox_marketplace_auth.credentials cred ON cred.user_id=u.id
 WHERE p.id=target_product AND p.status='pending_review' AND m.asset_id=target_asset
 AND u.role IN ('customer','seller') AND u.id<>actor);
END $$;

CREATE FUNCTION public.center_primary_product_review_decide_media(
 target_marker text,session_hash text,target_product uuid,next_status text,decision_reason text, reviewed_assets uuid[]
) RETURNS TABLE(product_id uuid,status text,audit_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; row_state text; blocked text; event_id uuid; clean_reason text; actual_assets uuid[];
BEGIN
 actor:=public.center_primary_product_review_actor(target_marker,session_hash);
 IF actor IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Center review access denied'; END IF;
 clean_reason:=NULLIF(btrim(decision_reason),'');
 IF target_product IS NULL OR next_status IS NULL OR next_status NOT IN ('published','delisted')
    OR (decision_reason IS NOT NULL AND char_length(decision_reason)>1000)
    OR (next_status='delisted' AND clean_reason IS NULL) THEN
   RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid product review decision';
 END IF;
 SELECT p.status,public.center_primary_publication_block(sh.status,s.verification_status,u.status,c.is_active,p.name,p.price,p.currency)
 INTO row_state,blocked FROM public.products p JOIN public.shops sh ON sh.id=p.shop_id
 JOIN public.sellers s ON s.id=sh.seller_id JOIN public.users u ON u.id=s.user_id
 JOIN velnox_marketplace_auth.credentials cred ON cred.user_id=u.id JOIN public.categories c ON c.id=p.category_id
 WHERE p.id=target_product AND u.role IN ('customer','seller') AND u.id<>actor
 FOR UPDATE OF p FOR SHARE OF sh,s,u,cred,c;
 IF row_state IS NULL THEN RETURN; END IF;
 IF row_state<>'pending_review' OR (next_status='published' AND blocked IS NOT NULL) THEN
   RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='Product not eligible for decision';
 END IF;
 -- Same product row lock as seller media writes; the expected ordered IDs
 -- must still match the gallery, including primary-photo order.
 SELECT coalesce(array_agg(m.asset_id ORDER BY m.is_primary DESC,m.position,m.asset_id),'{}'::uuid[])
 INTO actual_assets FROM velnox_marketplace_auth.seller_product_media_ready m WHERE m.product_id=target_product;
 IF next_status='published' AND (
   cardinality(actual_assets)>8 OR coalesce(reviewed_assets,'{}'::uuid[]) IS DISTINCT FROM actual_assets
 ) THEN
   RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='Product photos must be reviewed';
 END IF;
 IF next_status='delisted' AND reviewed_assets IS NOT NULL THEN
   RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid photo review';
 END IF;
 UPDATE public.products p SET status=next_status,updated_at=statement_timestamp()
 WHERE p.id=target_product AND p.status='pending_review';
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='Product review changed'; END IF;
 INSERT INTO public.product_moderation_events(product_id,actor_user_id,previous_status,next_status,reason)
 VALUES(target_product,actor,'pending_review',next_status,clean_reason) RETURNING id INTO event_id;
 IF next_status='published' THEN
   INSERT INTO public.center_product_media_review_events(audit_id,reviewed_asset_ids)
   VALUES(event_id,actual_assets);
 END IF;
 RETURN QUERY SELECT target_product,next_status,event_id;
END $$;

-- Existing granted RPC remains compatible for products without attachments.
-- It cannot publish a gallery without supplying its exact reviewed image set.
CREATE OR REPLACE FUNCTION public.center_primary_product_review_decide(
 target_marker text,session_hash text,target_product uuid,next_status text,decision_reason text
) RETURNS TABLE(product_id uuid,status text,audit_id uuid)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT * FROM public.center_primary_product_review_decide_media(target_marker,session_hash,target_product,next_status,decision_reason,NULL::uuid[])
$$;
REVOKE ALL ON FUNCTION public.center_primary_product_media_list(text,text,uuid),
 public.center_primary_product_media_read(text,text,uuid,uuid),
 public.center_primary_product_review_decide_media(text,text,uuid,text,text,uuid[]) FROM PUBLIC;
