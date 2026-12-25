import assert from "node:assert/strict";
import {onRequest as webRoot} from "../functions/api/auth/[[route]].js";
import {onRequest as mobileRoot} from "../functions/api/mobile-auth/[[route]].js";
import {onRequest as webApp} from "../apps/velshop/functions/api/auth/[[route]].js";
import {onRequest as mobileApp} from "../apps/velshop/functions/api/mobile-auth/[[route]].js";
const site="https://velshop.pages.dev",owner="11111111-1111-4111-8111-111111111111",orderId="22222222-2222-4222-8222-222222222222",requestId="33333333-3333-4333-8333-333333333333",token="a".repeat(64),body={orderId,requestId};
let calls=0,wrong=false,fail=false;
const env={VELNOX_API:{fetch:async r=>{
 calls++;assert.match(r.url,/^https:\/\/velnox-identity.internal\/api\/primary-reorder\/(web|mobile)\/order$/);assert.equal(r.method,"POST");assert.equal(r.headers.get("X-Velnox-Reorder-Gateway"),"1");assert.equal(r.headers.get("X-Velnox-Reorder-Owner"),owner);assert.deepEqual(await r.json(),body);
 if(fail)return Response.json({success:false,error:{code:"STOCK_UNAVAILABLE",message:"raw should not pass"}},{status:409});
 return Response.json({success:true,data:{owner:wrong?orderId:owner,...body,cartOnly:true,alreadyApplied:false,addedLines:2,addedUnits:3,privateData:"not returned"}});
}}};
for(const [handler,surface] of [[webRoot,"web"],[webApp,"web"],[mobileRoot,"mobile"],[mobileApp,"mobile"]]){
 const mobile=surface==="mobile",url=site+"/api/"+(mobile?"mobile-auth":"auth")+"/provisional/reorder";
 const auth=mobile?{Authorization:"Bearer "+token}:{Origin:site,Cookie:"velnox_provisional="+token};
 const h={...auth,"X-Velnox-Reorder-Owner":owner,"Content-Type":"application/json"};
 const request=(header={},payload=body)=>handler({request:new Request(url,{method:"POST",headers:header,body:JSON.stringify(payload)}),env});
 assert.equal((await request(mobile?{}:{Origin:site})).status,401);
 assert.equal((await request({...h,Origin:"https://untrusted.invalid"})).status,403);
 assert.equal((await request(h,{...body,price:1})).status,400);
 const r=await request(h);assert.equal(r.status,200);assert.deepEqual((await r.json()).data,{owner,...body,cartOnly:true,alreadyApplied:false,addedLines:2,addedUnits:3});
 wrong=true;assert.equal((await request(h)).status,503);wrong=false;
 fail=true;const e=await request(h);assert.equal(e.status,409);assert.equal((await e.json()).error.code,"STOCK_UNAVAILABLE");fail=false;
}
assert.equal(calls,12);console.log("PASS primary reorder exact root/app web/mobile, owner fence, strict request, projected receipt and error");
