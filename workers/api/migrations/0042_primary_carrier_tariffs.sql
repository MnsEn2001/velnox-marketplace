-- Company-managed primary marketplace tariffs; never seed or claim carrier rates.
-- Migration 0041 supplies the real MFA Center operator actor, not the QA actor.
CREATE TABLE public.center_primary_carrier_tariff_grants (
 user_id uuid PRIMARY KEY REFERENCES public.center_primary_staff_credentials(user_id) ON DELETE RESTRICT,
 enabled boolean NOT NULL DEFAULT false,
 granted_at timestamptz NOT NULL DEFAULT statement_timestamp()
);
CREATE TABLE public.center_primary_carrier_tariff_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 actor_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 offer_id uuid NOT NULL REFERENCES public.platform_delivery_offers(id) ON DELETE RESTRICT,
 operation text NOT NULL CHECK(operation IN ('create','disable')),
 source_reference text NOT NULL CHECK(char_length(btrim(source_reference)) BETWEEN 1 AND 240),
 tariff_snapshot jsonb NOT NULL,
 occurred_at timestamptz NOT NULL DEFAULT statement_timestamp(),
 UNIQUE(offer_id,operation)
);
REVOKE ALL ON TABLE public.center_primary_carrier_tariff_grants,public.center_primary_carrier_tariff_events FROM PUBLIC;
-- Keep the existing test uniqueness exactly; allow a new primary UUID only after
-- disabling the old version. The existing order selection FK remains untouched.
CREATE UNIQUE INDEX platform_delivery_offers_test_unique ON public.platform_delivery_offers(shop_id,carrier_code,service_code,postal_prefix,is_test) WHERE is_test;
CREATE UNIQUE INDEX platform_delivery_offers_primary_active_unique ON public.platform_delivery_offers(shop_id,carrier_code,service_code,postal_prefix) WHERE NOT is_test AND active;
DO $migration$
DECLARE constraint_name text;
BEGIN
 SELECT c.conname INTO STRICT constraint_name FROM pg_constraint c
 WHERE c.conrelid='public.platform_delivery_offers'::regclass AND c.contype='u'
 AND (SELECT array_agg(a.attname::text ORDER BY x.ordinality) FROM unnest(c.conkey) WITH ORDINALITY x(attnum,ordinality)
 JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=x.attnum)=ARRAY['shop_id','carrier_code','service_code','postal_prefix','is_test'];
 EXECUTE format('ALTER TABLE public.platform_delivery_offers DROP CONSTRAINT %I',constraint_name);
END $migration$;

CREATE FUNCTION public.center_primary_carrier_tariff_actor(target_marker text,session_hash text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE actor uuid;
BEGIN
 actor:=public.center_primary_operator_actor(target_marker,session_hash);
 IF actor IS NULL THEN RETURN NULL; END IF;
 PERFORM 1 FROM public.center_primary_carrier_tariff_grants g WHERE g.user_id=actor AND g.enabled FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN actor;
END $fn$;
REVOKE ALL ON FUNCTION public.center_primary_carrier_tariff_actor(text,text) FROM PUBLIC;

CREATE FUNCTION public.center_primary_carrier_tariff_list(target_marker text,session_hash text,filter_shop uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE actor uuid; shop_rows jsonb; rate_rows jsonb;
BEGIN
 actor:=public.center_primary_carrier_tariff_actor(target_marker,session_hash);
 IF actor IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Carrier tariff access denied'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.name,q.id),'[]'::jsonb) INTO shop_rows FROM (
  SELECT sh.id,sh.name FROM public.shops sh JOIN public.sellers s ON s.id=sh.seller_id
  JOIN public.users u ON u.id=s.user_id JOIN velnox_marketplace_auth.credentials c ON c.user_id=u.id
  WHERE sh.status='active' AND s.verification_status='verified' AND u.status='active'
  AND u.role IN ('customer','seller') AND u.id<>actor AND public.center_primary_real_email(u.email)
  AND (filter_shop IS NULL OR sh.id=filter_shop) ORDER BY sh.name,sh.id LIMIT 100
 ) q;
 SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.active DESC,q.valid_until DESC,q.id),'[]'::jsonb) INTO rate_rows FROM (
  SELECT f.id,f.shop_id,sh.name shop_name,f.carrier_code,f.service_code,f.carrier_name,f.service_name,
  f.postal_prefix,f.fee_satang,f.min_days,f.max_days,f.valid_until,f.active
  FROM public.platform_delivery_offers f JOIN public.shops sh ON sh.id=f.shop_id JOIN public.sellers s ON s.id=sh.seller_id
  JOIN public.users u ON u.id=s.user_id JOIN velnox_marketplace_auth.credentials c ON c.user_id=u.id
  WHERE NOT f.is_test AND u.role IN ('customer','seller') AND u.id<>actor AND public.center_primary_real_email(u.email)
  AND (filter_shop IS NULL OR sh.id=filter_shop) ORDER BY f.active DESC,f.valid_until DESC,f.id LIMIT 100
 ) q;
 RETURN jsonb_build_object('scope','primary_marketplace','shops',shop_rows,'rates',rate_rows);
END $fn$;
REVOKE ALL ON FUNCTION public.center_primary_carrier_tariff_list(text,text,uuid) FROM PUBLIC;

CREATE FUNCTION public.center_primary_carrier_tariff_create(target_marker text,session_hash text,target_shop uuid,
 carrier text,service text,carrier_label text,service_label text,coverage text,fee bigint,minimum_days int,maximum_days int,
 expiry timestamptz,source_ref text)
