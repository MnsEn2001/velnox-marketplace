-- Aggregate counts only: no identifiers or personal/payment details leave the database.
WITH reserved_by_product AS (
 SELECT product_id,sum(quantity)::bigint AS qty FROM public.inventory_reservations WHERE status='reserved' GROUP BY product_id
), reserved_by_variant AS (
 SELECT variant_id,sum(quantity)::bigint AS qty FROM public.inventory_reservations WHERE status='reserved' AND variant_id IS NOT NULL GROUP BY variant_id
)
SELECT 'product_stock_out_of_bounds' AS check_name,count(*)::bigint AS failures
 FROM public.products WHERE total_quantity<0 OR reserved_quantity<0 OR reserved_quantity>total_quantity
UNION ALL
SELECT 'product_reservation_counter_mismatch',count(*) FROM public.products p LEFT JOIN reserved_by_product r ON r.product_id=p.id
 WHERE p.reserved_quantity<>coalesce(r.qty,0)
UNION ALL
SELECT 'variant_reservation_exceeds_stock',count(*) FROM public.product_variants v JOIN reserved_by_variant r ON r.variant_id=v.id WHERE r.qty>v.stock
UNION ALL
SELECT 'reservation_variant_product_mismatch',count(*) FROM public.inventory_reservations r JOIN public.product_variants v ON v.id=r.variant_id
 WHERE r.status='reserved' AND r.product_id<>v.product_id
UNION ALL
SELECT 'sandbox_order_physically_dispatched',count(*) FROM public.orders WHERE payment_environment='stripe_sandbox'
 AND (status IN ('shipped','delivered') OR shipped_at IS NOT NULL OR delivered_at IS NOT NULL)
UNION ALL
SELECT 'sandbox_actual_settlement',count(*) FROM public.seller_settlements s JOIN public.orders o ON o.id=s.order_id WHERE o.payment_environment='stripe_sandbox'
UNION ALL
SELECT 'sandbox_batch_non_sandbox_order',count(*) FROM public.sandbox_checkout_batch_orders b JOIN public.orders o ON o.id=b.order_id WHERE o.payment_environment<>'stripe_sandbox';
