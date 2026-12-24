-- QA buyer cart/address RPCs only. Apply only after 0006_buyer_profile.sql
-- and clean migrations 0001-0011. No table grants; no Stripe/payment writes.
-- All public entry points revoke PUBLIC EXECUTE. Grant only exact RPCs to
-- the dedicated identity runtime on the explicitly marked prelaunch DB.
BEGIN;
CREATE FUNCTION public.buyer_qa_address_json(a public.addresses) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('id',a.id,'label',a.label,'recipientName',a.recipient_name,'phone',a.phone,'line1',a.line1,
 'line2',a.line2,'subdistrict',a.subdistrict,'district',a.district,'province',coalesce(a.state,a.city),'postalCode',a.postal_code,
 'country',a.country,'latitude',a.latitude,'longitude',a.longitude,'isDefault',a.is_default,
 'createdAt',floor(extract(epoch FROM a.created_at)*1000))
$$;
CREATE FUNCTION public.buyer_qa_addresses(marker text,actor_id uuid,session_id uuid,approved_email text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT CASE WHEN public.buyer_qa_active($1,$2,$3,$4) THEN jsonb_build_object('items',coalesce((
  SELECT jsonb_agg(public.buyer_qa_address_json(a) ORDER BY a.is_default DESC,a.created_at,a.id)
  FROM (SELECT * FROM public.addresses WHERE user_id=$2 ORDER BY is_default DESC,created_at,id LIMIT 100) a
 ),'[]'::jsonb),'testOnly',true) ELSE NULL END
$$;
-- Internal helper shares validation and the reauthorization lock. Never grant
-- direct EXECUTE on it; callers use the distinct create/update RPCs below.
CREATE FUNCTION public.buyer_qa_address_write(marker text,actor_id uuid,session_id uuid,approved_email text,address_id uuid,payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE target public.addresses; wanted_default boolean; lat numeric; lng numeric; n int; k text; new_id uuid;
BEGIN
 IF NOT public.buyer_qa_lock($1,$2,$3,$4) THEN RETURN NULL; END IF;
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
 RETURN jsonb_build_object('item',public.buyer_qa_address_json(target),'testOnly',true);
END $$;
CREATE FUNCTION public.buyer_qa_address_create(marker text,actor_id uuid,session_id uuid,approved_email text,payload jsonb)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT public.buyer_qa_address_write($1,$2,$3,$4,NULL::uuid,$5)
$$;
CREATE FUNCTION public.buyer_qa_address_update(marker text,actor_id uuid,session_id uuid,approved_email text,address_id uuid,payload jsonb)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT CASE WHEN NOT public.buyer_qa_active($1,$2,$3,$4) THEN NULL WHEN $5 IS NOT NULL THEN public.buyer_qa_address_write($1,$2,$3,$4,$5,$6) ELSE jsonb_build_object('error','VALIDATION_ERROR') END
$$;
CREATE FUNCTION public.buyer_qa_address_delete(marker text,actor_id uuid,session_id uuid,approved_email text,address_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE was_default boolean; next_id uuid;
BEGIN
 IF NOT public.buyer_qa_lock($1,$2,$3,$4) THEN RETURN NULL; END IF;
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
 RETURN jsonb_build_object('deleted',true,'testOnly',true);
END $$;

-- The same clean schema supplies authoritative satang prices and stock.
-- No unpublished product name, image, price or shop details are returned.
CREATE FUNCTION public.buyer_qa_cart(marker text,actor_id uuid,session_id uuid,approved_email text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT CASE WHEN public.buyer_qa_active($1,$2,$3,$4) THEN jsonb_build_object('items',coalesce((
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
 ),'[]'::jsonb),'testOnly',true) ELSE NULL END
$$;
-- Internal stock check, invoked only under buyer/cart lock. This is not a
-- reservation; checkout must still reprice/revalidate atomically when enabled.
CREATE FUNCTION public.buyer_qa_cart_increase_ok(cart_id uuid,product_id uuid,variant_id uuid,item_id uuid,wanted int)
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
CREATE FUNCTION public.buyer_qa_cart_add(marker text,actor_id uuid,session_id uuid,approved_email text,product_id uuid,variant_id uuid,quantity int)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE cart uuid; item uuid; existing_count int; current_qty int; wanted int; issue text; n int;
BEGIN
 IF NOT public.buyer_qa_lock($1,$2,$3,$4) THEN RETURN NULL; END IF;
 IF $5 IS NULL OR $7 IS NULL OR $7 NOT BETWEEN 1 AND 99 THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 SELECT id INTO cart FROM public.carts WHERE user_id=$2 FOR UPDATE;
 IF cart IS NULL THEN
  issue:=public.buyer_qa_cart_increase_ok(NULL,$5,$6,NULL,$7);
  IF issue IS NOT NULL THEN RETURN jsonb_build_object('error',issue); END IF;
  INSERT INTO public.carts(user_id) VALUES($2) ON CONFLICT(user_id) DO NOTHING;
  SELECT id INTO cart FROM public.carts WHERE user_id=$2 FOR UPDATE;
 END IF;
 SELECT count(*) INTO existing_count FROM public.cart_items ci WHERE ci.cart_id=cart AND ci.product_id=$5 AND ci.variant_id IS NOT DISTINCT FROM $6;
 IF existing_count>1 THEN RETURN jsonb_build_object('error','CART_CHANGED'); END IF;
 SELECT ci.id,ci.quantity INTO item,current_qty FROM public.cart_items ci WHERE ci.cart_id=cart AND ci.product_id=$5 AND ci.variant_id IS NOT DISTINCT FROM $6 FOR UPDATE;
 IF coalesce(current_qty,0)>99 THEN RETURN jsonb_build_object('error','CART_CHANGED'); END IF;
 wanted:=coalesce(current_qty,0)+$7;
 issue:=public.buyer_qa_cart_increase_ok(cart,$5,$6,item,wanted);
 IF issue IS NOT NULL THEN RETURN jsonb_build_object('error',issue); END IF;
 IF item IS NULL THEN
  SELECT count(*) INTO n FROM public.cart_items WHERE cart_id=cart;
  IF n>=100 THEN RETURN jsonb_build_object('error','CART_LIMIT'); END IF;
  INSERT INTO public.cart_items(cart_id,product_id,variant_id,quantity) VALUES(cart,$5,$6,wanted) RETURNING id INTO item;
 ELSE UPDATE public.cart_items SET quantity=wanted,updated_at=now() WHERE id=item AND cart_id=cart; END IF;
 RETURN public.buyer_qa_cart($1,$2,$3,$4)||jsonb_build_object('id',item,'quantity',wanted);
END $$;
CREATE FUNCTION public.buyer_qa_cart_quantity(marker text,actor_id uuid,session_id uuid,approved_email text,item_id uuid,quantity int)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE cart uuid; item public.cart_items; issue text;
BEGIN
 IF NOT public.buyer_qa_lock($1,$2,$3,$4) THEN RETURN NULL; END IF;
 IF $5 IS NULL OR $6 IS NULL OR $6 NOT BETWEEN 1 AND 99 THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 SELECT id INTO cart FROM public.carts WHERE user_id=$2 FOR UPDATE;
 SELECT * INTO item FROM public.cart_items WHERE cart_id=cart AND id=$5 FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 -- Reductions are allowed even if stock disappeared or a product was
 -- unpublished: the buyer must always be able to clean up their own cart.
 IF $6>item.quantity THEN
  issue:=public.buyer_qa_cart_increase_ok(cart,item.product_id,item.variant_id,$5,$6);
  IF issue IS NOT NULL THEN RETURN jsonb_build_object('error',issue); END IF;
 END IF;
 UPDATE public.cart_items SET quantity=$6,updated_at=now() WHERE id=$5 AND cart_id=cart;
 RETURN public.buyer_qa_cart($1,$2,$3,$4)||jsonb_build_object('id',$5,'quantity',$6);
END $$;
CREATE FUNCTION public.buyer_qa_cart_remove(marker text,actor_id uuid,session_id uuid,approved_email text,item_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE cart uuid;
BEGIN
 IF NOT public.buyer_qa_lock($1,$2,$3,$4) THEN RETURN NULL; END IF;
 SELECT id INTO cart FROM public.carts WHERE user_id=$2 FOR UPDATE;
 DELETE FROM public.cart_items WHERE cart_id=cart AND id=$5;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 RETURN public.buyer_qa_cart($1,$2,$3,$4)||jsonb_build_object('removed',true);
END $$;
REVOKE ALL ON FUNCTION public.buyer_qa_address_json(public.addresses),public.buyer_qa_address_write(text,uuid,uuid,text,uuid,jsonb),
 public.buyer_qa_cart_increase_ok(uuid,uuid,uuid,uuid,int) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.buyer_qa_addresses(text,uuid,uuid,text),public.buyer_qa_address_create(text,uuid,uuid,text,jsonb),
 public.buyer_qa_address_update(text,uuid,uuid,text,uuid,jsonb),public.buyer_qa_address_delete(text,uuid,uuid,text,uuid),
 public.buyer_qa_cart(text,uuid,uuid,text),public.buyer_qa_cart_add(text,uuid,uuid,text,uuid,uuid,int),
 public.buyer_qa_cart_quantity(text,uuid,uuid,text,uuid,int),public.buyer_qa_cart_remove(text,uuid,uuid,text,uuid) FROM PUBLIC;
COMMIT;
