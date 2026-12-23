// Disposable loopback PostgreSQL only; never reads Cloud credentials.
import assert from "node:assert/strict";
import {readdirSync,readFileSync} from "node:fs";
import {createRequire} from "node:module";
import {hashPassword,hashToken} from "../src/core/security/password.js";
import {generateCenterMachineCredential,verifyCenterMachineCredential} from "../src/modules/staff-auth/machine-credential.js";
import {encryptStaffTotpSeed,staffTotpCode} from "../src/modules/staff-auth/totp.js";
import {CENTER_SESSION_COOKIE} from "../src/modules/staff-auth/service.js";
import {createCenterQaWorker,type CenterQaEnv} from "../src/center-qa.js";
import type {IDatabaseClient} from "../src/core/database/db-client.js";
// @ts-ignore checked by this test directly; Pages uses .mjs.
import {centerQaGateway} from "../../../packages/shared/cloudflare/center-qa-gateway.mjs";
assert.equal(process.env.VELNOX_QA_DISPOSABLE_CLUSTER,"1");
const port=Number(process.env.VELNOX_QA_LOCAL_PG_PORT);
assert(Number.isInteger(port)&&port>1024&&port<65536);
const require=createRequire(import.meta.url);
const {Pool}=require(process.env.VELNOX_QA_PG_MODULE!);
const ownerPool=new Pool({host:"127.0.0.1",port,user:"velnox_qa",database:"postgres",ssl:false});
let runtimePool:any;
function adapter(conn:any):IDatabaseClient{
 return {
  async query<T>(text:string,params?:unknown[]){const r=await conn.query(text,params);return {rows:r.rows as T[],rowCount:r.rowCount??r.rows.length};},
  async transaction<T>(cb:(db:IDatabaseClient)=>Promise<T>){const c=await conn.connect();try{await c.query("BEGIN");const value=await cb(adapter(c));await c.query("COMMIT");return value;}catch(e){await c.query("ROLLBACK");throw e;}finally{c.release();}},
 };
}
const key="1".repeat(64),rate="2".repeat(64),marker="3".repeat(64);
const password="fixture-password-not-live-23";
const machine=process.env.VELNOX_QA_MACHINE_CREDENTIALS==="1",machineKey="4".repeat(64);
const generated=new Map<string,string>();
const seed=new TextEncoder().encode("12345678901234567890123456789012");
const adminEmail="qa-center-admin@example.invalid",ownerEmail="qa-center-owner@example.invalid",staffEmail="qa-center-staff@example.invalid";
const excludedEmail="qa-center-excluded@example.invalid";
const origin="https://velcenter.pages.dev",internal="https://velnox-center-qa.internal",path="/api/center-qa/";
const env:CenterQaEnv={ENVIRONMENT:"qa",CENTER_QA_ENABLED:"1",DATABASE_URL:"fixture:loopback-only",CENTER_QA_DATABASE_MARKER:marker,
  CENTER_QA_MODERATION_ENABLED:"1",CENTER_QA_ENCRYPTION_KEY:key,CENTER_QA_RATE_LIMIT_KEY:rate,CENTER_QA_ALLOWED_EMAILS:[adminEmail,ownerEmail,staffEmail].join(","),
  ...(machine?{CENTER_QA_MACHINE_CREDENTIALS:"1",CENTER_QA_PASSWORD_KEY:machineKey}:{})};
