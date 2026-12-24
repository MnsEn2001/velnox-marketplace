-- Primary orders/carts/stock remain primary. Stripe Sandbox status is a property
-- of the payment only, and can never qualify for actual financial settlement.
ALTER TABLE public.orders ADD COLUMN payment_environment text NOT NULL DEFAULT 'unclassified'
  CHECK(payment_environment IN ('unclassified','stripe_sandbox','live'));
UPDATE public.orders o SET payment_environment='stripe_sandbox'
WHERE EXISTS(SELECT 1 FROM public.sandbox_checkout_batch_orders b WHERE b.order_id=o.id);
ALTER TABLE public.orders ADD CONSTRAINT sandbox_order_no_physical_dispatch
  CHECK(payment_environment<>'stripe_sandbox' OR
    (status NOT IN ('shipped','delivered') AND shipped_at IS NULL AND delivered_at IS NULL));
CREATE FUNCTION public.guard_order_payment_environment() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $fn$
BEGIN
  IF OLD.payment_environment<>NEW.payment_environment
  THEN RAISE EXCEPTION 'payment environment is immutable' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END;
$fn$;
CREATE TRIGGER immutable_order_payment_environment BEFORE UPDATE OF payment_environment ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.guard_order_payment_environment();
CREATE FUNCTION public.guard_sandbox_settlement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
BEGIN
  IF EXISTS(SELECT 1 FROM public.orders o WHERE o.id=NEW.order_id AND o.payment_environment='stripe_sandbox')
  THEN RAISE EXCEPTION 'sandbox payments cannot create actual settlement' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.guard_sandbox_settlement() FROM PUBLIC;
CREATE TRIGGER no_sandbox_settlement BEFORE INSERT OR UPDATE ON public.seller_settlements
  FOR EACH ROW EXECUTE FUNCTION public.guard_sandbox_settlement();
-- Deny any mixed primary order/Stripe test batch links. The order must be
-- tagged at insertion, not retroactively after the provider response.
CREATE FUNCTION public.guard_test_batch_order() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.orders WHERE id=NEW.order_id AND payment_environment='stripe_sandbox')
  THEN RAISE EXCEPTION 'Stripe test batch requires sandbox payment order' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.guard_test_batch_order() FROM PUBLIC;
CREATE TRIGGER sandbox_payment_order_required BEFORE INSERT OR UPDATE ON public.sandbox_checkout_batch_orders
  FOR EACH ROW EXECUTE FUNCTION public.guard_test_batch_order();
