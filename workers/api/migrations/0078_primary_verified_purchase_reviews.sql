-- Stage the first persistent verified-purchase review capability. No HTTP route,
-- runtime grants, public exposure or live payment configuration is activated by
-- this migration; publication remains pending until separate moderation exists.
CREATE TABLE velnox_marketplace_auth.primary_purchase_reviews (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 order_item_id uuid NOT NULL UNIQUE REFERENCES public.order_items(id) ON DELETE RESTRICT,
 product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
 shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE RESTRICT,
 request_id uuid NOT NULL,
 rating smallint NOT NULL CHECK(rating BETWEEN 1 AND 5),
 comment text NOT NULL CHECK(char_length(comment)<=1000),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','visible','hidden')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(user_id,request_id)
);
CREATE INDEX primary_purchase_reviews_public_idx ON velnox_marketplace_auth.primary_purchase_reviews(product_id,created_at DESC,id DESC) WHERE state='visible';
REVOKE ALL ON velnox_marketplace_auth.primary_purchase_reviews FROM PUBLIC;

-- Internal predicate, deliberately excludes Sandbox, unclassified payments,
-- refunds, fixture sellers and self-reviews. Delivered status alone is not proof.
CREATE FUNCTION velnox_marketplace_auth.primary_review_order_item(p_actor uuid,p_item uuid)
RETURNS TABLE(product_id uuid,shop_id uuid) LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT i.product_id,o.shop_id FROM public.order_items i
 JOIN public.orders o ON o.id=i.order_id AND o.user_id=p_actor
 JOIN public.products p ON p.id=i.product_id AND p.shop_id=o.shop_id
 JOIN public.shops sh ON sh.id=o.shop_id
 JOIN public.sellers se ON se.id=sh.seller_id
 JOIN public.users su ON su.id=se.user_id
 WHERE i.id=p_item AND o.status='delivered' AND o.payment_status='paid'
 AND o.payment_environment='live' AND o.currency='THB' AND o.paid_at IS NOT NULL AND o.delivered_at IS NOT NULL
 AND o.delivered_at>=o.paid_at AND o.total_amount>0
 AND p.status='published' AND p.currency='THB' AND sh.status='active'
 AND se.verification_status='verified' AND su.status='active'
 AND su.id<>p_actor AND public.center_primary_real_email(su.email)
 AND p.name !~* '^\s*\[(test|ทดสอบ)\]' AND sh.name !~* '^\s*\[(test|ทดสอบ)\]'
 AND EXISTS(SELECT 1 FROM public.payments pay WHERE pay.order_id=o.id AND pay.user_id=p_actor
   AND pay.status='succeeded' AND pay.currency=o.currency AND pay.amount=o.total_amount)
 AND NOT EXISTS(SELECT 1 FROM public.payments pay WHERE pay.order_id=o.id AND pay.status='refunded')
$$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.primary_review_order_item(uuid,uuid) FROM PUBLIC;