RETURNS TABLE(offer_id uuid,audit_id uuid) LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE actor uuid; new_offer public.platform_delivery_offers%ROWTYPE; event_id uuid;
BEGIN
 actor:=public.center_primary_carrier_tariff_actor(target_marker,session_hash);
 IF actor IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Carrier tariff access denied'; END IF;
 IF target_shop IS NULL OR carrier IS NULL OR carrier !~ '^[a-z0-9_-]{1,40}$' OR service IS NULL OR service !~ '^[a-z0-9_-]{1,40}$'
 OR carrier_label IS NULL OR char_length(btrim(carrier_label)) NOT BETWEEN 1 AND 100 OR carrier_label ~ '[[:cntrl:]]'
 OR service_label IS NULL OR char_length(btrim(service_label)) NOT BETWEEN 1 AND 100 OR service_label ~ '[[:cntrl:]]'
 OR coverage IS NULL OR coverage !~ '^[0-9]{2,5}$' OR fee IS NULL OR fee NOT BETWEEN 0 AND 10000000 OR fee%100<>0
 OR minimum_days IS NULL OR minimum_days NOT BETWEEN 1 AND 60 OR maximum_days IS NULL OR maximum_days NOT BETWEEN minimum_days AND 60
 OR expiry IS NULL OR expiry<=statement_timestamp()+interval '1 minute' OR expiry>statement_timestamp()+interval '366 days'
 OR source_ref IS NULL OR char_length(btrim(source_ref)) NOT BETWEEN 1 AND 240 OR source_ref ~ '[[:cntrl:]]'
 THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid documented tariff'; END IF;
 -- Lock eligible primary shop and its current owner/verification for this write.
 PERFORM 1 FROM public.shops sh JOIN public.sellers s ON s.id=sh.seller_id
 JOIN public.users u ON u.id=s.user_id JOIN velnox_marketplace_auth.credentials c ON c.user_id=u.id
 WHERE sh.id=target_shop AND sh.status='active' AND s.verification_status='verified' AND u.status='active'
 AND u.role IN ('customer','seller') AND u.id<>actor AND public.center_primary_real_email(u.email) FOR SHARE OF sh,s,u,c;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='Shop not eligible'; END IF;
 -- Active uniqueness serializes concurrent creates; no UPSERT or reactivation.
 INSERT INTO public.platform_delivery_offers(shop_id,carrier_code,service_code,carrier_name,service_name,postal_prefix,
 fee_satang,min_days,max_days,valid_until,active,is_test)
 VALUES(target_shop,carrier,service,btrim(carrier_label),btrim(service_label),coverage,fee,minimum_days,maximum_days,expiry,true,false)
 RETURNING * INTO new_offer;
 INSERT INTO public.center_primary_carrier_tariff_events(actor_user_id,offer_id,operation,source_reference,tariff_snapshot)
 VALUES(actor,new_offer.id,'create',btrim(source_ref),to_jsonb(new_offer)) RETURNING id INTO event_id;
 RETURN QUERY SELECT new_offer.id,event_id;
END $fn$;
REVOKE ALL ON FUNCTION public.center_primary_carrier_tariff_create(text,text,uuid,text,text,text,text,text,bigint,int,int,timestamptz,text) FROM PUBLIC;

CREATE FUNCTION public.center_primary_carrier_tariff_disable(target_marker text,session_hash text,target_offer uuid,disable_reason text)
RETURNS TABLE(offer_id uuid,audit_id uuid) LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE actor uuid; existing public.platform_delivery_offers%ROWTYPE; event_id uuid;
BEGIN
 actor:=public.center_primary_carrier_tariff_actor(target_marker,session_hash);
 IF actor IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Carrier tariff access denied'; END IF;
 IF target_offer IS NULL OR disable_reason IS NULL OR char_length(btrim(disable_reason)) NOT BETWEEN 1 AND 240 OR disable_reason ~ '[[:cntrl:]]'
 THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid disable reason'; END IF;
 SELECT f.* INTO existing FROM public.platform_delivery_offers f JOIN public.shops sh ON sh.id=f.shop_id
 JOIN public.sellers s ON s.id=sh.seller_id JOIN public.users u ON u.id=s.user_id
 JOIN velnox_marketplace_auth.credentials c ON c.user_id=u.id
 WHERE f.id=target_offer AND NOT f.is_test AND u.role IN ('customer','seller') AND u.id<>actor AND public.center_primary_real_email(u.email)
 FOR UPDATE OF f FOR SHARE OF sh,s,u,c;
 IF NOT FOUND THEN RETURN; END IF;
 IF NOT existing.active THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='Rate already disabled'; END IF;
 UPDATE public.platform_delivery_offers f SET active=false WHERE f.id=existing.id AND f.active AND NOT f.is_test;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='Rate changed'; END IF;
 INSERT INTO public.center_primary_carrier_tariff_events(actor_user_id,offer_id,operation,source_reference,tariff_snapshot)
 VALUES(actor,existing.id,'disable',btrim(disable_reason),to_jsonb(existing)||jsonb_build_object('active',false)) RETURNING id INTO event_id;
 RETURN QUERY SELECT existing.id,event_id;
END $fn$;
REVOKE ALL ON FUNCTION public.center_primary_carrier_tariff_disable(text,text,uuid,text) FROM PUBLIC;
