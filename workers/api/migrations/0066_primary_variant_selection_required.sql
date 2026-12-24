-- A variant-backed product requires a real variant ID in cart and all delivery
-- surfaces, including test delivery and the checkout hold's revalidation.
-- Existing stale variantless cart lines remain removable, never payable.
CREATE OR REPLACE FUNCTION velnox_marketplace_auth.buyer_cart(token_hash text,actor_id uuid,surface text,route_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT CASE WHEN velnox_marketplace_auth.buyer_active($1,$2,$3,$4) THEN jsonb_build_object('items',coalesce((
 SELECT jsonb_agg(jsonb_build_object('id',q.id,'productId',q.product_id,'variantId',q.variant_id,'quantity',q.quantity,
  'variantName',CASE WHEN q.eligible THEN q.variant_name ELSE NULL END,'variantSku',CASE WHEN q.eligible THEN q.variant_sku ELSE NULL END,
  'productName',CASE WHEN q.eligible THEN q.product_name ELSE 'สินค้าไม่พร้อมขาย' END,'unit','piece',
  'priceSnapshot',CASE WHEN q.eligible THEN q.price_satang::numeric/100 ELSE 0 END,
  'availableStock',CASE WHEN q.eligible THEN q.stock ELSE 0 END,'shopId',CASE WHEN q.eligible THEN q.shop_id ELSE NULL END,
  'shopName',CASE WHEN q.eligible THEN q.shop_name ELSE NULL END,'productImageUrl',CASE WHEN q.eligible THEN q.primary_image_url ELSE NULL END,'eligible',q.eligible)
  ORDER BY q.created_at,q.id)
 FROM (
  SELECT ci.id,ci.product_id,ci.variant_id,ci.quantity,ci.created_at,p.name product_name,p.shop_id,s.name shop_name,p.primary_image_url,
   v.name variant_name,v.sku variant_sku,coalesce(v.price,p.price) price_satang,
   greatest(0,least(p.total_quantity-p.reserved_quantity,CASE WHEN ci.variant_id IS NULL THEN p.total_quantity-p.reserved_quantity
    ELSE coalesce(v.stock-(SELECT coalesce(sum(r.quantity),0) FROM public.inventory_reservations r WHERE r.variant_id=v.id AND r.status='reserved'),0) END)) stock,
   (p.status='published' AND p.currency='THB' AND s.status='active' AND seller.verification_status='verified' AND owner.status='active'
    AND coalesce(v.price,p.price) BETWEEN 0 AND 999999999999999 AND (v.id IS NOT NULL OR (ci.variant_id IS NULL AND NOT EXISTS(SELECT 1 FROM public.product_variants pv WHERE pv.product_id=p.id)))) eligible
  FROM public.carts c JOIN public.cart_items ci ON ci.cart_id=c.id JOIN public.products p ON p.id=ci.product_id
  JOIN public.shops s ON s.id=p.shop_id JOIN public.sellers seller ON seller.id=s.seller_id JOIN public.users owner ON owner.id=seller.user_id
  LEFT JOIN public.product_variants v ON v.id=ci.variant_id AND v.product_id=p.id
  WHERE c.user_id=$2 ORDER BY ci.created_at,ci.id LIMIT 100
 ) q
 ),'[]'::jsonb),'testOnly',false) ELSE NULL END
$$;
CREATE OR REPLACE FUNCTION velnox_marketplace_auth.buyer_cart_increase_ok(cart_id uuid,product_id uuid,variant_id uuid,item_id uuid,wanted int)
RETURNS text LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE p record; v record; aggregate_qty bigint; variant_qty bigint; reserved_variant bigint;
BEGIN
 IF wanted NOT BETWEEN 1 AND 99 THEN RETURN 'VALIDATION_ERROR'; END IF;
 SELECT pr.total_quantity-pr.reserved_quantity AS available,pr.price INTO p
 FROM public.products pr JOIN public.shops s ON s.id=pr.shop_id JOIN public.sellers seller ON seller.id=s.seller_id JOIN public.users owner ON owner.id=seller.user_id
 WHERE pr.id=$2 AND pr.status='published' AND pr.currency='THB' AND s.status='active' AND seller.verification_status='verified' AND owner.status='active'
 FOR SHARE OF pr,s,seller,owner;
 IF NOT FOUND OR p.price NOT BETWEEN 0 AND 999999999999999 THEN RETURN 'PRODUCT_UNAVAILABLE'; END IF;
 IF $3 IS NULL AND EXISTS(SELECT 1 FROM public.product_variants pv WHERE pv.product_id=$2) THEN RETURN 'PRODUCT_UNAVAILABLE'; END IF;
 SELECT coalesce(sum(ci.quantity),0) INTO aggregate_qty FROM public.cart_items ci
 WHERE ci.cart_id=$1 AND ci.product_id=$2 AND ci.id IS DISTINCT FROM $4;
 IF aggregate_qty+wanted>p.available THEN RETURN 'STOCK_UNAVAILABLE'; END IF;
 IF $3 IS NOT NULL THEN
  SELECT pv.stock,pv.price INTO v FROM public.product_variants pv WHERE pv.id=$3 AND pv.product_id=$2 FOR SHARE;
  IF NOT FOUND OR v.price NOT BETWEEN 0 AND 999999999999999 THEN RETURN 'PRODUCT_UNAVAILABLE'; END IF;
  SELECT coalesce(sum(r.quantity),0) INTO reserved_variant FROM public.inventory_reservations r WHERE r.variant_id=$3 AND r.status='reserved';
  SELECT coalesce(sum(ci.quantity),0) INTO variant_qty FROM public.cart_items ci WHERE ci.cart_id=$1 AND ci.variant_id=$3 AND ci.id IS DISTINCT FROM $4;
  IF variant_qty+wanted>v.stock-reserved_variant THEN RETURN 'STOCK_UNAVAILABLE'; END IF;
 END IF;
 RETURN NULL;
END $$;
CREATE OR REPLACE FUNCTION velnox_marketplace_auth.primary_delivery_preview_impl(
 token_digest text, session_surface text,
 address_id uuid, cart_ids uuid[], buy_product uuid, buy_variant uuid, buy_quantity int,
 selections jsonb, allow_unavailable boolean
) RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE actor_id uuid; destination record; lines jsonb; shop record; valid_offers jsonb; picked jsonb; chosen uuid;
 shops jsonb:='[]'; subtotal bigint:=0; shipping bigint:=0; rounding bigint:=0; remaining bigint;
 all_selected boolean:=true; expected int; item_count int; quote_id uuid; expiry timestamptz;
 final_quote jsonb; shop_value jsonb; shop_total bigint; shop_shipping bigint; shop_discount bigint;
 line_record record; now_at timestamptz:=clock_timestamp();
BEGIN
 SELECT p.user_id INTO actor_id FROM velnox_marketplace_auth.principal(token_digest,session_surface) p
 JOIN public.users u ON u.id=p.user_id AND u.role='customer'
 WHERE session_surface IN ('web','mobile');
 IF actor_id IS NULL THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 IF selections IS NULL OR jsonb_typeof(selections)<>'array' OR jsonb_array_length(selections)>100 OR
 (cart_ids IS NOT NULL AND (cardinality(cart_ids)<1 OR cardinality(cart_ids)>100 OR array_position(cart_ids,NULL) IS NOT NULL OR cardinality(cart_ids)<>(SELECT count(DISTINCT id) FROM unnest(cart_ids) AS x(id)))) OR
 (buy_product IS NOT NULL AND (cart_ids IS NOT NULL OR buy_quantity IS NULL OR buy_quantity NOT BETWEEN 1 AND 99)) OR
 (buy_product IS NULL AND (buy_variant IS NOT NULL OR buy_quantity IS NOT NULL)) THEN RETURN jsonb_build_object('error','INVALID_CART'); END IF;
 -- Validate shape before casting UUIDs; reject duplicate and foreign-shop choices.
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(selections) x(v) WHERE jsonb_typeof(v)<>'object' OR
 coalesce(v->>'shopId','') !~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' OR
 coalesce(v->>'offerId','') !~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' OR
 (SELECT count(*) FROM jsonb_object_keys(CASE WHEN jsonb_typeof(v)='object' THEN v ELSE '{}'::jsonb END))<>2) THEN
 RETURN jsonb_build_object('error','INVALID_SELECTION'); END IF;
 IF (SELECT count(DISTINCT (v->>'shopId')::uuid) FROM jsonb_array_elements(selections) x(v))<>jsonb_array_length(selections) THEN RETURN jsonb_build_object('error','INVALID_SELECTION'); END IF;
 SELECT a.id,a.postal_code,a.country INTO destination FROM public.addresses a WHERE a.id=address_id AND a.user_id=actor_id FOR SHARE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','ADDRESS_NOT_FOUND'); END IF;
 IF destination.country<>'TH' OR destination.postal_code !~ '^[0-9]{5}$' THEN RETURN jsonb_build_object('error','DESTINATION_UNSUPPORTED'); END IF;
 IF buy_product IS NOT NULL THEN expected:=1;
 ELSIF cart_ids IS NOT NULL THEN expected:=cardinality(cart_ids);
 ELSE SELECT count(*)::int INTO expected FROM public.carts c JOIN public.cart_items i ON i.cart_id=c.id WHERE c.user_id=actor_id;
 END IF;
 IF expected<1 OR expected>100 THEN RETURN jsonb_build_object('error','INVALID_CART'); END IF;
 -- The account lock serializes its cart/address operations; hold eligible product,
 -- seller and shop rows while taking the current (nonbinding) price snapshot.
 WITH chosen_lines AS (
   SELECT buy_product AS id,buy_product AS product_id,buy_variant AS variant_id,buy_quantity AS quantity WHERE buy_product IS NOT NULL
   UNION ALL
   SELECT i.id,i.product_id,i.variant_id,i.quantity FROM public.carts c JOIN public.cart_items i ON i.cart_id=c.id
   WHERE buy_product IS NULL AND c.user_id=actor_id AND (cart_ids IS NULL OR i.id=ANY(cart_ids))
 ), eligible AS (
   SELECT c.id,c.product_id,c.variant_id,c.quantity,p.shop_id,sh.name AS shop_name,
    coalesce(v.price,p.price) AS price_satang,p.total_quantity-p.reserved_quantity AS available,
    v.stock-coalesce((SELECT sum(r.quantity)::int FROM public.inventory_reservations r WHERE r.variant_id=v.id AND r.status='reserved'),0) AS variant_stock
   FROM chosen_lines c JOIN public.products p ON p.id=c.product_id
   JOIN public.shops sh ON sh.id=p.shop_id AND sh.status='active'
   JOIN public.sellers se ON se.id=sh.seller_id AND se.verification_status='verified'
   JOIN public.users su ON su.id=se.user_id AND su.status='active' AND su.role IN ('customer','seller')
   LEFT JOIN public.product_variants v ON v.id=c.variant_id AND v.product_id=p.id
   WHERE p.status='published' AND p.currency='THB' AND (v.id IS NOT NULL OR (c.variant_id IS NULL AND NOT EXISTS(SELECT 1 FROM public.product_variants pv WHERE pv.product_id=p.id)))
   FOR SHARE OF p,sh,se,su
 )
 SELECT coalesce(jsonb_agg(to_jsonb(eligible) ORDER BY id),'[]'::jsonb) INTO lines FROM eligible;
 IF jsonb_array_length(lines)<>expected THEN RETURN jsonb_build_object('error','CART_CHANGED'); END IF;
 IF EXISTS(SELECT 1 FROM jsonb_to_recordset(lines) AS i(quantity int,price_satang bigint) WHERE quantity NOT BETWEEN 1 AND 99 OR price_satang<0 OR price_satang>10000000000) THEN RETURN jsonb_build_object('error','INVALID_PRICE'); END IF;
 IF EXISTS(SELECT 1 FROM jsonb_to_recordset(lines) AS i(product_id uuid,quantity int,available int) GROUP BY product_id HAVING sum(quantity)>min(available)) OR
 EXISTS(SELECT 1 FROM jsonb_to_recordset(lines) AS i(variant_id uuid,quantity int,variant_stock int) WHERE variant_id IS NOT NULL GROUP BY variant_id HAVING sum(quantity)>min(variant_stock)) THEN RETURN jsonb_build_object('error','STOCK_UNAVAILABLE'); END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(selections) s(v) WHERE NOT EXISTS(SELECT 1 FROM jsonb_to_recordset(lines) AS i(shop_id uuid) WHERE i.shop_id=(v->>'shopId')::uuid)) THEN RETURN jsonb_build_object('error','INVALID_SELECTION'); END IF;
 expiry:=now_at+interval '5 minutes';
 SELECT sum(quantity)::int INTO item_count FROM jsonb_to_recordset(lines) AS i(quantity int);
 FOR shop IN SELECT shop_id, min(shop_name) AS shop_name,sum(price_satang*quantity)::bigint AS amount,sum(quantity)::int AS items
             FROM jsonb_to_recordset(lines) AS i(shop_id uuid,shop_name text,price_satang bigint,quantity int) GROUP BY shop_id ORDER BY shop_id LOOP
   subtotal:=subtotal+shop.amount;
   SELECT coalesce(jsonb_agg(jsonb_build_object('offerId',f.id,'carrierCode',f.carrier_code,'serviceCode',f.service_code,
     'carrierName',f.carrier_name,'serviceName',f.service_name,'feeSatang',f.fee_satang,
     'fee',to_char(f.fee_satang::numeric/100,'FM999999999999990.00'),'minDays',f.min_days,'maxDays',f.max_days,
     'testOnly',false,'expires',f.valid_until) ORDER BY f.carrier_code,f.service_code),'[]'::jsonb)
   INTO valid_offers FROM (
     SELECT DISTINCT ON (carrier_code,service_code) id,carrier_code,service_code,carrier_name,service_name,fee_satang,min_days,max_days,valid_until
     FROM public.platform_delivery_offers WHERE shop_id=shop.shop_id AND active AND NOT is_test AND valid_until>now_at+interval '1 second'
       AND destination.postal_code LIKE postal_prefix||'%' ORDER BY carrier_code,service_code,length(postal_prefix) DESC,id LIMIT 40
   ) f;
   IF jsonb_array_length(valid_offers)=0 AND NOT allow_unavailable THEN RETURN jsonb_build_object('error','NO_DELIVERY_OFFERS'); END IF;
   SELECT (v->>'offerId')::uuid INTO chosen FROM jsonb_array_elements(selections) x(v) WHERE (v->>'shopId')::uuid=shop.shop_id;
   IF chosen IS NULL THEN all_selected:=false; picked:=NULL;
   ELSE
     SELECT v INTO picked FROM jsonb_array_elements(valid_offers) x(v) WHERE (v->>'offerId')::uuid=chosen;
     IF picked IS NULL THEN RETURN jsonb_build_object('error','OFFER_UNAVAILABLE'); END IF;
     IF (picked->>'feeSatang')::bigint<0 OR (picked->>'feeSatang')::bigint%100<>0 THEN RETURN jsonb_build_object('error','INVALID_PRICE'); END IF;
     shipping:=shipping+(picked->>'feeSatang')::bigint; expiry:=least(expiry,(picked->>'expires')::timestamptz);
   END IF;
   shops:=shops||jsonb_build_array(jsonb_build_object('shopId',shop.shop_id,'shopName',shop.shop_name,'subtotal',to_char(shop.amount::numeric/100,'FM999999999999990.00'),
    'itemCount',shop.items,'options',coalesce((SELECT jsonb_agg(v-'expires') FROM jsonb_array_elements(valid_offers) x(v)),'[]'::jsonb),
    'selectedOfferId',chosen,'shippingFee',picked->>'fee','discount',NULL,'total',NULL)
      || CASE WHEN allow_unavailable THEN jsonb_build_object('deliveryAvailable',jsonb_array_length(valid_offers)>0) ELSE '{}'::jsonb END);
 END LOOP;
 IF subtotal+shipping>9007199254740991 THEN RETURN jsonb_build_object('error','INVALID_PRICE'); END IF;
 IF all_selected THEN
   rounding:=(subtotal+shipping)%100; remaining:=rounding;
   final_quote:='[]';
   FOR shop_value IN SELECT v FROM jsonb_array_elements(shops) x(v) LOOP
     shop_total:=((shop_value->>'subtotal')::numeric*100)::bigint;
     shop_shipping:=((shop_value->>'shippingFee')::numeric*100)::bigint;
     shop_discount:=least(remaining,shop_total);remaining:=remaining-shop_discount;
     final_quote:=final_quote||jsonb_build_array(shop_value||jsonb_build_object('discount',to_char(shop_discount::numeric/100,'FM999999999999990.00'),'total',to_char((shop_total+shop_shipping-shop_discount)::numeric/100,'FM999999999999990.00')));
   END LOOP;
   shops:=final_quote;
 END IF;
 final_quote:=jsonb_build_object('quoteId',NULL,'expiresAt',NULL,'expiresInSeconds',0,'currency','THB','method','buyer_selected_carrier',
   'subtotal',to_char(subtotal::numeric/100,'FM999999999999990.00'),'shippingTotal',CASE WHEN all_selected THEN to_char(shipping::numeric/100,'FM999999999999990.00') ELSE NULL END,
   'discount',CASE WHEN all_selected THEN to_char(rounding::numeric/100,'FM999999999999990.00') ELSE NULL END,
   'total',CASE WHEN all_selected THEN to_char((subtotal+shipping-rounding)::numeric/100,'FM999999999999990.00') ELSE NULL END,
   'itemCount',item_count,'shops',shops,'testOnly',false);
 RETURN final_quote||jsonb_build_object('previewOnly',true,'checkoutReady',false);
END $$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.buyer_cart_increase_ok(uuid,uuid,uuid,uuid,int),velnox_marketplace_auth.primary_delivery_preview_impl(text,text,uuid,uuid[],uuid,uuid,int,jsonb,boolean) FROM PUBLIC;
