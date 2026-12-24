-- Lock helper grants are narrower than granting UPDATE on server-owned quotes or rates.
CREATE FUNCTION velnox_sandbox.lock_checkout_quote(quote_key uuid, lease_key uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
BEGIN
  PERFORM 1 FROM velnox_sandbox.checkout_quotes q
    WHERE q.id=quote_key AND q.lease_id=lease_key FOR UPDATE;
  RETURN FOUND;
END;
$fn$;
REVOKE ALL ON FUNCTION velnox_sandbox.lock_checkout_quote(uuid,uuid) FROM PUBLIC;
CREATE FUNCTION velnox_sandbox.lock_checkout_rate(rate_key uuid,shop_key uuid,postal text,fee int,carrier text,service text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
BEGIN
  PERFORM 1 FROM velnox_sandbox.delivery_rates d
    WHERE d.id=rate_key AND d.enabled AND d.shop_id=shop_key
      AND starts_with(postal,d.postal_prefix) AND d.fee_satang=fee
      AND d.carrier_label=carrier AND d.service_label=service FOR SHARE;
  RETURN FOUND;
END;
$fn$;
REVOKE ALL ON FUNCTION velnox_sandbox.lock_checkout_rate(uuid,uuid,text,int,text,text) FROM PUBLIC;
