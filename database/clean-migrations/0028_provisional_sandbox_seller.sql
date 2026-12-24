-- This sandbox shop is never a role, public seller, public shop or payout account.
CREATE SCHEMA velnox_provisional_seller;
REVOKE ALL ON SCHEMA velnox_provisional_seller FROM PUBLIC;

CREATE TABLE velnox_provisional_seller.shops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_lease_id uuid NOT NULL UNIQUE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  created_at timestamptz NOT NULL DEFAULT statement_timestamp()
);
REVOKE ALL ON TABLE velnox_provisional_seller.shops FROM PUBLIC;

CREATE FUNCTION velnox_provisional_seller.enroll(web_token_hash text, shop_name text)
RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog
AS $fn$
  WITH enrolled AS (
    INSERT INTO velnox_provisional_seller.shops AS shop (owner_lease_id,name)
      SELECT a.lease_id, trim(shop_name)
      FROM velnox_provisional.accounts a
      JOIN velnox_provisional.sessions s ON s.account_id=a.id AND s.lease_id=a.lease_id
      WHERE s.token_hash=web_token_hash AND s.surface='web'
        AND s.expires_at>statement_timestamp() AND a.expires_at>statement_timestamp()
        AND char_length(trim(shop_name)) BETWEEN 2 AND 80
    ON CONFLICT (owner_lease_id) DO UPDATE SET name=shop.name
    RETURNING id,name,created_at
  ) SELECT jsonb_build_object('id',id,'name',name,'createdAt',created_at,'sandboxOnly',true) FROM enrolled
$fn$;

CREATE FUNCTION velnox_provisional_seller.my_shop(web_token_hash text)
RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog
AS $fn$
  SELECT jsonb_build_object('id',shop.id,'name',shop.name,'createdAt',shop.created_at,'sandboxOnly',true)
    FROM velnox_provisional.accounts a
    JOIN velnox_provisional.sessions s ON s.account_id=a.id AND s.lease_id=a.lease_id
    JOIN velnox_provisional_seller.shops shop ON shop.owner_lease_id=a.lease_id
   WHERE s.token_hash=web_token_hash AND s.surface='web'
     AND s.expires_at>statement_timestamp() AND a.expires_at>statement_timestamp()
$fn$;
REVOKE ALL ON FUNCTION velnox_provisional_seller.enroll(text,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION velnox_provisional_seller.my_shop(text) FROM PUBLIC;
