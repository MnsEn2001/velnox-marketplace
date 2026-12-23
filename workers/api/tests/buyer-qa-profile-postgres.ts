import assert from "node:assert/strict";
import {readdirSync,readFileSync} from "node:fs";
import {createRequire} from "node:module";
import {Hono} from "hono";
import type {Bindings,Variables} from "../src/types.js";
import {createBuyerQaProfileRoutes,type ProfileBucket} from "../src/routes/buyer-qa-profile.js";
import {createAuthMiddleware} from "../src/middleware/auth.js";
import {SqlIdentityRepository} from "../src/modules/identity/identity-repository.js";
import {signJwt} from "../src/core/security/jwt.js";
import {errorHandler} from "../src/middleware/error.js";
import type {IDatabaseClient} from "../src/core/database/db-client.js";
import {buyerQaProfileGateway} from "../../../packages/shared/cloudflare/buyer-qa-profile-gateway.mjs";

assert.equal(process.env.VELNOX_QA_DISPOSABLE_CLUSTER,"1");
const port=Number(process.env.VELNOX_QA_LOCAL_PG_PORT);assert(port>1024&&port<65536);
const {Pool}=createRequire(import.meta.url)(process.env.VELNOX_QA_PG_MODULE!);
const owner=new Pool({host:"127.0.0.1",port,user:"velnox_qa",database:"postgres",ssl:false});
const role="buyer_profile_runtime";
const marker="a".repeat(64),secret="local-fixture-signing-key-"+"b".repeat(32);
const origin="https://velshop.pages.dev",root="/api/buyer-qa/";
let pool:any;
const png=Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+WfK0AAAAASUVORK5CYII=","base64"));
try{
 await owner.query("CREATE ROLE "+role+" LOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB NOINHERIT");
 for(const dir of ["database/clean-migrations","workers/api/migrations"]){
   await owner.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
   for(const f of readdirSync(dir).filter(f=>f.endsWith(".sql")).sort())await owner.query(readFileSync(dir+"/"+f,"utf8"));
   await owner.query("CREATE TABLE public.velnox_qa_environment(marker text PRIMARY KEY)");
   await owner.query("INSERT INTO public.velnox_qa_environment VALUES($1)",[marker]);
   await owner.query(readFileSync("database/qa-only/0006_buyer_profile.sql","utf8"));
   await owner.query(`GRANT USAGE ON SCHEMA public TO ${role};
    GRANT SELECT ON public.users,public.refresh_tokens TO ${role};
    GRANT EXECUTE ON FUNCTION public.buyer_qa_profile(text,uuid,uuid,text),public.buyer_qa_update_profile(text,uuid,uuid,text,text,text,boolean),public.buyer_qa_media_reserve(text,uuid,uuid,text,uuid,text,text,int),public.buyer_qa_media_finish(text,uuid,uuid,text,uuid,boolean),public.buyer_qa_media_read(text,uuid,uuid,text,uuid) TO ${role}`);
   const actors:{id:string;sid:string;email:string;cookie:string}[]=[];
   for(const email of ["buyer-a@example.invalid","buyer-b@example.invalid"]){
     const id=crypto.randomUUID(),sid=crypto.randomUUID();
     await owner.query("INSERT INTO users(id,email,name,role,status) VALUES($1,$2,'QA Buyer','customer','active')",[id,email]);
     await owner.query("INSERT INTO refresh_tokens(id,user_id,token_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",[sid,id,crypto.randomUUID().replace(/-/g,"")+"0".repeat(32)]);
     const jwt=await signJwt({sub:id,sid,email,role:"customer",type:"access",iss:"velnox-api",aud:"velnox-marketplace"},secret,900);
     actors.push({id,sid,email,cookie:"velnox_session="+jwt});
   }
   pool=new Pool({host:"127.0.0.1",port,user:role,database:"postgres",ssl:false});
   const db:IDatabaseClient={async query<T>(sql:string,p?:unknown[]){const r=await pool.query(sql,p);return{rows:r.rows as T[],rowCount:r.rowCount??r.rows.length}},async transaction(){throw Error("RPC only")}};
   const storage=new Map<string,Uint8Array>();
   const bucket:ProfileBucket={async put(key,bytes,options){assert.equal(options.onlyIf.etagDoesNotMatch,"*");assert(!storage.has(key));storage.set(key,new Uint8Array(bytes));return {};},async get(key){const b=storage.get(key);return b?{size:b.byteLength,body:new Response(b).body!}:null;}};
   const app=new Hono<{Bindings:Bindings;Variables:Variables}>();
   app.onError(errorHandler);
   app.route("/api/buyer-qa",createBuyerQaProfileRoutes({db:()=>db,bucket:()=>bucket,auth:createAuthMiddleware((e,sid,id)=>new SqlIdentityRepository(db,e.AUTH_QA_EMAIL).findActiveSession(sid,id))}));
   let environment:Bindings={ENVIRONMENT:"qa",AUTH_QA_PROFILE_ENABLED:"1",AUTH_QA_PASSWORD_SIGNUP:"1",AUTH_QA_DB_MARKER:marker,AUTH_QA_EMAIL:actors[0]!.email,AUTH_PASSWORD_ENABLED:"1",JWT_SECRET:secret,DATABASE_URL:"local-only-fixture"};
   const binding={VELNOX_API:{fetch:async(req:Request)=>app.fetch(req,environment)}};
   const request=async(path:string,method="GET",actor?:typeof actors[number],body?:BodyInit,type?:string,requestOrigin=origin)=>{
     const h=new Headers({Origin:requestOrigin});if(actor)h.set("Cookie",actor.cookie);if(type)h.set("Content-Type",type);
     return buyerQaProfileGateway({request:new Request(origin+root+path,{method,headers:h,body}),env:binding});
   };
   const a=actors[0]!,b=actors[1]!;
   assert.equal((await request("profile")).status,401);
   assert.equal((await request("profile","GET",a,undefined,undefined,"https://velseller.pages.dev")).status,403);
   assert.equal((await request("profile","GET",b)).status,401);
   const initial=await (await request("profile","GET",a)).json() as any;assert.equal(initial.data.name,"QA Buyer");assert.equal(initial.data.avatarUrl,null);
   assert.equal((await request("profile","PUT",a,JSON.stringify({role:"owner"}),"application/json")).status,400);
   const update=await request("profile","PUT",a,JSON.stringify({name:"QA Updated",phone:"0812345678"}),"application/json");assert.equal(update.status,200,await update.clone().text());assert.equal((await update.json() as any).data.name,"QA Updated");
   assert.equal((await request("upload/avatar","POST",a,png,"image/svg+xml")).status,415);
   assert.equal((await request("upload/avatar","POST",a,new Uint8Array([1,2,3]),"image/png")).status,400);
   const first=await request("upload/avatar","POST",a,png,"image/png");assert.equal(first.status,201,await first.clone().text());
   const url=(await first.json() as any).data.avatarUrl;assert(/^\/api\/buyer-qa\/media\//.test(url));assert.equal(storage.size,1);
   const media=url.slice(root.length);
   const read=await request(media+"?v=123","GET",a);assert.equal(read.status,200);assert.equal(read.headers.get("Content-Type"),"image/png");assert.deepEqual(new Uint8Array(await read.arrayBuffer()),png);
   assert.equal((await request(media)).status,401);
   environment={...environment,AUTH_QA_EMAIL:b.email};
   assert.equal((await request(media,"GET",b)).status,404);
   environment={...environment,AUTH_QA_EMAIL:a.email};
   const cover=await request("upload/cover","POST",a,png,"image/png");assert.equal(cover.status,201);
   const profile=(await cover.json() as any).data;assert.equal(profile.avatarUrl,url);assert(profile.coverUrl);
   const next=await request("upload/avatar","POST",a,png,"image/png");assert.equal(next.status,201);assert.equal((await request(media,"GET",a)).status,404);
   assert.equal((await owner.query("SELECT count(*)::int n FROM public.owned_private_media WHERE owner_id=$1 AND state='ready'",[a.id])).rows[0].n,3);
   await assert.rejects(pool.query("SELECT * FROM public.owned_private_media"),{code:"42501"});
   await assert.rejects(pool.query("SELECT * FROM public.buyer_qa_profile_media"),{code:"42501"});
   await assert.rejects(pool.query("UPDATE public.users SET role='owner'"),{code:"42501"});
   await owner.query("UPDATE public.refresh_tokens SET revoked=true WHERE id=$1",[a.sid]);
   assert.equal((await request("profile","GET",a)).status,401);
   assert.equal((await request("upload/avatar","POST",a,png,"image/png")).status,401);
   await pool.end();pool=null;
   console.log("PASS "+dir+": real scoped profile RPC, JWT/session, private avatar+cover storage, bytes, cross-owner/guest/expired/invalid denial and no direct grants.");
 }
}finally{if(pool)await pool.end();await owner.end();}
