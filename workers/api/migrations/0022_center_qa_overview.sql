-- Restricted synthetic prelaunch dashboard. No broad table grants.
-- The function re-checks the opaque Center session, the prelaunch marker and
-- the current live staff role/credential version in one stable snapshot.
-- This is aggregate-only, not a production analytics or administration API.
CREATE FUNCTION public.center_qa_overview(target_marker text, session_hash text)
RETURNS TABLE (
  buyer_count bigint,
  seller_count bigint,
  verified_seller_count bigint,
  pending_seller_count bigint,
  shop_count bigint,
  active_shop_count bigint,
  product_count bigint,
  draft_product_count bigint,
  pending_product_count bigint,
  published_product_count bigint,
  order_count bigint,
  paid_order_count bigint
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog
AS $$
BEGIN
  IF target_marker IS NULL OR target_marker !~ '^[0-9a-f]{64}$'
     OR session_hash IS NULL OR session_hash !~ '^[0-9a-f]{64}$' THEN RETURN; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.velnox_qa_environment e WHERE e.marker=target_marker
  ) OR NOT EXISTS (
    SELECT 1
      FROM public.center_staff_sessions ses
      JOIN public.center_staff_credentials cred ON cred.user_id=ses.user_id
      JOIN public.users u ON u.id=cred.user_id
     WHERE ses.token_hash=session_hash AND ses.audience='velcenter'
       AND ses.revoked_at IS NULL AND ses.expires_at>now()
       AND cred.enabled AND cred.credential_version=ses.credential_version
       AND cred.assigned_role=ses.assigned_role AND u.role=cred.assigned_role
       AND u.status='active' AND lower(u.email) LIKE '%@%.invalid'
       AND u.role IN ('admin','owner','center_admin','center_superadmin')
  ) THEN RETURN; END IF;

  -- Scope to reserved invalid-email fixtures only, never count live customers
  -- or stores owned by real accounts, and never include cross-scope orders.
  RETURN QUERY
  WITH synthetic_users AS (
    SELECT u.id,u.role,u.status FROM public.users u
      WHERE lower(u.email) LIKE '%@%.invalid'
  ), synthetic_sellers AS (
    SELECT s.id,s.verification_status FROM public.sellers s
      JOIN synthetic_users u ON u.id=s.user_id AND u.role='seller'
  ), synthetic_shops AS (
    SELECT sh.id,sh.status FROM public.shops sh
      JOIN synthetic_sellers se ON se.id=sh.seller_id
  ), synthetic_products AS (
    SELECT pr.status FROM public.products pr
      JOIN synthetic_shops sh ON sh.id=pr.shop_id
  ), synthetic_orders AS (
    SELECT o.payment_status FROM public.orders o
      JOIN synthetic_shops sh ON sh.id=o.shop_id
      JOIN synthetic_users u ON u.id=o.user_id AND u.role='customer'
  )
  SELECT
    (SELECT count(*) FROM synthetic_users WHERE role='customer'),
    (SELECT count(*) FROM synthetic_sellers),
    (SELECT count(*) FROM synthetic_sellers WHERE verification_status='verified'),
    (SELECT count(*) FROM synthetic_sellers WHERE verification_status='pending'),
    (SELECT count(*) FROM synthetic_shops),
    (SELECT count(*) FROM synthetic_shops WHERE status='active'),
    (SELECT count(*) FROM synthetic_products),
    (SELECT count(*) FROM synthetic_products WHERE status='draft'),
    (SELECT count(*) FROM synthetic_products WHERE status='pending_review'),
    (SELECT count(*) FROM synthetic_products WHERE status='published'),
    (SELECT count(*) FROM synthetic_orders),
    (SELECT count(*) FROM synthetic_orders WHERE payment_status='paid');
END
$$;
REVOKE ALL ON FUNCTION public.center_qa_overview(text,text) FROM PUBLIC;
-- Grant EXECUTE only to the dedicated Center runtime role after verification.
