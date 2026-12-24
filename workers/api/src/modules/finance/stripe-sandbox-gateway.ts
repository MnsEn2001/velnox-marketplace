// Stripe Sandbox-only Checkout contract. This module is deliberately NOT mounted on any live route.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SESSION=/^cs_test_[A-Za-z0-9_]+$/;
const INTENT=/^pi_[A-Za-z0-9_]+$/;
const EVENT=/^evt_[A-Za-z0-9_]+$/;
const EVENTS=["checkout.session.completed","checkout.session.async_payment_succeeded","checkout.session.async_payment_failed","checkout.session.expired"] as const;
type CheckoutEventType=typeof EVENTS[number];
export class SandboxCheckoutError extends Error {
 constructor(readonly status:number,readonly code:string,message:string){super(message);}
}
export type SandboxBatch = {id:string;amountSatang:number;currency:"THB";expiresAt:string;testOnly:true};
export type SandboxSession = {sessionId:string;url:string};
export type VerifiedSandboxEvent = {eventId:string;type:CheckoutEventType;batchId:string;sessionId:string;amountSatang:number;currency:"THB";paymentStatus:"paid"|"unpaid";paymentIntentId:string|null};
const fail=(code:string,msg:string,status=409):never=>{throw new SandboxCheckoutError(status,code,msg);};

export class StripeSandboxClient {
 constructor(private readonly key:string,private readonly paymentMethodConfiguration:string,private readonly send:(input:string,init:RequestInit)=>Promise<Response>=globalThis.fetch.bind(globalThis),private readonly returnFlow:"qa"|"provisional"="qa"){
  // Sandbox never opens with live/unknown keys. Only a dedicated, approved
  // configuration with synchronous methods should be activated; delayed methods
  // still require webhooks and hold stock until terminal state.
  if(!/^(sk|rk)_test_[A-Za-z0-9]+$/.test(key)||!/^pmc_[A-Za-z0-9]+$/.test(paymentMethodConfiguration))
   fail("SANDBOX_NOT_CONFIGURED","Sandbox Checkout not configured.",503);
 }
 async createCheckoutSession(batch:SandboxBatch):Promise<SandboxSession>{
  if(batch.testOnly!==true||!UUID.test(batch.id)||batch.currency!=="THB"||!Number.isSafeInteger(batch.amountSatang)||batch.amountSatang<=0||batch.amountSatang>99999999)
    fail("INVALID_BATCH","Invalid server-owned checkout batch.");
  const expiresAt=Math.floor(Date.parse(batch.expiresAt)/1000);
  if(!Number.isInteger(expiresAt)||expiresAt<=Math.floor(Date.now()/1000)+1800||expiresAt>Math.floor(Date.now()/1000)+86400)
   fail("CHECKOUT_EXPIRED","Checkout needs a fresh reservation.");
  const params=new URLSearchParams({
    mode:"payment",
    "line_items[0][price_data][currency]":"thb",
    "line_items[0][price_data][product_data][name]":"Velnox marketplace (sandbox)",
    "line_items[0][price_data][unit_amount]":String(batch.amountSatang),
    "line_items[0][quantity]":"1",
    payment_method_configuration:this.paymentMethodConfiguration,
    client_reference_id:batch.id,
    "metadata[checkout_batch_id]":batch.id,
    "payment_intent_data[metadata][checkout_batch_id]":batch.id,
    "adaptive_pricing[enabled]":"false",
    success_url:this.returnFlow==="provisional"?"https://velshop.pages.dev/sandbox-checkout?orderId="+batch.id:"https://velshop.pages.dev/orders?checkout=return",
    cancel_url:this.returnFlow==="provisional"?"https://velshop.pages.dev/sandbox-checkout?orderId="+batch.id:"https://velshop.pages.dev/cart?checkout=cancel",
    expires_at:String(expiresAt),
    integration_identifier:"velnox-sandbox-bxevqfkt",
  });
  // Do not send email, shipping address, cookies, user's amount or payment information.
  // Stable provider idempotency key: retries after ambiguity must use this exact batch.
  const controller=new AbortController();const deadline=setTimeout(()=>controller.abort(),15000);
  let res:Response;try{res=await this.send("https://api.stripe.com/v1/checkout/sessions",{
    method:"POST",redirect:"error",signal:controller.signal,
    headers:{Authorization:"Bearer "+this.key,"Content-Type":"application/x-www-form-urlencoded",
      "Stripe-Version":"2026-11-18.endive","Idempotency-Key":"velnox-sandbox-checkout-"+batch.id},body:params,
  });}finally{clearTimeout(deadline);}
  if(!res.ok)fail("STRIPE_NOT_READY","Sandbox checkout is unavailable. Do not create a new reservation until reconciled.",503);
  const x=await res.json() as Record<string,any>;
  if(x.object!=="checkout.session"||x.livemode!==false||!SESSION.test(x.id)||x.amount_total!==batch.amountSatang||x.currency!=="thb"||
    x.client_reference_id!==batch.id||x.metadata?.checkout_batch_id!==batch.id||x.mode!=="payment"||x.status!=="open"||x.payment_status!=="unpaid"||typeof x.url!=="string"||x.expires_at!==expiresAt)
    fail("STRIPE_RESPONSE_INVALID","Unexpected sandbox Checkout response.",503);
  const url=new URL(x.url);
  if(url.protocol!=="https:"||url.host!=="checkout.stripe.com"||url.username||url.password)fail("STRIPE_RESPONSE_INVALID","Unexpected sandbox Checkout destination.",503);
  return {sessionId:x.id,url:x.url};
 }
}

