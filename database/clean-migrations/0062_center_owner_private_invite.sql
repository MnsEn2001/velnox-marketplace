-- Owner enrollment via a privately delivered, operator-authorized, one-use invitation.
-- An invitation does not prove mailbox ownership and never links to an existing user.
CREATE TABLE public.center_primary_owner_invites (
 invitation_hash text PRIMARY KEY CHECK(invitation_hash ~ '^[0-9a-f]{64}$'),
 owner_id uuid NOT NULL UNIQUE,
 email text NOT NULL CHECK(public.center_primary_real_email(email)),
 display_name text NOT NULL CHECK(length(btrim(display_name)) BETWEEN 1 AND 120),
 issued_at timestamptz NOT NULL DEFAULT statement_timestamp(),
 expires_at timestamptz NOT NULL,
 consumed_at timestamptz,
 disabled_at timestamptz,
 CHECK(expires_at>issued_at AND expires_at<=issued_at+interval '24 hours'),
 CHECK(consumed_at IS NULL OR (consumed_at>=issued_at AND consumed_at<expires_at))
);
REVOKE ALL ON public.center_primary_owner_invites FROM PUBLIC;
CREATE FUNCTION public.center_primary_owner_invite_revoke() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF OLD.disabled_at IS NOT NULL AND NEW.disabled_at IS DISTINCT FROM OLD.disabled_at THEN
  RAISE EXCEPTION 'Disabled owner invitation cannot be restored';
 END IF;
 IF OLD.consumed_at IS NOT NULL AND (NEW.consumed_at IS DISTINCT FROM OLD.consumed_at OR NEW.owner_id IS DISTINCT FROM OLD.owner_id OR NEW.email IS DISTINCT FROM OLD.email) THEN
  RAISE EXCEPTION 'Consumed owner invitation is immutable';
 END IF;
 IF NEW.disabled_at IS NOT NULL AND OLD.disabled_at IS NULL THEN
  UPDATE public.center_primary_staff_sessions SET revoked_at=clock_timestamp() WHERE user_id=OLD.owner_id AND revoked_at IS NULL;
  UPDATE public.center_primary_staff_challenges SET consumed_at=clock_timestamp() WHERE user_id=OLD.owner_id AND consumed_at IS NULL;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.center_primary_owner_invite_revoke() FROM PUBLIC;
CREATE TRIGGER center_primary_owner_invite_revoke BEFORE UPDATE ON public.center_primary_owner_invites
 FOR EACH ROW EXECUTE FUNCTION public.center_primary_owner_invite_revoke();
CREATE FUNCTION public.center_primary_identity_proof(uid uuid,role text,email text,verified_at timestamptz)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT CASE WHEN $2='owner' AND EXISTS(SELECT 1 FROM public.center_primary_owner_invites i WHERE i.owner_id=$1)
 THEN EXISTS(SELECT 1 FROM public.center_primary_owner_invites i WHERE i.owner_id=$1 AND i.email=$3 AND i.consumed_at IS NOT NULL AND i.disabled_at IS NULL)
 ELSE $4 IS NOT NULL END
$$;
REVOKE ALL ON FUNCTION public.center_primary_identity_proof(uuid,text,text,timestamptz) FROM PUBLIC;
CREATE FUNCTION public.center_primary_owner_invite_info(target_marker text,invite_hash text,ip_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE i public.center_primary_owner_invites%ROWTYPE; hits_value int;
BEGIN
 IF target_marker IS NULL OR target_marker !~ '^[0-9a-f]{64}$' OR invite_hash IS NULL OR invite_hash !~ '^[0-9a-f]{64}$' OR ip_hash IS NULL OR ip_hash !~ '^[0-9a-f]{64}$' THEN RETURN NULL; END IF;
 PERFORM 1 FROM public.center_primary_environment WHERE marker=target_marker FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 INSERT INTO public.center_primary_staff_login_windows(subject_hash,window_end,hits)
 VALUES(ip_hash,statement_timestamp()+interval '15 minutes',1)
 ON CONFLICT(subject_hash) DO UPDATE SET hits=CASE WHEN center_primary_staff_login_windows.window_end<=statement_timestamp() THEN 1 ELSE least(center_primary_staff_login_windows.hits+1,1000000) END,
 window_end=CASE WHEN center_primary_staff_login_windows.window_end<=statement_timestamp() THEN excluded.window_end ELSE center_primary_staff_login_windows.window_end END
 RETURNING hits INTO hits_value;
 IF hits_value>30 THEN RETURN NULL; END IF;
 SELECT * INTO i FROM public.center_primary_owner_invites WHERE invitation_hash=invite_hash AND consumed_at IS NULL AND disabled_at IS NULL AND expires_at>clock_timestamp() FOR SHARE;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM public.users u WHERE u.id=i.owner_id OR lower(u.email)=i.email) THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('ownerId',i.owner_id,'email',i.email,'name',i.display_name);
