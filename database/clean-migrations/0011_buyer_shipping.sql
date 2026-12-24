-- Clean lineage: owner-scoped addresses and platform-authorized delivery options.
-- No provider or fee is seeded; absent verified options means checkout blocked.
CREATE TABLE public.addresses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label text NOT NULL DEFAULT 'Home', recipient_name text NOT NULL, phone text NOT NULL,
  line1 text NOT NULL, line2 text, subdistrict text, district text, city text NOT NULL, state text,
  postal_code text NOT NULL CHECK(postal_code ~ '^[0-9]{5}$'), country text NOT NULL DEFAULT 'TH' CHECK(country='TH'),
  latitude numeric(9,6) CHECK(latitude BETWEEN -90 AND 90), longitude numeric(9,6) CHECK(longitude BETWEEN -180 AND 180),
  is_default boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX addresses_owner_idx ON public.addresses(user_id);
CREATE TABLE public.platform_delivery_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), shop_id uuid NOT NULL REFERENCES shops(id) ON DELETE RESTRICT,
  carrier_code text NOT NULL CHECK(carrier_code ~ '^[a-z0-9_-]{1,40}$'), service_code text NOT NULL CHECK(service_code ~ '^[a-z0-9_-]{1,40}$'),
  carrier_name text NOT NULL, service_name text NOT NULL,
  postal_prefix text NOT NULL CHECK(postal_prefix ~ '^[0-9]{2,5}$'),
  fee_satang bigint NOT NULL CHECK(fee_satang BETWEEN 0 AND 10000000 AND fee_satang%100=0),
  min_days integer NOT NULL CHECK(min_days BETWEEN 1 AND 60), max_days integer NOT NULL CHECK(max_days BETWEEN min_days AND 60),
  valid_until timestamptz NOT NULL, active boolean NOT NULL DEFAULT false, is_test boolean NOT NULL DEFAULT true,
  UNIQUE(shop_id,carrier_code,service_code,postal_prefix,is_test)
);
CREATE INDEX platform_delivery_offers_lookup ON public.platform_delivery_offers(shop_id,active,is_test,postal_prefix);
CREATE TABLE public.buyer_shipping_quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  address_id uuid REFERENCES addresses(id) ON DELETE SET NULL,
  fingerprint text NOT NULL CHECK(fingerprint ~ '^[0-9a-f]{64}$'),
  breakdown jsonb NOT NULL, expires_at timestamptz NOT NULL, consumed_at timestamptz,
  is_test boolean NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX buyer_shipping_quotes_owner ON public.buyer_shipping_quotes(user_id,expires_at);
CREATE TABLE public.order_buyer_delivery (
  order_id uuid PRIMARY KEY REFERENCES orders(id) ON DELETE RESTRICT,
  quote_id uuid NOT NULL REFERENCES buyer_shipping_quotes(id) ON DELETE RESTRICT,
  shop_id uuid NOT NULL REFERENCES shops(id) ON DELETE RESTRICT,
  offer_id uuid NOT NULL REFERENCES platform_delivery_offers(id) ON DELETE RESTRICT,
  carrier_code text NOT NULL, service_code text NOT NULL, carrier_name text NOT NULL, service_name text NOT NULL,
  fee_satang bigint NOT NULL CHECK(fee_satang>=0 AND fee_satang%100=0),
  min_days integer NOT NULL,max_days integer NOT NULL CHECK(max_days>=min_days),
  selected_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  UNIQUE(quote_id,shop_id)
);
-- No update to a committed buyer selection. Order tracking state belongs elsewhere.
CREATE FUNCTION public.prevent_buyer_delivery_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Buyer delivery choice is immutable'; END
$$;
CREATE TRIGGER order_buyer_delivery_immutable BEFORE UPDATE OR DELETE ON public.order_buyer_delivery
FOR EACH ROW EXECUTE FUNCTION public.prevent_buyer_delivery_change();
