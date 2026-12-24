import assert from "node:assert/strict";
import {onRequest as rootWeb} from "../functions/api/auth/[[route]].js";
import {onRequest as appWeb} from "../apps/velshop/functions/api/auth/[[route]].js";
import {onRequest as rootMobile} from "../functions/api/mobile-auth/[[route]].js";
import {onRequest as appMobile} from "../apps/velshop/functions/api/mobile-auth/[[route]].js";
const origin="https://velshop.pages.dev",owner="11111111-1111-4111-8111-111111111111",token="a".repeat(64);
const body={currentPassword:"OldFixture123",newPassword:"NewFixture123"};
let wrong=false;
const env={VELNOX_API:{fetch:async req=>{
 const mobile=req.url.includes("/mobile/");
 assert.equal(req.url,"https://velnox-identity.internal/api/provisional-auth/"+(mobile?"mobile":"web")+"/change-password");
 assert.equal(req.headers.get("X-Velnox-Password-Owner"),owner);
 assert.equal(req.headers.get("Authorization"),mobile?"Bearer "+token:null);
 assert.equal(req.headers.get("Cookie"),mobile?null:"velnox_provisional="+token);
 assert.deepEqual(await req.json(),body);
 return Response.json({success:true,data:{owner:wrong?"22222222-2222-4222-8222-222222222222":owner,changed:true,reauthenticate:true}},{headers:mobile?{}:{"Set-Cookie":"velnox_provisional=; Path=/api/auth/provisional; HttpOnly; Secure; SameSite=Strict; Max-Age=0"}});
}}};
for(const [handler,mobile] of [[rootWeb,false],[appWeb,false],[rootMobile,true],[appMobile,true]]){
 const run=(h)=>handler({request:new Request(origin+"/api/"+(mobile?"mobile-auth":"auth")+"/provisional/change-password",{method:"POST",headers:h,body:JSON.stringify(body)}),env});
 const h={"Content-Type":"application/json","X-Velnox-Password-Owner":owner,...(mobile?{Authorization:"Bearer "+token}:{Origin:origin,Cookie:"velnox_provisional="+token})};
 assert.equal((await run({"Content-Type":"application/json",...(mobile?{}:{Origin:origin})})).status,401);
 const ok=await run(h);assert.equal(ok.status,200);assert.equal(ok.headers.has("Set-Cookie"),!mobile);assert.deepEqual((await ok.json()).data,{owner,changed:true,reauthenticate:true});
 wrong=true;assert.equal((await run(h)).status,503);wrong=false;
 assert.equal((await run({...h,Origin:"https://velseller.pages.dev"})).status,403);
}
console.log("PASS root/app web/native password gateway, owner, token/cookie and exact response");
