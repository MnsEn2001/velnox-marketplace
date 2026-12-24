-- A request is not a cancelled order, refund, payout or physical return.
-- The marketplace records buyer intent and seller acknowledgement only.
CREATE TABLE velnox_marketplace_auth.primary_order_support_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
 kind text NOT NULL CHECK(kind IN ('cancel','return')),
 reason text NOT NULL CHECK(reason IN ('ordered_by_mistake','changed_mind','delivery_issue','damaged','wrong_item','other')),
 status text NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','acknowledged','withdrawn')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(order_id,kind)
);
CREATE TABLE velnox_marketplace_auth.primary_order_support_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 request_id uuid NOT NULL REFERENCES velnox_marketplace_auth.primary_order_support_requests(id) ON DELETE RESTRICT,
 actor_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 actor_surface text NOT NULL CHECK(actor_surface IN ('web','mobile','seller-web')),
 operation text NOT NULL CHECK(operation IN ('request','acknowledge','withdraw')),
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX primary_order_support_events_request_idx ON velnox_marketplace_auth.primary_order_support_events(request_id,occurred_at);
REVOKE ALL ON TABLE velnox_marketplace_auth.primary_order_support_requests,velnox_marketplace_auth.primary_order_support_events FROM PUBLIC;

CREATE FUNCTION velnox_marketplace_auth.primary_order_support(
 p_digest text,p_surface text,p_owner uuid,p_order uuid,p_action text,p_kind text,p_reason text,p_request uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; item public.orders; existing velnox_marketplace_auth.primary_order_support_requests;
 eligible_cancel boolean; eligible_return boolean; items jsonb; seller_surface boolean;
BEGIN
 IF p_surface IS NULL OR p_surface NOT IN ('web','mobile','seller-web') OR p_owner IS NULL OR p_order IS NULL
 OR p_action IS NULL OR p_action NOT IN ('read','request','acknowledge','withdraw')
 THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 seller_surface:=p_surface='seller-web';
 IF (p_action='read' AND (p_kind IS NOT NULL OR p_reason IS NOT NULL OR p_request IS NOT NULL))
 OR (p_action='request' AND (seller_surface OR p_kind IS NULL OR p_kind NOT IN ('cancel','return') OR p_reason IS NULL
 OR p_reason NOT IN ('ordered_by_mistake','changed_mind','delivery_issue','damaged','wrong_item','other') OR p_request IS NOT NULL))
 OR (p_action IN ('acknowledge','withdraw') AND (p_kind IS NOT NULL OR p_reason IS NOT NULL OR p_request IS NULL
 OR (p_action='acknowledge')<>seller_surface)) THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 SELECT p.user_id INTO actor FROM velnox_marketplace_auth.principal(p_digest,p_surface) p
 WHERE public.center_primary_real_email(p.email);
 IF actor IS NULL THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 IF NOT seller_surface AND p_owner<>actor THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 IF seller_surface AND NOT EXISTS(SELECT 1 FROM public.shops sh JOIN public.sellers se ON se.id=sh.seller_id
 WHERE sh.id=p_owner AND sh.status='active' AND se.user_id=actor) THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 -- Use exactly the canonical primary order contract, including paid Sandbox
 -- provenance and buyer-selected actual tariff. Simulation ledger is excluded.
 IF p_action='read' THEN
  SELECT o.* INTO item FROM velnox_marketplace_auth.primary_order_rows(actor,p_surface) o
  WHERE o.id=p_order AND (NOT seller_surface OR o.shop_id=p_owner);
 ELSE
  SELECT o.* INTO item FROM public.orders o
  WHERE o.id=p_order AND (NOT seller_surface OR o.shop_id=p_owner)
  AND EXISTS(SELECT 1 FROM velnox_marketplace_auth.primary_order_rows(actor,p_surface) eligible WHERE eligible.id=o.id)
  FOR UPDATE OF o;
 END IF;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 IF p_action<>'read' THEN
  PERFORM 1 FROM velnox_marketplace_auth.sessions s WHERE s.token_hash=p_digest AND s.user_id=actor
    AND s.surface=p_surface AND s.expires_at>clock_timestamp() FOR SHARE;
  IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM velnox_marketplace_auth.principal(p_digest,p_surface) p WHERE p.user_id=actor)
   THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
  IF seller_surface THEN
   PERFORM 1 FROM public.shops sh JOIN public.sellers se ON se.id=sh.seller_id JOIN public.users u ON u.id=se.user_id
   WHERE sh.id=p_owner AND sh.status='active' AND u.id=actor AND u.status='active' FOR SHARE OF sh,se,u;
   IF NOT FOUND THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
  END IF;
 END IF;
 eligible_cancel:=(item.status='pending_payment' AND item.payment_status='unpaid') OR
  (item.status IN ('paid','processing') AND item.payment_status='paid');
 eligible_return:=item.status='delivered' AND item.payment_status='paid';
 IF p_action='request' THEN
  SELECT * INTO existing FROM velnox_marketplace_auth.primary_order_support_requests r WHERE r.order_id=item.id AND r.kind=p_kind FOR UPDATE;
  IF FOUND THEN
   -- Repeat the exact request safely, never duplicate or reopen a withdrawn case.
   IF existing.reason<>p_reason OR existing.status='withdrawn' THEN RETURN jsonb_build_object('error','REQUEST_EXISTS'); END IF;
  ELSE
   IF (p_kind='cancel' AND NOT eligible_cancel) OR (p_kind='return' AND NOT eligible_return)
   THEN RETURN jsonb_build_object('error','ORDER_NOT_ELIGIBLE'); END IF;
   INSERT INTO velnox_marketplace_auth.primary_order_support_requests(order_id,kind,reason)
   VALUES(item.id,p_kind,p_reason) RETURNING * INTO existing;
   INSERT INTO velnox_marketplace_auth.primary_order_support_events(request_id,actor_user_id,actor_surface,operation)
   VALUES(existing.id,actor,p_surface,'request');
  END IF;
 ELSIF p_action IN ('acknowledge','withdraw') THEN
  SELECT * INTO existing FROM velnox_marketplace_auth.primary_order_support_requests r WHERE r.order_id=item.id AND r.id=p_request FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
  IF p_action='acknowledge' THEN
   IF existing.status='withdrawn' THEN RETURN jsonb_build_object('error','REQUEST_CHANGED'); END IF;
   IF existing.status='requested' THEN
    UPDATE velnox_marketplace_auth.primary_order_support_requests SET status='acknowledged',updated_at=clock_timestamp() WHERE id=existing.id;
    INSERT INTO velnox_marketplace_auth.primary_order_support_events(request_id,actor_user_id,actor_surface,operation)
    VALUES(existing.id,actor,p_surface,'acknowledge');
   END IF;
  ELSIF existing.status<>'withdrawn' THEN
   UPDATE velnox_marketplace_auth.primary_order_support_requests SET status='withdrawn',updated_at=clock_timestamp() WHERE id=existing.id;
   INSERT INTO velnox_marketplace_auth.primary_order_support_events(request_id,actor_user_id,actor_surface,operation)
   VALUES(existing.id,actor,p_surface,'withdraw');
  END IF;
 END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',r.id,'kind',r.kind,'reason',r.reason,'status',r.status,
 'createdAt',r.created_at,'updatedAt',r.updated_at) ORDER BY r.created_at,r.id),'[]'::jsonb) INTO items
 FROM velnox_marketplace_auth.primary_order_support_requests r WHERE r.order_id=item.id;
 RETURN jsonb_build_object('owner',p_owner,'orderId',item.id,'paymentEnvironment','stripe_sandbox',
 'testOnly',false,'requestOnly',true,'canCancel',NOT seller_surface AND eligible_cancel AND NOT EXISTS(
 SELECT 1 FROM velnox_marketplace_auth.primary_order_support_requests r WHERE r.order_id=item.id AND r.kind='cancel'),
 'canReturn',NOT seller_surface AND eligible_return AND NOT EXISTS(
 SELECT 1 FROM velnox_marketplace_auth.primary_order_support_requests r WHERE r.order_id=item.id AND r.kind='return'),
 'items',items);
END $$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.primary_order_support(text,text,uuid,uuid,text,text,text,uuid) FROM PUBLIC;
