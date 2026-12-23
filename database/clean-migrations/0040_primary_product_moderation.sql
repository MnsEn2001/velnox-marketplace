-- This capability is explicitly provisioned to a current MFA Center reviewer.
-- No row is seeded. Existing QA identities do not gain primary review automatically.
CREATE TABLE public.center_primary_product_review_grants (
 user_id uuid PRIMARY KEY REFERENCES public.center_staff_credentials(user_id) ON DELETE RESTRICT,
 enabled boolean NOT NULL DEFAULT false,
 granted_at timestamptz NOT NULL DEFAULT statement_timestamp()
);
REVOKE ALL ON TABLE public.center_primary_product_review_grants FROM PUBLIC;

CREATE FUNCTION public.center_primary_product_review_actor(target_marker text,session_hash text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid;
BEGIN
 actor:=public.center_qa_product_review_actor(target_marker,session_hash);
 IF actor IS NULL THEN RETURN NULL; END IF;
 PERFORM 1 FROM public.center_primary_product_review_grants g WHERE g.user_id=actor AND g.enabled FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN actor;
END $$;
REVOKE ALL ON FUNCTION public.center_primary_product_review_actor(text,text) FROM PUBLIC;

-- Return a small enum only; no owner identity, phone, email, evidence, or KYC documents.
CREATE FUNCTION public.center_primary_publication_block(
 shop_state text,seller_state text,owner_state text,category_active boolean,product_name text,price_satang bigint,currency text
) RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT CASE WHEN seller_state IS DISTINCT FROM 'verified' THEN 'SELLER_NOT_VERIFIED'
  WHEN shop_state IS DISTINCT FROM 'active' THEN 'SHOP_INACTIVE'
  WHEN owner_state IS DISTINCT FROM 'active' THEN 'OWNER_INACTIVE'
  WHEN category_active IS DISTINCT FROM true THEN 'CATEGORY_INACTIVE'
  WHEN currency IS DISTINCT FROM 'THB' OR product_name IS NULL OR char_length(btrim(product_name)) NOT BETWEEN 1 AND 160
    OR price_satang IS NULL OR price_satang NOT BETWEEN 100 AND 10000000000 THEN 'PRODUCT_NOT_READY'
  ELSE NULL END
$$;
REVOKE ALL ON FUNCTION public.center_primary_publication_block(text,text,text,boolean,text,bigint,text) FROM PUBLIC;

CREATE FUNCTION public.center_primary_product_review_queue(target_marker text,session_hash text)
RETURNS TABLE(product_id uuid,product_name text,shop_name text,price_satang bigint,currency text,status text,publish_eligible boolean,blocked_reason text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid;
BEGIN
 actor:=public.center_primary_product_review_actor(target_marker,session_hash);
 IF actor IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Center review access denied'; END IF;
 RETURN QUERY
 SELECT p.id,p.name,sh.name,p.price,p.currency,p.status,flags.reason IS NULL,flags.reason
 FROM public.products p JOIN public.shops sh ON sh.id=p.shop_id
 JOIN public.sellers s ON s.id=sh.seller_id JOIN public.users u ON u.id=s.user_id
 JOIN velnox_marketplace_auth.credentials cred ON cred.user_id=u.id
 JOIN public.categories c ON c.id=p.category_id
 CROSS JOIN LATERAL (SELECT public.center_primary_publication_block(sh.status,s.verification_status,u.status,c.is_active,p.name,p.price,p.currency) reason) flags
 WHERE p.status='pending_review' AND u.role IN ('customer','seller') AND u.id<>actor
 ORDER BY p.created_at,p.id LIMIT 50;
END $$;
REVOKE ALL ON FUNCTION public.center_primary_product_review_queue(text,text) FROM PUBLIC;

CREATE FUNCTION public.center_primary_product_review_decide(
 target_marker text,session_hash text,target_product uuid,next_status text,decision_reason text
) RETURNS TABLE(product_id uuid,status text,audit_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; row_state text; blocked text; event_id uuid; clean_reason text;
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
 UPDATE public.products p SET status=next_status,updated_at=statement_timestamp()
 WHERE p.id=target_product AND p.status='pending_review';
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='Product review changed'; END IF;
 INSERT INTO public.product_moderation_events(product_id,actor_user_id,previous_status,next_status,reason)
 VALUES(target_product,actor,'pending_review',next_status,clean_reason) RETURNING id INTO event_id;
 RETURN QUERY SELECT target_product,next_status,event_id;
END $$;
REVOKE ALL ON FUNCTION public.center_primary_product_review_decide(text,text,uuid,text,text) FROM PUBLIC;
