import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
import {createRequire} from "node:module";
import {randomUUID,createHmac,createHash} from "node:crypto";
import {BuyerShippingService} from "../../workers/api/src/modules/shipping/buyer-shipping";
import {SandboxCheckoutService} from "../../workers/api/src/modules/finance/sandbox-checkout-service";
import {verifyPrimaryStripeWebhook,PrimaryStripeSandboxClient} from "../../workers/api/src/modules/finance/primary-checkout-reconcile";
import {createPrimaryCheckoutRoutes} from "../../workers/api/src/routes/primary-checkout";
import type {Bindings} from "../../workers/api/src/types";
import type {IDatabaseClient} from "../../workers/api/src/core/database/db-client";
assert.equal(process.env.VELNOX_PROVISIONAL_DISPOSABLE,"1");
const port=Number(process.env.VELNOX_PROVISIONAL_PORT);
assert(Number.isInteger(port)&&port>1024&&port<65536);
const {Pool}=createRequire(import.meta.url)(process.env.VELNOX_QA_PG_MODULE!);
const lineage=process.env.LINEAGE==="worker"?"workers/api/migrations":"database/clean-migrations";
const pool=new Pool({host:"127.0.0.1",port,user:"velnox_qa",database:"postgres",ssl:false});
const query=(s:string,p:unknown[]=[])=>pool.query(s,p);
function db(c:any):IDatabaseClient{return {async query<T>(s:string,p?:unknown[]){const r=await c.query(s,p);return {rows:r.rows as T[],rowCount:r.rowCount??0}},async transaction(cb){const conn=await pool.connect();try{await conn.query("BEGIN");const v=await cb(db(conn));await conn.query("COMMIT");return v;}catch(e){await conn.query("ROLLBACK");throw e;}finally{conn.release();}}};}
const a="a".repeat(64),b="b".repeat(64),hash="$velnox-bcrypt12-hmac-v1$$2a$12$"+".".repeat(53);
const account="acct_1UKCn2Kp4iwMdWLy",secret="whsec_"+"Fixture".repeat(4);
try{
 for(const file of readdirSync(lineage).filter(x=>x.endsWith(".sql")).sort())await query(readFileSync(lineage+"/"+file,"utf8"));
 const buyer=(await query("SELECT velnox_marketplace_auth.register_buyer('buyer@velnox-fixture-domain.org','Fixture Buyer',$1) id",[hash])).rows[0].id;
 const other=(await query("SELECT velnox_marketplace_auth.register_buyer('other@velnox-fixture-domain.org','Fixture Other',$1) id",[hash])).rows[0].id;
 await query("SELECT velnox_marketplace_auth.issue_session($1,$2,$3,'web'),velnox_marketplace_auth.issue_session($4,$2,$5,'web')",[buyer,hash,a,other,b]);
 const supplier=randomUUID(),seller=randomUUID(),shop=randomUUID(),product=randomUUID(),variant=randomUUID();
 await query("INSERT INTO users(id,email,role) VALUES($1,'seller@velnox-fixture-domain.org','seller')",[supplier]);
 await query("INSERT INTO sellers(id,user_id,business_name,business_type,verification_status) VALUES($1,$2,'Fixture seller','individual','verified')",[seller,supplier]);
 await query("INSERT INTO shops(id,seller_id,name,slug) VALUES($1,$2,'Fixture shop',$1::uuid::text)",[shop,seller]);
 await query("INSERT INTO products(id,shop_id,category_id,name,slug,price,status,total_quantity) VALUES($1,$2,'00000000-0000-0000-0000-000000000001','Test product',$1::uuid::text,10000,'published',10)",[product,shop]);
 await query("INSERT INTO product_variants(id,product_id,name,price,stock) VALUES($1,$2,'Fixture option',10000,10)",[variant,product]);
 const address=(await query("INSERT INTO addresses(user_id,recipient_name,phone,line1,city,postal_code) VALUES($1,'Fixture','000000000','Fixture Lane','Bangkok','10100') RETURNING id",[buyer])).rows[0].id;
 const offer=(await query("INSERT INTO platform_delivery_offers(shop_id,carrier_code,service_code,carrier_name,service_name,postal_prefix,fee_satang,min_days,max_days,valid_until,active,is_test) VALUES($1,'fixture','std','Fixture','Standard','10',3000,1,3,now()+interval '1 hour',true,false) RETURNING id",[shop])).rows[0].id;
 const legacy=new SandboxCheckoutService(db(pool),"primary");
 async function reserve(){
  const q=(await query("SELECT velnox_marketplace_auth.primary_checkout_issue($1,'web',$2,NULL,$3,$4,1,$5) result",[a,address,product,variant,JSON.stringify([{shopId:shop,offerId:offer}])])).rows[0].result;
  assert(q.quoteId,JSON.stringify(q));
  const batch=(await query("SELECT velnox_marketplace_auth.primary_checkout_redeem($1,'web',$2) result",[a,q.quoteId])).rows[0].result;
  assert(batch.id,JSON.stringify(batch));return batch;
 }
 const first=await reserve();
 await query("CREATE ROLE velnox_test_checkout; CREATE ROLE velnox_test_reconciler; GRANT USAGE ON SCHEMA velnox_marketplace_auth TO velnox_test_checkout; GRANT EXECUTE ON FUNCTION velnox_marketplace_auth.primary_checkout_batch_status(text,text,uuid),velnox_marketplace_auth.primary_checkout_attach_session(text,text,uuid,text) TO velnox_test_checkout; GRANT EXECUTE ON FUNCTION public.primary_stripe_reconcile(text,text,uuid,text,bigint,text,text,text) TO velnox_test_reconciler");
 async function scoped(role:string,s:string,p:unknown[]=[]){const c=await pool.connect();try{await c.query("SET ROLE "+role);return (await c.query(s,p)).rows[0]?.result;}finally{await c.query("RESET ROLE");c.release();}}
 const status=(token:string,id:string)=>scoped("velnox_test_checkout","SELECT velnox_marketplace_auth.primary_checkout_batch_status($1,'web',$2) result",[token,id]);
 const attach=(token:string,id:string,s:string)=>scoped("velnox_test_checkout","SELECT velnox_marketplace_auth.primary_checkout_attach_session($1,'web',$2,$3) result",[token,id,s]);
 assert.equal((await status(b,first.id)).error,"BATCH_NOT_FOUND");
 assert.equal((await attach(b,first.id,"cs_test_Other")).error,"BATCH_NOT_FOUND");
 assert.equal((await attach(a,first.id,"cs_live_Forbidden")).error,"SESSION_INVALID");
 assert.equal((await attach(a,first.id,"cs_test_First")).status,"open");
 assert.equal((await attach(a,first.id,"cs_test_First")).sessionId,"cs_test_First");
 assert.equal((await attach(a,first.id,"cs_test_Other")).error,"SESSION_CONFLICT");
 await assert.rejects(scoped("velnox_test_reconciler","SELECT * FROM public.orders"),{code:"42501"});
 await assert.rejects(scoped("velnox_test_checkout","SELECT public.primary_stripe_reconcile('x','x',NULL,'x',1,'THB','paid',NULL) result"),{code:"42501"});
 await assert.rejects(scoped("velnox_test_reconciler","SELECT velnox_marketplace_auth.primary_checkout_batch_status($1,'web',$2) result",[a,first.id]),{code:"42501"});
 assert.equal(await legacy.status(buyer,first.id),null);
 async function event(batch:any,session:string,id:string,type:string,paid:boolean,amount=batch.amountSatang){
  const raw=JSON.stringify({object:"event",id,livemode:false,account,type,data:{object:{object:"checkout.session",id:session,livemode:false,mode:"payment",client_reference_id:batch.id,metadata:{checkout_batch_id:batch.id,checkout_contract:"primary_checkout_v1",stripe_account_id:account},currency:"thb",amount_total:amount,payment_status:paid?"paid":"unpaid",status:type.endsWith("expired")?"expired":"complete",payment_intent:paid?"pi_"+batch.id.replaceAll("-",""):null}}});
  const stamp=Math.floor(Date.now()/1000),signature="t="+stamp+",v1="+createHmac("sha256",secret).update(stamp+"."+raw).digest("hex");
  const e=await verifyPrimaryStripeWebhook(raw,signature,secret,account);assert(e);
  return scoped("velnox_test_reconciler","SELECT public.primary_stripe_reconcile($1,$2,$3,$4,$5,$6,$7,$8) result",[e.eventId,e.type,e.batchId,e.sessionId,e.amountSatang,e.currency,e.paymentStatus,e.paymentIntentId]);
 }
 const completed="checkout.session.completed";
 await assert.rejects(event(first,"cs_test_First","evt_wrong",completed,true,first.amountSatang+1),/EVENT_MISMATCH/);
 assert.equal((await event(first,"cs_test_First","evt_unpaid",completed,false)).result,"recorded");
 assert.equal((await status(a,first.id)).status,"processing");
 const both=await Promise.all([event(first,"cs_test_First","evt_paid",completed,true),event(first,"cs_test_First","evt_paid",completed,true)]);
 assert.deepEqual(both.map(x=>x.result).sort(),["duplicate","recorded"]);
 assert.equal((await status(a,first.id)).status,"paid");
 await event(first,"cs_test_First","evt_late","checkout.session.expired",false);
 assert.equal((await query("SELECT count(*)::int n FROM sandbox_seller_credits")).rows[0].n,1);
 assert.deepEqual((await query("SELECT total_quantity,reserved_quantity FROM products WHERE id=$1",[product])).rows[0],{total_quantity:9,reserved_quantity:0});
 assert.equal((await query("SELECT stock FROM product_variants WHERE id=$1",[variant])).rows[0].stock,9);
 const second=await reserve();
 // Signed terminal event can bind a provider response lost in transit; no blind release.
 const unavailable=new PrimaryStripeSandboxClient("rk_test_"+"Fixture","pmc_Fixture",account,async()=>new Response(null,{status:503}));
 await assert.rejects(unavailable.open({...second,status:"reserved"}),/reservation is preserved/);
 assert.equal((await query("SELECT reserved_quantity FROM products WHERE id=$1",[product])).rows[0].reserved_quantity,1);
 assert.equal((await event(second,"cs_test_Second","evt_expired","checkout.session.expired",false)).result,"recorded");
 assert.equal((await status(a,second.id)).status,"expired");
 await assert.rejects(event(second,"cs_test_Second","evt_late_paid",completed,true),/RECONCILIATION_REQUIRED/);
 assert.deepEqual((await query("SELECT total_quantity,reserved_quantity FROM products WHERE id=$1",[product])).rows[0],{total_quantity:9,reserved_quantity:0});
 assert.equal((await query("SELECT count(*)::int n FROM sandbox_seller_credits")).rows[0].n,1);
 // Real Hono routes on the same disposable database, with actual least-privilege roles.
 const buyerRole="velnox_primary_checkout_runtime", reconRole="velnox_primary_stripe_reconciler";
 await query("CREATE ROLE "+buyerRole+"; CREATE ROLE "+reconRole+"; GRANT USAGE ON SCHEMA velnox_marketplace_auth TO "+buyerRole+"; GRANT EXECUTE ON FUNCTION velnox_marketplace_auth.primary_checkout_buyer_ready(text,text),velnox_marketplace_auth.primary_checkout_issue(text,text,uuid,uuid[],uuid,uuid,integer,jsonb),velnox_marketplace_auth.primary_checkout_redeem(text,text,uuid),velnox_marketplace_auth.primary_checkout_batch_status(text,text,uuid),velnox_marketplace_auth.primary_checkout_attach_session(text,text,uuid,text) TO "+buyerRole+"; GRANT EXECUTE ON FUNCTION public.primary_stripe_reconcile(text,text,uuid,text,bigint,text,text,text) TO "+reconRole);
 function roleDb(role:string):IDatabaseClient{return {async query<T>(s:string,p:unknown[]=[]){const c=await pool.connect();try{await c.query("SET ROLE "+role);const r=await c.query(s,p);return {rows:r.rows as T[],rowCount:r.rowCount??0};}finally{await c.query("RESET ROLE");c.release();}},async transaction(){throw Error("Unexpected transaction");}};}
 const rawToken="c".repeat(64),digest=createHash("sha256").update(rawToken).digest("hex");
 assert((await query("SELECT velnox_marketplace_auth.issue_session($1,$2,$3,'web') ok",[buyer,hash,digest])).rows[0].ok);
 const env={ENVIRONMENT:"test",STRIPE_MODE:"test",AUTH_PRIMARY_MARKETPLACE_ENABLED:"1",PRIMARY_CHECKOUT_ENABLED:"1",PRIMARY_CHECKOUT_RECONCILE_ENABLED:"1",PRIMARY_CHECKOUT_DATABASE_URL:"fixture-buyer",PRIMARY_CHECKOUT_RECONCILER_DATABASE_URL:"fixture-reconciler",PRIMARY_CHECKOUT_STRIPE_KEY:"rk_test_Fixture",PRIMARY_CHECKOUT_STRIPE_METHOD_CONFIG:"pmc_Fixture",PRIMARY_CHECKOUT_STRIPE_ACCOUNT:account,PRIMARY_CHECKOUT_STRIPE_WEBHOOK_SECRET:secret} as unknown as Bindings;
 let providerCalls=0,session:any;
 const send=async(url:string,init:RequestInit)=>{
  providerCalls++;
  if(url.endsWith("/account"))return Response.json({object:"account",id:account,charges_enabled:true});
  if(url.endsWith("/pmc_Fixture"))return Response.json({object:"payment_method_configuration",id:"pmc_Fixture",livemode:false,active:true,card:{available:true,display_preference:{value:"on"}}});
  if(init.method==="POST"){const p=init.body as URLSearchParams,id=p.get("client_reference_id");assert.equal(p.get("line_items[0][price_data][unit_amount]"),"13000");assert.equal(new Headers(init.headers).get("Idempotency-Key"),"velnox-primary-sandbox-checkout-"+id);
   session={id:"cs_test_Route",object:"checkout.session",livemode:false,status:"open",payment_status:"unpaid",mode:"payment",currency:"thb",amount_total:13000,client_reference_id:id,expires_at:Number(p.get("expires_at")),metadata:{checkout_batch_id:id,checkout_contract:"primary_checkout_v1",stripe_account_id:account},url:"https://checkout.stripe.com/c/pay/cs_test_Route"};
  }return Response.json(session);
 };
 const routes=createPrimaryCheckoutRoutes({buyerDb:()=>roleDb(buyerRole),reconcileDb:()=>roleDb(reconRole),send});
 const request=(operation:string,body?:unknown,token=rawToken,override:Partial<Bindings>={})=>routes.request("https://velnox-identity.internal/web/"+operation,{method:body===undefined?"GET":"POST",headers:{Origin:"https://velshop.pages.dev",Cookie:"velnox_provisional="+token,"X-Velnox-Primary-Checkout-Gateway":"1",...(body===undefined?{}:{"Content-Type":"application/json"})},...(body===undefined?{}:{body:JSON.stringify(body)})},{...env,...override});
 assert.equal((await request("status",undefined,rawToken,{PRIMARY_CHECKOUT_ENABLED:"0"})).status,503);
 assert.equal((await request("status",undefined,"d".repeat(64))).status,401);assert.equal(providerCalls,0);
 const ready=await request("status");assert.equal(ready.status,200,await ready.clone().text());assert.equal((await ready.json()).data.realRatesAvailable,true);
 const mobileToken="e".repeat(64);
 assert((await query("SELECT velnox_marketplace_auth.issue_session($1,$2,$3,'mobile') ok",[buyer,hash,createHash("sha256").update(mobileToken).digest("hex")])).rows[0].ok);
 const native=await routes.request("https://velnox-identity.internal/mobile/status",{headers:{Authorization:"Bearer "+mobileToken,"X-Velnox-Primary-Checkout-Gateway":"1"}},env);
 assert.equal(native.status,200,await native.clone().text());
 assert.equal((await request("status",undefined,mobileToken)).status,401);
 const payload={addressId:address,buyNow:{productId:product,variantId:variant,quantity:1},selections:[{shopId:shop,offerId:offer}]};
 assert.equal((await request("quote",payload)).status,400);
 const qr=await request("quote",{...payload,acceptPaymentTestOnly:true});assert.equal(qr.status,200,await qr.clone().text());
 const quote=(await qr.json()).data;assert.equal(quote.total,"130.00");
 const started=await request("start",{quoteId:quote.quoteId,acceptPaymentTestOnly:true});assert.equal(started.status,200,await started.clone().text());
 const order=(await started.json()).data;assert.equal(order.checkoutUrl,session.url);assert.equal(order.status,"open");
 const replay=await request("start",{quoteId:quote.quoteId,acceptPaymentTestOnly:true});assert.equal(replay.status,200,await replay.clone().text());assert.equal((await replay.json()).data.id,order.id);
 const visible=await request("order",{batchId:order.id},rawToken,{PRIMARY_CHECKOUT_ENABLED:"0"});assert.equal(visible.status,200);assert.equal((await visible.json()).data.status,"open");
 const raw=JSON.stringify({object:"event",id:"evt_route",livemode:false,account,type:completed,data:{object:{...session,status:"complete",payment_status:"paid",payment_intent:"pi_Route"}}});
 const timestamp=Math.floor(Date.now()/1000),sig="t="+timestamp+",v1="+createHmac("sha256",secret).update(timestamp+"."+raw).digest("hex");
 const webhook=(signature:string)=>routes.request("https://velnox-identity.internal/stripe/webhook",{method:"POST",headers:{"X-Velnox-Primary-Checkout-Gateway":"1","Content-Type":"application/json","Stripe-Signature":signature},body:raw},{...env,PRIMARY_CHECKOUT_ENABLED:"0"});
 assert.equal((await webhook("t="+timestamp+",v1="+"0".repeat(64))).status,400);
 const accepted=await webhook(sig);assert.equal(accepted.status,200,await accepted.clone().text());assert.equal((await accepted.json()).data.result,"recorded");
 assert.equal((await (await webhook(sig)).json()).data.result,"duplicate");
 assert.equal((await (await request("order",{batchId:order.id},rawToken,{PRIMARY_CHECKOUT_ENABLED:"0"})).json()).data.status,"paid");
 console.log("PASS real Hono primary route + scoped DB + deterministic Stripe provider fixture: disabled/auth gates, quote, start, replay, signed webhook and paused reconciliation");
 console.log("PASS "+lineage+": primary scoped roles, owner+session isolation, signed webhook, amount denial, paid replay race, late expiry, unknown hold, terminal release, late paid rejection, stock + sandbox credit");
}finally{await pool.end();}
