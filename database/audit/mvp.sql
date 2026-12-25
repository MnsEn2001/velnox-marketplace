-- Necessary database prerequisites for a real-money MVP, not authorization
-- to accept payment. No customer identifiers, credentials, or amounts returned.
-- A visible listing is not automatically a genuine merchant/product.
WITH eligible_shops AS (
 SELECT sh.id FROM public.shops sh
 JOIN public.sellers s ON s.id=sh.seller_id
 JOIN public.users u ON u.id=s.user_id
 JOIN velnox_marketplace_auth.credentials c ON c.user_id=u.id
 WHERE sh.status='active' AND s.verification_status='verified'
   AND u.status='active' AND u.role='seller'
   AND public.center_primary_real_email(u.email) AND u.email_verified_at IS NOT NULL
), public_listings AS (
 SELECT p.id,p.shop_id,p.price,p.total_quantity-p.reserved_quantity AS available,
  (btrim(p.name) LIKE '[ทดสอบ]%' OR lower(btrim(p.name)) LIKE '[test]%') AS labelled_test,
  sh.id IS NOT NULL AS eligible_shop
 FROM public.velnox_original_storefront_products v
 JOIN public.products p ON p.id::text=v.id
 LEFT JOIN eligible_shops sh ON sh.id=p.shop_id
), sellable_candidates AS (
 SELECT id,shop_id FROM public_listings
 WHERE eligible_shop AND NOT labelled_test AND available>0 AND price>0
), candidate_shops AS (SELECT DISTINCT shop_id AS id FROM sellable_candidates),
real_rates AS (
 SELECT DISTINCT shop_id FROM public.platform_delivery_offers
 WHERE active AND NOT is_test AND valid_until>statement_timestamp()
)
SELECT 'mvp_no_enrolled_owner' AS check_name,CASE WHEN EXISTS (
 SELECT 1 FROM public.center_primary_staff_credentials c
 JOIN public.center_primary_operator_grants g USING(user_id)
 JOIN public.users u ON u.id=c.user_id
 WHERE c.enabled AND g.enabled AND c.assigned_role='owner' AND u.role='owner'
   AND u.status='active' AND public.center_primary_real_email(u.email)
   AND public.center_primary_identity_proof(u.id,u.role,u.email,u.email_verified_at)
) THEN 0::bigint ELSE 1::bigint END AS failures
UNION ALL
SELECT 'mvp_no_verified_primary_seller',CASE WHEN EXISTS(SELECT 1 FROM eligible_shops) THEN 0 ELSE 1 END
UNION ALL
SELECT 'mvp_public_test_or_unverified_listing',count(*) FROM public_listings WHERE labelled_test OR NOT eligible_shop
UNION ALL
SELECT 'mvp_no_sellable_product_candidate',CASE WHEN EXISTS(SELECT 1 FROM sellable_candidates) THEN 0 ELSE 1 END
UNION ALL
SELECT 'mvp_no_active_real_rate_for_candidate_shop',CASE WHEN EXISTS(
 SELECT 1 FROM candidate_shops sh JOIN real_rates r ON r.shop_id=sh.id
) THEN 0 ELSE 1 END
UNION ALL
SELECT 'mvp_candidate_shop_missing_real_rate',count(*) FROM candidate_shops sh
 WHERE NOT EXISTS(SELECT 1 FROM real_rates r WHERE r.shop_id=sh.id)
UNION ALL
SELECT 'mvp_candidate_shop_missing_origin',count(*) FROM candidate_shops sh
 WHERE NOT EXISTS(SELECT 1 FROM velnox_marketplace_auth.seller_fulfillment_origins o WHERE o.shop_id=sh.id)
UNION ALL
SELECT 'mvp_candidate_product_missing_parcel',count(*) FROM sellable_candidates p
 WHERE NOT EXISTS(SELECT 1 FROM velnox_marketplace_auth.seller_fulfillment_product_parcels d WHERE d.product_id=p.id);
