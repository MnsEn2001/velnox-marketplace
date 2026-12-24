-- Real in-app activity from canonical buyer chat and Sandbox-classified orders.
-- No copies of chat text, address, payment data or synthetic notification rows.
CREATE TABLE velnox_marketplace_auth.buyer_notification_state(
 buyer_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE RESTRICT,
 read_before timestamptz NOT NULL DEFAULT '-infinity',
 dismissed_before timestamptz NOT NULL DEFAULT '-infinity'
);
CREATE TABLE velnox_marketplace_auth.buyer_notification_reads(
 buyer_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 event_id uuid NOT NULL,
 read_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 dismissed_at timestamptz,
 PRIMARY KEY(buyer_id,event_id)
);
REVOKE ALL ON velnox_marketplace_auth.buyer_notification_state,velnox_marketplace_auth.buyer_notification_reads FROM PUBLIC;

-- Event identifiers derive only from server-generated source UUIDs and canonical
-- state. Hashing is namespacing, not authorization; every action checks actor.
CREATE FUNCTION velnox_marketplace_auth.buyer_notification_events(actor uuid,surface text)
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
$$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.buyer_notification_events(uuid,text) FROM PUBLIC;

CREATE FUNCTION velnox_marketplace_auth.buyer_notifications_list(token_digest text,surface text,expected_owner uuid)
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
 'items',coalesce((SELECT jsonb_agg(jsonb_build_object('id',event_id,'type',kind,'createdAt',floor(extract(epoch FROM created_at)*1000)::bigint,'isRead',is_read,'link',link,
 'title',CASE kind WHEN 'chat' THEN 'ข้อความใหม่จากร้านค้า' ELSE 'อัปเดตคำสั่งซื้อทดสอบ' END,
 'message',CASE kind WHEN 'chat' THEN 'มีข้อความใหม่ในกล่องข้อความของคุณ' ELSE 'สถานะคำสั่งซื้อใน Stripe Sandbox มีการอัปเดต' END)
 ORDER BY created_at DESC,event_id DESC) FROM page),'[]'::jsonb)) INTO answer;
 RETURN answer;
END $$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.buyer_notifications_list(text,text,uuid) FROM PUBLIC;

CREATE FUNCTION velnox_marketplace_auth.buyer_notifications_change(token_digest text,surface text,expected_owner uuid,operation text,target_event uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid;
BEGIN
 IF surface NOT IN ('web','mobile') OR expected_owner IS NULL THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 IF operation IS NULL OR operation NOT IN ('read','dismiss','read-all','dismiss-all') OR (operation IN ('read','dismiss')) IS DISTINCT FROM (target_event IS NOT NULL) THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 SELECT p.user_id INTO actor FROM velnox_marketplace_auth.principal(token_digest,surface) p WHERE public.center_primary_real_email(p.email);
 IF actor IS NULL THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 IF actor IS DISTINCT FROM expected_owner THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 PERFORM 1 FROM velnox_marketplace_auth.sessions s JOIN public.users u ON u.id=s.user_id
 WHERE s.user_id=actor AND s.token_hash=token_digest AND s.surface=buyer_notifications_change.surface AND s.expires_at>clock_timestamp()
 AND u.status='active' AND u.role IN ('customer','seller') FOR SHARE OF s,u;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM velnox_marketplace_auth.principal(token_digest,surface) p WHERE p.user_id=actor) THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 IF operation IN ('read','dismiss') THEN
  IF NOT EXISTS(SELECT 1 FROM velnox_marketplace_auth.buyer_notification_events(actor,surface) e WHERE e.event_id=target_event) THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
  INSERT INTO velnox_marketplace_auth.buyer_notification_reads(buyer_id,event_id,dismissed_at)
  VALUES(actor,target_event,CASE WHEN operation='dismiss' THEN clock_timestamp() ELSE NULL END)
  ON CONFLICT(buyer_id,event_id) DO UPDATE SET dismissed_at=coalesce(buyer_notification_reads.dismissed_at,excluded.dismissed_at);
 ELSE
  INSERT INTO velnox_marketplace_auth.buyer_notification_state(buyer_id,read_before,dismissed_before)
  VALUES(actor,clock_timestamp(),CASE WHEN operation='dismiss-all' THEN clock_timestamp() ELSE '-infinity' END)
  ON CONFLICT(buyer_id) DO UPDATE SET read_before=greatest(buyer_notification_state.read_before,excluded.read_before),dismissed_before=greatest(buyer_notification_state.dismissed_before,excluded.dismissed_before);
 END IF;
 RETURN jsonb_build_object('owner',actor,'testOnly',false,'updated',true);
END $$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.buyer_notifications_change(text,text,uuid,text,uuid) FROM PUBLIC;
