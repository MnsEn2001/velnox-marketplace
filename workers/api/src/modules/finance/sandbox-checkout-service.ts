import type {IDatabaseClient} from "../../core/database/db-client.js";
import {BuyerShippingService,BuyerShippingError} from "../shipping/buyer-shipping.js";
import {SandboxCheckoutError,type SandboxBatch,type SandboxSession,type VerifiedSandboxEvent} from "./stripe-sandbox-gateway.js";

type BatchRow={id:string;user_id:string;quote_id:string;amount_satang:string|number;currency:"THB";status:string;expires_at:Date|string;stripe_session_id:string|null;stripe_payment_intent_id:string|null;is_test:boolean};
type Reservation={id:string;order_id:string;product_id:string;variant_id:string|null;quantity:number};
const fail=(code:string,message:string,status=409):never=>{throw new SandboxCheckoutError(status,code,message);};
const money=(value:string|null):string=>{
 if(!value||!/^\d+\.\d{2}$/.test(value))throw Error("Unexpected server quote price");
 return value.replace(".","");
};
const asBatch=(r:BatchRow):SandboxBatch=>{
 if(r.currency!=="THB"||!r.is_test)throw Error("Unexpected sandbox batch");
 const amountSatang=Number(r.amount_satang);
 if(!Number.isSafeInteger(amountSatang)||amountSatang<=0||amountSatang>99999999)throw Error("Unexpected sandbox batch amount");
 return {id:r.id,amountSatang,currency:"THB",expiresAt:new Date(r.expires_at).toISOString(),testOnly:true};
};

/** Uses canonical marketplace orders, items and stock. Only payment is simulated.
 * Legacy QA uses isolated delivery offers; primary mode requires configured rates.
 * Do not wire to public routes until primary payment-environment migration is applied.
 */
