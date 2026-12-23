// Disposable loopback PostgreSQL only; never reads Cloud credentials.
import assert from "node:assert/strict";
import {readdirSync,readFileSync} from "node:fs";
import {createRequire} from "node:module";
import {hashPassword,hashToken} from "../src/core/security/password.js";
import {generateCenterMachineCredential,verifyCenterMachineCredential} from "../src/modules/staff-auth/machine-credential.js";
import {encryptStaffTotpSeed,staffTotpCode} from "../src/modules/staff-auth/totp.js";
import {CENTER_SESSION_COOKIE} from "../src/modules/staff-auth/service.js";
import {createCenterQaWorker,type CenterQaEnv} from "../src/center-qa.js";
import type {IDatabaseClient} from "../src/core/database/db-client.js";
// @ts-ignore checked by this test directly; Pages uses .mjs.
import {centerQaGateway} from "../../../packages/shared/cloudflare/center-qa-gateway.mjs";
assert.equal(process.env.VELNOX_QA_DISPOSABLE_CLUSTER,"1");
const port=Number(process.env.VELNOX_QA_LOCAL_PG_PORT);
assert(Number.isInteger(port)&&port>1024&&port<65536);
const require=createRequire(import.meta.url);
const {Pool}=require(process.env.VELNOX_QA_PG_MODULE!);
const ownerPool=new Pool({host:"127.0.0.1",port,user:"velnox_qa",database:"postgres",ssl:false});
let runtimePool:any;
function adapter(conn:any):IDatabaseClient{
 return {
  async query<T>(text:string,params?:unknown[]){const r=await conn.query(text,params);return {rows:r.rows as T[],rowCount:r.rowCount??r.rows.length};},
  async transaction<T>(cb:(db:IDatabaseClient)=>Promise<T>){const c=await conn.connect();try{await c.query("BEGIN");const value=await cb(adapter(c));await c.query("COMMIT");return value;}catch(e){await c.query("ROLLBACK");throw e;}finally{c.release();}},
 };
}
const key="1".repeat(64),rate="2".repeat(64),marker="3".repeat(64);
const password="fixture-password-not-live-23";
const machine=process.env.VELNOX_QA_MACHINE_CREDENTIALS==="1",machineKey="4".repeat(64);
const generated=new Map<string,string>();
const seed=new TextEncoder().encode("12345678901234567890123456789012");
const adminEmail="qa-center-admin@example.invalid",ownerEmail="qa-center-owner@example.invalid",staffEmail="qa-center-staff@example.invalid";
const excludedEmail="qa-center-excluded@example.invalid";
const origin="https://velcenter.pages.dev",internal="https://velnox-center-qa.internal",path="/api/center-qa/";
const env:CenterQaEnv={ENVIRONMENT:"qa",CENTER_QA_ENABLED:"1",DATABASE_URL:"fixture:loopback-only",CENTER_QA_DATABASE_MARKER:marker,
  CENTER_QA_ENCRYPTION_KEY:key,CENTER_QA_RATE_LIMIT_KEY:rate,CENTER_QA_ALLOWED_EMAILS:[adminEmail,ownerEmail,staffEmail].join(","),
  ...(machine?{CENTER_QA_MACHINE_CREDENTIALS:"1",CENTER_QA_PASSWORD_KEY:machineKey}:{})};
