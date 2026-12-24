-- Canonical order/credit reads. Payment is Sandbox, order records are primary.
-- No shipping mutation or personally identifying buyer information crosses to seller.
CREATE FUNCTION velnox_marketplace_auth.primary_order_rows(p_actor uuid,p_surface text)
RETURNS SETOF public.orders LANGUAGE sql STABLE SET search_path=pg_catalog AS $fn$
 SELECT o.* FROM public.orders o
 JOIN public.sandbox_checkout_batch_orders bo ON bo.order_id=o.id
 JOIN public.sandbox_checkout_batches b ON b.id=bo.batch_id AND b.user_id=o.user_id
 JOIN public.buyer_shipping_quotes q ON q.id=b.quote_id AND q.user_id=b.user_id
 JOIN public.shops sh ON sh.id=o.shop_id
 JOIN public.sellers se ON se.id=sh.seller_id
 WHERE q.is_test=false AND q.breakdown->>'contract'='primary_checkout_v1'
 AND o.payment_environment='stripe_sandbox' AND o.currency='THB'
 AND ((p_surface IN ('web','mobile') AND o.user_id=p_actor)
   OR (p_surface='seller-web' AND se.user_id=p_actor AND sh.status='active'))
$fn$;

CREATE FUNCTION velnox_marketplace_auth.primary_order_view(o public.orders) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog AS $fn$
 SELECT jsonb_build_object('id',o.id,'orderNumber',o.order_number,'shopId',o.shop_id,'shopName',sh.name,
 'status',o.status,'paymentStatus',o.payment_status,'paymentEnvironment','stripe_sandbox','currency','THB',
 'totalSatang',o.total_amount,'shippingSatang',o.shipping_fee,'discountSatang',o.discount_amount,'createdAt',o.created_at,
 'carrierName',d.carrier_name,'serviceName',d.service_name,
 'items',coalesce((SELECT jsonb_agg(jsonb_build_object('id',i.id,'productId',i.product_id,'productName',i.product_name,
 'variantName',i.variant_name,'quantity',i.quantity,'unitPriceSatang',i.unit_price,'subtotalSatang',i.subtotal,'imageUrl',i.image_url)
 ORDER BY i.id) FROM public.order_items i WHERE i.order_id=o.id),'[]'::jsonb))
 FROM public.shops sh JOIN public.order_buyer_delivery d ON d.shop_id=sh.id AND d.order_id=o.id WHERE sh.id=o.shop_id
$fn$;

