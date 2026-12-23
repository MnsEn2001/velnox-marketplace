-- Normal buyer cart/address RPCs against public marketplace data.
-- Every RPC requires a canonical marketplace session, bound to web or mobile.
-- Actor comes from the session, not the request. No table grants to API callers.
CREATE FUNCTION velnox_marketplace_auth.buyer_active(token_hash text,actor_id uuid,surface text,route_scope text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
  SELECT $3 IN ('web','mobile') AND $4='marketplace' AND EXISTS(
    SELECT 1 FROM velnox_marketplace_auth.principal($1,$3) p WHERE p.user_id=$2)
$fn$;
CREATE FUNCTION velnox_marketplace_auth.buyer_lock(token_hash text,actor_id uuid,surface text,route_scope text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
BEGIN
  IF $3 NOT IN ('web','mobile') OR $4 IS DISTINCT FROM 'marketplace' THEN RETURN false; END IF;
  PERFORM 1 FROM public.users u JOIN velnox_marketplace_auth.sessions s ON s.user_id=u.id
  WHERE u.id=$2 AND u.status='active' AND u.role IN ('customer','seller') AND s.token_hash=$1 AND s.surface=$3
    AND s.expires_at>statement_timestamp() FOR UPDATE OF u,s;
  RETURN FOUND;
END
$fn$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.buyer_active(text,uuid,text,text),velnox_marketplace_auth.buyer_lock(text,uuid,text,text) FROM PUBLIC;
CREATE FUNCTION velnox_marketplace_auth.buyer_address_json(a public.addresses) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('id',a.id,'label',a.label,'recipientName',a.recipient_name,'phone',a.phone,'line1',a.line1,
 'line2',a.line2,'subdistrict',a.subdistrict,'district',a.district,'province',coalesce(a.state,a.city),'postalCode',a.postal_code,
 'country',a.country,'latitude',a.latitude,'longitude',a.longitude,'isDefault',a.is_default,
 'createdAt',floor(extract(epoch FROM a.created_at)*1000))
$$;
CREATE FUNCTION velnox_marketplace_auth.buyer_addresses(token_hash text,actor_id uuid,surface text,route_scope text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT CASE WHEN velnox_marketplace_auth.buyer_active($1,$2,$3,$4) THEN jsonb_build_object('items',coalesce((
  SELECT jsonb_agg(velnox_marketplace_auth.buyer_address_json(a) ORDER BY a.is_default DESC,a.created_at,a.id)
  FROM (SELECT * FROM public.addresses WHERE user_id=$2 ORDER BY is_default DESC,created_at,id LIMIT 100) a
 ),'[]'::jsonb),'testOnly',false) ELSE NULL END
$$;
-- Internal helper shares validation and the reauthorization lock. Never grant
-- direct EXECUTE on it; callers use the distinct create/update RPCs below.
CREATE FUNCTION velnox_marketplace_auth.buyer_address_write(token_hash text,actor_id uuid,surface text,route_scope text,address_id uuid,payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE target public.addresses; wanted_default boolean; lat numeric; lng numeric; n int; k text; new_id uuid;
BEGIN
 IF NOT velnox_marketplace_auth.buyer_lock($1,$2,$3,$4) THEN RETURN NULL; END IF;
 IF jsonb_typeof(payload) IS DISTINCT FROM 'object' THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 IF EXISTS(
  SELECT 1 FROM jsonb_object_keys(payload) AS x(key)
  WHERE key NOT IN ('label','recipientName','phone','line1','line2','subdistrict','district','province','postalCode','country','latitude','longitude','isDefault')
 ) THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 FOREACH k IN ARRAY ARRAY['label','recipientName','phone','line1','province','postalCode'] LOOP
  IF jsonb_typeof(payload->k) IS DISTINCT FROM 'string' THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 END LOOP;
 FOREACH k IN ARRAY ARRAY['line2','subdistrict','district'] LOOP
  IF payload ? k AND jsonb_typeof(payload->k) NOT IN ('null','string') THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 END LOOP;
 IF length(trim(payload->>'label')) NOT BETWEEN 1 AND 80 OR length(trim(payload->>'recipientName')) NOT BETWEEN 1 AND 120
 OR trim(payload->>'phone') !~ '^[0-9+() -]{6,20}$' OR length(trim(payload->>'line1')) NOT BETWEEN 1 AND 250
 OR length(trim(payload->>'province')) NOT BETWEEN 1 AND 100 OR trim(payload->>'postalCode') !~ '^[0-9]{5}$'
 OR length(coalesce(payload->>'line2',''))>250 OR length(coalesce(payload->>'subdistrict',''))>100 OR length(coalesce(payload->>'district',''))>100
 OR (payload ? 'country' AND (jsonb_typeof(payload->'country') IS DISTINCT FROM 'string' OR payload->>'country'<>'TH'))
 OR (payload ? 'isDefault' AND jsonb_typeof(payload->'isDefault') IS DISTINCT FROM 'boolean') THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 IF (payload->>'latitude' IS NULL) <> (payload->>'longitude' IS NULL) THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 IF payload->>'latitude' IS NOT NULL THEN
  IF jsonb_typeof(payload->'latitude')<>'number' OR jsonb_typeof(payload->'longitude')<>'number' THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
  lat:=(payload->>'latitude')::numeric; lng:=(payload->>'longitude')::numeric;
  IF lat NOT BETWEEN -90 AND 90 OR lng NOT BETWEEN -180 AND 180 THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 END IF;
 IF address_id IS NULL THEN
  SELECT count(*) INTO n FROM public.addresses WHERE user_id=$2;
  IF n>=100 THEN RETURN jsonb_build_object('error','ADDRESS_LIMIT'); END IF;
  wanted_default:=coalesce((payload->>'isDefault')::boolean,false) OR n=0;
  IF wanted_default THEN UPDATE public.addresses SET is_default=false,updated_at=now() WHERE user_id=$2 AND is_default; END IF;
  INSERT INTO public.addresses(user_id,label,recipient_name,phone,line1,line2,subdistrict,district,city,state,postal_code,country,latitude,longitude,is_default)
  VALUES($2,trim(payload->>'label'),trim(payload->>'recipientName'),trim(payload->>'phone'),trim(payload->>'line1'),
   nullif(trim(payload->>'line2'),''),nullif(trim(payload->>'subdistrict'),''),nullif(trim(payload->>'district'),''),
   coalesce(nullif(trim(payload->>'district'),''),trim(payload->>'province')),trim(payload->>'province'),trim(payload->>'postalCode'),'TH',lat,lng,wanted_default)
  RETURNING * INTO target;
 ELSE
  SELECT * INTO target FROM public.addresses WHERE id=$5 AND user_id=$2 FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
  wanted_default:=coalesce((payload->>'isDefault')::boolean,target.is_default);
  IF wanted_default THEN UPDATE public.addresses SET is_default=false,updated_at=now() WHERE user_id=$2 AND is_default AND id<>$5; END IF;
  UPDATE public.addresses SET label=trim(payload->>'label'),recipient_name=trim(payload->>'recipientName'),phone=trim(payload->>'phone'),
   line1=trim(payload->>'line1'),line2=nullif(trim(payload->>'line2'),''),subdistrict=nullif(trim(payload->>'subdistrict'),''),district=nullif(trim(payload->>'district'),''),
   city=coalesce(nullif(trim(payload->>'district'),''),trim(payload->>'province')),state=trim(payload->>'province'),postal_code=trim(payload->>'postalCode'),
   country='TH',latitude=lat,longitude=lng,is_default=wanted_default,updated_at=now()
  WHERE id=$5 AND user_id=$2 RETURNING * INTO target;
  -- Keep paid/order snapshots immutable. All unconsumed old quotes must be
  -- recalculated after address edits; never modify a consumed quote.
  UPDATE public.buyer_shipping_quotes q SET expires_at=least(q.expires_at,now())
   WHERE q.user_id=$2 AND q.address_id=$5 AND q.consumed_at IS NULL AND q.expires_at>now();
  IF NOT EXISTS(SELECT 1 FROM public.addresses WHERE user_id=$2 AND is_default) THEN
   SELECT id INTO new_id FROM public.addresses WHERE user_id=$2 ORDER BY created_at,id LIMIT 1;
   UPDATE public.addresses SET is_default=true,updated_at=now() WHERE id=new_id AND user_id=$2;
   SELECT * INTO target FROM public.addresses WHERE id=$5 AND user_id=$2;
  END IF;
 END IF;
 RETURN jsonb_build_object('item',velnox_marketplace_auth.buyer_address_json(target),'testOnly',false);
END $$;
CREATE FUNCTION velnox_marketplace_auth.buyer_address_create(token_hash text,actor_id uuid,surface text,route_scope text,payload jsonb)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT velnox_marketplace_auth.buyer_address_write($1,$2,$3,$4,NULL::uuid,$5)
$$;
CREATE FUNCTION velnox_marketplace_auth.buyer_address_update(token_hash text,actor_id uuid,surface text,route_scope text,address_id uuid,payload jsonb)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT CASE WHEN NOT velnox_marketplace_auth.buyer_active($1,$2,$3,$4) THEN NULL WHEN $5 IS NOT NULL THEN velnox_marketplace_auth.buyer_address_write($1,$2,$3,$4,$5,$6) ELSE jsonb_build_object('error','VALIDATION_ERROR') END
$$;
CREATE FUNCTION velnox_marketplace_auth.buyer_address_delete(token_hash text,actor_id uuid,surface text,route_scope text,address_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE was_default boolean; next_id uuid;
BEGIN
 IF NOT velnox_marketplace_auth.buyer_lock($1,$2,$3,$4) THEN RETURN NULL; END IF;
 SELECT is_default INTO was_default FROM public.addresses WHERE id=$5 AND user_id=$2 FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 -- Preserve historical quote/address links and prevent deletion while a
 -- shipping quote is still usable. Expired unused quotes can safely SET NULL.
 IF EXISTS(SELECT 1 FROM public.buyer_shipping_quotes q WHERE q.address_id=$5 AND
  (q.consumed_at IS NOT NULL OR q.expires_at>now() OR EXISTS(SELECT 1 FROM public.order_buyer_delivery d WHERE d.quote_id=q.id))) THEN
  RETURN jsonb_build_object('error','ADDRESS_IN_USE'); END IF;
 DELETE FROM public.addresses WHERE id=$5 AND user_id=$2;
 IF was_default OR NOT EXISTS(SELECT 1 FROM public.addresses WHERE user_id=$2 AND is_default) THEN
  SELECT id INTO next_id FROM public.addresses WHERE user_id=$2 ORDER BY created_at,id LIMIT 1;
  IF next_id IS NOT NULL THEN
   UPDATE public.addresses SET is_default=(id=next_id),updated_at=now() WHERE user_id=$2 AND (is_default OR id=next_id);
  END IF;
 END IF;
 RETURN jsonb_build_object('deleted',true,'testOnly',false);
END $$;

-- The same clean schema supplies authoritative satang prices and stock.
-- No unpublished product name, image, price or shop details are returned.
CREATE FUNCTION velnox_marketplace_auth.buyer_cart(token_hash text,actor_id uuid,surface text,route_scope text)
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
    AND coalesce(v.price,p.price) BETWEEN 0 AND 999999999999999 AND (ci.variant_id IS NULL OR v.id IS NOT NULL)) eligible
  FROM public.carts c JOIN public.cart_items ci ON ci.cart_id=c.id JOIN public.products p ON p.id=ci.product_id
  JOIN public.shops s ON s.id=p.shop_id JOIN public.sellers seller ON seller.id=s.seller_id JOIN public.users owner ON owner.id=seller.user_id
  LEFT JOIN public.product_variants v ON v.id=ci.variant_id AND v.product_id=p.id
  WHERE c.user_id=$2 ORDER BY ci.created_at,ci.id LIMIT 100
 ) q
 ),'[]'::jsonb),'testOnly',false) ELSE NULL END
