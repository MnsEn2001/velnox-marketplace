// A successful HTTP response alone is not proof that the requested line was
// persisted. In the primary marketplace require the exact server-created line
// and quantity from its authoritative cart snapshot.
export type CartAddFailure = "stock" | "product" | "account" | "busy" | "unknown";
export type CartAddResult = {ok:true;quantity:number}|{ok:false;reason:CartAddFailure};
export const cartAddMessage=(r:CartAddResult)=>!r.ok?({
 stock:"cart.addStockChanged",product:"cart.addProductUnavailable",account:"cart.addAccountChanged",busy:"cart.addBusy",unknown:"cart.addFailed",
}[r.reason]):"cart.added";
export const cartAddReason=(status:number,code:unknown):CartAddFailure=>
 code==="STOCK_UNAVAILABLE"?"stock":code==="PRODUCT_UNAVAILABLE"||code==="CART_CHANGED"?"product":status===401||status===403?"account":"unknown";
export function confirmedCartAdd(raw:unknown,productId:string,variantId:string|null,quantity:number,primary:boolean):boolean{
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return false;
 const envelope=raw as Record<string,unknown>;
 if(envelope.success!==true||!envelope.data||typeof envelope.data!=="object"||Array.isArray(envelope.data))return false;
 const d=envelope.data as Record<string,unknown>;
 if(!Array.isArray(d.items)||!Number.isSafeInteger(quantity)||quantity<1||quantity>99)return false;
 const matches=d.items.filter((item:unknown)=>{
  if(!item||typeof item!=="object"||Array.isArray(item))return false;
  const i=item as Record<string,unknown>;
  return typeof i.id==="string"&&i.id.length>0&&i.productId===productId&&(i.variantId??null)===variantId&&i.eligible!==false&&
   typeof i.quantity==="number"&&Number.isSafeInteger(i.quantity)&&i.quantity>=quantity&&i.quantity<=99;
 });
 if(matches.length!==1)return false;
 const i=matches[0] as Record<string,unknown>;
 return !primary||d.testOnly===false&&typeof d.id==="string"&&d.id===i.id&&d.quantity===i.quantity&&i.eligible===true;
}
