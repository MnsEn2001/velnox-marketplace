-- Independent primary human MFA identity, intentionally empty/default-closed.
-- The QA runtime, keys, fixture credentials, sessions and marker are not reusable.
CREATE TABLE public.center_primary_environment (
 marker text PRIMARY KEY CHECK(marker ~ '^[0-9a-f]{64}$')
);
CREATE TABLE public.center_primary_operator_grants (
 user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE RESTRICT,
 enabled boolean NOT NULL DEFAULT false,
 granted_at timestamptz NOT NULL DEFAULT statement_timestamp()
);
CREATE TABLE public.center_primary_staff_credentials (
 user_id uuid PRIMARY KEY REFERENCES public.center_primary_operator_grants(user_id) ON DELETE RESTRICT,
 assigned_role text NOT NULL CHECK(assigned_role IN ('admin','owner','center_admin','center_superadmin')),
 password_hash text NOT NULL CHECK(password_hash ~ '^\$2a\$12\$[./A-Za-z0-9]{53}$'),
 totp_secret_box text NOT NULL CHECK(totp_secret_box ~ '^v1:[0-9a-f]{24}:[0-9a-f]{96}$'),
 enabled boolean NOT NULL DEFAULT false,
 credential_version bigint NOT NULL DEFAULT 1 CHECK(credential_version>0),
 last_totp_counter bigint NOT NULL DEFAULT -1 CHECK(last_totp_counter>=-1)
);
CREATE TABLE public.center_primary_staff_sessions (
 token_hash text PRIMARY KEY CHECK(token_hash ~ '^[0-9a-f]{64}$'),
 user_id uuid NOT NULL REFERENCES public.center_primary_staff_credentials(user_id) ON DELETE RESTRICT,
 assigned_role text NOT NULL CHECK(assigned_role IN ('admin','owner','center_admin','center_superadmin')),
 credential_version bigint NOT NULL,
 created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
 expires_at timestamptz NOT NULL,
 revoked_at timestamptz,
 CHECK(expires_at>created_at)
);
CREATE INDEX center_primary_staff_sessions_user ON public.center_primary_staff_sessions(user_id);
CREATE INDEX center_primary_staff_sessions_expiry ON public.center_primary_staff_sessions(expires_at);
CREATE TABLE public.center_primary_staff_challenges (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES public.center_primary_staff_credentials(user_id) ON DELETE RESTRICT,
 credential_version bigint NOT NULL,
 expires_at timestamptz NOT NULL DEFAULT (statement_timestamp()+interval '60 seconds'),
 consumed_at timestamptz
);
CREATE INDEX center_primary_staff_challenges_expiry ON public.center_primary_staff_challenges(expires_at);
CREATE TABLE public.center_primary_staff_login_windows (
 subject_hash text PRIMARY KEY CHECK(subject_hash ~ '^[0-9a-f]{64}$'),
 window_end timestamptz NOT NULL,
 hits integer NOT NULL CHECK(hits BETWEEN 1 AND 1000000)
);
CREATE INDEX center_primary_staff_login_windows_expiry ON public.center_primary_staff_login_windows(window_end);
-- New real-only reviewer grant; the prior QA-linked candidate grant table is
-- retained for compatibility but is never read or automatically carried forward.
CREATE TABLE public.center_primary_product_reviewer_grants (
 user_id uuid PRIMARY KEY REFERENCES public.center_primary_operator_grants(user_id) ON DELETE RESTRICT,
 enabled boolean NOT NULL DEFAULT false,
 granted_at timestamptz NOT NULL DEFAULT statement_timestamp()
);
REVOKE ALL ON public.center_primary_environment,public.center_primary_operator_grants,public.center_primary_staff_credentials,
 public.center_primary_staff_sessions,public.center_primary_staff_challenges,public.center_primary_staff_login_windows,
 public.center_primary_product_reviewer_grants FROM PUBLIC;

