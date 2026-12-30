import {test,expect} from "bun:test";
import {socialAuthorizationUrl,exchangePrimarySocial,type SocialConfig} from "../src/modules/identity/primary-social-provider.js";
import {primarySocialConfig} from "../src/routes/primary-social.js";
import {app} from "../src/app.js";
const nonce="a".repeat(64),verifier="b".repeat(64),state="c".repeat(64),now=Date.now(),iat=Math.floor(now/1000)-1;
const google:SocialConfig={provider:"google",clientId:"1234-fixture.apps.googleusercontent.com",clientSecret:"fixture",redirectUri:"https://velshop.pages.dev/api/auth/provisional/social/google/callback"};
const line:SocialConfig={provider:"line",clientId:"12345678",clientSecret:"fixture",redirectUri:"https://velshop.pages.dev/api/auth/provisional/social/line/callback"};
const base={sub:"verified-subject",nonce,iat,exp:iat+600};
test("authorization uses fixed provider, callback, PKCE, nonce and Google-only verified email scope",async()=>{
 for(const config of [google,line]){
  const url=new URL(await socialAuthorizationUrl(config,state,nonce,verifier));
  expect(url.searchParams.get("redirect_uri")).toBe(config.redirectUri);
  expect(url.searchParams.get("state")).toBe(state);
  expect(url.searchParams.get("nonce")).toBe(nonce);
  expect(url.searchParams.get("code_challenge_method")).toBe("S256");
  expect(url.searchParams.get("code_challenge")).not.toBe(verifier);
  expect(url.searchParams.get("scope")).toBe(config.provider==="google"?"openid email profile":"openid profile");
  expect(url.searchParams.has("client_secret")).toBe(false);
 }
});
test("Google accepts only signed, matching issuer/audience/nonce and fresh subject",async()=>{
 const pair=await crypto.subtle.generateKey({name:"RSASSA-PKCS1-v1_5",modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:"SHA-256"},true,["sign","verify"]) as CryptoKeyPair;
 const jwk={...await crypto.subtle.exportKey("jwk",pair.publicKey),kid:"fixture",alg:"RS256",use:"sig"};
 const b64=(v:Uint8Array)=>btoa(String.fromCharCode(...v)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");
 const enc=(v:unknown)=>b64(new TextEncoder().encode(JSON.stringify(v)));
 async function sign(claim:Record<string,unknown>){const h=enc({alg:"RS256",kid:"fixture"})+"."+enc(claim);return h+"."+b64(new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5",pair.privateKey,new TextEncoder().encode(h))))}
 const claim={...base,iss:"https://accounts.google.com",aud:google.clientId,email:"arbitrary@example.invalid"};
 async function exchange(token:string){
  const stub=(async (input:RequestInfo|URL,init?:RequestInit)=>{
   if(String(input)==="https://oauth2.googleapis.com/token"){
    const form=init?.body as URLSearchParams;expect(form.get("code_verifier")).toBe(verifier);expect(form.get("redirect_uri")).toBe(google.redirectUri);return Response.json({id_token:token});
   }
   expect(String(input)).toBe("https://www.googleapis.com/oauth2/v3/certs");return Response.json({keys:[jwk]});
  }) as typeof fetch;
  return exchangePrimarySocial(google,"code",{nonce,verifier},stub,now);
 }
 const token=await sign(claim);expect(await exchange(token)).toMatchObject({provider:"google",subject:base.sub});
 expect((await exchange(token)).registration).toBeUndefined();
 expect((await exchange(await sign({...claim,email_verified:true,name:"New Fixture"}))).registration).toEqual({email:"arbitrary@example.invalid",name:"New Fixture"});
 for(const change of [{email_verified:"true"},{email_verified:false},{email_verified:true,email:"bad address"}])expect((await exchange(await sign({...claim,...change}))).registration).toBeUndefined();
 for(const change of [{aud:"wrong"},{nonce:"wrong"},{iss:"wrong"},{exp:iat},{iat:iat-1000},{azp:"wrong"},{sub:""}])
  await expect(exchange(await sign({...claim,...change}))).rejects.toMatchObject({status:401});
 const [h,,s]=token.split(".");await expect(exchange(h+"."+enc({...claim,sub:"forged"})+"."+s)).rejects.toMatchObject({status:401});
});
test("LINE sends ID token to official verification API, not profile endpoint; rejects bad verified response",async()=>{
 const valid={...base,iss:"https://access.line.me",aud:line.clientId};
 async function exchange(data:unknown,status=200){
  const stub=(async(input:RequestInfo|URL,init?:RequestInit)=>{
   const form=init?.body as URLSearchParams;
   if(String(input)==="https://api.line.me/oauth2/v2.1/token"){
    expect(form.get("code_verifier")).toBe(verifier);expect(form.get("client_secret")).toBe("fixture");return Response.json({id_token:"fixture-id-token",access_token:"ignored"});
   }
   expect(String(input)).toBe("https://api.line.me/oauth2/v2.1/verify");
   expect(form.get("id_token")).toBe("fixture-id-token");expect(form.get("nonce")).toBe(nonce);expect(form.get("client_id")).toBe(line.clientId);
   return Response.json(data,{status});
  }) as typeof fetch;
  return exchangePrimarySocial(line,"code",{nonce,verifier},stub,now);
 }
 expect(await exchange(valid)).toEqual({provider:"line",subject:base.sub});
 for(const changed of [{iss:"wrong"},{aud:"bad"},{nonce:"bad"},{exp:iat},{sub:""}])await expect(exchange({...valid,...changed})).rejects.toMatchObject({status:401});
 await expect(exchange(valid,400)).rejects.toMatchObject({status:401});
});
test("primary OAuth requires separately enabled configuration; legacy/staff/direct routes unavailable",async()=>{
 const env={ENVIRONMENT:"production",AUTH_PRIMARY_MARKETPLACE_ENABLED:"1",AUTH_PROVISIONAL_SIGNUP_ENABLED:"1",AUTH_PRIMARY_SOCIAL_ENABLED:"1",AUTH_PROVISIONAL_DATABASE_URL:"postgres://unused.invalid/db",AUTH_RATE_LIMIT_KEY:"fixture-key".repeat(4),TURNSTILE_SECRET_KEY:"fixture-secret",PRIMARY_GOOGLE_CLIENT_ID:google.clientId,PRIMARY_GOOGLE_CLIENT_SECRET:google.clientSecret};
 expect(primarySocialConfig(env,"web","google")?.redirectUri).toBe(google.redirectUri);
 expect(primarySocialConfig(env,"seller-web","google")).toBeNull();
 expect(primarySocialConfig({...env,AUTH_PRIMARY_SOCIAL_ENABLED:"0"},"web","google")).toBeNull();
 expect(primarySocialConfig(env,"web","line")).toBeNull();
 for(const path of ["/api/primary-social/web/google/status","/api/primary-social/seller-web/google/status","/api/primary-social/center/google/status"]){
  const r=await app.request("https://worker.example"+path,{headers:{Origin:"https://velshop.pages.dev","X-Velnox-Primary-Social-Gateway":"1"}},env);
  expect([403,503]).toContain(r.status);
 }
});

test("Pages and Worker exchange through one-time browser-bound state, validate redirect, issue canonical scoped cookie",async()=>{
 const {createPrimarySocialRoutes}=await import("../src/routes/primary-social.js");
 const {primarySocialGateway}=await import("../../../packages/shared/cloudflare/primary-social-gateway.mjs");
 const {Hono}=await import("hono");
 const env={ENVIRONMENT:"production",AUTH_PRIMARY_MARKETPLACE_ENABLED:"1",AUTH_PROVISIONAL_SIGNUP_ENABLED:"1",AUTH_PRIMARY_SOCIAL_ENABLED:"1",AUTH_PROVISIONAL_DATABASE_URL:"postgres://unused.invalid/db",AUTH_RATE_LIMIT_KEY:"fixture-key".repeat(4),TURNSTILE_SECRET_KEY:"fixture-secret",PRIMARY_GOOGLE_CLIENT_ID:google.clientId,PRIMARY_GOOGLE_CLIENT_SECRET:google.clientSecret,PRIMARY_LINE_CHANNEL_ID:line.clientId,PRIMARY_LINE_CHANNEL_SECRET:line.clientSecret,AUTH_PROVISIONAL_KDF_MODE:"pgcrypto-bcrypt12",AUTH_PROVISIONAL_PASSWORD_PEPPER:"e".repeat(64)} as const;
 const saved=new Map<string,unknown[]>();let calls=0;let subject="linked-fixture",registration:{email:string;name:string}|undefined,signupResult="signed-in",registrations=0;
 const db={async query(sql:string,args:unknown[]=[]){
  if(sql.includes("has_function_privilege"))return {rows:[{ready:true}],rowCount:1};
  if(sql.includes("auth_rate_windows"))return {rows:[{subject_hash:args[1],hits:1},{subject_hash:args[2],hits:1}],rowCount:2};
  if(sql.includes("social_start(")){saved.set(String(args[0]),args);return {rows:[{ok:true}],rowCount:1}}
  if(sql.includes("social_consume(")){
   const savedArgs=saved.get(String(args[0]));
   if(!savedArgs||savedArgs.slice(0,4).some((x,i)=>x!==args[i]))return {rows:[],rowCount:0};
   saved.delete(String(args[0]));return {rows:[{verifier:savedArgs[5],nonce:savedArgs[6],link_digest:savedArgs[4]}],rowCount:1};
  }
  if(sql.includes("social_issue(")){expect(args[1]).toBe(subject);return {rows:[{ok:subject==="linked-fixture"}],rowCount:1}}
  if(sql.includes("velnox_provisional_kdf.bcrypt12(")){expect(typeof args[0]).toBe("string");expect(args[1]).toBeNull();return {rows:[{value:"$2a$12$"+"a".repeat(53)}],rowCount:1}}
  if(sql.includes("social_google_signup(")){registrations++;expect(args.slice(0,3)).toEqual([subject,registration!.email,registration!.name]);expect(String(args[3])).toMatch(/^\$velnox-bcrypt12-hmac-v1\$/);return {rows:[{result:signupResult}],rowCount:1}}
  throw Error("Unexpected fixture SQL");
 },transaction:async()=>{throw Error("unexpected transaction")}} as any;
 const worker=new Hono().route("/api/primary-social",createPrimarySocialRoutes({db:()=>db,verify:async(_,__,___,origin,action)=>origin==="https://velshop.pages.dev"&&action==="social_start",exchange:(async cfg=>{calls++;return {provider:cfg.provider,subject,registration}}) as typeof exchangePrimarySocial}));
 const binding={VELNOX_API:{fetch:(req:Request)=>worker.fetch(req,env)}};
 const call=(path:string,init?:RequestInit)=>primarySocialGateway({request:new Request("https://velshop.pages.dev/api/auth/provisional/social/"+path,init),env:binding});
 const status=await call("google/status");expect(status.status).toBe(200);
 const start=await call("google/start",{method:"POST",headers:{Origin:"https://velshop.pages.dev","Content-Type":"application/json","CF-Connecting-IP":"192.0.2.10"},body:JSON.stringify({mode:"login",turnstileToken:"fixture"})});
 expect(start.status).toBe(200);
 const url=new URL(((await start.json()) as {data:{authorizationUrl:string}}).data.authorizationUrl);
 const cookie=(start.headers as Headers&{getSetCookie():string[]}).getSetCookie()[0]!.split(";")[0]!;
 expect(cookie.startsWith("__Host-velnox_social_google=")).toBe(true);
 const endpoint="google/callback?code=fixture&state="+url.searchParams.get("state");
 const forged=await call(endpoint,{headers:{Cookie:"__Host-velnox_social_google="+"d".repeat(64)}});
 expect(forged.headers.get("Location")).toBe("https://velshop.pages.dev/auth?social=failed");expect(calls).toBe(0);
 const completed=await call(endpoint,{headers:{Cookie:cookie,"Sec-Fetch-Site":"cross-site"}});
 expect(completed.status).toBe(303);expect(completed.headers.get("Location")).toBe("https://velshop.pages.dev/auth?social=signed-in");
 expect((completed.headers as Headers&{getSetCookie():string[]}).getSetCookie()).toHaveLength(2);expect((completed.headers as Headers&{getSetCookie():string[]}).getSetCookie()[1]).toMatch(/^velnox_provisional=[a-f0-9]{64}; Path=\/api\/auth\/provisional; HttpOnly; Secure; SameSite=Strict; Max-Age=86400$/);expect(calls).toBe(1);
 const replay=await call(endpoint,{headers:{Cookie:cookie}});expect(replay.headers.get("Location")).toBe("https://velshop.pages.dev/auth?social=failed");expect(calls).toBe(1);
 const newAttempt=async()=>{
  const r=await call("google/start",{method:"POST",headers:{Origin:"https://velshop.pages.dev","Content-Type":"application/json","CF-Connecting-IP":"192.0.2.10"},body:JSON.stringify({mode:"login",turnstileToken:"new-fixture"})});
  expect(r.status).toBe(200);
  const u=new URL(((await r.json()) as any).data.authorizationUrl),binding=(r.headers as Headers&{getSetCookie():string[]}).getSetCookie()[0]!.split(";")[0]!;
  return call("google/callback?code=fixture&state="+u.searchParams.get("state"),{headers:{Cookie:binding,"Sec-Fetch-Site":"cross-site"}});
 };
 subject="new-google";registration={email:"new@example.invalid",name:"New fixture"};
 const created=await newAttempt();expect(created.status).toBe(303);expect(created.headers.get("Location")).toBe("https://velshop.pages.dev/auth?social=signed-in");expect((created.headers as Headers&{getSetCookie():string[]}).getSetCookie()).toHaveLength(2);expect(registrations).toBe(1);
 signupResult="not-linked";
 const existing=await newAttempt();expect(existing.headers.get("Location")).toBe("https://velshop.pages.dev/auth?social=not-linked");expect((existing.headers as Headers&{getSetCookie():string[]}).getSetCookie()).toHaveLength(1);expect(registrations).toBe(2);
 registration=undefined;
 const missing=await newAttempt();expect(missing.headers.get("Location")).toBe("https://velshop.pages.dev/auth?social=email-unavailable");expect(registrations).toBe(2);
 const csrf=await call("google/start",{method:"POST",headers:{Origin:"https://evil.invalid","Content-Type":"application/json"},body:"{}"});expect(csrf.status).toBe(403);
});
