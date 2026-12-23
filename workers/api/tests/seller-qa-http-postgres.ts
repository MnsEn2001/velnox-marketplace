// Disposable loopback PostgreSQL, real SQL functions and least-privilege role.
// Turnstile verifier is a local deterministic fixture only, not a live pass.
import assert from "node:assert/strict";
import { readdirSync,readFileSync } from "node:fs";
import {createRequire} from "node:module";
import {makeSellerQaWorker} from "../src/seller-qa-worker.js";
import {generateSellerMachineCredential,verifySellerMachineCredential} from "../src/modules/sellers/seller-qa-machine-credential.js";
import {hashPassword} from "../src/core/security/password.js";
import {type IDatabaseClient} from "../src/core/database/db-client.js";
import {sellerQaGateway} from "../../../packages/shared/cloudflare/seller-qa-gateway.mjs";
assert.equal(process.env.VELNOX_QA_DISPOSABLE_CLUSTER,"1");
const port=Number(process.env.VELNOX_QA_LOCAL_PG_PORT);assert(port>1024&&port<65536);
const {Pool}=createRequire(import.meta.url)(process.env.VELNOX_QA_PG_MODULE!);
const owner=new Pool({host:"127.0.0.1",port,user:"velnox_qa",database:"postgres",ssl:false});
const role="seller_qa_runtime";
const marker="a".repeat(64);
const env={ENVIRONMENT:"qa",SELLER_QA_ENABLED:"1",DATABASE_URL:"local-test-fixture",SELLER_QA_DB_MARKER:marker,SELLER_QA_RATE_KEY:"b".repeat(64),SELLER_TURNSTILE_SECRET_KEY:"local-fixture-only"};
const origin="https://velseller.pages.dev",prefix="/api/seller-qa/",emailA="seller-a@example.invalid",emailB="seller-b@example.invalid",passA="local-fixture-password-a",passB="local-fixture-password-b";
const challenge=async(token:unknown,secret?:string,ip?:string,actual?:string,action?:string)=>token==="approved-fixture-only"&&secret===env.SELLER_TURNSTILE_SECRET_KEY&&ip==="192.0.2.17"&&actual===origin&&action==="password_login";
let limited:any;
try{
  await owner.query("CREATE ROLE seller_qa_runtime LOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB NOINHERIT");
  for(const dir of ["database/clean-migrations","workers/api/migrations"]){
    await owner.query("DROP SCHEMA IF EXISTS velnox_seller_qa CASCADE; DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
    for(const file of readdirSync(dir).filter(x=>x.endsWith(".sql")).sort())await owner.query(readFileSync(dir+"/"+file,"utf8"));
    await owner.query("CREATE TABLE public.velnox_qa_environment(marker text PRIMARY KEY)");
    await owner.query("INSERT INTO public.velnox_qa_environment VALUES($1)",[marker]);
    await owner.query(readFileSync("database/qa-only/0002_seller_portal.sql","utf8"));
    await owner.query(readFileSync("database/qa-only/0004_seller_categories.sql","utf8"));
    await owner.query(readFileSync("database/qa-only/0005_seller_sandbox_orders.sql","utf8"));
    await owner.query(readFileSync("database/qa-only/0007_seller_submit_review.sql","utf8"));
    // Dedicated role receives executable functions only; no public table rights.
    await owner.query(`GRANT USAGE ON SCHEMA velnox_seller_qa TO ${role};
    GRANT EXECUTE ON FUNCTION velnox_seller_qa.ready(text),velnox_seller_qa.rate(text,text,text),velnox_seller_qa.login_candidate(text,text),velnox_seller_qa.issue(text,uuid,integer,text),velnox_seller_qa.me(text,text),velnox_seller_qa.logout(text,text),velnox_seller_qa.shop(text,text),velnox_seller_qa.products(text,text),velnox_seller_qa.categories(text,text),velnox_seller_qa.orders(text,text),velnox_seller_qa.submit_review(text,text,uuid),velnox_seller_qa.draft(text,text,uuid,uuid,text,text,bigint,bigint,integer) TO ${role}`);
    await owner.query("INSERT INTO public.categories(id,name,slug) VALUES($1,'QA Category',$2)",["00000000-0000-4000-8000-00000000abcd","qa-category"]);
    await owner.query("INSERT INTO public.categories(name,slug,is_active) VALUES('Inactive Fixture','inactive-fixture',false)");
    const fixtures=[];
    for(const [email,password] of [[emailA,passA],[emailB,passB]]){
      const uid=crypto.randomUUID(),sid=crypto.randomUUID(),shop=crypto.randomUUID();
      await owner.query("INSERT INTO public.users(id,email,name,role,status) VALUES($1,$2,'QA Seller','seller','active')",[uid,email]);
      await owner.query("INSERT INTO public.sellers(id,user_id,business_name,business_type,verification_status) VALUES($1,$2,'QA Seller','individual','verified')",[sid,uid]);
      await owner.query("INSERT INTO public.shops(id,seller_id,name,slug,status) VALUES($1,$2,'QA Shop',$3,'active')",[shop,sid,shop]);
      await owner.query("INSERT INTO velnox_seller_qa.accounts(user_id,email,password_hash,enabled) VALUES($1,$2,$3,true)",[uid,email,await hashPassword(password)]);
      fixtures.push({uid,sid,shop});
    }
    limited=new Pool({host:"127.0.0.1",port,user:role,database:"postgres",ssl:false});
    const db:IDatabaseClient={async query<T>(sql:string,params?:unknown[]){const r=await limited.query(sql,params);return {rows:r.rows as T[],rowCount:r.rowCount??r.rows.length};},async transaction<T>(){throw Error("RPC only");}};
    const service=makeSellerQaWorker(()=>db,challenge);
    let activeEnv:Parameters<typeof service.fetch>[1]=env;
    const binding={VELNOX_SELLER_QA:{fetch:(r:Request)=>service.fetch(r,activeEnv)}};
    const request=async(path:string,method="GET",payload?:unknown,cookie?:string,actual=origin,requestOrigin=origin,bindings=binding)=>{
     const headers:Record<string,string>={"CF-Connecting-IP":"192.0.2.17",Origin:requestOrigin};
     if(cookie)headers.Cookie=cookie;if(payload!==undefined)headers["Content-Type"]="application/json";
     return sellerQaGateway({request:new Request(actual+prefix+path,{method,headers,body:payload===undefined?undefined:JSON.stringify(payload)}),env:bindings});
    };
    assert.equal((await request("status")).status,200);
    assert.equal((await (await request("status")).json() as any).data.sellerLogin,true);
    assert.equal((await (await request("status","GET",undefined,undefined,origin,origin,{} as any)).json() as any).data.sellerLogin,false);
    assert.equal((await request("me")).status,401);
    assert.equal((await request("categories")).status,401);
    assert.equal((await request("products","GET",undefined,undefined,origin,"https://velshop.pages.dev")).status,403);
    assert.equal((await request("products","GET",undefined,undefined,"https://velshop.pages.dev")).status,404);
    assert.equal((await request("orders")).status,401);
    assert.equal((await request("orders","POST",{})).status,405);
    assert.equal((await request("orders/anything")).status,404);
    assert.equal((await request("login","POST",{email:emailA,password:passA,turnstileToken:"bad"})).status,403);
    assert.equal((await request("login","POST",{email:emailA,password:"incorrect-password",turnstileToken:"approved-fixture-only"})).status,401);
    const login=async(email:string,password:string)=>{
      const r=await request("login","POST",{email,password,turnstileToken:"approved-fixture-only"});
      assert.equal(r.status,200,await r.clone().text());const data=await r.json() as any;
      assert.equal(data.data.user.email,email);assert.equal(data.data.user.role,"seller");assert(!("token" in data.data));
      const set=r.headers.get("Set-Cookie")!;assert(/^__Host-velseller_qa=[a-f0-9]{64}; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=900$/.test(set));
      return set.split(";")[0]!;
    };
    const cookieA=await login(emailA,passA),cookieB=await login(emailB,passB);
    assert.notEqual(cookieA,cookieB);
    const ca=await (await request("categories","GET",undefined,cookieA)).json() as any;
    assert(ca.data.some((x:any)=>x.id==="00000000-0000-4000-8000-00000000abcd"));
    assert(!ca.data.some((x:any)=>x.name==="Inactive Fixture"));
    assert.deepEqual(Object.keys(ca.data[0]).sort(),["id","level","name","nameEn","nameTh"]);
    assert.equal((await request("categories","GET",undefined,cookieA,origin,"https://velshop.pages.dev")).status,403);
    await assert.rejects(limited.query("SELECT * FROM public.categories"),{code:"42501"});
    const fA=fixtures[0]!,fB=fixtures[1]!;
    assert.equal((await (await request("shop","GET",undefined,cookieA)).json() as any).data.shops[0].id,fA.shop);
    assert.equal((await (await request("shop","GET",undefined,cookieB)).json() as any).data.shops[0].id,fB.shop);
    const draft={name:"QA Test product",description:"fixture",categoryId:"00000000-0000-4000-8000-00000000abcd",priceBaht:129,totalQuantity:5};
    assert.equal((await request("shops/"+fB.shop+"/drafts","POST",draft,cookieA)).status,403);
    assert.equal((await request("shops/"+fA.shop+"/drafts","POST",{...draft,priceBaht:129.5},cookieA)).status,400);
    assert.equal((await request("shops/"+fA.shop+"/drafts","POST",{...draft,status:"published"},cookieA)).status,400);
    const create=await request("shops/"+fA.shop+"/drafts","POST",draft,cookieA);assert.equal(create.status,201,await create.clone().text());
    const product=(await create.json() as any).data;assert.equal(product.price,129);assert.equal(product.status,"draft");assert.deepEqual(product.inventory,{quantity:5,reservedQuantity:0,available:5});
    assert.equal((await (await request("products","GET",undefined,cookieA)).json() as any).data[0].id,product.id);
    assert.equal((await (await request("products","GET",undefined,cookieB)).json() as any).data.length,0);
    assert.equal((await owner.query("SELECT price,status FROM public.products WHERE id=$1",[product.id])).rows[0].price,"12900");
    // Synthetic test-only orders, not provider events or real delivery. The
    // read path requires sandbox batch identity and immutable buyer selection.
    const buyer=crypto.randomUUID();
    await owner.query("INSERT INTO public.users(id,email,name,role,status) VALUES($1,'buyer@example.invalid','PRIVATE Buyer','customer','active')",[buyer]);
    const fixtureOrders:string[]=[];
    for(const [f,carrier,paid] of [[fA,"Buyer chose A",true],[fB,"Buyer chose B",false]] as const){
      const order=crypto.randomUUID(),offer=crypto.randomUUID(),quote=crypto.randomUUID(),batch=crypto.randomUUID();
      const ordNum=paid?"QA-A":"QA-B";
      await owner.query("INSERT INTO public.orders(id,order_number,user_id,shop_id,status,total_amount,shipping_fee,shipping_address,payment_method,payment_status,notes) VALUES($1,$2,$3,$4,$5,17900,5000,$6,'sandbox',$7,'PRIVATE Notes')",[order,ordNum,buyer,f.shop,paid?"paid":"pending_payment",JSON.stringify({phone:"PRIVATE Phone",address:"PRIVATE Address"}),paid?"paid":"unpaid"]);
      const itemProduct=f===fA?product.id:crypto.randomUUID();
      if(f!==fA)await owner.query("INSERT INTO public.products(id,shop_id,category_id,name,slug,price,total_quantity,status) VALUES($1,$2,$3,'QA Stock',$1::uuid::text,12900,8,'draft')",[itemProduct,f.shop,draft.categoryId]);
      await owner.query("INSERT INTO public.order_items(order_id,product_id,product_name,unit_price,quantity,subtotal) VALUES($1,$2,'QA Product',12900,1,12900)",[order,itemProduct]);
      await owner.query("INSERT INTO public.platform_delivery_offers(id,shop_id,carrier_code,service_code,carrier_name,service_name,postal_prefix,fee_satang,min_days,max_days,valid_until,active,is_test) VALUES($1,$2,'test','standard',$3,'Test only','10',5000,2,4,now()+interval '1 hour',true,true)",[offer,f.shop,carrier]);
      await owner.query("INSERT INTO public.buyer_shipping_quotes(id,user_id,fingerprint,breakdown,expires_at,is_test) VALUES($1,$2,$3,'{}',now()+interval '1 hour',true)",[quote,buyer,"d".repeat(64)]);
      await owner.query("INSERT INTO public.order_buyer_delivery(order_id,quote_id,shop_id,offer_id,carrier_code,service_code,carrier_name,service_name,fee_satang,min_days,max_days,selected_by_user_id) VALUES($1,$2,$3,$4,'test','standard',$5,'Test only',5000,2,4,$6)",[order,quote,f.shop,offer,carrier,buyer]);
      await owner.query("INSERT INTO public.sandbox_checkout_batches(id,quote_id,user_id,amount_satang,status,stripe_session_id,stripe_payment_intent_id,expires_at) VALUES($1,$2,$3,17900,$4,$5,$6,now()+interval '1 hour')",[batch,quote,buyer,paid?"paid":"reserved",paid?"cs_test_local_fixture_A":null,paid?"pi_local_fixture_A":null]);
      await owner.query("INSERT INTO public.sandbox_checkout_batch_orders(batch_id,order_id) VALUES($1,$2)",[batch,order]);
      fixtureOrders.push(order);
    }
    await owner.query("INSERT INTO public.orders(order_number,user_id,shop_id,total_amount,shipping_address,payment_method) VALUES('NOT-SANDBOX',$1,$2,12900,'{}','other')",[buyer,fA.shop]);
    for(const [c,idx] of [[cookieA,0],[cookieB,1]] as const){
      const response=await request("orders","GET",undefined,c);assert.equal(response.status,200);
      const orders=(await response.json() as any).data;assert.equal(orders.length,1);
      assert.equal(orders[0].id,fixtureOrders[idx]);assert.equal(orders[0].shopId,fixtures[idx]!.shop);
      assert.equal(orders[0].totalSatang,"17900");assert.equal(orders[0].shippingSatang,"5000");
      assert.equal(orders[0].itemCount,1);assert.equal(orders[0].testOnly,true);
      assert.equal(orders[0].delivery.carrier,idx===0?"Buyer chose A":"Buyer chose B");
      assert.equal(orders[0].paymentStatus,idx===0?"paid":"unpaid");
      assert(!JSON.stringify(orders).includes("PRIVATE"));assert(!JSON.stringify(orders).includes("cs_test_"));
      assert(!JSON.stringify(orders).includes("NOT-SANDBOX"));
      assert.deepEqual(Object.keys(orders[0]).sort(),["createdAt","currency","delivery","id","itemCount","orderNumber","paymentStatus","shippingSatang","shopId","status","testOnly","totalSatang"]);
    }
    assert.equal((await request("orders","GET",undefined,cookieA,origin,"https://velshop.pages.dev")).status,403);
    assert.equal((await request("orders","POST",{},cookieA)).status,405);
    await assert.rejects(limited.query("SELECT shipping_address FROM public.orders"),{code:"42501"});
    await assert.rejects(limited.query("UPDATE public.orders SET status='shipped'"),{code:"42501"});
    await assert.rejects(limited.query("UPDATE public.order_buyer_delivery SET carrier_name='changed'"),{code:"42501"});
    console.log("PASS "+dir+": authenticated synthetic order snapshot, two-seller scope and confidential field exclusion, immutable carrier, no fulfillment writes.");
    // An additional eligible draft can only enter pending review once.
    const reviewDraft=await request("shops/"+fA.shop+"/drafts","POST",{...draft,name:"Review candidate"},cookieA);
    assert.equal(reviewDraft.status,201);
    const reviewId=(await reviewDraft.json() as any).data.id;
    const reviewPath="products/"+reviewId+"/submit-review";
    assert.equal((await request(reviewPath,"POST",{})).status,401);
    assert.equal((await request(reviewPath,"GET",undefined,cookieA)).status,405);
    assert.equal((await request(reviewPath,"POST",{status:"published"},cookieA)).status,400);
    assert.equal((await request(reviewPath,"POST",{},cookieB)).status,403);
    assert.equal((await request(reviewPath,"POST",{},cookieA,origin,"https://velshop.pages.dev")).status,403);
    const raced=await Promise.all([request(reviewPath,"POST",{},cookieA),request(reviewPath,"POST",{},cookieA)]);
    assert.deepEqual(raced.map(r=>r.status).sort(),[200,403]);
    const submitted=(await raced.find(r=>r.status===200)!.json() as any).data;
    assert.deepEqual(submitted,{id:reviewId,shopId:fA.shop,status:"pending_review"});
    assert.equal((await request(reviewPath,"POST",{},cookieA)).status,403);
    assert.equal((await owner.query("SELECT status FROM public.products WHERE id=$1",[reviewId])).rows[0].status,"pending_review");
    const aProducts=(await (await request("products","GET",undefined,cookieA)).json() as any).data;
    assert.equal(aProducts.find((x:any)=>x.id===reviewId).status,"pending_review");
    const bProducts=(await (await request("products","GET",undefined,cookieB)).json() as any).data;
    assert(!bProducts.some((x:any)=>x.id===reviewId));
    // Invalidated taxonomy and non-draft products must stay unchanged.
    const invalid=await request("shops/"+fA.shop+"/drafts","POST",{...draft,name:"Inactive candidate"},cookieA);
    assert.equal(invalid.status,201);
    const invalidId=(await invalid.json() as any).data.id;
    await owner.query("UPDATE public.categories SET is_active=false WHERE id=$1",[draft.categoryId]);
    assert.equal((await request("products/"+invalidId+"/submit-review","POST",{},cookieA)).status,403);
    await owner.query("UPDATE public.categories SET is_active=true WHERE id=$1",[draft.categoryId]);
    await owner.query("UPDATE public.products SET status='published' WHERE id=$1",[invalidId]);
    assert.equal((await request("products/"+invalidId+"/submit-review","POST",{},cookieA)).status,403);
    await assert.rejects(limited.query("UPDATE public.products SET status='pending_review'"),{code:"42501"});
    console.log("PASS "+dir+": seller draft -> pending review only, concurrent submit single success, cross-owner/invalid state denied.");
    await assert.rejects(limited.query("SELECT password_hash FROM public.users"),{code:"42501"});
    await assert.rejects(limited.query("SELECT * FROM velnox_seller_qa.accounts"),{code:"42501"});
    await assert.rejects(limited.query("UPDATE public.products SET status='published'"),{code:"42501"});
    await assert.rejects(limited.query("SELECT velnox_seller_qa.actor($1,$2)",[marker,"0".repeat(64)]),{code:"42501"});
    await owner.query("UPDATE public.shops SET status='suspended' WHERE id=$1",[fA.shop]);
    assert.equal((await request("products","GET",undefined,cookieA)).status,401);
    assert.equal((await request("orders","GET",undefined,cookieA)).status,401);
    assert.equal((await request(reviewPath,"POST",{},cookieA)).status,401);
    assert.equal((await request("products","GET",undefined,cookieB)).status,200);
    await owner.query("UPDATE public.shops SET status='active' WHERE id=$1",[fA.shop]);
    const out=await request("logout","POST",{},cookieA);assert.equal(out.status,200);assert(out.headers.get("Set-Cookie")?.endsWith("Max-Age=0"));
    assert.equal((await request("me","GET",undefined,cookieA)).status,401);
    assert.equal((await request("categories","GET",undefined,cookieA)).status,401);
    assert.equal((await request(reviewPath,"POST",{},cookieA)).status,401);
    assert.equal((await request("orders","GET",undefined,cookieA)).status,401);
    await owner.query("UPDATE velnox_seller_qa.accounts SET credential_version=credential_version+1 WHERE user_id=$1",[fB.uid]);
    assert.equal((await request("me","GET",undefined,cookieB)).status,401);
    for(let i=0;i<5;i++)assert.equal((await request("login","POST",{email:emailA,password:passA,turnstileToken:"bad"})).status,403);
    assert.equal((await request("login","POST",{email:emailA,password:passA,turnstileToken:"approved-fixture-only"})).status,429);
    await owner.query(readFileSync("database/qa-only/0003_seller_machine_credentials.sql","utf8"));
    await owner.query("GRANT EXECUTE ON FUNCTION velnox_seller_qa.ready_machine(text),velnox_seller_qa.login_candidate_machine(text,text) TO "+role);
    activeEnv={...env,SELLER_QA_MACHINE_CREDENTIALS:"1",SELLER_QA_PASSWORD_KEY:"c".repeat(64)};
    assert.equal((await (await request("status")).json() as any).data.sellerLogin,false);
    const pepper=activeEnv.SELLER_QA_PASSWORD_KEY!;
    const a=await generateSellerMachineCredential(fA.uid,pepper),b=await generateSellerMachineCredential(fB.uid,pepper);
    assert(/^vqa1_[a-f0-9]{64}$/.test(a.password));assert.notEqual(a.password,b.password);
    assert(await verifySellerMachineCredential(fA.uid,a.password,a.hash,pepper));
    assert(!await verifySellerMachineCredential(fB.uid,a.password,a.hash,pepper));
    assert(!await verifySellerMachineCredential(fA.uid,a.password,a.hash,"d".repeat(64)));
    assert(!await verifySellerMachineCredential(fA.uid,passA,a.hash,pepper));
    assert(!await verifySellerMachineCredential(fA.uid,a.password,"invalid",pepper));
    for(const [f,credentials] of [[fA,a],[fB,b]] as const){
      await owner.query("UPDATE velnox_seller_qa.accounts SET machine_credential_hash=$2,credential_version=credential_version+1 WHERE user_id=$1",[f.uid,credentials.hash]);
    }
    await owner.query("DELETE FROM velnox_seller_qa.rate_windows");
    assert.equal((await (await request("status")).json() as any).data.sellerLogin,true);
    activeEnv={...activeEnv,SELLER_QA_PASSWORD_KEY:marker};
    assert.equal((await (await request("status")).json() as any).data.sellerLogin,false);
    activeEnv={...env,SELLER_QA_MACHINE_CREDENTIALS:"1",SELLER_QA_PASSWORD_KEY:pepper};
    for(const password of [b.password,passA,"vqa1_"+"0".repeat(64)]){
      assert.equal((await request("login","POST",{email:emailA,password,turnstileToken:"approved-fixture-only"})).status,401);
    }
    assert.equal((await request("login","POST",{email:emailA,password:a.password,turnstileToken:"bad"})).status,403);
    const mcA=await login(emailA,a.password),mcB=await login(emailB,b.password);
    assert.notEqual(mcA,mcB);
    assert.equal((await (await request("shop","GET",undefined,mcA)).json() as any).data.shops[0].id,fA.shop);
    assert.equal((await (await request("shop","GET",undefined,mcB)).json() as any).data.shops[0].id,fB.shop);
    assert.equal((await request("shops/"+fB.shop+"/drafts","POST",draft,mcA)).status,403);
    assert.equal((await request("products","GET",undefined,mcA)).status,200);
    assert.equal((await request("products","GET",undefined,mcB)).status,200);
    assert.equal((await request("orders","GET",undefined,mcA)).status,200);
    assert.equal((await request("orders","GET",undefined,mcB)).status,200);
    await owner.query("UPDATE velnox_seller_qa.accounts SET credential_version=credential_version+1 WHERE user_id=$1",[fA.uid]);
    assert.equal((await request("me","GET",undefined,mcA)).status,401);
    assert.equal((await request("logout","POST",{},mcB)).status,200);
    assert.equal((await request("me","GET",undefined,mcB)).status,401);
    console.log("PASS "+dir+": machine credential rotation, malformed/wrong credential and challenge denial, scoped two-account sessions, revocation.");
    await owner.query("DELETE FROM public.velnox_qa_environment");
    assert.equal((await (await request("status")).json() as any).data.sellerLogin,false);
    await limited.end();limited=null;
    console.log("PASS "+dir+": real PostgreSQL RPC role; two seller sessions, scoped shops/products/draft, cross-owner denial, cookie/logout, role/credential drift, rate limit, fail-closed marker.");
  }
}finally{if(limited)await limited.end();await owner.end();}
