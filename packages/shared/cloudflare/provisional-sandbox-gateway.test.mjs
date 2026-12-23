import test from "node:test";
import assert from "node:assert/strict";
import {provisionalSandboxGateway} from "./provisional-sandbox-gateway.mjs";

const site="https://velshop.pages.dev";
const token="a".repeat(64), web="/api/auth/provisional/sandbox/cart",mobile="/api/mobile-auth/provisional/sandbox/cart";
const post=(path,headers={},base=site)=>new Request(base+path,{method:"POST",headers:{"Content-Type":"application/json",...headers},body:'{"sandbox":true}'});
const fixture=()=>{
 const forwarded=[];
 const env={PROVISIONAL_SANDBOX_CHECKOUT_ENABLED:"1",VELNOX_API:{async fetch(request){
   forwarded.push(request);return Response.json({success:true,data:{testOnly:true}},{headers:{"Set-Cookie":"ignore=untrusted"}});
 }}};
 return {forwarded,env};
};
test("fails closed and never calls service on preview origins, CSRF, missing flag or ambiguous cookie",async()=>{
 const {env,forwarded}=fixture();
 for(const [request,e,status] of [
   [post(web,{Origin:site,Cookie:"velnox_provisional="+token}),{...env,PROVISIONAL_SANDBOX_CHECKOUT_ENABLED:"0"},503],
   [post(web,{Origin:site,Cookie:"velnox_provisional="+token},"https://preview.velshop.pages.dev"),env,404],
   [post(web,{Cookie:"velnox_provisional="+token}),env,403],
   [post(web,{Origin:"https://evil.invalid",Cookie:"velnox_provisional="+token}),env,403],
   [post(web,{Origin:site,Cookie:"velnox_provisional="+token+"; velnox_provisional="+token}),env,401],
   [post(mobile,{Authorization:"Bearer "+token,Cookie:"unrelated=1"}),env,403],
   [post("/api/stripe-sandbox/provisional",{}),env,403],
 ]) assert.equal((await provisionalSandboxGateway({request,env:e})).status,status);
 assert.equal(forwarded.length,0);
});
test("keeps web cookie, mobile bearer and raw webhook signature separate",async()=>{
 const {env,forwarded}=fixture();
 const res=await provisionalSandboxGateway({request:post(web,{Origin:site,Cookie:"other=1; velnox_provisional="+token}),env});
 assert.equal(res.status,200);assert.equal(res.headers.get("Set-Cookie"),null);
 assert.equal(forwarded[0].url,"https://velnox-identity.internal/api/provisional-sandbox/web/cart");
 assert.equal(forwarded[0].headers.get("Cookie"),"velnox_provisional="+token);
 await provisionalSandboxGateway({request:post(mobile,{Authorization:"Bearer "+token}),env});
 assert.equal(forwarded[1].headers.get("Authorization"),"Bearer "+token);
 assert.equal(forwarded[1].headers.get("Origin"),null);
 await provisionalSandboxGateway({request:post("/api/stripe-sandbox/provisional",{"Stripe-Signature":"exact signature"}),env});
 assert.equal(forwarded[2].headers.get("Stripe-Signature"),"exact signature");
 assert.equal(await forwarded[2].text(),'{"sandbox":true}');
});
