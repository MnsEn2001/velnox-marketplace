import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {randomBytes} from "node:crypto";
import {createRequire} from "node:module";
import {Hono} from "hono";
import {provisionalSellerGateway} from "../../packages/shared/cloudflare/provisional-seller-gateway.mjs";
import {createPrimarySellerProductRoutes} from "../../workers/api/src/routes/primary-seller-products.ts";
import {hashToken} from "../../workers/api/src/core/security/password.ts";
import type {IDatabaseClient} from "../../workers/api/src/core/database/db-client.ts";
const require=createRequire(import.meta.url);
assert.equal(process.env.VELNOX_PROVISIONAL_DISPOSABLE,"1");
const port=Number(process.env.VELNOX_PROVISIONAL_PORT);
assert(Number.isSafeInteger(port)&&port>1024&&port<65536);
const pg=require(process.env.VELNOX_PROVISIONAL_PG_MODULE||"pg");
const pgClient=new pg.Client({host:"127.0.0.1",port,user:"velnox_qa",database:"postgres",ssl:false});
await pgClient.connect();
try{
 for(const sql of ["0001_identity.sql","0002_marketplace_core.sql","0010_identity_verification_limits.sql",
 "0013_center_product_moderation.sql","0024_provisional_buyer_accounts.sql","0033_primary_marketplace_accounts.sql","0038_primary_seller_products.sql"])
  await pgClient.query(readFileSync("database/clean-migrations/"+sql,"utf8"));
 const db:IDatabaseClient={async query<T>(sql:string,params?:unknown[]){
  const r=await pgClient.query(sql,params);return {rows:r.rows as T[],rowCount:r.rowCount??0};
 },async transaction(){throw new Error("Expected database RPC only");}};
 const api=new Hono();api.route("/api/primary-seller",createPrimarySellerProductRoutes({database:()=>db}));
 const environment={AUTH_PRIMARY_MARKETPLACE_ENABLED:"1",AUTH_PROVISIONAL_SELLER_WEB:"1",
  PRIMARY_SELLER_PRODUCTS_ENABLED:"0",AUTH_PROVISIONAL_DATABASE_URL:"injected-loopback"};
 const gatewayEnv={VELNOX_API:{fetch:(request:Request)=>api.fetch(request,environment)}};
 const origin="https://velseller.pages.dev";
 const call=(path:string,token?:string,method="GET",body?:unknown,base=origin,surface="velnox_provisional_seller")=>
  provisionalSellerGateway({request:new Request(base+"/api/auth/provisional-seller/"+path,{method,headers:{Origin:base,
   ...(token?{Cookie:surface+"="+token}:{}),...(body===undefined?{}:{"Content-Type":"application/json"})},
   body:body===undefined?undefined:JSON.stringify(body)}),env:gatewayEnv});
 async function seller(email:string){
  const passwordHash="$velnox-bcrypt12-hmac-v1$$2a$12$"+".".repeat(53);
  const user=(await pgClient.query("SELECT velnox_marketplace_auth.register_buyer($1,'Seller owner',$2) user_id",[email,passwordHash])).rows[0].user_id;
  const web=randomBytes(32).toString("hex"),seller=randomBytes(32).toString("hex"),mobile=randomBytes(32).toString("hex");
  const issue=async(token:string,surface:string)=> (await pgClient.query("SELECT velnox_marketplace_auth.issue_session($1,$2,$3,$4) ok",
    [user,passwordHash,await hashToken(token),surface])).rows[0].ok;
  assert(await issue(web,"web"));
  const shop=(await pgClient.query("SELECT velnox_marketplace_auth.enroll_shop($1,$2) shop",[await hashToken(web),"Primary Shop"])).rows[0].shop;
  assert.equal(shop.verificationStatus,"unverified");
  assert(await issue(seller,"seller-web"));assert(await issue(mobile,"mobile"));
  return {user,shop:shop.id,seller,web,mobile};
 }
 const a=await seller("one@example.invalid"),b=await seller("two@example.invalid");
 assert.equal((await call("categories",a.seller)).status,503);
 environment.PRIMARY_SELLER_PRODUCTS_ENABLED="1";
 assert.equal((await call("products")).status,401);
 assert.equal((await call("products",a.seller,"GET",undefined,"https://velshop.pages.dev")).status,404);
 assert.equal((await call("products",a.web)).status,401);
 assert.equal((await call("products",a.mobile)).status,401);
 const categories=(await (await call("categories",a.seller)).json()).data;
 assert(Array.isArray(categories)&&categories.length>0);
 const draft=(shop:string)=>"shops/"+shop+"/drafts";
 const payload={name:"แก้ว Velnox",description:"สินค้าในร้านจริง",categoryId:categories[0].id,priceBaht:179,totalQuantity:10};
 assert.equal((await call(draft(b.shop),a.seller,"POST",payload)).status,404);
 assert.equal((await call(draft(a.shop),a.seller,"POST",{...payload,status:"published"})).status,400);
 assert.equal((await call(draft(a.shop),a.seller,"POST",{...payload,priceBaht:179.05})).status,400);
 const created=await call(draft(a.shop),a.seller,"POST",payload);
 assert.equal(created.status,201);
 const item=(await created.json()).data,id=item.id;
 assert.equal(item.status,"draft");assert.equal(item.price,179);assert.equal(item.inventory.quantity,10);
 assert.equal((await (await call("products",b.seller)).json()).data.length,0);
 assert.equal((await call("products/"+id+"/stock",b.seller,"PATCH",{totalQuantity:15})).status,404);
 assert.equal((await call("products/"+id+"/stock",a.seller,"PATCH",{totalQuantity:15})).status,200);
 await pgClient.query("UPDATE public.products SET reserved_quantity=2 WHERE id=$1",[id]);
 assert.equal((await call("products/"+id+"/stock",a.seller,"PATCH",{totalQuantity:1})).status,409);
 await pgClient.query("UPDATE public.products SET reserved_quantity=0 WHERE id=$1",[id]);
 await pgClient.query("INSERT INTO public.product_variants(product_id,name,price,stock) VALUES($1,'example',17900,1)",[id]);
 assert.equal((await call("products/"+id+"/stock",a.seller,"PATCH",{totalQuantity:12})).status,409);
 const submit="products/"+id+"/submit-review";
 assert.equal((await call(submit,b.seller,"POST")).status,404);
 assert.equal((await call(submit,a.seller,"POST",{status:"published"})).status,400);
 const queued=await call(submit,a.seller,"POST");
 assert.equal(queued.status,200);assert.equal((await queued.json()).data.status,"pending_review");
 assert.equal((await call(submit,a.seller,"POST")).status,409);
 assert.equal((await call("products/"+id+"/stock",a.seller,"PATCH",{totalQuantity:15})).status,409);
 assert.equal((await pgClient.query("SELECT price,status FROM public.products WHERE id=$1",[id])).rows[0].price,"17900");
 assert.equal((await pgClient.query("SELECT count(*)::int count FROM public.products WHERE status='published'")).rows[0].count,0);
 await pgClient.query("CREATE ROLE primary_seller_api");
 await pgClient.query("GRANT USAGE ON SCHEMA velnox_marketplace_auth TO primary_seller_api");
 await pgClient.query("GRANT EXECUTE ON FUNCTION velnox_marketplace_auth.seller_products(text) TO primary_seller_api");
 await pgClient.query("SET ROLE primary_seller_api");
 try{
  assert.equal((await call("products",a.seller)).status,200);
  await assert.rejects(pgClient.query("UPDATE public.products SET status='published' WHERE id=$1",[id]),{code:"42501"});
 }finally{await pgClient.query("RESET ROLE");}
 await pgClient.query("SELECT velnox_marketplace_auth.revoke_session($1,'seller-web')",[await hashToken(a.seller)]);
 assert.equal((await call("products",a.seller)).status,401);
 console.log("PASS VelSeller Pages -> Hono -> disposable PostgreSQL: primary draft, owner boundaries, reserved and variant stock protection, review only, EXECUTE-only access and revocation");
}finally{await pgClient.end();}
