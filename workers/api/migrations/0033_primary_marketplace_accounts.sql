-- Primary marketplace identities, not a second marketplace. Only the credential
-- and opaque session transport are isolated from legacy authentication.
-- Sandbox is a payment property, never a user/shop property.
CREATE SCHEMA velnox_marketplace_auth;
REVOKE ALL ON SCHEMA velnox_marketplace_auth FROM PUBLIC;
CREATE TABLE velnox_marketplace_auth.credentials (
  user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE RESTRICT,
  password_hash text NOT NULL CHECK(password_hash ~ '^\$velnox-bcrypt12-hmac-v1\$\$2a\$12\$[./A-Za-z0-9]{53}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE velnox_marketplace_auth.sessions (
  token_hash text PRIMARY KEY CHECK(token_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid NOT NULL REFERENCES velnox_marketplace_auth.credentials(user_id) ON DELETE RESTRICT,
  surface text NOT NULL CHECK(surface IN ('web','mobile','seller-web')),
  expires_at timestamptz NOT NULL DEFAULT (statement_timestamp()+interval '1 day')
);
CREATE INDEX marketplace_sessions_expiry ON velnox_marketplace_auth.sessions(expires_at);
REVOKE ALL ON ALL TABLES IN SCHEMA velnox_marketplace_auth FROM PUBLIC;

CREATE FUNCTION velnox_marketplace_auth.register_buyer(p_email text,p_name text,p_hash text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE uid uuid;
BEGIN
  IF p_email IS NULL OR p_email<>lower(btrim(p_email)) OR length(p_email)>254 OR p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
     OR p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 100
     OR p_hash IS NULL OR p_hash !~ '^\$velnox-bcrypt12-hmac-v1\$\$2a\$12\$[./A-Za-z0-9]{53}$'
  THEN RAISE EXCEPTION 'invalid registration' USING ERRCODE='22023'; END IF;
  -- Never claim, modify, link, or reset an existing email or verified identity.
  -- Leave existing provisional accounts untouched pending explicit password-authenticated migration.
  IF EXISTS(SELECT 1 FROM velnox_provisional.accounts WHERE email=p_email AND expires_at>statement_timestamp())
  THEN RETURN NULL; END IF;
  INSERT INTO public.users(email,name,role,email_verified_at,password_hash)
  VALUES(p_email,btrim(p_name),'customer',NULL,NULL) ON CONFLICT DO NOTHING RETURNING id INTO uid;
  IF uid IS NULL THEN RETURN NULL; END IF;
  INSERT INTO velnox_marketplace_auth.credentials(user_id,password_hash) VALUES(uid,p_hash);
  RETURN uid;
END;
$fn$;
CREATE FUNCTION velnox_marketplace_auth.password_lookup(p_email text)
RETURNS TABLE(user_id uuid,password_hash text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
  SELECT u.id,a.password_hash FROM public.users u JOIN velnox_marketplace_auth.credentials a ON a.user_id=u.id
  WHERE lower(u.email)=p_email AND u.role IN ('customer','seller') AND u.status='active'
$fn$;
CREATE FUNCTION velnox_marketplace_auth.issue_session(p_user uuid,p_hash text,p_token text,p_surface text) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
  WITH issued AS (
    INSERT INTO velnox_marketplace_auth.sessions(token_hash,user_id,surface)
    SELECT p_token,u.id,p_surface FROM public.users u JOIN velnox_marketplace_auth.credentials a ON a.user_id=u.id
    WHERE u.id=p_user AND a.password_hash=p_hash AND u.status='active' AND u.role IN ('customer','seller')
      AND p_surface IN ('web','mobile','seller-web')
      AND (p_surface<>'seller-web' OR EXISTS(SELECT 1 FROM public.sellers e JOIN public.shops s ON s.seller_id=e.id WHERE e.user_id=u.id AND s.status='active'))
    RETURNING 1
  ) SELECT EXISTS(SELECT 1 FROM issued)
$fn$;
CREATE FUNCTION velnox_marketplace_auth.principal(p_token text,p_surface text)
RETURNS TABLE(user_id uuid,email text,name text,email_verified boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
  SELECT u.id,u.email,u.name,u.email_verified_at IS NOT NULL
  FROM velnox_marketplace_auth.sessions s JOIN public.users u ON u.id=s.user_id
  WHERE s.token_hash=p_token AND s.surface=p_surface AND s.expires_at>statement_timestamp()
    AND u.status='active' AND u.role IN ('customer','seller')
    AND (s.surface<>'seller-web' OR EXISTS(SELECT 1 FROM public.sellers e JOIN public.shops sh ON sh.seller_id=e.id WHERE e.user_id=u.id AND sh.status='active'))
$fn$;
CREATE FUNCTION velnox_marketplace_auth.revoke_session(p_token text,p_surface text) RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
  DELETE FROM velnox_marketplace_auth.sessions WHERE token_hash=p_token AND surface=p_surface
$fn$;

-- One normal seller record and one normal shop for the authenticated customer.
-- Unverified is not promoted to KYC-approved and no paid-out balance is granted.
CREATE FUNCTION velnox_marketplace_auth.enroll_shop(p_token text,p_name text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE uid uuid; sid uuid; shopid uuid; result jsonb;
BEGIN
  IF p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 2 AND 80 OR p_name ~ '[[:cntrl:]]'
  THEN RAISE EXCEPTION 'invalid shop name' USING ERRCODE='22023'; END IF;
  SELECT p.user_id INTO uid FROM velnox_marketplace_auth.principal(p_token,'web') p;
  IF uid IS NULL THEN RETURN NULL; END IF;
  PERFORM 1 FROM public.users WHERE id=uid AND status='active' AND role IN ('customer','seller') FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT e.id INTO sid FROM public.sellers e WHERE e.user_id=uid;
  IF sid IS NULL THEN
    INSERT INTO public.sellers(user_id,business_name,business_type,verification_status)
    VALUES(uid,btrim(p_name),'individual','unverified') RETURNING id INTO sid;
  END IF;
  SELECT s.id INTO shopid FROM public.shops s WHERE s.seller_id=sid ORDER BY s.created_at,s.id LIMIT 1;
  IF shopid IS NULL THEN
    shopid:=gen_random_uuid();
    INSERT INTO public.shops(id,seller_id,name,slug,status)
      VALUES(shopid,sid,btrim(p_name),'shop-'||shopid::text,'active');
  END IF;
  SELECT jsonb_build_object('id',s.id,'name',s.name,'verificationStatus',e.verification_status,'status',s.status)
  INTO result FROM public.shops s JOIN public.sellers e ON e.id=s.seller_id WHERE s.id=shopid AND e.user_id=uid;
  RETURN result;
END;
$fn$;
CREATE FUNCTION velnox_marketplace_auth.my_shop(p_token text,p_surface text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
  SELECT jsonb_build_object('id',s.id,'name',s.name,'verificationStatus',e.verification_status,'status',s.status)
  FROM velnox_marketplace_auth.principal(p_token,p_surface) p
  JOIN public.sellers e ON e.user_id=p.user_id JOIN public.shops s ON s.seller_id=e.id
  WHERE p_surface IN ('web','seller-web') ORDER BY s.created_at,s.id LIMIT 1
$fn$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA velnox_marketplace_auth FROM PUBLIC;
