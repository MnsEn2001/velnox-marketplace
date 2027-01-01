import {test,expect} from "bun:test";
import {socialAuthorizationUrl,exchangePrimarySocial,safeGoogleFailureCode,type SocialConfig} from "../src/modules/identity/primary-social-provider.js";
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
   expect(init?.redirect).toBe("manual");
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
   expect(init?.redirect).toBe("manual");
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
 expect(forged.headers.get("Location")).toBe("https://velshop.pages.dev/auth?social=failed&reason=G01");expect(calls).toBe(0);
 const completed=await call(endpoint,{headers:{Cookie:cookie,"Sec-Fetch-Site":"cross-site"}});
 expect(completed.status).toBe(303);expect(completed.headers.get("Location")).toBe("https://velshop.pages.dev/auth?social=signed-in");
 expect((completed.headers as Headers&{getSetCookie():string[]}).getSetCookie()).toHaveLength(2);expect((completed.headers as Headers&{getSetCookie():string[]}).getSetCookie()[1]).toMatch(/^velnox_provisional=[a-f0-9]{64}; Path=\/api\/auth\/provisional; HttpOnly; Secure; SameSite=Strict; Max-Age=86400$/);expect(calls).toBe(1);
 const replay=await call(endpoint,{headers:{Cookie:cookie}});expect(replay.headers.get("Location")).toBe("https://velshop.pages.dev/auth?social=failed&reason=G01");expect(calls).toBe(1);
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

