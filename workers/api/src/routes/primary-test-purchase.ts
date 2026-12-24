import {Hono} from "hono";
import {bodyLimit} from "hono/body-limit";
import {createNeonClient,type IDatabaseClient} from "../core/database/db-client.js";
import {hashToken} from "../core/security/password.js";
import {parseTestQuoteRequest} from "../modules/shipping/buyer-shipping.js";
import {SandboxCheckoutError} from "../modules/finance/stripe-sandbox-gateway.js";
import {createTestPurchaseStripeClient,verifyTestPurchaseStripeWebhook,type PrimaryStripeBatch} from "../modules/finance/primary-checkout-reconcile.js";
import type {Bindings,Variables} from "../types.js";

const site="https://velshop.pages.dev",inside="https://velnox-identity.internal",uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const headers={"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"};
const fail=(status:number,code:string)=>Response.json({success:false,error:{code,message:"Test purchase unavailable."}},{status,headers});
const ok=(data:unknown)=>Response.json({success:true,data},{headers});
const errors:Record<string,number>={UNAUTHORIZED:401,INVALID_INPUT:400,INVALID_CART:400,INVALID_SELECTION:400,SELECTION_REQUIRED:400,ADDRESS_NOT_FOUND:404,BATCH_NOT_FOUND:404,DESTINATION_UNSUPPORTED:422,QUOTE_CHANGED:409,CART_CHANGED:409,STOCK_UNAVAILABLE:409,OFFER_UNAVAILABLE:409,INVALID_PRICE:409,REQUEST_CONFLICT:409,SESSION_INVALID:409,SESSION_CONFLICT:409,EVENT_MISMATCH:409,RECONCILIATION_REQUIRED:409,RATE_LIMITED:429};
const error=(code:unknown)=>typeof code==="string"&&errors[code]?fail(errors[code]!,code):fail(503,"TEST_PURCHASE_NOT_READY");
const buyerRole="velnox_primary_test_purchase_buyer",reconcilerRole="velnox_primary_test_purchase_reconciler",ns="velnox_marketplace_auth.";
const buyerFns=[
 ns+"test_purchase_ready(text,text,uuid)",ns+"test_purchase_issue(text,text,uuid,uuid,uuid[],uuid,uuid,integer,jsonb,uuid,bigint)",
 ns+"test_purchase_status(text,text,uuid,uuid)",ns+"test_purchase_attach(text,text,uuid,uuid,text)"
];
const eventFns=[ns+"test_purchase_reconcile(text,text,uuid,text,bigint,text,text,text)"];
// Reject any broader write/read or SECURITY DEFINER capability in application schemas.
// A role cannot be a member of another role, even with NOINHERIT.
export async function testPurchaseRoleScoped(db:IDatabaseClient,role:string,allowed:string[]){
 try{
  const r=(await db.query<{ok:boolean}>(`WITH f AS (
   SELECT p.oid, p.prosecdef, replace(n.nspname||'.'||p.proname||'('||oidvectortypes(p.proargtypes)||')',' ','') signature
   FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname IN ('public','velnox_marketplace_auth','velnox_sandbox')
  ), tbl AS (
   SELECT c.oid,c.relkind FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname IN ('public','velnox_marketplace_auth','velnox_sandbox') AND c.relkind IN ('r','p','v','m','f','S')
  )
  SELECT current_user=$1 AND EXISTS(SELECT 1 FROM pg_catalog.pg_roles r WHERE r.rolname=current_user
    AND NOT (r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolbypassrls OR r.rolreplication)
    AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_auth_members m WHERE m.member=r.oid))
   AND NOT EXISTS(SELECT 1 FROM unnest($2::text[]) x(s) LEFT JOIN f ON f.signature=x.s WHERE f.oid IS NULL OR NOT f.prosecdef OR NOT has_function_privilege(f.oid,'EXECUTE'))
   AND NOT EXISTS(SELECT 1 FROM f WHERE f.prosecdef AND NOT(signature=ANY($2::text[])) AND has_function_privilege(f.oid,'EXECUTE'))
   AND NOT EXISTS(SELECT 1 FROM tbl WHERE CASE WHEN relkind='S' THEN has_sequence_privilege(oid,'USAGE,SELECT,UPDATE')
    ELSE has_table_privilege(oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege(oid,'SELECT,INSERT,UPDATE,REFERENCES') END)
   AND NOT has_schema_privilege('public','CREATE') AND NOT has_schema_privilege('velnox_marketplace_auth','CREATE') AS ok`,[role,allowed])).rows[0];
  return r?.ok===true;
 }catch{return false;}
}
const isSecret=(s:unknown)=>typeof s==="string"&&s.length>0;
const unrelated=(e:Bindings)=>[e.DATABASE_URL,e.AUTH_PROVISIONAL_DATABASE_URL,e.PROVISIONAL_SANDBOX_DATABASE_URL,e.PRIMARY_CHECKOUT_DATABASE_URL,e.PRIMARY_CHECKOUT_RECONCILER_DATABASE_URL,e.PRIMARY_BUYER_ORDER_DATABASE_URL,e.PRIMARY_SELLER_ORDER_DATABASE_URL,e.PRIMARY_WISHLIST_DATABASE_URL,e.PRIMARY_BUYER_CHAT_DATABASE_URL,e.PRIMARY_SELLER_CHAT_DATABASE_URL];
const account="acct_1UKCn2Kp4iwMdWLy";
const reconcileConfig=(e:Bindings)=>e.PRIMARY_TEST_PURCHASE_RECONCILE_ENABLED==="1"&&e.STRIPE_MODE==="test"&&e.PRIMARY_TEST_PURCHASE_STRIPE_ACCOUNT===account&&
 /^whsec_[A-Za-z0-9]{16,}$/.test(e.PRIMARY_TEST_PURCHASE_STRIPE_WEBHOOK_SECRET??"")&& e.PRIMARY_TEST_PURCHASE_STRIPE_WEBHOOK_SECRET!==e.PRIMARY_CHECKOUT_STRIPE_WEBHOOK_SECRET&&
 isSecret(e.PRIMARY_TEST_PURCHASE_RECONCILER_DATABASE_URL)&&![...unrelated(e),e.PRIMARY_TEST_PURCHASE_DATABASE_URL].includes(e.PRIMARY_TEST_PURCHASE_RECONCILER_DATABASE_URL);