const migrations=process.env.VELNOX_QA_MIGRATION_LINEAGE??"database/clean-migrations";
assert(["database/clean-migrations","workers/api/migrations"].includes(migrations));
try{
 for(const name of readdirSync(migrations).filter(x=>x.endsWith(".sql")).sort())await ownerPool.query(readFileSync(migrations+"/"+name,"utf8"));
 await ownerPool.query("CREATE TABLE public.velnox_qa_environment(marker text PRIMARY KEY)");
 await ownerPool.query("INSERT INTO public.velnox_qa_environment(marker) VALUES($1)",[marker]);
 await ownerPool.query("CREATE ROLE velnox_center_http_runtime LOGIN");
 await ownerPool.query("GRANT USAGE ON SCHEMA public TO velnox_center_http_runtime");
 await ownerPool.query("GRANT SELECT(id,email,name,status,role) ON users TO velnox_center_http_runtime");
 await ownerPool.query("GRANT EXECUTE ON FUNCTION center_staff_login_user(text) TO velnox_center_http_runtime");
 await ownerPool.query("GRANT SELECT, UPDATE(last_totp_counter) ON center_staff_credentials TO velnox_center_http_runtime");
 await ownerPool.query("GRANT SELECT, INSERT, UPDATE(revoked_at) ON center_staff_sessions TO velnox_center_http_runtime");
 await ownerPool.query("GRANT SELECT, INSERT, UPDATE ON center_staff_login_windows TO velnox_center_http_runtime");
 await ownerPool.query("GRANT SELECT ON velnox_qa_environment TO velnox_center_http_runtime");
 runtimePool=new Pool({host:"127.0.0.1",port,user:"velnox_center_http_runtime",database:"postgres",ssl:false});
 const worker=createCenterQaWorker(()=>adapter(runtimePool));
 const bridge={VELNOX_CENTER_QA:{fetch:(request:Request)=>worker.fetch(request,env)}};
 const makeRequest=(route:string,method="GET",body?:unknown,headers:Record<string,string>={},base=origin)=>{
  const h={Origin:origin,"Sec-Fetch-Site":"same-origin","CF-Connecting-IP":"192.0.2.20",...(method==="POST"?{"Content-Type":"application/json"}:{}),...headers};
  return new Request(base+path+route,{method,headers:h,...(body!==undefined?{body:JSON.stringify(body)}:{})});
 };
 const req=(route:string,method="GET",body?:unknown,headers:Record<string,string>={},base=origin):Promise<Response>=>centerQaGateway({request:makeRequest(route,method,body,headers,base),env:bridge});
 const hitWorker=(route:string,method="GET",body?:unknown,headers:Record<string,string>={},over:CenterQaEnv={})=>worker.fetch(makeRequest(route,method,body,headers,internal),{...env,...over});
 const json=async(res:Response)=>await res.json() as any;
 let r=await req("status");assert.equal(r.status,200);assert.deepEqual((await json(r)).data,{serviceConfigured:false,staffLogin:false});
 const pHash=await hashPassword(password);
 async function add(email:string,role:string,provision=true,enabled=true){
  const row=(await ownerPool.query("INSERT INTO users(email,name,role) VALUES($1,'QA test fixture',$2) RETURNING id",[email,role])).rows[0];
  if(provision){
   const newCredential=machine?await generateCenterMachineCredential(row.id,machineKey):{credential:password,storedHash:pHash};
   generated.set(email,newCredential.credential);
   if(machine){
    assert(newCredential.credential.startsWith("vqa1_"));
    assert(await verifyCenterMachineCredential(row.id,newCredential.credential,newCredential.storedHash,machineKey));
    assert(!await verifyCenterMachineCredential(crypto.randomUUID(),newCredential.credential,newCredential.storedHash,machineKey));
    assert(!await verifyCenterMachineCredential(row.id,newCredential.credential,newCredential.storedHash,key));
   }
   await ownerPool.query("INSERT INTO center_staff_credentials(user_id,assigned_role,password_hash,totp_secret_box,enabled) VALUES($1,$2,$3,$4,$5)",[row.id,role,newCredential.storedHash,await encryptStaffTotpSeed(seed,row.id,key),enabled]);
  }
  return row.id;
 }
 const admin=await add(adminEmail,"center_admin"),owner=await add(ownerEmail,"owner"),staff=await add(staffEmail,"center_staff");
 await add(excludedEmail,"center_admin");
 await add("qa-customer@example.invalid","customer",false);
 await add("qa-seller@example.invalid","seller",false);
 const code=await staffTotpCode(seed,Math.floor(Date.now()/30000));
 const login=(email:string=adminEmail)=>({email,password:generated.get(email)??password,totp:code});
 r=await req("status");assert.equal(r.status,200);assert.deepEqual((await json(r)).data,{serviceConfigured:true,staffLogin:true});
 assert.equal((await req("status","GET",undefined,{},"https://velseller.pages.dev")).status,404);
 assert.equal((await req("login","POST",login(),{Origin:"https://velshop.pages.dev"})).status,403);
 assert.equal((await req("login","POST",login(),{"Sec-Fetch-Site":"cross-site"})).status,403);
 assert.equal((await req("login","POST",{...login(),role:"owner"})).status,400);
 assert.equal((await req("login","GET")).status,405);
 assert.equal((await req("login","POST",{...login(),password:"X".repeat(5000)})).status,400);
 assert.equal((await req("users","GET")).status,404);
 assert.equal((await req("role-grant","POST",{})).status,404);
 assert.equal((await req("me","GET",undefined,{Cookie:"velnox_session=buyer; __Host-velseller_staff=seller"})).status,401);
 assert.equal((await hitWorker("login","POST",login(),{Origin:"https://velseller.pages.dev"})).status,403);
 assert.equal((await hitWorker("status","GET",undefined,{},{ENVIRONMENT:"production"})).status,200);
 assert.deepEqual((await json(await hitWorker("status","GET",undefined,{},{CENTER_QA_DATABASE_MARKER:"4".repeat(64)}))).data,{serviceConfigured:false,staffLogin:false});
 assert.equal((await hitWorker("login","POST",login(),{},{CENTER_QA_ENABLED:"0"})).status,503);
 if(machine){
  assert.equal((await hitWorker("login","POST",login(),{},{CENTER_QA_PASSWORD_KEY:undefined})).status,503);
  assert.equal((await hitWorker("login","POST",login(),{},{CENTER_QA_PASSWORD_KEY:marker})).status,503);
  assert.equal((await hitWorker("login","POST",login(),{},{CENTER_QA_ALLOWED_EMAILS:"actual-person@business.invalid"})).status,503);
  assert.deepEqual((await json(await hitWorker("status","GET",undefined,{},{CENTER_QA_MACHINE_CREDENTIALS:"0"}))).data,{serviceConfigured:false,staffLogin:false});
 }
 assert.equal((await req("login","POST",login(excludedEmail))).status,401);
 assert.equal((await req("login","POST",login("qa-customer@example.invalid"))).status,401);
 assert.equal((await req("login","POST",login("qa-seller@example.invalid"))).status,401);
 assert.equal((await req("login","POST",{...login(),password:"invalid-password-12345"})).status,401);
 // Machine mode must NOT touch PBKDF2 even for invalid / dummy credentials.
 const subtle=crypto.subtle,originalDerive=subtle.deriveBits;
 if(machine)Object.defineProperty(subtle,"deriveBits",{configurable:true,value:()=>{throw new Error("Simulated production PBKDF2 cap");}});
 const race=await Promise.all([req("login","POST",login()),req("login","POST",login())]);
 assert.deepEqual(race.map(x=>x.status).sort(),[200,401]);
 const success=race.find(x=>x.status===200)!;
 const cookie=success.headers.get("Set-Cookie")!;
 assert.match(cookie,new RegExp("^"+CENTER_SESSION_COOKIE+"=[a-f0-9]{64}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=900$"));
 const pair=cookie.split(";")[0]!,token=pair.split("=")[1]!;
 const payload=await json(success);
 assert.deepEqual(Object.keys(payload.data),["user"]);
 assert.deepEqual(payload.data.user,{id:admin,name:"QA test fixture",email:adminEmail,role:"center_admin",audience:"velcenter",method:"password+totp"});
 assert(!JSON.stringify(payload).includes(token));
 assert.equal((await req("login","POST",login())).status,401);
 r=await req("me","GET",undefined,{Cookie:"velnox_session=buyer; "+pair});assert.equal(r.status,200);assert.equal((await json(r)).data.user.role,"center_admin");
 assert.equal((await req("me","GET",undefined,{Cookie:pair+"; "+pair})).status,401);
 assert.equal((await req("me","GET",undefined,{Cookie:pair,Origin:"https://velseller.pages.dev"})).status,403);
 const hash=await hashToken(token);
 assert.equal((await ownerPool.query("SELECT count(*)::int n FROM center_staff_sessions WHERE token_hash=$1",[hash])).rows[0].n,1);
 assert.equal((await ownerPool.query("SELECT count(*)::int n FROM center_staff_sessions WHERE token_hash=$1",[token])).rows[0].n,0);
 await assert.rejects(runtimePool.query("UPDATE users SET role='owner'"),{code:"42501"});
 await assert.rejects(runtimePool.query("UPDATE center_staff_credentials SET enabled=true"),{code:"42501"});
 r=await req("logout","POST",{},{Cookie:pair});assert.equal(r.status,200);assert.match(r.headers.get("Set-Cookie")!,/Max-Age=0$/);
 assert.equal((await req("me","GET",undefined,{Cookie:pair})).status,401);
 const own=await req("login","POST",login(ownerEmail));assert.equal(own.status,200);assert.equal((await json(own)).data.user.role,"owner");
 const ownPair=own.headers.get("Set-Cookie")!.split(";")[0]!;
 await ownerPool.query("UPDATE users SET status='suspended' WHERE id=$1",[owner]);
 await ownerPool.query("UPDATE users SET status='active' WHERE id=$1",[owner]);
 assert.equal((await req("me","GET",undefined,{Cookie:ownPair})).status,401);
 const st=await req("login","POST",login(staffEmail));assert.equal(st.status,200);assert.equal((await json(st)).data.user.role,"center_staff");
 const stPair=st.headers.get("Set-Cookie")!.split(";")[0]!;
 await ownerPool.query("UPDATE center_staff_credentials SET enabled=false WHERE user_id=$1",[staff]);
 assert.equal((await req("me","GET",undefined,{Cookie:stPair})).status,401);
 if(machine)Object.defineProperty(subtle,"deriveBits",{configurable:true,value:originalDerive});
 console.log("PASS Center Pages gateway → private Worker → real PostgreSQL ("+migrations+", "+(machine?"generated machine credential":"PBKDF2")+"): marker/readiness, admin/owner/staff, excluded/buyer/seller denials, exact host+origin+method/body, cookie-only response, TOTP replay race, session logout/revocation, runtime no self-grant.");
}finally{if(runtimePool)await runtimePool.end();await ownerPool.end();}
