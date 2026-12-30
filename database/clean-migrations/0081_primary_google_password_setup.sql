-- Optional password setup for a Google-only marketplace account. The Worker
-- must obtain fresh Google OAuth proof and a server-KDF hash; neither an email
-- nor a client-supplied identity is authorization. No runtime grants here.
ALTER TABLE velnox_marketplace_auth.social_states
 ADD COLUMN password_setup_hash text CHECK(
  password_setup_hash IS NULL OR (
   provider='google' AND surface='web' AND link_digest IS NOT NULL
   AND password_setup_hash ~ '^\$velnox-bcrypt12-hmac-v1\$\$2a\$12\$[./A-Za-z0-9]{53}$'
  ));

CREATE FUNCTION velnox_marketplace_auth.social_google_password_start(
 p_state text,p_browser text,p_digest text,p_verifier text,p_nonce text,p_hash text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE actor uuid;
BEGIN
 IF p_digest IS NULL OR p_digest !~ '^[a-f0-9]{64}$'
  OR p_state IS NULL OR p_state !~ '^[a-f0-9]{64}$'
  OR p_browser IS NULL OR p_browser !~ '^[a-f0-9]{64}$'
  OR p_verifier IS NULL OR p_verifier !~ '^[a-f0-9]{64}$'
  OR p_nonce IS NULL OR p_nonce !~ '^[a-f0-9]{64}$'
  OR p_hash IS NULL OR p_hash !~ '^\$velnox-bcrypt12-hmac-v1\$\$2a\$12\$[./A-Za-z0-9]{53}$'
 THEN RETURN false; END IF;
 SELECT p.user_id INTO actor FROM velnox_marketplace_auth.principal(p_digest,'web') p;
 IF actor IS NULL THEN RETURN false; END IF;
 PERFORM 1 FROM public.users u WHERE u.id=actor AND u.status='active' AND u.role IN ('customer','seller') FOR SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 PERFORM 1 FROM velnox_marketplace_auth.credentials c WHERE c.user_id=actor FOR SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 PERFORM 1 FROM velnox_marketplace_auth.social_identities i
 WHERE i.user_id=actor AND i.provider='google' AND i.registered_via_google FOR SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 PERFORM 1 FROM velnox_marketplace_auth.sessions s WHERE s.user_id=actor
 AND s.surface='web' AND s.token_hash=p_digest AND s.expires_at>clock_timestamp() FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 DELETE FROM velnox_marketplace_auth.social_states s WHERE s.expires_at<=clock_timestamp()
 OR (s.link_digest=p_digest AND s.password_setup_hash IS NOT NULL);
 INSERT INTO velnox_marketplace_auth.social_states(
  state_hash,browser_hash,provider,surface,link_digest,verifier,nonce,password_setup_hash)
 VALUES(p_state,p_browser,'google','web',p_digest,p_verifier,p_nonce,p_hash);
 RETURN true;
END;
$fn$;

-- Old workers may safely roll back: never interpret a pending password
-- enrollment as ordinary account linking. Preserve existing signature/grants.
CREATE OR REPLACE FUNCTION velnox_marketplace_auth.social_consume(p_state text,p_browser text,p_provider text,p_surface text)
RETURNS TABLE(verifier text,nonce text,link_digest text) LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
 DELETE FROM velnox_marketplace_auth.social_states s
 WHERE s.state_hash=p_state AND s.browser_hash=p_browser AND s.provider=p_provider AND s.surface=p_surface
 AND s.expires_at>clock_timestamp() AND s.password_setup_hash IS NULL
 RETURNING s.verifier,s.nonce,s.link_digest
$fn$;

CREATE FUNCTION velnox_marketplace_auth.social_consume_v2(p_state text,p_browser text,p_provider text,p_surface text)
RETURNS TABLE(verifier text,nonce text,link_digest text,password_setup_hash text)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
 DELETE FROM velnox_marketplace_auth.social_states s
 WHERE s.state_hash=p_state AND s.browser_hash=p_browser AND s.provider=p_provider AND s.surface=p_surface
 AND s.expires_at>clock_timestamp()
 RETURNING s.verifier,s.nonce,s.link_digest,s.password_setup_hash
$fn$;

CREATE FUNCTION velnox_marketplace_auth.social_google_set_password(
 p_digest text,p_subject text,p_hash text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE actor uuid;
BEGIN
 IF p_digest IS NULL OR p_digest !~ '^[a-f0-9]{64}$'
 OR p_subject IS NULL OR p_subject !~ '^[A-Za-z0-9_.:-]{1,255}$'
 OR p_hash IS NULL OR p_hash !~ '^\$velnox-bcrypt12-hmac-v1\$\$2a\$12\$[./A-Za-z0-9]{53}$'
 THEN RETURN false; END IF;
 SELECT p.user_id INTO actor FROM velnox_marketplace_auth.principal(p_digest,'web') p;
 IF actor IS NULL THEN RETURN false; END IF;
 PERFORM 1 FROM public.users u WHERE u.id=actor AND u.status='active' AND u.role IN ('customer','seller') FOR SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 -- Credential lock fences concurrent ordinary password changes/session issuance.
 PERFORM 1 FROM velnox_marketplace_auth.credentials c WHERE c.user_id=actor AND c.password_hash<>p_hash FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 PERFORM 1 FROM velnox_marketplace_auth.social_identities i
 WHERE i.user_id=actor AND i.provider='google' AND i.subject=p_subject AND i.registered_via_google FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 PERFORM 1 FROM velnox_marketplace_auth.sessions s WHERE s.user_id=actor
 AND s.surface='web' AND s.token_hash=p_digest AND s.expires_at>clock_timestamp() FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 UPDATE velnox_marketplace_auth.credentials SET password_hash=p_hash WHERE user_id=actor;
 UPDATE velnox_marketplace_auth.social_identities SET registered_via_google=false
 WHERE user_id=actor AND provider='google' AND subject=p_subject;
 DELETE FROM velnox_marketplace_auth.social_states p
 WHERE p.password_setup_hash IS NOT NULL AND EXISTS(
  SELECT 1 FROM velnox_marketplace_auth.sessions s WHERE s.user_id=actor AND s.token_hash=p.link_digest);
 DELETE FROM velnox_marketplace_auth.sessions WHERE user_id=actor AND token_hash<>p_digest;
 RETURN true;
END;
$fn$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.social_google_password_start(text,text,text,text,text,text),
 velnox_marketplace_auth.social_consume_v2(text,text,text,text),
 velnox_marketplace_auth.social_google_set_password(text,text,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.social_consume(text,text,text,text) FROM PUBLIC;
