import assert from "node:assert/strict";
import { readdirSync,readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type {IDatabaseClient} from "../src/core/database/db-client.js";
import {PrivateMediaCandidate,validatePrivateMedia,MAX_IMAGE_BYTES,MAX_VIDEO_BYTES,type MediaActor,type PrivateBucket} from "../src/modules/media/private-media-candidate.js";
assert.equal(process.env.VELNOX_QA_DISPOSABLE_CLUSTER,"1");
const port=Number(process.env.VELNOX_QA_LOCAL_PG_PORT);
assert(Number.isInteger(port)&&port>1024&&port<65536);
const {Pool}=createRequire(import.meta.url)(process.env.VELNOX_QA_PG_MODULE!);
const pool=new Pool({host:"127.0.0.1",port,user:"velnox_qa",database:"postgres",ssl:false});
const adapter=(conn:any):IDatabaseClient=>({
 async query<T>(sql:string,params?:unknown[]){const r=await conn.query(sql,params);return {rows:r.rows as T[],rowCount:r.rowCount??r.rows.length}},
 async transaction<T>(cb:(db:IDatabaseClient)=>Promise<T>){const c=await pool.connect();try{await c.query("BEGIN");const r=await cb(adapter(c));await c.query("COMMIT");return r}catch(e){await c.query("ROLLBACK");throw e}finally{c.release()}}
});
const db=adapter(pool);
const objects=new Map<string,ArrayBuffer>();
let failPut=false, afterPut:(()=>Promise<void>)|null=null;
const bucket:PrivateBucket={
 async put(key,body,options){assert.equal(options.onlyIf.etagDoesNotMatch,"*");assert.equal(options.httpMetadata.cacheControl,"private, no-store");if(failPut)throw Error("fixture put failed");assert(!objects.has(key));objects.set(key,body.slice(0));if(afterPut)await afterPut();return {};},
 async get(key){const b=objects.get(key);return b?{size:b.byteLength,body:new ReadableStream({start(c){c.enqueue(new Uint8Array(b));c.close()}})}:null;},
 async delete(key){objects.delete(key);}
};
const api=new PrivateMediaCandidate(db,bucket);
const makeUser=async(role:"seller"|"customer"):Promise<MediaActor>=>{const id=crypto.randomUUID();await pool.query("INSERT INTO users(id,email,role) VALUES($1,$2,$3)",[id,id+"@example.invalid",role]);return {id,role};};
const makeShop=async(owner:MediaActor,verification="verified")=>{
 const seller=crypto.randomUUID(),shop=crypto.randomUUID(),product=crypto.randomUUID();
 await pool.query("INSERT INTO sellers(id,user_id,business_name,business_type,verification_status) VALUES($1,$2,'QA','individual',$3)",[seller,owner.id,verification]);
 await pool.query("INSERT INTO shops(id,seller_id,name,slug) VALUES($1,$2,'QA',$1::uuid::text)",[shop,seller]);
 await pool.query("INSERT INTO products(id,shop_id,category_id,name,slug,price) VALUES($1,$2,'00000000-0000-0000-0000-000000000001','QA',$1::uuid::text,100)",[product,shop]);return {seller,shop,product};
};
const jpeg=new Uint8Array([255,216,255,224,0,0,255,217]).buffer;
const png=new Uint8Array(45);png.set([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82]);png.set([73,69,78,68],37);
const box=(type:string,data:Uint8Array)=>{const b=new Uint8Array(8+data.length);new DataView(b.buffer).setUint32(0,b.length);b.set(new TextEncoder().encode(type),4);b.set(data,8);return b;};
const concat=(...xs:Uint8Array[])=>{const b=new Uint8Array(xs.reduce((n,x)=>n+x.length,0));let o=0;for(const x of xs){b.set(x,o);o+=x.length;}return b;};
const mp4=(seconds:number)=>{const h=new Uint8Array(20);const v=new DataView(h.buffer);v.setUint32(12,1000);v.setUint32(16,seconds*1000);return concat(box("ftyp",new TextEncoder().encode("isom0000")),box("moov",concat(box("mvhd",h),box("trak",new Uint8Array()))),box("mdat",new Uint8Array([1,2,3]))).buffer as ArrayBuffer;};
try{
 const schema=process.env.VELNOX_MEDIA_SCHEMA_LINEAGE??"database/clean-migrations";
 assert(["database/clean-migrations","workers/api/migrations"].includes(schema));
 for(const m of readdirSync(schema).filter(x=>x.endsWith(".sql")).sort())await pool.query(readFileSync(schema+"/"+m,"utf8"));
 const buyer=await makeUser("customer"),other=await makeUser("customer"),seller=await makeUser("seller"),seller2=await makeUser("seller"),pending=await makeUser("seller");
 const shop=await makeShop(seller),shop2=await makeShop(seller2),shopPending=await makeShop(pending,"pending");
 // Known structural signatures only, not decoder output.
 assert.equal(validatePrivateMedia("avatar","image/jpeg",jpeg).contentType,"image/jpeg");
 assert.equal(validatePrivateMedia("profile_cover","image/png",png.buffer).contentType,"image/png");
 assert.equal(validatePrivateMedia("product_video","video/mp4",mp4(19)).durationSeconds,19);
 assert.throws(()=>validatePrivateMedia("product_video","video/mp4",mp4(61)),{status:400});
 assert.throws(()=>validatePrivateMedia("product_video","video/mp4",jpeg),{status:400});
 assert.throws(()=>validatePrivateMedia("avatar","image/svg+xml",new TextEncoder().encode("<svg/>").buffer as ArrayBuffer),{status:400});
 assert.throws(()=>validatePrivateMedia("avatar","image/png",jpeg),{status:400});
 assert.throws(()=>validatePrivateMedia("avatar","image/jpeg",new ArrayBuffer(MAX_IMAGE_BYTES+1)),{status:413});
 assert.throws(()=>validatePrivateMedia("product_video","video/mp4",new ArrayBuffer(MAX_VIDEO_BYTES+1)),{status:413});
 const up=(actor:MediaActor,purpose:any,targetId:string,contentType="image/jpeg",body:ArrayBuffer=jpeg)=>api.upload(actor,{purpose,targetId,contentType,body});
 const avatar=await up(buyer,"avatar",buyer.id),cover=await up(buyer,"profile_cover",buyer.id,"image/png",png.buffer);
 assert(!("objectKey" in avatar)&&!("publicUrl" in avatar));
 assert.equal((await api.read(buyer,avatar.id)).metadata.contentType,"image/jpeg");
 assert.equal((await api.read(buyer,cover.id)).metadata.purpose,"profile_cover");
 await assert.rejects(api.read(other,avatar.id),{status:404});
 await assert.rejects(up(buyer,"avatar",other.id),{status:404});
 await assert.rejects(up(buyer,"shop_logo",shop.shop),{status:404});
 await assert.rejects(up(seller,"shop_cover",shop2.shop),{status:404});
 await assert.rejects(up(pending,"shop_logo",shopPending.shop),{status:404});
 const logo=await up(seller,"shop_logo",shop.shop),shopCover=await up(seller,"shop_cover",shop.shop);
 const productImage=await up(seller,"product_image",shop.product),video=await up(seller,"product_video",shop.product,"video/mp4",mp4(29));
 assert.equal(video.durationSeconds,29);
 assert.equal((await api.read(seller,logo.id)).metadata.purpose,"shop_logo");
 assert.equal((await api.read(seller,shopCover.id)).metadata.purpose,"shop_cover");
 assert.equal((await api.read(seller,productImage.id)).metadata.purpose,"product_image");
 await assert.rejects(api.read(seller2,video.id),{status:404});
 await assert.rejects(up(seller,"product_image",shop2.product),{status:404});
 await pool.query("UPDATE products SET status='published' WHERE id=$1",[shop.product]);await assert.rejects(api.read(seller,video.id),{status:404});
 failPut=true;await assert.rejects(up(buyer,"avatar",buyer.id),{status:503});failPut=false;
 const before=objects.size;afterPut=async()=>{await pool.query("UPDATE users SET status='suspended' WHERE id=$1",[other.id]);};
 await assert.rejects(up(other,"avatar",other.id),{status:503});afterPut=null;
 assert.equal(objects.size,before);
 assert.equal((await pool.query("SELECT count(*)::int AS n FROM owned_private_media WHERE state='failed'")).rows[0].n,2);
 await assert.rejects(pool.query("UPDATE owned_private_media SET object_key=$1 WHERE id=$2",["private/v1/"+other.id+"/"+avatar.id+".jpg",avatar.id]),{code:"23514"});
 const object=await pool.query("SELECT owner_id,object_key FROM owned_private_media WHERE id=$1",[avatar.id]);
 assert(object.rows[0].object_key.startsWith("private/v1/"+buyer.id+"/"));
 const remaining=23-1; // two ready plus one failed reservation => 22 slots remain of 25.
 const race=await Promise.allSettled(Array.from({length:remaining+1},()=>up(buyer,"avatar",buyer.id)));
 assert.equal(race.filter(x=>x.status==="fulfilled").length,remaining);
 assert.equal(race.filter(x=>x.status==="rejected").length,1);
 console.log("PASS "+schema+" private media: real PostgreSQL schema + ownership, suspended/pending/wrong-role denial, profile/shop/product images, bounded MP4, cross-owner reads, failure compensation, private key/no public URL, concurrent quota.");
}finally{await pool.end();}
