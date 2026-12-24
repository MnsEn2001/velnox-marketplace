-- Serialize session issuance with credential changes. An old login must not
-- create a fresh session after the password change revokes existing sessions.
CREATE OR REPLACE FUNCTION velnox_marketplace_auth.issue_session(p_user uuid,p_hash text,p_token text,p_surface text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF p_user IS NULL OR p_hash IS NULL OR p_token IS NULL OR p_token !~ '^[a-f0-9]{64}$'
 OR p_surface IS NULL OR p_surface NOT IN ('web','mobile','seller-web') THEN RETURN false; END IF;
 PERFORM 1 FROM public.users u WHERE u.id=p_user AND u.status='active' AND u.role IN ('customer','seller') FOR SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 PERFORM 1 FROM velnox_marketplace_auth.credentials c WHERE c.user_id=p_user AND c.password_hash=p_hash FOR SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 IF p_surface='seller-web' AND NOT EXISTS(SELECT 1 FROM public.sellers e JOIN public.shops s ON s.seller_id=e.id WHERE e.user_id=p_user AND s.status='active') THEN RETURN false; END IF;
 INSERT INTO velnox_marketplace_auth.sessions(token_hash,user_id,surface) VALUES(p_token,p_user,p_surface);
 RETURN true;
END $$;
-- Existing password service verifies the current secret using bcrypt12/HMAC,
-- then passes the two tagged hashes; this compare-and-swap prevents stale writes.
CREATE FUNCTION velnox_marketplace_auth.change_password(p_digest text,p_surface text,p_owner uuid,p_old_hash text,p_new_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid;
BEGIN
 IF p_digest IS NULL OR p_digest !~ '^[0-9a-f]{64}$' OR p_surface IS NULL OR p_surface NOT IN ('web','mobile') OR p_owner IS NULL
 OR p_old_hash IS NULL OR p_old_hash !~ '^\$velnox-bcrypt12-hmac-v1\$\$2a\$12\$[./A-Za-z0-9]{53}$'
 OR p_new_hash IS NULL OR p_new_hash !~ '^\$velnox-bcrypt12-hmac-v1\$\$2a\$12\$[./A-Za-z0-9]{53}$'
 OR p_old_hash=p_new_hash THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 SELECT p.user_id INTO actor FROM velnox_marketplace_auth.principal(p_digest,p_surface) p;
 IF actor IS NULL THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 IF actor IS DISTINCT FROM p_owner THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 PERFORM 1 FROM public.users u WHERE u.id=actor AND u.status='active' AND u.role IN ('customer','seller') FOR SHARE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 -- Same user then credential lock order as issue_session.
 PERFORM 1 FROM velnox_marketplace_auth.credentials c WHERE c.user_id=actor AND c.password_hash=p_old_hash FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','CREDENTIAL_CHANGED'); END IF;
 PERFORM 1 FROM velnox_marketplace_auth.sessions s WHERE s.user_id=actor AND s.surface=p_surface AND s.token_hash=p_digest AND s.expires_at>clock_timestamp() FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 UPDATE velnox_marketplace_auth.credentials SET password_hash=p_new_hash WHERE user_id=actor;
 -- Only primary marketplace session rows, all three surfaces. No staff or legacy credential changes.
 DELETE FROM velnox_marketplace_auth.sessions WHERE user_id=actor;
 RETURN jsonb_build_object('owner',actor,'changed',true,'reauthenticate',true);
END $$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.change_password(text,text,uuid,text,text) FROM PUBLIC;
