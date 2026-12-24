-- Buyer-only readiness check. No account identifiers or data are returned.
CREATE FUNCTION velnox_marketplace_auth.test_purchase_ready(p_digest text,p_surface text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('buyerReady',velnox_marketplace_auth.test_purchase_actor(p_digest,p_surface) IS NOT NULL)
$$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.test_purchase_ready(text,text) FROM PUBLIC;
