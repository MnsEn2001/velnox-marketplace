import assert from "node:assert/strict";
import {readdirSync,readFileSync} from "node:fs";
import {createRequire} from "node:module";
import {createHash} from "node:crypto";
import {createPrimaryProductMediaRoutes,type ProductMediaBucket} from "../src/routes/primary-product-media";
import type {IDatabaseClient} from "../src/core/database/db-client";
import type {Bindings} from "../src/types";
assert.equal(process.env.VELNOX_QA_DISPOSABLE_CLUSTER,"1");
const port=Number(process.env.VELNOX_QA_LOCAL_PG_PORT);assert(port>1024&&port<65536);
const {Pool}=createRequire(import.meta.url)(process.env.VELNOX_QA_PG_MODULE!);
const config={host:"127.0.0.1",port,database:"postgres",ssl:false};
const owner=new Pool({...config,user:"velnox_qa"});
const roleSeller="velnox_primary_seller_media_runtime",rolePublic="velnox_primary_public_media_reader";
const sellerDb=new Pool({...config,user:roleSeller}),publicDb=new Pool({...config,user:rolePublic});
function db(pool:any):IDatabaseClient{return {async query<T>(sql:string,args:unknown[]=[]){const r=await pool.query(sql,args);return {rows:r.rows as T[],rowCount:r.rowCount??0};},async transaction(){throw Error("Unexpected transaction");}};}
const q=async(sql:string,args:unknown[]=[])=> (await owner.query(sql,args)).rows[0]?.value;
const payload=async(r:Response)=>await r.json() as {data:{items:Array<{id:string;isPrimary:boolean;contentType:string;sizeBytes:number}>}};
const hash="$velnox-bcrypt12-hmac-v1$$2a$12$"+"a".repeat(53);
const digest=(token:string)=>createHash("sha256").update(token).digest("hex");
const png=Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aS7sAAAAASUVORK5CYII=","base64"));
const bucket=new Map<string,ArrayBuffer>(),calls={puts:0,gets:0};let rejectPut=false;
const storage:ProductMediaBucket={
 async put(key,data,opts){calls.puts++;assert.equal(opts.httpMetadata.cacheControl,"private, no-store");assert.equal(opts.onlyIf.etagDoesNotMatch,"*");assert(!bucket.has(key));if(rejectPut)throw Error("Fixture storage unavailable");bucket.set(key,data.slice(0));return {};},
 async get(key){calls.gets++;const data=bucket.get(key);return data?{body:new Response(data).body!,size:data.byteLength}:null;}
};
try{
 const lineage=process.env.MIGRATION_DIR??"database/clean-migrations";
 assert(["database/clean-migrations","workers/api/migrations"].includes(lineage));
 for(const f of readdirSync(lineage).filter(x=>x.endsWith(".sql")).sort())await owner.query(readFileSync(lineage+"/"+f,"utf8"));
 await owner.query(`CREATE ROLE ${roleSeller} LOGIN NOINHERIT; CREATE ROLE ${rolePublic} LOGIN NOINHERIT;
 GRANT USAGE ON SCHEMA velnox_marketplace_auth TO ${roleSeller};
 GRANT EXECUTE ON FUNCTION velnox_marketplace_auth.seller_product_media_owned_list(text,uuid,uuid),velnox_marketplace_auth.seller_product_media_owned_reserve(text,uuid,uuid,uuid,text,integer),velnox_marketplace_auth.seller_product_media_owned_finish(text,uuid,uuid,uuid,boolean),velnox_marketplace_auth.seller_product_media_owned_read(text,uuid,uuid,uuid),velnox_marketplace_auth.seller_product_media_owned_remove(text,uuid,uuid,uuid),velnox_marketplace_auth.seller_product_media_owned_primary(text,uuid,uuid,uuid) TO ${roleSeller};
 GRANT EXECUTE ON FUNCTION public.primary_product_media_read(uuid) TO ${rolePublic};`);
 async function fixture(raw:string,n:string){
  const d=digest(raw),id=await q("SELECT velnox_marketplace_auth.register_buyer($1,'Fixture seller',$2) value",["media"+n+"@fixture-domain.org",hash]);
  assert(await q("SELECT velnox_marketplace_auth.issue_session($1,$2,$3,'web') value",[id,hash,d]));
  await q("SELECT velnox_marketplace_auth.enroll_shop($1,'Fixture shop') value",[d]);
  const shop=await q("SELECT sh.id value FROM shops sh JOIN sellers s ON s.id=sh.seller_id WHERE s.user_id=$1",[id]);
  await owner.query("UPDATE shops SET status='active' WHERE id=$1",[shop]);
  await owner.query("UPDATE sellers SET verification_status='verified' WHERE user_id=$1",[id]);
  await owner.query("DELETE FROM velnox_marketplace_auth.sessions WHERE token_hash=$1",[d]);
  assert(await q("SELECT velnox_marketplace_auth.issue_session($1,$2,$3,'seller-web') value",[id,hash,d]));
  const category=await q("INSERT INTO categories(name,slug,level,is_active) VALUES('Fixture','fixture-media-'||$1,1,true) RETURNING id value",[n]);
  const product=(await q("SELECT velnox_marketplace_auth.seller_product_draft($1,$2,$3,'Fixture Product','fixture',10000,null,5) value",[d,shop,category])).id;
  return {id,shop,product,raw};
 }
 const a=await fixture("a".repeat(64),"a"),b=await fixture("b".repeat(64),"b");
 const alternateShop=await q("INSERT INTO shops(seller_id,name,slug,status) SELECT seller_id,'Second shop','fixture-media-second-shop','active' FROM shops WHERE id=$1 RETURNING id value",[a.shop]);
 const env={ENVIRONMENT:"test",AUTH_PRIMARY_MARKETPLACE_ENABLED:"1",AUTH_PROVISIONAL_SELLER_WEB:"1",PRIMARY_SELLER_PRODUCTS_ENABLED:"1",PRIMARY_PRODUCT_MEDIA_ENABLED:"1",PRIMARY_PUBLIC_PRODUCT_MEDIA_ENABLED:"1",PRIMARY_SELLER_MEDIA_DATABASE_URL:"fixture-seller-media",PRIMARY_PUBLIC_MEDIA_DATABASE_URL:"fixture-public-media"} as unknown as Bindings;
 const app=createPrimaryProductMediaRoutes({database:(_,seller)=>db(seller?sellerDb:publicDb),bucket:()=>storage});
 const seller=(path:string,method="GET",raw=a.raw,body?:Uint8Array,override:Partial<Bindings>={},expectedShop=a.shop)=>app.request("https://velnox-identity.internal/seller/"+path,{method,headers:{"X-Velnox-Primary-Product-Media-Gateway":"1",Origin:"https://velseller.pages.dev","X-Velnox-Media-Shop":expectedShop,Cookie:"velnox_provisional_seller="+raw,...(body?{"Content-Type":"image/png"}:{})},...(body?{body:body as BodyInit}:{})},{...env,...override});
 const publicRead=(id:string,override:Partial<Bindings>={})=>app.request("https://velnox-identity.internal/public/"+id,{headers:{"X-Velnox-Primary-Product-Media-Gateway":"1"}},{...env,...override});
 assert.equal((await seller(a.product,"GET",a.raw,undefined,{PRIMARY_PRODUCT_MEDIA_ENABLED:"0"})).status,503);
 assert.equal((await seller(a.product,"POST",b.raw,png)).status,404);assert.equal(calls.puts,0);
 // Fail closed when a runtime role accidentally receives extra privileges.
 await owner.query("GRANT EXECUTE ON FUNCTION public.primary_product_media_read(uuid) TO "+roleSeller);
 assert.equal((await seller(a.product)).status,503);
 await owner.query("REVOKE EXECUTE ON FUNCTION public.primary_product_media_read(uuid) FROM "+roleSeller);
 await owner.query("CREATE ROLE image_scope_fixture NOLOGIN; GRANT image_scope_fixture TO "+roleSeller);
 assert.equal((await seller(a.product)).status,503);
 await owner.query("REVOKE image_scope_fixture FROM "+roleSeller);
 await owner.query("GRANT CREATE ON SCHEMA public TO "+rolePublic);
 assert.equal((await publicRead(a.product)).status,503);
 await owner.query("REVOKE CREATE ON SCHEMA public FROM "+rolePublic);
 await owner.query("ALTER ROLE "+roleSeller+" INHERIT");
 assert.equal((await seller(a.product)).status,503);
 await owner.query("ALTER ROLE "+roleSeller+" NOINHERIT");
 assert.equal(calls.puts,0);assert.equal(calls.gets,0);
 assert.equal((await seller(a.product,"POST",a.raw,png,{},b.shop)).status,404);assert.equal(calls.puts,0);
 assert.equal((await seller(a.product,"GET",a.raw,undefined,{},b.shop)).status,404);assert.equal(calls.gets,0);
 assert.equal((await seller(a.product,"POST",a.raw,png,{},alternateShop)).status,404);assert.equal(calls.puts,0);
 const invalid=png.slice();invalid[16]=0x7f;
 assert.equal((await seller(a.product,"POST",a.raw,invalid)).status,400);assert.equal(calls.puts,0);
 const first=await seller(a.product,"POST",a.raw,png);assert.equal(first.status,201,await first.clone().text());
 const one=(await payload(first)).data.items[0];assert.equal(one.isPrimary,true);assert(!("key" in one));assert.equal(calls.puts,1);
 assert.equal((await seller(a.product+"/"+one.id,"GET",b.raw)).status,404);assert.equal(calls.gets,0);
 assert.equal((await publicRead(one.id)).status,404);assert.equal(calls.gets,0);
 assert.equal((await seller(a.product+"/"+one.id,"GET",a.raw,undefined,{},alternateShop)).status,404);assert.equal(calls.gets,0);
 assert.equal((await seller(a.product+"/"+one.id,"DELETE",a.raw,undefined,{},alternateShop)).status,404);
 const img=await seller(a.product+"/"+one.id);assert.equal(img.status,200);assert.equal(img.headers.get("Content-Type"),"image/png");assert.deepEqual(new Uint8Array(await img.arrayBuffer()),png);
 const second=await seller(a.product,"POST",a.raw,png);assert.equal(second.status,201);const two=(await payload(second)).data.items.find((x:any)=>x.id!==one.id);assert(two);
 const primary=await seller(a.product+"/"+two.id+"/primary","POST");assert.equal(primary.status,200);assert.equal((await payload(primary)).data.items[0].id,two.id);
 const removed=await seller(a.product+"/"+two.id,"DELETE");assert.equal(removed.status,200);assert.equal((await payload(removed)).data.items[0].id,one.id);assert.equal(bucket.size,2);
 rejectPut=true;assert.equal((await seller(a.product,"POST",a.raw,png)).status,503);rejectPut=false;
 assert.equal((await payload(await seller(a.product))).data.items.length,1);
 assert.equal(await q("SELECT count(*)::int value FROM owned_private_media WHERE owner_id=$1 AND state='failed'",[a.id]),1);
 await owner.query("UPDATE products SET status='published' WHERE id=$1",[a.product]);
 const pub=await publicRead(one.id);assert.equal(pub.status,200,await pub.clone().text());assert.deepEqual(new Uint8Array(await pub.arrayBuffer()),png);
 assert.equal(pub.headers.get("Cache-Control"),"private, no-store");
 assert.equal((await publicRead(one.id,{PRIMARY_PUBLIC_PRODUCT_MEDIA_ENABLED:"0"})).status,503);
 assert.equal((await publicRead(two.id)).status,404);
 assert.equal((await seller(a.product,"POST",a.raw,png)).status,409);
 await owner.query("UPDATE products SET status='delisted' WHERE id=$1",[a.product]);assert.equal((await publicRead(one.id)).status,404);
 await assert.rejects(sellerDb.query("SELECT * FROM public.owned_private_media"),{code:"42501"});
 await assert.rejects(publicDb.query("SELECT * FROM public.owned_private_media"),{code:"42501"});
 console.log("PASS "+lineage+": actual Worker Hono image route, strict scoped DB, fixture private R2, bytes, owner denial, draft/public gates, detach/primary, failed put and revocation");
}finally{await Promise.all([owner.end(),sellerDb.end(),publicDb.end()]);}
