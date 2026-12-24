import assert from "node:assert/strict";
import {onRequest as root} from "../functions/api/auth/[[route]].js";
import {onRequest as mobileRoot} from "../functions/api/mobile-auth/[[route]].js";
import {onRequest as shopApp} from "../apps/velshop/functions/api/auth/[[route]].js";
import {onRequest as mobileApp} from "../apps/velshop/functions/api/mobile-auth/[[route]].js";
import {onRequest as sellerApp} from "../apps/velseller/functions/api/auth/[[route]].js";
const id="11111111-1111-4111-8111-111111111111",owner="22222222-2222-4222-8222-222222222222",token="a".repeat(64);
let calls=0;
const env={PRIMARY_ORDER_READ_ENABLED:"1",VELNOX_API:{fetch:async r=>{
 calls++; const u=new URL(r.url);assert.equal(u.origin,"https://velnox-identity.internal");assert.equal(r.headers.get("X-Velnox-Support-Owner"),owner);
 assert(u.pathname.endsWith("/order-support/"+id));
 assert.equal(r.headers.get("X-Velnox-Primary-Support-Gateway"),"1");
 if(r.method==="POST")assert.equal((await r.json()).action,"request");
 return Response.json({success:true,data:{owner,orderId:id,requestOnly:true,items:[]}});
}}};
for(const [handler,surface] of [[root,"web"],[shopApp,"web"],[mobileRoot,"mobile"],[mobileApp,"mobile"],[root,"seller-web"],[sellerApp,"seller-web"]]){
 const seller=surface==="seller-web",mobile=surface==="mobile",site=seller?"https://velseller.pages.dev":"https://velshop.pages.dev";
 const path=seller?"/api/auth/provisional-seller/order-support/":"/api/"+(mobile?"mobile-auth":"auth")+"/provisional/commerce/order-support/";
 const auth=mobile?{Authorization:"Bearer "+token}:{Origin:site,Cookie:(seller?"velnox_provisional_seller":"velnox_provisional")+"="+token};
 const req=(headers={},method="GET",body)=>handler({request:new Request(site+path+id,{headers,method,body}),env});
 assert.equal((await req()).status,401);
 assert.equal((await req(auth)).status,400);
 assert.equal((await req({...auth,"X-Velnox-Support-Owner":owner})).status,200);
 assert.equal((await req({...auth,"X-Velnox-Support-Owner":owner,Origin:"https://velcenter.pages.dev"})).status,403);
 if(!seller){assert.equal((await req({...auth,"X-Velnox-Support-Owner":owner,"Content-Type":"application/json"},"POST",JSON.stringify({action:"request",kind:"cancel",reason:"other"}))).status,200);}
}
assert.equal(calls,10);console.log("PASS exact root and app support routes buyer mobile seller; owner and origin fenced");
