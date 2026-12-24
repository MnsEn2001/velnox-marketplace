-- Candidate, deliberately not provisioned or enabled by this migration.
-- The VelCenter identity boundary is separate from marketplace sessions and
-- uses pre-provisioned operator credentials; no public enrollment or recovery.
CREATE TABLE public.center_staff_credentials (
 user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
 assigned_role text NOT NULL CHECK (assigned_role IN ('center_staff','center_admin','center_superadmin','staff','admin','owner')),
 password_hash text NOT NULL CHECK (length(password_hash) BETWEEN 90 AND 256),
 totp_secret_box text NOT NULL CHECK (totp_secret_box ~ '^v1:[0-9a-f]{24}:[0-9a-f]{96}$'),
 enabled boolean NOT NULL DEFAULT false,
 credential_version bigint NOT NULL DEFAULT 1 CHECK (credential_version > 0),
 last_totp_counter bigint NOT NULL DEFAULT -1 CHECK (last_totp_counter >= -1),
 created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.center_staff_sessions (
 token_hash text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
 user_id uuid NOT NULL REFERENCES public.center_staff_credentials(user_id) ON DELETE CASCADE,
 assigned_role text NOT NULL CHECK (assigned_role IN ('center_staff','center_admin','center_superadmin','staff','admin','owner')),
 credential_version bigint NOT NULL,
 audience text NOT NULL DEFAULT 'velcenter' CHECK (audience='velcenter'),
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL,
 revoked_at timestamptz,
 CHECK (expires_at > created_at)
);
CREATE INDEX center_staff_sessions_user_idx ON public.center_staff_sessions(user_id);
CREATE INDEX center_staff_sessions_expiry_idx ON public.center_staff_sessions(expires_at);

CREATE TABLE public.center_staff_login_windows (
 subject_hash text PRIMARY KEY CHECK (subject_hash ~ '^[0-9a-f]{64}$'),
 window_end timestamptz NOT NULL,
 hits integer NOT NULL CHECK (hits BETWEEN 1 AND 1000000)
);
CREATE INDEX center_staff_login_windows_expiry_idx ON public.center_staff_login_windows(window_end);

-- Credential rotation or enrollment status changes invalidate old sessions
-- and TOTP replay counters atomically. A normal login counter update does not.
CREATE FUNCTION public.center_staff_credential_version() RETURNS trigger LANGUAGE plpgsql
SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.password_hash IS DISTINCT FROM OLD.password_hash OR
    NEW.totp_secret_box IS DISTINCT FROM OLD.totp_secret_box OR
    NEW.enabled IS DISTINCT FROM OLD.enabled OR
    NEW.assigned_role IS DISTINCT FROM OLD.assigned_role THEN
   NEW.credential_version := OLD.credential_version + 1;
   -- Reset only when the TOTP key changes; disabling and re-enabling cannot replay a used code.
   IF NEW.totp_secret_box IS DISTINCT FROM OLD.totp_secret_box THEN
     NEW.last_totp_counter := -1;
   ELSE
     NEW.last_totp_counter := OLD.last_totp_counter;
   END IF;
 ELSE
   NEW.credential_version := OLD.credential_version;
   IF NEW.last_totp_counter < OLD.last_totp_counter THEN
     RAISE EXCEPTION 'Staff TOTP replay counter cannot decrease';
   END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER center_staff_credential_version_trg BEFORE UPDATE ON public.center_staff_credentials
 FOR EACH ROW EXECUTE FUNCTION public.center_staff_credential_version();

-- A suspension or role change revokes Center sessions even if the old account
-- state is restored shortly afterwards. The fixed search path / no dynamic
-- SQL keep the narrowly scoped definer trigger safe for legacy user writers.
CREATE FUNCTION public.center_staff_user_revoke() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.role IS DISTINCT FROM OLD.role OR NEW.status IS DISTINCT FROM OLD.status THEN
   UPDATE public.center_staff_sessions SET revoked_at=now()
    WHERE user_id=NEW.id AND revoked_at IS NULL;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.center_staff_user_revoke() FROM PUBLIC;
CREATE TRIGGER center_staff_user_revoke_trg AFTER UPDATE OF role,status ON public.users
 FOR EACH ROW EXECUTE FUNCTION public.center_staff_user_revoke();

-- The runtime role need not have UPDATE rights on users to securely lock the
-- relevant staff identity through the password/TOTP/session transaction.
-- No fields outside the explicit provisioned staff identity are returned.
CREATE FUNCTION public.center_staff_login_user(login_email text)
RETURNS TABLE(id uuid,email text,name text,role text)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT u.id,u.email,u.name,u.role
 FROM public.users u JOIN public.center_staff_credentials a ON a.user_id=u.id
 WHERE lower(u.email)=login_email AND u.status='active' AND u.role=a.assigned_role AND a.enabled
 FOR SHARE OF u
$$;
REVOKE ALL ON FUNCTION public.center_staff_login_user(text) FROM PUBLIC;
