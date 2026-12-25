import assert from "node:assert/strict";
import {onRequest as webRoot} from "../functions/api/auth/[[route]].js";
import {onRequest as mobileRoot} from "../functions/api/mobile-auth/[[route]].js";
import {onRequest as webApp} from "../apps/velshop/functions/api/auth/[[route]].js";
import {onRequest as mobileApp} from "../apps/velshop/functions/api/mobile-auth/[[route]].js";
const id="11111111-1111-4111-8111-111111111111",owner="22222222-2222-4222-8222-222222222222",token="a".repeat(64),site="https://velshop.pages.dev";
const item={id,category:"account",description:"Fixture no real details",state:"open",response:null,createdAt:"2026-12-25T00:00:00Z",updatedAt:"2026-12-25T00:00:01Z"};
let calls=0,wrongOwner=false;
const env={VELNOX_API:{fetch:async r=>{
 calls++;const u=new URL(r.url);assert.equal(u.origin,"https://velnox-identity.internal");assert.equal(r.headers.get("X-Velnox-Support-Owner"),owner);
 assert.match(u.pathname,/^\/api\/primary-customer-support\/(web|mobile)\/tickets$/);
 assert.equal(r.headers.get("X-Velnox-Customer-Support-Gateway"),"1");
 if(r.method==="POST")assert.deepEqual(await r.json(),{action:"submit",clientId:id,category:"account",description:"Fixture no real details"});
 return Response.json({success:true,data:{owner:wrongOwner?id:owner,items:[{...item,internalSecret:"not allowed"}],secret:"not allowed"}});
}}};
for(const [handle,surface] of [[webRoot,"web"],[webApp,"web"],[mobileRoot,"mobile"],[mobileApp,"mobile"]]){
 const mobile=surface==="mobile",path="/api/"+(mobile?"mobile-auth":"auth")+"/provisional/customer-support";
 const auth=mobile?{Authorization:"Bearer "+token}:{Origin:site,Cookie:"velnox_provisional="+token};
 const header={...auth,"X-Velnox-Support-Owner":owner};
 const req=(headers={},method="GET",body)=>handle({request:new Request(site+path,{headers,method,body}),env});
 assert.equal((await req()).status,401);assert.equal((await req(auth)).status,400);
 const r=await req(header);assert.equal(r.status,200);assert.deepEqual((await r.json()).data,{owner,items:[item]});
 assert.equal((await req({...header,Origin:"https://attacker.invalid"})).status,403);
 const b={action:"submit",clientId:id,category:"account",description:"Fixture no real details"};
 assert.equal((await req({...header,"Content-Type":"application/json"},"POST",JSON.stringify({...b,password:"extra"}))).status,400);
 assert.equal((await req({...header,"Content-Type":"application/json"},"POST",JSON.stringify(b))).status,200);
 wrongOwner=true;assert.equal((await req(header)).status,503);wrongOwner=false;
}
assert.equal(calls,12);console.log("PASS exact primary support root/app web/mobile, strict ownership, origin, payload, projection and malformed owner");
