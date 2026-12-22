-- Product review audit history: same clean schema for Worker and main database.
ALTER TABLE products DROP CONSTRAINT IF EXISTS products_status_check;
ALTER TABLE products ADD CONSTRAINT products_status_check
  CHECK (status IN ('draft','pending_review','published','archived','delisted'));

CREATE TABLE IF NOT EXISTS product_moderation_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  actor_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  previous_status TEXT NOT NULL CHECK (previous_status = 'pending_review'),
  next_status TEXT NOT NULL CHECK (next_status IN ('published','delisted')),
  reason TEXT CHECK (reason IS NULL OR char_length(reason) BETWEEN 1 AND 1000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (next_status <> 'delisted' OR reason IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_product_moderation_events_product ON product_moderation_events(product_id,created_at DESC,id DESC);
