import {id,integer,primarySellerRequest,primarySession,dataOf} from "./primary-seller-products";
const object=(x:unknown):Record<string,unknown>|null=>x!==null&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:null;
const label=(x:unknown):x is string=>typeof x==="string"&&x.length>=1&&x.length<=100&&x.trim()===x&&!/[\u0000-\u001f\u007f]/.test(x);
const date=(x:unknown):x is string=>typeof x==="string"&&Number.isFinite(Date.parse(x));
export type OriginInput={postcode:string;province:string;district:string;subdistrict:string};
export type ParcelInput={variantId:string|null;weightGrams:number;lengthMm:number;widthMm:number;heightMm:number};
type Origin=OriginInput&{updatedAt:string};
type Parcel=Omit<ParcelInput,"variantId">&{updatedAt:string};
export type OriginProfile={shopId:string;origin:Origin|null;writable:boolean};
export type ParcelProfile={shopId:string;productId:string;parcel:Parcel|null;writable:boolean;variants:{id:string;name:string;parcel:Parcel|null}[]};
export function originInput(fields:OriginInput):OriginInput|null{
 const o={postcode:fields.postcode.trim(),province:fields.province.trim(),district:fields.district.trim(),subdistrict:fields.subdistrict.trim()};
 return /^[1-9][0-9]{4}$/.test(o.postcode)&&label(o.province)&&label(o.district)&&label(o.subdistrict)?o:null;
}
export function parcelInput(variantId:string|null,fields:{weightGrams:string;lengthMm:string;widthMm:string;heightMm:string}):ParcelInput|null{
 if(variantId!==null&&!id(variantId))return null;
 const value=(s:string)=>/^\d+$/.test(s)?Number(s):NaN;
 const out={variantId,weightGrams:value(fields.weightGrams),lengthMm:value(fields.lengthMm),widthMm:value(fields.widthMm),heightMm:value(fields.heightMm)};
 return integer(out.weightGrams,1,300000)&&[out.lengthMm,out.widthMm,out.heightMm].every(n=>integer(n,1,5000))?out:null;
}
function decodeOrigin(raw:unknown):Origin|null{
 const d=object(raw);if(!d||typeof d.postcode!=="string"||! /^[1-9][0-9]{4}$/.test(d.postcode)||!label(d.province)||!label(d.district)||!label(d.subdistrict)||!date(d.updatedAt))return null;
 const o=originInput({postcode:d.postcode,province:d.province,district:d.district,subdistrict:d.subdistrict});
 return o?{...o,updatedAt:d.updatedAt}:null;
}
function decodeParcel(raw:unknown):Parcel|null{
 const d=object(raw);if(!d||!integer(d.weightGrams,1,300000)||!integer(d.lengthMm,1,5000)||!integer(d.widthMm,1,5000)||!integer(d.heightMm,1,5000)||!date(d.updatedAt))return null;
 return {weightGrams:d.weightGrams,lengthMm:d.lengthMm,widthMm:d.widthMm,heightMm:d.heightMm,updatedAt:d.updatedAt};
}
export function originProfile(payload:unknown,shop:string):OriginProfile|null{
 const d=object(dataOf(payload));if(!d||d.shopId!==shop||!("origin" in d))return null;
 const origin=d.origin===null?null:decodeOrigin(d.origin);
 return d.origin===null||origin?{shopId:shop,origin,writable:d.writable===true}:null;
}
export function parcelProfile(payload:unknown,shop:string,product:string):ParcelProfile|null{
 const d=object(dataOf(payload));if(!d||d.shopId!==shop||d.productId!==product||!("parcel" in d)||!Array.isArray(d.variants)||d.variants.length>100)return null;
 const parcel=d.parcel===null?null:decodeParcel(d.parcel);if(d.parcel!==null&&!parcel)return null;
 const variants:ParcelProfile["variants"]=[],seen=new Set<string>();
 for(const raw of d.variants){
  const row=object(raw);if(!row||!id(row.id)||seen.has(row.id)||typeof row.name!=="string"||row.name.length>160||!("parcel" in row))return null;
  const p=row.parcel===null?null:decodeParcel(row.parcel);if(row.parcel!==null&&!p)return null;
  seen.add(row.id);variants.push({id:row.id,name:row.name,parcel:p});
 }
 return {shopId:shop,productId:product,parcel,variants,writable:d.writable===true};
}
export async function checkFulfillmentOwner(shop:string,signal:AbortSignal){
 if(!id(shop))throw Error("Invalid shop");
 const me=await primarySellerRequest("me","GET",undefined,signal),session=me.ok?primarySession(me.payload):null;
 if(session?.shop.id!==shop||session.shop.verificationStatus!=="verified"||signal.aborted)throw Error("Account changed");
}
export async function fulfillmentRequest(shop:string,product:string|null,body:OriginInput|ParcelInput|undefined,signal:AbortSignal){
 if(!id(shop)||product!==null&&!id(product))throw Error("Invalid shop");
 await checkFulfillmentOwner(shop,signal);
 const path="fulfillment/shops/"+shop+"/"+(product?"products/"+product+"/parcel":"origin");
 const result=await primarySellerRequest(path,body?"PUT":"GET",body,signal);
 if(!result.ok)throw Error("Unavailable");
 await checkFulfillmentOwner(shop,signal);
 const parsed=product?parcelProfile(result.payload,shop,product):originProfile(result.payload,shop);
 if(!parsed)throw Error("Invalid profile");
 return parsed;
}
