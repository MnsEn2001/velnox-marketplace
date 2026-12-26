// Disposable loopback PostgreSQL only. No external email, live account or cloud credentials.
import assert from "node:assert/strict";
import {Hono} from "hono";
import {createPrimaryPersonalizationRoutes} from "../src/routes/primary-personalization.js";
import {primaryPersonalizationGateway} from "../../../packages/shared/cloudflare/primary-personalization-gateway.mjs";
import {createPrimaryCustomerSupportRoutes} from "../src/routes/primary-customer-support.js";
// @ts-ignore actual Pages gateway
import {primaryCustomerSupportGateway} from "../../../packages/shared/cloudflare/primary-customer-support-gateway.mjs";
import {readdirSync,readFileSync} from "node:fs";
import {createRequire} from "node:module";
import {hashPassword,hashToken} from "../src/core/security/password.js";
import {primaryStaffPasswordPrehash} from "../src/modules/staff-auth/primary-service.js";
import {encryptStaffTotpSeed,staffTotpCode} from "../src/modules/staff-auth/totp.js";
import {CENTER_SESSION_COOKIE} from "../src/modules/staff-auth/service.js";
import {createCenterQaWorker,type CenterQaEnv} from "../src/center-qa.js";
import type {IDatabaseClient} from "../src/core/database/db-client.js";
// @ts-ignore actual deployed Pages gateway.
import {centerQaGateway} from "../../../packages/shared/cloudflare/center-qa-gateway.mjs";
assert.equal(process.env.VELNOX_QA_DISPOSABLE_CLUSTER,"1");
const port=Number(process.env.VELNOX_QA_LOCAL_PG_PORT);
assert(Number.isInteger(port)&&port>1024&&port<65536);
const require=createRequire(import.meta.url),{Pool}=require(process.env.VELNOX_QA_PG_MODULE!);
const owner=new Pool({host:"127.0.0.1",port,user:"velnox_qa",database:"postgres",ssl:false});
const pools:any[]=[];
function adapter(conn:any):IDatabaseClient{return {
 async query<T>(text:string,params?:unknown[]){const r=await conn.query(text,params);return {rows:r.rows as T[],rowCount:r.rowCount??r.rows.length};},
 async transaction<T>(cb:(db:IDatabaseClient)=>Promise<T>){const c=await conn.connect();try{await c.query("BEGIN");const v=await cb(adapter(c));await c.query("COMMIT");return v;}catch(e){await c.query("ROLLBACK");throw e;}finally{c.release();}},
};}
const password="disposable-real-style-staff-phrase-123",seed=new TextEncoder().encode("12345678901234567890123456789012");
const key="1".repeat(64),rate="2".repeat(64),marker="3".repeat(64),pepper="4".repeat(64);
const qaKey="5".repeat(64),qaRate="6".repeat(64),qaMarker="7".repeat(64);
const origin="https://velcenter.pages.dev",path="/api/center-qa/";
const realEmail="fixture-reviewer@staff.velnox.live",real2="fixture-owner@staff.velnox.live",qaEmail="fixture-admin@example.invalid";
const env:CenterQaEnv={ENVIRONMENT:"qa",CENTER_PRIMARY_ENABLED:"1",CENTER_PRIMARY_DATABASE_URL:"fixture:primary",CENTER_PRIMARY_DATABASE_MARKER:marker,
 CENTER_PRIMARY_ENCRYPTION_KEY:key,CENTER_PRIMARY_RATE_LIMIT_KEY:rate,CENTER_PRIMARY_PASSWORD_PEPPER:pepper,CENTER_PRIMARY_ALLOWED_EMAILS:[realEmail,real2].join(","),
 CENTER_PRIMARY_MODERATION_ENABLED:"1",CENTER_QA_ENABLED:"1",CENTER_QA_MODERATION_ENABLED:"1",DATABASE_URL:"fixture:qa",CENTER_QA_DATABASE_MARKER:qaMarker,
 CENTER_QA_ENCRYPTION_KEY:qaKey,CENTER_QA_RATE_LIMIT_KEY:qaRate,CENTER_QA_ALLOWED_EMAILS:qaEmail};
