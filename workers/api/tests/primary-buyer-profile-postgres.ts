import assert from "node:assert/strict";
import {readdirSync,readFileSync} from "node:fs";
import {createRequire} from "node:module";
import {Hono} from "hono";
import type {Bindings,Variables} from "../src/types.js";
import type {IDatabaseClient} from "../src/core/database/db-client.js";
import {hashToken} from "../src/core/security/password.js";
import {createPrimaryBuyerProfileRoutes,type ProfileBucket} from "../src/routes/primary-buyer-profile.js";
import {primaryBuyerGateway} from "../../../packages/shared/cloudflare/primary-buyer-gateway.mjs";

assert.equal(process.env.VELNOX_QA_DISPOSABLE_CLUSTER,"1");
const port=Number(process.env.VELNOX_QA_LOCAL_PG_PORT);
assert(Number.isInteger(port)&&port>1024&&port<65536);
const {Pool}=createRequire(import.meta.url)(process.env.VELNOX_QA_PG_MODULE!);
const sql={host:"127.0.0.1",port,database:"postgres",ssl:false};
const owner=new Pool({...sql,user:"velnox_qa"}),role="primary_profile_runtime";
const png=Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+WfK0AAAAASUVORK5CYII=","base64"));
const site="https://velshop.pages.dev",web="/api/auth/provisional/commerce/",mobile="/api/mobile-auth/provisional/commerce/";
let restricted:any;
try{
 for(const file of readdirSync("database/clean-migrations").filter(f=>f.endsWith(".sql")).sort())
   await owner.query(readFileSync("database/clean-migrations/"+file,"utf8"));
 assert.deepEqual(readFileSync("database/clean-migrations/0037_primary_buyer_profile.sql"),readFileSync("workers/api/migrations/0037_primary_buyer_profile.sql"));
 await owner.query(`CREATE ROLE ${role} LOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB NOINHERIT;
   GRANT USAGE ON SCHEMA velnox_marketplace_auth TO ${role};
   GRANT EXECUTE ON FUNCTION velnox_marketplace_auth.principal(text,text),
    velnox_marketplace_auth.buyer_profile(text,uuid,text),
    velnox_marketplace_auth.buyer_update_profile(text,uuid,text,text,text,boolean),
    velnox_marketplace_auth.buyer_media_reserve(text,uuid,text,uuid,text,text,int),
    velnox_marketplace_auth.buyer_media_finish(text,uuid,text,uuid,boolean),
    velnox_marketplace_auth.buyer_media_read(text,uuid,text,uuid) TO ${role}`);
 const password="$velnox-bcrypt12-hmac-v1$$2a$12$"+"a".repeat(53);
 const [a,b]=["a".repeat(64),"b".repeat(64)],native="c".repeat(64);
 const actors:string[]=[];
 for(const [index,token] of [a,b].entries()){
    const email="fixture-"+index+"@example.invalid";
    const id=(await owner.query("SELECT velnox_marketplace_auth.register_buyer($1,'Buyer No Verification',$2) id",[email,password])).rows[0].id;
    await owner.query("SELECT velnox_marketplace_auth.issue_session($1,$2,$3,'web')",[id,password,await hashToken(token)]);
    actors.push(id);
 }
 await owner.query("SELECT velnox_marketplace_auth.issue_session($1,$2,$3,'mobile')",[actors[0],password,await hashToken(native)]);
 restricted=new Pool({...sql,user:role});
 const db:IDatabaseClient={async query<T>(statement:string,args?:unknown[]){const r=await restricted.query(statement,args);return{rows:r.rows as T[],rowCount:r.rowCount??r.rows.length};},async transaction(){throw Error("RPC only");}};
 const storage=new Map<string,Uint8Array>();let failPut=false,reads=0;
 const bucket:ProfileBucket={async put(k,bytes,opts){
   assert.match(k,/^private\/v1\/[a-f0-9-]{36}\/[a-f0-9-]{36}\.png$/);
   assert.equal(opts.onlyIf.etagDoesNotMatch,"*");assert.equal(opts.httpMetadata.cacheControl,"private, no-store");
   if(failPut)return null;
   assert(!storage.has(k));storage.set(k,new Uint8Array(bytes)); return {};
 },async get(k){reads++;const b=storage.get(k);return b?{body:new Response(b).body!,size:b.length}:null;}};
 const app=new Hono<{Bindings:Bindings;Variables:Variables}>();
 app.route("/api/primary-buyer",createPrimaryBuyerProfileRoutes({db:()=>db,bucket:()=>bucket}));
 const env={AUTH_PRIMARY_MARKETPLACE_ENABLED:"1",PRIMARY_BUYER_PROFILE_ENABLED:"1",AUTH_PROVISIONAL_DATABASE_URL:"local-only-fixture"} as Bindings;
 const binding={VELNOX_API:{fetch:(req:Request)=>app.fetch(req,env)}};
 const call=(path:string,method="GET",token?:string,body?:BodyInit,contentType?:string,surface="web",source=site,expected:string|null=surface==="web"&&token?(token===b?actors[1]:actors[0]):null)=>{
   const h=new Headers();if(expected!==null)h.set("X-Velnox-Profile-Owner",expected);if(contentType)h.set("Content-Type",contentType);
   if(surface==="web"){h.set("Origin",source);if(token)h.set("Cookie","velnox_provisional="+token);}
   else if(token)h.set("Authorization","Bearer "+token);
   return primaryBuyerGateway({request:new Request(site+(surface==="web"?web:mobile)+path,{method,headers:h,body}),env:binding});
 };
 assert.equal((await call("profile")).status,401);
 assert.equal((await call("profile","PUT",a,'{"name":"Malicious"}',"application/json","web","https://bad.invalid")).status,403);
 assert.equal((await call("profile","GET",native)).status,401);
 assert.equal((await call("profile","GET",a,undefined,undefined,"mobile")).status,401);
 assert.equal((await call("profile","GET",a,undefined,undefined,"web",site,null)).status,400);
 assert.equal((await call("profile","GET",b,undefined,undefined,"web",site,actors[0])).status,403);
 assert.equal((await call("profile","PUT",b,'{"name":"Wrong owner"}',"application/json","web",site,actors[0])).status,403);
 assert.equal((await call("upload/avatar","POST",b,png,"image/png","web",site,actors[0])).status,403);
 assert.equal(storage.size,0);
 assert.equal((await owner.query("SELECT name FROM public.users WHERE id=$1",[actors[1]])).rows[0].name,"Buyer No Verification");
 assert.equal((await call("profile","GET",native,undefined,undefined,"mobile",site,actors[1])).status,403);
 assert.equal((await call("profile","PUT",a,'{"role":"admin"}',"application/json")).status,400);
 const updated=await call("profile","PUT",a,'{"name":"Thai Buyer","phone":"0812345678"}',"application/json");
 assert.equal(updated.status,200,await updated.clone().text());
 assert.equal((await updated.json() as any).data.emailVerified,false);
 assert.equal((await owner.query("SELECT name FROM public.users WHERE id=$1",[actors[0]])).rows[0].name,"Thai Buyer");
 assert.equal((await call("upload/avatar","POST",a,png,"image/svg+xml")).status,400);
 assert.equal((await call("upload/avatar","POST",a,new Uint8Array([1,2]),"image/png")).status,400);
 assert.equal((await call("upload/avatar","POST",a,new Uint8Array(5242881),"image/png")).status,413);
 assert.equal((await call("upload/avatar","POST",a,png,"image/png")).status,201);
 const bMedia=await call("upload/cover","POST",native,png,"image/png","mobile",site,actors[0]); assert.equal(bMedia.status,201,await bMedia.clone().text());
 const result=(await bMedia.json() as any).data;
 assert.match(result.coverUrl,/^\/api\/mobile-auth\/provisional\/commerce\/media\//);
 assert.match(result.avatarUrl,/^\/api\/mobile-auth\/provisional\/commerce\/media\//);
 const media=result.coverUrl.slice(mobile.length);
 assert.equal((await call(media,"GET",b,undefined,undefined,"web",site,null)).status,404);assert.equal(reads,0);
 const bytes=await call(media,"GET",native,undefined,undefined,"mobile");assert.equal(bytes.status,200);
 assert.equal(bytes.headers.get("Cache-Control"),"private, no-store");
 assert.deepEqual(new Uint8Array(await bytes.arrayBuffer()),png);
 failPut=true;assert.equal((await call("upload/cover","POST",a,png,"image/png")).status,503);
 assert.equal((await owner.query("SELECT count(*)::int AS n FROM owned_private_media WHERE owner_id=$1 AND state='ready'",[actors[0]])).rows[0].n,2);
 await assert.rejects(restricted.query("SELECT * FROM public.owned_private_media"),{code:"42501"});
 await assert.rejects(restricted.query("UPDATE public.users SET role='owner'"),{code:"42501"});
 await owner.query("SELECT velnox_marketplace_auth.revoke_session($1,'web')",[await hashToken(a)]);
 assert.equal((await call(media,"GET",a)).status,401);
 console.log("PASS primary Neon schema + scoped marketplace sessions + exact Pages gateway + private R2 fixture avatar/cover, ownership, streaming/limits, and failure retention.");
}finally{await restricted?.end();await owner.end();}
