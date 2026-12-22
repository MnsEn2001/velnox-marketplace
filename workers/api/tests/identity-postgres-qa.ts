// Explicit local disposable cluster only. No DATABASE_URL or cloud endpoint used.
import assert from "node:assert/strict";
import { readdirSync,readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Hono } from "hono";
import { SqlIdentityRepository } from "../src/modules/identity/identity-repository.js";
import {createQaPasswordBuyer} from "../src/modules/identity/qa-password-signup.js";
import {requireQaDatabase} from "../src/modules/identity/qa-database.js";
import { EmailSignupService } from "../src/modules/identity/email-verification.js";
import { SqlAuthRateLimiter } from "../src/modules/identity/rate-limiter.js";
import { IdentityService } from "../src/modules/identity/identity-service.js";
import { createAuthMiddleware,requireRole } from "../src/middleware/auth.js";
import { verifyJwt,signJwt } from "../src/core/security/jwt.js";
import { errorHandler } from "../src/middleware/error.js";
import type { IDatabaseClient } from "../src/core/database/db-client.js";
import type { Bindings,Variables } from "../src/types.js";

assert.equal(process.env.VELNOX_QA_DISPOSABLE_CLUSTER,"1");
const port=Number(process.env.VELNOX_QA_LOCAL_PG_PORT);
assert(Number.isInteger(port)&&port>1024&&port<65536);
const require=createRequire(import.meta.url);
const {Pool}=require(process.env.VELNOX_QA_PG_MODULE!);
const pool=new Pool({host:"127.0.0.1",port,user:"velnox_qa",database:"postgres",ssl:false});
function adapter(conn:any):IDatabaseClient{
 return {
  async query<T>(text:string,params?:unknown[]){const r=await conn.query(text,params);return {rows:r.rows as T[],rowCount:r.rowCount??r.rows.length};},
  async transaction<T>(cb:(db:IDatabaseClient)=>Promise<T>){const c=await pool.connect();try{await c.query("BEGIN");const value=await cb(adapter(c));await c.query("COMMIT");return value;}catch(e){await c.query("ROLLBACK");throw e;}finally{c.release();}},
 };
}
try {
 for(const file of readdirSync("database/clean-migrations").filter(x=>x.endsWith(".sql")).sort())
   await pool.query(readFileSync("database/clean-migrations/"+file,"utf8"));
 // Real PostgreSQL marker must be absent in the normal production-shaped schema.
 const qaEnv={ENVIRONMENT:"qa",AUTH_EMAIL_MODE:"resend-test",AUTH_QA_DB_MARKER:"b".repeat(64)};
 await assert.rejects(requireQaDatabase(qaEnv,adapter(pool)),{status:503});
 await pool.query("CREATE TABLE public.velnox_qa_environment(marker text PRIMARY KEY)");
 await pool.query("INSERT INTO public.velnox_qa_environment(marker) VALUES($1)",[qaEnv.AUTH_QA_DB_MARKER]);
 await requireQaDatabase(qaEnv,adapter(pool));
 await assert.rejects(requireQaDatabase({...qaEnv,AUTH_QA_DB_MARKER:"c".repeat(64)},adapter(pool)),{status:503});
 await assert.rejects(requireQaDatabase({...qaEnv,ENVIRONMENT:"production"},adapter(pool)),{status:503});
 console.log("PASS domainless mail QA DB marker: production-shaped DB rejected, only explicitly marked isolated DB accepted.");
 const noMailEmail="qa-no-mail@example.invalid";
 const noMailEnv={...qaEnv,AUTH_EMAIL_MODE:"disabled",AUTH_QA_PASSWORD_SIGNUP:"1",AUTH_QA_EMAIL:noMailEmail};
 const noMailCredentials={email:noMailEmail,name:"QA No Mail",password:"fixture-Password-123!"};
 const noMailRepo=new SqlIdentityRepository(adapter(pool),noMailEmail);
 const secretQa="qa-password-"+crypto.randomUUID();
 const qaSvc=new IdentityService(noMailRepo,secretQa,true,noMailEmail);
 const signups=await Promise.all([createQaPasswordBuyer(adapter(pool),noMailEnv,noMailCredentials),createQaPasswordBuyer(adapter(pool),noMailEnv,noMailCredentials)]);
 assert.equal(signups.filter(Boolean).length,1);
 assert.equal((await noMailRepo.findUserByEmail(noMailEmail))?.email_verified_at,null);
 assert.equal((await pool.query("SELECT count(*)::int AS n FROM auth_signup_challenges WHERE email=$1",[noMailEmail])).rows[0].n,0);
 assert.equal((await pool.query("SELECT count(*)::int AS n FROM auth_identities WHERE email=$1",[noMailEmail])).rows[0].n,1);
 await assert.rejects(createQaPasswordBuyer(adapter(pool),noMailEnv,{...noMailCredentials,email:"other@example.invalid"}),{status:503});
 await assert.rejects(createQaPasswordBuyer(adapter(pool),{...noMailEnv,ENVIRONMENT:"production"},noMailCredentials),{status:503});
 const qaSession=await qaSvc.login(noMailCredentials);
 const qaClaims=await verifyJwt(qaSession.tokens.accessToken,secretQa);
 assert(await noMailRepo.findActiveSession(String(qaClaims.sid),qaClaims.sub));
 assert.equal(await new SqlIdentityRepository(adapter(pool)).findActiveSession(String(qaClaims.sid),qaClaims.sub),null);
 await assert.rejects(new IdentityService(new SqlIdentityRepository(adapter(pool)),secretQa,true).login(noMailCredentials),{status:401});
 await qaSvc.logout(undefined,qaClaims.sub,String(qaClaims.sid));
 assert.equal(await noMailRepo.findActiveSession(String(qaClaims.sid),qaClaims.sub),null);
 console.log("PASS QA password signup: concurrent insert exactly once, no email claim, no OTP, production denied, isolated login/logout.");
 const repo=new SqlIdentityRepository(adapter(pool)),secret="qa-only-"+crypto.randomUUID();
 const service=new IdentityService(repo,secret,true);
 const credentials={email:"qa-buyer@example.invalid",name:"Local QA",password:"fixture-Password-123!",role:"seller" as const};
 let deliveredCode="";
 const signup=new EmailSignupService(adapter(pool),{async sendCode(email,code){assert.equal(email,credentials.email);deliveredCode=code;}});
 // No account or password exists until email possession is proved.
 await assert.rejects(service.register(credentials),{status:503});
 await signup.start(credentials.email);
 const expiredCode=deliveredCode;
 assert.equal(await repo.findUserByEmail(credentials.email),null);
 assert.equal(await signup.complete({token:"a".repeat(64),name:"Invalid",password:credentials.password}),false);
 await pool.query("UPDATE auth_signup_challenges SET expires_at=NOW()-INTERVAL '1 second' WHERE email=$1",[credentials.email]);
 assert.equal(await signup.complete({token:expiredCode,name:"Expired",password:credentials.password}),false);
 await signup.start(credentials.email);const superseded=deliveredCode;
 await signup.start(credentials.email);const good=deliveredCode;
 assert.notEqual(good,superseded);
 assert.equal(await signup.complete({token:superseded,name:"Old",password:credentials.password}),false);
 const signupRace=await Promise.all([signup.complete({token:good,name:credentials.name,password:credentials.password}),signup.complete({token:good,name:"Duplicate",password:"Different-Password-123!"})]);
 assert.equal(signupRace.filter(Boolean).length,1);
 // Winner may be either concurrent correct-token caller: use its password only for this test.
 const password=signupRace[0]?credentials.password:"Different-Password-123!";
 credentials.password=password;
 assert.equal(await signup.complete({token:good,name:"Replay",password}),false);
 deliveredCode="";await signup.start(credentials.email);assert.equal(deliveredCode,"");
 const s=await service.login(credentials);
 assert.equal(s.user.role,"customer");
 const buyer=await service.login(credentials);
 const limiter=new SqlAuthRateLimiter(adapter(pool),"qa-rate-secret-"+crypto.randomUUID());
 const attempts=await Promise.all(Array.from({length:12},(_,i)=>limiter.consume("login","192.0.2."+(i+1),credentials.email)));
 assert.equal(attempts.filter(Boolean).length,8);
 assert.equal(await limiter.consume("login","192.0.2.10",credentials.email),false);
 assert.equal(await limiter.consume("login","192.0.2.10","another@example.invalid"),true);
 await pool.query("UPDATE auth_rate_windows SET window_end=NOW()-INTERVAL '1 second'");
 assert.equal(await limiter.consume("login","192.0.2.10",credentials.email),true);
 const ipAttempts=await Promise.all(Array.from({length:65},(_,i)=>limiter.consume("login","192.0.2.200","unique-"+i+"@example.invalid")));
 assert.equal(ipAttempts.filter(Boolean).length,60);
 const failingMailer=new EmailSignupService(adapter(pool),{async sendCode(){throw Error("local delivery failure");}});
 await assert.rejects(failingMailer.start("failed-qa@example.invalid"),{status:503});
 const failed=await pool.query("SELECT consumed_at FROM auth_signup_challenges WHERE email=$1",["failed-qa@example.invalid"]);
 assert(failed.rows[0]?.consumed_at);
 assert.equal(await repo.findUserByEmail("failed-qa@example.invalid"),null);
 const unverified=await repo.createUser({email:"unverified-qa@example.invalid",name:"No proof",role:"customer",password_hash:await (await import("../src/core/security/password.js")).hashPassword(credentials.password)});
 assert(!unverified.email_verified_at);
 await assert.rejects(service.login({email:unverified.email,password:credentials.password}),{status:401});
 const unknown=await pool.query("SELECT subject_hash FROM auth_rate_windows");
 assert(unknown.rows.every((r:any)=>/^[a-f0-9]{64}$/.test(r.subject_hash)));
 console.log("PASS PostgreSQL email proof: no account before proof, expiry, resend, race/replay, no existing-user overwrite; persistent account rate limits and reset.");
 const auth=createAuthMiddleware((_,sid,id)=>repo.findActiveSession(sid,id));
 const app=new Hono<{Bindings:Bindings;Variables:Variables}>();
 app.onError(errorHandler);
 app.get("/me",auth,c=>c.json({role:c.get("user").role}));
 app.get("/seller",auth,requireRole("seller"),c=>c.json({ok:true}));
 app.get("/admin",auth,requireRole("admin"),c=>c.json({ok:true}));
 const env={ENVIRONMENT:"production",AUTH_PASSWORD_ENABLED:"1",DATABASE_URL:"postgres://fixture.invalid/local",JWT_SECRET:secret};
 const get=(path:string,token:string)=>app.request("https://api.example"+path,{headers:{Authorization:"Bearer "+token}},env);
 assert.equal((await get("/me",buyer.tokens.accessToken)).status,200);
 assert.equal((await get("/seller",buyer.tokens.accessToken)).status,403);
 assert.equal((await get("/admin",buyer.tokens.accessToken)).status,403);
 // Concurrent refresh cannot create multiple replacement tokens.
 const race=await Promise.allSettled([service.refresh(buyer.tokens.refreshToken!),service.refresh(buyer.tokens.refreshToken!)]);
 assert.equal(race.filter(x=>x.status==="fulfilled").length,1);
 assert.equal((await get("/me",buyer.tokens.accessToken)).status,401);
 const winner=race.find(x=>x.status==="fulfilled")!;assert(winner.status==="fulfilled");
 const current=await verifyJwt(winner.value.accessToken,secret);
 // If a replay revoked all sessions, session is already closed; otherwise logout closes it.
 await service.logout(undefined,current.sub,String(current.sid));
 assert.equal((await get("/me",winner.value.accessToken)).status,401);
 // Change current DB role: the previously issued buyer role immediately loses validity.
 await pool.query("UPDATE users SET role='seller' WHERE id=$1",[s.user.id]);
 assert.equal((await get("/me",s.tokens.accessToken)).status,401);
 const seller=await service.login(credentials);
 assert.equal((await get("/seller",seller.tokens.accessToken)).status,200);
 assert.equal((await get("/admin",seller.tokens.accessToken)).status,403);
 await pool.query("UPDATE users SET status='suspended' WHERE id=$1",[s.user.id]);
 assert.equal((await get("/me",seller.tokens.accessToken)).status,401);
 const staff=await repo.createUser({email:"staff-qa@example.invalid",name:"Staff QA",role:"center_admin"});
 await pool.query("UPDATE users SET email_verified_at=NOW() WHERE id=$1",[staff.id]);
 const session=await repo.createRefreshToken({user_id:staff.id,token_hash:"only-local-test",expires_at:new Date(Date.now()+60000)});
 const token=await signJwt({sub:staff.id,email:staff.email,role:staff.role,type:"access",sid:session.id,iss:"velnox-api",aud:"velnox-marketplace"},secret);
 assert.equal((await get("/admin",token)).status,403);
 console.log("PASS PostgreSQL: signup/login, no self-promoted seller, actual DB role checks; refresh race single-use; logout immediate; suspended account denied; staff MFA gate.");
}finally{await pool.end();}
