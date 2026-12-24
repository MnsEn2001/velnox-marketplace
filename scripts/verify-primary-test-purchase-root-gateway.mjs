import assert from "node:assert/strict";
import {onRequest as web} from "../functions/api/auth/[[route]].js";
import {onRequest as mobile} from "../functions/api/mobile-auth/[[route]].js";
import {onRequest as webhook} from "../functions/api/stripe-sandbox/test-purchase.js";
const site="https://velshop.pages.dev",token="1".repeat(64);
const env={PRIMARY_TEST_PURCHASE_ENABLED:"1",PRIMARY_TEST_PURCHASE_RECONCILE_ENABLED:"1",VELNOX_API:{fetch:async req=>{
 assert.match(req.url,/^https:\/\/velnox-identity\.internal\/api\/primary-test-purchase\/(web|mobile|stripe)\/(status|receipt|webhook)$/);
 assert.equal(req.headers.get("X-Velnox-Test-Purchase-Gateway"),"1");
 return Response.json({success:true,data:{testOnly:true}});
}}};
for(const [handler,prefix,headers] of [[web,"auth",{Cookie:"velnox_provisional="+token}],[mobile,"mobile-auth",{Authorization:"Bearer "+token}]]){
 const status=site+"/api/"+prefix+"/provisional/commerce/test-purchase/status";
 assert.equal((await handler({request:new Request(status,{headers}),env})).status,200);
 assert.equal((await handler({request:new Request(status,{headers}),env:{...env,PRIMARY_TEST_PURCHASE_ENABLED:"0"}})).status,503);
 assert.equal((await handler({request:new Request(status),env})).status,401);
 const receipt=status.replace(/status$/,"receipt");
 assert.equal((await handler({request:new Request(receipt,{method:"POST",headers:{...headers,...(prefix==="auth"?{Origin:site}:{}),"Content-Type":"application/json"},body:"{}"}),env:{...env,PRIMARY_TEST_PURCHASE_ENABLED:"0"}})).status,200);
}
const route=site+"/api/stripe-sandbox/test-purchase";
assert.equal((await webhook({request:new Request(route,{method:"POST",headers:{"Content-Type":"application/json","Stripe-Signature":"fixture"},body:"{}"}),env})).status,200);
assert.equal((await webhook({request:new Request(route,{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"}),env})).status,403);
console.log("PASS root Pages test purchase web/mobile/webhook dispatch; default-off, auth and paused receipt gates");
