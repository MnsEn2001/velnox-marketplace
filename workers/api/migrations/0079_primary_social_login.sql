-- Additive, explicitly activated by a separate rollout. No grants to the runtime
-- role, no email matching and no change to staff, payment or existing credentials.
CREATE TABLE velnox_marketplace_auth.social_identities(
  provider text NOT NULL CHECK(provider IN ('google','line')),
  subject text NOT NULL CHECK(subject ~ '^[A-Za-z0-9_.:-]{1,255}$'),
  user_id uuid NOT NULL REFERENCES velnox_marketplace_auth.credentials(user_id) ON DELETE RESTRICT,
  linked_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY(provider,subject), UNIQUE(user_id,provider)
);
CREATE TABLE velnox_marketplace_auth.social_states(
  state_hash text PRIMARY KEY CHECK(state_hash ~ '^[a-f0-9]{64}$'),
  browser_hash text NOT NULL CHECK(browser_hash ~ '^[a-f0-9]{64}$'),
  provider text NOT NULL CHECK(provider IN ('google','line')),
  surface text NOT NULL CHECK(surface IN ('web','seller-web')),
  link_digest text CHECK(link_digest ~ '^[a-f0-9]{64}$'),
  verifier text NOT NULL CHECK(verifier ~ '^[a-f0-9]{64}$'),
  nonce text NOT NULL CHECK(nonce ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz NOT NULL DEFAULT (statement_timestamp()+interval '10 minutes')
);
CREATE INDEX marketplace_social_states_expiry ON velnox_marketplace_auth.social_states(expires_at);
REVOKE ALL ON velnox_marketplace_auth.social_identities,velnox_marketplace_auth.social_states FROM PUBLIC;

CREATE FUNCTION velnox_marketplace_auth.social_start(p_state text,p_browser text,p_provider text,p_surface text,p_link text,p_verifier text,p_nonce text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF p_surface NOT IN ('web','seller-web') OR p_provider NOT IN ('google','line') THEN RETURN false; END IF;
 IF p_link IS NOT NULL AND NOT EXISTS(SELECT 1 FROM velnox_marketplace_auth.principal(p_link,p_surface)) THEN RETURN false; END IF;
 DELETE FROM velnox_marketplace_auth.social_states WHERE expires_at<=statement_timestamp();
 INSERT INTO velnox_marketplace_auth.social_states(state_hash,browser_hash,provider,surface,link_digest,verifier,nonce)
 VALUES(p_state,p_browser,p_provider,p_surface,p_link,p_verifier,p_nonce);
 RETURN true;
END $$;
CREATE FUNCTION velnox_marketplace_auth.social_consume(p_state text,p_browser text,p_provider text,p_surface text)
RETURNS TABLE(verifier text,nonce text,link_digest text) LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
 DELETE FROM velnox_marketplace_auth.social_states s
 WHERE s.state_hash=p_state AND s.browser_hash=p_browser AND s.provider=p_provider AND s.surface=p_surface
   AND s.expires_at>statement_timestamp()
 RETURNING s.verifier,s.nonce,s.link_digest
$$;
CREATE FUNCTION velnox_marketplace_auth.social_link(p_digest text,p_surface text,p_provider text,p_subject text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid;
BEGIN
 SELECT p.user_id INTO actor FROM velnox_marketplace_auth.principal(p_digest,p_surface) p;
 IF actor IS NULL OR p_surface NOT IN ('web','seller-web') OR p_provider NOT IN ('google','line') OR p_subject IS NULL THEN RETURN false; END IF;
 PERFORM 1 FROM public.users u WHERE u.id=actor AND u.status='active' AND u.role IN ('customer','seller') FOR SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 PERFORM 1 FROM velnox_marketplace_auth.credentials c WHERE c.user_id=actor FOR SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 PERFORM 1 FROM velnox_marketplace_auth.sessions s WHERE s.user_id=actor AND s.surface=p_surface
 AND s.token_hash=p_digest AND s.expires_at>clock_timestamp() FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 INSERT INTO velnox_marketplace_auth.social_identities(provider,subject,user_id)
 VALUES(p_provider,p_subject,actor) ON CONFLICT DO NOTHING;
 RETURN EXISTS(SELECT 1 FROM velnox_marketplace_auth.social_identities i
  WHERE i.user_id=actor AND i.provider=p_provider AND i.subject=p_subject);
END $$;
CREATE FUNCTION velnox_marketplace_auth.social_issue(p_provider text,p_subject text,p_token text,p_surface text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid;
BEGIN
 IF p_surface NOT IN ('web','seller-web') OR p_provider NOT IN ('google','line') THEN RETURN false; END IF;
 SELECT i.user_id INTO actor FROM velnox_marketplace_auth.social_identities i
 WHERE i.provider=p_provider AND i.subject=p_subject;
 IF actor IS NULL THEN RETURN false; END IF;
 PERFORM 1 FROM public.users u WHERE u.id=actor AND u.status='active' AND u.role IN ('customer','seller') FOR SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 PERFORM 1 FROM velnox_marketplace_auth.credentials c WHERE c.user_id=actor FOR SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 IF p_surface='seller-web' AND NOT EXISTS(SELECT 1 FROM public.sellers e JOIN public.shops s ON s.seller_id=e.id
 WHERE e.user_id=actor AND s.status='active') THEN RETURN false; END IF;
 PERFORM 1 FROM velnox_marketplace_auth.social_identities i WHERE i.user_id=actor AND i.provider=p_provider AND i.subject=p_subject FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 INSERT INTO velnox_marketplace_auth.sessions(token_hash,user_id,surface) VALUES(p_token,actor,p_surface);
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.social_start(text,text,text,text,text,text,text),
 velnox_marketplace_auth.social_consume(text,text,text,text),
 velnox_marketplace_auth.social_link(text,text,text,text),
 velnox_marketplace_auth.social_issue(text,text,text,text) FROM PUBLIC;

CREATE FUNCTION velnox_marketplace_auth.social_linked(p_digest text,p_surface text,p_provider text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT 1 FROM velnox_marketplace_auth.principal(p_digest,p_surface) p
 JOIN velnox_marketplace_auth.social_identities i ON i.user_id=p.user_id AND i.provider=p_provider)
$$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.social_linked(text,text,text) FROM PUBLIC;

-- Keep the password-authenticated current session; revoke other sessions when an
-- identity is removed, because prior social sessions do not store their method.
CREATE FUNCTION velnox_marketplace_auth.social_unlink(p_digest text,p_surface text,p_provider text,p_password_hash text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid;
BEGIN
 SELECT p.user_id INTO actor FROM velnox_marketplace_auth.principal(p_digest,p_surface) p;
 IF actor IS NULL OR p_surface NOT IN ('web','seller-web') OR p_provider NOT IN ('google','line') THEN RETURN false; END IF;
 PERFORM 1 FROM public.users u WHERE u.id=actor AND u.status='active' AND u.role IN ('customer','seller') FOR SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 PERFORM 1 FROM velnox_marketplace_auth.credentials c WHERE c.user_id=actor AND c.password_hash=p_password_hash FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 PERFORM 1 FROM velnox_marketplace_auth.sessions s WHERE s.user_id=actor AND s.surface=p_surface
 AND s.token_hash=p_digest AND s.expires_at>clock_timestamp() FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 DELETE FROM velnox_marketplace_auth.social_identities WHERE user_id=actor AND provider=p_provider;
 IF NOT FOUND THEN RETURN false; END IF;
 DELETE FROM velnox_marketplace_auth.sessions WHERE user_id=actor AND token_hash<>p_digest;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.social_unlink(text,text,text,text) FROM PUBLIC;
