// Project only the bounded request queue; never allow arbitrary upstream properties.
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const kinds=new Set(["cancel","return"]),reasons=new Set(["ordered_by_mistake","changed_mind","delivery_issue","damaged","wrong_item","other"]),states=new Set(["requested","acknowledged","withdrawn"]);
const validText=(v,max)=>typeof v==="string"&&v.length>0&&v.length<=max;
const date=v=>typeof v==="string"&&v.length<=40&&Number.isFinite(Date.parse(v));
export function safeCenterOrderSupport(value,expected){
 if(!value||value.scope!=="primary_marketplace"||!uuid.test(expected??"")||value.actorId!==expected||typeof value.hasMore!=="boolean"||
 !Array.isArray(value.items)||value.items.length>100||(value.hasMore&&value.items.length!==100))return null;
 const ids=new Set(),items=[];
 for(const x of value.items){
  if(!x||![x.id,x.orderId,x.shopId].every(v=>typeof v==="string"&&uuid.test(v))||ids.has(x.id)||
    !validText(x.orderNumber,128)||!validText(x.shopName,512)||!kinds.has(x.kind)||!reasons.has(x.reason)||!states.has(x.status)||
    !date(x.createdAt)||!date(x.updatedAt)||Date.parse(x.createdAt)>Date.parse(x.updatedAt))return null;
  ids.add(x.id);items.push({id:x.id,orderId:x.orderId,orderNumber:x.orderNumber,shopId:x.shopId,shopName:x.shopName,
    kind:x.kind,reason:x.reason,status:x.status,createdAt:x.createdAt,updatedAt:x.updatedAt});
 }
 return {scope:"primary_marketplace",actorId:expected,hasMore:value.hasMore,items};
}