const hex=(x:string)=>Uint8Array.from(x.match(/../g)!.map(v=>Number.parseInt(v,16)));
/** Verifies Stripe's raw-body signature and timestamp before decoding anything.
 * The returned object must still match the persisted session/batch/amount.
 * Secret never falls back to a placeholder; raw request data isn't logged.
 */
export async function verifySandboxWebhook(raw:string,signature:string|undefined,secret:string,now=Date.now(),acceptEvent?:(event:Record<string,any>)=>boolean):Promise<VerifiedSandboxEvent|null>{
 if(!/^whsec_[A-Za-z0-9]{16,}$/.test(secret)||!signature||signature.length>4096||!raw||new TextEncoder().encode(raw).length>65536)
  fail("WEBHOOK_REJECTED","Webhook rejected.",400);
 const parts=signature!.split(",").map(p=>p.trim());
 const times=parts.filter(p=>p.startsWith("t="));const sigs=parts.filter(p=>/^v1=[0-9a-f]{64}$/.test(p));
 const ts=times.length===1?times[0].slice(2):"";
 if(!/^\d{10}$/.test(ts)||sigs.length<1||sigs.length>8||Math.abs(now/1000-Number(ts))>300)fail("WEBHOOK_REJECTED","Webhook rejected.",400);
 const encoder=new TextEncoder();const key=await crypto.subtle.importKey("raw",encoder.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
 const signed=encoder.encode(ts+"."+raw);
 const checked=await Promise.all(sigs.map(s=>crypto.subtle.verify("HMAC",key,hex(s.slice(3)),signed)));
 if(!checked.some(Boolean))fail("WEBHOOK_REJECTED","Webhook rejected.",400);
 let e:any;try{e=JSON.parse(raw);}catch{fail("WEBHOOK_REJECTED","Webhook rejected.",400);}
 if(!e||e.object!=="event"||e.livemode!==false||!EVENT.test(e.id))fail("WEBHOOK_REJECTED","Webhook rejected.",400);
 if(!EVENTS.includes(e.type)||acceptEvent&&!acceptEvent(e))return null;
 const s=e.data?.object;
 if(!s||s.object!=="checkout.session"||s.livemode!==false||s.mode!=="payment"||!SESSION.test(s.id)||!UUID.test(s.metadata?.checkout_batch_id)||
  s.client_reference_id!==s.metadata.checkout_batch_id||s.currency!=="thb"||!Number.isSafeInteger(s.amount_total)||s.amount_total<=0||s.amount_total>99999999||
  !["paid","unpaid"].includes(s.payment_status)||!(s.payment_intent===null||INTENT.test(s.payment_intent)))
  fail("WEBHOOK_REJECTED","Webhook checkout mismatch.",400);
 if(s.payment_status==="paid"&&(!s.payment_intent||s.status!=="complete"))fail("WEBHOOK_REJECTED","Invalid paid event.",400);
 if(e.type==="checkout.session.async_payment_succeeded"&&s.payment_status!=="paid"||
   e.type==="checkout.session.async_payment_failed"&&s.payment_status!=="unpaid"||
   e.type==="checkout.session.expired"&&(s.status!=="expired"||s.payment_status!=="unpaid")||
   e.type==="checkout.session.completed"&&s.status!=="complete")fail("WEBHOOK_REJECTED","Webhook state mismatch.",400);
 return {eventId:e.id,type:e.type,batchId:s.metadata.checkout_batch_id,sessionId:s.id,amountSatang:s.amount_total,currency:"THB",paymentStatus:s.payment_status,paymentIntentId:s.payment_intent};
}
