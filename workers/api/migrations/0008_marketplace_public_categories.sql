-- Only active public taxonomy, no product inventory or account metadata.
CREATE VIEW public.velnox_marketplace_public_categories WITH (security_barrier = true) AS
SELECT c.slug,
       left(COALESCE(NULLIF(btrim(c.name_th), ''), btrim(c.name)), 120) AS name,
       p.slug AS parent_slug,
       COALESCE(g.slug, p.slug, c.slug) AS root_slug,
       c.level,
       c.sort_order
FROM public.categories c
LEFT JOIN public.categories p ON p.id = c.parent_id
LEFT JOIN public.categories g ON g.id = p.parent_id
WHERE c.is_active
  AND c.slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(c.slug) <= 64
  AND length(COALESCE(NULLIF(btrim(c.name_th), ''), btrim(c.name))) > 0
  AND (
    (c.level = 1 AND c.parent_id IS NULL)
    OR (c.level = 2 AND p.level = 1 AND p.is_active AND p.parent_id IS NULL
        AND p.slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(p.slug) <= 64
        AND length(COALESCE(NULLIF(btrim(p.name_th), ''), btrim(p.name))) > 0)
    OR (c.level = 3 AND p.level = 2 AND p.is_active AND g.level = 1 AND g.is_active AND g.parent_id IS NULL
        AND p.slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(p.slug) <= 64
        AND g.slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(g.slug) <= 64
        AND length(COALESCE(NULLIF(btrim(p.name_th), ''), btrim(p.name))) > 0
        AND length(COALESCE(NULLIF(btrim(g.name_th), ''), btrim(g.name))) > 0)
  );