$$;
-- Internal stock check, invoked only under buyer/cart lock. This is not a
-- reservation; checkout must still reprice/revalidate atomically when enabled.
CREATE FUNCTION velnox_marketplace_auth.buyer_cart_increase_ok(cart_id uuid,product_id uuid,variant_id uuid,item_id uuid,wanted int)
RETURNS text LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE p record; v record; aggregate_qty bigint; variant_qty bigint; reserved_variant bigint;
BEGIN
 IF wanted NOT BETWEEN 1 AND 99 THEN RETURN 'VALIDATION_ERROR'; END IF;
 SELECT pr.total_quantity-pr.reserved_quantity AS available,pr.price INTO p
 FROM public.products pr JOIN public.shops s ON s.id=pr.shop_id JOIN public.sellers seller ON seller.id=s.seller_id JOIN public.users owner ON owner.id=seller.user_id
 WHERE pr.id=$2 AND pr.status='published' AND pr.currency='THB' AND s.status='active' AND seller.verification_status='verified' AND owner.status='active'
 FOR SHARE OF pr,s,seller,owner;
 IF NOT FOUND OR p.price NOT BETWEEN 0 AND 999999999999999 THEN RETURN 'PRODUCT_UNAVAILABLE'; END IF;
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
CREATE FUNCTION velnox_marketplace_auth.buyer_cart_add(token_hash text,actor_id uuid,surface text,route_scope text,product_id uuid,variant_id uuid,quantity int)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE cart uuid; item uuid; existing_count int; current_qty int; wanted int; issue text; n int;
BEGIN
 IF NOT velnox_marketplace_auth.buyer_lock($1,$2,$3,$4) THEN RETURN NULL; END IF;
 IF $5 IS NULL OR $7 IS NULL OR $7 NOT BETWEEN 1 AND 99 THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 SELECT id INTO cart FROM public.carts WHERE user_id=$2 FOR UPDATE;
 IF cart IS NULL THEN
  issue:=velnox_marketplace_auth.buyer_cart_increase_ok(NULL,$5,$6,NULL,$7);
  IF issue IS NOT NULL THEN RETURN jsonb_build_object('error',issue); END IF;
  INSERT INTO public.carts(user_id) VALUES($2) ON CONFLICT(user_id) DO NOTHING;
  SELECT id INTO cart FROM public.carts WHERE user_id=$2 FOR UPDATE;
 END IF;
 SELECT count(*) INTO existing_count FROM public.cart_items ci WHERE ci.cart_id=cart AND ci.product_id=$5 AND ci.variant_id IS NOT DISTINCT FROM $6;
 IF existing_count>1 THEN RETURN jsonb_build_object('error','CART_CHANGED'); END IF;
 SELECT ci.id,ci.quantity INTO item,current_qty FROM public.cart_items ci WHERE ci.cart_id=cart AND ci.product_id=$5 AND ci.variant_id IS NOT DISTINCT FROM $6 FOR UPDATE;
 IF coalesce(current_qty,0)>99 THEN RETURN jsonb_build_object('error','CART_CHANGED'); END IF;
 wanted:=coalesce(current_qty,0)+$7;
 issue:=velnox_marketplace_auth.buyer_cart_increase_ok(cart,$5,$6,item,wanted);
 IF issue IS NOT NULL THEN RETURN jsonb_build_object('error',issue); END IF;
 IF item IS NULL THEN
  SELECT count(*) INTO n FROM public.cart_items WHERE cart_id=cart;
  IF n>=100 THEN RETURN jsonb_build_object('error','CART_LIMIT'); END IF;
  INSERT INTO public.cart_items(cart_id,product_id,variant_id,quantity) VALUES(cart,$5,$6,wanted) RETURNING id INTO item;
 ELSE UPDATE public.cart_items SET quantity=wanted,updated_at=now() WHERE id=item AND cart_id=cart; END IF;
 RETURN velnox_marketplace_auth.buyer_cart($1,$2,$3,$4)||jsonb_build_object('id',item,'quantity',wanted);
