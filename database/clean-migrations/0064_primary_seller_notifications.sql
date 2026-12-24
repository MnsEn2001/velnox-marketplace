-- Seller activity is scoped to the precise signed-in shop and its current owner.
-- Store only read/dismiss state; derive events from existing business records.
CREATE TABLE velnox_marketplace_auth.seller_notification_state(
 seller_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE RESTRICT,
 read_before timestamptz NOT NULL DEFAULT '-infinity',
 dismissed_before timestamptz NOT NULL DEFAULT '-infinity',
 PRIMARY KEY(seller_user_id,shop_id)
);
CREATE TABLE velnox_marketplace_auth.seller_notification_reads(
 seller_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE RESTRICT,
 event_id uuid NOT NULL,
 read_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 dismissed_at timestamptz,
 PRIMARY KEY(seller_user_id,shop_id,event_id)
);
REVOKE ALL ON velnox_marketplace_auth.seller_notification_state,velnox_marketplace_auth.seller_notification_reads FROM PUBLIC;

CREATE FUNCTION velnox_marketplace_auth.seller_notification_events(actor uuid,expected_shop uuid)
RETURNS TABLE(event_id uuid,kind text,created_at timestamptz,link text,event_status text)
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT substring(encode(public.digest('seller-notification:chat:'||m.id::text,'sha256'),'hex'),1,32)::uuid,
 'chat'::text,m.created_at,'messages'::text,NULL::text
 FROM velnox_marketplace_auth.primary_chat_threads t
 JOIN velnox_marketplace_auth.primary_chat_messages m ON m.thread_id=t.id AND m.sender_surface='buyer' AND m.sender_id=t.buyer_id
 WHERE t.seller_user_id=actor AND t.shop_id=expected_shop AND m.created_at>=statement_timestamp()-interval '90 days'
 AND (velnox_marketplace_auth.primary_chat_eligible(actor,'seller-web',t.id)).id IS NOT NULL
 UNION ALL
 SELECT substring(encode(public.digest('seller-notification:order:'||o.id::text||':'||o.status||':'||o.payment_status,'sha256'),'hex'),1,32)::uuid,
 'order'::text,o.updated_at,'order:'||o.id::text,NULL::text
 FROM velnox_marketplace_auth.primary_order_rows(actor,'seller-web') o
 WHERE o.shop_id=expected_shop AND o.updated_at>=statement_timestamp()-interval '90 days'
 UNION ALL
 SELECT substring(encode(public.digest('seller-notification:review:'||m.id::text,'sha256'),'hex'),1,32)::uuid,
 'product'::text,m.created_at,'products'::text,m.next_status
 FROM public.product_moderation_events m JOIN public.products p ON p.id=m.product_id
 WHERE p.shop_id=expected_shop AND m.created_at>=statement_timestamp()-interval '90 days'
