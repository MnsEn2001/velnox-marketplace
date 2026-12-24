-- One-product provisional checkout candidate. No real orders, stock, shipping or ledger writes.
CREATE TABLE velnox_sandbox.cart_lines (
 lease_id uuid PRIMARY KEY,
 product_id uuid NOT NULL REFERENCES velnox_sandbox.product_test_inventory(product_id),
 quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 99),
 revision uuid NOT NULL DEFAULT gen_random_uuid()
);
CREATE TABLE velnox_sandbox.delivery_rates (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 shop_id uuid NOT NULL REFERENCES public.shops(id),
 postal_prefix text NOT NULL CHECK(postal_prefix ~ '^[0-9]{1,5}$'),
 carrier_label text NOT NULL CHECK(length(carrier_label) BETWEEN 1 AND 80),
 service_label text NOT NULL CHECK(length(service_label) BETWEEN 1 AND 80),
 fee_satang integer NOT NULL CHECK(fee_satang BETWEEN 0 AND 1000000),
 enabled boolean NOT NULL DEFAULT false
);
CREATE TABLE velnox_sandbox.checkout_quotes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 lease_id uuid NOT NULL,
 cart_revision uuid NOT NULL,
 product_id uuid NOT NULL REFERENCES velnox_sandbox.product_test_inventory(product_id),
 shop_id uuid NOT NULL REFERENCES public.shops(id),
 quantity int NOT NULL CHECK(quantity BETWEEN 1 AND 99),
 unit_satang int NOT NULL CHECK(unit_satang BETWEEN 1 AND 99999999),
 rate_id uuid NOT NULL REFERENCES velnox_sandbox.delivery_rates(id),
 postal_code text NOT NULL CHECK(postal_code ~ '^[0-9]{5}$'),
 carrier_label text NOT NULL,
 service_label text NOT NULL,
 shipping_satang int NOT NULL CHECK(shipping_satang BETWEEN 0 AND 1000000),
 amount_satang int NOT NULL CHECK(amount_satang BETWEEN 100 AND 99999999 AND amount_satang % 100 = 0),
 expires_at timestamptz NOT NULL DEFAULT (statement_timestamp()+interval '10 minutes')
);
CREATE INDEX sandbox_quotes_lease ON velnox_sandbox.checkout_quotes(lease_id,expires_at);
CREATE TABLE velnox_sandbox.checkout_orders (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 quote_id uuid NOT NULL UNIQUE REFERENCES velnox_sandbox.checkout_quotes(id),
 lease_id uuid NOT NULL,
 stripe_session_id text UNIQUE CHECK(stripe_session_id ~ '^cs_test_[A-Za-z0-9_]+$'),
 stripe_payment_intent_id text UNIQUE CHECK(stripe_payment_intent_id ~ '^pi_[A-Za-z0-9_]+$'),
 status text NOT NULL DEFAULT 'reserved' CHECK(status IN ('reserved','open','processing','paid','expired','failed')),
 expires_at timestamptz NOT NULL DEFAULT (date_trunc('second',statement_timestamp())+interval '45 minutes'),
 CHECK ((status='reserved') = (stripe_session_id IS NULL)),
 CHECK ((status='paid') = (stripe_payment_intent_id IS NOT NULL)),
 UNIQUE(id,stripe_session_id)
);
CREATE UNIQUE INDEX sandbox_checkout_one_hold ON velnox_sandbox.checkout_orders(lease_id) WHERE status IN ('reserved','open','processing');
CREATE TABLE velnox_sandbox.checkout_events (
 id text PRIMARY KEY CHECK(id ~ '^evt_[A-Za-z0-9_]+$'),
 order_id uuid NOT NULL,
 stripe_session_id text NOT NULL,
 event_type text NOT NULL,
 FOREIGN KEY(order_id,stripe_session_id) REFERENCES velnox_sandbox.checkout_orders(id,stripe_session_id)
);
REVOKE ALL ON ALL TABLES IN SCHEMA velnox_sandbox FROM PUBLIC;
CREATE FUNCTION velnox_sandbox.current_checkout_lease(token_digest text, session_surface text)
RETURNS TABLE (lease_id uuid) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT a.lease_id FROM velnox_provisional.sessions s
 JOIN velnox_provisional.accounts a ON a.id=s.account_id AND a.lease_id=s.lease_id
 WHERE $1 ~ '^[0-9a-f]{64}$' AND $2 IN ('web','mobile') AND s.token_hash=$1 AND s.surface=$2
  AND s.expires_at>statement_timestamp() AND a.expires_at>statement_timestamp()
$$;
REVOKE ALL ON FUNCTION velnox_sandbox.current_checkout_lease(text,text) FROM PUBLIC;