END $$;
CREATE FUNCTION velnox_marketplace_auth.buyer_cart_quantity(token_hash text,actor_id uuid,surface text,route_scope text,item_id uuid,quantity int)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE cart uuid; item public.cart_items; issue text;
BEGIN
 IF NOT velnox_marketplace_auth.buyer_lock($1,$2,$3,$4) THEN RETURN NULL; END IF;
 IF $5 IS NULL OR $6 IS NULL OR $6 NOT BETWEEN 1 AND 99 THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 SELECT id INTO cart FROM public.carts WHERE user_id=$2 FOR UPDATE;
 SELECT * INTO item FROM public.cart_items WHERE cart_id=cart AND id=$5 FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 -- Reductions are allowed even if stock disappeared or a product was
 -- unpublished: the buyer must always be able to clean up their own cart.
 IF $6>item.quantity THEN
  issue:=velnox_marketplace_auth.buyer_cart_increase_ok(cart,item.product_id,item.variant_id,$5,$6);
  IF issue IS NOT NULL THEN RETURN jsonb_build_object('error',issue); END IF;
 END IF;
 UPDATE public.cart_items SET quantity=$6,updated_at=now() WHERE id=$5 AND cart_id=cart;
 RETURN velnox_marketplace_auth.buyer_cart($1,$2,$3,$4)||jsonb_build_object('id',$5,'quantity',$6);
