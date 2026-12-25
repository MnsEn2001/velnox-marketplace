-- Primary customer support tickets; no fabricated phone/email or payment actions.
-- Only the customer and an eligible Center MFA operator can access ticket content.
CREATE TABLE velnox_marketplace_auth.primary_customer_support (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 client_id uuid NOT NULL,
 category text NOT NULL CHECK(category IN ('account','shopping','payment','delivery','other')),
 description text NOT NULL CHECK(char_length(description) BETWEEN 10 AND 500 AND description=btrim(description) AND description !~ '[[:cntrl:]]'),
 state text NOT NULL DEFAULT 'open' CHECK(state IN ('open','acknowledged','withdrawn','closed')),
 response text CHECK(response IS NULL OR (char_length(response) BETWEEN 1 AND 500 AND response=btrim(response) AND response !~ '[[:cntrl:]]')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(user_id,client_id)
);
CREATE INDEX primary_customer_support_owner_idx ON velnox_marketplace_auth.primary_customer_support(user_id,created_at DESC,id DESC);
CREATE INDEX primary_customer_support_queue_idx ON velnox_marketplace_auth.primary_customer_support(updated_at DESC,id DESC);
CREATE TABLE velnox_marketplace_auth.primary_customer_support_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 ticket_id uuid NOT NULL REFERENCES velnox_marketplace_auth.primary_customer_support(id) ON DELETE RESTRICT,
 actor_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 action text NOT NULL CHECK(action IN ('submit','withdraw','acknowledge','close')),
 happened_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON TABLE velnox_marketplace_auth.primary_customer_support,velnox_marketplace_auth.primary_customer_support_events FROM PUBLIC;

CREATE FUNCTION velnox_marketplace_auth.customer_support(p_digest text,p_surface text,p_owner uuid,p_action text,p_ticket uuid,p_client uuid,p_category text,p_description text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; ticket velnox_marketplace_auth.primary_customer_support; result jsonb;
BEGIN
 IF p_digest IS NULL OR p_digest !~ '^[0-9a-f]{64}$' OR p_surface IS NULL OR p_surface NOT IN ('web','mobile')
 OR p_owner IS NULL OR p_action IS NULL OR p_action NOT IN ('list','submit','withdraw')
 OR (p_action='list' AND (p_ticket IS NOT NULL OR p_client IS NOT NULL OR p_category IS NOT NULL OR p_description IS NOT NULL))
 OR (p_action='submit' AND (p_ticket IS NOT NULL OR p_client IS NULL OR p_category IS NULL OR p_category NOT IN ('account','shopping','payment','delivery','other')
 OR p_description IS NULL OR char_length(p_description) NOT BETWEEN 10 AND 500 OR p_description<>btrim(p_description) OR p_description ~ '[[:cntrl:]]'))
 OR (p_action='withdraw' AND (p_ticket IS NULL OR p_client IS NOT NULL OR p_category IS NOT NULL OR p_description IS NOT NULL))
 THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 SELECT p.user_id INTO actor FROM velnox_marketplace_auth.principal(p_digest,p_surface) p;
 IF actor IS NULL THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 IF actor IS DISTINCT FROM p_owner THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 IF p_action<>'list' THEN
  -- Lock the current owner before session, so concurrent submits share one quota.
  PERFORM 1 FROM public.users WHERE id=actor AND status='active' AND role IN ('customer','seller') FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
  PERFORM 1 FROM velnox_marketplace_auth.sessions WHERE user_id=actor AND surface=p_surface AND token_hash=p_digest AND expires_at>clock_timestamp() FOR SHARE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 END IF;
 IF p_action='submit' THEN
  SELECT * INTO ticket FROM velnox_marketplace_auth.primary_customer_support WHERE user_id=actor AND client_id=p_client FOR UPDATE;
  IF FOUND THEN
   IF ticket.category<>p_category OR ticket.description<>p_description THEN RETURN jsonb_build_object('error','REQUEST_CHANGED'); END IF;
  ELSE
   IF (SELECT count(*) FROM velnox_marketplace_auth.primary_customer_support WHERE user_id=actor AND created_at>clock_timestamp()-interval '24 hours')>=5
   OR (SELECT count(*) FROM velnox_marketplace_auth.primary_customer_support WHERE user_id=actor AND state IN ('open','acknowledged'))>=3
   THEN RETURN jsonb_build_object('error','RATE_LIMITED'); END IF;
   INSERT INTO velnox_marketplace_auth.primary_customer_support(user_id,client_id,category,description)
    VALUES(actor,p_client,p_category,p_description) RETURNING * INTO ticket;
   INSERT INTO velnox_marketplace_auth.primary_customer_support_events(ticket_id,actor_id,action) VALUES(ticket.id,actor,'submit');
  END IF;
 ELSIF p_action='withdraw' THEN
  SELECT * INTO ticket FROM velnox_marketplace_auth.primary_customer_support WHERE user_id=actor AND id=p_ticket FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
  IF ticket.state='closed' THEN RETURN jsonb_build_object('error','REQUEST_CHANGED'); END IF;
  IF ticket.state<>'withdrawn' THEN
   UPDATE velnox_marketplace_auth.primary_customer_support SET state='withdrawn',updated_at=clock_timestamp() WHERE id=ticket.id;
   INSERT INTO velnox_marketplace_auth.primary_customer_support_events(ticket_id,actor_id,action) VALUES(ticket.id,actor,'withdraw');
  END IF;
 END IF;
 SELECT jsonb_build_object('owner',actor,'items',coalesce(jsonb_agg(jsonb_build_object(
  'id',q.id,'category',q.category,'description',q.description,'state',q.state,'response',q.response,'createdAt',q.created_at,'updatedAt',q.updated_at)
  ORDER BY q.created_at DESC,q.id DESC),'[]'::jsonb)) INTO result
 FROM (SELECT * FROM velnox_marketplace_auth.primary_customer_support WHERE user_id=actor ORDER BY created_at DESC,id DESC LIMIT 30) q;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.customer_support(text,text,uuid,text,uuid,uuid,text,text) FROM PUBLIC;

-- Center queue does not list customer identifiers or free-form descriptions;
-- the operator requests one ticket by ID before its restricted content is returned.
CREATE FUNCTION public.center_primary_customer_support(p_marker text,p_digest text,p_actor uuid,p_action text,p_ticket uuid,p_response text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; ticket velnox_marketplace_auth.primary_customer_support; result jsonb;
BEGIN
 actor:=public.center_primary_operator_actor(p_marker,p_digest);
 IF actor IS NULL OR actor IS DISTINCT FROM p_actor THEN RETURN NULL; END IF;
 IF p_action IS NULL OR p_action NOT IN ('list','detail','acknowledge','close')
 OR (p_action='list' AND (p_ticket IS NOT NULL OR p_response IS NOT NULL))
 OR (p_action='detail' AND (p_ticket IS NULL OR p_response IS NOT NULL))
 OR (p_action IN ('acknowledge','close') AND (p_ticket IS NULL OR p_response IS NULL OR char_length(p_response) NOT BETWEEN 1 AND 500 OR p_response<>btrim(p_response) OR p_response ~ '[[:cntrl:]]'))
 THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 IF p_action='list' THEN
  SELECT jsonb_build_object('actorId',actor,'scope','primary_marketplace','items',coalesce(jsonb_agg(
   jsonb_build_object('id',q.id,'category',q.category,'state',q.state,'createdAt',q.created_at,'updatedAt',q.updated_at)
   ORDER BY q.updated_at DESC,q.id DESC),'[]'::jsonb)) INTO result
  FROM (SELECT id,category,state,created_at,updated_at FROM velnox_marketplace_auth.primary_customer_support ORDER BY updated_at DESC,id DESC LIMIT 100) q;
  RETURN result;
 END IF;
 SELECT * INTO ticket FROM velnox_marketplace_auth.primary_customer_support WHERE id=p_ticket FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 IF p_action IN ('acknowledge','close') THEN
  IF ticket.state IN ('withdrawn','closed') OR (p_action='acknowledge' AND ticket.state<>'open')
  THEN RETURN jsonb_build_object('error','REQUEST_CHANGED'); END IF;
  UPDATE velnox_marketplace_auth.primary_customer_support SET state=CASE WHEN p_action='acknowledge' THEN 'acknowledged' ELSE 'closed' END,
   response=p_response,updated_at=clock_timestamp() WHERE id=ticket.id RETURNING * INTO ticket;
  INSERT INTO velnox_marketplace_auth.primary_customer_support_events(ticket_id,actor_id,action) VALUES(ticket.id,actor,p_action);
 END IF;
 RETURN jsonb_build_object('actorId',actor,'scope','primary_marketplace','ticket',jsonb_build_object(
 'id',ticket.id,'category',ticket.category,'description',ticket.description,'state',ticket.state,'response',ticket.response,'createdAt',ticket.created_at,'updatedAt',ticket.updated_at));
END $$;
REVOKE ALL ON FUNCTION public.center_primary_customer_support(text,text,uuid,text,uuid,text) FROM PUBLIC;
