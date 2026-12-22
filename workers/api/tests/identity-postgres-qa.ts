// Explicit local disposable cluster only. No DATABASE_URL or cloud endpoint used.
import assert from "node:assert/strict";
import { readdirSync,readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Hono } from "hono";
import { SqlIdentityRepository } from "../src/modules/identity/identity-repository.js";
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
 const repo=new SqlIdentityRepository(adapter(pool)),secret="qa-only-"+crypto.randomUUID();
 const service=new IdentityService(repo,secret,true);
 const credentials={email:"qa-buyer@example.invalid",name:"Local QA",password:"fixture-Password-123!",role:"seller" as const};
 const s=await service.register(credentials);
 assert.equal(s.user.role,"customer");
 const buyer=await service.login(credentials);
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
 const session=await repo.createRefreshToken({user_id:staff.id,token_hash:"only-local-test",expires_at:new Date(Date.now()+60000)});
 const token=await signJwt({sub:staff.id,email:staff.email,role:staff.role,type:"access",sid:session.id,iss:"velnox-api",aud:"velnox-marketplace"},secret);
 assert.equal((await get("/admin",token)).status,403);
 console.log("PASS PostgreSQL: signup/login, no self-promoted seller, actual DB role checks; refresh race single-use; logout immediate; suspended account denied; staff MFA gate.");
}finally{await pool.end();}
