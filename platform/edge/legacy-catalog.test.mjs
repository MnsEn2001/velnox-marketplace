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

test("public shop detail: published products only, scoped shop id, safe fields",async()=>{
 const sid="de000000-0000-4000-8000-000000000300";
 const row={id:"p",title:"test",shop_id:sid,seller_id:"seller",store_name:"Shop",shop_slug:"shop",price_satang:12900,stock:35,
 original_price:null,created_at:"2026-01-01",updated_at:"2026-01-01",review_count:0,product_count:1,secret:"private"};
 const {publicShop}=await import("./legacy-catalog.mjs");
 const h=makeLegacy(async(_dsn,kind,p)=>{assert.equal(kind,"shop-detail");assert.equal(p.id,sid);return publicShop([row])});
 const path="/api/shops/"+sid;
 assert(matchLegacy(path));assert(!matchLegacy("/api/shops/not-an-id"));assert(!matchLegacy(path+"/orders"));
 const response=await call(h,req(path));assert.equal(response.status,200);
 const {data}=await response.json();assert.equal(data.shop.id,sid);assert.equal(data.shop.productCount,1);
 assert.equal(data.shop.orderCount,null);assert.equal(data.shop.rating,null);assert.equal(data.products[0].price,129);
 assert.equal(data.products[0].inventory.available,35);assert.equal(data.products[0].shopId,sid);
 assert(!("secret" in data.products[0]));assert(!("secret" in data.shop));
 assert.equal((await call(h,req(path,"GET",{Origin:"https://example.invalid"}))).status,403);
 assert.equal((await call(h,req(path,"POST"))).status,405);
 assert.equal((await call(makeLegacy(async()=>publicShop([])),req(path))).status,404);
 assert.throws(()=>publicShop([row,{...row,shop_id:"different-shop"}]));
});

test("published media IDs are mapped only when explicitly enabled and never expose a raw key",()=>{
 const id="abcdefab-cdef-abcd-efab-cdefabcdefab",second="abcdefab-cdef-abcd-efab-cdefabcdefac";
 const row={id:"product",title:"Published",price_satang:10000,stock:3,original_price:null,created_at:"2026-01-01",updated_at:"2026-01-01",review_count:0,image_media_ids:[id,second]};
 assert.deepEqual(product(row).images,[]);
 const p=product(row,undefined,true);
 assert.equal(p.primaryImage.url,"https://velshop.pages.dev/api/product-media/"+id);
 assert.equal(p.primaryImage.storageKey,null);assert.equal(p.images[1].isPrimary,false);assert.equal(p.images[1].sortOrder,1);
 assert.deepEqual(product({...row,image_media_ids:[id,"https://other.example/private"]},undefined,true).images,[]);
 assert.deepEqual(product({...row,image_media_ids:[id,id]},undefined,true).images,[]);
});


test("unverified legacy counts and ratings never become public review evidence",async()=>{
 const row={id:"product",title:"Published",price_satang:12345,stock:3,original_price:null,
  created_at:"2026-01-01",updated_at:"2026-01-01",rating:5,review_count:99999};
 const p=product(row);
 assert.equal(p.rating,null);
 assert.equal(p.reviewCount,null);
 assert.equal(p.reviewsAvailable,false);
 let reads=0;
 const h=makeLegacy(async(_dsn,kind,query)=>{
  reads++;assert.equal(kind,"list");assert.equal(query.sort,"newest");
  assert.equal(query.requestedSort,"popular");
  return {items:[p],total:1,sortApplied:query.sort,requestedSort:query.requestedSort,reviewsAvailable:false};
 });
 const result=await call(h,req("/api/products/catalog?sortBy=popular"));
 assert.equal(result.status,200);
 assert.equal((await result.json()).data.sortApplied,"newest");
 assert.equal((await call(h,req("/api/products/catalog?minRating=4"))).status,422);
 assert.equal((await call(h,req("/api/products/catalog?q=a&q=b"))).status,400);
 assert.equal(reads,1);
 assert.equal(parseLegacy(new URLSearchParams("sortBy=rating")).sort,"newest");
 assert.equal(parseLegacy(new URLSearchParams("sortBy=price_asc")).sort,"price_asc");
});
