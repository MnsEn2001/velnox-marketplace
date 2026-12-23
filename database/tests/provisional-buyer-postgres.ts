import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { ProvisionalBuyerAccounts } from "../../workers/api/src/modules/identity/provisional-buyer.ts";
import { hashPassword, verifyPassword } from "../../workers/api/src/core/security/password.ts";
import {Hono} from "hono";
import {createProvisionalAuthRoutes} from "../../workers/api/src/routes/provisional-auth.ts";
import {verifyTurnstileToken} from "../../workers/api/src/core/security/turnstile.ts";
import {provisionalAuthGateway} from "../../packages/shared/cloudflare/provisional-auth-gateway.mjs";
import type { Bindings } from "../../workers/api/src/types.ts";
import type { IDatabaseClient } from "../../workers/api/src/core/database/db-client.ts";

const require=createRequire(import.meta.url);
assert.equal(process.env.VELNOX_PROVISIONAL_DISPOSABLE,"1");
const port=Number(process.env.VELNOX_PROVISIONAL_PORT);
assert(Number.isSafeInteger(port)&&port>1024&&port<65536);
const pg=require(process.env.VELNOX_PROVISIONAL_PG_MODULE||"pg");
const client=new pg.Client({host:"127.0.0.1",port,user:"velnox_qa",database:"postgres",ssl:false});
await client.connect();
try{
  await client.query(readFileSync("database/clean-migrations/0001_identity.sql","utf8"));
  await client.query(readFileSync("database/clean-migrations/0010_identity_verification_limits.sql","utf8"));
  await client.query(readFileSync("database/clean-migrations/0024_provisional_buyer_accounts.sql","utf8"));
  await client.query(readFileSync("database/clean-migrations/0026_provisional_bcrypt12_kdf.sql","utf8"));
  const kdfArgs:unknown[][]=[];
  const db:IDatabaseClient={
    async query<T>(sql:string,params?:unknown[]){
      if(sql.startsWith("SELECT velnox_provisional_kdf.bcrypt12"))kdfArgs.push(params!);
      const result=await client.query(sql,params);
      return {rows:result.rows as T[],rowCount:result.rowCount??0};
    },
    async transaction(){throw new Error("Unexpected multi-statement transaction");},
  };
  const service=new ProvisionalBuyerAccounts(db,{hashPassword,verifyPassword});
  const email="synthetic@example.invalid",password="Synthetic!Pass1";
  await assert.rejects(service.register({email,name:"Buyer",password:"short"}));
  assert.deepEqual(await service.register({email,name:"Initial Buyer",password}),{accepted:true,emailVerified:false});
  assert.deepEqual(await service.register({email,name:"Reserved Attempt",password:"Different!Pass1"}),{accepted:true,emailVerified:false});
  assert.equal(await service.login("web",email,"Different!Pass1"),null);
  const web=await service.login("web",email,password);
  const mobile=await service.login("mobile",email,password);
  assert(web&&mobile&&web!==mobile);
  assert.equal(await service.account("mobile",web),null);
  assert.equal(await service.account("web",mobile),null);
  const before=await service.account("web",web);
  assert.equal(before?.name,"Initial Buyer");
  assert.equal(before?.emailVerified,false);
  assert.equal(before?.scope,"provisional-browse");
  assert.equal((await client.query("SELECT count(*)::int AS n FROM public.users")).rows[0].n,0);
  assert.equal((await client.query("SELECT count(*)::int AS n FROM public.auth_identities")).rows[0].n,0);
  // The provisional email does not reserve or link the separate verified identity namespace.
  await client.query("INSERT INTO public.users(email) VALUES($1)",[email]);
  await service.logout("mobile",web);
  assert(await service.account("web",web));
  await service.logout("mobile",mobile);
  assert.equal(await service.account("mobile",mobile),null);
  await client.query("UPDATE velnox_provisional.accounts SET expires_at=now()-interval '1 minute'");
  assert.equal(await service.account("web",web),null);
  await service.register({email,name:"New Buyer",password:"Different!Pass1"});
  const replacement=await service.login("web",email,"Different!Pass1");
  assert(replacement);
  const after=await service.account("web",replacement);
  assert(after&&after.accountId!==before?.accountId);
  assert.equal(await service.account("web",web),null);
  assert.equal(await service.login("web",email,password),null);
  const app=new Hono();
  app.route("/api/provisional-auth",createProvisionalAuthRoutes({db:()=>db,verify:(token,key,ip,host,action)=>
    verifyTurnstileToken(token,key,ip,host,action,async (_url,options)=>{
      const payload=options?.body as URLSearchParams;
      return Response.json({success:true,hostname:"velshop.pages.dev",action:payload.get("response")});
    })
  }));
  const canon="https://velshop.pages.dev";
  const webEnv:Bindings={ENVIRONMENT:"test",AUTH_PROVISIONAL_SIGNUP_ENABLED:"0",DATABASE_URL:"unused-local-injected",AUTH_PROVISIONAL_DATABASE_URL:"unused-local-injected",
    AUTH_RATE_LIMIT_KEY:"synthetic-rate-limit-key-at-least-32-characters",TURNSTILE_SECRET_KEY:"synthetic-challenge-key"};
  const call=(surface:string,op:string,body?:unknown,headers:Record<string,string>={},site=canon)=>{
    const read=op==="status"||op==="me";
    return provisionalAuthGateway({request:new Request(site+"/api/"+surface+"/provisional/"+op,{
      method:read?"GET":"POST",headers:{"CF-Connecting-IP":"192.0.2.123",
        ...(surface==="auth"?{Origin:site}:{}),...(body?{"Content-Type":"application/json"}:{}),...headers},
      body:body?JSON.stringify(body):undefined}),env:{VELNOX_API:{fetch:request=>app.fetch(request,webEnv)}}});
  };
  assert.equal((await call("auth","status")).status,503);
  webEnv.AUTH_PROVISIONAL_SIGNUP_ENABLED="1";
  assert.equal((await call("auth","status",undefined,{},"https://untrusted.example.invalid")).status,404);
  assert.deepEqual((await (await call("auth","status")).json()).data,{enabled:true,turnstileRequired:true});
  assert.equal((await call("mobile-auth","status",undefined,{Origin:canon})).status,403);
  const apiEmail="route@example.invalid",apiPass="DemoPassword123";
  assert.equal((await call("auth","register",{email:apiEmail,password:apiPass,name:"Route Buyer",turnstileToken:"mobile_password_register"})).status,400);
  assert.equal((await call("auth","register",{email:apiEmail,password:apiPass,name:"Route Buyer",turnstileToken:"password_register"})).status,202);
  const webLogin=await call("auth","login",{email:apiEmail,password:apiPass,turnstileToken:"password_login"});
  assert.equal(webLogin.status,200);
  const webCookie=webLogin.headers.get("Set-Cookie")!.split(";")[0]!;
  assert.equal((await webLogin.json()).data.accessToken,undefined);
  assert.equal((await call("auth","me",undefined,{Cookie:webCookie})).status,200);
  assert.equal((await call("mobile-auth","me",undefined,{Cookie:webCookie})).status,403);
  const mobileLogin=await call("mobile-auth","login",{email:apiEmail,password:apiPass,turnstileToken:"mobile_password_login"});
  assert.equal(mobileLogin.status,200);
  assert.equal(mobileLogin.headers.get("Set-Cookie"),null);
  const {accessToken,expiresIn}= (await mobileLogin.json()).data;
  assert.match(accessToken,/^[a-f0-9]{64}$/);
  assert.equal(expiresIn,86400);
  const bearer={Authorization:"Bearer "+accessToken};
  assert.equal((await call("mobile-auth","me",undefined,bearer)).status,200);
  assert.equal((await call("auth","me",undefined,bearer)).status,403);
  assert.equal((await call("mobile-auth","logout",undefined,bearer)).status,200);
  assert.equal((await call("mobile-auth","me",undefined,bearer)).status,401);
  assert.equal((await call("auth","me",undefined,{Cookie:webCookie})).status,200);
  assert.match((await call("auth","logout",undefined,{Cookie:webCookie})).headers.get("Set-Cookie")!,/Max-Age=0/);
  for(let i=0;i<7;i++) await call("auth","login",{email:apiEmail,password:apiPass,turnstileToken:"wrong_action"});
  assert.equal((await call("mobile-auth","login",{email:apiEmail,password:apiPass,turnstileToken:"mobile_password_login"})).status,429);
  const nativeEmail="bcrypt@example.invalid",nativePassword="Separate!Password2";
  webEnv.ENVIRONMENT="production";
  webEnv.AUTH_PROVISIONAL_KDF_MODE="pgcrypto-bcrypt12";
  webEnv.AUTH_PROVISIONAL_PASSWORD_PEPPER="ab".repeat(32);
  assert.equal((await call("mobile-auth","status")).status,200);
  assert.equal((await call("mobile-auth","register",{email:nativeEmail,name:"Bcrypt Buyer",password:nativePassword,turnstileToken:"mobile_password_register"})).status,202);
  const stored=(await client.query("SELECT password_hash FROM velnox_provisional.accounts WHERE email=$1",[nativeEmail])).rows[0].password_hash;
  assert.match(stored,/^\$velnox-bcrypt12-hmac-v1\$\$2a\$12\$/);
  assert.equal((await call("mobile-auth","login",{email:nativeEmail,password:"Wrong!Password2",turnstileToken:"mobile_password_login"})).status,401);
  assert.equal((await call("mobile-auth","login",{email:"never-claimed@example.invalid",password:nativePassword,turnstileToken:"mobile_password_login"})).status,401);
  assert.equal((await call("mobile-auth","login",{email:nativeEmail,password:nativePassword,turnstileToken:"mobile_password_login"})).status,200);
  assert(kdfArgs.length>=4);
  for(const params of kdfArgs){
    assert.match(String(params[0]),/^[0-9a-f]{64}$/);
    assert(!params.includes(nativePassword));
  }
  webEnv.AUTH_PROVISIONAL_PASSWORD_PEPPER=undefined;
  assert.equal((await call("mobile-auth","status")).status,503);
  const guard=new pg.Client({host:"127.0.0.1",port,user:"velnox_qa",database:"postgres",ssl:false});
  await guard.connect();
  try{
    await guard.query("SELECT pg_advisory_lock(7186061,i) FROM generate_series(1,4) i");
    await assert.rejects(client.query("SELECT velnox_provisional_kdf.bcrypt12($1,NULL)",["aa".repeat(32)]),{code:"55P03"});
  }finally{await guard.end();}
  await client.query("CREATE ROLE provisional_kdf_exec");
  await client.query("SET ROLE provisional_kdf_exec");
  try{
    await assert.rejects(client.query("SELECT velnox_provisional_kdf.bcrypt12($1,NULL)",["aa".repeat(32)]),{code:"42501"});
  }finally{await client.query("RESET ROLE");}
  await client.query("GRANT USAGE ON SCHEMA velnox_provisional_kdf TO provisional_kdf_exec");
  await client.query("GRANT EXECUTE ON FUNCTION velnox_provisional_kdf.bcrypt12(text,text) TO provisional_kdf_exec");
  await client.query("SET ROLE provisional_kdf_exec");
  try{
    const generated=await client.query("SELECT velnox_provisional_kdf.bcrypt12($1,NULL) AS hash",["aa".repeat(32)]);
    assert.match(generated.rows[0].hash,/^\$2a\$12\$/);
    await assert.rejects(client.query("SELECT * FROM velnox_provisional.accounts"),{code:"42501"});
    await assert.rejects(client.query("SELECT velnox_provisional_kdf.bcrypt12($1,$2)",["aa".repeat(32),"$2a$04$"+".".repeat(53)]),{code:"22023"});
  }finally{await client.query("RESET ROLE");}
  console.log("PASS bcrypt12 transport: real pgcrypto, unknown dummy, prehash-only parameters, four-slot capacity and EXECUTE-only KDF role");
  console.log("PASS canonical Pages -> Hono -> PostgreSQL auth: flag, same-origin cookie, native-only token, challenge actions, durable shared limits");
  console.log("PASS provisional PBKDF2 + real PostgreSQL: password floor, duplicate isolation, web/mobile sessions, logout, reclaim, no verified identity writes");
}finally{await client.end();}
