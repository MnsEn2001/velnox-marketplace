import assert from "node:assert/strict";
import {onRequest as rootWeb} from "../functions/api/auth/[[route]].js";
import {onRequest as appWeb} from "../apps/velshop/functions/api/auth/[[route]].js";
import {onRequest as rootMobile} from "../functions/api/mobile-auth/[[route]].js";
import {onRequest as appMobile} from "../apps/velshop/functions/api/mobile-auth/[[route]].js";
const site="https://velshop.pages.dev",owner="11111111-1111-4111-8111-111111111111",token="a".repeat(64);
let wrong=false;
const env={VELNOX_API:{fetch:async r=>{
 const mobile=r.url.includes("/mobile/"),revoke=r.url.endsWith("revoke-other-sessions");
 assert.equal(r.headers.get("X-Velnox-Session-Owner"),owner);
 assert.equal(r.headers.get("Cookie"),mobile?null:"velnox_provisional="+token);
 assert.equal(r.headers.get("Authorization"),mobile?"Bearer "+token:null);
 if(revoke)assert.deepEqual(await r.json(),{currentPassword:"Fixture123"});else assert.equal(r.method,"GET");
 return Response.json({success:true,data:{owner:wrong?"22222222-2222-4222-8222-222222222222":owner,currentSurface:mobile?"mobile":"web",currentExpiresAt:"2026-12-25T07:00:00Z",webCount:mobile?0:1,mobileCount:mobile?1:0,sellerCount:0,otherCount:0,...(revoke?{revokedCount:2}:{})}});
}}};
for(const [handler,mobile] of [[rootWeb,false],[appWeb,false],[rootMobile,true],[appMobile,true]]){
 for(const revoke of [false,true]){
  const path=site+"/api/"+(mobile?"mobile-auth":"auth")+"/provisional/"+(revoke?"revoke-other-sessions":"session-summary");
  const run=h=>handler({request:new Request(path,{method:revoke?"POST":"GET",headers:h,...(revoke?{body:JSON.stringify({currentPassword:"Fixture123"})}:{})}),env});
  const headers={"Content-Type":"application/json",...(mobile?{}:{Origin:site})};
  assert.equal((await run(headers)).status,401);
  const h={...headers,"X-Velnox-Session-Owner":owner,...(mobile?{Authorization:"Bearer "+token}:{Cookie:"velnox_provisional="+token})};
  assert.equal((await run(h)).status,200);wrong=true;assert.equal((await run(h)).status,503);wrong=false;
  assert.equal((await run({...h,Origin:"https://velseller.pages.dev"})).status,403);
 }
}
console.log("PASS root/app session-summary and revoke-other request/response projection");
