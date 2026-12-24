import {test,expect} from "bun:test";
import {PrimaryStripeSandboxClient,verifyPrimaryStripeWebhook} from "../src/modules/finance/primary-checkout-reconcile.js";
const account="acct_1UKCn2Kp4iwMdWLy", key="rk_test_"+"Fixture", pmc="pmc_Fixture", secret="whsec_"+"Fixture".repeat(5);
const id=crypto.randomUUID(), expiry=Math.floor(Date.now()/1000)+2700;
const batch={id,amountSatang:13000,currency:"THB" as const,testOnly:true as const,expiresAt:new Date(expiry*1000).toISOString(),status:"reserved"};
const session={id:"cs_test_Fixture",object:"checkout.session",livemode:false,status:"open",payment_status:"unpaid",mode:"payment",currency:"thb",amount_total:13000,client_reference_id:id,expires_at:expiry,metadata:{checkout_batch_id:id,checkout_contract:"primary_checkout_v1",stripe_account_id:account},url:"https://checkout.stripe.com/c/pay/cs_test_Fixture"};
function provider(overrides:Record<string,unknown>={}){
 const calls:string[]=[];
 const send=async(url:string,init:RequestInit)=>{
  calls.push(url);expect(init.redirect).toBe("manual");expect(new Headers(init.headers).get("Stripe-Version")).toBe("2026-12-16.endive");
  if(url.endsWith("/account"))return Response.json({object:"account",id:account,charges_enabled:true});
  if(url.endsWith("/"+pmc))return Response.json({object:"payment_method_configuration",id:pmc,livemode:false,active:true,card:{available:true,display_preference:{value:"on"}}});
  if(init.method==="POST"){
   expect(new Headers(init.headers).get("Idempotency-Key")).toBe("velnox-primary-sandbox-checkout-"+id);
   const body=init.body as URLSearchParams;
   expect(body.get("line_items[0][price_data][unit_amount]")).toBe("13000");
   expect(body.get("payment_method_types")).toBeNull();expect(body.get("customer_email")).toBeNull();
   expect(body.get("metadata[checkout_contract]")).toBe("primary_checkout_v1");
   expect(body.get("success_url")).toBe("https://velshop.pages.dev/checkout/return?batchId="+id);expect(body.get("cancel_url")).toBe("https://velshop.pages.dev/checkout/return?batchId="+id);
  }
  return Response.json({...session,...overrides});
 };
 return {client:new PrimaryStripeSandboxClient(key,pmc,account,send),calls};
}
test("restricted test key and exact Sandbox account, validated creation and read-only resume",async()=>{
 expect(()=>new PrimaryStripeSandboxClient("sk_test_"+"Fixture",pmc,account)).toThrow();
 expect(()=>new PrimaryStripeSandboxClient("rk_live_"+"Fixture",pmc,account)).toThrow();
 expect(()=>new PrimaryStripeSandboxClient(key,pmc,"acct_Wrong")).toThrow();
 const {client,calls}=provider();
 expect(await client.ready()).toBe(true);
 expect((await client.open(batch))?.sessionId).toBe(session.id);
 expect((await client.open({...batch,status:"open",sessionId:session.id}))?.sessionId).toBe(session.id);
 expect(calls.filter(x=>x.endsWith("/checkout/sessions"))).toHaveLength(1);
 expect(calls.filter(x=>x.endsWith("/checkout/sessions/"+session.id))).toHaveLength(1);
 await expect(client.open({...batch,expiresAt:new Date(Date.now()+1000).toISOString()})).rejects.toMatchObject({code:"CHECKOUT_EXPIRED"});
});
test("provider mismatch cannot hand out URL, and terminal status cannot mutate stock",async()=>{
 for(const x of [{livemode:true},{amount_total:1},{currency:"usd"},{url:"https://evil.invalid"},{metadata:{checkout_batch_id:id}},{expires_at:expiry+1}]){
  await expect(provider(x).client.open(batch)).rejects.toMatchObject({code:"STRIPE_RESPONSE_INVALID"});
 }
 expect(await provider({status:"complete",payment_status:"paid"}).client.open({...batch,status:"open",sessionId:session.id})).toBeNull();
 const redirect=new PrimaryStripeSandboxClient(key,pmc,account,async()=>new Response(null,{status:302,headers:{Location:"https://evil.invalid"}}));
 expect(await redirect.ready()).toBe(false);
});
const stamp=1800000000;
async function sign(raw:string){const e=new TextEncoder(),k=await crypto.subtle.importKey("raw",e.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);return "t="+stamp+",v1="+Array.from(new Uint8Array(await crypto.subtle.sign("HMAC",k,e.encode(stamp+"."+raw)))).map(x=>x.toString(16).padStart(2,"0")).join("");}
function event(overrides:Record<string,unknown>={},sessionOverrides:Record<string,unknown>={}){
 return JSON.stringify({object:"event",id:"evt_Fixture",livemode:false,type:"checkout.session.completed",account,data:{object:{...session,status:"complete",payment_status:"paid",payment_intent:"pi_Fixture",...sessionOverrides}},...overrides});
}
test("signed primary events only, ignore unrelated after signature and reject wrong account, live, forged or malformed primary events",async()=>{
 const raw=event();
 const unrelated=event({},{metadata:{},client_reference_id:null});
 expect(await verifyPrimaryStripeWebhook(unrelated,await sign(unrelated),secret,account,stamp*1000)).toBeNull();
 await expect(verifyPrimaryStripeWebhook(unrelated,"t="+stamp+",v1="+"0".repeat(64),secret,account,stamp*1000)).rejects.toMatchObject({code:"WEBHOOK_REJECTED"});
 expect((await verifyPrimaryStripeWebhook(raw,await sign(raw),secret,account,stamp*1000))?.batchId).toBe(id);
 await expect(verifyPrimaryStripeWebhook(raw,"t="+stamp+",v1="+"0".repeat(64),secret,account,stamp*1000)).rejects.toMatchObject({code:"WEBHOOK_REJECTED"});
 for(const body of [event({account:"acct_Other"}),event({livemode:true}),event({},{metadata:{checkout_contract:"primary_checkout_v1",checkout_batch_id:id,stripe_account_id:"acct_Other"}}),event({type:"checkout.session.async_payment_failed"},{status:"open",payment_status:"unpaid",payment_intent:null})]){
  await expect(verifyPrimaryStripeWebhook(body,await sign(body),secret,account,stamp*1000)).rejects.toMatchObject({code:"WEBHOOK_REJECTED"});
 }
});
