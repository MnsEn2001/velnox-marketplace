import {Hono} from "hono";
import {bodyLimit} from "hono/body-limit";
import {createNeonClient,type IDatabaseClient} from "../core/database/db-client.js";
import {hashToken} from "../core/security/password.js";
import {parseQuoteRequest} from "../modules/shipping/buyer-shipping.js";
import {SandboxCheckoutError,type SandboxBatch} from "../modules/finance/stripe-sandbox-gateway.js";
import {PrimaryStripeSandboxClient,verifyPrimaryStripeWebhook} from "../modules/finance/primary-checkout-reconcile.js";
import type {Bindings,Variables} from "../types.js";

const origin="https://velshop.pages.dev",privateOrigin="https://velnox-identity.internal";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SESSION=/^cs_test_[A-Za-z0-9_]+$/;
const headers={"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"};
const fail=(status:number,code:string)=>Response.json({success:false,error:{code,message:"Marketplace checkout unavailable."}},{status,headers});
const success=(data:unknown)=>Response.json({success:true,data},{headers});
const errors:Record<string,number>={UNAUTHORIZED:401,FORBIDDEN:403,INVALID_CART:400,INVALID_SELECTION:400,SELECTION_REQUIRED:400,VALIDATION_ERROR:400,
 ADDRESS_NOT_FOUND:404,BATCH_NOT_FOUND:404,DESTINATION_UNSUPPORTED:422,NO_DELIVERY_OFFERS:422,CART_CHANGED:409,INVALID_PRICE:409,INVALID_TOTAL:409,
 STOCK_UNAVAILABLE:409,OFFER_UNAVAILABLE:409,QUOTE_INVALID:409,QUOTE_CHANGED:409,QUOTE_STALE:409,QUOTE_EXPIRED:409,
 SESSION_CONFLICT:409,SESSION_INVALID:409,ORDER_MISMATCH:409,EVENT_MISMATCH:409,RECONCILIATION_REQUIRED:409,RATE_LIMITED:429,QUOTE_RATE_LIMITED:429};
