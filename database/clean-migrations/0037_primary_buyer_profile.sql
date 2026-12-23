-- Primary marketplace buyer profile and privately owned profile media. No base-table grants.
CREATE TABLE velnox_marketplace_auth.buyer_profile_media (
 owner_id uuid NOT NULL REFERENCES public.users(id),
 purpose text NOT NULL CHECK(purpose IN ('avatar','profile_cover')),
 media_id uuid NOT NULL REFERENCES public.owned_private_media(id),
 PRIMARY KEY(owner_id,purpose)
);
REVOKE ALL ON velnox_marketplace_auth.buyer_profile_media FROM PUBLIC;
CREATE FUNCTION velnox_marketplace_auth.buyer_active(token_digest text, actor_id uuid, surface text) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT coalesce($1 ~ '^[a-f0-9]{64}$' AND $3 IN ('web','mobile') AND EXISTS(
 SELECT 1 FROM public.users u JOIN velnox_marketplace_auth.sessions t ON t.user_id=u.id
 WHERE u.id=$2 AND t.token_hash=$1 AND t.surface=$3 AND u.role='customer' AND u.status='active'
 AND t.expires_at>statement_timestamp()),false);
$$;
CREATE FUNCTION velnox_marketplace_auth.buyer_profile(token_digest text, actor_id uuid, surface text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('id',u.id,'name',u.name,'email',u.email,'phone',u.phone,
 'emailVerified',u.email_verified_at IS NOT NULL,'memberSince',floor(extract(epoch FROM u.created_at)*1000),
 'avatarUrl',(SELECT (CASE WHEN $3='mobile' THEN '/api/mobile-auth/provisional/commerce/media/' ELSE '/api/auth/provisional/commerce/media/' END)||m.id::text FROM velnox_marketplace_auth.buyer_profile_media p JOIN public.owned_private_media m ON m.id=p.media_id AND m.owner_id=p.owner_id AND m.purpose=p.purpose AND m.state='ready' WHERE p.owner_id=u.id AND p.purpose='avatar'),
 'coverUrl',(SELECT (CASE WHEN $3='mobile' THEN '/api/mobile-auth/provisional/commerce/media/' ELSE '/api/auth/provisional/commerce/media/' END)||m.id::text FROM velnox_marketplace_auth.buyer_profile_media p JOIN public.owned_private_media m ON m.id=p.media_id AND m.owner_id=p.owner_id AND m.purpose=p.purpose AND m.state='ready' WHERE p.owner_id=u.id AND p.purpose='profile_cover'))
 FROM public.users u WHERE u.id=$2 AND velnox_marketplace_auth.buyer_active($1,$2,$3)
$$;
-- Mutations lock the active user and opaque-session row, then recheck authorization.
CREATE FUNCTION velnox_marketplace_auth.buyer_lock(token_digest text, actor_id uuid, surface text) RETURNS boolean
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF NOT velnox_marketplace_auth.buyer_active($1,$2,$3) THEN RETURN false; END IF;
 PERFORM 1 FROM public.users u WHERE u.id=$2 FOR UPDATE;
 PERFORM 1 FROM velnox_marketplace_auth.sessions t WHERE t.token_hash=$1 AND t.user_id=$2 AND t.surface=$3 FOR SHARE;
 RETURN velnox_marketplace_auth.buyer_active($1,$2,$3);
END $$;
CREATE FUNCTION velnox_marketplace_auth.buyer_update_profile(token_digest text, actor_id uuid, surface text,
 new_name text, new_phone text, change_phone boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF (new_name IS NOT NULL AND (length(trim(new_name)) NOT BETWEEN 2 AND 80 OR new_name ~ '[[:cntrl:]]')) OR
 (change_phone AND new_phone IS NOT NULL AND new_phone !~ '^[0-9+() -]{6,20}$') THEN RETURN NULL; END IF;
 IF NOT velnox_marketplace_auth.buyer_lock($1,$2,$3) THEN RETURN NULL; END IF;
 UPDATE public.users SET name=coalesce(trim(new_name),name),phone=CASE WHEN change_phone THEN new_phone ELSE phone END WHERE id=$2;
 RETURN velnox_marketplace_auth.buyer_profile($1,$2,$3);
END $$;
CREATE FUNCTION velnox_marketplace_auth.buyer_media_reserve(token_digest text, actor_id uuid, surface text,
 media_id uuid, media_purpose text, media_type text, media_size int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE object_key text; image_extension text; n bigint; bytes bigint;
BEGIN
 IF media_purpose NOT IN ('avatar','profile_cover') OR media_type NOT IN ('image/webp','image/png','image/jpeg') OR media_size NOT BETWEEN 1 AND 5242880 THEN RETURN NULL; END IF;
 IF NOT velnox_marketplace_auth.buyer_lock($1,$2,$3) THEN RETURN NULL; END IF;
 SELECT count(*),coalesce(sum(size_bytes),0) INTO n,bytes FROM public.owned_private_media WHERE owner_id=$2;
 IF n>=25 OR bytes+media_size>52428800 THEN RETURN jsonb_build_object('quota',true); END IF;
 image_extension:=CASE media_type WHEN 'image/webp' THEN 'webp' WHEN 'image/png' THEN 'png' ELSE 'jpg' END;
 object_key:='private/v1/'||actor_id::text||'/'||media_id::text||'.'||image_extension;
 INSERT INTO public.owned_private_media(id,owner_id,purpose,target_id,object_key,content_type,size_bytes)
 VALUES($4,$2,$5,$2,object_key,$6,$7);
 RETURN jsonb_build_object('id',media_id,'key',object_key);
END $$;
CREATE FUNCTION velnox_marketplace_auth.buyer_media_finish(token_digest text, actor_id uuid, surface text, media_id uuid, accepted boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE asset record;
BEGIN
 IF NOT velnox_marketplace_auth.buyer_lock($1,$2,$3) THEN RETURN NULL; END IF;
 UPDATE public.owned_private_media SET state=CASE WHEN accepted THEN 'ready' ELSE 'failed' END
 WHERE id=$4 AND owner_id=$2 AND target_id=$2 AND purpose IN ('avatar','profile_cover') AND state='pending'
 RETURNING id,purpose INTO asset;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF NOT accepted THEN RETURN jsonb_build_object('failed',true); END IF;
 INSERT INTO velnox_marketplace_auth.buyer_profile_media(owner_id,purpose,media_id) VALUES($2,asset.purpose,asset.id)
 ON CONFLICT(owner_id,purpose) DO UPDATE SET media_id=EXCLUDED.media_id;
 IF asset.purpose='avatar' THEN UPDATE public.users SET avatar_url='/api/auth/provisional/commerce/media/'||asset.id::text WHERE id=$2; END IF;
 RETURN velnox_marketplace_auth.buyer_profile($1,$2,$3);
END $$;
CREATE FUNCTION velnox_marketplace_auth.buyer_media_read(token_digest text, actor_id uuid, surface text, media_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('key',m.object_key,'contentType',m.content_type,'size',m.size_bytes)
 FROM public.owned_private_media m JOIN velnox_marketplace_auth.buyer_profile_media p ON p.media_id=m.id AND p.owner_id=m.owner_id AND p.purpose=m.purpose
 WHERE m.id=$4 AND m.owner_id=$2 AND m.target_id=$2 AND m.state='ready' AND velnox_marketplace_auth.buyer_active($1,$2,$3)
$$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.buyer_active(text,uuid,text),velnox_marketplace_auth.buyer_lock(text,uuid,text),velnox_marketplace_auth.buyer_profile(text,uuid,text),velnox_marketplace_auth.buyer_update_profile(text,uuid,text,text,text,boolean),velnox_marketplace_auth.buyer_media_reserve(text,uuid,text,uuid,text,text,int),velnox_marketplace_auth.buyer_media_finish(text,uuid,text,uuid,boolean),velnox_marketplace_auth.buyer_media_read(text,uuid,text,uuid) FROM PUBLIC;
