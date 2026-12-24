import {orderId} from "./primary-orders";
const kinds=["cancel","return"] as const;
export const supportReasons=["ordered_by_mistake","changed_mind","delivery_issue","damaged","wrong_item","other"] as const;
const states=["requested","acknowledged","withdrawn"] as const;
export type SupportKind=typeof kinds[number];export type SupportReason=typeof supportReasons[number];
export type SupportCase={id:string;kind:SupportKind;reason:SupportReason;status:typeof states[number];createdAt:string;updatedAt:string};
export type SupportData={owner:string;orderId:string;requestOnly:true;testOnly:false;paymentEnvironment:"stripe_sandbox";canCancel:boolean;canReturn:boolean;items:SupportCase[]};
export type SupportAction={action:"request";kind:SupportKind;reason:SupportReason}|{action:"acknowledge"|"withdraw";requestId:string};
const obj=(v:unknown):Record<string,unknown>|null=>v!==null&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:null;
export function decodeSupport(raw:unknown,owner:string,order:string):SupportData|null{
 const envelope=obj(raw),d=obj(envelope?.data);
 if(envelope?.success!==true||!d||d.owner!==owner||d.orderId!==order||d.requestOnly!==true||d.testOnly!==false||d.paymentEnvironment!=="stripe_sandbox"||typeof d.canCancel!=="boolean"||typeof d.canReturn!=="boolean"||!Array.isArray(d.items)||d.items.length>2)return null;
 const items:SupportCase[]=[];
 for(const v of d.items){const x=obj(v);
  if(!x||!orderId(x.id)||!kinds.includes(x.kind as SupportKind)||!supportReasons.includes(x.reason as SupportReason)||!states.includes(x.status as SupportCase["status"])||
  typeof x.createdAt!=="string"||!Number.isFinite(Date.parse(x.createdAt))||typeof x.updatedAt!=="string"||!Number.isFinite(Date.parse(x.updatedAt))||items.some(i=>i.id===x.id||i.kind===x.kind))return null;
  items.push({id:x.id,kind:x.kind as SupportKind,reason:x.reason as SupportReason,status:x.status as SupportCase["status"],createdAt:x.createdAt,updatedAt:x.updatedAt});
 }
 return {owner,orderId:order,requestOnly:true,testOnly:false,paymentEnvironment:"stripe_sandbox",canCancel:d.canCancel,canReturn:d.canReturn,items};
}
