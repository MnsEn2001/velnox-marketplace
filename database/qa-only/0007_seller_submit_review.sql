-- Only an authenticated prelaunch seller may submit their own eligible draft.
-- This is a single transition draft -> pending_review. No direct publication,
-- moderation, deletion, price/stock change or raw table privilege is granted.
CREATE FUNCTION velnox_seller_qa.submit_review(marker text, token text, product_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor_id uuid; item jsonb;
BEGIN
 actor_id:=velnox_seller_qa.actor($1,$2);
 IF actor_id IS NULL OR product_id IS NULL THEN RETURN NULL; END IF;
 -- Same account/session lock order used by draft creation. Re-evaluate after
 -- waiting, and pin live account/shop/category eligibility against changes.
 PERFORM a.user_id FROM velnox_seller_qa.accounts a WHERE a.user_id=actor_id FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 PERFORM s.token_hash FROM velnox_seller_qa.sessions s WHERE s.token_hash=token AND s.user_id=actor_id FOR SHARE;
 IF NOT FOUND OR velnox_seller_qa.actor($1,$2) IS DISTINCT FROM actor_id THEN RETURN NULL; END IF;
 PERFORM p.id FROM public.products p
 JOIN public.shops sh ON sh.id=p.shop_id
 JOIN public.sellers se ON se.id=sh.seller_id
 JOIN public.users u ON u.id=se.user_id
 JOIN public.categories c ON c.id=p.category_id
 WHERE p.id=$3 AND p.status='draft' AND u.id=actor_id
   AND u.role='seller' AND u.status='active' AND se.verification_status='verified'
   AND sh.status='active' AND c.is_active AND p.currency='THB'
   AND length(trim(p.name)) BETWEEN 1 AND 160
   AND p.price BETWEEN 100 AND 10000000000 AND p.price%100=0
   AND (p.original_price IS NULL OR (p.original_price>=p.price AND p.original_price<=10000000000 AND p.original_price%100=0))
   AND p.total_quantity BETWEEN 0 AND 1000000 AND p.reserved_quantity=0
 FOR UPDATE OF p FOR SHARE OF sh,se,u,c;
 IF NOT FOUND THEN RETURN NULL; END IF;
 UPDATE public.products SET status='pending_review',updated_at=now()
 WHERE id=$3 AND status='draft'
 RETURNING jsonb_build_object('id',id,'shopId',shop_id,'status',status) INTO item;
 RETURN item;
END $$;
REVOKE ALL ON FUNCTION velnox_seller_qa.submit_review(text,text,uuid) FROM PUBLIC;
-- Apply only on the marked pilot with product moderation migration 0013;
-- grant EXECUTE solely to the dedicated seller QA runtime role.
