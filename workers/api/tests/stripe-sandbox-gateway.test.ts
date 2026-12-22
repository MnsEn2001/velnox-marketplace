import {describe,test,expect} from "bun:test";
import {StripeSandboxClient,verifySandboxWebhook} from "../src/modules/finance/stripe-sandbox-gateway.js";
const id=crypto.randomUUID(),fakeKey="rk_test_localfixtureonly",secret="whsec_localfixtureonly1234567890";
const timestamp=1_800_000_000;
const rawEvent=(overrides:Record<string,unknown>={},session:Record<string,unknown>={})=>JSON.stringify({id:"evt_test123",object:"event",livemode:false,type:"checkout.session.completed",data:{object:{id:"cs_test_fixture",livemode:false,object:"checkout.session",mode:"payment",status:"complete",metadata:{checkout_batch_id:id},client_reference_id:id,amount_total:42500,currency:"thb",payment_status:"paid",payment_intent:"pi_fixture",...session}},...overrides});
const sign=async(raw:string,t=timestamp)=>{
 const e=new TextEncoder(),k=await crypto.subtle.importKey("raw",e.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const sig=await crypto.subtle.sign("HMAC",k,e.encode(t+"."+raw));
 return "t="+t+",v1="+[...new Uint8Array(sig)].map(x=>x.toString(16).padStart(2,"0")).join("");
};
describe("sandbox-only Checkout transport and verified events (no Stripe/network calls)",()=>{
 test("creates only one exact server amount with stable idempotency and fixed safe URLs",async()=>{
  const expire=Math.floor(Date.now()/1000)+2700,expected={id,amountSatang:42500,currency:"THB" as const,expiresAt:new Date(expire*1000).toISOString(),testOnly:true as const};
  let calls=0;
  const client=new StripeSandboxClient(fakeKey,"pmc_testFixture",async(input,init)=>{
   calls++;
   expect(input).toBe("https://api.stripe.com/v1/checkout/sessions");
   const h=new Headers(init?.headers),body=init?.body as URLSearchParams;
   expect(h.get("Idempotency-Key")).toBe("velnox-sandbox-checkout-"+id);
   expect(body.get("line_items[0][price_data][unit_amount]")).toBe("42500");
   expect(body.get("payment_method_types")).toBeNull();
   expect(body.get("payment_method_configuration")).toBe("pmc_testFixture");
   expect(body.get("adaptive_pricing[enabled]")).toBe("false");
   expect(body.get("client_reference_id")).toBe(id);
   expect(body.get("success_url")).toStartWith("https://velshop.pages.dev/");
   expect(body.get("customer_email")).toBeNull();
   return Response.json({id:"cs_test_fixture",object:"checkout.session",livemode:false,amount_total:42500,currency:"thb",client_reference_id:id,metadata:{checkout_batch_id:id},mode:"payment",status:"open",payment_status:"unpaid",url:"https://checkout.stripe.com/c/pay/cs_test_fixture",expires_at:expire});
  });
  expect((await client.createCheckoutSession(expected)).sessionId).toBe("cs_test_fixture");
  expect((await client.createCheckoutSession(expected)).sessionId).toBe("cs_test_fixture");
  expect(calls).toBe(2);
  expect(()=>new StripeSandboxClient("sk_live_never","pmc_testFixture")).toThrow("not configured");
  expect(()=>new StripeSandboxClient(fakeKey,"")).toThrow("not configured");
  const invalid=new StripeSandboxClient(fakeKey,"pmc_testFixture",async()=>Response.json({livemode:true,id:"cs_live_x"}));
  await expect(invalid.createCheckoutSession(expected)).rejects.toMatchObject({code:"STRIPE_RESPONSE_INVALID"});
 });
 test("valid signature yields exact sandbox identity; missing, forged, stale, live and paid-amount/state mismatches rejected",async()=>{
  const raw=rawEvent(),signature=await sign(raw),now=timestamp*1000;
  expect(await verifySandboxWebhook(raw,signature,secret,now)).toEqual({eventId:"evt_test123",type:"checkout.session.completed",batchId:id,sessionId:"cs_test_fixture",amountSatang:42500,currency:"THB",paymentStatus:"paid",paymentIntentId:"pi_fixture"});
  for(const [body,sig] of [[raw,undefined],[raw,"t="+timestamp+",v1="+"0".repeat(64)],[raw.replace("42500","42499"),signature],[raw,await sign(raw,timestamp-301)]] as const)
   await expect(verifySandboxWebhook(body,sig,secret,now)).rejects.toMatchObject({code:"WEBHOOK_REJECTED"});
  for(const body of [rawEvent({livemode:true}),rawEvent({}, {livemode:true}),rawEvent({}, {id:"cs_live_fixture"}),rawEvent({}, {currency:"usd"}),rawEvent({}, {status:"open"}),rawEvent({}, {payment_intent:null}),rawEvent({type:"checkout.session.async_payment_succeeded"},{payment_status:"unpaid"})])
   await expect(verifySandboxWebhook(body,await sign(body),secret,now)).rejects.toMatchObject({code:"WEBHOOK_REJECTED"});
  const asyncPending=rawEvent({}, {payment_status:"unpaid"});
  expect((await verifySandboxWebhook(asyncPending,await sign(asyncPending),secret,now))?.paymentStatus).toBe("unpaid");
  const unrelated=rawEvent({type:"customer.created"});
  expect(await verifySandboxWebhook(unrelated,await sign(unrelated),secret,now)).toBeNull();
 });
});
