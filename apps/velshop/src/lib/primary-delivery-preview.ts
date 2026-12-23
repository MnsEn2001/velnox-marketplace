type Option={offerId:string;carrierName:string;serviceName:string;fee:string;minDays:number;maxDays:number;testOnly:false};
type Shop={shopId:string;shopName:string;options:Option[];selectedOfferId:string|null};
export type PrimaryDeliveryPreview={previewOnly:true;checkoutReady:false;quoteId:null;testOnly:false;currency:"THB";
 subtotal:string;shippingTotal:string|null;discount:string|null;total:string|null;shops:Shop[]};
const money=(value:unknown):value is string=>typeof value==="string"&&/^\d{1,15}\.\d{2}$/.test(value);
const id=(value:unknown):value is string=>typeof value==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);

export function primaryDeliveryPreview(value:unknown):PrimaryDeliveryPreview|null{
 const envelope=value as {success?:unknown;data?:any}|null,p=envelope?.data;
 if(envelope?.success!==true||!p||p.method!=="buyer_selected_carrier"||p.previewOnly!==true||p.checkoutReady!==false||
    p.quoteId!==null||p.testOnly!==false||p.currency!=="THB"||!money(p.subtotal)||!Array.isArray(p.shops)||!p.shops.length||p.shops.length>100)return null;
 const shops=new Set<string>();
 for(const shop of p.shops){
  if(!id(shop?.shopId)||shops.has(shop.shopId)||typeof shop.shopName!=="string"||!Array.isArray(shop.options)||!shop.options.length||shop.options.length>40)return null;
  shops.add(shop.shopId);
  const choices=new Set<string>();
  for(const offer of shop.options){
   if(!id(offer?.offerId)||choices.has(offer.offerId)||typeof offer.carrierName!=="string"||typeof offer.serviceName!=="string"
      ||!money(offer.fee)||offer.testOnly!==false||!Number.isInteger(offer.minDays)||!Number.isInteger(offer.maxDays)
      ||offer.minDays<1||offer.maxDays<offer.minDays||offer.maxDays>60)return null;
   choices.add(offer.offerId);
  }
  if(shop.selectedOfferId!==null&&!choices.has(shop.selectedOfferId))return null;
 }
 const complete=p.shops.every((shop:any)=>shop.selectedOfferId!==null);
 if(complete?(!money(p.shippingTotal)||!money(p.discount)||!money(p.total)||!p.total.endsWith(".00")):
    (p.shippingTotal!==null||p.discount!==null||p.total!==null))return null;
 return p as PrimaryDeliveryPreview;
}
export function primaryPreviewMessage(status:number,code?:string){
 if(code==="NO_DELIVERY_OFFERS")return "ยังไม่มีค่าจัดส่งจริงที่รองรับที่อยู่นี้";
 if(status===401)return "เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่";
 if(code==="OFFER_UNAVAILABLE")return "ตัวเลือกขนส่งเปลี่ยนแล้ว กรุณาเลือกใหม่";
 if(code==="CART_CHANGED"||code==="STOCK_UNAVAILABLE")return "สินค้าในตะกร้าเปลี่ยนแล้ว กรุณากลับไปตรวจสอบ";
 return "ยังไม่สามารถตรวจสอบค่าจัดส่งได้ กรุณาลองอีกครั้ง";
}
