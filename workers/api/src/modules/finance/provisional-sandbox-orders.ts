import type {IDatabaseClient} from "../../core/database/db-client.js";
import {hashToken} from "../../core/security/password.js";
import {ProvisionalSandboxBoundary} from "./provisional-sandbox-boundary.js";
import {SandboxCheckoutError,verifySandboxWebhook,type StripeSandboxClient,type SandboxBatch,type VerifiedSandboxEvent} from "./stripe-sandbox-gateway.js";

type SessionAccess={token:string;surface:"web"|"mobile";sandbox:true};
type Access=SessionAccess&{productId:string;quantity:number};
type Selection={postalCode:string;rateId:string};
type Quote={id:string;lease_id:string;cart_revision:string;product_id:string;shop_id:string;quantity:number;unit_satang:number;
  rate_id:string;postal_code:string;carrier_label:string;service_label:string;shipping_satang:number;amount_satang:number;expired:boolean};
type Order={id:string;quote_id:string;lease_id:string;stripe_session_id:string|null;stripe_payment_intent_id:string|null;
 status:"reserved"|"open"|"processing"|"paid"|"expired"|"failed";expires_at:Date|string};
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const SESSION=/^cs_test_[A-Za-z0-9_]+$/;
const error=(code:string,status=409)=>new SandboxCheckoutError(status,code,"Provisional Sandbox checkout could not be completed.");
const formatBatch=(o:Order,q:Quote):SandboxBatch=>({id:o.id,amountSatang:q.amount_satang,currency:"THB",testOnly:true,expiresAt:new Date(o.expires_at).toISOString()});

export class ProvisionalSandboxOrders {
 constructor(private readonly db:IDatabaseClient,private readonly eligibility:ProvisionalSandboxBoundary,
   private readonly stripe:StripeSandboxClient,private readonly webhookSecret:string,private readonly stripeAccount?:string,
   private readonly recordCredit?:(tx:IDatabaseClient,event:VerifiedSandboxEvent)=>Promise<void>) {}

