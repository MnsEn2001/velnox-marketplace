-- Explicit separate credential scope; existing buyer/native SQL still rejects this surface.
ALTER TABLE velnox_provisional.sessions ADD CONSTRAINT sessions_surface_with_portal
  CHECK(surface IN ('web','mobile','seller-web'));
ALTER TABLE velnox_provisional.sessions DROP CONSTRAINT sessions_surface_check;

CREATE FUNCTION velnox_provisional_seller.portal_summary(seller_token_hash text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
  SELECT jsonb_build_object(
    'shop',jsonb_build_object('id',shop.id,'name',shop.name,'createdAt',shop.created_at,'sandboxOnly',true),
    'balance',jsonb_build_object('currency','THB','testOnly',true,'withdrawable',false,
      'totalSatang',coalesce((SELECT sum(c.credited_satang) FROM velnox_provisional_seller.test_credits c WHERE c.shop_id=shop.id),0)::text))
  FROM velnox_provisional.accounts a
  JOIN velnox_provisional.sessions s ON s.account_id=a.id AND s.lease_id=a.lease_id
  JOIN velnox_provisional_seller.shops shop ON shop.owner_lease_id=a.lease_id
  WHERE s.token_hash=seller_token_hash AND s.surface='seller-web'
    AND s.expires_at>statement_timestamp() AND a.expires_at>statement_timestamp()
$fn$;
REVOKE ALL ON FUNCTION velnox_provisional_seller.portal_summary(text) FROM PUBLIC;
