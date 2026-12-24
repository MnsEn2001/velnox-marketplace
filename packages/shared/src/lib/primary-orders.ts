export const orderId=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const object=(v:unknown):Record<string,unknown>|null=>v!==null&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:null;
const text=(v:unknown):v is string=>typeof v==="string"&&v.length>0&&v.length<=4000;
const date=(v:unknown):v is string=>typeof v==="string"&&Number.isFinite(Date.parse(v));
const satang=(v:unknown):string|null=>typeof v==="string"&&/^\d{1,30}$/.test(v)?v:typeof v==="number"&&Number.isSafeInteger(v)&&v>=0?String(v):null;
const optionalText=(v:unknown)=>v===null||text(v);
export type PrimaryOrder={id:string;orderNumber:string;shopId:string;shopName:string;status:string;paymentStatus:string;paymentEnvironment:"stripe_sandbox";currency:"THB";totalSatang:string;shippingSatang:string;discountSatang:string;createdAt:string;carrierName:string;serviceName:string;items:PrimaryOrderItem[]};
type PrimaryOrderItem={id:string;productId:string;productName:string;variantName:string|null;quantity:number;unitPriceSatang:string;subtotalSatang:string;imageUrl:string|null};
export type Credit={orderId:string;shopId:string;shopName:string;creditedSatang:string;creditedAt:string};
function item(v:unknown):PrimaryOrderItem|null{const x=object(v);if(!x||!orderId(x.id)||!orderId(x.productId)||!text(x.productName)||!optionalText(x.variantName)||!optionalText(x.imageUrl)||typeof x.quantity!=="number"||!Number.isSafeInteger(x.quantity)||x.quantity<=0)return null;const unitPriceSatang=satang(x.unitPriceSatang),subtotalSatang=satang(x.subtotalSatang);if(unitPriceSatang===null||subtotalSatang===null)return null;return {id:x.id,productId:x.productId,productName:x.productName,variantName:x.variantName as string|null,imageUrl:x.imageUrl as string|null,quantity:x.quantity,unitPriceSatang,subtotalSatang};}
export function decodePrimaryOrder(v:unknown):PrimaryOrder|null{
 const x=object(v);if(!x||!orderId(x.id)||!orderId(x.shopId)||!text(x.orderNumber)||!text(x.shopName)||x.paymentEnvironment!=="stripe_sandbox"||x.currency!=="THB"||typeof x.status!=="string"||!["pending_payment","paid","processing","shipped","delivered","cancelled","refunded"].includes(x.status)||typeof x.paymentStatus!=="string"||!["unpaid","paid","refunded","failed"].includes(x.paymentStatus)||!date(x.createdAt)||!text(x.carrierName)||!text(x.serviceName)||!Array.isArray(x.items)||!x.items.length||x.items.length>1000)return null;
 const totalSatang=satang(x.totalSatang),shippingSatang=satang(x.shippingSatang),discountSatang=satang(x.discountSatang);
 const items=x.items.map(item);if(totalSatang===null||shippingSatang===null||discountSatang===null||items.some(i=>!i)||new Set(items.map(i=>i?.id)).size!==items.length)return null;
 return {id:x.id,shopId:x.shopId,shopName:x.shopName,orderNumber:x.orderNumber,status:x.status,paymentStatus:x.paymentStatus,paymentEnvironment:"stripe_sandbox",currency:"THB",totalSatang,shippingSatang,discountSatang,createdAt:x.createdAt,carrierName:x.carrierName,serviceName:x.serviceName,items:items as PrimaryOrderItem[]};
}
const data=(v:unknown)=>{const x=object(v);return x?.success===true?object(x.data):null};
export function decodeOrders(v:unknown){const d=data(v);if(!d||!Array.isArray(d.items)||d.items.length>30||!(d.nextCursor===null||orderId(d.nextCursor)))return null;
 const items=d.items.map(decodePrimaryOrder);if(items.some(x=>!x)||new Set(items.map(x=>x?.id)).size!==items.length||d.nextCursor!==null&&d.nextCursor!==items[items.length-1]?.id)return null;
 return {items:items as PrimaryOrder[],nextCursor:d.nextCursor as string|null};
}
export function decodeDetail(v:unknown,id:string){const o=decodePrimaryOrder(data(v)?.order);return o?.id===id?o:null;}
export function decodeCredits(v:unknown){const d=data(v);if(!d||d.currency!=="THB"||d.testOnly!==true||d.withdrawable!==false||typeof d.totalSatang!=="string"||satang(d.totalSatang)===null||!Array.isArray(d.items)||d.items.length>30||!(d.nextCursor===null||orderId(d.nextCursor)))return null;
 const items:Credit[]=[];for(const row of d.items){const x=object(row),s=satang(x?.creditedSatang);if(!x||!orderId(x.orderId)||!orderId(x.shopId)||!text(x.shopName)||!date(x.creditedAt)||s===null||items.some(i=>i.orderId===x.orderId))return null;items.push({orderId:x.orderId,shopId:x.shopId,shopName:x.shopName,creditedAt:x.creditedAt,creditedSatang:s});}
 if(d.nextCursor!==null&&d.nextCursor!==items[items.length-1]?.orderId)return null;return {totalSatang:d.totalSatang,items,nextCursor:d.nextCursor as string|null};
}
export function thb(s:string){const n=BigInt(s),rem=n%100n;return "฿"+(n/100n).toLocaleString("th-TH")+(rem?"."+rem.toString().padStart(2,"0"):"");}
