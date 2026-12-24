-- Only a dedicated operator may allocate designated test stock. No public catalog writes.
CREATE TABLE velnox_provisional_seller.inventory_allocations (
  product_id uuid PRIMARY KEY REFERENCES velnox_sandbox.product_test_inventory(product_id) ON DELETE RESTRICT,
  shop_id uuid NOT NULL REFERENCES velnox_provisional_seller.shops(id) ON DELETE RESTRICT,
  enabled boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT statement_timestamp()
);
REVOKE ALL ON TABLE velnox_provisional_seller.inventory_allocations FROM PUBLIC;
CREATE TABLE velnox_provisional_seller.order_allocations (
  order_id uuid PRIMARY KEY REFERENCES velnox_sandbox.checkout_orders(id) ON DELETE RESTRICT,
  shop_id uuid NOT NULL REFERENCES velnox_provisional_seller.shops(id) ON DELETE RESTRICT
);
REVOKE ALL ON TABLE velnox_provisional_seller.order_allocations FROM PUBLIC;

CREATE FUNCTION velnox_provisional_seller.snapshot_order_allocation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
BEGIN
  INSERT INTO velnox_provisional_seller.order_allocations(order_id,shop_id)
    SELECT NEW.id,allocation.shop_id
    FROM velnox_sandbox.checkout_quotes q
    JOIN velnox_sandbox.product_test_inventory i ON i.product_id=q.product_id AND i.enabled
    JOIN velnox_provisional_seller.inventory_allocations allocation ON allocation.product_id=q.product_id AND allocation.enabled
    JOIN velnox_provisional_seller.shops shop ON shop.id=allocation.shop_id
    JOIN velnox_provisional.accounts a ON a.lease_id=shop.owner_lease_id AND a.expires_at>statement_timestamp()
    WHERE q.id=NEW.quote_id AND NEW.status='reserved' AND q.lease_id=NEW.lease_id;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION velnox_provisional_seller.snapshot_order_allocation() FROM PUBLIC;
CREATE TRIGGER provisional_sandbox_snapshot_allocation AFTER INSERT ON velnox_sandbox.checkout_orders
FOR EACH ROW EXECUTE FUNCTION velnox_provisional_seller.snapshot_order_allocation();

CREATE TABLE velnox_provisional_seller.test_credits (
  order_id uuid PRIMARY KEY REFERENCES velnox_provisional_seller.order_allocations(order_id) ON DELETE RESTRICT,
  source_event_id text NOT NULL UNIQUE REFERENCES velnox_sandbox.checkout_events(id) ON DELETE RESTRICT,
  shop_id uuid NOT NULL REFERENCES velnox_provisional_seller.shops(id) ON DELETE RESTRICT,
  credited_satang bigint NOT NULL CHECK (credited_satang BETWEEN 1 AND 99999999),
  currency text NOT NULL DEFAULT 'THB' CHECK(currency='THB'),
  test_only boolean NOT NULL DEFAULT true CHECK(test_only),
  created_at timestamptz NOT NULL DEFAULT statement_timestamp()
);
CREATE INDEX provisional_test_credits_shop ON velnox_provisional_seller.test_credits(shop_id);
REVOKE ALL ON TABLE velnox_provisional_seller.test_credits FROM PUBLIC;

CREATE FUNCTION velnox_provisional_seller.deny_credit_mutation() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $fn$
BEGIN
  RAISE EXCEPTION 'provisional test credit ledger is append-only' USING ERRCODE='55000';
END;
$fn$;
REVOKE ALL ON FUNCTION velnox_provisional_seller.deny_credit_mutation() FROM PUBLIC;
CREATE TRIGGER provisional_test_credits_immutable BEFORE UPDATE OR DELETE OR TRUNCATE
ON velnox_provisional_seller.test_credits FOR EACH STATEMENT
EXECUTE FUNCTION velnox_provisional_seller.deny_credit_mutation();

-- Invoke only from the transaction that has verified the Stripe Sandbox event and marked the order paid.
CREATE FUNCTION velnox_provisional_seller.record_test_credit(
  order_key uuid, event_key text, session_key text, intent_key text, confirmed_satang int
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE
  target_shop uuid;
  merchandise bigint;
  total int;
BEGIN
  SELECT q.amount_satang,(q.unit_satang::bigint*q.quantity),allocation.shop_id
    INTO total,merchandise,target_shop
    FROM velnox_sandbox.checkout_orders o
    JOIN velnox_sandbox.checkout_quotes q ON q.id=o.quote_id AND q.lease_id=o.lease_id
    JOIN velnox_sandbox.checkout_events e ON e.order_id=o.id AND e.stripe_session_id=o.stripe_session_id
    LEFT JOIN velnox_provisional_seller.order_allocations allocation ON allocation.order_id=o.id
    WHERE o.id=order_key AND o.status='paid' AND o.stripe_session_id=session_key
      AND session_key ~ '^cs_test_[A-Za-z0-9_]+$' AND o.stripe_payment_intent_id=intent_key
      AND e.id=event_key AND e.event_type IN ('checkout.session.completed','checkout.session.async_payment_succeeded');
  IF NOT FOUND OR confirmed_satang IS NULL OR confirmed_satang<>total THEN
    RAISE EXCEPTION 'test credit confirmation mismatch' USING ERRCODE='22023';
  END IF;
  IF target_shop IS NULL THEN RETURN false; END IF;
  INSERT INTO velnox_provisional_seller.test_credits(order_id,source_event_id,shop_id,credited_satang)
  VALUES(order_key,event_key,target_shop,least(merchandise,total))
  ON CONFLICT (order_id) DO NOTHING;
  RETURN FOUND;
END;
$fn$;
REVOKE ALL ON FUNCTION velnox_provisional_seller.record_test_credit(uuid,text,text,text,int) FROM PUBLIC;

CREATE FUNCTION velnox_provisional_seller.my_test_balance(web_token_hash text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
  SELECT jsonb_build_object('currency','THB','testOnly',true,'withdrawable',false,
    'totalSatang',coalesce((SELECT sum(c.credited_satang) FROM velnox_provisional_seller.test_credits c WHERE c.shop_id=shop.id),0)::text)
  FROM velnox_provisional.accounts a
  JOIN velnox_provisional.sessions s ON s.account_id=a.id AND s.lease_id=a.lease_id
  JOIN velnox_provisional_seller.shops shop ON shop.owner_lease_id=a.lease_id
  WHERE s.token_hash=web_token_hash AND s.surface='web'
    AND s.expires_at>statement_timestamp() AND a.expires_at>statement_timestamp()
$fn$;
REVOKE ALL ON FUNCTION velnox_provisional_seller.my_test_balance(text) FROM PUBLIC;
