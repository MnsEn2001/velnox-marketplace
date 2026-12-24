import test from "node:test";
import assert from "node:assert/strict";
import {primaryProductMediaGateway,isPrimaryProductMediaSellerRequest} from "./primary-product-media-gateway.mjs";
const id="a".repeat(8)+"-aaaa-aaaa-aaaa-"+"a".repeat(12),asset="b".repeat(8)+"-bbbb-bbbb-bbbb-"+"b".repeat(12);
const seller="https://velseller.pages.dev/api/auth/provisional-seller/products/"+id+"/media",pub="https://velshop.pages.dev/api/product-media/"+asset;
const cookie="velnox_provisional_seller="+"a".repeat(64),origin="https://velseller.pages.dev";
const bytes=new Uint8Array([1,2,3,4]);
const req=(url,method="GET",headers={},body)=>new Request(url,{method,headers,...(body?{body}:{})});
test("seller and public gates, strict origin, cookie, method and body",async()=>{
 const seen=[];
 const env={PRIMARY_PRODUCT_MEDIA_ENABLED:"1",PRIMARY_PUBLIC_PRODUCT_MEDIA_ENABLED:"1",VELNOX_API:{async fetch(r){seen.push(r);if(r.url.includes("/public/")||r.method==="GET"&&r.url.endsWith(asset))return new Response(bytes,{headers:{"Content-Type":"image/png","Content-Length":"4","Set-Cookie":"unexpected=1"}});return Response.json({success:true,data:{items:[]}});}}};
 const h={Cookie:cookie,Origin:origin};
 for(const [r,status,e] of [[req(seller,"GET",h),503,{}],[req(seller,"GET",{Cookie:"bad=1"}),401,env],[req(seller,"POST",{Cookie:cookie,"Content-Type":"image/png"},bytes),403,env],[req(seller,"POST",{...h,"Content-Type":"image/svg+xml"},bytes),415,env],[req(seller,"POST",{...h,"Content-Type":"image/png","Content-Length":"5242881"},bytes),413,env],[req(seller+"?x=1","GET",h),404,env],[req(seller,"DELETE",h),405,env],[req(pub,"GET",{Authorization:"Bearer x"}),403,env],[req(pub,"GET"),503,{}]])assert.equal((await primaryProductMediaGateway({request:r,env:e})).status,status);
 assert.equal(seen.length,0);assert(isPrimaryProductMediaSellerRequest(req(seller)));
 const up=await primaryProductMediaGateway({request:req(seller,"POST",{...h,"Content-Type":"image/png"},bytes),env});assert.equal(up.status,200);assert.deepEqual(new Uint8Array(await seen[0].arrayBuffer()),bytes);
 const image=await primaryProductMediaGateway({request:req(seller+"/"+asset,"GET",h),env});assert.equal(image.status,200);assert.equal(image.headers.get("Set-Cookie"),null);assert.equal(image.headers.get("Cache-Control"),"private, no-store");
 const publicImage=await primaryProductMediaGateway({request:req(pub,"GET",{Cookie:"private=secret"}),env});assert.equal(publicImage.status,200);assert.equal(seen.at(-1).headers.get("Cookie"),null);assert.deepEqual(new Uint8Array(await publicImage.arrayBuffer()),bytes);
 const wrong=await primaryProductMediaGateway({request:req(pub),env:{...env,VELNOX_API:{fetch:async()=>new Response("<html>",{headers:{"Content-Type":"text/html","Content-Length":"6"}})}}});assert.equal(wrong.status,503);
});