-- Private eligibility does not disclose any other buyer's order item.
CREATE FUNCTION velnox_marketplace_auth.primary_review_eligibility(p_digest text,p_surface text,p_owner uuid,p_item uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; existing uuid;
BEGIN
 IF p_digest IS NULL OR p_digest !~ '^[a-f0-9]{64}$' OR p_surface IS NULL OR p_surface NOT IN ('web','mobile') OR p_owner IS NULL OR p_item IS NULL
 THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 SELECT p.user_id INTO actor FROM velnox_marketplace_auth.principal(p_digest,p_surface) p WHERE public.center_primary_real_email(p.email);
 IF actor IS NULL THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 IF actor IS DISTINCT FROM p_owner THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 IF NOT EXISTS(SELECT 1 FROM public.order_items i JOIN public.orders o ON o.id=i.order_id WHERE i.id=p_item AND o.user_id=actor)
 THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 SELECT r.id INTO existing FROM velnox_marketplace_auth.primary_purchase_reviews r WHERE r.order_item_id=p_item AND r.user_id=actor;
 RETURN jsonb_build_object('owner',actor,'orderItemId',p_item,'eligible',existing IS NULL AND
 EXISTS(SELECT 1 FROM velnox_marketplace_auth.primary_review_order_item(actor,p_item)),'reviewId',existing);
END $$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.primary_review_eligibility(text,text,uuid,uuid) FROM PUBLIC;

-- A persisted request ID with identical canonical values is replay-safe.
-- One review per order line; different request IDs cannot edit or overwrite.
CREATE FUNCTION velnox_marketplace_auth.primary_review_submit(p_digest text,p_surface text,p_owner uuid,p_item uuid,p_request uuid,p_rating int,p_comment text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; item record; existing velnox_marketplace_auth.primary_purchase_reviews;
 normalized text; order_id_locked uuid;
BEGIN
 IF p_digest IS NULL OR p_digest !~ '^[a-f0-9]{64}$' OR p_surface IS NULL OR p_surface NOT IN ('web','mobile')
 OR p_owner IS NULL OR p_item IS NULL OR p_request IS NULL OR p_rating IS NULL OR p_rating NOT BETWEEN 1 AND 5
 OR p_comment IS NULL OR char_length(p_comment)>1000 OR p_comment ~ '[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]'
 THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 normalized:=btrim(p_comment);
 SELECT p.user_id INTO actor FROM velnox_marketplace_auth.principal(p_digest,p_surface) p WHERE public.center_primary_real_email(p.email);
 IF actor IS NULL THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 IF actor IS DISTINCT FROM p_owner THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 IF NOT velnox_marketplace_auth.buyer_lock(p_digest,actor,p_surface,'marketplace')
 THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 SELECT * INTO existing FROM velnox_marketplace_auth.primary_purchase_reviews r WHERE r.user_id=actor AND r.request_id=p_request;
 IF FOUND THEN
  IF existing.order_item_id<>p_item OR existing.rating<>p_rating OR existing.comment IS DISTINCT FROM normalized
  THEN RETURN jsonb_build_object('error','REQUEST_CHANGED'); END IF;
  RETURN jsonb_build_object('owner',actor,'orderItemId',p_item,'reviewId',existing.id,'state',existing.state,'alreadyApplied',true);
 END IF;
 -- Serialize against order cancellation/refund updates; lock current purchase
 -- and catalog ownership before re-evaluating the authoritative predicate.
 SELECT o.id INTO order_id_locked FROM public.order_items i JOIN public.orders o ON o.id=i.order_id
 JOIN public.products p ON p.id=i.product_id JOIN public.shops sh ON sh.id=o.shop_id
 JOIN public.sellers se ON se.id=sh.seller_id JOIN public.users su ON su.id=se.user_id
 WHERE i.id=p_item AND o.user_id=actor FOR SHARE OF i,o,p,sh,se,su;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 PERFORM 1 FROM public.payments pay WHERE pay.order_id=order_id_locked FOR SHARE;
 IF EXISTS(SELECT 1 FROM velnox_marketplace_auth.primary_purchase_reviews r WHERE r.order_item_id=p_item)
 THEN RETURN jsonb_build_object('error','REVIEW_EXISTS'); END IF;
 SELECT * INTO item FROM velnox_marketplace_auth.primary_review_order_item(actor,p_item);
 IF NOT FOUND THEN RETURN jsonb_build_object('error','ORDER_NOT_ELIGIBLE'); END IF;
 IF (SELECT count(*) FROM velnox_marketplace_auth.primary_purchase_reviews r WHERE r.user_id=actor AND r.created_at>clock_timestamp()-interval '24 hours')>=20
 THEN RETURN jsonb_build_object('error','RATE_LIMITED'); END IF;
 INSERT INTO velnox_marketplace_auth.primary_purchase_reviews(user_id,order_item_id,product_id,shop_id,request_id,rating,comment)
 VALUES(actor,p_item,item.product_id,item.shop_id,p_request,p_rating,normalized) RETURNING * INTO existing;
 RETURN jsonb_build_object('owner',actor,'orderItemId',p_item,'reviewId',existing.id,'state',existing.state,'alreadyApplied',false);
END $$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.primary_review_submit(text,text,uuid,uuid,uuid,int,text) FROM PUBLIC;

-- Stage public-safe read contract for the future moderation gateway. No order,
-- user, seller, request, payment or contact identifier is returned. A refund,
-- delisting or loss of trusted seller status also removes existing reviews from
-- the aggregate, avoiding stale "verified" claims. No grants are added here.
CREATE FUNCTION velnox_marketplace_auth.primary_review_public(p_product uuid,p_cursor uuid,p_limit int)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE cursor_at timestamptz; items jsonb; total bigint; avg_rating numeric; distribution jsonb; more boolean; next_cursor uuid;
BEGIN
 IF p_product IS NULL OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50
 THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 IF NOT EXISTS(SELECT 1 FROM public.velnox_original_storefront_products p WHERE p.id=p_product::text)
 THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 IF p_cursor IS NOT NULL THEN
  SELECT r.created_at INTO cursor_at FROM velnox_marketplace_auth.primary_purchase_reviews r
  WHERE r.id=p_cursor AND r.product_id=p_product AND r.state='visible'
  AND EXISTS(SELECT 1 FROM velnox_marketplace_auth.primary_review_order_item(r.user_id,r.order_item_id) x WHERE x.product_id=r.product_id AND x.shop_id=r.shop_id);
  IF NOT FOUND THEN RETURN jsonb_build_object('error','INVALID_CURSOR'); END IF;
 END IF;
 SELECT count(*),avg(r.rating),jsonb_build_object('1',count(*) FILTER(WHERE r.rating=1),'2',count(*) FILTER(WHERE r.rating=2),
 '3',count(*) FILTER(WHERE r.rating=3),'4',count(*) FILTER(WHERE r.rating=4),'5',count(*) FILTER(WHERE r.rating=5)) INTO total,avg_rating,distribution
 FROM velnox_marketplace_auth.primary_purchase_reviews r
 WHERE r.product_id=p_product AND r.state='visible'
 AND EXISTS(SELECT 1 FROM velnox_marketplace_auth.primary_review_order_item(r.user_id,r.order_item_id) x WHERE x.product_id=r.product_id AND x.shop_id=r.shop_id);
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',r.id,'rating',r.rating,'comment',r.comment,'verifiedPurchase',true,
 'createdAt',floor(extract(epoch FROM r.created_at)*1000)) ORDER BY r.created_at DESC,r.id DESC),'[]'::jsonb) INTO items
 FROM (
 SELECT r.id,r.rating,r.comment,r.created_at FROM velnox_marketplace_auth.primary_purchase_reviews r
 WHERE r.product_id=p_product AND r.state='visible'
 AND (p_cursor IS NULL OR (r.created_at,r.id)<(cursor_at,p_cursor))
 AND EXISTS(SELECT 1 FROM velnox_marketplace_auth.primary_review_order_item(r.user_id,r.order_item_id) x WHERE x.product_id=r.product_id AND x.shop_id=r.shop_id)
 ORDER BY r.created_at DESC,r.id DESC LIMIT p_limit+1
 ) r;
 more:=jsonb_array_length(items)>p_limit;
 IF more THEN items:=items-p_limit; next_cursor:=(items->(p_limit-1)->>'id')::uuid; END IF;
 RETURN jsonb_build_object('items',items,'total',total,'avgRating',CASE WHEN total=0 THEN NULL ELSE round(avg_rating,2) END,
 'distribution',distribution,'hasMore',more,'nextCursor',next_cursor);
END $$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.primary_review_public(uuid,uuid,int) FROM PUBLIC;
