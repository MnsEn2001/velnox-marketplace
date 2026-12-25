import assert from "node:assert/strict";
import {onRequest as webRoot} from "../functions/api/auth/[[route]].js";
import {onRequest as mobileRoot} from "../functions/api/mobile-auth/[[route]].js";
import {onRequest as webApp} from "../apps/velshop/functions/api/auth/[[route]].js";
import {onRequest as mobileApp} from "../apps/velshop/functions/api/mobile-auth/[[route]].js";
const owner="11111111-1111-4111-8111-111111111111",other="22222222-2222-4222-8222-222222222222",productId="33333333-3333-4333-8333-333333333333",token="a".repeat(64),site="https://velshop.pages.dev";
let count=0,wrong=false;
const env={VELNOX_API:{fetch:async r=>{
 count++;assert.match(r.url,/^https:\/\/velnox-identity.internal\/api\/primary-personalization\/(web|mobile)\/preferences$/);
 assert.equal(r.headers.get("X-Velnox-Personalization-Gateway"),"1");assert.equal(r.headers.get("X-Velnox-Personalization-Owner"),owner);
 if(r.method==="POST")assert.deepEqual(await r.json(),{action:"view",productId});
 return Response.json({success:true,data:{owner:wrong?other:owner,enabled:true,windowDays:30,recent:[{productId,name:"Fixture",shopName:"Fixture shop",viewedAt:"2026-12-25T00:00:00Z",raw:"not exposed"}],recommendations:[],internal:"not exposed"}});
}}};
for(const [handle,surface] of [[webRoot,"web"],[webApp,"web"],[mobileRoot,"mobile"],[mobileApp,"mobile"]]){
 const mobile=surface==="mobile",path="/api/"+(mobile?"mobile-auth":"auth")+"/provisional/personalization";
 const auth=mobile?{Authorization:"Bearer "+token}:{Origin:site,Cookie:"velnox_provisional="+token};
 const h={...auth,"X-Velnox-Personalization-Owner":owner};const req=(headers={},method="GET",body)=>handle({request:new Request(site+path,{headers,method,body}),env});
 assert.equal((await req()).status,401);assert.equal((await req(auth)).status,400);
 const r=await req(h);assert.equal(r.status,200);assert.deepEqual((await r.json()).data,{owner,enabled:true,windowDays:30,recent:[{productId,name:"Fixture",shopName:"Fixture shop",viewedAt:"2026-12-25T00:00:00Z"}],recommendations:[]});
 assert.equal((await req({...h,Origin:"https://evil.invalid"})).status,403);
 assert.equal((await req({...h,"Content-Type":"application/json"},"POST",JSON.stringify({action:"view",productId,search:"not allowed"}))).status,400);
 assert.equal((await req({...h,"Content-Type":"application/json"},"POST",JSON.stringify({action:"view",productId}))).status,200);
 wrong=true;assert.equal((await req(h)).status,503);wrong=false;
}
assert.equal(count,12);console.log("PASS primary personalization actual root/app gateway web/mobile, exact owner/origin, data minimization and consent projection");
