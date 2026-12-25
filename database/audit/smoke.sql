-- Read-only primary marketplace readiness: schema existence and enforced boundaries.
-- This is not a provider/payment or human-session readiness check.
WITH required_relation(name,kind) AS (VALUES
 ('public.users','r'),('public.shops','r'),('public.products','r'),('public.product_variants','r'),
 ('public.inventory_reservations','r'),('public.orders','r'),('public.order_items','r'),('public.payments','r'),
 ('public.seller_settlements','r'),('public.sandbox_checkout_batch_orders','r'),
 ('public.center_primary_owner_invites','r'),('public.center_primary_operator_grants','r'),
 ('public.center_primary_staff_credentials','r'),('public.center_primary_staff_sessions','r'),
 ('public.velnox_original_storefront_products','v'),('public.velnox_original_storefront_variants','v'),
 ('public.velnox_marketplace_public_categories','v'),
 ('velnox_marketplace_auth.primary_personalization_preferences','r'),
 ('velnox_marketplace_auth.primary_personalization_views','r')
), required_rpc(signature) AS (VALUES
 ('public.center_primary_staff_ready(text,text[])'),
 ('velnox_marketplace_auth.primary_checkout_redeem(text,text,uuid)'),
 ('public.primary_stripe_reconcile(text,text,uuid,text,bigint,text,text,text)'),
 ('velnox_marketplace_auth.manage_sessions(text,text,uuid,text,text)'),
 ('velnox_marketplace_auth.personalization(text,text,uuid,text,uuid)')
), required_trigger(relation,name) AS (VALUES
 ('public.orders','immutable_order_payment_environment'),
 ('public.seller_settlements','no_sandbox_settlement'),
 ('public.sandbox_checkout_batch_orders','sandbox_payment_order_required')
)
SELECT 'required_relations_missing' AS check_name,count(*)::bigint AS failures
FROM required_relation r LEFT JOIN pg_catalog.pg_class c ON c.oid=to_regclass(r.name)
WHERE c.oid IS NULL OR c.relkind::text<>r.kind
UNION ALL
SELECT 'required_rpcs_missing',count(*) FROM required_rpc WHERE to_regprocedure(signature) IS NULL
UNION ALL
SELECT 'sandbox_guards_missing_or_disabled',count(*) FROM required_trigger r WHERE NOT EXISTS
 (SELECT 1 FROM pg_catalog.pg_trigger t WHERE t.tgrelid=to_regclass(r.relation) AND t.tgname=r.name AND NOT t.tgisinternal AND t.tgenabled IN ('O','A'))
UNION ALL
SELECT 'sandbox_dispatch_constraint_missing',CASE WHEN EXISTS
 (SELECT 1 FROM pg_catalog.pg_constraint c WHERE c.conrelid=to_regclass('public.orders') AND c.conname='sandbox_order_no_physical_dispatch' AND c.contype='c' AND c.convalidated) THEN 0 ELSE 1 END
UNION ALL
SELECT 'reservation_index_missing_or_invalid',CASE WHEN EXISTS
 (SELECT 1 FROM pg_catalog.pg_index i WHERE i.indexrelid=to_regclass('public.idx_inventory_reservations_reserved_variant')
   AND i.indrelid=to_regclass('public.inventory_reservations') AND i.indisvalid AND i.indisready AND i.indpred IS NOT NULL) THEN 0 ELSE 1 END;
