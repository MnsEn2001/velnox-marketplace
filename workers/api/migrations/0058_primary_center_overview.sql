-- Primary aggregate only. No raw table access and no automatic runtime grant.
CREATE FUNCTION public.center_primary_company_overview(target_marker text,session_hash text,expected_actor uuid)
RETURNS TABLE (
 buyer_count bigint,seller_count bigint,verified_seller_count bigint,pending_seller_count bigint,
 shop_count bigint,active_shop_count bigint,product_count bigint,draft_product_count bigint,
 pending_product_count bigint,published_product_count bigint,order_count bigint,paid_order_count bigint,
 excluded_product_count bigint,sandbox_order_count bigint,sandbox_paid_order_count bigint,
 unclassified_order_count bigint,test_purchase_count bigint,test_paid_purchase_count bigint
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid;
BEGIN
 actor:=public.center_primary_operator_actor(target_marker,session_hash);
 IF actor IS NULL OR actor IS DISTINCT FROM expected_actor THEN RETURN; END IF;
 RETURN QUERY
 WITH business_users AS (
  SELECT u.id,u.role FROM public.users u WHERE public.center_primary_real_email(u.email)
 ), business_sellers AS (
  SELECT s.id,s.verification_status FROM public.sellers s JOIN business_users u ON u.id=s.user_id
 ), business_shops AS (
  SELECT s.id,s.status FROM public.shops s JOIN business_sellers se ON se.id=s.seller_id
 ), business_products AS (
  SELECT p.status FROM public.products p JOIN business_shops s ON s.id=p.shop_id
  WHERE btrim(p.name) NOT LIKE '[ทดสอบ]%' AND lower(btrim(p.name)) NOT LIKE '[test]%'
 ), business_orders AS (
  SELECT o.payment_environment,o.payment_status FROM public.orders o
  JOIN business_users u ON u.id=o.user_id JOIN business_shops s ON s.id=o.shop_id
 )
 SELECT
 (SELECT count(*) FROM business_users WHERE role='customer'),
 (SELECT count(*) FROM business_sellers),
 (SELECT count(*) FROM business_sellers WHERE verification_status='verified'),
 (SELECT count(*) FROM business_sellers WHERE verification_status='pending'),
 (SELECT count(*) FROM business_shops),
 (SELECT count(*) FROM business_shops WHERE status='active'),
 (SELECT count(*) FROM business_products),
 (SELECT count(*) FROM business_products WHERE status='draft'),
 (SELECT count(*) FROM business_products WHERE status='pending_review'),
 (SELECT count(*) FROM business_products WHERE status='published'),
 (SELECT count(*) FROM business_orders WHERE payment_environment='live'),
 (SELECT count(*) FROM business_orders WHERE payment_environment='live' AND payment_status='paid'),
 ((SELECT count(*) FROM public.products)-(SELECT count(*) FROM business_products)),
 (SELECT count(*) FROM public.orders WHERE payment_environment='stripe_sandbox'),
 (SELECT count(*) FROM public.orders WHERE payment_environment='stripe_sandbox' AND payment_status='paid'),
 (SELECT count(*) FROM public.orders WHERE payment_environment='unclassified'),
 (SELECT count(*) FROM velnox_marketplace_auth.test_purchase_batches),
 (SELECT count(*) FROM velnox_marketplace_auth.test_purchase_batches WHERE state='paid');
END $$;
REVOKE ALL ON FUNCTION public.center_primary_company_overview(text,text,uuid) FROM PUBLIC;
