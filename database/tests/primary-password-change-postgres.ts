import assert from "node:assert/strict";
import {readdirSync,readFileSync} from "node:fs";
import {createRequire} from "node:module";
import {randomBytes} from "node:crypto";
import {Hono} from "hono";
import {createProvisionalAuthRoutes} from "../../workers/api/src/routes/provisional-auth.ts";
import {provisionalAuthGateway} from "../../packages/shared/cloudflare/provisional-auth-gateway.mjs";
import {PrimaryMarketplaceAccounts} from "../../workers/api/src/modules/identity/primary-marketplace-accounts.ts";
import {provisionalPasswordHasher,provisionalKdfReadiness} from "../../workers/api/src/modules/identity/provisional-password-kdf.ts";
import {hashToken} from "../../workers/api/src/core/security/password.ts";
import type {Bindings} from "../../workers/api/src/types.ts";
import type {IDatabaseClient} from "../../workers/api/src/core/database/db-client.ts";
assert.equal(process.env.VELNOX_PROVISIONAL_DISPOSABLE,"1");
const port=Number(process.env.VELNOX_PROVISIONAL_PORT);assert(Number.isInteger(port)&&port>1024&&port<65536);
const {Pool}=createRequire(import.meta.url)(process.env.VELNOX_PROVISIONAL_PG_MODULE!);
const config={host:"127.0.0.1",port,database:"postgres",ssl:false};
const owner=new Pool({...config,user:"velnox_qa"});
let runtime:any;
const lineage=process.env.MIGRATION_DIR??"database/clean-migrations";assert(["database/clean-migrations","workers/api/migrations"].includes(lineage));
try{
 for(const f of readdirSync(lineage).filter(x=>x.endsWith(".sql")).sort())await owner.query(readFileSync(lineage+"/"+f,"utf8"));
 await owner.query(`CREATE ROLE velnox_password_fixture LOGIN NOINHERIT;
 GRANT USAGE ON SCHEMA velnox_marketplace_auth,velnox_provisional_kdf TO velnox_password_fixture;
 GRANT SELECT,INSERT,UPDATE ON public.auth_rate_windows TO velnox_password_fixture;
 GRANT EXECUTE ON FUNCTION velnox_provisional_kdf.bcrypt12(text,text),velnox_marketplace_auth.register_buyer(text,text,text),
 velnox_marketplace_auth.password_lookup(text),velnox_marketplace_auth.issue_session(uuid,text,text,text),
 velnox_marketplace_auth.principal(text,text),velnox_marketplace_auth.revoke_session(text,text),
 velnox_marketplace_auth.enroll_shop(text,text),velnox_marketplace_auth.my_shop(text,text),
 velnox_marketplace_auth.test_payment_balance(text,text),velnox_marketplace_auth.change_password(text,text,uuid,text,text),velnox_marketplace_auth.manage_sessions(text,text,uuid,text,text)
 TO velnox_password_fixture`);
 runtime=new Pool({...config,user:"velnox_password_fixture"});
 const db:IDatabaseClient={async query<T>(sql:string,params?:unknown[]){const r=await runtime.query(sql,params);return{rows:r.rows as T[],rowCount:r.rowCount??0};},async transaction(){throw Error("Unexpected multi-statement transaction");}};
 const env={ENVIRONMENT:"test",AUTH_PROVISIONAL_SIGNUP_ENABLED:"1",AUTH_PRIMARY_MARKETPLACE_ENABLED:"1",AUTH_PROVISIONAL_DATABASE_URL:"fixture",AUTH_RATE_LIMIT_KEY:"fixture-rate-key-distinct-at-least-32-characters",TURNSTILE_SECRET_KEY:"fixture-not-live-turnstile-key",AUTH_PROVISIONAL_KDF_MODE:"pgcrypto-bcrypt12",AUTH_PROVISIONAL_PASSWORD_PEPPER:"a".repeat(64)} as Bindings;
 const app=new Hono();app.route("/api/provisional-auth",createProvisionalAuthRoutes({db:()=>db,verify:async()=>true}));
 const service=new PrimaryMarketplaceAccounts(db,provisionalPasswordHasher(env,db),provisionalKdfReadiness(env).dummy);
 const origin="https://velshop.pages.dev",old="FixtureOld123",next="FixtureNew456";
 const call=(surface:"auth"|"mobile-auth",operation:string,body?:unknown,headers:Record<string,string>={})=>provisionalAuthGateway({request:new Request(origin+"/api/"+surface+"/provisional/"+operation,{
 method:["status","me","session-summary"].includes(operation)?"GET":"POST",headers:{"CF-Connecting-IP":"192.0.2.51",...(surface==="auth"?{Origin:origin}:{}),...(body?{"Content-Type":"application/json"}:{}),...headers},
 ...(body===undefined?{}:{body:JSON.stringify(body)})}),env:{VELNOX_API:{fetch:(r:Request)=>app.fetch(r,env)}}});
 const json=async(r:Response)=>await r.json() as any;
 assert.equal((await json(await call("auth","status"))).data.passwordChange,true);
 assert.equal((await json(await call("auth","status"))).data.sessionManagement,true);
 const make=async(email:string)=>{
  await service.register({email,name:"Local fixture",password:old});
  const web=(await service.login("web",email,old))!,mob=(await service.login("mobile",email,old))!;
  const a=(await service.account("web",web))!;assert(a);
  await service.enroll(web,"Local fixture shop");const seller=(await service.login("seller-web",email,old))!;
  return {email,web,mob,seller,id:a.accountId};
 };
 const a=await make("password-fixture@store.velnox.live"),b=await make("other-password-fixture@store.velnox.live");
 const webH={Cookie:"velnox_provisional="+a.web,"X-Velnox-Password-Owner":a.id},mobileH={Authorization:"Bearer "+a.mob,"X-Velnox-Password-Owner":a.id};
 const body={currentPassword:old,newPassword:next};
 assert.equal((await call("auth","change-password",body)).status,401);
 assert.equal((await call("auth","change-password",body,{...webH,Origin:"https://velseller.pages.dev"})).status,403);
 assert.equal((await call("auth","change-password",body,{...webH,"X-Velnox-Password-Owner":b.id})).status,403);
 assert.equal((await call("mobile-auth","change-password",body,{...mobileH,Cookie:"unused"})).status,403);
 assert.equal((await call("auth","change-password",{...body,newPassword:"short"},webH)).status,400);
 assert.equal((await call("auth","change-password",{...body,currentPassword:"Incorrect123"},webH)).status,400);
 assert(await service.account("web",a.web));assert(await service.account("mobile",a.mob));assert(await service.account("seller-web",a.seller));
 // Race a valid old-hash session issue against the authenticated password change.
 const previousHash=(await owner.query("SELECT password_hash FROM velnox_marketplace_auth.credentials WHERE user_id=$1",[a.id])).rows[0].password_hash;
 const extra=randomBytes(32).toString("hex");
 const [issue,changed]=await Promise.all([runtime.query("SELECT velnox_marketplace_auth.issue_session($1,$2,$3,'mobile') issued",[a.id,previousHash,await hashToken(extra)]),call("auth","change-password",body,webH)]);
 assert([true,false].includes(issue.rows[0].issued));assert.equal(changed.status,200);
 assert.deepEqual((await json(changed)).data,{owner:a.id,changed:true,reauthenticate:true});
 assert.match(changed.headers.get("Set-Cookie")??"",/^velnox_provisional=; Path=\/api\/auth\/provisional; HttpOnly; Secure; SameSite=Strict; Max-Age=0$/);
 for(const [surface,token] of [["web",a.web],["mobile",a.mob],["seller-web",a.seller],["mobile",extra]] as const)assert.equal(await service.account(surface,token),null);
 assert.equal((await runtime.query("SELECT velnox_marketplace_auth.issue_session($1,$2,$3,'web') issued",[a.id,previousHash,await hashToken(randomBytes(32).toString("hex"))])).rows[0].issued,false);
 assert.equal(await service.login("web",a.email,old),null);assert(await service.login("web",a.email,next));assert(await service.login("seller-web",a.email,next));assert(await service.login("mobile",a.email,next));
 assert.equal((await call("auth","change-password",body,webH)).status,401);assert(await service.account("web",b.web));
 // Native bearer change has no cookie and revokes web and seller sessions too.
 const bChanged=await call("mobile-auth","change-password",body,{Authorization:"Bearer "+b.mob,"X-Velnox-Password-Owner":b.id});
 assert.equal(bChanged.status,200);assert.equal(bChanged.headers.get("Set-Cookie"),null);assert.equal(await service.account("web",b.web),null);assert.equal(await service.account("seller-web",b.seller),null);
 assert(await service.login("mobile",b.email,next));
 const c=await make("limit-password-fixture@store.velnox.live"),cH={Authorization:"Bearer "+c.mob,"X-Velnox-Password-Owner":c.id};
 for(let i=0;i<8;i++)assert.equal((await call("mobile-auth","change-password",{...body,currentPassword:"Wrong123"},cH)).status,400);
 assert.equal((await call("mobile-auth","change-password",body,cH)).status,429);assert(await service.account("mobile",c.mob));
 const d=await make("sessions-fixture@store.velnox.live"),e=await make("other-sessions-fixture@store.velnox.live");
 const dH={Cookie:"velnox_provisional="+d.web,"X-Velnox-Session-Owner":d.id};
 const dMobile={Authorization:"Bearer "+d.mob,"X-Velnox-Session-Owner":d.id};
 assert.equal((await call("auth","session-summary")).status,401);
 assert.equal((await call("auth","session-summary",undefined,{...dH,"X-Velnox-Session-Owner":e.id})).status,403);
 assert.equal((await call("auth","session-summary",undefined,{...dH,Origin:"https://velseller.pages.dev"})).status,403);
 const summary=(await json(await call("auth","session-summary",undefined,dH))).data;
 assert.deepEqual(Object.keys(summary).sort(),["owner","currentSurface","currentExpiresAt","webCount","mobileCount","sellerCount","otherCount"].sort());
 assert.equal(summary.owner,d.id);assert.equal(summary.currentSurface,"web");assert.equal(summary.webCount,1);assert.equal(summary.mobileCount,1);assert.equal(summary.sellerCount,1);assert.equal(summary.otherCount,2);
 const mSummary=(await json(await call("mobile-auth","session-summary",undefined,dMobile))).data;
 assert.equal(mSummary.currentSurface,"mobile");assert.equal(mSummary.otherCount,2);
 assert.equal((await call("auth","revoke-other-sessions",{currentPassword:"Wrong123"},dH)).status,400);
 assert(await service.account("mobile",d.mob));assert(await service.account("seller-web",d.seller));
 assert.equal((await call("auth","revoke-other-sessions",{currentPassword:old},{...dH,"X-Velnox-Session-Owner":e.id})).status,403);
 const revoked=await call("auth","revoke-other-sessions",{currentPassword:old},dH);assert.equal(revoked.status,200);
 const result=(await json(revoked)).data;assert.equal(result.revokedCount,2);assert.equal(result.otherCount,0);
 assert(await service.account("web",d.web));assert.equal(await service.account("mobile",d.mob),null);assert.equal(await service.account("seller-web",d.seller),null);
 assert(await service.account("web",e.web));assert(await service.account("mobile",e.mob));assert(await service.account("seller-web",e.seller));
 const repeated=(await json(await call("auth","revoke-other-sessions",{currentPassword:old},dH))).data;assert.equal(repeated.revokedCount,0);
 assert.equal((await call("auth","session-summary",undefined,{...dH,Cookie:"velnox_provisional="+d.mob})).status,401);
 assert.equal((await call("mobile-auth","revoke-other-sessions",{currentPassword:old},{Authorization:"Bearer "+c.mob,"X-Velnox-Session-Owner":c.id})).status,429);
 assert(await service.account("web",c.web));assert(await service.account("seller-web",c.seller));assert(await service.account("mobile",c.mob));
 console.log("PASS session summary and current-password revoke other sessions only: exact owner, no fake devices, cross-surface and other account intact");
 await assert.rejects(runtime.query("SELECT * FROM velnox_marketplace_auth.credentials"),/permission denied/);
 await assert.rejects(runtime.query("SELECT * FROM velnox_marketplace_auth.sessions"),/permission denied/);
 console.log("PASS primary password change: actual bcrypt12, route gateway rate limit, owner fence, simultaneous issuance, atomic all-surface revocation and new login ("+lineage+")");
}finally{if(runtime)await runtime.end();await owner.end();}
