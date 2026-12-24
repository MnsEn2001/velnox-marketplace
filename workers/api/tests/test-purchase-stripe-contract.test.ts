import {test} from "node:test";
import assert from "node:assert/strict";
import {createTestPurchaseStripeClient,PrimaryStripeSandboxClient,verifyPrimaryStripeWebhook,verifyTestPurchaseStripeWebhook} from "../src/modules/finance/primary-checkout-reconcile.js";
const account="acct_1UKCn2Kp4iwMdWLy", key="rk_test_Fixture", pmc="pmc_Fixture", secret="whsec_"+"Fixture".repeat(5);
const id=crypto.randomUUID(),expiry=Math.floor(Date.now()/1000)+2700;
const batch={id,amountSatang:13000,currency:"THB" as const,testOnly:true as const,expiresAt:new Date(expiry*1000).toISOString(),status:"reserved",shippingEnvironment:"simulation",paymentEnvironment:"stripe_sandbox",fulfillable:false};
const session={id:"cs_test_Fixture",object:"checkout.session",livemode:false,status:"open",payment_status:"unpaid",mode:"payment",currency:"thb",amount_total:13000,client_reference_id:id,expires_at:expiry,metadata:{checkout_batch_id:id,checkout_contract:"primary_test_purchase_v1",stripe_account_id:account},url:"https://checkout.stripe.com/c/pay/cs_test_Fixture"};
function fixture(ready=true,overrides:Record<string,unknown>={}){
 let posts=0;
 const send=async(url:string,init:RequestInit)=>{
  if(url.endsWith("/account"))return Response.json({object:"account",id:account,charges_enabled:ready});
  if(url.endsWith("/"+pmc))return Response.json({object:"payment_method_configuration",id:pmc,livemode:false,active:true,card:{available:true,display_preference:{value:"on"}}});
  if(init.method==="POST"){
   posts++;
   const p=init.body as URLSearchParams;
   assert.equal(p.get("metadata[checkout_contract]"),"primary_test_purchase_v1");
   assert.equal(p.get("payment_intent_data[metadata][checkout_contract]"),"primary_test_purchase_v1");
   assert.equal(p.get("customer_email"),null);
   assert.match(p.get("line_items[0][price_data][product_data][name]")!,/TEST ONLY/);
   assert.equal(p.get("success_url"),"https://velshop.pages.dev/checkout/return?testBatchId="+id);
   assert.equal(new Headers(init.headers).get("Idempotency-Key"),"velnox-test-purchase-"+id);
  }
  return Response.json({...session,...overrides});
 };
 return {client:createTestPurchaseStripeClient(key,pmc,account,send),send,posts:()=>posts};
}
test("test shipping requires explicit non-fulfillable contract, refuses unready account and isolates provider session",async()=>{
 const blocked=fixture(false);
 assert.equal(await blocked.client.ready(),false);
 await assert.rejects(blocked.client.open(batch),{code:"STRIPE_NOT_READY"});
 assert.equal(blocked.posts(),0);
 const ok=fixture();
 await assert.rejects(ok.client.open({...batch,fulfillable:true}),{code:"INVALID_BATCH"});
 const normal=new PrimaryStripeSandboxClient(key,pmc,account,ok.send);
 await assert.rejects(normal.open(batch),{code:"INVALID_BATCH"});
 assert.equal(ok.posts(),0);
 assert.equal((await ok.client.open(batch))?.sessionId,session.id);
 assert.equal(ok.posts(),1);
 await assert.rejects(fixture(true,{metadata:{...session.metadata,checkout_contract:"primary_checkout_v1"}}).client.open(batch),{code:"STRIPE_RESPONSE_INVALID"});
 await assert.rejects(fixture(true,{livemode:true}).client.open(batch),{code:"STRIPE_RESPONSE_INVALID"});
});
const stamp=1800000000;
async function sign(raw:string){const e=new TextEncoder(),k=await crypto.subtle.importKey("raw",e.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);return "t="+stamp+",v1="+Array.from(new Uint8Array(await crypto.subtle.sign("HMAC",k,e.encode(stamp+"."+raw)))).map(x=>x.toString(16).padStart(2,"0")).join("");}
function event(contract:string){return JSON.stringify({object:"event",id:"evt_Fixture",livemode:false,type:"checkout.session.completed",account,data:{object:{...session,status:"complete",payment_status:"paid",payment_intent:"pi_Fixture",metadata:{...session.metadata,checkout_contract:contract}}}});}
test("signed test and genuine-shipping contracts never reconcile across ledgers",async()=>{
 const simulated=event("primary_test_purchase_v1"),normal=event("primary_checkout_v1");
 assert.equal(await verifyPrimaryStripeWebhook(simulated,await sign(simulated),secret,account,stamp*1000),null);
 assert.equal(await verifyTestPurchaseStripeWebhook(normal,await sign(normal),secret,account,stamp*1000),null);
 assert.equal((await verifyTestPurchaseStripeWebhook(simulated,await sign(simulated),secret,account,stamp*1000))?.batchId,id);
 await assert.rejects(verifyTestPurchaseStripeWebhook(simulated,"t="+stamp+",v1="+"0".repeat(64),secret,account,stamp*1000),{code:"WEBHOOK_REJECTED"});
});
