import test from "node:test";
import assert from "node:assert/strict";
import {isPrimaryOrderRequest,primaryOrderGateway} from "./primary-order-gateway.mjs";
const id="a".repeat(8)+"-aaaa-aaaa-aaaa-"+"a".repeat(12),token="a".repeat(64);
const buyer="https://velshop.pages.dev/api/auth/provisional/commerce/orders";
const seller="https://velseller.pages.dev/api/auth/provisional-seller/orders";
const mobile=buyer.replace("/auth/","/mobile-auth/");
const bh={"X-Velnox-Order-Owner":id,Cookie:"velnox_provisional="+token},sh={"X-Velnox-Order-Owner":id,Cookie:"velnox_provisional_seller="+token},mh={Authorization:"Bearer "+token};
test("primary order gateway defaults off, strict surface cookies and URL cursor",async()=>{
 const seen=[];
 const env={PRIMARY_ORDER_READ_ENABLED:"1",VELNOX_API:{async fetch(r){seen.push(r);return Response.json({success:true,data:{items:[],owner:r.headers.get("X-Velnox-Order-Owner")}},{headers:{"Set-Cookie":"unexpected=1"}})}}};
 const req=(url,h={},method="GET")=>new Request(url,{method,headers:h});
 for(const [r,status,config] of [[req(buyer,bh),503,{}],[req(buyer,sh),401,env],[req(seller,bh),401,env],[req(mobile,{...mh,...bh}),403,env],[req(buyer,{...bh,Origin:"https://other.example"}),403,env],[req(buyer+"?cursor="+id+"&cursor="+id,bh),400,env],[req(buyer+"/"+id+"?cursor="+id,bh),400,env],[req(buyer,bh,"POST"),405,env],[req(buyer,{Cookie:bh.Cookie}),400,env],[req(seller,{...sh,"X-Velnox-Order-Owner":"bad"}),400,env],[req(mobile,{...mh,"X-Velnox-Order-Owner":id}),403,env]])assert.equal((await primaryOrderGateway({request:r,env:config})).status,status);
 assert.equal(seen.length,0);assert(isPrimaryOrderRequest(req(seller)));
 for(const [r,path] of [[req(buyer+"?cursor="+id,bh),"web/orders?cursor="+id],[req(seller+"/"+id,sh),"seller-web/orders/"+id],[req(mobile,mh),"mobile/orders"],[req(seller.replace("orders","order-credits"),sh),"seller-web/order-credits"]]){
 const res=await primaryOrderGateway({request:r,env});assert.equal(res.status,200);assert.equal(res.headers.get("Set-Cookie"),null);assert.equal(seen.at(-1).url,"https://velnox-identity.internal/api/primary-orders/"+path);assert.equal(seen.at(-1).headers.get("X-Velnox-Order-Owner"),path.startsWith("mobile")?null:id);}
});

test("gateway rejects stale or missing owner echo",async()=>{
 for(const data of [{items:[]},{items:[],owner:"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"}]){
 const r=await primaryOrderGateway({request:new Request(buyer,{headers:bh}),env:{PRIMARY_ORDER_READ_ENABLED:"1",VELNOX_API:{fetch:async()=>Response.json({success:true,data})}}});
 assert.equal(r.status,503);
 }
});
