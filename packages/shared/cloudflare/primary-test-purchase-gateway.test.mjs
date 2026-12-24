import {test} from "node:test";
import assert from "node:assert/strict";
import {primaryTestPurchaseGateway} from "./primary-test-purchase-gateway.mjs";
const url="https://velshop.pages.dev",prefix="/api/auth/provisional/commerce/test-purchase/",mobile="/api/mobile-auth/provisional/commerce/test-purchase/";
const cookie={Cookie:"velnox_provisional="+"a".repeat(64),Origin:url,"Content-Type":"application/json"};
function req(path,headers={},method="POST"){return new Request(url+path,{method,headers,...(method==="POST"?{body:"{}"}:{})})}
test("test purchase gateway fails closed and never forwards browser credentials cross-surface",async()=>{
 const calls=[];
 const env={PRIMARY_TEST_PURCHASE_ENABLED:"1",PRIMARY_TEST_PURCHASE_RECONCILE_ENABLED:"1",VELNOX_API:{async fetch(r){calls.push(r);return Response.json({success:true,data:{testOnly:true}})}}};
 for(const [r,code] of [
 [req(prefix+"issue",{...cookie,Origin:"https://evil.invalid"}),403],
 [req(prefix+"issue",{...cookie,"Sec-Fetch-Site":"cross-site"}),403],
 [req(mobile+"issue",{...cookie,Authorization:"Bearer "+"a".repeat(64)}),403],
 [req(prefix+"issue",{"Content-Type":"application/json",Origin:url}),401],
 [req(prefix+"issue?unexpected=1",cookie),404],
 [req(prefix+"unknown",cookie),404],
 [req(prefix+"start",cookie,"GET"),405],
 [req("/api/stripe-sandbox/test-purchase",{...cookie,"Stripe-Signature":"fixture"}),403]
 ])assert.equal((await primaryTestPurchaseGateway({request:r,env})).status,code);
 assert.equal(calls.length,0);
 assert.equal((await primaryTestPurchaseGateway({request:req(prefix+"issue",cookie),env})).status,200);
 assert.equal(new URL(calls[0].url).pathname,"/api/primary-test-purchase/web/issue");
 assert.equal(calls[0].headers.get("X-Velnox-Test-Purchase-Gateway"),"1");
 assert.equal((await primaryTestPurchaseGateway({request:req(mobile+"receipt",{Authorization:"Bearer "+"b".repeat(64),"Content-Type":"application/json"}),env})).status,200);
 assert.equal(new URL(calls[1].url).pathname,"/api/primary-test-purchase/mobile/receipt");
 assert.equal(calls[1].headers.get("Cookie"),null);
 env.PRIMARY_TEST_PURCHASE_ENABLED="0";
 assert.equal((await primaryTestPurchaseGateway({request:req(prefix+"issue",cookie),env})).status,503);
 assert.equal((await primaryTestPurchaseGateway({request:req(prefix+"receipt",cookie),env})).status,200);
 assert.equal((await primaryTestPurchaseGateway({request:req("/api/stripe-sandbox/test-purchase",{"Stripe-Signature":"fixture","Content-Type":"application/json"}),env})).status,200);
 assert.equal(new URL(calls.at(-1).url).pathname,"/api/primary-test-purchase/stripe/webhook");
 env.PRIMARY_TEST_PURCHASE_RECONCILE_ENABLED="0";
 assert.equal((await primaryTestPurchaseGateway({request:req(prefix+"receipt",cookie),env})).status,503);
});