const migrations=process.env.VELNOX_QA_MIGRATION_LINEAGE??"database/clean-migrations";
assert(["database/clean-migrations","workers/api/migrations"].includes(migrations));
try{
 for(const name of readdirSync(migrations).filter(x=>x.endsWith(".sql")).sort())await ownerPool.query(readFileSync(migrations+"/"+name,"utf8"));
 await ownerPool.query("CREATE TABLE public.velnox_qa_environment(marker text PRIMARY KEY)");
 await ownerPool.query("INSERT INTO public.velnox_qa_environment(marker) VALUES($1)",[marker]);
 await ownerPool.query("CREATE ROLE velnox_center_http_runtime LOGIN");
 await ownerPool.query("GRANT USAGE ON SCHEMA public TO velnox_center_http_runtime");
 await ownerPool.query("GRANT SELECT(id,email,name,status,role) ON users TO velnox_center_http_runtime");
 await ownerPool.query("GRANT EXECUTE ON FUNCTION center_staff_login_user(text) TO velnox_center_http_runtime");
 await ownerPool.query("GRANT EXECUTE ON FUNCTION center_qa_overview(text,text) TO velnox_center_http_runtime");
 await ownerPool.query("GRANT EXECUTE ON FUNCTION center_qa_product_review_queue(text,text) TO velnox_center_http_runtime");
 await ownerPool.query("GRANT EXECUTE ON FUNCTION center_qa_product_review_decide(text,text,uuid,text,text) TO velnox_center_http_runtime");
 await ownerPool.query("GRANT EXECUTE ON FUNCTION center_primary_product_review_queue(text,text) TO velnox_center_http_runtime");
 await ownerPool.query("GRANT EXECUTE ON FUNCTION center_primary_product_review_decide(text,text,uuid,text,text) TO velnox_center_http_runtime");
 await ownerPool.query("GRANT SELECT, UPDATE(last_totp_counter) ON center_staff_credentials TO velnox_center_http_runtime");
 await ownerPool.query("GRANT SELECT, INSERT, UPDATE(revoked_at) ON center_staff_sessions TO velnox_center_http_runtime");
 await ownerPool.query("GRANT SELECT, INSERT, UPDATE ON center_staff_login_windows TO velnox_center_http_runtime");
 await ownerPool.query("GRANT SELECT ON velnox_qa_environment TO velnox_center_http_runtime");
 runtimePool=new Pool({host:"127.0.0.1",port,user:"velnox_center_http_runtime",database:"postgres",ssl:false});
 const worker=createCenterQaWorker(()=>adapter(runtimePool));
 const bridge={VELNOX_CENTER_QA:{fetch:(request:Request)=>worker.fetch(request,env)}};
 const makeRequest=(route:string,method="GET",body?:unknown,headers:Record<string,string>={},base=origin)=>{
  const h={Origin:origin,"Sec-Fetch-Site":"same-origin","CF-Connecting-IP":"192.0.2.20",...(method==="POST"?{"Content-Type":"application/json"}:{}),...headers};
  return new Request(base+path+route,{method,headers:h,...(body!==undefined?{body:JSON.stringify(body)}:{})});
 };
 const req=(route:string,method="GET",body?:unknown,headers:Record<string,string>={},base=origin):Promise<Response>=>centerQaGateway({request:makeRequest(route,method,body,headers,base),env:bridge});
 const hitWorker=(route:string,method="GET",body?:unknown,headers:Record<string,string>={},over:CenterQaEnv={})=>worker.fetch(makeRequest(route,method,body,headers,internal),{...env,...over});
 const json=async(res:Response)=>await res.json() as any;
 let r=await req("status");assert.equal(r.status,200);assert.deepEqual((await json(r)).data,{serviceConfigured:false,staffLogin:false,productReview:false});
 const pHash=await hashPassword(password);
 async function add(email:string,role:string,provision=true,enabled=true){
  const row=(await ownerPool.query("INSERT INTO users(email,name,role) VALUES($1,'QA test fixture',$2) RETURNING id",[email,role])).rows[0];
  if(provision){
   const newCredential=machine?await generateCenterMachineCredential(row.id,machineKey):{credential:password,storedHash:pHash};
   generated.set(email,newCredential.credential);
   if(machine){
    assert(newCredential.credential.startsWith("vqa1_"));
    assert(await verifyCenterMachineCredential(row.id,newCredential.credential,newCredential.storedHash,machineKey));
    assert(!await verifyCenterMachineCredential(crypto.randomUUID(),newCredential.credential,newCredential.storedHash,machineKey));
    assert(!await verifyCenterMachineCredential(row.id,newCredential.credential,newCredential.storedHash,key));
   }
   await ownerPool.query("INSERT INTO center_staff_credentials(user_id,assigned_role,password_hash,totp_secret_box,enabled) VALUES($1,$2,$3,$4,$5)",[row.id,role,newCredential.storedHash,await encryptStaffTotpSeed(seed,row.id,key),enabled]);
  }
  return row.id;
 }
 const admin=await add(adminEmail,"center_admin"),owner=await add(ownerEmail,"owner"),staff=await add(staffEmail,"center_staff");
 await add(excludedEmail,"center_admin");
 const customer=await add("qa-customer@example.invalid","customer",false);
 const seller=await add("qa-seller@example.invalid","seller",false);
 const pendingSeller=await add("qa-pending-seller@example.invalid","seller",false);
 const outsideCustomer=await add("outside-customer@example.test","customer",false);
 const outsideSeller=await add("outside-seller@example.test","seller",false);
 const insertShop=async(id:string,scope:string,verification:string,status:string)=>{
  const s=(await ownerPool.query("INSERT INTO sellers(user_id,business_name,business_type,verification_status) VALUES($1,'Fixture','individual',$2) RETURNING id",[id,verification])).rows[0].id;
  return (await ownerPool.query("INSERT INTO shops(seller_id,name,slug,status) VALUES($1,'Fixture',$2,$3) RETURNING id",[s,scope,status])).rows[0].id;
 };
 const sh1=await insertShop(seller,"qa-overview-active","verified","active");
 const sh2=await insertShop(pendingSeller,"qa-overview-inactive","pending","inactive");
 const shOutside=await insertShop(outsideSeller,"outside-overview","verified","active");
 const insertProduct=async(shop:string,status:string)=>(await ownerPool.query(
  "INSERT INTO products(shop_id,category_id,name,slug,price,status) VALUES($1,'00000000-0000-0000-0000-000000000001','Fixture',$2,12900,$3) RETURNING id",[shop,crypto.randomUUID(),status])).rows[0].id as string;
 const alreadyPublished=await insertProduct(sh1,"published"), firstPending=await insertProduct(sh1,"pending_review"), draft=await insertProduct(sh2,"draft");
 const outside=await insertProduct(shOutside,"pending_review");
 const insertOrder=(shop:string,buyer:string,status:string,paymentStatus:string)=>ownerPool.query(
  "INSERT INTO orders(order_number,user_id,shop_id,status,total_amount,shipping_address,payment_method,payment_status) VALUES($1,$2,$3,$4,12000,'{}'::jsonb,'sandbox',$5)",
  [crypto.randomUUID(),buyer,shop,status,paymentStatus]);
 await insertOrder(sh1,customer,"paid","paid");await insertOrder(sh2,customer,"pending_payment","unpaid");
 await insertOrder(sh1,outsideCustomer,"paid","paid");await insertOrder(shOutside,customer,"paid","paid");
 const overview={scope:"synthetic_prelaunch",buyerCount:1,sellerCount:2,verifiedSellerCount:1,pendingSellerCount:1,shopCount:2,activeShopCount:1,productCount:3,draftProductCount:1,pendingProductCount:1,publishedProductCount:1,orderCount:2,paidOrderCount:1};
 const code=await staffTotpCode(seed,Math.floor(Date.now()/30000));
 const login=(email:string=adminEmail)=>({email,password:generated.get(email)??password,totp:code});
 r=await req("status");assert.equal(r.status,200);assert.deepEqual((await json(r)).data,{serviceConfigured:true,staffLogin:true,productReview:true});
 assert.equal((await req("status","GET",undefined,{},"https://velseller.pages.dev")).status,404);
 assert.equal((await req("login","POST",login(),{Origin:"https://velshop.pages.dev"})).status,403);
 assert.equal((await req("login","POST",login(),{"Sec-Fetch-Site":"cross-site"})).status,403);
 assert.equal((await req("login","POST",{...login(),role:"owner"})).status,400);
 assert.equal((await req("login","GET")).status,405);
 assert.equal((await req("login","POST",{...login(),password:"X".repeat(5000)})).status,400);
 assert.equal((await req("users","GET")).status,404);
 assert.equal((await req("role-grant","POST",{})).status,404);
 assert.equal((await req("overview")).status,401);
 assert.equal((await req("overview","GET",undefined,{Origin:"https://velseller.pages.dev"})).status,403);
 assert.equal((await req("overview","POST",{})).status,405);
 assert.equal((await req("overview?scope=all")).status,404);
 assert.equal((await req("overview","GET",undefined,{Cookie:"velnox_session=buyer; __Host-velseller_staff=seller"})).status,401);
 assert.equal((await runtimePool.query("SELECT * FROM center_qa_overview($1,$2)",[marker,"0".repeat(64)])).rowCount,0);
 await assert.rejects(runtimePool.query("SELECT * FROM products"),{code:"42501"});
 await assert.rejects(runtimePool.query("SELECT * FROM orders"),{code:"42501"});
 assert.equal((await req("me","GET",undefined,{Cookie:"velnox_session=buyer; __Host-velseller_staff=seller"})).status,401);
 assert.equal((await hitWorker("login","POST",login(),{Origin:"https://velseller.pages.dev"})).status,403);
 assert.equal((await hitWorker("status","GET",undefined,{},{ENVIRONMENT:"production"})).status,200);
 assert.deepEqual((await json(await hitWorker("status","GET",undefined,{},{CENTER_QA_DATABASE_MARKER:"4".repeat(64)}))).data,{serviceConfigured:false,staffLogin:false,productReview:false});
 assert.equal((await hitWorker("login","POST",login(),{},{CENTER_QA_ENABLED:"0"})).status,503);
 if(machine){
  assert.equal((await hitWorker("login","POST",login(),{},{CENTER_QA_PASSWORD_KEY:undefined})).status,503);
  assert.equal((await hitWorker("login","POST",login(),{},{CENTER_QA_PASSWORD_KEY:marker})).status,503);
  assert.equal((await hitWorker("login","POST",login(),{},{CENTER_QA_ALLOWED_EMAILS:"actual-person@business.invalid"})).status,503);
  assert.deepEqual((await json(await hitWorker("status","GET",undefined,{},{CENTER_QA_MACHINE_CREDENTIALS:"0"}))).data,{serviceConfigured:false,staffLogin:false,productReview:false});
 }
 assert.equal((await req("login","POST",login(excludedEmail))).status,401);
 assert.equal((await req("login","POST",login("qa-customer@example.invalid"))).status,401);
 assert.equal((await req("login","POST",login("qa-seller@example.invalid"))).status,401);
 assert.equal((await req("login","POST",{...login(),password:"invalid-password-12345"})).status,401);
 // Machine mode must NOT touch PBKDF2 even for invalid / dummy credentials.
 const subtle=crypto.subtle,originalDerive=subtle.deriveBits;
 if(machine)Object.defineProperty(subtle,"deriveBits",{configurable:true,value:()=>{throw new Error("Simulated production PBKDF2 cap");}});
 const race=await Promise.all([req("login","POST",login()),req("login","POST",login())]);
 assert.deepEqual(race.map(x=>x.status).sort(),[200,401]);
 const success=race.find(x=>x.status===200)!;
 const cookie=success.headers.get("Set-Cookie")!;
 assert.match(cookie,new RegExp("^"+CENTER_SESSION_COOKIE+"=[a-f0-9]{64}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=900$"));
 const pair=cookie.split(";")[0]!,token=pair.split("=")[1]!;
 const payload=await json(success);
 assert.deepEqual(Object.keys(payload.data),["user"]);
 assert.deepEqual(payload.data.user,{id:admin,name:"QA test fixture",email:adminEmail,role:"center_admin",audience:"velcenter",method:"password+totp"});
 assert(!JSON.stringify(payload).includes(token));
 assert.equal((await req("login","POST",login())).status,401);
 r=await req("me","GET",undefined,{Cookie:"velnox_session=buyer; "+pair});assert.equal(r.status,200);assert.equal((await json(r)).data.user.role,"center_admin");
 assert.equal((await req("me","GET",undefined,{Cookie:pair+"; "+pair})).status,401);
 assert.equal((await req("me","GET",undefined,{Cookie:pair,Origin:"https://velseller.pages.dev"})).status,403);
 r=await req("overview","GET",undefined,{Cookie:pair});assert.equal(r.status,200);
 assert.deepEqual((await json(r)).data,overview);
 assert.equal(r.headers.get("Cache-Control"),"no-store");
 assert.equal(r.headers.get("Set-Cookie"),null);
 assert.equal((await req("overview","GET",undefined,{Cookie:pair+"; "+pair})).status,401);
 // All legacy Center tab routes and mutations remain closed even with a valid staff cookie.
 const legacyReads=["/api/admin/overview","/api/admin/announcements","/api/admin/orders","/api/admin/payment-incidents","/api/admin/products/moderation","/api/admin/sellers","/api/admin/categories","/api/admin/users","/api/admin/employees","/api/admin/audit-logs","/api/admin/settings","/api/center/chat/conversations","/api/admin/tracking/health"];
 for(const endpoint of legacyReads){
  assert.equal((await centerQaGateway({request:new Request(origin+endpoint,{headers:{Cookie:pair,Origin:origin}}),env:bridge})).status,404);
  assert.equal((await worker.fetch(new Request(internal+endpoint,{headers:{Cookie:pair,Origin:origin}}),env)).status,404);
 }
 for(const endpoint of ["/api/admin/claim-owner","/api/admin/employees","/api/admin/orders/"+crypto.randomUUID()+"/refund","/api/admin/settings","/api/admin/categories"]){
  assert.equal((await centerQaGateway({request:new Request(origin+endpoint,{method:"POST",headers:{Cookie:pair,Origin:origin,"Content-Type":"application/json"},body:"{}"}),env:bridge})).status,404);
 }
 // Actual same-origin authenticated review workflow on disposable PostgreSQL.
 assert.equal((await req("product-review")).status,401);
 assert.equal((await req("product-review","GET",undefined,{Cookie:pair,Origin:"https://velseller.pages.dev"})).status,403);
 assert.equal((await req("product-review?scope=all","GET",undefined,{Cookie:pair})).status,404);
 assert.equal((await req("product-review/decision","GET",undefined,{Cookie:pair})).status,405);
 assert.equal((await hitWorker("product-review","GET",undefined,{Cookie:pair},{CENTER_QA_MODERATION_ENABLED:"0"})).status,503);
 r=await req("product-review","GET",undefined,{Cookie:pair});assert.equal(r.status,200);
 assert.deepEqual((await json(r)).data,{scope:"synthetic_prelaunch",products:[{id:firstPending,name:"Fixture",shopName:"Fixture",price:12900,currency:"THB",status:"pending_review"}]});
 const decide=(id:string,status:string,reason?:string,session=pair)=>req("product-review/decision","POST",{productId:id,status,...(reason===undefined?{}:{reason})},{Cookie:session});
 assert.equal((await decide(outside,"published")).status,404);
 assert.equal((await decide(crypto.randomUUID(),"published")).status,404);
 assert.equal((await decide(alreadyPublished,"published")).status,409);
 assert.equal((await decide(draft,"published")).status,409);
 assert.equal((await decide(firstPending,"draft")).status,400);
 assert.equal((await decide(firstPending,"delisted")).status,400);
 assert.equal((await req("product-review/decision","POST",{productId:firstPending,status:"published",role:"owner"},{Cookie:pair})).status,400);
 assert.equal((await req("product-review/decision","POST",{productId:firstPending,status:"published"},{Cookie:pair,Origin:"https://velshop.pages.dev"})).status,403);
 await assert.rejects(runtimePool.query("SELECT center_qa_product_review_actor($1,$2)",[marker,await hashToken(token)]),{code:"42501"});
 await assert.rejects(runtimePool.query("SELECT * FROM center_qa_product_review_queue($1,$2)",["0".repeat(64),await hashToken(token)]),{code:"42501"});
 await assert.rejects(runtimePool.query("UPDATE products SET status='published'"),{code:"42501"});
 await assert.rejects(runtimePool.query("SELECT * FROM product_moderation_events"),{code:"42501"});
 const ineligible=await insertProduct(sh2,"pending_review");
 assert.equal((await decide(ineligible,"published")).status,409);
 const outcomes=await Promise.all([decide(firstPending,"published"),decide(firstPending,"published")]);
 assert.deepEqual(outcomes.map(x=>x.status).sort(),[200,409]);
 const approved=await json(outcomes.find(x=>x.status===200)!);
 assert.equal(approved.data.productId,firstPending);assert.equal(approved.data.status,"published");
 const audit=(await ownerPool.query("SELECT product_id,actor_user_id,previous_status,next_status,reason FROM product_moderation_events WHERE product_id=$1",[firstPending])).rows;
 assert.deepEqual(audit,[{product_id:firstPending,actor_user_id:admin,previous_status:"pending_review",next_status:"published",reason:null}]);
 assert.equal((await ownerPool.query("SELECT status FROM products WHERE id=$1",[outside])).rows[0].status,"pending_review");
 const rollback=await insertProduct(sh1,"pending_review");
 await ownerPool.query("ALTER TABLE product_moderation_events ADD CONSTRAINT qa_product_review_force_failure CHECK (false) NOT VALID");
 assert.equal((await decide(rollback,"published")).status,503);
 assert.equal((await ownerPool.query("SELECT status FROM products WHERE id=$1",[rollback])).rows[0].status,"pending_review");
 await ownerPool.query("ALTER TABLE product_moderation_events DROP CONSTRAINT qa_product_review_force_failure");
 const rejectTarget=await insertProduct(sh1,"pending_review");
 const hash=await hashToken(token);
 assert.equal((await runtimePool.query("SELECT * FROM center_qa_overview($1,$2)",["0".repeat(64),hash])).rowCount,0);
 const projected=await centerQaGateway({request:makeRequest("overview","GET",undefined,{Cookie:pair}),env:{VELNOX_CENTER_QA:{fetch:async()=>Response.json({success:true,data:{...overview,rawAddress:"private",email:"private"}})}}});
 assert.equal(projected.status,200);assert.deepEqual((await json(projected)).data,overview);
 const bad=await centerQaGateway({request:makeRequest("overview","GET",undefined,{Cookie:pair}),env:{VELNOX_CENTER_QA:{fetch:async()=>Response.json({success:true,data:{...overview,paidOrderCount:300}})}}});
 assert.equal(bad.status,503);
 assert.equal((await ownerPool.query("SELECT count(*)::int n FROM center_staff_sessions WHERE token_hash=$1",[hash])).rows[0].n,1);
 assert.equal((await ownerPool.query("SELECT count(*)::int n FROM center_staff_sessions WHERE token_hash=$1",[token])).rows[0].n,0);
 await assert.rejects(runtimePool.query("UPDATE users SET role='owner'"),{code:"42501"});
 await assert.rejects(runtimePool.query("UPDATE center_staff_credentials SET enabled=true"),{code:"42501"});
 // Same actual MFA session, explicit separate capability required for primary products.
 env.CENTER_PRIMARY_MODERATION_ENABLED="1";
 assert.deepEqual((await json(await req("status"))).data,{serviceConfigured:true,staffLogin:true,productReview:true,productReviewScope:"primary_marketplace"});
 assert.equal((await req("product-review","GET",undefined,{Cookie:pair})).status,403);
 await ownerPool.query("INSERT INTO public.center_primary_product_review_grants(user_id,enabled) VALUES($1,true)",[admin]);
 async function primaryDraft(email:string){
  const stored="$velnox-bcrypt12-hmac-v1$$2a$12$"+".".repeat(53),web=crypto.randomUUID().replaceAll("-","").repeat(2),sellerToken=crypto.randomUUID().replaceAll("-","").repeat(2);
  const id=(await ownerPool.query("SELECT velnox_marketplace_auth.register_buyer($1,'Primary fixture',$2) id",[email,stored])).rows[0].id;
  assert((await ownerPool.query("SELECT velnox_marketplace_auth.issue_session($1,$2,$3,'web') ok",[id,stored,await hashToken(web)])).rows[0].ok);
  const shop=(await ownerPool.query("SELECT velnox_marketplace_auth.enroll_shop($1,'Actual primary fixture') shop",[await hashToken(web)])).rows[0].shop;
  assert((await ownerPool.query("SELECT velnox_marketplace_auth.issue_session($1,$2,$3,'seller-web') ok",[id,stored,await hashToken(sellerToken)])).rows[0].ok);
  const draft=(await ownerPool.query("SELECT velnox_marketplace_auth.seller_product_draft($1,$2,'00000000-0000-0000-0000-000000000001','Fixture primary product','',17900,NULL,10) product",[await hashToken(sellerToken),shop.id])).rows[0].product;
  assert.equal((await ownerPool.query("SELECT velnox_marketplace_auth.seller_product_change($1,$2,'submit',NULL) product",[await hashToken(sellerToken),draft.id])).rows[0].product.status,"pending_review");
  return {id,product:draft.id};
 }
 const pendingPrimary=await primaryDraft("primary-review-pending@example.test"),eligiblePrimary=await primaryDraft("primary-review-approved@example.test");
 // Explicit operator fixture assignment; the moderation API must never change it.
 await ownerPool.query("UPDATE public.sellers SET verification_status='verified' WHERE user_id=$1",[eligiblePrimary.id]);
 const primaryQueue=(await json(await req("product-review","GET",undefined,{Cookie:pair}))).data;
 assert.equal(primaryQueue.scope,"primary_marketplace");assert.equal(primaryQueue.products.length,2);
 const pendingEntry=primaryQueue.products.find((p:any)=>p.id===pendingPrimary.product),eligibleEntry=primaryQueue.products.find((p:any)=>p.id===eligiblePrimary.product);
 assert.equal(pendingEntry.publishEligible,false);assert.equal(pendingEntry.blockedReason,"SELLER_NOT_VERIFIED");
 assert.equal(eligibleEntry.publishEligible,true);assert.equal(eligibleEntry.blockedReason,null);
 assert.equal((await decide(outside,"published")).status,404);
 assert.equal((await decide(pendingPrimary.product,"published")).status,409);
 assert.equal((await ownerPool.query("SELECT verification_status FROM public.sellers WHERE user_id=$1",[pendingPrimary.id])).rows[0].verification_status,"unverified");
 assert.equal((await decide(pendingPrimary.product,"delisted","Primary product not eligible")).status,200);
 const primaryOutcomes=await Promise.all([decide(eligiblePrimary.product,"published"),decide(eligiblePrimary.product,"published")]);
 assert.deepEqual(primaryOutcomes.map(x=>x.status).sort(),[200,409]);
 assert.deepEqual((await ownerPool.query("SELECT product_id,actor_user_id,next_status FROM public.product_moderation_events WHERE product_id=$1",[eligiblePrimary.product])).rows,[{product_id:eligiblePrimary.product,actor_user_id:admin,next_status:"published"}]);
 await assert.rejects(runtimePool.query("SELECT * FROM center_primary_product_review_grants"),{code:"42501"});
 const primaryRollback=await primaryDraft("primary-review-rollback@example.test");
 await ownerPool.query("UPDATE public.sellers SET verification_status='verified' WHERE user_id=$1",[primaryRollback.id]);
 await ownerPool.query("ALTER TABLE public.product_moderation_events ADD CONSTRAINT primary_review_force_failure CHECK(false) NOT VALID");
 assert.equal((await decide(primaryRollback.product,"published")).status,503);
 assert.equal((await ownerPool.query("SELECT status FROM public.products WHERE id=$1",[primaryRollback.product])).rows[0].status,"pending_review");
 await ownerPool.query("ALTER TABLE public.product_moderation_events DROP CONSTRAINT primary_review_force_failure");
 await ownerPool.query("UPDATE public.center_primary_product_review_grants SET enabled=false WHERE user_id=$1",[admin]);
 assert.equal((await req("product-review","GET",undefined,{Cookie:pair})).status,403);
 env.CENTER_PRIMARY_MODERATION_ENABLED="0";
 console.log("PASS primary review: existing MFA session + explicit grant, actual primary seller drafts only, KYC unchanged, authorized audit, concurrent approve one winner, grant revocation");
 r=await req("logout","POST",{},{Cookie:pair});assert.equal(r.status,200);assert.match(r.headers.get("Set-Cookie")!,/Max-Age=0$/);
 assert.equal((await req("me","GET",undefined,{Cookie:pair})).status,401);
 env.CENTER_PRIMARY_MODERATION_ENABLED="1";
 assert.equal((await req("product-review","GET",undefined,{Cookie:pair})).status,401);
 env.CENTER_PRIMARY_MODERATION_ENABLED="0";
 assert.equal((await req("overview","GET",undefined,{Cookie:pair})).status,401);
 const own=await req("login","POST",login(ownerEmail));assert.equal(own.status,200);assert.equal((await json(own)).data.user.role,"owner");
 const ownPair=own.headers.get("Set-Cookie")!.split(";")[0]!;
 r=await req("overview","GET",undefined,{Cookie:ownPair});assert.equal(r.status,200);
 const afterOverview=await json(r);assert.equal(afterOverview.data.publishedProductCount,2);assert.equal(afterOverview.data.pendingProductCount,3);
 r=await decide(rejectTarget,"delisted","QA rejected",ownPair);assert.equal(r.status,200);
 assert.deepEqual((await ownerPool.query("SELECT actor_user_id,next_status,reason FROM product_moderation_events WHERE product_id=$1",[rejectTarget])).rows,[{actor_user_id:owner,next_status:"delisted",reason:"QA rejected"}]);
 await ownerPool.query("UPDATE users SET status='suspended' WHERE id=$1",[owner]);
 await ownerPool.query("UPDATE users SET status='active' WHERE id=$1",[owner]);
 assert.equal((await req("me","GET",undefined,{Cookie:ownPair})).status,401);
 assert.equal((await req("overview","GET",undefined,{Cookie:ownPair})).status,401);
 assert.equal((await decide(rollback,"published",undefined,ownPair)).status,401);
 const st=await req("login","POST",login(staffEmail));assert.equal(st.status,200);assert.equal((await json(st)).data.user.role,"center_staff");
 const stPair=st.headers.get("Set-Cookie")!.split(";")[0]!;
 assert.equal((await req("overview","GET",undefined,{Cookie:stPair})).status,403);
 assert.equal((await req("product-review","GET",undefined,{Cookie:stPair})).status,403);
 assert.equal((await decide(rollback,"published",undefined,stPair)).status,403);
 assert.equal((await runtimePool.query("SELECT * FROM center_qa_overview($1,$2)",[marker,await hashToken(stPair.split("=")[1]!)])).rowCount,0);
 await ownerPool.query("UPDATE center_staff_credentials SET enabled=false WHERE user_id=$1",[staff]);
 assert.equal((await req("me","GET",undefined,{Cookie:stPair})).status,401);
 if(machine)Object.defineProperty(subtle,"deriveBits",{configurable:true,value:originalDerive});
 console.log("PASS Center Pages gateway → private Worker → real PostgreSQL ("+migrations+", "+(machine?"generated machine credential":"PBKDF2")+"): marker/readiness, admin/owner/staff, excluded/buyer/seller denials, exact host+origin+method/body, cookie-only response, TOTP replay race, session logout/revocation, all twelve legacy Center tab routes remain closed; product queue synthetic-only, admin/owner decision + audit, ordinary staff/guest/other-store deny, concurrent approval one winner, atomic rollback, no direct grants.");
}finally{if(runtimePool)await runtimePool.end();await ownerPool.end();}
