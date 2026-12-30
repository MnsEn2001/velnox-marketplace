-- New Google subjects may create only a new buyer account, never claim an
-- existing account by email. Keep payment readiness and staff gates unchanged.
ALTER TABLE velnox_marketplace_auth.social_identities
 ADD COLUMN registered_via_google boolean NOT NULL DEFAULT false;

CREATE FUNCTION velnox_marketplace_auth.social_google_signup(
 p_subject text,p_email text,p_name text,p_hash text,p_token text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE actor uuid;
BEGIN
 IF p_subject IS NULL OR p_subject !~ '^[A-Za-z0-9_.:-]{1,255}$'
 OR p_token IS NULL OR p_token !~ '^[a-f0-9]{64}$'
 OR p_email IS NULL OR p_email<>lower(btrim(p_email)) OR length(p_email)>254
 OR p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' OR p_email ~ '[[:cntrl:]]'
 OR p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 100 OR p_name ~ '[[:cntrl:]]'
 OR p_hash IS NULL OR p_hash !~ '^\$velnox-bcrypt12-hmac-v1\$\$2a\$12\$[./A-Za-z0-9]{53}$'
 THEN RETURN 'failed'; END IF;
 -- Independent concurrent callbacks for the same Google identity serialize.
 PERFORM pg_advisory_xact_lock(hashtextextended('velnox-google:'||p_subject,0));
 IF EXISTS(SELECT 1 FROM velnox_marketplace_auth.social_identities WHERE provider='google' AND subject=p_subject) THEN
  IF velnox_marketplace_auth.social_issue('google',p_subject,p_token,'web') THEN RETURN 'signed-in'; END IF;
  RETURN 'failed';
 END IF;
 -- register_buyer refuses both existing canonical email and active
 -- provisional claims. The database unique index also closes racing email signups.
 actor:=velnox_marketplace_auth.register_buyer(p_email,p_name,p_hash);
 IF actor IS NULL THEN RETURN 'not-linked'; END IF;
 INSERT INTO velnox_marketplace_auth.social_identities(provider,subject,user_id,registered_via_google)
 VALUES('google',p_subject,actor,true);
 IF NOT velnox_marketplace_auth.social_issue('google',p_subject,p_token,'web') THEN
  RAISE EXCEPTION 'google session unavailable';
 END IF;
 RETURN 'signed-in';
EXCEPTION WHEN unique_violation THEN
 -- Roll back any new user/credential if another transaction claimed the subject.
 RETURN 'failed';
END;
$fn$;
CREATE FUNCTION velnox_marketplace_auth.social_google_only(p_digest text,p_surface text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
 SELECT EXISTS(SELECT 1 FROM velnox_marketplace_auth.principal(p_digest,p_surface) p
 JOIN velnox_marketplace_auth.social_identities i ON i.user_id=p.user_id
 WHERE i.provider='google' AND i.registered_via_google)
$fn$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.social_google_signup(text,text,text,text,text),
 velnox_marketplace_auth.social_google_only(text,text) FROM PUBLIC;
