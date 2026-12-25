-- Accelerate the existing reserved-quantity lookup shared by cart, delivery,
-- checkout and recommendations. No change to stock, locks or reservation status.
CREATE INDEX idx_inventory_reservations_reserved_variant
 ON public.inventory_reservations(variant_id) INCLUDE(quantity)
 WHERE status='reserved' AND variant_id IS NOT NULL;
