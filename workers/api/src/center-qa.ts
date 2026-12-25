import {centerCustomerSupportReady,centerCustomerSupport} from "./modules/staff-auth/customer-support.js";
/**
 * Private, opt-in prelaunch VelCenter identity Worker. Never mount the legacy
 * admin or marketplace routers here. The only caller is the private Pages
 * service binding; workers.dev and preview URLs must remain disabled.
 */
import { createNeonClient, type IDatabaseClient } from "./core/database/db-client.js";
import { centerQaProductQueue, centerQaReviewDecision } from "./modules/staff-auth/product-review-qa.js";
import { centerProductMedia,centerProductMediaReady } from "./modules/staff-auth/product-media-review.js";
import type { ProductMediaBucket } from "./routes/primary-product-media.js";
import { carrierTariffList, carrierTariffCreate, carrierTariffDisable, carrierTariffRuntimeReady } from "./modules/staff-auth/carrier-tariffs.js";
import {centerOrderSupportReady,loadCenterOrderSupport} from "./modules/staff-auth/order-support.js";
import { loadCenterQaOverview,loadPrimaryOverview,primaryOverviewReady } from "./modules/staff-auth/overview.js";
import { PrimaryStaffAuthService,readPrimaryAllowlist } from "./modules/staff-auth/primary-service.js";
import { CENTER_ORIGIN, CENTER_SESSION_COOKIE, StaffAuthService, type StaffPrincipal, clearStaffCookie } from "./modules/staff-auth/service.js";

