import test from "node:test";
import assert from "node:assert/strict";
import {makeLegacy,matchLegacy,parseLegacy,product,tree} from "./legacy-catalog.mjs";
const origin="https://velshop.pages.dev",base="https://worker.test";
const req=(path,method="GET",headers={Origin:origin})=>new Request(base+path,{method,headers});
const env={CATALOG_DB:{connectionString:"fixture"}};
const call=(handler,r,e=env)=>handler(r,e,new URL(r.url));
test("legacy contract, read-only credentialed CORS isolated to shop",async()=>{
 const h=makeLegacy(async(dsn,kind,p)=>{assert.equal(dsn,"fixture");assert.equal(kind,"list");assert.equal(p.min,9900);return {items:[],total:0}});
 const r=await call(h,req("/api/products/catalog?minPrice=99"));
 assert.equal(r.status,200);assert.equal(r.headers.get("Access-Control-Allow-Credentials"),"true");
 assert.deepEqual(await r.json(),{success:true,data:{items:[],total:0}});
 assert.equal((await call(h,req("/api/products/catalog","GET",{Origin:"https://not-owned.pages.dev"}))).status,403);
 assert.equal((await call(h,req("/api/products/catalog","POST"))).status,405);
 assert.equal((await call(h,req("/api/products/catalog?limit=1000"))).status,400);
 assert.equal((await call(h,req("/api/products/catalog"),{})).status,503);
 assert(!matchLegacy("/api/auth/login"));assert(!matchLegacy("/api/seller/products"));assert(!matchLegacy("/api/admin/products"));
});
test("exact price and stock mapped from public data, no private fields",()=>{
 const item=product({id:"p",title:"test",price_satang:"12345",stock:7,original_price:null,created_at:"2026-01-01",updated_at:"2026-01-01",review_count:0,secret:"private"});
 assert.equal(item.price,123.45);assert.equal(item.inventory.available,7);assert.equal(item.rating,null);assert(!("secret" in item));
 assert.throws(()=>parseLegacy(new URLSearchParams("sortBy=invalid")));
 assert.deepEqual(tree([{slug:"root",name:"Root",parent_slug:null,level:1,product_count:0},{slug:"child",name:"Child",parent_slug:"root",level:2,product_count:1}])[0].children.map(x=>x.slug),["child"]);
});
