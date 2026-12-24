-- Canonical private text conversations only. No legacy chat, company, attachments,
-- notification/push, provider, or direct-table permission is opened here.
CREATE TABLE velnox_marketplace_auth.primary_chat_threads (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 buyer_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 seller_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 last_message_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(buyer_id,shop_id,seller_user_id),
 CHECK(buyer_id<>seller_user_id)
);
CREATE INDEX primary_chat_buyer_page ON velnox_marketplace_auth.primary_chat_threads(buyer_id,last_message_at DESC,id DESC);
CREATE INDEX primary_chat_seller_page ON velnox_marketplace_auth.primary_chat_threads(seller_user_id,last_message_at DESC,id DESC);
CREATE TABLE velnox_marketplace_auth.primary_chat_messages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 thread_id uuid NOT NULL REFERENCES velnox_marketplace_auth.primary_chat_threads(id) ON DELETE RESTRICT,
 sender_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 sender_surface text NOT NULL CHECK(sender_surface IN ('buyer','seller')),
 client_id uuid NOT NULL,
 body text NOT NULL CHECK(char_length(btrim(body)) BETWEEN 1 AND 4000 AND octet_length(body)<=16000),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(thread_id,sender_id,client_id)
);
CREATE INDEX primary_chat_message_page ON velnox_marketplace_auth.primary_chat_messages(thread_id,created_at DESC,id DESC);
CREATE INDEX primary_chat_sender_rate ON velnox_marketplace_auth.primary_chat_messages(sender_id,created_at DESC);
CREATE TABLE velnox_marketplace_auth.primary_chat_rate_guard (
 user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE RESTRICT
);
REVOKE ALL ON velnox_marketplace_auth.primary_chat_threads,velnox_marketplace_auth.primary_chat_messages,velnox_marketplace_auth.primary_chat_rate_guard FROM PUBLIC;

CREATE FUNCTION velnox_marketplace_auth.primary_chat_actor(p_token text,p_surface text)
RETURNS uuid LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT p.user_id FROM velnox_marketplace_auth.principal(p_token,p_surface) p
 WHERE p_surface IN ('web','mobile','seller-web') AND public.center_primary_real_email(p.email)
$$;
-- Current shop ownership and active verified seller are required every time,
-- including historical conversations. Never transfer a former seller's chat.
CREATE FUNCTION velnox_marketplace_auth.primary_chat_eligible(p_actor uuid,p_surface text,p_thread uuid)
RETURNS velnox_marketplace_auth.primary_chat_threads LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT t FROM velnox_marketplace_auth.primary_chat_threads t
 JOIN public.shops sh ON sh.id=t.shop_id AND sh.status='active'
 JOIN public.sellers s ON s.id=sh.seller_id AND s.user_id=t.seller_user_id AND s.verification_status='verified'
 JOIN public.users bu ON bu.id=t.buyer_id AND bu.status='active' AND bu.role IN ('customer','seller')
 JOIN velnox_marketplace_auth.credentials bc ON bc.user_id=bu.id
 JOIN public.users se ON se.id=t.seller_user_id AND se.status='active' AND se.role IN ('customer','seller')
 JOIN velnox_marketplace_auth.credentials sc ON sc.user_id=se.id
 WHERE t.id=p_thread AND public.center_primary_real_email(bu.email) AND public.center_primary_real_email(se.email)
 AND ((p_surface IN ('web','mobile') AND t.buyer_id=p_actor) OR (p_surface='seller-web' AND t.seller_user_id=p_actor))
$$;
CREATE FUNCTION velnox_marketplace_auth.primary_chat_lock_actor(p_actor uuid)
RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 INSERT INTO velnox_marketplace_auth.primary_chat_rate_guard(user_id) VALUES(p_actor) ON CONFLICT DO NOTHING;
 PERFORM 1 FROM velnox_marketplace_auth.primary_chat_rate_guard WHERE user_id=p_actor FOR UPDATE;
END $$;
CREATE FUNCTION velnox_marketplace_auth.primary_chat_thread_json(t velnox_marketplace_auth.primary_chat_threads,p_surface text)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('id',t.id,'shopId',t.shop_id,'shopName',sh.name,
  'counterpartyName',CASE WHEN p_surface='seller-web' THEN bu.name ELSE sh.name END,
  'lastMessageAt',t.last_message_at)
 FROM public.shops sh JOIN public.users bu ON bu.id=t.buyer_id WHERE sh.id=t.shop_id