test("Google-only password enrollment requires active buyer session, fresh bound OAuth and same stable subject",async()=>{
 const {createPrimarySocialRoutes}=await import("../src/routes/primary-social.js");
 const {primarySocialGateway}=await import("../../../packages/shared/cloudflare/primary-social-gateway.mjs");
 const {hashToken}=await import("../src/core/security/password.js");
 const {Hono}=await import("hono");
 const env={ENVIRONMENT:"production",AUTH_PRIMARY_MARKETPLACE_ENABLED:"1",AUTH_PROVISIONAL_SIGNUP_ENABLED:"1",AUTH_PROVISIONAL_SELLER_WEB:"1",AUTH_PRIMARY_SOCIAL_ENABLED:"1",AUTH_PROVISIONAL_DATABASE_URL:"postgres://unused.invalid/db",AUTH_RATE_LIMIT_KEY:"fixture-key".repeat(4),TURNSTILE_SECRET_KEY:"fixture-secret",PRIMARY_GOOGLE_CLIENT_ID:google.clientId,PRIMARY_GOOGLE_CLIENT_SECRET:google.clientSecret,PRIMARY_LINE_CHANNEL_ID:line.clientId,PRIMARY_LINE_CHANNEL_SECRET:line.clientSecret,AUTH_PROVISIONAL_KDF_MODE:"pgcrypto-bcrypt12",AUTH_PROVISIONAL_PASSWORD_PEPPER:"e".repeat(64)} as const;
 const token="1".repeat(64),digest=await hashToken(token);
 const session="velnox_provisional="+token;
 const secretFixture="Fixture8Password",hash="$velnox-bcrypt12-hmac-v1$$2a$12$"+"a".repeat(53);
 const states=new Map<string,unknown[]>();
 let active=true,passwordless=true,ready=true,rate=true,verify=true,approveStart=true,exchangeFail=false,subject="linked-subject",calls=0,finals=0,changes=0,kdfCalls=0;
 const db={async query(sql:string,args:unknown[]=[]){
  if(sql.includes(" AS setup_ready"))return {rows:[{setup_ready:ready}],rowCount:1};
  if(sql.includes("has_function_privilege"))return {rows:[{ready:true}],rowCount:1};
  if(sql.includes("auth_rate_windows"))return {rows:[{subject_hash:args[1],hits:rate?1:999},{subject_hash:args[2],hits:rate?1:999}],rowCount:2};
  if(sql.includes("social_linked("))return {rows:[{linked:active&&args[0]===digest&&args[1]==="web"&&args[2]==="google"}],rowCount:1};
  if(sql.includes("social_google_only("))return {rows:[{passwordless:active&&passwordless&&args[0]===digest&&args[1]==="web"}],rowCount:1};
  if(sql.includes("velnox_provisional_kdf.bcrypt12(")){
   kdfCalls++;expect(args[0]).toMatch(/^[a-f0-9]{64}$/);expect(args[0]).not.toBe(secretFixture);expect(args[1]).toBeNull();
   return {rows:[{value:hash.slice("$velnox-bcrypt12-hmac-v1$".length)}],rowCount:1};
  }
  if(sql.includes("social_google_password_start(")){
   expect(args[2]).toBe(digest);expect(args[5]).toBe(hash);
   if(approveStart)states.set(String(args[0]),args);
   return {rows:[{ok:approveStart}],rowCount:1};
  }
  if(sql.includes("social_consume_v2(")){
   const row=states.get(String(args[0]));
   if(!row||row[1]!==args[1]||args[2]!=="google"||args[3]!=="web")return {rows:[],rowCount:0};
   states.delete(String(args[0]));return {rows:[{verifier:row[3],nonce:row[4],link_digest:row[2],password_setup_hash:row[5]}],rowCount:1};
  }
  if(sql.includes("social_consume("))return {rows:[],rowCount:0}; // no pending downgrade
  if(sql.includes("social_google_set_password(")){
   finals++;expect(args).toEqual([digest,subject,hash]);
   const ok=active&&passwordless&&subject==="linked-subject";
   if(ok){changes++;passwordless=false;}
   return {rows:[{ok}],rowCount:1};
  }
  throw Error("Unexpected SQL in setup fixture");
 },transaction:async()=>{throw Error("unexpected transaction")}} as any;
 const worker=new Hono().route("/api/primary-social",createPrimarySocialRoutes({
  db:()=>db,verify:async(_,__,___,origin,action)=>verify&&origin==="https://velshop.pages.dev"&&action==="social_start",
  exchange:(async(cfg,code,proof)=>{calls++;expect(Object.keys(proof).sort()).toEqual(["nonce","verifier"]);if(exchangeFail)throw Error("fixture");return {provider:cfg.provider,subject,registration:{email:"different@example.invalid",name:"Fixture"}}}) as typeof exchangePrimarySocial,
 }));
 const binding={VELNOX_API:{fetch:(req:Request)=>worker.fetch(req,env)}};
 const call=(path:string,init?:RequestInit,site="velshop")=>primarySocialGateway({request:new Request("https://"+site+".pages.dev/api/auth/"+(site==="velshop"?"provisional":"provisional-seller")+"/social/"+path,init),env:binding});
 const status=async(cookie?:string)=>((await (await call("google/status",{headers:cookie?{Cookie:cookie}:{}})).json()) as any).data;
 expect((await status()).canSetPassword).toBe(false);
 expect(await status(session)).toMatchObject({linked:true,passwordless:true,canSetPassword:true});
 const start=(body:unknown={mode:"set-password",newPassword:secretFixture,turnstileToken:"fixture"},cookie=session,provider="google",site="velshop")=>call(provider+"/start",{
  method:"POST",headers:{Origin:"https://"+site+".pages.dev","Content-Type":"application/json","CF-Connecting-IP":"192.0.2.10",Cookie:cookie},body:JSON.stringify(body)},site);
 expect((await start(undefined,"")).status).toBe(401);
 expect((await start(undefined,session,"line")).status).toBe(400);
 expect((await start(undefined,session,"google","velseller")).status).toBe(400);
 for(const p of ["short1a","12345678","abcdefgh","a1".repeat(65)])
  expect((await start({mode:"set-password",newPassword:p,turnstileToken:"fixture"})).status).toBe(400);
 expect((await start({mode:"set-password",newPassword:secretFixture,turnstileToken:"fixture",email:"attacker@example.invalid"})).status).toBe(400);
 ready=false;expect((await status(session)).canSetPassword).toBe(false);expect((await start()).status).toBe(503);ready=true;
 passwordless=false;expect((await status(session)).canSetPassword).toBe(false);expect((await start()).status).toBe(401);passwordless=true;
 active=false;expect((await start()).status).toBe(401);active=true;
 verify=false;expect((await start()).status).toBe(400);verify=true;
 rate=false;expect((await start()).status).toBe(429);rate=true;
 expect(kdfCalls).toBe(0);
 approveStart=false;expect((await start()).status).toBe(401);approveStart=true;
 const attempt=async()=>{
  const result=await start();expect(result.status).toBe(200);
  const str=await result.text();expect(str).not.toContain(secretFixture);expect(str).not.toContain(hash);
  const u=new URL(JSON.parse(str).data.authorizationUrl);
  expect(u.searchParams.get("prompt")).toBe("select_account");expect(u.searchParams.get("code_challenge_method")).toBe("S256");
  expect(u.searchParams.get("nonce")).toMatch(/^[a-f0-9]{64}$/);
  const cookie=(result.headers as Headers&{getSetCookie():string[]}).getSetCookie()[0]!.split(";")[0]!;
  const path="google/callback?state="+u.searchParams.get("state");
  return {cookie,path,finish:(query="&code=fixture")=>call(path+query,{headers:{Cookie:cookie,"Sec-Fetch-Site":"cross-site"}})};
 };
 const expectOutcome=(r:Response,expected:string,reason="G01")=>{
  expect(r.status).toBe(303);expect(r.headers.get("Location")).toBe("https://velshop.pages.dev/auth?social="+expected+(expected==="failed"?"&reason="+reason:""));
  expect((r.headers as Headers&{getSetCookie():string[]}).getSetCookie()).toEqual(["__Host-velnox_social_google=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0"]);
 };
 const a=await attempt();
 expectOutcome(await call(a.path+"&code=fixture",{headers:{Cookie:"__Host-velnox_social_google="+"2".repeat(64)}}),"failed");expect(calls).toBe(0);
 expectOutcome(await a.finish("&error=access_denied"),"cancelled");expect(calls).toBe(0);
 expectOutcome(await a.finish(),"failed");expect(calls).toBe(0);
 subject="wrong-subject";expectOutcome(await (await attempt()).finish(),"conflict");expect(changes).toBe(0);subject="linked-subject";
 exchangeFail=true;expectOutcome(await (await attempt()).finish(),"failed","G06");exchangeFail=false;expect(finals).toBe(1);
 const revoked=await attempt();active=false;expectOutcome(await revoked.finish(),"conflict");active=true;
 const rollback=await attempt();ready=false;expectOutcome(await rollback.finish(),"failed");ready=true;
 expect(changes).toBe(0);
 const valid=await attempt();expectOutcome(await valid.finish(),"password-set");expect(changes).toBe(1);
 expectOutcome(await valid.finish(),"failed");expect(changes).toBe(1);
 expect(await status(session)).toMatchObject({linked:true,passwordless:false,canSetPassword:false});
 expect((await start()).status).toBe(401);
});

