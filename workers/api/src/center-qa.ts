/**
 * Private, opt-in prelaunch VelCenter identity Worker. Never mount the legacy
 * admin or marketplace routers here. The only caller is the private Pages
 * service binding; workers.dev and preview URLs must remain disabled.
 */
import { createNeonClient, type IDatabaseClient } from "./core/database/db-client.js";
import { loadCenterQaOverview } from "./modules/staff-auth/overview.js";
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
}
const METHOD = new Map([["status","GET"],["login","POST"],["me","GET"],["overview","GET"],["logout","POST"]]);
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
      const allow=readAllowlist(env.CENTER_QA_ALLOWED_EMAILS);
      const configured=env.ENVIRONMENT==="qa"&&env.CENTER_QA_ENABLED==="1"&&!!env.DATABASE_URL&&allow!==null;
      if(!configured){
        return route==="status"?Response.json({success:true,data:{serviceConfigured:false,staffLogin:false}},{headers:HEADERS}):unavailable();
      }
      const db=dbFactory(env.DATABASE_URL!,env.ENVIRONMENT!);
      const service=new StaffAuthService(db,{
        environment:env.ENVIRONMENT,enabled:env.CENTER_QA_ENABLED,databaseMarker:env.CENTER_QA_DATABASE_MARKER,
        encryptionKey:env.CENTER_QA_ENCRYPTION_KEY,rateLimitKey:env.CENTER_QA_RATE_LIMIT_KEY,allowedEmails:allow,
        machineCredentials:env.CENTER_QA_MACHINE_CREDENTIALS,machinePasswordKey:env.CENTER_QA_PASSWORD_KEY,
      });
      if(route==="status"){
        const ready=await service.ready(CENTER_ORIGIN);
        return Response.json({success:true,data:{serviceConfigured:ready,staffLogin:ready}},{headers:HEADERS});
      }
      let body:unknown;
      if(method==="POST"){
        try{body=await boundedJson(req);}catch(e){
          if(typeof e==="object"&&e&&"status" in e&&e.status===415)return failure(415,"VALIDATION_ERROR","Expected JSON.");
          return failure(400,"VALIDATION_ERROR","Invalid request.");
        }
      }
      if(route==="login"){
        // Service checks exactly email/password/TOTP and its DB-bound allowlist;
        // do not derive role from the body or mint any bearer JSON.
        const ip=req.headers.get("CF-Connecting-IP")??"";
        const result=await service.login(body,CENTER_ORIGIN,ip);
        return Response.json({success:true,data:{user:user(result.principal)}},{headers:{...HEADERS,"Set-Cookie":result.cookie}});
      }
      const token=sessionCookie(req.headers.get("Cookie"));
      if(route==="overview"){
        if(!token)return denied();
        const principal=await service.authenticate(token,CENTER_ORIGIN);
        return Response.json({success:true,data:await loadCenterQaOverview(db,env.CENTER_QA_DATABASE_MARKER,token,principal)},{headers:HEADERS});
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
