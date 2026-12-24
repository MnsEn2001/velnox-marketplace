import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { randomUUID, randomBytes, createHash } from "node:crypto";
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
   const token=createHash("sha256").update(randomBytes(32)).digest("hex");
   assert((await one("SELECT velnox_marketplace_auth.issue_session($1,$2,$3,'web') ok",[id,passwordHash,token])).ok);
   const address=(await one("INSERT INTO public.addresses(user_id,recipient_name,phone,line1,city,postal_code) VALUES($1,'Fixture','000000000','Fixture Lane','Bangkok','10100') RETURNING id",[id])).id;
   const cart=(await one("INSERT INTO public.carts(user_id) VALUES($1) RETURNING id",[id])).id;
   return {id,token,address,cart};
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
 await owner.query("CREATE ROLE fixture_test_buyer LOGIN; CREATE ROLE fixture_test_reconciler LOGIN; GRANT USAGE ON SCHEMA velnox_marketplace_auth TO fixture_test_buyer,fixture_test_reconciler");
 const testBuyer=new Pool({...dbConfig,user:"fixture_test_buyer"}),testReconciler=new Pool({...dbConfig,user:"fixture_test_reconciler"});
 try{
  const args=[a.token,"web",a.address,[i,j],null,null,null,JSON.stringify(simulatedChoices),randomUUID(),42100];
  const tsql="SELECT velnox_marketplace_auth.test_purchase_issue($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) data";
  const statusSql="SELECT velnox_marketplace_auth.test_purchase_status($1,$2,$3) data";
  const attachSql="SELECT velnox_marketplace_auth.test_purchase_attach($1,$2,$3,$4) data";
  const eventSql="SELECT velnox_marketplace_auth.test_purchase_reconcile($1,$2,$3,$4,$5,$6,$7,$8) data";
  const tb=async(sql:string,params:unknown[])=> (await testBuyer.query(sql,params)).rows[0].data;
  const tr=async(params:unknown[])=> (await testReconciler.query(eventSql,params)).rows[0].data;
  await assert.rejects(testBuyer.query(tsql,args),/permission denied/);
  await owner.query("GRANT EXECUTE ON FUNCTION velnox_marketplace_auth.test_purchase_issue(text,text,uuid,uuid[],uuid,uuid,int,jsonb,uuid,bigint),velnox_marketplace_auth.test_purchase_status(text,text,uuid),velnox_marketplace_auth.test_purchase_attach(text,text,uuid,text) TO fixture_test_buyer; GRANT EXECUTE ON FUNCTION velnox_marketplace_auth.test_purchase_reconcile(text,text,uuid,text,bigint,text,text,text) TO fixture_test_reconciler");
  await assert.rejects(testBuyer.query("SELECT * FROM velnox_marketplace_auth.test_purchase_batches"),/permission denied/);
  await assert.rejects(testReconciler.query(tsql,args),/permission denied/);
  assert.equal((await tb(tsql,[...args.slice(0,9),42000])).error,"QUOTE_CHANGED");
  assert.equal((await tb(tsql,[b.token,...args.slice(1)])).error,"ADDRESS_NOT_FOUND");
  assert.equal((await tb(tsql,[qa.token,...args.slice(1)])).error,"UNAUTHORIZED");
  const [t1,t2]=await Promise.all([tb(tsql,args),tb(tsql,args)]);
  assert.equal(t1.id,t2.id);assert.equal(t1.amountSatang,42100);assert.equal(t1.fulfillable,false);assert.equal(t1.status,"reserved");
  assert.equal((await tb(tsql,[...args.slice(0,9),42000])).error,"REQUEST_CONFLICT");
  assert.equal((await tb(statusSql,[b.token,"web",t1.id])).error,"BATCH_NOT_FOUND");
  assert.equal((await tb(attachSql,[a.token,"web",t1.id,"cs_live_bad"])).error,"SESSION_INVALID");
  const session="cs_test_fixture1";
  assert.equal((await tb(attachSql,[a.token,"web",t1.id,session])).status,"open");
  assert.equal((await tb(attachSql,[a.token,"web",t1.id,"cs_test_other"])).error,"SESSION_CONFLICT");
  const event=["evt_fixture1","checkout.session.completed",t1.id,session,42100,"THB","paid","pi_fixture1"];
  await assert.rejects(testBuyer.query(eventSql,event),/permission denied/);
  assert.equal((await tr([...event.slice(0,4),42000,...event.slice(5)])).error,"EVENT_MISMATCH");
  assert.equal((await tr(event)).result,"recorded");
  assert.equal((await tr(event)).result,"duplicate");
  assert.equal((await tr([...event.slice(0,7),"pi_conflict"])).error,"EVENT_MISMATCH");
  assert.equal((await tb(statusSql,[a.token,"web",t1.id])).status,"paid");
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
