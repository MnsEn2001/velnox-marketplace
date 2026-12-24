import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {randomBytes,randomUUID} from "node:crypto";
import {createRequire} from "node:module";
import {Hono} from "hono";
import {createApplication} from "../../workers/api/src/app.ts";
import {primaryBuyerGateway} from "../../packages/shared/cloudflare/primary-buyer-gateway.mjs";
import {createPrimaryDeliveryPreviewRoutes} from "../../workers/api/src/routes/primary-delivery-preview.ts";
import {BuyerShippingService} from "../../workers/api/src/modules/shipping/buyer-shipping.ts";
import {hashToken} from "../../workers/api/src/core/security/password.ts";
import type {IDatabaseClient} from "../../workers/api/src/core/database/db-client.ts";
const require=createRequire(import.meta.url);
assert.equal(process.env.VELNOX_PROVISIONAL_DISPOSABLE,"1");
const port=Number(process.env.VELNOX_PROVISIONAL_PORT);
assert(Number.isSafeInteger(port)&&port>1024&&port<65536);
const pg=require(process.env.VELNOX_PROVISIONAL_PG_MODULE||"pg");
const client=new pg.Client({host:"127.0.0.1",port,user:"velnox_qa",database:"postgres",ssl:false});
await client.connect();
try{
 for(const sql of ["0001_identity.sql","0002_marketplace_core.sql","0003_commerce_core.sql","0004_payment_ledger.sql",
 "0010_identity_verification_limits.sql","0011_buyer_shipping.sql","0024_provisional_buyer_accounts.sql","0033_primary_marketplace_accounts.sql","0036_primary_buyer_cart_address.sql","0039_primary_delivery_preview.sql","0050_primary_delivery_review.sql","0052_primary_test_delivery_preview.sql","0060_primary_delivery_expected_owner.sql","0066_primary_variant_selection_required.sql"])
  await client.query(readFileSync((process.env.LINEAGE==="worker"?"workers/api/migrations/":"database/clean-migrations/")+sql,"utf8"));
 const db:IDatabaseClient={async query<T>(sql:string,params?:unknown[]){
  const r=await client.query(sql,params);return {rows:r.rows as T[],rowCount:r.rowCount??0};
 },async transaction(){throw new Error("No commerce transaction permitted here");}};
 const api=new Hono();api.route("/api/primary-delivery",createPrimaryDeliveryPreviewRoutes({database:()=>db}));
 const environment={AUTH_PRIMARY_MARKETPLACE_ENABLED:"1",PRIMARY_DELIVERY_PREVIEW_ENABLED:"0",PRIMARY_DELIVERY_REVIEW_ENABLED:"0",PRIMARY_TEST_DELIVERY_PREVIEW_ENABLED:"0",AUTH_PROVISIONAL_DATABASE_URL:"injected-loopback"};
 const gatewayEnv={VELNOX_API:{fetch:(request:Request)=>api.fetch(request,environment)}},origin="https://velshop.pages.dev";
 async function account(email:string){
  const passwordHash="$velnox-bcrypt12-hmac-v1$$2a$12$"+".".repeat(53),web=randomBytes(32).toString("hex"),mobile=randomBytes(32).toString("hex");
  const id=(await client.query("SELECT velnox_marketplace_auth.register_buyer($1,'Fixture Buyer',$2) id",[email,passwordHash])).rows[0].id;
  for(const [token,surface] of [[web,"web"],[mobile,"mobile"]]){
   assert((await client.query("SELECT velnox_marketplace_auth.issue_session($1,$2,$3,$4) ok",[id,passwordHash,await hashToken(token),surface])).rows[0].ok);
  }
  const address=(await client.query("INSERT INTO public.addresses(user_id,recipient_name,phone,line1,city,postal_code) VALUES($1,'Fixture','000000000','Fixture Lane','Bangkok','10100') RETURNING id",[id])).rows[0].id;
  return {id,web,mobile,address};
 }
 const a=await account("buyer-one@example.invalid"),b=await account("buyer-two@example.invalid");
 const supplier=randomUUID(),seller=randomUUID(),shop=randomUUID(),product=randomUUID();
 await client.query("INSERT INTO public.users(id,email) VALUES($1,'supplier@example.invalid')",[supplier]);
 await client.query("INSERT INTO public.sellers(id,user_id,business_name,business_type,verification_status) VALUES($1,$2,'Fixture supplier','individual','verified')",[seller,supplier]);
 await client.query("INSERT INTO public.shops(id,seller_id,name,slug) VALUES($1,$2,'Fixture shop',$1::uuid::text)",[shop,seller]);
 await client.query("INSERT INTO public.products(id,shop_id,category_id,name,slug,price,status,total_quantity) VALUES($1,$2,'00000000-0000-0000-0000-000000000001','Fixture product',$1::uuid::text,10035,'published',10)",[product,shop]);
 const cart=(await client.query("INSERT INTO public.carts(user_id) VALUES($1) RETURNING id",[a.id])).rows[0].id;
 const item=(await client.query("INSERT INTO public.cart_items(cart_id,product_id,quantity) VALUES($1,$2,2) RETURNING id",[cart,product])).rows[0].id;
 const call=(body:unknown,token=a.web,mobile=false,base=origin,review=false,test=false,expected:string|undefined=mobile?undefined:token===b.web?b.id:a.id)=>primaryBuyerGateway({request:new Request(base+
  "/api/"+(mobile?"mobile-auth":"auth")+"/provisional/commerce/shipping/"+(test?"test-review":review?"review":"quote"),{method:"POST",
  headers:{"Content-Type":"application/json",...(expected!==undefined?{"X-Velnox-Commerce-Owner":expected}:{}),...(mobile?{Authorization:"Bearer "+token}:{Origin:base,Cookie:"velnox_provisional="+token})},
  body:JSON.stringify(body)}),env:gatewayEnv});
 const liveApp=createApplication();
 const liveEnv={ENVIRONMENT:"production",AUTH_PRIMARY_MARKETPLACE_ENABLED:"1",PRIMARY_DELIVERY_PREVIEW_ENABLED:"1",PRIMARY_DELIVERY_REVIEW_ENABLED:"0",AUTH_PROVISIONAL_DATABASE_URL:"unused-no-db"};
 const live=()=>liveApp.request("https://velnox-identity.internal/api/primary-delivery/web/shipping/review",{method:"POST",headers:{Origin:"https://velshop.pages.dev","Content-Type":"application/json","X-Velnox-Primary-Buyer-Gateway":"1"},body:"{}"},liveEnv as any);
 let gate=await live();assert.equal(gate.status,503);assert.equal((await gate.json()).error.code,"MARKETPLACE_NOT_READY");
 liveEnv.PRIMARY_DELIVERY_REVIEW_ENABLED="1";gate=await live();assert.equal(gate.status,401);assert.equal((await gate.json()).error.code,"UNAUTHORIZED");
 const fulfillmentUrl="https://velnox-identity.internal/api/primary-seller-fulfillment/shops/11111111-1111-4111-8111-111111111111/origin";
 const sellerEnv={ENVIRONMENT:"production",AUTH_PRIMARY_MARKETPLACE_ENABLED:"1",PRIMARY_SELLER_FULFILLMENT_ENABLED:"1",PRIMARY_SELLER_FULFILLMENT_DATABASE_URL:"unused-no-db"};
 const sellerGate=await liveApp.request(fulfillmentUrl,{headers:{Origin:"https://velseller.pages.dev","X-Velnox-Primary-Seller-Fulfillment-Gateway":"1"}},sellerEnv as any);
 assert.equal(sellerGate.status,401);assert.equal((await sellerGate.json()).error.code,"UNAUTHORIZED");
 const request={addressId:a.address,cartItemIds:[item],selections:[]};
 assert.equal((await call(request)).status,503);
 environment.PRIMARY_DELIVERY_PREVIEW_ENABLED="1";
 assert.equal((await call({...request,addressId:b.address})).status,404);
 assert.equal((await call(request,b.web)).status,404);
 const noOffers=await call(request);
 assert.equal(noOffers.status,422);assert.equal((await noOffers.json()).error.code,"NO_DELIVERY_OFFERS");
 assert.equal((await call(request,a.web,false,origin,true)).status,503);
 environment.PRIMARY_DELIVERY_REVIEW_ENABLED="1";
 assert.equal((await call(request,b.web,false,origin,true,false,a.id)).status,403);
 assert.equal((await call(request,a.web,false,origin,true,false,b.id)).status,403);
 assert.equal((await call(request,a.web,false,origin,true,false,"missing")).status,400);
 assert.equal((await call(request,a.mobile,true,origin,true,false,b.id)).status,403);
 assert.equal((await call(request,a.mobile,true,origin,true,false,a.id)).status,200);
 const missing=await call(request,a.web,false,origin,true);assert.equal(missing.status,200);const review=(await missing.json()).data;
 assert.equal(review.owner,a.id);assert.equal(review.subtotal,"200.70");assert.equal(review.shippingTotal,null);assert.equal(review.total,null);assert.equal(review.discount,null);
 assert.equal(review.shops[0].deliveryAvailable,false);assert.deepEqual(review.shops[0].options,[]);
 assert.equal(review.checkoutReady,false);assert.equal(review.quoteId,null);
 assert.equal((await call({...request,addressId:b.address},a.web,false,origin,true)).status,404);
 assert.equal((await call(request,b.web,false,origin,true)).status,404);
 assert.equal((await call(request,a.mobile,true,origin,true)).status,200);
 const testCall=(body:unknown,token=a.web,mobile=false)=>call(body,token,mobile,origin,false,true);
 assert.equal((await testCall(request)).status,503);
 environment.PRIMARY_TEST_DELIVERY_PREVIEW_ENABLED="1";
 const simulation=(await (await testCall(request)).json()).data;
 assert.equal(simulation.owner,a.id);assert.equal((await call(request,b.web,false,origin,false,true,a.id)).status,403);
 assert.equal(simulation.testOnly,true);assert.equal(simulation.shippingEnvironment,"simulation");
 assert.equal(simulation.quoteId,null);assert.equal(simulation.checkoutReady,false);assert.equal(simulation.total,null);
 assert.equal(simulation.shops[0].options.length,2);assert(simulation.shops[0].options.every((o:any)=>o.testOnly===true));
 const testChoice={...request,selections:[{shopId:shop,offerId:simulation.shops[0].options[0].offerId}]};
 const simTotal=(await (await testCall(testChoice,a.mobile,true)).json()).data;
 assert.equal(simTotal.total,"235.00");assert.equal(simTotal.shippingTotal,"35.00");
 assert.equal((await testCall({...request,addressId:b.address})).status,404);
 assert.equal((await testCall(request,b.web)).status,404);
 assert.equal((await testCall({...request,selections:[{shopId:shop,offerId:randomUUID()}]})).status,409);
 assert([400,422].includes((await call(testChoice)).status));
 async function rate(carrier:string,fee:number,testOnly:boolean,prefix="10"){
  return (await client.query("INSERT INTO public.platform_delivery_offers(shop_id,carrier_code,service_code,carrier_name,service_name,postal_prefix,fee_satang,min_days,max_days,valid_until,active,is_test) VALUES($1,$2,'std',$2,'Standard',$3,$4,1,3,now()+interval '1 hour',true,$5) RETURNING id",[shop,carrier,prefix,fee,testOnly])).rows[0].id;
 }
 const excluded=await rate("qa",500,true),chosen=await rate("carrier_a",3000,false);
 await rate("carrier_b",4500,false);
 const discovery=(await (await call(request)).json()).data;
 const discoveryReview=(await (await call(request,a.web,false,origin,true)).json()).data;
 assert.equal(discoveryReview.shops[0].deliveryAvailable,true);assert.equal(discoveryReview.shops[0].options.length,2);
 assert.equal(discoveryReview.subtotal,discovery.subtotal);
 assert.equal(discovery.testOnly,false);assert.equal(discovery.total,null);assert.equal(discovery.previewOnly,true);
 assert.equal(discovery.shops[0].options.length,2);
 const selection={...request,selections:[{shopId:shop,offerId:chosen}]};
 const selected=(await (await call(selection)).json()).data;
 assert.equal(selected.subtotal,"200.70");assert.equal(selected.shippingTotal,"30.00");assert.equal(selected.discount,"0.70");
 assert.equal(selected.total,"230.00");assert.equal(selected.quoteId,null);assert.equal(selected.checkoutReady,false);
 assert.equal((await (await call(selection,a.mobile,true)).json()).data.total,"230.00");
 assert.equal((await call({...request,selections:[{shopId:shop,offerId:excluded}]})).status,409);
 assert.equal((await testCall(selection)).status,409);
 assert([400,409].includes((await call(testChoice)).status));
 const paired=(await (await call(selection,a.web,false,origin,true)).json()).data;
 assert.deepEqual({...paired,shops:paired.shops.map(({deliveryAvailable,...rest}:any)=>rest)},selected);
 const shop2=randomUUID(),product2=randomUUID(),supplier2=randomUUID(),seller2=randomUUID();
 await client.query("INSERT INTO public.users(id,email) VALUES($1,'supplier2@example.invalid')",[supplier2]);
 await client.query("INSERT INTO public.sellers(id,user_id,business_name,business_type,verification_status) VALUES($1,$2,'Other supplier','individual','verified')",[seller2,supplier2]);
 await client.query("INSERT INTO public.shops(id,seller_id,name,slug) VALUES($1,$2,'Other store',$1::uuid::text)",[shop2,seller2]);
 {
  await client.query("INSERT INTO public.products(id,shop_id,category_id,name,slug,price,status,total_quantity) VALUES($1,$2,'00000000-0000-0000-0000-000000000001','Other product',$1::uuid::text,5000,'published',10)",[product2,shop2]);
  const line2=(await client.query("INSERT INTO public.cart_items(cart_id,product_id,quantity) VALUES($1,$2,1) RETURNING id",[cart,product2])).rows[0].id;
  const partial=await call({...selection,cartItemIds:[item,line2]},a.web,false,origin,true);
  assert.equal(partial.status,200);const p=(await partial.json()).data;assert.equal(p.subtotal,"250.70");assert.equal(p.total,null);assert.equal(p.shops.length,2);assert(p.shops.some((x:any)=>x.shopId===shop2&&x.deliveryAvailable===false&&x.options.length===0));
  assert.equal((await call({...selection,cartItemIds:[item,line2]})).status,422);
 }
 assert.equal((await call({...request,cartItemIds:[randomUUID()]})).status,409);
 assert.equal((await client.query("SELECT count(*)::int n FROM public.buyer_shipping_quotes")).rows[0].n,0);
 assert.equal((await client.query("SELECT count(*)::int n FROM public.orders")).rows[0].n,0);
 assert.equal((await client.query("SELECT reserved_quantity FROM public.products WHERE id=$1",[product])).rows[0].reserved_quantity,0);
 // Existing primary pricing engine independently agrees using the same real fixture.
 const comparison=await new BuyerShippingService(db,false).quote(a.id,selection);
 assert.equal(comparison.total,selected.total);assert.equal(comparison.discount,selected.discount);
 // Variant-backed products must not be payable at base price or bypass variant stock.
 const vp=randomUUID(),variant=randomUUID();
 await client.query("INSERT INTO public.products(id,shop_id,category_id,name,slug,price,status,total_quantity) VALUES($1,$2,'00000000-0000-0000-0000-000000000001','Variant fixture',$1::uuid::text,10000,'published',4)",[vp,shop]);
 await client.query("INSERT INTO public.product_variants(id,product_id,name,sku,price,stock) VALUES($1,$2,'Blue / M','BLUE-M',14500,4)",[variant,vp]);
 const digest=await hashToken(a.web);
 const add=async(v:string|null)=>(await client.query("SELECT velnox_marketplace_auth.buyer_cart_add($1,$2,'web','marketplace',$3,$4,1) data",[digest,a.id,vp,v])).rows[0].data;
 assert.equal((await add(null)).error,"PRODUCT_UNAVAILABLE");
 const added=await add(variant);assert.equal(added.items.find((x:any)=>x.id===added.id).priceSnapshot,145);
 const stale=(await client.query("INSERT INTO public.cart_items(cart_id,product_id,quantity) VALUES($1,$2,1) RETURNING id",[cart,vp])).rows[0].id;
 const listed=(await client.query("SELECT velnox_marketplace_auth.buyer_cart($1,$2,'web','marketplace') data",[digest,a.id])).rows[0].data.items;
 assert.equal(listed.find((x:any)=>x.id===stale).eligible,false);
 // Use the actual SQL contracts to verify the same revalidation with and without a cart.
 const preview=async(c:string[]|null,p:string|null,v:string|null)=>(await client.query("SELECT velnox_marketplace_auth.primary_delivery_review($1,'web',$2,$3,$4,$5,$6,'[]'::jsonb) data",[digest,a.address,c,p,v,p?1:null])).rows[0].data;
 assert.equal((await preview(null,vp,null)).error,"CART_CHANGED");
 assert.equal((await preview([stale],null,null)).error,"CART_CHANGED");
 assert.equal((await preview(null,vp,variant)).subtotal,"145.00");
 assert.equal((await preview([added.id],null,null)).subtotal,"145.00");
 assert.equal((await client.query("SELECT velnox_marketplace_auth.primary_test_delivery_preview($1,'web',$2,NULL,$3,NULL,1,'[]'::jsonb) data",[digest,a.address,vp])).rows[0].data.error,"CART_CHANGED");
 assert.equal((await client.query("SELECT velnox_marketplace_auth.buyer_cart_remove($1,$2,'web','marketplace',$3) data",[digest,a.id,stale])).rows[0].data.items.some((x:any)=>x.id===stale),false);
 await client.query("CREATE ROLE delivery_preview_api");
 await client.query("GRANT USAGE ON SCHEMA velnox_marketplace_auth TO delivery_preview_api");
 await client.query("GRANT EXECUTE ON FUNCTION velnox_marketplace_auth.primary_delivery_preview(text,text,uuid,uuid[],uuid,uuid,int,jsonb),velnox_marketplace_auth.primary_delivery_review(text,text,uuid,uuid[],uuid,uuid,int,jsonb),velnox_marketplace_auth.primary_test_delivery_preview(text,text,uuid,uuid[],uuid,uuid,int,jsonb),velnox_marketplace_auth.primary_delivery_preview_owned(text,text,uuid,text,uuid,uuid[],uuid,uuid,int,jsonb) TO delivery_preview_api");
 await client.query("SET ROLE delivery_preview_api");
 try{
  assert.equal((await call(selection)).status,200);
  assert.equal((await call(selection,a.web,false,origin,true)).status,200);
  assert.equal((await testCall(testChoice)).status,200);
  await assert.rejects(client.query("SELECT velnox_marketplace_auth.primary_delivery_preview_impl(null,null,null,null,null,null,null,null,true)"),{code:"42501"});
  await assert.rejects(client.query("SELECT * FROM public.addresses"),{code:"42501"});
  await assert.rejects(client.query("UPDATE public.products SET reserved_quantity=1 WHERE id=$1",[product]),{code:"42501"});
 }finally{await client.query("RESET ROLE");}
 console.log("PASS primary Pages web/mobile -> Hono -> real PostgreSQL: actual designated non-test delivery rates only, owner/address/cart scope, selected carrier and whole-THB parity, no quotes/orders/payment/stock writes, EXECUTE-only runtime");
}finally{await client.end();}
