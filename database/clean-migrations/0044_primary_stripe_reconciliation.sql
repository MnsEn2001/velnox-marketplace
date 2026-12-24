-- Primary marketplace payment-only Sandbox reconciliation. No LOGIN/password or live grants.
CREATE TABLE public.primary_stripe_event_receipts (
 event_id text PRIMARY KEY CHECK(event_id ~ '^evt_[A-Za-z0-9_]+$'),
 batch_id uuid NOT NULL,
 event_type text NOT NULL,
 session_id text NOT NULL,
 amount_satang bigint NOT NULL CHECK(amount_satang BETWEEN 1 AND 99999999),
 payment_status text NOT NULL CHECK(payment_status IN ('paid','unpaid')),
 payment_intent_id text,
 processed_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(batch_id,session_id) REFERENCES public.sandbox_checkout_batches(id,stripe_session_id)
);
REVOKE ALL ON public.primary_stripe_event_receipts FROM PUBLIC;

CREATE FUNCTION velnox_marketplace_auth.primary_checkout_batch_status(token_digest text, session_surface text, batch_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE b public.sandbox_checkout_batches%ROWTYPE; actor uuid;
BEGIN
 SELECT p.user_id INTO actor FROM velnox_marketplace_auth.principal(token_digest,session_surface) p
 JOIN public.users u ON u.id=p.user_id AND u.role='customer' AND public.center_primary_real_email(u.email) WHERE session_surface IN ('web','mobile');
 IF actor IS NULL THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 SELECT sb.* INTO b FROM public.sandbox_checkout_batches sb JOIN public.buyer_shipping_quotes q ON q.id=sb.quote_id
 WHERE sb.id=batch_id AND sb.user_id=actor AND q.user_id=actor AND sb.is_test AND NOT q.is_test AND q.breakdown->>'contract'='primary_checkout_v1';
 IF NOT FOUND THEN RETURN jsonb_build_object('error','BATCH_NOT_FOUND'); END IF;
 RETURN jsonb_build_object('id',b.id,'amountSatang',b.amount_satang,'currency',b.currency,'expiresAt',b.expires_at,'testOnly',true,'status',b.status,'sessionId',b.stripe_session_id);
END $$;

CREATE FUNCTION velnox_marketplace_auth.primary_checkout_attach_session(token_digest text,session_surface text,batch_id uuid,session_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE b public.sandbox_checkout_batches%ROWTYPE; actor uuid;
BEGIN
 SELECT p.user_id INTO actor FROM velnox_marketplace_auth.principal(token_digest,session_surface) p
 JOIN public.users u ON u.id=p.user_id AND u.role='customer' AND public.center_primary_real_email(u.email) WHERE session_surface IN ('web','mobile');
 IF actor IS NULL THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 IF session_id IS NULL OR session_id !~ '^cs_test_[A-Za-z0-9_]{1,250}$' THEN RETURN jsonb_build_object('error','SESSION_INVALID'); END IF;
 SELECT sb.* INTO b FROM public.sandbox_checkout_batches sb JOIN public.buyer_shipping_quotes q ON q.id=sb.quote_id
 WHERE sb.id=batch_id AND sb.user_id=actor AND q.user_id=actor AND sb.is_test AND NOT q.is_test AND q.breakdown->>'contract'='primary_checkout_v1' FOR UPDATE OF sb;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','BATCH_NOT_FOUND'); END IF;
 -- No stale CREATE here: late attach is required to reconcile a session whose response was lost.
 IF b.stripe_session_id IS DISTINCT FROM session_id THEN
  IF b.status<>'reserved' OR b.stripe_session_id IS NOT NULL THEN RETURN jsonb_build_object('error','SESSION_CONFLICT'); END IF;
  UPDATE public.sandbox_checkout_batches sb SET stripe_session_id=session_id,status='open',updated_at=now() WHERE sb.id=b.id;
 END IF;
 RETURN velnox_marketplace_auth.primary_checkout_batch_status(token_digest,session_surface,batch_id);
EXCEPTION WHEN unique_violation THEN RETURN jsonb_build_object('error','SESSION_CONFLICT');
END $$;

CREATE FUNCTION public.primary_stripe_reconcile(event_id text,event_type text,batch_id uuid,session_id text,amount_satang bigint,currency text,payment_status text,payment_intent_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE b public.sandbox_checkout_batches%ROWTYPE; old public.primary_stripe_event_receipts%ROWTYPE;
 ids uuid[]; pay_ids uuid[]; reservation_ids uuid[]; n bigint; amount bigint; paid boolean; r record;
BEGIN
 IF event_id IS NULL OR event_id !~ '^evt_[A-Za-z0-9_]{1,250}$' OR session_id IS NULL OR session_id !~ '^cs_test_[A-Za-z0-9_]{1,250}$'
 OR currency IS DISTINCT FROM 'THB' OR amount_satang IS NULL OR amount_satang NOT BETWEEN 1 AND 99999999
 OR payment_status IS NULL OR payment_status NOT IN ('paid','unpaid')
 OR event_type IS NULL OR event_type NOT IN ('checkout.session.completed','checkout.session.async_payment_succeeded','checkout.session.async_payment_failed','checkout.session.expired')
 OR (payment_intent_id IS NOT NULL AND payment_intent_id !~ '^pi_[A-Za-z0-9_]{1,250}$')
 OR (payment_status='paid' AND (payment_intent_id IS NULL OR event_type NOT IN ('checkout.session.completed','checkout.session.async_payment_succeeded')))
 OR (payment_status='unpaid' AND event_type='checkout.session.async_payment_succeeded') THEN RAISE EXCEPTION 'EVENT_MISMATCH'; END IF;
 paid:=payment_status='paid';
 SELECT sb.* INTO b FROM public.sandbox_checkout_batches sb JOIN public.buyer_shipping_quotes q ON q.id=sb.quote_id
 WHERE sb.id=batch_id AND sb.user_id=q.user_id AND sb.is_test AND NOT q.is_test AND q.breakdown->>'contract'='primary_checkout_v1'
 FOR UPDATE OF sb;
 IF NOT FOUND OR b.amount_satang<>amount_satang OR b.currency<>currency THEN RAISE EXCEPTION 'EVENT_MISMATCH'; END IF;
 -- An authenticated Stripe event can recover an ambiguous provider response. It cannot change a bound session.
 IF b.status='reserved' AND b.stripe_session_id IS NULL THEN
  UPDATE public.sandbox_checkout_batches sb SET stripe_session_id=session_id,status='open',updated_at=now() WHERE sb.id=b.id;
  b.status:='open'; b.stripe_session_id:=session_id;
 END IF;
 IF b.stripe_session_id IS DISTINCT FROM session_id THEN RAISE EXCEPTION 'EVENT_MISMATCH'; END IF;
 INSERT INTO public.primary_stripe_event_receipts VALUES(event_id,b.id,event_type,session_id,amount_satang,payment_status,payment_intent_id,now())
 ON CONFLICT ON CONSTRAINT primary_stripe_event_receipts_pkey DO NOTHING;
 IF NOT FOUND THEN
   SELECT * INTO old FROM public.primary_stripe_event_receipts e WHERE e.event_id=primary_stripe_reconcile.event_id;
   IF old.batch_id IS DISTINCT FROM b.id OR old.event_type IS DISTINCT FROM event_type OR old.session_id IS DISTINCT FROM session_id
   OR old.amount_satang IS DISTINCT FROM amount_satang OR old.payment_status IS DISTINCT FROM payment_status
   OR old.payment_intent_id IS DISTINCT FROM payment_intent_id THEN RAISE EXCEPTION 'EVENT_MISMATCH'; END IF;
   RETURN jsonb_build_object('result','duplicate');
 END IF;
 IF b.status='paid' THEN
  IF paid AND b.stripe_payment_intent_id IS DISTINCT FROM payment_intent_id THEN RAISE EXCEPTION 'EVENT_MISMATCH'; END IF;
  RETURN jsonb_build_object('result','recorded');
 END IF;
 IF b.status IN ('expired','failed') THEN
  IF paid THEN RAISE EXCEPTION 'RECONCILIATION_REQUIRED'; END IF;
  RETURN jsonb_build_object('result','recorded');
 END IF;
 IF NOT paid AND event_type='checkout.session.completed' THEN
  UPDATE public.sandbox_checkout_batches sb SET status='processing',updated_at=now() WHERE sb.id=b.id;
  RETURN jsonb_build_object('result','recorded');
 END IF;
 PERFORM o.id FROM public.sandbox_checkout_batch_orders bo JOIN public.orders o ON o.id=bo.order_id WHERE bo.batch_id=b.id ORDER BY o.id FOR UPDATE OF o;
 SELECT array_agg(o.id),sum(o.total_amount) INTO ids,amount FROM public.sandbox_checkout_batch_orders bo JOIN public.orders o ON o.id=bo.order_id WHERE bo.batch_id=b.id;
 IF ids IS NULL OR amount IS DISTINCT FROM b.amount_satang OR EXISTS(
  SELECT 1 FROM public.orders o LEFT JOIN public.order_buyer_delivery d ON d.order_id=o.id
  WHERE o.id=ANY(ids) AND (o.user_id<>b.user_id OR o.payment_environment<>'stripe_sandbox' OR o.currency<>'THB' OR o.status<>'pending_payment' OR o.payment_status<>'unpaid'
   OR d.quote_id IS DISTINCT FROM b.quote_id OR d.selected_by_user_id IS DISTINCT FROM b.user_id OR d.shop_id IS DISTINCT FROM o.shop_id))
 THEN RAISE EXCEPTION 'ORDER_MISMATCH'; END IF;
 PERFORM p.id FROM public.payments p WHERE p.order_id=ANY(ids) ORDER BY p.id FOR UPDATE;
 SELECT array_agg(p.id) INTO pay_ids FROM public.payments p JOIN public.orders o ON o.id=p.order_id
 WHERE o.id=ANY(ids) AND p.user_id=b.user_id AND p.payment_method='stripe' AND p.currency='THB' AND p.status='pending'
 AND p.amount=o.total_amount AND p.metadata->>'sandboxCheckoutBatchId'=b.id::text AND p.metadata->>'testOnly'='true';
 IF cardinality(pay_ids) IS DISTINCT FROM cardinality(ids) OR EXISTS(SELECT 1 FROM public.orders o WHERE o.id=ANY(ids) AND
 (SELECT count(*) FROM public.payments p WHERE p.order_id=o.id AND p.id=ANY(pay_ids))<>1) THEN RAISE EXCEPTION 'PAYMENT_MISMATCH'; END IF;
 PERFORM ir.id FROM public.inventory_reservations ir WHERE ir.order_id=ANY(ids) ORDER BY ir.id FOR UPDATE;
 SELECT array_agg(ir.id) INTO reservation_ids FROM public.inventory_reservations ir WHERE ir.order_id=ANY(ids) AND ir.status='reserved';
 IF reservation_ids IS NULL OR EXISTS(
 (SELECT ir.order_id,ir.product_id,ir.variant_id,sum(ir.quantity) FROM public.inventory_reservations ir WHERE ir.id=ANY(reservation_ids) GROUP BY 1,2,3
  EXCEPT SELECT oi.order_id,oi.product_id,oi.variant_id,sum(oi.quantity) FROM public.order_items oi WHERE oi.order_id=ANY(ids) GROUP BY 1,2,3)
 UNION ALL
 (SELECT oi.order_id,oi.product_id,oi.variant_id,sum(oi.quantity) FROM public.order_items oi WHERE oi.order_id=ANY(ids) GROUP BY 1,2,3
  EXCEPT SELECT ir.order_id,ir.product_id,ir.variant_id,sum(ir.quantity) FROM public.inventory_reservations ir WHERE ir.id=ANY(reservation_ids) GROUP BY 1,2,3)
 ) THEN RAISE EXCEPTION 'STOCK_MISMATCH'; END IF;
 FOR r IN SELECT ir.product_id AS id,sum(ir.quantity)::int AS qty FROM public.inventory_reservations ir WHERE ir.id=ANY(reservation_ids) GROUP BY ir.product_id ORDER BY ir.product_id LOOP
  UPDATE public.products p SET reserved_quantity=reserved_quantity-r.qty,total_quantity=total_quantity-CASE WHEN paid THEN r.qty ELSE 0 END,updated_at=now()
  WHERE p.id=r.id AND p.reserved_quantity>=r.qty AND p.total_quantity>=r.qty;
  IF NOT FOUND THEN RAISE EXCEPTION 'STOCK_MISMATCH'; END IF;
 END LOOP;
 IF paid THEN
 FOR r IN SELECT ir.variant_id AS id,ir.product_id,sum(ir.quantity)::int AS qty FROM public.inventory_reservations ir WHERE ir.id=ANY(reservation_ids) AND ir.variant_id IS NOT NULL GROUP BY ir.variant_id,ir.product_id ORDER BY ir.variant_id LOOP
  UPDATE public.product_variants v SET stock=stock-r.qty WHERE v.id=r.id AND v.product_id=r.product_id AND v.stock>=r.qty;
  IF NOT FOUND THEN RAISE EXCEPTION 'STOCK_MISMATCH'; END IF;
 END LOOP; END IF;
 UPDATE public.inventory_reservations ir SET status=CASE WHEN paid THEN 'committed' ELSE 'released' END WHERE ir.id=ANY(reservation_ids) AND ir.status='reserved';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>cardinality(reservation_ids) THEN RAISE EXCEPTION 'STOCK_MISMATCH'; END IF;
 UPDATE public.orders o SET status=CASE WHEN paid THEN 'paid' ELSE 'cancelled' END,payment_status=CASE WHEN paid THEN 'paid' ELSE 'failed' END,
 paid_at=CASE WHEN paid THEN now() ELSE NULL END,cancelled_at=CASE WHEN paid THEN NULL ELSE now() END,
 cancellation_reason=CASE WHEN paid THEN NULL ELSE 'Sandbox Checkout terminated' END,updated_at=now()
 WHERE o.id=ANY(ids) AND o.status='pending_payment' AND o.payment_status='unpaid';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>cardinality(ids) THEN RAISE EXCEPTION 'ORDER_MISMATCH'; END IF;
 UPDATE public.payments p SET status=CASE WHEN paid THEN 'succeeded' ELSE 'failed' END,updated_at=now() WHERE p.id=ANY(pay_ids) AND p.status='pending';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>cardinality(pay_ids) THEN RAISE EXCEPTION 'PAYMENT_MISMATCH'; END IF;
 IF paid THEN
 INSERT INTO public.sandbox_seller_credits(batch_id,order_id,shop_id,credited_satang)
 SELECT b.id,o.id,o.shop_id,GREATEST(0,o.total_amount-o.shipping_fee) FROM public.orders o WHERE o.id=ANY(ids);
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>cardinality(ids) THEN RAISE EXCEPTION 'PAYMENT_MISMATCH'; END IF;
 END IF;
 UPDATE public.sandbox_checkout_batches sb SET status=CASE WHEN paid THEN 'paid' WHEN event_type='checkout.session.expired' THEN 'expired' ELSE 'failed' END,
 stripe_payment_intent_id=CASE WHEN paid THEN payment_intent_id ELSE NULL END,updated_at=now() WHERE sb.id=b.id;
 RETURN jsonb_build_object('result','recorded');
END $$;

REVOKE ALL ON FUNCTION velnox_marketplace_auth.primary_checkout_batch_status(text,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.primary_checkout_attach_session(text,text,uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.primary_stripe_reconcile(text,text,uuid,text,bigint,text,text,text) FROM PUBLIC;
