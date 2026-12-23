-- Independent inventory for explicitly designated sandbox exercises.
-- No default inventory, no public access, no provisional identity in public.users.
CREATE SCHEMA velnox_sandbox;
REVOKE ALL ON SCHEMA velnox_sandbox FROM PUBLIC;

CREATE TABLE velnox_sandbox.product_test_inventory (
  product_id uuid PRIMARY KEY REFERENCES public.products(id) ON DELETE RESTRICT,
  test_units integer NOT NULL CHECK(test_units BETWEEN 0 AND 10000),
  enabled boolean NOT NULL DEFAULT false
);
REVOKE ALL ON TABLE velnox_sandbox.product_test_inventory FROM PUBLIC;

-- Only a private sandbox checkout role may execute this function. It receives
-- the digest computed server-side from the presented opaque token, never email,
-- passwords, real account ID, public customer records, or actual stock.
CREATE FUNCTION velnox_sandbox.eligible_checkout(token_digest text, session_surface text, product uuid, quantity integer)
RETURNS TABLE (lease_id uuid, product_id uuid, shop_id uuid, price_satang text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT a.lease_id, p.id, sh.id, p.price::text
    FROM velnox_provisional.sessions s
    JOIN velnox_provisional.accounts a ON a.id=s.account_id AND a.lease_id=s.lease_id
    JOIN velnox_sandbox.product_test_inventory i ON i.product_id=$3 AND i.enabled
    JOIN public.products p ON p.id=i.product_id AND p.status='published'
    JOIN public.shops sh ON sh.id=p.shop_id AND sh.status='active'
    JOIN public.sellers se ON se.id=sh.seller_id AND se.verification_status='verified'
    JOIN public.users u ON u.id=se.user_id AND u.status='active'
   WHERE $1 ~ '^[0-9a-f]{64}$' AND $2 IN ('web','mobile')
     AND s.token_hash=$1 AND s.surface=$2 AND s.expires_at>statement_timestamp()
     AND a.expires_at>statement_timestamp()
     AND $4 BETWEEN 1 AND 99 AND i.test_units >= $4
     AND p.price BETWEEN 1 AND 99999999
$$;
REVOKE ALL ON FUNCTION velnox_sandbox.eligible_checkout(text,text,uuid,integer) FROM PUBLIC;
-- Never grant the checkout runtime access to public inventory mutations or provisional base tables.
