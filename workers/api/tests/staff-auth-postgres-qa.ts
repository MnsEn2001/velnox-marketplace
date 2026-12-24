// Disposable PostgreSQL cluster only. No cloud DB credential or external URL is read.
import assert from "node:assert/strict";
import {readdirSync,readFileSync} from "node:fs";
import {createRequire} from "node:module";
import { hashPassword,hashToken } from "../src/core/security/password.js";
import { staffTotpCode, encryptStaffTotpSeed, decryptStaffTotpSeed } from "../src/modules/staff-auth/totp.js";
import { StaffAuthService,CENTER_ORIGIN,CENTER_SESSION_COOKIE } from "../src/modules/staff-auth/service.js";
import type { IDatabaseClient } from "../src/core/database/db-client.js";
assert.equal(process.env.VELNOX_QA_DISPOSABLE_CLUSTER,"1");
const port=Number(process.env.VELNOX_QA_LOCAL_PG_PORT);
assert(Number.isInteger(port)&&port>1024&&port<65536);
const require=createRequire(import.meta.url);
const {Pool}=require(process.env.VELNOX_QA_PG_MODULE!);
const pool=new Pool({host:"127.0.0.1",port,user:"velnox_qa",database:"postgres",ssl:false});
let runtimePool:any;
function adapter(conn:any):IDatabaseClient{
 return {
  async query<T>(text:string,params?:unknown[]){const r=await conn.query(text,params);return {rows:r.rows as T[],rowCount:r.rowCount??r.rows.length};},
  async transaction<T>(cb:(db:IDatabaseClient)=>Promise<T>){const c=await conn.connect();try{await c.query("BEGIN");const value=await cb(adapter(c));await c.query("COMMIT");return value;}catch(e){await c.query("ROLLBACK");throw e;}finally{c.release();}},
 };
}
const key="1".repeat(64),rateKey="2".repeat(64),marker="3".repeat(64);
const seed=new TextEncoder().encode("12345678901234567890123456789012");
const pass="qa-staff-password-never-live";
const config={environment:"qa",enabled:"1",encryptionKey:key,rateLimitKey:rateKey,databaseMarker:marker};
const ip="127.0.0.1";
const origin=CENTER_ORIGIN;
const tokenFrom=(cookie:string)=>cookie.split(";")[0]!.split("=")[1]!;
const nowCounter=()=>Math.floor(Date.now()/30_000);
const migrations=process.env.VELNOX_QA_MIGRATION_LINEAGE??"database/clean-migrations";
assert(["database/clean-migrations","workers/api/migrations"].includes(migrations));
try{
 for(const x of readdirSync(migrations).filter(x=>x.endsWith(".sql")).sort())
   await pool.query(readFileSync(migrations+"/"+x,"utf8"));
 // Prove actual least privilege rather than testing only as database owner.
 await pool.query("CREATE ROLE velnox_staff_qa_runtime LOGIN");
 await pool.query("GRANT USAGE ON SCHEMA public TO velnox_staff_qa_runtime");
 await pool.query("GRANT SELECT(id,email,name,status,role) ON users TO velnox_staff_qa_runtime");
 await pool.query("GRANT EXECUTE ON FUNCTION center_staff_login_user(text) TO velnox_staff_qa_runtime");
 await pool.query("GRANT SELECT, UPDATE(last_totp_counter) ON center_staff_credentials TO velnox_staff_qa_runtime");
 await pool.query("GRANT SELECT, INSERT, UPDATE(revoked_at) ON center_staff_sessions TO velnox_staff_qa_runtime");
 await pool.query("GRANT SELECT, INSERT, UPDATE ON center_staff_login_windows TO velnox_staff_qa_runtime");
 runtimePool=new Pool({host:"127.0.0.1",port,user:"velnox_staff_qa_runtime",database:"postgres",ssl:false});
 const db=adapter(runtimePool);
 const svc=new StaffAuthService(db,config);
 await assert.rejects(runtimePool.query("UPDATE users SET role='owner'"),{code:"42501"});
 await assert.rejects(runtimePool.query("UPDATE center_staff_credentials SET enabled=true"),{code:"42501"});
 assert.equal(await staffTotpCode(seed,1,8),"46119246");
 const passwordHash=await hashPassword(pass);
 let n=0;
 async function create(role:string,provision=true,enabled=true){
   const email="staff-fixture-"+(++n)+"@example.invalid";
   const user=(await pool.query("INSERT INTO users(email,name,role) VALUES($1,'local QA fixture',$2) RETURNING id",[email,role])).rows[0].id;
   const box=await encryptStaffTotpSeed(seed,user,key);
   assert.deepEqual(await decryptStaffTotpSeed(box,user,key),seed);
   await assert.rejects(decryptStaffTotpSeed(box,crypto.randomUUID(),key));
   if(provision)await pool.query("INSERT INTO center_staff_credentials(user_id,assigned_role,password_hash,totp_secret_box,enabled) VALUES($1,$2,$3,$4,$5)",[user,role,passwordHash,box,enabled]);
   return {user,email,box,code:await staffTotpCode(seed,nowCounter())};
 }
 await assert.rejects(svc.login({email:"any@example.invalid",password:pass,totp:"123456"},origin,ip),{status:503});
 await pool.query("CREATE TABLE public.velnox_qa_environment(marker text PRIMARY KEY)");
 await pool.query("INSERT INTO public.velnox_qa_environment(marker) VALUES($1)",[marker]);
 await pool.query("GRANT SELECT ON velnox_qa_environment TO velnox_staff_qa_runtime");
 const admin=await create("center_admin");
 const owner=await create("owner");
 const unprovisioned=await create("center_admin",false);
 const seller=await create("seller",false);
 const inactive=await create("center_staff",true,false);
 await assert.rejects(new StaffAuthService(db,{...config,environment:"production"}).login({email:admin.email,password:pass,totp:admin.code},origin,ip),{status:503});
 await assert.rejects(svc.login({email:admin.email,password:pass,totp:admin.code},"https://velshop.pages.dev",ip),{status:503});
 const input={email:admin.email,password:pass,totp:admin.code};
 await assert.rejects(svc.login({...input,role:"owner"},origin,ip),{status:401});
 await assert.rejects(svc.login({...input,password:"totally-wrong-staff-password"},origin,ip),{status:401});
 await assert.rejects(svc.login({...input,totp:"xxxxxx"},origin,ip),{status:401});
 for(const u of [unprovisioned,seller,inactive])await assert.rejects(svc.login({email:u.email,password:pass,totp:u.code},origin,ip),{status:401});
 const results=await Promise.allSettled([svc.login(input,origin,ip),svc.login(input,origin,ip)]);
 assert.equal(results.filter(x=>x.status==="fulfilled").length,1);
 const ok=results.find(x=>x.status==="fulfilled")!; assert.equal(ok.status,"fulfilled");
 assert.equal(ok.value.principal.role,"center_admin"); assert.equal(ok.value.principal.audience,"velcenter");
 assert.match(ok.value.cookie,new RegExp("^"+CENTER_SESSION_COOKIE+"=[0-9a-f]{64}; Path=/; Secure; HttpOnly; SameSite=Strict"));
 const token=tokenFrom(ok.value.cookie), hash=await hashToken(token);
 assert.equal((await pool.query("SELECT count(*)::int n FROM center_staff_sessions WHERE token_hash=$1",[hash])).rows[0].n,1);
 assert.equal((await pool.query("SELECT count(*)::int n FROM center_staff_sessions WHERE token_hash=$1",[token])).rows[0].n,0);
 assert.equal((await svc.authenticate(token,origin)).role,"center_admin");
 await assert.rejects(svc.authenticate(token,"https://velseller.pages.dev"),{status:503});
 await assert.rejects(svc.authenticate("marketplace.invalid.jwt",origin),{status:401});
 await pool.query("UPDATE users SET status='suspended' WHERE id=$1",[admin.user]);
 await pool.query("UPDATE users SET status='active' WHERE id=$1",[admin.user]);
 await assert.rejects(svc.authenticate(token,origin),{status:401});
 const ownSession=await svc.login({email:owner.email,password:pass,totp:owner.code},origin,ip);
 const ownToken=tokenFrom(ownSession.cookie);
 assert.equal((await svc.authenticate(ownToken,origin)).role,"owner");
 await pool.query("UPDATE center_staff_credentials SET enabled=false WHERE user_id=$1",[owner.user]);
 await pool.query("UPDATE center_staff_credentials SET enabled=true WHERE user_id=$1",[owner.user]);
 await assert.rejects(svc.authenticate(ownToken,origin),{status:401});
 const logoutUser=await create("center_superadmin");
 const logoutSession=await svc.login({email:logoutUser.email,password:pass,totp:logoutUser.code},origin,ip);
 const logoutToken=tokenFrom(logoutSession.cookie);
 assert.match(await svc.logout(logoutToken,origin),/Max-Age=0/);
 await assert.rejects(svc.authenticate(logoutToken,origin),{status:401});
 const expiry=await create("admin");
 const expirySession=await svc.login({email:expiry.email,password:pass,totp:expiry.code},origin,ip);
 const expiryToken=tokenFrom(expirySession.cookie);
 await pool.query("UPDATE center_staff_sessions SET created_at=now()-interval '30 minutes',expires_at=now()-interval '1 second' WHERE token_hash=$1",[await hashToken(expiryToken)]);
 await assert.rejects(svc.authenticate(expiryToken,origin),{status:401});
 const limited=await create("center_staff");
 for(let i=0;i<5;i++)await assert.rejects(svc.login({email:limited.email,password:"incorrect-pass-00000",totp:limited.code},origin,"192.0.2.10"),{status:401});
 await assert.rejects(svc.login({email:limited.email,password:pass,totp:limited.code},origin,"192.0.2.11"),{status:429});
 console.log("PASS Staff MFA candidate ("+migrations+"): RFC6238 SHA-256; encrypted TOTP bound to user; explicit provisioned admin/owner; wrong role/portal/password; atomic TOTP replay rejection; opaque cookie + hash, expiry, logout, suspension/credential rotation revocation; shared durable rate limit; disabled/production/marker rejection.");
}finally{if(runtimePool)await runtimePool.end();await pool.end();}
