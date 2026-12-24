-- Prelaunch read only: explicit sandbox-batch orders and immutable buyer delivery.
-- Do not grant base-table access or expose buyer identity, address, contact,
-- notes, payment identifiers, or mutation/shipment routes.
CREATE FUNCTION velnox_seller_qa.orders(marker text, token text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT CASE WHEN a.id IS NULL THEN NULL ELSE coalesce((
   SELECT jsonb_agg(x.rowdata ORDER BY x.created_at DESC,x.id)
   FROM (
     SELECT o.id,o.created_at,
       jsonb_build_object('id',o.id,'orderNumber',o.order_number,'shopId',o.shop_id,
          'status',o.status,'paymentStatus',o.payment_status,'currency',o.currency,
          'totalSatang',o.total_amount::text,'shippingSatang',o.shipping_fee::text,
          'itemCount',coalesce((SELECT sum(i.quantity) FROM public.order_items i WHERE i.order_id=o.id),0),
          'delivery',jsonb_build_object('carrier',d.carrier_name,'service',d.service_name,
            'minDays',d.min_days,'maxDays',d.max_days),'createdAt',o.created_at,'testOnly',true) AS rowdata
     FROM public.orders o
     JOIN public.shops sh ON sh.id=o.shop_id AND sh.status='active'
     JOIN public.sellers se ON se.id=sh.seller_id AND se.verification_status='verified'
     JOIN public.sandbox_checkout_batch_orders bo ON bo.order_id=o.id
     JOIN public.sandbox_checkout_batches b ON b.id=bo.batch_id AND b.is_test AND b.user_id=o.user_id
     JOIN public.buyer_shipping_quotes q ON q.id=b.quote_id AND q.is_test AND q.user_id=o.user_id
     JOIN public.order_buyer_delivery d ON d.order_id=o.id AND d.shop_id=o.shop_id
         AND d.quote_id=q.id AND d.selected_by_user_id=o.user_id AND d.fee_satang=o.shipping_fee
     JOIN public.platform_delivery_offers f ON f.id=d.offer_id AND f.shop_id=o.shop_id AND f.is_test
     WHERE se.user_id=a.id AND o.currency='THB' AND o.total_amount<=b.amount_satang
       AND o.shipping_fee<=o.total_amount
     ORDER BY o.created_at DESC,o.id LIMIT 100
   ) x
 ),'[]'::jsonb) END
 FROM (SELECT velnox_seller_qa.actor($1,$2) id) a
$$;
REVOKE ALL ON FUNCTION velnox_seller_qa.orders(text,text) FROM PUBLIC;
-- Operator: explicitly grant EXECUTE only to the existing seller QA runtime role.
