import test from "node:test";
import assert from "node:assert/strict";
import { identityGateway } from "./identity-gateway.mjs";
import { parseAuthReadiness,credentialErrorKey,EMAIL_VERIFICATION_CODE } from "../src/lib/auth-readiness.ts";
const site="https://velshop.pages.dev";
const status=(data)=>Response.json({success:true,data});
function request(path, opts={}) {return new Request(site+"/api/auth/"+path,opts);}
let calls=0;
const env={VELNOX_API:{fetch:async r=>{
  calls++;
  assert.equal(new URL(r.url).origin,"https://velnox-api.ma0979354966-js91934.workers.dev");
  assert.equal(r.headers.get("Origin"),site);
  if(r.url.endsWith("/status"))return status({serviceConfigured:true,passwordLogin:true,verifiedSignup:false,staffLogin:true,legacySignup:true});
  if(r.url.endsWith("/me")) return status({user:{id:"test"}})
  if(r.headers.get("Cookie")==="velnox_session=old")assert.equal(r.headers.get("CF-Connecting-IP"),"192.0.2.42");
  const h=new Headers();
  h.append("Set-Cookie","velnox_session=a.b.c; Domain=.upstream.example; Path=/; Secure; HttpOnly; SameSite=None; Partitioned; Max-Age=2000");
  h.append("Set-Cookie","velnox_refresh=secret; Path=/; HttpOnly; SameSite=None; Max-Age=999999999");
  h.append("Set-Cookie","attacker=nope; Path=/; Max-Age=90");
  return Response.json({success:true,data:{tokens:{accessToken:"do not leak",refreshToken:"do not leak"},user:{id:"test",token:"do not leak"}}},{headers:h});
}}};
test("missing binding is fail-closed",async()=>assert.equal((await identityGateway({request:request("status"),env:{}})).status,503));
test("status keeps no cookies and never claims unsupported flows ready",async()=>{
 const r=await identityGateway({request:request("status",{headers:{Cookie:"velnox_session=secret"}}),env});
 assert.equal(r.headers.get("cache-control"),"no-store");
 const p=await r.json();
 assert.deepEqual(p.data,{serviceConfigured:true,staffLogin:false,legacySignup:false,passwordLogin:true,verifiedSignup:false});
 assert.deepEqual(parseAuthReadiness(p,false),{passwordLogin:false,verifiedSignup:false});
 assert.deepEqual(parseAuthReadiness(p,true),{passwordLogin:true,verifiedSignup:false});
});
test("unknown routes, redirect/query payload and mutation without exact origin never reach API",async()=>{
 const old=calls;
 for(const route of ["member-login","../customer","preauth","password-login?target=evil"]){
  assert.equal((await identityGateway({request:request(route),env})).status,404);
 }
 assert.equal((await identityGateway({request:request("password-login",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"}),env})).status,403);
 assert.equal((await identityGateway({request:request("password-login",{method:"POST",headers:{"Content-Type":"application/json",Origin:"https://evil.example"},body:"{}"}),env})).status,403);
 assert.equal(calls,old);
});
test("credentials sent to fixed origin only; cookie host-only, capped age, no token JSON",async()=>{
 const r=await identityGateway({request:request("password-login",{method:"POST",headers:{"Content-Type":"application/json",Origin:site,"CF-Connecting-IP":"192.0.2.42",Cookie:"velnox_session=old; unrelated=foo"},body:"{}"}),env});
 assert.equal(r.status,200);
 assert.deepEqual(await r.json(),{success:true,data:{user:{id:"test"}}});
 assert.deepEqual(r.headers.getSetCookie(),["velnox_session=a.b.c; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=900","velnox_refresh=secret; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=604800"]);
});
test("oversized body, malformed body, non-JSON and upstream redirects fail",async()=>{
 const make=(body,ctype="application/json")=>request("password-login",{method:"POST",headers:{"Content-Type":ctype,Origin:site},body});
 for(const body of ["x","x".repeat(17000)])assert.equal((await identityGateway({request:make(body),env})).status,400);
 assert.equal((await identityGateway({request:make("{}","text/plain"),env})).status,415);
 assert.equal((await identityGateway({request:make('{"role":"owner"}'),env})).status,400);
 assert.equal((await identityGateway({request:request("refresh",{method:"POST",headers:{"Content-Type":"application/json",Origin:site},body:'{"refreshToken":"not-allowed"}'}),env})).status,400);
 assert.equal((await identityGateway({request:make("{}"),env:{VELNOX_API:{fetch:()=>Promise.resolve(Response.redirect("https://evil.example"))}}})).status,503);
});
test("readiness only accepts actual booleans; error mapping localizes and no secret leaks",()=>{
 assert.deepEqual(parseAuthReadiness({success:true,data:{serviceConfigured:true,passwordLogin:"true",verifiedSignup:"true"}},true),{passwordLogin:false,verifiedSignup:false});
 assert.equal(credentialErrorKey(503,"UNAVAILABLE","login"),"auth.serviceUnavailable");
 assert.equal(credentialErrorKey(429,"RATE_LIMITED","register"),"auth.rateLimited");
 assert.equal(EMAIL_VERIFICATION_CODE.test("123456"),false);
 assert.equal(EMAIL_VERIFICATION_CODE.test("a".repeat(64)),true);
});

test("QA password signup is explicitly advertised and doesn't forward role or tokens",async()=>{
 const qa={VELNOX_API:{fetch:async r=>{
  if(r.url.endsWith("/status"))return status({serviceConfigured:true,passwordLogin:true,qaPasswordSignup:true,verifiedSignup:false});
  assert.deepEqual(await r.json(),{email:"qa@example.invalid",name:"QA",password:"test-password-not-real",turnstileToken:"fixture"});
  return Response.json({success:true,data:{tokens:{accessToken:"not-visible"}}},{status:201});
 }}};
 const p=await (await identityGateway({request:request("status"),env:qa})).json();
 assert.equal(parseAuthReadiness(p,true).qaPasswordSignup,true);
 const input={email:"qa@example.invalid",name:"QA",password:"test-password-not-real",turnstileToken:"fixture"};
 const post=body=>request("password-register",{method:"POST",headers:{"Content-Type":"application/json",Origin:site},body:JSON.stringify(body)});
 const r=await identityGateway({request:post(input),env:qa});
 assert.equal(r.status,201);assert.deepEqual(await r.json(),{success:true,data:{}});
 assert.equal((await identityGateway({request:post({...input,role:"owner"}),env:qa})).status,400);
});