END $$;
CREATE FUNCTION velnox_marketplace_auth.buyer_cart_remove(token_hash text,actor_id uuid,surface text,route_scope text,item_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE cart uuid;
BEGIN
 IF NOT velnox_marketplace_auth.buyer_lock($1,$2,$3,$4) THEN RETURN NULL; END IF;
 SELECT id INTO cart FROM public.carts WHERE user_id=$2 FOR UPDATE;
 DELETE FROM public.cart_items WHERE cart_id=cart AND id=$5;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 RETURN velnox_marketplace_auth.buyer_cart($1,$2,$3,$4)||jsonb_build_object('removed',true);
END $$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.buyer_address_json(public.addresses),velnox_marketplace_auth.buyer_address_write(text,uuid,text,text,uuid,jsonb),
 velnox_marketplace_auth.buyer_cart_increase_ok(uuid,uuid,uuid,uuid,int) FROM PUBLIC;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.buyer_addresses(text,uuid,text,text),velnox_marketplace_auth.buyer_address_create(text,uuid,text,text,jsonb),
 velnox_marketplace_auth.buyer_address_update(text,uuid,text,text,uuid,jsonb),velnox_marketplace_auth.buyer_address_delete(text,uuid,text,text,uuid),
 velnox_marketplace_auth.buyer_cart(text,uuid,text,text),velnox_marketplace_auth.buyer_cart_add(text,uuid,text,text,uuid,uuid,int),
 velnox_marketplace_auth.buyer_cart_quantity(text,uuid,text,text,uuid,int),velnox_marketplace_auth.buyer_cart_remove(text,uuid,text,text,uuid) FROM PUBLIC;