test("Pages accepts password-set only on Google buyer callback with state clear and no new session cookie",async()=>{
 const {primarySocialGateway}=await import("../../../packages/shared/cloudflare/primary-social-gateway.mjs");
 for(const [host,prefix,provider,newSession] of [
  ["velshop","provisional","google",false],
  ["velshop","provisional","google",true],
  ["velshop","provisional","line",false],
  ["velseller","provisional-seller","google",false],
 ] as const){
  const origin="https://"+host+".pages.dev",url=origin+"/api/auth/"+prefix+"/social/"+provider+"/callback?state="+"a".repeat(64);
  const headers=new Headers({Location:origin+"/auth?social=password-set"+(host==="velseller"?"&account=1":"")});
  headers.append("Set-Cookie","__Host-velnox_social_"+provider+"=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0");
  if(newSession)headers.append("Set-Cookie","velnox_provisional="+"f".repeat(64)+"; Path=/api/auth/provisional; HttpOnly; Secure; SameSite=Strict; Max-Age=86400");
  const response=await primarySocialGateway({request:new Request(url),env:{VELNOX_API:{fetch:async()=>new Response(null,{status:303,headers})}}});
  expect(response.status).toBe(host==="velshop"&&provider==="google"&&!newSession?303:503);
 }
});


test("Google errors are classified only into fixed support codes, with no provider payload leakage",async()=>{
 for(const [status,error,expected] of [[401,"invalid_client","G03"],[400,"unauthorized_client","G03"],[400,"invalid_grant","G04"],[503,"server_error","G05"],[400,"untrusted-provider-text","G06"]] as const){
  const request=(async()=>Response.json({error,error_description:"PRIVATE PROVIDER TEXT fixture secret"},{status})) as unknown as typeof fetch;
  let caught:unknown;
  try{await exchangePrimarySocial(google,"fixture-code",{nonce,verifier},request)}catch(e){caught=e}
  expect(safeGoogleFailureCode(caught)).toBe(expected);
  expect(String(caught)).not.toContain("PRIVATE PROVIDER TEXT");
  expect(String(caught)).not.toContain("fixture-code");
 }
 let caught:unknown;
 try{await exchangePrimarySocial(google,"fixture-code",{nonce,verifier},(async()=>{throw new Error("PRIVATE NETWORK DETAIL")}) as unknown as typeof fetch)}catch(e){caught=e}
 expect(safeGoogleFailureCode(caught)).toBe("G05");expect(String(caught)).not.toContain("PRIVATE NETWORK DETAIL");
 expect(safeGoogleFailureCode(new Error("G03"))).toBe("G06");
});
test("OAuth redirect responses fail closed without reading or following their body",async()=>{
 for(const status of [301,302,303,307,308]){
  let calls=0;
  const request=(async(_input:RequestInfo|URL,init?:RequestInit)=>{
   calls++;expect(init?.redirect).toBe("manual");
   return Response.json({error:"invalid_client",error_description:"untrusted"},{status,headers:{Location:"https://unexpected.example.invalid/"}});
  }) as typeof fetch;
  await expect(exchangePrimarySocial(google,"fixture-code",{nonce,verifier},request)).rejects.toMatchObject({googleFailureCode:"G05"});
  expect(calls).toBe(1);
 }
});
test("Pages only forwards allowlisted coarse Google failure codes with failure and no session cookie",async()=>{
 const {primarySocialGateway}=await import("../../../packages/shared/cloudflare/primary-social-gateway.mjs");
 for(const [provider,outcome,reason,expected] of [["google","failed","G03",303],["google","failed","G01",303],["google","failed","G99",503],["google","failed","G03&reason=G04",503],["google","signed-in","G03",503],["line","failed","G03",503],["google","failed","G03&extra=private",503]] as const){
  const origin="https://velshop.pages.dev";
  const headers=new Headers({Location:origin+"/auth?social="+outcome+"&reason="+reason});
  headers.append("Set-Cookie","__Host-velnox_social_"+provider+"=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0");
  const response=await primarySocialGateway({request:new Request(origin+"/api/auth/provisional/social/"+provider+"/callback?state="+"a".repeat(64)),env:{VELNOX_API:{fetch:async()=>new Response(null,{status:303,headers})}}});
  expect(response.status).toBe(expected);
  if(expected===303)expect(response.headers.get("Location")).toBe(origin+"/auth?social=failed&reason="+reason);
 }
});
