import {canonicalSeller,id} from "./primary-seller-products";
export const MAX_IMAGE_BYTES=5*1024*1024;
export const MAX_GALLERY_IMAGES=8;
export const IMAGE_TYPES=["image/png","image/jpeg","image/webp"] as const;
export type ImageType=typeof IMAGE_TYPES[number];
export type ProductMedia={id:string;contentType:ImageType;sizeBytes:number;isPrimary:boolean};
const record=(x:unknown):Record<string,unknown>|null=>x!==null&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:null;
export function imageType(v:unknown):v is ImageType{return typeof v==="string"&&(IMAGE_TYPES as readonly string[]).includes(v);}
export function validImageMeta(v:{type:string;size:number}){return imageType(v.type)&&Number.isSafeInteger(v.size)&&v.size>0&&v.size<=MAX_IMAGE_BYTES;}
export function validImageSignature(type:ImageType,bytes:Uint8Array){return type==="image/png"?bytes.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v):type==="image/jpeg"?bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255:bytes.length>=12&&String.fromCharCode(...bytes.slice(0,4))==="RIFF"&&String.fromCharCode(...bytes.slice(8,12))==="WEBP";}
export async function validImageFile(file:Blob){return validImageMeta(file)&&validImageSignature(file.type as ImageType,new Uint8Array(await file.slice(0,12).arrayBuffer()));}
export function decodeProductMedia(x:unknown):ProductMedia[]|null{
 const env=record(x),d=record(env?.data);if(env?.success!==true||!d||!Array.isArray(d.items)||d.items.length>MAX_GALLERY_IMAGES)return null;
 const items:ProductMedia[]=[];
 for(const raw of d.items){const m=record(raw);if(!m||!id(m.id)||!imageType(m.contentType)||typeof m.sizeBytes!=="number"||!validImageMeta({type:m.contentType,size:m.sizeBytes})||typeof m.isPrimary!=="boolean"||items.some(i=>i.id===m.id))return null;
 items.push({id:m.id,contentType:m.contentType,sizeBytes:m.sizeBytes,isPrimary:m.isPrimary});}
 if(items.length&&items.filter(i=>i.isPrimary).length!==1)return null;
 return items;
}
export function mediaPath(productId:string,assetId?:string,primary=false){if(!id(productId)||assetId!==undefined&&!id(assetId)||primary&&!assetId)throw Error("Invalid media ID");return "/api/auth/provisional-seller/products/"+productId+"/media"+(assetId?"/"+assetId:"")+(primary?"/primary":"");}
export async function mediaRequest(shopId:string,productId:string,method:"GET"|"POST"|"DELETE",assetId?:string,primary=false,file?:Blob,signal?:AbortSignal){
 if(!canonicalSeller()||!id(shopId))throw Error("Unavailable");
 if(file&&(!(method==="POST"&&assetId===undefined&&!primary)||!await validImageFile(file)))throw Error("Invalid image");
 return fetch(mediaPath(productId,assetId,primary),{method,credentials:"same-origin",cache:"no-store",redirect:"error",signal,headers:{"X-Velnox-Media-Shop":shopId,...(file?{"Content-Type":file.type}:{})},body:file});
}

export async function verifiedMediaBlob(response:Response,asset:ProductMedia):Promise<Blob|null>{
 if(!response.ok||!response.body||response.headers.get("Content-Type")?.split(";")[0]!==asset.contentType)return null;
 const size=response.headers.get("Content-Length");if(size!==null&&(!/^\d+$/.test(size)||Number(size)!==asset.sizeBytes))return null;
 const reader=response.body.getReader(),bytes=new Uint8Array(asset.sizeBytes);let offset=0;
 try{while(true){const next=await reader.read();if(next.done)break;if(next.value.byteLength>bytes.length-offset){await reader.cancel();return null;}bytes.set(next.value,offset);offset+=next.value.byteLength;}}
 finally{reader.releaseLock();}
 if(offset!==bytes.length||!validImageSignature(asset.contentType,bytes))return null;
 return new Blob([bytes],{type:asset.contentType});
}