$$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.seller_notification_events(uuid,uuid) FROM PUBLIC;
CREATE FUNCTION velnox_marketplace_auth.seller_notifications_list(token_digest text,expected_shop uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; denied text; answer jsonb;
BEGIN
 denied:=velnox_marketplace_auth.primary_seller_order_expected_shop(token_digest,expected_shop);
 IF denied IS NOT NULL THEN RETURN jsonb_build_object('error',denied); END IF;
 SELECT p.user_id INTO actor FROM velnox_marketplace_auth.principal(token_digest,'seller-web') p WHERE public.center_primary_real_email(p.email);
 IF actor IS NULL THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 WITH events AS MATERIALIZED (
 SELECT e.*,e.created_at<=coalesce(s.read_before,'-infinity') OR r.event_id IS NOT NULL AS is_read
 FROM velnox_marketplace_auth.seller_notification_events(actor,expected_shop) e
 LEFT JOIN velnox_marketplace_auth.seller_notification_state s ON s.seller_user_id=actor AND s.shop_id=expected_shop
 LEFT JOIN velnox_marketplace_auth.seller_notification_reads r ON r.seller_user_id=actor AND r.shop_id=expected_shop AND r.event_id=e.event_id
 WHERE e.created_at>coalesce(s.dismissed_before,'-infinity') AND r.dismissed_at IS NULL
 ), page AS (SELECT * FROM events ORDER BY created_at DESC,event_id DESC LIMIT 100)
 SELECT jsonb_build_object('owner',expected_shop,'testOnly',false,
 'unreadCount',(SELECT count(*) FROM events WHERE NOT is_read),
 'items',coalesce((SELECT jsonb_agg(jsonb_build_object('id',event_id,'type',kind,'createdAt',floor(extract(epoch FROM created_at)*1000)::bigint,'isRead',is_read,'link',link,
 'title',CASE kind WHEN 'chat' THEN 'ข้อความใหม่จากผู้ซื้อ' WHEN 'product' THEN 'ผลตรวจสอบสินค้า' ELSE 'อัปเดตคำสั่งซื้อทดสอบ' END,
 'message',CASE kind WHEN 'chat' THEN 'มีข้อความใหม่จากผู้ซื้อ' WHEN 'product' THEN CASE event_status WHEN 'published' THEN 'สินค้าได้รับอนุมัติให้เผยแพร่' ELSE 'สินค้าไม่ได้รับอนุมัติให้เผยแพร่' END ELSE 'สถานะคำสั่งซื้อใน Stripe Sandbox มีการอัปเดต' END)
 ORDER BY created_at DESC,event_id DESC) FROM page),'[]'::jsonb)) INTO answer;
 RETURN answer;
END $$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.seller_notifications_list(text,uuid) FROM PUBLIC;
CREATE FUNCTION velnox_marketplace_auth.seller_notifications_change(token_digest text,expected_shop uuid,operation text,target_event uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; denied text;
BEGIN
 IF operation IS NULL OR operation NOT IN ('read','dismiss','read-all','dismiss-all') OR (operation IN ('read','dismiss')) IS DISTINCT FROM (target_event IS NOT NULL) THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 denied:=velnox_marketplace_auth.primary_seller_order_expected_shop(token_digest,expected_shop);
 IF denied IS NOT NULL THEN RETURN jsonb_build_object('error',denied); END IF;
 SELECT p.user_id INTO actor FROM velnox_marketplace_auth.principal(token_digest,'seller-web') p WHERE public.center_primary_real_email(p.email);
 IF actor IS NULL THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 -- Pin token, user and current shop ownership; recheck after the row locks.
 PERFORM 1 FROM velnox_marketplace_auth.sessions s JOIN public.users u ON u.id=s.user_id
 JOIN public.sellers se ON se.user_id=u.id JOIN public.shops sh ON sh.seller_id=se.id AND sh.id=expected_shop
 WHERE s.user_id=actor AND s.token_hash=token_digest AND s.surface='seller-web' AND s.expires_at>clock_timestamp()
 AND u.status='active' AND u.role IN ('customer','seller') AND sh.status='active' FOR SHARE OF s,u,se,sh;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 denied:=velnox_marketplace_auth.primary_seller_order_expected_shop(token_digest,expected_shop);
 IF denied IS NOT NULL THEN RETURN jsonb_build_object('error',denied); END IF;
 IF operation IN ('read','dismiss') THEN
  IF NOT EXISTS(SELECT 1 FROM velnox_marketplace_auth.seller_notification_events(actor,expected_shop) e WHERE e.event_id=target_event) THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
  INSERT INTO velnox_marketplace_auth.seller_notification_reads(seller_user_id,shop_id,event_id,dismissed_at)
  VALUES(actor,expected_shop,target_event,CASE WHEN operation='dismiss' THEN clock_timestamp() ELSE NULL END)
  ON CONFLICT(seller_user_id,shop_id,event_id) DO UPDATE SET dismissed_at=coalesce(seller_notification_reads.dismissed_at,excluded.dismissed_at);
 ELSE
  INSERT INTO velnox_marketplace_auth.seller_notification_state(seller_user_id,shop_id,read_before,dismissed_before)
  VALUES(actor,expected_shop,clock_timestamp(),CASE WHEN operation='dismiss-all' THEN clock_timestamp() ELSE '-infinity' END)
  ON CONFLICT(seller_user_id,shop_id) DO UPDATE SET read_before=greatest(seller_notification_state.read_before,excluded.read_before),dismissed_before=greatest(seller_notification_state.dismissed_before,excluded.dismissed_before);
 END IF;
 RETURN jsonb_build_object('owner',expected_shop,'testOnly',false,'updated',true);
END $$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.seller_notifications_change(text,uuid,text,uuid) FROM PUBLIC;
