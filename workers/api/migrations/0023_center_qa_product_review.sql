-- Center QA-only synthetic product review; no public routes, no table grants.
-- Internal helper locks the live user, credential and session in this order. No stale
-- credentials/role/session can authorize a mutation after their revocation commits.
CREATE FUNCTION public.center_qa_product_review_actor(target_marker text, session_hash text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; live_role text; assigned text; cv bigint;
BEGIN
  IF target_marker IS NULL OR target_marker !~ '^[0-9a-f]{64}$' OR session_hash IS NULL OR session_hash !~ '^[0-9a-f]{64}$' THEN RETURN NULL; END IF;
  PERFORM 1 FROM public.velnox_qa_environment e WHERE e.marker=target_marker FOR SHARE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT ses.user_id INTO actor FROM public.center_staff_sessions ses WHERE ses.token_hash=session_hash;
  IF actor IS NULL THEN RETURN NULL; END IF;
  SELECT u.role INTO live_role FROM public.users u WHERE u.id=actor AND u.status='active'
    AND lower(u.email) LIKE '%@%.invalid' AND u.role IN ('admin','owner','center_admin','center_superadmin') FOR SHARE;
  IF live_role IS NULL THEN RETURN NULL; END IF;
  SELECT c.assigned_role,c.credential_version INTO assigned,cv
    FROM public.center_staff_credentials c WHERE c.user_id=actor AND c.enabled AND c.assigned_role=live_role FOR SHARE;
  IF assigned IS NULL THEN RETURN NULL; END IF;
  PERFORM 1 FROM public.center_staff_sessions ses
    WHERE ses.token_hash=session_hash AND ses.user_id=actor AND ses.assigned_role=assigned AND ses.credential_version=cv
      AND ses.audience='velcenter' AND ses.revoked_at IS NULL AND ses.expires_at>clock_timestamp() FOR SHARE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN actor;
END $$;
REVOKE ALL ON FUNCTION public.center_qa_product_review_actor(text,text) FROM PUBLIC;

-- Fixed-size pending queue, no raw identities or contact information.
CREATE FUNCTION public.center_qa_product_review_queue(target_marker text, session_hash text)
RETURNS TABLE(product_id uuid,product_name text,shop_name text,price_satang bigint,currency text,status text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF public.center_qa_product_review_actor(target_marker,session_hash) IS NULL THEN
    RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Center review access denied';
  END IF;
  RETURN QUERY
    SELECT p.id,p.name,sh.name,p.price,p.currency,p.status
      FROM public.products p
      JOIN public.shops sh ON sh.id=p.shop_id
      JOIN public.sellers s ON s.id=sh.seller_id
      JOIN public.users u ON u.id=s.user_id
     WHERE p.status='pending_review' AND u.role='seller' AND lower(u.email) LIKE '%@%.invalid'
     ORDER BY p.created_at ASC,p.id ASC LIMIT 50;
END $$;
REVOKE ALL ON FUNCTION public.center_qa_product_review_queue(text,text) FROM PUBLIC;

-- One transaction for status transition and immutable actor/decision audit.
-- SQL rechecks all scope predicates and returns only a safe, bounded decision.
CREATE FUNCTION public.center_qa_product_review_decide(
  target_marker text,session_hash text,target_product uuid,next_status text,decision_reason text
)
RETURNS TABLE(product_id uuid,status text,audit_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; row_state text; shop_state text; seller_state text; owner_state text; category_active boolean; event_id uuid; clean_reason text;
BEGIN
  actor:=public.center_qa_product_review_actor(target_marker,session_hash);
  IF actor IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Center review access denied'; END IF;
  clean_reason:=NULLIF(btrim(decision_reason),'');
  IF target_product IS NULL OR next_status IS NULL OR next_status NOT IN ('published','delisted')
     OR (decision_reason IS NOT NULL AND char_length(decision_reason)>1000)
     OR (next_status='delisted' AND clean_reason IS NULL) THEN
    RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid product review decision';
  END IF;
  -- Lock the candidate product + its eligibility references. Outside-scope IDs
  -- are indistinguishable from nonexistent ones. Never touch a real seller.
  SELECT p.status,sh.status,s.verification_status,u.status,c.is_active
    INTO row_state,shop_state,seller_state,owner_state,category_active
    FROM public.products p
    JOIN public.shops sh ON sh.id=p.shop_id
    JOIN public.sellers s ON s.id=sh.seller_id
    JOIN public.users u ON u.id=s.user_id
    JOIN public.categories c ON c.id=p.category_id
    WHERE p.id=target_product AND u.role='seller' AND lower(u.email) LIKE '%@%.invalid'
    FOR UPDATE OF p FOR SHARE OF sh,s,u,c;
  IF row_state IS NULL THEN RETURN; END IF;
  IF row_state<>'pending_review' THEN
    RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='Product not pending review';
  END IF;
  IF next_status='published' AND (shop_state<>'active' OR seller_state<>'verified' OR owner_state<>'active' OR category_active IS DISTINCT FROM true) THEN
    RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='Product not eligible for publication';
  END IF;
  UPDATE public.products p SET status=next_status,updated_at=now()
   WHERE p.id=target_product AND p.status='pending_review';
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='Product review changed'; END IF;
  INSERT INTO public.product_moderation_events(product_id,actor_user_id,previous_status,next_status,reason)
   VALUES(target_product,actor,'pending_review',next_status,clean_reason) RETURNING id INTO event_id;
  RETURN QUERY SELECT target_product,next_status,event_id;
END $$;
REVOKE ALL ON FUNCTION public.center_qa_product_review_decide(text,text,uuid,text,text) FROM PUBLIC;
-- After approval grant only the queue and decision functions to the dedicated Center runtime.
-- Never grant the internal actor helper or raw table UPDATE rights.
