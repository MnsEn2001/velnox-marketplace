import test from "node:test";
import assert from "node:assert/strict";
import {primaryCheckoutGateway} from "./primary-checkout-gateway.mjs";
const origin="https://velshop.pages.dev",cookie="velnox_provisional="+"a".repeat(64);
const browserPath="/api/auth/provisional/commerce/checkout/",mobilePath="/api/mobile-auth/provisional/commerce/checkout/";
const raw='{ "fixture": true, "spaced": 20 }';
const req=(path,headers={},method="POST",url=origin)=>new Request(url+path,{method,headers:{"Content-Type":"application/json",...headers},...(method==="GET"?{}:{body:raw})});
const harness=()=>{
 const forwarded=[];
 return {forwarded,env:{PRIMARY_CHECKOUT_ENABLED:"1",PRIMARY_CHECKOUT_RECONCILE_ENABLED:"1",VELNOX_API:{async fetch(request){forwarded.push(request);return Response.json({success:true,data:{testOnly:true}},{headers:{"Set-Cookie":"ignore=untrusted"}})}}}};
};
test("primary checkout gateway is default-off with canonical owner and CSRF boundaries",async()=>{
 const {forwarded,env}=harness();
 const h={Origin:origin,Cookie:cookie};
 for(const [r,flags,expected] of [
   [req(browserPath+"quote",h),{...env,PRIMARY_CHECKOUT_ENABLED:"0"},503],
   [req(browserPath+"quote",h),{...env,PRIMARY_CHECKOUT_RECONCILE_ENABLED:"0"},503],
   [req(browserPath+"quote",h,"POST","https://preview.velshop.pages.dev"),env,404],
   [req(browserPath+"quote",{Cookie:cookie}),env,403],
   [req(browserPath+"quote",{Origin:"https://bad.example",Cookie:cookie}),env,403],
   [req(browserPath+"quote",{...h,Cookie:cookie+"; "+cookie}),env,401],
   [req(mobilePath+"start",{Authorization:"Bearer "+"a".repeat(64),Cookie:cookie}),env,403],
   [req(mobilePath+"start"),env,401],
   [req("/api/stripe-sandbox/primary"),env,403],
   [req(browserPath+"status",h),env,405]
 ])assert.equal((await primaryCheckoutGateway({request:r,env:flags})).status,expected);
 assert.equal(forwarded.length,0);
});
test("keeps reconciliation/order reads available after new checkout pause, forwards exact raw signed bytes",async()=>{
 const {forwarded,env}=harness(),off={...env,PRIMARY_CHECKOUT_ENABLED:"0"},h={Origin:origin,Cookie:cookie};
 assert.equal((await primaryCheckoutGateway({request:req(browserPath+"start",h),env:off})).status,503);
 const r=await primaryCheckoutGateway({request:req(browserPath+"order",h),env:off});
 assert.equal(r.status,200);assert.equal(r.headers.get("Set-Cookie"),null);
 assert.equal(forwarded[0].url,"https://velnox-identity.internal/api/primary-checkout/web/order");
 assert.equal(forwarded[0].headers.get("Cookie"),cookie);
 assert.equal((await primaryCheckoutGateway({request:req(mobilePath+"order",{Authorization:"Bearer "+"b".repeat(64)}),env:off})).status,200);
 assert.equal(forwarded[1].headers.get("Cookie"),null);
 assert.equal((await primaryCheckoutGateway({request:req("/api/stripe-sandbox/primary",{"Stripe-Signature":"fixture-signature"}),env:off})).status,200);
 assert.equal(forwarded[2].headers.get("Stripe-Signature"),"fixture-signature");
 assert.equal(await forwarded[2].text(),raw);
});
