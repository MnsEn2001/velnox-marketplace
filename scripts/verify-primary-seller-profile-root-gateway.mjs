import assert from "node:assert/strict";
import {onRequest as root} from "../functions/api/auth/[[route]].js";
import {onRequest as app} from "../apps/velseller/functions/api/auth/[[route]].js";
const site="https://velseller.pages.dev",shop="11111111-1111-4111-8111-111111111111",path="/api/auth/provisional-seller/shops/"+shop+"/profile";
const payload={revision:"a".repeat(64),name:"Fixture",description:"Description"};let calls=0;
const env={VELNOX_API:{fetch:async req=>{
 calls++;assert.equal(req.url,"https://velnox-identity.internal/api/primary-seller/shops/"+shop+"/profile");
 if(!req.headers.get("Cookie"))return Response.json({success:false,error:{code:"UNAUTHORIZED"}},{status:401});
 assert.equal(req.headers.get("X-Velnox-Seller-Product-Shop"),shop);
 if(req.method==="PATCH")assert.deepEqual(await req.json(),payload);
 else assert.equal(req.method,"GET");
 return Response.json({success:true,data:{id:shop,revision:"b".repeat(64),name:payload.name,description:payload.description}});
}}};
for(const handler of [root,app]){
 const run=(method,h)=>handler({request:new Request(site+path,{method,headers:h,...(method==="PATCH"?{body:JSON.stringify(payload)}:{})}),env});
 const headers={Origin:site,"Content-Type":"application/json"},cookie={...headers,Cookie:"velnox_provisional_seller="+"a".repeat(64)};
 assert.equal((await run("GET",headers)).status,401);
 assert.equal((await run("GET",cookie)).status,400);
 assert.equal((await run("GET",{...cookie,"X-Velnox-Seller-Product-Shop":shop})).status,200);
 assert.equal((await run("PATCH",{...cookie,"X-Velnox-Seller-Product-Shop":shop})).status,200);
 assert.equal((await run("PATCH",{...cookie,Origin:"https://velshop.pages.dev","X-Velnox-Seller-Product-Shop":shop})).status,403);
 assert.equal((await run("POST",{...cookie,"X-Velnox-Seller-Product-Shop":shop})).status,405);
}
assert.equal(calls,6);console.log("PASS actual root/app profile GET/PATCH dispatch, owner header and CSRF gates");
