import type { IDatabaseClient } from "../../core/database/db-client.js";
import { identityError, identityUnavailable } from "../../core/security/identity-policy.js";
import { hashToken } from "../../core/security/password.js";
import type { StaffPrincipal } from "./service.js";

const TOKEN=/^[0-9a-f]{64}$/, UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE=/^[a-z0-9_-]{1,40}$/, POSTAL=/^[0-9]{2,5}$/, DATE=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const roles=new Set(["admin","owner","center_admin","center_superadmin"]);
const invalid=()=>identityError(400,"VALIDATION_ERROR","Invalid documented carrier tariff.");
const forbidden=()=>identityError(403,"FORBIDDEN","Carrier tariff access is not permitted.");
const obj=(v:unknown):Record<string,unknown>|null=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:null;
const str=(v:unknown,max:number):v is string=>typeof v==="string"&&v.trim().length>0&&v.length<=max&&!/[\u0000-\u001f\u007f]/.test(v);
const id=(v:unknown):v is string=>typeof v==="string"&&UUID.test(v);
const code=(v:unknown):v is string=>typeof v==="string"&&CODE.test(v);
const postal=(v:unknown):v is string=>typeof v==="string"&&POSTAL.test(v);
const int=(v:unknown,min:number,max:number):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=min&&v<=max;
function validContext(principal:StaffPrincipal,marker:string|undefined,token:string){
  if(principal.audience!=="velcenter"||principal.method!=="password+totp"||!roles.has(principal.role)||principal.email.toLowerCase().endsWith(".invalid"))throw forbidden();
  if(!marker||!TOKEN.test(marker)||!TOKEN.test(token))throw identityUnavailable();
  return marker;
}
export async function carrierTariffRuntimeReady(db:IDatabaseClient):Promise<boolean>{
 const tables=["public.platform_delivery_offers","public.center_primary_carrier_tariff_events","public.center_primary_carrier_tariff_grants","public.orders","public.buyer_shipping_quotes","public.order_buyer_delivery"];
 const funcs=["public.center_primary_carrier_tariff_list(text,text,uuid)","public.center_primary_carrier_tariff_create(text,text,uuid,text,text,text,text,text,bigint,int,int,timestamptz,text)","public.center_primary_carrier_tariff_disable(text,text,uuid,text)"];
 try{const row=(await db.query<{ok:boolean}>(`SELECT current_user='velnox_center_primary_runtime'
 AND NOT EXISTS(SELECT 1 FROM unnest($1::text[]) AS t(name) WHERE has_any_column_privilege(current_user,t.name::regclass,'SELECT,INSERT,UPDATE,REFERENCES') OR has_table_privilege(current_user,t.name::regclass,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))
 AND NOT EXISTS(SELECT 1 FROM unnest($2::text[]) AS f(signature) WHERE NOT has_function_privilege(current_user,f.signature,'EXECUTE')) AS ok`,[tables,funcs])).rows[0];
 return row?.ok===true;}catch{return false;}
}
async function assertRuntime(db:IDatabaseClient){if(!await carrierTariffRuntimeReady(db))throw identityUnavailable();}
function mapError(e:unknown):never{
  const c=typeof e==="object"&&e&&"code" in e?e.code:undefined;
  if(c==="42501")throw forbidden();
  if(c==="22023"||c==="22007"||c==="22008"||c==="23514")throw invalid();
  if(c==="23505"||c==="P0001"||c==="40001"||c==="40P01")throw identityError(409,"CONFLICT","Tariff changed or is ineligible.");
  throw identityUnavailable();
}
const createKeys=["shopId","carrierCode","serviceCode","carrierName","serviceName","postalPrefix","feeBaht","minDays","maxDays","validUntil","sourceReference","sourceConfirmed"];
export function parseCarrierTariffCreate(body:unknown){
 const b=obj(body);if(!b||Object.keys(b).length!==createKeys.length||Object.keys(b).some(k=>!createKeys.includes(k)))throw invalid();
 if(!id(b.shopId)||!code(b.carrierCode)||!code(b.serviceCode)||!str(b.carrierName,100)||!str(b.serviceName,100)||
   !postal(b.postalPrefix)||!int(b.feeBaht,0,100000)||!int(b.minDays,1,60)||!int(b.maxDays,b.minDays,60)||
   typeof b.validUntil!=="string"||!DATE.test(b.validUntil)||!Number.isFinite(Date.parse(b.validUntil))||
   !str(b.sourceReference,240)||b.sourceConfirmed!==true)throw invalid();
 return {shopId:b.shopId,carrierCode:b.carrierCode,serviceCode:b.serviceCode,carrierName:b.carrierName.trim(),serviceName:b.serviceName.trim(),
 postalPrefix:b.postalPrefix,feeBaht:b.feeBaht,minDays:b.minDays,maxDays:b.maxDays,validUntil:b.validUntil,sourceReference:b.sourceReference.trim()};
}
export function parseCarrierTariffDisable(body:unknown){
 const b=obj(body);if(!b||Object.keys(b).length!==2||!id(b.offerId)||!str(b.reason,240))throw invalid();
 return {offerId:b.offerId,reason:b.reason.trim()};
}
function decodeList(value:unknown){
 const b=obj(value);if(!b||b.scope!=="primary_marketplace"||!Array.isArray(b.shops)||b.shops.length>100||!Array.isArray(b.rates)||b.rates.length>100)throw identityUnavailable();
 const shops=b.shops.map(raw=>{const x=obj(raw);if(!x||!id(x.id)||!str(x.name,512))throw identityUnavailable();return {id:x.id,name:x.name};});
 const rates=b.rates.map(raw=>{const x=obj(raw);if(!x||!id(x.id)||!id(x.shop_id)||!str(x.shop_name,512)||!code(x.carrier_code)||!code(x.service_code)||!str(x.carrier_name,100)||!str(x.service_name,100)||!postal(x.postal_prefix)||
 !int(x.fee_satang,0,10000000)||x.fee_satang%100!==0||!int(x.min_days,1,60)||!int(x.max_days,x.min_days,60)||typeof x.valid_until!=="string"||!Number.isFinite(Date.parse(x.valid_until))||typeof x.active!=="boolean")throw identityUnavailable();
 return {id:x.id,shopId:x.shop_id,shopName:x.shop_name,carrierCode:x.carrier_code,serviceCode:x.service_code,carrierName:x.carrier_name,serviceName:x.service_name,postalPrefix:x.postal_prefix,
 feeBaht:x.fee_satang/100,minDays:x.min_days,maxDays:x.max_days,validUntil:x.valid_until,active:x.active};
 });
 return {scope:"primary_marketplace",shops,rates};
}
const result=(rows:Record<string,unknown>[],expected?:string)=>{
 if(!rows.length)throw identityError(404,"NOT_FOUND","Carrier tariff not found.");
 if(rows.length!==1||!id(rows[0]!.offer_id)||!id(rows[0]!.audit_id)||(expected&&rows[0]!.offer_id!==expected))throw identityUnavailable();
 return {offerId:rows[0]!.offer_id,auditId:rows[0]!.audit_id};
};
export async function carrierTariffList(db:IDatabaseClient,marker:string|undefined,token:string,actor:StaffPrincipal,body:unknown){
 await assertRuntime(db);const m=validContext(actor,marker,token),b=obj(body);if(!b||Object.keys(b).some(k=>k!=="shopId")||(b.shopId!==undefined&&!id(b.shopId)))throw invalid();
 let rows;try{rows=(await db.query<{value:unknown}>("SELECT public.center_primary_carrier_tariff_list($1,$2,$3) AS value",[m,await hashToken(token),b.shopId??null])).rows;}catch(e){return mapError(e);}
 if(rows.length!==1)throw identityUnavailable();return decodeList(rows[0]!.value);
}
export async function carrierTariffCreate(db:IDatabaseClient,marker:string|undefined,token:string,actor:StaffPrincipal,body:unknown){
 await assertRuntime(db);const m=validContext(actor,marker,token),d=parseCarrierTariffCreate(body);
 let rows;try{rows=(await db.query<Record<string,unknown>>("SELECT * FROM public.center_primary_carrier_tariff_create($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)",[m,await hashToken(token),d.shopId,d.carrierCode,d.serviceCode,d.carrierName,d.serviceName,d.postalPrefix,d.feeBaht*100,d.minDays,d.maxDays,d.validUntil,d.sourceReference])).rows;}catch(e){return mapError(e);}
 return result(rows);
}
export async function carrierTariffDisable(db:IDatabaseClient,marker:string|undefined,token:string,actor:StaffPrincipal,body:unknown){
 await assertRuntime(db);const m=validContext(actor,marker,token),d=parseCarrierTariffDisable(body);
 let rows;try{rows=(await db.query<Record<string,unknown>>("SELECT * FROM public.center_primary_carrier_tariff_disable($1,$2,$3,$4)",[m,await hashToken(token),d.offerId,d.reason])).rows;}catch(e){return mapError(e);}
 return result(rows,d.offerId);
}
