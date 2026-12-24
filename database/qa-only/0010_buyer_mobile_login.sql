-- Prelaunch only. Browser-authorized PKCE codes and independently revocable native sessions.
-- Run as the schema owner. No runtime table grants; grant these specific RPCs separately.
CREATE TABLE public.buyer_mobile_codes (
 code_hash text PRIMARY KEY CHECK(code_hash ~ '^[a-f0-9]{64}$'),
 challenge text NOT NULL CHECK(challenge ~ '^[A-Za-z0-9_-]{43}$'),
 user_id uuid NOT NULL REFERENCES public.users(id),
 source_session uuid NOT NULL REFERENCES public.refresh_tokens(id),
 issued_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL DEFAULT now()+interval '2 minutes',
 consumed boolean NOT NULL DEFAULT false
);
CREATE INDEX buyer_mobile_codes_owner ON public.buyer_mobile_codes(user_id,issued_at);
CREATE TABLE public.buyer_mobile_sessions (
 session_id uuid PRIMARY KEY REFERENCES public.refresh_tokens(id) ON DELETE CASCADE
);
REVOKE ALL ON public.buyer_mobile_codes,public.buyer_mobile_sessions FROM PUBLIC;

CREATE FUNCTION public.buyer_mobile_authorize(marker text, actor uuid, sid uuid, approved_email text, code_hash text, challenge text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF $5 IS NULL OR $5 !~ '^[a-f0-9]{64}$' OR $6 IS NULL OR $6 !~ '^[A-Za-z0-9_-]{43}$' OR
    NOT public.buyer_qa_lock($1,$2,$3,$4) OR EXISTS(SELECT 1 FROM public.buyer_mobile_sessions m WHERE m.session_id=$3)
 THEN RETURN false; END IF;
 DELETE FROM public.buyer_mobile_codes c WHERE c.issued_at < now()-interval '1 hour';
 IF (SELECT count(*) FROM public.buyer_mobile_codes c WHERE c.user_id=$2 AND c.issued_at>=now()-interval '1 hour')>=12 THEN RETURN false; END IF;
 INSERT INTO public.buyer_mobile_codes(code_hash,challenge,user_id,source_session) VALUES($5,$6,$2,$3);
 RETURN true;
END $$;

CREATE FUNCTION public.buyer_mobile_user(marker text, actor uuid,sid uuid, approved_email text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('id',u.id,'email',u.email,'name',u.name,'role',u.role,'avatarUrl',NULL,'createdAt',floor(extract(epoch FROM u.created_at))::bigint)
 FROM public.users u WHERE u.id=$2 AND public.buyer_qa_active($1,$2,$3,$4)
 AND EXISTS(SELECT 1 FROM public.buyer_mobile_sessions m WHERE m.session_id=$3)
$$;

CREATE FUNCTION public.buyer_mobile_exchange(marker text,approved_email text,code_hash text,challenge text,new_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE candidate record; new_id uuid;
BEGIN
 IF $3 IS NULL OR $3 !~ '^[a-f0-9]{64}$' OR $4 IS NULL OR $4 !~ '^[A-Za-z0-9_-]{43}$' OR $5 IS NULL OR $5 !~ '^[a-f0-9]{64}$' THEN RETURN NULL; END IF;
 SELECT c.user_id,c.source_session INTO candidate FROM public.buyer_mobile_codes c
 WHERE c.code_hash=$3 AND c.challenge=$4 AND NOT c.consumed AND c.expires_at>now();
 IF NOT FOUND OR NOT public.buyer_qa_lock($1,candidate.user_id,candidate.source_session,$2) THEN RETURN NULL; END IF;
 UPDATE public.buyer_mobile_codes c SET consumed=true
 WHERE c.code_hash=$3 AND c.challenge=$4 AND c.user_id=candidate.user_id AND c.source_session=candidate.source_session AND NOT c.consumed AND c.expires_at>now();
 IF NOT FOUND THEN RETURN NULL; END IF;
 INSERT INTO public.refresh_tokens(user_id,token_hash,expires_at) VALUES(candidate.user_id,$5,now()+interval '7 days') RETURNING id INTO new_id;
 INSERT INTO public.buyer_mobile_sessions VALUES(new_id);
 RETURN jsonb_build_object('sid',new_id,'user',public.buyer_mobile_user($1,candidate.user_id,new_id,$2));
END $$;

CREATE FUNCTION public.buyer_mobile_refresh(marker text,approved_email text,old_hash text,new_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE candidate record; new_id uuid;
BEGIN
 IF $3 IS NULL OR $3 !~ '^[a-f0-9]{64}$' OR $4 IS NULL OR $4 !~ '^[a-f0-9]{64}$' THEN RETURN NULL; END IF;
 SELECT t.id,t.user_id INTO candidate FROM public.refresh_tokens t JOIN public.buyer_mobile_sessions m ON m.session_id=t.id WHERE t.token_hash=$3;
 IF NOT FOUND OR NOT public.buyer_qa_lock($1,candidate.user_id,candidate.id,$2) THEN RETURN NULL; END IF;
 UPDATE public.refresh_tokens t SET revoked=true WHERE t.id=candidate.id AND t.token_hash=$3 AND NOT t.revoked AND t.expires_at>now();
 IF NOT FOUND THEN RETURN NULL; END IF;
 INSERT INTO public.refresh_tokens(user_id,token_hash,expires_at) VALUES(candidate.user_id,$4,now()+interval '7 days') RETURNING id INTO new_id;
 INSERT INTO public.buyer_mobile_sessions VALUES(new_id);
 RETURN jsonb_build_object('sid',new_id,'user',public.buyer_mobile_user($1,candidate.user_id,new_id,$2));
END $$;

CREATE FUNCTION public.buyer_mobile_logout(marker text,approved_email text,refresh_hash text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE candidate record;
BEGIN
 IF $3 IS NULL OR $3 !~ '^[a-f0-9]{64}$' THEN RETURN false; END IF;
 SELECT t.id,t.user_id INTO candidate FROM public.refresh_tokens t JOIN public.buyer_mobile_sessions m ON m.session_id=t.id WHERE t.token_hash=$3;
 IF NOT FOUND OR NOT public.buyer_qa_lock($1,candidate.user_id,candidate.id,$2) THEN RETURN false; END IF;
 UPDATE public.refresh_tokens t SET revoked=true WHERE t.id=candidate.id AND t.token_hash=$3;
 RETURN true;
END $$;

REVOKE ALL ON FUNCTION public.buyer_mobile_authorize(text,uuid,uuid,text,text,text),public.buyer_mobile_user(text,uuid,uuid,text),public.buyer_mobile_exchange(text,text,text,text,text),public.buyer_mobile_refresh(text,text,text,text),public.buyer_mobile_logout(text,text,text) FROM PUBLIC;
