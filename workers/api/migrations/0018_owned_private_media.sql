-- Private media inventory; no public URL is generated or stored.
CREATE TABLE owned_private_media (
 id uuid PRIMARY KEY,
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 purpose text NOT NULL CHECK (purpose IN ('avatar','profile_cover','shop_logo','shop_cover','product_image','product_video')),
 target_id uuid NOT NULL,
 object_key text NOT NULL UNIQUE CHECK (object_key ~ '^private/v1/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp|mp4)$'),
 content_type text NOT NULL CHECK (content_type IN ('image/jpeg','image/png','image/webp','video/mp4')),
 size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 12582912),
 duration_seconds double precision,
 state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','ready','failed')),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK ((purpose='product_video' AND content_type='video/mp4' AND duration_seconds>0 AND duration_seconds<=60)
   OR (purpose<>'product_video' AND content_type<>'video/mp4' AND size_bytes<=5242880 AND duration_seconds IS NULL)),
 CHECK (object_key='private/v1/'||owner_id::text||'/'||id::text||'.'||CASE content_type WHEN 'image/jpeg' THEN 'jpg' WHEN 'image/png' THEN 'png' WHEN 'image/webp' THEN 'webp' WHEN 'video/mp4' THEN 'mp4' END),
 CHECK ((purpose IN ('avatar','profile_cover') AND target_id=owner_id) OR purpose NOT IN ('avatar','profile_cover'))
);
CREATE INDEX owned_private_media_owner_state ON owned_private_media(owner_id,state);
