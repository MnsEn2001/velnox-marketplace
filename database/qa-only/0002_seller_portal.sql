-- PRIVATE prelaunch only. Apply to the explicitly marked primary DB only
-- after review. This migration grants no access and inserts no credentials.
DO $$
BEGIN
 IF to_regclass('public.velnox_qa_environment') IS NULL THEN
   RAISE EXCEPTION 'prelaunch marker table missing';
 END IF;
END $$;
CREATE SCHEMA velnox_seller_qa;
REVOKE ALL ON SCHEMA velnox_seller_qa FROM PUBLIC;
CREATE TABLE velnox_seller_qa.accounts (
 user_id uuid PRIMARY KEY REFERENCES public.users(id),
 email text UNIQUE NOT NULL CHECK(email=lower(email) AND length(email)<=254 AND email ~ '^[^[:space:]@]+@[^[:space:]@]+\.invalid$'),
 password_hash text NOT NULL CHECK(password_hash ~ '^\$pbkdf2-sha256\$i=600000\$[a-f0-9]{32}\$[a-f0-9]{64}$'),
 credential_version integer NOT NULL DEFAULT 1 CHECK(credential_version > 0),
 enabled boolean NOT NULL DEFAULT false
);
CREATE TABLE velnox_seller_qa.sessions (
 token_hash text PRIMARY KEY CHECK(token_hash ~ '^[a-f0-9]{64}$'),
 user_id uuid NOT NULL REFERENCES velnox_seller_qa.accounts(user_id),
 credential_version integer NOT NULL,
 expires_at timestamptz NOT NULL,
 revoked boolean NOT NULL DEFAULT false
);
CREATE TABLE velnox_seller_qa.rate_windows (
 key text PRIMARY KEY CHECK(key ~ '^[a-f0-9]{64}$'),
 hits integer NOT NULL CHECK(hits BETWEEN 1 AND 1000000),
 window_end timestamptz NOT NULL
);
CREATE INDEX ON velnox_seller_qa.sessions(expires_at);
CREATE INDEX ON velnox_seller_qa.rate_windows(window_end);

-- All functions use a pinned search path and fully qualified table names.
CREATE FUNCTION velnox_seller_qa.marked(marker text) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT coalesce(marker ~ '^[a-f0-9]{64}$' AND EXISTS(
   SELECT 1 FROM public.velnox_qa_environment e WHERE e.marker=$1),false);
$$;
CREATE FUNCTION velnox_seller_qa.actor(marker text, token text) RETURNS uuid
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT a.user_id FROM velnox_seller_qa.sessions s
 JOIN velnox_seller_qa.accounts a ON a.user_id=s.user_id
 JOIN public.users u ON u.id=a.user_id
 JOIN public.sellers se ON se.user_id=u.id
 WHERE velnox_seller_qa.marked($1) AND s.token_hash=$2 AND NOT s.revoked AND s.expires_at>now()
   AND a.enabled AND a.credential_version=s.credential_version AND lower(u.email)=a.email
   AND u.role='seller' AND u.status='active' AND se.verification_status='verified'
   AND EXISTS (SELECT 1 FROM public.shops sh WHERE sh.seller_id=se.id AND sh.status='active')
