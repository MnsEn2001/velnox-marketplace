-- The seller is a real marketplace seller. Only receipts issued by the test
-- payment provider count here, and they never enter withdrawable balances.
CREATE FUNCTION velnox_marketplace_auth.test_payment_balance(p_token text,p_surface text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
  SELECT jsonb_build_object('currency','THB','testOnly',true,'withdrawable',false,
    'totalSatang',coalesce(sum(c.credited_satang),0)::text)
  FROM velnox_marketplace_auth.principal(p_token,p_surface) p
  JOIN public.sellers e ON e.user_id=p.user_id
  JOIN public.shops s ON s.seller_id=e.id AND s.status='active'
  LEFT JOIN public.sandbox_seller_credits c ON c.shop_id=s.id
  WHERE p_surface IN ('web','seller-web')
  GROUP BY e.id
$fn$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.test_payment_balance(text,text) FROM PUBLIC;