const migrations=process.env.VELNOX_QA_MIGRATION_LINEAGE??"database/clean-migrations";
assert(["database/clean-migrations","workers/api/migrations"].includes(migrations));
try{
 for(const file of readdirSync(migrations).filter(x=>x.endsWith(".sql")).sort())await owner.query(readFileSync(migrations+"/"+file,"utf8"));
 await owner.query("CREATE TABLE public.velnox_qa_environment(marker text PRIMARY KEY)");
 await owner.query("INSERT INTO public.velnox_qa_environment VALUES($1)",[qaMarker]);
 await owner.query("CREATE ROLE velnox_center_primary_runtime LOGIN NOINHERIT; CREATE ROLE center_qa_fixture_runtime LOGIN");
 const grants=["center_primary_staff_ready(text,text[])","center_primary_staff_begin(text,text,text,text,text)","center_primary_staff_finish(text,uuid,bigint,text)","center_primary_staff_principal(text,text)","center_primary_staff_logout(text,text)","center_primary_product_review_queue(text,text)","center_primary_product_review_decide(text,text,uuid,text,text)","center_primary_product_media_list(text,text,uuid)","center_primary_product_media_read(text,text,uuid,uuid)","center_primary_product_review_decide_media(text,text,uuid,text,text,uuid[])"];
 for(const f of grants)await owner.query("GRANT EXECUTE ON FUNCTION public."+f+" TO velnox_center_primary_runtime");
 await owner.query("GRANT USAGE ON SCHEMA public TO velnox_center_primary_runtime, center_qa_fixture_runtime");
 await owner.query("GRANT SELECT(id,email,name,status,role) ON users TO center_qa_fixture_runtime; GRANT EXECUTE ON FUNCTION center_staff_login_user(text) TO center_qa_fixture_runtime; GRANT SELECT,UPDATE(last_totp_counter) ON center_staff_credentials TO center_qa_fixture_runtime; GRANT SELECT,INSERT,UPDATE(revoked_at) ON center_staff_sessions TO center_qa_fixture_runtime; GRANT SELECT,INSERT,UPDATE ON center_staff_login_windows TO center_qa_fixture_runtime; GRANT SELECT ON velnox_qa_environment TO center_qa_fixture_runtime; GRANT EXECUTE ON FUNCTION center_qa_product_review_queue(text,text),center_qa_product_review_decide(text,text,uuid,text,text) TO center_qa_fixture_runtime");
 const primaryPool=new Pool({host:"127.0.0.1",port,user:"velnox_center_primary_runtime",database:"postgres",ssl:false});pools.push(primaryPool);
 const qaPool=new Pool({host:"127.0.0.1",port,user:"center_qa_fixture_runtime",database:"postgres",ssl:false});pools.push(qaPool);
 const worker=createCenterQaWorker(url=>{assert(["fixture:primary","fixture:qa"].includes(url));return adapter(url==="fixture:primary"?primaryPool:qaPool);});
 const cookieActors=new Map<string,string>();
 const req=async(route:string,method="GET",body?:unknown,headers:Record<string,string>={},over:CenterQaEnv={}):Promise<Response>=>{const r=await centerQaGateway({request:new Request(origin+path+route,{method,headers:{Origin:origin,"Sec-Fetch-Site":"same-origin","CF-Connecting-IP":"192.0.2.31",...(method==="POST"?{"Content-Type":"application/json"}:{}),...(cookieActors.has(headers.Cookie??"")?{"X-Velnox-Center-Actor":cookieActors.get(headers.Cookie!)!}:{}),...headers},...(body===undefined?{}:{body:JSON.stringify(body)})}),env:{VELNOX_CENTER_QA:{fetch:(request:Request)=>worker.fetch(request,{...env,...over})}}});if(route==="login"&&r.ok){const cookie=r.headers.get("Set-Cookie")?.split(";")[0];const actor=(await r.clone().json() as any).data?.user?.id;if(cookie&&actor)cookieActors.set(cookie,actor);}return r;};
 const json=async(r:Response)=>await r.json() as any;
 assert.equal((await json(await req("status"))).data.staffLogin,false);
 await owner.query("INSERT INTO public.center_primary_environment VALUES($1)",[marker]);
 const prehash=await primaryStaffPasswordPrehash(password,pepper);
 const pHash=(await owner.query("SELECT public.crypt($1,public.gen_salt('bf',12)) hash",[prehash])).rows[0].hash;
 async function person(email:string,role:string,verified=true,enabled=true){
  const id=(await owner.query("INSERT INTO users(email,name,role,email_verified_at) VALUES($1,'Local fixture',$2,CASE WHEN $3 THEN now() ELSE NULL END) RETURNING id",[email,role,verified])).rows[0].id;
  await owner.query("INSERT INTO public.center_primary_operator_grants(user_id,enabled) VALUES($1,$2)",[id,enabled]);
  await owner.query("INSERT INTO public.center_primary_staff_credentials(user_id,assigned_role,password_hash,totp_secret_box,enabled) VALUES($1,$2,$3,$4,true)",[id,role,pHash,await encryptStaffTotpSeed(seed,id,key)]);
  return id;
 }
 const admin=await person(realEmail,"center_admin"),lead=await person(real2,"owner");
 const invalid=await person(qaEmail,"center_admin"); // intentionally invalid cannot authenticate despite explicit accidental grants
 await person("unverified-operator@staff.velnox.live","center_admin",false);
 await person("disabled-operator@staff.velnox.live","center_admin",true,false);
 await owner.query("INSERT INTO public.center_staff_credentials(user_id,assigned_role,password_hash,totp_secret_box,enabled) VALUES($1,'center_admin',$2,$3,true)",[invalid,await hashPassword(password),await encryptStaffTotpSeed(seed,invalid,qaKey)]);
 await owner.query("INSERT INTO public.center_primary_product_review_grants(user_id,enabled) VALUES($1,true)",[invalid]);
 assert.deepEqual((await json(await req("status"))).data,{serviceConfigured:true,staffLogin:true,identityScope:"primary_marketplace",productReviewScope:"primary_marketplace",productReview:true});
 const code=await staffTotpCode(seed,Math.floor(Date.now()/30000)),login=(email:string,pw=password,totp=code)=>({email,password:pw,totp});
 // Explicitly reject overprivileged or wrong-role connection even when marker
 // and operator are configured; the role must retain only RPC grants.
 await owner.query("GRANT SELECT(id) ON public.users TO velnox_center_primary_runtime");
 assert.equal((await json(await req("status"))).data.staffLogin,false);
 assert.equal((await req("login","POST",login(realEmail))).status,503);
 await owner.query("REVOKE SELECT(id) ON public.users FROM velnox_center_primary_runtime");
 assert.equal((await req("login","POST",login(realEmail),{}, {CENTER_PRIMARY_DATABASE_URL:"fixture:qa",DATABASE_URL:"fixture:primary"})).status,503);

 assert.equal((await req("login","POST",login(realEmail),{Origin:"https://velshop.pages.dev"})).status,403);
 assert.equal((await req("login","POST",login(realEmail),{}, {CENTER_PRIMARY_DATABASE_URL:undefined})).status,503);
 assert.equal((await req("login","POST",login(realEmail),{}, {CENTER_PRIMARY_DATABASE_MARKER:qaMarker})).status,503);
 assert.equal((await req("login","POST",login(realEmail),{}, {CENTER_PRIMARY_ENCRYPTION_KEY:qaKey})).status,503);
 assert.equal((await req("login","POST",login(realEmail),{}, {CENTER_PRIMARY_ALLOWED_EMAILS:qaEmail})).status,503);
 assert.equal((await req("login","POST",login(qaEmail))).status,401);
 assert.equal((await req("login","POST",login("unverified-operator@staff.velnox.live"),{}, {CENTER_PRIMARY_ALLOWED_EMAILS:"unverified-operator@staff.velnox.live"})).status,401);
 assert.equal((await req("login","POST",login("disabled-operator@staff.velnox.live"),{}, {CENTER_PRIMARY_ALLOWED_EMAILS:"disabled-operator@staff.velnox.live"})).status,401);
 const qaLogin=await req("login","POST",login(qaEmail),{}, {CENTER_PRIMARY_ENABLED:"0",CENTER_PRIMARY_MODERATION_ENABLED:"0"});
 assert.equal(qaLogin.status,200);
 const qaCookie=qaLogin.headers.get("Set-Cookie")!.split(";")[0]!;
 assert.equal((await req("me","GET",undefined,{Cookie:qaCookie})).status,401);
 assert.equal((await req("product-review","GET",undefined,{Cookie:qaCookie})).status,401);
 await assert.rejects(qaPool.query("SELECT * FROM public.center_primary_product_review_queue($1,$2)",[marker,await hashToken(qaCookie.split("=")[1]!) ]),{code:"42501"});
 await assert.rejects(qaPool.query("SELECT public.center_primary_staff_ready($1,$2)",[marker,[realEmail]]),{code:"42501"});
 // Verify slow password comparison occurs in Postgres, not Worker PBKDF2.
 const subtle=crypto.subtle,derive=subtle.deriveBits;
 Object.defineProperty(subtle,"deriveBits",{configurable:true,value:()=>{throw Error("Workers PBKDF2 cap fixture");}});
 assert.equal((await req("login","POST",login(realEmail,"incorrect-password-000"))).status,401);
 const wrongCode=String((Number(code)+111111)%1000000).padStart(6,"0");
 assert.equal((await req("login","POST",login(realEmail,password,wrongCode))).status,401);
 const races=await Promise.all([req("login","POST",login(realEmail)),req("login","POST",login(realEmail))]);
 assert.deepEqual(races.map(x=>x.status).sort(),[200,401]);
 const ok=races.find(x=>x.status===200)!;const cookie=ok.headers.get("Set-Cookie")!.split(";")[0]!;
 assert.match(cookie,new RegExp("^"+CENTER_SESSION_COOKIE+"=[a-f0-9]{64}$"));
 const payload=await json(ok);assert.deepEqual(Object.keys(payload.data),["user"]);assert.equal(payload.data.user.id,admin);
 assert.equal((await req("login","POST",login(realEmail))).status,401);
 assert.equal((await req("me","GET",undefined,{Cookie:cookie})).status,200);
 assert.equal((await req("me","GET",undefined,{Cookie:cookie},{CENTER_PRIMARY_ENABLED:"0",CENTER_PRIMARY_MODERATION_ENABLED:"0"})).status,401);
 assert.equal((await req("overview","GET",undefined,{Cookie:cookie})).status,503);
 const overviewEnv:CenterQaEnv={CENTER_PRIMARY_OVERVIEW_ENABLED:"1"};
 assert.equal((await json(await req("status","GET",undefined,{},overviewEnv))).data.primaryOverview,false);
 assert.equal((await req("overview","GET",undefined,{Cookie:cookie},overviewEnv)).status,503);
 await owner.query("GRANT EXECUTE ON FUNCTION public.center_primary_company_overview(text,text,uuid) TO velnox_center_primary_runtime");
 assert.equal((await json(await req("status","GET",undefined,{},overviewEnv))).data.primaryOverview,true);
 assert.equal((await req("overview","GET",undefined,{},overviewEnv)).status,401);
 assert.equal((await req("overview","GET",undefined,{Cookie:qaCookie},overviewEnv)).status,401);
 assert.equal((await req("overview","GET",undefined,{Cookie:cookie,"X-Velnox-Center-Actor":lead},overviewEnv)).status,403);
 await assert.rejects(qaPool.query("SELECT * FROM public.center_primary_company_overview($1,$2,$3)",[marker,await hashToken(cookie.split("=")[1]!),admin]),{code:"42501"});
 assert.equal((await primaryPool.query("SELECT * FROM public.center_primary_company_overview($1,$2,$3)",[marker,await hashToken(cookie.split("=")[1]!),lead])).rowCount,0);
 const initialOverview=await json(await req("overview","GET",undefined,{Cookie:cookie},overviewEnv));
 assert.equal(initialOverview.data.scope,"primary_marketplace");
 assert.equal(initialOverview.data.buyerCount,0);
 assert.equal(initialOverview.data.orderCount,0);
 assert.equal(initialOverview.data.testPaidPurchaseCount,0);
 await owner.query("GRANT SELECT ON velnox_marketplace_auth.test_purchase_batches TO velnox_center_primary_runtime");
 assert.equal((await json(await req("status","GET",undefined,{},overviewEnv))).data.primaryOverview,false);
 assert.equal((await req("overview","GET",undefined,{Cookie:cookie},overviewEnv)).status,503);
 await owner.query("REVOKE SELECT ON velnox_marketplace_auth.test_purchase_batches FROM velnox_center_primary_runtime");

 assert.equal((await req("product-review","GET",undefined,{Cookie:cookie})).status,403);
 await owner.query("INSERT INTO public.center_primary_product_reviewer_grants(user_id,enabled) VALUES($1,true)",[admin]);
 async function draft(email:string,verified:boolean,photos=false){
  const stored="$velnox-bcrypt12-hmac-v1$$2a$12$"+".".repeat(53);
  const web=crypto.randomUUID().replaceAll("-","").repeat(2),seller=crypto.randomUUID().replaceAll("-","").repeat(2);
  const id=(await owner.query("SELECT velnox_marketplace_auth.register_buyer($1,'Fixture',$2) id",[email,stored])).rows[0].id;
  assert((await owner.query("SELECT velnox_marketplace_auth.issue_session($1,$2,$3,'web') ok",[id,stored,await hashToken(web)])).rows[0].ok);
  const shop=(await owner.query("SELECT velnox_marketplace_auth.enroll_shop($1,'Local fixture shop') shop",[await hashToken(web)])).rows[0].shop;
  assert((await owner.query("SELECT velnox_marketplace_auth.issue_session($1,$2,$3,'seller-web') ok",[id,stored,await hashToken(seller)])).rows[0].ok);
  const p=(await owner.query("SELECT velnox_marketplace_auth.seller_product_draft($1,$2,'00000000-0000-0000-0000-000000000001','Fixture primary product','',17900,NULL,10) product",[await hashToken(seller),shop.id])).rows[0].product;
  const assets:string[]=[];
  if(photos){
   for(let i=0;i<2;i++){
    const id=crypto.randomUUID(), digest=await hashToken(seller);
    assert.equal((await owner.query("SELECT velnox_marketplace_auth.seller_product_media_reserve($1,$2,$3,'image/png',100) value",[digest,p.id,id])).rows[0].value.id,id);
    assert.equal((await owner.query("SELECT velnox_marketplace_auth.seller_product_media_finish($1,$2,$3,true) value",[digest,p.id,id])).rows[0].value.items.length,i+1);
    assets.push(id);
   }
  }
  await owner.query("SELECT velnox_marketplace_auth.seller_product_change($1,$2,'submit',NULL)",[await hashToken(seller),p.id]);
  if(verified)await owner.query("UPDATE public.sellers SET verification_status='verified' WHERE user_id=$1",[id]);
  return {id:p.id,user:id,shop:shop.id,assets};
 }
 const yes=await draft("fixture-primary-seller@example.test",true),no=await draft("fixture-unverified-seller@example.test",false);
 const realShop=await draft("local-fixture-seller@store.velnox.live",true);
 await owner.query("UPDATE products SET name='[ทดสอบ] reserved product' WHERE id=$1",[realShop.id]);
 const scoped=(await json(await req("overview","GET",undefined,{Cookie:cookie},overviewEnv))).data;
 assert.equal(scoped.excludedProductCount,3);
 assert.equal(scoped.productCount,0);
 assert.equal(scoped.sellerCount,1);
 assert.equal(scoped.shopCount,1);
 await owner.query("UPDATE products SET name='Fixture ordinary product',status='archived' WHERE id=$1",[realShop.id]);
 const ordinary=(await json(await req("overview","GET",undefined,{Cookie:cookie},overviewEnv))).data;
 assert.equal(ordinary.productCount,1);
 assert.equal(ordinary.excludedProductCount,2);
 const buyer=(await owner.query("INSERT INTO users(email,name,role) VALUES('local-buyer@store.velnox.live','Fixture buyer','customer') RETURNING id")).rows[0].id;
 await owner.query(`INSERT INTO orders(order_number,user_id,shop_id,total_amount,shipping_address,payment_method,payment_environment,payment_status)
 VALUES('overview-fixture-live',$1,$2,10000,'{}','card','live','paid'),
 ('overview-fixture-sandbox',$1,$2,20000,'{}','card','stripe_sandbox','paid'),
 ('overview-fixture-unclassified',$1,$2,30000,'{}','card','unclassified','paid')`,[buyer,realShop.shop]);
 await owner.query(`INSERT INTO velnox_marketplace_auth.test_purchase_batches(buyer_id,request_id,request_fingerprint,amount_satang,snapshot,state,session_id,payment_intent_id)
 VALUES($1,gen_random_uuid(),repeat('a',64),600,'{"testOnly":true,"shippingEnvironment":"simulation"}','paid','cs_test_overview_fixture','pi_overview_fixture')`,[buyer]);
 const payments=(await json(await req("overview","GET",undefined,{Cookie:cookie},overviewEnv))).data;
 assert.deepEqual([payments.orderCount,payments.paidOrderCount,payments.sandboxOrderCount,payments.sandboxPaidOrderCount,payments.unclassifiedOrderCount,payments.testPurchaseCount,payments.testPaidPurchaseCount],[1,1,1,1,1,1,1]);
 assert.equal(Object.keys(payments).length,19);
 assert(!JSON.stringify(payments).includes("fixture"));
 // Generic support uses disposable scoped buyer and actual authenticated MFA Center roles.
 await owner.query("CREATE ROLE support_buyer_fixture LOGIN NOINHERIT; GRANT USAGE ON SCHEMA velnox_marketplace_auth TO support_buyer_fixture; GRANT EXECUTE ON FUNCTION velnox_marketplace_auth.customer_support(text,text,uuid,text,uuid,uuid,text,text) TO support_buyer_fixture; GRANT EXECUTE ON FUNCTION public.center_primary_customer_support(text,text,uuid,text,uuid,text) TO velnox_center_primary_runtime");
 const supportPool=new Pool({host:"127.0.0.1",port,user:"support_buyer_fixture",database:"postgres",ssl:false});pools.push(supportPool);
 const supportPassword="$velnox-bcrypt12-hmac-v1$$2a$12$"+".".repeat(53);
 const supportBuyer=async(name:string)=>{
  const id=(await owner.query("SELECT velnox_marketplace_auth.register_buyer($1,'Support fixture',$2) id",[name,supportPassword])).rows[0].id;
  const token=crypto.randomUUID().replaceAll("-","").repeat(2),mobile=crypto.randomUUID().replaceAll("-","").repeat(2),digest=await hashToken(token);
  assert((await owner.query("SELECT velnox_marketplace_auth.issue_session($1,$2,$3,'web') ok",[id,supportPassword,digest])).rows[0].ok);
  assert((await owner.query("SELECT velnox_marketplace_auth.issue_session($1,$2,$3,'mobile') ok",[id,supportPassword,await hashToken(mobile)])).rows[0].ok);
  return {id,digest,token,mobile};
 };
 const supportA=await supportBuyer("support-fixture@store.velnox.live"),supportB=await supportBuyer("support-other@store.velnox.live");
 const buyerTicket=async(digest:string,id:string,action:string,ticket:string|null=null,client:string|null=null,category:string|null=null,desc:string|null=null)=>
  (await supportPool.query("SELECT velnox_marketplace_auth.customer_support($1,'web',$2,$3,$4,$5,$6,$7) value",[digest,id,action,ticket,client,category,desc])).rows[0].value;
 const staffDigest=await hashToken(cookie.split("=")[1]!);
 const staffTicket=async(actor:string,action:string,ticket:string|null=null,response:string|null=null)=>
  (await primaryPool.query("SELECT public.center_primary_customer_support($1,$2,$3,$4,$5,$6) value",[marker,staffDigest,actor,action,ticket,response])).rows[0].value;
 const requestId=crypto.randomUUID(),ticketText="Fixture account issue only";
 assert.equal((await buyerTicket(supportA.digest,supportB.id,"list")).error,"FORBIDDEN");
 assert.equal((await buyerTicket("0".repeat(64),supportA.id,"list")).error,"UNAUTHORIZED");
 const first=await buyerTicket(supportA.digest,supportA.id,"submit",null,requestId,"account",ticketText);
 const ticketId=first.items[0].id;assert.equal(first.items[0].state,"open");
 assert.equal((await buyerTicket(supportA.digest,supportA.id,"submit",null,requestId,"account",ticketText)).items.length,1);
 assert.equal((await buyerTicket(supportA.digest,supportA.id,"submit",null,requestId,"shopping",ticketText)).error,"REQUEST_CHANGED");
 assert.equal((await buyerTicket(supportB.digest,supportB.id,"withdraw",ticketId)).error,"NOT_FOUND");
 assert.deepEqual((await buyerTicket(supportB.digest,supportB.id,"list")).items,[]);
 const supportQueue=await staffTicket(admin,"list");assert.equal(supportQueue.items[0].id,ticketId);
 assert(!JSON.stringify(supportQueue).includes(ticketText));assert(!JSON.stringify(supportQueue).includes(supportA.id));
 assert.equal(await staffTicket(lead,"detail",ticketId),null);
 assert.equal((await staffTicket(admin,"detail",ticketId)).ticket.description,ticketText);
 assert.equal((await staffTicket(admin,"acknowledge",ticketId,"Investigating this request")).ticket.state,"acknowledged");
 assert.equal((await buyerTicket(supportA.digest,supportA.id,"list")).items[0].response,"Investigating this request");
 assert.equal((await staffTicket(admin,"close",ticketId,"Response recorded")).ticket.state,"closed");
 assert.equal((await buyerTicket(supportA.digest,supportA.id,"withdraw",ticketId)).error,"REQUEST_CHANGED");
 for(let i=0;i<3;i++)assert.equal((await buyerTicket(supportA.digest,supportA.id,"submit",null,crypto.randomUUID(),"other","Fixture support request "+i)).items[0].state,"open");
 assert.equal((await buyerTicket(supportA.digest,supportA.id,"submit",null,crypto.randomUUID(),"account","Fixture fourth active request")).error,"RATE_LIMITED");
 const openItem=(await buyerTicket(supportA.digest,supportA.id,"list")).items.find((item:any)=>item.state==="open");
 assert.equal((await buyerTicket(supportA.digest,supportA.id,"withdraw",openItem.id)).items.find((item:any)=>item.id===openItem.id).state,"withdrawn");
 assert.equal((await staffTicket(admin,"close",openItem.id,"Cannot change withdrawn")).error,"REQUEST_CHANGED");
 await assert.rejects(supportPool.query("SELECT * FROM velnox_marketplace_auth.primary_customer_support"),{code:"42501"});
 await assert.rejects(primaryPool.query("SELECT * FROM velnox_marketplace_auth.primary_customer_support"),{code:"42501"});
 await assert.rejects(qaPool.query("SELECT public.center_primary_customer_support($1,$2,$3,'list',NULL,NULL)",[marker,staffDigest,admin]),{code:"42501"});
 // Exercise the actual Pages gateways and worker routes too.
 const supportApp=new Hono();supportApp.route("/api/primary-customer-support",createPrimaryCustomerSupportRoutes({database:()=>adapter(supportPool)}));
 const shopOrigin="https://velshop.pages.dev";
 const buyerCall=(surface:"auth"|"mobile-auth",method:string,body?:unknown,headers:Record<string,string>={})=>primaryCustomerSupportGateway({request:new Request(shopOrigin+"/api/"+surface+"/provisional/customer-support",{method,headers:{...(body?{"Content-Type":"application/json"}:{}),...(method==="POST"&&surface==="auth"?{Origin:shopOrigin}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})}),env:{VELNOX_API:{fetch:(r:Request)=>supportApp.fetch(r,{AUTH_PRIMARY_MARKETPLACE_ENABLED:"1",AUTH_PROVISIONAL_DATABASE_URL:"fixture"})}}});
 const bh={Cookie:"velnox_provisional="+supportB.token,"X-Velnox-Support-Owner":supportB.id};
 const mh={Authorization:"Bearer "+supportB.mobile,"X-Velnox-Support-Owner":supportB.id};
 assert.equal((await buyerCall("auth","GET")).status,401);
 assert.equal((await buyerCall("auth","GET",undefined,{...bh,Origin:"https://evil.invalid"})).status,403);
 assert.equal((await buyerCall("auth","GET",undefined,{...bh,"X-Velnox-Support-Owner":supportA.id})).status,403);
 assert.equal((await buyerCall("mobile-auth","GET",undefined,{...mh,Cookie:"x=1"})).status,403);
 assert.equal((await buyerCall("mobile-auth","GET",undefined,{...mh,Authorization:"Bearer "+"0".repeat(64)})).status,401);
 const bd={action:"submit",clientId:crypto.randomUUID(),category:"shopping",description:"Fixture through public gateway"};
 assert.equal((await buyerCall("auth","POST",{...bd,password:"extra"},bh)).status,400);
 const result=await buyerCall("auth","POST",bd,bh);assert.equal(result.status,200);
 const publicTicket=(await json(result)).data.items[0];assert(publicTicket.id);assert.equal(publicTicket.description,bd.description);
 assert.equal((await json(await buyerCall("mobile-auth","GET",undefined,mh))).data.items[0].id,publicTicket.id);
 assert.equal((await json(await req("status","GET",undefined,{},overviewEnv))).data.customerSupport,true);
 assert.equal((await req("customer-support","GET",undefined,{},overviewEnv)).status,401);
 assert.equal((await req("customer-support","GET",undefined,{Cookie:qaCookie},overviewEnv)).status,401);
 assert.equal((await req("customer-support","GET",undefined,{Cookie:cookie,"X-Velnox-Center-Actor":lead},overviewEnv)).status,403);
 const queueResult=await req("customer-support","GET",undefined,{Cookie:cookie},overviewEnv);assert.equal(queueResult.status,200);
 const queueData=(await json(queueResult)).data;assert(queueData.items.some((i:any)=>i.id===publicTicket.id));assert(!JSON.stringify(queueData).includes(bd.description));assert(!JSON.stringify(queueData).includes(supportB.id));
 assert.equal((await req("customer-support/action","POST",{action:"detail",ticketId:publicTicket.id,extra:true},{Cookie:cookie},overviewEnv)).status,400);
 const detail=await req("customer-support/action","POST",{action:"detail",ticketId:publicTicket.id},{Cookie:cookie},overviewEnv);assert.equal(detail.status,200);assert.equal((await json(detail)).data.ticket.description,bd.description);
 const ack=await req("customer-support/action","POST",{action:"acknowledge",ticketId:publicTicket.id,response:"Checked by fixture operator"},{Cookie:cookie},overviewEnv);assert.equal(ack.status,200);
 const supportResponse=(await json(await buyerCall("mobile-auth","GET",undefined,mh))).data.items[0];assert.equal(supportResponse.state,"acknowledged");assert.equal(supportResponse.response,"Checked by fixture operator");
 assert.equal((await buyerCall("mobile-auth","POST",{action:"withdraw",ticketId:publicTicket.id},mh)).status,200);
 assert.equal((await req("customer-support/action","POST",{action:"close",ticketId:publicTicket.id,response:"No accidental close"},{Cookie:cookie},overviewEnv)).status,409);
 assert.deepEqual((await owner.query("SELECT action FROM velnox_marketplace_auth.primary_customer_support_events WHERE ticket_id=$1 ORDER BY happened_at",[publicTicket.id])).rows.map((x:any)=>x.action),["submit","acknowledge","withdraw"]);
 console.log("PASS primary customer support: real web/mobile and Center gateway, restricted buyer + MFA staff, idempotency, owner fence, bounded open tickets, audit state");
 // Optional personalized recommendations: only real public product views,
 // default-off, exact current owner, no identity or commerce details.
 await owner.query("GRANT EXECUTE ON FUNCTION velnox_marketplace_auth.personalization(text,text,uuid,text,uuid) TO support_buyer_fixture");
 const cat1="00000000-0000-0000-0000-000000000001",cat2="00000000-0000-0000-0000-000000000004";
 const createRecProduct=async(label:string,category:string,status:string,stock:number)=>(await owner.query("INSERT INTO public.products(shop_id,category_id,name,slug,price,status,total_quantity) VALUES($1,$2,$3,$4,12000,$5,$6) RETURNING id",[realShop.shop,category,label,crypto.randomUUID(),status,stock])).rows[0].id;
 const viewedProduct=await createRecProduct("Fixture viewed",cat1,"published",10),relatedProduct=await createRecProduct("Fixture related",cat1,"published",10),hiddenProduct=await createRecProduct("Fixture hidden",cat1,"archived",10),noStock=await createRecProduct("Fixture no stock",cat1,"published",0),unrelatedProduct=await createRecProduct("Fixture unrelated",cat2,"published",10);
 const noOption=await createRecProduct("Fixture no option stock",cat1,"published",10);
 await owner.query("INSERT INTO public.product_variants(product_id,name,price,stock) VALUES($1,'Fixture out of stock',12000,0)",[noOption]);
 const personal=async(digest:string,surface:string,id:string,action:string,product:string|null=null)=>(await supportPool.query("SELECT velnox_marketplace_auth.personalization($1,$2,$3,$4,$5) value",[digest,surface,id,action,product])).rows[0].value;
 assert.deepEqual(await personal(supportA.digest,"web",supportA.id,"read"),{owner:supportA.id,enabled:false,recent:[],recommendations:[],windowDays:30});
 assert.equal((await personal(supportA.digest,"web",supportA.id,"view",viewedProduct)).enabled,false);
 assert.equal((await owner.query("SELECT count(*) n FROM velnox_marketplace_auth.primary_personalization_views")).rows[0].n,"0");
 assert.equal((await personal(supportA.digest,"web",supportB.id,"enable")).error,"FORBIDDEN");
 assert.equal((await personal("0".repeat(64),"web",supportA.id,"enable")).error,"UNAUTHORIZED");
 assert.equal((await personal(supportA.digest,"web",supportA.id,"enable")).enabled,true);
 const rec=await personal(supportA.digest,"web",supportA.id,"view",viewedProduct);
 assert.equal(rec.recent.length,1);assert.equal(rec.recent[0].productId,viewedProduct);
 assert(rec.recommendations.some((x:any)=>x.productId===relatedProduct));
 assert(!rec.recommendations.some((x:any)=>[viewedProduct,hiddenProduct,noStock,noOption,unrelatedProduct].includes(x.productId)));
 assert(!JSON.stringify(rec.recommendations).includes(supportA.id));
 const mobileRec=await personal(await hashToken(supportA.mobile),"mobile",supportA.id,"read");assert.deepEqual(mobileRec,rec);
 const again=await personal(supportA.digest,"web",supportA.id,"view",viewedProduct);assert.equal(again.recent[0].viewedAt,rec.recent[0].viewedAt);
 assert.deepEqual((await personal(supportB.digest,"web",supportB.id,"read")).recent,[]);
 await owner.query("UPDATE velnox_marketplace_auth.primary_personalization_views SET viewed_at=clock_timestamp()-interval '31 days' WHERE user_id=$1",[supportA.id]);
 assert.deepEqual((await personal(supportA.digest,"web",supportA.id,"read")).recent,[]);
 await personal(supportA.digest,"web",supportA.id,"view",hiddenProduct);
 assert.equal((await owner.query("SELECT count(*) n FROM velnox_marketplace_auth.primary_personalization_views WHERE user_id=$1",[supportA.id])).rows[0].n,"0");
 await personal(supportA.digest,"web",supportA.id,"view",viewedProduct);
 await personal(supportB.digest,"web",supportB.id,"enable");
 await personal(supportB.digest,"web",supportB.id,"view",relatedProduct);
 assert.deepEqual((await personal(supportA.digest,"web",supportA.id,"clear")).recommendations,[]);
 assert.equal((await personal(supportA.digest,"web",supportA.id,"read")).enabled,true);
 assert.equal((await personal(supportB.digest,"web",supportB.id,"read")).recent[0].productId,relatedProduct);
 await personal(supportA.digest,"web",supportA.id,"disable");
 assert.equal((await personal(supportA.digest,"web",supportA.id,"view",viewedProduct)).enabled,false);
 assert.equal((await owner.query("SELECT count(*) n FROM velnox_marketplace_auth.primary_personalization_views WHERE user_id=$1",[supportA.id])).rows[0].n,"0");
 await assert.rejects(supportPool.query("SELECT * FROM velnox_marketplace_auth.primary_personalization_views"),{code:"42501"});
 await assert.rejects(primaryPool.query("SELECT velnox_marketplace_auth.personalization($1,'web',$2,'read',NULL)",[supportA.digest,supportA.id]),{code:"42501"});
 console.log("PASS optional personalization: default OFF, explicit enable/disable, own-only real view history, related public products only, no PII, clear, expiry and cross-surface");
 // Actual front gateway and native bearer to the same scoped RPC.
 const personalApp=new Hono();personalApp.route("/api/primary-personalization",createPrimaryPersonalizationRoutes({database:()=>adapter(supportPool)}));
 const personalCall=(surface:"auth"|"mobile-auth",method:string,body?:unknown,headers:Record<string,string>={})=>primaryPersonalizationGateway({request:new Request(shopOrigin+"/api/"+surface+"/provisional/personalization",{method,headers:{...(body?{"Content-Type":"application/json"}:{}),...(method==="POST"&&surface==="auth"?{Origin:shopOrigin}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})}),env:{VELNOX_API:{fetch:(r:Request)=>personalApp.fetch(r,{AUTH_PRIMARY_MARKETPLACE_ENABLED:"1",AUTH_PROVISIONAL_DATABASE_URL:"fixture"})}}});
 const ph={Cookie:"velnox_provisional="+supportA.token,"X-Velnox-Personalization-Owner":supportA.id};
 const pmh={Authorization:"Bearer "+supportA.mobile,"X-Velnox-Personalization-Owner":supportA.id};
 assert.equal((await personalCall("auth","GET")).status,401);
 assert.equal((await personalCall("auth","GET",undefined,{...ph,Origin:"https://evil.invalid"})).status,403);
 assert.equal((await personalCall("auth","GET",undefined,{...ph,"X-Velnox-Personalization-Owner":supportB.id})).status,403);
 assert.equal((await personalCall("mobile-auth","GET",undefined,{...pmh,Cookie:"x=1"})).status,403);
 assert.equal((await personalCall("auth","POST",{action:"view",productId:viewedProduct,email:"not permitted"},ph)).status,400);
 assert.equal((await json(await personalCall("auth","POST",{action:"enable"},ph))).data.enabled,true);
 assert.equal((await json(await personalCall("mobile-auth","POST",{action:"view",productId:viewedProduct},pmh))).data.recent[0].productId,viewedProduct);
 assert.equal((await json(await personalCall("auth","GET",undefined,ph))).data.enabled,true);
 // Bound on stored product IDs. Populate only disposable current fixtures.
 await owner.query("INSERT INTO public.products(shop_id,category_id,name,slug,price,status,total_quantity) SELECT $1,$2,'Fixture cap '||g,'fixture-cap-'||g,12000,'published',1 FROM generate_series(1,52) g",[realShop.shop,cat1]);
 await owner.query("INSERT INTO velnox_marketplace_auth.primary_personalization_views(user_id,product_id,viewed_at) SELECT $1,id,clock_timestamp()-interval '1 hour' FROM public.products WHERE slug LIKE 'fixture-cap-%'",[supportA.id]);
 await personalCall("auth","POST",{action:"view",productId:viewedProduct},ph);
 assert.equal((await owner.query("SELECT count(*) n FROM velnox_marketplace_auth.primary_personalization_views WHERE user_id=$1",[supportA.id])).rows[0].n,"50");
 assert.deepEqual((await json(await personalCall("auth","POST",{action:"disable"},ph))).data.recent,[]);
 assert.equal((await owner.query("SELECT count(*) n FROM velnox_marketplace_auth.primary_personalization_views WHERE user_id=$1",[supportA.id])).rows[0].n,"0");
 console.log("PASS exact personalized web/mobile API gateway, explicit opt-in and physical clear, cap 50, no unexpected fields, owner fence");


 // Read-only support queue is tied to the same primary MFA session and canonical order provenance.
 assert.equal((await req("order-support","GET",undefined,{Cookie:cookie},overviewEnv)).status,503);
 await owner.query("GRANT EXECUTE ON FUNCTION public.center_primary_order_support(text,text,uuid) TO velnox_center_primary_runtime");
 assert.equal((await json(await req("status","GET",undefined,{},overviewEnv))).data.orderSupport,true);
 assert.equal((await req("order-support","GET",undefined,{},overviewEnv)).status,401);
 assert.equal((await req("order-support","GET",undefined,{Cookie:qaCookie},overviewEnv)).status,401);
 assert.equal((await req("order-support","GET",undefined,{Cookie:cookie,"X-Velnox-Center-Actor":lead},overviewEnv)).status,403);
 assert.equal((await req("order-support","GET",undefined,{Cookie:cookie,Origin:"https://velshop.pages.dev"},overviewEnv)).status,403);
 assert.equal((await req("order-support","GET",undefined,{Cookie:cookie})).status,503);
 assert.deepEqual((await json(await req("order-support","GET",undefined,{Cookie:cookie},overviewEnv))).data,{scope:"primary_marketplace",actorId:admin,hasMore:false,items:[]});
 const supportOrder=(await owner.query("SELECT id FROM public.orders WHERE order_number='overview-fixture-sandbox'")).rows[0].id;
 const qid=(await owner.query(`INSERT INTO public.buyer_shipping_quotes(user_id,fingerprint,breakdown,expires_at,is_test) VALUES($1,repeat('a',64),'{"contract":"primary_checkout_v1"}',now()+interval '30 minutes',false) RETURNING id`,[buyer])).rows[0].id;
 const batchId=(await owner.query("INSERT INTO public.sandbox_checkout_batches(quote_id,user_id,amount_satang,expires_at) VALUES($1,$2,20000,now()+interval '30 minutes') RETURNING id",[qid,buyer])).rows[0].id;
 await owner.query("INSERT INTO public.sandbox_checkout_batch_orders(batch_id,order_id) VALUES($1,$2)",[batchId,supportOrder]);
 const caseId=(await owner.query("INSERT INTO velnox_marketplace_auth.primary_order_support_requests(order_id,kind,reason) VALUES($1,'cancel','other') RETURNING id",[supportOrder])).rows[0].id;
 await owner.query("INSERT INTO velnox_marketplace_auth.primary_order_support_requests(order_id,kind,reason) SELECT id,'cancel','other' FROM public.orders WHERE order_number='overview-fixture-live'");
 const listSupport=(await json(await req("order-support","GET",undefined,{Cookie:cookie},overviewEnv))).data;
 assert.equal(listSupport.items.length,1);assert.equal(listSupport.items[0].id,caseId);assert.equal(listSupport.items[0].orderId,supportOrder);assert.equal(listSupport.items[0].shopId,realShop.shop);
 assert.deepEqual(Object.keys(listSupport.items[0]).sort(),["id","orderId","orderNumber","shopId","shopName","kind","reason","status","createdAt","updatedAt"].sort());
 await assert.rejects(qaPool.query("SELECT public.center_primary_order_support($1,$2,$3)",[marker,await hashToken(cookie.split("=")[1]!),admin]),{code:"42501"});
 await assert.rejects(primaryPool.query("SELECT * FROM velnox_marketplace_auth.primary_order_support_requests"),{code:"42501"});
 assert.equal((await primaryPool.query("SELECT public.center_primary_order_support($1,$2,$3) value",[marker,await hashToken(cookie.split("=")[1]!),lead])).rows[0].value,null);
 await owner.query("GRANT SELECT ON velnox_marketplace_auth.primary_order_support_requests TO velnox_center_primary_runtime");
 assert.equal((await json(await req("status","GET",undefined,{},overviewEnv))).data.orderSupport,false);
 assert.equal((await req("order-support","GET",undefined,{Cookie:cookie},overviewEnv)).status,503);
 await owner.query("REVOKE SELECT ON velnox_marketplace_auth.primary_order_support_requests FROM velnox_center_primary_runtime");
 assert.equal((await owner.query("SELECT status FROM velnox_marketplace_auth.primary_order_support_requests WHERE id=$1",[caseId])).rows[0].status,"requested");


 const q=(await json(await req("product-review","GET",undefined,{Cookie:cookie}))).data;
 assert.equal(q.scope,"primary_marketplace");assert.equal(q.products.length,2);
 assert.equal(q.products.find((x:any)=>x.id===yes.id).publishEligible,true);
 assert.equal(q.products.find((x:any)=>x.id===no.id).blockedReason,"SELLER_NOT_VERIFIED");
 const decide=(productId:string,status:string,reason?:string)=>req("product-review/decision","POST",{productId,status,...(reason===undefined?{}:{reason})},{Cookie:cookie});
 assert.equal((await req("product-review/decision","POST",{productId:yes.id,status:"published"},{Cookie:cookie,"X-Velnox-Center-Actor":lead})).status,403);
 assert.equal((await owner.query("SELECT status FROM products WHERE id=$1",[yes.id])).rows[0].status,"pending_review");
 assert.equal((await decide(no.id,"published")).status,409);
 assert.equal((await decide(no.id,"delisted","Not verified")).status,200);
 assert.deepEqual((await Promise.all([decide(yes.id,"published"),decide(yes.id,"published")])).map(x=>x.status).sort(),[200,409]);
 assert.equal((await owner.query("SELECT count(*)::int n FROM product_moderation_events WHERE actor_user_id=$1 AND product_id IN ($2,$3)",[admin,yes.id,no.id])).rows[0].n,2);
 // Only the MFA reviewer can inspect the pending gallery; old RPC cannot bypass it.
 const gallery=await draft("fixture-gallery@example.test",true,true);
 const tokenHash=await hashToken(cookie.split("=")[1]!);
 const listSql="SELECT public.center_primary_product_media_list($1,$2,$3) value";
 const readSql="SELECT public.center_primary_product_media_read($1,$2,$3,$4) value";
 const decideSql="SELECT * FROM public.center_primary_product_review_decide_media($1,$2,$3,'published',NULL,$4)";
 const imageBytes=new Uint8Array(100).fill(42);
 const mediaEnv:CenterQaEnv={CENTER_PRIMARY_PRODUCT_MEDIA_ENABLED:"1",CENTER_PRIMARY_PRODUCT_MEDIA_BUCKET:{get:async key=>{
  if(!gallery.assets.some(id=>key==="private/v1/"+gallery.user+"/"+id+".png"))return null;
  return {size:100,body:new ReadableStream<Uint8Array>({start(c){c.enqueue(imageBytes);c.close();}})};
 }}};
 assert.equal((await json(await req("status","GET",undefined,{},mediaEnv))).data.productMediaReview,true);
 await owner.query("GRANT SELECT(id) ON owned_private_media TO velnox_center_primary_runtime");
 assert.equal((await json(await req("status","GET",undefined,{},mediaEnv))).data.productMediaReview,false);
 assert.equal((await req("product-review/media/list","POST",{productId:gallery.id},{Cookie:cookie},mediaEnv)).status,503);
 await owner.query("REVOKE SELECT(id) ON owned_private_media FROM velnox_center_primary_runtime");
 assert.equal((await req("product-review/media/list","POST",{productId:gallery.id},{Cookie:cookie})).status,503);
 assert.equal((await req("product-review/media/list","POST",{productId:gallery.id},{},mediaEnv)).status,401);
 assert.equal((await req("product-review/media/list","POST",{productId:gallery.id},{Cookie:qaCookie},mediaEnv)).status,401);
 const requested=await json(await req("product-review/media/list","POST",{productId:gallery.id},{Cookie:cookie},mediaEnv));
 assert.deepEqual(requested.data.items.map((x:any)=>x.id),gallery.assets);
 assert(!JSON.stringify(requested).includes("private/v1/"));
 const image=await req("product-review/media/read","POST",{productId:gallery.id,assetId:gallery.assets[0]},{Cookie:cookie},mediaEnv);
 assert.equal(image.status,200);assert.equal(image.headers.get("Content-Type"),"image/png");
 assert.deepEqual(new Uint8Array(await image.arrayBuffer()),imageBytes);
 assert.equal((await req("product-review/media/read","POST",{productId:gallery.id,assetId:crypto.randomUUID()},{Cookie:cookie},mediaEnv)).status,404);
 assert.equal((await req("product-review/media/read","POST",{productId:gallery.id,assetId:gallery.assets[0]},{Cookie:cookie,Origin:"https://velshop.pages.dev"},mediaEnv)).status,403);
 assert.equal((await req("product-review/decision","POST",{productId:gallery.id,status:"published"},{Cookie:cookie},mediaEnv)).status,400);
 assert.equal((await req("product-review/decision","POST",{productId:gallery.id,status:"published",reviewedAssets:[gallery.assets[0]]},{Cookie:cookie},mediaEnv)).status,409);
 const list=await primaryPool.query(listSql,[marker,tokenHash,gallery.id]);
 assert.deepEqual(list.rows[0].value.items.map((x:any)=>x.id),gallery.assets);
 assert.equal((await primaryPool.query(readSql,[marker,tokenHash,gallery.id,gallery.assets[0]])).rows[0].value.contentType,'image/png');
 assert.equal((await primaryPool.query(readSql,[marker,tokenHash,gallery.id,crypto.randomUUID()])).rows[0].value,null);
 assert.equal((await owner.query("SELECT public.primary_product_media_read($1) value",[gallery.assets[0]])).rows[0].value,null);
 await assert.rejects(primaryPool.query(listSql,[marker,"a".repeat(64),gallery.id]),{code:"42501"});
 await assert.rejects(qaPool.query(listSql,[marker,tokenHash,gallery.id]),{code:"42501"});
 assert.equal((await decide(gallery.id,"published")).status,409);
 await assert.rejects(primaryPool.query(decideSql,[marker,tokenHash,gallery.id,[gallery.assets[1],gallery.assets[0]]]),{code:"P0001"});
 await assert.rejects(primaryPool.query(decideSql,[marker,tokenHash,gallery.id,[gallery.assets[0]]]),{code:"P0001"});
 const response=await req("product-review/decision","POST",{productId:gallery.id,status:"published",reviewedAssets:gallery.assets},{Cookie:cookie},mediaEnv);
 assert.equal(response.status,200);
 const approval={rows:[(await json(response)).data]};
 assert.equal(approval.rows[0].status,"published");
 assert.deepEqual((await owner.query("SELECT reviewed_asset_ids FROM center_product_media_review_events WHERE audit_id=$1",[approval.rows[0].auditId])).rows[0].reviewed_asset_ids,gallery.assets);
 assert.equal((await primaryPool.query(listSql,[marker,tokenHash,gallery.id])).rows[0].value,null);
 assert.equal((await primaryPool.query(readSql,[marker,tokenHash,gallery.id,gallery.assets[0]])).rows[0].value,null);
 assert.equal((await req("product-review/media/read","POST",{productId:gallery.id,assetId:gallery.assets[0]},{Cookie:cookie},mediaEnv)).status,404);
 assert.equal((await owner.query("SELECT public.primary_product_media_read($1) value",[gallery.assets[0]])).rows[0].value.contentType,'image/png');
 await assert.rejects(primaryPool.query("SELECT * FROM center_product_media_review_events"),{code:"42501"});
 await assert.rejects(primaryPool.query("SELECT * FROM users"),{code:"42501"});
 await assert.rejects(primaryPool.query("SELECT * FROM center_primary_staff_credentials"),{code:"42501"});
 await assert.rejects(primaryPool.query("INSERT INTO center_primary_operator_grants(user_id,enabled) VALUES($1,true)",[invalid]),{code:"42501"});
 await assert.rejects(primaryPool.query("SELECT public.center_primary_operator_actor($1,$2)",[marker,await hashToken(cookie.split("=")[1]!) ]),{code:"42501"});
 await assert.rejects(primaryPool.query("UPDATE products SET status='published'"),{code:"42501"});
 await owner.query("UPDATE public.center_primary_product_reviewer_grants SET enabled=false WHERE user_id=$1",[admin]);
 assert.equal((await req("product-review","GET",undefined,{Cookie:cookie})).status,403);
 assert.equal((await req("product-review/media/list","POST",{productId:gallery.id},{Cookie:cookie},mediaEnv)).status,403);
 assert.equal((await req("me","GET",undefined,{Cookie:cookie})).status,200);
 await owner.query("UPDATE public.center_primary_operator_grants SET enabled=false WHERE user_id=$1",[admin]);
 await owner.query("UPDATE public.center_primary_operator_grants SET enabled=true WHERE user_id=$1",[admin]);
 assert.equal((await req("me","GET",undefined,{Cookie:cookie})).status,401);
 assert.equal((await req("overview","GET",undefined,{Cookie:cookie},overviewEnv)).status,401);
 const leadLogin=await req("login","POST",login(real2));
 assert.equal(leadLogin.status,200);const leadCookie=leadLogin.headers.get("Set-Cookie")!.split(";")[0]!;
 await owner.query("UPDATE users SET status='suspended' WHERE id=$1",[lead]);await owner.query("UPDATE users SET status='active' WHERE id=$1",[lead]);
 assert.equal((await req("me","GET",undefined,{Cookie:leadCookie})).status,401);
 assert.equal((await req("logout","POST",{},{Cookie:leadCookie})).status,200);
 // Private first-owner invitation: explicit operator authorization is not email proof.
 const inviteOwner=crypto.randomUUID(),inviteEmail="invited-owner@staff.velnox.live";
 const inviteToken="a".repeat(64),inviteDigest=await hashToken(inviteToken);
 const inviteEnv:CenterQaEnv={CENTER_PRIMARY_OWNER_ENROLLMENT_ENABLED:"1",CENTER_PRIMARY_ALLOWED_EMAILS:inviteEmail};
 await owner.query("GRANT EXECUTE ON FUNCTION public.center_primary_owner_invite_info(text,text,text),public.center_primary_owner_invite_finish(text,text,uuid,text,text,bigint) TO velnox_center_primary_runtime");
 await owner.query("INSERT INTO public.center_primary_owner_invites(invitation_hash,owner_id,email,display_name,expires_at) VALUES($1,$2,$3,'Invited fixture',now()+interval '30 minutes')",[inviteDigest,inviteOwner,inviteEmail]);
 assert.equal((await req("owner-invite/info","POST",{inviteToken},{},{CENTER_PRIMARY_ALLOWED_EMAILS:inviteEmail})).status,503);
 assert.equal((await req("owner-invite/info","POST",{inviteToken},{Origin:"https://velshop.pages.dev"},inviteEnv)).status,403);
 assert.equal((await req("owner-invite/info","POST",{inviteToken:"b".repeat(64)},{},inviteEnv)).status,401);
 assert.deepEqual((await json(await req("owner-invite/info","POST",{inviteToken},{},inviteEnv))).data,{email:inviteEmail,name:"Invited fixture"});
 const inviteSeed=crypto.getRandomValues(new Uint8Array(32)),seedHex=Array.from(inviteSeed,n=>n.toString(16).padStart(2,"0")).join("");
 const enrollmentCounter=Math.floor(Date.now()/30000)-1;
 const enrollmentCode=await staffTotpCode(inviteSeed,enrollmentCounter,6,"SHA-1");
 const badEnrollmentCode=String((Number(enrollmentCode)+123456)%1000000).padStart(6,"0");
 const enrollmentPassword="Local1a!";
 const enrollment={inviteToken,password:enrollmentPassword,seedHex,totp:enrollmentCode,algorithm:"SHA-1"};
 assert.equal((await req("owner-invite/finish","POST",{...enrollment,password:"Local1!"},{},inviteEnv)).status,400);
 assert.equal((await req("owner-invite/finish","POST",{...enrollment,role:"owner"},{},inviteEnv)).status,400);
 assert.equal((await req("owner-invite/finish","POST",{...enrollment,algorithm:"NONE"},{},inviteEnv)).status,400);
 assert.equal((await req("owner-invite/finish","POST",{...enrollment,totp:badEnrollmentCode},{},inviteEnv)).status,401);
 const enrolled=await Promise.all([req("owner-invite/finish","POST",enrollment,{},inviteEnv),req("owner-invite/finish","POST",enrollment,{},inviteEnv)]);
 assert.deepEqual(enrolled.map(x=>x.status).sort(),[200,401]);
 assert.deepEqual((await json(enrolled.find(x=>x.ok)!)).data,{enrolled:true});
 assert.equal((await req("owner-invite/info","POST",{inviteToken},{},inviteEnv)).status,401);
 const enrolledUser=(await owner.query("SELECT role,email_verified_at,password_hash FROM users WHERE id=$1",[inviteOwner])).rows[0];
 assert.equal(enrolledUser.role,"owner");assert.equal(enrolledUser.email_verified_at,null);assert.equal(enrolledUser.password_hash,null);
 assert.equal((await req("login","POST",login(inviteEmail,enrollmentPassword,enrollmentCode),{},inviteEnv)).status,401);
 const currentCode=await staffTotpCode(inviteSeed,Math.floor(Date.now()/30000),6,"SHA-1");
 assert.equal((await req("login","POST",login(inviteEmail,"Local1!",currentCode),{},inviteEnv)).status,400);
 const invitedLogin=await req("login","POST",login(inviteEmail,enrollmentPassword,currentCode),{},inviteEnv);
 assert.equal(invitedLogin.status,200);
 const invitedCookie=invitedLogin.headers.get("Set-Cookie")!.split(";")[0]!;
 assert.equal((await json(await req("me","GET",undefined,{Cookie:invitedCookie},inviteEnv))).data.user.id,inviteOwner);
 assert.equal((await req("product-review","GET",undefined,{Cookie:invitedCookie},inviteEnv)).status,403);
 await assert.rejects(primaryPool.query("SELECT * FROM public.center_primary_owner_invites"),{code:"42501"});
 // An invitation for an already existing user is rejected instead of linking/promoting.
 const duplicateToken="c".repeat(64);
 await owner.query("INSERT INTO public.center_primary_owner_invites(invitation_hash,owner_id,email,display_name,expires_at) VALUES($1,$2,$3,'Existing user',now()+interval '30 minutes')",[await hashToken(duplicateToken),crypto.randomUUID(),realEmail]);
 assert.equal((await req("owner-invite/info","POST",{inviteToken:duplicateToken},{},{...inviteEnv,CENTER_PRIMARY_ALLOWED_EMAILS:realEmail})).status,401);
 await owner.query("UPDATE public.center_primary_owner_invites SET disabled_at=now() WHERE invitation_hash=$1",[inviteDigest]);
 assert.equal((await req("me","GET",undefined,{Cookie:invitedCookie},inviteEnv)).status,401);
 await assert.rejects(owner.query("UPDATE public.center_primary_owner_invites SET disabled_at=NULL WHERE invitation_hash=$1",[inviteDigest]));
 console.log("PASS private owner invitation: default-off, correct origin, one-time claim, no email verification fabrication or existing-user link, separate MFA, replay and revocation");
 Object.defineProperty(subtle,"deriveBits",{configurable:true,value:derive});
 console.log("PASS real primary Center human MFA via actual Pages gateway + private Worker + disposable PostgreSQL: separate marker/keys/runtime, bcrypt12, challenge and TOTP replay race, verified email and explicit grants, QA denied, moderation KYC and audit, private gallery, ordered-ID publication and revocation, no raw tables ("+migrations+")");
}finally{for(const p of pools)await p.end();await owner.end();}
