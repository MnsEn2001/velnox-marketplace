-- Explicit test-only shipping simulation. Never creates a tariff, payable quote,
-- order, stock hold, shipping label, dispatch or credit. Production offers
-- and the existing primary delivery/checkout functions are unchanged.
CREATE FUNCTION velnox_marketplace_auth.primary_test_delivery_preview(
 token_digest text, session_surface text,address_id uuid, cart_ids uuid[], buy_product uuid, buy_variant uuid,buy_quantity int,selections jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE base jsonb; shop jsonb; options jsonb; picked jsonb; selected text; shops jsonb:='[]';
 subtotal bigint; shipping bigint:=0; rounding bigint; remaining bigint; amount bigint; fee bigint; discount bigint;
 all_selected boolean:=true; final_shops jsonb:='[]';
BEGIN
 base:=velnox_marketplace_auth.primary_delivery_review(token_digest,session_surface,address_id,cart_ids,buy_product,buy_variant,buy_quantity,'[]'::jsonb);
 IF base ? 'error' THEN RETURN base; END IF;
 IF selections IS NULL OR jsonb_typeof(selections)<>'array' THEN RETURN jsonb_build_object('error','INVALID_SELECTION'); END IF;
 IF jsonb_array_length(selections)>100 OR EXISTS(
  SELECT 1 FROM jsonb_array_elements(selections) x(v)
  WHERE jsonb_typeof(v)<>'object' OR coalesce(v->>'shopId','') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
  OR coalesce(v->>'offerId','') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
  OR (SELECT count(*) FROM jsonb_object_keys(CASE WHEN jsonb_typeof(v)='object' THEN v ELSE '{}'::jsonb END))<>2
 ) THEN RETURN jsonb_build_object('error','INVALID_SELECTION'); END IF;
 IF (SELECT count(DISTINCT v->>'shopId') FROM jsonb_array_elements(selections) x(v))<>jsonb_array_length(selections)
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(selections) x(v) WHERE NOT EXISTS(
  SELECT 1 FROM jsonb_array_elements(base->'shops') y(s) WHERE s->>'shopId'=v->>'shopId'))
 THEN RETURN jsonb_build_object('error','INVALID_SELECTION'); END IF;
 FOR shop IN SELECT v FROM jsonb_array_elements(base->'shops') x(v) LOOP
  -- Stable IDs for this simulation only; never inserted in platform_delivery_offers.
  SELECT jsonb_agg(jsonb_build_object('offerId',md5('velnox:test-delivery:v1:'||(shop->>'shopId')||':'||code)::uuid,
   'carrierCode','simulation','serviceCode',code,'carrierName','ขนส่งจำลอง (ทดสอบ)','serviceName',label,
   'feeSatang',price,'fee',to_char(price::numeric/100,'FM999999999999990.00'),'minDays',days_min,'maxDays',days_max,'testOnly',true) ORDER BY price)
  INTO options FROM (VALUES ('standard','มาตรฐาน (ทดสอบ)',3500,3,5),('express','ด่วน (ทดสอบ)',6000,1,2)) f(code,label,price,days_min,days_max);
  SELECT v->>'offerId' INTO selected FROM jsonb_array_elements(selections) x(v) WHERE v->>'shopId'=shop->>'shopId';
  picked:=NULL;
  IF selected IS NULL THEN all_selected:=false;
  ELSE
   SELECT v INTO picked FROM jsonb_array_elements(options) x(v) WHERE v->>'offerId'=selected;
   IF picked IS NULL THEN RETURN jsonb_build_object('error','OFFER_UNAVAILABLE'); END IF;
   shipping:=shipping+(picked->>'feeSatang')::bigint;
  END IF;
  shops:=shops||jsonb_build_array(shop||jsonb_build_object('options',options,'deliveryAvailable',true,'selectedOfferId',selected,'shippingFee',picked->>'fee','discount',NULL,'total',NULL));
 END LOOP;
 subtotal:=((base->>'subtotal')::numeric*100)::bigint;
 IF subtotal+shipping>9007199254740991 THEN RETURN jsonb_build_object('error','INVALID_PRICE'); END IF;
 IF all_selected THEN
  rounding:=(subtotal+shipping)%100; remaining:=rounding;
  FOR shop IN SELECT v FROM jsonb_array_elements(shops) x(v) LOOP
   amount:=((shop->>'subtotal')::numeric*100)::bigint; fee:=((shop->>'shippingFee')::numeric*100)::bigint;
   discount:=least(remaining,amount); remaining:=remaining-discount;
   final_shops:=final_shops||jsonb_build_array(shop||jsonb_build_object('discount',to_char(discount::numeric/100,'FM999999999999990.00'),'total',to_char((amount+fee-discount)::numeric/100,'FM999999999999990.00')));
  END LOOP;
  shops:=final_shops;
 END IF;
 RETURN base||jsonb_build_object('shops',shops,'testOnly',true,'shippingEnvironment','simulation',
  'shippingTotal',CASE WHEN all_selected THEN to_char(shipping::numeric/100,'FM999999999999990.00') ELSE NULL END,
  'discount',CASE WHEN all_selected THEN to_char(rounding::numeric/100,'FM999999999999990.00') ELSE NULL END,
  'total',CASE WHEN all_selected THEN to_char((subtotal+shipping-rounding)::numeric/100,'FM999999999999990.00') ELSE NULL END);
END $$;
REVOKE ALL ON FUNCTION velnox_marketplace_auth.primary_test_delivery_preview(text,text,uuid,uuid[],uuid,uuid,int,jsonb) FROM PUBLIC;