$$;
CREATE FUNCTION velnox_seller_qa.ready(marker text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT velnox_seller_qa.marked($1) AND EXISTS (
 SELECT 1 FROM velnox_seller_qa.accounts a JOIN public.users u ON u.id=a.user_id
 JOIN public.sellers se ON se.user_id=u.id
 WHERE a.enabled AND lower(u.email)=a.email AND u.role='seller' AND u.status='active'
 AND se.verification_status='verified' AND EXISTS(SELECT 1 FROM public.shops sh WHERE sh.seller_id=se.id AND sh.status='active'));
$$;
CREATE FUNCTION velnox_seller_qa.rate(marker text, ip_hash text, email_hash text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE ip_hits integer; email_hits integer;
BEGIN
 IF NOT velnox_seller_qa.marked(marker) OR ip_hash IS NULL OR email_hash IS NULL OR ip_hash=email_hash OR ip_hash !~ '^[a-f0-9]{64}$' OR email_hash !~ '^[a-f0-9]{64}$' THEN RETURN false; END IF;
 -- Charge IP first; a blocked IP may not allocate an unbounded stream of
 -- guessed subject rows. Prefixes are HMAC-derived and distinct.
 INSERT INTO velnox_seller_qa.rate_windows AS w(key,hits,window_end)
 VALUES(ip_hash,1,now()+interval '15 minutes')
 ON CONFLICT(key) DO UPDATE SET hits=CASE WHEN w.window_end<=now() THEN 1 ELSE least(w.hits+1,1000000) END,
 window_end=CASE WHEN w.window_end<=now() THEN excluded.window_end ELSE w.window_end END
 RETURNING hits INTO ip_hits;
 IF ip_hits>60 THEN RETURN false; END IF;
 INSERT INTO velnox_seller_qa.rate_windows AS w(key,hits,window_end)
 VALUES(email_hash,1,now()+interval '15 minutes')
 ON CONFLICT(key) DO UPDATE SET hits=CASE WHEN w.window_end<=now() THEN 1 ELSE least(w.hits+1,1000000) END,
 window_end=CASE WHEN w.window_end<=now() THEN excluded.window_end ELSE w.window_end END
 RETURNING hits INTO email_hits;
 RETURN email_hits<=8;
END $$;
CREATE FUNCTION velnox_seller_qa.login_candidate(marker text, login_email text)
RETURNS TABLE(user_id uuid,password_hash text,credential_version integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT a.user_id,a.password_hash,a.credential_version
 FROM velnox_seller_qa.accounts a JOIN public.users u ON u.id=a.user_id
 JOIN public.sellers se ON se.user_id=u.id
 WHERE velnox_seller_qa.marked($1) AND a.enabled AND a.email=lower($2) AND lower(u.email)=a.email
 AND u.role='seller' AND u.status='active' AND se.verification_status='verified'
 AND EXISTS(SELECT 1 FROM public.shops sh WHERE sh.seller_id=se.id AND sh.status='active');
$$;
CREATE FUNCTION velnox_seller_qa.issue(marker text, actor_id uuid, version integer, session_hash text) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH eligible AS (
 SELECT a.user_id,a.credential_version FROM velnox_seller_qa.accounts a
 JOIN public.users u ON u.id=a.user_id JOIN public.sellers se ON se.user_id=u.id
 JOIN public.shops sh ON sh.seller_id=se.id AND sh.status='active'
 WHERE velnox_seller_qa.marked($1) AND a.user_id=$2 AND a.credential_version=$3 AND a.enabled
 AND lower(u.email)=a.email AND u.role='seller' AND u.status='active' AND se.verification_status='verified'
 ORDER BY sh.id LIMIT 1 FOR SHARE OF a,u,se,sh
 ), inserted AS (
 INSERT INTO velnox_seller_qa.sessions(token_hash,user_id,credential_version,expires_at)
 SELECT $4,user_id,credential_version,now()+interval '15 minutes' FROM eligible
 RETURNING user_id)
 SELECT count(*)=1 FROM inserted;
$$;
CREATE FUNCTION velnox_seller_qa.me(marker text, token text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('id',u.id,'name',u.name,'role','seller','email',a.email,'sellerAccess',true)
 FROM public.users u JOIN velnox_seller_qa.accounts a ON a.user_id=u.id
 WHERE u.id=velnox_seller_qa.actor($1,$2)
$$;
CREATE FUNCTION velnox_seller_qa.logout(marker text, token text) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH revoked AS (
 UPDATE velnox_seller_qa.sessions SET revoked=true
 WHERE velnox_seller_qa.marked($1) AND token_hash=$2 AND NOT revoked RETURNING user_id)
 SELECT count(*)=1 FROM revoked;
$$;
CREATE FUNCTION velnox_seller_qa.shop(marker text, token text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('isSeller',true,'status','approved','seller',jsonb_build_object('id',se.id,'name',se.business_name,'verificationStatus','verified'),
 'shops', coalesce((SELECT jsonb_agg(jsonb_build_object('id',sh.id,'name',sh.name,'slug',sh.slug,'status',sh.status) ORDER BY sh.id)
 FROM public.shops sh WHERE sh.seller_id=se.id AND sh.status='active'),'[]'::jsonb))
 FROM public.sellers se WHERE se.user_id=velnox_seller_qa.actor($1,$2)
$$;
CREATE FUNCTION velnox_seller_qa.products(marker text, token text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT CASE WHEN a.id IS NULL THEN NULL ELSE coalesce((SELECT jsonb_agg(rowdata ORDER BY created_at DESC,id) FROM (
 SELECT p.id,p.created_at,jsonb_build_object('id',p.id,'shopId',p.shop_id,'name',p.name,'slug',p.slug,'categoryId',p.category_id,
 'categorySlug',cat.slug,'price',p.price::numeric/100,'currency',p.currency,'status',p.status,
 'inventory',jsonb_build_object('quantity',p.total_quantity,'reservedQuantity',p.reserved_quantity,'available',p.total_quantity-p.reserved_quantity)) rowdata
 FROM public.products p JOIN public.shops sh ON sh.id=p.shop_id AND sh.status='active'
 JOIN public.sellers se ON se.id=sh.seller_id
 JOIN public.categories cat ON cat.id=p.category_id
 WHERE se.user_id=a.id ORDER BY p.created_at DESC,p.id LIMIT 500) x),'[]'::jsonb) END
 FROM (SELECT velnox_seller_qa.actor($1,$2) id) a
$$;
-- A deliberately narrow draft route: no publishing, files, variants or payment.
CREATE FUNCTION velnox_seller_qa.draft(marker text, token text, shop_id uuid, category_id uuid, product_name text,
 product_description text, price_minor bigint, original_minor bigint, quantity integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor_id uuid; new_id uuid:=gen_random_uuid(); item jsonb;
BEGIN
 IF product_name IS NULL OR length(trim(product_name)) NOT BETWEEN 1 AND 160 OR product_description IS NULL OR length(product_description)>4000 OR
 price_minor IS NULL OR price_minor NOT BETWEEN 100 AND 10000000000 OR price_minor%100<>0 OR
 (original_minor IS NOT NULL AND (original_minor<price_minor OR original_minor>10000000000 OR original_minor%100<>0)) OR
 quantity IS NULL OR quantity NOT BETWEEN 0 AND 1000000 THEN RETURN NULL; END IF;
 actor_id:=velnox_seller_qa.actor(marker,token);
 IF actor_id IS NULL THEN RETURN NULL; END IF;
 -- Serialize quota per synthetic account and re-check session and eligibility
 -- after waiting; lock the business records against concurrent suspension.
 PERFORM a.user_id FROM velnox_seller_qa.accounts a WHERE a.user_id=actor_id FOR UPDATE;
 PERFORM s.token_hash FROM velnox_seller_qa.sessions s WHERE s.token_hash=token AND s.user_id=actor_id FOR SHARE;
 IF NOT FOUND OR velnox_seller_qa.actor(marker,token) IS DISTINCT FROM actor_id THEN RETURN NULL; END IF;
 PERFORM sh.id FROM public.shops sh JOIN public.sellers se ON se.id=sh.seller_id
 JOIN public.users u ON u.id=se.user_id JOIN public.categories c ON c.id=$4
 WHERE sh.id=$3 AND sh.status='active' AND se.verification_status='verified' AND u.id=actor_id
 AND u.role='seller' AND u.status='active' AND c.is_active FOR SHARE OF sh,se,u,c;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF (SELECT count(*) FROM public.products p WHERE p.shop_id=$3 AND p.status='draft')>=50 THEN RETURN NULL; END IF;
 INSERT INTO public.products(id,shop_id,category_id,name,slug,description,price,original_price,currency,total_quantity,reserved_quantity,status,images)
 VALUES(new_id,$3,$4,trim(product_name),'draft-'||new_id::text,product_description,price_minor,original_minor,'THB',quantity,0,'draft','[]'::jsonb)
 RETURNING jsonb_build_object('id',id,'shopId',products.shop_id,'categoryId',products.category_id,'name',name,'status',status,'price',price::numeric/100,'inventory',jsonb_build_object('quantity',total_quantity,'reservedQuantity',reserved_quantity,'available',total_quantity)) INTO item;
 RETURN item;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA velnox_seller_qa FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA velnox_seller_qa FROM PUBLIC;
