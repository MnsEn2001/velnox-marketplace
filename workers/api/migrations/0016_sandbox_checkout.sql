-- Prelaunch Stripe sandbox checkout ONLY. All batch records identify test orders.
-- Apply both schema lineages only after authorization. No real payment or payout.
CREATE TABLE public.sandbox_checkout_batches (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 quote_id uuid NOT NULL UNIQUE REFERENCES buyer_shipping_quotes(id) ON DELETE RESTRICT,
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 amount_satang bigint NOT NULL CHECK (amount_satang > 0 AND amount_satang <= 99999999),
 currency text NOT NULL DEFAULT 'THB' CHECK (currency='THB'),
 is_test boolean NOT NULL DEFAULT true CHECK (is_test),
 status text NOT NULL DEFAULT 'reserved' CHECK(status IN ('reserved','open','processing','paid','expired','failed')),
 stripe_session_id text UNIQUE CHECK(stripe_session_id IS NULL OR stripe_session_id ~ '^cs_test_[A-Za-z0-9_]+$'),
 stripe_payment_intent_id text UNIQUE CHECK(stripe_payment_intent_id IS NULL OR stripe_payment_intent_id ~ '^pi_[A-Za-z0-9_]+$'),
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(id,stripe_session_id),
 CHECK((status = 'reserved') = (stripe_session_id IS NULL)),
 CHECK((status = 'paid') = (stripe_payment_intent_id IS NOT NULL))
);
CREATE INDEX sandbox_checkout_batches_owner_idx ON public.sandbox_checkout_batches(user_id,created_at DESC);
CREATE TABLE public.sandbox_checkout_batch_orders (
 batch_id uuid NOT NULL REFERENCES sandbox_checkout_batches(id) ON DELETE RESTRICT,
 order_id uuid NOT NULL UNIQUE REFERENCES orders(id) ON DELETE RESTRICT,
 PRIMARY KEY(batch_id,order_id)
);
CREATE TABLE public.sandbox_checkout_events (
 event_id text PRIMARY KEY CHECK(event_id ~ '^evt_[A-Za-z0-9_]+$'),
 batch_id uuid NOT NULL REFERENCES sandbox_checkout_batches(id) ON DELETE RESTRICT,
 event_type text NOT NULL,
 stripe_session_id text NOT NULL,
 processed_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(batch_id,stripe_session_id) REFERENCES sandbox_checkout_batches(id,stripe_session_id) ON DELETE RESTRICT
);