 private async principal(a:Access) {
   // Explicit projection prevents callers supplying a lease, price or shop ID.
   return this.eligibility.eligibility(a.token,a.surface,{sandbox:a.sandbox,productId:a.productId,quantity:a.quantity});
 }
 private async recheck(tx:IDatabaseClient,a:SessionAccess|Access,lease:string,stockRequired=true) {
   const digest=await hashToken(a.token);
   if(stockRequired){
     if(!("productId" in a))throw error("INVALID_INPUT",400);
     const r=await tx.query<{lease_id:string;shop_id:string;price_satang:string}>(
       "SELECT lease_id,shop_id,price_satang FROM velnox_sandbox.eligible_checkout($1,$2,$3,$4)",
       [digest,a.surface,a.productId,a.quantity]);
     if(!r.rows[0]||r.rows[0].lease_id!==lease)throw error("SANDBOX_UNAVAILABLE");
     return r.rows[0];
   }
   const r=await tx.query("SELECT 1 FROM velnox_sandbox.current_checkout_lease($1,$2) WHERE lease_id=$3",[digest,a.surface,lease]);
   if(r.rows.length!==1)throw error("PROVISIONAL_SESSION_REQUIRED",401);
 }
 async putCart(a:Access){
   const p=await this.principal(a);
   return this.db.transaction(async tx=>{
     await this.recheck(tx,a,p.leaseId);
     const r=await tx.query<{revision:string}>(`INSERT INTO velnox_sandbox.cart_lines AS c(lease_id,product_id,quantity)
       VALUES($1,$2,$3) ON CONFLICT(lease_id) DO UPDATE SET product_id=excluded.product_id,quantity=excluded.quantity,
       revision=CASE WHEN (c.product_id,c.quantity) IS DISTINCT FROM (excluded.product_id,excluded.quantity)
       THEN gen_random_uuid() ELSE c.revision END RETURNING revision`,[p.leaseId,p.productId,p.quantity]);
     return {revision:r.rows[0]!.revision,testOnly:true};
   });
 }
 async deliveryChoices(a:Access,postalCode:string){
   if(typeof postalCode!=="string"||!/^\d{5}$/.test(postalCode))throw error("INVALID_POSTCODE",400);
   const p=await this.principal(a);
   const r=await this.db.query<{id:string;carrier_label:string;service_label:string;fee_satang:number}>(`SELECT id,carrier_label,service_label,fee_satang
      FROM velnox_sandbox.delivery_rates WHERE shop_id=$1 AND enabled AND starts_with($2,postal_prefix) ORDER BY fee_satang,id LIMIT 30`,[p.shopId,postalCode]);
   return {testOnly:true,offers:r.rows.map(x=>({id:x.id,carrier:x.carrier_label,service:x.service_label,feeSatang:x.fee_satang}))};
 }
 async quote(a:Access,selection:Selection){
   if(typeof selection.postalCode!=="string"||!/^\d{5}$/.test(selection.postalCode)||
      typeof selection.rateId!=="string"||!UUID.test(selection.rateId))throw error("INVALID_DELIVERY",400);
   const p=await this.principal(a);
   return this.db.transaction(async tx=>{
     const current=await this.recheck(tx,a,p.leaseId);
     const q=await tx.query<Quote>(`INSERT INTO velnox_sandbox.checkout_quotes(lease_id,cart_revision,product_id,shop_id,
       quantity,unit_satang,rate_id,postal_code,carrier_label,service_label,shipping_satang,amount_satang)
       SELECT c.lease_id,c.revision,c.product_id,d.shop_id,c.quantity,$4::integer,d.id,$5,d.carrier_label,d.service_label,d.fee_satang,
           (($4::integer::bigint*c.quantity+d.fee_satang)/100)*100
       FROM velnox_sandbox.cart_lines c JOIN velnox_sandbox.delivery_rates d ON d.id=$6 AND d.shop_id=$7 AND d.enabled
       WHERE c.lease_id=$1 AND c.product_id=$2 AND c.quantity=$3 AND starts_with($5,d.postal_prefix)
       AND (($4::integer::bigint*c.quantity+d.fee_satang)/100)*100 BETWEEN 100 AND 99999999 RETURNING *`,
       [p.leaseId,p.productId,p.quantity,Number(current!.price_satang),selection.postalCode,selection.rateId,current!.shop_id]);
     const row=q.rows[0];if(!row)throw error("SANDBOX_QUOTE_INVALID");
     return {quoteId:row.id,currency:"THB",testOnly:true,amountSatang:row.amount_satang,shippingSatang:row.shipping_satang,
       carrier:row.carrier_label,service:row.service_label};
   });
 }
 async start(a:SessionAccess,quoteId:string) {
   if(typeof quoteId!=="string"||!UUID.test(quoteId))throw error("INVALID_QUOTE",400);
   // More than one request may retry a provider creation, but always for the
   // exact persisted batch and Stripe idempotency key.
   const lease=await this.eligibility.liveLease(a.token,a.surface,a.sandbox);
   const {order,q}=await this.db.transaction(async tx=>{
     const locked=await tx.query<{ok:boolean}>("SELECT velnox_sandbox.lock_checkout_quote($1,$2) AS ok",[quoteId,lease]);
     if(!locked.rows[0]?.ok)throw error("SANDBOX_QUOTE_INVALID");
     const quoted=await tx.query<Quote>(`SELECT *,expires_at<=statement_timestamp() AS expired FROM velnox_sandbox.checkout_quotes
        WHERE id=$1 AND lease_id=$2`,[quoteId,lease]);
     const q=quoted.rows[0];if(!q)throw error("QUOTE_NOT_FOUND",404);
     const scoped={...a,productId:q.product_id,quantity:q.quantity};
     const existing=await tx.query<Order>("SELECT * FROM velnox_sandbox.checkout_orders WHERE quote_id=$1 FOR UPDATE",[q.id]);
     const order=existing.rows[0];
     if(order){
       await this.recheck(tx,a,lease,false);
       if(order.status!=="open"&&order.status!=="reserved")throw error("SANDBOX_ORDER_TERMINAL");
       return {order,q};
     }
     if(q.expired)throw error("QUOTE_EXPIRED");
     await tx.query("SELECT product_id FROM velnox_sandbox.product_test_inventory WHERE product_id=$1 FOR UPDATE",[q.product_id]);
     const current=await this.recheck(tx,scoped,lease);
     if(Number(current!.price_satang)!==q.unit_satang||current!.shop_id!==q.shop_id)throw error("QUOTE_CHANGED");
     const cart=await tx.query("SELECT 1 FROM velnox_sandbox.cart_lines WHERE lease_id=$1 AND revision=$2 FOR UPDATE",[lease,q.cart_revision]);
     const rate=await tx.query<{ok:boolean}>("SELECT velnox_sandbox.lock_checkout_rate($1,$2,$3,$4,$5,$6) AS ok",
       [q.rate_id,q.shop_id,q.postal_code,q.shipping_satang,q.carrier_label,q.service_label]);
     if(cart.rows.length!==1||!rate.rows[0]?.ok)throw error("QUOTE_CHANGED");
     const held=await tx.query("UPDATE velnox_sandbox.product_test_inventory SET test_units=test_units-$2 WHERE product_id=$1 AND enabled AND test_units>=$2",[q.product_id,q.quantity]);
     if(held.rowCount!==1)throw error("TEST_STOCK_CHANGED");
     const created=await tx.query<Order>("INSERT INTO velnox_sandbox.checkout_orders(quote_id,lease_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING *",[q.id,lease]);
     if(!created.rows[0])throw error("SANDBOX_HOLD_EXISTS");
     return {order:created.rows[0],q};
   });
   const session=await this.stripe.createCheckoutSession(formatBatch(order,q));
   if(!SESSION.test(session.sessionId))throw error("STRIPE_RESPONSE_INVALID",503);
   await this.db.transaction(async tx=>{
     await this.recheck(tx,a,lease,false);
     const attached=await tx.query(`UPDATE velnox_sandbox.checkout_orders SET status='open',stripe_session_id=$3
       WHERE id=$1 AND lease_id=$2 AND (status='reserved' OR (status='open' AND stripe_session_id=$3))`,
       [order.id,lease,session.sessionId]);
     if(attached.rowCount!==1)throw error("STRIPE_SESSION_BIND_FAILED");
   });
   return {testOnly:true,orderId:order.id,checkoutUrl:session.url};
 }
 async status(a:SessionAccess,orderId:string){
   if(typeof orderId!=="string"||!UUID.test(orderId))throw error("INVALID_ORDER",400);
   const lease=await this.eligibility.liveLease(a.token,a.surface,a.sandbox);
   const {rows:[row]}=await this.db.query<{status:Order["status"];amount_satang:number;shipping_satang:number;carrier_label:string;service_label:string}>(
      `SELECT o.status,q.amount_satang,q.shipping_satang,q.carrier_label,q.service_label
       FROM velnox_sandbox.checkout_orders o JOIN velnox_sandbox.checkout_quotes q ON q.id=o.quote_id
       WHERE o.lease_id=$1 AND o.id=$2 AND q.lease_id=o.lease_id`,[lease,orderId]);
   if(!row)throw error("ORDER_NOT_FOUND",404);
   return {testOnly:true,currency:"THB",status:row.status,amountSatang:row.amount_satang,
     shippingSatang:row.shipping_satang,carrier:row.carrier_label,service:row.service_label};
 }
 async webhook(raw:string,signature:string|undefined) {
   const e=await verifySandboxWebhook(raw,signature,this.webhookSecret);
   if(!e)return "ignored";
   const envelope = JSON.parse(raw) as {account?:unknown};
   if(envelope.account!==undefined&&envelope.account!==this.stripeAccount)throw error("STRIPE_ACCOUNT_MISMATCH",400);
   return this.db.transaction(async tx=>{
     const order=(await tx.query<Order>("SELECT * FROM velnox_sandbox.checkout_orders WHERE id=$1 AND stripe_session_id=$2 FOR UPDATE",[e.batchId,e.sessionId])).rows[0];
     if(!order)throw error("STRIPE_SESSION_NOT_BOUND");
     const q=(await tx.query<Quote>("SELECT * FROM velnox_sandbox.checkout_quotes WHERE id=$1",[order.quote_id])).rows[0];
     if(!q||q.amount_satang!==e.amountSatang||e.currency!=="THB")throw error("STRIPE_AMOUNT_MISMATCH");
     const receipt=await tx.query(`INSERT INTO velnox_sandbox.checkout_events(id,order_id,stripe_session_id,event_type)
       VALUES($1,$2,$3,$4) ON CONFLICT(id) DO NOTHING`,[e.eventId,order.id,e.sessionId,e.type]);
     if(receipt.rowCount===0){
       const same=await tx.query("SELECT 1 FROM velnox_sandbox.checkout_events WHERE id=$1 AND order_id=$2 AND stripe_session_id=$3 AND event_type=$4",[e.eventId,order.id,e.sessionId,e.type]);
       if(same.rows.length!==1)throw error("STRIPE_EVENT_MISMATCH");
       return "duplicate";
     }
     if(order.status==="paid"){
       if(e.paymentStatus==="paid"&&e.paymentIntentId!==order.stripe_payment_intent_id)throw error("STRIPE_INTENT_MISMATCH");
       return "already_paid";
     }
     if(order.status==="expired"||order.status==="failed"){
       if(e.paymentStatus==="paid")throw error("RECONCILIATION_REQUIRED");
       return "already_closed";
     }
     if(e.paymentStatus==="paid"){
       await tx.query("UPDATE velnox_sandbox.checkout_orders SET status='paid',stripe_payment_intent_id=$2 WHERE id=$1",[order.id,e.paymentIntentId]);
       if(this.recordCredit)await this.recordCredit(tx,e);
       return "paid";
     }
     if(e.type==="checkout.session.completed"){
       await tx.query("UPDATE velnox_sandbox.checkout_orders SET status='processing' WHERE id=$1",[order.id]);
       return "processing";
     }
     await tx.query("UPDATE velnox_sandbox.product_test_inventory SET test_units=test_units+$2 WHERE product_id=$1",[q.product_id,q.quantity]);
     await tx.query("UPDATE velnox_sandbox.checkout_orders SET status=$2 WHERE id=$1",[order.id,e.type==="checkout.session.expired"?"expired":"failed"]);
     return "released";
   });
 }
}
