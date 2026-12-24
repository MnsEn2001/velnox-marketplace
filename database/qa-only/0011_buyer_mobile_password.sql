-- Native password login shares the exact existing user record and issues a separate mobile session.
-- The private Worker checks Turnstile, rate limits and verifies the password via the existing 600k KDF.
CREATE FUNCTION public.buyer_mobile_issue(marker text, actor uuid,approved_email text,verified_hash text,new_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE new_id uuid;
BEGIN
 IF $1 IS NULL OR $1 !~ '^[a-f0-9]{64}$' OR $5 IS NULL OR $5 !~ '^[a-f0-9]{64}$'
 OR $4 IS NULL OR $4 !~ '^\$pbkdf2-sha256\$i=600000\$[a-f0-9]{32}\$[a-f0-9]{64}$'
 OR NOT EXISTS(SELECT 1 FROM public.velnox_qa_environment e WHERE e.marker=$1) THEN RETURN NULL; END IF;
 -- Recheck the verified hash under lock, so a concurrent password change cannot create a session.
 PERFORM 1 FROM public.users u WHERE u.id=$2 AND u.role='customer' AND u.status='active'
 AND lower(u.email)=$3 AND u.password_hash=$4 FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 INSERT INTO public.refresh_tokens(user_id,token_hash,expires_at) VALUES($2,$5,now()+interval '7 days') RETURNING id INTO new_id;
 INSERT INTO public.buyer_mobile_sessions VALUES(new_id);
 RETURN jsonb_build_object('sid',new_id,'user',public.buyer_mobile_user($1,$2,new_id,$3));
END $$;
REVOKE ALL ON FUNCTION public.buyer_mobile_issue(text,uuid,text,text,text) FROM PUBLIC;