export class SandboxCheckoutService {
 private readonly shipping:BuyerShippingService;
 constructor(private readonly db:IDatabaseClient,private readonly mode:"legacy-qa"|"primary"="legacy-qa"){this.shipping=new BuyerShippingService(db,mode==="legacy-qa");}
 private async lookup(userId:string,quoteId:string){
  return (await this.db.query<BatchRow>("SELECT * FROM sandbox_checkout_batches WHERE user_id=$1 AND quote_id=$2 AND is_test AND EXISTS(SELECT 1 FROM buyer_shipping_quotes q WHERE q.id=sandbox_checkout_batches.quote_id AND q.is_test=$3 AND coalesce(q.breakdown->>'contract','')<>'primary_checkout_v1')",[userId,quoteId,this.mode==="legacy-qa"])).rows[0];
 }
 async prepare(userId:string,quoteId:string):Promise<SandboxBatch>{
  const marker=(await this.db.query<{contract:string|null}>("SELECT breakdown->>'contract' AS contract FROM buyer_shipping_quotes WHERE id=$1 AND user_id=$2",[quoteId,userId])).rows[0];
  if(marker?.contract==="primary_checkout_v1")fail("QUOTE_INVALID","Use primary checkout.");
  const existing=await this.lookup(userId,quoteId);
  if(existing)return asBatch(existing);
  try{
   return await this.shipping.redeem(userId,quoteId,async(tx,quote,rows,address)=>{
    // The quote is owner-scoped; separately check the fresh account role and active status.
    const buyer=(await tx.query("SELECT id FROM users WHERE id=$1 AND role='customer' AND status='active' FOR SHARE",[userId])).rows[0];
    if(!buyer)fail("BUYER_REQUIRED","An active buyer is required.",403);
    if(quote.testOnly!==(this.mode==="legacy-qa")||!quote.total)throw Error("Complete matching delivery quote required");
    const amount=money(quote.total),n=Number(amount);
    if(!Number.isSafeInteger(n)||n<=0||n>99999999)fail("INVALID_TOTAL","Sandbox order amount outside supported range.");
    // Stripe Checkout accepts expires_at between 30 minutes and 24 hours.
    // No timer releases a bound reservation while Stripe might still complete it.
    // Terminal, verified provider events are the only release path here.
    const batch=(await tx.query<BatchRow>(`INSERT INTO sandbox_checkout_batches(quote_id,user_id,amount_satang,expires_at)
      VALUES($1,$2,$3,date_trunc('second',now())+INTERVAL '45 minutes') RETURNING *`,[quoteId,userId,amount])).rows[0]!;
    const orders:Array<{orderId:string;shopId:string}>=[];
    for(const shop of quote.shops){
      const source=rows.filter(line=>line.shop_id===shop.shopId);
      if(!source.length)throw Error("Missing order lines");
      const snapshot=Object.fromEntries(["recipient_name","phone","line1","line2","subdistrict","district","city","state","postal_code","country"].map(k=>[k,address[k]??null]));
      const order=(await tx.query<{id:string}>(`INSERT INTO orders(order_number,user_id,shop_id,total_amount,shipping_fee,discount_amount,shipping_address,payment_method,currency,payment_environment)
         VALUES($1,$2,$3,$4,$5,$6,$7,'stripe','THB','stripe_sandbox') RETURNING id`,
        [(this.mode==="primary"?"VL-":"TEST-")+crypto.randomUUID(),userId,shop.shopId,money(shop.total),money(shop.shippingFee),money(shop.discount),JSON.stringify(snapshot)])).rows[0]!;
      await tx.query("INSERT INTO sandbox_checkout_batch_orders(batch_id,order_id) VALUES($1,$2)",[batch.id,order.id]);
      // Existing payments.payment_intent_id is unique; a single hosted session
      // covers several orders. Provider reference belongs to the parent batch.
      await tx.query(`INSERT INTO payments(order_id,user_id,payment_method,amount,currency,idempotency_key,metadata)
        VALUES($1,$2,'stripe',$3,'THB',$4,$5)`,[order.id,userId,money(shop.total),"sandbox-checkout-order-"+order.id,JSON.stringify({sandboxCheckoutBatchId:batch.id,testOnly:true})]);
      for(const line of source){
       await tx.query(`INSERT INTO order_items(order_id,product_id,variant_id,product_name,unit_price,quantity,subtotal)
          VALUES($1,$2,$3,$4,$5,$6,$7)`,[order.id,line.product_id,line.variant_id,line.title,String(line.price_satang),line.quantity,String(BigInt(line.price_satang)*BigInt(line.quantity))]);
       // BuyerShippingService holds product/variant locks; repeat the availability predicate in UPDATE.
       const updated=await tx.query(`UPDATE products SET reserved_quantity=reserved_quantity+$1,updated_at=NOW()
          WHERE id=$2 AND total_quantity-reserved_quantity >= $1 RETURNING id`,[line.quantity,line.product_id]);
       if(updated.rows.length!==1)fail("STOCK_UNAVAILABLE","Requested quantity is out of stock.");
       await tx.query(`INSERT INTO inventory_reservations(product_id,variant_id,order_id,quantity,expires_at)
         VALUES($1,$2,$3,$4,$5)`,[line.product_id,line.variant_id,order.id,line.quantity,batch.expires_at]);
      }
      orders.push({orderId:order.id,shopId:shop.shopId});
    }
    // Consume only the selected, locked, buyer-owned cart lines atomically.
    // Buy-now is a product selection, never an instruction to edit a cart.
    // The quote's stored request is the source of truth, not the caller's body.
    const q=(await tx.query<{request:{buyNow?:unknown}}>("SELECT breakdown->'request' AS request FROM buyer_shipping_quotes WHERE id=$1 AND user_id=$2",[quoteId,userId])).rows[0];
    if(!q?.request)throw Error("Quote request missing");
    if(!q.request.buyNow){
     const removed=await tx.query(`DELETE FROM cart_items ci USING carts c WHERE ci.cart_id=c.id
       AND c.user_id=$1 AND ci.id=ANY($2::uuid[]) RETURNING ci.id`,[userId,rows.map(r=>r.id)]);
     if(removed.rows.length!==rows.length)fail("CART_CHANGED","Cart selection changed.");
    }
    return {value:asBatch(batch),orders};
   });
  }catch(err){
   // Ambiguous retry / simultaneous tab for the SAME quote resumes its batch,
   // not a second Stripe session, order or stock reservation.
   if(err instanceof BuyerShippingError&&err.code==="QUOTE_INVALID"){
    const previous=await this.lookup(userId,quoteId);
    if(previous)return asBatch(previous);
   }
   throw err;
  }
 }
 /** Attach only the response from StripeSandboxClient, never a browser session ID.
  * Future route should retry the same provider key/batch if result delivery is ambiguous.
  */
 async attachSession(userId:string,batchId:string,session:SandboxSession):Promise<void>{
  if(!/^cs_test_[A-Za-z0-9_]+$/.test(session.sessionId))fail("SESSION_INVALID","Sandbox session required.");
  await this.db.transaction(async tx=>{
   const b=(await tx.query<BatchRow>("SELECT * FROM sandbox_checkout_batches WHERE user_id=$1 AND id=$2 AND is_test AND EXISTS(SELECT 1 FROM buyer_shipping_quotes q WHERE q.id=sandbox_checkout_batches.quote_id AND q.is_test=$3 AND coalesce(q.breakdown->>'contract','')<>'primary_checkout_v1') FOR UPDATE",[userId,batchId,this.mode==="legacy-qa"])).rows[0];
   if(!b)fail("BATCH_NOT_FOUND","Checkout not found.",404);
   if(b.stripe_session_id===session.sessionId)return;
   if(b.status!=="reserved"||b.stripe_session_id!==null)fail("SESSION_CONFLICT","Checkout already has a session.");
   await tx.query("UPDATE sandbox_checkout_batches SET stripe_session_id=$2,status='open',updated_at=NOW() WHERE id=$1",[batchId,session.sessionId]);
  });
 }
 /** Ownership-scoped status, independent of the redirect query string. */
 async status(userId:string,batchId:string){
  const b=(await this.db.query<BatchRow>("SELECT * FROM sandbox_checkout_batches WHERE user_id=$1 AND id=$2 AND is_test AND EXISTS(SELECT 1 FROM buyer_shipping_quotes q WHERE q.id=sandbox_checkout_batches.quote_id AND q.is_test=$3 AND coalesce(q.breakdown->>'contract','')<>'primary_checkout_v1')",[userId,batchId,this.mode==="legacy-qa"])).rows[0];
  return b?{...asBatch(b),status:b.status}:null;
 }

