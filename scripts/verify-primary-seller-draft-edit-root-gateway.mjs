import assert from "node:assert/strict";
import {onRequest as root} from "../functions/api/auth/[[route]].js";
import {onRequest as app} from "../apps/velseller/functions/api/auth/[[route]].js";
const site="https://velseller.pages.dev",shop="11111111-1111-4111-8111-111111111111",product="22222222-2222-4222-8222-222222222222",path="/api/auth/provisional-seller/products/"+product+"/details";
const payload={revision:"a".repeat(64),categoryId:"33333333-3333-4333-8333-333333333333",name:"Fixture",description:"",priceBaht:100,originalPriceBaht:null};let calls=0;
const env={VELNOX_API:{fetch:async req=>{
 calls++;if(!req.headers.get("Cookie"))return Response.json({success:false,error:{code:"UNAUTHORIZED"}},{status:401});assert.equal(req.url,"https://velnox-identity.internal/api/primary-seller/products/"+product+"/details");assert.equal(req.method,"PATCH");assert.equal(req.headers.get("X-Velnox-Seller-Product-Shop"),shop);assert.deepEqual(await req.json(),payload);return Response.json({success:true,data:{id:product,shopId:shop,status:"draft"}});
}}};
for(const handler of [root,app]){
 const headers={Origin:site,"Content-Type":"application/json"};
 const run=h=>handler({request:new Request(site+path,{method:"PATCH",headers:h,body:JSON.stringify(payload)}),env});
 const guest=await run(headers); // Existing product gateway forwards the no-cookie request; Worker rejects it.
 assert.equal(guest.status,401);
 const cookie={...headers,Cookie:"velnox_provisional_seller="+"a".repeat(64)};
 assert.equal((await run(cookie)).status,400);
 assert.equal((await run({...cookie,"X-Velnox-Seller-Product-Shop":shop})).status,200);
 assert.equal((await run({...cookie,Origin:"https://velshop.pages.dev","X-Velnox-Seller-Product-Shop":shop})).status,403);
}
assert.equal(calls,4);
console.log("PASS real root and app seller draft metadata dispatch and exact shop");
