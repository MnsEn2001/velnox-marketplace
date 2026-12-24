// Payment-only Stripe Sandbox; canonical primary marketplace records, not legacy QA.
import {SandboxCheckoutError,verifySandboxWebhook,type SandboxBatch,type SandboxSession,type VerifiedSandboxEvent} from "./stripe-sandbox-gateway.js";
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const SESSION=/^cs_test_[A-Za-z0-9_]{1,250}$/;
const ACCOUNT="acct_1UKCn2Kp4iwMdWLy";
const CONTRACT="primary_checkout_v1";
const fail=(code:string,status=503):never=>{throw new SandboxCheckoutError(status,code,"Primary Sandbox Checkout unavailable; existing reservation is preserved.");};
export type PrimaryStripeBatch=SandboxBatch & {status:string;sessionId?:string|null};
export class PrimaryStripeSandboxClient {
 constructor(private readonly key:string,private readonly configuration:string,private readonly expectedAccount:string,private readonly send:(input:string,init:RequestInit)=>Promise<Response>=(input,init)=>fetch(input,init)){
  if(!/^rk_test_[A-Za-z0-9]+$/.test(key)||!/^pmc_[A-Za-z0-9]+$/.test(configuration)||expectedAccount!==ACCOUNT)fail("STRIPE_NOT_CONFIGURED");
 }
 private async request(path:string,method:"GET"|"POST",body?:URLSearchParams,idempotencyKey?:string):Promise<Record<string,any>>{
  const controller=new AbortController(),deadline=setTimeout(()=>controller.abort(),15000);
  try{
   const response=await this.send("https://api.stripe.com/v1/"+path,{method,redirect:"manual",signal:controller.signal,headers:{
    Authorization:"Bearer "+this.key,"Stripe-Version":"2026-12-16.endive",
    ...(body?{"Content-Type":"application/x-www-form-urlencoded"}:{}),
    ...(idempotencyKey?{"Idempotency-Key":idempotencyKey}:{}),
   },body});
   if(!response.ok||response.redirected)fail("STRIPE_NOT_READY");
   const value=await response.json();
   if(!value||typeof value!=="object"||Array.isArray(value))fail("STRIPE_RESPONSE_INVALID");
   return value as Record<string,any>;
  }catch{ return fail("STRIPE_NOT_READY"); }finally{clearTimeout(deadline);}
 }
 async ready():Promise<boolean>{
  try{
   const account=await this.request("account","GET");
   if(account.object!=="account"||account.id!==this.expectedAccount||account.charges_enabled!==true)return false;
   const pmc=await this.request("payment_method_configurations/"+this.configuration,"GET");
   return pmc.object==="payment_method_configuration"&&pmc.id===this.configuration&&pmc.livemode===false&&pmc.active===true&&pmc.card?.available===true&&pmc.card?.display_preference?.value==="on";
  }catch{return false;}
 }
 async open(batch:PrimaryStripeBatch):Promise<SandboxSession|null>{
  if(!UUID.test(batch.id)||batch.testOnly!==true||batch.currency!=="THB"||!Number.isSafeInteger(batch.amountSatang)||batch.amountSatang<1||batch.amountSatang>99999999)fail("INVALID_BATCH",409);
  const expiry=Math.floor(Date.parse(batch.expiresAt)/1000),now=Math.floor(Date.now()/1000);
  if(!Number.isSafeInteger(expiry))fail("INVALID_BATCH",409);
  if(["paid","processing","expired","failed"].includes(batch.status))return null;
  if(batch.status!=="open"&&batch.status!=="reserved")fail("INVALID_BATCH",409);
  if(!await this.ready())fail("STRIPE_NOT_READY");
  let x:Record<string,any>;
  if(batch.status==="open"){
   if(!batch.sessionId||!SESSION.test(batch.sessionId))fail("SESSION_INVALID",409);
   x=await this.request("checkout/sessions/"+batch.sessionId,"GET");
  }else{
   if(batch.sessionId)fail("SESSION_INVALID",409);
   // Stripe idempotency is stable for this batch only. No new session after an ambiguous stale reservation.
   if(expiry<=now+1800||expiry>now+86400)fail("CHECKOUT_EXPIRED",409);
   const params=new URLSearchParams({
    mode:"payment","line_items[0][price_data][currency]":"thb","line_items[0][price_data][product_data][name]":"Velnox marketplace (sandbox)",
    "line_items[0][price_data][unit_amount]":String(batch.amountSatang),"line_items[0][quantity]":"1",
    payment_method_configuration:this.configuration,client_reference_id:batch.id,
    "metadata[checkout_batch_id]":batch.id,"metadata[checkout_contract]":CONTRACT,"metadata[stripe_account_id]":this.expectedAccount,
    "payment_intent_data[metadata][checkout_batch_id]":batch.id,"payment_intent_data[metadata][checkout_contract]":CONTRACT,
    "adaptive_pricing[enabled]":"false",success_url:"https://velshop.pages.dev/checkout/return?batchId="+batch.id,
    cancel_url:"https://velshop.pages.dev/checkout/return?batchId="+batch.id,expires_at:String(expiry),integration_identifier:"velnox-primary-sandbox-rmktxjpa",
   });
   x=await this.request("checkout/sessions","POST",params,"velnox-primary-sandbox-checkout-"+batch.id);
  }
  if(x.object!=="checkout.session"||x.livemode!==false||!SESSION.test(x.id)||x.amount_total!==batch.amountSatang||x.currency!=="thb"||
    x.client_reference_id!==batch.id||x.metadata?.checkout_batch_id!==batch.id||x.metadata?.checkout_contract!==CONTRACT||
    x.metadata?.stripe_account_id!==this.expectedAccount||x.mode!=="payment"||x.expires_at!==expiry||(batch.sessionId&&x.id!==batch.sessionId))
   fail("STRIPE_RESPONSE_INVALID");
  // Provider terminal state is NOT a reconciliation event; only signed event can transition stock.
  if(x.status!=="open"||x.payment_status!=="unpaid"||expiry<=now)return null;
  if(typeof x.url!=="string")fail("STRIPE_RESPONSE_INVALID");
  try{const url=new URL(x.url);if(url.protocol!=="https:"||url.host!=="checkout.stripe.com"||url.username||url.password)fail("STRIPE_RESPONSE_INVALID");}
  catch{return fail("STRIPE_RESPONSE_INVALID");}
  return {sessionId:x.id,url:x.url};
 }
}
/** Webhook secret is dedicated to the exact Sandbox account and primary checkout endpoint.
 * Account-owned events can omit account (Connect events have it). Metadata is signed too.
 * No provider API call needed and reconciliation continues if new charge acceptance stops.
 */
export async function verifyPrimaryStripeWebhook(raw:string,signature:string|undefined,secret:string,expectedAccount:string,now=Date.now()):Promise<VerifiedSandboxEvent|null>{
 if(expectedAccount!==ACCOUNT)fail("STRIPE_NOT_CONFIGURED");
 // Account-level Stripe webhooks also receive unrelated Checkout events.
 // Only AFTER raw signature, timestamp and test envelope verification may
 // a signed non-Velnox event be acknowledged as ignored, never reconciled.
 return verifySandboxWebhook(raw,signature,secret,now,signed=>{
  if((signed.account!==undefined&&signed.account!==expectedAccount)||(signed.context!==undefined&&signed.context!==expectedAccount))fail("WEBHOOK_REJECTED",400);
  const meta=signed.data?.object?.metadata;
  if(meta?.checkout_contract!==CONTRACT)return false;
  if(meta?.stripe_account_id!==expectedAccount)fail("WEBHOOK_REJECTED",400);
  if(signed.type==="checkout.session.async_payment_failed"&&signed.data?.object?.status!=="complete")fail("WEBHOOK_REJECTED",400);
  return true;
 });
}
