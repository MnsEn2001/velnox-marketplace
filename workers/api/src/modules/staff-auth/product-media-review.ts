import type { IDatabaseClient } from "../../core/database/db-client.js";
import { identityError,identityUnavailable } from "../../core/security/identity-policy.js";
import { hashToken } from "../../core/security/password.js";
import type { StaffPrincipal } from "./service.js";
import { validContext,mapSqlError } from "./product-review-qa.js";
import type { ProductMediaBucket } from "../../routes/primary-product-media.js";
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const TYPES=new Map([["image/png","png"],["image/jpeg","jpg"],["image/webp","webp"]]);
const MAX=5242880;
const fns=["public.center_primary_product_media_list(text,text,uuid)","public.center_primary_product_media_read(text,text,uuid,uuid)","public.center_primary_product_review_decide_media(text,text,uuid,text,text,uuid[])"];
export async function centerProductMediaReady(db:IDatabaseClient){
 try{
  const r=await db.query<{ok:boolean}>(`SELECT
   NOT EXISTS(SELECT 1 FROM unnest($1::text[]) x(fn) WHERE NOT has_function_privilege(current_user,x.fn,'EXECUTE'))
   AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname IN ('public','velnox_marketplace_auth') AND c.relname IN ('owned_private_media','seller_product_media_attachments','seller_product_media_reservations','seller_product_media_ready','center_product_media_review_events')
    AND (has_table_privilege(c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege(c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))) AS ok`,[fns]);
  return r.rows[0]?.ok===true;
 }catch{return false;}
}
function input(body:unknown,read:boolean){
 if(!body||typeof body!=="object"||Array.isArray(body))throw identityError(400,"VALIDATION_ERROR","Invalid gallery request.");
 const b=body as Record<string,unknown>;
 if(Object.keys(b).length!==(read?2:1)||typeof b.productId!=="string"||!UUID.test(b.productId)||
  (read&&(typeof b.assetId!=="string"||!UUID.test(b.assetId))))throw identityError(400,"VALIDATION_ERROR","Invalid gallery request.");
 return {productId:b.productId,assetId:b.assetId as string|undefined};
}
export function safeCenterGallery(data:unknown){
 const rows=(data as {items?:unknown})?.items;
 if(!Array.isArray(rows)||rows.length>8)return null;
 const ids=new Set<string>();let primary=0;
 const result=[];
 for(const row of rows){
  if(!row||typeof row.id!=="string"||!UUID.test(row.id)||ids.has(row.id)||!TYPES.has(row.contentType)||
    !Number.isSafeInteger(row.sizeBytes)||row.sizeBytes<1||row.sizeBytes>MAX||typeof row.isPrimary!=="boolean")return null;
  ids.add(row.id);if(row.isPrimary)primary++;
  result.push({id:row.id,contentType:row.contentType,sizeBytes:row.sizeBytes,isPrimary:row.isPrimary});
 }
 return primary===(rows.length?1:0)?{items:result}:null;
}
export async function centerProductMedia(db:IDatabaseClient,marker:string|undefined,token:string,actor:StaffPrincipal,body:unknown,read:boolean,bucket:Pick<ProductMediaBucket,"get">){
 const resolved=validContext(actor,marker,token),{productId,assetId}=input(body,read);
 let data:Record<string,unknown>|null;
 try{
  data=(await db.query<{data:Record<string,unknown>|null}>(read?"SELECT public.center_primary_product_media_read($1,$2,$3,$4) data":"SELECT public.center_primary_product_media_list($1,$2,$3) data",[resolved,await hashToken(token),productId,...(read?[assetId]:[])])).rows[0]?.data??null;
 }catch(e){return mapSqlError(e);}
 if(!data)throw identityError(404,"NOT_FOUND","Gallery not found.");
 if(!read){
  const gallery=safeCenterGallery(data);if(!gallery)throw identityUnavailable();
  return Response.json({success:true,data:{productId,...gallery}},{headers:{"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"}});
 }
 const {key,contentType,size}=data;
 if(typeof key!=="string"||typeof contentType!=="string"||!TYPES.has(contentType)||
  typeof size!=="number"||!Number.isSafeInteger(size)||size<1||size>MAX||
  !new RegExp("^private/v1/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/"+assetId+"\\."+TYPES.get(contentType)+"$").test(key))throw identityUnavailable();
 const item=await bucket.get(key);
 if(!item?.body||item.size!==size)throw identityUnavailable();
 return new Response(item.body,{headers:{"Content-Type":contentType,"Content-Length":String(size),"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Cross-Origin-Resource-Policy":"same-origin","Referrer-Policy":"no-referrer"}});
}
