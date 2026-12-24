import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { randomUUID, randomBytes, createHash, createHmac } from "node:crypto";
import {Hono} from "hono";
import {createPrimaryOrderSupportRoutes} from "../src/routes/primary-order-support.ts";
import {primaryOrderSupportGateway} from "../../../packages/shared/cloudflare/primary-order-support-gateway.mjs";
import {createPrimaryTestPurchaseRoutes,testPurchaseRoleScoped} from "../src/routes/primary-test-purchase.ts";
import {primaryTestPurchaseGateway} from "../../../packages/shared/cloudflare/primary-test-purchase-gateway.mjs";
import type {IDatabaseClient} from "../src/core/database/db-client.ts";
assert.equal(process.env.VELNOX_QA_DISPOSABLE_CLUSTER,"1");
const port=Number(process.env.VELNOX_QA_LOCAL_PG_PORT);assert(Number.isSafeInteger(port)&&port>1024&&port<65536);
const {Pool}=createRequire(import.meta.url)(process.env.VELNOX_QA_PG_MODULE!);
const dbConfig={host:"127.0.0.1",port,database:"postgres",ssl:false};
const owner=new Pool({...dbConfig,user:"velnox_qa"}),runtime=new Pool({...dbConfig,user:"velnox_primary_checkout_runtime"});
const one=async(sql:string,params:unknown[]=[])=> (await owner.query(sql,params)).rows[0];
const call=async(sql:string,params:unknown[]=[])=> (await runtime.query(sql,params)).rows[0].data;
try{
 const migrations=process.env.VELNOX_QA_MIGRATION_LINEAGE??"database/clean-migrations";assert(["database/clean-migrations","workers/api/migrations"].includes(migrations));
 for(const name of readdirSync(migrations).filter(x=>x.endsWith(".sql")&&x.slice(0,4)<="0043").sort())await owner.query(readFileSync(migrations+"/"+name,"utf8"));
 await owner.query("CREATE ROLE velnox_primary_checkout_runtime LOGIN; GRANT USAGE ON SCHEMA velnox_marketplace_auth TO velnox_primary_checkout_runtime");
 await assert.rejects(runtime.query("SELECT velnox_marketplace_auth.primary_checkout_buyer_ready('x','web')"),/permission denied/);
 await owner.query(`GRANT EXECUTE ON FUNCTION velnox_marketplace_auth.primary_checkout_buyer_ready(text,text),
 velnox_marketplace_auth.primary_checkout_issue(text,text,uuid,uuid[],uuid,uuid,int,jsonb),
 velnox_marketplace_auth.primary_checkout_redeem(text,text,uuid) TO velnox_primary_checkout_runtime`);
 await assert.rejects(runtime.query("SELECT * FROM public.products"),/permission denied/);
 await assert.rejects(runtime.query("SELECT velnox_marketplace_auth.primary_checkout_snapshot(NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL)"),/permission denied/);
 const passwordHash="$velnox-bcrypt12-hmac-v1$$2a$12$"+".".repeat(53);
 async function buyer(email:string){
   const id=(await one("SELECT velnox_marketplace_auth.register_buyer($1,'Fixture Buyer',$2) id",[email,passwordHash])).id;
   const raw=randomBytes(32).toString("hex"),token=createHash("sha256").update(raw).digest("hex");
   assert((await one("SELECT velnox_marketplace_auth.issue_session($1,$2,$3,'web') ok",[id,passwordHash,token])).ok);
   const address=(await one("INSERT INTO public.addresses(user_id,recipient_name,phone,line1,city,postal_code) VALUES($1,'Fixture','000000000','Fixture Lane','Bangkok','10100') RETURNING id",[id])).id;
   const cart=(await one("INSERT INTO public.carts(user_id) VALUES($1) RETURNING id",[id])).id;
   return {id,token,raw,address,cart};
 }
 const a=await buyer("one@velnox-fixture-domain.org"),b=await buyer("two@velnox-fixture-domain.org"),qa=await buyer("qa@example.invalid");
 assert.deepEqual(await call("SELECT velnox_marketplace_auth.primary_checkout_buyer_ready($1,'web') data",[a.token]),{buyerReady:true,realRatesAvailable:false});
 assert.deepEqual(await call("SELECT velnox_marketplace_auth.primary_checkout_buyer_ready($1,'web') data",[qa.token]),{buyerReady:false});
 async function supplier(n:number,stock=8){
  const u=randomUUID(),s=randomUUID(),shop=randomUUID(),p=randomUUID(),v=randomUUID(),f=randomUUID();
  await owner.query("INSERT INTO public.users(id,email) VALUES($1,$2)",[u,`supplier${n}@velnox-fixture-domain.org`]);
  await owner.query("INSERT INTO public.sellers(id,user_id,business_name,business_type,verification_status) VALUES($1,$2,'Fixture supplier','individual','verified')",[s,u]);
  await owner.query("INSERT INTO public.shops(id,seller_id,name,slug) VALUES($1,$2,'Fixture shop',$1::uuid::text)",[shop,s]);
  await owner.query("INSERT INTO public.products(id,shop_id,category_id,name,slug,price,status,total_quantity) VALUES($1,$2,'00000000-0000-0000-0000-000000000001','Fixture product',$1::uuid::text,10035,'published',$3)",[p,shop,stock]);
  await owner.query("INSERT INTO public.product_variants(id,product_id,name,price,stock) VALUES($1,$2,'Fixture variant',12545,$3)",[v,p,stock]);
  await owner.query("INSERT INTO public.platform_delivery_offers(id,shop_id,carrier_code,service_code,carrier_name,service_name,postal_prefix,fee_satang,min_days,max_days,valid_until,active,is_test) VALUES($1,$2,'fixture','std','Fixture carrier','Test standard','10',3000,1,3,now()+interval '1 hour',true,false)",[f,shop]);
  return {u,s,shop,p,v,f};
 }
 const first=await supplier(1),second=await supplier(2),scarce=await supplier(3,1);
 assert.deepEqual(await call("SELECT velnox_marketplace_auth.primary_checkout_buyer_ready($1,'web') data",[a.token]),{buyerReady:true,realRatesAvailable:true});
 const cartItem=async(account:typeof a,p:string,v:string|null,qty:number)=>(await one("INSERT INTO public.cart_items(cart_id,product_id,variant_id,quantity) VALUES($1,$2,$3,$4) RETURNING id",[account.cart,p,v,qty])).id;
 const i=await cartItem(a,first.p,first.v,2),j=await cartItem(a,second.p,null,1),extra=await cartItem(a,first.p,null,1);
 const choices=[{shopId:first.shop,offerId:first.f},{shopId:second.shop,offerId:second.f}];
 const issue=(acct:typeof a,cart:string[]|null,p:string|null,v:string|null,qty:number|null,selections:unknown=choices,address=acct.address,surface="web")=>call("SELECT velnox_marketplace_auth.primary_checkout_issue($1,$2,$3,$4,$5,$6,$7,$8) data",[acct.token,surface,address,cart,p,v,qty,JSON.stringify(selections)]);
 const redeem=(acct:typeof a,q:string,surface="web")=>call("SELECT velnox_marketplace_auth.primary_checkout_redeem($1,$2,$3) data",[acct.token,surface,q]);
 assert.equal((await issue(a,[i,j],null,null,null,[])).error,"SELECTION_REQUIRED");
 assert.equal((await issue(a,[i,j],null,null,null,choices,b.address)).error,"ADDRESS_NOT_FOUND");
 assert.equal((await issue(b,[i,j],null,null,null)).error,"CART_CHANGED");
 assert.equal((await issue(qa,null,first.p,null,1,[choices[0]])).error,"UNAUTHORIZED");
 const q=await issue(a,[i,j],null,null,null);
 assert(q.quoteId);assert.equal(q.total,"411.00");assert.equal(q.checkoutReady,true);assert.equal(q.previewOnly,false);assert.equal(q.testOnly,false);
 assert(q.expiresInSeconds<=300&&q.expiresInSeconds>0);
 // Apply the additive review migration after the quote is issued. The legacy strict preview fingerprint must remain identical across migration.
 await owner.query(readFileSync(migrations+"/0050_primary_delivery_review.sql","utf8"));
 await assert.rejects(runtime.query("SELECT velnox_marketplace_auth.primary_delivery_review(null,null,null,null,null,null,null,null)"),/permission denied/);
 await owner.query(readFileSync(migrations+"/0052_primary_test_delivery_preview.sql","utf8"));
 const simulated=(await one("SELECT velnox_marketplace_auth.primary_test_delivery_preview($1,'web',$2,$3,null,null,null,'[]'::jsonb) data",[a.token,a.address,[i,j]])).data;
 assert.equal(simulated.testOnly,true);
 const simulatedChoices=simulated.shops.map((s:any)=>({shopId:s.shopId,offerId:s.options[0].offerId}));
 assert.equal((await issue(a,[i,j],null,null,null,simulatedChoices)).error,"OFFER_UNAVAILABLE");
 await assert.rejects(runtime.query("SELECT velnox_marketplace_auth.primary_test_delivery_preview(null,null,null,null,null,null,null,null)"),/permission denied/);
 // Simulated shipping is never a production quote, stock hold or fulfillment order.
 await owner.query(readFileSync(migrations+"/0053_primary_test_purchase_ledger.sql","utf8"));
 await owner.query(readFileSync(migrations+"/0054_primary_test_purchase_ready.sql","utf8"));
 await owner.query("CREATE ROLE velnox_primary_test_purchase_buyer LOGIN; CREATE ROLE velnox_primary_test_purchase_reconciler LOGIN; GRANT USAGE ON SCHEMA velnox_marketplace_auth TO velnox_primary_test_purchase_buyer,velnox_primary_test_purchase_reconciler");
 const testBuyer=new Pool({...dbConfig,user:"velnox_primary_test_purchase_buyer"}),testReconciler=new Pool({...dbConfig,user:"velnox_primary_test_purchase_reconciler"});
 try{
  const args=[a.token,"web",a.id,a.address,[i,j],null,null,null,JSON.stringify(simulatedChoices),randomUUID(),42100];
  const tsql="SELECT velnox_marketplace_auth.test_purchase_issue($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) data";
  const statusSql="SELECT velnox_marketplace_auth.test_purchase_status($1,$2,$3,$4) data";
  const attachSql="SELECT velnox_marketplace_auth.test_purchase_attach($1,$2,$3,$4,$5) data";
  const eventSql="SELECT velnox_marketplace_auth.test_purchase_reconcile($1,$2,$3,$4,$5,$6,$7,$8) data";
  const tb=async(sql:string,params:unknown[])=> (await testBuyer.query(sql,params)).rows[0].data;
  const tr=async(params:unknown[])=> (await testReconciler.query(eventSql,params)).rows[0].data;
  await assert.rejects(testBuyer.query(tsql,args),/permission denied/);
  await owner.query("GRANT EXECUTE ON FUNCTION velnox_marketplace_auth.test_purchase_ready(text,text,uuid),velnox_marketplace_auth.test_purchase_issue(text,text,uuid,uuid,uuid[],uuid,uuid,int,jsonb,uuid,bigint),velnox_marketplace_auth.test_purchase_status(text,text,uuid,uuid),velnox_marketplace_auth.test_purchase_attach(text,text,uuid,uuid,text) TO velnox_primary_test_purchase_buyer; GRANT EXECUTE ON FUNCTION velnox_marketplace_auth.test_purchase_reconcile(text,text,uuid,text,bigint,text,text,text) TO velnox_primary_test_purchase_reconciler");
  await assert.rejects(testBuyer.query("SELECT * FROM velnox_marketplace_auth.test_purchase_batches"),/permission denied/);
  await assert.rejects(testReconciler.query(tsql,args),/permission denied/);
  assert.equal((await tb(tsql,[...args.slice(0,10),42000])).error,"QUOTE_CHANGED");
  assert.equal((await tb(tsql,[b.token,...args.slice(1)])).error,"UNAUTHORIZED");
  assert.equal((await tb(tsql,[qa.token,...args.slice(1)])).error,"UNAUTHORIZED");
  const [t1,t2]=await Promise.all([tb(tsql,args),tb(tsql,args)]);
  assert.equal(t1.id,t2.id);
  const repeatArgs=[...args.slice(0,9),t1.id,42100];
  assert.equal((await tb(tsql,repeatArgs)).error,"REQUEST_CONFLICT");assert.equal(t1.amountSatang,42100);assert.equal(t1.fulfillable,false);assert.equal(t1.status,"reserved");
  assert.equal((await tb(tsql,[...args.slice(0,10),42000])).error,"REQUEST_CONFLICT");
  assert.equal((await tb(statusSql,[b.token,"web",b.id,t1.id])).error,"BATCH_NOT_FOUND");
  assert.equal((await tb(attachSql,[a.token,"web",a.id,t1.id,"cs_live_bad"])).error,"SESSION_INVALID");
  const session="cs_test_fixture1";
  assert.equal((await tb(attachSql,[a.token,"web",a.id,t1.id,session])).status,"open");
  assert.equal((await tb(attachSql,[a.token,"web",a.id,t1.id,"cs_test_other"])).error,"SESSION_CONFLICT");
  const event=["evt_fixture1","checkout.session.completed",t1.id,session,42100,"THB","paid","pi_fixture1"];
  await assert.rejects(testBuyer.query(eventSql,event),/permission denied/);
  assert.equal((await tr([...event.slice(0,4),42000,...event.slice(5)])).error,"EVENT_MISMATCH");
  assert.equal((await tr(event)).result,"recorded");
  assert.equal((await tr(event)).result,"duplicate");
  assert.equal((await tr([...event.slice(0,7),"pi_conflict"])).error,"EVENT_MISMATCH");
  assert.equal((await tb(statusSql,[a.token,"web",a.id,t1.id])).status,"paid");
  assert.equal((await tb(tsql,[...repeatArgs.slice(0,10),42000])).error,"REQUEST_CONFLICT");
  const [successor,retrySuccessor]=await Promise.all([tb(tsql,repeatArgs),tb(tsql,repeatArgs)]);
  assert.notEqual(successor.id,t1.id);assert.equal(successor.id,retrySuccessor.id);assert.equal(successor.status,"reserved");
  assert.equal((await tb(tsql,args)).id,t1.id);
  assert.equal((await tb(tsql,[...repeatArgs.slice(0,9),successor.id,42100])).error,"REQUEST_CONFLICT");
  // Exercise browser gateway -> exact private route -> restricted real PG with a fixture-only Stripe transport.
  const db=(p:any):IDatabaseClient=>({async query<T>(sql:string,args?:unknown[]){const r=await p.query(sql,args);return {rows:r.rows as T[],rowCount:r.rowCount??0};},async transaction(){throw Error("No transaction method needed");}});
  const env:any={ENVIRONMENT:"test",AUTH_PRIMARY_MARKETPLACE_ENABLED:"1",PRIMARY_TEST_DELIVERY_PREVIEW_ENABLED:"1",PRIMARY_TEST_PURCHASE_ENABLED:"1",PRIMARY_TEST_PURCHASE_RECONCILE_ENABLED:"1",STRIPE_MODE:"test",PRIMARY_TEST_PURCHASE_DATABASE_URL:"loopback-buyer",PRIMARY_TEST_PURCHASE_RECONCILER_DATABASE_URL:"loopback-reconciler",PRIMARY_TEST_PURCHASE_STRIPE_ACCOUNT:"acct_1UKCn2Kp4iwMdWLy",PRIMARY_TEST_PURCHASE_STRIPE_KEY:"rk_test_Fixture",PRIMARY_TEST_PURCHASE_STRIPE_METHOD_CONFIG:"pmc_Fixture",PRIMARY_TEST_PURCHASE_STRIPE_WEBHOOK_SECRET:"whsec_"+"Fixture".repeat(5)};
  let providerReady=false,posts=0,created:any;
  const app=new Hono();
  app.route("/api/primary-test-purchase",createPrimaryTestPurchaseRoutes({buyerDb:()=>db(testBuyer),reconcileDb:()=>db(testReconciler),send:async(url,init)=>{
   if(url.endsWith("/account"))return Response.json({object:"account",id:env.PRIMARY_TEST_PURCHASE_STRIPE_ACCOUNT,charges_enabled:providerReady});
   if(url.endsWith("/pmc_Fixture"))return Response.json({object:"payment_method_configuration",id:"pmc_Fixture",livemode:false,active:true,card:{available:true,display_preference:{value:"on"}}});
   if(init.method==="POST"){
    posts++;const params=init.body as URLSearchParams;const id=params.get("client_reference_id");
    assert.equal(params.get("metadata[checkout_contract]"),"primary_test_purchase_v1");
    created={id:"cs_test_new_fixture",object:"checkout.session",livemode:false,status:"open",payment_status:"unpaid",mode:"payment",currency:"thb",amount_total:Number(params.get("line_items[0][price_data][unit_amount]")),client_reference_id:id,expires_at:Number(params.get("expires_at")),metadata:{checkout_batch_id:id,checkout_contract:"primary_test_purchase_v1",stripe_account_id:env.PRIMARY_TEST_PURCHASE_STRIPE_ACCOUNT},url:"https://checkout.stripe.com/c/pay/cs_test_new_fixture"};
   }
   return Response.json(created);
  }}));
  const origin="https://velshop.pages.dev",gatewayEnv={...env,VELNOX_API:{fetch:(r:Request)=>app.fetch(r,env)}};
  const req=(op:string,body?:unknown,raw=a.raw,mobile=false,expectedOwner:string|null=a.id)=>primaryTestPurchaseGateway({request:new Request(origin+"/api/"+(mobile?"mobile-auth":"auth")+"/provisional/commerce/test-purchase/"+op,{method:body===undefined?"GET":"POST",headers:{...(expectedOwner?{"X-Velnox-Test-Purchase-Owner":expectedOwner}:{}),...(mobile?{Authorization:"Bearer "+raw}:{Cookie:"velnox_provisional="+raw,Origin:origin}),...(body!==undefined?{"Content-Type":"application/json"}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})}),env:gatewayEnv});
  const body={addressId:a.address,cartItemIds:[i,j],selections:simulatedChoices,confirmSimulation:true,requestId:randomUUID(),confirmedAmountSatang:42100};
  const priorCount=Number((await one("SELECT count(*) FROM velnox_marketplace_auth.test_purchase_batches")).count);
  assert.equal((await req("issue",body)).status,503);assert.equal(posts,0);
  assert.equal(Number((await one("SELECT count(*) FROM velnox_marketplace_auth.test_purchase_batches")).count),priorCount);
  providerReady=true;
  assert.equal((await req("status")).status,200);
  assert.equal((await req("status",undefined,a.raw,false,null)).status,400);
  assert.equal((await req("status",undefined,b.raw)).status,401);
  assert.equal((await req("issue",body,b.raw)).status,401);
  assert.equal(Number((await one("SELECT count(*) FROM velnox_marketplace_auth.test_purchase_batches")).count),priorCount);
  assert.equal((await req("status",undefined,a.raw,true)).status,401);
  const mobileRaw=randomBytes(32).toString("hex"),mobileDigest=createHash("sha256").update(mobileRaw).digest("hex");
  assert((await one("SELECT velnox_marketplace_auth.issue_session($1,$2,$3,'mobile') ok",[a.id,passwordHash,mobileDigest])).ok);
  assert.equal((await req("status",undefined,mobileRaw,true)).status,200);
  assert.equal((await req("status",undefined,mobileRaw,true,b.id)).status,401);
  assert.equal((await req("issue",body,mobileRaw,true,b.id)).status,401);
  assert.equal(posts,0);
  assert.equal((await req("issue",{...body,confirmSimulation:false})).status,400);
  assert.equal((await req("issue",{...body,confirmedAmountSatang:42000})).status,409);
  let issueResponse=await req("issue",body);
  assert.equal(issueResponse.status,200);const issued=((await issueResponse.json()) as any).data;
  assert.equal(issued.fulfillable,false);assert.equal(issued.sessionId,undefined);assert.equal(posts,0);
  assert.equal((await req("receipt",{batchId:issued.id},b.raw,false,b.id)).status,404);
  assert.equal((await req("start",{batchId:issued.id,confirmSimulation:false})).status,400);
  assert.equal((await req("start",{batchId:issued.id,confirmSimulation:true},b.raw)).status,401);assert.equal(posts,0);
  const startedResponse=await req("start",{batchId:issued.id,confirmSimulation:true});
  assert.equal(startedResponse.status,200);const started=((await startedResponse.json()) as any).data;
  assert.equal(started.status,"open");assert.equal(started.sessionId,undefined);assert.equal(posts,1);
  assert.equal((await req("start",{batchId:issued.id,confirmSimulation:true})).status,200);assert.equal(posts,1);
  const eventBody=JSON.stringify({object:"event",id:"evt_fixture_api",livemode:false,type:"checkout.session.completed",account:env.PRIMARY_TEST_PURCHASE_STRIPE_ACCOUNT,data:{object:{...created,status:"complete",payment_status:"paid",payment_intent:"pi_fixture_api"}}});
  const stamp=Math.floor(Date.now()/1000),signature="t="+stamp+",v1="+createHmac("sha256",env.PRIMARY_TEST_PURCHASE_STRIPE_WEBHOOK_SECRET).update(stamp+"."+eventBody).digest("hex");
  const webhook=(sig:string)=>primaryTestPurchaseGateway({request:new Request(origin+"/api/stripe-sandbox/test-purchase",{method:"POST",headers:{"Content-Type":"application/json","Stripe-Signature":sig},body:eventBody}),env:gatewayEnv});
  assert.equal((await webhook("t="+stamp+",v1="+"0".repeat(64))).status,400);
  assert.equal((await webhook(signature)).status,200);
  assert.equal((await webhook(signature)).status,200);
  const receipt=await req("receipt",{batchId:issued.id});assert.equal(((await receipt.json()) as any).data.status,"paid");
  env.PRIMARY_TEST_PURCHASE_ENABLED="0";gatewayEnv.PRIMARY_TEST_PURCHASE_ENABLED="0";
  assert.equal((await req("status")).status,503);assert.equal((await req("receipt",{batchId:issued.id})).status,200);
  assert.equal((await webhook(signature)).status,200);
  // Elevated relation access must fail closed even if role name and credentials are otherwise correct.
  await owner.query("GRANT SELECT ON public.products TO velnox_primary_test_purchase_buyer");
  assert.equal((await req("receipt",{batchId:issued.id})).status,503);
  await owner.query("REVOKE SELECT ON public.products FROM velnox_primary_test_purchase_buyer");
  const snap=(await one("SELECT snapshot FROM velnox_marketplace_auth.test_purchase_batches WHERE id=$1",[t1.id])).snapshot;
  assert.equal(snap.lines.length,2);assert.equal(snap.shops.length,2);assert.equal(snap.testOnly,true);assert(!JSON.stringify(snap).includes("Fixture Lane"));
  assert.equal(Number((await one("SELECT count(*) FROM public.orders")).count),0);
  assert.equal(Number((await one("SELECT count(*) FROM public.payments")).count),0);
  assert.equal(Number((await one("SELECT count(*) FROM public.inventory_reservations")).count),0);
  assert.equal((await one("SELECT reserved_quantity FROM public.products WHERE id=$1",[first.p])).reserved_quantity,0);
  assert.equal(Number((await one("SELECT count(*) FROM public.cart_items WHERE cart_id=$1",[a.cart])).count),3);
 }finally{await testBuyer.end();await testReconciler.end();}
 assert.equal((await redeem(b,q.quoteId)).error,"QUOTE_INVALID");
 assert.equal((await redeem(a,q.quoteId,"mobile")).error,"UNAUTHORIZED");
 const rr=await Promise.all([redeem(a,q.quoteId),redeem(a,q.quoteId)]);
 assert.equal(rr[0].id,rr[1].id);assert.equal(rr[0].amountSatang,41100);assert.equal(rr[0].status,"reserved");
 assert.equal(Number((await one("SELECT count(*) FROM public.orders WHERE user_id=$1 AND payment_environment='stripe_sandbox' AND status='pending_payment'",[a.id])).count),2);
 assert.equal(Number((await one("SELECT count(*) FROM public.payments WHERE user_id=$1 AND status='pending'",[a.id])).count),2);
 // The in-app inbox derives only from actual primary Sandbox order records,
 // not simulation ledger batches or raw payment/shipping addresses.
 for(const f of ["0045_primary_order_reads.sql","0048_primary_buyer_seller_chat.sql","0063_primary_buyer_notifications.sql"])await owner.query(readFileSync(migrations+"/"+f,"utf8"));
 const events=(await one("SELECT velnox_marketplace_auth.buyer_notifications_list($1,'web',$2) data",[a.token,a.id])).data;
 assert.equal(events.items.length,2);
 assert(events.items.every((e:any)=>e.type==="order"&&e.link.startsWith("order:")&&e.message.includes("Stripe Sandbox")));
 assert(!JSON.stringify(events).includes("Fixture Lane"));
 assert.equal((await one("SELECT velnox_marketplace_auth.buyer_notifications_list($1,'web',$2) data",[b.token,b.id])).data.items.length,0);
 assert.equal((await one("SELECT velnox_marketplace_auth.buyer_notifications_list($1,'web',$2) data",[b.token,a.id])).data.error,"FORBIDDEN");
 await owner.query(readFileSync(migrations+"/0059_primary_order_expected_owner.sql","utf8"));
 await owner.query(readFileSync(migrations+"/0064_primary_seller_notifications.sql","utf8"));
 const sellerActivity=(await owner.query("SELECT * FROM velnox_marketplace_auth.seller_notification_events($1,$2)",[first.u,first.shop])).rows;
 assert.equal(sellerActivity.length,1);assert.equal(sellerActivity[0].kind,"order");
 assert.equal((await owner.query("SELECT * FROM velnox_marketplace_auth.seller_notification_events($1,$2)",[first.u,second.shop])).rowCount,0);
 console.log("PASS primary Sandbox order activity derived with buyer isolation and no shipping/payment details");
 // Real primary orders only: submission and acknowledgement have no payment,
 // reservation, fulfillment or order status side effects.
 await owner.query(readFileSync(migrations+"/0068_primary_order_support_requests.sql","utf8"));
 await owner.query("CREATE ROLE velnox_order_support_fixture LOGIN; GRANT USAGE ON SCHEMA velnox_marketplace_auth TO velnox_order_support_fixture; GRANT EXECUTE ON FUNCTION velnox_marketplace_auth.primary_order_support(text,text,uuid,uuid,text,text,text,uuid) TO velnox_order_support_fixture");
 const supportDb=new Pool({...dbConfig,user:"velnox_order_support_fixture"});
 try{
  const order=(await one("SELECT id FROM public.orders WHERE user_id=$1 AND shop_id=$2",[a.id,first.shop])).id;
  const secondOrder=(await one("SELECT id FROM public.orders WHERE user_id=$1 AND shop_id=$2",[a.id,second.shop])).id;
  const sellerRaw=randomBytes(32).toString("hex"),sellerDigest=createHash("sha256").update(sellerRaw).digest("hex");
  const seller2Raw=randomBytes(32).toString("hex"),seller2Digest=createHash("sha256").update(seller2Raw).digest("hex");
  await owner.query("INSERT INTO velnox_marketplace_auth.credentials(user_id,password_hash) VALUES($1,$3),($2,$3)",[first.u,second.u,passwordHash]);
  await owner.query("INSERT INTO velnox_marketplace_auth.sessions(token_hash,user_id,surface) VALUES($1,$2,'seller-web'),($3,$4,'seller-web')",[sellerDigest,first.u,seller2Digest,second.u]);
  const mRaw=randomBytes(32).toString("hex"),mDigest=createHash("sha256").update(mRaw).digest("hex");
  assert((await one("SELECT velnox_marketplace_auth.issue_session($1,$2,$3,'mobile') ok",[a.id,passwordHash,mDigest])).ok);
  const db:IDatabaseClient={async query<T>(sql:string,params?:unknown[]){const r=await supportDb.query(sql,params);return {rows:r.rows as T[],rowCount:r.rowCount??0};},async transaction(){throw Error("Unexpected transaction");}};
  const api=new Hono();api.route("/api/primary-order-support",createPrimaryOrderSupportRoutes({database:()=>db}));
  const env={AUTH_PRIMARY_MARKETPLACE_ENABLED:"1",PRIMARY_ORDER_READ_ENABLED:"1",AUTH_PROVISIONAL_DATABASE_URL:"fixture"};
  const gatewayEnv={PRIMARY_ORDER_READ_ENABLED:"1",VELNOX_API:{fetch:(r:Request)=>api.fetch(r,env)}};
  const callSupport=(surface:string,raw:string,expected:string,oid=order,body?:unknown)=>{
   const seller=surface==="seller-web",mobile=surface==="mobile",site=seller?"https://velseller.pages.dev":"https://velshop.pages.dev";
   const path=seller?"/api/auth/provisional-seller/order-support/":"/api/"+(mobile?"mobile-auth":"auth")+"/provisional/commerce/order-support/";
   return primaryOrderSupportGateway({request:new Request(site+path+oid,{method:body?"POST":"GET",headers:{
    ...(mobile?{Authorization:"Bearer "+raw}:{Origin:site,Cookie:(seller?"velnox_provisional_seller":"velnox_provisional")+"="+raw}),
    "X-Velnox-Support-Owner":expected,...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined}),env:gatewayEnv});
  };
  const supportData=async(r:Response)=>(await r.json() as {data:{canCancel:boolean;requestOnly:boolean;items:{id:string;status:string}[]}}).data;
  const before=(await one("SELECT status,payment_status,total_amount FROM public.orders WHERE id=$1",[order]));
  const read=await callSupport("web",a.raw,a.id);assert.equal(read.status,200);assert.equal((await supportData(read)).canCancel,true);
  assert.equal((await callSupport("web",b.raw,b.id)).status,404);
  assert.equal((await callSupport("web",b.raw,a.id)).status,403);
  assert.equal((await callSupport("seller-web",seller2Raw,second.shop)).status,404);
  assert.equal((await callSupport("seller-web",sellerRaw,second.shop)).status,403);
  assert.equal((await callSupport("web",a.raw,a.id,order,{action:"request",kind:"return",reason:"wrong_item"})).status,409);
  const payload={action:"request",kind:"cancel",reason:"ordered_by_mistake"};
  assert.equal((await callSupport("seller-web",sellerRaw,first.shop,order,payload)).status,403);
  const [c1,c2]=await Promise.all([callSupport("web",a.raw,a.id,order,payload),callSupport("mobile",mRaw,a.id,order,payload)]);
  assert.equal(c1.status,200);assert.equal(c2.status,200);
  const case1=(await supportData(c1)),case2=(await supportData(c2));
  assert.equal(case1.items[0].id,case2.items[0].id);assert.equal(case1.requestOnly,true);assert.equal(case1.canCancel,false);
  const requestId=case1.items[0].id;
  assert.equal((await callSupport("web",a.raw,a.id,order,{...payload,reason:"other"})).status,409);
  assert.equal((await callSupport("seller-web",sellerRaw,first.shop,secondOrder,{action:"acknowledge",requestId})).status,404);
  assert.equal((await callSupport("web",a.raw,a.id,order,{action:"acknowledge",requestId})).status,403);
  const ack=await callSupport("seller-web",sellerRaw,first.shop,order,{action:"acknowledge",requestId});assert.equal(ack.status,200);
  assert.equal((await supportData(ack)).items[0].status,"acknowledged");
  assert.equal((await callSupport("seller-web",sellerRaw,first.shop,order,{action:"acknowledge",requestId})).status,200);
  const withdraw=await callSupport("mobile",mRaw,a.id,order,{action:"withdraw",requestId});assert.equal(withdraw.status,200);assert.equal((await supportData(withdraw)).items[0].status,"withdrawn");
  assert.equal((await callSupport("seller-web",sellerRaw,first.shop,order,{action:"acknowledge",requestId})).status,409);
  assert.equal((await callSupport("web",a.raw,a.id,order,payload)).status,409);
  assert.equal(Number((await one("SELECT count(*) FROM velnox_marketplace_auth.primary_order_support_events WHERE request_id=$1",[requestId])).count),3);
  assert.deepEqual((await one("SELECT status,payment_status,total_amount FROM public.orders WHERE id=$1",[order])),before);
  assert.equal(Number((await one("SELECT count(*) FROM public.payments WHERE user_id=$1 AND status='pending'",[a.id])).count),2);
  await assert.rejects(supportDb.query("SELECT * FROM public.orders"),/permission denied/);
  await assert.rejects(supportDb.query("SELECT * FROM velnox_marketplace_auth.primary_order_support_requests"),/permission denied/);
  console.log("PASS real primary order support: buyer/mobile request, exact seller acknowledgment, idempotency, audit and zero financial side effects");
 }finally{await supportDb.end();}


 assert.equal(Number((await one("SELECT count(*) FROM public.order_buyer_delivery WHERE quote_id=$1 AND selected_by_user_id=$2",[q.quoteId,a.id])).count),2);
 assert.equal((await one("SELECT reserved_quantity FROM public.products WHERE id=$1",[first.p])).reserved_quantity,2);
 assert.equal((await one("SELECT reserved_quantity FROM public.products WHERE id=$1",[second.p])).reserved_quantity,1);
 assert.equal((await one("SELECT array_agg(id) ids FROM public.cart_items WHERE cart_id=$1",[a.cart])).ids[0],extra);
 await assert.rejects(owner.query("UPDATE public.order_buyer_delivery SET fee_satang=99900 WHERE quote_id=$1",[q.quoteId]),/immutable/);
 const bq=()=>issue(b,null,first.p,first.v,1,[choices[0]]);
 let changed=await bq();await owner.query("UPDATE public.product_variants SET price=price+100 WHERE id=$1",[first.v]);
 assert.equal((await redeem(b,changed.quoteId)).error,"QUOTE_CHANGED");
 changed=await bq();await owner.query("UPDATE public.addresses SET line1='Changed' WHERE id=$1",[b.address]);
 assert.equal((await redeem(b,changed.quoteId)).error,"QUOTE_CHANGED");
 changed=await bq();await owner.query("UPDATE public.platform_delivery_offers SET fee_satang=4100 WHERE id=$1",[first.f]);
 assert.equal((await redeem(b,changed.quoteId)).error,"QUOTE_CHANGED");
 changed=await bq();await owner.query("UPDATE public.buyer_shipping_quotes SET expires_at=now()-interval '1 second' WHERE id=$1",[changed.quoteId]);
 assert.equal((await redeem(b,changed.quoteId)).error,"QUOTE_INVALID");
 changed=await bq();await owner.query("UPDATE public.sellers SET verification_status='unverified' WHERE id=$1",[first.s]);
 assert.equal((await redeem(b,changed.quoteId)).error,"CART_CHANGED");
 await owner.query("UPDATE public.sellers SET verification_status='verified' WHERE id=$1",[first.s]);
 const raceChoice=[{shopId:scarce.shop,offerId:scarce.f}];
 const [qa1,qb1]=await Promise.all([issue(a,null,scarce.p,scarce.v,1,raceChoice),issue(b,null,scarce.p,scarce.v,1,raceChoice)]);
 assert(qa1.quoteId&&qb1.quoteId);
 const race=await Promise.all([redeem(a,qa1.quoteId),redeem(b,qb1.quoteId)]);
 assert.equal(race.filter(x=>x.id).length,1);assert.equal(race.filter(x=>x.error==="STOCK_UNAVAILABLE").length,1);
 assert.equal((await one("SELECT reserved_quantity FROM public.products WHERE id=$1",[scarce.p])).reserved_quantity,1);
 assert.equal((await one("SELECT array_agg(id) ids FROM public.cart_items WHERE cart_id=$1",[a.cart])).ids[0],extra);
 // An eligible product can have a variant with no remaining stock.
 await owner.query("UPDATE public.product_variants SET stock=2 WHERE id=$1",[first.v]);
 assert.equal((await bq()).error,"STOCK_UNAVAILABLE");
 await owner.query("UPDATE public.product_variants SET stock=8 WHERE id=$1",[first.v]);
 // Small rate expiry bounds quote, even though default duration is five minutes.
 await owner.query("UPDATE public.platform_delivery_offers SET valid_until=clock_timestamp()+interval '80 seconds' WHERE id=$1",[first.f]);
 const short=await bq();assert(short.expiresInSeconds<=80&&short.expiresInSeconds>0);
 await owner.query("UPDATE public.platform_delivery_offers SET active=false WHERE id=$1",[first.f]);
 assert.equal((await redeem(b,short.quoteId)).error,"NO_DELIVERY_OFFERS");
 await owner.query("UPDATE public.platform_delivery_offers SET active=true,valid_until=clock_timestamp()+interval '1 hour' WHERE id=$1",[first.f]);
 // Rate limit is serialized; all calls after twentieth issued quote are denied.
 const cap=await buyer("cap@velnox-fixture-domain.org");
 const capIssue=()=>issue(cap,null,first.p,null,1,[choices[0]]);
 const limited=await Promise.all(Array.from({length:22},capIssue));
 assert.equal(limited.filter(x=>x.quoteId).length,20);
 assert.equal(limited.filter(x=>x.error==="QUOTE_RATE_LIMITED").length,2);
 changed=await bq();await owner.query("DELETE FROM velnox_marketplace_auth.sessions WHERE token_hash=$1",[b.token]);
 assert.equal((await redeem(b,changed.quoteId)).error,"UNAUTHORIZED");
 assert.equal(Number((await one("SELECT count(*) FROM public.orders WHERE status<>'pending_payment' OR payment_status<>'unpaid'")).count),0);
 console.log("PRIMARY CHECKOUT HOLD PASS",migrations);
} finally {await runtime.end();await owner.end();}
