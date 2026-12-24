import {createProvisionalSandboxRoutes} from "../src/routes/provisional-sandbox-checkout.js";
import type {Bindings} from "../src/types.js";
import {createHmac} from "node:crypto";
import {ProvisionalSandboxOrders} from "../src/modules/finance/provisional-sandbox-orders.js";
import {StripeSandboxClient} from "../src/modules/finance/stripe-sandbox-gateway.js";
import {ProvisionalSandboxBoundary} from "../src/modules/finance/provisional-sandbox-boundary.js";
import {hashToken} from "../src/core/security/password.js";
import assert from "node:assert/strict";
import {SandboxCheckoutService} from "../src/modules/finance/sandbox-checkout-service.js";
import type {VerifiedSandboxEvent} from "../src/modules/finance/stripe-sandbox-gateway.js";
import { readdirSync,readFileSync,writeFileSync } from "node:fs";
import {createRequire} from "node:module";
import type {IDatabaseClient} from "../src/core/database/db-client.js";
import {BuyerShippingService,parseQuoteRequest,type QuoteRequest} from "../src/modules/shipping/buyer-shipping.js";
assert.equal(process.env.VELNOX_QA_DISPOSABLE_CLUSTER,"1");
const port=Number(process.env.VELNOX_QA_LOCAL_PG_PORT);assert(Number.isInteger(port)&&port>1024&&port<65536);
const require=createRequire(import.meta.url);const {Pool}=require(process.env.VELNOX_QA_PG_MODULE!);
const pool=new Pool({host:"127.0.0.1",port,user:"velnox_qa",database:"postgres",ssl:false});
function adapter(conn:any):IDatabaseClient{return {async query<T>(sql:string,params?:unknown[]){const r=await conn.query(sql,params);return {rows:r.rows as T[],rowCount:r.rowCount??r.rows.length};},async transaction<T>(cb:(db:IDatabaseClient)=>Promise<T>){const c=await pool.connect();try{await c.query("BEGIN");const v=await cb(adapter(c));await c.query("COMMIT");return v;}catch(e){await c.query("ROLLBACK");throw e;}finally{c.release();}}};}
const id=()=>crypto.randomUUID();
const buyer=id(),other=id(),address=id(),foreignAddress=id(),cart=id(),a=id(),b=id(),p1=id(),p2=id(),i1=id(),i2=id();const a1=id(),a2=id(),b1=id(),b2=id();
async function exec(sql:string,params:unknown[]=[]){return pool.query(sql,params);}
try{
 for(const file of readdirSync("database/clean-migrations").filter(x=>x.endsWith(".sql")).sort())await pool.query(readFileSync("database/clean-migrations/"+file,"utf8"));
 for(const user of [buyer,other])await exec("INSERT INTO users(id,email,role) VALUES($1,$2,'customer')",[user,user+"@example.invalid"]);
 for(const [addr,user] of [[address,buyer],[foreignAddress,other]])await exec("INSERT INTO addresses(id,user_id,recipient_name,phone,line1,city,postal_code) VALUES($1,$2,'Local QA','0800000000','Test only','Bangkok','10110')",[addr,user]);
 for(const shop of [a,b]){
  const u=id(),s=id();await exec("INSERT INTO users(id,email,role) VALUES($1,$2,'seller')",[u,u+"@example.invalid"]);
  await exec("INSERT INTO sellers(id,user_id,business_name,business_type,verification_status) VALUES($1,$2,'Test seller','individual','verified')",[s,u]);
  await exec("INSERT INTO shops(id,seller_id,name,slug) VALUES($1,$2,$3,$4)",[shop,s,"Store "+shop,shop]);
 }
 for(const [product,shop,price] of [[p1,a,10035],[p2,b,19980]])await exec("INSERT INTO products(id,shop_id,category_id,name,slug,price,status,total_quantity) VALUES($1,$2,'00000000-0000-0000-0000-000000000001','Test product',$3,$4,'published',10)",[product,shop,product,price]);
 await exec("INSERT INTO carts(id,user_id) VALUES($1,$2)",[cart,buyer]);
 await exec("INSERT INTO cart_items(id,cart_id,product_id,quantity) VALUES($1,$2,$3,1),($4,$2,$5,1)",[i1,cart,p1,i2,p2]);
 for(const [offer,shop,carrier,fee] of [[a1,a,"alpha",5000],[a2,a,"beta",6900],[b1,b,"alpha",4000],[b2,b,"beta",7500]])await exec("INSERT INTO platform_delivery_offers(id,shop_id,carrier_code,service_code,carrier_name,service_name,postal_prefix,fee_satang,min_days,max_days,valid_until,active,is_test) VALUES($1,$2,$3,'standard',$3,'Test only','10',$4,2,4,now()+INTERVAL '1 day',true,true)",[offer,shop,carrier,fee]);
 const variant=id();await exec("INSERT INTO product_variants(id,product_id,name,price,stock) VALUES($1,$2,'QA option',10035,4)",[variant,p1]);
 await exec("UPDATE cart_items SET variant_id=$1 WHERE id=$2",[variant,i1]);
 const extra=id();await exec("INSERT INTO cart_items(id,cart_id,product_id,quantity) VALUES($1,$2,$3,2)",[extra,cart,p1]);
 const db=adapter(pool),service=new BuyerShippingService(db,true);
 // Provisional authorization never reads a verified customer's cart/stock or creates a public buyer.
 const token="a".repeat(64), token2="b".repeat(64);
 const account=(await exec(`INSERT INTO velnox_provisional.accounts(email,name,password_hash)
   VALUES('checkout-fixture@example.invalid','Sandbox only',$1) RETURNING id,lease_id`,
   ["$velnox-bcrypt12-hmac-v1$$2a$12$"+"a".repeat(53)])).rows[0];
 await exec("INSERT INTO velnox_provisional.sessions(token_hash,account_id,lease_id,surface) VALUES($1,$2,$3,'web'),($4,$2,$3,'mobile')",
   [await hashToken(token),account.id,account.lease_id,await hashToken(token2)]);
 let providerCalls=0;
 const config={enabled:true,stripeMode:"test",restrictedKey:"rk_test_QAFixture",webhookSecret:"whsec_QAFixtureNotASecret",
   expectedAccountId:"acct_QAFixture",paymentMethodConfiguration:"pmc_QAFixture",
   verifyProvider:async()=>{providerCalls++;return {verified:true,livemode:false,chargesEnabled:true,
     accountId:"acct_QAFixture",paymentMethodConfiguration:"pmc_QAFixture"} as const;}};
 const gate=new ProvisionalSandboxBoundary(db,config);
 const selection={sandbox:true,productId:p1,quantity:2} as const;
 await assert.rejects(gate.eligibility(token,"web",selection),{code:"SANDBOX_PRODUCT_UNAVAILABLE"});
 assert.equal(providerCalls,0);
 await exec("INSERT INTO velnox_sandbox.product_test_inventory(product_id,test_units,enabled) VALUES ($1,2,true)",[p1]);
 await assert.rejects(gate.eligibility(token,"mobile",selection),{code:"SANDBOX_PRODUCT_UNAVAILABLE"});
 await assert.rejects(gate.eligibility(token,"web",{...selection,quantity:3}),{code:"SANDBOX_PRODUCT_UNAVAILABLE"});
 await assert.rejects(gate.eligibility(token,"web",{...selection,sandbox:false}),{code:"INVALID_INPUT"});
 await assert.rejects(gate.eligibility(token,"web",{...selection,leaseId:account.lease_id}),{code:"INVALID_INPUT"});
 await assert.rejects(new ProvisionalSandboxBoundary(db,{...config,enabled:false}).eligibility(token,"web",selection),{code:"PROVISIONAL_SANDBOX_UNAVAILABLE"});
 await assert.rejects(new ProvisionalSandboxBoundary(db,{...config,restrictedKey:"rk_live_QAFixture"}).eligibility(token,"web",selection),{code:"PROVISIONAL_SANDBOX_UNAVAILABLE"});
 await assert.rejects(new ProvisionalSandboxBoundary(db,{...config,verifyProvider:async()=>null}).eligibility(token,"web",selection),{code:"PROVISIONAL_SANDBOX_UNAVAILABLE"});
 await assert.rejects(new ProvisionalSandboxBoundary(db,{...config,verifyProvider:async()=>({...await config.verifyProvider(),accountId:"acct_Other"})}).eligibility(token,"web",selection),{code:"PROVISIONAL_SANDBOX_UNAVAILABLE"});
 assert.deepEqual(await gate.eligibility(token2,"mobile",selection),{testOnly:true,leaseId:account.lease_id,productId:p1,shopId:a,quantity:2,unitPriceSatang:10035});
 assert.equal((await exec("SELECT count(*)::int n FROM users WHERE email='checkout-fixture@example.invalid'")).rows[0].n,0);
 assert.deepEqual((await exec("SELECT total_quantity,reserved_quantity FROM products WHERE id=$1",[p1])).rows[0],{total_quantity:10,reserved_quantity:0});
 assert.equal((await exec("SELECT test_units FROM velnox_sandbox.product_test_inventory WHERE product_id=$1",[p1])).rows[0].test_units,2);
 // Stripe fixture injects a local HTTP responder into the real adapter.
 const fixtureSessions=new Map<string,{session:string;amount:number}>();
 const stripe=new StripeSandboxClient(config.restrictedKey,config.paymentMethodConfiguration,async(url,init)=>{
   assert.equal(url,"https://api.stripe.com/v1/checkout/sessions");
   const body=init.body as URLSearchParams,key=body.get("client_reference_id")!;
   assert.equal((init.headers as Record<string,string>)["Idempotency-Key"],"velnox-sandbox-checkout-"+key);
   const amount=Number(body.get("line_items[0][price_data][unit_amount]"));
   const session=fixtureSessions.get(key)?.session??"cs_test_Fixture"+fixtureSessions.size;
   fixtureSessions.set(key,{session,amount});
   return Response.json({object:"checkout.session",livemode:false,id:session,amount_total:amount,currency:"thb",
      client_reference_id:key,metadata:{checkout_batch_id:key},mode:"payment",status:"open",
      payment_status:"unpaid",url:"https://checkout.stripe.com/c/pay/"+session,expires_at:Number(body.get("expires_at"))});
 });
 const isolated=new ProvisionalSandboxOrders(db,gate,stripe,config.webhookSecret);
 const access={token,surface:"web",...selection} as const;
 const rate=id(),otherRate=id();
 await exec(`INSERT INTO velnox_sandbox.delivery_rates(id,shop_id,postal_prefix,carrier_label,service_label,fee_satang,enabled)
 VALUES($1,$3,'10','QA A','slow',1501,true),($2,$3,'10','QA B','fast',2300,true)`,[rate,otherRate,a]);
 assert.equal((await isolated.deliveryChoices(access,"10110")).offers.length,2);
 await isolated.putCart(access);
 const sQuote=await isolated.quote(access,{rateId:rate,postalCode:"10110"});
 assert.deepEqual({amount:sQuote.amountSatang,shipping:sQuote.shippingSatang,carrier:sQuote.carrier},{amount:21500,shipping:1501,carrier:"QA A"});
 const placed=await isolated.start(access,sQuote.quoteId);
 assert.deepEqual(await isolated.start(access,sQuote.quoteId),placed);
 assert.equal(fixtureSessions.size,1);
 assert.equal((await isolated.status(access,placed.orderId)).status,"open");
 assert.equal((await exec("SELECT test_units FROM velnox_sandbox.product_test_inventory WHERE product_id=$1",[p1])).rows[0].test_units,0);
 const provisionalEvent=(orderId:string,kind:string,eventId:string,paid:boolean,amountOverride?:number)=>{
   const f=fixtureSessions.get(orderId)!;
   const raw=JSON.stringify({object:"event",id:eventId,livemode:false,type:kind,
     data:{object:{object:"checkout.session",livemode:false,id:f.session,mode:"payment",client_reference_id:orderId,
       metadata:{checkout_batch_id:orderId},currency:"thb",amount_total:amountOverride??f.amount,payment_status:paid?"paid":"unpaid",
       status:kind.endsWith("expired")?"expired":"complete",payment_intent:paid?"pi_TestFixture":null}}});
   const t=Math.floor(Date.now()/1000);const h=createHmac("sha256",config.webhookSecret).update(t+"."+raw).digest("hex");
   return [raw,"t="+t+",v1="+h] as const;
 };
 await assert.rejects(isolated.webhook(...provisionalEvent(placed.orderId,"checkout.session.completed","evt_wrongAmount",true,9)),{code:"STRIPE_AMOUNT_MISMATCH"});
 await assert.rejects(isolated.webhook(provisionalEvent(placed.orderId,"checkout.session.completed","evt_fake",true)[0],undefined),{code:"WEBHOOK_REJECTED"});
 const paidEvent=provisionalEvent(placed.orderId,"checkout.session.completed","evt_provPaid",true);
 assert.deepEqual((await Promise.all([isolated.webhook(...paidEvent),isolated.webhook(...paidEvent)])).sort(),["duplicate","paid"]);
 assert.equal(await isolated.webhook(...provisionalEvent(placed.orderId,"checkout.session.expired","evt_lateExpiry",false)),"already_paid");
 assert.equal((await isolated.status(access,placed.orderId)).status,"paid");
 assert.equal((await exec("SELECT test_units FROM velnox_sandbox.product_test_inventory WHERE product_id=$1",[p1])).rows[0].test_units,0);
 assert.equal((await exec("SELECT total_quantity FROM products WHERE id=$1",[p1])).rows[0].total_quantity,10);
 assert.equal((await exec("SELECT count(*)::int n FROM orders")).rows[0].n,0);
 await exec("UPDATE velnox_sandbox.product_test_inventory SET test_units=2 WHERE product_id=$1",[p1]);
 const nextQuote=await isolated.quote(access,{rateId:otherRate,postalCode:"10110"});
 const nextOrder=await isolated.start(access,nextQuote.quoteId);
 assert.equal(await isolated.webhook(...provisionalEvent(nextOrder.orderId,"checkout.session.expired","evt_provExpiry",false)),"released");
 assert.equal((await isolated.status(access,nextOrder.orderId)).status,"expired");
 assert.equal((await exec("SELECT test_units FROM velnox_sandbox.product_test_inventory WHERE product_id=$1",[p1])).rows[0].test_units,2);
 await assert.rejects(isolated.webhook(...provisionalEvent(nextOrder.orderId,"checkout.session.completed","evt_provLatePaid",true)),{code:"RECONCILIATION_REQUIRED"});
 let routeProviderCalls=0;
 const route=createProvisionalSandboxRoutes({database:()=>db,send:async(input)=>{
    routeProviderCalls++;
    if(String(input)==="https://api.stripe.com/v1/account")return Response.json({object:"account",id:config.expectedAccountId,charges_enabled:true});
    if(String(input)==="https://api.stripe.com/v1/payment_method_configurations/"+config.paymentMethodConfiguration)
       return Response.json({object:"payment_method_configuration",id:config.paymentMethodConfiguration,livemode:false,active:true,
         card:{available:true,display_preference:{value:"on"}}});
    throw new Error("unexpected provider route");
 }});
 const bindings={PROVISIONAL_SANDBOX_CHECKOUT_ENABLED:"1",PROVISIONAL_SANDBOX_DATABASE_URL:"fixture-distinct-db",
    STRIPE_MODE:"test",PROVISIONAL_SANDBOX_STRIPE_KEY:config.restrictedKey,PROVISIONAL_SANDBOX_STRIPE_ACCOUNT:config.expectedAccountId,
    PROVISIONAL_SANDBOX_STRIPE_METHOD_CONFIG:config.paymentMethodConfiguration,PROVISIONAL_SANDBOX_STRIPE_WEBHOOK_SECRET:config.webhookSecret} as Bindings;
 const routeRequest=(path:string,method:string,headers:Record<string,string>={},body?:string,env=bindings)=>{
   return route.fetch(new Request("https://velnox-identity.internal"+path,{method,
     headers:{"X-Velnox-Provisional-Sandbox-Gateway":"1",...headers},body}),env);
 };
 const cookie={Cookie:"velnox_provisional="+token,Origin:"https://velshop.pages.dev"};
 assert.equal((await routeRequest("/web/status","GET",cookie,undefined,{...bindings,PROVISIONAL_SANDBOX_CHECKOUT_ENABLED:"0"})).status,503);
 assert.equal((await routeRequest("/web/status","GET",{...cookie,Origin:"https://wrong.invalid"})).status,403);
 assert.equal((await routeRequest("/stripe/webhook","POST",{"Stripe-Signature":"bogus"},"{}")).status,400);
 assert.equal(routeProviderCalls,0);
 assert.equal((await routeRequest("/web/status","GET",cookie)).status,200);
 const orderHttp=await routeRequest("/mobile/order","POST",{Authorization:"Bearer "+token2,"Content-Type":"application/json"},JSON.stringify({sandbox:true,orderId:placed.orderId}));
 assert.equal(orderHttp.status,200);assert.equal((await orderHttp.json() as any).data.status,"paid");
 assert.equal((await routeRequest("/mobile/status","GET",{Authorization:"Bearer "+token})).status,401);
 assert.equal((await routeRequest("/web/order","POST",{...cookie,"Content-Type":"application/json"},JSON.stringify({sandbox:true,orderId:id()}))).status,404);
 console.log("PASS isolated Hono HTTP route guards, provider readiness, mobile/web separation, and owner order status.");
 console.log("PASS isolated provisional quote/hold/Stripe response/session attachment/signed event dedupe without real stock or order writes.");
 await exec("UPDATE velnox_provisional.accounts SET lease_id=gen_random_uuid() WHERE id=$1",[account.id]);
 await assert.rejects(gate.eligibility(token,"web",selection),{code:"SANDBOX_PRODUCT_UNAVAILABLE"});
 await assert.rejects(gate.eligibility(token2,"mobile",selection),{code:"SANDBOX_PRODUCT_UNAVAILABLE"});
 console.log("PASS provisional checkout boundary: separate test units, owner lease and surface, explicit opt-in, provider/account gating and no real stock mutation.");
 const req:QuoteRequest={addressId:address,cartItemIds:[i1,i2],selections:[]};

 const chosen={...req,selections:[{shopId:a,offerId:a1},{shopId:b,offerId:b2}]};
 const quote=await service.quote(buyer,chosen);assert(quote.quoteId);assert.equal(quote.total,"425.00");
 const checkout=new SandboxCheckoutService(db);
 await assert.rejects(checkout.prepare(other,quote.quoteId!),{code:"QUOTE_INVALID"});
 const concurrent=await Promise.all([checkout.prepare(buyer,quote.quoteId!),checkout.prepare(buyer,quote.quoteId!)]);
 assert.equal(concurrent[0].id,concurrent[1].id);const batch=concurrent[0];assert.equal(batch.amountSatang,42500);
 assert.equal(await checkout.status(other,batch.id),null);
 const snapshots=await exec("SELECT count(*)::int n,sum(total_amount)::text total,sum(shipping_fee)::text shipping,sum(discount_amount)::text discount FROM orders");
 assert.deepEqual(snapshots.rows[0],{n:2,total:"42500",shipping:"12500",discount:"15"});
 const stocks=()=>exec("SELECT id,total_quantity,reserved_quantity FROM products WHERE id=ANY($1::uuid[]) ORDER BY id",[[p1,p2]]);
 const reserved=await stocks();assert(reserved.rows.every((r:any)=>r.total_quantity===10&&r.reserved_quantity===1));
 assert.equal((await exec("SELECT count(*)::int n FROM payments WHERE status='pending' AND metadata->>'testOnly'='true'")).rows[0].n,2);
 assert.equal((await exec("SELECT count(*)::int n FROM order_buyer_delivery")).rows[0].n,2);
 assert.deepEqual((await exec("SELECT id FROM cart_items")).rows,[{id:extra}]);
 const session={sessionId:"cs_test_first123",url:"https://checkout.stripe.com/c/pay/cs_test_first123"};
 await assert.rejects(checkout.attachSession(other,batch.id,session),{code:"BATCH_NOT_FOUND"});
 await checkout.attachSession(buyer,batch.id,session);await checkout.attachSession(buyer,batch.id,session);
 await assert.rejects(checkout.attachSession(buyer,batch.id,{...session,sessionId:"cs_test_another"}),{code:"SESSION_CONFLICT"});
 const evt:VerifiedSandboxEvent={eventId:"evt_paidFirst",type:"checkout.session.completed",batchId:batch.id,sessionId:session.sessionId,amountSatang:42500,currency:"THB",paymentStatus:"paid",paymentIntentId:"pi_paidFirst"};
 await assert.rejects(checkout.applyVerifiedEvent({...evt,amountSatang:42499}),{code:"EVENT_MISMATCH"});
 await assert.rejects(checkout.applyVerifiedEvent({...evt,sessionId:"cs_test_wrong"}),{code:"EVENT_MISMATCH"});
 const pending={...evt,eventId:"evt_processing",paymentStatus:"unpaid" as const};
 assert.equal(await checkout.applyVerifiedEvent(pending),"recorded");assert.equal((await checkout.status(buyer,batch.id))!.status,"processing");
 assert.deepEqual((await stocks()).rows,reserved.rows);
 // Force a late DB failure after product stock updates; transaction must roll everything back.
 await exec("UPDATE product_variants SET stock=0 WHERE id=$1",[variant]);
 const asyncPaid={...evt,type:"checkout.session.async_payment_succeeded" as const};
 await assert.rejects(checkout.applyVerifiedEvent(asyncPaid),{code:"STOCK_MISMATCH"});
 assert.deepEqual((await stocks()).rows,reserved.rows);
 assert.equal((await exec("SELECT count(*)::int n FROM sandbox_checkout_events")).rows[0].n,1);
 assert.equal((await exec("SELECT count(*)::int n FROM orders WHERE status='pending_payment'")).rows[0].n,2);
 await exec("UPDATE product_variants SET stock=4 WHERE id=$1",[variant]);
 assert.equal((await exec("SELECT count(*)::int n FROM sandbox_seller_credits")).rows[0].n,0);
 const paid=await Promise.all([checkout.applyVerifiedEvent(asyncPaid),checkout.applyVerifiedEvent(asyncPaid)]);
 assert.deepEqual(paid.sort(),["duplicate","recorded"]);assert.equal((await checkout.status(buyer,batch.id))!.status,"paid");
 assert((await stocks()).rows.every((r:any)=>r.total_quantity===9&&r.reserved_quantity===0));
 assert.equal((await exec("SELECT stock FROM product_variants WHERE id=$1",[variant])).rows[0].stock,3);
 assert.equal((await exec("SELECT count(*)::int n FROM orders WHERE status='paid' AND payment_status='paid'")).rows[0].n,2);
 const credits=await exec(`SELECT c.shop_id,c.credited_satang::text credit,
    (o.total_amount-o.shipping_fee)::text expected
    FROM sandbox_seller_credits c JOIN orders o ON o.id=c.order_id WHERE c.batch_id=$1`,[batch.id]);
 const creditRows=credits.rows as {shop_id:string;credit:string;expected:string}[];
 assert.equal(creditRows.length,2);
 assert.deepEqual(creditRows.map(r=>r.shop_id).sort(),[a,b].sort());
 assert(creditRows.every(r=>r.credit===r.expected));
 assert.equal(creditRows.reduce((sum,r)=>sum+BigInt(r.credit),0n),30000n);
 await exec("CREATE TABLE public.velnox_qa_environment(marker text PRIMARY KEY)");
 const marker="a".repeat(64);
 await exec("INSERT INTO public.velnox_qa_environment VALUES($1)",[marker]);
 for(const f of ["0002_seller_portal.sql","0012_seller_sandbox_balance.sql"])await exec(readFileSync("database/qa-only/"+f,"utf8"));
 const balances=[];
 for (const [index,credit] of creditRows.entries()){
  const token=String(index+1).repeat(64);
  await exec(`INSERT INTO velnox_seller_qa.accounts(user_id,email,password_hash,enabled)
    SELECT u.id,u.email,$2,true FROM shops sh JOIN sellers se ON se.id=sh.seller_id JOIN users u ON u.id=se.user_id WHERE sh.id=$1`,
    [credit.shop_id,"$pbkdf2-sha256$i=600000$"+"a".repeat(32)+"$"+"b".repeat(64)]);
  await exec(`INSERT INTO velnox_seller_qa.sessions(token_hash,user_id,credential_version,expires_at)
    SELECT $2,se.user_id,1,now()+interval '10 minutes' FROM shops sh JOIN sellers se ON se.id=sh.seller_id WHERE sh.id=$1`,[credit.shop_id,token]);
  const {rows} = await exec("SELECT velnox_seller_qa.sandbox_balance($1,$2) AS balance",[marker,token]);
  assert.deepEqual(rows[0].balance,{currency:"THB",testOnly:true,totalSatang:credit.credit});
  balances.push(rows[0].balance.totalSatang);
 }
 assert.notEqual(balances[0],balances[1]);
 assert.equal((await exec("SELECT velnox_seller_qa.sandbox_balance($1,$2) AS balance",[marker,"9".repeat(64)])).rows[0].balance,null);
 assert.equal((await exec("SELECT count(*)::int n FROM payments WHERE status='succeeded' AND metadata->>'testOnly'='true'")).rows[0].n,2);
 assert.equal((await exec("SELECT count(*)::int n FROM seller_settlements")).rows[0].n,0);
 await checkout.applyVerifiedEvent({...evt,eventId:"evt_late_failure",type:"checkout.session.async_payment_failed",paymentStatus:"unpaid"});
 assert((await stocks()).rows.every((r:any)=>r.total_quantity===9&&r.reserved_quantity===0));
 // A second explicit order and verified provider expiry releases its own stock only.
 await exec("INSERT INTO cart_items(id,cart_id,product_id,variant_id,quantity) VALUES($1,$2,$3,$4,1),($5,$2,$6,NULL,1)",[i1,cart,p1,variant,i2,p2]);
 const quote2=await service.quote(buyer,chosen),batch2=await checkout.prepare(buyer,quote2.quoteId!);
 const session2={...session,sessionId:"cs_test_second123"};await checkout.attachSession(buyer,batch2.id,session2);
 const expire:VerifiedSandboxEvent={...evt,eventId:"evt_expiry",type:"checkout.session.expired",batchId:batch2.id,sessionId:session2.sessionId,paymentStatus:"unpaid",paymentIntentId:null};
 await checkout.applyVerifiedEvent(expire);await checkout.applyVerifiedEvent(expire);
 assert((await stocks()).rows.every((r:any)=>r.total_quantity===9&&r.reserved_quantity===0));
 assert.equal((await exec("SELECT count(*)::int n FROM orders WHERE status='cancelled' AND payment_status='failed'")).rows[0].n,2);
 await assert.rejects(checkout.applyVerifiedEvent({...evt,eventId:"evt_paid_after_expiry",batchId:batch2.id,sessionId:session2.sessionId}),{code:"RECONCILIATION_REQUIRED"});
 // Buy-now never consumes any unrelated cart item.
 const buyQuote=await service.quote(buyer,{addressId:address,buyNow:{productId:p1,variantId:variant,quantity:1},selections:[{shopId:a,offerId:a1}]});
 const buyBatch=await checkout.prepare(buyer,buyQuote.quoteId!);
 assert.deepEqual((await exec("SELECT id FROM cart_items")).rows,[{id:extra}]);
 const buySession={...session,sessionId:"cs_test_buyNow123"};await checkout.attachSession(buyer,buyBatch.id,buySession);
 await checkout.applyVerifiedEvent({...expire,eventId:"evt_buynow_expire",batchId:buyBatch.id,sessionId:buySession.sessionId,amountSatang:buyBatch.amountSatang});
 assert((await stocks()).rows.every((r:any)=>r.total_quantity===9&&r.reserved_quantity===0));
 assert.equal((await exec("SELECT count(*)::int n FROM sandbox_seller_credits")).rows[0].n,2);
 // Payment-only sandbox: real product, actual canonical shipping offer, real order
 // and stock; provider event deliberately injected only in this disposable cluster.
 const actualOffer=id();
 await exec("INSERT INTO platform_delivery_offers(id,shop_id,carrier_code,service_code,carrier_name,service_name,postal_prefix,fee_satang,min_days,max_days,valid_until,active,is_test) VALUES($1,$2,'canonical','standard','Configured carrier','Standard','10',4500,2,4,now()+interval '1 day',true,false)",[actualOffer,a]);
 const primaryShipping=new BuyerShippingService(db,false),primaryCheckout=new SandboxCheckoutService(db,"primary");
 const primaryQuote=await primaryShipping.quote(buyer,{addressId:address,buyNow:{productId:p1,quantity:1},selections:[{shopId:a,offerId:actualOffer}]});
 assert.equal(primaryQuote.testOnly,false);assert.equal(primaryQuote.total,"145.00");assert(primaryQuote.quoteId);
 await assert.rejects(checkout.prepare(buyer,primaryQuote.quoteId!),{code:"QUOTE_INVALID"});
 const primaryBatch=await primaryCheckout.prepare(buyer,primaryQuote.quoteId!);
 const primarySession={...session,sessionId:"cs_test_primaryPayment1"};
 await primaryCheckout.attachSession(buyer,primaryBatch.id,primarySession);
 const primaryOrder=(await exec("SELECT o.id,o.order_number,o.payment_environment,o.user_id,o.shop_id FROM orders o JOIN sandbox_checkout_batch_orders b ON b.order_id=o.id WHERE b.batch_id=$1",[primaryBatch.id])).rows[0];
 assert(primaryOrder.order_number.startsWith("VL-"));assert.equal(primaryOrder.payment_environment,"stripe_sandbox");assert.equal(primaryOrder.user_id,buyer);assert.equal(primaryOrder.shop_id,a);
 assert.equal((await exec("SELECT offer_id FROM order_buyer_delivery WHERE order_id=$1",[primaryOrder.id])).rows[0].offer_id,actualOffer);
 await primaryCheckout.applyVerifiedEvent({...evt,batchId:primaryBatch.id,sessionId:primarySession.sessionId,amountSatang:primaryBatch.amountSatang,eventId:"evt_primary_paid",paymentIntentId:"pi_primary_sandbox"});
 assert.equal((await exec("SELECT total_quantity FROM products WHERE id=$1",[p1])).rows[0].total_quantity,8);
 assert.equal((await exec("SELECT credited_satang::text n FROM sandbox_seller_credits WHERE order_id=$1",[primaryOrder.id])).rows[0].n,"10000");
 await assert.rejects(exec("UPDATE orders SET payment_environment='live' WHERE id=$1",[primaryOrder.id]),{code:"23514"});
 await assert.rejects(exec("UPDATE orders SET status='shipped' WHERE id=$1",[primaryOrder.id]),{code:"23514"});
 await assert.rejects(exec("INSERT INTO seller_settlements(seller_id,shop_id,order_id,gross_amount,platform_fee,net_amount) SELECT seller_id,id,$2,10000,0,10000 FROM shops WHERE id=$1",[a,primaryOrder.id]),{code:"23514"});
 assert.equal((await exec("SELECT count(*)::int n FROM seller_settlements")).rows[0].n,0);
 assert.equal((await routeRequest("/web/status","GET",cookie,undefined,{...bindings,AUTH_PRIMARY_MARKETPLACE_ENABLED:"1"})).status,503);
 console.log("PASS payment-only sandbox: canonical order, actual configured delivery, canonical stock, simulated credit; no settlement, dispatch or mode conversion.");
 console.log("PASS Sandbox checkout PostgreSQL: exact two-shop amounts, owner/quote scope, concurrent retry one batch, order-linked variant reservations, signed-event adapter inputs, pending async stock hold, atomic rollback on stock mismatch, successful duplicate race once, variant debit, late failure harmless, verified expiry releases, paid-after-expiry rejected, only selected cart consumed, exact simulated seller credit with no real settlement.");
}finally{await pool.end();}
