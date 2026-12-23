-- Simulated seller credits ONLY. Not revenue, settlement, or withdrawable funds.
CREATE TABLE public.sandbox_seller_credits (
  order_id uuid PRIMARY KEY,
  batch_id uuid NOT NULL,
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE RESTRICT,
  credited_satang bigint NOT NULL CHECK (credited_satang BETWEEN 0 AND 99999999),
  currency text NOT NULL DEFAULT 'THB' CHECK (currency = 'THB'),
  credited_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (batch_id, order_id) REFERENCES public.sandbox_checkout_batch_orders(batch_id, order_id) ON DELETE RESTRICT
);
CREATE INDEX sandbox_seller_credits_shop_idx ON public.sandbox_seller_credits(shop_id);
REVOKE ALL ON TABLE public.sandbox_seller_credits FROM PUBLIC;
-- Checkout role: explicit INSERT only. Never grant seller runtime direct ledger access.
