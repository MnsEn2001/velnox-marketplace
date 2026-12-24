/** Explicit QA-only buyer commerce HTTP candidate. Mount only at
 * /api/buyer-qa in the identity Worker with the same isolated DB and cookies.
 * No legacy commerce route receives new permissions.
 */
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "@velnox/validation";
import { createNeonClient,type IDatabaseClient } from "../core/database/db-client.js";
import {createAuthMiddleware,requireRole} from "../middleware/auth.js";
import {SqlIdentityRepository} from "../modules/identity/identity-repository.js";
import {requireQaDatabase,qaPasswordEmail} from "../modules/identity/qa-database.js";
import {BuyerShippingError,BuyerShippingService,parseQuoteRequest} from "../modules/shipping/buyer-shipping.js";
import {SandboxCheckoutService} from "../modules/finance/sandbox-checkout-service.js";
import {SandboxCheckoutError,StripeSandboxClient,verifySandboxWebhook} from "../modules/finance/stripe-sandbox-gateway.js";
import type {Bindings,Variables} from "../types.js";
const SITE="https://velshop.pages.dev";
const PREFIX="/api/buyer-qa";
const legacyPaths=["/cart","/cart/add","/cart/remove","/addresses","/addresses/create"];
const paths=["/status","/cart","/cart/add","/cart/remove","/addresses","/addresses/create","/shipping/quote","/checkout","/checkout/:id","/stripe/webhook"];
const uuid=z.string().uuid().transform(s=>s.toLowerCase());
const addInput=z.object({productId:uuid,variantId:uuid.nullable().optional(),quantity:z.number().int().min(1).max(99)}).strict();
const itemInput=z.object({itemId:uuid}).strict();
const addressInput=z.object({label:z.string().trim().min(1).max(50),name:z.string().trim().min(1).max(100),phone:z.string().regex(/^[0-9+ -]{6,20}$/),line1:z.string().trim().min(1).max(200),city:z.string().trim().min(1).max(100),postalCode:z.string().regex(/^\d{5}$/)}).strict();
const prepareInput=z.object({quoteId:uuid}).strict();
const config=(env:Bindings)=>env.ENVIRONMENT==="qa"&&env.BUYER_QA_CHECKOUT_ENABLED==="1"&&!!qaPasswordEmail(env)&&!!env.DATABASE_URL;
const stripeReady=(env:Bindings)=>env.BUYER_QA_STRIPE_READY==="1"&&env.STRIPE_MODE==="test"&&!!env.STRIPE_SECRET_KEY&&/^(sk|rk)_test_[A-Za-z0-9]+$/.test(env.STRIPE_SECRET_KEY)&&!!env.STRIPE_QA_PAYMENT_METHOD_CONFIG&&/^pmc_[A-Za-z0-9]+$/.test(env.STRIPE_QA_PAYMENT_METHOD_CONFIG)&&!!env.STRIPE_WEBHOOK_SECRET&&/^whsec_[A-Za-z0-9]{16,}$/.test(env.STRIPE_WEBHOOK_SECRET);
const failure=(c:any,status:number,code:string,message:string)=>c.json({success:false,error:{code,message}},status);
const disabled=(c:any)=>failure(c,503,"BUYER_QA_NOT_READY","Buyer QA is not enabled.");
const success=(c:any,data:unknown,status=200)=>c.json({success:true,data},status);
const valid=(input:any)=>input.success===true;
type Dependencies={includeLegacyCartAddress?:boolean;database?:(env:Bindings)=>IDatabaseClient;stripe?:(env:Bindings)=>StripeSandboxClient};
export function createBuyerQaCheckoutRoutes({includeLegacyCartAddress=false,database=(env)=>createNeonClient(env.DATABASE_URL!,env.ENVIRONMENT),stripe=(env)=>new StripeSandboxClient(env.STRIPE_SECRET_KEY!,env.STRIPE_QA_PAYMENT_METHOD_CONFIG!)}:Dependencies={}){
 const app=new Hono<{Bindings:Bindings;Variables:Variables&{buyerDb:IDatabaseClient}}>();
 app.onError((err,c)=>{
  if(err instanceof BuyerShippingError||err instanceof SandboxCheckoutError)return failure(c,err.status,err.code,"Buyer QA request could not be completed.");
  const status=typeof (err as any).status==="number"&&(err as any).status>=400&&(err as any).status<=599?(err as any).status:503;
  return failure(c,status,status===401?"UNAUTHORIZED":status===403?"FORBIDDEN":"BUYER_QA_UNAVAILABLE","Buyer QA request could not be completed.");
 });
 // Scope middleware to these exact paths so profile/media sibling routers
 // at the same namespace are not unexpectedly gated by checkout flags.
 const enabledPaths=paths.filter(p=>includeLegacyCartAddress||!legacyPaths.includes(p));
 for(const path of enabledPaths)app.use(path,async(c,next)=>{
  c.header("Cache-Control","no-store");
  if(!config(c.env))return disabled(c);
  // A forged caller-controlled Origin is not authentication; real user scope
  // remains cookie/JWT + current DB role/session. Webhook is separately signed.
  const webhook=c.req.path===PREFIX+"/stripe/webhook"||c.req.path==="/stripe/webhook";
  if(!webhook&&(c.req.header("Origin")!==SITE||c.req.header("Authorization")))return failure(c,403,"FORBIDDEN","Only the first-party cookie session is allowed.");
  try{const db=database(c.env);await requireQaDatabase(c.env,db);c.set("buyerDb",db);}catch{return disabled(c);}
  return next();
 });
 // Gate webhook before reading body; no unsigned request can change order state.
 app.use("/stripe/webhook",bodyLimit({maxSize:65536,onError:c=>failure(c,413,"PAYLOAD_TOO_LARGE","Request too large.")}));
 app.post("/stripe/webhook",async c=>{
  if(!stripeReady(c.env))return disabled(c);
  const raw=await c.req.text();
  const event=await verifySandboxWebhook(raw,c.req.header("Stripe-Signature"),c.env.STRIPE_WEBHOOK_SECRET!);
  if(!event)return success(c,{recorded:false});
  // A signed event must match an existing test batch/session/amount; service enforces it.
  const result=await new SandboxCheckoutService(c.get("buyerDb")).applyVerifiedEvent(event);
  return success(c,{recorded:result==="recorded"});
 });
 const auth=createAuthMiddleware((env,sid,user)=>new SqlIdentityRepository(database(env),qaPasswordEmail(env)).findActiveSession(sid,user));
 // All remaining operations should originate only from the exact authenticated
 // buyer session and require explicit customer role from the current DB record.
 for(const path of enabledPaths.filter(p=>p!=="/stripe/webhook")){
  app.use(path,auth,requireRole("customer"));
  app.use(path,bodyLimit({maxSize:16384,onError:c=>failure(c,413,"PAYLOAD_TOO_LARGE","Request too large.")}));
 }
 app.get("/status",c=>success(c,{testOnly:true,cart:includeLegacyCartAddress||c.env.BUYER_QA_CART_ADDRESS_ENABLED==="1",shipping:true,checkout:stripeReady(c.env)}));
 if(includeLegacyCartAddress){
 app.get("/addresses",async c=>{
  const data=await c.get("buyerDb").query(`SELECT id,label,recipient_name AS name,phone,line1,city,postal_code AS "postalCode",country,is_default AS "isDefault" FROM addresses WHERE user_id=$1 ORDER BY created_at DESC,id LIMIT 100`,[c.get("user").sub]);
  return success(c,{items:data.rows,testOnly:true});
 });
 app.post("/addresses/create",async c=>{
  const checked=addressInput.safeParse(await c.req.json().catch(()=>null));
  if(!valid(checked))return failure(c,400,"VALIDATION_ERROR","Invalid address.");
  const a=checked.data!;
  const result=await c.get("buyerDb").transaction(async tx=>{
   // Lock the account to serialize address cap under concurrent attempts.
   await tx.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[c.get("user").sub]);
   const count=await tx.query<{n:number}>("SELECT count(*)::int n FROM addresses WHERE user_id=$1",[c.get("user").sub]);
   if(count.rows[0]!.n>=100)throw new SandboxCheckoutError(409,"ADDRESS_LIMIT","Address limit.");
   return (await tx.query<{id:string}>(`INSERT INTO addresses(user_id,label,recipient_name,phone,line1,city,postal_code,country) VALUES($1,$2,$3,$4,$5,$6,$7,'TH') RETURNING id`,[c.get("user").sub,a.label,a.name,a.phone,a.line1,a.city,a.postalCode])).rows[0]!;
  });
  return success(c,{id:result.id,testOnly:true},201);
 });
 app.get("/cart",async c=>{
  const r=await c.get("buyerDb").query(`SELECT ci.id,ci.product_id AS "productId",ci.variant_id AS "variantId",ci.quantity,p.name,p.shop_id AS "shopId",s.name AS "shopName",
  COALESCE(v.price,p.price)::text AS "priceSatang",p.status='published' AND s.status='active' AND seller.verification_status='verified' AND owner.status='active' AND (ci.variant_id IS NULL OR v.id IS NOT NULL) AS eligible
  FROM carts c JOIN cart_items ci ON ci.cart_id=c.id JOIN products p ON p.id=ci.product_id
  JOIN shops s ON s.id=p.shop_id JOIN sellers seller ON seller.id=s.seller_id JOIN users owner ON owner.id=seller.user_id
  LEFT JOIN product_variants v ON v.id=ci.variant_id AND v.product_id=p.id WHERE c.user_id=$1 ORDER BY ci.created_at,ci.id LIMIT 100`,[c.get("user").sub]);
  return success(c,{items:r.rows,testOnly:true});
 });
 // Lock one owner cart to make NULL-variant uniqueness and total quantity
 // robust even though PostgreSQL's existing UNIQUE permits duplicate NULLs.
 app.post("/cart/add",async c=>{
  const checked=addInput.safeParse(await c.req.json().catch(()=>null));
  if(!valid(checked))return failure(c,400,"VALIDATION_ERROR","Invalid cart line.");
  const a=checked.data!,buyer=c.get("user").sub;
  const item=await c.get("buyerDb").transaction(async tx=>{
   await tx.query("INSERT INTO carts(user_id) VALUES($1) ON CONFLICT(user_id) DO NOTHING",[buyer]);
   const cart=(await tx.query<{id:string}>("SELECT id FROM carts WHERE user_id=$1 FOR UPDATE",[buyer])).rows[0]!;
   const p=(await tx.query<{available:number;variant_stock:number|null;variant_valid:boolean}>(`SELECT p.total_quantity-p.reserved_quantity AS available,
   v.stock-COALESCE((SELECT sum(quantity)::int FROM inventory_reservations WHERE variant_id=v.id AND status='reserved'),0) AS variant_stock,v.id IS NOT NULL AS variant_valid
   FROM products p JOIN shops s ON s.id=p.shop_id JOIN sellers seller ON seller.id=s.seller_id JOIN users owner ON owner.id=seller.user_id
   LEFT JOIN product_variants v ON v.product_id=p.id AND v.id=$2
   WHERE p.id=$1 AND p.status='published' AND p.currency='THB' AND s.status='active' AND seller.verification_status='verified' AND owner.status='active' FOR SHARE OF p,s,seller,owner`,[a.productId,a.variantId??null])).rows[0];
   if(!p||a.variantId&&!p.variant_valid)throw new SandboxCheckoutError(409,"PRODUCT_UNAVAILABLE","Product not available.");
   const existing=(await tx.query<{id:string;quantity:number}>(`SELECT id,quantity FROM cart_items WHERE cart_id=$1 AND product_id=$2 AND variant_id IS NOT DISTINCT FROM $3::uuid ORDER BY id FOR UPDATE`,[cart.id,a.productId,a.variantId??null])).rows;
   if(existing.length>1)throw new SandboxCheckoutError(409,"CART_CHANGED","Duplicate old cart lines.");
   const qty=Number(existing[0]?.quantity??0)+a.quantity;
   if(qty>99||qty>p.available||a.variantId&&qty>(p.variant_stock??0))throw new SandboxCheckoutError(409,"STOCK_UNAVAILABLE","Stock unavailable.");
   const count=(await tx.query<{n:number}>("SELECT count(*)::int n FROM cart_items WHERE cart_id=$1",[cart.id])).rows[0]!.n;
   if(!existing.length&&count>=100)throw new SandboxCheckoutError(409,"CART_LIMIT","Cart limit.");
   if(existing.length){await tx.query("UPDATE cart_items SET quantity=$2,updated_at=NOW() WHERE id=$1",[existing[0]!.id,qty]);return {id:existing[0]!.id,quantity:qty};}
   return (await tx.query<{id:string;quantity:number}>("INSERT INTO cart_items(cart_id,product_id,variant_id,quantity) VALUES($1,$2,$3,$4) RETURNING id,quantity",[cart.id,a.productId,a.variantId??null,qty])).rows[0]!;
  });
  return success(c,{...item,testOnly:true});
 });
 app.post("/cart/remove",async c=>{
  const checked=itemInput.safeParse(await c.req.json().catch(()=>null));
  if(!valid(checked))return failure(c,400,"VALIDATION_ERROR","Invalid cart item.");
  const r=await c.get("buyerDb").query("DELETE FROM cart_items ci USING carts c WHERE ci.cart_id=c.id AND c.user_id=$1 AND ci.id=$2 RETURNING ci.id",[c.get("user").sub,checked.data!.itemId]);
  return r.rows.length===1?success(c,{removed:true,testOnly:true}):failure(c,404,"NOT_FOUND","Cart item not found.");
 });
 }
 app.post("/shipping/quote",async c=>{
  const checked=parseQuoteRequest(await c.req.json().catch(()=>null));
  if(!checked.success)return failure(c,400,"VALIDATION_ERROR","Invalid shipping request.");
  return success(c,await new BuyerShippingService(c.get("buyerDb"),true).quote(c.get("user").sub,checked.data));
 });
 app.post("/checkout",async c=>{
  // Must check test account and provider config BEFORE reserving stock or
  // creating orders. Operator flag remains disabled until Stripe confirms account eligible.
  if(!stripeReady(c.env))return failure(c,503,"STRIPE_SANDBOX_NOT_READY","Stripe Sandbox not ready.");
  const checked=prepareInput.safeParse(await c.req.json().catch(()=>null));
  if(!valid(checked))return failure(c,400,"VALIDATION_ERROR","Invalid checkout request.");
  const provider=stripe(c.env); // validates restricted test key/config
  const service=new SandboxCheckoutService(c.get("buyerDb")),buyer=c.get("user").sub;
  const batch=await service.prepare(buyer,checked.data!.quoteId);
  const status=await service.status(buyer,batch.id);
  if(!status||!["reserved","open"].includes(status.status))return success(c,{batch:status,session:null});
  // Provider uses a stable idempotency key; never create a fresh batch on an
  // ambiguous provider failure. Terminal state reconciles via verified webhook.
  const session=await provider.createCheckoutSession(batch);
  await service.attachSession(buyer,batch.id,session);
  return success(c,{batch:await service.status(buyer,batch.id),session});
 });
 app.get("/checkout/:id",async c=>{
  const id=uuid.safeParse(c.req.param("id"));
  if(!id.success)return failure(c,404,"NOT_FOUND","Checkout not found.");
  const status=await new SandboxCheckoutService(c.get("buyerDb")).status(c.get("user").sub,id.data);
  return status?success(c,status):failure(c,404,"NOT_FOUND","Checkout not found.");
 });
 return app;
}
export const buyerQaCheckoutRoutes=createBuyerQaCheckoutRoutes();