const buyerConfig=(e:Bindings)=>reconcileConfig(e)&&isSecret(e.PRIMARY_TEST_PURCHASE_DATABASE_URL)&&
 ![...unrelated(e),e.PRIMARY_TEST_PURCHASE_RECONCILER_DATABASE_URL].includes(e.PRIMARY_TEST_PURCHASE_DATABASE_URL);
const newConfig=(e:Bindings)=>buyerConfig(e)&&e.AUTH_PRIMARY_MARKETPLACE_ENABLED==="1"&&e.PRIMARY_TEST_PURCHASE_ENABLED==="1"&&e.PRIMARY_TEST_DELIVERY_PREVIEW_ENABLED==="1"&&
 /^rk_test_[A-Za-z0-9]+$/.test(e.PRIMARY_TEST_PURCHASE_STRIPE_KEY??"")&&/^pmc_[A-Za-z0-9]+$/.test(e.PRIMARY_TEST_PURCHASE_STRIPE_METHOD_CONFIG??"");
type TestBatch=PrimaryStripeBatch&{sessionId:string|null;shippingEnvironment:"simulation";paymentEnvironment:"stripe_sandbox";fulfillable:false};
function batch(v:Record<string,any>):TestBatch|null{
 if(typeof v.id!=="string"||!uuid.test(v.id)||!Number.isSafeInteger(v.amountSatang)||v.amountSatang<100||v.amountSatang>99999900||v.amountSatang%100!==0||v.currency!=="THB"||
 v.testOnly!==true||v.shippingEnvironment!=="simulation"||v.paymentEnvironment!=="stripe_sandbox"||v.fulfillable!==false||
 typeof v.expiresAt!=="string"||!Number.isFinite(Date.parse(v.expiresAt))||!["reserved","open","processing","paid","expired","failed"].includes(v.status)||
 !(v.sessionId===null||(typeof v.sessionId==="string"&&/^cs_test_[A-Za-z0-9_]{1,250}$/.test(v.sessionId)))||(v.status==="reserved")!==(v.sessionId===null))return null;
 return {id:v.id,amountSatang:v.amountSatang,currency:"THB",expiresAt:v.expiresAt,status:v.status,sessionId:v.sessionId,testOnly:true,shippingEnvironment:"simulation",paymentEnvironment:"stripe_sandbox",fulfillable:false};
}
const visible=(b:TestBatch)=>({id:b.id,amountSatang:b.amountSatang,currency:b.currency,expiresAt:b.expiresAt,status:b.status,testOnly:true,shippingEnvironment:"simulation",paymentEnvironment:"stripe_sandbox",fulfillable:false});
async function rpc(db:IDatabaseClient,name:string,args:unknown[]){
 const d=(await db.query<{data:Record<string,any>}>(`SELECT ${ns+name}(${args.map((_,i)=>"$"+(i+1)).join(",")}) AS data`,args)).rows[0]?.data;
 if(!d||typeof d!=="object"||Array.isArray(d))throw Error("Invalid test RPC result");
 return d;
}
export function createPrimaryTestPurchaseRoutes(deps:{buyerDb?:(e:Bindings)=>IDatabaseClient;reconcileDb?:(e:Bindings)=>IDatabaseClient;send?:(input:string,init:RequestInit)=>Promise<Response>;now?:()=>number}={}){
 const app=new Hono<{Bindings:Bindings;Variables:Variables}>();
 const buyers=deps.buyerDb??(e=>createNeonClient(e.PRIMARY_TEST_PURCHASE_DATABASE_URL!,e.ENVIRONMENT));
 const reconcilers=deps.reconcileDb??(e=>createNeonClient(e.PRIMARY_TEST_PURCHASE_RECONCILER_DATABASE_URL!,e.ENVIRONMENT));
 app.onError(e=>e instanceof SandboxCheckoutError?fail(e.status,e.code):fail(503,"TEST_PURCHASE_NOT_READY"));
 app.use("*",bodyLimit({maxSize:65536,onError:()=>fail(413,"PAYLOAD_TOO_LARGE")}));
 app.all("/:surface/:operation",async c=>{
  const e=c.env,{surface,operation}=c.req.param(),url=new URL(c.req.url);
  if(url.origin!==inside||url.search||c.req.header("X-Velnox-Test-Purchase-Gateway")!=="1")return fail(403,"FORBIDDEN");
  if(surface==="stripe"&&operation==="webhook"){
   if(c.req.method!=="POST")return fail(405,"METHOD_NOT_ALLOWED");
   if(c.req.header("Authorization")||c.req.header("Cookie")||c.req.header("Origin"))return fail(403,"FORBIDDEN");
   if(!reconcileConfig(e))return fail(503,"TEST_PURCHASE_NOT_READY");
   if(!/^application\/json(?:\s*;|$)/i.test(c.req.header("Content-Type")??""))return fail(415,"VALIDATION_ERROR");
   const event=await verifyTestPurchaseStripeWebhook(await c.req.text(),c.req.header("Stripe-Signature"),e.PRIMARY_TEST_PURCHASE_STRIPE_WEBHOOK_SECRET!,e.PRIMARY_TEST_PURCHASE_STRIPE_ACCOUNT!,deps.now?.()??Date.now());
   if(!event)return ok({testOnly:true,ignored:true});
   const db=reconcilers(e);
   if(!await testPurchaseRoleScoped(db,reconcilerRole,eventFns))return fail(503,"TEST_PURCHASE_NOT_READY");
   const r=await rpc(db,"test_purchase_reconcile",[event.eventId,event.type,event.batchId,event.sessionId,event.amountSatang,event.currency,event.paymentStatus,event.paymentIntentId]);
   if(r.error)return error(r.error);
   return ["recorded","duplicate"].includes(r.result)?ok({testOnly:true,result:r.result}):fail(503,"TEST_PURCHASE_NOT_READY");
  }
  if(!["web","mobile"].includes(surface)||!["status","issue","start","receipt"].includes(operation))return fail(404,"NOT_FOUND");
  const read=operation==="status";
  if(c.req.method!==(read?"GET":"POST"))return fail(405,"METHOD_NOT_ALLOWED");
  let token:string|undefined;
  if(surface==="web"){
   if(c.req.header("Origin")!==site||c.req.header("Authorization")||c.req.header("Sec-Fetch-Site")==="cross-site")return fail(403,"FORBIDDEN");
   token=/^velnox_provisional=([a-f0-9]{64})$/.exec(c.req.header("Cookie")??"")?.[1];
  }else{
   if(c.req.header("Cookie")||c.req.header("Origin")||c.req.header("Sec-Fetch-Site"))return fail(403,"FORBIDDEN");
   token=/^Bearer ([a-f0-9]{64})$/.exec(c.req.header("Authorization")??"")?.[1];
  }
  if(!token)return fail(401,"UNAUTHORIZED");
  const expectedOwner=c.req.header("X-Velnox-Test-Purchase-Owner");
  if(!expectedOwner||!uuid.test(expectedOwner))return fail(400,"VALIDATION_ERROR");
  if(operation==="receipt"?!buyerConfig(e):!newConfig(e))return fail(503,"TEST_PURCHASE_NOT_READY");
  const db=buyers(e);
  if(!await testPurchaseRoleScoped(db,buyerRole,buyerFns))return fail(503,"TEST_PURCHASE_NOT_READY");
  const digest=await hashToken(token);
  if((await rpc(db,"test_purchase_ready",[digest,surface,expectedOwner])).buyerReady!==true)return fail(401,"UNAUTHORIZED");
  const provider=operation==="receipt"?null:createTestPurchaseStripeClient(e.PRIMARY_TEST_PURCHASE_STRIPE_KEY!,e.PRIMARY_TEST_PURCHASE_STRIPE_METHOD_CONFIG!,e.PRIMARY_TEST_PURCHASE_STRIPE_ACCOUNT!,deps.send);
  if(provider&&(!await testPurchaseRoleScoped(reconcilers(e),reconcilerRole,eventFns)||!await provider.ready()))return fail(503,"TEST_PURCHASE_NOT_READY");
  if(read)return ok({enabled:true,testOnly:true,shippingEnvironment:"simulation",paymentEnvironment:"stripe_sandbox",currency:"THB",fulfillable:false});
  if(!/^application\/json(?:\s*;|$)/i.test(c.req.header("Content-Type")??""))return fail(415,"VALIDATION_ERROR");
  const raw=await c.req.text();if(new TextEncoder().encode(raw).length>16384)return fail(413,"PAYLOAD_TOO_LARGE");
  let input:Record<string,any>;try{input=JSON.parse(raw);if(!input||typeof input!=="object"||Array.isArray(input))throw Error("bad input");}catch{return fail(400,"VALIDATION_ERROR");}
  if(operation==="issue"){
   const {confirmSimulation,requestId,confirmedAmountSatang,...quote}=input;
   const parsed=parseTestQuoteRequest(quote);
   if(confirmSimulation!==true||typeof requestId!=="string"||!uuid.test(requestId)||!Number.isSafeInteger(confirmedAmountSatang)||confirmedAmountSatang<100||confirmedAmountSatang>99999900||confirmedAmountSatang%100!==0||
    !parsed.success||(!parsed.data.buyNow&&!parsed.data.cartItemIds))return fail(400,"VALIDATION_ERROR");
   const q=parsed.data;
   const r=await rpc(db,"test_purchase_issue",[digest,surface,expectedOwner,q.addressId,q.cartItemIds??null,q.buyNow?.productId??null,q.buyNow?.variantId??null,q.buyNow?.quantity??null,JSON.stringify(q.selections),requestId.toLowerCase(),confirmedAmountSatang]);
   if(r.error)return error(r.error);
   const b=batch(r);return b&&b.amountSatang===confirmedAmountSatang?ok(visible(b)):fail(503,"TEST_PURCHASE_NOT_READY");
  }
  if(Object.keys(input).length!==(operation==="receipt"?1:2)||typeof input.batchId!=="string"||!uuid.test(input.batchId)||(operation==="start"&&input.confirmSimulation!==true))return fail(400,"VALIDATION_ERROR");
  const r=await rpc(db,"test_purchase_status",[digest,surface,expectedOwner,input.batchId.toLowerCase()]);
  if(r.error)return error(r.error);
  const b=batch(r);if(!b||b.id!==input.batchId.toLowerCase())return fail(503,"TEST_PURCHASE_NOT_READY");
  if(operation==="receipt")return ok(visible(b));
  const session=await provider!.open(b);
  if(!session)return ok({...visible(b),checkoutUrl:null});
  const attached=await rpc(db,"test_purchase_attach",[digest,surface,expectedOwner,b.id,session.sessionId]);
  if(attached.error)return error(attached.error);
  const next=batch(attached);
  if(!next||next.id!==b.id||next.amountSatang!==b.amountSatang||next.sessionId!==session.sessionId)return fail(503,"TEST_PURCHASE_NOT_READY");
  return ok({...visible(next),checkoutUrl:next.status==="open"?session.url:null});
 });
 return app;
}
export const primaryTestPurchaseRoutes=createPrimaryTestPurchaseRoutes();
