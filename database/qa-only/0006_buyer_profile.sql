-- Primary-database prelaunch account/profile media boundary. No table grants.
CREATE TABLE public.buyer_qa_profile_media (
 owner_id uuid NOT NULL REFERENCES public.users(id),
 purpose text NOT NULL CHECK(purpose IN ('avatar','profile_cover')),
 media_id uuid NOT NULL REFERENCES public.owned_private_media(id),
 PRIMARY KEY(owner_id,purpose)
);
REVOKE ALL ON public.buyer_qa_profile_media FROM PUBLIC;
CREATE FUNCTION public.buyer_qa_active(marker text, actor_id uuid, session_id uuid, approved_email text) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT coalesce(marker ~ '^[a-f0-9]{64}$' AND EXISTS(SELECT 1 FROM public.velnox_qa_environment e WHERE e.marker=$1) AND EXISTS(
 SELECT 1 FROM public.users u JOIN public.refresh_tokens t ON t.user_id=u.id
 WHERE u.id=$2 AND t.id=$3 AND u.role='customer' AND u.status='active' AND lower(u.email)=$4
 AND NOT t.revoked AND t.expires_at>now()),false);
$$;
CREATE FUNCTION public.buyer_qa_profile(marker text, actor_id uuid, session_id uuid, approved_email text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('id',u.id,'name',u.name,'email',u.email,'phone',u.phone,
 'memberSince',floor(extract(epoch FROM u.created_at)*1000),
 'avatarUrl',(SELECT '/api/buyer-qa/media/'||m.id::text FROM public.buyer_qa_profile_media p JOIN public.owned_private_media m ON m.id=p.media_id AND m.owner_id=p.owner_id AND m.purpose=p.purpose AND m.state='ready' WHERE p.owner_id=u.id AND p.purpose='avatar'),
 'coverUrl',(SELECT '/api/buyer-qa/media/'||m.id::text FROM public.buyer_qa_profile_media p JOIN public.owned_private_media m ON m.id=p.media_id AND m.owner_id=p.owner_id AND m.purpose=p.purpose AND m.state='ready' WHERE p.owner_id=u.id AND p.purpose='profile_cover'))
 FROM public.users u WHERE u.id=$2 AND public.buyer_qa_active($1,$2,$3,$4)
$$;
-- Mutations lock the active user and refresh-token row, then recheck authorization.
CREATE FUNCTION public.buyer_qa_lock(marker text, actor_id uuid, session_id uuid, approved_email text) RETURNS boolean
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF NOT public.buyer_qa_active($1,$2,$3,$4) THEN RETURN false; END IF;
 PERFORM 1 FROM public.users u WHERE u.id=$2 FOR UPDATE;
 PERFORM 1 FROM public.refresh_tokens t WHERE t.id=$3 AND t.user_id=$2 FOR SHARE;
 RETURN public.buyer_qa_active($1,$2,$3,$4);
END $$;
CREATE FUNCTION public.buyer_qa_update_profile(marker text, actor_id uuid, session_id uuid, approved_email text,
 new_name text, new_phone text, change_phone boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF (new_name IS NOT NULL AND length(trim(new_name)) NOT BETWEEN 2 AND 80) OR
 (change_phone AND new_phone IS NOT NULL AND new_phone !~ '^[0-9+() -]{6,20}$') THEN RETURN NULL; END IF;
 IF NOT public.buyer_qa_lock($1,$2,$3,$4) THEN RETURN NULL; END IF;
 UPDATE public.users SET name=coalesce(trim(new_name),name),phone=CASE WHEN change_phone THEN new_phone ELSE phone END WHERE id=$2;
 RETURN public.buyer_qa_profile($1,$2,$3,$4);
END $$;
CREATE FUNCTION public.buyer_qa_media_reserve(marker text, actor_id uuid, session_id uuid, approved_email text,
 media_id uuid, media_purpose text, media_type text, media_size int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE object_key text; image_extension text; n bigint; bytes bigint;
BEGIN
 IF media_purpose NOT IN ('avatar','profile_cover') OR media_type NOT IN ('image/webp','image/png','image/jpeg') OR media_size NOT BETWEEN 1 AND 5242880 THEN RETURN NULL; END IF;
 IF NOT public.buyer_qa_lock($1,$2,$3,$4) THEN RETURN NULL; END IF;
 SELECT count(*),coalesce(sum(size_bytes),0) INTO n,bytes FROM public.owned_private_media WHERE owner_id=$2;
 IF n>=25 OR bytes+media_size>52428800 THEN RETURN jsonb_build_object('quota',true); END IF;
 image_extension:=CASE media_type WHEN 'image/webp' THEN 'webp' WHEN 'image/png' THEN 'png' ELSE 'jpg' END;
 object_key:='private/v1/'||actor_id::text||'/'||media_id::text||'.'||image_extension;
 INSERT INTO public.owned_private_media(id,owner_id,purpose,target_id,object_key,content_type,size_bytes)
 VALUES($5,$2,$6,$2,object_key,$7,$8);
 RETURN jsonb_build_object('id',media_id,'key',object_key);
END $$;
CREATE FUNCTION public.buyer_qa_media_finish(marker text, actor_id uuid, session_id uuid, approved_email text, media_id uuid, accepted boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE asset record;
BEGIN
 IF NOT public.buyer_qa_lock($1,$2,$3,$4) THEN RETURN NULL; END IF;
 UPDATE public.owned_private_media SET state=CASE WHEN accepted THEN 'ready' ELSE 'failed' END
 WHERE id=$5 AND owner_id=$2 AND target_id=$2 AND purpose IN ('avatar','profile_cover') AND state='pending'
 RETURNING id,purpose INTO asset;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF NOT accepted THEN RETURN jsonb_build_object('failed',true); END IF;
 INSERT INTO public.buyer_qa_profile_media(owner_id,purpose,media_id) VALUES($2,asset.purpose,asset.id)
 ON CONFLICT(owner_id,purpose) DO UPDATE SET media_id=EXCLUDED.media_id;
 IF asset.purpose='avatar' THEN UPDATE public.users SET avatar_url='/api/buyer-qa/media/'||asset.id::text WHERE id=$2; END IF;
 RETURN public.buyer_qa_profile($1,$2,$3,$4);
END $$;
CREATE FUNCTION public.buyer_qa_media_read(marker text, actor_id uuid, session_id uuid, approved_email text, media_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('key',m.object_key,'contentType',m.content_type,'size',m.size_bytes)
 FROM public.owned_private_media m JOIN public.buyer_qa_profile_media p ON p.media_id=m.id AND p.owner_id=m.owner_id AND p.purpose=m.purpose
 WHERE m.id=$5 AND m.owner_id=$2 AND m.target_id=$2 AND m.state='ready' AND public.buyer_qa_active($1,$2,$3,$4)
$$;
REVOKE ALL ON FUNCTION public.buyer_qa_active(text,uuid,uuid,text),public.buyer_qa_lock(text,uuid,uuid,text),public.buyer_qa_profile(text,uuid,uuid,text),public.buyer_qa_update_profile(text,uuid,uuid,text,text,text,boolean),public.buyer_qa_media_reserve(text,uuid,uuid,text,uuid,text,text,int),public.buyer_qa_media_finish(text,uuid,uuid,text,uuid,boolean),public.buyer_qa_media_read(text,uuid,uuid,text,uuid) FROM PUBLIC;