 /** Caller MUST construct event via verifySandboxWebhook. No remote calls, charge,
  * payout or physical fulfillment inside the transaction. Stripe Sandbox state only.
  */
 async applyVerifiedEvent(event:VerifiedSandboxEvent):Promise<"duplicate"|"recorded">{
  return this.db.transaction(async tx=>{
   const batch=(await tx.query<BatchRow>(`SELECT * FROM sandbox_checkout_batches WHERE id=$1 AND is_test AND EXISTS(SELECT 1 FROM buyer_shipping_quotes q WHERE q.id=sandbox_checkout_batches.quote_id AND q.is_test=$2 AND coalesce(q.breakdown->>'contract','')<>'primary_checkout_v1') FOR UPDATE`,[event.batchId,this.mode==="legacy-qa"])).rows[0];
   if(!batch||batch.stripe_session_id!==event.sessionId||batch.currency!==event.currency||Number(batch.amount_satang)!==event.amountSatang)
    fail("EVENT_MISMATCH","No matched sandbox checkout.");
   const receipt=await tx.query(`INSERT INTO sandbox_checkout_events(event_id,batch_id,event_type,stripe_session_id)
      VALUES($1,$2,$3,$4) ON CONFLICT(event_id) DO NOTHING RETURNING event_id`,[event.eventId,batch.id,event.type,event.sessionId]);
   if(!receipt.rows.length){
    const old=await tx.query<{batch_id:string;event_type:string;stripe_session_id:string}>("SELECT batch_id,event_type,stripe_session_id FROM sandbox_checkout_events WHERE event_id=$1",[event.eventId]);
    if(old.rows[0]?.batch_id!==batch.id||old.rows[0]?.event_type!==event.type||old.rows[0]?.stripe_session_id!==event.sessionId)fail("EVENT_MISMATCH","Webhook receipt mismatch.");
    return "duplicate";
   }
   if(batch.status==="paid"){
     if(event.paymentStatus==="paid"&&event.paymentIntentId!==batch.stripe_payment_intent_id)fail("EVENT_MISMATCH","Paid intent mismatch.");
     // Later out-of-order failure/expiry must not reverse paid stock or orders.
     return "recorded";
   }
   if(batch.status==="failed"||batch.status==="expired"){
     if(event.paymentStatus==="paid")fail("RECONCILIATION_REQUIRED","Sandbox payment arrived after reservation was released.");
     return "recorded";
   }
   if(event.paymentStatus==="unpaid"&&event.type==="checkout.session.completed"){
    await tx.query("UPDATE sandbox_checkout_batches SET status='processing',updated_at=NOW() WHERE id=$1",[batch.id]);return "recorded";
   }
   const commit=event.paymentStatus==="paid";
   if(!commit&&!["checkout.session.expired","checkout.session.async_payment_failed"].includes(event.type))fail("EVENT_MISMATCH","Unexpected event state.");
   if(commit&&!event.paymentIntentId)fail("EVENT_MISMATCH","Payment intent required.");
   // Lock and reconcile all order/payment lines before transitioning anything.
   const orderRows=await tx.query<{id:string;amount:string;status:string;payment_status:string}>(`SELECT o.id,o.total_amount::text AS amount,o.status,o.payment_status FROM sandbox_checkout_batch_orders bo
      JOIN orders o ON o.id=bo.order_id WHERE bo.batch_id=$1 AND o.user_id=$2 AND o.payment_environment='stripe_sandbox' ORDER BY o.id FOR UPDATE OF o`,[batch.id,batch.user_id]);
   if(!orderRows.rows.length||orderRows.rows.some(o=>o.status!=="pending_payment"||o.payment_status!=="unpaid")||
     orderRows.rows.reduce((sum,o)=>sum+BigInt(o.amount),0n)!==BigInt(batch.amount_satang))fail("ORDER_MISMATCH","Order reconciliation failed.");
   const orderIds=orderRows.rows.map(o=>o.id);
   const payRows=await tx.query<{id:string;order_id:string;amount:string}>(`SELECT id,order_id,amount::text FROM payments WHERE order_id=ANY($1::uuid[])
      AND user_id=$2 AND payment_method='stripe' AND currency='THB' AND status='pending'
      AND metadata->>'sandboxCheckoutBatchId'=$3 AND metadata->>'testOnly'='true' ORDER BY id FOR UPDATE`,[orderIds,batch.user_id,batch.id]);
   if(payRows.rows.length!==orderIds.length||orderRows.rows.some(o=>payRows.rows.filter(p=>p.order_id===o.id&&p.amount===o.amount).length!==1))
    fail("PAYMENT_MISMATCH","Order payment reconciliation failed.");
   const reserved=await tx.query<Reservation>(`SELECT id,order_id,product_id,variant_id,quantity FROM inventory_reservations
      WHERE order_id=ANY($1::uuid[]) AND status='reserved' ORDER BY id FOR UPDATE`,[orderIds]);
   const expected=await tx.query<Reservation>(`SELECT id,order_id,product_id,variant_id,quantity FROM order_items WHERE order_id=ANY($1::uuid[])`,[orderIds]);
   function groups(rows:Reservation[]){const m=new Map<string,number>();for(const r of rows){const key=JSON.stringify([r.order_id,r.product_id,r.variant_id]);m.set(key,(m.get(key)??0)+r.quantity);}return [...m.entries()].sort((a,b)=>a[0].localeCompare(b[0]));}
   if(!reserved.rows.length||JSON.stringify(groups(reserved.rows))!==JSON.stringify(groups(expected.rows)))fail("STOCK_MISMATCH","Order stock reconciliation failed.");
   const products=new Map<string,number>(),variants=new Map<string,{product:string;quantity:number}>();
   for(const r of reserved.rows){
    products.set(r.product_id,(products.get(r.product_id)??0)+r.quantity);
    if(r.variant_id){const v=variants.get(r.variant_id);if(v&&v.product!==r.product_id)throw Error("Variant product mismatch");variants.set(r.variant_id,{product:r.product_id,quantity:(v?.quantity??0)+r.quantity});}
   }
   for(const [product,quantity] of [...products.entries()].sort((a,b)=>a[0].localeCompare(b[0]))){
    const result=await tx.query(`UPDATE products SET reserved_quantity=reserved_quantity-$1,total_quantity=total_quantity-$2,updated_at=NOW()
       WHERE id=$3 AND reserved_quantity >= $1 AND total_quantity >= $2 RETURNING id`,[quantity,commit?quantity:0,product]);
    if(result.rows.length!==1)fail("STOCK_MISMATCH","Product stock changed.");
   }
   if(commit)for(const [variant,v] of [...variants.entries()].sort((a,b)=>a[0].localeCompare(b[0]))){
    const result=await tx.query("UPDATE product_variants SET stock=stock-$1 WHERE id=$2 AND product_id=$3 AND stock >= $1 RETURNING id",[v.quantity,variant,v.product]);
    if(result.rows.length!==1)fail("STOCK_MISMATCH","Product option stock changed.");
   }
   const stock=await tx.query("UPDATE inventory_reservations SET status=$1 WHERE id=ANY($2::uuid[]) AND status='reserved' RETURNING id",[commit?"committed":"released",reserved.rows.map(r=>r.id)]);
   if(stock.rows.length!==reserved.rows.length)fail("STOCK_MISMATCH","Reservation transition changed.");
   const orders=await tx.query(`UPDATE orders SET status=$1,payment_status=$2,paid_at=CASE WHEN $2='paid' THEN now() ELSE NULL END,
      cancelled_at=CASE WHEN $1='cancelled' THEN now() ELSE NULL END,cancellation_reason=CASE WHEN $1='cancelled' THEN 'Sandbox Checkout terminated' ELSE NULL END,updated_at=NOW()
      WHERE id=ANY($3::uuid[]) AND status='pending_payment' AND payment_status='unpaid' RETURNING id`,[commit?"paid":"cancelled",commit?"paid":"failed",orderIds]);
   if(orders.rows.length!==orderIds.length)fail("ORDER_MISMATCH","Order state changed.");
   const pays=await tx.query("UPDATE payments SET status=$1,updated_at=NOW() WHERE id=ANY($2::uuid[]) AND status='pending' RETURNING id",[commit?"succeeded":"failed",payRows.rows.map(p=>p.id)]);
   if(pays.rows.length!==payRows.rows.length)fail("PAYMENT_MISMATCH","Payment state changed.");
   if(commit){
    // Credit only the verified paid sandbox merchandise after allocated rounding/discount.
    // The buyer-selected carrier fee is excluded and no real balance is touched.
    const credits=await tx.query(`INSERT INTO public.sandbox_seller_credits(batch_id,order_id,shop_id,credited_satang)
      SELECT bo.batch_id,o.id,o.shop_id,GREATEST(0,o.total_amount-o.shipping_fee)
      FROM public.sandbox_checkout_batch_orders bo JOIN public.orders o ON o.id=bo.order_id
      WHERE bo.batch_id=$1 AND o.id=ANY($2::uuid[]) AND o.payment_status='paid' AND o.currency='THB'`,[batch.id,orderIds]);
    if(credits.rowCount!==orderIds.length)fail("PAYMENT_MISMATCH","Sandbox seller credit reconciliation failed.");
   }
   await tx.query("UPDATE sandbox_checkout_batches SET status=$1,stripe_payment_intent_id=$2,updated_at=NOW() WHERE id=$3",[commit?"paid":event.type==="checkout.session.expired"?"expired":"failed",commit?event.paymentIntentId:null,batch.id]);
   return "recorded";
  });
 }
}
