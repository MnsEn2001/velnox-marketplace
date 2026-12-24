-- Sandbox ledger totals scoped to shops owned by the current seller session.
-- Apply after clean 0025. Grant EXECUTE only to the seller QA runtime role.
CREATE FUNCTION velnox_seller_qa.sandbox_balance(marker text, token text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT CASE WHEN actor.id IS NULL THEN NULL ELSE jsonb_build_object(
   'currency','THB','testOnly',true,'totalSatang',COALESCE((
       SELECT sum(c.credited_satang) FROM public.sandbox_seller_credits c
       JOIN public.shops sh ON sh.id=c.shop_id AND sh.status='active'
       JOIN public.sellers se ON se.id=sh.seller_id AND se.verification_status='verified'
       JOIN public.sandbox_checkout_batches b ON b.id=c.batch_id AND b.is_test AND b.status='paid'
       JOIN public.orders o ON o.id=c.order_id AND o.shop_id=c.shop_id AND o.payment_status='paid'
       WHERE se.user_id=actor.id
   ),0)::text)
 END FROM (SELECT velnox_seller_qa.actor($1,$2) id) actor
$$;
REVOKE ALL ON FUNCTION velnox_seller_qa.sandbox_balance(text,text) FROM PUBLIC;