$$;
CREATE FUNCTION velnox_marketplace_auth.primary_chat_message_json(m velnox_marketplace_auth.primary_chat_messages,p_actor uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('id',m.id,'threadId',m.thread_id,'clientId',CASE WHEN m.sender_id=p_actor THEN m.client_id ELSE NULL END,
 'senderRole',m.sender_surface,'own',m.sender_id=p_actor,'body',m.body,'createdAt',m.created_at)
$$;

CREATE FUNCTION velnox_marketplace_auth.primary_chat_start(p_token text,p_surface text,p_shop uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; seller_user uuid; t velnox_marketplace_auth.primary_chat_threads;
BEGIN
 IF p_surface NOT IN ('web','mobile') OR p_shop IS NULL THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 actor:=velnox_marketplace_auth.primary_chat_actor(p_token,p_surface);
 IF actor IS NULL THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 PERFORM velnox_marketplace_auth.primary_chat_lock_actor(actor);
 SELECT se.user_id INTO seller_user FROM public.shops sh
 JOIN public.sellers se ON se.id=sh.seller_id AND se.verification_status='verified'
 JOIN public.users u ON u.id=se.user_id AND u.status='active' AND u.role IN ('customer','seller')
 JOIN velnox_marketplace_auth.credentials c ON c.user_id=u.id
 WHERE sh.id=p_shop AND sh.status='active' AND u.id<>actor AND public.center_primary_real_email(u.email)
 FOR SHARE OF sh,se,u,c;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 IF velnox_marketplace_auth.primary_chat_actor(p_token,p_surface) IS DISTINCT FROM actor THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 SELECT * INTO t FROM velnox_marketplace_auth.primary_chat_threads
 WHERE buyer_id=actor AND shop_id=p_shop AND seller_user_id=seller_user;
 IF FOUND THEN RETURN jsonb_build_object('thread',velnox_marketplace_auth.primary_chat_thread_json(t,p_surface)); END IF;
 IF (SELECT count(*) FROM velnox_marketplace_auth.primary_chat_threads WHERE buyer_id=actor AND created_at>clock_timestamp()-interval '1 day')>=20 THEN RETURN jsonb_build_object('error','RATE_LIMITED'); END IF;
 -- Revalidate the session after waiting on locks.
 IF velnox_marketplace_auth.primary_chat_actor(p_token,p_surface) IS DISTINCT FROM actor THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 INSERT INTO velnox_marketplace_auth.primary_chat_threads(buyer_id,seller_user_id,shop_id)
 VALUES(actor,seller_user,p_shop) RETURNING * INTO t;
 RETURN jsonb_build_object('thread',velnox_marketplace_auth.primary_chat_thread_json(t,p_surface));
END $$;

CREATE FUNCTION velnox_marketplace_auth.primary_chat_list(p_token text,p_surface text,p_cursor uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; anchor velnox_marketplace_auth.primary_chat_threads; result jsonb; next_id uuid;
BEGIN
 actor:=velnox_marketplace_auth.primary_chat_actor(p_token,p_surface);
 IF actor IS NULL THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 IF p_cursor IS NOT NULL THEN
  anchor:=velnox_marketplace_auth.primary_chat_eligible(actor,p_surface,p_cursor);
  IF anchor.id IS NULL THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 END IF;
 WITH page AS (
  SELECT t.* FROM velnox_marketplace_auth.primary_chat_threads t
  WHERE ((p_surface IN ('web','mobile') AND t.buyer_id=actor) OR (p_surface='seller-web' AND t.seller_user_id=actor))
   AND (velnox_marketplace_auth.primary_chat_eligible(actor,p_surface,t.id)).id IS NOT NULL
   AND (p_cursor IS NULL OR (t.last_message_at,t.id)<(anchor.last_message_at,anchor.id))
  ORDER BY t.last_message_at DESC,t.id DESC LIMIT 31
 ), ranked AS (
  SELECT p.id,velnox_marketplace_auth.primary_chat_thread_json(p::velnox_marketplace_auth.primary_chat_threads,p_surface) item,
    row_number() OVER (ORDER BY p.last_message_at DESC,p.id DESC) n FROM page p
 )
 SELECT coalesce(jsonb_agg(item ORDER BY n) FILTER(WHERE n<=30),'[]'::jsonb),
  (array_agg(id ORDER BY n) FILTER(WHERE n=30 AND (SELECT count(*) FROM page)>30))[1]
 INTO result,next_id FROM ranked;
 RETURN jsonb_build_object('items',result,'nextCursor',next_id);
END $$;

CREATE FUNCTION velnox_marketplace_auth.primary_chat_read(p_token text,p_surface text,p_thread uuid,p_cursor uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; t velnox_marketplace_auth.primary_chat_threads; anchor velnox_marketplace_auth.primary_chat_messages; result jsonb; next_id uuid;
BEGIN
 actor:=velnox_marketplace_auth.primary_chat_actor(p_token,p_surface);
 IF actor IS NULL THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 t:=velnox_marketplace_auth.primary_chat_eligible(actor,p_surface,p_thread);
 IF t.id IS NULL THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 IF p_cursor IS NOT NULL THEN
  SELECT * INTO anchor FROM velnox_marketplace_auth.primary_chat_messages WHERE id=p_cursor AND thread_id=t.id;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 END IF;
 WITH page AS (
 SELECT m.* FROM velnox_marketplace_auth.primary_chat_messages m WHERE m.thread_id=t.id
 AND (p_cursor IS NULL OR (m.created_at,m.id)<(anchor.created_at,anchor.id))
 ORDER BY m.created_at DESC,m.id DESC LIMIT 51
 ), ranked AS (
 SELECT p.id,velnox_marketplace_auth.primary_chat_message_json(p::velnox_marketplace_auth.primary_chat_messages,actor) item,
 row_number() OVER (ORDER BY p.created_at DESC,p.id DESC) n FROM page p
 )
 SELECT coalesce(jsonb_agg(item ORDER BY n) FILTER(WHERE n<=50),'[]'::jsonb),
 (array_agg(id ORDER BY n) FILTER(WHERE n=50 AND (SELECT count(*) FROM page)>50))[1]
 INTO result,next_id FROM ranked;
 RETURN jsonb_build_object('thread',velnox_marketplace_auth.primary_chat_thread_json(t,p_surface),'items',result,'nextCursor',next_id);
END $$;

CREATE FUNCTION velnox_marketplace_auth.primary_chat_send(p_token text,p_surface text,p_thread uuid,p_client uuid,p_body text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; t velnox_marketplace_auth.primary_chat_threads; m velnox_marketplace_auth.primary_chat_messages; clean text;
BEGIN
 actor:=velnox_marketplace_auth.primary_chat_actor(p_token,p_surface);
 IF actor IS NULL THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 clean:=btrim(p_body);
 IF p_client IS NULL OR clean IS NULL OR char_length(clean) NOT BETWEEN 1 AND 4000 OR octet_length(clean)>16000 THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 t:=velnox_marketplace_auth.primary_chat_eligible(actor,p_surface,p_thread);
 IF t.id IS NULL THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 PERFORM velnox_marketplace_auth.primary_chat_lock_actor(actor);
 -- Thread and shop row locks serialize send with other writers and ownership updates.
 PERFORM 1 FROM velnox_marketplace_auth.primary_chat_threads th
 JOIN public.shops sh ON sh.id=th.shop_id JOIN public.sellers se ON se.id=sh.seller_id
 JOIN public.users bu ON bu.id=th.buyer_id JOIN public.users su ON su.id=th.seller_user_id
 WHERE th.id=t.id FOR UPDATE OF th FOR SHARE OF sh,se,bu,su;
 IF velnox_marketplace_auth.primary_chat_actor(p_token,p_surface) IS DISTINCT FROM actor THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 t:=velnox_marketplace_auth.primary_chat_eligible(actor,p_surface,p_thread);
 IF t.id IS NULL THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 SELECT * INTO m FROM velnox_marketplace_auth.primary_chat_messages WHERE thread_id=t.id AND sender_id=actor AND client_id=p_client;
 IF FOUND THEN
  IF m.body IS DISTINCT FROM clean THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  RETURN jsonb_build_object('message',velnox_marketplace_auth.primary_chat_message_json(m,actor));
 END IF;
 IF (SELECT count(*) FROM velnox_marketplace_auth.primary_chat_messages WHERE sender_id=actor AND created_at>clock_timestamp()-interval '1 minute')>=20
 OR (SELECT count(*) FROM velnox_marketplace_auth.primary_chat_messages WHERE sender_id=actor AND created_at>clock_timestamp()-interval '1 day')>=300
 THEN RETURN jsonb_build_object('error','RATE_LIMITED'); END IF;
 INSERT INTO velnox_marketplace_auth.primary_chat_messages(thread_id,sender_id,sender_surface,client_id,body)
 VALUES(t.id,actor,CASE WHEN p_surface='seller-web' THEN 'seller' ELSE 'buyer' END,p_client,clean) RETURNING * INTO m;
 UPDATE velnox_marketplace_auth.primary_chat_threads SET last_message_at=m.created_at WHERE id=t.id;
 RETURN jsonb_build_object('message',velnox_marketplace_auth.primary_chat_message_json(m,actor));
END $$;

-- Surface-specific wrappers: grants to buyer runtime cannot reach seller methods.
CREATE FUNCTION velnox_marketplace_auth.primary_chat_buyer_list(p_token text,p_surface text,p_cursor uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT CASE WHEN p_surface IN ('web','mobile') THEN velnox_marketplace_auth.primary_chat_list(p_token,p_surface,p_cursor) ELSE jsonb_build_object('error','FORBIDDEN') END
$$;
CREATE FUNCTION velnox_marketplace_auth.primary_chat_buyer_read(p_token text,p_surface text,p_thread uuid,p_cursor uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT CASE WHEN p_surface IN ('web','mobile') THEN velnox_marketplace_auth.primary_chat_read(p_token,p_surface,p_thread,p_cursor) ELSE jsonb_build_object('error','FORBIDDEN') END
$$;
CREATE FUNCTION velnox_marketplace_auth.primary_chat_buyer_send(p_token text,p_surface text,p_thread uuid,p_client uuid,p_body text)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT CASE WHEN p_surface IN ('web','mobile') THEN velnox_marketplace_auth.primary_chat_send(p_token,p_surface,p_thread,p_client,p_body) ELSE jsonb_build_object('error','FORBIDDEN') END
$$;
CREATE FUNCTION velnox_marketplace_auth.primary_chat_seller_list(p_token text,p_cursor uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT velnox_marketplace_auth.primary_chat_list(p_token,'seller-web',p_cursor)
$$;
CREATE FUNCTION velnox_marketplace_auth.primary_chat_seller_read(p_token text,p_thread uuid,p_cursor uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT velnox_marketplace_auth.primary_chat_read(p_token,'seller-web',p_thread,p_cursor)
$$;
CREATE FUNCTION velnox_marketplace_auth.primary_chat_seller_send(p_token text,p_thread uuid,p_client uuid,p_body text)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT velnox_marketplace_auth.primary_chat_send(p_token,'seller-web',p_thread,p_client,p_body)
$$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.primary_chat_actor(text,text),
 velnox_marketplace_auth.primary_chat_eligible(uuid,text,uuid),velnox_marketplace_auth.primary_chat_lock_actor(uuid),
 velnox_marketplace_auth.primary_chat_thread_json(velnox_marketplace_auth.primary_chat_threads,text),
 velnox_marketplace_auth.primary_chat_message_json(velnox_marketplace_auth.primary_chat_messages,uuid),
 velnox_marketplace_auth.primary_chat_start(text,text,uuid),velnox_marketplace_auth.primary_chat_list(text,text,uuid),
 velnox_marketplace_auth.primary_chat_read(text,text,uuid,uuid),velnox_marketplace_auth.primary_chat_send(text,text,uuid,uuid,text),
 velnox_marketplace_auth.primary_chat_buyer_list(text,text,uuid),velnox_marketplace_auth.primary_chat_buyer_read(text,text,uuid,uuid),
 velnox_marketplace_auth.primary_chat_buyer_send(text,text,uuid,uuid,text),
 velnox_marketplace_auth.primary_chat_seller_list(text,uuid),velnox_marketplace_auth.primary_chat_seller_read(text,uuid,uuid),
 velnox_marketplace_auth.primary_chat_seller_send(text,uuid,uuid,text) FROM PUBLIC;
