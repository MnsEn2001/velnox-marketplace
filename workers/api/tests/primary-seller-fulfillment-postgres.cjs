const assert=require("node:assert/strict"),{readdirSync,readFileSync}=require("node:fs"),{createHash,randomUUID}=require("node:crypto");
const {Pool}=require(process.env.VELNOX_QA_PG_MODULE);
const {createPrimarySellerFulfillmentRoutes}=require(process.env.VELNOX_QA_FULFILLMENT_BUNDLE);
assert.equal(process.env.VELNOX_QA_DISPOSABLE_CLUSTER,"1");
const opts={host:"127.0.0.1",port:Number(process.env.VELNOX_QA_LOCAL_PG_PORT),database:"postgres"};
const owner=new Pool({...opts,user:"velnox_qa"});let scoped,reader;
const digest=raw=>createHash("sha256").update(raw).digest("hex");
const hash='$velnox-bcrypt12-hmac-v1$$2a$12$'+'a'.repeat(53);
(async()=>{try{
 const dir=process.env.MIGRATION_DIR||"database/clean-migrations";assert(["database/clean-migrations","workers/api/migrations"].includes(dir));
 for(const f of readdirSync(dir).filter(x=>x.endsWith(".sql")).sort())await owner.query(readFileSync(dir+"/"+f,"utf8"));
 await owner.query(`CREATE ROLE velnox_primary_seller_fulfillment_runtime LOGIN NOINHERIT;
 GRANT USAGE ON SCHEMA velnox_marketplace_auth TO velnox_primary_seller_fulfillment_runtime;
 GRANT EXECUTE ON FUNCTION velnox_marketplace_auth.seller_fulfillment_origin(text,uuid),velnox_marketplace_auth.seller_fulfillment_origin_set(text,uuid,text,text,text,text),velnox_marketplace_auth.seller_fulfillment_parcel(text,uuid,uuid),velnox_marketplace_auth.seller_fulfillment_parcel_set(text,uuid,uuid,uuid,int,int,int,int) TO velnox_primary_seller_fulfillment_runtime;`);
 scoped=new Pool({...opts,user:"velnox_primary_seller_fulfillment_runtime"});
 await owner.query("CREATE ROLE velnox_primary_seller_fulfillment_reader LOGIN NOINHERIT; GRANT USAGE ON SCHEMA velnox_marketplace_auth TO velnox_primary_seller_fulfillment_reader; GRANT EXECUTE ON FUNCTION velnox_marketplace_auth.seller_fulfillment_origin(text,uuid),velnox_marketplace_auth.seller_fulfillment_parcel(text,uuid,uuid) TO velnox_primary_seller_fulfillment_reader");
 reader=new Pool({...opts,user:"velnox_primary_seller_fulfillment_reader"});
 const q=async(db,sql,args=[]) => (await db.query(sql,args)).rows[0]?.value;
 const category=await q(owner,"INSERT INTO categories(name,slug,level,is_active) VALUES('Fixture','fulfillment-fixture',1,true) RETURNING id value");
 async function seller(label,web,raw){
  const id=await q(owner,"SELECT velnox_marketplace_auth.register_buyer($1,$2,$3) value",["logistics-"+label+"@velnox-local.example-fixture.net","Seller "+label,hash]);
  assert(await q(owner,"SELECT velnox_marketplace_auth.issue_session($1,$2,$3,'web') value",[id,hash,digest(web)]));
  await q(owner,"SELECT velnox_marketplace_auth.enroll_shop($1,$2) value",[digest(web),"Fixture "+label]);
  const shop=await q(owner,"SELECT sh.id value FROM shops sh JOIN sellers s ON s.id=sh.seller_id WHERE s.user_id=$1",[id]);
  await owner.query("UPDATE sellers SET verification_status='verified' WHERE user_id=$1",[id]);await owner.query("UPDATE shops SET status='active' WHERE id=$1",[shop]);
  assert(await q(owner,"SELECT velnox_marketplace_auth.issue_session($1,$2,$3,'seller-web') value",[id,hash,digest(raw)]));
  const product=await q(owner,"INSERT INTO products(shop_id,category_id,name,slug,price,total_quantity,status) VALUES($1,$2,'Fixture',$3,10000,2,'published') RETURNING id value",[shop,category,randomUUID()]);
  const variant=await q(owner,"INSERT INTO product_variants(product_id,name,sku,price,stock) VALUES($1,'Fixture variant',$2,10000,2) RETURNING id value",[product,randomUUID()]);
  return {id,shop,product,variant,raw,web};
 }
 const a=await seller("a","a".repeat(64),"b".repeat(64)),b=await seller("b","c".repeat(64),"d".repeat(64));
 const db=pool=>({query:async(sql,args=[])=>{const r=await pool.query(sql,args);return {rows:r.rows,rowCount:r.rowCount}},transaction:async()=>{throw Error("unexpected")}});
 const app=createPrimarySellerFulfillmentRoutes({database:e=>db(e.PRIMARY_SELLER_FULFILLMENT_ENABLED==="1"?scoped:reader)}),environment={ENVIRONMENT:"test",AUTH_PRIMARY_MARKETPLACE_ENABLED:"1",PRIMARY_SELLER_FULFILLMENT_ENABLED:"1",PRIMARY_SELLER_FULFILLMENT_DATABASE_URL:"fixture"};
 const root=(await import("../../../functions/api/auth/[[route]].js")).onRequest;
 const service={fetch:async req=>{const u=new URL(req.url);assert.equal(u.origin,"https://velnox-identity.internal");assert(u.pathname.startsWith("/api/primary-seller-fulfillment/"));u.pathname=u.pathname.slice("/api/primary-seller-fulfillment".length);return app.request(new Request(u,req),undefined,environment)}};
 const call=(account,shop,path,body,extra={},override={})=>{
  const method=body===undefined?"GET":"PUT",origin="https://velseller.pages.dev";
  return root({request:new Request(origin+"/api/auth/provisional-seller/fulfillment/shops/"+shop+"/"+path,{method,headers:{Cookie:"velnox_provisional_seller="+account.raw, ...(method==="PUT"?{Origin:origin,"Content-Type":"application/json"}:{}),...extra},...(method==="PUT"?{body:JSON.stringify(body)}:{})}),env:{PRIMARY_SELLER_FULFILLMENT_ENABLED:"1",VELNOX_API:service,...override}});
 };
 const data=async(r,status=200)=>{assert.equal(r.status,status,await r.clone().text());const x=await r.json();return x.data??x.error;};
 const origin={postcode:"10100",province:"กรุงเทพมหานคร",district:"เขตปทุมวัน",subdistrict:"แขวงลุมพินี"},parcel={variantId:null,weightGrams:250,lengthMm:120,widthMm:80,heightMm:40};
 assert.equal((await data(await call(a,a.shop,"origin"))).origin,null);
 const first=await data(await call(a,a.shop,"origin",origin));
 assert.equal(first.origin.postcode,"10100");const repeated=await data(await call(a,a.shop,"origin",origin));assert.equal(repeated.origin.updatedAt,first.origin.updatedAt);
 assert.equal((await data(await call(b,a.shop,"origin"),403)).code,"FORBIDDEN");
 assert.equal((await data(await call(b,a.shop,"origin",origin),403)).code,"FORBIDDEN");
 assert.equal((await data(await call(a,b.shop,"origin",origin),403)).code,"FORBIDDEN");
 assert.equal((await data(await call(a,a.shop,"origin",{...origin,postcode:"00000"}),400)).code,"VALIDATION_ERROR");
 assert.equal((await data(await call(a,a.shop,"origin",{...origin,carrier:"fake"}),400)).code,"VALIDATION_ERROR");
 assert.equal((await data(await call(a,a.shop,"origin",origin,{Origin:"https://other.invalid"}),403)).code,"FORBIDDEN");
 assert.equal((await data(await call({...a,raw:a.web},a.shop,"origin"),403)).code,"FORBIDDEN");
 const p=await data(await call(a,a.shop,"products/"+a.product+"/parcel"));assert.equal(p.parcel,null);assert.equal(p.variants[0].parcel,null);
 const base=await data(await call(a,a.shop,"products/"+a.product+"/parcel",parcel));assert.equal(base.parcel.weightGrams,250);assert.equal(base.variants[0].parcel,null);
 const v=await data(await call(a,a.shop,"products/"+a.product+"/parcel",{...parcel,variantId:a.variant,weightGrams:400}));assert.equal(v.variants[0].parcel.weightGrams,400);assert.equal(v.parcel.weightGrams,250);
 assert.equal((await data(await call(a,a.shop,"products/"+a.product+"/parcel",{...parcel,variantId:b.variant}),404)).code,"NOT_FOUND");
 assert.equal((await data(await call(a,a.shop,"products/"+b.product+"/parcel",parcel),404)).code,"NOT_FOUND");
 assert.equal((await data(await call(a,a.shop,"products/"+a.product+"/parcel",{...parcel,weightGrams:0}),400)).code,"VALIDATION_ERROR");
 assert.equal((await data(await call(a,a.shop,"products/"+a.product+"/parcel",{...parcel,heightMm:5001}),400)).code,"VALIDATION_ERROR");
 assert.equal((await data(await call(a,a.shop,"origin",undefined,{}, {PRIMARY_SELLER_FULFILLMENT_ENABLED:"0"}),503)).code,"MARKETPLACE_NOT_READY");
 assert.equal((await data(await call(a,a.shop,"origin",undefined,{Cookie:"velnox_provisional_seller="+a.raw+"; velnox_provisional_seller="+b.raw}),401)).code,"UNAUTHORIZED");
 assert.equal(await q(owner,"SELECT count(*)::int value FROM public.platform_delivery_offers"),0);
 assert.equal(await q(owner,"SELECT count(*)::int value FROM public.orders"),0);
 assert.equal(await q(owner,"SELECT reserved_quantity value FROM products WHERE id=$1",[a.product]),0);
 await assert.rejects(scoped.query("SELECT * FROM velnox_marketplace_auth.seller_fulfillment_origins"),{code:"42501"});
 await assert.rejects(scoped.query("SELECT velnox_marketplace_auth.seller_fulfillment_actor($1,$2)",[digest(a.raw),a.shop]),{code:"42501"});
 // Broader permissions must fail closed even if the required RPCs remain granted.
 const role="velnox_primary_seller_fulfillment_runtime";
 await owner.query("CREATE SEQUENCE public.fulfillment_scope_fixture; CREATE FUNCTION public.fulfillment_scope_fixture() RETURNS int LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS 'SELECT 1'; REVOKE ALL ON FUNCTION public.fulfillment_scope_fixture() FROM PUBLIC");
 for(const [grant,revoke] of [
  ["GRANT USAGE ON SEQUENCE public.fulfillment_scope_fixture TO "+role,"REVOKE USAGE ON SEQUENCE public.fulfillment_scope_fixture FROM "+role],
  ["GRANT EXECUTE ON FUNCTION public.fulfillment_scope_fixture() TO "+role,"REVOKE EXECUTE ON FUNCTION public.fulfillment_scope_fixture() FROM "+role],
  ["GRANT CREATE ON SCHEMA public TO "+role,"REVOKE CREATE ON SCHEMA public FROM "+role],
  ["GRANT SELECT ON public.products TO "+role,"REVOKE SELECT ON public.products FROM "+role]
 ]){
  await owner.query(grant);
  assert.equal((await data(await call(a,a.shop,"origin"),503)).code,"MARKETPLACE_NOT_READY");
  await owner.query(revoke);
  assert.equal((await data(await call(a,a.shop,"origin"))).origin.postcode,"10100");
 }
 environment.PRIMARY_SELLER_FULFILLMENT_ENABLED="0";environment.PRIMARY_SELLER_FULFILLMENT_READ_ONLY_ENABLED="1";environment.PRIMARY_SELLER_FULFILLMENT_READ_ONLY_DATABASE_URL="fixture-reader";
 const ro={PRIMARY_SELLER_FULFILLMENT_ENABLED:"0",PRIMARY_SELLER_FULFILLMENT_READ_ONLY_ENABLED:"1"};
 const view=await data(await call(a,a.shop,"origin",undefined,{},ro));assert.equal(view.writable,false);assert.equal(view.origin.postcode,"10100");
 assert.equal((await data(await call(a,a.shop,"products/"+a.product+"/parcel",undefined,{},ro))).writable,false);
 assert.equal((await data(await call(b,a.shop,"origin",undefined,{},ro),403)).code,"FORBIDDEN");
 assert.equal((await data(await call(a,a.shop,"origin",origin,{},ro),503)).code,"MARKETPLACE_NOT_READY");
 await assert.rejects(reader.query("SELECT velnox_marketplace_auth.seller_fulfillment_origin_set($1,$2,$3,$4,$5,$6)",[digest(a.raw),a.shop,"10100","A","B","C"]),{code:"42501"});
 await owner.query("GRANT EXECUTE ON FUNCTION velnox_marketplace_auth.seller_fulfillment_origin_set(text,uuid,text,text,text,text) TO velnox_primary_seller_fulfillment_reader");
 assert.equal((await data(await call(a,a.shop,"origin",undefined,{},ro),503)).code,"MARKETPLACE_NOT_READY");
 await owner.query("REVOKE EXECUTE ON FUNCTION velnox_marketplace_auth.seller_fulfillment_origin_set(text,uuid,text,text,text,text) FROM velnox_primary_seller_fulfillment_reader");
 environment.PRIMARY_SELLER_FULFILLMENT_ENABLED="1";
 await owner.query("UPDATE sellers SET verification_status='unverified' WHERE user_id=$1",[a.id]);
 assert.equal((await data(await call(a,a.shop,"origin"),403)).code,"FORBIDDEN");
 await owner.query("UPDATE sellers SET verification_status='verified' WHERE user_id=$1",[a.id]);
 await owner.query("DELETE FROM velnox_marketplace_auth.sessions WHERE token_hash=$1",[digest(a.raw)]);
 assert.equal((await data(await call(a,a.shop,"origin",origin),403)).code,"FORBIDDEN");
 console.log("PASS "+dir+": seller root gateway + Hono + local PG; owned origin/variant logistics profiles, idempotency, cross-shop and invalid-session deny, strict fields, scoped role, no quote/order/rate writes");
}finally{await scoped?.end();await reader?.end();await owner.end()}})().catch(e=>{console.error(e);process.exitCode=1});