CREATE FUNCTION velnox_marketplace_auth.primary_orders(p_token text,p_surface text,p_cursor uuid,p_order uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE actor uuid; anchor public.orders; result jsonb; next_id uuid;
BEGIN
 SELECT p.user_id INTO actor FROM velnox_marketplace_auth.principal(p_token,p_surface) p
 WHERE public.center_primary_real_email(p.email) AND p_surface IN ('web','mobile','seller-web');
 IF actor IS NULL THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 IF p_order IS NOT NULL THEN
  IF p_cursor IS NOT NULL THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
  SELECT velnox_marketplace_auth.primary_order_view(o) INTO result
  FROM velnox_marketplace_auth.primary_order_rows(actor,p_surface) o WHERE o.id=p_order;
  IF result IS NULL THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
  RETURN jsonb_build_object('order',result);
 END IF;
 IF p_cursor IS NOT NULL THEN
  SELECT o.* INTO anchor FROM velnox_marketplace_auth.primary_order_rows(actor,p_surface) o WHERE o.id=p_cursor;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 END IF;
 WITH page AS (SELECT o.* FROM velnox_marketplace_auth.primary_order_rows(actor,p_surface) o
   WHERE p_cursor IS NULL OR (o.created_at,o.id)<(anchor.created_at,anchor.id)
   ORDER BY o.created_at DESC,o.id DESC LIMIT 31),
 ranked AS (SELECT p.id,velnox_marketplace_auth.primary_order_view(p::public.orders) item,
  row_number() OVER (ORDER BY p.created_at DESC,p.id DESC) n FROM page p)
 SELECT coalesce(jsonb_agg(item ORDER BY n) FILTER(WHERE n<=30),'[]'::jsonb),
  (array_agg(id ORDER BY n) FILTER(WHERE n=30 AND (SELECT count(*) FROM page)>30))[1]
 INTO result,next_id FROM ranked;
 RETURN jsonb_build_object('items',result,'nextCursor',next_id);
END
$fn$;

CREATE FUNCTION velnox_marketplace_auth.primary_order_credits(p_token text,p_cursor uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE actor uuid; anchor public.sandbox_seller_credits; result jsonb; next_id uuid; total text;
BEGIN
 SELECT p.user_id INTO actor FROM velnox_marketplace_auth.principal(p_token,'seller-web') p
 WHERE public.center_primary_real_email(p.email);
 IF actor IS NULL THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 IF p_cursor IS NOT NULL THEN
  SELECT c.* INTO anchor FROM public.sandbox_seller_credits c
  JOIN velnox_marketplace_auth.primary_order_rows(actor,'seller-web') o ON o.id=c.order_id AND o.shop_id=c.shop_id
  WHERE c.order_id=p_cursor AND o.status='paid' AND o.payment_status='paid' AND c.currency='THB';
  IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 END IF;
 WITH eligible AS (SELECT c.*,sh.name FROM public.sandbox_seller_credits c
  JOIN velnox_marketplace_auth.primary_order_rows(actor,'seller-web') o ON o.id=c.order_id AND o.shop_id=c.shop_id
  JOIN public.shops sh ON sh.id=c.shop_id
  JOIN public.sandbox_checkout_batch_orders bo ON bo.order_id=c.order_id AND bo.batch_id=c.batch_id
  JOIN public.sandbox_checkout_batches b ON b.id=bo.batch_id AND b.status='paid'
  WHERE o.status='paid' AND o.payment_status='paid' AND c.currency='THB'),
 page AS (SELECT * FROM eligible WHERE p_cursor IS NULL OR (credited_at,order_id)<(anchor.credited_at,anchor.order_id)
   ORDER BY credited_at DESC,order_id DESC LIMIT 31),
 ranked AS (SELECT p.*, row_number() OVER(ORDER BY credited_at DESC,order_id DESC) n FROM page p)
 SELECT coalesce(jsonb_agg(jsonb_build_object('orderId',order_id,'shopId',shop_id,'shopName',name,
 'creditedSatang',credited_satang,'creditedAt',credited_at) ORDER BY n) FILTER(WHERE n<=30),'[]'::jsonb),
 (array_agg(order_id ORDER BY n) FILTER(WHERE n=30 AND (SELECT count(*) FROM page)>30))[1],
 (SELECT coalesce(sum(credited_satang),0)::text FROM eligible)
 INTO result,next_id,total FROM ranked;
 RETURN jsonb_build_object('currency','THB','testOnly',true,'withdrawable',false,'totalSatang',total,'items',result,'nextCursor',next_id);
END
$fn$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.primary_order_rows(uuid,text),
 velnox_marketplace_auth.primary_order_view(public.orders),
 velnox_marketplace_auth.primary_orders(text,text,uuid,uuid),
 velnox_marketplace_auth.primary_order_credits(text,uuid) FROM PUBLIC;

-- Distinct runtime grants, no cross-surface RPC access even with direct DB credentials.
CREATE FUNCTION velnox_marketplace_auth.primary_buyer_orders(p_token text,p_surface text,p_cursor uuid,p_order uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
 SELECT CASE WHEN p_surface IN ('web','mobile') THEN velnox_marketplace_auth.primary_orders(p_token,p_surface,p_cursor,p_order)
 ELSE jsonb_build_object('error','UNAUTHORIZED') END
$fn$;
CREATE FUNCTION velnox_marketplace_auth.primary_seller_orders(p_token text,p_cursor uuid,p_order uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
 SELECT velnox_marketplace_auth.primary_orders(p_token,'seller-web',p_cursor,p_order)
$fn$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.primary_buyer_orders(text,text,uuid,uuid),
 velnox_marketplace_auth.primary_seller_orders(text,uuid,uuid) FROM PUBLIC;
