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
 console.log("PASS Sandbox checkout PostgreSQL: exact two-shop amounts, owner/quote scope, concurrent retry one batch, order-linked variant reservations, signed-event adapter inputs, pending async stock hold, atomic rollback on stock mismatch, successful duplicate race once, variant debit, late failure harmless, verified expiry releases, paid-after-expiry rejected, only selected cart consumed, exact simulated seller credit with no real settlement.");
}finally{await pool.end();}
