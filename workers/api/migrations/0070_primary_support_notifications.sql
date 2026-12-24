-- Derive immutable support activity from actual audit events, without copying any reasons or contact details.
-- Existing client order type and links remain compatible; existing grants/read state retained.
CREATE OR REPLACE FUNCTION velnox_marketplace_auth.buyer_notification_events(actor uuid,surface text)
RETURNS TABLE(event_id uuid,kind text,created_at timestamptz,link text)
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT substring(encode(public.digest('notification:chat:'||m.id::text,'sha256'),'hex'),1,32)::uuid,
 'chat'::text,m.created_at,'messages'::text
 FROM velnox_marketplace_auth.primary_chat_threads t
 JOIN velnox_marketplace_auth.primary_chat_messages m ON m.thread_id=t.id AND m.sender_surface='seller' AND m.sender_id=t.seller_user_id
 WHERE t.buyer_id=actor AND surface IN ('web','mobile')
 AND m.created_at>=statement_timestamp()-interval '90 days'
 AND (velnox_marketplace_auth.primary_chat_eligible(actor,surface,t.id)).id IS NOT NULL
 UNION ALL
 SELECT substring(encode(public.digest('notification:order:'||o.id::text||':'||o.status||':'||o.payment_status,'sha256'),'hex'),1,32)::uuid,
 'order'::text,o.updated_at,'order:'||o.id::text
 FROM velnox_marketplace_auth.primary_order_rows(actor,surface) o
 WHERE surface IN ('web','mobile') AND o.updated_at>=statement_timestamp()-interval '90 days'
 UNION ALL
 SELECT substring(encode(public.digest('notification:support:'||e.id::text,'sha256'),'hex'),1,32)::uuid,
 'support_ack'::text,e.occurred_at,'order:'||o.id::text
 FROM velnox_marketplace_auth.primary_order_rows(actor,surface) o
 JOIN velnox_marketplace_auth.primary_order_support_requests r ON r.order_id=o.id
 JOIN velnox_marketplace_auth.primary_order_support_events e ON e.request_id=r.id
 WHERE surface IN ('web','mobile') AND e.operation='acknowledge' AND e.actor_surface='seller-web'
 AND e.occurred_at>=statement_timestamp()-interval '90 days'
$$;

CREATE OR REPLACE FUNCTION velnox_marketplace_auth.buyer_notifications_list(token_digest text,surface text,expected_owner uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; answer jsonb;
BEGIN
 IF surface NOT IN ('web','mobile') OR expected_owner IS NULL THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 SELECT p.user_id INTO actor FROM velnox_marketplace_auth.principal(token_digest,surface) p WHERE public.center_primary_real_email(p.email);
 IF actor IS NULL THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 IF actor IS DISTINCT FROM expected_owner THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 WITH events AS MATERIALIZED (
 SELECT e.*,e.created_at<=coalesce(s.read_before,'-infinity') OR r.event_id IS NOT NULL AS is_read
 FROM velnox_marketplace_auth.buyer_notification_events(actor,surface) e
 LEFT JOIN velnox_marketplace_auth.buyer_notification_state s ON s.buyer_id=actor
 LEFT JOIN velnox_marketplace_auth.buyer_notification_reads r ON r.buyer_id=actor AND r.event_id=e.event_id
 WHERE e.created_at>coalesce(s.dismissed_before,'-infinity') AND r.dismissed_at IS NULL
 ), page AS (SELECT * FROM events ORDER BY created_at DESC,event_id DESC LIMIT 100)
 SELECT jsonb_build_object('owner',actor,'testOnly',false,
 'unreadCount',(SELECT count(*) FROM events WHERE NOT is_read),
 'items',coalesce((SELECT jsonb_agg(jsonb_build_object('id',event_id,'type',CASE WHEN kind='support_ack' THEN 'order' ELSE kind END,'createdAt',floor(extract(epoch FROM created_at)*1000)::bigint,'isRead',is_read,'link',link,
 'title',CASE kind WHEN 'chat' THEN 'ข้อความใหม่จากร้านค้า' WHEN 'support_ack' THEN 'ร้านค้ารับทราบคำขอแล้ว' ELSE 'อัปเดตคำสั่งซื้อทดสอบ' END,
 'message',CASE kind WHEN 'chat' THEN 'มีข้อความใหม่ในกล่องข้อความของคุณ' WHEN 'support_ack' THEN 'ร้านค้ารับทราบคำขอหลังการขายแล้ว แต่ยังไม่ได้ยกเลิกคำสั่งซื้อหรือคืนเงิน' ELSE 'สถานะคำสั่งซื้อใน Stripe Sandbox มีการอัปเดต' END)
 ORDER BY created_at DESC,event_id DESC) FROM page),'[]'::jsonb)) INTO answer;
 RETURN answer;
END $$;

CREATE OR REPLACE FUNCTION velnox_marketplace_auth.seller_notification_events(actor uuid,expected_shop uuid)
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
 UNION ALL
 SELECT substring(encode(public.digest('seller-notification:support:'||e.id::text,'sha256'),'hex'),1,32)::uuid,
 'support'::text,e.occurred_at,'order:'||o.id::text,e.operation
 FROM velnox_marketplace_auth.primary_order_rows(actor,'seller-web') o
 JOIN velnox_marketplace_auth.primary_order_support_requests r ON r.order_id=o.id
 JOIN velnox_marketplace_auth.primary_order_support_events e ON e.request_id=r.id
 WHERE o.shop_id=expected_shop AND e.operation IN ('request','withdraw') AND e.actor_surface IN ('web','mobile')
 AND e.actor_user_id=o.user_id AND e.occurred_at>=statement_timestamp()-interval '90 days'
$$;

CREATE OR REPLACE FUNCTION velnox_marketplace_auth.seller_notifications_list(token_digest text,expected_shop uuid)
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
 'items',coalesce((SELECT jsonb_agg(jsonb_build_object('id',event_id,'type',CASE WHEN kind='support' THEN 'order' ELSE kind END,'createdAt',floor(extract(epoch FROM created_at)*1000)::bigint,'isRead',is_read,'link',link,
 'title',CASE kind WHEN 'chat' THEN 'ข้อความใหม่จากผู้ซื้อ' WHEN 'product' THEN 'ผลตรวจสอบสินค้า' WHEN 'support' THEN CASE event_status WHEN 'request' THEN 'คำขอหลังการขายใหม่' ELSE 'ผู้ซื้อถอนคำขอแล้ว' END ELSE 'อัปเดตคำสั่งซื้อทดสอบ' END,
 'message',CASE kind WHEN 'chat' THEN 'มีข้อความใหม่จากผู้ซื้อ' WHEN 'product' THEN CASE event_status WHEN 'published' THEN 'สินค้าได้รับอนุมัติให้เผยแพร่' ELSE 'สินค้าไม่ได้รับอนุมัติให้เผยแพร่' END WHEN 'support' THEN CASE event_status WHEN 'request' THEN 'ผู้ซื้อส่งคำขอหลังการขาย โปรดตรวจสอบรายละเอียดคำสั่งซื้อ' ELSE 'ผู้ซื้อถอนคำขอหลังการขายแล้ว ไม่มีการคืนเงินหรือเปลี่ยนสถานะคำสั่งซื้อ' END ELSE 'สถานะคำสั่งซื้อใน Stripe Sandbox มีการอัปเดต' END)
 ORDER BY created_at DESC,event_id DESC) FROM page),'[]'::jsonb)) INTO answer;
 RETURN answer;
END $$;
