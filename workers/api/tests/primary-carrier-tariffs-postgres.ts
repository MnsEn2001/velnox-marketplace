import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import {createCenterQaWorker,type CenterQaEnv} from "../src/center-qa.js";
import {primaryStaffPasswordPrehash} from "../src/modules/staff-auth/primary-service.js";
import {encryptStaffTotpSeed,staffTotpCode} from "../src/modules/staff-auth/totp.js";
import {hashToken} from "../src/core/security/password.js";
import type {IDatabaseClient} from "../src/core/database/db-client.js";
// @ts-ignore JavaScript Pages entry.
import {centerQaGateway} from "../../../packages/shared/cloudflare/center-qa-gateway.mjs";
assert.equal(process.env.VELNOX_QA_DISPOSABLE_CLUSTER,"1");
const port=Number(process.env.VELNOX_QA_LOCAL_PG_PORT);assert(Number.isSafeInteger(port)&&port>1024&&port<65536);
const {Pool}=createRequire(import.meta.url)(process.env.VELNOX_QA_PG_MODULE!);
const dbConfig={host:"127.0.0.1",port,database:"postgres",ssl:false};
const owner=new Pool({...dbConfig,user:"velnox_qa"});
const runtime=new Pool({...dbConfig,user:"velnox_center_primary_runtime"});
const marker="a".repeat(64),encryption="b".repeat(64),rateLimit="c".repeat(64),pepper="d".repeat(64);
const password="fixture-password-1234",seed=new TextEncoder().encode("12345678901234567890123456789012");
const email="carrier-fixture@velnox-fixture-domain.org";
const env:CenterQaEnv={ENVIRONMENT:"qa",CENTER_PRIMARY_ENABLED:"1",CENTER_PRIMARY_CARRIER_TARIFFS_ENABLED:"0",CENTER_PRIMARY_DATABASE_URL:"fixture:loopback-only",CENTER_PRIMARY_DATABASE_MARKER:marker,CENTER_PRIMARY_RATE_LIMIT_KEY:rateLimit,CENTER_PRIMARY_ENCRYPTION_KEY:encryption,CENTER_PRIMARY_PASSWORD_PEPPER:pepper,CENTER_PRIMARY_ALLOWED_EMAILS:email};
const origin="https://velcenter.pages.dev";
const db:IDatabaseClient={async query<T>(sql:string,params?:unknown[]){const r=await runtime.query(sql,params);return {rows:r.rows as T[],rowCount:r.rowCount??0};},async transaction(){throw Error("No raw transaction expected");}};
const worker=createCenterQaWorker(()=>db);
const bridge={VELNOX_CENTER_QA:{fetch:(req:Request)=>worker.fetch(req,env)}};
const cookieActors=new Map<string,string>();
async function call(route:string,body?:unknown,cookie?:string,source=origin,expectedActor?:string){const response=await centerQaGateway({request:new Request(origin+"/api/center-qa/"+route,{method:body===undefined?"GET":"POST",headers:{Origin:source,"Sec-Fetch-Site":"same-origin","CF-Connecting-IP":"192.0.2.10",...(body===undefined?{}:{"Content-Type":"application/json"}),...(cookie?{Cookie:cookie,...(expectedActor||cookieActors.has(cookie)?{"X-Velnox-Center-Actor":expectedActor??cookieActors.get(cookie)!}:{})}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})}),env:bridge});if(route==="login"&&response.ok){const c=response.headers.get("Set-Cookie")?.split(";")[0];const actor=(await response.clone().json() as any).data?.user?.id;if(c&&actor)cookieActors.set(c,actor);}return response;}
const one=async(sql:string,params:unknown[]=[])=> (await owner.query(sql,params)).rows[0];
try{
 const migrations=process.env.VELNOX_QA_MIGRATION_LINEAGE??"database/clean-migrations";assert(["database/clean-migrations","workers/api/migrations"].includes(migrations));
 for(const name of readdirSync(migrations).filter(x=>x.endsWith(".sql")).sort())await owner.query(readFileSync(migrations+"/"+name,"utf8"));
 await owner.query("CREATE ROLE velnox_center_primary_runtime LOGIN");
 await owner.query("GRANT USAGE ON SCHEMA public TO velnox_center_primary_runtime");
 const funcs=["center_primary_staff_ready(text,text[])","center_primary_staff_begin(text,text,text,text,text)","center_primary_staff_finish(text,uuid,bigint,text)","center_primary_staff_principal(text,text)","center_primary_staff_logout(text,text)",
 "center_primary_carrier_tariff_list(text,text,uuid)","center_primary_carrier_tariff_create(text,text,uuid,text,text,text,text,text,bigint,int,int,timestamptz,text)","center_primary_carrier_tariff_disable(text,text,uuid,text)"];
 for(const f of funcs)await owner.query("GRANT EXECUTE ON FUNCTION public."+f+" TO velnox_center_primary_runtime");
 await owner.query("INSERT INTO center_primary_environment(marker) VALUES($1)",[marker]);
 const operator=(await one("INSERT INTO users(email,name,role,email_verified_at) VALUES($1,'Fixture operator','owner',now()) RETURNING id",[email])).id;
 await owner.query("INSERT INTO center_primary_operator_grants(user_id,enabled) VALUES($1,true)",[operator]);
 await owner.query("INSERT INTO center_primary_staff_credentials(user_id,assigned_role,password_hash,totp_secret_box,enabled) VALUES($1,'owner',public.crypt($2,public.gen_salt('bf',12)),$3,true)",[operator,await primaryStaffPasswordPrehash(password,pepper),await encryptStaffTotpSeed(seed,operator,encryption)]);
 const hash="$velnox-bcrypt12-hmac-v1$$2a$12$"+".".repeat(53);
 async function buyer(address:string){
  const uid=(await one("SELECT velnox_marketplace_auth.register_buyer($1,'Fixture',$2) id",[address,hash])).id;
  const token="ef".repeat(32);
  assert((await one("SELECT velnox_marketplace_auth.issue_session($1,$2,$3,'web') ok",[uid,hash,await hashToken(token)])).ok);
  return {uid,token};
 }
 const b=await buyer("carrier-buyer@velnox-fixture-domain.org");
 const ownerShop=(await one("SELECT velnox_marketplace_auth.register_buyer('carrier-seller@velnox-fixture-domain.org','Fixture seller',$1) id",[hash])).id;
 const fakeOwner=(await one("SELECT velnox_marketplace_auth.register_buyer('fake@example.invalid','Fixture fake',$1) id",[hash])).id;
 async function shop(uid:string,verified:string){
  const seller=(await one("INSERT INTO sellers(user_id,business_name,business_type,verification_status) VALUES($1,'Fixture','individual',$2) RETURNING id",[uid,verified])).id;
  return (await one("INSERT INTO shops(seller_id,name,slug,status) VALUES($1,'Fixture shop',$2,'active') RETURNING id",[seller,randomUUID()])).id;
 }
 const sh=await shop(ownerShop,"verified"),fake=await shop(fakeOwner,"verified");
 const addr=(await one("INSERT INTO addresses(user_id,recipient_name,phone,line1,city,postal_code) VALUES($1,'Fixture','000000000','Fixture Lane','Bangkok','10100') RETURNING id",[b.uid])).id;
 const product=(await one("INSERT INTO products(shop_id,category_id,name,slug,price,status,total_quantity) VALUES($1,'00000000-0000-0000-0000-000000000001','Fixture product',$2,10035,'published',10) RETURNING id",[sh,randomUUID()])).id;
 const cart=(await one("INSERT INTO carts(user_id) VALUES($1) RETURNING id",[b.uid])).id;
 const item=(await one("INSERT INTO cart_items(cart_id,product_id,quantity) VALUES($1,$2,2) RETURNING id",[cart,product])).id;
 const rate={shopId:sh,carrierCode:"fixture-carrier",serviceCode:"std",carrierName:"Documented fixture carrier",serviceName:"Fixture Standard",postalPrefix:"10",feeBaht:30,minDays:1,maxDays:3,validUntil:new Date(Date.now()+3600000).toISOString(),sourceReference:"DISPOSABLE FIXTURE REFERENCE",sourceConfirmed:true};
 const login=await call("login",{email,password,totp:await staffTotpCode(seed,Math.floor(Date.now()/30000))});
 assert.equal(login.status,200,await login.clone().text());
 const cookie=login.headers.get("Set-Cookie")!.split(";")[0]!;
 assert.equal((await call("carrier-tariffs/list",{},cookie)).status,503);
 env.CENTER_PRIMARY_CARRIER_TARIFFS_ENABLED="1";
 const status=(await (await call("status")).json() as any).data;assert.equal(status.carrierTariffs,true);
 assert.equal((await call("carrier-tariffs/list",{})).status,401);
 assert.equal((await call("carrier-tariffs/create",rate,cookie,"https://velshop.pages.dev")).status,403);
 assert.equal((await call("carrier-tariffs/create",rate,cookie,origin,randomUUID())).status,403);
 assert.equal((await call("carrier-tariffs/list",{},cookie)).status,403);
 await owner.query("INSERT INTO center_primary_carrier_tariff_grants(user_id,enabled) VALUES($1,true)",[operator]);
 await owner.query("GRANT SELECT(fee_satang) ON platform_delivery_offers TO velnox_center_primary_runtime");
 assert.equal((await call("carrier-tariffs/list",{},cookie)).status,503);
 await owner.query("REVOKE SELECT(fee_satang) ON platform_delivery_offers FROM velnox_center_primary_runtime");
 const list=async()=> (await (await call("carrier-tariffs/list",{},cookie)).json() as any).data;
 assert.deepEqual((await list()).shops.map((s:any)=>s.id),[sh]);assert.equal((await list()).rates.length,0);
 for(const malformed of [{...rate,feeBaht:0.1},{...rate,sourceConfirmed:false},{...rate,sourceReference:""},{...rate,isTest:false},{...rate,validUntil:"2000-01-01T00:00:00Z"}])assert.equal((await call("carrier-tariffs/create",malformed,cookie)).status,400);
 assert.equal((await call("carrier-tariffs/create",{...rate,shopId:fake},cookie)).status,409);
 const [a,c]=await Promise.all([call("carrier-tariffs/create",rate,cookie),call("carrier-tariffs/create",rate,cookie)]);
 assert.deepEqual([a.status,c.status].sort(),[200,409]);
 const first=(await ((a.ok?a:c).json()) as any).data.offerId;
 const audit=await one("SELECT operation,actor_user_id,source_reference,tariff_snapshot FROM center_primary_carrier_tariff_events WHERE offer_id=$1",[first]);
 assert.equal(audit.actor_user_id,operator);assert.equal(audit.operation,"create");assert.equal(audit.source_reference,rate.sourceReference);assert.equal(audit.tariff_snapshot.is_test,false);
 const preview=async(selected:string|null)=>(await one("SELECT velnox_marketplace_auth.primary_delivery_preview($1,'web',$2,$3,NULL,NULL,NULL,$4) value",[await hashToken(b.token),addr,[item],JSON.stringify(selected?[{shopId:sh,offerId:selected}]:[])])).value;
 assert.equal((await preview(null)).shops[0].options[0].offerId,first);
 assert.equal((await preview(first)).total,"230.00");
 const testRate=(await one("INSERT INTO platform_delivery_offers(shop_id,carrier_code,service_code,carrier_name,service_name,postal_prefix,fee_satang,min_days,max_days,valid_until,active,is_test) VALUES($1,'fixture-carrier','std','Test','Test','10',100,1,2,now()+interval '1 hour',false,true) RETURNING id",[sh])).id;
 await assert.rejects(owner.query("INSERT INTO platform_delivery_offers(shop_id,carrier_code,service_code,carrier_name,service_name,postal_prefix,fee_satang,min_days,max_days,valid_until,active,is_test) VALUES($1,'fixture-carrier','std','Test','Test','10',100,1,2,now()+interval '1 hour',true,true)",[sh]),{code:"23505"});
 assert.equal((await call("carrier-tariffs/disable",{offerId:testRate,reason:"Fixture"},cookie)).status,404);
 assert.equal((await call("carrier-tariffs/disable",{offerId:first,reason:"Obsolete fixture reference"},cookie)).status,200);
 assert.equal((await call("carrier-tariffs/disable",{offerId:first,reason:"Repeat"},cookie)).status,409);
 assert.equal((await preview(first)).error,"NO_DELIVERY_OFFERS");
 const next=await call("carrier-tariffs/create",{...rate,feeBaht:40,sourceReference:"REVISED FIXTURE REFERENCE"},cookie);assert.equal(next.status,200,await next.clone().text());
 const replacement=(await next.json() as any).data.offerId;assert.notEqual(first,replacement);
 const old=await one("SELECT active,fee_satang FROM platform_delivery_offers WHERE id=$1",[first]);assert.equal(old.active,false);assert.equal(Number(old.fee_satang),3000);
 assert.equal((await preview(first)).error,"OFFER_UNAVAILABLE");assert.equal((await preview(replacement)).total,"240.00");
 assert.equal((await one("SELECT count(*)::int n FROM center_primary_carrier_tariff_events")).n,3);
 for(const table of ["platform_delivery_offers","center_primary_carrier_tariff_events","center_primary_carrier_tariff_grants","center_primary_staff_credentials","addresses","orders","buyer_shipping_quotes"])
  await assert.rejects(runtime.query("SELECT * FROM public."+table),{code:"42501"});
 await assert.rejects(runtime.query("UPDATE platform_delivery_offers SET active=true WHERE id=$1",[first]),{code:"42501"});
 await assert.rejects(runtime.query("SELECT public.center_primary_carrier_tariff_actor($1,$2)",[marker,"a".repeat(64)]),{code:"42501"});
 await owner.query("UPDATE center_primary_carrier_tariff_grants SET enabled=false WHERE user_id=$1",[operator]);
 assert.equal((await call("carrier-tariffs/list",{},cookie)).status,403);
 assert.equal((await call("carrier-tariffs/disable",{offerId:replacement,reason:"Denied"},cookie)).status,403);
 assert.equal((await one("SELECT count(*)::int n FROM orders")).n,0);
 assert.equal((await one("SELECT count(*)::int n FROM buyer_shipping_quotes")).n,0);
 // Historical order snapshots may still refer to the old disabled offer UUID.
 const q=(await one("INSERT INTO buyer_shipping_quotes(user_id,address_id,fingerprint,breakdown,expires_at,is_test) VALUES($1,$2,$3,'{}',now()+interval '1 hour',false) RETURNING id",[b.uid,addr,"a".repeat(64)])).id;
 const o=(await one("INSERT INTO orders(order_number,user_id,shop_id,total_amount,shipping_address,payment_method,payment_environment) VALUES($1,$2,$3,23000,'{}','sandbox','stripe_sandbox') RETURNING id",[randomUUID(),b.uid,sh])).id;
 await owner.query("INSERT INTO order_buyer_delivery(order_id,quote_id,shop_id,offer_id,carrier_code,service_code,carrier_name,service_name,fee_satang,min_days,max_days,selected_by_user_id) VALUES($1,$2,$3,$4,'fixture-carrier','std','Original','Original',3000,1,3,$5)",[o,q,sh,first,b.uid]);
 await assert.rejects(owner.query("UPDATE order_buyer_delivery SET offer_id=$1 WHERE order_id=$2",[replacement,o]),{code:"P0001"});
 await assert.rejects(owner.query("DELETE FROM platform_delivery_offers WHERE id=$1",[first]),(e:any)=>["23001","23503"].includes(e.code)&&e.constraint==="order_buyer_delivery_offer_id_fkey");
 const selected=await one("SELECT offer_id,fee_satang,selected_by_user_id FROM order_buyer_delivery WHERE order_id=$1",[o]);assert.equal(selected.offer_id,first);assert.equal(Number(selected.fee_satang),3000);assert.equal(selected.selected_by_user_id,b.uid);
 console.log("PASS real-MFA Center -> private Pages gateway -> actual disposable PostgreSQL: default-off, explicit tariff grant, validated source, simultaneous creates, audit, disabled version and replacement, test uniqueness, buyer choice/whole-baht, no raw/commerce writes");
}finally{await runtime.end();await owner.end();}
