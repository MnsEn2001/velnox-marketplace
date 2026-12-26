import {safeCenterSupport,safeCenterSupportBody} from "./customer-support.mjs";
// VelCenter same-origin allowlist; never forwards marketplace cookies or bearer tokens.
import {safeCenterOrderSupport} from "./center-order-support.mjs";
import { carrierBody,safeCarrierResult } from "./center-carrier-tariffs.mjs";
const ORIGIN="https://velcenter.pages.dev";
const INTERNAL="https://velnox-center-qa.internal";
const NAME="__Host-velcenter_staff";
const METHODS=new Map([["status","GET"],["owner-invite/info","POST"],["owner-invite/finish","POST"],["login","POST"],["me","GET"],["overview","GET"],["order-support","GET"],["customer-support","GET"],["customer-support/action","POST"],["product-review","GET"],["product-review/decision","POST"],["product-review/media/list","POST"],["product-review/media/read","POST"],["carrier-tariffs/list","POST"],["carrier-tariffs/create","POST"],["carrier-tariffs/disable","POST"],["logout","POST"]]);
const MAX=4096;
const HEADERS={"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
const fail=(status,code,message)=>Response.json({success:false,error:{code,message}},{status,headers:HEADERS});
const unavailable=()=>fail(503,"UNAVAILABLE","Center identity is not ready.");
const ROLES=new Set(["center_staff","center_admin","center_superadmin","staff","admin","owner"]);
const OVERVIEW_FIELDS=["buyerCount","sellerCount","verifiedSellerCount","pendingSellerCount","shopCount","activeShopCount","productCount","draftProductCount","pendingProductCount","publishedProductCount","orderCount","paidOrderCount"];
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function ownCookie(raw){
 if(!raw||raw.length>8192)return null;
 const found=raw.split(";").map(x=>x.trim()).filter(x=>x.startsWith(NAME+"="));
 if(found.length!==1||!new RegExp("^"+NAME+"=[a-f0-9]{64}$").test(found[0]))return null;
 return found[0];
}
async function readBounded(req){
 if(!req.body||Number(req.headers.get("Content-Length"))>MAX)throw Error();
 const reader=req.body.getReader(), decoder=new TextDecoder("utf-8",{fatal:true});
 let size=0,text="";
 try{
  for(;;){
   const {done,value}=await reader.read();
   if(done)break;
   size+=value.length;
   if(size>MAX){await reader.cancel();throw Error();}
   text+=decoder.decode(value,{stream:true});
  }
  return JSON.parse(text+decoder.decode());
 }finally{reader.releaseLock();}
}
function enrollmentBody(route,body){
 const finish=route==="owner-invite/finish",token=/^[a-f0-9]{64}$/;
 const hasAlgorithm=!!body&&Object.prototype.hasOwnProperty.call(body,"algorithm");
 return !!body&&typeof body==="object"&&!Array.isArray(body)&&Object.keys(body).length===(finish?(hasAlgorithm?5:4):1)&&
 (!hasAlgorithm||finish&&["SHA-1","SHA-256"].includes(body.algorithm))&&
 typeof body.inviteToken==="string"&&token.test(body.inviteToken)&&(!finish||typeof body.password==="string"&&body.password.length>=8&&body.password.length<=128&&typeof body.seedHex==="string"&&token.test(body.seedHex)&&typeof body.totp==="string"&&/^\d{6}$/.test(body.totp));
}
function loginBody(body){
 return !!body&&typeof body==="object"&&!Array.isArray(body)&&Object.keys(body).length===3&&
 typeof body.email==="string"&&body.email.length<=254&&typeof body.password==="string"&&body.password.length>=8&&body.password.length<=128&&
 typeof body.totp==="string"&&/^\d{6}$/.test(body.totp);
}
function safeUser(data){
 const u=data?.user;
 if(!u||typeof u!=="object"||!UUID.test(u.id)||typeof u.name!=="string"||u.name.length>255||typeof u.email!=="string"||u.email.length>254||
    !ROLES.has(u.role)||u.audience!=="velcenter"||u.method!=="password+totp")return null;
 return {id:u.id,name:u.name,email:u.email,role:u.role,audience:"velcenter",method:"password+totp"};
}
function decisionBody(body){
 if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).some(k=>!["productId","status","reason","reviewedAssets"].includes(k))||
  typeof body.productId!=="string"||!UUID.test(body.productId)||(body.status!=="published"&&body.status!=="delisted")||
  (body.reason!==undefined&&(typeof body.reason!=="string"||body.reason.length>1000)))return false;
 if(body.reviewedAssets!==undefined&&(body.status!=="published"||!Array.isArray(body.reviewedAssets)||body.reviewedAssets.length>8||!body.reviewedAssets.every(x=>typeof x==="string"&&UUID.test(x))||new Set(body.reviewedAssets).size!==body.reviewedAssets.length))return false;
 return body.status!=="delisted"||typeof body.reason==="string"&&body.reason.trim().length>0;
}
const MEDIA_TYPES=new Set(["image/jpeg","image/png","image/webp"]);
const MEDIA_MAX=5242880;
function mediaBody(route,body){
 const read=route==="product-review/media/read";
 return body&&typeof body==="object"&&!Array.isArray(body)&&Object.keys(body).length===(read?2:1)&&
 typeof body.productId==="string"&&UUID.test(body.productId)&&(!read||typeof body.assetId==="string"&&UUID.test(body.assetId));
}
function safeMediaList(data,expected){
 if(!data||data.productId!==expected||!Array.isArray(data.items)||data.items.length>8)return null;
 const ids=new Set();let primary=0;const items=[];
 for(const x of data.items){
  if(!x||typeof x.id!=="string"||!UUID.test(x.id)||ids.has(x.id)||!MEDIA_TYPES.has(x.contentType)||
    !Number.isSafeInteger(x.sizeBytes)||x.sizeBytes<1||x.sizeBytes>MEDIA_MAX||typeof x.isPrimary!=="boolean")return null;
  ids.add(x.id);if(x.isPrimary)primary++;
  items.push({id:x.id,contentType:x.contentType,sizeBytes:x.sizeBytes,isPrimary:x.isPrimary});
 }
 return primary===(items.length?1:0)?{productId:expected,items}:null;
}
const BLOCKS=new Set(["SELLER_NOT_VERIFIED","SHOP_INACTIVE","OWNER_INACTIVE","CATEGORY_INACTIVE","PRODUCT_NOT_READY"]);
function safeReviewQueue(data){
 if(!data||!["synthetic_prelaunch","primary_marketplace"].includes(data.scope)||!Array.isArray(data.products)||data.products.length>50)return null;
 const ids=new Set();
 const products=[];
 for(const p of data.products){
  if(!p||typeof p!=="object"||typeof p.id!=="string"||!UUID.test(p.id)||ids.has(p.id)||
   typeof p.name!=="string"||p.name.length<1||p.name.length>512||typeof p.shopName!=="string"||p.shopName.length<1||p.shopName.length>512||
   !Number.isSafeInteger(p.price)||p.price<0||p.currency!=="THB"||p.status!=="pending_review")return null;
  const primary=data.scope==="primary_marketplace";
  if(primary&&(typeof p.publishEligible!=="boolean"||(p.publishEligible?p.blockedReason!==null:!BLOCKS.has(p.blockedReason))))return null;
  ids.add(p.id);products.push({...(primary?{publishEligible:p.publishEligible,blockedReason:p.blockedReason}:{}),id:p.id,name:p.name,shopName:p.shopName,price:p.price,currency:"THB",status:"pending_review"});
 }
 return {scope:data.scope,products};
}
function safeReviewDecision(data){
 if(!data||typeof data.productId!=="string"||!UUID.test(data.productId)||typeof data.auditId!=="string"||!UUID.test(data.auditId)||
  (data.status!=="published"&&data.status!=="delisted"))return null;
 return {productId:data.productId,status:data.status,auditId:data.auditId};
}
function safeOverview(data){
 if(!data||typeof data!=="object"||!["synthetic_prelaunch","primary_marketplace"].includes(data.scope))return null;
 const primary=data.scope==="primary_marketplace";
 const keys=primary?[...OVERVIEW_FIELDS,"excludedProductCount","sandboxOrderCount","sandboxPaidOrderCount","unclassifiedOrderCount","testPurchaseCount","testPaidPurchaseCount"]:OVERVIEW_FIELDS;
 if(keys.some(k=>!Number.isSafeInteger(data[k])||data[k]<0))return null;
 if(primary&&(data.sandboxPaidOrderCount>data.sandboxOrderCount||data.testPaidPurchaseCount>data.testPurchaseCount))return null;
 if(data.verifiedSellerCount+data.pendingSellerCount>data.sellerCount||data.activeShopCount>data.shopCount||
    data.draftProductCount+data.pendingProductCount+data.publishedProductCount>data.productCount||data.paidOrderCount>data.orderCount)return null;
 return {scope:data.scope,...Object.fromEntries(keys.map(k=>[k,data[k]]))};
}
function setCookies(headers){
 return typeof headers.getSetCookie==="function"?headers.getSetCookie():typeof headers.getAll==="function"?headers.getAll("Set-Cookie"):headers.has("Set-Cookie")?[headers.get("Set-Cookie")]:[];
}
function cookieFor(route,res){
 const cookies=setCookies(res.headers);
 if(cookies.length!==1)return null;
 const raw=cookies[0];
 const value=route==="login"?raw.match(new RegExp("^"+NAME+"=([a-f0-9]{64}); Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=900$"))?.[1]:
 route==="logout"&&raw===NAME+"=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0"?"":null;
 if(value===undefined||value===null)return null;
 return NAME+"="+value+"; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age="+(route==="login"?900:0);
}
/** @param {{request:Request,env:{VELNOX_CENTER_QA?:{fetch:(request:Request)=>Promise<Response>}}}} ctx */
export async function centerQaGateway({request,env}){
 try{
  const url=new URL(request.url);
  if(url.origin!==ORIGIN||url.search||!url.pathname.startsWith("/api/center-qa/"))return fail(404,"NOT_FOUND","Not found.");
  const route=url.pathname.slice("/api/center-qa/".length);
  const method=METHODS.get(route);
  if(!method)return fail(404,"NOT_FOUND","Not found.");
  if(request.method!==method)return fail(405,"METHOD_NOT_ALLOWED","Method not allowed.");
  const origin=request.headers.get("Origin"), site=request.headers.get("Sec-Fetch-Site");
  if((origin&&origin!==ORIGIN)||(method==="POST"&&origin!==ORIGIN)||(site&&site!=="same-origin"&&site!=="none"))return fail(403,"FORBIDDEN","Origin not allowed.");
  if(!env?.VELNOX_CENTER_QA)return unavailable();
  let body;
  if(method==="POST"){
   if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get("Content-Type")??""))return fail(415,"VALIDATION_ERROR","Expected JSON.");
   try{
    const parsed=await readBounded(request);
    if(route.startsWith("owner-invite/")?!enrollmentBody(route,parsed):route==="login"?!loginBody(parsed):route==="product-review/decision"?!decisionBody(parsed):route.startsWith("product-review/media/")?!mediaBody(route,parsed):route.startsWith("carrier-tariffs/")?!carrierBody(route,parsed):route==="customer-support/action"?!safeCenterSupportBody(parsed):!parsed||typeof parsed!=="object"||Array.isArray(parsed)||Object.keys(parsed).length!==0)return fail(400,"VALIDATION_ERROR","Unexpected request fields.");
    body=JSON.stringify(parsed);
   }catch{return fail(400,"VALIDATION_ERROR","Invalid request.");}
  }
  const headers=new Headers({Origin:ORIGIN,Accept:"application/json"});
  if(body!==undefined)headers.set("Content-Type","application/json");
  const ip=request.headers.get("CF-Connecting-IP");
  if((route==="login"||route.startsWith("owner-invite/"))&&(!ip||ip.length>64||!/^[a-f0-9.:]+$/i.test(ip)))return unavailable();
  if(route==="login"||route.startsWith("owner-invite/"))headers.set("CF-Connecting-IP",ip);
  if(route==="me"||route==="overview"||route==="order-support"||route==="customer-support"||route==="customer-support/action"||route==="product-review"||route==="product-review/decision"||route.startsWith("product-review/media/")||route.startsWith("carrier-tariffs/")||route==="logout"){
   const own=ownCookie(request.headers.get("Cookie"));
   if(own){
    headers.set("Cookie",own);
    if(route!=="me"&&route!=="logout"){
     const expected=request.headers.get("X-Velnox-Center-Actor");
     if(expected!==null){if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(expected))return fail(400,"VALIDATION_ERROR","Invalid staff owner.");headers.set("X-Velnox-Center-Actor",expected);}
    }
   }
  }
  const res=await env.VELNOX_CENTER_QA.fetch(new Request(INTERNAL+url.pathname,{method,headers,body,redirect:"manual"}));
  if(res.status>=300&&res.status<400)return unavailable();
  if(route==="product-review/media/read"&&res.ok){
   const type=res.headers.get("Content-Type"),length=Number(res.headers.get("Content-Length"));
   if(!MEDIA_TYPES.has(type)||!Number.isSafeInteger(length)||length<1||length>MEDIA_MAX||!res.body)return unavailable();
   return new Response(res.body,{headers:{...HEADERS,"Content-Type":type,"Content-Length":String(length),"Cross-Origin-Resource-Policy":"same-origin"}});
  }
  const payload=await res.json();
  if(!res.ok||payload?.success!==true){
   if(res.status===401)return fail(401,"UNAUTHORIZED","Invalid staff credentials or session.");
   if(res.status===403)return fail(403,"FORBIDDEN","Center access is not permitted.");
   if(res.status===409)return fail(409,"CONFLICT","The requested change conflicts or is not eligible.");
   if(res.status===429)return fail(429,"RATE_LIMITED","Try again later.");
   if([400,403,404,405,415].includes(res.status))return fail(res.status,"REQUEST_FAILED","Request could not be completed.");
   return unavailable();
  }
  if(route==="status")return Response.json({success:true,data:{serviceConfigured:payload.data?.serviceConfigured===true,staffLogin:payload.data?.staffLogin===true&&payload.data?.serviceConfigured===true,...(payload.data?.identityScope==="primary_marketplace"?{identityScope:"primary_marketplace"}:{}),...(Object.hasOwn(payload.data??{},"productMediaReview")?{productMediaReview:payload.data?.productMediaReview===true&&payload.data?.productReview===true&&payload.data?.productReviewScope==="primary_marketplace"&&payload.data?.staffLogin===true&&payload.data?.serviceConfigured===true}:{}),...(Object.hasOwn(payload.data??{},"primaryOverview")?{primaryOverview:payload.data?.primaryOverview===true&&payload.data?.identityScope==="primary_marketplace"&&payload.data?.staffLogin===true&&payload.data?.serviceConfigured===true}:{}),...(Object.hasOwn(payload.data??{},"customerSupport")?{customerSupport:payload.data?.customerSupport===true&&payload.data?.identityScope==="primary_marketplace"&&payload.data?.staffLogin===true&&payload.data?.serviceConfigured===true}:{}),...(Object.hasOwn(payload.data??{},"orderSupport")?{orderSupport:payload.data?.orderSupport===true&&payload.data?.identityScope==="primary_marketplace"&&payload.data?.staffLogin===true&&payload.data?.serviceConfigured===true}:{}),...(Object.hasOwn(payload.data??{},"carrierTariffs")?{carrierTariffs:payload.data?.carrierTariffs===true&&payload.data?.staffLogin===true&&payload.data?.serviceConfigured===true}:{}),...(payload.data?.productReviewScope==="primary_marketplace"?{productReviewScope:"primary_marketplace"}:{}),...(Object.hasOwn(payload.data??{},"productReview")?{productReview:payload.data?.productReview===true&&payload.data?.staffLogin===true&&payload.data?.serviceConfigured===true}:{})}},{headers:HEADERS});
  const outHeaders=new Headers(HEADERS);
  if(route==="login"||route==="logout"){
   const cookie=cookieFor(route,res);if(cookie===null)return unavailable();
   outHeaders.set("Set-Cookie",cookie);
  }
  if(route==="product-review/media/list"){const data=safeMediaList(payload.data,JSON.parse(body).productId);if(!data)return unavailable();return Response.json({success:true,data},{headers:outHeaders});}
  if(route==="product-review/media/read")return unavailable();
  if(route.startsWith("carrier-tariffs/")){const data=safeCarrierResult(route,payload.data);if(!data)return unavailable();return Response.json({success:true,data},{headers:outHeaders});}
  if(route==="product-review"||route==="product-review/decision"){const data=route==="product-review"?safeReviewQueue(payload.data):safeReviewDecision(payload.data);if(!data)return unavailable();return Response.json({success:true,data},{headers:outHeaders});}
  if(route==="customer-support"||route==="customer-support/action"){const data=safeCenterSupport(payload.data,headers.get("X-Velnox-Center-Actor"),route==="customer-support/action"?JSON.parse(body).ticketId:null);if(!data)return unavailable();return Response.json({success:true,data},{headers:outHeaders});}
  if(route==="order-support"){const data=safeCenterOrderSupport(payload.data,headers.get("X-Velnox-Center-Actor"));if(!data)return unavailable();return Response.json({success:true,data},{headers:outHeaders});}
  if(route==="overview"){const overview=safeOverview(payload.data);if(!overview)return unavailable();return Response.json({success:true,data:overview},{headers:outHeaders});}
  if(route==="owner-invite/info"){
   const d=payload.data;if(!d||typeof d.email!=="string"||d.email.length>254||typeof d.name!=="string"||d.name.length>120)return unavailable();
   return Response.json({success:true,data:{email:d.email,name:d.name}},{headers:outHeaders});
  }
  if(route==="owner-invite/finish"){if(payload.data?.enrolled!==true)return unavailable();return Response.json({success:true,data:{enrolled:true}},{headers:outHeaders});}
  if(route==="logout")return Response.json({success:true,data:{}},{headers:outHeaders});
  const user=safeUser(payload.data);if(!user)return unavailable();
  return Response.json({success:true,data:{user}},{headers:outHeaders});
 }catch{return unavailable();}
}