function safeError(code:unknown){return typeof code==="string"&&errors[code]?fail(errors[code]!,code):fail(503,"CHECKOUT_NOT_READY");}
const buyerRole="velnox_primary_checkout_runtime",reconcilerRole="velnox_primary_stripe_reconciler";
const buyerFunctions=[
 "velnox_marketplace_auth.primary_checkout_buyer_ready(text,text)",
 "velnox_marketplace_auth.primary_checkout_issue(text,text,uuid,uuid[],uuid,uuid,integer,jsonb)",
 "velnox_marketplace_auth.primary_checkout_redeem(text,text,uuid)",
 "velnox_marketplace_auth.primary_checkout_batch_status(text,text,uuid)",
 "velnox_marketplace_auth.primary_checkout_attach_session(text,text,uuid,text)",
];
const ownedBuyerFunctions=[
 "velnox_marketplace_auth.primary_checkout_buyer_ready_owned(text,text,uuid)",
 "velnox_marketplace_auth.primary_checkout_issue_owned(text,text,uuid,uuid,uuid[],uuid,uuid,integer,jsonb)",
 "velnox_marketplace_auth.primary_checkout_redeem_owned(text,text,uuid,uuid)",
 "velnox_marketplace_auth.primary_checkout_batch_status_owned(text,text,uuid,uuid)",
 "velnox_marketplace_auth.primary_checkout_attach_session_owned(text,text,uuid,uuid,text)",
];
const ownerGuardFunction="velnox_marketplace_auth.primary_checkout_owner_guard(text,text,uuid)";
const reconcileFunction="public.primary_stripe_reconcile(text,text,uuid,text,bigint,text,text,text)";
const protectedRelations=["public.users","public.addresses","public.carts","public.cart_items","public.products","public.product_variants","public.platform_delivery_offers","public.buyer_shipping_quotes","public.orders","public.order_items","public.order_buyer_delivery","public.inventory_reservations","public.payments","public.sandbox_checkout_batches","public.sandbox_checkout_batch_orders","public.sandbox_checkout_events","public.sandbox_seller_credits","public.seller_settlements","velnox_marketplace_auth.credentials","velnox_marketplace_auth.sessions"];
// Independent runtime credentials, no raw table rights, no ability to cross the
// buyer/provider boundary. Fail closed also if an expected relation or RPC is absent.
async function scoped(db:IDatabaseClient,role:string,required:string[],forbidden:string[],optionalForbidden:string[]=[] ){
  try{
    const r=(await db.query<{ok:boolean}>(`WITH functions AS (
      SELECT p.oid,replace(n.nspname||'.'||p.proname||'('||oidvectortypes(p.proargtypes)||')',' ','') AS signature
      FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname IN ('public','velnox_marketplace_auth')
    ), relations AS (
      SELECT c.oid,n.nspname||'.'||c.relname AS name
      FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname IN ('public','velnox_marketplace_auth')
    )
    SELECT current_user=$1
      AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=current_user AND (rolsuper OR rolcreaterole OR rolcreatedb OR rolbypassrls OR rolreplication))
      AND NOT EXISTS(SELECT 1 FROM unnest($2::text[]) x(f) LEFT JOIN functions p ON p.signature=x.f WHERE p.oid IS NULL OR NOT has_function_privilege(p.oid,'EXECUTE'))
      AND NOT EXISTS(SELECT 1 FROM unnest($3::text[]) x(f) LEFT JOIN functions p ON p.signature=x.f WHERE p.oid IS NULL OR has_function_privilege(p.oid,'EXECUTE'))
      AND NOT EXISTS(SELECT 1 FROM unnest($5::text[]) x(f) JOIN functions p ON p.signature=x.f WHERE has_function_privilege(p.oid,'EXECUTE'))
      AND NOT EXISTS(SELECT 1 FROM unnest($4::text[]) x(t) LEFT JOIN relations c ON c.name=x.t WHERE c.oid IS NULL OR
        has_table_privilege(c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR
        has_any_column_privilege(c.oid,'SELECT,INSERT,UPDATE,REFERENCES')) AS ok`,[role,required,forbidden,protectedRelations,optionalForbidden])).rows[0];
    return r?.ok===true;
  }catch{return false;}
}
const testKey=(e:Bindings)=>/^rk_test_[A-Za-z0-9]+$/.test(e.PRIMARY_CHECKOUT_STRIPE_KEY??"");
const account=(e:Bindings)=>/^acct_[A-Za-z0-9]+$/.test(e.PRIMARY_CHECKOUT_STRIPE_ACCOUNT??"");
const method=(e:Bindings)=>/^pmc_[A-Za-z0-9]+$/.test(e.PRIMARY_CHECKOUT_STRIPE_METHOD_CONFIG??"");
const signing=(e:Bindings)=>/^whsec_[A-Za-z0-9]{16,}$/.test(e.PRIMARY_CHECKOUT_STRIPE_WEBHOOK_SECRET??"");
const reconciliationConfigured=(e:Bindings)=>e.PRIMARY_CHECKOUT_RECONCILE_ENABLED==="1"&&e.STRIPE_MODE==="test"&&account(e)&&signing(e)&&
 typeof e.PRIMARY_CHECKOUT_RECONCILER_DATABASE_URL==="string"&&e.PRIMARY_CHECKOUT_RECONCILER_DATABASE_URL.length>0&&
 ![e.DATABASE_URL,e.AUTH_PROVISIONAL_DATABASE_URL,e.PROVISIONAL_SANDBOX_DATABASE_URL,e.PRIMARY_CHECKOUT_DATABASE_URL].includes(e.PRIMARY_CHECKOUT_RECONCILER_DATABASE_URL);
const buyerConfigured=(e:Bindings)=>reconciliationConfigured(e)&&typeof e.PRIMARY_CHECKOUT_DATABASE_URL==="string"&&e.PRIMARY_CHECKOUT_DATABASE_URL.length>0&&
 ![e.DATABASE_URL,e.AUTH_PROVISIONAL_DATABASE_URL,e.PROVISIONAL_SANDBOX_DATABASE_URL,e.PRIMARY_CHECKOUT_RECONCILER_DATABASE_URL].includes(e.PRIMARY_CHECKOUT_DATABASE_URL);
