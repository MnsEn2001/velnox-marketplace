import assert from "node:assert/strict";
import {readdirSync,readFileSync} from "node:fs";
import {createRequire} from "node:module";
import {Hono} from "hono";
import type {Bindings,Variables} from "../src/types.js";
import type {IDatabaseClient} from "../src/core/database/db-client.js";
import {signJwt} from "../src/core/security/jwt.js";
import {errorHandler} from "../src/middleware/error.js";
import {createBuyerQaCartAddressRoutes} from "../src/routes/buyer-qa-cart-address.js";
import {createBuyerQaDeliveryRoutes} from "../src/routes/buyer-qa-delivery.js";
import {buyerQaCheckoutGateway} from "../../../packages/shared/cloudflare/buyer-qa-checkout-gateway.mjs";
assert.equal(process.env.VELNOX_QA_DISPOSABLE_CLUSTER,"1");
const port=Number(process.env.VELNOX_QA_LOCAL_PG_PORT);assert(port>1024&&port<65536);
const {Pool}=createRequire(import.meta.url)(process.env.VELNOX_QA_PG_MODULE!);
const owner=new Pool({host:"127.0.0.1",port,user:"velnox_qa",database:"postgres",ssl:false});
const id=()=>crypto.randomUUID();
const role="buyer_delivery_runtime",marker="a".repeat(64),secret="local-fixture-signing-key-"+"b".repeat(32),origin="https://velshop.pages.dev";
let pool:any;
try{
 await owner.query("CREATE ROLE "+role+" LOGIN NOINHERIT NOSUPERUSER NOCREATEROLE NOCREATEDB");
 for(const dir of ["database/clean-migrations","workers/api/migrations"]){
   await owner.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public");
   for(const f of readdirSync(dir).filter(f=>f.endsWith(".sql")).sort())await owner.query(readFileSync(dir+"/"+f,"utf8"));
   await owner.query("CREATE TABLE public.velnox_qa_environment(marker text PRIMARY KEY)");
   await owner.query("INSERT INTO public.velnox_qa_environment VALUES($1)",[marker]);
   for(const f of ["0006_buyer_profile.sql","0008_buyer_cart_address.sql","0009_buyer_delivery_quote.sql"])await owner.query(readFileSync("database/qa-only/"+f,"utf8"));
   await owner.query(`GRANT USAGE ON SCHEMA public TO ${role}; GRANT EXECUTE ON FUNCTION public.buyer_qa_addresses(text,uuid,uuid,text),public.buyer_qa_address_create(text,uuid,uuid,text,jsonb),public.buyer_qa_cart(text,uuid,uuid,text),public.buyer_qa_cart_add(text,uuid,uuid,text,uuid,uuid,int),public.buyer_qa_cart_remove(text,uuid,uuid,text,uuid),public.buyer_qa_delivery_quote(text,uuid,uuid,text,uuid,uuid[],uuid,uuid,int,jsonb) TO ${role}`);
   const a=id(),b=id(),sid=id(),sid2=id(),addr=id(),addr2=id(),cart=id(),sh1=id(),sh2=id(),p1=id(),p2=id(),i1=id(),i2=id(),a1=id(),a2=id(),b1=id(),b2=id();
   const email="buyer-a@example.invalid",otherEmail="buyer-b@example.invalid";
   for(const [u,s,e] of [[a,sid,email],[b,sid2,otherEmail]]){
     await owner.query("INSERT INTO users(id,email,role) VALUES($1,$2,'customer')",[u,e]);
     await owner.query("INSERT INTO refresh_tokens(id,user_id,token_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",[s,u,crypto.randomUUID().replace(/-/g,"")+"0".repeat(32)]);
   }
   for(const [addrId,u] of [[addr,a],[addr2,b]])await owner.query("INSERT INTO addresses(id,user_id,recipient_name,phone,line1,city,postal_code) VALUES($1,$2,'Local QA','0800000000','Test only','Bangkok','10110')",[addrId,u]);
   for(const sh of [sh1,sh2]){
     const u=id(),s=id();await owner.query("INSERT INTO users(id,email,role) VALUES($1,$2,'seller')",[u,u+"@example.invalid"]);
     await owner.query("INSERT INTO sellers(id,user_id,business_name,business_type,verification_status) VALUES($1,$2,'Test seller','individual','verified')",[s,u]);
     await owner.query("INSERT INTO shops(id,seller_id,name,slug) VALUES($1,$2,$3,$4)",[sh,s,"QA Shop",sh]);
   }
   for(const [p,shop,price] of [[p1,sh1,10035],[p2,sh2,19980]])await owner.query("INSERT INTO products(id,shop_id,category_id,name,slug,price,status,total_quantity) VALUES($1,$2,'00000000-0000-0000-0000-000000000001','Test product',$3,$4,'published',10)",[p,shop,p,price]);
   await owner.query("INSERT INTO carts(id,user_id) VALUES($1,$2)",[cart,a]);
   await owner.query("INSERT INTO cart_items(id,cart_id,product_id,quantity) VALUES($1,$2,$3,1),($4,$2,$5,1)",[i1,cart,p1,i2,p2]);
   for(const [offer,shop,code,fee,test] of [[a1,sh1,"alpha",5000,true],[a2,sh1,"beta",6900,true],[b1,sh2,"alpha",4000,true],[b2,sh2,"beta",7500,true],[id(),sh1,"live",100,false]])await owner.query("INSERT INTO platform_delivery_offers(id,shop_id,carrier_code,service_code,carrier_name,service_name,postal_prefix,fee_satang,min_days,max_days,valid_until,active,is_test) VALUES($1,$2,$3,'standard',$3,'Test only','10',$4,2,4,now()+interval '1 day',true,$5)",[offer,shop,code,fee,test]);
   pool=new Pool({host:"127.0.0.1",port,user:role,database:"postgres",ssl:false});
   const db:IDatabaseClient={async query<T>(sql:string,p?:unknown[]){const r=await pool.query(sql,p);return{rows:r.rows as T[],rowCount:r.rowCount??r.rows.length}},async transaction(){throw Error("RPC only")}};
   const app=new Hono<{Bindings:Bindings;Variables:Variables}>();app.onError(errorHandler);app.route("/api/buyer-qa",createBuyerQaCartAddressRoutes({database:()=>db}));app.route("/api/buyer-qa",createBuyerQaDeliveryRoutes(()=>db));
   const env:Bindings={ENVIRONMENT:"qa",AUTH_QA_PASSWORD_SIGNUP:"1",AUTH_QA_DB_MARKER:marker,AUTH_QA_EMAIL:email,AUTH_PASSWORD_ENABLED:"1",JWT_SECRET:secret,DATABASE_URL:"local-only-fixture",BUYER_QA_DELIVERY_ENABLED:"1",BUYER_QA_CART_ADDRESS_ENABLED:"1"};
   const jwt=await signJwt({sub:a,sid,email,role:"customer",type:"access",iss:"velnox-api",aud:"velnox-marketplace"},secret,900);
   const request=async(payload:unknown,opts:{cookie?:boolean;origin?:string;env?:Bindings}={})=>{
     const h=new Headers({Origin:opts.origin??origin,"Content-Type":"application/json"});if(opts.cookie!==false)h.set("Cookie","velnox_session="+jwt);
     const req=new Request(origin+"/api/buyer-qa/shipping/quote",{method:"POST",headers:h,body:JSON.stringify(payload)});
     const res=await buyerQaCheckoutGateway({request:req,binding:{fetch:async(r:Request)=>app.fetch(r,opts.env??env)}});
     return {status:res.status,body:await res.json() as any};
   };
   // Exercise the actual original-compatible cart and address routes in the same
   // cookie session before the quote, rather than relying only on seeded SQL.
   const call=async(path:string,method:string,payload?:unknown)=>{
    const h=new Headers({Origin:origin,Cookie:"velnox_session="+jwt});if(payload!==undefined)h.set("Content-Type","application/json");
    const req=new Request(origin+"/api/buyer-qa/"+path,{method,headers:h,body:payload===undefined?undefined:JSON.stringify(payload)});
    const r=await buyerQaCheckoutGateway({request:req,binding:{fetch:async(r:Request)=>app.fetch(r,env)}});
    return {status:r.status,body:await r.json() as any};
   };
   const created=await call("addresses/create","POST",{label:"QA address",recipientName:"QA Buyer",phone:"0800000000",line1:"Test address",subdistrict:"Test",district:"Bangkok",province:"Bangkok",postalCode:"10110",country:"TH",latitude:13.7,longitude:100.5,isDefault:true});
   assert.equal(created.status,201,JSON.stringify(created.body));assert(created.body.data.item.id);
   const cartAdd=await call("cart/add","POST",{productId:p1,quantity:1});assert.equal(cartAdd.status,200);assert.equal(cartAdd.body.data.items.find((x:any)=>x.id===i1).quantity,2);
   const cartRemove=await call("cart/item/"+i1,"DELETE");assert.equal(cartRemove.status,200);
   const cartRestore=await call("cart/add","POST",{productId:p1,quantity:1});assert.equal(cartRestore.status,200);const restored=cartRestore.body.data.id;
   assert.equal((await call("cart","GET")).body.data.items.length,2);
   const req={addressId:created.body.data.item.id,cartItemIds:[restored,i2],selections:[]};
   assert.equal((await request(req,{cookie:false})).status,401);
   assert.equal((await request(req,{origin:"https://velseller.pages.dev"})).status,403);
   assert.equal((await request(req,{env:{...env,BUYER_QA_DELIVERY_ENABLED:"0"}})).status,503);
   assert.equal((await request({...req,addressId:addr2})).status,404);
   assert.equal((await request({...req,cartItemIds:[i1,id()]})).status,409);
   assert.equal((await request({...req,shippingFee:0})).status,400);
   const open=await request(req);assert.equal(open.status,200,JSON.stringify(open.body));let q=open.body.data;
   assert.equal(q.quoteId,null);assert.equal(q.total,null);assert.equal(q.shops.length,2);assert(q.shops.every((x:any)=>x.options.length===2&&x.selectedOfferId===null));
   const partial=await request({...req,selections:[{shopId:sh1,offerId:a1}]});assert.equal(partial.status,200);assert.equal(partial.body.data.total,null);
   assert.equal((await request({...req,selections:[{shopId:sh1,offerId:b2}]})).status,409);
   assert.equal((await request({...req,selections:[{shopId:sh1,offerId:a1},{shopId:sh1,offerId:a2}]})).status,400);
   const chosen=await request({...req,selections:[{shopId:sh1,offerId:a1},{shopId:sh2,offerId:b2}]});
   assert.equal(chosen.status,200,JSON.stringify(chosen.body));q=chosen.body.data;assert(q.quoteId);assert.equal(q.subtotal,"300.15");assert.equal(q.shippingTotal,"125.00");assert.equal(q.discount,"0.15");assert.equal(q.total,"425.00");assert(q.testOnly===true);assert.equal(q.shops.reduce((x:number,s:any)=>x+Number(s.total),0),425);
   const alternate=await request({...req,selections:[{shopId:sh1,offerId:a2},{shopId:sh2,offerId:b1}]});assert.equal(alternate.body.data.total,"409.00");
   const one=await request({addressId:created.body.data.item.id,buyNow:{productId:p1,quantity:1},selections:[{shopId:sh1,offerId:a1}]});assert.equal(one.status,200);assert.equal(one.body.data.total,"150.00");
   const saved=await owner.query("SELECT breakdown,is_test FROM buyer_shipping_quotes WHERE id=$1",[q.quoteId]);assert.equal(saved.rows[0].breakdown.previewOnly,true);assert(saved.rows[0].is_test);
   await owner.query("UPDATE products SET total_quantity=0 WHERE id=$1",[p1]);assert.equal((await request(req)).status,409);
   await owner.query("UPDATE products SET total_quantity=10 WHERE id=$1",[p1]);
   await owner.query("UPDATE platform_delivery_offers SET valid_until=now()-interval '1 second' WHERE shop_id=$1",[sh2]);assert.equal((await request(req)).status,422);
   for(const table of ["users","refresh_tokens","addresses","cart_items","products","buyer_shipping_quotes","platform_delivery_offers"])await assert.rejects(pool.query("SELECT * FROM public."+table),{code:"42501"});
   await owner.query("UPDATE refresh_tokens SET revoked=true WHERE id=$1",[sid]);assert.equal((await request(req)).status,401);
   assert.equal((await owner.query("SELECT count(*)::int n FROM orders")).rows[0].n,0);
   await pool.end();pool=null;console.log("PASS "+dir+": actual gateway/RPC, 2 shops, no automatic carrier, 425/409 THB, preview-only, stock/owner/offer/role denial, no raw table grants or orders.");
 }
}finally{if(pool)await pool.end();await owner.end();}
