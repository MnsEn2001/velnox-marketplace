-- Candidate: exact rendered checkout account for payment-only Sandbox.
-- No grants or flags here; native bearer-only RPCs remain available.
CREATE FUNCTION velnox_marketplace_auth.primary_checkout_owner_guard(p_token text,p_surface text,p_owner uuid)
RETURNS text LANGUAGE plpgsql SET search_path=pg_catalog AS $fn$
DECLARE actor uuid;
BEGIN
 SELECT p.user_id INTO actor FROM velnox_marketplace_auth.principal(p_token,p_surface) p
 JOIN public.users u ON u.id=p.user_id AND u.role='customer' AND public.center_primary_real_email(u.email)
 WHERE p_surface IN ('web','mobile');
 IF actor IS NULL THEN RETURN 'UNAUTHORIZED'; END IF;
 IF actor IS DISTINCT FROM p_owner THEN RETURN 'FORBIDDEN'; END IF;
 -- Acquire the same locks and in the same order as the original mutation RPCs.
 IF NOT velnox_marketplace_auth.buyer_lock(p_token,actor,p_surface,'marketplace') OR NOT EXISTS(
 SELECT 1 FROM public.users u WHERE u.id=actor AND u.role='customer' AND public.center_primary_real_email(u.email)
 ) THEN RETURN 'UNAUTHORIZED'; END IF;
 RETURN NULL;
END $fn$;
CREATE FUNCTION velnox_marketplace_auth.primary_checkout_buyer_ready_owned(p_token text,p_surface text,p_owner uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE denied text; result jsonb;
BEGIN
 denied:=velnox_marketplace_auth.primary_checkout_owner_guard(p_token,p_surface,p_owner);
 IF denied IS NOT NULL THEN RETURN jsonb_build_object('error',denied); END IF;
 result:=velnox_marketplace_auth.primary_checkout_buyer_ready(p_token,p_surface);
 RETURN CASE WHEN result ? 'error' THEN result ELSE result||jsonb_build_object('owner',p_owner) END;
END $fn$;
CREATE FUNCTION velnox_marketplace_auth.primary_checkout_issue_owned(p_token text,p_surface text,p_owner uuid,p_address uuid,p_cart uuid[],p_product uuid,p_variant uuid,p_quantity int,p_selections jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE denied text; result jsonb;
BEGIN
 denied:=velnox_marketplace_auth.primary_checkout_owner_guard(p_token,p_surface,p_owner);
 IF denied IS NOT NULL THEN RETURN jsonb_build_object('error',denied); END IF;
 result:=velnox_marketplace_auth.primary_checkout_issue(p_token,p_surface,p_address,p_cart,p_product,p_variant,p_quantity,p_selections);
 RETURN CASE WHEN result ? 'error' THEN result ELSE result||jsonb_build_object('owner',p_owner) END;
END $fn$;
CREATE FUNCTION velnox_marketplace_auth.primary_checkout_redeem_owned(p_token text,p_surface text,p_owner uuid,p_quote uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE denied text; result jsonb;
BEGIN
 denied:=velnox_marketplace_auth.primary_checkout_owner_guard(p_token,p_surface,p_owner);
 IF denied IS NOT NULL THEN RETURN jsonb_build_object('error',denied); END IF;
 result:=velnox_marketplace_auth.primary_checkout_redeem(p_token,p_surface,p_quote);
 RETURN CASE WHEN result ? 'error' THEN result ELSE result||jsonb_build_object('owner',p_owner) END;
END $fn$;
CREATE FUNCTION velnox_marketplace_auth.primary_checkout_batch_status_owned(p_token text,p_surface text,p_owner uuid,p_batch uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE denied text; result jsonb;
BEGIN
 denied:=velnox_marketplace_auth.primary_checkout_owner_guard(p_token,p_surface,p_owner);
 IF denied IS NOT NULL THEN RETURN jsonb_build_object('error',denied); END IF;
 result:=velnox_marketplace_auth.primary_checkout_batch_status(p_token,p_surface,p_batch);
 RETURN CASE WHEN result ? 'error' THEN result ELSE result||jsonb_build_object('owner',p_owner) END;
END $fn$;
CREATE FUNCTION velnox_marketplace_auth.primary_checkout_attach_session_owned(p_token text,p_surface text,p_owner uuid,p_batch uuid,p_session text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE denied text; result jsonb;
BEGIN
 denied:=velnox_marketplace_auth.primary_checkout_owner_guard(p_token,p_surface,p_owner);
 IF denied IS NOT NULL THEN RETURN jsonb_build_object('error',denied); END IF;
 result:=velnox_marketplace_auth.primary_checkout_attach_session(p_token,p_surface,p_batch,p_session);
 RETURN CASE WHEN result ? 'error' THEN result ELSE result||jsonb_build_object('owner',p_owner) END;
END $fn$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.primary_checkout_owner_guard(text,text,uuid),
 velnox_marketplace_auth.primary_checkout_buyer_ready_owned(text,text,uuid),
 velnox_marketplace_auth.primary_checkout_issue_owned(text,text,uuid,uuid,uuid[],uuid,uuid,int,jsonb),
 velnox_marketplace_auth.primary_checkout_redeem_owned(text,text,uuid,uuid),
 velnox_marketplace_auth.primary_checkout_batch_status_owned(text,text,uuid,uuid),
 velnox_marketplace_auth.primary_checkout_attach_session_owned(text,text,uuid,uuid,text) FROM PUBLIC;
