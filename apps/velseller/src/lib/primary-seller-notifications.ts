import {canonicalSeller,id,integer} from "./primary-seller-products";
export type SellerNotification={id:string;type:"chat"|"order"|"product";title:string;message:string;createdAt:number;isRead:boolean;link:string};
export function decodeSellerNotifications(body:unknown,shop:string){
 const root=body as {success?:unknown;data?:Record<string,unknown>},d=root?.data;
 if(root?.success!==true||!d||d.owner!==shop||d.testOnly!==false||!integer(d.unreadCount,0,1e9)||!Array.isArray(d.items)||d.items.length>100)return null;
 const items:SellerNotification[]=[],seen=new Set<string>();
 for(const x of d.items){
  if(!x||!id(x.id)||seen.has(x.id)||!["chat","order","product"].includes(x.type)||typeof x.title!=="string"||x.title.length>120||typeof x.message!=="string"||x.message.length>250||!integer(x.createdAt,1,Number.MAX_SAFE_INTEGER)||typeof x.isRead!=="boolean"||typeof x.link!=="string")return null;
  if(!(x.type==="chat"&&x.link==="messages"||x.type==="product"&&x.link==="products"||x.type==="order"&&x.link.startsWith("order:")&&id(x.link.slice(6))))return null;
  seen.add(x.id);items.push({id:x.id,type:x.type,title:x.title,message:x.message,createdAt:x.createdAt,isRead:x.isRead,link:x.link});
 }
 return {items,unreadCount:d.unreadCount};
}
export async function sellerNotifications(shop:string,action:"list"|"read"|"dismiss"|"read-all"|"dismiss-all"="list",event?:string,signal?:AbortSignal){
 if(!canonicalSeller()||!id(shop)||(["read","dismiss"].includes(action)&&!id(event)))throw Error("Invalid seller notification request");
 const write=action!=="list";
 const r=await fetch("/api/auth/provisional-seller/notifications"+(write?"/"+action:""),{method:write?"POST":"GET",credentials:"same-origin",cache:"no-store",redirect:"error",signal:signal?AbortSignal.any([signal,AbortSignal.timeout(15000)]):AbortSignal.timeout(15000),
  headers:{"X-Velnox-Seller-Notification-Shop":shop,...(write?{"Content-Type":"application/json"}:{})},...(write?{body:JSON.stringify(event?{id:event}:{})}:{})});
 const body=await r.json().catch(()=>null);
 if(!r.ok)throw Error("Notification unavailable");
 if(write){if(body?.success!==true||body.data?.owner!==shop||body.data?.testOnly!==false||body.data?.updated!==true)throw Error("Shop changed");return null;}
 const result=decodeSellerNotifications(body,shop);if(!result)throw Error("Invalid notification response");return result;
}
