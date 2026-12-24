-- Separate, non-fulfillable test-payment records. No linkage to orders, inventory,
-- real tariffs, seller balances, payments, addresses or shipment tables.
-- No grants or runtime routes: provider verification is required before activation.
CREATE TABLE velnox_marketplace_auth.test_purchase_batches (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 buyer_id uuid NOT NULL REFERENCES public.users(id),
 request_id uuid NOT NULL,
 request_fingerprint text NOT NULL CHECK(request_fingerprint~'^[a-f0-9]{64}$'),
 amount_satang bigint NOT NULL CHECK(amount_satang BETWEEN 100 AND 99999900 AND amount_satang%100=0),
 currency text NOT NULL DEFAULT 'THB' CHECK(currency='THB'),
 shipping_environment text NOT NULL DEFAULT 'simulation' CHECK(shipping_environment='simulation'),
 payment_environment text NOT NULL DEFAULT 'stripe_sandbox' CHECK(payment_environment='stripe_sandbox'),
 fulfillable boolean NOT NULL DEFAULT false CHECK(NOT fulfillable),
 snapshot jsonb NOT NULL CHECK(jsonb_typeof(snapshot)='object' AND snapshot->>'testOnly' IS NOT DISTINCT FROM 'true' AND snapshot->>'shippingEnvironment' IS NOT DISTINCT FROM 'simulation'),
 state text NOT NULL DEFAULT 'reserved' CHECK(state IN ('reserved','open','processing','paid','expired','failed')),
 session_id text UNIQUE CHECK(session_id~'^cs_test_[A-Za-z0-9_]{1,250}$'),
 payment_intent_id text UNIQUE CHECK(payment_intent_id~'^pi_[A-Za-z0-9_]{1,250}$'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 expires_at timestamptz NOT NULL DEFAULT clock_timestamp()+interval '45 minutes',
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(buyer_id,request_id),
 UNIQUE(id,session_id),
 CHECK((state='reserved')=(session_id IS NULL)),
 CHECK((state='paid')=(payment_intent_id IS NOT NULL))
);
CREATE INDEX test_purchase_buyer_time ON velnox_marketplace_auth.test_purchase_batches(buyer_id,created_at DESC);
CREATE TABLE velnox_marketplace_auth.test_purchase_events (
 event_id text PRIMARY KEY CHECK(event_id~'^evt_[A-Za-z0-9_]{1,250}$'),
 batch_id uuid NOT NULL,
 session_id text NOT NULL,
 event_type text NOT NULL CHECK(event_type IN ('checkout.session.completed','checkout.session.async_payment_succeeded','checkout.session.async_payment_failed','checkout.session.expired')),
 amount_satang bigint NOT NULL CHECK(amount_satang BETWEEN 100 AND 99999900),
 payment_status text NOT NULL CHECK(payment_status IN ('paid','unpaid')),
 payment_intent_id text,
 received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(batch_id,session_id) REFERENCES velnox_marketplace_auth.test_purchase_batches(id,session_id)
);
REVOKE ALL ON velnox_marketplace_auth.test_purchase_batches,velnox_marketplace_auth.test_purchase_events FROM PUBLIC;
CREATE FUNCTION velnox_marketplace_auth.test_purchase_actor(p_digest text,p_surface text) RETURNS uuid
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT p.user_id FROM velnox_marketplace_auth.principal(p_digest,p_surface) p
 JOIN public.users u ON u.id=p.user_id AND u.role='customer' AND public.center_primary_real_email(u.email)
 WHERE p_surface IN ('web','mobile')
$$;
CREATE FUNCTION velnox_marketplace_auth.test_purchase_result(b velnox_marketplace_auth.test_purchase_batches) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('id',b.id,'amountSatang',b.amount_satang,'currency',b.currency,'status',b.state,
 'expiresAt',b.expires_at,'sessionId',b.session_id,'testOnly',true,'shippingEnvironment','simulation',
 'paymentEnvironment','stripe_sandbox','fulfillable',false)
$$;
CREATE FUNCTION velnox_marketplace_auth.test_purchase_issue(
 p_digest text,p_surface text,p_owner uuid,p_address uuid,p_cart uuid[],p_product uuid,p_variant uuid,p_quantity int,
 p_selections jsonb,p_request uuid,p_amount bigint
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; b velnox_marketplace_auth.test_purchase_batches%ROWTYPE; preview jsonb; fingerprint text; locked_cart uuid; lines jsonb; shops jsonb;
BEGIN
 actor:=velnox_marketplace_auth.test_purchase_actor(p_digest,p_surface);
 IF actor IS NULL OR actor IS DISTINCT FROM p_owner OR NOT velnox_marketplace_auth.buyer_lock(p_digest,actor,p_surface,'marketplace') THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 IF p_request IS NULL OR p_amount IS NULL OR p_amount NOT BETWEEN 100 AND 99999900 OR p_amount%100<>0 OR p_selections IS NULL OR jsonb_typeof(p_selections)<>'array'
 OR (p_cart IS NULL)=(p_product IS NULL) THEN RETURN jsonb_build_object('error','INVALID_INPUT'); END IF;
 IF jsonb_array_length(p_selections)>100 OR (p_cart IS NOT NULL AND (cardinality(p_cart)<1 OR cardinality(p_cart)>100)) THEN RETURN jsonb_build_object('error','INVALID_INPUT'); END IF;
 fingerprint:=encode(sha256(convert_to(jsonb_build_object('address',p_address,'cart',p_cart,'product',p_product,'variant',p_variant,'quantity',p_quantity,'selections',p_selections,'amount',p_amount)::text,'UTF8')),'hex');
 SELECT * INTO b FROM velnox_marketplace_auth.test_purchase_batches WHERE buyer_id=actor AND request_id=p_request;
 IF FOUND THEN
  IF b.request_fingerprint<>fingerprint THEN RETURN jsonb_build_object('error','REQUEST_CONFLICT'); END IF;
  RETURN velnox_marketplace_auth.test_purchase_result(b);
 END IF;
 -- Explicit repetition uses the previous batch UUID as its successor request UUID.
 -- It is deterministic across devices and retries; the existing unique buyer/request
 -- constraint allows only one successor. Never rotate an unresolved batch.
 SELECT * INTO b FROM velnox_marketplace_auth.test_purchase_batches WHERE id=p_request AND buyer_id=actor FOR SHARE;
 IF FOUND AND (b.state NOT IN ('paid','expired','failed') OR b.request_fingerprint<>fingerprint) THEN
  RETURN jsonb_build_object('error','REQUEST_CONFLICT');
 END IF;
 IF (SELECT count(*) FROM velnox_marketplace_auth.test_purchase_batches WHERE buyer_id=actor AND created_at>clock_timestamp()-interval '1 hour')>=10 THEN RETURN jsonb_build_object('error','RATE_LIMITED'); END IF;
 -- Real cart is read/locked, never cleared or modified. No address details are persisted.
 IF p_cart IS NOT NULL THEN
  SELECT id INTO locked_cart FROM public.carts WHERE user_id=actor FOR SHARE;
  PERFORM 1 FROM public.cart_items WHERE cart_id=locked_cart AND id=ANY(p_cart) ORDER BY id FOR SHARE;
 END IF;
 PERFORM 1 FROM public.product_variants v WHERE v.id=p_variant OR v.id IN
 (SELECT i.variant_id FROM public.cart_items i WHERE i.cart_id=locked_cart AND i.id=ANY(p_cart)) ORDER BY v.id FOR SHARE;
 preview:=velnox_marketplace_auth.primary_test_delivery_preview(p_digest,p_surface,p_address,p_cart,p_product,p_variant,p_quantity,p_selections);
 IF preview?'error' THEN RETURN preview; END IF;
 IF preview->>'total' IS NULL THEN RETURN jsonb_build_object('error','SELECTION_REQUIRED'); END IF;
 IF preview->>'testOnly'<>'true' OR preview->>'shippingEnvironment'<>'simulation' OR (preview->>'total')::numeric*100<>p_amount THEN RETURN jsonb_build_object('error','QUOTE_CHANGED'); END IF;
 WITH chosen AS (
  SELECT p_product product_id,p_variant variant_id,p_quantity quantity WHERE p_product IS NOT NULL
  UNION ALL SELECT i.product_id,i.variant_id,i.quantity FROM public.cart_items i WHERE i.cart_id=locked_cart AND i.id=ANY(p_cart)
 )
 SELECT jsonb_agg(jsonb_build_object('productId',p.id,'variantId',c.variant_id,'shopId',p.shop_id,
  'quantity',c.quantity,'unitSatang',coalesce(v.price,p.price)) ORDER BY p.id,c.variant_id,c.quantity) INTO lines
 FROM chosen c JOIN public.products p ON p.id=c.product_id LEFT JOIN public.product_variants v ON v.id=c.variant_id AND v.product_id=p.id;
 SELECT jsonb_agg((s-'options')||jsonb_build_object('selectedOption',(SELECT o FROM jsonb_array_elements(s->'options') x(o) WHERE o->>'offerId'=s->>'selectedOfferId')) ORDER BY s->>'shopId') INTO shops FROM jsonb_array_elements(preview->'shops') y(s);
 INSERT INTO velnox_marketplace_auth.test_purchase_batches(buyer_id,request_id,request_fingerprint,amount_satang,snapshot)
 VALUES(actor,p_request,fingerprint,p_amount,(preview-'shops')||jsonb_build_object('shops',shops,'lines',lines)) RETURNING * INTO b;
 RETURN velnox_marketplace_auth.test_purchase_result(b);
END $$;
CREATE FUNCTION velnox_marketplace_auth.test_purchase_status(p_digest text,p_surface text,p_owner uuid,p_batch uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; b velnox_marketplace_auth.test_purchase_batches%ROWTYPE;
BEGIN
 actor:=velnox_marketplace_auth.test_purchase_actor(p_digest,p_surface);
 IF actor IS NULL OR actor IS DISTINCT FROM p_owner THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 SELECT * INTO b FROM velnox_marketplace_auth.test_purchase_batches WHERE id=p_batch AND buyer_id=actor;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','BATCH_NOT_FOUND'); END IF;
 RETURN velnox_marketplace_auth.test_purchase_result(b);
END $$;
-- Only a provider-validated cs_test session may be passed by the dedicated Worker role.
CREATE FUNCTION velnox_marketplace_auth.test_purchase_attach(p_digest text,p_surface text,p_owner uuid,p_batch uuid,p_session text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; b velnox_marketplace_auth.test_purchase_batches%ROWTYPE;
BEGIN
 actor:=velnox_marketplace_auth.test_purchase_actor(p_digest,p_surface);
 IF actor IS NULL OR actor IS DISTINCT FROM p_owner OR NOT velnox_marketplace_auth.buyer_lock(p_digest,actor,p_surface,'marketplace') THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 IF p_session IS NULL OR p_session!~'^cs_test_[A-Za-z0-9_]{1,250}$' THEN RETURN jsonb_build_object('error','SESSION_INVALID'); END IF;
 SELECT * INTO b FROM velnox_marketplace_auth.test_purchase_batches WHERE id=p_batch AND buyer_id=actor FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','BATCH_NOT_FOUND'); END IF;
 IF b.session_id=p_session THEN RETURN velnox_marketplace_auth.test_purchase_result(b); END IF;
 IF b.state<>'reserved' OR b.expires_at<=clock_timestamp() THEN RETURN jsonb_build_object('error','SESSION_CONFLICT'); END IF;
 UPDATE velnox_marketplace_auth.test_purchase_batches SET session_id=p_session,state='open',updated_at=clock_timestamp() WHERE id=b.id RETURNING * INTO b;
 RETURN velnox_marketplace_auth.test_purchase_result(b);
END $$;
-- Only separately scoped reconciler invokes this after Stripe signature, Sandbox
-- account, exact contract, metadata, currency and session object verification.
CREATE FUNCTION velnox_marketplace_auth.test_purchase_reconcile(
 p_event text,p_type text,p_batch uuid,p_session text,p_amount bigint,p_currency text,p_status text,p_intent text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE b velnox_marketplace_auth.test_purchase_batches%ROWTYPE; old velnox_marketplace_auth.test_purchase_events%ROWTYPE; next_state text;
BEGIN
 IF p_event IS NULL OR p_event!~'^evt_[A-Za-z0-9_]{1,250}$' OR p_type IS NULL OR p_type NOT IN ('checkout.session.completed','checkout.session.async_payment_succeeded','checkout.session.async_payment_failed','checkout.session.expired')
 OR p_session IS NULL OR p_session!~'^cs_test_[A-Za-z0-9_]{1,250}$' OR p_amount IS NULL OR p_currency IS DISTINCT FROM 'THB'
 OR p_status IS NULL OR p_status NOT IN ('paid','unpaid') OR (p_intent IS NOT NULL AND p_intent!~'^pi_[A-Za-z0-9_]{1,250}$')
 OR (p_status='paid' AND (p_intent IS NULL OR p_type NOT IN ('checkout.session.completed','checkout.session.async_payment_succeeded')))
 OR (p_status='unpaid' AND p_type='checkout.session.async_payment_succeeded') THEN RETURN jsonb_build_object('error','EVENT_MISMATCH'); END IF;
 SELECT * INTO b FROM velnox_marketplace_auth.test_purchase_batches WHERE id=p_batch FOR UPDATE;
 IF NOT FOUND OR b.session_id IS DISTINCT FROM p_session OR b.amount_satang<>p_amount THEN RETURN jsonb_build_object('error','EVENT_MISMATCH'); END IF;
 SELECT * INTO old FROM velnox_marketplace_auth.test_purchase_events WHERE event_id=p_event;
 IF FOUND THEN
  IF (old.batch_id,old.session_id,old.event_type,old.amount_satang,old.payment_status,old.payment_intent_id) IS DISTINCT FROM (p_batch,p_session,p_type,p_amount,p_status,p_intent) THEN RETURN jsonb_build_object('error','EVENT_MISMATCH'); END IF;
  RETURN jsonb_build_object('result','duplicate');
 END IF;
 IF b.state='paid' AND p_status='paid' AND b.payment_intent_id IS DISTINCT FROM p_intent THEN RETURN jsonb_build_object('error','EVENT_MISMATCH'); END IF;
 IF b.state IN ('expired','failed') AND p_status='paid' THEN RETURN jsonb_build_object('error','RECONCILIATION_REQUIRED'); END IF;
 next_state:=CASE WHEN b.state IN ('paid','failed','expired') THEN b.state WHEN p_status='paid' THEN 'paid'
  WHEN p_type='checkout.session.completed' THEN 'processing' WHEN p_type='checkout.session.expired' THEN 'expired' ELSE 'failed' END;
 INSERT INTO velnox_marketplace_auth.test_purchase_events(event_id,batch_id,session_id,event_type,amount_satang,payment_status,payment_intent_id)
 VALUES(p_event,p_batch,p_session,p_type,p_amount,p_status,p_intent);
 UPDATE velnox_marketplace_auth.test_purchase_batches SET state=next_state,payment_intent_id=CASE WHEN next_state='paid' THEN coalesce(b.payment_intent_id,p_intent) ELSE NULL END,updated_at=clock_timestamp() WHERE id=b.id;
 RETURN jsonb_build_object('result','recorded');
END $$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.test_purchase_actor(text,text),velnox_marketplace_auth.test_purchase_result(velnox_marketplace_auth.test_purchase_batches),velnox_marketplace_auth.test_purchase_issue(text,text,uuid,uuid,uuid[],uuid,uuid,int,jsonb,uuid,bigint),velnox_marketplace_auth.test_purchase_status(text,text,uuid,uuid),velnox_marketplace_auth.test_purchase_attach(text,text,uuid,uuid,text),velnox_marketplace_auth.test_purchase_reconcile(text,text,uuid,text,bigint,text,text,text) FROM PUBLIC;
