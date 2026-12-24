-- Authenticated session summary and revoke-other operation. No token hashes,
-- device fingerprint, IP, email or staff session details reach marketplace users.
CREATE FUNCTION velnox_marketplace_auth.manage_sessions(p_digest text,p_surface text,p_owner uuid,p_action text,p_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid; current_expiry timestamptz; answer jsonb; removed bigint:=0;
BEGIN
 IF p_digest IS NULL OR p_digest !~ '^[0-9a-f]{64}$' OR p_surface IS NULL OR p_surface NOT IN ('web','mobile')
 OR p_owner IS NULL OR p_action IS NULL OR p_action NOT IN ('read','revoke-others')
 OR (p_action='read' AND p_hash IS NOT NULL)
 OR (p_action='revoke-others' AND (p_hash IS NULL OR p_hash !~ '^\$velnox-bcrypt12-hmac-v1\$\$2a\$12\$[./A-Za-z0-9]{53}$'))
 THEN RETURN jsonb_build_object('error','VALIDATION_ERROR'); END IF;
 SELECT p.user_id INTO actor FROM velnox_marketplace_auth.principal(p_digest,p_surface) p;
 IF actor IS NULL THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 IF actor IS DISTINCT FROM p_owner THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 PERFORM 1 FROM public.users u WHERE u.id=actor AND u.status='active' AND u.role IN ('customer','seller') FOR SHARE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 IF p_action='revoke-others' THEN
  -- Same lock order as issue_session and change_password; verified current hash is a CAS fence.
  PERFORM 1 FROM velnox_marketplace_auth.credentials c WHERE c.user_id=actor AND c.password_hash=p_hash FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','CREDENTIAL_CHANGED'); END IF;
 END IF;
 SELECT s.expires_at INTO current_expiry FROM velnox_marketplace_auth.sessions s
 WHERE s.user_id=actor AND s.surface=p_surface AND s.token_hash=p_digest AND s.expires_at>clock_timestamp() FOR SHARE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','UNAUTHORIZED'); END IF;
 IF p_action='revoke-others' THEN
  DELETE FROM velnox_marketplace_auth.sessions WHERE user_id=actor AND token_hash<>p_digest AND expires_at>clock_timestamp();
  GET DIAGNOSTICS removed=ROW_COUNT;
 END IF;
 SELECT jsonb_build_object('owner',actor,'currentSurface',p_surface,'currentExpiresAt',current_expiry,
  'webCount',count(*) FILTER(WHERE surface='web'),'mobileCount',count(*) FILTER(WHERE surface='mobile'),
  'sellerCount',count(*) FILTER(WHERE surface='seller-web'),'otherCount',count(*) FILTER(WHERE token_hash<>p_digest))
 INTO answer FROM velnox_marketplace_auth.sessions WHERE user_id=actor AND expires_at>clock_timestamp();
 IF p_action='revoke-others' THEN answer:=answer||jsonb_build_object('revokedCount',removed); END IF;
 RETURN answer;
END $$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.manage_sessions(text,text,uuid,text,text) FROM PUBLIC;