export const CENTER_INTERNAL_ORIGIN = "https://velnox-center-qa.internal";
export interface CenterQaEnv {
  ENVIRONMENT?: string;
  CENTER_QA_ENABLED?: string;
  DATABASE_URL?: string;
  CENTER_QA_DATABASE_MARKER?: string;
  CENTER_QA_ENCRYPTION_KEY?: string;
  CENTER_QA_RATE_LIMIT_KEY?: string;
  CENTER_QA_ALLOWED_EMAILS?: string;
  CENTER_QA_MACHINE_CREDENTIALS?: string;
  CENTER_QA_PASSWORD_KEY?: string;
  CENTER_QA_MODERATION_ENABLED?: string;
  CENTER_PRIMARY_MODERATION_ENABLED?: string;
  CENTER_PRIMARY_OVERVIEW_ENABLED?: string;
  CENTER_PRIMARY_PRODUCT_MEDIA_ENABLED?: string;
  CENTER_PRIMARY_PRODUCT_MEDIA_BUCKET?: Pick<ProductMediaBucket,"get">;
  CENTER_PRIMARY_CARRIER_TARIFFS_ENABLED?: string;
  CENTER_PRIMARY_ENABLED?: string;
  CENTER_PRIMARY_OWNER_ENROLLMENT_ENABLED?: string;
  CENTER_PRIMARY_DATABASE_URL?: string;
  CENTER_PRIMARY_DATABASE_MARKER?: string;
  CENTER_PRIMARY_ENCRYPTION_KEY?: string;
  CENTER_PRIMARY_RATE_LIMIT_KEY?: string;
  CENTER_PRIMARY_PASSWORD_PEPPER?: string;
  CENTER_PRIMARY_ALLOWED_EMAILS?: string;
}
const METHOD = new Map([["status","GET"],["owner-invite/info","POST"],["owner-invite/finish","POST"],["login","POST"],["me","GET"],["overview","GET"],["order-support","GET"],["customer-support","GET"],["customer-support/action","POST"],["product-review","GET"],["product-review/decision","POST"],["product-review/media/list","POST"],["product-review/media/read","POST"],["carrier-tariffs/list","POST"],["carrier-tariffs/create","POST"],["carrier-tariffs/disable","POST"],["logout","POST"]]);
const COOKIE=/^[0-9a-f]{64}$/;
const MAX=4096;
const EMAIL=/^[a-z0-9._%+-]{1,64}@[a-z0-9.-]*example\.invalid$/;
const HEADERS = {"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
const failure=(status:number,code:string,message:string)=>Response.json({success:false,error:{code,message}},{status,headers:HEADERS});
const unavailable=()=>failure(503,"UNAVAILABLE","Center identity is not enabled.");
const denied=()=>failure(401,"UNAUTHORIZED","Invalid staff credentials or session.");
function readAllowlist(raw:string|undefined):string[]|null{
  if(!raw||raw.length>1024)return null;
  const list=raw.split(",").map(x=>x.trim());
  if(list.length===0||list.length>8||new Set(list).size!==list.length||
    list.some(email=>email!==email.toLowerCase()||!EMAIL.test(email)||
      !(email.endsWith("@example.invalid")||email.endsWith(".example.invalid"))))return null;
  return list;
}
function sessionCookie(raw:string|null):string|null{
  if(!raw||raw.length>8192)return null;
  const own=raw.split(";").map(x=>x.trim()).filter(x=>x.startsWith(CENTER_SESSION_COOKIE+"="));
  if(own.length!==1)return null;
  const token=own[0]!.slice(CENTER_SESSION_COOKIE.length+1);
  return COOKIE.test(token)?token:null;
}
async function boundedJson(req:Request):Promise<unknown>{
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get("Content-Type")??""))throw Object.assign(Error(),{status:415});
  if(!req.body||Number(req.headers.get("Content-Length"))>MAX)throw Error();
  const reader=req.body.getReader();
  let size=0,text="";
  const decoder=new TextDecoder("utf-8",{fatal:true,ignoreBOM:false});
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
function user(p:StaffPrincipal){
  return {id:p.sub,name:p.name,email:p.email,role:p.role,audience:p.audience,method:p.method};
}
function safeError(err:unknown){
  const status=typeof err==="object"&&err&&"status" in err?err.status:undefined;
  if(status===401)return denied();
  if(status===403)return failure(403,"FORBIDDEN","Center access is not permitted.");
  if(status===400)return failure(400,"VALIDATION_ERROR","Invalid request.");
  if(status===404)return failure(404,"NOT_FOUND","Requested record not found.");
  if(status===409)return failure(409,"CONFLICT","The requested change conflicts or is not eligible.");
  if(status===429)return failure(429,"RATE_LIMITED","Try again later.");
  // Distinguish service dependencies without exposing raw errors, SQL or credentials.
  if(err instanceof Error && (err.name==="NotSupportedError" || err.name==="OperationError" || /PBKDF2|iterations/i.test(err.message)))
    return failure(503,"AUTH_CRYPTO_UNAVAILABLE","Center identity cryptography is unavailable.");
  const dbCode=typeof err==="object"&&err&&"code" in err?err.code:undefined;
  if(typeof dbCode==="string"&&/^[A-Z0-9]{5}$/.test(dbCode))
    return failure(503,"AUTH_DATABASE_UNAVAILABLE","Center identity database operation is unavailable.");
  return unavailable(); // no raw DB error / SQL / credential detail
}
export function createCenterQaWorker(dbFactory:(databaseUrl:string,environment:string)=>IDatabaseClient=createNeonClient){
  return {async fetch(req:Request,env:CenterQaEnv):Promise<Response>{
    try{
      const url=new URL(req.url);
      if(url.origin!==CENTER_INTERNAL_ORIGIN||url.search||!url.pathname.startsWith("/api/center-qa/"))return failure(404,"NOT_FOUND","Not found.");
      const route=url.pathname.slice("/api/center-qa/".length);
      const method=METHOD.get(route);
      if(!method)return failure(404,"NOT_FOUND","Not found.");
      if(req.method!==method)return failure(405,"METHOD_NOT_ALLOWED","Method not allowed.");
      if(req.headers.get("Origin")!==CENTER_ORIGIN)return failure(403,"FORBIDDEN","Origin not allowed.");
      // Primary mode is exclusive: misconfigured primary mode must never fall
      // back to QA. Separate database credential, marker, secret keys and RPCs.
      const primaryMode=env.CENTER_PRIMARY_ENABLED==="1";
      const overviewMode=primaryMode&&env.CENTER_PRIMARY_OVERVIEW_ENABLED==="1";
      const carrierMode=primaryMode&&env.CENTER_PRIMARY_CARRIER_TARIFFS_ENABLED==="1";
      const modeInvalid=env.CENTER_PRIMARY_ENABLED!==undefined&&!(["0","1"].includes(env.CENTER_PRIMARY_ENABLED));
      const allow=primaryMode?readPrimaryAllowlist(env.CENTER_PRIMARY_ALLOWED_EMAILS):readAllowlist(env.CENTER_QA_ALLOWED_EMAILS);
      const databaseUrl=primaryMode?env.CENTER_PRIMARY_DATABASE_URL:env.DATABASE_URL;
      const marker=primaryMode?env.CENTER_PRIMARY_DATABASE_MARKER:env.CENTER_QA_DATABASE_MARKER;
      const configured=!modeInvalid&&env.ENVIRONMENT==="qa"&&allow!==null&&!!databaseUrl&&
        (primaryMode?databaseUrl!==env.DATABASE_URL:env.CENTER_QA_ENABLED==="1");
      const primaryReview=primaryMode&&env.CENTER_PRIMARY_MODERATION_ENABLED==="1";
      const mediaMode=primaryReview&&env.CENTER_PRIMARY_PRODUCT_MEDIA_ENABLED==="1";
      const qaReview=!primaryMode&&env.CENTER_PRIMARY_MODERATION_ENABLED!=="1"&&env.CENTER_QA_MODERATION_ENABLED==="1";
      if(!configured){
        return route==="status"?Response.json({success:true,data:{serviceConfigured:false,staffLogin:false}},{headers:HEADERS}):unavailable();
      }
      const db=dbFactory(databaseUrl!,env.ENVIRONMENT!);
      const service=primaryMode?new PrimaryStaffAuthService(db,{
        enabled:env.CENTER_PRIMARY_ENABLED,ownerEnrollmentEnabled:env.CENTER_PRIMARY_OWNER_ENROLLMENT_ENABLED,marker,encryptionKey:env.CENTER_PRIMARY_ENCRYPTION_KEY,
        rateLimitKey:env.CENTER_PRIMARY_RATE_LIMIT_KEY,passwordPepper:env.CENTER_PRIMARY_PASSWORD_PEPPER,allowedEmails:allow!,
        qaSecrets:[env.CENTER_QA_DATABASE_MARKER,env.CENTER_QA_ENCRYPTION_KEY,env.CENTER_QA_RATE_LIMIT_KEY,env.CENTER_QA_PASSWORD_KEY],
      }):new StaffAuthService(db,{
        environment:env.ENVIRONMENT,enabled:env.CENTER_QA_ENABLED,databaseMarker:marker,
        encryptionKey:env.CENTER_QA_ENCRYPTION_KEY,rateLimitKey:env.CENTER_QA_RATE_LIMIT_KEY,allowedEmails:allow!,
        machineCredentials:env.CENTER_QA_MACHINE_CREDENTIALS,machinePasswordKey:env.CENTER_QA_PASSWORD_KEY,
      });
      if(route==="status"){
        const ready=await service.ready(CENTER_ORIGIN);
        let productReview=false;
        if(ready&&(primaryReview||qaReview)){
          try{productReview=(await db.query<{ok:boolean}>(`SELECT
            has_function_privilege(current_user,$1,'EXECUTE')
            AND has_function_privilege(current_user,$2,'EXECUTE') AS ok`,primaryReview?['public.center_primary_product_review_queue(text,text)','public.center_primary_product_review_decide(text,text,uuid,text,text)']:['public.center_qa_product_review_queue(text,text)','public.center_qa_product_review_decide(text,text,uuid,text,text)'])).rows[0]?.ok===true;}
          catch{}
        }
        const carrierTariffs=ready&&carrierMode&&await carrierTariffRuntimeReady(db);
        const productMediaReview=ready&&productReview&&mediaMode&&!!env.CENTER_PRIMARY_PRODUCT_MEDIA_BUCKET&&await centerProductMediaReady(db);
        return Response.json({success:true,data:{serviceConfigured:ready,staffLogin:ready,...(overviewMode?{primaryOverview:ready&&await primaryOverviewReady(db),orderSupport:ready&&await centerOrderSupportReady(db),customerSupport:ready&&await centerCustomerSupportReady(db)}:{}),...(carrierMode?{carrierTariffs}:{}),...(mediaMode?{productMediaReview}:{}),...(primaryMode?{identityScope:"primary_marketplace"}:{}),...((primaryReview||qaReview)?{productReview,...(primaryReview?{productReviewScope:"primary_marketplace"}:{})}:{})}},{headers:HEADERS});
      }
      let body:unknown;
      if(method==="POST"){
        try{body=await boundedJson(req);}catch(e){
          if(typeof e==="object"&&e&&"status" in e&&e.status===415)return failure(415,"VALIDATION_ERROR","Expected JSON.");
          return failure(400,"VALIDATION_ERROR","Invalid request.");
        }
      }
      if(route==="owner-invite/info"||route==="owner-invite/finish"){
        if(!primaryMode||!(service instanceof PrimaryStaffAuthService)||env.CENTER_PRIMARY_OWNER_ENROLLMENT_ENABLED!=="1")return unavailable();
        const data=await service.ownerEnrollment(body,CENTER_ORIGIN,req.headers.get("CF-Connecting-IP")??"",route==="owner-invite/finish");
        return Response.json({success:true,data},{headers:HEADERS});
      }
      if(route==="login"){
        // Service checks exactly email/password/TOTP and its DB-bound allowlist;
        // do not derive role from the body or mint any bearer JSON.
        const ip=req.headers.get("CF-Connecting-IP")??"";
        const result=await service.login(body,CENTER_ORIGIN,ip);
        return Response.json({success:true,data:{user:user(result.principal)}},{headers:{...HEADERS,"Set-Cookie":result.cookie}});
      }
      const token=sessionCookie(req.headers.get("Cookie"));
      // A staff session can change in another tab. Bind business requests to
      // the operator who reviewed the rendered data, while /me discovers identity.
      const guarded=route==="overview"||route==="order-support"||route==="customer-support"||route==="customer-support/action"||route==="product-review"||route==="product-review/decision"||route.startsWith("product-review/media/")||route.startsWith("carrier-tariffs/");
      const expected=req.headers.get("X-Velnox-Center-Actor");
      const authenticateExpected=async()=>{
        const actor=await service.authenticate(token!,CENTER_ORIGIN);
        if(guarded&&!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(expected??""))throw Object.assign(Error("Expected staff owner required"),{status:400});
        if(guarded&&actor.sub!==expected)throw Object.assign(Error("Staff changed"),{status:403});
        return actor;
      };
      if(route.startsWith("carrier-tariffs/")){
        if(!carrierMode)return unavailable();
        if(!token)return denied();
        const actor=await authenticateExpected();
        const handler=route==="carrier-tariffs/list"?carrierTariffList:route==="carrier-tariffs/create"?carrierTariffCreate:carrierTariffDisable;
        return Response.json({success:true,data:await handler(db,marker,token,actor,body)},{headers:HEADERS});
      }
      if(route.startsWith("product-review/media/")){
        if(!mediaMode||!env.CENTER_PRIMARY_PRODUCT_MEDIA_BUCKET)return unavailable();
        if(!token)return denied();
        const actor=await authenticateExpected();
        if(!await centerProductMediaReady(db))return unavailable();
        return await centerProductMedia(db,marker,token,actor,body,route==="product-review/media/read",env.CENTER_PRIMARY_PRODUCT_MEDIA_BUCKET);
      }
      if(route==="product-review"||route==="product-review/decision"){
        if(!primaryReview&&!qaReview)return unavailable();
        if(!token)return denied();
        const actor=await authenticateExpected();
        if(mediaMode&&(!env.CENTER_PRIMARY_PRODUCT_MEDIA_BUCKET||!await centerProductMediaReady(db)))return unavailable();
        const data=route==="product-review"?await centerQaProductQueue(db,marker,token,actor,primaryReview):
          await centerQaReviewDecision(db,marker,token,actor,body,primaryReview,mediaMode);
        return Response.json({success:true,data},{headers:HEADERS});
      }
      if(route==="customer-support"||route==="customer-support/action"){
        if(!overviewMode)return unavailable();
        if(!token)return denied();
        const actor=await authenticateExpected();
        return Response.json({success:true,data:await centerCustomerSupport(db,marker,token,actor,route==="customer-support/action"?body:undefined)},{headers:HEADERS});
      }
      if(route==="order-support"){
        if(!overviewMode)return unavailable();
        if(!token)return denied();
        return Response.json({success:true,data:await loadCenterOrderSupport(db,marker,token,await authenticateExpected())},{headers:HEADERS});
      }
      if(route==="overview"){
        if(primaryMode&&!overviewMode)return unavailable(); // never fall back to synthetic data
        if(!token)return denied();
        const principal=await authenticateExpected();
        return Response.json({success:true,data:primaryMode?await loadPrimaryOverview(db,marker,token,principal):await loadCenterQaOverview(db,env.CENTER_QA_DATABASE_MARKER,token,principal)},{headers:HEADERS});
      }
      if(route==="me"){
        if(!token)return denied();
        return Response.json({success:true,data:{user:user(await service.authenticate(token,CENTER_ORIGIN))}},{headers:HEADERS});
      }
      if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).length!==0)return failure(400,"VALIDATION_ERROR","Expected empty object.");
      if(!token){
        // No session to revoke; still check ready to avoid enabled-looking response.
        if(!await service.ready(CENTER_ORIGIN))return unavailable();
        return Response.json({success:true,data:{}},{headers:{...HEADERS,"Set-Cookie":clearStaffCookie()}});
      }
      const cleared=await service.logout(token,CENTER_ORIGIN);
      return Response.json({success:true,data:{}},{headers:{...HEADERS,"Set-Cookie":cleared}});
    }catch(e){return safeError(e);}
  }};
}
export default createCenterQaWorker();
