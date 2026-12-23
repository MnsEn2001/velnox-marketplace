export type SellerQaOrder={id:string;orderNumber:string;shopId:string;status:string;paymentStatus:string;totalSatang:string;shippingSatang:string;itemCount:number;delivery:{carrier:string;service:string;minDays:number;maxDays:number}};
const status=new Set(["pending_payment","paid","processing","shipped","delivered","cancelled","refunded"]),payment=new Set(["unpaid","paid","refunded","failed"]);
const minor=(v:unknown):v is string=>typeof v==="string"&&/^\d{1,8}$/.test(v);
const text=(v:unknown):v is string=>typeof v==="string"&&v.length>0&&v.length<=256;
const integer=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0;
export function parseSellerQaOrders(value:unknown,ownedShopIds:readonly string[]):SellerQaOrder[]|null{
 if(!Array.isArray(value)||value.length>100)return null;
 const orders:SellerQaOrder[]=[];
 for(const o of value){
   if(!o||typeof o!=="object"||o.testOnly!==true||o.currency!=="THB"||!text(o.id)||!text(o.orderNumber)||!text(o.shopId)||!ownedShopIds.includes(o.shopId)||!status.has(o.status)||!payment.has(o.paymentStatus)||!minor(o.totalSatang)||!minor(o.shippingSatang)||Number(o.shippingSatang)>Number(o.totalSatang)||!integer(o.itemCount))return null;
   const d=o.delivery;
   if(!d||typeof d!=="object"||!text(d.carrier)||!text(d.service)||!integer(d.minDays)||!integer(d.maxDays)||d.minDays<1||d.maxDays<d.minDays||d.maxDays>60)return null;
   // Explicit safe projection; never render unknown payload fields.
   orders.push({id:o.id,orderNumber:o.orderNumber,shopId:o.shopId,status:o.status,paymentStatus:o.paymentStatus,totalSatang:o.totalSatang,shippingSatang:o.shippingSatang,itemCount:o.itemCount,delivery:{carrier:d.carrier,service:d.service,minDays:d.minDays,maxDays:d.maxDays}});
 }
 return orders;
}
export const formatSellerMinor=(s:string)=>{const n=s.padStart(3,"0");return n.slice(0,-2)+"."+n.slice(-2);};