CREATE FUNCTION public.center_primary_real_email(email text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT email IS NOT NULL AND email=lower(btrim(email)) AND length(email)<=254
   AND email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
   AND email !~ '\.(invalid|test|example|localhost)$'
   AND email !~ '@(.*\.)?example\.(com|net|org)$'
$$;
REVOKE ALL ON FUNCTION public.center_primary_real_email(text) FROM PUBLIC;

-- Revocation is permanent even if user/grant/credential later restored.
CREATE FUNCTION public.center_primary_revoke_identity() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE uid uuid;
BEGIN
 IF TG_TABLE_NAME='users' THEN
   IF NEW.role IS NOT DISTINCT FROM OLD.role AND NEW.status IS NOT DISTINCT FROM OLD.status AND
      NEW.email IS NOT DISTINCT FROM OLD.email AND NEW.email_verified_at IS NOT DISTINCT FROM OLD.email_verified_at THEN RETURN NEW; END IF;
   uid:=NEW.id;
 ELSE
   IF TG_TABLE_NAME='center_primary_operator_grants' THEN
     IF NEW.enabled IS NOT DISTINCT FROM OLD.enabled THEN RETURN NEW; END IF;
   ELSIF TG_TABLE_NAME='center_primary_staff_credentials' THEN
     IF NEW.credential_version IS NOT DISTINCT FROM OLD.credential_version THEN RETURN NEW; END IF;
   ELSE RAISE EXCEPTION 'Unexpected primary identity trigger'; END IF;
   uid:=NEW.user_id;
 END IF;
 UPDATE public.center_primary_staff_sessions SET revoked_at=clock_timestamp() WHERE user_id=uid AND revoked_at IS NULL;
 UPDATE public.center_primary_staff_challenges SET consumed_at=clock_timestamp() WHERE user_id=uid AND consumed_at IS NULL;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.center_primary_revoke_identity() FROM PUBLIC;
CREATE TRIGGER center_primary_user_revoke AFTER UPDATE OF status,role,email,email_verified_at ON public.users
 FOR EACH ROW EXECUTE FUNCTION public.center_primary_revoke_identity();
CREATE TRIGGER center_primary_grant_revoke AFTER UPDATE OF enabled ON public.center_primary_operator_grants
 FOR EACH ROW EXECUTE FUNCTION public.center_primary_revoke_identity();
-- Reuse the pure credential-version trigger (identical column contract).
CREATE TRIGGER center_primary_credential_version BEFORE UPDATE ON public.center_primary_staff_credentials
 FOR EACH ROW EXECUTE FUNCTION public.center_staff_credential_version();
CREATE TRIGGER center_primary_credential_revoke AFTER UPDATE ON public.center_primary_staff_credentials
 FOR EACH ROW EXECUTE FUNCTION public.center_primary_revoke_identity();

-- Internal lock order: marker, live user, explicit operator grant, credential,
-- then session/challenge. No candidate QA marker or session is consulted.
CREATE FUNCTION public.center_primary_operator_actor(target_marker text,session_hash text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE uid uuid; live_role text; ver bigint;
BEGIN
 IF target_marker IS NULL OR target_marker !~ '^[0-9a-f]{64}$' OR session_hash IS NULL OR session_hash !~ '^[0-9a-f]{64}$' THEN RETURN NULL; END IF;
 PERFORM 1 FROM public.center_primary_environment e WHERE e.marker=target_marker FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT s.user_id INTO uid FROM public.center_primary_staff_sessions s WHERE s.token_hash=session_hash;
 IF uid IS NULL THEN RETURN NULL; END IF;
 SELECT u.role INTO live_role FROM public.users u WHERE u.id=uid AND u.status='active' AND public.center_primary_real_email(u.email)
   AND u.email_verified_at IS NOT NULL AND u.role IN ('admin','owner','center_admin','center_superadmin') FOR SHARE;
 IF live_role IS NULL THEN RETURN NULL; END IF;
 PERFORM 1 FROM public.center_primary_operator_grants g WHERE g.user_id=uid AND g.enabled FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT c.credential_version INTO ver FROM public.center_primary_staff_credentials c WHERE c.user_id=uid AND c.assigned_role=live_role AND c.enabled FOR SHARE;
 IF ver IS NULL THEN RETURN NULL; END IF;
 PERFORM 1 FROM public.center_primary_staff_sessions s WHERE s.token_hash=session_hash AND s.user_id=uid
   AND s.assigned_role=live_role AND s.credential_version=ver AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN uid;
END $$;
REVOKE ALL ON FUNCTION public.center_primary_operator_actor(text,text) FROM PUBLIC;

CREATE FUNCTION public.center_primary_staff_ready(target_marker text,allowlist text[]) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT 1 FROM public.center_primary_environment WHERE marker=target_marker)
  AND EXISTS(SELECT 1 FROM public.users u JOIN public.center_primary_operator_grants g ON g.user_id=u.id
     JOIN public.center_primary_staff_credentials c ON c.user_id=u.id
     WHERE u.status='active' AND u.email_verified_at IS NOT NULL AND public.center_primary_real_email(u.email)
       AND u.email=ANY(allowlist) AND g.enabled AND c.enabled AND c.assigned_role=u.role)
$$;
REVOKE ALL ON FUNCTION public.center_primary_staff_ready(text,text[]) FROM PUBLIC;

-- Single-statement password verification and bounded rate counters; failed
-- authentication returns status (not exceptions) so failed attempts commit.
-- Raw password never enters PostgreSQL: worker HMAC-SHA256 prehashes with a
-- distinct primary-only pepper. pgcrypto bcrypt 12 is a slow adaptive KDF.
CREATE FUNCTION public.center_primary_staff_begin(target_marker text,login_email text,prehash text,ip_hash text,account_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.center_primary_staff_credentials%ROWTYPE; uid uuid; live_role text; hit_i int; hit_a int; challenge uuid; candidate text;
BEGIN
 IF target_marker IS NULL OR target_marker !~ '^[0-9a-f]{64}$' OR prehash IS NULL OR prehash !~ '^[0-9a-f]{64}$'
   OR ip_hash IS NULL OR ip_hash !~ '^[0-9a-f]{64}$' OR account_hash IS NULL OR account_hash !~ '^[0-9a-f]{64}$'
   OR ip_hash=account_hash OR login_email IS NULL OR length(login_email)>254 THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 PERFORM 1 FROM public.center_primary_environment e WHERE e.marker=target_marker FOR SHARE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','UNAVAILABLE'); END IF;
 WITH updated AS (
  INSERT INTO public.center_primary_staff_login_windows(subject_hash,window_end,hits)
  SELECT x,statement_timestamp()+interval '15 minutes',1 FROM unnest(ARRAY[ip_hash,account_hash]) AS t(x) ORDER BY x
  ON CONFLICT(subject_hash) DO UPDATE SET hits=CASE WHEN center_primary_staff_login_windows.window_end<=statement_timestamp() THEN 1 ELSE least(center_primary_staff_login_windows.hits+1,1000000) END,
  window_end=CASE WHEN center_primary_staff_login_windows.window_end<=statement_timestamp() THEN excluded.window_end ELSE center_primary_staff_login_windows.window_end END
  RETURNING subject_hash,hits
 ) SELECT max(hits) FILTER(WHERE subject_hash=ip_hash),max(hits) FILTER(WHERE subject_hash=account_hash) INTO hit_i,hit_a FROM updated;
 IF hit_i>30 OR hit_a>5 THEN RETURN jsonb_build_object('error','RATE_LIMITED'); END IF;
 SELECT u.id,u.role INTO uid,live_role FROM public.users u WHERE u.email=login_email AND u.status='active'
   AND u.email_verified_at IS NOT NULL AND public.center_primary_real_email(u.email) AND u.role IN ('admin','owner','center_admin','center_superadmin') FOR SHARE;
 IF uid IS NOT NULL THEN
   PERFORM 1 FROM public.center_primary_operator_grants g WHERE g.user_id=uid AND g.enabled FOR SHARE;
   IF FOUND THEN
     SELECT c.* INTO r FROM public.center_primary_staff_credentials c WHERE c.user_id=uid AND c.enabled AND c.assigned_role=live_role FOR SHARE;
   END IF;
 END IF;
 -- Fixed valid bcrypt salt for non-account dummy work. No password fallback.
 candidate:=public.crypt(prehash,coalesce(r.password_hash,'$2a$12$......................'));
 IF r.password_hash IS NULL OR candidate IS DISTINCT FROM r.password_hash THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 INSERT INTO public.center_primary_staff_challenges(user_id,credential_version) VALUES(uid,r.credential_version) RETURNING id INTO challenge;
 RETURN jsonb_build_object('challengeId',challenge,'userId',uid,'totpSecretBox',r.totp_secret_box,'lastTotpCounter',r.last_totp_counter);
END $$;
REVOKE ALL ON FUNCTION public.center_primary_staff_begin(text,text,text,text,text) FROM PUBLIC;

-- Private worker verifies TOTP cryptographically using encrypted seed before
-- invoking this RPC. The request never exposes the challenge or seed box to
-- the browser. It atomically claims the one-use challenge and replay counter.
CREATE FUNCTION public.center_primary_staff_finish(target_marker text,challenge_id uuid,totp_counter bigint,session_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE uid uuid; live_role text; email_value text; name_value text; ver bigint;
BEGIN
 IF target_marker IS NULL OR target_marker !~ '^[0-9a-f]{64}$' OR challenge_id IS NULL OR session_hash IS NULL OR session_hash !~ '^[0-9a-f]{64}$'
 OR totp_counter IS NULL OR abs(totp_counter-floor(extract(epoch FROM clock_timestamp())/30))>1 THEN RETURN NULL; END IF;
 PERFORM 1 FROM public.center_primary_environment e WHERE e.marker=target_marker FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT c.user_id INTO uid FROM public.center_primary_staff_challenges c WHERE c.id=challenge_id;
 IF uid IS NULL THEN RETURN NULL; END IF;
 SELECT u.role,u.email,u.name INTO live_role,email_value,name_value FROM public.users u WHERE u.id=uid AND u.status='active'
  AND u.email_verified_at IS NOT NULL AND public.center_primary_real_email(u.email) AND u.role IN ('admin','owner','center_admin','center_superadmin') FOR SHARE;
 IF live_role IS NULL THEN RETURN NULL; END IF;
 PERFORM 1 FROM public.center_primary_operator_grants g WHERE g.user_id=uid AND g.enabled FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT c.credential_version INTO ver FROM public.center_primary_staff_credentials c
   WHERE c.user_id=uid AND c.enabled AND c.assigned_role=live_role AND c.last_totp_counter<totp_counter FOR UPDATE;
 IF ver IS NULL THEN RETURN NULL; END IF;
 UPDATE public.center_primary_staff_challenges SET consumed_at=clock_timestamp() WHERE id=challenge_id AND user_id=uid AND credential_version=ver
   AND consumed_at IS NULL AND expires_at>clock_timestamp();
 IF NOT FOUND THEN RETURN NULL; END IF;
 UPDATE public.center_primary_staff_credentials SET last_totp_counter=totp_counter WHERE user_id=uid AND last_totp_counter<totp_counter;
 IF NOT FOUND THEN RETURN NULL; END IF;
 INSERT INTO public.center_primary_staff_sessions(token_hash,user_id,assigned_role,credential_version,expires_at)
 VALUES(session_hash,uid,live_role,ver,clock_timestamp()+interval '15 minutes');
 RETURN jsonb_build_object('id',uid,'email',email_value,'name',name_value,'role',live_role);
END $$;
REVOKE ALL ON FUNCTION public.center_primary_staff_finish(text,uuid,bigint,text) FROM PUBLIC;

CREATE FUNCTION public.center_primary_staff_principal(target_marker text,session_hash text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE uid uuid;
BEGIN
 uid:=public.center_primary_operator_actor(target_marker,session_hash);
 IF uid IS NULL THEN RETURN NULL; END IF;
 RETURN (SELECT jsonb_build_object('id',u.id,'email',u.email,'name',u.name,'role',u.role) FROM public.users u WHERE u.id=uid);
END $$;
REVOKE ALL ON FUNCTION public.center_primary_staff_principal(text,text) FROM PUBLIC;
CREATE FUNCTION public.center_primary_staff_logout(target_marker text,session_hash text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF target_marker IS NULL OR target_marker !~ '^[0-9a-f]{64}$' OR session_hash IS NULL OR session_hash !~ '^[0-9a-f]{64}$' THEN RETURN; END IF;
 PERFORM 1 FROM public.center_primary_environment e WHERE e.marker=target_marker FOR SHARE;
 IF FOUND THEN UPDATE public.center_primary_staff_sessions SET revoked_at=clock_timestamp() WHERE token_hash=session_hash AND revoked_at IS NULL; END IF;
END $$;
REVOKE ALL ON FUNCTION public.center_primary_staff_logout(text,text) FROM PUBLIC;

-- Correct 0040 candidate: only primary real MFA operator + separately granted
-- reviewer. Existing QA linked grants and QA sessions never authorize it.
CREATE OR REPLACE FUNCTION public.center_primary_product_review_actor(target_marker text,session_hash text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE uid uuid;
BEGIN
 uid:=public.center_primary_operator_actor(target_marker,session_hash);
 IF uid IS NULL THEN RETURN NULL; END IF;
 PERFORM 1 FROM public.center_primary_product_reviewer_grants g WHERE g.user_id=uid AND g.enabled FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN uid;
END $$;
REVOKE ALL ON FUNCTION public.center_primary_product_review_actor(text,text) FROM PUBLIC;
