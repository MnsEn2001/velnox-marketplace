import assert from "node:assert/strict";
import test from "node:test";
import {makeWorker} from "./worker.mjs";
const shop="https://velshop.pages.dev", seller="https://velseller.pages.dev", center="https://velcenter.pages.dev";
const request=(path,method="GET",origin=shop,headers={},body)=>new Request("https://edge.example"+path,{method,headers:{...(origin?{Origin:origin}:{}),...headers},body});
test("actual browser preflight for all three authorized portals, then a readable closed response",async()=>{
 const w=makeWorker();
 for(const [origin,path] of [[shop,"/api/auth/password-login"],[shop,"/api/auth/password-register"],[seller,"/api/seller/status"],[center,"/api/auth/member-login"]]){
  const pre=await w.fetch(request(path,"OPTIONS",origin,{"Access-Control-Request-Method":"POST","Access-Control-Request-Headers":"content-type"}));
  assert.equal(pre.status,204);assert.equal(pre.headers.get("access-control-allow-origin"),origin);
  const res=await w.fetch(request(path,"POST",origin,{"Content-Type":"application/json"},"{}"));
  assert.equal(res.status,503);assert.equal(res.headers.get("access-control-allow-origin"),origin);
  assert.equal((await res.json()).error.code,"SERVICE_NOT_READY");assert.equal(res.headers.get("cache-control"),"no-store");
 }
 const status=await w.fetch(request("/api/auth/status"));
 assert.deepEqual((await status.json()).data,{serviceConfigured:false,staffLogin:false,legacySignup:false,passwordLogin:false,verifiedSignup:false});
});
test("cross-origin or missing-origin writes denied, private routes closed, catalog is unaffected",async()=>{
 const w=makeWorker();
 for(const origin of ["https://attacker.example",null]){
  assert.equal((await w.fetch(request("/api/auth/password-login","POST",origin,{"Content-Type":"application/json"},"{}"))).status,403);
 }
 assert.equal((await w.fetch(request("/api/admin/dashboard/counts","GET",center))).status,503);
 assert.equal((await w.fetch(request("/api/auth/password-login","OPTIONS",shop,{"Access-Control-Request-Method":"POST","Access-Control-Request-Headers":"x-forged-user"}))).status,403);
});
test("service binding is opt-in, only reviewed paths forwarded, browser cannot obtain bearer tokens",async()=>{
 const seen=[];
 const env={IDENTITY_ENABLED:"1",IDENTITY_API:{async fetch(req){seen.push(req);return new Response(JSON.stringify({success:true,data:{user:{id:"qa"},tokens:{accessToken:"secret-fixture"},refreshToken:"secret-fixture"}}),{status:200,headers:{"Content-Type":"application/json","Set-Cookie":"velnox_session=fixture; Secure; HttpOnly; SameSite=None; Path=/"}})}}};
 const w=makeWorker();
 const res=await w.fetch(request("/api/auth/password-login","POST",shop,{"Content-Type":"application/json","Authorization":"Bearer attacker","X-Injected":"never"},"{}"),env);
 assert.equal(res.status,200);assert.match(res.headers.get("Set-Cookie"),/^velnox_session=fixture/);assert.deepEqual(await res.json(),{success:true,data:{user:{id:"qa"}}});
 assert.equal(seen[0].url,"https://velnox-identity.internal/api/auth/password-login");
 assert.equal(seen[0].headers.get("authorization"),null);assert.equal(seen[0].headers.get("x-injected"),null);
 for(const path of ["/api/auth/password-register","/api/auth/member-login","/api/seller/products","/api/admin/dashboard/counts"]){
  assert.equal((await w.fetch(request(path,"POST",shop,{"Content-Type":"application/json"},"{}"),env)).status,503);
 }
 assert.equal((await w.fetch(request("/api/auth/login","POST",shop,{"Content-Type":"application/json"},"x".repeat(17000)),env)).status,413);
 assert.equal((await w.fetch(request("/api/auth/login?url=https://attacker.example","POST",shop,{"Content-Type":"application/json"},"{}"),env)).status,400);
 assert.equal(seen.length,1);
});
test("readiness reflects verified bound service capabilities only; Center remains closed",async()=>{
 let count=0;
 const env={IDENTITY_ENABLED:"1",IDENTITY_API:{async fetch(req){
  count++;assert.equal(req.url,"https://velnox-identity.internal/api/auth/status");
  return Response.json({success:true,data:{serviceConfigured:true,passwordLogin:true,verifiedSignup:false,staffLogin:true,legacySignup:true}});
 }}};
 const w=makeWorker();
 const s=await w.fetch(request("/api/auth/status","GET",shop),env);
 assert.deepEqual((await s.json()).data,{serviceConfigured:true,staffLogin:false,legacySignup:false,passwordLogin:true,verifiedSignup:false});
 const c=await w.fetch(request("/api/auth/status","GET",center),env);
 assert.equal((await c.json()).data.passwordLogin,false);
 assert.equal((await w.fetch(request("/api/auth/password-login","POST",center,{"Content-Type":"application/json"},"{}"),env)).status,503);
 assert.equal(count,1);
});
