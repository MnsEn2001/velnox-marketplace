// Strict allowlist on both request and response; no test rates or forwarded private data.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE=/^[a-z0-9_-]{1,40}$/, POSTAL=/^[0-9]{2,5}$/, UTC=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const obj=v=>v&&typeof v==="object"&&!Array.isArray(v);
const id=v=>typeof v==="string"&&UUID.test(v),code=v=>typeof v==="string"&&CODE.test(v),postal=v=>typeof v==="string"&&POSTAL.test(v);
const str=(v,max)=>typeof v==="string"&&v.trim().length>0&&v.length<=max&&!/[\u0000-\u001f\u007f]/.test(v);
const int=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const keys=(v,k)=>obj(v)&&Object.keys(v).length===k.length&&Object.keys(v).every(x=>k.includes(x));
export function carrierBody(route,b){
 if(route==="carrier-tariffs/list")return obj(b)&&Object.keys(b).every(k=>k==="shopId")&&(b.shopId===undefined||id(b.shopId));
 if(route==="carrier-tariffs/disable")return keys(b,["offerId","reason"])&&id(b.offerId)&&str(b.reason,240);
 return route==="carrier-tariffs/create"&&keys(b,["shopId","carrierCode","serviceCode","carrierName","serviceName","postalPrefix","feeBaht","minDays","maxDays","validUntil","sourceReference","sourceConfirmed"])
 &&id(b.shopId)&&code(b.carrierCode)&&code(b.serviceCode)&&str(b.carrierName,100)&&str(b.serviceName,100)&&postal(b.postalPrefix)&&int(b.feeBaht,0,100000)
 &&int(b.minDays,1,60)&&int(b.maxDays,b.minDays,60)&&typeof b.validUntil==="string"&&UTC.test(b.validUntil)&&Number.isFinite(Date.parse(b.validUntil))&&str(b.sourceReference,240)&&b.sourceConfirmed===true;
}
export function safeCarrierResult(route,data){
 if(route!=="carrier-tariffs/list")return obj(data)&&id(data.offerId)&&id(data.auditId)?{offerId:data.offerId,auditId:data.auditId}:null;
 if(!obj(data)||data.scope!=="primary_marketplace"||!Array.isArray(data.shops)||data.shops.length>100||!Array.isArray(data.rates)||data.rates.length>100)return null;
 const shops=[],rates=[],shopIds=new Set(),rateIds=new Set();
 for(const x of data.shops){
  if(!obj(x)||!id(x.id)||shopIds.has(x.id)||!str(x.name,512))return null;shopIds.add(x.id);shops.push({id:x.id,name:x.name});
 }
 for(const x of data.rates){
  if(!obj(x)||!id(x.id)||rateIds.has(x.id)||!id(x.shopId)||!str(x.shopName,512)||!code(x.carrierCode)||!code(x.serviceCode)||!str(x.carrierName,100)||!str(x.serviceName,100)||!postal(x.postalPrefix)||
     !int(x.feeBaht,0,100000)||!int(x.minDays,1,60)||!int(x.maxDays,x.minDays,60)||typeof x.validUntil!=="string"||!Number.isFinite(Date.parse(x.validUntil))||typeof x.active!=="boolean")return null;
  rateIds.add(x.id);rates.push({id:x.id,shopId:x.shopId,shopName:x.shopName,carrierCode:x.carrierCode,serviceCode:x.serviceCode,carrierName:x.carrierName,serviceName:x.serviceName,postalPrefix:x.postalPrefix,feeBaht:x.feeBaht,minDays:x.minDays,maxDays:x.maxDays,validUntil:x.validUntil,active:x.active});
 }
 return {scope:"primary_marketplace",shops,rates};
}
