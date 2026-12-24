import assert from "node:assert/strict";
import { readdirSync,readFileSync,writeFileSync } from "node:fs";
import {createRequire} from "node:module";
import type {IDatabaseClient} from "../src/core/database/db-client.js";
import {BuyerShippingService,parseQuoteRequest,type QuoteRequest} from "../src/modules/shipping/buyer-shipping.js";
assert.equal(process.env.VELNOX_QA_DISPOSABLE_CLUSTER,"1");
const port=Number(process.env.VELNOX_QA_LOCAL_PG_PORT);assert(Number.isInteger(port)&&port>1024&&port<65536);
const require=createRequire(import.meta.url);const {Pool}=require(process.env.VELNOX_QA_PG_MODULE!);
const pool=new Pool({host:"127.0.0.1",port,user:"velnox_qa",database:"postgres",ssl:false});
function adapter(conn:any):IDatabaseClient{return {async query<T>(sql:string,params?:unknown[]){const r=await conn.query(sql,params);return {rows:r.rows as T[],rowCount:r.rowCount??r.rows.length};},async transaction<T>(cb:(db:IDatabaseClient)=>Promise<T>){const c=await pool.connect();try{await c.query("BEGIN");const v=await cb(adapter(c));await c.query("COMMIT");return v;}catch(e){await c.query("ROLLBACK");throw e;}finally{c.release();}}};}
const id=()=>crypto.randomUUID();
const buyer=id(),other=id(),address=id(),foreignAddress=id(),cart=id(),a=id(),b=id(),p1=id(),p2=id(),i1=id(),i2=id();const a1=id(),a2=id(),b1=id(),b2=id();
async function exec(sql:string,params:unknown[]=[]){return pool.query(sql,params);}
try{
 for(const file of readdirSync("database/clean-migrations").filter(x=>x.endsWith(".sql")).sort())await pool.query(readFileSync("database/clean-migrations/"+file,"utf8"));
 for(const user of [buyer,other])await exec("INSERT INTO users(id,email,role) VALUES($1,$2,'customer')",[user,user+"@example.invalid"]);
 for(const [addr,user] of [[address,buyer],[foreignAddress,other]])await exec("INSERT INTO addresses(id,user_id,recipient_name,phone,line1,city,postal_code) VALUES($1,$2,'Local QA','0800000000','Test only','Bangkok','10110')",[addr,user]);
 for(const shop of [a,b]){
  const u=id(),s=id();await exec("INSERT INTO users(id,email,role) VALUES($1,$2,'seller')",[u,u+"@example.invalid"]);
  await exec("INSERT INTO sellers(id,user_id,business_name,business_type,verification_status) VALUES($1,$2,'Test seller','individual','verified')",[s,u]);
  await exec("INSERT INTO shops(id,seller_id,name,slug) VALUES($1,$2,$3,$4)",[shop,s,"Store "+shop,shop]);
 }
 for(const [product,shop,price] of [[p1,a,10035],[p2,b,19980]])await exec("INSERT INTO products(id,shop_id,category_id,name,slug,price,status,total_quantity) VALUES($1,$2,'00000000-0000-0000-0000-000000000001','Test product',$3,$4,'published',10)",[product,shop,product,price]);
 await exec("INSERT INTO carts(id,user_id) VALUES($1,$2)",[cart,buyer]);
 await exec("INSERT INTO cart_items(id,cart_id,product_id,quantity) VALUES($1,$2,$3,1),($4,$2,$5,1)",[i1,cart,p1,i2,p2]);
 for(const [offer,shop,carrier,fee] of [[a1,a,"alpha",5000],[a2,a,"beta",6900],[b1,b,"alpha",4000],[b2,b,"beta",7500]])await exec("INSERT INTO platform_delivery_offers(id,shop_id,carrier_code,service_code,carrier_name,service_name,postal_prefix,fee_satang,min_days,max_days,valid_until,active,is_test) VALUES($1,$2,$3,'standard',$3,'Test only','10',$4,2,4,now()+INTERVAL '1 day',true,true)",[offer,shop,carrier,fee]);
 const db=adapter(pool),service=new BuyerShippingService(db,true);
 const req:QuoteRequest={addressId:address,cartItemIds:[i1,i2],selections:[]};
 const no=await service.quote(buyer,req);
 assert.equal(no.quoteId,null);assert.equal(no.total,null);assert.equal(no.shops.length,2);assert(no.shops.every(s=>s.options.length===2&&s.selectedOfferId===null));
 if(process.env.VELNOX_QA_SHIPPING_FIXTURE)writeFileSync(process.env.VELNOX_QA_SHIPPING_FIXTURE,JSON.stringify(no));
 const partial=await service.quote(buyer,{...req,selections:[{shopId:a,offerId:a1}]});assert.equal(partial.total,null);
 const chosen={...req,selections:[{shopId:a,offerId:a1},{shopId:b,offerId:b2}]};
 assert.equal(parseQuoteRequest({...chosen,shippingFee:0}).success,false);
 await assert.rejects(service.quote(other,req),{code:"ADDRESS_NOT_FOUND"});
 await assert.rejects(service.quote(other,{...req,addressId:foreignAddress}),{code:"CART_CHANGED"});
 await assert.rejects(service.quote(buyer,{...req,selections:[{shopId:a,offerId:b2}]}),{code:"OFFER_UNAVAILABLE"});
 await assert.rejects(service.quote(buyer,{...req,selections:[{shopId:a,offerId:a1},{shopId:a,offerId:a2}]}),{code:"INVALID_SELECTION"});
 await assert.rejects(new BuyerShippingService(db,false).quote(buyer,chosen),{code:"NO_DELIVERY_OFFERS"});
 const q=await service.quote(buyer,chosen);assert(q.quoteId);assert.equal(q.subtotal,"300.15");assert.equal(q.shippingTotal,"125.00");assert.equal(q.discount,"0.15");assert.equal(q.total,"425.00");
 assert.equal(q.shops.reduce((x,s)=>x+Number(s.total),0),425);
 const alternate=await service.quote(buyer,{...req,selections:[{shopId:a,offerId:a2},{shopId:b,offerId:b1}]});assert.equal(alternate.shippingTotal,"109.00");assert.equal(alternate.total,"409.00");
 let callbackCalls=0;
 const create=(wrong=false)=>async(tx:IDatabaseClient,quote:any,rows:any[],addr:any)=>{
  callbackCalls++;
  const orders=[];
  for(const shop of quote.shops){
    const orderId=id();
    await tx.query("INSERT INTO orders(id,order_number,user_id,shop_id,total_amount,shipping_fee,discount_amount,shipping_address,payment_method) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'qa_unpaid')",[orderId,orderId,buyer,shop.shopId,wrong?1:shop.total.replace(".",""),shop.shippingFee.replace(".",""),shop.discount.replace(".",""),JSON.stringify({id:addr.id})]);
    for(const line of rows.filter(r=>r.shop_id===shop.shopId)){
      await tx.query("INSERT INTO order_items(order_id,product_id,variant_id,product_name,unit_price,quantity,subtotal) VALUES($1,$2,$3,$4,$5,$6,$7)",[orderId,line.product_id,line.variant_id,line.title,line.price_satang,line.quantity,String(BigInt(line.price_satang)*BigInt(line.quantity))]);
    }
    orders.push({orderId,shopId:shop.shopId});
  }
  return {value:orders,orders};
 };
 await assert.rejects(service.redeem(other,q.quoteId!,create()),{code:"QUOTE_INVALID"});
 await exec("UPDATE addresses SET postal_code='10220',updated_at=now() WHERE id=$1",[address]);
 await assert.rejects(service.redeem(buyer,q.quoteId!,create()),{code:"QUOTE_STALE"});
 await exec("UPDATE addresses SET postal_code='10110',updated_at=now() WHERE id=$1",[address]);
 const stale=await service.quote(buyer,chosen);await exec("UPDATE platform_delivery_offers SET fee_satang=5100 WHERE id=$1",[a1]);
 await assert.rejects(service.redeem(buyer,stale.quoteId!,create()),{code:"QUOTE_STALE"});
 await exec("UPDATE platform_delivery_offers SET fee_satang=5000 WHERE id=$1",[a1]);
 const wrong=await service.quote(buyer,chosen);await assert.rejects(service.redeem(buyer,wrong.quoteId!,create(true)),/Order amounts or delivery owner mismatch/);
 assert.equal((await exec("SELECT count(*)::int n FROM orders")).rows[0].n,0);
 assert.equal((await exec("SELECT consumed_at FROM buyer_shipping_quotes WHERE id=$1",[wrong.quoteId])).rows[0].consumed_at,null);
 const final=await service.quote(buyer,chosen);
 const race=await Promise.allSettled([service.redeem(buyer,final.quoteId!,create()),service.redeem(buyer,final.quoteId!,create())]);
 assert.equal(race.filter(r=>r.status==="fulfilled").length,1);
 const orders=await exec("SELECT sum(total_amount)::text AS total,sum(shipping_fee)::text AS shipping,sum(discount_amount)::text AS discount FROM orders");
 assert.deepEqual(orders.rows[0],{total:"42500",shipping:"12500",discount:"15"});
 const snapshot=await exec("SELECT order_id,shop_id,offer_id,carrier_code,selected_by_user_id FROM order_buyer_delivery ORDER BY shop_id");
 assert.equal(snapshot.rows.length,2);assert(snapshot.rows.every((s:any)=>s.selected_by_user_id===buyer));
 assert(snapshot.rows.some((s:any)=>s.shop_id===a&&s.offer_id===a1));assert(snapshot.rows.some((s:any)=>s.shop_id===b&&s.offer_id===b2));
 const chosenOrder=snapshot.rows.find((s:any)=>s.shop_id===a);
 const sellerOfA=(await exec("SELECT seller.user_id FROM shops s JOIN sellers seller ON seller.id=s.seller_id WHERE s.id=$1",[a])).rows[0].user_id;
 const sellerOfB=(await exec("SELECT seller.user_id FROM shops s JOIN sellers seller ON seller.id=s.seller_id WHERE s.id=$1",[b])).rows[0].user_id;
 assert.equal((await service.orderDelivery(buyer,chosenOrder.order_id,"buyer") as any).carrierCode,"alpha");
 assert.equal(await service.orderDelivery(other,chosenOrder.order_id,"buyer"),null);
 assert.equal((await service.orderDelivery(sellerOfA,chosenOrder.order_id,"seller") as any).carrierCode,"alpha");
 assert.equal(await service.orderDelivery(sellerOfB,chosenOrder.order_id,"seller"),null);

 await assert.rejects(exec("UPDATE order_buyer_delivery SET carrier_code='seller_override'"),/immutable/);
 await assert.rejects(service.redeem(buyer,final.quoteId!,create()),{code:"QUOTE_INVALID"});
 const expired=await service.quote(buyer,chosen);await exec("UPDATE buyer_shipping_quotes SET expires_at=now()-INTERVAL '1 second' WHERE id=$1",[expired.quoteId]);
 await assert.rejects(service.redeem(buyer,expired.quoteId!,create()),{code:"QUOTE_INVALID"});
 console.log("PASS buyer-selected shipping PostgreSQL: 2 stores, 4 options, no implicit carrier, buyer-owned address/cart, test offers isolated, exact THB totals with rounding discount, tamper/stale/expired/replay/rollback denied, concurrent one redemption, immutable order snapshots.");
}finally{await pool.end();}