const newCheckoutConfigured=(e:Bindings)=>buyerConfigured(e)&&e.AUTH_PRIMARY_MARKETPLACE_ENABLED==="1"&&e.PRIMARY_CHECKOUT_ENABLED==="1"&&testKey(e)&&method(e);
type PrivateBatch=SandboxBatch&{status:string;sessionId:string|null};
function batch(v:unknown):PrivateBatch|null{
  if(!v||typeof v!=="object"||Array.isArray(v))return null;
  const r=v as Record<string,unknown>;
  if(typeof r.id!=="string"||!UUID.test(r.id)||typeof r.amountSatang!=="number"||!Number.isSafeInteger(r.amountSatang)||r.amountSatang<=0||r.amountSatang>99999999||r.amountSatang%100!==0||
    r.currency!=="THB"||r.testOnly!==true||typeof r.expiresAt!=="string"||!Number.isFinite(Date.parse(r.expiresAt))||
    typeof r.status!=="string"||!["reserved","open","processing","paid","expired","failed"].includes(r.status)||
    !(r.sessionId===null||typeof r.sessionId==="string"&&SESSION.test(r.sessionId))||
    (r.status==="reserved")!==(r.sessionId===null))return null;
  return {id:r.id,amountSatang:r.amountSatang,currency:"THB",expiresAt:r.expiresAt,testOnly:true,status:r.status,sessionId:r.sessionId as string|null};
}
const visible=(b:PrivateBatch)=>({id:b.id,amountSatang:b.amountSatang,currency:b.currency,expiresAt:b.expiresAt,testOnly:true,paymentEnvironment:"stripe_sandbox",status:b.status});
type RpcResult={error?:string;[key:string]:unknown};
async function rpc(db:IDatabaseClient,name:string,args:unknown[]):Promise<RpcResult>{
  // Only static, trusted callsites supply names. No request data can alter SQL.
  const data=(await db.query<{data:RpcResult}>(`SELECT ${name}(${args.map((_,i)=>"$"+(i+1)).join(",")}) AS data`,args)).rows[0]?.data;
  if(!data||typeof data!=="object"||Array.isArray(data))throw Error("Invalid RPC result");
  return data;
}
const buyerRpc="velnox_marketplace_auth.";
export function createPrimaryCheckoutRoutes(deps:{
 buyerDb?:(e:Bindings)=>IDatabaseClient;
 reconcileDb?:(e:Bindings)=>IDatabaseClient;
 send?:(input:string,init:RequestInit)=>Promise<Response>;
}={}){
 const app=new Hono<{Bindings:Bindings;Variables:Variables}>();
 const buyerDb=deps.buyerDb??(e=>createNeonClient(e.PRIMARY_CHECKOUT_DATABASE_URL!,e.ENVIRONMENT));
 const reconcilerDb=deps.reconcileDb??(e=>createNeonClient(e.PRIMARY_CHECKOUT_RECONCILER_DATABASE_URL!,e.ENVIRONMENT));
 const provider=(e:Bindings)=>new PrimaryStripeSandboxClient(e.PRIMARY_CHECKOUT_STRIPE_KEY!,e.PRIMARY_CHECKOUT_STRIPE_METHOD_CONFIG!,e.PRIMARY_CHECKOUT_STRIPE_ACCOUNT!,deps.send);
 app.onError(err=>err instanceof SandboxCheckoutError?fail(err.status>=400&&err.status<600?err.status:503,err.code):fail(503,"CHECKOUT_NOT_READY"));
 app.use("*",bodyLimit({maxSize:65536,onError:()=>fail(413,"PAYLOAD_TOO_LARGE")}));
 app.all("/:surface/:operation",async c=>{
  const env=c.env,{surface,operation}=c.req.param(),u=new URL(c.req.url);
  if(u.origin!==privateOrigin||u.search||c.req.header("X-Velnox-Primary-Checkout-Gateway")!=="1")return fail(403,"FORBIDDEN");
  if(surface==="stripe"&&operation==="webhook"){
    if(c.req.method!=="POST")return fail(405,"METHOD_NOT_ALLOWED");
    if(c.req.header("Authorization")||c.req.header("Cookie")||c.req.header("Origin")||c.req.header("X-Velnox-Checkout-Owner"))return fail(403,"FORBIDDEN");
    if(!reconciliationConfigured(env))return fail(503,"CHECKOUT_NOT_READY");
    if(!/^application\/json(?:\s*;|$)/i.test(c.req.header("Content-Type")??""))return fail(415,"VALIDATION_ERROR");
    // Signature is checked over the exact raw request before any DB call.
    const event=await verifyPrimaryStripeWebhook(await c.req.text(),c.req.header("Stripe-Signature"),env.PRIMARY_CHECKOUT_STRIPE_WEBHOOK_SECRET!,env.PRIMARY_CHECKOUT_STRIPE_ACCOUNT!);
    if(!event)return success({testOnly:true,ignored:true});
    const db=reconcilerDb(env);
    if(!await scoped(db,reconcilerRole,[reconcileFunction],buyerFunctions,[...ownedBuyerFunctions,ownerGuardFunction]))return fail(503,"CHECKOUT_NOT_READY");
    const result=await rpc(db,"public.primary_stripe_reconcile",[event.eventId,event.type,event.batchId,event.sessionId,event.amountSatang,event.currency,event.paymentStatus,event.paymentIntentId]);
    if(result.error)return safeError(result.error);
    if(result.result!=="recorded"&&result.result!=="duplicate")return fail(503,"CHECKOUT_NOT_READY");
    return success({testOnly:true,result:result.result});
  }
  if(!["web","mobile"].includes(surface)||!["status","quote","start","order"].includes(operation))return fail(404,"NOT_FOUND");
  if(c.req.method!==(operation==="status"?"GET":"POST"))return fail(405,"METHOD_NOT_ALLOWED");
  let token:string|undefined;
  if(surface==="web"){
    if(c.req.header("Origin")!==origin||c.req.header("Authorization")||c.req.header("Sec-Fetch-Site")==="cross-site")return fail(403,"FORBIDDEN");
    token=/^velnox_provisional=([a-f0-9]{64})$/.exec(c.req.header("Cookie")??"")?.[1];
  }else{
    if(c.req.header("Origin")||c.req.header("Cookie")||c.req.header("Sec-Fetch-Site"))return fail(403,"FORBIDDEN");
    token=/^Bearer ([a-f0-9]{64})$/.exec(c.req.header("Authorization")??"")?.[1];
  }
  if(!token)return fail(401,"UNAUTHORIZED");
  const owner=c.req.header("X-Velnox-Checkout-Owner");
  if((surface==="web"||owner!==undefined)&&!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(owner??""))return fail(400,"VALIDATION_ERROR");
  if(operation==="order"?!buyerConfigured(env):!newCheckoutConfigured(env))return fail(503,"CHECKOUT_NOT_READY");
  const db=buyerDb(env);
  if(!await scoped(db,buyerRole,owner?[...buyerFunctions,...ownedBuyerFunctions]:buyerFunctions,[reconcileFunction],[ownerGuardFunction]))return fail(503,"CHECKOUT_NOT_READY");
  const digest=await hashToken(token);
  // The legacy native bearer path remains compatible. Every browser call
  // uses only the exact-owner variants, independently rechecked per SQL step.
  const buyerCall=async(name:string,args:unknown[]=[])=>{
    const row=await rpc(db,buyerRpc+name+(owner?"_owned":""),owner?[digest,surface,owner,...args]:[digest,surface,...args]);
    if(owner&&!row.error&&row.owner!==owner)throw Error("Checkout owner not confirmed");
    return row;
  };
  const owned=(data:Record<string,unknown>)=>owner?{...data,owner}:data;
  const ready=await buyerCall("primary_checkout_buyer_ready");
  if(ready.error)return safeError(ready.error);
  if(ready.buyerReady!==true)return fail(401,"UNAUTHORIZED");
  if(operation!=="order"&&!await scoped(reconcilerDb(env),reconcilerRole,[reconcileFunction],buyerFunctions,[...ownedBuyerFunctions,ownerGuardFunction]))return fail(503,"CHECKOUT_NOT_READY");
  if(operation==="status"){
    if(!await provider(env).ready())return fail(503,"CHECKOUT_NOT_READY");
    return success(owned({enabled:true,testOnly:true,paymentEnvironment:"stripe_sandbox",currency:"THB",realRatesAvailable:ready.realRatesAvailable===true}));
  }
  if(!/^application\/json(?:\s*;|$)/i.test(c.req.header("Content-Type")??""))return fail(415,"VALIDATION_ERROR");
  const raw=await c.req.text();
  if(new TextEncoder().encode(raw).length>16384)return fail(413,"PAYLOAD_TOO_LARGE");
  let input:Record<string,unknown>;try{
    const obj=JSON.parse(raw);if(!obj||typeof obj!=="object"||Array.isArray(obj))return fail(400,"VALIDATION_ERROR");input=obj;
  }catch{return fail(400,"VALIDATION_ERROR");}
  if(operation==="order"){
    if(Object.keys(input).length!==1||typeof input.batchId!=="string"||!UUID.test(input.batchId))return fail(400,"VALIDATION_ERROR");
    const row=await buyerCall("primary_checkout_batch_status",[input.batchId]);
    if(row.error)return safeError(row.error);
    const b=batch(row);return b?success(owned(visible(b))):fail(503,"CHECKOUT_NOT_READY");
  }
  if(input.acceptPaymentTestOnly!==true)return fail(400,"VALIDATION_ERROR");
  if(operation==="quote"){
    const {acceptPaymentTestOnly,...body}=input;
    const checked=parseQuoteRequest(body);if(!checked.success)return fail(400,"VALIDATION_ERROR");
    // Do not create a quote or stock hold if the payment-only sandbox provider is not ready.
    if(!await provider(env).ready())return fail(503,"CHECKOUT_NOT_READY");
    const q=checked.data;
    const result=await buyerCall("primary_checkout_issue",[q.addressId,q.cartItemIds??null,q.buyNow?.productId??null,q.buyNow?.variantId??null,q.buyNow?.quantity??null,JSON.stringify(q.selections)]);
    if(result.error)return safeError(result.error);
    if(result.testOnly!==false||result.previewOnly!==false||result.checkoutReady!==true||typeof result.quoteId!=="string"||!UUID.test(result.quoteId)||
      result.currency!=="THB"||typeof result.total!=="string"||!/^\d+\.00$/.test(result.total))return fail(503,"CHECKOUT_NOT_READY");
    return success(owned({...result,paymentEnvironment:"stripe_sandbox",paymentTestOnly:true}));
  }
  if(Object.keys(input).length!==2||typeof input.quoteId!=="string"||!UUID.test(input.quoteId))return fail(400,"VALIDATION_ERROR");
  const stripe=provider(env);
  if(!await stripe.ready())return fail(503,"CHECKOUT_NOT_READY");
  const redeemed=await buyerCall("primary_checkout_redeem",[input.quoteId]);
  if(redeemed.error)return safeError(redeemed.error);
  if(typeof redeemed.id!=="string"||!UUID.test(redeemed.id))return fail(503,"CHECKOUT_NOT_READY");
  // Refresh authoritative owner-scoped batch state. Never accept caller-provided
  // amount, Stripe session identifier, or redirect URL.
  const current=await buyerCall("primary_checkout_batch_status",[redeemed.id]);
  if(current.error)return safeError(current.error);
  const b=batch(current);if(!b)return fail(503,"CHECKOUT_NOT_READY");
  if(b.status!=="reserved"&&b.status!=="open")return success(owned({...visible(b),checkoutUrl:null}));
  const opened=await stripe.open(b);
  if(!opened)return success(owned({...visible(b),checkoutUrl:null}));
  const url=new URL(opened.url);
  if(url.protocol!=="https:"||url.hostname!=="checkout.stripe.com"||url.port||url.username||url.password||!SESSION.test(opened.sessionId)||
     (b.sessionId!==null&&b.sessionId!==opened.sessionId))return fail(503,"CHECKOUT_NOT_READY");
  const attached=await buyerCall("primary_checkout_attach_session",[b.id,opened.sessionId]);
  if(attached.error)return safeError(attached.error);
  const fresh=batch(attached);
  if(!fresh||fresh.id!==b.id||fresh.sessionId!==opened.sessionId||fresh.amountSatang!==b.amountSatang)return fail(503,"CHECKOUT_NOT_READY");
  // Only verified persisted open Sandbox sessions produce a hosted payment URL.
  return success(owned({...visible(fresh),checkoutUrl:fresh.status==="open"?opened.url:null}));
 });
 return app;
}
export const primaryCheckoutRoutes=createPrimaryCheckoutRoutes();
