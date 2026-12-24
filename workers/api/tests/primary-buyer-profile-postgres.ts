import assert from "node:assert/strict";
import {readdirSync,readFileSync} from "node:fs";
import {createRequire} from "node:module";
import {Hono} from "hono";
import type {Bindings,Variables} from "../src/types.js";
import type {IDatabaseClient} from "../src/core/database/db-client.js";
import {hashToken} from "../src/core/security/password.js";
import {createPrimaryBuyerCartAddressRoutes} from "../src/routes/primary-buyer-cart-address.js";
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
 const lineage=process.env.MIGRATION_DIR??"database/clean-migrations";assert(["database/clean-migrations","workers/api/migrations"].includes(lineage));
 for(const file of readdirSync(lineage).filter(f=>f.endsWith(".sql")).sort())
   await owner.query(readFileSync(lineage+"/"+file,"utf8"));
 assert.deepEqual(readFileSync("database/clean-migrations/0037_primary_buyer_profile.sql"),readFileSync("workers/api/migrations/0037_primary_buyer_profile.sql"));
 await owner.query(`CREATE ROLE ${role} LOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB NOINHERIT;
   GRANT USAGE ON SCHEMA velnox_marketplace_auth TO ${role};
   GRANT EXECUTE ON FUNCTION velnox_marketplace_auth.principal(text,text),
    velnox_marketplace_auth.buyer_profile(text,uuid,text),
    velnox_marketplace_auth.buyer_update_profile(text,uuid,text,text,text,boolean),
    velnox_marketplace_auth.buyer_media_reserve(text,uuid,text,uuid,text,text,int),
    velnox_marketplace_auth.buyer_media_finish(text,uuid,text,uuid,boolean),
    velnox_marketplace_auth.buyer_media_read(text,uuid,text,uuid),
    velnox_marketplace_auth.buyer_addresses(text,uuid,text,text),
    velnox_marketplace_auth.buyer_address_create(text,uuid,text,text,jsonb),
    velnox_marketplace_auth.buyer_address_update(text,uuid,text,text,uuid,jsonb),
    velnox_marketplace_auth.buyer_address_delete(text,uuid,text,text,uuid),
    velnox_marketplace_auth.buyer_cart(text,uuid,text,text),
    velnox_marketplace_auth.buyer_cart_add(text,uuid,text,text,uuid,uuid,int),
    velnox_marketplace_auth.buyer_cart_quantity(text,uuid,text,text,uuid,int),
    velnox_marketplace_auth.buyer_cart_remove(text,uuid,text,text,uuid) TO ${role}`);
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
 app.route("/api/primary-buyer",createPrimaryBuyerCartAddressRoutes({database:()=>db}));
 app.route("/api/primary-buyer",createPrimaryBuyerProfileRoutes({db:()=>db,bucket:()=>bucket}));
 const env={AUTH_PRIMARY_MARKETPLACE_ENABLED:"1",PRIMARY_BUYER_PROFILE_ENABLED:"1",PRIMARY_BUYER_CART_ADDRESS_ENABLED:"1",AUTH_PROVISIONAL_DATABASE_URL:"local-only-fixture"} as Bindings;
 const binding={VELNOX_API:{fetch:(req:Request)=>app.fetch(req,env)}};
 const call=(path:string,method="GET",token?:string,body?:BodyInit,contentType?:string,surface="web",source=site,expected:string|null=surface==="web"&&token?(token===b?actors[1]:actors[0]):null)=>{
   const h=new Headers();if(expected!==null)h.set(path.startsWith("cart")||path.startsWith("addresses")?"X-Velnox-Commerce-Owner":"X-Velnox-Profile-Owner",expected);if(contentType)h.set("Content-Type",contentType);
   if(surface==="web"){h.set("Origin",source);if(token)h.set("Cookie","velnox_provisional="+token);}
   else if(token)h.set("Authorization","Bearer "+token);
   return primaryBuyerGateway({request:new Request(site+(surface==="web"?web:mobile)+path,{method,headers:h,body}),env:binding});
 };
 assert.equal((await call("profile")).status,401);
 const addressBody=JSON.stringify({label:"Home",recipientName:"Fixture buyer",phone:"0812345678",line1:"Fixture only",subdistrict:"Fixture",district:"Fixture",province:"Bangkok",postalCode:"10110",country:"TH",latitude:13.75,longitude:100.5,isDefault:true});
 assert.equal((await call("addresses","GET",a,undefined,undefined,"web",site,null)).status,400);
 assert.equal((await call("addresses","GET",b,undefined,undefined,"web",site,actors[0])).status,403);
 assert.equal((await call("addresses/create","POST",b,addressBody,"application/json","web",site,actors[0])).status,403);
 const created=await call("addresses/create","POST",a,addressBody,"application/json");assert.equal(created.status,201,await created.clone().text());
 const item=(await created.json() as any).data;const addressId=item.item?.id??item.id;assert.match(addressId,/^[a-f0-9-]{36}$/);
 const own=await call("addresses","GET",a);assert.equal(own.status,200);assert.equal((await own.json() as any).data.items.length,1);
 const other=await call("addresses","GET",b);assert.equal(other.status,200);assert.equal((await other.json() as any).data.items.length,0);
 assert.equal((await call("addresses/"+addressId,"DELETE",b,undefined,undefined,"web",site,actors[0])).status,403);
 assert.equal((await call("cart","GET",a)).status,200);
 const seller=(await owner.query("SELECT velnox_marketplace_auth.register_buyer($1,'Fixture seller',$2) id",["fixture-seller@example.invalid",password])).rows[0].id;
 const sd=await hashToken("d".repeat(64));
 await owner.query("SELECT velnox_marketplace_auth.issue_session($1,$2,$3,'web')",[seller,password,sd]);
 await owner.query("SELECT velnox_marketplace_auth.enroll_shop($1,'Fixture shop')",[sd]);
 const shop=(await owner.query("SELECT sh.id FROM shops sh JOIN sellers s ON s.id=sh.seller_id WHERE s.user_id=$1",[seller])).rows[0].id;
 await owner.query("UPDATE shops SET status='active' WHERE id=$1",[shop]);
 await owner.query("UPDATE sellers SET verification_status='verified' WHERE user_id=$1",[seller]);
 await owner.query("DELETE FROM velnox_marketplace_auth.sessions WHERE token_hash=$1",[sd]);
 await owner.query("SELECT velnox_marketplace_auth.issue_session($1,$2,$3,'seller-web')",[seller,password,sd]);
 const cat=(await owner.query("INSERT INTO categories(name,slug,level,is_active) VALUES('Fixture','fixture-primary-cart-owner',1,true) RETURNING id")).rows[0].id;
 const product=(await owner.query("SELECT velnox_marketplace_auth.seller_product_draft($1,$2,$3,'Fixture product','fixture',10000,null,5) value",[sd,shop,cat])).rows[0].value.id;
 await owner.query("UPDATE products SET status='published' WHERE id=$1",[product]);
 const cartBody=JSON.stringify({productId:product,quantity:1});
 assert.equal((await call("cart/add","POST",b,cartBody,"application/json","web",site,actors[0])).status,403);
 const added=await call("cart/add","POST",a,cartBody,"application/json");assert.equal(added.status,200,await added.clone().text());
 const line=(await added.json() as any).data.items[0].id;
 assert.equal((await call("cart/item/"+line,"PUT",b,'{"quantity":2}',"application/json","web",site,actors[0])).status,403);
 const changed=await call("cart/item/"+line,"PUT",a,'{"quantity":2}',"application/json");assert.equal(changed.status,200);
 assert.equal((await changed.json() as any).data.items[0].quantity,2);
 assert.equal((await call("cart/item/"+line,"DELETE",b,undefined,undefined,"web",site,actors[0])).status,403);
 assert.equal((await call("cart/item/"+line,"DELETE",a)).status,200);
 const bc=await call("cart","GET",b);assert.equal((await bc.json() as any).data.items.length,0);
 assert.equal((await call("cart","GET",native,undefined,undefined,"mobile",site,actors[1])).status,403);
 assert.equal((await call("cart","GET",native,undefined,undefined,"mobile",site,null)).status,200);
 assert.equal((await call("addresses/"+addressId,"DELETE",a)).status,200);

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
 console.log("PASS "+lineage+": primary Neon schema + scoped marketplace sessions + exact Pages gateway + private R2 fixture avatar/cover, ownership, streaming/limits, and failure retention.");
}finally{await restricted?.end();await owner.end();}
