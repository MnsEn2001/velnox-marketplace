-- Explicit buy-again adds current product/variant quantities to the buyer's
-- primary cart only. No payment, shipping, order, reservation or old price write.
CREATE TABLE velnox_marketplace_auth.primary_order_reorders(
 user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 request_id uuid NOT NULL,
 order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
 line_count int NOT NULL CHECK(line_count BETWEEN 1 AND 100),
 unit_count int NOT NULL CHECK(unit_count BETWEEN 1 AND 9900),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(user_id,request_id)
);
CREATE INDEX primary_order_reorders_limit_idx ON velnox_marketplace_auth.primary_order_reorders(user_id,created_at);
REVOKE ALL ON TABLE velnox_marketplace_auth.primary_order_reorders FROM PUBLIC;
CREATE FUNCTION velnox_marketplace_auth.primary_order_reorder(
 p_digest text,p_surface text,p_owner uuid,p_order uuid,p_request uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; o public.orders; hit velnox_marketplace_auth.primary_order_reorders; cart uuid; item uuid; current_qty int;
 existing_count int; n int; line record; wanted bigint; issue text; lines int:=0; units int:=0;
BEGIN
 IF p_digest IS NULL OR p_digest !~ '^[0-9a-f]{64}$' OR p_surface IS NULL OR p_surface NOT IN ('web','mobile')
 OR p_owner IS NULL OR p_order IS NULL OR p_request IS NULL THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 SELECT p.user_id INTO actor FROM velnox_marketplace_auth.principal(p_digest,p_surface) p WHERE public.center_primary_real_email(p.email);
 IF actor IS NULL THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 IF actor IS DISTINCT FROM p_owner THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 IF NOT velnox_marketplace_auth.buyer_lock(p_digest,actor,p_surface,'marketplace') THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 SELECT * INTO hit FROM velnox_marketplace_auth.primary_order_reorders WHERE user_id=actor AND request_id=p_request;
 IF FOUND THEN
  IF hit.order_id<>p_order THEN RETURN jsonb_build_object('error','REQUEST_CHANGED'); END IF;
  RETURN jsonb_build_object('owner',actor,'orderId',p_order,'requestId',p_request,'addedLines',hit.line_count,'addedUnits',hit.unit_count,'alreadyApplied',true,'cartOnly',true);
 END IF;
 SELECT source.* INTO o FROM velnox_marketplace_auth.primary_order_rows(actor,p_surface) source WHERE source.id=p_order;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 IF o.status NOT IN ('paid','processing','shipped','delivered','cancelled','refunded') THEN RETURN jsonb_build_object('error','ORDER_NOT_ELIGIBLE'); END IF;
 IF (SELECT count(*) FROM velnox_marketplace_auth.primary_order_reorders WHERE user_id=actor AND created_at>clock_timestamp()-interval '24 hours')>=20
 THEN RETURN jsonb_build_object('error','RATE_LIMITED'); END IF;
 IF NOT EXISTS(SELECT 1 FROM public.order_items WHERE order_id=o.id) OR (SELECT count(*) FROM public.order_items WHERE order_id=o.id)>100
 THEN RETURN jsonb_build_object('error','ORDER_NOT_ELIGIBLE'); END IF;
 -- Deleted variant foreign keys become NULL. Never silently substitute a base
 -- product when the historical order recorded a variant, nor move shops.
 IF EXISTS(SELECT 1 FROM public.order_items i JOIN public.products p ON p.id=i.product_id
 WHERE i.order_id=o.id AND ((i.variant_id IS NULL AND i.variant_name IS NOT NULL) OR p.shop_id<>o.shop_id))
 THEN RETURN jsonb_build_object('error','PRODUCT_UNAVAILABLE'); END IF;
 -- An exception confined to this subtransaction rolls back every cart write
 -- if any item is no longer available or the cart would exceed its limits.
 BEGIN
  INSERT INTO public.carts(user_id) VALUES(actor) ON CONFLICT(user_id) DO NOTHING;
  SELECT id INTO cart FROM public.carts WHERE user_id=actor FOR UPDATE;
  FOR line IN SELECT product_id,variant_id,sum(quantity)::bigint quantity FROM public.order_items
    WHERE order_id=o.id GROUP BY product_id,variant_id ORDER BY product_id,variant_id NULLS FIRST
  LOOP
   SELECT count(*) INTO existing_count FROM public.cart_items ci WHERE ci.cart_id=cart AND ci.product_id=line.product_id AND ci.variant_id IS NOT DISTINCT FROM line.variant_id;
   IF existing_count>1 THEN RAISE EXCEPTION USING ERRCODE='P7501',MESSAGE='CART_CHANGED'; END IF;
   SELECT ci.id,ci.quantity INTO item,current_qty FROM public.cart_items ci WHERE ci.cart_id=cart AND ci.product_id=line.product_id AND ci.variant_id IS NOT DISTINCT FROM line.variant_id FOR UPDATE;
   wanted:=coalesce(current_qty,0)+line.quantity;
   IF line.quantity NOT BETWEEN 1 AND 99 OR wanted NOT BETWEEN 1 AND 99 THEN RAISE EXCEPTION USING ERRCODE='P7501',MESSAGE='CART_LIMIT'; END IF;
   issue:=velnox_marketplace_auth.buyer_cart_increase_ok(cart,line.product_id,line.variant_id,item,wanted::int);
   IF issue IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='P7501',MESSAGE=issue; END IF;
   -- Validate current shop again under product lock acquired above.
   IF NOT EXISTS(SELECT 1 FROM public.products WHERE id=line.product_id AND shop_id=o.shop_id) THEN RAISE EXCEPTION USING ERRCODE='P7501',MESSAGE='PRODUCT_UNAVAILABLE'; END IF;
   IF item IS NULL THEN
    SELECT count(*) INTO n FROM public.cart_items WHERE cart_id=cart;
    IF n>=100 THEN RAISE EXCEPTION USING ERRCODE='P7501',MESSAGE='CART_LIMIT'; END IF;
    INSERT INTO public.cart_items(cart_id,product_id,variant_id,quantity) VALUES(cart,line.product_id,line.variant_id,wanted::int);
   ELSE UPDATE public.cart_items SET quantity=wanted::int,updated_at=now() WHERE id=item AND cart_id=cart; END IF;
   lines:=lines+1;units:=units+line.quantity::int;
  END LOOP;
  INSERT INTO velnox_marketplace_auth.primary_order_reorders(user_id,request_id,order_id,line_count,unit_count)
   VALUES(actor,p_request,p_order,lines,units);
 EXCEPTION WHEN SQLSTATE 'P7501' THEN
  GET STACKED DIAGNOSTICS issue=MESSAGE_TEXT;
  RETURN jsonb_build_object('error',CASE WHEN issue IN ('CART_CHANGED','CART_LIMIT','PRODUCT_UNAVAILABLE','STOCK_UNAVAILABLE','VALIDATION_ERROR') THEN issue ELSE 'CART_CHANGED' END);
 END;
 RETURN jsonb_build_object('owner',actor,'orderId',p_order,'requestId',p_request,'addedLines',lines,'addedUnits',units,'alreadyApplied',false,'cartOnly',true);
END $$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.primary_order_reorder(text,text,uuid,uuid,uuid) FROM PUBLIC;
