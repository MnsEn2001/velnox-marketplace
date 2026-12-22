import { expect,test } from "bun:test";
import { app } from "../src/app.js";
import { createAuthMiddleware, requireRole } from "../src/middleware/auth.js";
import { Hono } from "hono";
import { errorHandler } from "../src/middleware/error.js";
import { IdentityService } from "../src/modules/identity/identity-service.js";
import { InMemoryIdentityRepository } from "../src/modules/identity/identity-repository.js";
import { hashPassword } from "../src/core/security/password.js";
import { signJwt,verifyJwt } from "../src/core/security/jwt.js";
import type { Bindings,Variables } from "../src/types.js";

const fixtureSecret="test-only-"+crypto.randomUUID();
const candidate={ENVIRONMENT:"production",JWT_SECRET:fixtureSecret,DATABASE_URL:"postgres://unused.invalid/db",AUTH_PASSWORD_ENABLED:"1"};
const origin="https://velshop.pages.dev";
const req=(path:string,method="GET",data?:unknown,from=origin)=>new Request("https://api.example"+path,{method,headers:{Origin:from,"Content-Type":"application/json"},...(data===undefined?{}:{body:JSON.stringify(data)})});

test("unconfigured deployments cannot use fallback secret or mock identity",async()=>{
 const user={email:"buyer@example.invalid",name:"Buyer",password:"SecurePassword123!"};
 expect((await app.request(req("/api/auth/register","POST",user),{},{})).status).toBe(503);
 expect((await app.request(req("/api/auth/login","POST",user),{},candidate)).status).toBe(503);
 expect((await app.request(req("/api/auth/email/start","POST",{email:user.email}),{},candidate)).status).toBe(503);
 expect((await app.request(req("/api/auth/email/complete","POST",{token:"a".repeat(64),name:user.name,password:user.password}),{},candidate)).status).toBe(503);
 expect((await app.request(req("/api/auth/login","POST",{email:user.email,password:"x".repeat(20000)}),{},candidate)).status).toBe(413);

 expect((await app.request(req("/api/auth/login","POST",user,"https://unrelated.pages.dev"),{},candidate)).status).toBe(403);
 expect((await app.request(req("/api/auth/google","POST",{idToken:"forged"}),{},candidate)).status).toBe(503);
 expect((await app.request(req("/api/auth/google/callback"),{},candidate)).status).toBe(503);
 expect((await app.request(req("/api/admin/products"),{},candidate)).status).toBe(503);
 expect((await app.request(req("/api/realtime/publish","POST",{}),{},candidate)).status).toBe(503);
});

test("signup cannot grant seller or staff role, OAuth email is not account ownership, refresh is single-use",async()=>{
 const repo=new InMemoryIdentityRepository(),svc=new IdentityService(repo,fixtureSecret,true);
 await expect(svc.register({email:"new@example.invalid",name:"Buyer",password:"SecurePassword123!",role:"seller"})).rejects.toMatchObject({status:503});
 const p="SecurePassword123!";
 await repo.createUser({email:"new@example.invalid",name:"Buyer",password_hash:await hashPassword(p),role:"customer",email_verified_at:new Date()});
 const session=await svc.login({email:"new@example.invalid",password:p});
 expect(session.user.role).toBe("customer");
 await expect(svc.loginWithOAuth("google","new_id",session.user.email)).rejects.toMatchObject({status:409});
 const original=await verifyJwt(session.tokens.accessToken,fixtureSecret);
 expect(await repo.findActiveSession(String(original.sid),original.sub)).not.toBeNull();
 const results=await Promise.allSettled([svc.refresh(session.tokens.refreshToken!),svc.refresh(session.tokens.refreshToken!)]);
 expect(results.filter(x=>x.status==="fulfilled")).toHaveLength(1);
 expect(await repo.findActiveSession(String(original.sid),original.sub)).toBeNull();
 const current=results.find(x=>x.status==="fulfilled")!;
 if(current.status==="fulfilled"){
  const token=await verifyJwt(current.value.accessToken,fixtureSecret);
  await svc.logout(undefined,token.sub,String(token.sid));
  expect(await repo.findActiveSession(String(token.sid),token.sub)).toBeNull();
 }
});

test("candidate middleware checks active sessions and current role, blocks staff pending MFA",async()=>{
 const repo=new InMemoryIdentityRepository(),s=new IdentityService(repo,fixtureSecret,true);
 const authApp=new Hono<{Bindings:Bindings;Variables:Variables}>();
 authApp.onError(errorHandler);
 const auth=createAuthMiddleware((_,sid,uid)=>repo.findActiveSession(sid,uid));
 authApp.get("/me",auth,c=>c.json({role:c.get("user").role}));
 authApp.get("/seller",auth,requireRole("seller"),c=>c.json({ok:true}));
 await repo.createUser({email:"check@example.invalid",name:"Check",role:"customer",password_hash:await hashPassword("SecurePassword123!"),email_verified_at:new Date()});
 const session=await s.login({email:"check@example.invalid",password:"SecurePassword123!"});
 const get=(path:string,token:string)=>authApp.request("https://api.example"+path,{headers:{Authorization:"Bearer "+token}},candidate);
 expect((await get("/me",session.tokens.accessToken)).status).toBe(200);
 expect((await get("/seller",session.tokens.accessToken)).status).toBe(403);
 const payload=await verifyJwt(session.tokens.accessToken,fixtureSecret);
 const forged=await signJwt({...payload,role:"seller"},fixtureSecret);
 expect((await get("/seller",forged)).status).toBe(401);
 const staff=await repo.createUser({email:"staff@example.invalid",name:"Staff",role:"center_admin",email_verified_at:new Date()});
 const rt=await repo.createRefreshToken({user_id:staff.id,token_hash:"fixture-staff",expires_at:new Date(Date.now()+60000)});
 const staffToken=await signJwt({sub:staff.id,role:staff.role,email:staff.email,type:"access",sid:rt.id,iss:"velnox-api",aud:"velnox-marketplace"},fixtureSecret);
 expect((await get("/me",staffToken)).status).toBe(403);
 await repo.revokeRefreshTokenById(String(payload.sid),payload.sub);
 expect((await get("/me",session.tokens.accessToken)).status).toBe(401);
});

test("QA no-OTP accounts never qualify for production or for another role",async()=>{
 const email="qa@example.invalid",password="SecurePassword123!";
 const repo=new InMemoryIdentityRepository();
 const hash=await hashPassword(password);
 await repo.createUser({email,name:"QA",password_hash:hash,role:"customer"});
 await repo.createUser({email:"other@example.invalid",name:"Other",password_hash:hash,role:"customer",email_verified_at:new Date()});
 const qa=new IdentityService(repo,fixtureSecret,true,email);
 expect((await qa.login({email,password})).user.role).toBe("customer");
 await expect(new IdentityService(repo,fixtureSecret,true).login({email,password})).rejects.toMatchObject({status:401});
 await expect(qa.login({email:"other@example.invalid",password})).rejects.toMatchObject({status:401});
 const other=new InMemoryIdentityRepository();
 await other.createUser({email,name:"Staff",password_hash:hash,role:"center_admin"});
 await expect(new IdentityService(other,fixtureSecret,true,email).login({email,password})).rejects.toMatchObject({status:401});
});
