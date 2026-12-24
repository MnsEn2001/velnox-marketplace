-- Read-only, MFA-protected Center queue. No access to buyer contact data, payment IDs or case mutation.
CREATE INDEX primary_order_support_queue_idx ON velnox_marketplace_auth.primary_order_support_requests(updated_at DESC,id DESC);
CREATE FUNCTION public.center_primary_order_support(target_marker text,session_hash text,expected_actor uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; result jsonb;
BEGIN
 actor:=public.center_primary_operator_actor(target_marker,session_hash);
 IF actor IS NULL OR actor IS DISTINCT FROM expected_actor THEN RETURN NULL; END IF;
 WITH bounded AS (
  SELECT r.id,o.id AS order_id,o.order_number,sh.id AS shop_id,sh.name AS shop_name,r.kind,r.reason,r.status,r.created_at,r.updated_at
  FROM velnox_marketplace_auth.primary_order_support_requests r
  JOIN public.orders o ON o.id=r.order_id JOIN public.shops sh ON sh.id=o.shop_id
  WHERE EXISTS(SELECT 1 FROM velnox_marketplace_auth.primary_order_rows(o.user_id,'web') eligible WHERE eligible.id=o.id)
  ORDER BY r.updated_at DESC,r.id DESC LIMIT 101
 ), numbered AS (SELECT *,row_number() OVER (ORDER BY updated_at DESC,id DESC) AS rn FROM bounded)
 SELECT jsonb_build_object('scope','primary_marketplace','actorId',actor,'hasMore',count(*)>100,
  'items',coalesce(jsonb_agg(jsonb_build_object('id',id,'orderId',order_id,'orderNumber',order_number,
   'shopId',shop_id,'shopName',shop_name,'kind',kind,'reason',reason,'status',status,'createdAt',created_at,'updatedAt',updated_at)
   ORDER BY updated_at DESC,id DESC) FILTER(WHERE rn<=100),'[]'::jsonb)) INTO result FROM numbered;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.center_primary_order_support(text,text,uuid) FROM PUBLIC;
