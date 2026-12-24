-- Prelaunch product form: active taxonomy only. The same scoped session predicate
-- as shop/products protects the read; no base-table permissions for the runtime.
CREATE FUNCTION velnox_seller_qa.categories(marker text, token text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT CASE WHEN velnox_seller_qa.actor($1,$2) IS NULL THEN NULL ELSE
   coalesce((SELECT jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'nameTh',c.name_th,'nameEn',c.name_en,'level',c.level) ORDER BY c.level,c.sort_order,c.slug)
   FROM (SELECT id,name,name_th,name_en,level,sort_order,slug FROM public.categories WHERE is_active ORDER BY level,sort_order,slug LIMIT 256) c),'[]'::jsonb) END;
$$;
REVOKE ALL ON FUNCTION velnox_seller_qa.categories(text,text) FROM PUBLIC;
