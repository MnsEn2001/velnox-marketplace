-- Canonical marketplace checkout, with payment-only Stripe Sandbox.
-- No new runtime grants, provider requests, fulfilled shipment, real charges or payout.
-- Deployment must grant only the two buyer operations and readiness to its dedicated role.
CREATE INDEX primary_checkout_issue_window ON public.buyer_shipping_quotes(user_id,created_at DESC)
 WHERE NOT is_test AND breakdown->>'contract'='primary_checkout_v1';
CREATE FUNCTION velnox_marketplace_auth.primary_checkout_buyer_ready(p_token text,p_surface text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH actor AS (
 SELECT 1 FROM velnox_marketplace_auth.principal(p_token,p_surface) p
 JOIN public.users u ON u.id=p.user_id AND u.role='customer' AND public.center_primary_real_email(u.email)
 WHERE p_surface IN ('web','mobile'))
 SELECT CASE WHEN EXISTS(SELECT 1 FROM actor) THEN jsonb_build_object('buyerReady',true,'realRatesAvailable',EXISTS(
 SELECT 1 FROM public.platform_delivery_offers f JOIN public.shops sh ON sh.id=f.shop_id AND sh.status='active'
 JOIN public.sellers s ON s.id=sh.seller_id AND s.verification_status='verified'
 JOIN public.users u ON u.id=s.user_id AND u.status='active' AND u.role IN ('customer','seller') AND public.center_primary_real_email(u.email)
 WHERE f.active AND NOT f.is_test AND f.valid_until>statement_timestamp()+interval '1 second'))
 ELSE jsonb_build_object('buyerReady',false) END
$$;

-- Private shared snapshot. Lock cart/account before catalog; obtain product locks in UUID
-- order, then shop/seller/variant/offer rows in UUID order. Any conflicting concurrent
-- administrative write is serialized or aborts the entire transaction (never partial).
CREATE FUNCTION velnox_marketplace_auth.primary_checkout_snapshot(
 p_token text,p_surface text,p_actor uuid,p_address uuid,p_cart uuid[],
 p_product uuid,p_variant uuid,p_quantity int,p_selections jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE preview jsonb; lines jsonb; address_data jsonb; offers jsonb; expiry timestamptz;
 product_ids uuid[]; variant_ids uuid[]; shop_ids uuid[]; line_ids uuid[]; locked_cart_id uuid;
BEGIN
 IF NOT velnox_marketplace_auth.buyer_lock(p_token,p_actor,p_surface,'marketplace') OR
 NOT EXISTS(SELECT 1 FROM public.users WHERE id=p_actor AND role='customer' AND public.center_primary_real_email(email)) THEN
  RETURN jsonb_build_object('error','UNAUTHORIZED');
 END IF;
 -- Reject oversized direct RPC requests before obtaining cart/catalog locks.
 IF p_selections IS NULL OR jsonb_typeof(p_selections)<>'array' THEN RETURN jsonb_build_object('error','INVALID_SELECTION'); END IF;
 IF jsonb_array_length(p_selections)>100 THEN RETURN jsonb_build_object('error','INVALID_SELECTION'); END IF;
 IF p_cart IS NOT NULL AND (cardinality(p_cart)<1 OR cardinality(p_cart)>100 OR array_position(p_cart,NULL) IS NOT NULL)
 THEN RETURN jsonb_build_object('error','INVALID_CART'); END IF;
 IF p_product IS NULL AND p_cart IS NULL AND (SELECT count(*) FROM public.cart_items i JOIN public.carts c ON c.id=i.cart_id WHERE c.user_id=p_actor)>100
 THEN RETURN jsonb_build_object('error','INVALID_CART'); END IF;
 -- Lock existing, buyer-owned address and exact requested cart rows, or buy-now item.
 SELECT jsonb_build_object('recipient_name',a.recipient_name,'phone',a.phone,'line1',a.line1,
 'line2',a.line2,'subdistrict',a.subdistrict,'district',a.district,'city',a.city,'state',a.state,
 'postal_code',a.postal_code,'country',a.country,'latitude',a.latitude,'longitude',a.longitude)
 INTO address_data FROM public.addresses a WHERE a.id=p_address AND a.user_id=p_actor FOR SHARE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','ADDRESS_NOT_FOUND'); END IF;
 IF p_product IS NULL THEN
  SELECT c.id INTO locked_cart_id FROM public.carts c WHERE c.user_id=p_actor FOR UPDATE;
  PERFORM 1 FROM public.cart_items i WHERE i.cart_id=locked_cart_id AND (p_cart IS NULL OR i.id=ANY(p_cart)) ORDER BY i.id FOR UPDATE;
  SELECT array_agg(DISTINCT i.product_id ORDER BY i.product_id),array_agg(DISTINCT i.variant_id ORDER BY i.variant_id),
   array_agg(i.id ORDER BY i.id) INTO product_ids,variant_ids,line_ids FROM public.cart_items i
   WHERE i.cart_id=locked_cart_id AND (p_cart IS NULL OR i.id=ANY(p_cart));
 ELSE product_ids:=ARRAY[p_product]; variant_ids:=ARRAY[p_variant]; END IF;
 PERFORM 1 FROM public.products p WHERE p.id=ANY(product_ids) ORDER BY p.id FOR UPDATE;
 SELECT array_agg(DISTINCT p.shop_id ORDER BY p.shop_id) INTO shop_ids FROM public.products p WHERE p.id=ANY(product_ids);
 -- Shop UPDATE lock also blocks configured-carrier creation (0042 locks shop SHARE).
 PERFORM 1 FROM public.shops sh WHERE sh.id=ANY(shop_ids) ORDER BY sh.id FOR UPDATE;
 PERFORM 1 FROM public.sellers s WHERE s.id IN(SELECT sh.seller_id FROM public.shops sh WHERE sh.id=ANY(shop_ids)) ORDER BY s.id FOR SHARE;
 PERFORM 1 FROM public.users u WHERE u.id IN(SELECT s.user_id FROM public.sellers s JOIN public.shops sh ON sh.seller_id=s.id WHERE sh.id=ANY(shop_ids)) ORDER BY u.id FOR SHARE;
 IF EXISTS(SELECT 1 FROM public.shops sh JOIN public.sellers s ON s.id=sh.seller_id JOIN public.users u ON u.id=s.user_id
  WHERE sh.id=ANY(shop_ids) AND NOT public.center_primary_real_email(u.email))
 THEN RETURN jsonb_build_object('error','CART_CHANGED'); END IF;
 PERFORM 1 FROM public.product_variants v WHERE v.id=ANY(variant_ids) ORDER BY v.id FOR UPDATE;
 PERFORM 1 FROM public.platform_delivery_offers f WHERE f.shop_id=ANY(shop_ids) AND NOT f.is_test ORDER BY f.id FOR SHARE;
 -- Reuse the server's current pricing, carrier selection and round-down algorithm.
 preview:=velnox_marketplace_auth.primary_delivery_preview(p_token,p_surface,p_address,p_cart,p_product,p_variant,p_quantity,p_selections);
 IF preview?'error' THEN RETURN preview; END IF;
 IF preview->>'total' IS NULL THEN RETURN jsonb_build_object('error','SELECTION_REQUIRED'); END IF;
 IF (preview->>'total')::numeric*100 NOT BETWEEN 1 AND 99999999 THEN RETURN jsonb_build_object('error','INVALID_TOTAL'); END IF;
 WITH chosen AS (
  SELECT p_product id,p_product product_id,p_variant variant_id,p_quantity quantity WHERE p_product IS NOT NULL
  UNION ALL SELECT i.id,i.product_id,i.variant_id,i.quantity FROM public.cart_items i WHERE p_product IS NULL AND i.id=ANY(line_ids)
 )
 SELECT jsonb_agg(jsonb_build_object('id',i.id,'product_id',p.id,'variant_id',i.variant_id,'shop_id',p.shop_id,
 'name',p.name,'description',p.description,'images',p.images,'variant_name',v.name,'variant_sku',v.sku,'image_url',p.primary_image_url,'price',coalesce(v.price,p.price),
 'quantity',i.quantity,'available',p.total_quantity-p.reserved_quantity,
 'variant_available',v.stock-coalesce((SELECT sum(r.quantity) FROM public.inventory_reservations r WHERE r.variant_id=v.id AND r.status='reserved'),0))
 ORDER BY i.id) INTO lines FROM chosen i JOIN public.products p ON p.id=i.product_id
 LEFT JOIN public.product_variants v ON v.id=i.variant_id AND v.product_id=p.id;
 SELECT jsonb_agg(to_jsonb(f) ORDER BY f.shop_id),min(f.valid_until) INTO offers,expiry
 FROM public.platform_delivery_offers f JOIN jsonb_array_elements(p_selections) x(v) ON f.id=(v->>'offerId')::uuid AND f.shop_id=(v->>'shopId')::uuid
 WHERE f.active AND NOT f.is_test;
 IF expiry IS NULL OR expiry<=clock_timestamp() OR jsonb_array_length(offers)<>jsonb_array_length(preview->'shops')
 THEN RETURN jsonb_build_object('error','OFFER_UNAVAILABLE'); END IF;
 -- Persist only selected offer amounts in the fingerprint; unrelated carrier changes
 -- need not invalidate a quote. Address PII remains in existing owner-bound quote storage.
 RETURN jsonb_build_object('preview',preview,'expiry',expiry,'snapshot',jsonb_build_object(
 'address',address_data,'lines',lines,'offers',offers,'summary',preview-'shops',
 'shops',(SELECT jsonb_agg(v-'options' ORDER BY v->>'shopId') FROM jsonb_array_elements(preview->'shops') x(v))));
END $$;

CREATE FUNCTION velnox_marketplace_auth.primary_checkout_issue(
 p_token text,p_surface text,p_address uuid,p_cart uuid[],p_product uuid,p_variant uuid,p_quantity int,p_selections jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; fresh jsonb; qid uuid; expiry timestamptz; quote jsonb; snapshot jsonb;
BEGIN
 SELECT p.user_id INTO actor FROM velnox_marketplace_auth.principal(p_token,p_surface) p
 JOIN public.users u ON u.id=p.user_id AND u.role='customer' AND public.center_primary_real_email(u.email) WHERE p_surface IN ('web','mobile');
 IF actor IS NULL OR NOT velnox_marketplace_auth.buyer_lock(p_token,actor,p_surface,'marketplace') THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 IF (SELECT count(*) FROM public.buyer_shipping_quotes q WHERE q.user_id=actor AND NOT q.is_test
  AND q.created_at>clock_timestamp()-interval '5 minutes' AND q.breakdown->>'contract'='primary_checkout_v1')>=20 THEN
  RETURN jsonb_build_object('error','QUOTE_RATE_LIMITED'); END IF;
 fresh:=velnox_marketplace_auth.primary_checkout_snapshot(p_token,p_surface,actor,p_address,p_cart,p_product,p_variant,p_quantity,p_selections);
 IF fresh?'error' THEN RETURN fresh; END IF;
 snapshot:=fresh->'snapshot';
 expiry:=least(clock_timestamp()+interval '5 minutes',(fresh->>'expiry')::timestamptz);
 IF expiry<=clock_timestamp() THEN RETURN jsonb_build_object('error','OFFER_UNAVAILABLE'); END IF;
 qid:=gen_random_uuid();
 quote:=(fresh->'preview')||jsonb_build_object('quoteId',qid,'expiresAt',expiry,
 'expiresInSeconds',greatest(0,floor(extract(epoch FROM expiry-clock_timestamp()))),'previewOnly',false,'checkoutReady',true);
 INSERT INTO public.buyer_shipping_quotes(id,user_id,address_id,fingerprint,breakdown,expires_at,is_test)
 VALUES(qid,actor,p_address,encode(sha256(convert_to(snapshot::text,'UTF8')),'hex'),
 jsonb_build_object('contract','primary_checkout_v1','checkoutRequest',jsonb_build_object('cart',p_cart,'product',p_product,
 'variant',p_variant,'quantity',p_quantity,'selections',p_selections),'snapshot',snapshot),expiry,false);
 RETURN quote;
END $$;

CREATE FUNCTION velnox_marketplace_auth.primary_checkout_redeem(p_token text,p_surface text,p_quote_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; q public.buyer_shipping_quotes%ROWTYPE; b public.sandbox_checkout_batches%ROWTYPE;
 fresh jsonb; req jsonb; snapshot jsonb; preview jsonb; picked jsonb; shop jsonb; line jsonb; oid uuid;
 qty int; changed int; cart_ids uuid[]; wanted bigint;
BEGIN
 SELECT p.user_id INTO actor FROM velnox_marketplace_auth.principal(p_token,p_surface) p
 JOIN public.users u ON u.id=p.user_id AND u.role='customer' AND public.center_primary_real_email(u.email) WHERE p_surface IN ('web','mobile');
 IF actor IS NULL OR NOT velnox_marketplace_auth.buyer_lock(p_token,actor,p_surface,'marketplace') OR
 NOT EXISTS(SELECT 1 FROM public.users WHERE id=actor AND role='customer' AND public.center_primary_real_email(email)) THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 SELECT * INTO q FROM public.buyer_shipping_quotes WHERE id=p_quote_id AND user_id=actor AND NOT is_test AND breakdown->>'contract'='primary_checkout_v1' FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','QUOTE_INVALID'); END IF;
 SELECT * INTO b FROM public.sandbox_checkout_batches WHERE quote_id=q.id AND user_id=actor;
 IF NOT FOUND THEN
  IF q.consumed_at IS NOT NULL OR q.expires_at<=clock_timestamp() OR q.address_id IS NULL THEN RETURN jsonb_build_object('error','QUOTE_INVALID'); END IF;
  req:=q.breakdown->'checkoutRequest';
  IF jsonb_typeof(req->'cart')='array' THEN SELECT array_agg(v::uuid) INTO cart_ids FROM jsonb_array_elements_text(req->'cart') x(v); END IF;
  fresh:=velnox_marketplace_auth.primary_checkout_snapshot(p_token,p_surface,actor,q.address_id,cart_ids,
   (req->>'product')::uuid,(req->>'variant')::uuid,(req->>'quantity')::int,req->'selections');
  IF fresh?'error' THEN RETURN fresh; END IF;
  snapshot:=fresh->'snapshot'; preview:=fresh->'preview';
  IF q.fingerprint<>encode(sha256(convert_to(snapshot::text,'UTF8')),'hex') OR q.breakdown->'snapshot' IS DISTINCT FROM snapshot THEN
   RETURN jsonb_build_object('error','QUOTE_CHANGED'); END IF;
  IF q.expires_at<=clock_timestamp() OR (fresh->>'expiry')::timestamptz<=clock_timestamp() THEN RETURN jsonb_build_object('error','QUOTE_INVALID'); END IF;
  wanted:=((preview->>'total')::numeric*100)::bigint;
  INSERT INTO public.sandbox_checkout_batches(quote_id,user_id,amount_satang,expires_at)
   VALUES(q.id,actor,wanted,date_trunc('second',clock_timestamp())+interval '45 minutes') RETURNING * INTO b;
  FOR shop IN SELECT v FROM jsonb_array_elements(preview->'shops') x(v) ORDER BY v->>'shopId' LOOP
   SELECT v INTO STRICT picked FROM jsonb_array_elements(snapshot->'offers') x(v) WHERE v->>'shop_id'=shop->>'shopId';
   INSERT INTO public.orders(order_number,user_id,shop_id,total_amount,shipping_fee,discount_amount,shipping_address,payment_method,currency,payment_environment)
   VALUES('VL-'||gen_random_uuid()::text,actor,(shop->>'shopId')::uuid,((shop->>'total')::numeric*100)::bigint,
    ((shop->>'shippingFee')::numeric*100)::bigint,((shop->>'discount')::numeric*100)::bigint,
    snapshot->'address','stripe','THB','stripe_sandbox') RETURNING id INTO oid;
   INSERT INTO public.sandbox_checkout_batch_orders(batch_id,order_id) VALUES(b.id,oid);
   INSERT INTO public.payments(order_id,user_id,payment_method,amount,currency,idempotency_key,metadata)
   VALUES(oid,actor,'stripe',((shop->>'total')::numeric*100)::bigint,'THB','sandbox-checkout-order-'||oid::text,
    jsonb_build_object('sandboxCheckoutBatchId',b.id,'testOnly',true));
   INSERT INTO public.order_buyer_delivery(order_id,quote_id,shop_id,offer_id,carrier_code,service_code,carrier_name,service_name,fee_satang,min_days,max_days,selected_by_user_id)
   VALUES(oid,q.id,(shop->>'shopId')::uuid,(picked->>'id')::uuid,picked->>'carrier_code',picked->>'service_code',
    picked->>'carrier_name',picked->>'service_name',(picked->>'fee_satang')::bigint,(picked->>'min_days')::int,(picked->>'max_days')::int,actor);
   FOR line IN SELECT v FROM jsonb_array_elements(snapshot->'lines') x(v) WHERE v->>'shop_id'=shop->>'shopId' ORDER BY v->>'product_id',v->>'variant_id',v->>'id' LOOP
    qty:=(line->>'quantity')::int;
    INSERT INTO public.order_items(order_id,product_id,variant_id,product_name,variant_name,unit_price,quantity,subtotal,image_url)
     VALUES(oid,(line->>'product_id')::uuid,(line->>'variant_id')::uuid,line->>'name',line->>'variant_name',(line->>'price')::bigint,qty,(line->>'price')::bigint*qty,line->>'image_url');
    UPDATE public.products SET reserved_quantity=reserved_quantity+qty,updated_at=clock_timestamp()
     WHERE id=(line->>'product_id')::uuid AND total_quantity-reserved_quantity>=qty;
    IF NOT FOUND THEN RAISE EXCEPTION 'Stock changed during checkout' USING ERRCODE='40001'; END IF;
    INSERT INTO public.inventory_reservations(product_id,variant_id,order_id,quantity,expires_at)
     VALUES((line->>'product_id')::uuid,(line->>'variant_id')::uuid,oid,qty,b.expires_at);
   END LOOP;
  END LOOP;
  IF req->>'product' IS NULL THEN
   SELECT array_agg((v->>'id')::uuid) INTO cart_ids FROM jsonb_array_elements(snapshot->'lines') x(v);
   DELETE FROM public.cart_items i USING public.carts c WHERE i.cart_id=c.id AND c.user_id=actor AND i.id=ANY(cart_ids);
   GET DIAGNOSTICS changed=ROW_COUNT;
   IF changed<>cardinality(cart_ids) THEN RAISE EXCEPTION 'Cart changed during checkout' USING ERRCODE='40001'; END IF;
  END IF;
  UPDATE public.buyer_shipping_quotes SET consumed_at=clock_timestamp() WHERE id=q.id AND consumed_at IS NULL AND expires_at>clock_timestamp();
  IF NOT FOUND THEN RAISE EXCEPTION 'Quote expired during checkout' USING ERRCODE='40001'; END IF;
 END IF;
 RETURN jsonb_build_object('id',b.id,'amountSatang',b.amount_satang,'currency',b.currency,'expiresAt',b.expires_at,'testOnly',true,'status',b.status);
END $$;

REVOKE ALL ON FUNCTION velnox_marketplace_auth.primary_checkout_buyer_ready(text,text),
 velnox_marketplace_auth.primary_checkout_snapshot(text,text,uuid,uuid,uuid[],uuid,uuid,int,jsonb),
 velnox_marketplace_auth.primary_checkout_issue(text,text,uuid,uuid[],uuid,uuid,int,jsonb),
 velnox_marketplace_auth.primary_checkout_redeem(text,text,uuid) FROM PUBLIC;