END $$;
REVOKE ALL ON FUNCTION public.center_primary_owner_invite_info(text,text,text) FROM PUBLIC;
CREATE FUNCTION public.center_primary_owner_invite_finish(target_marker text,invite_hash text,expected_owner uuid,prehash text,seed_box text,totp_counter bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE i public.center_primary_owner_invites%ROWTYPE;
BEGIN
 IF target_marker IS NULL OR target_marker !~ '^[0-9a-f]{64}$' OR invite_hash IS NULL OR invite_hash !~ '^[0-9a-f]{64}$'
  OR expected_owner IS NULL OR prehash IS NULL OR prehash !~ '^[0-9a-f]{64}$' OR seed_box IS NULL OR seed_box !~ '^v1:[0-9a-f]{24}:[0-9a-f]{96}$'
  OR totp_counter IS NULL OR abs(totp_counter-floor(extract(epoch FROM clock_timestamp())/30))>1 THEN RETURN false; END IF;
 PERFORM 1 FROM public.center_primary_environment WHERE marker=target_marker FOR SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT * INTO i FROM public.center_primary_owner_invites WHERE invitation_hash=invite_hash AND owner_id=expected_owner
  AND consumed_at IS NULL AND disabled_at IS NULL AND expires_at>clock_timestamp() FOR UPDATE;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM public.users u WHERE u.id=i.owner_id OR lower(u.email)=i.email) THEN RETURN false; END IF;
 INSERT INTO public.users(id,email,name,role,status,email_verified_at) VALUES(i.owner_id,i.email,i.display_name,'owner','active',NULL);
 INSERT INTO public.center_primary_operator_grants(user_id,enabled) VALUES(i.owner_id,true);
 INSERT INTO public.center_primary_staff_credentials(user_id,assigned_role,password_hash,totp_secret_box,enabled,last_totp_counter)
 VALUES(i.owner_id,'owner',public.crypt(prehash,public.gen_salt('bf',12)),seed_box,true,totp_counter);
 UPDATE public.center_primary_owner_invites SET consumed_at=clock_timestamp() WHERE invitation_hash=invite_hash AND consumed_at IS NULL AND expires_at>clock_timestamp();
 IF NOT FOUND THEN RAISE EXCEPTION 'Owner invitation expired'; END IF;
 RETURN true;
EXCEPTION WHEN unique_violation THEN RETURN false;
END $$;
REVOKE ALL ON FUNCTION public.center_primary_owner_invite_finish(text,text,uuid,text,text,bigint) FROM PUBLIC;
-- Existing verified staff path is unchanged; only a consumed invitation's exact
-- owner UUID qualifies independently. Preserve all prior runtime grants.
CREATE OR REPLACE FUNCTION public.center_primary_operator_actor(target_marker text,session_hash text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE uid uuid; live_role text; ver bigint;
BEGIN
 IF target_marker IS NULL OR target_marker !~ '^[0-9a-f]{64}$' OR session_hash IS NULL OR session_hash !~ '^[0-9a-f]{64}$' THEN RETURN NULL; END IF;
 PERFORM 1 FROM public.center_primary_environment e WHERE e.marker=target_marker FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT s.user_id INTO uid FROM public.center_primary_staff_sessions s WHERE s.token_hash=session_hash;
 IF uid IS NULL THEN RETURN NULL; END IF;
 SELECT u.role INTO live_role FROM public.users u WHERE u.id=uid AND u.status='active' AND public.center_primary_real_email(u.email)
   AND public.center_primary_identity_proof(u.id,u.role,u.email,u.email_verified_at) AND u.role IN ('admin','owner','center_admin','center_superadmin') FOR SHARE;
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

CREATE OR REPLACE FUNCTION public.center_primary_staff_ready(target_marker text,allowlist text[]) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT 1 FROM public.center_primary_environment WHERE marker=target_marker)
  AND EXISTS(SELECT 1 FROM public.users u JOIN public.center_primary_operator_grants g ON g.user_id=u.id
     JOIN public.center_primary_staff_credentials c ON c.user_id=u.id
     WHERE u.status='active' AND public.center_primary_identity_proof(u.id,u.role,u.email,u.email_verified_at) AND public.center_primary_real_email(u.email)
       AND u.email=ANY(allowlist) AND g.enabled AND c.enabled AND c.assigned_role=u.role)
$$;

CREATE OR REPLACE FUNCTION public.center_primary_staff_begin(target_marker text,login_email text,prehash text,ip_hash text,account_hash text)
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
   AND public.center_primary_identity_proof(u.id,u.role,u.email,u.email_verified_at) AND public.center_primary_real_email(u.email) AND u.role IN ('admin','owner','center_admin','center_superadmin') FOR SHARE;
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

CREATE OR REPLACE FUNCTION public.center_primary_staff_finish(target_marker text,challenge_id uuid,totp_counter bigint,session_hash text)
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
  AND public.center_primary_identity_proof(u.id,u.role,u.email,u.email_verified_at) AND public.center_primary_real_email(u.email) AND u.role IN ('admin','owner','center_admin','center_superadmin') FOR SHARE;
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
