import { z } from "@velnox/validation";
import type { IDatabaseClient } from "../../core/database/db-client.js";

const id=z.string().uuid().transform(s=>s.toLowerCase());
const requestSchemaFor=(offerId:typeof id)=>z.object({
  addressId:id,
  cartItemIds:z.array(id).min(1).max(100).optional(),
  buyNow:z.object({productId:id,variantId:id.nullable().optional(),quantity:z.number().int().min(1).max(99)}).strict().optional(),
  selections:z.array(z.object({shopId:id,offerId}).strict()).max(100).default([]),
}).strict().refine(x=>!(x.cartItemIds&&x.buyNow),"Choose either cart or buy now");
const requestSchema=requestSchemaFor(id);
// Simulated offer IDs are opaque, deterministic MD5 UUID-shaped identifiers;
// unlike real entity IDs, their version/variant bits need not be RFC UUID bits.
const testOfferId=z.string().regex(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i).transform(s=>s.toLowerCase());
const testRequestSchema=requestSchemaFor(testOfferId);
export const parseTestQuoteRequest=(input:unknown)=>testRequestSchema.safeParse(input);
export type QuoteRequest=z.infer<typeof requestSchema>;
export const parseQuoteRequest=(input:unknown)=>requestSchema.safeParse(input);
export class BuyerShippingError extends Error {
 constructor(readonly status:number,readonly code:string,message:string){super(message);}
}
function fail(status:number,code:string,message:string):never{throw new BuyerShippingError(status,code,message);}
type Address={id:string;user_id:string;country:string;postal_code:string;[key:string]:unknown};
type Line={id:string;product_id:string;variant_id:string|null;quantity:number;shop_id:string;shop_name:string;title:string;price_satang:string|number;available:number;variant_stock:number|null;variant_valid:boolean};
type Offer={id:string;shop_id:string;carrier_code:string;service_code:string;carrier_name:string;service_name:string;fee_satang:string|number;min_days:number;max_days:number;postal_prefix:string;valid_until:Date|string;is_test:boolean};
export type DeliveryOption={offerId:string;carrierCode:string;serviceCode:string;carrierName:string;serviceName:string;feeSatang:number;fee:string;minDays:number;maxDays:number;testOnly:boolean};
export type DeliveryShop={shopId:string;shopName:string;subtotal:string;itemCount:number;options:DeliveryOption[];selectedOfferId:string|null;shippingFee:string|null;discount:string|null;total:string|null};
export type DeliveryQuote={quoteId:string|null;expiresAt:string|null;expiresInSeconds:number;currency:"THB";method:"buyer_selected_carrier";subtotal:string;shippingTotal:string|null;discount:string|null;total:string|null;itemCount:number;shops:DeliveryShop[];testOnly:boolean};
const money=(n:bigint)=>`${n/100n}.${String(n%100n).padStart(2,"0")}`;
function satang(n:string|number){const s=String(n);if(!/^\d{1,15}$/.test(s))fail(409,"INVALID_PRICE","Invalid server price.");return BigInt(s);}
function option(r:Offer):DeliveryOption {
 return {offerId:r.id,carrierCode:r.carrier_code,serviceCode:r.service_code,carrierName:r.carrier_name,serviceName:r.service_name,feeSatang:Number(satang(r.fee_satang)),fee:money(satang(r.fee_satang)),minDays:r.min_days,maxDays:r.max_days,testOnly:r.is_test};
}
async function hash(value:unknown){const data=new TextEncoder().encode(JSON.stringify(value));const b=await crypto.subtle.digest("SHA-256",data);return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("");}
export class BuyerShippingService {
 constructor(private db:IDatabaseClient,private testOnly:boolean){}
 private async load(tx:IDatabaseClient,userId:string,request:QuoteRequest,lock=false){
  const address=(await tx.query<Address>(`SELECT * FROM addresses WHERE id=$1 AND user_id=$2 ${lock?"FOR UPDATE":""}`,[request.addressId,userId])).rows[0];
  if(!address)fail(404,"ADDRESS_NOT_FOUND","Select your own delivery address.");
  if(address.country!=="TH"||!/^\d{5}$/.test(address.postal_code))fail(422,"DESTINATION_UNSUPPORTED","Delivery is not available for this address.");
  let rows:Line[];
  const selectBase=`p.id AS product_id, p.shop_id,s.name AS shop_name,p.name AS title,
    COALESCE(v.price,p.price) AS price_satang,p.total_quantity-p.reserved_quantity AS available,
    (v.stock-COALESCE((SELECT sum(r.quantity)::int FROM inventory_reservations r WHERE r.variant_id=v.id AND r.status='reserved'),0)) AS variant_stock, (v.id IS NOT NULL) AS variant_valid`;
  const eligible=`p.status='published' AND s.status='active' AND seller.verification_status='verified' AND owner.status='active' AND p.currency='THB'`;
  if(request.buyNow){
    const b=request.buyNow;
    rows=(await tx.query<Line>(`SELECT p.id AS id,$2::uuid AS variant_id,$3::int AS quantity,${selectBase}
     FROM products p JOIN shops s ON s.id=p.shop_id JOIN sellers seller ON seller.id=s.seller_id JOIN users owner ON owner.id=seller.user_id
     LEFT JOIN product_variants v ON v.id=$2 AND v.product_id=p.id WHERE p.id=$1 AND ${eligible}
     ${lock?"FOR UPDATE OF p FOR SHARE OF s,seller,owner":""}`,[b.productId,b.variantId??null,b.quantity])).rows;
  }else{
    if(request.cartItemIds&&new Set(request.cartItemIds).size!==request.cartItemIds.length)fail(400,"INVALID_CART","Duplicate cart lines.");
    // Owner scope and optional selection; do not price another customer's cart.
    rows=(await tx.query<Line>(`SELECT ci.id,ci.variant_id,ci.quantity,${selectBase}
      FROM carts c JOIN cart_items ci ON ci.cart_id=c.id JOIN products p ON p.id=ci.product_id
      JOIN shops s ON s.id=p.shop_id JOIN sellers seller ON seller.id=s.seller_id JOIN users owner ON owner.id=seller.user_id
      LEFT JOIN product_variants v ON v.id=ci.variant_id AND v.product_id=p.id
      WHERE c.user_id=$1 AND ($2::uuid[] IS NULL OR ci.id=ANY($2)) AND ${eligible} ORDER BY ci.id
      ${lock?"FOR UPDATE OF ci,p FOR SHARE OF s,seller,owner":""}`,[userId,request.cartItemIds??null])).rows;
    if(request.cartItemIds&&rows.length!==request.cartItemIds.length)fail(409,"CART_CHANGED","Cart selection is unavailable.");
    // For full-cart checkout reject any unpublished/ineligible line instead of ignoring it.
    if(!request.cartItemIds){
      const result=await tx.query<{n:number}>(`SELECT count(*)::int n FROM carts c JOIN cart_items ci ON ci.cart_id=c.id WHERE c.user_id=$1`,[userId]);
      if(result.rows[0]?.n!==rows.length)fail(409,"CART_CHANGED","One or more cart lines are unavailable.");
    }
  }
  if(!rows.length||rows.length>100)fail(400,"INVALID_CART","Cart is empty or exceeds the limit.");
  if(lock){
    const variants=[...new Set(rows.flatMap(r=>r.variant_id?[r.variant_id]:[]))].sort();
    if(variants.length){
      const fresh=await tx.query<{id:string;product_id:string;price:string|number;stock:number}>(`SELECT id,product_id,price,
        stock-COALESCE((SELECT sum(r.quantity)::int FROM inventory_reservations r WHERE r.variant_id=product_variants.id AND r.status='reserved'),0) AS stock
        FROM product_variants WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE`,[variants]);
      for(const row of rows){if(!row.variant_id)continue;const variant=fresh.rows.find(v=>v.id===row.variant_id&&v.product_id===row.product_id);
        if(!variant||String(variant.price)!==String(row.price_satang))fail(409,"QUOTE_STALE","Product option price changed.");
        row.variant_stock=variant.stock;}
    }
  }

  const totals=new Map<string,number>();
  const variantTotals=new Map<string,number>();
  for(const row of rows){
   if(!Number.isInteger(row.quantity)||row.quantity<1||row.quantity>99||row.variant_id&&!row.variant_valid)fail(409,"CART_CHANGED","A product option is no longer available.");
   const n=(totals.get(row.product_id)??0)+row.quantity;totals.set(row.product_id,n);
   if(n>row.available)fail(409,"STOCK_UNAVAILABLE","Requested quantity is out of stock.");
   if(row.variant_id){const q=(variantTotals.get(row.variant_id)??0)+row.quantity;variantTotals.set(row.variant_id,q);if(q>(row.variant_stock??0))fail(409,"STOCK_UNAVAILABLE","Product option is out of stock.");}
  }
  const shopIds=[...new Set(rows.map(r=>r.shop_id))].sort();
  const offers=(await tx.query<Offer>(`SELECT * FROM platform_delivery_offers
    WHERE shop_id=ANY($1::uuid[]) AND active AND is_test=$2 AND valid_until>NOW()
    AND $3 LIKE postal_prefix||'%' ORDER BY shop_id,carrier_code,service_code,length(postal_prefix) DESC,id
    ${lock?"FOR SHARE":""}`,[shopIds,this.testOnly,address.postal_code])).rows;
  // If a carrier service has both general and more specific coverage, offer only the most specific configured rate.
  const uniqueOffers=new Map<string,Offer>();
  for(const r of offers){const k=[r.shop_id,r.carrier_code,r.service_code].join("|");if(!uniqueOffers.has(k))uniqueOffers.set(k,r);}
  const choices=new Map<string,string>();
  for(const s of request.selections){if(choices.has(s.shopId)||!shopIds.includes(s.shopId))fail(400,"INVALID_SELECTION","Choose one offer per shop.");choices.set(s.shopId,s.offerId);}
  let subtotal=0n,shipping=0n,allSelected=true;
  const shops:DeliveryShop[]=[];const selected:Offer[]=[];
  for(const shopId of shopIds){
    const items=rows.filter(r=>r.shop_id===shopId);
    const total=items.reduce((sum,r)=>sum+satang(r.price_satang)*BigInt(r.quantity),0n);
    subtotal+=total;
    const candidates=[...uniqueOffers.values()].filter(r=>r.shop_id===shopId);
    if(!candidates.length)fail(422,"NO_DELIVERY_OFFERS","No eligible shipping service for one or more shops.");
    const chosenId=choices.get(shopId)??null;
    const picked=candidates.find(r=>r.id===chosenId);
    if(chosenId&&!picked)fail(409,"OFFER_UNAVAILABLE","The chosen shipping option is unavailable. Choose again.");
    if(!picked)allSelected=false;else{if(satang(picked.fee_satang)%100n!==0n)fail(409,"INVALID_PRICE","Invalid delivery fee.");selected.push(picked);shipping+=satang(picked.fee_satang);}
    shops.push({shopId,shopName:items[0]!.shop_name,subtotal:money(total),itemCount:items.reduce((n,r)=>n+r.quantity,0),options:candidates.map(option),selectedOfferId:chosenId,shippingFee:picked?money(satang(picked.fee_satang)):null,discount:null,total:null});
  }
  // Round down the entire purchase once. The explicit item discount never changes shipping fees.
  const rounding=(subtotal+shipping)%100n;let remaining=rounding;
  if(allSelected)for(const s of shops){
    const base=BigInt(s.subtotal.replace(".",""));const fee=BigInt(s.shippingFee!.replace(".",""));
    const discount=remaining<base?remaining:base;remaining-=discount;s.discount=money(discount);s.total=money(base+fee-discount);
  }
  if(subtotal+shipping>9007199254740991n)fail(409,"INVALID_PRICE","Order total exceeds supported range.");
  const quote:DeliveryQuote={quoteId:null,expiresAt:null,expiresInSeconds:0,currency:"THB",method:"buyer_selected_carrier",subtotal:money(subtotal),shippingTotal:allSelected?money(shipping):null,discount:allSelected?money(rounding):null,total:allSelected?money(subtotal+shipping-rounding):null,itemCount:shops.reduce((sum,s)=>sum+s.itemCount,0),shops,testOnly:this.testOnly};
  const fingerprint=await hash({address,rows:rows.map(r=>({id:r.id,product:r.product_id,variant:r.variant_id,shop:r.shop_id,quantity:r.quantity,price:String(r.price_satang)})),selected:selected.map(r=>({id:r.id,carrier:r.carrier_code,service:r.service_code,carrierName:r.carrier_name,serviceName:r.service_name,fee:String(r.fee_satang),min:r.min_days,max:r.max_days,postal:r.postal_prefix,expires:r.valid_until}))});
  return {quote,fingerprint,allSelected,selected,rows,address};
 }
 async quote(userId:string,request:QuoteRequest):Promise<DeliveryQuote>{
  const loaded=await this.load(this.db,userId,request);
  if(!loaded.allSelected)return loaded.quote;
  const earliest=Math.min(Date.now()+15*60000,...loaded.selected.map(x=>new Date(x.valid_until).getTime()));
  if(earliest<=Date.now()+1000)fail(409,"OFFER_UNAVAILABLE","Shipping offer expired.");
  const expires=new Date(earliest);
  const row=(await this.db.query<{id:string;expires_at:Date|string}>(`INSERT INTO buyer_shipping_quotes(user_id,address_id,fingerprint,breakdown,expires_at,is_test)
   VALUES($1,$2,$3,$4,$5,$6) RETURNING id,expires_at`,[userId,request.addressId,loaded.fingerprint,JSON.stringify({request,quote:loaded.quote}),expires,this.testOnly])).rows[0]!;
  return {...loaded.quote,quoteId:row.id,expiresAt:new Date(row.expires_at).toISOString(),expiresInSeconds:Math.max(0,Math.floor((earliest-Date.now())/1000))};
 }
 async orderDelivery(viewerId:string,orderId:string,role:"buyer"|"seller"){
  const ownership=role==="buyer"?"o.user_id=$2":"seller.user_id=$2 AND seller.verification_status='verified'";
  const rows=await this.db.query(`SELECT d.carrier_code AS "carrierCode",d.service_code AS "serviceCode",d.carrier_name AS "carrierName",
   d.service_name AS "serviceName",d.fee_satang::text AS "feeSatang",d.min_days AS "minDays",d.max_days AS "maxDays",
   q.is_test AS "testOnly" FROM order_buyer_delivery d JOIN orders o ON o.id=d.order_id
   JOIN buyer_shipping_quotes q ON q.id=d.quote_id JOIN shops s ON s.id=o.shop_id JOIN sellers seller ON seller.id=s.seller_id
   WHERE o.id=$1 AND ${ownership} AND q.is_test=$3`,[orderId,viewerId,this.testOnly]);
  return rows.rows[0]??null;
 }
 // Reserve quote consumption and write order-delivery snapshot in the SAME caller transaction.
 // No provider booking or payment here. All real order creation must run inside the supplied callback.
 async redeem<T>(userId:string,quoteId:string,createOrders:(tx:IDatabaseClient,quote:DeliveryQuote,rows:Line[],address:Address)=>Promise<{value:T;orders:Array<{orderId:string;shopId:string}>}>):Promise<T>{
  return this.db.transaction(async tx=>{
   const row=(await tx.query<{fingerprint:string;breakdown:{request:QuoteRequest;quote:DeliveryQuote}}>(`SELECT fingerprint,breakdown FROM buyer_shipping_quotes WHERE id=$1 AND user_id=$2 AND is_test=$3 AND consumed_at IS NULL AND expires_at>NOW() FOR UPDATE`,[quoteId,userId,this.testOnly])).rows[0];
   if(!row)fail(409,"QUOTE_INVALID","Shipping quote is unavailable, expired or used.");
   const fresh=await this.load(tx,userId,row.breakdown.request,true);
   if(!fresh.allSelected||fresh.fingerprint!==row.fingerprint)fail(409,"QUOTE_STALE","Cart, address or shipping changed. Review the updated total.");
   const consumed=await tx.query("UPDATE buyer_shipping_quotes SET consumed_at=NOW() WHERE id=$1 AND consumed_at IS NULL AND expires_at>NOW() RETURNING id",[quoteId]);
   if(consumed.rows.length!==1)fail(409,"QUOTE_INVALID","Quote expired.");
   const result=await createOrders(tx,fresh.quote,fresh.rows,fresh.address);
   if(result.orders.length!==fresh.selected.length||new Set(result.orders.map(o=>o.shopId)).size!==fresh.selected.length)throw Error("Order/shipments mismatch");
   for(const picked of fresh.selected){
     const orderId=result.orders.find(x=>x.shopId===picked.shop_id)?.orderId;
     const expected=fresh.quote.shops.find(s=>s.shopId===picked.shop_id)!;
     const verified=await tx.query(`INSERT INTO order_buyer_delivery(order_id,quote_id,shop_id,offer_id,carrier_code,service_code,carrier_name,service_name,fee_satang,min_days,max_days,selected_by_user_id)
        SELECT id,$2,shop_id,$3,$4,$5,$6,$7,$8,$9,$10,user_id FROM orders
        WHERE id=$1 AND user_id=$11 AND shop_id=$12 AND shipping_fee=$8 AND total_amount=$13 AND discount_amount=$14 RETURNING order_id`,
       [orderId,quoteId,picked.id,picked.carrier_code,picked.service_code,picked.carrier_name,picked.service_name,String(picked.fee_satang),picked.min_days,picked.max_days,userId,picked.shop_id,expected.total!.replace(".",""),expected.discount!.replace(".","")]);
     if(verified.rows.length!==1)throw Error("Order amounts or delivery owner mismatch");
   }
   return result.value;
  });
 }
}
