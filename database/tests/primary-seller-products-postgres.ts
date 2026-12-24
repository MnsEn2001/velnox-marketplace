import assert from "node:assert/strict";
import {readdirSync,readFileSync} from "node:fs";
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
let profileClient:any;
try{
 const lineage=process.env.MIGRATION_DIR??"database/clean-migrations";
 assert(["database/clean-migrations","workers/api/migrations"].includes(lineage));
 for(const sql of readdirSync(lineage).filter(f=>f.endsWith(".sql")).sort())await pgClient.query(readFileSync(lineage+"/"+sql,"utf8"));
 await pgClient.query("CREATE ROLE velnox_profile_fixture LOGIN NOINHERIT; GRANT USAGE ON SCHEMA velnox_marketplace_auth TO velnox_profile_fixture; GRANT EXECUTE ON FUNCTION velnox_marketplace_auth.seller_shop_profile_owned(text,uuid,text,text,text,text) TO velnox_profile_fixture");
 profileClient=new pg.Pool({host:"127.0.0.1",port,user:"velnox_profile_fixture",database:"postgres",ssl:false});
 const db:IDatabaseClient={async query<T>(sql:string,params?:unknown[]){
  const r=await (sql.includes("seller_shop_profile_owned")?profileClient:pgClient).query(sql,params);return {rows:r.rows as T[],rowCount:r.rowCount??0};
 },async transaction(){throw new Error("Expected database RPC only");}};
 const api=new Hono();api.route("/api/primary-seller",createPrimarySellerProductRoutes({database:()=>db}));
 const environment={AUTH_PRIMARY_MARKETPLACE_ENABLED:"1",AUTH_PROVISIONAL_SELLER_WEB:"1",
  PRIMARY_SELLER_PRODUCTS_ENABLED:"0",AUTH_PROVISIONAL_DATABASE_URL:"injected-loopback"};
 const gatewayEnv={VELNOX_API:{fetch:(request:Request)=>api.fetch(request,environment)}};
 const origin="https://velseller.pages.dev";
 const shopsByToken=new Map<string,string>();
 const call=(path:string,token?:string,method="GET",body?:unknown,base=origin,surface="velnox_provisional_seller",expectedShop:string|null=token?shopsByToken.get(token)??null:null)=>
  provisionalSellerGateway({request:new Request(base+"/api/auth/provisional-seller/"+path,{method,headers:{Origin:base,
   ...(token?{Cookie:surface+"="+token}:{}),...(expectedShop?{"X-Velnox-Seller-Product-Shop":expectedShop}:{}),...(body===undefined?{}:{"Content-Type":"application/json"})},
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
  for(const token of [seller,web,mobile])shopsByToken.set(token,shop.id);
  return {user,shop:shop.id,seller,web,mobile};
 }
 const a=await seller("one@example.invalid"),b=await seller("two@example.invalid");
 assert.equal((await call("categories",a.seller)).status,503);
 environment.PRIMARY_SELLER_PRODUCTS_ENABLED="1";
 assert.equal((await call("products")).status,401);
 assert.equal((await call("products",a.seller,"GET",undefined,"https://velshop.pages.dev")).status,404);
 assert.equal((await call("products",a.web)).status,401);
 assert.equal((await call("products",a.mobile)).status,401);
 assert.equal((await call("products",a.seller,"GET",undefined,origin,"velnox_provisional_seller",null)).status,400);
 assert.equal((await call("products",b.seller,"GET",undefined,origin,"velnox_provisional_seller",a.shop)).status,404);
 assert.equal((await call("categories",b.seller,"GET",undefined,origin,"velnox_provisional_seller",a.shop)).status,404);
 const c=await seller("profile-fixture@store.velnox.live"),d=await seller("other-profile-fixture@store.velnox.live");
 const profilePath="shops/"+c.shop+"/profile";
 assert.equal((await call(profilePath)).status,401);
 assert.equal((await call(profilePath,c.web)).status,401);
 assert.equal((await call(profilePath,d.seller,"GET",undefined,origin,"velnox_provisional_seller",c.shop)).status,404);
 assert.equal((await call(profilePath,c.seller,"GET",undefined,"https://velshop.pages.dev")).status,404);
 const detailR=await call(profilePath,c.seller);assert.equal(detailR.status,200);
 const initialProfile=(await detailR.json()).data;assert.equal(initialProfile.id,c.shop);assert.equal(initialProfile.name,"Primary Shop");
 assert.equal(initialProfile.verificationStatus,"unverified");assert.match(initialProfile.revision,/^[a-f0-9]{64}$/);
 assert.deepEqual(Object.keys(initialProfile).sort(),["id","name","description","slug","status","verificationStatus","revision"].sort());
 const shopEdit={revision:initialProfile.revision,name:"ร้านค้าจริง",description:"คำอธิบายของร้าน"};
 assert.equal((await call(profilePath,d.seller,"PATCH",shopEdit,origin,"velnox_provisional_seller",c.shop)).status,404);
 assert.equal((await call(profilePath,c.seller,"PATCH",{...shopEdit,status:"suspended"})).status,400);
 assert.equal((await call(profilePath,c.seller,"PATCH",{...shopEdit,description:"x".repeat(4001)})).status,400);
 const saveProfile=await call(profilePath,c.seller,"PATCH",shopEdit);assert.equal(saveProfile.status,200);
 const savedProfile=(await saveProfile.json()).data;
 assert.equal(savedProfile.name,shopEdit.name);assert.equal(savedProfile.description,shopEdit.description);assert.equal(savedProfile.slug,initialProfile.slug);assert.equal(savedProfile.status,"active");assert.equal(savedProfile.verificationStatus,"unverified");
 assert.notEqual(savedProfile.revision,initialProfile.revision);
 assert.equal((await call(profilePath,c.seller,"PATCH",shopEdit)).status,409);
 const concurrent=await Promise.all([call(profilePath,c.seller,"PATCH",{...shopEdit,revision:savedProfile.revision,name:"ร้าน A"}),call(profilePath,c.seller,"PATCH",{...shopEdit,revision:savedProfile.revision,name:"ร้าน B"})]);assert.deepEqual(concurrent.map(r=>r.status).sort(),[200,409]);
 const cSecond=(await pgClient.query("INSERT INTO public.shops(seller_id,name,slug,status) SELECT seller_id,'Other profile shop','profile-fixture-second-shop','active' FROM public.shops WHERE id=$1 RETURNING id",[c.shop])).rows[0].id;
 assert.equal((await call("shops/"+cSecond+"/profile",c.seller,"GET",undefined,origin,"velnox_provisional_seller",cSecond)).status,404);
 const stored=(await pgClient.query("SELECT slug,status,logo_url,cover_url FROM public.shops WHERE id=$1",[c.shop])).rows[0];assert.deepEqual(stored,{slug:initialProfile.slug,status:"active",logo_url:null,cover_url:null});
 await assert.rejects(profileClient.query("SELECT * FROM public.shops"),/permission denied/);
 await assert.rejects(profileClient.query("SELECT * FROM velnox_marketplace_auth.sessions"),/permission denied/);
 await pgClient.query("SELECT velnox_marketplace_auth.revoke_session($1,'seller-web')",[await hashToken(c.seller)]);
 assert.equal((await call(profilePath,c.seller)).status,401);
 console.log("PASS scoped primary shop profile read/edit, stale revision, wrong current shop, revoked session, no raw table access");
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
 const secondShop=(await pgClient.query("INSERT INTO public.shops(seller_id,name,slug,status) SELECT seller_id,'Second fixture shop','second-seller-products-fixture','active' FROM public.shops WHERE id=$1 RETURNING id",[a.shop])).rows[0].id;
 const altCreate=await call(draft(secondShop),a.seller,"POST",payload,origin,"velnox_provisional_seller",secondShop);
 assert.equal(altCreate.status,201);const alt=(await altCreate.json()).data;
 const aList=(await (await call("products",a.seller)).json()).data;
 assert.deepEqual(aList.map((p:any)=>p.id),[id]);
 const secondList=(await (await call("products",a.seller,"GET",undefined,origin,"velnox_provisional_seller",secondShop)).json()).data;
 assert.deepEqual(secondList.map((p:any)=>p.id),[alt.id]);
 assert.match(alt.revision,/^[a-f0-9]{64}$/);
 const details={revision:alt.revision,categoryId:categories[0].id,name:"Updated fixture draft",description:"Updated",priceBaht:180,originalPriceBaht:200};
 const editPath="products/"+alt.id+"/details";
 assert.equal((await call(editPath,a.seller,"PATCH",details)).status,404);
 assert.equal((await call(editPath,b.seller,"PATCH",details,origin,"velnox_provisional_seller",secondShop)).status,404);
 assert.equal((await call(editPath,a.seller,"PATCH",{...details,priceBaht:180.25},origin,"velnox_provisional_seller",secondShop)).status,400);
 const edited=await call(editPath,a.seller,"PATCH",details,origin,"velnox_provisional_seller",secondShop);
 assert.equal(edited.status,200);
 const metadata=(await edited.json()).data;
 assert.equal(metadata.name,details.name);assert.equal(metadata.price,180);assert.equal(metadata.originalPrice,200);assert.equal(metadata.inventory.quantity,10);assert.notEqual(metadata.revision,alt.revision);
 assert.equal((await call(editPath,a.seller,"PATCH",details,origin,"velnox_provisional_seller",secondShop)).status,409);
 const both=await Promise.all([call(editPath,a.seller,"PATCH",{...details,revision:metadata.revision,name:"Race one"},origin,"velnox_provisional_seller",secondShop),
 call(editPath,a.seller,"PATCH",{...details,revision:metadata.revision,name:"Race two"},origin,"velnox_provisional_seller",secondShop)]);
 assert.deepEqual(both.map(r=>r.status).sort(),[200,409]);
 const latest=(await both.find(r=>r.status===200)!.json()).data;
 await pgClient.query("INSERT INTO public.product_variants(product_id,name,price,stock) VALUES($1,'fixture variant',18000,1)",[alt.id]);
 assert.equal((await call(editPath,a.seller,"PATCH",{...details,revision:latest.revision},origin,"velnox_provisional_seller",secondShop)).status,409);

 // Batch variant management: exact shop, explicit revision, no implicit deletion, aggregate stock/base price.
 const vProd=(await (await call(draft(secondShop),a.seller,"POST",payload,origin,"velnox_provisional_seller",secondShop)).json()).data;
 const vPath="products/"+vProd.id+"/variants";
 const vRows=[{id:null,name:"Black / M",sku:"BK-M",priceBaht:155,stock:3},{id:null,name:"White / L",sku:"WH-L",priceBaht:199,stock:7}];
 const vBody={revision:vProd.revision,variants:vRows};
 const variantCall=(body:any,who=a.seller,shop=secondShop)=>call(vPath,who,"PATCH",body,origin,"velnox_provisional_seller",shop);
 assert.equal((await variantCall(vBody,a.seller,a.shop)).status,404);
 assert.equal((await variantCall(vBody,b.seller,secondShop)).status,404);
 assert.equal((await variantCall({...vBody,variants:[vRows[0],{...vRows[1],name:"black / m"}]})).status,400);
 assert.equal((await variantCall({...vBody,variants:[{...vRows[0],priceBaht:159.25}]})).status,400);
 const vAdded=await variantCall(vBody);assert.equal(vAdded.status,200);
 const vData=(await vAdded.json()).data;
 assert.equal(vData.price,155);assert.equal(vData.originalPrice,null);assert.equal(vData.inventory.quantity,10);assert.equal(vData.variants.length,2);
 assert.equal((await variantCall(vBody)).status,409);
 const savedRows=vData.variants.map((x:any)=>({id:x.id,name:x.name,sku:x.sku,priceBaht:x.price,stock:x.stock}));
 assert.equal((await variantCall({revision:vData.revision,variants:savedRows.slice(0,1)})).status,409);
 const first={...savedRows[0],stock:9,priceBaht:167},second={...savedRows[1],stock:2};
 const changed=await variantCall({revision:vData.revision,variants:[first,second]});assert.equal(changed.status,200);
 const updatedVariantProduct=(await changed.json()).data;
 assert.equal(updatedVariantProduct.inventory.quantity,11);assert.equal(updatedVariantProduct.price,Math.min(first.priceBaht,second.priceBaht));assert.notEqual(updatedVariantProduct.revision,vData.revision);
 await pgClient.query("UPDATE public.products SET reserved_quantity=1 WHERE id=$1",[vProd.id]);
 assert.equal((await variantCall({revision:updatedVariantProduct.revision,variants:[first,second]})).status,409);
 await pgClient.query("UPDATE public.products SET reserved_quantity=0 WHERE id=$1",[vProd.id]);
 // Common review flow keeps its publish gate. Product status alone cannot be changed through variants.
 const vr=await call("products/"+vProd.id+"/submit-review",a.seller,"POST",undefined,origin,"velnox_provisional_seller",secondShop);
 assert.equal(vr.status,200);
 assert.equal((await variantCall({revision:(await vr.json()).data.revision,variants:[first,second]})).status,409);
 // Public view never exposes draft/pending variants, and deducts an active reservation when published.
 assert.equal((await pgClient.query("SELECT count(*)::int n FROM public.velnox_original_storefront_variants WHERE product_id=$1::text",[vProd.id])).rows[0].n,0);
 await pgClient.query("BEGIN");
 try{
  await pgClient.query("UPDATE public.sellers SET verification_status='verified' WHERE user_id=$1",[a.user]);
  await pgClient.query("UPDATE public.products SET status='published',reserved_quantity=1 WHERE id=$1",[vProd.id]);
  await pgClient.query("INSERT INTO public.inventory_reservations(product_id,variant_id,quantity,expires_at) VALUES($1,$2,1,now()+interval '10 minutes')",[vProd.id,first.id]);
  const visible=(await pgClient.query("SELECT stock FROM public.velnox_original_storefront_variants WHERE id=$1::text",[first.id])).rows[0];
  assert.equal(visible.stock,first.stock-1);
 }finally{await pgClient.query("ROLLBACK");}

 assert.equal((await call("products/"+id+"/stock",a.seller,"PATCH",{totalQuantity:5},origin,"velnox_provisional_seller",secondShop)).status,404);
 assert.equal((await call("products/"+id+"/submit-review",a.seller,"POST",undefined,origin,"velnox_provisional_seller",secondShop)).status,404);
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
 assert.equal((await call("products/"+id+"/details",a.seller,"PATCH",{...details,revision:item.revision})).status,409);
 assert.equal((await call("products/"+id+"/stock",a.seller,"PATCH",{totalQuantity:15})).status,409);
 assert.equal((await pgClient.query("SELECT price,status FROM public.products WHERE id=$1",[id])).rows[0].price,"17900");
 assert.equal((await pgClient.query("SELECT count(*)::int count FROM public.products WHERE status='published'")).rows[0].count,0);
 await pgClient.query("CREATE ROLE primary_seller_api");
 await pgClient.query("GRANT USAGE ON SCHEMA velnox_marketplace_auth TO primary_seller_api");
 await pgClient.query("GRANT EXECUTE ON FUNCTION velnox_marketplace_auth.seller_products_owned(text,uuid) TO primary_seller_api");
 await pgClient.query("SET ROLE primary_seller_api");
 try{
  assert.equal((await call("products",a.seller)).status,200);
  await assert.rejects(pgClient.query("UPDATE public.products SET status='published' WHERE id=$1",[id]),{code:"42501"});
 }finally{await pgClient.query("RESET ROLE");}
 await pgClient.query("SELECT velnox_marketplace_auth.revoke_session($1,'seller-web')",[await hashToken(a.seller)]);
 assert.equal((await call("products",a.seller)).status,401);
 console.log("PASS "+lineage+": VelSeller Pages -> Hono -> disposable PostgreSQL: primary draft, owner boundaries, reserved and variant stock protection, review only, EXECUTE-only access and revocation");
}finally{if(profileClient)await profileClient.end();await pgClient.end();}
