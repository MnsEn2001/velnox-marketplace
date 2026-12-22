import {test,expect} from "bun:test";
import {qaGoogleConfig,verifyGoogleIdToken,exchangeQaGoogleCode,GOOGLE_ORIGIN,GOOGLE_CALLBACK} from "../src/modules/identity/qa-google.js";
import {identityReadiness} from "../src/modules/identity/readiness.js";
import {app} from "../src/app.js";
import {verifyTurnstileToken} from "../src/core/security/turnstile.js";
const env={ENVIRONMENT:"qa",AUTH_QA_PASSWORD_SIGNUP:"1",AUTH_QA_GOOGLE_ENABLED:"1",AUTH_QA_EMAIL:"fixture@gmail.com",AUTH_QA_DB_MARKER:"b".repeat(64),GOOGLE_CLIENT_ID:"1234-fixture.apps.googleusercontent.com",GOOGLE_CLIENT_SECRET:"test-only",GOOGLE_REDIRECT_URI:GOOGLE_CALLBACK,AUTH_PASSWORD_ENABLED:"1",JWT_SECRET:"fixture-JWT-12345678901234567890123456789",AUTH_RATE_LIMIT_KEY:"fixture-RATE-12345678901234567890123456789",TURNSTILE_SECRET_KEY:"local-fixture-only",DATABASE_URL:"postgres://unused.invalid/db"};
const config=qaGoogleConfig(env)!;
const b64=(v:Uint8Array)=>btoa(String.fromCharCode(...v)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");
const enc=(v:unknown)=>b64(new TextEncoder().encode(JSON.stringify(v)));
const nonce="e".repeat(64),verifier="f".repeat(64);
const now=Date.now(),seconds=Math.floor(now/1000);
const claims={iss:"https://accounts.google.com",aud:config.clientId,nonce,sub:"qa-subject",email:config.email,email_verified:true,iat:seconds-1,exp:seconds+3600,name:"QA"};
async function fixture(){
  const pair=await crypto.subtle.generateKey({name:"RSASSA-PKCS1-v1_5",modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:"SHA-256"},true,["sign","verify"]) as CryptoKeyPair;
  const jwk={...(await crypto.subtle.exportKey("jwk",pair.publicKey)),kid:"fixture",alg:"RS256",use:"sig"};
  const sign=async(c:Record<string,unknown>,head:Record<string,unknown>={alg:"RS256",kid:"fixture"})=>{
    const data=enc(head)+"."+enc(c);
    return data+"."+b64(new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5",pair.privateKey,new TextEncoder().encode(data))));
  };
  const provider=(async(input:RequestInfo|URL)=>{
    expect(String(input)).toBe("https://www.googleapis.com/oauth2/v3/certs");
    return Response.json({keys:[jwk]});
  }) as unknown as typeof fetch;
  return {sign,provider};
}
test("Google QA readiness requires isolated buyer marker, explicit Google config, actual state permission and exact canonical shop",async()=>{
 expect(config.email).toBe("fixture@gmail.com");
 const probe=async()=>({login:true,signup:true,google:true});
 expect((await identityReadiness(env,GOOGLE_ORIGIN,probe)).qaGoogleLogin).toBe(true);
 for(const broken of [{...env,ENVIRONMENT:"production"},{...env,AUTH_QA_GOOGLE_ENABLED:"0"},{...env,AUTH_QA_PASSWORD_SIGNUP:"0"},{...env,GOOGLE_CLIENT_SECRET:undefined},{...env,GOOGLE_REDIRECT_URI:GOOGLE_CALLBACK+"/"},{...env,AUTH_QA_DB_MARKER:undefined}]){
  expect(qaGoogleConfig(broken)).toBeNull();
  expect((await identityReadiness(broken,GOOGLE_ORIGIN,probe)).qaGoogleLogin).not.toBe(true);
 }
 expect((await identityReadiness(env,"https://velseller.pages.dev",probe)).qaGoogleLogin).not.toBe(true);
 expect((await identityReadiness(env,GOOGLE_ORIGIN,async()=>({login:true,signup:true,google:false}))).qaGoogleLogin).not.toBe(true);
});
test("Google ID token cryptographic signature, exact audience/issuer/nonce/expiry, verified authorized email",async()=>{
 const {sign,provider}=await fixture();
 const good=await sign(claims);
 expect(await verifyGoogleIdToken(good,config,nonce,provider,now)).toEqual({email:config.email,subject:claims.sub,name:claims.name});
 for(const changed of [{aud:"wrong"},{iss:"https://evil.invalid"},{nonce:"wrong"},{exp:seconds-1},{iat:seconds+90},{email_verified:false},{email:"outside@gmail.com"},{azp:"wrong"},{sub:""},{nbf:seconds+1}]){
  await expect(verifyGoogleIdToken(await sign({...claims,...changed}),config,nonce,provider,now)).rejects.toMatchObject({status:401});
 }
 const [h,p,s]=good.split(".");
 await expect(verifyGoogleIdToken(h+"."+enc({...claims,name:"FORGED"})+"."+s,config,nonce,provider,now)).rejects.toMatchObject({status:401});
 await expect(verifyGoogleIdToken(await sign(claims,{alg:"none",kid:"fixture"}),config,nonce,provider,now)).rejects.toMatchObject({status:401});
 await expect(verifyGoogleIdToken(good,config,nonce,(async()=>Response.json({keys:[]})) as unknown as typeof fetch,now)).rejects.toMatchObject({status:401});
});
test("Token endpoint receives exact redirect and PKCE, accepts ID token only, never caller-supplied userinfo",async()=>{
 const {sign,provider}=await fixture();const id_token=await sign(claims);
 const stub=(async(input:RequestInfo|URL,init?:RequestInit)=>{
  if(String(input)==="https://oauth2.googleapis.com/token"){
   const form=init?.body as URLSearchParams;
   expect(init?.method).toBe("POST");expect(init?.redirect).toBe("error");
   expect(form.get("code_verifier")).toBe(verifier);expect(form.get("redirect_uri")).toBe(GOOGLE_CALLBACK);
   return Response.json({id_token,access_token:"unused"});
  }
  return provider(input,init);
 }) as unknown as typeof fetch;
 expect((await exchangeQaGoogleCode(config,"fixture-code",{nonce,verifier},stub)).subject).toBe("qa-subject");
 await expect(exchangeQaGoogleCode(config,"fixture-code",{nonce,verifier},(async()=>Response.json({access_token:"fake"})) as unknown as typeof fetch)).rejects.toMatchObject({status:401});
});
test("Google start requires exact challenge action; legacy/public routes and staff stay disabled",async()=>{
 const siteverify=(async()=>Response.json({success:true,hostname:"velshop.pages.dev",action:"password_login"})) as unknown as typeof fetch;
 expect(await verifyTurnstileToken("fixture","fixture-secret",undefined,GOOGLE_ORIGIN,"google_start",siteverify)).toBe(false);
 expect(await verifyTurnstileToken("fixture","fixture-secret",undefined,GOOGLE_ORIGIN,"google_start",(async()=>Response.json({success:true,hostname:"velshop.pages.dev",action:"google_start"})) as unknown as typeof fetch)).toBe(true);
 const noConfig={...env,AUTH_QA_GOOGLE_ENABLED:"0"};
 for(const path of ["/api/auth/google/start","/api/auth/google","/api/auth/google/callback","/api/admin/products","/api/auth/member-login"]){
   const r=await app.request("https://api.example"+path,{headers:{Origin:GOOGLE_ORIGIN}},noConfig);
   expect(r.status).toBe(503);
 }
 for(const path of ["/api/auth/google","/api/v1/auth/google/callback","/auth/google/start","/api/admin/products","/api/auth/member-login"]){
   expect((await app.request("https://api.example"+path,{headers:{Origin:GOOGLE_ORIGIN}},env)).status).toBe(503);
 }
});
